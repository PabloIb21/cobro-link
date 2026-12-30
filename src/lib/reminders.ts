import { eq, inArray } from "drizzle-orm";

import { getDb } from "@/db";
import { clients, invoices } from "@/db/schema";
import { markAllOverdue } from "@/lib/invoices";
import { logNotifier, type Notifier, type ReminderInput } from "@/lib/notifier";

/**
 * Overdue sweep (T6): flags past-due sent invoices and reminds them.
 * No Next.js imports here — the cron route
 * (src/app/api/cron/overdue/route.ts) owns authorization and calls
 * runOverdueSweep; everything the job does lives in this module and is
 * covered by tests.
 */

export type OverdueSweepResult = {
  /** Invoice ids flipped to `overdue` by THIS run. */
  flipped: string[];
  /** notifyReminder calls made (one per newly overdue invoice). */
  reminded: number;
};

/**
 * One cron run: markAllOverdue flips every eligible row (compare-and-
 * swap per row) and returns the ids it flipped, and every one of those
 * newly overdue invoices is notified through the injected Notifier.
 *
 * Idempotent by construction: an invoice already `overdue` is never
 * re-flipped (the CAS only matches status='sent'), so it is never
 * reminded twice — a repeated or overlapping run is a no-op for it.
 */
export async function runOverdueSweep(
  notifier: Notifier = logNotifier,
): Promise<OverdueSweepResult> {
  const { flipped } = await markAllOverdue();
  if (flipped.length === 0) return { flipped, reminded: 0 };

  const db = getDb();
  const rows = await db
    .select({
      id: invoices.id,
      number: invoices.number,
      dueDate: invoices.dueDate,
      totalCents: invoices.totalCents,
      clientName: clients.name,
    })
    .from(invoices)
    .innerJoin(clients, eq(invoices.clientId, clients.id))
    .where(inArray(invoices.id, flipped));

  for (const row of rows) {
    const input: ReminderInput = {
      invoiceId: row.id,
      invoiceNumber: row.number,
      clientName: row.clientName,
      totalCents: row.totalCents,
      dueDate: row.dueDate,
    };
    await notifier.notifyReminder(input);
  }

  return { flipped, reminded: rows.length };
}
