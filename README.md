# cobro-link

Collections SaaS-lite for Mexican freelancers: quote → invoice with a
server-enforced status machine → public payment link (Stripe test mode) →
idempotent webhook → overdue reminders via cron → metrics dashboard.

Full-stack portfolio project — Next.js 16 (App Router) monolith in TypeScript,
Drizzle ORM + PostgreSQL, Vitest, Playwright.

## Local setup

```bash
docker compose up -d              # local Postgres 17
npm install
echo "DATABASE_URL=postgresql://cobro:cobro@localhost:5432/cobro_link" > .env
npm run db:migrate                # apply drizzle/ migrations
npm run dev
```

`.env` holds a single var in local dev: `DATABASE_URL`. Never commit `.env`;
production points the same var at Neon.

## Environment

| Variable | Required | What it is |
|----------|----------|------------|
| `DATABASE_URL` | always | PostgreSQL connection string — locally `postgresql://cobro:cobro@localhost:5432/cobro_link` (docker compose), Neon in production. |
| `AUTH_SECRET` | production | Auth.js session signing secret — generate one with `openssl rand -base64 32` and set it in your Vercel project. |
| `STRIPE_SECRET_KEY` | to accept payments | Stripe **test-mode** secret API key — Stripe Dashboard → Developers → API keys. Test-mode keys carry the `sk_test_` prefix; live keys are out of MVP scope. |
| `STRIPE_WEBHOOK_SECRET` | to settle payments | Signing secret for the `checkout.session.completed` webhook — Stripe Dashboard → Developers → Webhooks (endpoint `/api/stripe/webhook`), or `stripe listen --forward-to localhost:3000/api/stripe/webhook` for local end-to-end runs. Test-mode secrets carry the `whsec_` prefix. |
| `CRON_SECRET` | for the overdue sweep | Shared secret Vercel Cron sends as `Authorization: Bearer …` when it calls `/api/cron/overdue` — generate one with `openssl rand -base64 32` and set it in your Vercel project. The endpoint fails closed (503) while the variable is unset, so it never runs unauthenticated. |

Keys live only in the environment — `.env` locally, Vercel project
settings in production — never in code. The suite, typecheck, lint and
build all pass with **no** Stripe keys set: without them the pay page
renders a neutral "payments are not configured" state instead of
creating a checkout session. The same holds for `CRON_SECRET`: without
it the cron endpoint answers 503 instead of running the sweep.

## Overdue reminders (cron)

A Vercel Cron job (`vercel.json`) calls `GET /api/cron/overdue` daily
at 06:00 UTC. The sweep flags every sent invoice whose due date has
passed as `overdue` and records a reminder for each newly overdue
invoice. Reminders are a **log-channel stub** in the MVP: delivery is a
row in the `reminders` table, behind a `Notifier` interface
(`src/lib/notifier.ts`) — swapping in an email provider (Resend) later
means adding one implementation, with no change to the sweep. The flip
is a compare-and-swap per row, so an invoice is never reminded twice,
no matter how often the job runs.

## Scripts

| Script | What it does |
|--------|--------------|
| `npm run dev` | Development server |
| `npm run build` / `start` | Production build / serve |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm test` | Vitest unit/integration suite |
| `npm run db:generate` | Generate a migration from schema changes |
| `npm run db:migrate` | Apply migrations |
| `npm run db:studio` | Drizzle Studio |

## Spec & task log

`odd/tasks/cobro-link-mvp.md` — scope, state machine, schema and per-task
progress for the MVP.
