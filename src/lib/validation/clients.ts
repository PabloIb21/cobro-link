import { z } from "zod";

/** Zod v4: `z.email()` is the top-level string-email API. */

export const clientInputSchema = z.object({
  name: z.string().trim().min(1, "Client name is required.").max(80),
  // Optional on purpose: not every freelance client has an email yet.
  email: z.email({ error: "Enter a valid email address." }).optional(),
  // Mexican RFC (tax ID) — 3 to 13 characters.
  rfc: z
    .string()
    .trim()
    .min(3, "RFC must be at least 3 characters.")
    .max(13)
    .optional(),
});

export type ClientInput = z.infer<typeof clientInputSchema>;
