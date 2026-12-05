import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

export interface DB {
  exec(sql: string): void;
  get<T>(sql: string, ...params: unknown[]): T | undefined;
  all<T>(sql: string, ...params: unknown[]): T[];
  run(sql: string, ...params: unknown[]): { lastInsertRowid: number; changes: number };
  close(): void;
}

export function openDatabase(file: string): DB {
  mkdirSync(path.dirname(file), { recursive: true });
  const sqlite = new DatabaseSync(file);
  sqlite.exec("PRAGMA journal_mode = WAL");
  sqlite.exec("PRAGMA foreign_keys = ON");
  sqlite.exec("PRAGMA busy_timeout = 3000");
  sqlite.exec(SCHEMA);
  migrate(sqlite);
  return {
    exec(sql) {
      sqlite.exec(sql);
    },
    get<T>(sql: string, ...params: unknown[]) {
      return sqlite.prepare(sql).get(...(params as SQLInputValue[])) as T | undefined;
    },
    all<T>(sql: string, ...params: unknown[]) {
      return sqlite.prepare(sql).all(...(params as SQLInputValue[])) as T[];
    },
    run(sql: string, ...params: unknown[]) {
      const result = sqlite.prepare(sql).run(...(params as SQLInputValue[]));
      const id = result.lastInsertRowid;
      const changes = result.changes;
      return {
        lastInsertRowid: typeof id === "bigint" ? Number(id) : id,
        changes: typeof changes === "bigint" ? Number(changes) : changes,
      };
    },
    close() {
      sqlite.close();
    },
  };
}

function migrate(sqlite: DatabaseSync): void {
  const current = sqlite.prepare("SELECT value FROM meta WHERE key = 'schema'").get() as { value: string } | undefined;
  const version = Number(current?.value ?? "1");
  if (version >= 2) return;
  const columns = sqlite.prepare("PRAGMA table_info(sheets)").all() as { name: string }[];
  if (!columns.some((column) => column.name === "first_score")) {
    sqlite.exec("ALTER TABLE sheets ADD COLUMN first_score INTEGER");
  }
  sqlite.prepare("UPDATE meta SET value = '2' WHERE key = 'schema'").run();
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT OR IGNORE INTO meta (key, value) VALUES ('schema', '1');

CREATE TABLE IF NOT EXISTS parent (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  pin_hash TEXT NOT NULL,
  pin_salt TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS children (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  avatar TEXT NOT NULL,
  pin_hash TEXT,
  pin_salt TEXT,
  settings_json TEXT NOT NULL,
  level TEXT NOT NULL,
  set_index INTEGER NOT NULL,
  next_sheet INTEGER NOT NULL,
  set_cycle INTEGER NOT NULL,
  set_attempt INTEGER NOT NULL,
  phase TEXT NOT NULL,
  placement_done INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS practice_sessions (
  id INTEGER PRIMARY KEY,
  child_id INTEGER NOT NULL REFERENCES children(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  started_at TEXT NOT NULL,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  sheets_done INTEGER NOT NULL DEFAULT 0,
  UNIQUE (child_id, day)
);

CREATE TABLE IF NOT EXISTS sheets (
  id INTEGER PRIMARY KEY,
  child_id INTEGER NOT NULL REFERENCES children(id) ON DELETE CASCADE,
  session_day TEXT NOT NULL,
  level TEXT NOT NULL,
  set_index INTEGER NOT NULL,
  sheet_index INTEGER NOT NULL,
  set_attempt INTEGER NOT NULL,
  set_cycle INTEGER NOT NULL,
  seed TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL,
  solved_json TEXT NOT NULL DEFAULT '[]',
  wrong_json TEXT NOT NULL DEFAULT '[]',
  started_at TEXT NOT NULL,
  first_submitted_at TEXT,
  completed_at TEXT,
  last_mark_at TEXT NOT NULL,
  first_correct INTEGER,
  first_total INTEGER,
  first_ms INTEGER,
  correction_ms INTEGER NOT NULL DEFAULT 0,
  correction_rounds INTEGER NOT NULL DEFAULT 0,
  stars INTEGER,
  passed INTEGER,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS sheets_child_status ON sheets (child_id, status);
CREATE INDEX IF NOT EXISTS sheets_child_day ON sheets (child_id, session_day);

CREATE TABLE IF NOT EXISTS set_results (
  id INTEGER PRIMARY KEY,
  child_id INTEGER NOT NULL REFERENCES children(id) ON DELETE CASCADE,
  level TEXT NOT NULL,
  set_index INTEGER NOT NULL,
  attempt INTEGER NOT NULL,
  avg_errors REAL NOT NULL,
  avg_time_sec REAL NOT NULL,
  advanced INTEGER NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS placement_state (
  child_id INTEGER PRIMARY KEY REFERENCES children(id) ON DELETE CASCADE,
  seed TEXT NOT NULL,
  band_index INTEGER NOT NULL,
  item_index INTEGER NOT NULL,
  correct_in_band INTEGER NOT NULL,
  asked_in_band INTEGER NOT NULL,
  asked_total INTEGER NOT NULL,
  scores_json TEXT NOT NULL,
  current_json TEXT,
  proposal_json TEXT,
  confirmed INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY,
  role TEXT NOT NULL,
  child_id INTEGER,
  expires_at INTEGER NOT NULL
);
`;
