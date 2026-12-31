import Link from "next/link";
import { Suspense } from "react";

import { sendInvoiceAction, voidInvoiceAction } from "./actions";
import { CopyLinkButton } from "@/components/copy-link-button";
import type { InvoiceStatus } from "@/db/schema";
import { requireUser } from "@/lib/dal";
import { OWNER_TARGETS } from "@/lib/invoice-state";
import { listInvoices } from "@/lib/invoices";
import { formatMoney } from "@/lib/money";

const STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  paid: "Paid",
  overdue: "Overdue",
  void: "Cancelled",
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
    "That change is not allowed from the invoice's current status. Refresh and try again.",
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
          Invoices
        </h1>
        <Link
          href="/invoices/new"
          className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 dark:bg-emerald-500 dark:hover:bg-emerald-400"
        >
          New invoice
        </Link>
      </div>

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
          No invoices yet. Create your first invoice.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((invoice) => (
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
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-base font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">
                  {formatMoney(invoice.totalCents)}
                </span>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-xs ${STATUS_STYLES[invoice.status]}`}
                >
                  {STATUS_LABELS[invoice.status]}
                </span>
                {(invoice.status === "sent" || invoice.status === "overdue") && (
                  <>
                    <Link
                      href={`/pay/${invoice.publicToken}`}
                      className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-400 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    >
                      Pay link
                    </Link>
                    <CopyLinkButton token={invoice.publicToken} />
                  </>
                )}
                <TransitionActions invoiceId={invoice.id} status={invoice.status} />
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
 * draft, Cancel (the domain's void) on draft/sent/overdue. Terminal
 * rows render no actions; the domain re-checks every transition
 * server-side.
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
            className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 dark:bg-emerald-500 dark:hover:bg-emerald-400"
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
            className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 dark:border-zinc-700 dark:text-red-400 dark:hover:bg-red-950"
          >
            Cancel
          </button>
        </form>
      )}
    </div>
  );
}
