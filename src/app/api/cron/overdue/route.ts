import { runOverdueSweep } from "@/lib/reminders";

/**
 * Vercel Cron entry (T6) — daily at 06:00 UTC per vercel.json. A thin
 * shell by design: authorization lives here; everything the job does
 * lives in the domain sweep (src/lib/reminders.ts), which is covered by
 * tests without invoking cron.
 *
 * Vercel Cron authenticates itself with `Authorization: Bearer
 * <CRON_SECRET>`. Fail-closed: while CRON_SECRET is unset on the
 * deployment the endpoint answers 503 — never open — and a missing or
 * mismatched token answers 401.
 *
 * GET only: unexported methods answer 405 automatically.
 */
export async function GET(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return Response.json({ error: "Cron is not configured." }, { status: 503 });
  }

  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  }

  const sweep = await runOverdueSweep();
  return Response.json({
    flipped: sweep.flipped.length,
    reminded: sweep.reminded,
  });
}
