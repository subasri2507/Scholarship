import * as schema from "./schema";
import { DDL } from "./ddl";
import { drizzle as drizzlePg } from "drizzle-orm/postgres-js";
import { drizzle as drizzleLite } from "drizzle-orm/pglite";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";

export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;

const g = globalThis as unknown as { __db?: Promise<DB> };

async function init(): Promise<DB> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const postgres = (await import("postgres")).default;
    const client = postgres(url, { max: 5, prepare: false });
    await client.unsafe(DDL);
    return drizzlePg(client, { schema }) as unknown as DB;
  }
  // Local development: embedded Postgres, persisted on disk.
  const { PGlite } = await import("@electric-sql/pglite");
  const client = new PGlite(process.env.PGLITE_DIR ?? ".data/pglite");
  await client.exec(DDL);
  return drizzleLite(client, { schema }) as unknown as DB;
}

export function getDb(): Promise<DB> {
  return (g.__db ??= init());
}
export { schema };
