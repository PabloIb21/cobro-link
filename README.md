# cobro-link

Collections SaaS-lite for Mexican freelancers: quote → invoice with a
server-enforced status machine → public payment link (Stripe test mode) →
idempotent webhook → overdue reminders via cron → metrics dashboard.

A full-stack portfolio project built to prove end-to-end ownership in
TypeScript: auth, a relational state machine, money, background jobs,
tests, CI and deploy — not just UI. Every number in the
**Measured, not claimed** section below comes from a test run in this
repository, not from a feature list.

## What it does

A freelancer signs up, adds a client, and writes a quote with line
items (amounts in MXN, integer cents, with the selected IVA already
included — 16% by default; the app derives the subtotal and tax
backwards from what the client pays). Sending the
quote turns it into an invoice with a public payment link; the client
pays through Stripe test-mode checkout; an idempotent webhook marks
the invoice paid; a daily cron flags overdue invoices and queues
reminders; the dashboard shows collected vs pending and the median
days-to-payment.

## Architecture

**Next.js 16 monolith (App Router)**, TypeScript end to end — one
deployable, one codebase, with backend rigor kept explicit: Drizzle
schema + versioned migrations, server actions with closed-set error
redirects, and a domain layer (`src/lib`) that owns every rule the UI
merely displays.

- **DAL-based auth guard** (`src/lib/dal.ts`). Next.js renders layout
  and page segments *in parallel*, so a redirect in the layout cannot
  stop page content from reaching the RSC payload — which is why every
  protected page calls `requireUser()` itself instead of trusting a
  "protected layout".
- **Invoice state machine with compare-and-swap** (`src/lib/invoice-state.ts`,
  `src/lib/invoices.ts`). `draft → sent → paid`, with `overdue` via
  cron and `void` via owner; every transition is a single conditional
  UPDATE (`WHERE status = expected`), so a row that flips between the
  read and the write simply fails instead of double-applying.
- **Idempotent Stripe webhook with a reservation upsert**
  (`src/lib/payments.ts`). Checkout reserves a `payments` row; the
  webhook completes that same row by unique session id — a duplicate
  `checkout.session.completed` delivery no-ops, and a payment can
  never stay pending forever.
- **Fail-closed cron** (`/api/cron/overdue`). The sweep answers 503
  while `CRON_SECRET` is unset — it never runs unauthenticated. The
  overdue flip itself is a compare-and-swap, so re-running the job
  never double-reminds.
- **Zero-dependency dashboard.** The collected-vs-pending chart is a
  pure-CSS proportion bar — no chart library, nothing added to
  `package.json` for it.

## Measured, not claimed

All numbers below are from actual runs of this repository's suites.

- **84 Vitest tests (11 files)** — `npm test` against a real Postgres:
  84 passed. The suite includes the full **5×5 transition matrix** of
  the invoice state machine (every from/to pair), webhook idempotency
  (a sent invoice settles exactly once across duplicate deliveries), a
  **CAS race proven with a real second Postgres connection** holding
  the row lock while the transition is attempted, and the byte-exact
  bcrypt passphrase limit (exactly 72 bytes accepted, 144 rejected).
- **Without `DATABASE_URL`: 42 passed, 42 skipped, exit 0** — unit
  tests still gate every commit; DB-bound integration tests skip
  cleanly instead of crashing.
- **6 Playwright E2E tests (3 files)** — `npm run test:e2e`, Chromium,
  against `next dev`: anonymous `/dashboard` redirects to `/login`; an
  unknown `/pay/<uuid>` renders the neutral not-available state (HTTP
  200, no crash); post-redirect notices on the public pay page render
  as states — including the keyless `not_configured` notice, since the
  E2E environment sets no Stripe keys; inherited-key query params
  (`?status=constructor&error=toString`) never reach the renderer; and
  the full happy path — signup → client → two-item quote at 16% IVA →
  send → the dashboard tracks the pending amount ($696 + $464, IVA
  included = **$1,160.00** charged).
- **4 Drizzle migrations** applied by CI (`drizzle-kit migrate`)
  before any test or build runs.
- **CI runs the whole gate on every push/PR**: `next typegen` →
  typecheck → lint → migrate → test → build → E2E, plus a visible
  non-blocking `npm audit --omit=dev` on production dependencies.

## Known follow-ups

Honest list of what the MVP deliberately defers:

- **Reminders are a log-channel stub** — delivery is a row in the
  `reminders` table behind a `Notifier` interface
  (`src/lib/notifier.ts`); swapping in an email provider (Resend) is
  one new implementation, no sweep changes.
