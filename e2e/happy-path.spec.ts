import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

/**
 * Full product slice, driven through the UI only — no direct DB
 * access, no API shortcuts. Real form field names from the pages
 * (src/components/auth-form.tsx, clients/page.tsx,
 * src/components/invoice-lines-editor.tsx), role/label-based
 * selectors throughout.
 *
 * Money math asserted below: the amounts are tax-inclusive (16% IVA
 * included), so $696.00 + $464.00 = $1,160.00 total, derived
 * subtotal $1,000.00, tax $160.00 (integer cents server-side,
 * see src/lib/money.ts).
 */

const PASSWORD = "correct horse battery";

function uniqueEmail(): string {
  return `e2e-${randomUUID()}@example.com`;
}

test("signup → empty dashboard → client → two-item invoice with 16% IVA → send → pending stat", async ({
  page,
}) => {
  // --- Sign up (fresh unique email) and land on the dashboard.
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("E2E Runner");
  const email = uniqueEmail();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page).toHaveURL(/\/dashboard$/);

  // --- Fresh account: zeroed stats and the empty recent list.
  await expect(page.getByText("MXN $0.00").first()).toBeVisible();
  await expect(
    page.getByText("No invoices yet. Create your first invoice."),
  ).toBeVisible();

  // --- Create a client (the add form is collapsed behind a button).
  await page.goto("/clients");
  await page.getByRole("button", { name: "Add client" }).click();
  await page.getByLabel("Name").fill("Aurora Design");
  await page.getByLabel("Email").fill("billing@aurora.example");
  await page.getByRole("button", { name: "Save client" }).click();
  await expect(page.getByText("Aurora Design")).toBeVisible();

  // --- Create an invoice with two line items at the 16% IVA default.
  await page.goto("/invoices/new");
  await page.getByLabel("Client").selectOption({ label: "Aurora Design" });
  await page
    .getByLabel("Due date")
    .fill(new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10));
  await page.getByLabel("Tax (IVA)").selectOption({ label: "16% IVA" });
  await page.getByPlaceholder("Line item 1 description").fill("Design work");
  await page.getByLabel("Line item 1 amount").fill("696.00");
  await page.getByRole("button", { name: "Add line" }).click();
  await page.getByPlaceholder("Line item 2 description").fill("Hosting");
  await page.getByLabel("Line item 2 amount").fill("464.00");
  // The client-side totals preview must match the server's math
  // before the form is ever submitted.
  await expect(page.getByText("MXN $1,160.00")).toBeVisible();
  await expect(page.getByText("MXN $1,000.00")).toBeVisible();
  await expect(page.getByText("MXN $160.00")).toBeVisible();
  await page.getByRole("button", { name: "Create invoice" }).click();

  // --- It appears in the list as a draft invoice with the computed total.
  await expect(page).toHaveURL(/\/invoices$/);
  const row = page.getByRole("listitem").filter({ hasText: "Aurora Design" });
  await expect(row).toBeVisible();
  // First invoice for a fresh user: INV-{year}-1 (per-user sequence).
  await expect(row.getByText(/^INV-\d{4}-1$/)).toBeVisible();
  await expect(row.getByText("Draft", { exact: true })).toBeVisible();
  await expect(row.getByText("MXN $1,160.00")).toBeVisible();

  // --- Send turns the draft into a sent invoice.
  await row.getByRole("button", { name: "Send" }).click();
  await expect(row.getByText("Sent", { exact: true })).toBeVisible();

  // --- The dashboard now tracks the sent amount as pending.
  await page.goto("/dashboard");
  await expect(page.getByText("Pending", { exact: true })).toBeVisible();
  await expect(page.getByText("MXN $1,160.00").first()).toBeVisible();
  await expect(page.getByText("MXN $0.00", { exact: true })).toBeVisible();
});
