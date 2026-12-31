import { eq } from "drizzle-orm";

import { getDb } from "@/db";
import { invoices, payments } from "@/db/schema";
import { markPaidByToken } from "@/lib/invoices";

/**
 * Payments domain logic (T5). No Stripe SDK and no Next.js imports here:
 * processCheckoutCompleted is a PURE function of its payload + database,
 * so the webhook's correctness — idempotency and the paid transition —
 * is fully testable without any Stripe API call. The webhook route
 * (src/app/api/stripe/webhook/route.ts) owns signature verification and
 * field mapping; this module owns what a verified event does.
 */

/** Verified fields of a `checkout.session.completed` event. */
export type CheckoutCompletedPayload = {
  /** Stripe Checkout Session id — the idempotency key. */
  id: string;
  /** Our metadata field: the invoice's public payment token. */
  invoiceToken: string;
  /** `amount_total` from Stripe, integer cents (MXN). */
  amountCents: number;
};

export type ProcessCheckoutCompletedResult =
  | { ok: true; settled: boolean }
  | { ok: false; reason: "not_found" };

/**
 * Records a completed Checkout Session and settles its invoice.
 *
 * Idempotency is structural, not procedural:
 * 1. The insert targets the unique index on stripe_session_id with
 *    ON CONFLICT DO NOTHING — a duplicate delivery inserts nothing.
 * 2. markPaidByToken is still attempted on every delivery (a first one
 *    that crashed between insert and transition must be recoverable by
 *    Stripe's retry); it is a compare-and-swap, so a replay against an
 *    already-paid invoice is a no-op, and a draft/void invoice never
 *    flips.
 */
export async function processCheckoutCompleted(
  payload: CheckoutCompletedPayload,
): Promise<ProcessCheckoutCompletedResult> {
  const db = getDb();

  const [invoice] = await db
    .select({ id: invoices.id })
    .from(invoices)
    .where(eq(invoices.publicToken, payload.invoiceToken))
    .limit(1);

  if (!invoice) return { ok: false, reason: "not_found" };

  await db
    .insert(payments)
    .values({
      invoiceId: invoice.id,
      stripeSessionId: payload.id,
      amountCents: payload.amountCents,
      status: "completed",
    })
    // The pay action reserves this row as `pending` before the redirect;
    // a completed delivery must COMPLETE that reservation — a plain
    // DO NOTHING would leave every reserved payment pending forever.
    // The upsert also persists Stripe's reported amount. A duplicate
    // delivery re-applies identical values (idempotent).
    .onConflictDoUpdate({
      target: payments.stripeSessionId,
      set: {
        status: "completed",
        amountCents: payload.amountCents,
      },
    });

  const transition = await markPaidByToken(payload.invoiceToken);

  return { ok: true, settled: transition.ok };
}

/**
 * The Stripe Checkout line-item shape for one invoice line — a plain
 * object (no Stripe SDK types here), exactly what sessions.create
 * receives as line_items entries.
 */
export type CheckoutLineItem = {
  /** Stripe requires the quantity field; every line is a single
   * billed amount, so it is always 1. */
  quantity: number;
  price_data: {
    currency: string;
    unit_amount: number;
    product_data: { name: string };
  };
};

/**
 * Composes the Stripe Checkout line items for an invoice. Line amounts
 * are tax-inclusive (the amounts already include IVA), so every line
 * maps to its full amount at quantity 1 and the charged sum equals
 * invoice.totalCents exactly — there is no separate IVA line item.
 */
export function buildCheckoutLineItems(invoice: {
  currency: string;
  items: Array<{ description: string; amountCents: number }>;
}): CheckoutLineItem[] {
  return invoice.items.map((item) => ({
    quantity: 1,
    price_data: {
      // Stripe expects lowercase ISO currency codes.
      currency: invoice.currency.toLowerCase(),
      unit_amount: item.amountCents,
      product_data: { name: item.description },
    },
  }));
}

/**
 * Pay-page side of the flow: reserve a pending payments row keyed by
 * the Checkout Session before the client is redirected to Stripe, so a
 * completed session always lands on an existing (unique) stripe_session_id.
 * The unique index makes a double-submit of the same session a no-op.
 */
export async function insertPendingPayment(input: {
  invoiceId: string;
  stripeSessionId: string;
  amountCents: number;
}): Promise<void> {
  const db = getDb();
  await db
    .insert(payments)
    .values({
      invoiceId: input.invoiceId,
      stripeSessionId: input.stripeSessionId,
      amountCents: input.amountCents,
      status: "pending",
    })
    .onConflictDoNothing({ target: payments.stripeSessionId });
}
