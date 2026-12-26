import coursesData from '../../data/ma-courses.json';
import type { Course } from './types';
import { COURSE_ID_ALIASES } from './aliases';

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

/**
 * Looks up a single course by id, or undefined if no course has that id.
 *
 * Falls back to the alias map for ids this directory used to use. A round
 * booked before the directory was re-ingested still points at the old id,
 * and a lookup that returned undefined would make that round vanish from
 * the home screen and stop the watcher — silently, since both treat an
 * unknown course as nothing to render.
 */
export function courseById(id: string): Course | undefined {
  const direct = byId.get(id);
  if (direct) return direct;

  const alias = COURSE_ID_ALIASES[id];
  return alias ? byId.get(alias) : undefined;
}
