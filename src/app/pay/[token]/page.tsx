import { Suspense } from "react";

import { payAction } from "./actions";
import { getPublicInvoiceByToken } from "@/lib/invoices";
import { formatMoney } from "@/lib/money";

/** Post-redirect states from payAction and Stripe's return URLs. */
const NOTICES: Record<string, string> = {
  success:
    "Payment received. Stripe is confirming it and the invoice will be marked paid automatically.",
  cancelled: "Payment cancelled. You can pay any time from this same link.",
  not_configured:
    "Payments are not configured on this deployment yet. Please try again later.",
  unavailable:
    "This invoice cannot be paid right now. Refresh to see its current state.",
  payment_failed:
    "We could not reach the payment provider. Please try again.",
};

/** Own-property lookup only: inherited keys must never reach JSX. */
function noticeFor(code: string | undefined): string | undefined {
  if (!code || !Object.hasOwn(NOTICES, code)) return undefined;
  return NOTICES[code];
}

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Cache Components contract (see src/app/(app)/invoices/page.tsx): the
 * shell renders instantly; the data-bound card streams in behind
 * <Suspense>. This page is public — no auth, no ownership, the opaque
 * token in the URL is the only capability.
 */
export default function PayPage({
  params,
  searchParams,
}: PageProps<"/pay/[token]">) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-center px-6 py-12">
      <Suspense fallback={<Card title="Loading…" />}>
        <PayContent params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function PayContent({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { token } = await params;
  const query = await searchParams;

  const status = firstValue(query.status);
  const error = firstValue(query.error);
  const notice = noticeFor(status) ?? noticeFor(error);

  const invoice = await getPublicInvoiceByToken(token);

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
        Pay your invoice
      </h1>

      {notice && (
        <p
          role="status"
          className="rounded-md border border-sky-300 bg-sky-50 px-3 py-2 text-sm text-sky-800 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-300"
        >
          {notice}
        </p>
      )}

      {!invoice && (
        <Card title="This payment link is not available.">
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Check the link you received, or ask the sender for a fresh one.
          </p>
        </Card>
      )}

      {invoice?.status === "draft" && (
        // A draft is a private working copy: confirm the link works,
        // reveal nothing (no amounts, no items) until the owner sends it.
        <Card title="This invoice is not available yet.">
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            The sender has not issued it for payment. Check back later.
          </p>
        </Card>
      )}

      {invoice?.status === "paid" && (
        <Card title="This invoice has already been paid. Thank you!" />
      )}

      {invoice?.status === "void" && (
        <Card title="This invoice was cancelled." />
      )}

      {(invoice?.status === "sent" || invoice?.status === "overdue") && (
        <PayableCard token={token} invoice={invoice} />
      )}
    </div>
  );
}

function PayableCard({
  token,
  invoice,
}: {
  token: string;
  invoice: NonNullable<Awaited<ReturnType<typeof getPublicInvoiceByToken>>>;
}) {
  // The test-mode chip only appears while checkout is not configured.
  const stripeConfigured = Boolean(process.env.STRIPE_SECRET_KEY);

  return (
    <section className="flex flex-col gap-5 rounded-lg border border-zinc-200 p-6 dark:border-zinc-800">
      <header className="flex flex-col gap-1 border-b border-zinc-200 pb-4 dark:border-zinc-800">
        <p className="font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          Cobrolink
        </p>
        <p className="font-mono text-sm text-zinc-600 dark:text-zinc-400">
          Invoice {invoice.number}
        </p>
      </header>

      <div className="flex flex-col gap-0.5">
        <p className="text-sm font-medium text-zinc-900 dark:text-zinc-50">
          {invoice.clientName}
        </p>
        <p className="text-sm text-zinc-500 dark:text-zinc-500">
          Due {invoice.dueDate}
        </p>
      </div>

      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wide text-zinc-500">
            <th className="py-2 font-medium">Description</th>
            <th className="w-16 py-2 text-right font-medium">Qty</th>
            <th className="py-2 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
          {invoice.items.map((item) => (
            <tr key={item.description}>
              <td className="py-2 text-zinc-700 dark:text-zinc-300">
                {item.description}
              </td>
              <td className="py-2 text-right tabular-nums text-zinc-700 dark:text-zinc-300">
                {item.qty}
              </td>
              <td className="py-2 text-right tabular-nums text-zinc-900 dark:text-zinc-50">
                {formatMoney(item.qty * item.unitPriceCents, invoice.currency)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <dl className="flex flex-col gap-1 text-sm text-zinc-600 dark:text-zinc-400">
        <div className="flex justify-between">
          <dt>Subtotal</dt>
          <dd className="tabular-nums">
            {formatMoney(invoice.subtotalCents, invoice.currency)}
          </dd>
        </div>
        <div className="flex justify-between">
          <dt>Tax</dt>
          <dd className="tabular-nums">
            {formatMoney(invoice.taxCents, invoice.currency)}
          </dd>
        </div>
        <div className="flex justify-between text-lg font-semibold text-zinc-900 dark:text-zinc-50">
          <dt>Total</dt>
          <dd className="tabular-nums">
            {formatMoney(invoice.totalCents, invoice.currency)}
          </dd>
        </div>
      </dl>

      <form action={payAction} className="mt-1">
        <input type="hidden" name="token" value={token} />
        <button
          type="submit"
          className="w-full rounded-md bg-emerald-600 px-4 py-3 text-base font-medium text-white hover:bg-emerald-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 dark:bg-emerald-500 dark:hover:bg-emerald-400"
        >
          Pay {formatMoney(invoice.totalCents, invoice.currency)}
        </button>
      </form>
      <p className="flex flex-wrap items-center justify-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
        Secure checkout with Stripe
        {!stripeConfigured && (
          <span className="rounded-full border border-zinc-300 px-2 py-0.5 text-[11px] font-medium text-zinc-600 dark:border-zinc-700 dark:text-zinc-400">
            test mode
          </span>
        )}
      </p>
    </section>
  );
}

function Card({
  title,
  children,
}: {
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2 rounded-md border border-zinc-200 p-6 dark:border-zinc-800">
      <p className="text-base font-medium text-zinc-900 dark:text-zinc-50">
        {title}
      </p>
      {children}
    </section>
  );
}
