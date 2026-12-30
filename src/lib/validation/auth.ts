import { z } from "zod";

/** Zod v4: `z.email()` is the top-level string-email API. */

export const signInSchema = z.object({
  email: z.email({ error: "Enter a valid email address." }),
  password: z.string().min(1, "Password is required."),
});

export const signUpSchema = z.object({
  name: z.string().trim().min(1, "Your name is required.").max(80),
  email: z.email({ error: "Enter a valid email address." }),
  // bcrypt only uses the first 72 bytes of a password; refuse longer ones.
  password: z
    .string()
    .min(8, "Use at least 8 characters.")
    .max(72, "Passwords longer than 72 characters are not supported."),
});

export type SignInInput = z.infer<typeof signInSchema>;
export type SignUpInput = z.infer<typeof signUpSchema>;
