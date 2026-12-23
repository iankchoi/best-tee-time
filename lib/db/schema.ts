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
 * One row per round the author has told the app about. `baseline_json` is
 * the forecast as it stood when the round was booked — the only thing the
 * watcher ever compares against — and is null when no forecast was
 * knowable at that moment (beyond the horizon, or the provider was down).
 * `alert_json` holds the change itself rather than a bare flag, because
 * dismissing an alert re-arms the round for a *different* change and that
 * comparison needs the dismissed one to still be on record.
 */
/**
 * One snapshot per course, per target date, per day it was predicted.
 * Without this a 50-mile search writes ~190 rows every time it runs, and
 * a dozen searches in a day is megabytes. The point of snapshots is
 * watching a prediction change across days, which one row a day captures.
 */
const CREATE_SNAPSHOT_DEDUPE_INDEX = `
  CREATE UNIQUE INDEX IF NOT EXISTS forecast_snapshot_daily
    ON forecast_snapshot (course_id, target_date, date(predicted_at))
`;

const CREATE_ROUND_TABLE = `
  CREATE TABLE IF NOT EXISTS round (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    course_id TEXT NOT NULL,
    date TEXT NOT NULL,
    tee_time TEXT NOT NULL,
    players INTEGER NOT NULL,
    holes INTEGER NOT NULL,
    booked_at TEXT NOT NULL,
    baseline_json TEXT,
    alert_state TEXT NOT NULL,
    alert_json TEXT
  )
`;

/**
 * Courses the author has taken out of his own searches. The directory is
 * community-derived at 275 courses and some entries are wrong; this is
 * how he corrects for that without deleting a record a booked round may
 * still point at.
 */
const CREATE_HIDDEN_COURSE_TABLE = `
  CREATE TABLE IF NOT EXISTS hidden_course (
    course_id TEXT PRIMARY KEY,
    hidden_at TEXT NOT NULL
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
  db.exec(CREATE_ROUND_TABLE);
  db.exec(CREATE_HIDDEN_COURSE_TABLE);
  db.exec(CREATE_SNAPSHOT_DEDUPE_INDEX);
  return db;
}
