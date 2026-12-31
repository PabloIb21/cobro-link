/**
 * Pure money math for cobro-link — integer cents only, never floats for
 * stored values. The single permitted non-integer intermediate (the tax
 * rate product) is rounded half-up to the nearest cent before anything
 * is stored or summed.
 *
 * Input validation (at least one line item, qty ≥ 1, unitPriceCents ≥ 0,
 * 0 ≤ taxRateBp ≤ 10 000) lives in src/lib/validation/invoices.ts —
 * these functions trust their caller.
 */

export type MoneyItem = {
  qty: number;
  unitPriceCents: number;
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

export function computeTotals(
  items: MoneyItem[],
  taxRateBp: number = DEFAULT_TAX_RATE_BP,
): Totals {
  const subtotalCents = items.reduce(
    (sum, item) => sum + item.qty * item.unitPriceCents,
    0,
  );

  const taxCents = roundHalfUp((subtotalCents * taxRateBp) / 10_000);

  return { subtotalCents, taxCents, totalCents: subtotalCents + taxCents };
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
