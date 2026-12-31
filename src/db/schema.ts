import {
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * Invoice lifecycle (server-side enforced, see odd/tasks/cobro-link-mvp.md):
 *
 *   draft ──send──▶ sent ──webhook: paid──▶ paid
 *                    ├──cron: due_date < now──▶ overdue ──webhook──▶ paid
 *                    └──owner──▶ void         └──owner──▶ void
 *
 * Only the Stripe webhook may transition to `paid`; only the invoice owner
 * may transition to `void`; `paid` and `void` are terminal.
 */
export const invoiceStatus = pgEnum("invoice_status", [
  "draft",
  "sent",
  "paid",
  "overdue",
  "void",
]);

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const clients = pgTable(
  "clients",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    email: text("email"),
    rfc: text("rfc"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index("clients_user_id_idx").on(t.userId)],
);

export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    /** INV-{year}-{seq}, unique per user. */
    number: text("number").notNull(),
    status: invoiceStatus("status").notNull().default("draft"),
    issueDate: date("issue_date").notNull(),
    dueDate: date("due_date").notNull(),
    /** Money is stored as integer cents — never floats. */
    subtotalCents: integer("subtotal_cents").notNull(),
    /** Tax rate in basis points (1600 = 16% IVA). */
    taxRateBp: integer("tax_rate_bp").notNull().default(1600),
    taxCents: integer("tax_cents").notNull(),
    totalCents: integer("total_cents").notNull(),
    currency: text("currency").notNull().default("MXN"),
    /** Opaque token for the public payment page /pay/[token]. */
    publicToken: text("public_token").notNull(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("invoices_user_number_uq").on(t.userId, t.number),
    uniqueIndex("invoices_public_token_uq").on(t.publicToken),
    index("invoices_user_status_idx").on(t.userId, t.status),
  ],
);

export const invoiceItems = pgTable(
  "invoice_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    description: text("description").notNull(),
    /** The full tax-inclusive amount for this line (IVA included). */
    amountCents: integer("amount_cents").notNull(),
    position: integer("position").notNull().default(0),
  },
  (t) => [index("invoice_items_invoice_idx").on(t.invoiceId)],
);

export const payments = pgTable("payments", {
  id: uuid("id").defaultRandom().primaryKey(),
  invoiceId: uuid("invoice_id")
    .notNull()
    .references(() => invoices.id, { onDelete: "cascade" }),
  /** Unique per Stripe session — webhook idempotency relies on this. */
  stripeSessionId: text("stripe_session_id").notNull().unique(),
  amountCents: integer("amount_cents").notNull(),
  status: text("status").notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const reminders = pgTable("reminders", {
  id: uuid("id").defaultRandom().primaryKey(),
  invoiceId: uuid("invoice_id")
    .notNull()
    .references(() => invoices.id, { onDelete: "cascade" }),
  sentAt: timestamp("sent_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  /** MVP stub channel: "log". Swappable via the Notifier interface. */
  channel: text("channel").notNull().default("log"),
});

/**
 * Fixed-window rate-limit counter (T5 credential throttling): one row per
 * throttle key (e.g. `login:{email}`, `login:ip:{ip}`). `window_start` marks
 * the current window; an upsert either increments `count` inside it or resets
 * both when the window has rolled over (src/lib/rate-limit.ts).
 */
export const throttleCounters = pgTable("throttle_counters", {
  id: uuid("id").defaultRandom().primaryKey(),
  key: text("key").notNull().unique(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
  count: integer("count").notNull().default(0),
});

export type User = typeof users.$inferSelect;
export type Client = typeof clients.$inferSelect;
export type Invoice = typeof invoices.$inferSelect;
export type NewInvoice = typeof invoices.$inferInsert;
export type InvoiceItem = typeof invoiceItems.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type Reminder = typeof reminders.$inferSelect;
export type InvoiceStatus = (typeof invoiceStatus.enumValues)[number];
