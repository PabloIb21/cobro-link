import { eq } from "drizzle-orm";

import { getDb } from "@/db";
import { users } from "@/db/schema";
import { hashPassword, verifyPassword } from "@/lib/password";

export type AuthUser = {
  id: string;
  email: string;
  name: string;
};

export type CreateUserResult =
  | { ok: true; user: AuthUser }
  | { ok: false; reason: "email_taken" };

const UNIQUE_VIOLATION = "23505";

let dummyHash: string | undefined;

/**
 * Drizzle wraps driver errors (DrizzleQueryError) — the pg error code can
 * live on the error itself or on its `cause`.
 */
function pgErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;

  const direct = (error as { code?: unknown }).code;
  if (typeof direct === "string") return direct;

  const caused = (error as { cause?: { code?: unknown } }).cause?.code;
  if (typeof caused === "string") return caused;

  return undefined;
}

/**
 * Domain logic for account creation — no Next.js or Auth.js imports here,
 * so it stays directly testable against the database.
 */
export async function createUser(input: {
  name: string;
  email: string;
  password: string;
}): Promise<CreateUserResult> {
  const db = getDb();
  const passwordHash = await hashPassword(input.password);

  try {
    const [user] = await db
      .insert(users)
      .values({
        name: input.name,
        email: input.email,
        passwordHash,
      })
      .returning({ id: users.id, email: users.email, name: users.name });

    return { ok: true, user };
  } catch (error) {
    if (pgErrorCode(error) === UNIQUE_VIOLATION) {
      return { ok: false, reason: "email_taken" };
    }
    throw error;
  }
}

/** Returns the user when email + password match, `null` otherwise. */
export async function verifyCredentials(
  email: string,
  password: string,
): Promise<AuthUser | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (!row) {
    // Equalize work on unknown emails so response timing does not become
    // a user-existence oracle. The hash is generated at runtime, never stored.
    dummyHash ??= await hashPassword("cobro-link-timing-equalizer");
    await verifyPassword(password, dummyHash);
    return null;
  }

  const valid = await verifyPassword(password, row.passwordHash);
  if (!valid) return null;

  return { id: row.id, email: row.email, name: row.name };
}
