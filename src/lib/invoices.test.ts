import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { closeDb, getDb } from "@/db";
import {
  invoiceItems as invoiceItemsTable,
  invoices as invoicesTable,
  users,
} from "@/db/schema";
import { createClient } from "@/lib/clients";
import { createDraftInvoice, listInvoices } from "@/lib/invoices";
import { createUser } from "@/lib/users";
import { invoiceInputSchema } from "@/lib/validation/invoices";

const PASSWORD = "x".repeat(12);
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const createdEmails: string[] = [];

function uniqueEmail(): string {
  const email = `t3i-${randomUUID()}@example.com`;
  createdEmails.push(email);
  return email;
}

async function newUser(): Promise<string> {
  const email = uniqueEmail();
  const result = await createUser({
    name: "T3 Invoices",
    email,
    password: PASSWORD,
  });
  if (!result.ok) throw new Error("test setup failed: could not create user");
  return result.user.id;
}

async function newClient(userId: string): Promise<{ id: string; name: string }> {
  const name = `Client ${randomUUID().slice(0, 8)}`;
  const client = await createClient(userId, { name });
  return { id: client.id, name };
}

function invoiceInput(clientId: string) {
  return {
    clientId,
    dueDate: "2030-01-31",
    taxRateBp: 1600,
    items: [
      { description: "API integration", qty: 2, unitPriceCents: 150000 },
      { description: "Design review", qty: 1, unitPriceCents: 45000 },
      { description: "Hosting retainer", qty: 3, unitPriceCents: 12500 },
    ],
  };
}

afterAll(async () => {
  // File-scope hooks run even when the suites below are skipped — never
  // require the DB here (review finding R3-dbless-test-hook-failure).
  if (!process.env.DATABASE_URL) return;

  const db = getDb();
  for (const email of createdEmails) {
    // Cascades to every client, invoice and line item created here.
    await db.delete(users).where(eq(users.email, email));
  }
  await closeDb();
});

// Integration tests — require DATABASE_URL (CI provisions Postgres 17).
describe.skipIf(!process.env.DATABASE_URL)("invoices domain", () => {
  it("creates a draft quote with line items and computed totals", async () => {
    const userId = await newUser();
    const client = await newClient(userId);

    const result = await createDraftInvoice(userId, invoiceInput(client.id));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const year = new Date().toISOString().slice(0, 4);
    expect(result.invoice).toMatchObject({
      number: `INV-${year}-1`,
      status: "draft",
      subtotalCents: 382500,
      taxCents: 61200,
      totalCents: 443700,
    });
    expect(result.invoice.publicToken).toMatch(UUID_PATTERN);

    const db = getDb();
    const [row] = await db
      .select()
      .from(invoicesTable)
      .where(eq(invoicesTable.id, result.invoice.id))
      .limit(1);

    expect(row.clientId).toBe(client.id);
    expect(row.status).toBe("draft");
    expect(row.issueDate).toBe(new Date().toISOString().slice(0, 10));
    expect(row.dueDate).toBe("2030-01-31");
    expect(row.taxRateBp).toBe(1600);
    expect(row.currency).toBe("MXN");
    expect(row.publicToken).toBe(result.invoice.publicToken);

    const items = await db
      .select()
      .from(invoiceItemsTable)
      .where(eq(invoiceItemsTable.invoiceId, result.invoice.id))
      .orderBy(invoiceItemsTable.position);

    expect(
      items.map((item) => [
        item.description,
        item.qty,
        item.unitPriceCents,
        item.position,
      ]),
    ).toEqual([
      ["API integration", 2, 150000, 0],
      ["Design review", 1, 45000, 1],
      ["Hosting retainer", 3, 12500, 2],
    ]);
  });

  it("sequences INV-{year}-{seq} per user, ignoring other users' counts", async () => {
    const a = await newUser();
    const b = await newUser();
    const clientA = await newClient(a);
    const clientB = await newClient(b);

    const first = await createDraftInvoice(a, invoiceInput(clientA.id));
    const other = await createDraftInvoice(b, invoiceInput(clientB.id));
    const second = await createDraftInvoice(a, invoiceInput(clientA.id));

    const year = new Date().toISOString().slice(0, 4);
    expect(first).toMatchObject({
      ok: true,
      invoice: { number: `INV-${year}-1` },
    });
    expect(other).toMatchObject({
      ok: true,
      invoice: { number: `INV-${year}-1` },
    });
    expect(second).toMatchObject({
      ok: true,
      invoice: { number: `INV-${year}-2` },
    });
  });

  it("retries once with an incremented seq on a unique-number collision", async () => {
    const userId = await newUser();
    const client = await newClient(userId);
    const year = new Date().toISOString().slice(0, 4);

    // Seed a gap: count+1 (INV-…-3) is already taken, so the first
    // attempt violates invoices_user_number_uq and the retry must take 4.
    const db = getDb();
    const seed = (seq: number) =>
      db.insert(invoicesTable).values({
        userId,
        clientId: client.id,
        number: `INV-${year}-${seq}`,
        status: "draft",
        issueDate: "2030-01-01",
        dueDate: "2030-01-31",
        subtotalCents: 0,
        taxRateBp: 0,
        taxCents: 0,
        totalCents: 0,
        publicToken: randomUUID(),
      });

    await seed(1);
    await seed(3);

    const result = await createDraftInvoice(userId, invoiceInput(client.id));
    expect(result).toMatchObject({
      ok: true,
      invoice: { number: `INV-${year}-4` },
    });
  });

  it("rejects a clientId the user does not own and stores nothing", async () => {
    const owner = await newUser();
    const intruder = await newUser();
    const foreignClient = await newClient(intruder);

    const result = await createDraftInvoice(owner, invoiceInput(foreignClient.id));
    expect(result).toEqual({ ok: false, reason: "client_not_found" });

    const db = getDb();
    const rows = await db
      .select()
      .from(invoicesTable)
      .where(eq(invoicesTable.userId, owner));
    expect(rows).toHaveLength(0);
  });

  it("lists invoices with client names, newest first", async () => {
    const userId = await newUser();
    const client = await newClient(userId);
    await createDraftInvoice(userId, invoiceInput(client.id));
    await createDraftInvoice(userId, invoiceInput(client.id));

    const rows = await listInvoices(userId);
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.clientName === client.name)).toBe(true);
    expect(rows[0].number).toMatch(/-2$/);
    expect(rows[1].number).toMatch(/-1$/);
    expect(rows[0].status).toBe("draft");
    expect(rows[0].totalCents).toBe(443700);
  });
});

