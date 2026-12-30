import { sql } from "drizzle-orm";

import { getDb } from "@/db";
import { throttleCounters } from "@/db/schema";

/**
 * DB-backed fixed-window rate limiter (T5 credential throttling —
 * native review advisory R1-no-throttle-on-credential-endpoints). One
 * row per throttle key; a single INSERT … ON CONFLICT DO UPDATE does the
 * whole read-modify-write, so concurrent attempts can neither race past
 * the limit nor deadlock. No Next.js imports here — the key shape and
 * limits belong to the caller (src/app/(auth)/actions.ts).
 */

export type RateLimitResult = {
  allowed: boolean;
  /** Milliseconds until the window rolls over; 0 when allowed. */
  retryAfterMs: number;
};

export async function consumeRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<RateLimitResult> {
  const db = getDb();
  const now = Date.now();

  // Inside the current window the SET expressions see the OLD row, so a
  // fresh window resets count to 1 (and moves window_start), while an
  // active window only increments.
  const [row] = await db
    .insert(throttleCounters)
    .values({ key, windowStart: new Date(now), count: 1 })
    .onConflictDoUpdate({
      target: throttleCounters.key,
      set: {
        count: sql`case
          when ${throttleCounters.windowStart} <= ${new Date(now - windowMs)}
          then 1
          else ${throttleCounters.count} + 1
        end`,
        windowStart: sql`case
          when ${throttleCounters.windowStart} <= ${new Date(now - windowMs)}
          then ${new Date(now)}
          else ${throttleCounters.windowStart}
        end`,
      },
    })
    .returning({
      count: throttleCounters.count,
      windowStart: throttleCounters.windowStart,
    });

  const allowed = row.count <= limit;

  return {
    allowed,
    retryAfterMs: allowed
      ? 0
      : Math.max(1, row.windowStart.getTime() + windowMs - now),
  };
}
