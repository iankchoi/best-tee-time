import { beforeEach, describe, expect, test } from 'vitest';
import { openDb } from '../db/schema';
import type { RoundEvent } from './types';
import {
  allRounds,
  createRound,
  deleteRound,
  setDb,
  updateAlert,
  upcomingRounds,
} from './store';

/**
 * The standing fixture round: George Wright, a foursome, eighteen holes,
 * teeing off mid-afternoon. Individual tests override whichever field
 * they are about.
 */
const EVENT: RoundEvent & { bookedAt: string; baselineJson: string | null } = {
  courseId: 'george-wright-golf-course',
  date: '2027-04-17',
  teeTime: '14:20',
  players: 4,
  holes: 18,
  bookedAt: '2027-04-10T09:30:00.000Z',
  baselineJson: '{}',
};

beforeEach(() => {
  // A fresh in-memory database per test, so insertion order and ids
  // never leak between them.
  setDb(openDb(':memory:'));
});

describe('the round store', () => {
  test('a created round comes back in upcoming, soonest first', () => {
    createRound({ ...EVENT, courseId: 'a', date: '2027-04-20' });
    createRound({ ...EVENT, courseId: 'b', date: '2027-04-17' });
    expect(upcomingRounds('2027-04-15').map((r) => r.courseId)).toEqual(['b', 'a']);
  });

  test('two rounds on the same day come back earliest tee time first', () => {
    createRound({ ...EVENT, courseId: 'late', date: '2027-04-17', teeTime: '15:40' });
    createRound({ ...EVENT, courseId: 'early', date: '2027-04-17', teeTime: '08:10' });
    expect(upcomingRounds('2027-04-15').map((r) => r.courseId)).toEqual(['early', 'late']);
  });

  test('a round whose day has passed is not upcoming', () => {
    createRound({ ...EVENT, date: '2027-04-10' });
    expect(upcomingRounds('2027-04-15')).toEqual([]);
    expect(allRounds()).toHaveLength(1); // still on record, just not upcoming
  });

  test('a round booked for today is still upcoming', () => {
    createRound({ ...EVENT, date: '2027-04-15', teeTime: '16:00' });
    expect(upcomingRounds('2027-04-15')).toHaveLength(1);
  });

  test('a round round-trips every field through SQLite, not just the return value', () => {
    // createRound returns an echo of its input. Reading the row back is
    // the only thing that would catch a mis-bound parameter — with the
    // echo alone, swapping `players` and `holes` in the INSERT passes.
    createRound(EVENT);
    const [stored] = allRounds();
    expect(stored).toMatchObject({
      courseId: 'george-wright-golf-course',
      date: '2027-04-17',
      teeTime: '14:20',
      players: 4,
      holes: 18,
      bookedAt: '2027-04-10T09:30:00.000Z',
      baselineJson: '{}',
    });
  });

  test('a nine-hole twosome is stored as a nine-hole twosome', () => {
    // players and holes are both small integers in adjacent columns;
    // this is the pair a mis-bound INSERT would swap silently.
    createRound({ ...EVENT, players: 2, holes: 9 });
    expect(allRounds()[0]).toMatchObject({ players: 2, holes: 9 });
  });

  test('the returned round agrees with the stored one', () => {
    const r = createRound(EVENT);
    expect(r).toMatchObject({
      courseId: 'george-wright-golf-course',
      date: '2027-04-17',
      teeTime: '14:20',
      players: 4,
      holes: 18,
      bookedAt: '2027-04-10T09:30:00.000Z',
      baselineJson: '{}',
    });
    expect(r.id).toBeGreaterThan(0);
  });

  test('a new round starts with no alert', () => {
    const r = createRound(EVENT);
    expect(r.alertState).toBe('none');
    expect(r.alertJson).toBeNull();
  });

  test('updateAlert records both the state and the change', () => {
    const r = createRound(EVENT);
    updateAlert(r.id, 'raised', '{"kind":"rain-appeared"}');
    expect(allRounds()[0]).toMatchObject({
      alertState: 'raised',
      alertJson: '{"kind":"rain-appeared"}',
    });
  });

  test('deleting a round removes it', () => {
    const r = createRound(EVENT);
    expect(deleteRound(r.id)).toBe(true);
    expect(allRounds()).toEqual([]);
  });

  test('deleting a round that does not exist reports so', () => {
    expect(deleteRound(9999)).toBe(false);
  });

  test('a round with no knowable baseline stores null rather than an empty forecast', () => {
    const r = createRound({ ...EVENT, date: '2027-06-01', baselineJson: null });
    expect(r.baselineJson).toBeNull();
  });

  test('reading rounds before the database is wired fails loudly', () => {
    setDb(undefined as never);
    expect(() => allRounds()).toThrow(/not initialized/i);
  });
});
