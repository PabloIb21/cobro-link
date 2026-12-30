import Stripe from "stripe";

/**
 * Stripe client access (T5). The SDK is instantiated lazily and only
 * when STRIPE_SECRET_KEY is set — so a deployment without Stripe keys
 * (CI, local dev, `next build` page-data collection) never touches the
 * API and the pay flow degrades to a "payments not configured" state
 * instead of crashing.
 *
 * Secrets come from the environment only; they never live in code,
 * tests or fixtures. `new Stripe(key)` pins the SDK's current default
 * API version (stripe-node v23 conventions).
 */

let instance: Stripe | undefined;

/** Returns the Stripe client, or null when payments are not configured. */
export function getStripe(): Stripe | null {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) return null;

  instance ??= new Stripe(secretKey);
  return instance;
}
