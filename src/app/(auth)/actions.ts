"use server";

import { headers } from "next/headers";
import { AuthError } from "next-auth";

import { signIn, signOut } from "@/auth";
import { consumeRateLimit } from "@/lib/rate-limit";
import { createUser } from "@/lib/users";
import { signInSchema, signUpSchema } from "@/lib/validation/auth";

export type AuthFormState = { error: string } | undefined;

/**
 * Credential throttling (T5 — native review advisory folded in from T2):
 * DB-backed fixed windows, consumed BEFORE any expensive work
 * (bcrypt, DB reads). Two independent keys per attempt — by
 * (action,email) and by (action,ip from x-forwarded-for) — so a
 * targeted hammering of one account and a sprayed run from one host
 * each hit their own window. The email key is lowercased so case
 * variants cannot sidestep the counter.
 */
const LOGIN_LIMIT = 10;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const SIGNUP_LIMIT = 5;
const SIGNUP_WINDOW_MS = 60 * 60 * 1000;

async function isThrottled(
  action: "login" | "signup",
  email: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  const headerList = await headers();
  const forwardedFor = headerList.get("x-forwarded-for");
  const ip = forwardedFor?.split(",")[0]?.trim() || "unknown";

  const results = await Promise.all([
    consumeRateLimit(`${action}:email:${email.toLowerCase()}`, limit, windowMs),
    consumeRateLimit(`${action}:ip:${ip}`, limit, windowMs),
  ]);

  return results.some((result) => !result.allowed);
}

export async function loginAction(
  _prev: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const parsed = signInSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { error: "Enter a valid email and password." };
  }

  if (
    await isThrottled("login", parsed.data.email, LOGIN_LIMIT, LOGIN_WINDOW_MS)
  ) {
    // Identical to the invalid-credentials message: a throttle must
    // not become an oracle that separates counted attempts from failed
    // ones.
    return { error: "Invalid email or password." };
  }

  try {
    await signIn("credentials", {
      email: parsed.data.email,
      password: parsed.data.password,
      redirectTo: "/dashboard",
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return { error: "Invalid email or password." };
    }
    // NEXT_REDIRECT and friends must propagate.
    throw error;
  }
}

export async function signupAction(
  _prev: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const parsed = signUpSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid sign-up data." };
  }

  if (
    await isThrottled("signup", parsed.data.email, SIGNUP_LIMIT, SIGNUP_WINDOW_MS)
  ) {
    // Generic failure only: never reveals whether the account or the
    // attempt was the problem.
    return {
      error: "Could not create your account right now. Please try again later.",
    };
  }

  const result = await createUser(parsed.data);
  if (!result.ok) {
    return { error: "That email is already registered." };
  }

  try {
    await signIn("credentials", {
      email: parsed.data.email,
      password: parsed.data.password,
      redirectTo: "/dashboard",
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return { error: "Account created — please sign in." };
    }
    throw error;
  }
}

export async function signOutAction(): Promise<void> {
  await signOut({ redirectTo: "/login" });
}
