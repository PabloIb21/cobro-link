import Link from "next/link";
import { Suspense } from "react";

import type { InvoiceStatus } from "@/db/schema";
import { requireUser } from "@/lib/dal";
import { listInvoices } from "@/lib/invoices";
import { formatMoney } from "@/lib/money";

/** A status-"draft" invoice is presented as a quote (T3 scope). */
const STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: "Quote",
  sent: "Sent",
  paid: "Paid",
  overdue: "Overdue",
  void: "Void",
};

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
export default function InvoicesPage() {
  return (
    <Suspense fallback={null}>
      <InvoicesContent />
    </Suspense>
  );
}

async function InvoicesContent() {
  const user = await requireUser();
  const rows = await listInvoices(user.id);

  return (
    <section className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          Invoices &amp; quotes
        </h1>
        <Link
          href="/invoices/new"
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
        >
          New quote
        </Link>
      </div>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        A quote is a draft invoice — sending it turns it into an invoice
        (status transitions land in T4).
      </p>

      {rows.length === 0 ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          No quotes or invoices yet — create your first quote.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((invoice) => (
            <li
              key={invoice.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-zinc-200 p-4 dark:border-zinc-800"
            >
              <div>
                <p className="font-mono text-sm text-zinc-900 dark:text-zinc-50">
                  {invoice.number}
                </p>
                <p className="text-sm text-zinc-600 dark:text-zinc-400">
                  {invoice.clientName} · issued {invoice.issueDate} · due{" "}
                  {invoice.dueDate}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-xs ${STATUS_STYLES[invoice.status]}`}
                >
                  {STATUS_LABELS[invoice.status]}
                </span>
                <span className="text-sm font-medium text-zinc-900 dark:text-zinc-50">
                  {formatMoney(invoice.totalCents)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
