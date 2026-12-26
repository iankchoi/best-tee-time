import { beforeEach, describe, expect, test } from 'vitest';
import { openDb } from '../db/schema';
import { hideCourse, hiddenCourseIds, setDb, unhideCourse } from './hidden';

beforeEach(() => {
  setDb(openDb(':memory:'));
});

describe('hidden courses', () => {
  test('a hidden course is remembered', () => {
    hideCourse('george-wright-golf-course');
    expect(hiddenCourseIds().has('george-wright-golf-course')).toBe(true);
  });

  test('nothing is hidden to begin with', () => {
    expect(hiddenCourseIds().size).toBe(0);
  });

  test('hiding the same course twice is not an error', () => {
    hideCourse('x');
    expect(() => hideCourse('x')).not.toThrow();
    expect(hiddenCourseIds().size).toBe(1);
  });

  test('un-hiding brings it back', () => {
    hideCourse('x');
    unhideCourse('x');
    expect(hiddenCourseIds().has('x')).toBe(false);
  });

  test('un-hiding something that was never hidden is not an error', () => {
    expect(() => unhideCourse('never')).not.toThrow();
  });

  test('hiding one course does not hide another', () => {
    hideCourse('a');
    expect(hiddenCourseIds().has('b')).toBe(false);
  });

  test('reading before the database is wired fails loudly', () => {
    setDb(undefined as never);
    expect(() => hiddenCourseIds()).toThrow(/not initialized/i);
  });
});
