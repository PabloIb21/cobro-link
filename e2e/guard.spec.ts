import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

/**
 * Guard coverage reassigned to T8 from T2's review advisories
 * (odd/tasks/cobro-link-mvp.md L7): the DAL redirect and the public
 * pay page's not-found state need a real request/session context, so
 * they are proven here in a browser instead of unit tests.
 */

test("anonymous visitors hitting /dashboard land on /login", async ({
  page,
}) => {
  await page.goto("/dashboard");

  await expect(page).toHaveURL(/\/login$/);
});

test("an unknown payment link renders the neutral not-available state", async ({
  page,
}) => {
  const response = await page.goto(`/pay/${randomUUID()}`);

  // The public page answers 200 with a neutral card — an opaque token
  // guess must never crash or leak whether the invoice exists.
  expect(response?.status()).toBe(200);
  await expect(
    page.getByRole("heading", { name: "Pay your invoice" }),
  ).toBeVisible();
  await expect(page.getByText("This payment link is not available.")).toBeVisible();
});
