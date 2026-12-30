import "server-only";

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
 */
export async function requireUser(): Promise<SessionUser> {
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
  const session = await auth();
  const user = session?.user;

  if (!user?.id || !user.email) {
    return null;
  }

  return { id: user.id, email: user.email, name: user.name ?? null };
}
