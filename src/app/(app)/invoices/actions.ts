"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireUser } from "@/lib/dal";
import { createDraftInvoice } from "@/lib/invoices";
import { invoiceInputSchema } from "@/lib/validation/invoices";

/** "12.50" → 1250 cents. NaN marks unparsable input for the schema. */
function toCents(raw: string): number {
  if (raw.trim() === "") return Number.NaN;
  const amount = Number(raw);
  return Number.isFinite(amount) ? Math.round(amount * 100) : Number.NaN;
}

/**
 * The quote form posts parallel field arrays (description/qty/unitPrice).
 * Rows without a description are ignored; every remaining row becomes a
 * line item with its unit price converted from MXN to integer cents.
 */
function readInvoiceForm(formData: FormData) {
  const descriptions = formData.getAll("description").map(String);
  const qtys = formData.getAll("qty").map(String);
  const unitPrices = formData.getAll("unitPrice").map(String);

  const items = descriptions.flatMap((description, index) => {
    if (description.trim() === "") return [];
    return [
      {
        description,
        qty: Number(qtys[index] ?? ""),
        unitPriceCents: toCents(unitPrices[index] ?? ""),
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
