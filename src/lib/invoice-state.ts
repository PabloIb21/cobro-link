/**
 * Pure invoice state machine (odd/tasks/cobro-link-mvp.md, Design):
 *
 *   draft ──send──▶ sent ──webhook: paid──▶ paid
 *                     ├──cron: due_date < now──▶ overdue ──webhook──▶ paid
 *                     └──owner──▶ void          └──owner──▶ void
 *   draft ──owner──▶ void
 *
 * Only the Stripe webhook transitions to `paid`; only the owner
 * transitions to `void`; `paid` and `void` are terminal. This module is
 * data only — no database, Next.js or Auth.js imports — so it stays
 * unit-testable and the domain layer (src/lib/invoices.ts) enforces it
 * server-side. Invalid pairs answer `false`, never an exception; the
 * caller maps that to a rejected result.
 */

export type InvoiceStatus = "draft" | "sent" | "paid" | "overdue" | "void";

/**
 * Type-level map of the machine. The runtime table below must stay
 * assignable to it, so an edit that drifts from the spec's diagram
 * fails typecheck instead of shipping.
 */
export type InvoiceTransitionMap = {
  /** Owner actions: send, void. */
  draft: readonly ["sent", "void"];
  /** paid: webhook only · overdue: cron · void: owner. */
  sent: readonly ["paid", "overdue", "void"];
  /** paid: webhook · void: owner. */
  overdue: readonly ["paid", "void"];
  /** Terminal. */
  paid: readonly [];
  /** Terminal. */
  void: readonly [];
};

/**
 * Runtime table. Held to the type-level map above via SPEC_TABLE — a
 * transition added or removed in the object literal fails typecheck
 * against the exact tuple types — but read through the wider Record so
 * `includes` accepts any status.
 */
const SPEC_TABLE: InvoiceTransitionMap = {
  draft: ["sent", "void"],
  sent: ["paid", "overdue", "void"],
  overdue: ["paid", "void"],
  paid: [],
  void: [],
};

export const INVOICE_TRANSITIONS: Readonly<
  Record<InvoiceStatus, readonly InvoiceStatus[]>
> = SPEC_TABLE;

/**
 * Owner-drivable target statuses per source status — the single source
 * of truth for the invoices UI action bar (Send on draft, Void on
 * draft/sent/overdue). System-driven targets (`paid` via webhook,
 * `overdue` via cron) are deliberately absent.
 */
export const OWNER_TARGETS: Readonly<
  Record<InvoiceStatus, readonly InvoiceStatus[]>
> = {
  draft: ["sent", "void"],
  sent: ["void"],
  overdue: ["void"],
  paid: [],
  void: [],
};

export function canInvoiceTransition(
  from: InvoiceStatus,
  to: InvoiceStatus,
): boolean {
  // Optional chaining keeps unknown runtime values on the `false` path
  // instead of throwing — rejection is normal operation, not an error.
  return INVOICE_TRANSITIONS[from]?.includes(to) ?? false;
}
