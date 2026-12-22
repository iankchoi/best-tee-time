import { notFound } from 'next/navigation';
import { courseById } from '../../../lib/courses/directory';
import { getPlaceInfo } from '../../../lib/places/client';
import { sunTimes } from '../../../lib/daylight/sun';
import { DEFAULT_PREFS, toISODate } from '../../../components/wizard/prefs';
import { CourseView } from '../../../components/course/CourseView';
import { ensureDb } from '../../api/search/db';
import { search, type SearchPrefs } from '../../api/search/search';

/**
 * Local noon on the calendar day `dateStr` names, matching the private
 * helper of the same name in app/api/search/search.ts (not exported,
 * so duplicated here in miniature rather than reached into — this is
 * exactly the kind of small, stable helper search.ts's own comments
 * describe duplicating when the source doesn't export it).
 */
function localNoonFor(dateStr: string): Date {
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(year, month - 1, day, 12, 0, 0);
}

type Props = {
  params: Promise<{ id: string }>;
};

/**
 * Entry point for /course/[id]. A Server Component, matching the
 * results page's pattern: it calls `search()` directly rather than
 * going over HTTP.
 *
 * The course list that links here (CourseCard) doesn't carry the
 * user's search prefs in its URL, so there is no real "distance from
 * the golfer" or "day they asked about" available at this route — only
 * the course id. Rather than invent one, this page runs its own
 * single-course search centered on the course itself (radius 1 mile,
 * so only it can match) for today's date, reusing the exact same
 * forecast/fit-window/sunset pipeline the results page uses rather
 * than duplicating it. Civil twilight end, unlike the forecast, needs
 * no weather at all — it's pure sun geometry — so it's always
 * available even when the weather fetch itself fails.
 */
export default async function CoursePage({ params }: Props) {
  const { id } = await params;
  const course = courseById(id);
  if (!course) notFound();

  const date = toISODate(new Date());
  const prefs: SearchPrefs = {
    origin: { lat: course.lat, lon: course.lon },
    radiusMiles: 1,
    date,
    minQuality: DEFAULT_PREFS.minQuality,
    minTempF: DEFAULT_PREFS.minTempF,
  };

  ensureDb();
  const [data, place] = await Promise.all([search(prefs), getPlaceInfo(course.placeId)]);
  const row = data.rows.find((r) => r.course.id === course.id);
  const { civilTwilightEnd } = sunTimes(course, localNoonFor(date));

  return (
    <CourseView
      course={course}
      place={place}
      weather={data.weather}
      forecast={row?.forecast ?? null}
      fit={row?.fit ?? null}
      sunset={data.sunset}
      civilTwilightEnd={civilTwilightEnd}
      date={date}
    />
  );
}
