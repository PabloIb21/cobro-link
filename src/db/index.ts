import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import * as schema from "./schema";

export type Db = NodePgDatabase<typeof schema>;

let instance: Db | undefined;
let pool: Pool | undefined;

/**
 * Lazy database handle. Next.js imports route modules while collecting
 * page data during `next build`, when DATABASE_URL is usually not set —
 * so the pool (and the env check) must happen on first real query,
 * never at import time.
 */
export function getDb(): Db {
  if (!instance) {
    const connectionString = process.env.DATABASE_URL;

    if (!connectionString) {
      throw new Error(
        "DATABASE_URL is not set. Point it at the local Docker Postgres (see docker-compose.yml) or your Neon connection string.",
      );
    }

    pool = new Pool({ connectionString, max: 5 });
    instance = drizzle(pool, { schema });
  }

  return instance;
}

/** Test/CLI teardown: closes the pool if it was ever opened. */
export function closeDb(): Promise<void> {
  const closing = pool?.end();
  instance = undefined;
  pool = undefined;
  return closing ?? Promise.resolve();
}
