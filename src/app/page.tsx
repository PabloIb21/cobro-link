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
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col items-start justify-center gap-6 px-6">
      <span className="rounded-full border border-zinc-300 px-3 py-1 text-xs font-medium tracking-wide text-zinc-600 dark:border-zinc-700 dark:text-zinc-400">
        MXN · Stripe test mode
      </span>
      <h1 className="text-4xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
        Quote it, link it, get paid.
      </h1>
      <p className="max-w-xl text-lg leading-8 text-zinc-600 dark:text-zinc-400">
        cobro-link turns quotes into invoices with a public payment link, an
        idempotent Stripe webhook and automatic overdue reminders — built for
        Mexican freelancers.
      </p>
      <div className="flex gap-3">
        <Link
          href="/signup"
          className="rounded-md bg-zinc-900 px-5 py-2.5 text-base font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
        >
          Create account
        </Link>
        <Link
          href="/login"
          className="rounded-md border border-zinc-300 px-5 py-2.5 text-base font-medium text-zinc-900 dark:border-zinc-700 dark:text-zinc-100"
        >
          Sign in
        </Link>
      </div>
    </main>
  );
}
