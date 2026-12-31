"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getPublicInvoiceByToken } from "@/lib/invoices";
import { insertPendingPayment } from "@/lib/payments";
import { getStripe } from "@/lib/stripe";

/**
 * Public pay action (T5) — no session and no ownership checks: the
 * opaque public token IS the capability. Every failure mode surfaces as
 * a redirect back to the page with an error code, so the page renders a
 * state instead of the action crashing.
 */

/** redirect() throws a digest error that must pass through catch blocks. */
function isNextRedirect(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof (error as { digest?: unknown }).digest === "string" &&
    (error as { digest: string }).digest.startsWith("NEXT_REDIRECT")
  );
}

export async function payAction(formData: FormData): Promise<void> {
  const token = String(formData.get("token") ?? "");

  const invoice = await getPublicInvoiceByToken(token);
  if (!invoice || (invoice.status !== "sent" && invoice.status !== "overdue")) {
    redirect(`/pay/${token}?error=unavailable`);
  }

  const stripe = getStripe();
  if (!stripe) {
    // No STRIPE_SECRET_KEY on this deployment: a state, never a crash.
    redirect(`/pay/${token}?error=not_configured`);
  }

  // Money reaches Stripe as integer cents in the invoice's currency
  // (MXN — src/lib/money.ts); Stripe expects lowercase ISO codes.
  // Line items are the pre-tax items PLUS an explicit IVA line, so the
  // charged sum is exactly invoice.totalCents — never the bare subtotal.
  const lineItems = invoice.items.map((item) => ({
    // Every line is a single billed amount (no qty): Stripe requires the
    // quantity field, so it is always 1.
    quantity: 1,
    price_data: {
      currency: invoice.currency.toLowerCase(),
      unit_amount: item.unitPriceCents,
      product_data: { name: item.description },
    },
  }));

  if (invoice.taxCents > 0) {
    lineItems.push({
      quantity: 1,
      price_data: {
        currency: invoice.currency.toLowerCase(),
        unit_amount: invoice.taxCents,
        product_data: { name: `IVA (${invoice.taxRateBp / 100}%)` },
      },
    });
  }

  try {
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      line_items: lineItems,
      metadata: { invoiceToken: token },
      success_url: `${await requestOrigin()}/pay/${token}?status=success`,
      cancel_url: `${await requestOrigin()}/pay/${token}?status=cancelled`,
    });

    if (!session.url) {
      redirect(`/pay/${token}?error=unavailable`);
    }

    // Reserve the pending payments row keyed by the session before the
    // redirect, so a completed webhook always finds its stripe_session_id.
    await insertPendingPayment({
      invoiceId: invoice.id,
      stripeSessionId: session.id,
      amountCents: invoice.totalCents,
    });

    redirect(session.url);
  } catch (error) {
    // A transient Stripe 5xx or a database fault must surface as a
    // state, never an unhandled exception on a public action.
    if (isNextRedirect(error)) throw error;
    redirect(`/pay/${token}?error=payment_failed`);
  }
}

/** Absolute origin of this request, for Stripe's return URLs. */
async function requestOrigin(): Promise<string> {
  const headerList = await headers();
  const host =
    headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "localhost:3000";
  const forwardedProto = headerList.get("x-forwarded-proto");
  const proto =
    forwardedProto ??
    (host.startsWith("localhost") || host.startsWith("127.0.0.1")
      ? "http"
      : "https");

  return `${proto}://${host}`;
}