describe("invoice input validation", () => {
  const valid = {
    clientId: "1b0e6b34-8f4e-4a52-9f6e-3d2b1a0c9d11",
    dueDate: "2030-01-31",
    items: [{ description: "Consulting", qty: 1, unitPriceCents: 10000 }],
  };

  it("accepts a minimal invoice and defaults the tax rate to 16% IVA", () => {
    const parsed = invoiceInputSchema.safeParse(valid);
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.taxRateBp).toBe(1600);
  });

  it("accepts the tax rate boundaries 0 and 10000 basis points", () => {
    expect(invoiceInputSchema.safeParse({ ...valid, taxRateBp: 0 }).success).toBe(
      true,
    );
    expect(
      invoiceInputSchema.safeParse({ ...valid, taxRateBp: 10000 }).success,
    ).toBe(true);
  });

  it("rejects a non-uuid clientId and an invalid due date", () => {
    expect(
      invoiceInputSchema.safeParse({ ...valid, clientId: "not-a-uuid" })
        .success,
    ).toBe(false);
    expect(
      invoiceInputSchema.safeParse({ ...valid, dueDate: "31/01/2030" })
        .success,
    ).toBe(false);
  });

  it("rejects qty outside 1..10000 and fractional qty", () => {
    expect(
      invoiceInputSchema.safeParse({
        ...valid,
        items: [{ description: "X", qty: 0, unitPriceCents: 100 }],
      }).success,
    ).toBe(false);
    expect(
      invoiceInputSchema.safeParse({
        ...valid,
        items: [{ description: "X", qty: 10001, unitPriceCents: 100 }],
      }).success,
    ).toBe(false);
    expect(
      invoiceInputSchema.safeParse({
        ...valid,
        items: [{ description: "X", qty: 1.5, unitPriceCents: 100 }],
      }).success,
    ).toBe(false);
  });

  it("rejects unit price cents outside 0..10,000,000", () => {
    expect(
      invoiceInputSchema.safeParse({
        ...valid,
        items: [{ description: "X", qty: 1, unitPriceCents: -1 }],
      }).success,
    ).toBe(false);
    expect(
      invoiceInputSchema.safeParse({
        ...valid,
        items: [{ description: "X", qty: 1, unitPriceCents: 10_000_001 }],
      }).success,
    ).toBe(false);
  });

  it("rejects taxRateBp outside 0..10000 basis points", () => {
    expect(
      invoiceInputSchema.safeParse({ ...valid, taxRateBp: -1 }).success,
    ).toBe(false);
    expect(
      invoiceInputSchema.safeParse({ ...valid, taxRateBp: 10001 }).success,
    ).toBe(false);
  });

  it("rejects a blank description and an over-long one", () => {
    expect(
      invoiceInputSchema.safeParse({
        ...valid,
        items: [{ description: "   ", qty: 1, unitPriceCents: 100 }],
      }).success,
    ).toBe(false);
    expect(
      invoiceInputSchema.safeParse({
        ...valid,
        items: [{ description: "x".repeat(201), qty: 1, unitPriceCents: 100 }],
      }).success,
    ).toBe(false);
  });
});
