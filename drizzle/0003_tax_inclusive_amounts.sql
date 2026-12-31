UPDATE "invoice_items" SET "unit_price_cents" = ("unit_price_cents"::bigint * (10000 + "tax_rate_bp") + 5000) / 10000 FROM "invoices" WHERE "invoice_items"."invoice_id" = "invoices"."id" AND "invoices"."tax_rate_bp" > 0;
--> statement-breakpoint
UPDATE "invoices" SET "subtotal_cents" = "sub"."net_sum", "tax_cents" = "sub"."gross_sum" - "sub"."net_sum", "total_cents" = "sub"."gross_sum" FROM (SELECT "it"."invoice_id", SUM("it"."unit_price_cents") AS "gross_sum", SUM(("it"."unit_price_cents"::bigint * 20000 + (10000 + "inv"."tax_rate_bp")) / (20000 + 2 * "inv"."tax_rate_bp")) AS "net_sum" FROM "invoice_items" "it" JOIN "invoices" "inv" ON "inv"."id" = "it"."invoice_id" GROUP BY "it"."invoice_id") AS "sub" WHERE "invoices"."id" = "sub"."invoice_id";
--> statement-breakpoint
ALTER TABLE "invoice_items" RENAME COLUMN "unit_price_cents" TO "amount_cents";
