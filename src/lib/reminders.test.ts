import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { Client } from "pg";
import { afterAll, describe, expect, it } from "vitest";

import { closeDb, getDb } from "@/db";
import {
  invoices as invoicesTable,
  reminders as remindersTable,
  users,
  type InvoiceStatus,
} from "@/db/schema";
import { createClient } from "@/lib/clients";
import { createDraftInvoice } from "@/lib/invoices";
import type { Notifier, ReminderInput } from "@/lib/notifier";
import { runOverdueSweep } from "@/lib/reminders";
import { createUser } from "@/lib/users";

const PASSWORD = "x".repeat(12);
const TOTAL_CENTS = 382500; // the invoiceInput fixture below: the sum of
// its three tax-inclusive amounts at 16% IVA (see src/lib/money.ts).

const createdEmails: string[] = [];

function uniqueEmail(): string {
  const email = `t6r-${randomUUID()}@example.com`;
  createdEmails.push(email);
  return email;
}

/**
 * runOverdueSweep is cron-wide: it flips EVERY `sent` invoice past due.
 * invoices.test.ts sweeps the same table from a parallel test file, so
 * every sweep here (and the markAllOverdue test there) holds this
 * session advisory lock — the two files can never flip each other's
 * fixtures between a seed and its sweep. The key must stay identical in
 * both files.
 */
const SWEEP_LOCK_KEY = 626626;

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

/**
 * A sent/past-due (or control) invoice created through the domain, then
 * set directly to the source status the cron can meet — the domain
 * itself never mints `paid`/`void` rows.
 */
async function seedInvoice(
  status: InvoiceStatus,
  dueDate: string,
): Promise<{
  id: string;
  number: string;
  clientName: string;
  dueDate: string;
}> {
  const email = uniqueEmail();
  const created = await createUser({
    name: "T6 Reminders",
    email,
    password: PASSWORD,
  });
  if (!created.ok) throw new Error("test setup failed: could not create user");

  const client = await createClient(created.user.id, {
    name: `Client ${randomUUID().slice(0, 8)}`,
  });
  const invoice = await createDraftInvoice(
    created.user.id,
    invoiceInput(client.id, dueDate),
  );
  if (!invoice.ok) throw new Error("test setup failed: could not create invoice");

  const db = getDb();
  await db
    .update(invoicesTable)
    .set({ status })
    .where(eq(invoicesTable.id, invoice.invoice.id));

  return {
    id: invoice.invoice.id,
    number: invoice.invoice.number,
    clientName: client.name,
    dueDate,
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

async function reminderRows(invoiceId: string) {
  const db = getDb();
  return db
    .select()
    .from(remindersTable)
    .where(eq(remindersTable.invoiceId, invoiceId));
}

/** Test double for the Notifier seam: records every input, delivers nothing. */
function recordingNotifier(sink: ReminderInput[]): Notifier {
  return {
    notifyReminder: async (input) => {
      sink.push(input);
    },
  };
}

function invoiceInput(clientId: string, dueDate: string) {
  return {
    clientId,
    dueDate,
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
    // Cascades to every client, invoice, item and reminder row made here.
    await db.delete(users).where(eq(users.email, email));
  }
  await closeDb();
});

// Integration tests — require DATABASE_URL (CI provisions Postgres 17).
// runOverdueSweep is pure + DB: no cron invocation, no email provider.
describe.skipIf(!process.env.DATABASE_URL)("overdue sweep + reminders", () => {
  it("flips a past-due sent invoice and logs exactly one reminder", async () => {
    await withSweepLock(async () => {
      const seeded = await seedInvoice("sent", "2020-01-01");

      const sweep = await runOverdueSweep();

      expect(sweep.flipped).toContain(seeded.id);
      expect(sweep.reminded).toBeGreaterThanOrEqual(1);
      expect(await readStatus(seeded.id)).toBe("overdue");

      // The DB row IS the log channel in the MVP: channel "log", sentAt set.
      const rows = await reminderRows(seeded.id);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        invoiceId: seeded.id,
        channel: "log",
      });
      expect(rows[0].sentAt).toBeInstanceOf(Date);
    });
  });

  it("is idempotent: a second sweep re-flips nothing and inserts no duplicate reminder", async () => {
    await withSweepLock(async () => {
      const seeded = await seedInvoice("sent", "2020-01-01");

      const first = await runOverdueSweep();
      expect(first.flipped).toContain(seeded.id);
      expect(await reminderRows(seeded.id)).toHaveLength(1);

      const second = await runOverdueSweep();
      // The CAS on status='sent' makes re-flipping impossible: no id
      // flipped by the first run can ever appear in the second.
      expect(
        second.flipped.filter((id) => first.flipped.includes(id)),
      ).toEqual([]);
      expect(second.flipped).not.toContain(seeded.id);
      expect(await readStatus(seeded.id)).toBe("overdue");
      expect(await reminderRows(seeded.id)).toHaveLength(1);
    });
  });

  it("leaves a future-due sent invoice sent, with no reminder", async () => {
    await withSweepLock(async () => {
      const seeded = await seedInvoice("sent", "2030-12-31");

      await runOverdueSweep();

      expect(await readStatus(seeded.id)).toBe("sent");
      expect(await reminderRows(seeded.id)).toHaveLength(0);
    });
  });

  it("never flips a paid invoice and never reminds it", async () => {
    await withSweepLock(async () => {
      const seeded = await seedInvoice("paid", "2020-01-01");

      await runOverdueSweep();

      expect(await readStatus(seeded.id)).toBe("paid");
      expect(await reminderRows(seeded.id)).toHaveLength(0);
    });
  });

  it("never flips a void invoice and never reminds it", async () => {
    await withSweepLock(async () => {
      const seeded = await seedInvoice("void", "2020-01-01");

      await runOverdueSweep();

      expect(await readStatus(seeded.id)).toBe("void");
      expect(await reminderRows(seeded.id)).toHaveLength(0);
    });
  });

  it("notifies through the injected Notifier with the invoice's data", async () => {
    await withSweepLock(async () => {
      const seeded = await seedInvoice("sent", "2020-01-01");
      const inputs: ReminderInput[] = [];

      const sweep = await runOverdueSweep(recordingNotifier(inputs));

      expect(sweep.flipped).toContain(seeded.id);
      expect(sweep.reminded).toBeGreaterThanOrEqual(1);
      expect(inputs).toContainEqual({
        invoiceId: seeded.id,
        invoiceNumber: seeded.number,
        clientName: seeded.clientName,
        totalCents: TOTAL_CENTS,
        dueDate: seeded.dueDate,
      });
      // An injected notifier replaces the log channel — no reminders row.
      expect(await reminderRows(seeded.id)).toHaveLength(0);
    });
  });
});
