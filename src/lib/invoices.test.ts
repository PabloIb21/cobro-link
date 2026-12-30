import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { Client } from "pg";
import { afterAll, describe, expect, it } from "vitest";

import { closeDb, getDb } from "@/db";
import {
  invoiceItems as invoiceItemsTable,
  invoices as invoicesTable,
  users,
  type InvoiceStatus,
} from "@/db/schema";
import { createClient } from "@/lib/clients";
import {
  createDraftInvoice,
  getPublicInvoiceByToken,
  listInvoices,
  markAllOverdue,
  markPaidByToken,
  sendInvoice,
  voidInvoice,
} from "@/lib/invoices";
import { createUser } from "@/lib/users";
import { invoiceInputSchema } from "@/lib/validation/invoices";

const PASSWORD = "x".repeat(12);
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Must stay identical to SWEEP_LOCK_KEY in reminders.test.ts. */
const SWEEP_LOCK_KEY = 626626;

/**
 * markAllOverdue is cron-wide: it flips every `sent` invoice past due.
 * reminders.test.ts sweeps the same table from a parallel test file, so
 * the sweep tests here (and every sweep there) hold this session
 * advisory lock — the two files can never flip each other's fixtures
 * between a seed and its sweep.
 */
async function withSweepLock<T>(fn: () => Promise<T>): Promise<T> {
  const conn = new Client({ connectionString: process.env.DATABASE_URL });
  await conn.connect();
  try {
    await conn.query("SELECT pg_advisory_lock($1)", [SWEEP_LOCK_KEY]);
    return await fn();
  } finally {
    await conn.query("SELECT pg_advisory_unlock($1)", [SWEEP_LOCK_KEY]);
    await conn.end();
  }
}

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

/**
 * A draft invoice whose status (and optionally due date) has been set
 * directly — the state-machine tests need source statuses the domain
 * itself never mints.
 */
async function seedInvoice(
  userId: string,
  status: InvoiceStatus,
  dueDate: string,
): Promise<{ id: string; publicToken: string }> {
  const client = await newClient(userId);
  const created = await createDraftInvoice(
    userId,
    invoiceInput(client.id, dueDate),
  );
  if (!created.ok) throw new Error("test setup failed: could not create invoice");

  const db = getDb();
  await db
    .update(invoicesTable)
    .set({ status, dueDate })
    .where(eq(invoicesTable.id, created.invoice.id));

  return {
    id: created.invoice.id,
    publicToken: created.invoice.publicToken,
  };
}

async function readStatus(invoiceId: string): Promise<InvoiceStatus> {
  const db = getDb();
  const [row] = await db
    .select({ status: invoicesTable.status })
    .from(invoicesTable)
    .where(eq(invoicesTable.id, invoiceId))
    .limit(1);
  return row.status;
}

