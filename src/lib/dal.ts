import "server-only";

import { connection } from "next/server";
import { redirect } from "next/navigation";

import { auth } from "@/auth";

export type SessionUser = {
  id: string;
  email: string;
  name: string | null;
};

/**
 * Data Access Layer guard. Next.js renders layout and page segments in
 * parallel — a layout redirect does not stop the page from reaching the
 * RSC payload — so every protected page must call this before rendering.
 *
 * Cache Components prerenders the static shell of every route, this
 * guard included. Auth.js reaches crypto.getRandomValues before the
 * cookie dynamic signal, which crashed the prerender pass and let the
 * Next dev overlay leak into the DOM (its “Render on the client” docs
 * link even collides with Playwright label matching in CI). Awaiting
 * connection() opts the segment into request-time rendering first, so
 * the prerender bails cleanly instead of erroring.
 */
export async function requireUser(): Promise<SessionUser> {
  await connection();

  const session = await auth();
  const user = session?.user;

  if (!user?.id || !user.email) {
    redirect("/login");
  }

  return { id: user.id, email: user.email, name: user.name ?? null };
}

/**
 * Non-redirecting read for shell UI (nav, user menu). Returns null for
 * anonymous visitors instead of bouncing them.
 */
export async function getUser(): Promise<SessionUser | null> {
  await connection();

  const session = await auth();
  const user = session?.user;

  if (!user?.id || !user.email) {
    return null;
  }

  return { id: user.id, email: user.email, name: user.name ?? null };
}
