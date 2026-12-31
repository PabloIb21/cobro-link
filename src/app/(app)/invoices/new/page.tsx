import Link from "next/link";
import { Suspense } from "react";

import { createQuoteAction } from "../actions";
import { InvoiceLinesEditor } from "@/components/invoice-lines-editor";
import { requireUser } from "@/lib/dal";
import { listClients } from "@/lib/clients";

export const metadata = { title: "New invoice / Cobrolink" };

const ERROR_MESSAGES: Record<string, string> = {
  invalid_input:
    "Please check the form. At least one line item needs a description, quantity and unit price.",
  client_not_found: "That client no longer exists. Pick another one.",
  number_conflict:
    "Could not assign an invoice number. Please try again.",
};

/**
 * Cache Components contract (see src/lib/dal.ts): the shell stays
 * session-free; the guarded, data-bound content is behind <Suspense>.
 */
export default function NewInvoicePage({
  searchParams,
}: PageProps<"/invoices/new">) {
  return (
    <Suspense fallback={null}>
      <NewInvoiceContent searchParams={searchParams} />
    </Suspense>
  );
}

async function NewInvoiceContent({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const user = await requireUser();
  const { error: rawError } = await searchParams;
  const error = Array.isArray(rawError) ? rawError[0] : rawError;
  const clientList = await listClients(user.id);

  const inputClass =
    "rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";
  const labelClass =
    "flex flex-col gap-1 text-sm text-zinc-700 dark:text-zinc-300";

  return (
    <section className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          New invoice
        </h1>
        <Link
          href="/invoices"
          className="text-sm text-zinc-600 underline dark:text-zinc-400"
        >
          Back to invoices
        </Link>
      </div>

      {error && ERROR_MESSAGES[error] && (
        <p
          role="alert"
          className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
        >
          {ERROR_MESSAGES[error]}
        </p>
      )}

      {clientList.length === 0 ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          You need a client first. Add one on the{" "}
          <Link href="/clients" className="underline dark:text-zinc-300">
            clients page
          </Link>
          .
        </p>
      ) : (
        <form
          action={createQuoteAction}
          className="flex flex-col gap-4 rounded-md border border-zinc-200 p-4 dark:border-zinc-800"
        >
          <div className="flex flex-wrap gap-4">
            <label className={labelClass}>
              Client
              <select name="clientId" required className={inputClass}>
                {clientList.map((client) => (
                  <option key={client.id} value={client.id}>
                    {client.name}
                  </option>
                ))}
              </select>
            </label>
            <label className={labelClass}>
              Due date
              <input
                name="dueDate"
                type="date"
                required
                className={inputClass}
              />
            </label>
          </div>

          <InvoiceLinesEditor />

          <button
            type="submit"
            className="w-fit rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 dark:bg-emerald-500 dark:hover:bg-emerald-400"
          >
            Create invoice
          </button>
        </form>
      )}
    </section>
  );
}
