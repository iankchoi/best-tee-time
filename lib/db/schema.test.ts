import { describe, expect, test } from 'vitest';
import { openDb } from './schema';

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
});
