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
