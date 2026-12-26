import path from 'node:path';
import { openDb } from './schema';
import { setDb as setSnapshotDb } from './snapshots';
import { setDb as setRoundDb } from '../rounds/store';
import { setDb as setHiddenDb } from '../courses/hidden';

const DB_PATH = path.join(process.cwd(), 'data', 'app.db');

let initialized = false;

/**
 * Opens the on-disk database once per server process and points every
 * module that reads it at that one connection. Called from the real
 * production entry points — route handlers and page server components —
 * never from `search()` or any other pure function, so a test that wires
 * its own `:memory:` database via a module's `setDb` can never have it
 * silently replaced by this.
 *
 * Idempotent per process: a Next.js dev-mode module reload may call this
 * more than once, which is harmless — `openDb`'s `CREATE TABLE IF NOT
 * EXISTS` is itself idempotent, and this is a local, single-process tool
 * with no concurrent writers to protect against.
 *
 * One connection, not one per table: SQLite serialises writers per file,
 * so a second `openDb` on the same path would buy nothing and cost a
 * second write lock to reason about.
 */
export function ensureDb(): void {
  if (initialized) return;
  const db = openDb(DB_PATH);
  setSnapshotDb(db);
  setRoundDb(db);
  setHiddenDb(db);
  initialized = true;
}
