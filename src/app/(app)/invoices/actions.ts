"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requireUser } from "@/lib/dal";
import {
  createDraftInvoice,
  sendInvoice,
  voidInvoice,
} from "@/lib/invoices";
import { invoiceInputSchema } from "@/lib/validation/invoices";

const invoiceIdSchema = z.uuid();

/** "12.50" → 1250 cents. NaN marks unparsable input for the schema. */
function toCents(raw: string): number {
  if (raw.trim() === "") return Number.NaN;
  const amount = Number(raw);
  return Number.isFinite(amount) ? Math.round(amount * 100) : Number.NaN;
}

/**
 * The quote form posts parallel field arrays (description/amount).
 * Rows without a description are ignored; every remaining row becomes a
 * line item with its tax-inclusive amount converted from MXN to integer
 * cents.
 */
function readInvoiceForm(formData: FormData) {
  const descriptions = formData.getAll("description").map(String);
  const amounts = formData.getAll("amount").map(String);

  const items = descriptions.flatMap((description, index) => {
    if (description.trim() === "") return [];
    return [
      {
        description,
        amountCents: toCents(amounts[index] ?? ""),
      },
    ];
  });

  const taxRateBp = String(formData.get("taxRateBp") ?? "").trim();

  return {
    clientId: String(formData.get("clientId") ?? ""),
    dueDate: String(formData.get("dueDate") ?? ""),
    // Missing → undefined → the schema's 16% IVA default applies.
    taxRateBp: taxRateBp === "" ? undefined : Number(taxRateBp),
    items,
  };
}

export async function createQuoteAction(formData: FormData): Promise<void> {
  const user = await requireUser();

  const parsed = invoiceInputSchema.safeParse(readInvoiceForm(formData));
  if (!parsed.success) {
    redirect("/invoices/new?error=invalid_input");
  }

  const result = await createDraftInvoice(user.id, parsed.data);
  if (!result.ok) {
    // Reasons are a closed set: client_not_found | number_conflict.
    redirect(`/invoices/new?error=${result.reason}`);
  }

  revalidatePath("/invoices");
  redirect("/invoices");
}

/**
 * Owner-driven state transitions (odd/tasks/cobro-link-mvp.md). The
 * domain owns the machine; these actions only authenticate, forward
 * the invoiceId and surface failures as /invoices?error={code} — the
 * same closed-set redirect pattern as createQuoteAction.
 */
async function runInvoiceTransition(
  transition: (userId: string, invoiceId: string) => Promise<{
    ok: boolean;
    reason?: "not_found" | "invalid_transition";
  }>,
  formData: FormData,
): Promise<void> {
  const user = await requireUser();

  const invoiceId = String(formData.get("invoiceId") ?? "");
  if (!invoiceIdSchema.safeParse(invoiceId).success) {
    redirect("/invoices?error=not_found");
  }

  const result = await transition(user.id, invoiceId);
  if (!result.ok) {
    // Reasons are a closed set: not_found | invalid_transition.
    redirect(`/invoices?error=${result.reason}`);
  }

  revalidatePath("/invoices");
}

export async function sendInvoiceAction(formData: FormData): Promise<void> {
  await runInvoiceTransition(sendInvoice, formData);
}

export async function voidInvoiceAction(formData: FormData): Promise<void> {
  await runInvoiceTransition(voidInvoice, formData);
}
