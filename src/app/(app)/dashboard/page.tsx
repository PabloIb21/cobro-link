import Link from "next/link";
import { Suspense } from "react";

import type { InvoiceStatus } from "@/db/schema";
import { requireUser } from "@/lib/dal";
import { listInvoices } from "@/lib/invoices";
import { getDashboardMetrics } from "@/lib/metrics";
import { formatMoney } from "@/lib/money";

/** The recent list is a slice of the full invoices list, reused as-is. */
const RECENT_INVOICE_LIMIT = 5;

/** Same labels as the invoices page. */
const STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  paid: "Paid",
  overdue: "Overdue",
  void: "Cancelled",
};

/** Same badge styling as the invoices page rows. */
const STATUS_STYLES: Record<InvoiceStatus, string> = {
  draft: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300",
  sent: "border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-300",
  paid: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  overdue: "border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-300",
  void: "border-zinc-300 text-zinc-600 dark:border-zinc-700 dark:text-zinc-400",
};

/**
 * Cache Components contract (see src/lib/dal.ts): the shell stays
 * session-free; the guarded, data-bound content is behind <Suspense>.
 */
export default function DashboardPage() {
  return (
    <Suspense fallback={null}>
      <DashboardContent />
    </Suspense>
  );
}

async function DashboardContent() {
  const user = await requireUser();
  const [metrics, invoices] = await Promise.all([
    getDashboardMetrics(user.id),
    listInvoices(user.id),
  ]);
  const recent = invoices.slice(0, RECENT_INVOICE_LIMIT);
  const pendingHint = `${metrics.overdueCount} overdue / ${metrics.draftCount} ${
    metrics.draftCount === 1 ? "draft" : "drafts"
  }`;

  return (
    <section className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          Dashboard
        </h1>
        <Link
          href="/invoices/new"
          className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 dark:bg-emerald-500 dark:hover:bg-emerald-400"
        >
          New invoice
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          label="Collected"
          value={formatMoney(metrics.collectedCents)}
          hint="Paid invoices"
        />
        <StatCard
          label="Pending"
          value={formatMoney(metrics.pendingCents)}
          hint={pendingHint}
        />
        <StatCard
          label="Median days-to-payment"
          value={
            metrics.daysToPaymentMedian === null
              ? undefined
              : `${metrics.daysToPaymentMedian} days`
          }
          hint="From issue to payment (p50)"
          emptyHint="First payment will show it here"
        />
      </div>

      <CollectedVsPendingBar
        collectedCents={metrics.collectedCents}
        pendingCents={metrics.pendingCents}
      />

      <div className="flex flex-col gap-3">
        <h2 className="text-sm font-medium text-zinc-900 dark:text-zinc-50">
          Recent invoices
        </h2>
        {recent.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            No invoices yet. Create your first invoice.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {recent.map((invoice) => (
              <li
                key={invoice.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-zinc-200 p-4 dark:border-zinc-800"
              >
                <div>
                  <p className="font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                    {invoice.number}
                  </p>
                  <p className="text-sm font-medium text-zinc-900 dark:text-zinc-50">
                    {invoice.clientName}
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-500">
                    Due {invoice.dueDate}
                  </p>
                  {invoice.status === "draft" && (
                    <p className="text-xs text-zinc-500 dark:text-zinc-500">
                      Send it to turn it into an invoice.
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-base font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">
                    {formatMoney(invoice.totalCents)}
                  </span>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs ${STATUS_STYLES[invoice.status]}`}
                  >
                    {STATUS_LABELS[invoice.status]}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function StatCard({
  label,
  value,
  hint,
  emptyHint,
}: {
  label: string;
  /** Omitted when there is nothing to show yet (median with no payments). */
  value: string | undefined;
  hint: string;
  emptyHint?: string;
}) {
  return (
    <div className="flex flex-col gap-1 rounded-md border border-zinc-200 p-4 dark:border-zinc-800">
      <p className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-500">
        {label}
      </p>
      {value === undefined ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-500">{emptyHint}</p>
      ) : (
        <p className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-900 dark:text-zinc-50">
          {value}
        </p>
      )}
      <p className="text-xs text-zinc-500 dark:text-zinc-500">{hint}</p>
    </div>
  );
}

/**
 * Pure-CSS proportion bar (no chart library — zero new dependencies):
 * collected vs pending shares of everything the dashboard tracks.
 */
function CollectedVsPendingBar({
  collectedCents,
  pendingCents,
}: {
  collectedCents: number;
  pendingCents: number;
}) {
  const tracked = collectedCents + pendingCents;
  const collectedShare = tracked > 0 ? collectedCents / tracked : 0;
  const pendingShare = tracked > 0 ? pendingCents / tracked : 0;
  const asPercent = (share: number) => `${Math.round(share * 100)}%`;

  return (
    <div className="flex flex-col gap-2 rounded-md border border-zinc-200 p-4 dark:border-zinc-800">
      <h2 className="text-sm font-medium text-zinc-900 dark:text-zinc-50">
        Collected vs pending
      </h2>
      <div
        role="img"
        aria-label={`Collected ${formatMoney(collectedCents)} (${asPercent(collectedShare)}), pending ${formatMoney(pendingCents)} (${asPercent(pendingShare)})`}
        className="flex h-3 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800"
      >
        {collectedShare > 0 && (
          <div
            className="h-full bg-emerald-500"
            style={{ width: `${collectedShare * 100}%` }}
          />
        )}
        {pendingShare > 0 && (
          <div
            className="h-full bg-amber-500"
            style={{ width: `${pendingShare * 100}%` }}
          />
        )}
      </div>
      <div className="flex flex-wrap gap-4 text-xs text-zinc-600 dark:text-zinc-400">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
          Collected {formatMoney(collectedCents)}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-amber-500" />
          Pending {formatMoney(pendingCents)}
        </span>
      </div>
    </div>
  );
}
