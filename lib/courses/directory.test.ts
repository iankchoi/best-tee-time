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
});
