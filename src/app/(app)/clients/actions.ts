"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requireUser } from "@/lib/dal";
import { createClient, deleteClient, updateClient } from "@/lib/clients";
import { clientInputSchema } from "@/lib/validation/clients";

/**
 * Server actions for the clients page. HTML validation gives the user
 * instant feedback; the Zod schemas here are the enforced contract.
 * Failures surface as a redirect to /clients?error={code} — the page
 * maps known codes to messages (no client-side state needed).
 */

const clientIdSchema = z.uuid();

function readClientForm(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim();
  const rfc = String(formData.get("rfc") ?? "").trim();

  return {
    name: String(formData.get("name") ?? ""),
    // An untouched optional field arrives as "" — the schema wants undefined.
    email: email === "" ? undefined : email,
    rfc: rfc === "" ? undefined : rfc,
  };
}

export async function createClientAction(formData: FormData): Promise<void> {
  const user = await requireUser();

  const parsed = clientInputSchema.safeParse(readClientForm(formData));
  if (!parsed.success) {
    redirect("/clients?error=invalid_input");
  }

  await createClient(user.id, parsed.data);
  revalidatePath("/clients");
}

export async function updateClientAction(formData: FormData): Promise<void> {
  const user = await requireUser();

  const clientId = String(formData.get("clientId") ?? "");
  const parsed = clientInputSchema.safeParse(readClientForm(formData));
  if (!clientIdSchema.safeParse(clientId).success || !parsed.success) {
    redirect("/clients?error=invalid_input");
  }

  const result = await updateClient(user.id, clientId, parsed.data);
  if (!result.ok) {
    redirect("/clients?error=not_found");
  }

  revalidatePath("/clients");
}

export async function deleteClientAction(formData: FormData): Promise<void> {
  const user = await requireUser();

  const clientId = String(formData.get("clientId") ?? "");
  if (!clientIdSchema.safeParse(clientId).success) {
    redirect("/clients?error=invalid_input");
  }

  const result = await deleteClient(user.id, clientId);
  if (!result.ok) {
    redirect("/clients?error=not_found");
  }

  // Deleting a client cascades to their invoices — refresh both lists.
  revalidatePath("/clients");
  revalidatePath("/invoices");
}
