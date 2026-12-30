import { z } from "zod";

/** Zod v4: `z.email()` is the top-level string-email API. */

export const signInSchema = z.object({
  email: z.email({ error: "Enter a valid email address." }),
  password: z.string().min(1, "Password is required."),
});

export const signUpSchema = z.object({
  name: z.string().trim().min(1, "Your name is required.").max(80),
  email: z.email({ error: "Enter a valid email address." }),
  // bcrypt only uses the first 72 BYTES of a passphrase; refuse longer ones.
  // (max() counts UTF-16 code units, so multibyte input slips past it.)
  password: z
    .string()
    .min(8, "Use at least 8 characters.")
    .refine((value) => Buffer.byteLength(value, "utf8") <= 72, {
      error: "Passwords longer than 72 bytes are not supported.",
    }),
});

export type SignInInput = z.infer<typeof signInSchema>;
export type SignUpInput = z.infer<typeof signUpSchema>;
