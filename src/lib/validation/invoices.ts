import { z } from "zod";

import { DEFAULT_TAX_RATE_BP } from "@/lib/money";

/** Zod v4: `z.uuid()` and `z.iso.date()` are the top-level APIs. */

export const invoiceItemInputSchema = z.object({
  description: z.string().trim().min(1, "Description is required.").max(200),
  qty: z
    .number()
    .int("Qty must be a whole number.")
    .min(1, "Qty must be at least 1.")
    .max(10_000, "Qty must be at most 10,000."),
  unitPriceCents: z
    .number()
    .int("Unit price must be whole cents.")
    .min(0, "Unit price cannot be negative.")
    .max(10_000_000, "Unit price is too high."),
});

export const invoiceInputSchema = z.object({
  clientId: z.uuid({ error: "Select a client." }),
  dueDate: z.iso.date({ error: "Enter a valid due date (YYYY-MM-DD)." }),
  // Basis points: 1600 = 16% IVA. Defaults to the rate in src/lib/money.ts.
  taxRateBp: z
    .number()
    .int()
    .min(0, "Tax rate cannot be negative.")
    .max(10_000, "Tax rate must be at most 100%.")
    .default(DEFAULT_TAX_RATE_BP),
  items: z.array(invoiceItemInputSchema).min(1, "Add at least one line item."),
});

export type InvoiceItemInput = z.infer<typeof invoiceItemInputSchema>;
export type InvoiceInput = z.infer<typeof invoiceInputSchema>;
