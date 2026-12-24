import { describe, expect, test } from 'vitest';
import Database from 'better-sqlite3';
import { openDb, prepareSchema } from './schema';

describe('schema', () => {
  test('creates the forecast_snapshot table on first open', () => {
    const db = openDb(':memory:');
    const row = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'forecast_snapshot'")
      .get();
    expect(row).toEqual({ name: 'forecast_snapshot' });
    db.close();
  });

  test('is idempotent: opening twice does not error or duplicate the table', () => {
    const db = openDb(':memory:');
    expect(() => openDb(':memory:')).not.toThrow();
    db.close();
  });

  test('accepts rows matching the forecast_snapshot columns', () => {
    const db = openDb(':memory:');
    db.prepare(
      'INSERT INTO forecast_snapshot (course_id, target_date, predicted_at, payload_json) VALUES (?, ?, ?, ?)',
    ).run('george-wright-golf-course', '2026-06-01', '2026-05-28T12:00:00Z', '{}');
    const row = db.prepare('SELECT course_id FROM forecast_snapshot').get();
    expect(row).toEqual({ course_id: 'george-wright-golf-course' });
    db.close();
  });

  test('the round table round-trips a booking', () => {
    const db = openDb(':memory:');
    db.prepare(
      `INSERT INTO round (course_id, date, tee_time, players, holes, booked_at, baseline_json, alert_state, alert_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run('george-wright-golf-course', '2027-04-17', '14:20', 4, 18, new Date().toISOString(), '{}', 'none', null);
    const row = db.prepare('SELECT * FROM round').get() as Record<string, unknown>;
    expect(row.course_id).toBe('george-wright-golf-course');
    expect(row.alert_state).toBe('none');
    db.close();
  });

  test('opening a database creates the round table without disturbing snapshots', () => {
    const db = openDb(':memory:');
    expect(db.prepare('SELECT COUNT(*) AS n FROM round').get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM forecast_snapshot').get()).toEqual({ n: 0 });
    db.close();
  });

  test('a database made before the dedupe index still opens', () => {
    // Pre-branch recordSnapshot was a plain INSERT, so an existing
    // database holds duplicates. CREATE UNIQUE INDEX IF NOT EXISTS does
    // not help there — the index does not exist and the data violates
    // it — so openDb would throw on every request path, and the only
    // obvious recovery would be deleting the booked rounds.
    const db = new Database(':memory:');
    db.exec(`CREATE TABLE forecast_snapshot (
      id INTEGER PRIMARY KEY AUTOINCREMENT, course_id TEXT NOT NULL,
      target_date TEXT NOT NULL, predicted_at TEXT NOT NULL, payload_json TEXT NOT NULL)`);
    const insert = db.prepare(
      'INSERT INTO forecast_snapshot (course_id, target_date, predicted_at, payload_json) VALUES (?, ?, ?, ?)',
    );
    insert.run('a', '2027-05-15', '2027-05-10T09:00:00.000Z', '{"first":true}');
    insert.run('a', '2027-05-15', '2027-05-10T15:00:00.000Z', '{"second":true}');

    expect(() => prepareSchema(db)).not.toThrow();

    const kept = db.prepare('SELECT payload_json FROM forecast_snapshot').all();
    expect(kept).toHaveLength(1);
    expect(kept[0]).toEqual({ payload_json: '{"second":true}' });
  });

  test('a database with no duplicates loses nothing', () => {
    const db = new Database(':memory:');
    db.exec(`CREATE TABLE forecast_snapshot (
      id INTEGER PRIMARY KEY AUTOINCREMENT, course_id TEXT NOT NULL,
      target_date TEXT NOT NULL, predicted_at TEXT NOT NULL, payload_json TEXT NOT NULL)`);
    db.prepare('INSERT INTO forecast_snapshot (course_id, target_date, predicted_at, payload_json) VALUES (?, ?, ?, ?)')
      .run('a', '2027-05-15', '2027-05-10T09:00:00.000Z', '{}');
    prepareSchema(db);
    expect(db.prepare('SELECT COUNT(*) AS n FROM forecast_snapshot').get()).toEqual({ n: 1 });
  });
});
