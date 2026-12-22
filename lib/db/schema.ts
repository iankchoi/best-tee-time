import Database from 'better-sqlite3';

/**
 * One row per forecast fetched for a course and target date. Kept so later
 * tasks can show "as predicted on <date>" alongside the latest forecast,
 * and so repeated searches don't need to refetch within the same day.
 */
const CREATE_FORECAST_SNAPSHOT_TABLE = `
  CREATE TABLE IF NOT EXISTS forecast_snapshot (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    course_id TEXT NOT NULL,
    target_date TEXT NOT NULL,
    predicted_at TEXT NOT NULL,
    payload_json TEXT NOT NULL
  )
`;

/**
 * Opens (creating if necessary) the SQLite database at `path` and ensures
 * every table this app needs exists. Safe to call on every process start:
 * `CREATE TABLE IF NOT EXISTS` is a no-op once the schema is in place.
 */
export function openDb(path: string): Database.Database {
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.exec(CREATE_FORECAST_SNAPSHOT_TABLE);
  return db;
}
