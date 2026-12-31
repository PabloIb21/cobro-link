import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

/**
 * Keyless pay flow — the E2E environment sets no STRIPE_SECRET_KEY, so
 * every payment-side state must render as a neutral card or notice,
 * never a crash.
 *
 * The pay link is exposed on sent/overdue rows in the invoices list
 * (a "Pay link" button); this spec seeds a sent invoice through the UI
 * only and then follows the real link to the pay page, proving both
 * the payable card and the keyless not_configured click path.
 */

const PASSWORD = "correct horse battery";

test("a UI-seeded sent invoice exposes its pay link; the keyless Pay click renders a state", async ({
  page,
}) => {
  // Seed through the UI only: fresh user, one client, one-item
  // invoice (3 × $90.00 + 16% IVA = $313.20), then send it.
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("E2E Pay Runner");
  await page
    .getByLabel("Email")
    .fill(`e2e-${randomUUID()}@example.com`);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto("/clients");
  await page.getByRole("button", { name: "Add client" }).click();
  await page.getByLabel("Name").fill("Pacific Coffee");
  await page.getByRole("button", { name: "Save client" }).click();
  await expect(page.getByText("Pacific Coffee")).toBeVisible();

  await page.goto("/invoices/new");
  await page.getByLabel("Client").selectOption({ label: "Pacific Coffee" });
  await page
    .getByLabel("Due date")
    .fill(new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10));
  await page.getByLabel("Tax (IVA)").selectOption({ label: "16% IVA" });
  await page.getByPlaceholder("Line item 1 description").fill("Monthly retainer");
  await page.getByPlaceholder("Qty").first().fill("3");
  await page.getByPlaceholder("Unit price (MXN)").first().fill("90.00");
  await page.getByRole("button", { name: "Create invoice" }).click();
  await expect(page).toHaveURL(/\/invoices$/);

  const row = page.getByRole("listitem").filter({ hasText: "Pacific Coffee" });
  await expect(row.getByText("MXN $313.20")).toBeVisible();
  await row.getByRole("button", { name: "Send" }).click();
  await expect(row.getByText("Sent", { exact: true })).toBeVisible();

  // The exposed pay link navigates to the public pay page, which
  // shows the payable card — the tax-inclusive total in the Pay
  // button (role-unique: no substring ambiguity with streamed DOM).
  await row.getByRole("link", { name: "Pay link" }).click();
  await expect(
    page.getByRole("heading", { name: "Pay your invoice" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Pay MXN $313.20" }),
  ).toBeVisible();

  // Keyless environment: Pay must surface the not_configured state.
  await page.getByRole("button", { name: "Pay MXN $313.20" }).click();
  await expect(page).toHaveURL(/\/pay\/.+\?error=not_configured$/);
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Payments are not configured on this deployment yet." }),
  ).toBeVisible();
});

test("post-redirect notices render as states, including the keyless one", async ({
  page,
}) => {
  const token = randomUUID();

  // The exact notice payAction redirects to when no Stripe key is set
  // (src/app/pay/[token]/actions.ts) — proven to render here even
  // though the click-path to it is unreachable without a real link.
  await page.goto(`/pay/${token}?error=not_configured`);
  await expect(
    page.getByRole("status").filter({
      hasText: "Payments are not configured on this deployment yet.",
    }),
  ).toBeVisible();

  // Stripe's cancel return URL renders the same way.
  await page.goto(`/pay/${token}?status=cancelled`);
  await expect(
    page.getByRole("status").filter({ hasText: "Payment cancelled." }),
  ).toBeVisible();
  await expect(page.getByText("This payment link is not available.")).toBeVisible();
});

test("inherited-key query params never reach the renderer", async ({ page }) => {
  // Regression guard for the T5 review finding (L8): query params
  // named after Object.prototype members must not crash the page or
  // render as a notice — noticeFor() is an own-property lookup only.
  const response = await page.goto(
    `/pay/${randomUUID()}?status=constructor&error=toString&valueOf=1&hasOwnProperty=x`,
  );

  expect(response?.status()).toBe(200);
  await expect(
    page.getByRole("heading", { name: "Pay your invoice" }),
  ).toBeVisible();
  await expect(page.getByText("This payment link is not available.")).toBeVisible();
  await expect(page.getByRole("status")).toHaveCount(0);
});
