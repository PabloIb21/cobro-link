import Link from "next/link";
import { Suspense } from "react";

import { sendInvoiceAction, voidInvoiceAction } from "./actions";
import type { InvoiceStatus } from "@/db/schema";
import { requireUser } from "@/lib/dal";
import { OWNER_TARGETS } from "@/lib/invoice-state";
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

const ERROR_MESSAGES: Record<string, string> = {
  not_found: "That invoice no longer exists or belongs to another account.",
  invalid_transition:
    "That change is not allowed from the invoice's current status — refresh and try again.",
};

/**
 * Cache Components contract (see src/lib/dal.ts): the shell stays
 * session-free; the guarded, data-bound content is behind <Suspense>.
 */
export default function InvoicesPage({
  searchParams,
}: PageProps<"/invoices">) {
  return (
    <Suspense fallback={null}>
      <InvoicesContent searchParams={searchParams} />
    </Suspense>
  );
}

async function InvoicesContent({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const user = await requireUser();
  const { error: rawError } = await searchParams;
  const error = Array.isArray(rawError) ? rawError[0] : rawError;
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
        A quote is a draft invoice — sending it turns it into an invoice.
        Only the payment webhook marks an invoice paid; voiding is an
        owner action.
      </p>

      {error && ERROR_MESSAGES[error] && (
        <p
          role="alert"
          className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
        >
          {ERROR_MESSAGES[error]}
        </p>
      )}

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
                {(invoice.status === "sent" || invoice.status === "overdue") && (
                  <Link
                    href={`/pay/${invoice.publicToken}`}
                    className="text-sm text-sky-700 underline underline-offset-2 dark:text-sky-400"
                  >
                    Pay link ↗
                  </Link>
                )}
                <TransitionActions invoiceId={invoice.id} status={invoice.status} />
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

/**
 * Owner-allowed transitions per the machine's OWNER_TARGETS — Send on a
 * draft, Void on draft/sent/overdue. Terminal rows render no actions;
 * the domain re-checks every transition server-side.
 */
function TransitionActions({
  invoiceId,
  status,
}: {
  invoiceId: string;
  status: InvoiceStatus;
}) {
  const targets = OWNER_TARGETS[status];

  return (
    <div className="flex items-center gap-2">
      {targets.includes("sent") && (
        <form action={sendInvoiceAction}>
          <input type="hidden" name="invoiceId" value={invoiceId} />
          <button
            type="submit"
            className="rounded-md bg-sky-600 px-3 py-1.5 text-sm font-medium text-white"
          >
            Send
          </button>
        </form>
      )}
      {targets.includes("void") && (
        <form action={voidInvoiceAction}>
          <input type="hidden" name="invoiceId" value={invoiceId} />
          <button
            type="submit"
            className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 dark:border-zinc-700 dark:text-zinc-300"
          >
            Void
          </button>
        </form>
      )}
    </div>
  );
}
