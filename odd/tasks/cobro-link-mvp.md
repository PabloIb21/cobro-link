# cobro-link — MVP

Full-stack portfolio project (3rd): a collections SaaS-lite for Mexican
freelancers. Chosen to prove end-to-end ownership in TypeScript — auth, a
relational state machine, money via Stripe (test mode), background jobs,
tests, CI and deploy — complementing the two AI projects already in the
portfolio (cfdi-copilot and its MCP layer).

Architecture: **Next.js monolith (App Router)**, picked against market data
(Dec 2026: Next.js ~602 open roles vs NestJS 145 vs Express 67 on Devgigs;
NestJS 466 vs Express 316 postings on Katori). Backend rigor stays explicit
in the repo: Drizzle schema + migrations, idempotent Stripe webhook, Vercel
Cron jobs, tested invoice state machine, metrics README.

## Specs

S1 (user request, verbatim): «Hola vengo a crear el tercer proyecto del
portafolio, ya tengo 2 proyectos relacionados a IA quiero que el tercero sea
para comprobar mis conocimientos como full stack, dame sugerencias de acuerdo
a lo que busca el mercado.»

S2 (user constraint, verbatim): «Dame opciones de arquitectura y stack y el
por qué, no quisiera fastify porque no veo que lo pidan en las ofertas,
prefiero express, nestjs o nextjs»

S3 (user decision): Architecture A selected — Next.js monolith (App Router),
TypeScript end to end.

S4 (accepted scope): cobro-link MVP as specced in Design below — freelancer
auth, clients, quote→invoice flow, public payment link, Stripe test-mode
checkout, idempotent webhook, overdue reminders via cron, metrics dashboard,
tests + CI + Vercel deploy.

S5 (user requirement, verbatim): «Ok y quiero que se codifique siguiendo la
documentación más actualizada de cada tecnología, principios SOLID,
arquitectura indicada para nuestro caso de uso» — applies to all tasks T1–T8.

## Design

### Product flow

Freelancer signs up → adds a client → creates a quote with line items →
converts it to an invoice (`draft`) → sends the public payment link (`sent`) →
client pays on the public page via Stripe test checkout → webhook marks the
invoice `paid` → cron flags overdue invoices (`due_date` passed) and queues a
reminder → dashboard shows collected vs pending and days-to-payment.

### Invoice state machine (server-side enforced)

```
draft ──send──▶ sent ──webhook: paid──▶ paid
                 │
                 ├──cron: due_date < now──▶ overdue ──webhook──▶ paid
                 └──owner──▶ void          └──owner──▶ void
draft ──owner──▶ void
```

Only the webhook transitions to `paid`; only the owner transitions to `void`;
`paid` and `void` are terminal. Invalid transitions return 422 and change
nothing.

### Schema (Drizzle + Postgres, Neon)

- `users` — id, email (unique), password_hash, name, created_at
- `clients` — id, user_id FK, name, email, rfc (nullable), created_at
- `invoices` — id, user_id FK, client_id FK, number (unique per user),
  status (`draft|sent|paid|overdue|void`), issue_date, due_date,
  subtotal, tax_rate, tax_amount, total, currency (MXN default),
  public_token (unique, for the pay link), paid_at (nullable), timestamps
- `invoice_items` — id, invoice_id FK, description, qty, unit_price, position
- `payments` — id, invoice_id FK, stripe_session_id (unique → idempotency),
  amount, status, created_at
- `reminders` — id, invoice_id FK, sent_at, channel (stub `log` in MVP)

### Stack

Next.js (App Router) + TypeScript · Drizzle ORM + Postgres (Neon) ·
Auth.js (credentials, email/password) · Stripe checkout (test mode) +
webhook · Vercel Cron (hourly) · Vitest (unit + integration) + Playwright
(E2E) · GitHub Actions CI · Vercel deploy.

### MVP assumptions (flag: veto now, cheap to change)

1. Currency: MXN only, single tax rate per invoice (16% default, editable).
2. Reminders: `log`-channel stub behind a `Notifier` interface — no email
   provider in MVP. Swappable for Resend later.
3. UI language: English first (recruiters read it; portfolio is EN/ES).
4. Invoice number: `INV-{year}-{seq}` per user.
5. No PDF, no CFDI/SAT XML generation, no multi-tenant teams, no live
   Stripe keys, no subscriptions.

### Metrics for the README ("measured, not claimed")

Days-to-payment p50 · invalid transitions rejected (unit-tested count) ·
webhook idempotency (duplicate event test) · E2E happy path green ·
mutation/transition coverage of the state machine.

## Tasks

| ID | Task | Specs | Route | Commit |
|----|------|-------|-------|--------|
| T1 | Scaffold Next.js + Drizzle + migrations + CI skeleton | S3, S4 | inline | 38e6549 |
| T2 | Auth (Auth.js credentials, protected /app) | S4, S5 | inline | 8f2d310 |
| T3 | Clients CRUD + quote/invoice creation with line items + money math | S4, S5 | worker | 5e77b7d |
| T4 | Invoice state machine + tests (invalid transitions rejected) + 72-byte acceptance case | S4, S5 | worker | 73dade3 |
| T5 | Public pay link + Stripe checkout + idempotent webhook + credential throttling | S4, S5 | worker | 243e899 (+ correction 7d277ec) |
| T6 | Cron: overdue flag + reminder stub (Notifier interface) | S4, S5 | worker | 9e00db7 |
| T7 | Dashboard metrics + chart | S4, S5 | worker | ccadd88 |
| T8 | Playwright E2E happy path + README with metrics + Vercel deploy | S4 | inline | — |