- **The public pay action is unthrottled** — credential endpoints are
  rate-limited, but the public Pay button on `/pay/[token]` is not.
- **Throttle rows are never pruned** — the fixed-window counters grow
  unboundedly until a cleanup job exists.
- **`x-forwarded-for` trust is deployment-dependent** — the rate
  limiter reads the first hop; on platforms that append rather than
  overwrite the header, clients can spoof it.
- **The payment link is exposed on sent/overdue rows of the invoices
  list** ("Pay link", closes the gap the T8 E2E seeding run found),
  with a "Copy link" button next to it that copies the absolute pay
  URL to the clipboard for sharing.
- **`next-auth` is pinned to the exact `5.0.0-beta.32`** — the beta
  channel can move under a caret; the pin is deliberate and surfaced
  by the non-blocking audit step in CI rather than ignored.
- **T5's native-review lineage was left open by a harness defect** —
  the review's findings themselves were all fixed in commit `7d277ec`
  (tax-inclusive charge amount, webhook completing the reserved
  payment row, inherited-key crash, pay-action error handling), but
  the review tool could not record the correction.

## Environment

| Variable | Required | What it is |
|----------|----------|------------|
| `DATABASE_URL` | always | PostgreSQL connection string — locally `postgresql://cobro:cobro@localhost:5432/cobro_link` (docker compose), Neon in production. |
| `AUTH_SECRET` | production | Auth.js session signing secret — generate one with `openssl rand -base64 32` and set it in your Vercel project. |
| `STRIPE_SECRET_KEY` | to accept payments | Stripe **test-mode** secret API key — Stripe Dashboard → Developers → API keys. Test-mode keys carry the `sk_test_` prefix; live keys are out of MVP scope. |
| `STRIPE_WEBHOOK_SECRET` | to settle payments | Signing secret for the `checkout.session.completed` webhook — Stripe Dashboard → Developers → Webhooks (endpoint `/api/stripe/webhook`), or `stripe listen --forward-to localhost:3000/api/stripe/webhook` for local end-to-end runs. Test-mode secrets carry the `whsec_` prefix. |
| `CRON_SECRET` | for the overdue sweep | Shared secret Vercel Cron sends as `Authorization: Bearer …` when it calls `/api/cron/overdue` — generate one with `openssl rand -base64 32`. The endpoint fails closed (503) while the variable is unset, so it never runs unauthenticated. |

Keys live only in the environment — `.env` locally, Vercel project
settings in production — never in code. The whole suite, typecheck,
lint, build and E2E pass with **no** Stripe keys set: without them the
pay page renders a neutral "payments are not configured" state instead
of creating a checkout session.

## Local setup

```bash
docker compose up -d              # local Postgres 17
npm install
echo "DATABASE_URL=postgresql://cobro:cobro@localhost:5432/cobro_link" > .env
npm run db:migrate                # apply drizzle/ migrations
npm run dev                       # http://localhost:3000
```

Tests:

```bash
npm test                          # Vitest: 84 tests against the docker DB
npm test                          # (no DATABASE_URL → 42 pass, 42 skip, exit 0)
npx playwright install chromium   # once, for E2E
npm run test:e2e                  # Playwright: boots next dev on :3311 itself
```

## Deploying to Vercel

1. **Import the repository** into Vercel — the Next.js framework is
   auto-detected; no build settings to change.
2. **Create a Neon project** and copy its pooled connection string
   into `DATABASE_URL` (Vercel project → Settings → Environment
   Variables).
3. **Generate and set the secrets**: `AUTH_SECRET` and `CRON_SECRET`
   (`openssl rand -base64 32` each), plus the Stripe test-mode
   `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` if you want checkout.
4. **Apply the migrations once** against Neon:
   `DATABASE_URL=<neon-url> npm run db:migrate`.
5. **Cron is already wired**: `vercel.json` registers
   `GET /api/cron/overdue` daily at 06:00 UTC; it stays 503-closed
   until `CRON_SECRET` is set.

## Scripts

| Script | What it does |
|--------|--------------|
| `npm run dev` | Development server |
| `npm run build` / `start` | Production build / serve |
| `npm run typecheck` | `tsc --noEmit` (after `npx next typegen`) |
| `npm run lint` | ESLint |
| `npm test` | Vitest unit/integration suite |
| `npm run test:e2e` | Playwright E2E (starts its own dev server) |
| `npm run db:generate` | Generate a migration from schema changes |
| `npm run db:migrate` | Apply migrations |
| `npm run db:studio` | Drizzle Studio |

## Spec & task log

`odd/tasks/cobro-link-mvp.md` — scope, state machine, schema and per-task
progress for the MVP.
