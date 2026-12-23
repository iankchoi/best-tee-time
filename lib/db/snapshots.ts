import Database from 'better-sqlite3';

let db: Database.Database | null = null;

export function setDb(database: Database.Database): void {
  db = database;
}

export function recordSnapshot(courseId: string, targetDate: string, payload: unknown): void {
  if (!db) {
    throw new Error('Database not initialized. Call setDb first.');
  }

  const predictedAt = new Date().toISOString();
  const payloadJson = JSON.stringify(payload);

  // One row per course, per target date, per day. A 50-mile search now
  // touches ~190 courses; an un-deduped insert per search per course
  // grows the database by megabytes a day for no extra information.
  db.prepare(
    `INSERT INTO forecast_snapshot (course_id, target_date, predicted_at, payload_json)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (course_id, target_date, date(predicted_at))
     DO UPDATE SET predicted_at = excluded.predicted_at, payload_json = excluded.payload_json`,
  ).run(courseId, targetDate, predictedAt, payloadJson);
}

export function snapshotsFor(courseId: string, targetDate: string): Array<{ predictedAt: string; payload: unknown }> {
  if (!db) {
    throw new Error('Database not initialized. Call setDb first.');
  }

  const rows = db
    .prepare('SELECT predicted_at, payload_json FROM forecast_snapshot WHERE course_id = ? AND target_date = ?')
    .all(courseId, targetDate) as Array<{ predicted_at: string; payload_json: string }>;

  return rows.map((row) => ({
    predictedAt: row.predicted_at,
    payload: JSON.parse(row.payload_json),
  }));
}
