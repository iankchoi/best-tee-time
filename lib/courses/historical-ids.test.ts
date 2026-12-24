import { describe, expect, test } from 'vitest';
import historicalIds from './historical-ids.json';
import { allCourses, courseById } from './directory';

/**
 * The ids the directory had before it was ingested from OpenGolfAPI.
 * Rounds booked against them live in SQLite with no foreign key, so an
 * id that stops resolving makes its round vanish from the home screen
 * and the watcher — silently, with no error.
 *
 * This fixture is committed and the ingest cannot regenerate it, which
 * is the point: a test that derives the expected ids from the directory
 * it is checking cannot fail.
 */
describe('ids that already existed', () => {
  test('every one of them still resolves to a course', () => {
    const unresolved = (historicalIds as string[]).filter((id) => courseById(id) === undefined);
    expect(unresolved).toEqual([]);
  });

  test('the fixture covers the whole original directory', () => {
    expect((historicalIds as string[]).length).toBe(28);
  });

  test('a historical id resolves to a course with a sensible name', () => {
    const course = courseById('the-captains-golf-course');
    expect(course?.name).toMatch(/captain/i);
  });

  test('an id that never existed still resolves to nothing', () => {
    expect(courseById('a-course-that-never-was')).toBeUndefined();
  });

  test('current ids are unaffected', () => {
    for (const c of allCourses()) expect(courseById(c.id)).toBe(c);
  });
});
