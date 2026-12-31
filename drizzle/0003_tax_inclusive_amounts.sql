UPDATE "invoice_items" SET "unit_price_cents" = ("unit_price_cents"::bigint * (10000 + "tax_rate_bp") + 5000) / 10000 FROM "invoices" WHERE "invoice_items"."invoice_id" = "invoices"."id" AND "invoices"."tax_rate_bp" > 0;
--> statement-breakpoint
ALTER TABLE "invoice_items" RENAME COLUMN "unit_price_cents" TO "amount_cents";
