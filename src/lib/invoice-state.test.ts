import { describe, expect, it } from "vitest";

import { OWNER_TARGETS, canInvoiceTransition } from "./invoice-state";

const STATUSES = ["draft", "sent", "paid", "overdue", "void"] as const;

type Status = (typeof STATUSES)[number];

/**
 * The machine from odd/tasks/cobro-link-mvp.md (Design):
 *
 *   draft ──send──▶ sent ──webhook: paid──▶ paid
 *                     ├──cron: due_date < now──▶ overdue ──webhook──▶ paid
 *                     └──owner──▶ void          └──owner──▶ void
 *   draft ──owner──▶ void
 */
const SPEC_MACHINE: Record<Status, readonly Status[]> = {
  draft: ["sent", "void"],
  sent: ["paid", "overdue", "void"],
  overdue: ["paid", "void"],
  paid: [],
  void: [],
};

describe("canInvoiceTransition", () => {
  it("returns true for every allowed pair of the spec's machine", () => {
    let allowed = 0;
    for (const from of STATUSES) {
      for (const to of SPEC_MACHINE[from]) {
        expect(canInvoiceTransition(from, to), `${from} -> ${to}`).toBe(true);
        allowed += 1;
      }
    }
    // The spec machine has exactly seven edges.
    expect(allowed).toBe(7);
  });

  it("returns false for every other pair in the full 5x5 matrix", () => {
    for (const from of STATUSES) {
      for (const to of STATUSES) {
        if (SPEC_MACHINE[from].includes(to)) continue;
        expect(canInvoiceTransition(from, to), `${from} -> ${to}`).toBe(false);
      }
    }
  });

  it("treats paid and void as terminal sources", () => {
    for (const to of STATUSES) {
      expect(canInvoiceTransition("paid", to), `paid -> ${to}`).toBe(false);
      expect(canInvoiceTransition("void", to), `void -> ${to}`).toBe(false);
    }
  });

  it("rejects owner attempts to reach paid or overdue from draft", () => {
    expect(canInvoiceTransition("draft", "paid")).toBe(false);
    expect(canInvoiceTransition("draft", "overdue")).toBe(false);
  });

  it("rejects self-loops and backward edges", () => {
    expect(canInvoiceTransition("draft", "draft")).toBe(false);
    expect(canInvoiceTransition("sent", "sent")).toBe(false);
    expect(canInvoiceTransition("overdue", "sent")).toBe(false);
    expect(canInvoiceTransition("void", "draft")).toBe(false);
  });

  it("never throws for unknown statuses — false, not an exception", () => {
    expect(
      canInvoiceTransition("unknown" as Status, "sent"),
    ).toBe(false);
    expect(
      canInvoiceTransition("draft", "unknown" as Status),
    ).toBe(false);
  });
});

describe("OWNER_TARGETS (UI action bar)", () => {
  it("exposes only owner-drivable targets per status", () => {
    // Owner actions: send a draft, void a draft/sent/overdue invoice.
    expect(OWNER_TARGETS.draft).toEqual(["sent", "void"]);
    expect(OWNER_TARGETS.sent).toEqual(["void"]);
    expect(OWNER_TARGETS.overdue).toEqual(["void"]);
    // paid and void are terminal — no owner action exists.
    expect(OWNER_TARGETS.paid).toEqual([]);
    expect(OWNER_TARGETS.void).toEqual([]);
  });

  it("stays a subset of the machine's allowed pairs", () => {
    for (const from of STATUSES) {
      for (const to of OWNER_TARGETS[from]) {
        expect(canInvoiceTransition(from, to), `${from} -> ${to}`).toBe(true);
      }
    }
  });
});
