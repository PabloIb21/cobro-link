"use client";

import { useActionState } from "react";

import type { AuthFormState } from "@/app/(auth)/actions";

type Props = {
  mode: "login" | "signup";
  action: (state: AuthFormState, formData: FormData) => Promise<AuthFormState>;
};

export function AuthForm({ mode, action }: Props) {
  const [state, formAction, pending] = useActionState(action, undefined);

  const inputClass =
    "rounded-md border border-zinc-300 px-3 py-2 text-base text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";
  const labelClass =
    "flex flex-col gap-1 text-sm text-zinc-700 dark:text-zinc-300";

  return (
    <form action={formAction} className="flex w-full flex-col gap-4">
      {mode === "signup" && (
        <label className={labelClass}>
          Your name
          <input name="name" type="text" required maxLength={80} className={inputClass} />
        </label>
      )}

      <label className={labelClass}>
        Email
        <input name="email" type="email" required className={inputClass} />
      </label>

      <label className={labelClass}>
        Password
        <input
          name="password"
          type="password"
          required
          minLength={mode === "signup" ? 8 : undefined}
          maxLength={72}
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          className={inputClass}
        />
      </label>

      {state?.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {state.error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-emerald-600 px-4 py-2 text-base font-medium text-white hover:bg-emerald-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:opacity-60 dark:bg-emerald-500 dark:hover:bg-emerald-400"
      >
        {pending ? "Working…" : mode === "login" ? "Sign in" : "Create account"}
      </button>
    </form>
  );
}
