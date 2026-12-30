import { describe, expect, it } from "vitest";

// Deliberately imported before src/lib/money.ts exists (test-first):
// every case below must fail until computeTotals is implemented.
import { computeTotals, DEFAULT_TAX_RATE_BP } from "@/lib/money";
import { invoiceInputSchema } from "@/lib/validation/invoices";

describe("computeTotals", () => {
  it("computes a single-item subtotal from qty × unit price", () => {
    expect(computeTotals([{ qty: 3, unitPriceCents: 12500 }], 0)).toEqual({
      subtotalCents: 37500,
      taxCents: 0,
      totalCents: 37500,
    });
  });

  it("sums a multi-item subtotal", () => {
    const totals = computeTotals(
      [
        { qty: 2, unitPriceCents: 150000 },
        { qty: 1, unitPriceCents: 45000 },
        { qty: 3, unitPriceCents: 12500 },
      ],
      0,
    );
    expect(totals.subtotalCents).toBe(382500);
  });

  it("rounds tax half-up at an exact .5 cent (and down below it)", () => {
    // 5% of 10 cents = 0.5 cents → rounds UP to 1.
    expect(computeTotals([{ qty: 1, unitPriceCents: 10 }], 500).taxCents).toBe(
      1,
    );
    // 4% of 10 cents = 0.4 cents → rounds DOWN to 0.
    expect(computeTotals([{ qty: 1, unitPriceCents: 10 }], 400).taxCents).toBe(
      0,
    );
  });

  it("applies a zero tax rate without changing the total", () => {
    expect(computeTotals([{ qty: 2, unitPriceCents: 9999 }], 0)).toEqual({
      subtotalCents: 19998,
      taxCents: 0,
      totalCents: 19998,
    });
  });

  it("defaults to 16% IVA when no tax rate is passed", () => {
    expect(DEFAULT_TAX_RATE_BP).toBe(1600);
    expect(computeTotals([{ qty: 1, unitPriceCents: 10000 }])).toEqual({
      subtotalCents: 10000,
      taxCents: 1600,
      totalCents: 11600,
    });
  });

  it("computes a realistic 3-item invoice with 16% IVA", () => {
    const totals = computeTotals(
      [
        { qty: 2, unitPriceCents: 150000 }, // $3,000.00
        { qty: 1, unitPriceCents: 45000 }, // $450.00
        { qty: 3, unitPriceCents: 12500 }, // $375.00
      ],
      1600,
    );
    expect(totals).toEqual({
      subtotalCents: 382500,
      taxCents: 61200,
      totalCents: 443700,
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
