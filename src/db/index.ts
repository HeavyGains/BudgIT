import "server-only";
import path from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import * as schema from "./schema";

// One file next to package.json, ignored by git. DATABASE_URL can point
// elsewhere, for example a test copy, or a cloud database later (PR 15).
const url = process.env.DATABASE_URL ?? "file:budgit.db";

async function open() {
  const client = createClient({ url });
  await client.execute("PRAGMA foreign_keys = ON");
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  return db;
}

type Db = Awaited<ReturnType<typeof open>>;
const cache = globalThis as unknown as { budgitDb?: Promise<Db> };

/** The database, created and brought up to date on first use. */
export function getDb(): Promise<Db> {
  // Kept on globalThis so dev hot reloads reuse one connection.
  cache.budgitDb ??= open().catch((error) => {
    cache.budgitDb = undefined;
    throw error;
  });
  return cache.budgitDb;
}
