import coursesData from '../../data/ma-courses.json';
import type { Course } from './types';

const courses: Course[] = coursesData as Course[];

const byId: Map<string, Course> = new Map(courses.map((course) => [course.id, course]));

/** Every seeded Massachusetts course, loaded once at module load. */
export function allCourses(): Course[] {
  return courses;
}

/** Looks up a single course by id, or undefined if no course has that id. */
export function courseById(id: string): Course | undefined {
  return byId.get(id);
}