Slices ≈ 400 authored lines, one commit each, feature branch from main.

## Log

L1 (user, verbatim): «Hola vengo a crear el tercer proyecto del portafolio,
ya tengo 2 proyectos relacionados a IA quiero que el tercero sea para
comprobar mis conocimientos como full stack, dame sugerencias de acuerdo a
lo que busca el mercado.»

L2 (user, verbatim): «Dame opciones de arquitectura y stack y el por qué, no
quisiera fastify porque no veo que lo pidan en las ofertas, prefiero
express, nestjs o nextjs»

L3: Architecture A (Next.js monolith) selected by user over B (Next.js +
NestJS) and C (Next.js + Express). Market data cited in header.

L4: User chose spec-first: spec documented and validated before any code.

L5 (user, verbatim): «Ok y quiero que se codifique siguiendo la
documentación más actualizada de cada tecnología, principios SOLID,
arquitectura indicada para nuestro caso de uso» — recorded as S5.

L6: Independent verifier (gentle-ai-verify) returned PASS over 8f2d310 with
two advisories, both fixed in commit b020418 (test-first):
(1) signUpSchema max(72) counted UTF-16 code units, not bytes — replaced
with a Buffer.byteLength refine + boundary test (72 two-byte chars);
(2) CI typecheck ran without `next typegen`, breaking pristine checkouts
(LayoutProps global types) — typegen step added before typecheck.

L7: Native review (lineage review-995ef458deab490a, committed range
38e6549..d3e84c8, lenses risk+reliability) found one CRITICAL deterministic
regression — file-scope afterAll called
getDb() outside the skipIf guard, so DB-less test runs crashed instead of
skipping. Correction plan captured (2/200 diff lines), fixed in commit
4982d96 (verified: without DATABASE_URL -> exit 0, 4 skipped; with -> 17
passed). Targeted validator approved; authority burned. Six informational
advisories logged as follow-ups, folded into upcoming tasks:
- R1-no-throttle-on-credential-endpoints -> MUST land with/before T5
  (public payment pages expose the surface).
- R3-guard-and-actions-unproved (guard redirect/actions untested) and
  R1-no-throttle moved to their natural owners: guard tests need a real
  request/session context, so they land in T8's Playwright E2E; throttle
  still lands with T5. The 72-byte acceptance case lands in T4.
- R1-session-secret-provisioning (AUTH_SECRET deployment docs) and
  R1-nextauth-beta-channel (npm audit step in CI, keep beta pin exact)
  -> T8 deploy slice.

L8: T5 native review (lineage review-a8f7e50d113a6912, escalated item 2)
found four real defects in the pay flow — two born from the parent's own
worker mandate: (1) checkout charged the pre-tax subtotal while the page
presented the IVA-inclusive total; (2) the reserved pending payments row
was never completed by the webhook (ON CONFLICT DO NOTHING no-op'd
against it — every production payment stayed pending forever); (3) pay
page crashed on inherited-key query params (toString rendered as JSX);
(4) payAction had no error handling for Stripe/DB failures. All four
fixed in commit 7d277ec (test-first, 72/72 incl. the reserved-row
production path). The review's correction-plan capture is BLOCKED by a
facade defect: gentle_review_capture rejects the STATUS's verbatim
binding with a received_sha256 constant across three attempts with
different content — provider-side, documented for upstream report.
Lineage remains in correction_required state, un-burned, pending the
facade fix. Non-blocking advisories from this review (x-forwarded-for
trust, unthrottled public pay action, unbounded throttle rows, untested
action wiring, unpruned counters) logged for T8/backlog triage.

L9: T8 native review (lineage review-d459b19dfe1ddc8e, base 6600e14,
escalated shell_source): found 1 BLOCKER (R3-ci-e2e-browser-matrix — the
E2E browser under test was pinned only by Playwright's implicit default;
empirically the local run was single-chromium, but the pin-by-config
hardening is correct) and 6 informational advisories. Correction commit
eb24b65: explicit projects:[{name:'chromium'}] + README staleness fix
(the bullet still described the pay-link gap this same change closed —
real doc bug). The targeted validator CONFIRMED the chromium fix
(original_criteria: passed) but REJECTED the correction because the
README edit was outside the frozen finding's scope — provider maps
corrections only to frozen findings; the README fix belonged in a
separate non-review commit. Lineage stopped at native_stop_required;
no recovery attempted (requires maintainer authorization). Lesson:
correction edits map ONLY to the frozen finding set — fix advisories
outside the review transaction. The validator's factual claim that the
pay-link exposure was "never delivered" is incorrect (it shipped in
ce6546a, the candidate itself); the code and README as committed are
consistent and verified.
