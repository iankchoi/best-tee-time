import path from 'node:path';
import { openDb } from '../../../lib/db/schema';
import { setDb } from '../../../lib/db/snapshots';

const DB_PATH = path.join(process.cwd(), 'data', 'app.db');

let initialized = false;

/**
 * Opens the on-disk forecast-snapshot database once per server process
 * and points `lib/db/snapshots.ts` at it. Called from the two real
 * production entry points — the route handler and the results page's
 * server component — never from `search()` itself, so a test that wires
 * its own `:memory:` database via `setDb` (see route.test.ts) can never
 * have it silently replaced by this.
 *
 * Idempotent per process: a Next.js dev-mode module reload may call this
 * more than once, which is harmless — `openDb`'s `CREATE TABLE IF NOT
 * EXISTS` is itself idempotent, and this is a local, single-process tool
 * with no concurrent writers to protect against.
 */
export function ensureDb(): void {
  if (initialized) return;
  setDb(openDb(DB_PATH));
  initialized = true;
}
