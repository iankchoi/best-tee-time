import { describe, expect, test } from 'vitest';
import { allCourses, courseById } from './directory';

describe('directory', () => {
  test('loads every seeded course with coordinates inside Massachusetts', () => {
    const courses = allCourses();
    expect(courses.length).toBeGreaterThanOrEqual(20);
    for (const c of courses) {
      expect(c.lat).toBeGreaterThan(41.2);
      expect(c.lat).toBeLessThan(42.9);
      expect(c.lon).toBeGreaterThan(-73.6);
      expect(c.lon).toBeLessThan(-69.9);
    }
  });

  test('course ids are unique', () => {
    const ids = allCourses().map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('courseById returns undefined for an unknown id', () => {
    expect(courseById('not-a-course')).toBeUndefined();
  });

  test('courseById returns the matching course for a known id', () => {
    const [first] = allCourses();
    expect(courseById(first.id)).toEqual(first);
  });

  test('sorting the result of one call does not reorder a later call', () => {
    // A caller (coursesWithin, Task 2) sorts its array in place. allCourses()
    // must hand back a fresh array each time, not a reference to a shared
    // module-level one, or that sort would permanently reorder every other
    // caller's view of the directory for the life of the process.
    const original = allCourses().map((c) => c.id);
    const sorted = allCourses();
    sorted.sort((a, b) => a.id.localeCompare(b.id));

    expect(allCourses().map((c) => c.id)).toEqual(original);
  });

  test('every non-null par, yards, slope and rating is a plausible golf number', () => {
    // Pins the auditing discipline from the brief: a fabricated-looking
    // value (e.g. a slope outside the USGA range) must fail loudly here
    // instead of silently shipping as fact.
    for (const c of allCourses()) {
      if (c.par !== null) {
        expect(c.par).toBeGreaterThanOrEqual(27);
        expect(c.par).toBeLessThanOrEqual(76);
      }
      if (c.yards !== null) {
        // 1,000 rather than 1,500: the directory now includes par-3 and
        // executive nines — Fore Kicks is 1,003 yards over a par 27 —
        // which the old floor, calibrated on 28 full-length courses,
        // would reject as fabricated.
        expect(c.yards).toBeGreaterThanOrEqual(1000);
        expect(c.yards).toBeLessThanOrEqual(8200);
      }
      if (c.slope !== null) {
        // USGA Slope Rating is defined on a 55-155 scale.
        expect(c.slope).toBeGreaterThanOrEqual(55);
        expect(c.slope).toBeLessThanOrEqual(155);
      }
      if (c.rating !== null) {
        expect(c.rating).toBeGreaterThanOrEqual(25);
        expect(c.rating).toBeLessThanOrEqual(80);
      }
    }
  });

  test('every course declares how it can be played', () => {
    const ACCESS = ['public', 'municipal', 'semi-private', 'resort'];
    for (const c of allCourses()) expect(ACCESS).toContain(c.access);
  });

  test('a booking link, when there is one, is a real url', () => {
    // 11 of the 276 ingested courses have no website at all, so the field
    // is nullable — but a non-null value must still be usable.
    for (const c of allCourses()) {
      if (c.bookingUrl !== null) expect(c.bookingUrl).toMatch(/^https?:\/\//);
    }
  });

  test('every course records where it came from, or that it was seeded by hand', () => {
    for (const c of allCourses()) {
      expect(c.sourceId === null || typeof c.sourceId === 'string').toBe(true);
    }
  });
});
