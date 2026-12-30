import { randomUUID } from "node:crypto";

import { defineConfig } from "@playwright/test";

/**
 * E2E runs against `next dev` on a dedicated port so they never fight
 * with a developer's own dev server (reuseExistingServer: false also
 * guarantees the tests see this run's AUTH_SECRET, not a stale one).
 *
 * workers: 1 + fullyParallel: false — the specs share one Postgres
 * database (the same docker-compose instance the Vitest suite uses),
 * so parallel workers would race on the same rows.
 */
const PORT = 3311;

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [["list"]],
  // Explicit single-browser project: the E2E environment (local and
  // CI) installs Chromium only, so the browser under test is pinned by
  // config — never by Playwright's implicit defaults.
  projects: [{ name: "chromium" }],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  webServer: {
    command: "next dev -p 3311",
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      // CI provides both; locally the docker-compose URL and a
      // per-run random secret are the defaults. The AUTH_SECRET here
      // is a test-scoped value, never a credential — the real one is
      // generated at deploy time (see README).
      DATABASE_URL:
        process.env.DATABASE_URL ??
        "postgresql://cobro:cobro@localhost:5432/cobro_link",
      AUTH_SECRET:
        process.env.AUTH_SECRET ?? `e2e-${randomUUID().replaceAll("-", "")}`,
    },
  },
});
