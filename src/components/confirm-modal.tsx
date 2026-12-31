"use client";

import { useId, useState } from "react";

/**
 * Client interactive controls for the app area.
 *
 * ConfirmForm — a two-step destructive action. The trigger renders a
 * button; clicking it opens a modal whose confirm button submits the
 * (unchanged) server action, so the domain sees exactly the same
 * FormData as before. No hidden confirm token is needed: the modal IS
 * the confirmation step, and the action's domain behavior is intact.
 *
 * CopyLinkButton lives in its own file
 * (src/components/copy-link-button.tsx).
 */

type ConfirmFormProps = {
  /** Modal heading, e.g. "Delete client". */
  title: string;
  /** Modal body explaining what the action does. */
  body: string;
  /** The destructive button's label inside the modal. */
  confirmLabel: string;
  /** The row-level button that opens the modal. */
  triggerLabel: string;
  /** Server action invoked by the confirm button (unchanged behavior). */
  action: (formData: FormData) => void | Promise<void>;
  /** Hidden form values forwarded to the action, e.g. { clientId }. */
  hiddenFields: Record<string, string>;
};

export function ConfirmForm({
  title,
  body,
  confirmLabel,
  triggerLabel,
  action,
  hiddenFields,
}: ConfirmFormProps) {
  const [open, setOpen] = useState(false);
  const titleId = useId();

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 dark:border-zinc-700 dark:text-red-400 dark:hover:bg-red-950"
      >
        {triggerLabel}
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 px-4"
          onClick={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-sm rounded-lg border border-zinc-200 bg-white p-6 shadow-lg dark:border-zinc-800 dark:bg-zinc-950"
          >
            <h2
              id={titleId}
              className="text-base font-semibold text-zinc-900 dark:text-zinc-50"
            >
              {title}
            </h2>
            <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
              {body}
            </p>
            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-400 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Cancel
              </button>
              <form action={action}>
                {Object.entries(hiddenFields).map(([name, value]) => (
                  <input
                    key={name}
                    type="hidden"
                    name={name}
                    value={value}
                  />
                ))}
                <button
                  type="submit"
                  className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 dark:bg-red-500 dark:hover:bg-red-400"
                >
                  {confirmLabel}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
