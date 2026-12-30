import { eq, sql } from "drizzle-orm";

import { getDb } from "@/db";
import { invoices } from "@/db/schema";

/**
 * Dashboard metrics domain — no Next.js or Auth.js imports here, so it
 * stays directly testable against the database (S5: pure domain module,
 * separate from the page that renders it).
 *
 * All aggregates are computed in SQL (sum/count and the ordered-set
 * median) in a single ownership-scoped query — rows are never pulled
 * into JS to be reduced.
 */
export type DashboardMetrics = {
  /** Sum of totalCents over `paid` invoices, integer cents. */
  collectedCents: number;
  /** Sum of totalCents over `sent` + `overdue` invoices, integer cents. */
  pendingCents: number;
  /** Number of `overdue` invoices. */
  overdueCount: number;
  /** Number of `draft` invoices (quotes). */
  draftCount: number;
  /**
   * p50 of (paidAt - issueDate) in whole days over `paid` invoices that
   * have a paidAt — the average of the two middle values when the count
   * is even, so 2.5 is legitimate. null when nothing has been paid yet.
   */
  daysToPaymentMedian: number | null;
};

export async function getDashboardMetrics(
  userId: string,
): Promise<DashboardMetrics> {
  const db = getDb();

  // pg returns bigint sums/counts as strings — Number() is exact up to
  // 2^53 cents. The median uses UTC date arithmetic ((paidAt at time
  // zone 'UTC')::date - issueDate), matching the repo's UTC date
  // handling; percentile_cont(0.5) interpolates to exactly the average
  // of the two middle values for even counts, and null over an empty set.
  const [row] = await db
    .select({
      collectedCents: sql<string | number>`coalesce(sum(${invoices.totalCents}) filter (where ${invoices.status} = 'paid'), 0)`,
      pendingCents: sql<
        string | number
      >`coalesce(sum(${invoices.totalCents}) filter (where ${invoices.status} in ('sent', 'overdue')), 0)`,
      overdueCount: sql<
        string | number
      >`count(*) filter (where ${invoices.status} = 'overdue')`,
      draftCount: sql<string | number>`count(*) filter (where ${invoices.status} = 'draft')`,
      daysToPaymentMedian: sql<
        number | null
      >`percentile_cont(0.5) within group (order by ((${invoices.paidAt} at time zone 'UTC')::date - ${invoices.issueDate})) filter (where ${invoices.status} = 'paid' and ${invoices.paidAt} is not null)`,
    })
    .from(invoices)
    .where(eq(invoices.userId, userId));

  return {
    collectedCents: Number(row?.collectedCents ?? 0),
    pendingCents: Number(row?.pendingCents ?? 0),
    overdueCount: Number(row?.overdueCount ?? 0),
    draftCount: Number(row?.draftCount ?? 0),
    daysToPaymentMedian: row?.daysToPaymentMedian ?? null,
  };
}
