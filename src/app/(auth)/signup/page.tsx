import Link from "next/link";

import { AuthForm } from "@/components/auth-form";
import { signupAction } from "../actions";

export const metadata = { title: "Create account / Cobrolink" };

export default function SignupPage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-6">
      <p className="mb-2 text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
        Cobrolink
      </p>
      <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
        Create your account
      </h1>
      <p className="mt-1 mb-6 text-sm text-zinc-600 dark:text-zinc-400">
        Already registered?{" "}
        <Link className="underline underline-offset-2" href="/login">
          Sign in
        </Link>
      </p>
      <AuthForm mode="signup" action={signupAction} />
    </main>
  );
}
