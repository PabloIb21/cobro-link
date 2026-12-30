import { getDb } from "@/db";
import { reminders } from "@/db/schema";

/**
 * Reminder delivery seam (T6, odd/tasks/cobro-link-mvp.md): the cron
 * sweep (src/lib/reminders.ts) depends on this interface, never on a
 * concrete provider. The MVP ships exactly one implementation —
 * LogNotifier, whose "log channel" is a row in the reminders table —
 * and an email provider (Resend) becomes a second implementation later,
 * with no change to the sweep. No Next.js imports here.
 */

/** Everything a reminder needs to render, whichever channel delivers it. */
export type ReminderInput = {
  /** The invoice the reminder is about — also the reminders row key. */
  invoiceId: string;
  /** INV-{year}-{seq}, as the client knows it. */
  invoiceNumber: string;
  /** Joined from clients — reminders greet a person, not an id. */
  clientName: string;
  /** Integer cents, IVA-inclusive. */
  totalCents: number;
  /** ISO date (YYYY-MM-DD) — the date the invoice fell due. */
  dueDate: string;
};

export interface Notifier {
  notifyReminder(input: ReminderInput): Promise<void>;
}

/**
 * The MVP's only channel: the DB row IS the log — channel "log",
 * sentAt defaulted by the schema. No console output, no email.
 */
export class LogNotifier implements Notifier {
  async notifyReminder(input: ReminderInput): Promise<void> {
    const db = getDb();
    await db
      .insert(reminders)
      .values({ invoiceId: input.invoiceId, channel: "log" });
  }
}

/** Default delivery channel for runOverdueSweep. */
export const logNotifier: Notifier = new LogNotifier();
