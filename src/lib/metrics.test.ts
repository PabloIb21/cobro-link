import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { Client } from "pg";
import { afterAll, describe, expect, it } from "vitest";

import { closeDb, getDb } from "@/db";
import { invoices as invoicesTable, users, type InvoiceStatus } from "@/db/schema";
import { createClient } from "@/lib/clients";
import { createDraftInvoice } from "@/lib/invoices";
import { getDashboardMetrics } from "@/lib/metrics";
import { createUser } from "@/lib/users";

const PASSWORD = "x".repeat(12);

/** Must stay identical to SWEEP_LOCK_KEY in invoices.test.ts / reminders.test.ts. */
const SWEEP_LOCK_KEY = 626626;

/**
 * The cron sweep (markAllOverdue) is table-wide, and invoices.test.ts /
 * reminders.test.ts flip `sent` fixtures from parallel test files. This
 * file seeds `sent`/`overdue` rows too, so every seed+assert below holds
 * the shared session advisory lock — a concurrent sweep can never flip
 * these fixtures between seeding and reading the metrics.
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
  const email = `t7m-${randomUUID()}@example.com`;
  createdEmails.push(email);
  return email;
}

async function newUser(): Promise<string> {
  const email = uniqueEmail();
  const result = await createUser({
    name: "T7 Metrics",
    email,
    password: PASSWORD,
  });
  if (!result.ok) throw new Error("test setup failed: could not create user");
  return result.user.id;
}

async function newClient(userId: string): Promise<string> {
  const client = await createClient(userId, {
    name: `Client ${randomUUID().slice(0, 8)}`,
  });
  return client.id;
}

/**
 * A zero-tax, single-item invoice whose totalCents equals the given
 * amount exactly, set directly to the target status — the domain only
 * mints `draft`, and `paid`/`paidAt` are webhook territory (T5), so the
 * seed flips them like the existing seedInvoice pattern in
 * invoices.test.ts. `paidAt` timestamps sit at midday UTC so the UTC
 * date arithmetic never rides a midnight boundary.
 */
async function seedInvoice(
  userId: string,
  input: {
    status: InvoiceStatus;
    totalCents: number;
    issueDate?: string;
    paidAt?: Date;
  },
): Promise<void> {
  const clientId = await newClient(userId);
  const created = await createDraftInvoice(userId, {
    clientId,
    dueDate: "2030-12-31",
    taxRateBp: 0,
    items: [{ description: "Metrics fixture", qty: 1, unitPriceCents: input.totalCents }],
  });
  if (!created.ok) throw new Error("test setup failed: could not create invoice");

  const db = getDb();
  await db
    .update(invoicesTable)
    .set({
      status: input.status,
      ...(input.issueDate ? { issueDate: input.issueDate } : {}),
      ...(input.paidAt ? { paidAt: input.paidAt } : {}),
    })
    .where(eq(invoicesTable.id, created.invoice.id));
}

afterAll(async () => {
  // File-scope hooks run even when the suite below is skipped — never
  // require the DB here (review finding R3-dbless-test-hook-failure).
  if (!process.env.DATABASE_URL) return;

  const db = getDb();
  for (const email of createdEmails) {
    // Cascades to every client and invoice created here.
    await db.delete(users).where(eq(users.email, email));
  }
  await closeDb();
});

