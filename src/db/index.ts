import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import * as schema from "./schema";

// One file next to package.json, ignored by git. DATABASE_URL can point
// elsewhere, for example a test copy, or a cloud database later (PR 15).
const url = process.env.DATABASE_URL ?? "file:budgit.db";
const migrationsFolder = path.join(process.cwd(), "drizzle");

function connect() {
  const client = createClient({ url });
  return drizzle(client, { schema });
}

type Db = ReturnType<typeof connect>;

/** How many migrations ship with the code, so new ones are noticed. */
function migrationCount(): number {
  const journal = readFileSync(path.join(migrationsFolder, "meta", "_journal.json"), "utf8");
  return (JSON.parse(journal) as { entries: unknown[] }).entries.length;
}

async function prepare(db: Db) {
  await db.run("PRAGMA foreign_keys = ON");
  await migrate(db, { migrationsFolder });
  return db;
}

// Kept on globalThis so dev hot reloads reuse one connection.
const cache = globalThis as unknown as {
  budgitDb?: Promise<Db>;
  budgitMigrations?: number;
};

/**
 * The database, created and brought up to date on first use. If a pulled
 * change adds a migration while the dev server is running, it is applied
 * on the next request instead of needing a restart.
 */
export function getDb(): Promise<Db> {
  const count = migrationCount();
  if (!cache.budgitDb || cache.budgitMigrations !== count) {
    const previous = cache.budgitDb;
    cache.budgitMigrations = count;
    cache.budgitDb = (previous ?? Promise.resolve(connect()))
      .catch(() => connect())
      .then(prepare)
      .catch((error) => {
        cache.budgitDb = undefined;
        throw error;
      });
  }
  return cache.budgitDb;
}
