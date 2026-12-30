import Link from "next/link";
import { Suspense } from "react";

import { createQuoteAction } from "../actions";
import { requireUser } from "@/lib/dal";
import { listClients } from "@/lib/clients";

/** Fixed parallel rows — rows left without a description are ignored. */
const ITEM_ROWS = [0, 1, 2, 3];

const ERROR_MESSAGES: Record<string, string> = {
  invalid_input:
    "Please check the form — at least one line item needs a description, quantity and unit price.",
  client_not_found: "That client no longer exists — pick another one.",
  number_conflict:
    "Could not assign an invoice number — please try again.",
};

/**
 * Cache Components contract (see src/lib/dal.ts): the shell stays
 * session-free; the guarded, data-bound content is behind <Suspense>.
 */
export default function NewQuotePage({
  searchParams,
}: PageProps<"/invoices/new">) {
  return (
    <Suspense fallback={null}>
      <NewQuoteContent searchParams={searchParams} />
    </Suspense>
  );
}

async function NewQuoteContent({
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
          New quote
        </h1>
        <Link
          href="/invoices"
          className="text-sm text-zinc-600 underline dark:text-zinc-400"
        >
          Back to invoices
        </Link>
      </div>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        A quote is a draft invoice; unit prices are in MXN and stored as
        integer cents.
      </p>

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
          You need a client first — add one on the{" "}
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
            <label className={labelClass}>
              Tax rate
              <select name="taxRateBp" defaultValue="1600" className={inputClass}>
                <option value="1600">16% IVA</option>
                <option value="800">8%</option>
                <option value="0">0%</option>
              </select>
            </label>
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm text-zinc-700 dark:text-zinc-300">
              Line items — leave unused rows blank
            </legend>
            {ITEM_ROWS.map((row) => (
              <div key={row} className="flex flex-wrap gap-2">
                <input
                  name="description"
                  maxLength={200}
                  placeholder={`Line item ${row + 1} description`}
                  className={`min-w-48 flex-1 ${inputClass}`}
                />
                <input
                  name="qty"
                  type="number"
                  min={1}
                  max={10000}
                  defaultValue={row === 0 ? 1 : undefined}
                  placeholder="Qty"
                  className={`w-20 ${inputClass}`}
                />
                <input
                  name="unitPrice"
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="Unit price (MXN)"
                  className={`w-44 ${inputClass}`}
                />
              </div>
            ))}
          </fieldset>

          <button
            type="submit"
            className="w-fit rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
          >
            Create quote
          </button>
        </form>
      )}
    </section>
  );
}
