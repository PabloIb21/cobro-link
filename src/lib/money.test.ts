import { describe, expect, it } from "vitest";

import { computeTotals, DEFAULT_TAX_RATE_BP } from "@/lib/money";
import { invoiceInputSchema } from "@/lib/validation/invoices";

describe("computeTotals (tax-inclusive amounts)", () => {
  it("derives the net and tax backwards from a 16% tax-inclusive amount", () => {
    // $6,960.00 with IVA included: net $6,000.00, IVA $960.00.
    expect(computeTotals([{ amountCents: 696000 }], 1600)).toEqual({
      subtotalCents: 600000,
      taxCents: 96000,
      totalCents: 696000,
    });
  });

  it("derives the net from a smaller tax-inclusive amount", () => {
    // $1,160.00 with IVA included: net $1,000.00, IVA $160.00.
    expect(computeTotals([{ amountCents: 116000 }], 1600)).toEqual({
      subtotalCents: 100000,
      taxCents: 16000,
      totalCents: 116000,
    });
  });

  it("rounds the per-line net half-up when the division is not exact", () => {
    // $1.00 with IVA included: net roundHalfUp(100*10000/11600) = 86.
    expect(computeTotals([{ amountCents: 100 }], 1600)).toEqual({
      subtotalCents: 86,
      taxCents: 14,
      totalCents: 100,
    });
  });

  it("keeps the exact net when the amount divides cleanly", () => {
    // 31320*10000/11600 = 27000 exact: net $270.00, IVA $43.20.
    expect(computeTotals([{ amountCents: 31320 }], 1600)).toEqual({
      subtotalCents: 27000,
      taxCents: 4320,
      totalCents: 31320,
    });
  });

  it("treats a 0% tax rate as net = amount, tax = 0", () => {
    expect(computeTotals([{ amountCents: 19998 }], 0)).toEqual({
      subtotalCents: 19998,
      taxCents: 0,
      totalCents: 19998,
    });
  });

  it("sums per-line nets across a multi-item invoice", () => {
    // Nets are computed per line, then summed: tax = total - subtotal
    // is exact by construction, never re-rounded from the sum.
    expect(
      computeTotals(
        [
          { amountCents: 696000 }, // net 600000
          { amountCents: 116000 }, // net 100000
        ],
        1600,
      ),
    ).toEqual({
      subtotalCents: 700000,
      taxCents: 112000,
      totalCents: 812000,
    });
  });

  it("defaults to 16% IVA when no tax rate is passed", () => {
    expect(DEFAULT_TAX_RATE_BP).toBe(1600);
    // 10000*10000/11600 = 8620.68... → net 8621, tax 1379.
    expect(computeTotals([{ amountCents: 10000 }])).toEqual({
      subtotalCents: 8621,
      taxCents: 1379,
      totalCents: 10000,
    });
  });

  it("does not reject an empty item list — min-1 is validation's job", () => {
    expect(computeTotals([], 1600)).toEqual({
      subtotalCents: 0,
      taxCents: 0,
      totalCents: 0,
    });
  });
});

describe("empty-items rejection lives in validation, not money", () => {
  it("rejects an empty items array at the invoice schema", () => {
    const parsed = invoiceInputSchema.safeParse({
      clientId: "0b7e2f2a-1111-4222-8333-444455556666",
      dueDate: "2030-01-31",
      taxRateBp: 1600,
      items: [],
    });
    expect(parsed.success).toBe(false);
  });
});
