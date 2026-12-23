import { describe, expect, test, beforeEach } from 'vitest';
import { openDb } from './schema';
import { recordSnapshot, snapshotsFor, setDb } from './snapshots';

describe('snapshots', () => {
  beforeEach(() => {
    const db = openDb(':memory:');
    setDb(db);
  });

  test('a snapshot round-trips with its prediction time', () => {
    recordSnapshot('stow-acres-north', '2027-04-17', { highF: 64 });
    const rows = snapshotsFor('stow-acres-north', '2027-04-17');
    expect(rows).toHaveLength(1);
    expect(rows[0].payload).toEqual({ highF: 64 });
    expect(Date.parse(rows[0].predictedAt)).not.toBeNaN();
  });

  // Reversed deliberately. This test used to assert that every
  // prediction was kept, which was right at 28 courses and negligible in
  // size. A 50-mile search now touches ~190 of 275 courses, so one row
  // per search per course grows the database by megabytes a day while
  // adding nothing: what a snapshot is for is watching a prediction move
  // across *days*, and one row a day captures that.
  test('repeated predictions on the same day collapse to the latest', () => {
    recordSnapshot('stow-acres-north', '2027-04-17', { highF: 64 });
    recordSnapshot('stow-acres-north', '2027-04-17', { highF: 58 });
    const kept = snapshotsFor('stow-acres-north', '2027-04-17');
    expect(kept).toHaveLength(1);
    expect(kept[0].payload).toEqual({ highF: 58 });
  });

  test('the same forecast recorded twice in a day is stored once', () => {
    // At 28 courses this was negligible. A 50-mile search now touches
    // ~190 courses and every search would add a row each.
    const db = openDb(':memory:');
    setDb(db);
    recordSnapshot('a', '2027-05-15', { highF: 64 });
    recordSnapshot('a', '2027-05-15', { highF: 64 });
    expect(snapshotsFor('a', '2027-05-15')).toHaveLength(1);
  });

  test('a later forecast the same day replaces the earlier one', () => {
    const db = openDb(':memory:');
    setDb(db);
    recordSnapshot('a', '2027-05-15', { highF: 64 });
    recordSnapshot('a', '2027-05-15', { highF: 58 });
    const [only] = snapshotsFor('a', '2027-05-15');
    expect(only.payload).toEqual({ highF: 58 });
  });

  test('two courses on the same day are two rows', () => {
    const db = openDb(':memory:');
    setDb(db);
    recordSnapshot('a', '2027-05-15', { highF: 64 });
    recordSnapshot('b', '2027-05-15', { highF: 64 });
    expect(snapshotsFor('a', '2027-05-15')).toHaveLength(1);
    expect(snapshotsFor('b', '2027-05-15')).toHaveLength(1);
  });
});
