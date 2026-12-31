import Link from "next/link";

import { AuthForm } from "@/components/auth-form";
import { loginAction } from "../actions";

export const metadata = { title: "Sign in to Cobrolink" };

export default function LoginPage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-6">
      <p className="mb-2 text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
        Cobrolink
      </p>
      <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
        Sign in to Cobrolink
      </h1>
      <p className="mt-1 mb-6 text-sm text-zinc-600 dark:text-zinc-400">
        New here?{" "}
        <Link className="underline underline-offset-2" href="/signup">
          Create an account
        </Link>
      </p>
      <AuthForm mode="login" action={loginAction} />
    </main>
  );
}
