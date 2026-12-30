import { randomUUID } from "node:crypto";

import { and, count, desc, eq, like } from "drizzle-orm";

import { getDb } from "@/db";
import { clients, invoiceItems, invoices, type InvoiceStatus } from "@/db/schema";
import { computeTotals } from "@/lib/money";
import type { InvoiceInput } from "@/lib/validation/invoices";

const UNIQUE_VIOLATION = "23505";

/**
 * Drizzle wraps driver errors (DrizzleQueryError) — the pg error code can
 * live on the error itself or on its `cause`.
 */
function pgErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;

  const direct = (error as { code?: unknown }).code;
  if (typeof direct === "string") return direct;

  const caused = (error as { cause?: { code?: unknown } }).cause?.code;
  if (typeof caused === "string") return caused;

  return undefined;
}

/**
 * Invoice domain logic — no Next.js or Auth.js imports here, so it stays
 * directly testable against the database. A "quote" IS a draft invoice
 * (odd/tasks/cobro-link-mvp.md): creation only ever mints `draft` rows;
 * T4 owns the status transitions.
 */

export type CreatedDraftInvoice = {
  id: string;
  number: string;
  status: "draft";
  publicToken: string;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
};

export type CreateInvoiceResult =
  | { ok: true; invoice: CreatedDraftInvoice }
  | { ok: false; reason: "client_not_found" | "number_conflict" };

export type InvoiceListItem = {
  id: string;
  number: string;
  status: InvoiceStatus;
  clientName: string;
  issueDate: string;
  dueDate: string;
  totalCents: number;
};

export async function listInvoices(
  userId: string,
): Promise<InvoiceListItem[]> {
  const db = getDb();
  return db
    .select({
      id: invoices.id,
      number: invoices.number,
      status: invoices.status,
      clientName: clients.name,
      issueDate: invoices.issueDate,
      dueDate: invoices.dueDate,
      totalCents: invoices.totalCents,
    })
    .from(invoices)
    .innerJoin(clients, eq(invoices.clientId, clients.id))
    .where(eq(invoices.userId, userId))
    .orderBy(desc(invoices.createdAt), desc(invoices.number));
}

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function createDraftInvoice(
  userId: string,
  input: InvoiceInput,
): Promise<CreateInvoiceResult> {
  const db = getDb();

  const [owned] = await db
    .select({ id: clients.id })
    .from(clients)
    .where(and(eq(clients.id, input.clientId), eq(clients.userId, userId)))
    .limit(1);

  if (!owned) {
    return { ok: false, reason: "client_not_found" };
  }

  const issueDate = todayUtc();
  const year = issueDate.slice(0, 4);
  const prefix = `INV-${year}-`;
  const totals = computeTotals(input.items, input.taxRateBp);
  const publicToken = randomUUID();

  let seq = 0;

  // The (userId, number) unique index is the real guard: seq is computed
  // inside the inserting transaction, and a concurrent creator that took
  // the same slot surfaces as a unique violation — so retry once with an
  // incremented seq before giving up.
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const invoice = await db.transaction(async (tx) => {
        if (attempt === 1) {
          const [row] = await tx
            .select({ value: count() })
            .from(invoices)
            .where(
              and(eq(invoices.userId, userId), like(invoices.number, `${prefix}%`)),
            );
          seq = Number(row.value) + 1;
        } else {
          // The first attempt rolled back with the collided number.
          seq += 1;
        }

        const [created] = await tx
          .insert(invoices)
          .values({
            userId,
            clientId: input.clientId,
            number: `${prefix}${seq}`,
            status: "draft",
            issueDate,
            dueDate: input.dueDate,
            subtotalCents: totals.subtotalCents,
            taxRateBp: input.taxRateBp,
            taxCents: totals.taxCents,
            totalCents: totals.totalCents,
            publicToken,
          })
          .returning({
            id: invoices.id,
            number: invoices.number,
            subtotalCents: invoices.subtotalCents,
            taxCents: invoices.taxCents,
            totalCents: invoices.totalCents,
          });

        await tx.insert(invoiceItems).values(
          input.items.map((item, position) => ({
            invoiceId: created.id,
            description: item.description,
            qty: item.qty,
            unitPriceCents: item.unitPriceCents,
            position,
          })),
        );

        return created;
      });

      return {
        ok: true,
        invoice: { ...invoice, status: "draft" as const, publicToken },
      };
    } catch (error) {
      if (pgErrorCode(error) !== UNIQUE_VIOLATION) throw error;
      if (attempt === 2) return { ok: false, reason: "number_conflict" };
      // seq holds the collided value — the retry above increments it.
    }
  }

  // Unreachable: every loop path returns or throws.
  return { ok: false, reason: "number_conflict" };
}
