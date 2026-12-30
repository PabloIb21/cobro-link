import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { closeDb, getDb } from "@/db";
import { users } from "@/db/schema";
import { createUser, verifyCredentials } from "@/lib/users";

const VALID = "x".repeat(12);
const WRONG = "y".repeat(12);

const createdEmails: string[] = [];

function uniqueEmail(): string {
  const email = `t-${randomUUID()}@example.com`;
  createdEmails.push(email);
  return email;
}

afterAll(async () => {
  // File-scope hooks run even when the suite below is skipped — never
  // require the DB here (review finding R3-dbless-test-hook-failure).
  if (!process.env.DATABASE_URL) return;

  const db = getDb();
  for (const email of createdEmails) {
    await db.delete(users).where(eq(users.email, email));
  }
  await closeDb();
});

// Integration tests — require DATABASE_URL (CI provisions Postgres 17).
describe.skipIf(!process.env.DATABASE_URL)("users domain", () => {
  it("creates a user and never stores the input in clear text", async () => {
    const email = uniqueEmail();
    const result = await createUser({
      name: "Test User",
      email,
      password: VALID,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const db = getDb();
    const [row] = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    expect(row.name).toBe("Test User");
    // bcrypt hashes start with the algorithm prefix — and never contain the input.
    expect(row.passwordHash.startsWith("$2")).toBe(true);
    expect(row.passwordHash.includes(VALID)).toBe(false);
  });

  it("verifies matching credentials and rejects a wrong input", async () => {
    const email = uniqueEmail();
    await createUser({ name: "Test User", email, password: VALID });

    const good = await verifyCredentials(email, VALID);
    expect(good?.email).toBe(email);

    const bad = await verifyCredentials(email, WRONG);
    expect(bad).toBeNull();
  });

  it("returns null for an unknown email (no user oracle)", async () => {
    const unknown = await verifyCredentials(
      `missing-${randomUUID()}@example.com`,
      VALID,
    );
    expect(unknown).toBeNull();
  });

  it("rejects a duplicate email and stores it exactly once", async () => {
    const email = uniqueEmail();
    const first = await createUser({ name: "A", email, password: VALID });
    const second = await createUser({ name: "B", email, password: WRONG });

    expect(first.ok).toBe(true);
    expect(second).toEqual({ ok: false, reason: "email_taken" });

    const db = getDb();
    const rows = await db.select().from(users).where(eq(users.email, email));
    expect(rows).toHaveLength(1);
  });
});
