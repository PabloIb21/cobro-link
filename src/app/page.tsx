import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";

import { auth } from "@/auth";

// This route reads the session, so it keeps blocking on the server
// (documented opt-out for Cache Components).
export const instant = false;

export default async function Home() {
  // The session is request-time data: stop prerendering here.
  await connection();

  const session = await auth();

  if (session?.user) {
    redirect("/dashboard");
  }

  return (
    <main className="w-full">
      <section className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col items-start justify-center gap-6 px-6 py-16">
        <h1 className="text-4xl font-semibold tracking-tight text-zinc-900 sm:text-5xl dark:text-zinc-50">
          Invoice your work. Get paid sooner.
        </h1>
        <p className="max-w-xl text-lg leading-8 text-zinc-600 dark:text-zinc-400">
          Cobrolink turns your work into an invoice with a payment link
          your client can pay right away.
        </p>
        <div className="flex gap-3">
          <Link
            href="/signup"
            className="rounded-md bg-emerald-600 px-5 py-2.5 text-base font-medium text-white hover:bg-emerald-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 dark:bg-emerald-500 dark:hover:bg-emerald-400"
          >
            Create account
          </Link>
          <Link
            href="/login"
            className="rounded-md border border-zinc-300 px-5 py-2.5 text-base font-medium text-zinc-900 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-400 dark:border-zinc-700 dark:text-zinc-100 dark:hover:bg-zinc-800"
          >
            Sign in
          </Link>
        </div>
      </section>

      {/*
        Static product preview below the fold: a read-only invoice card
        rendered with the same markup and money format as the real pay
        page. The values are illustrative and hand-computed (2 × $6,000
        + 1 × $80 = $12,080 subtotal, 16% IVA = $1,932.80).
      */}
      <section className="mx-auto w-full max-w-2xl px-6 pb-24">
        <p className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
          What your clients see
        </p>
        <div className="mt-3 flex flex-col gap-4 rounded-lg border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
          <header className="flex items-baseline justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-zinc-800">
            <p className="font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
              Cobrolink
            </p>
            <p className="font-mono text-sm text-zinc-600 dark:text-zinc-400">
              Invoice INV-2026-2
            </p>
          </header>
          <div className="flex flex-col gap-0.5">
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-50">
              Estudio Norte
            </p>
            <p className="text-sm text-zinc-500 dark:text-zinc-500">
              Due 2026-03-06
            </p>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-zinc-500">
                <th className="py-2 font-medium">Description</th>
                <th className="w-16 py-2 text-right font-medium">Qty</th>
                <th className="py-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              <tr>
                <td className="py-2 text-zinc-700 dark:text-zinc-300">
                  Website redesign
                </td>
                <td className="py-2 text-right tabular-nums text-zinc-700 dark:text-zinc-300">
                  2
                </td>
                <td className="py-2 text-right tabular-nums text-zinc-900 dark:text-zinc-50">
                  MXN $12,000.00
                </td>
              </tr>
              <tr>
                <td className="py-2 text-zinc-700 dark:text-zinc-300">
                  Monthly hosting
                </td>
                <td className="py-2 text-right tabular-nums text-zinc-700 dark:text-zinc-300">
                  1
                </td>
                <td className="py-2 text-right tabular-nums text-zinc-900 dark:text-zinc-50">
                  MXN $80.00
                </td>
              </tr>
            </tbody>
          </table>
          <dl className="flex flex-col gap-1 text-sm text-zinc-600 dark:text-zinc-400">
            <div className="flex justify-between">
              <dt>Subtotal</dt>
              <dd className="tabular-nums">MXN $12,080.00</dd>
            </div>
            <div className="flex justify-between">
              <dt>Tax (16% IVA)</dt>
              <dd className="tabular-nums">MXN $1,932.80</dd>
            </div>
            <div className="flex justify-between text-base font-semibold text-zinc-900 dark:text-zinc-50">
              <dt>Total</dt>
              <dd className="tabular-nums">MXN $14,012.80</dd>
            </div>
          </dl>
          <button
            type="button"
            className="w-full rounded-md bg-emerald-600 px-4 py-3 text-base font-medium text-white hover:bg-emerald-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 dark:bg-emerald-500 dark:hover:bg-emerald-400"
          >
            Pay MXN $14,012.80
          </button>
          <p className="text-center text-xs text-zinc-500 dark:text-zinc-400">
            Secure checkout with Stripe
          </p>
        </div>
      </section>
    </main>
  );
}
