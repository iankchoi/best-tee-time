import { describe, expect, test } from 'vitest';
import { LEGACY_IDS, slugFor } from './slug';

describe('slugFor', () => {
  test('a plain name becomes a readable slug', () => {
    expect(slugFor('George Wright Golf Course', 'Boston', new Set())).toBe(
      'george-wright-golf-course',
    );
  });

  // Review focus 1: a collision silently overwrites a course, and if that
  // course has a booked round, the round disappears from the app.
  test('two courses with the same name get different slugs', () => {
    const taken = new Set<string>();
    const a = slugFor('Stow Acres Country Club', 'Stow', taken);
    taken.add(a);
    const b = slugFor('Stow Acres Country Club', 'Stow', taken);
    expect(b).not.toBe(a);
  });

  test('a numbered course keeps its number', () => {
    // "1 At Ponkapoag Golf Club" and "2 At Ponkapoag Golf Club" are real
    // entries in the Massachusetts data.
    const taken = new Set<string>();
    const a = slugFor('1 At Ponkapoag Golf Club', 'Canton', taken);
    taken.add(a);
    const b = slugFor('2 At Ponkapoag Golf Club', 'Canton', taken);
    expect(a).not.toBe(b);
    expect(a).toContain('1');
    expect(b).toContain('2');
  });

  test('two courses sharing a name in different towns are told apart by town', () => {
    const taken = new Set<string>();
    const a = slugFor('Pine Oaks Golf Club', 'Easton', taken);
    taken.add(a);
    const b = slugFor('Pine Oaks Golf Club', 'South Easton', taken);
    expect(b).not.toBe(a);
    expect(b).toContain('south-easton');
  });

  test('punctuation does not reach the slug', () => {
    expect(slugFor("The Captain's Golf Course", 'Brewster', new Set())).toBe(
      'the-captains-golf-course',
    );
  });

  test('accents are folded rather than dropped', () => {
    expect(slugFor('Cyprián Keyes Golf Club', 'Boylston', new Set())).toBe(
      'cyprian-keyes-golf-club',
    );
  });

  test('a name that slugs to nothing still gets an id', () => {
    const slug = slugFor('...', 'Boston', new Set());
    expect(slug.length).toBeGreaterThan(0);
  });

  test('two unslugable names do not collide with each other', () => {
    const taken = new Set<string>();
    const a = slugFor('...', 'Boston', taken);
    taken.add(a);
    expect(slugFor('???', 'Boston', taken)).not.toBe(a);
  });

  test('a slug never has leading, trailing or doubled hyphens', () => {
    expect(slugFor('  The   Ranch -- Golf Club  ', 'Southwick', new Set())).toBe(
      'the-ranch-golf-club',
    );
  });
});

describe('LEGACY_IDS', () => {
  // The guard that ids do not move lives in historical-ids.test.ts,
  // against a committed fixture the ingest cannot regenerate. Two tests
  // that used to live here compared LEGACY_IDS against the very file it
  // is built from, so they held by construction and could not fail —
  // which is why nine ids were lost with a green suite.

  test('no two source records map to the same id', () => {
    const ids = Object.values(LEGACY_IDS);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
