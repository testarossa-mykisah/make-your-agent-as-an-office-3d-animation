import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import * as schema from "./schema";

const projectRoot = resolve(import.meta.dir, "../..");

export function openOfficeDatabase(path = "data/app.db") {
  const databasePath = path === ":memory:" ? path : resolve(projectRoot, path);
  if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
  const sqlite = new Database(databasePath);
  sqlite.exec("PRAGMA busy_timeout = 5000");
  sqlite.exec("PRAGMA journal_mode = WAL");
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: resolve(projectRoot, "drizzle") });
  return db;
}

export type OfficeDatabase = ReturnType<typeof openOfficeDatabase>;
