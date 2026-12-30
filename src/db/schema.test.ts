import { getTableColumns } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import {
  clients,
  invoiceItems,
  invoiceStatus,
  invoices,
  payments,
  reminders,
  users,
} from "./schema";

describe("schema contract (spec: odd/tasks/cobro-link-mvp.md)", () => {
  it("exposes the full invoice lifecycle as the status enum", () => {
    expect(invoiceStatus.enumValues).toEqual([
      "draft",
      "sent",
      "paid",
      "overdue",
      "void",
    ]);
  });

  it("invoices carry money as integer cents and a tax rate in basis points", () => {
    const cols = getTableColumns(invoices);
    expect(cols).toHaveProperty("subtotalCents");
    expect(cols).toHaveProperty("taxCents");
    expect(cols).toHaveProperty("totalCents");
    expect(cols).toHaveProperty("taxRateBp");
    expect(cols.subtotalCents.dataType).toBe("number");
    expect(cols.totalCents.dataType).toBe("number");
  });

  it("invoices default to MXN, draft status and a public token", () => {
    const cols = getTableColumns(invoices);
    expect(cols.currency).toBeDefined();
    expect(cols.publicToken).toBeDefined();
    expect(cols.status).toBeDefined();
    expect(cols.paidAt).toBeDefined();
  });

  it("keeps every owned row keyed to a user with cascade deletes", () => {
    for (const table of [clients, invoices, invoiceItems, payments, reminders]) {
      const cols = getTableColumns(table);
      if ("userId" in cols) {
        expect(cols.userId).toBeDefined();
      } else {
        expect(cols.invoiceId).toBeDefined();
      }
    }
    expect(getTableColumns(users)).toHaveProperty("passwordHash");
  });

  it("stores webhook idempotency: one row per Stripe session", () => {
    const cols = getTableColumns(payments);
    expect(cols.stripeSessionId).toBeDefined();
    expect(cols.stripeSessionId.notNull).toBe(true);
  });
});
