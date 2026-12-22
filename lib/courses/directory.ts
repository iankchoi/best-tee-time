import coursesData from '../../data/ma-courses.json';
import type { Course } from './types';

const courses: Course[] = coursesData as Course[];

const byId: Map<string, Course> = new Map(courses.map((course) => [course.id, course]));

/**
 * Every seeded Massachusetts course, loaded once at module load. Returns a
 * fresh copy each call so a caller that sorts or mutates its result (e.g.
 * `coursesWithin` sorting nearest-first) can't permanently reorder the
 * shared module-level array for the rest of the process.
 */
export function allCourses(): Course[] {
  return [...courses];
}

/** Looks up a single course by id, or undefined if no course has that id. */
export function courseById(id: string): Course | undefined {
  return byId.get(id);
}