function invoiceInput(clientId: string, dueDate: string = "2030-01-31") {
  return {
    clientId,
    dueDate,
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

  it("owner can send a draft and then void it; void is terminal", async () => {
    const userId = await newUser();
    const client = await newClient(userId);
    const created = await createDraftInvoice(userId, invoiceInput(client.id));
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const invoiceId = created.invoice.id;

    expect(await sendInvoice(userId, invoiceId)).toEqual({ ok: true });
    expect(await readStatus(invoiceId)).toBe("sent");

    expect(await voidInvoice(userId, invoiceId)).toEqual({ ok: true });
    expect(await readStatus(invoiceId)).toBe("void");

    // `void` is terminal — a second void is an invalid transition.
    expect(await voidInvoice(userId, invoiceId)).toEqual({
      ok: false,
      reason: "invalid_transition",
    });
    expect(await readStatus(invoiceId)).toBe("void");
  });

  it("rejects a send from another user and changes nothing", async () => {
    const owner = await newUser();
    const intruder = await newUser();
    const client = await newClient(owner);
    const created = await createDraftInvoice(owner, invoiceInput(client.id));
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    expect(await sendInvoice(intruder, created.invoice.id)).toEqual({
      ok: false,
      reason: "not_found",
    });
    expect(await readStatus(created.invoice.id)).toBe("draft");
  });

  it("rejects invalid transitions on a paid invoice and changes nothing in the row", async () => {
    const userId = await newUser();
    const seeded = await seedInvoice(userId, "paid", "2030-01-31");

    const db = getDb();
    const [before] = await db
      .select()
      .from(invoicesTable)
      .where(eq(invoicesTable.id, seeded.id))
      .limit(1);

    expect(await sendInvoice(userId, seeded.id)).toEqual({
      ok: false,
      reason: "invalid_transition",
    });
    expect(await voidInvoice(userId, seeded.id)).toEqual({
      ok: false,
      reason: "invalid_transition",
    });

    const [after] = await db
      .select()
      .from(invoicesTable)
      .where(eq(invoicesTable.id, seeded.id))
      .limit(1);
    expect(after).toEqual(before);
  });

  it("rejects a transition whose row flips between the read and the CAS update", async () => {
    const userId = await newUser();
    const seeded = await seedInvoice(userId, "draft", "2030-01-31");

    // A second connection holds the row lock and flips the row to
    // `void` while sendInvoice sits between its read (`draft`) and its
    // compare-and-swap UPDATE. Whatever the interleaving — the read sees
    // `void`, or the CAS matches 0 rows after the commit — the transition
    // rejects instead of overwriting the concurrent change.
    const conn = new Client({ connectionString: process.env.DATABASE_URL });
    await conn.connect();
    try {
      await conn.query("BEGIN");
      await conn.query("SELECT id FROM invoices WHERE id = $1 FOR UPDATE", [
        seeded.id,
      ]);
      const pending = sendInvoice(userId, seeded.id);
      await conn.query("UPDATE invoices SET status = 'void' WHERE id = $1", [
        seeded.id,
      ]);
      await conn.query("COMMIT");

      expect(await pending).toEqual({
        ok: false,
        reason: "invalid_transition",
      });
    } finally {
      await conn.end();
    }

    expect(await readStatus(seeded.id)).toBe("void");
  });

  it("markPaidByToken settles sent and overdue invoices by public token", async () => {
    const userId = await newUser();
    const sent = await seedInvoice(userId, "sent", "2030-01-31");
    const overdue = await seedInvoice(userId, "overdue", "2020-01-31");

    expect(await markPaidByToken(sent.publicToken)).toEqual({ ok: true });
    expect(await markPaidByToken(overdue.publicToken)).toEqual({ ok: true });

    expect(await readStatus(sent.id)).toBe("paid");
    expect(await readStatus(overdue.id)).toBe("paid");

    const db = getDb();
    for (const id of [sent.id, overdue.id]) {
      const [row] = await db
        .select({ paidAt: invoicesTable.paidAt })
        .from(invoicesTable)
        .where(eq(invoicesTable.id, id))
        .limit(1);
      expect(row.paidAt).not.toBeNull();
    }
  });

  it("markPaidByToken rejects a draft and an unknown token, changing nothing", async () => {
    const userId = await newUser();
    const draft = await seedInvoice(userId, "draft", "2030-01-31");

    // Only the webhook transitions to `paid` — a draft is not payable.
    expect(await markPaidByToken(draft.publicToken)).toEqual({
      ok: false,
      reason: "invalid_transition",
    });
    expect(await markPaidByToken(randomUUID())).toEqual({
      ok: false,
      reason: "not_found",
    });

    expect(await readStatus(draft.id)).toBe("draft");

    const db = getDb();
    const [row] = await db
      .select({ paidAt: invoicesTable.paidAt })
      .from(invoicesTable)
      .where(eq(invoicesTable.id, draft.id))
      .limit(1);
    expect(row.paidAt).toBeNull();
  });

  it("markAllOverdue flips only sent invoices past due_date, returning the ids it flipped", async () => {
    await withSweepLock(async () => {
      const userId = await newUser();
      const pastSent = await seedInvoice(userId, "sent", "2020-01-01");
      const futureSent = await seedInvoice(userId, "sent", "2030-12-31");
      const pastDraft = await seedInvoice(userId, "draft", "2020-01-01");

      const { flipped } = await markAllOverdue();
      expect(flipped).toContain(pastSent.id);
      // A future due date protects the row; drafts are never touched.
      expect(flipped).not.toContain(futureSent.id);
      expect(flipped).not.toContain(pastDraft.id);

      expect(await readStatus(pastSent.id)).toBe("overdue");
      expect(await readStatus(futureSent.id)).toBe("sent");
      expect(await readStatus(pastDraft.id)).toBe("draft");
    });
  });

  it("getPublicInvoiceByToken returns items and totals for a valid token", async () => {
    const userId = await newUser();
    const client = await newClient(userId);
    const created = await createDraftInvoice(userId, invoiceInput(client.id));
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const invoice = await getPublicInvoiceByToken(
      created.invoice.publicToken,
    );
    if (!invoice) throw new Error("expected a public invoice for a valid token");

    const year = new Date().toISOString().slice(0, 4);
    expect(invoice).toMatchObject({
      number: `INV-${year}-1`,
      status: "draft",
      issueDate: new Date().toISOString().slice(0, 10),
      dueDate: "2030-01-31",
      subtotalCents: 382500,
      taxCents: 61200,
      totalCents: 443700,
      currency: "MXN",
      clientName: client.name,
    });
    // Items render in authoring order (position), never insert order.
    expect(invoice.items).toEqual([
      { description: "API integration", qty: 2, unitPriceCents: 150000 },
      { description: "Design review", qty: 1, unitPriceCents: 45000 },
      { description: "Hosting retainer", qty: 3, unitPriceCents: 12500 },
    ]);
  });

  it("getPublicInvoiceByToken returns null for an unknown token", async () => {
    expect(await getPublicInvoiceByToken(randomUUID())).toBeNull();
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
