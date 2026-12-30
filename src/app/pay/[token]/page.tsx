import { Suspense } from "react";

import { payAction } from "./actions";
import { getPublicInvoiceByToken } from "@/lib/invoices";
import { formatMoney } from "@/lib/money";

/** Post-redirect states from payAction and Stripe's return URLs. */
const NOTICES: Record<string, string> = {
  success:
    "Payment received — Stripe is confirming it and the invoice will be marked paid automatically.",
  cancelled: "Payment cancelled. You can pay any time from this same link.",
  not_configured:
    "Payments are not configured on this deployment yet. Please try again later.",
  unavailable:
    "This invoice cannot be paid right now — refresh to see its current state.",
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
      <header>
        <p className="font-mono text-sm uppercase tracking-widest text-zinc-500 dark:text-zinc-400">
          cobro-link
        </p>
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          Pay your invoice
        </h1>
      </header>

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
        // A draft is a private quote: confirm the link works, reveal
        // nothing (no amounts, no items) until the owner sends it.
        <Card title="This invoice is not available yet.">
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            The sender has not issued it for payment. Check back later.
          </p>
        </Card>
      )}

      {invoice?.status === "paid" && (
        <Card title="This invoice has already been paid — thank you!" />
      )}

      {invoice?.status === "void" && (
        <Card title="This invoice is no longer active." />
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
  return (
    <section className="flex flex-col gap-4 rounded-md border border-zinc-200 p-6 dark:border-zinc-800">
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-mono text-sm text-zinc-900 dark:text-zinc-50">
          {invoice.number}
        </p>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {invoice.clientName} · issued {invoice.issueDate} · due{" "}
          {invoice.dueDate}
        </p>
      </div>

      <ul className="flex flex-col gap-1 border-y border-zinc-200 py-3 text-sm dark:border-zinc-800">
        {invoice.items.map((item) => (
          <li
            key={item.description}
            className="flex justify-between gap-3 text-zinc-700 dark:text-zinc-300"
          >
            <span>
              {item.description} × {item.qty}
            </span>
            <span className="font-mono">
              {formatMoney(item.qty * item.unitPriceCents, invoice.currency)}
            </span>
          </li>
        ))}
      </ul>

      <dl className="flex flex-col gap-1 text-sm text-zinc-600 dark:text-zinc-400">
        <div className="flex justify-between">
          <dt>Subtotal</dt>
          <dd className="font-mono">
            {formatMoney(invoice.subtotalCents, invoice.currency)}
          </dd>
        </div>
        <div className="flex justify-between">
          <dt>Tax</dt>
          <dd className="font-mono">
            {formatMoney(invoice.taxCents, invoice.currency)}
          </dd>
        </div>
        <div className="flex justify-between text-base font-medium text-zinc-900 dark:text-zinc-50">
          <dt>Total</dt>
          <dd className="font-mono">
            {formatMoney(invoice.totalCents, invoice.currency)}
          </dd>
        </div>
      </dl>

      <form action={payAction} className="mt-2">
        <input type="hidden" name="token" value={token} />
        <button
          type="submit"
          className="w-full rounded-md bg-zinc-900 px-4 py-2.5 text-base font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
        >
          Pay {formatMoney(invoice.totalCents, invoice.currency)}
        </button>
      </form>
      <p className="text-center text-xs text-zinc-500 dark:text-zinc-400">
        Secure checkout with Stripe · test mode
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
