import { NextResponse } from 'next/server';
import { ensureDb } from '../../../../lib/db/connect';
import { courseById } from '../../../../lib/courses/directory';
import { hideCourse, unhideCourse } from '../../../../lib/courses/hidden';

/**
 * Takes a course out of the author's searches, or puts it back.
 *
 * The directory is 248 records derived from community data, and some of
 * it is wrong — a semi-private that does not take public play, a driving
 * range listed as a course, a facility the source split oddly. Hiding is
 * the stated answer to that, and until now it had no control.
 *
 * It is a search preference, not a delete: the record stays, and a round
 * already booked at a hidden course keeps working.
 */
export async function POST(request: Request): Promise<NextResponse> {
  ensureDb();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Expected a JSON body.' }, { status: 400 });
  }

  const { courseId, hidden } = (body ?? {}) as { courseId?: unknown; hidden?: unknown };

  // `courseById` resolves retired ids through the alias map, so a course
  // a golfer still has a round at can be hidden by the id he knows.
  const course = typeof courseId === 'string' ? courseById(courseId) : undefined;
  if (!course) {
    return NextResponse.json({ error: 'No such course.' }, { status: 400 });
  }
  if (typeof hidden !== 'boolean') {
    return NextResponse.json({ error: 'Expected hidden: true or false.' }, { status: 400 });
  }

  // Store what the search filters on. Writing the id as supplied meant a
  // retired id reported success and hid nothing.
  if (hidden) hideCourse(course.id);
  else unhideCourse(course.id);

  return NextResponse.json({ ok: true });
}
