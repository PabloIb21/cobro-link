import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { closeDb, getDb } from "@/db";
import { clients as clientsTable, users } from "@/db/schema";
import {
  createClient,
  deleteClient,
  listClients,
  updateClient,
} from "@/lib/clients";
import { createUser } from "@/lib/users";
import { clientInputSchema } from "@/lib/validation/clients";

const PASSWORD = "x".repeat(12);

const createdEmails: string[] = [];

function uniqueEmail(): string {
  const email = `t3c-${randomUUID()}@example.com`;
  createdEmails.push(email);
  return email;
}

/** A throwaway user row to satisfy the clients.user_id FK; deleting the
 *  user in afterAll cascades to every client created here. */
async function newUser(): Promise<string> {
  const email = uniqueEmail();
  const result = await createUser({
    name: "T3 Clients",
    email,
    password: PASSWORD,
  });
  if (!result.ok) throw new Error("test setup failed: could not create user");
  return result.user.id;
}

afterAll(async () => {
  // File-scope hooks run even when the suites below are skipped — never
  // require the DB here (review finding R3-dbless-test-hook-failure).
  if (!process.env.DATABASE_URL) return;

  const db = getDb();
  for (const email of createdEmails) {
    await db.delete(users).where(eq(users.email, email));
  }
  await closeDb();
});

// Integration tests — require DATABASE_URL (CI provisions Postgres 17).
describe.skipIf(!process.env.DATABASE_URL)("clients domain", () => {
  it("creates a client owned by the user and persists optional fields", async () => {
    const userId = await newUser();
    const client = await createClient(userId, {
      name: "Acme SA de CV",
      email: "billing@acme.example",
      rfc: "ACM123456789",
    });

    const db = getDb();
    const [row] = await db
      .select()
      .from(clientsTable)
      .where(eq(clientsTable.id, client.id))
      .limit(1);

    expect(row).toMatchObject({
      userId,
      name: "Acme SA de CV",
      email: "billing@acme.example",
      rfc: "ACM123456789",
    });
  });

  it("creates a client with only a name (email and rfc stay null)", async () => {
    const userId = await newUser();
    const client = await createClient(userId, { name: "Solo Nombre" });

    const db = getDb();
    const [row] = await db
      .select()
      .from(clientsTable)
      .where(eq(clientsTable.id, client.id))
      .limit(1);

    expect(row.name).toBe("Solo Nombre");
    expect(row.email).toBeNull();
    expect(row.rfc).toBeNull();
  });

  it("lists only the requesting user's clients, ordered by name", async () => {
    const a = await newUser();
    const b = await newUser();
    await createClient(a, { name: "Zeta Client" });
    await createClient(a, { name: "Alpha Client" });
    await createClient(b, { name: "Intruder Client" });

    const names = (await listClients(a)).map((client) => client.name);
    expect(names).toEqual(["Alpha Client", "Zeta Client"]);
  });

  it("updates own client and clears omitted optional fields", async () => {
    const userId = await newUser();
    const client = await createClient(userId, {
      name: "Old Name",
      email: "old@example.com",
      rfc: "OLD123456789",
    });

    const result = await updateClient(userId, client.id, { name: "New Name" });
    expect(result).toEqual({ ok: true });

    const db = getDb();
    const [row] = await db
      .select()
      .from(clientsTable)
      .where(eq(clientsTable.id, client.id))
      .limit(1);

    expect(row.name).toBe("New Name");
    expect(row.email).toBeNull();
    expect(row.rfc).toBeNull();
  });

  it("refuses to update or delete another user's client", async () => {
    const owner = await newUser();
    const intruder = await newUser();
    const client = await createClient(owner, { name: "Owner's Client" });

    expect(
      await updateClient(intruder, client.id, { name: "Hijacked" }),
    ).toEqual({ ok: false, reason: "not_found" });
    expect(await deleteClient(intruder, client.id)).toEqual({
      ok: false,
      reason: "not_found",
    });

    const db = getDb();
    const [row] = await db
      .select()
      .from(clientsTable)
      .where(eq(clientsTable.id, client.id))
      .limit(1);
    expect(row.name).toBe("Owner's Client");

    expect(await deleteClient(owner, client.id)).toEqual({ ok: true });
    const rows = await db
      .select()
      .from(clientsTable)
      .where(eq(clientsTable.id, client.id));
    expect(rows).toHaveLength(0);
  });
});

describe("client input validation", () => {
  it("accepts a full client and a name-only client", () => {
    expect(
      clientInputSchema.safeParse({
        name: "Acme",
        email: "a@b.com",
        rfc: "ACM123456789",
      }).success,
    ).toBe(true);
    expect(clientInputSchema.safeParse({ name: "Acme" }).success).toBe(true);
  });

  it("rejects a missing name and a name over 80 characters", () => {
    expect(clientInputSchema.safeParse({ name: "   " }).success).toBe(false);
    expect(clientInputSchema.safeParse({ name: "x".repeat(81) }).success).toBe(
      false,
    );
  });

  it("rejects an invalid email", () => {
    expect(
      clientInputSchema.safeParse({ name: "A", email: "not-an-email" })
        .success,
    ).toBe(false);
  });

  it("rejects an rfc outside 3..13 characters", () => {
    expect(clientInputSchema.safeParse({ name: "A", rfc: "AB" }).success).toBe(
      false,
    );
    expect(
      clientInputSchema.safeParse({ name: "A", rfc: "A".repeat(14) }).success,
    ).toBe(false);
  });
});
