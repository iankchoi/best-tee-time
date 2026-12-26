import { notFound } from 'next/navigation';
import { courseById } from '../../../lib/courses/directory';
import { getPlaceInfo } from '../../../lib/places/client';
import { sunTimes } from '../../../lib/daylight/sun';
import { DEFAULT_PREFS } from '../../../components/wizard/prefs';
import type { Quality } from '../../../lib/search/quality';
import { CourseView } from '../../../components/course/CourseView';
import { ensureDb } from '../../../lib/db/connect';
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

type SearchParams = Record<string, string | string[] | undefined>;

/**
 * The single value of a query parameter, or undefined when it carries
 * nothing usable.
 *
 * An empty or blank parameter — `?minTempF=`, as a stale bookmark or a
 * hand-edited URL produces — is treated as absent rather than as a
 * value, because every caller below would otherwise read it as one:
 * `Number('')` is 0, which passes a finiteness check and becomes a 0°F
 * floor or a quality-0 threshold, and `''` is not nullish, so it
 * survives `?? DEFAULT_PREFS.date` and reaches `localNoonFor('')` as an
 * invalid day. Collapsing it to undefined here is what makes
 * `parseDayPrefs`'s field-by-field fallback mean what it says.
 */
function first(value: string | string[] | undefined): string | undefined {
  const single = Array.isArray(value) ? value[0] : value;
  if (single === undefined || single.trim() === '') return undefined;
  return single;
}

type DayPrefs = {
  date: string;
  minQuality: Quality;
  minTempF: number;
  holes: 9 | 18;
  players: 1 | 2 | 3 | 4;
};

/**
 * Reads the day, condition thresholds and requested holes CourseCard's
 * link now carries (see components/results/CourseCard.tsx's
 * `courseHref`), the same way app/results/page.tsx's `parsePrefs` reads
 * its own query string: anything missing or malformed — a stale
 * bookmark, a hand-typed URL, or simply no query string at all (a
 * course reached some other way, or an old link from before this fix)
 * — falls back field-by-field to DEFAULT_PREFS rather than failing the
 * page. Origin and radius don't affect anything shown here (see the
 * module doc below).
 */
function parseDayPrefs(params: SearchParams): DayPrefs {
  const minQuality = Number(first(params.minQuality));
  const minTempF = Number(first(params.minTempF));
  const date = first(params.date);
  const holes = Number(first(params.holes));
  const players = Number(first(params.players));

  return {
    date: date ?? DEFAULT_PREFS.date,
    minQuality: (Number.isFinite(minQuality) ? minQuality : DEFAULT_PREFS.minQuality) as Quality,
    minTempF: Number.isFinite(minTempF) ? minTempF : DEFAULT_PREFS.minTempF,
    // Only 9 is ever a restriction worth asking for; anything else
    // (missing, malformed, or already 18) falls back to
    // DEFAULT_PREFS.holes — see A4 in the fix-wave report.
    holes: holes === 9 ? 9 : DEFAULT_PREFS.holes,
    // Only 1 through 4 is a group this app knows how to book for;
    // anything else falls back rather than recording a nonsense size
    // on the round and on its calendar event.
    players: ([1, 2, 3, 4] as const).includes(players as 1 | 2 | 3 | 4)
      ? (players as 1 | 2 | 3 | 4)
      : DEFAULT_PREFS.players,
  };
}

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
};

/**
 * Entry point for /course/[id]. A Server Component, matching the
 * results page's pattern: it calls `search()` directly rather than
 * going over HTTP.
 *
 * The day and condition thresholds (`date`, `minQuality`, `minTempF`)
 * come from the query string CourseCard's link now carries, falling
 * back to DEFAULT_PREFS field-by-field when absent or malformed — see
 * `parseDayPrefs`. There is still no real "distance from the golfer"
 * available at this route (CourseCard doesn't carry the user's origin,
 * and nothing here needs it — the deferred "Distance" fact would be
 * the only consumer), so this page runs its own single-course search
 * centered on the course itself (radius 1 mile, so only it can match)
 * rather than inventing a origin. That reuses the exact same
 * forecast/fit-window pipeline the results page uses rather
 * than duplicating it. Civil twilight end, unlike the forecast, needs
 * no weather at all — it's pure sun geometry — so it's always
 * available even when the weather fetch itself fails.
 */
export default async function CoursePage({ params, searchParams }: Props) {
  const { id } = await params;
  const course = courseById(id);
  if (!course) notFound();

  const query = await searchParams;
  const { date, minQuality, minTempF, holes, players } = parseDayPrefs(query);

  const prefs: SearchPrefs = {
    origin: { lat: course.lat, lon: course.lon },
    radiusMiles: 1,
    date,
    minQuality,
    minTempF,
  };

  // Computed once and threaded into both `search` and `CourseView`, so
  // a search for today and that same page's tee-time grid floor at the
  // exact same moment rather than two independent `new Date()` calls a
  // request apart (see A1 in the fix-wave report).
  const now = new Date();

  ensureDb();
  const [data, place] = await Promise.all([
    search(prefs, 'distance', now),
    getPlaceInfo(course.placeId),
  ]);
  const row = data.rows.find((r) => r.course.id === course.id);
  const { civilTwilightEnd } = sunTimes(course, localNoonFor(date));

  return (
    <CourseView
      course={course}
      place={place}
      weather={data.weather}
      forecast={row?.forecast ?? null}
      playableHours={row?.playableHours ?? []}
      fit={row?.fit ?? null}
      civilTwilightEnd={civilTwilightEnd}
      date={date}
      minQuality={minQuality}
      minTempF={minTempF}
      requestedHoles={holes}
      players={players}
    />
  );
}
