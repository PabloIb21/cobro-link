import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { closeDb, getDb } from "@/db";
import {
  invoices as invoicesTable,
  payments as paymentsTable,
  users,
  type InvoiceStatus,
} from "@/db/schema";
import { createClient } from "@/lib/clients";
import { createDraftInvoice } from "@/lib/invoices";
import { computeTotals } from "@/lib/money";
import {
  buildCheckoutLineItems,
  insertPendingPayment,
  processCheckoutCompleted,
} from "@/lib/payments";
import { createUser } from "@/lib/users";

const PASSWORD = "x".repeat(12);
const TOTAL_CENTS = 382500; // the invoiceInput fixture below: the sum of
// its three tax-inclusive amounts at 16% IVA (see computeTotals).

const createdEmails: string[] = [];

function uniqueEmail(): string {
  const email = `t5p-${randomUUID()}@example.com`;
  createdEmails.push(email);
  return email;
}

/**
 * A settled-invoice fixture: draft-created through the domain, then set
 * directly to the source status the webhook can meet (the domain itself
 * never mints `paid`/`void` rows).
 */
async function seedInvoice(
  status: InvoiceStatus,
): Promise<{ id: string; publicToken: string }> {
  const email = uniqueEmail();
  const created = await createUser({
    name: "T5 Payments",
    email,
    password: PASSWORD,
  });
  if (!created.ok) throw new Error("test setup failed: could not create user");

  const client = await createClient(created.user.id, {
    name: `Client ${randomUUID().slice(0, 8)}`,
  });
  const invoice = await createDraftInvoice(
    created.user.id,
    invoiceInput(client.id),
  );
  if (!invoice.ok) throw new Error("test setup failed: could not create invoice");

  const db = getDb();
  await db
    .update(invoicesTable)
    .set({ status })
    .where(eq(invoicesTable.id, invoice.invoice.id));

  return { id: invoice.invoice.id, publicToken: invoice.invoice.publicToken };
}

async function readInvoice(invoiceId: string) {
  const db = getDb();
  const [row] = await db
    .select({
      status: invoicesTable.status,
      paidAt: invoicesTable.paidAt,
    })
    .from(invoicesTable)
    .where(eq(invoicesTable.id, invoiceId))
    .limit(1);
  return row;
}

function invoiceInput(clientId: string) {
  return {
    clientId,
    dueDate: "2030-01-31",
    taxRateBp: 1600,
    items: [
      { description: "API integration", amountCents: 300000 },
      { description: "Design review", amountCents: 45000 },
      { description: "Hosting retainer", amountCents: 37500 },
    ],
  };
}

afterAll(async () => {
  // File-scope hooks run even when the suite below is skipped — never
  // require the DB here (review finding R3-dbless-test-hook-failure).
  if (!process.env.DATABASE_URL) return;

  const db = getDb();
  for (const email of createdEmails) {
    // Cascades to every client, invoice, item and payment row made here.
    await db.delete(users).where(eq(users.email, email));
  }
  await closeDb();
});

describe("checkout line composition", () => {
  it("charges each line's tax-inclusive amount at quantity 1 with no separate IVA row", () => {
    const items = [
      { description: "Design work", amountCents: 696000 },
      { description: "Hosting", amountCents: 464000 },
    ];

    const lineItems = buildCheckoutLineItems({ currency: "MXN", items });

    expect(lineItems).toEqual([
      {
        quantity: 1,
        price_data: {
          currency: "mxn",
          unit_amount: 696000,
          product_data: { name: "Design work" },
        },
      },
      {
        quantity: 1,
        price_data: {
          currency: "mxn",
          unit_amount: 464000,
          product_data: { name: "Hosting" },
        },
      },
    ]);

    // The amounts already include IVA: no separate tax line item.
    expect(
      lineItems.some((line) =>
        line.price_data.product_data.name.includes("IVA"),
      ),
    ).toBe(false);

    // The charged sum is exactly the invoice's total — nothing added,
    // nothing rounded.
    const charged = lineItems.reduce(
      (sum, line) => sum + line.price_data.unit_amount * line.quantity,
      0,
    );
    expect(charged).toBe(computeTotals(items, 1600).totalCents);
  });
});

