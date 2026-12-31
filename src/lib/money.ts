/**
 * Pure money math for cobro-link — integer cents only, never floats for
 * stored values. Line amounts are TAX-INCLUSIVE: the freelancer enters
 * what the client pays for that line (IVA already included), and the
 * net (subtotal contribution) is derived backwards per line, rounded
 * half-up to the nearest cent; the tax is what remains, so
 * subtotal + tax always equals the total exactly, with no rounding
 * drift.
 *
 * Input validation (at least one line item, amountCents ≥ 0,
 * 0 ≤ taxRateBp ≤ 10 000) lives in src/lib/validation/invoices.ts —
 * these functions trust their caller.
 */

export type MoneyItem = {
  /** The full tax-inclusive amount for this line. */
  amountCents: number;
};

export type Totals = {
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
};

/** Default Mexican IVA: 1600 basis points = 16%. */
export const DEFAULT_TAX_RATE_BP = 1600;

/** Round half up: 0.5 → 1, 0.4 → 0. Exact for non-negative cents math. */
function roundHalfUp(value: number): number {
  return Math.floor(value + 0.5);
}

/**
 * The net (pre-tax) value of one tax-inclusive line amount:
 * roundHalfUp(amountCents * 10000 / (10000 + taxRateBp)).
 */
function netFromAmountCents(amountCents: number, taxRateBp: number): number {
  return roundHalfUp((amountCents * 10_000) / (10_000 + taxRateBp));
}

export function computeTotals(
  items: MoneyItem[],
  taxRateBp: number = DEFAULT_TAX_RATE_BP,
): Totals {
  const totalCents = items.reduce((sum, item) => sum + item.amountCents, 0);

  // Each line's net is derived and rounded per line, then summed —
  // so tax = total - subtotal is exact by construction.
  const subtotalCents = items.reduce(
    (sum, item) => sum + netFromAmountCents(item.amountCents, taxRateBp),
    0,
  );

  return { subtotalCents, taxCents: totalCents - subtotalCents, totalCents };
}

/**
 * Presentation helper: integer cents → a display string such as
 * "MXN $13,920.00" — currency code, a space, "$", and the grouped
 * amount with exactly two decimals.
 */
export function formatMoney(cents: number, currency: string = "MXN"): string {
  const amount = (cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${currency} $${amount}`;
}
