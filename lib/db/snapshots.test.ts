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

  test('repeated predictions for the same day are all kept', () => {
    recordSnapshot('stow-acres-north', '2027-04-17', { highF: 64 });
    recordSnapshot('stow-acres-north', '2027-04-17', { highF: 58 });
    expect(snapshotsFor('stow-acres-north', '2027-04-17')).toHaveLength(2);
  });
});
