import { Suspense } from "react";

import { requireUser } from "@/lib/dal";

/**
 * Cache Components contract (guides/authentication-with-cache-components):
 * anything outside a <Suspense> boundary prerenders into the static shell
 * and is therefore public. The page shell must stay session-free; the
 * authenticated content — and its guard — live behind the boundary.
 */
export default function DashboardPage() {
  return (
    <Suspense fallback={null}>
      <DashboardContent />
    </Suspense>
  );
}

async function DashboardContent() {
  const user = await requireUser();

  return (
    <section className="flex flex-col gap-2">
      <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
        Dashboard
      </h1>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Collected vs pending, days-to-payment and recent invoices land here in
        T7. Clients and invoices arrive in T3–T6.
      </p>
      <p className="text-sm text-zinc-500 dark:text-zinc-500">
        Signed in as {user.email}.
      </p>
    </section>
  );
}
