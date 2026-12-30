import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { closeDb, getDb } from "@/db";
import { throttleCounters } from "@/db/schema";
import { consumeRateLimit } from "@/lib/rate-limit";

/** Mirrors the login wiring in src/app/(auth)/actions.ts. */
const LOGIN_LIMIT = 10;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

const usedKeys: string[] = [];

function uniqueKey(): string {
  const key = `test:rate:${randomUUID()}`;
  usedKeys.push(key);
  return key;
}

afterAll(async () => {
  // File-scope hooks run even when the suite below is skipped — never
  // require the DB here (review finding R3-dbless-test-hook-failure).
  if (!process.env.DATABASE_URL) return;

  const db = getDb();
  for (const key of usedKeys) {
    await db.delete(throttleCounters).where(eq(throttleCounters.key, key));
  }
  await closeDb();
});

// Integration tests — require DATABASE_URL (CI provisions Postgres 17).
describe.skipIf(!process.env.DATABASE_URL)("credential rate limiting", () => {
  it("allows attempts up to the limit, denies the next and reports a retry hint", async () => {
    const key = uniqueKey();

    for (let attempt = 1; attempt <= LOGIN_LIMIT; attempt++) {
      expect(await consumeRateLimit(key, LOGIN_LIMIT, LOGIN_WINDOW_MS)).toEqual({
        allowed: true,
        retryAfterMs: 0,
      });
    }

    const denied = await consumeRateLimit(key, LOGIN_LIMIT, LOGIN_WINDOW_MS);
    expect(denied.allowed).toBe(false);
    // A caller may surface the hint as Retry-After — it must stay inside
    // the window and be strictly positive.
    expect(denied.retryAfterMs).toBeGreaterThan(0);
    expect(denied.retryAfterMs).toBeLessThanOrEqual(LOGIN_WINDOW_MS);
  });

  it("throttles the 11th attempt on one email while a different email is still allowed", async () => {
    // The auth wiring keeps two independent keys per attempt — by
    // (action,email) and by (action,ip). An exhausted email key must not
    // leak onto any other key.
    const email = uniqueKey();
    const otherEmail = uniqueKey();

    for (let attempt = 0; attempt < LOGIN_LIMIT; attempt++) {
      await consumeRateLimit(email, LOGIN_LIMIT, LOGIN_WINDOW_MS);
    }

    expect(
      (await consumeRateLimit(email, LOGIN_LIMIT, LOGIN_WINDOW_MS)).allowed,
    ).toBe(false);
    expect(
      (await consumeRateLimit(otherEmail, LOGIN_LIMIT, LOGIN_WINDOW_MS))
        .allowed,
    ).toBe(true);
  });

  it("resets the counter when the window rolls over", async () => {
    const key = uniqueKey();

    // Seed an expired window already past the limit: the next consume
    // must start a fresh window at 1 instead of denying.
    const db = getDb();
    await db.insert(throttleCounters).values({
      key,
      windowStart: new Date(Date.now() - 2 * LOGIN_WINDOW_MS),
      count: LOGIN_LIMIT,
    });

    expect(
      await consumeRateLimit(key, LOGIN_LIMIT, LOGIN_WINDOW_MS),
    ).toEqual({ allowed: true, retryAfterMs: 0 });

    const [row] = await db
      .select({ count: throttleCounters.count })
      .from(throttleCounters)
      .where(eq(throttleCounters.key, key))
      .limit(1);
    expect(row.count).toBe(1);
  });
});
