import { Suspense } from "react";

import { signOutAction } from "@/app/(auth)/actions";
import { getUser } from "@/lib/dal";

/**
 * Protected area shell. Auth enforcement does NOT live here: Next.js
 * renders layout and page segments in parallel, so a layout redirect
 * cannot stop page content from reaching the RSC payload. Each page
 * enforces its own access via `requireUser()` (see src/lib/dal.ts).
 * The shell itself stays static; only the session chip is dynamic.
 */
export default function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-dvh">
      <header className="border-b border-zinc-200 dark:border-zinc-800">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between px-6 py-3">
          <span className="font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            cobro-link
          </span>
          <Suspense fallback={<span className="text-sm">…</span>}>
            <UserMenu />
          </Suspense>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl px-6 py-8">{children}</main>
    </div>
  );
}

async function UserMenu() {
  const user = await getUser();

  if (!user) {
    return null;
  }

  return (
    <div className="flex items-center gap-4 text-sm text-zinc-600 dark:text-zinc-400">
      <span>{user.email}</span>
      <form action={signOutAction}>
        <button
          type="submit"
          className="rounded-md border border-zinc-300 px-3 py-1 dark:border-zinc-700"
        >
          Sign out
        </button>
      </form>
    </div>
  );
}