// Integration tests — require DATABASE_URL (CI provisions Postgres 17).
// processCheckoutCompleted is pure + DB: no Stripe API is ever called.
describe.skipIf(!process.env.DATABASE_URL)("payments domain", () => {
  it("completes a payment the pay action reserved as pending (the production path)", async () => {
    const invoice = await seedInvoice("sent");
    const sessionId = `cs_test_${randomUUID()}`;

    // payAction reserves the row before redirecting to Stripe.
    await insertPendingPayment({
      invoiceId: invoice.id,
      stripeSessionId: sessionId,
      amountCents: TOTAL_CENTS,
    });

    // The webhook delivery must COMPLETE the reservation, not no-op it.
    expect(
      await processCheckoutCompleted({
        id: sessionId,
        invoiceToken: invoice.publicToken,
        amountCents: TOTAL_CENTS,
      }),
    ).toEqual({ ok: true, settled: true });

    const db = getDb();
    const [row] = await db
      .select()
      .from(paymentsTable)
      .where(eq(paymentsTable.stripeSessionId, sessionId));

    expect(row).toMatchObject({
      invoiceId: invoice.id,
      amountCents: TOTAL_CENTS,
      status: "completed",
    });

    expect((await readInvoice(invoice.id)).status).toBe("paid");
  });

  it("settles a sent invoice exactly once across duplicate webhook deliveries", async () => {
    const invoice = await seedInvoice("sent");
    const payload = {
      id: `cs_test_${randomUUID()}`,
      invoiceToken: invoice.publicToken,
      amountCents: TOTAL_CENTS,
    };

    // First delivery: records the payment and flips sent → paid.
    expect(await processCheckoutCompleted(payload)).toEqual({
      ok: true,
      settled: true,
    });

    // Duplicate delivery of the same event: nothing changes.
    expect(await processCheckoutCompleted(payload)).toEqual({
      ok: true,
      settled: false,
    });

    const db = getDb();
    const rows = await db
      .select()
      .from(paymentsTable)
      .where(eq(paymentsTable.stripeSessionId, payload.id));

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      invoiceId: invoice.id,
      amountCents: TOTAL_CENTS,
      status: "completed",
    });

    expect(await readInvoice(invoice.id)).toMatchObject({
      status: "paid",
      paidAt: expect.any(Date),
    });
  });

  it("never flips a draft invoice to paid", async () => {
    const invoice = await seedInvoice("draft");

    const result = await processCheckoutCompleted({
      id: `cs_test_${randomUUID()}`,
      invoiceToken: invoice.publicToken,
      amountCents: TOTAL_CENTS,
    });

    // The money movement is recorded, but only the webhook-legal source
    // statuses (`sent`/`overdue`) may settle — a draft never flips.
    expect(result).toEqual({ ok: true, settled: false });
    expect(await readInvoice(invoice.id)).toEqual({
      status: "draft",
      paidAt: null,
    });
  });

  it("never flips a void invoice to paid", async () => {
    const invoice = await seedInvoice("void");

    const result = await processCheckoutCompleted({
      id: `cs_test_${randomUUID()}`,
      invoiceToken: invoice.publicToken,
      amountCents: TOTAL_CENTS,
    });

    expect(result).toEqual({ ok: true, settled: false });
    expect(await readInvoice(invoice.id)).toEqual({
      status: "void",
      paidAt: null,
    });
  });

  it("answers not_found for an unknown token and records nothing", async () => {
    const before = await getDb().select().from(paymentsTable);

    expect(
      await processCheckoutCompleted({
        id: `cs_test_${randomUUID()}`,
        invoiceToken: randomUUID(),
        amountCents: TOTAL_CENTS,
      }),
    ).toEqual({ ok: false, reason: "not_found" });

    const after = await getDb().select().from(paymentsTable);
    expect(after).toHaveLength(before.length);
  });
});
