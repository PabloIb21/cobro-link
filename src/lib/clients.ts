import { and, asc, eq } from "drizzle-orm";

import { getDb } from "@/db";
import { clients, type Client } from "@/db/schema";
import type { ClientInput } from "@/lib/validation/clients";

/**
 * Client domain logic — no Next.js or Auth.js imports here, so it stays
 * directly testable against the database (same contract as
 * src/lib/users.ts). Ownership is part of every query: reads and writes
 * are scoped by userId, never checked separately.
 */

export type ClientMutationResult =
  | { ok: true }
  | { ok: false; reason: "not_found" };

export async function createClient(
  userId: string,
  input: ClientInput,
): Promise<Client> {
  const db = getDb();
  const [client] = await db
    .insert(clients)
    .values({
      userId,
      name: input.name,
      email: input.email ?? null,
      rfc: input.rfc ?? null,
    })
    .returning();

  return client;
}

export async function listClients(userId: string): Promise<Client[]> {
  const db = getDb();
  return db
    .select()
    .from(clients)
    .where(eq(clients.userId, userId))
    .orderBy(asc(clients.name));
}

/**
 * Full-record update (name, email, rfc): omitted optional fields are
 * cleared, matching the edit form which always submits every field.
 * Returns not_found when the client does not exist OR belongs to
 * another user.
 */
export async function updateClient(
  userId: string,
  clientId: string,
  input: ClientInput,
): Promise<ClientMutationResult> {
  const db = getDb();
  const [updated] = await db
    .update(clients)
    .set({ name: input.name, email: input.email ?? null, rfc: input.rfc ?? null })
    .where(and(eq(clients.id, clientId), eq(clients.userId, userId)))
    .returning({ id: clients.id });

  return updated ? { ok: true } : { ok: false, reason: "not_found" };
}

export async function deleteClient(
  userId: string,
  clientId: string,
): Promise<ClientMutationResult> {
  const db = getDb();
  const [deleted] = await db
    .delete(clients)
    .where(and(eq(clients.id, clientId), eq(clients.userId, userId)))
    .returning({ id: clients.id });

  return deleted ? { ok: true } : { ok: false, reason: "not_found" };
}
