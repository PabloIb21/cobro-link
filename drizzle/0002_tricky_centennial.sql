UPDATE "invoice_items" SET "unit_price_cents" = "qty" * "unit_price_cents" WHERE "qty" > 1;
--> statement-breakpoint
ALTER TABLE "invoice_items" DROP COLUMN "qty";
