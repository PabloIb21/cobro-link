import type Stripe from "stripe";

import { processCheckoutCompleted } from "@/lib/payments";
import { getStripe } from "@/lib/stripe";

/**
 * Stripe webhook (T5) — a thin shell by design: signature verification
 * and field mapping live here; everything a verified event does lives in
 * the pure, DB-backed processCheckoutCompleted (src/lib/payments.ts),
 * which is covered by tests without touching the Stripe API.
 *
 * POST only: unexported methods answer 405 automatically.
 */
export async function POST(request: Request): Promise<Response> {
  const stripe = getStripe();
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!stripe || !webhookSecret) {
    return new Response("Stripe webhook is not configured.", { status: 503 });
  }

  // The raw body is required for signature verification — never parsed
  // and re-serialized.
  const payload = await request.text();
  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return new Response("Missing stripe-signature header.", { status: 400 });
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(payload, signature, webhookSecret);
  } catch {
    // Verification failure: reject, and echo no signature detail.
    return new Response("Invalid webhook signature.", { status: 400 });
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    // The result is idempotent by construction (payments.stripe_session_id
    // unique + CAS transition), so any outcome is acknowledged alike.
    await processCheckoutCompleted({
      id: session.id,
      invoiceToken: session.metadata?.invoiceToken ?? "",
      amountCents: session.amount_total ?? 0,
    });
  }
  // Unknown event types are acknowledged without action.

  return Response.json({ received: true });
}
