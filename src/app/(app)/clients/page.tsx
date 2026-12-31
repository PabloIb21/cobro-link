import { Suspense } from "react";

import {
  createClientAction,
  deleteClientAction,
  updateClientAction,
} from "./actions";
import { ConfirmForm } from "@/components/confirm-modal";
import { requireUser } from "@/lib/dal";
import { listClients } from "@/lib/clients";

const ERROR_MESSAGES: Record<string, string> = {
  invalid_input: "Please check the form. Some values were invalid.",
  not_found: "That client no longer exists.",
};

/**
 * Cache Components contract (see src/lib/dal.ts): the shell stays
 * session-free; the guarded, data-bound content is behind <Suspense>.
 */
export default function ClientsPage({
  searchParams,
}: PageProps<"/clients">) {
  return (
    <Suspense fallback={null}>
      <ClientsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function ClientsContent({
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
  const secondaryButtonClass =
    "rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-400 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800";

  return (
    <section className="flex flex-col gap-6">
      <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
        Clients
      </h1>

      {error && ERROR_MESSAGES[error] && (
        <p
          role="alert"
          className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
        >
          {ERROR_MESSAGES[error]}
        </p>
      )}

      {/*
        The add form is collapsed behind its summary. The key is the
        client count: a successful create revalidates the page with a
        longer list, the key changes, and React remounts the <details>
        closed — so the form hides itself after a successful submit,
        while a failed submit (same count) keeps it open.
      */}
      <details key={clientList.length}>
        <summary
          role="button"
          className="w-fit list-none rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-400 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800 [&::-webkit-details-marker]:hidden"
        >
          Add client
        </summary>
        <form
          action={createClientAction}
          className="mt-3 flex flex-col gap-3 rounded-md border border-zinc-200 p-4 dark:border-zinc-800"
        >
          <h2 className="text-sm font-medium text-zinc-900 dark:text-zinc-50">
            Add a client
          </h2>
          <div className="flex flex-wrap gap-3">
            <label className={labelClass}>
              Name
              <input name="name" required maxLength={80} className={inputClass} />
            </label>
            <label className={labelClass}>
              Email
              <input name="email" type="email" className={inputClass} />
            </label>
            <label className={labelClass}>
              RFC
              <input name="rfc" minLength={3} maxLength={13} className={inputClass} />
            </label>
          </div>
          <button
            type="submit"
            className="w-fit rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 dark:bg-emerald-500 dark:hover:bg-emerald-400"
          >
            Save client
          </button>
        </form>
      </details>

      {clientList.length === 0 ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          No clients yet. Add your first one above.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {clientList.map((client) => (
            <li
              key={client.id}
              className="rounded-md border border-zinc-200 p-4 dark:border-zinc-800"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-medium text-zinc-900 dark:text-zinc-50">
                    {client.name}
                  </p>
                  <p className="text-sm text-zinc-600 dark:text-zinc-400">
                    {[
                      client.email ?? "no email",
                      client.rfc ? `RFC ${client.rfc}` : null,
                      `added ${client.createdAt.toISOString().slice(0, 10)}`,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </p>
                </div>
                <ConfirmForm
                  triggerLabel="Delete"
                  title="Delete client"
                  body="This deletes the client and every invoice sent to them. This cannot be undone."
                  confirmLabel="Delete"
                  action={deleteClientAction}
                  hiddenFields={{ clientId: client.id }}
                />
              </div>
              <details className="mt-3">
                <summary
                  role="button"
                  className="w-fit list-none rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-400 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800 [&::-webkit-details-marker]:hidden"
                >
                  Edit
                </summary>
                <form
                  action={updateClientAction}
                  className="mt-3 flex flex-wrap items-end gap-3"
                >
                  <input type="hidden" name="clientId" value={client.id} />
                  <label className={labelClass}>
                    Name
                    <input
                      name="name"
                      required
                      maxLength={80}
                      defaultValue={client.name}
                      className={inputClass}
                    />
                  </label>
                  <label className={labelClass}>
                    Email
                    <input
                      name="email"
                      type="email"
                      defaultValue={client.email ?? ""}
                      className={inputClass}
                    />
                  </label>
                  <label className={labelClass}>
                    RFC
                    <input
                      name="rfc"
                      minLength={3}
                      maxLength={13}
                      defaultValue={client.rfc ?? ""}
                      className={inputClass}
                    />
                  </label>
                  <button type="submit" className={secondaryButtonClass}>
                    Save changes
                  </button>
                </form>
              </details>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