// Integration tests — require DATABASE_URL (CI provisions Postgres 17).
describe.skipIf(!process.env.DATABASE_URL)("dashboard metrics", () => {
  it("returns all zeros and a null median for a user with no invoices", async () => {
    const userId = await newUser();

    expect(await getDashboardMetrics(userId)).toEqual({
      collectedCents: 0,
      pendingCents: 0,
      overdueCount: 0,
      draftCount: 0,
      daysToPaymentMedian: null,
    });
  });

  it("splits mixed statuses: collected is the paid sum, pending is sent+overdue, counts exact", async () => {
    await withSweepLock(async () => {
      const userId = await newUser();

      await seedInvoice(userId, {
        status: "paid",
        totalCents: 100000,
        issueDate: "2030-01-01",
        paidAt: new Date("2030-01-04T12:00:00Z"), // +3 days
      });
      await seedInvoice(userId, { status: "sent", totalCents: 200000 });
      await seedInvoice(userId, { status: "overdue", totalCents: 50000 });
      await seedInvoice(userId, { status: "draft", totalCents: 10000 });
      await seedInvoice(userId, { status: "void", totalCents: 7777 });

      expect(await getDashboardMetrics(userId)).toEqual({
        collectedCents: 100000,
        pendingCents: 250000,
        overdueCount: 1,
        draftCount: 1,
        daysToPaymentMedian: 3,
      });
    });
  });

  it("median days-to-payment is the middle value for an odd count, ignoring paid rows without paidAt", async () => {
    await withSweepLock(async () => {
      const userId = await newUser();

      // Day differences from issueDate 2030-01-01: +2, +4, +10 → median 4.
      // The fourth paid invoice has no paidAt (a legacy/manual row) — it
      // still counts as collected, but never enters the median.
      await seedInvoice(userId, {
        status: "paid",
        totalCents: 1000,
        issueDate: "2030-01-01",
        paidAt: new Date("2030-01-03T12:00:00Z"),
      });
      await seedInvoice(userId, {
        status: "paid",
        totalCents: 2000,
        issueDate: "2030-01-01",
        paidAt: new Date("2030-01-05T12:00:00Z"),
      });
      await seedInvoice(userId, {
        status: "paid",
        totalCents: 3000,
        issueDate: "2030-01-01",
        paidAt: new Date("2030-01-11T12:00:00Z"),
      });
      await seedInvoice(userId, { status: "paid", totalCents: 4000 });

      expect(await getDashboardMetrics(userId)).toEqual({
        collectedCents: 10000,
        pendingCents: 0,
        overdueCount: 0,
        draftCount: 0,
        daysToPaymentMedian: 4,
      });
    });
  });

  it("median days-to-payment averages the two middle values for an even count", async () => {
    await withSweepLock(async () => {
      const userId = await newUser();

      // Day differences from issueDate 2030-01-01: +1, +4 → (1 + 4) / 2.
      await seedInvoice(userId, {
        status: "paid",
        totalCents: 5000,
        issueDate: "2030-01-01",
        paidAt: new Date("2030-01-02T12:00:00Z"),
      });
      await seedInvoice(userId, {
        status: "paid",
        totalCents: 6000,
        issueDate: "2030-01-01",
        paidAt: new Date("2030-01-05T12:00:00Z"),
      });

      expect(await getDashboardMetrics(userId)).toEqual({
        collectedCents: 11000,
        pendingCents: 0,
        overdueCount: 0,
        draftCount: 0,
        daysToPaymentMedian: 2.5,
      });
    });
  });

  it("is ownership-scoped: another user's invoices never appear", async () => {
    await withSweepLock(async () => {
      const owner = await newUser();
      const other = await newUser();

      await seedInvoice(owner, {
        status: "paid",
        totalCents: 300000,
        issueDate: "2030-01-01",
        paidAt: new Date("2030-01-03T12:00:00Z"), // +2 days
      });
      await seedInvoice(owner, { status: "draft", totalCents: 10000 });

      await seedInvoice(other, { status: "paid", totalCents: 999999 });
      await seedInvoice(other, { status: "sent", totalCents: 888888 });
      await seedInvoice(other, { status: "overdue", totalCents: 777777 });
      await seedInvoice(other, { status: "draft", totalCents: 666666 });

      expect(await getDashboardMetrics(owner)).toEqual({
        collectedCents: 300000,
        pendingCents: 0,
        overdueCount: 0,
        draftCount: 1,
        daysToPaymentMedian: 2,
      });
    });
  });
});
