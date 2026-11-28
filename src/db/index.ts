import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { getEnv } from "@/config/env";
import { schema, type Schema } from "./schema";

export type Database = NodePgDatabase<Schema> & { $client: Pool };

const globalForDb = globalThis as unknown as {
  __nextHonoPgPool?: Pool;
  __nextHonoDrizzleDb?: Database;
};

let cachedPool: Pool | undefined;
let cachedDb: Database | undefined;

/**
 * Lazily creates and caches the PostgreSQL connection pool.
 * Safe to import during build phases without runtime secrets.
 */
export function getPool(): Pool {
  const existing = cachedPool ?? globalForDb.__nextHonoPgPool;
  if (existing) {
    cachedPool = existing;
    return existing;
  }

  const env = getEnv();
  if (!env.DATABASE_URL) {
    throw new Error(
      "DATABASE_URL is required to initialize the PostgreSQL connection pool",
    );
  }

  const pool = new Pool({
    connectionString: env.DATABASE_URL,
  });

  cachedPool = pool;
  if (env.NODE_ENV !== "production") {
    globalForDb.__nextHonoPgPool = pool;
  }

  return pool;
}

/**
 * Lazily creates and caches the Drizzle database client.
 */
export function getDb(): Database {
  const existing = cachedDb ?? globalForDb.__nextHonoDrizzleDb;
  if (existing) {
    cachedDb = existing;
    return existing;
  }

  const env = getEnv();
  const instance = drizzle(getPool(), { schema });

  cachedDb = instance;
  if (env.NODE_ENV !== "production") {
    globalForDb.__nextHonoDrizzleDb = instance;
  }

  return instance;
}

/**
 * Returns true if a PostgreSQL connection pool has already been initialized.
 */
export function hasPool(): boolean {
  return Boolean(cachedPool ?? globalForDb.__nextHonoPgPool);
}

/**
 * Closes and clears the cached PostgreSQL pool and Drizzle client if initialized.
 */
export async function closePool(): Promise<void> {
  const existing = cachedPool ?? globalForDb.__nextHonoPgPool;
  if (!existing) {
    return;
  }

  cachedPool = undefined;
  cachedDb = undefined;
  delete globalForDb.__nextHonoPgPool;
  delete globalForDb.__nextHonoDrizzleDb;
  await existing.end();
}

/**
 * Lazy proxy delegating property access to `getDb()` on first runtime use.
 */
export const db: Database = new Proxy({} as Database, {
  get(_target, prop) {
    const instance = getDb();
    const value = Reflect.get(instance, prop, instance);
    return typeof value === "function" ? value.bind(instance) : value;
  },
  has(_target, prop) {
    return prop in getDb();
  },
  ownKeys() {
    return Reflect.ownKeys(getDb());
  },
  getOwnPropertyDescriptor(_target, prop) {
    return Reflect.getOwnPropertyDescriptor(getDb(), prop);
  },
});

export * from "./schema";
