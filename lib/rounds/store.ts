import Database from 'better-sqlite3';
import type { Round, RoundEvent } from './types';

let db: Database.Database | null = null;

export function setDb(database: Database.Database): void {
  db = database;
}

function handle(): Database.Database {
  if (!db) {
    throw new Error('Database not initialized. Call setDb first.');
  }
  return db;
}

/** The shape better-sqlite3 hands back for a `round` row. */
type RoundRow = {
  id: number;
  course_id: string;
  date: string;
  tee_time: string;
  players: number;
  holes: number;
  booked_at: string;
  baseline_json: string | null;
  alert_state: string;
  alert_json: string | null;
};

function toRound(row: RoundRow): Round {
  return {
    id: row.id,
    courseId: row.course_id,
    date: row.date,
    teeTime: row.tee_time,
    players: row.players as Round['players'],
    holes: row.holes as Round['holes'],
    bookedAt: row.booked_at,
    baselineJson: row.baseline_json,
    alertState: row.alert_state as Round['alertState'],
    alertJson: row.alert_json,
  };
}

/**
 * Records a round the author has told the app about. A new round always
 * starts with no alert: the watcher has nothing to compare against until
 * the next page load, and a round that announced a change the moment it
 * was booked would be announcing the forecast it was booked under.
 */
export function createRound(
  input: RoundEvent & { bookedAt: string; baselineJson: string | null },
): Round {
  const result = handle()
    .prepare(
      `INSERT INTO round (course_id, date, tee_time, players, holes, booked_at, baseline_json, alert_state, alert_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'none', NULL)`,
    )
    .run(
      input.courseId,
      input.date,
      input.teeTime,
      input.players,
      input.holes,
      input.bookedAt,
      input.baselineJson,
    );

  return {
    ...input,
    id: Number(result.lastInsertRowid),
    alertState: 'none',
    alertJson: null,
  };
}

/**
 * Rounds still to be played, soonest first, where `today` is a
 * YYYY-MM-DD local calendar date. A round teeing off later today still
 * counts — the comparison is by day, not by the clock, because a golfer
 * looking at the home screen on the morning of a round wants to see it.
 *
 * Both the filter and the ordering compare `date` as a string: ISO dates
 * sort lexicographically, which is the whole reason the format is pinned
 * in `RoundEvent`.
 */
export function upcomingRounds(today: string): Round[] {
  const rows = handle()
    .prepare('SELECT * FROM round WHERE date >= ? ORDER BY date, tee_time')
    .all(today) as RoundRow[];
  return rows.map(toRound);
}

/** Every round on record, played or not, soonest first. */
export function allRounds(): Round[] {
  const rows = handle()
    .prepare('SELECT * FROM round ORDER BY date, tee_time')
    .all() as RoundRow[];
  return rows.map(toRound);
}

/** Returns false when no round had that id, so a caller can 404 honestly. */
export function deleteRound(id: number): boolean {
  return handle().prepare('DELETE FROM round WHERE id = ?').run(id).changes > 0;
}

/**
 * Stores what the watcher found. `alertJson` holds the change itself, not
 * a flag, because a dismissed round re-arms for a *different* change and
 * that comparison needs the dismissed one still on record. The baseline
 * is never touched here.
 */
export function updateAlert(
  id: number,
  state: Round['alertState'],
  alertJson: string | null,
): void {
  handle()
    .prepare('UPDATE round SET alert_state = ?, alert_json = ? WHERE id = ?')
    .run(state, alertJson, id);
}
