import Database from 'better-sqlite3';

let db: Database.Database | null = null;

export function setDb(database: Database.Database): void {
  db = database;
}

function handle(): Database.Database {
  if (!db) throw new Error('Database not initialized. Call setDb first.');
  return db;
}

/**
 * Courses the author has taken out of his own searches.
 *
 * The directory is community-derived at 275 courses and some of it is
 * wrong — a "semi-private" that does not in fact take public play, a
 * course that has closed. Hiding is the answer to that: a search
 * preference, not a delete. The course keeps its record, and any round
 * already booked there keeps working.
 */
export function hideCourse(courseId: string): void {
  handle()
    .prepare('INSERT OR REPLACE INTO hidden_course (course_id, hidden_at) VALUES (?, ?)')
    .run(courseId, new Date().toISOString());
}

export function unhideCourse(courseId: string): void {
  handle().prepare('DELETE FROM hidden_course WHERE course_id = ?').run(courseId);
}

export function hiddenCourseIds(): ReadonlySet<string> {
  const rows = handle().prepare('SELECT course_id FROM hidden_course').all() as {
    course_id: string;
  }[];
  return new Set(rows.map((r) => r.course_id));
}
