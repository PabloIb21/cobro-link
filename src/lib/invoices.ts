import { randomUUID } from "node:crypto";

import { and, count, desc, eq, like, lt } from "drizzle-orm";

import { getDb } from "@/db";
import { clients, invoiceItems, invoices, type InvoiceStatus } from "@/db/schema";
import { canInvoiceTransition } from "@/lib/invoice-state";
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
  publicToken: string;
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
      publicToken: invoices.publicToken,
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

/** Result of any status transition attempt — rejection is a value. */
export type InvoiceTransitionResult =
  | { ok: true }
  | { ok: false; reason: "not_found" | "invalid_transition" };

/** Owner-drivable targets: `sent` (send) and `void` (void). */
type OwnerTarget = Extract<InvoiceStatus, "sent" | "void">;

/** Reads a status without leaking rows the user does not own. */
async function ownedInvoiceStatus(
  db: ReturnType<typeof getDb>,
  userId: string,
  invoiceId: string,
): Promise<InvoiceStatus | undefined> {
  const [row] = await db
    .select({ status: invoices.status })
    .from(invoices)
    .where(and(eq(invoices.id, invoiceId), eq(invoices.userId, userId)))
    .limit(1);
  return row?.status;
}

/**
 * Shared engine for the owner-driven transitions: ownership-scoped read,
 * machine check against the pure table, then a compare-and-swap UPDATE
 * on the status that was read — a concurrent change matches 0 rows and
 * rejects instead of overwriting.
 */
async function transitionOwnedInvoice(
  userId: string,
  invoiceId: string,
  target: OwnerTarget,
): Promise<InvoiceTransitionResult> {
  const db = getDb();

  const current = await ownedInvoiceStatus(db, userId, invoiceId);
  if (current === undefined) return { ok: false, reason: "not_found" };
  if (!canInvoiceTransition(current, target)) {
    return { ok: false, reason: "invalid_transition" };
  }

  const [updated] = await db
    .update(invoices)
    .set({ status: target, updatedAt: new Date() })
    .where(
      and(
        eq(invoices.id, invoiceId),
        eq(invoices.userId, userId),
        eq(invoices.status, current),
      ),
    )
    .returning({ id: invoices.id });

  return updated ? { ok: true } : { ok: false, reason: "invalid_transition" };
}

/** Owner action: draft → sent (the quote becomes an invoice). */
export async function sendInvoice(
  userId: string,
  invoiceId: string,
): Promise<InvoiceTransitionResult> {
  return transitionOwnedInvoice(userId, invoiceId, "sent");
}

/** Owner action: draft/sent/overdue → void. Terminal from `void`. */
export async function voidInvoice(
  userId: string,
  invoiceId: string,
): Promise<InvoiceTransitionResult> {
  return transitionOwnedInvoice(userId, invoiceId, "void");
}

/**
 * Webhook-only entry (T5): settles an invoice by its public payment
 * token — no userId, because the public pay page must never learn
 * ownership. `paid` is reachable only from `sent`/`overdue`, and
 * `paidAt` lands with the transition.
 */
export async function markPaidByToken(
  publicToken: string,
): Promise<InvoiceTransitionResult> {
  const db = getDb();

  const [row] = await db
    .select({ id: invoices.id, status: invoices.status })
    .from(invoices)
    .where(eq(invoices.publicToken, publicToken))
    .limit(1);

  if (!row) return { ok: false, reason: "not_found" };
  if (!canInvoiceTransition(row.status, "paid")) {
    return { ok: false, reason: "invalid_transition" };
  }

  const [updated] = await db
    .update(invoices)
    .set({ status: "paid", paidAt: new Date(), updatedAt: new Date() })
    .where(and(eq(invoices.id, row.id), eq(invoices.status, row.status)))
    .returning({ id: invoices.id });

  return updated ? { ok: true } : { ok: false, reason: "invalid_transition" };
}

/**
 * Public pay-page read (T5): one invoice by its opaque payment token —
 * items and totals, no ownership fields, because /pay/[token] must never
 * learn who owns the invoice. The page decides visibility per status;
 * this read stays status-agnostic so every state can render its own.
 */
export type PublicInvoice = {
  id: string;
  number: string;
  status: InvoiceStatus;
  issueDate: string;
  dueDate: string;
  subtotalCents: number;
  taxRateBp: number;
  taxCents: number;
  totalCents: number;
  currency: string;
  clientName: string;
  items: Array<{
    description: string;
    qty: number;
    unitPriceCents: number;
  }>;
};

export async function getPublicInvoiceByToken(
  publicToken: string,
): Promise<PublicInvoice | null> {
  const db = getDb();

  const [invoice] = await db
    .select({
      id: invoices.id,
      number: invoices.number,
      status: invoices.status,
      issueDate: invoices.issueDate,
      dueDate: invoices.dueDate,
      subtotalCents: invoices.subtotalCents,
      taxRateBp: invoices.taxRateBp,
      taxCents: invoices.taxCents,
      totalCents: invoices.totalCents,
      currency: invoices.currency,
      clientName: clients.name,
    })
    .from(invoices)
    .innerJoin(clients, eq(invoices.clientId, clients.id))
    .where(eq(invoices.publicToken, publicToken))
    .limit(1);

  if (!invoice) return null;

  const items = await db
    .select({
      description: invoiceItems.description,
      qty: invoiceItems.qty,
      unitPriceCents: invoiceItems.unitPriceCents,
    })
    .from(invoiceItems)
    .where(eq(invoiceItems.invoiceId, invoice.id))
    .orderBy(invoiceItems.position);

  return { ...invoice, items };
}

/**
 * Cron-wide entry (T6): flips every `sent` invoice whose due date has
 * passed to `overdue` — one compare-and-swap per row, so a row that
 * changed since the read (e.g. paid by the webhook) is skipped, never
 * overwritten. Returns the ids it flipped, so the caller
 * (src/lib/reminders.ts) can remind exactly the newly overdue invoices:
 * an already-overdue row is never re-flipped, so it is never reminded
 * twice.
 */
export async function markAllOverdue(): Promise<{ flipped: string[] }> {
  const db = getDb();
  const today = todayUtc();

  const rows = await db
    .select({ id: invoices.id })
    .from(invoices)
    .where(and(eq(invoices.status, "sent"), lt(invoices.dueDate, today)));

  const flipped: string[] = [];
  for (const row of rows) {
    const [updated] = await db
      .update(invoices)
      .set({ status: "overdue", updatedAt: new Date() })
      .where(and(eq(invoices.id, row.id), eq(invoices.status, "sent")))
      .returning({ id: invoices.id });
    if (updated) flipped.push(updated.id);
  }

  return { flipped };
}
