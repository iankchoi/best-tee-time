import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import type { Course, CourseAccess } from '../lib/courses/types';
import { LEGACY_IDS, slugFor } from '../lib/courses/slug';
import { findPlaceId } from '../lib/places/find';

const API = 'https://api.opengolfapi.org/v1';
const STATE = 'MA';
const CACHE_DIR = path.join(process.cwd(), '.ingest-cache');
const OUT = path.join(process.cwd(), 'data', 'ma-courses.json');
const ALIASES_OUT = path.join(process.cwd(), 'data', 'course-aliases.json');

/** Courtesy spacing between calls to a free service nobody asked to be polled. */
const REQUEST_SPACING_MS = 120;

export type SourceListing = {
  id: string;
  name: string;
  city: string | null;
  state: string | null;
  type: string | null;
  latitude: number | null;
  longitude: number | null;
  par: number | null;
  website: string | null;
};

export type SourceDetail = { holes: number | null };

export type SourceTee = {
  tee_key: string;
  tee_name: string;
  gender: string;
  course_rating: number | null;
  slope: number | null;
  par: number | null;
  yardage: number | null;
};

/**
 * Source `type` values that mean the public can book a round, mapped to
 * how the app describes them. Semi-private and resort courses are in
 * because most of them take public play; they are marked so the author
 * can tell which ones to check.
 */
const PLAYABLE_ACCESS: Readonly<Record<string, CourseAccess>> = {
  public: 'public',
  'public/municipal': 'municipal',
  municipal: 'municipal',
  'semi-private': 'semi-private',
  resort: 'resort',
  'public/resort': 'resort',
  'semi-private/resort': 'semi-private',
};

/**
 * Whether the public can book here. An unrecognised type is **not**
 * playable: guessing yes puts a course the author cannot book onto the
 * results screen, and the cost of guessing no is one missing course in a
 * directory of 276.
 */
export function isPlayable(sourceType: string | null): boolean {
  return sourceType !== null && (sourceType.toLowerCase() in PLAYABLE_ACCESS);
}

function accessOf(sourceType: string | null): CourseAccess {
  return PLAYABLE_ACCESS[(sourceType ?? '').toLowerCase()] ?? 'public';
}

/**
 * The tee a round is usually played from. The white set is the middle
 * one at nearly every course; failing that, the longest available, since
 * a course's headline numbers are conventionally its full length.
 *
 * The source returns gendered rows — `white-male` and `white-female`
 * carry different ratings for identical yardage — and this takes the
 * men's row. That is a choice, not a fact about the course.
 */
export function pickTee(tees: SourceTee[]): SourceTee | null {
  if (tees.length === 0) return null;

  const white = tees.find((t) => t.tee_key === 'white-male') ?? tees.find((t) => /white/i.test(t.tee_name) && !/female/i.test(t.tee_key));
  if (white) return white;

  return tees.reduce((longest, t) => ((t.yardage ?? 0) > (longest.yardage ?? 0) ? t : longest));
}

/**
 * Keeps a number only when it is plausible for a golf course. The source
 * is community-derived: a slope of 300 or a 90,000-yard course is a data
 * error, and storing it would put nonsense on screen. Null is the honest
 * value for a number nobody actually knows.
 */
function plausible(value: number | null | undefined, min: number, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return value >= min && value <= max ? value : null;
}

/**
 * Massachusetts, generously bounded. The source lists at least one course
 * at 46.42N -80.88W — Sudbury, *Ontario* — under a Massachusetts search.
 * Being in a state's listing is not evidence of being in the state, and a
 * course the app can never sensibly reach is worse than a missing one.
 */
const MA_BOUNDS = { minLat: 41.2, maxLat: 42.9, minLon: -73.6, maxLon: -69.9 };

function inMassachusetts(lat: number, lon: number): boolean {
  return (
    lat > MA_BOUNDS.minLat && lat < MA_BOUNDS.maxLat &&
    lon > MA_BOUNDS.minLon && lon < MA_BOUNDS.maxLon
  );
}

/** The hole counts golf courses actually have. */
const REAL_HOLE_COUNTS = [9, 18, 27, 36];

/**
 * The highest par a nine-hole course reaches. Above this the course has
 * eighteen or more; below it, nine — no eighteen-hole course is par 37.
 */
const MAX_NINE_HOLE_PAR = 37;

/** No eighteen-hole course is shorter than this, even a short one. */
const MIN_EIGHTEEN_HOLE_YARDS = 4000;

/**
 * How many holes this course has.
 *
 * Par outranks the reported count, because the reported count is wrong in
 * two different ways. It returns values no course has — 17 and 19 — and
 * it returns plausible-but-wrong ones: Fresh Pond is a nine and the
 * source says eighteen, which a plausibility check alone waves through.
 * Its par of 35 settles it.
 *
 * This matters more than most fields: holes-before-dark is computed from
 * it, so a believed 18 at a nine-hole course puts a wrong number in front
 * of the golfer.
 */
function holesFor(detail: SourceDetail | null, par: number | null, yards: number | null): number {
  if (par !== null && par <= MAX_NINE_HOLE_PAR) return 9;

  // Yardage is the second witness, for the courses whose par is the
  // 18-loop par of a nine: Millwood Farms reports 18 holes and par 70
  // over 3,798 yards. No eighteen-hole course is under 4,000.
  if (yards !== null && yards < MIN_EIGHTEEN_HOLE_YARDS) return 9;

  const reported = detail?.holes ?? null;
  if (reported !== null && REAL_HOLE_COUNTS.includes(reported)) return reported;
  return 18;
}

/** A website only counts when there is one; the source uses both null and "". */
function websiteOrNull(website: string | null): string | null {
  const trimmed = (website ?? '').trim();
  return trimmed === '' ? null : trimmed;
}

export function toCourse(
  listing: SourceListing,
  detail: SourceDetail | null,
  tees: SourceTee[],
  id: string,
  placeId: string | null,
): Course | null {
  if (typeof listing.latitude !== 'number' || typeof listing.longitude !== 'number') return null;
  if (!inMassachusetts(listing.latitude, listing.longitude)) return null;
  // A reported zero is a claim, not an absence: these records are
  // driving ranges and teaching centres, and shipping one as an
  // eighteen-hole course is worse than missing it. An absent count is
  // different — that is a failed request, and the course is kept.
  if (detail?.holes === 0) return null;

  const tee = pickTee(tees);
  const par = plausible(listing.par ?? tee?.par ?? null, 27, 73);
  const yards = plausible(tee?.yardage ?? null, 1000, 8500);

  return {
    id,
    name: listing.name,
    town: listing.city ?? '',
    lat: listing.latitude,
    lon: listing.longitude,
    holes: holesFor(detail, par, yards),
    par,
    // 1,000 as the floor, not 1,500: par-3 and executive nines are real
    // golf courses and Fore Kicks is 1,003 yards.
    yards,
    slope: plausible(tee?.slope ?? null, 55, 155),
    rating: plausible(tee?.course_rating ?? null, 55, 80),
    placeId,
    bookingUrl: websiteOrNull(listing.website),
    access: accessOf(listing.type),
    sourceId: listing.id,
    // The availability spike proved every stored platform value wrong.
    // The field survives until its last consumer is removed.
    platform: 'none',
  };
}

/**
 * Within this, two records with a shared distinctive name describe the
 * same piece of ground. Generous on purpose: a golf course is over a
 * kilometre across and the source pins different parts of one — Granite
 * Links' two records are 567m apart. The name check, not the distance,
 * is what keeps neighbouring clubs separate.
 */
const SAME_PLACE_KM = 1.5;

/** Words that appear in half the course names in Massachusetts. Two names
 *  sharing only these have not been shown to be the same place. */
const COMMON_NAME_WORDS = new Set([
  'golf', 'course', 'club', 'country', 'links', 'the', 'at', 'and', 'of',
  'municipal', 'public', 'national', 'park', 'nine', 'course18', 'hole',
]);

function nameTokens(name: string): Set<string> {
  return new Set(
    name.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
      .filter((w) => w.length > 2 && !COMMON_NAME_WORDS.has(w)),
  );
}

function kmApart(a: Course, b: Course): number {
  return Math.hypot(
    (a.lat - b.lat) * 111,
    (a.lon - b.lon) * 111 * Math.cos((a.lat * Math.PI) / 180),
  );
}

/**
 * Whether two records are the same facility: the same piece of ground
 * *and* a shared distinctive word in their names.
 *
 * Both halves are load-bearing. Distance alone fuses Country Club Of
 * Billerica with Tewksbury Country Club, and Delmont with Hazelton —
 * different clubs that happen to be neighbours. Name alone fuses the two
 * Oak Ridges, which are forty miles apart. A shared booking site is not
 * evidence at all: Yarmouth books Bass River and Bayberry Hills, two
 * genuinely different courses, through one address.
 */
function sameFacility(a: Course, b: Course): boolean {
  if (kmApart(a, b) >= SAME_PLACE_KM) return false;
  const left = nameTokens(a.name);
  const right = nameTokens(b.name);
  return [...left].some((w) => right.has(w));
}

/** How many of the numbers a golfer reads this record actually has. */
function completeness(c: Course): number {
  return [c.par, c.yards, c.slope, c.rating, c.bookingUrl].filter((v) => v !== null).length;
}

/**
 * A record that names a practice facility rather than a course. Such a
 * record is kept when it is all there is for a place, but it must never
 * become the name standing for a course a golfer plays: "Juniper Hill -
 * Golf Teaching Center" carries fuller numbers than the course itself,
 * so completeness alone would put the teaching centre on the results
 * screen instead of Juniper Hill.
 */
function isPracticeFacility(c: Course): boolean {
  return /teaching|academy|driving range|pitch\s*(&|and)?\s*putt|golf center|golf centre/i.test(c.name);
}

/**
 * Collapses a multi-course facility to one entry.
 *
 * The source lists Granite Links four times — the club and each of its
 * three nines, at identical coordinates — and Crosswinds four, Pinehills
 * three, Ponkapoag three. For an app that answers "where is the weather
 * good", those are one drive, one forecast and one row; four of them is
 * the wall of results the design rules out.
 *
 * The survivor is the record carrying the most numbers, and between
 * equals the plainer name, which is almost always the facility rather
 * than one of its nines.
 *
 * Every id that disappears is returned as an alias to the one that
 * survived, so a round booked against a collapsed course still resolves.
 * Losing an id silently is how rounds vanish from the home screen.
 */
export function collapseFacilities(input: Course[]): {
  courses: Course[];
  aliases: Record<string, string>;
} {
  const courses: Course[] = [];
  const aliases: Record<string, string> = {};
  const used = new Set<string>();

  for (const [i, course] of input.entries()) {
    if (used.has(course.id)) continue;

    const group = [course];
    used.add(course.id);
    for (const other of input.slice(i + 1)) {
      if (!used.has(other.id) && group.some((g) => sameFacility(g, other))) {
        group.push(other);
        used.add(other.id);
      }
    }

    const survivor = group.reduce((best, c) => {
      // A practice facility loses to any real course at the same place,
      // whatever its numbers say.
      const byKind = Number(isPracticeFacility(best)) - Number(isPracticeFacility(c));
      if (byKind !== 0) return byKind > 0 ? c : best;

      const byData = completeness(c) - completeness(best);
      if (byData !== 0) return byData > 0 ? c : best;

      return c.name.length < best.name.length ? c : best;
    });

    courses.push(survivor);
    for (const c of group) if (c.id !== survivor.id) aliases[c.id] = survivor.id;
  }

  return { courses, aliases };
}

/**
 * Folds a fresh round of collapse aliases into those already on file.
 *
 * Re-running the collapse must never retire an alias. If a previous
 * survivor has itself now been collapsed, every alias pointing at it is
 * re-pointed at the new survivor — otherwise a round booked against the
 * old id resolves to a course that no longer exists, which is the silent
 * disappearance this whole mechanism exists to prevent.
 */
export function mergeAliases(
  existing: Record<string, string>,
  fresh: Record<string, string>,
): Record<string, string> {
  const resolve = (id: string): string => {
    const seen = new Set<string>();
    let current = id;
    while (fresh[current] && !seen.has(current)) {
      seen.add(current);
      current = fresh[current];
    }
    return current;
  };

  const merged: Record<string, string> = {};
  for (const [from, to] of Object.entries({ ...existing, ...fresh })) {
    const target = resolve(to);
    if (target !== from) merged[from] = target;
  }
  return merged;
}

// ---------------------------------------------------------------------------
// The runner. Everything below talks to the network; everything above is pure.
// ---------------------------------------------------------------------------

/**
 * One GET, with a bounded retry on rate limiting. Bounded matters: an
 * unbounded retry against a service that keeps answering 429 is an
 * infinite loop, and a 550-call ingest that hangs silently is worse than
 * one that gives up and tells you which course it gave up on.
 */
async function getJson(url: string, attempt = 1): Promise<unknown> {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });

  if (response.status === 429) {
    if (attempt >= 3) throw new Error(`rate limited after ${attempt} attempts: ${url}`);
    await sleep(2_000 * attempt);
    return getJson(url, attempt + 1);
  }

  if (!response.ok) throw new Error(`${response.status} for ${url}`);
  return response.json();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * One per-course response, cached on disk by uuid. A run that dies at
 * course 200 of 276 — rate limit, dropped wifi, a closed laptop — must
 * not start the other 200 again.
 */
async function cached<T>(key: string, fetcher: () => Promise<T>): Promise<T | null> {
  mkdirSync(CACHE_DIR, { recursive: true });
  const file = path.join(CACHE_DIR, `${key}.json`);

  if (existsSync(file)) {
    try {
      const hit = JSON.parse(readFileSync(file, 'utf8')) as T | null;
      // A null is an absence, not an answer — most often "there was no
      // API key when this ran". Caching it would mean a later run with a
      // key skipped the lookup and filled in nothing, which is the
      // difference between a deferred step and an unfinishable one.
      if (hit !== null) return hit;
    } catch {
      // A truncated cache file, from a run killed mid-write. Refetch
      // rather than dying with a SyntaxError that names no file.
      console.warn(`  ! ${key}: unreadable cache entry, refetching`);
    }
  }

  try {
    const value = await fetcher();
    if (value !== null && value !== undefined) {
      const temp = `${file}.partial`;
      writeFileSync(temp, JSON.stringify(value));
      renameSync(temp, file);
    }
    await sleep(REQUEST_SPACING_MS);
    return value;
  } catch (error) {
    console.warn(`  ! ${key}: ${(error as Error).message}`);
    return null;
  }
}

async function fetchListings(): Promise<SourceListing[]> {
  const seen = new Map<string, SourceListing>();
  for (let offset = 0; ; offset += 100) {
    const body = (await getJson(`${API}/courses/search?state=${STATE}&limit=100&offset=${offset}`)) as {
      courses?: SourceListing[];
    };
    const page = body.courses ?? [];
    if (page.length === 0) break;
    for (const c of page) seen.set(c.id, c);
    await sleep(REQUEST_SPACING_MS);
  }
  return [...seen.values()];
}

/**
 * Re-applies the pure parts of the ingest to the directory already on
 * disk, with no network at all.
 *
 * Needed because the only uncached call is the listing, and the source
 * has been observed answering 200 with zero courses for every query —
 * at which point a full run can do nothing, while a change to a pure
 * rule like the facility collapse still should.
 */
function writeAliases(fresh: Record<string, string>): void {
  const existing: Record<string, string> = existsSync(ALIASES_OUT)
    ? JSON.parse(readFileSync(ALIASES_OUT, 'utf8'))
    : {};
  const temp = `${ALIASES_OUT}.partial`;
  writeFileSync(temp, `${JSON.stringify(mergeAliases(existing, fresh), null, 2)}\n`);
  renameSync(temp, ALIASES_OUT);
}

function collapseOnly(): void {
  const existing: Course[] = JSON.parse(readFileSync(OUT, 'utf8'));
  const collapsed = collapseFacilities(existing);

  console.log(
    `Collapsed ${existing.length - collapsed.courses.length} duplicate facility record(s); ` +
      `${collapsed.courses.length} courses remain.`,
  );

  const temp = `${OUT}.partial`;
  writeFileSync(temp, `${JSON.stringify(collapsed.courses, null, 2)}\n`);
  renameSync(temp, OUT);

  writeAliases(collapsed.aliases);
}

async function main(): Promise<void> {
  if (process.argv.includes('--collapse-only')) {
    collapseOnly();
    return;
  }

  console.log('Fetching the Massachusetts listing…');
  const listings = (await fetchListings()).filter((l) => isPlayable(l.type));
  console.log(`${listings.length} publicly bookable courses.`);

  const taken = new Set<string>(Object.values(LEGACY_IDS));
  let courses: Course[] = [];

  for (const [index, listing] of listings.entries()) {
    const detail = await cached(`${listing.id}-detail`, () => getJson(`${API}/courses/${listing.id}`) as Promise<SourceDetail>);
    const teeBody = await cached(`${listing.id}-tees`, () => getJson(`${API}/courses/${listing.id}/tees`) as Promise<{ tees?: SourceTee[] }>);

    // An existing course keeps the id its booked rounds already point at.
    const id = LEGACY_IDS[listing.id] ?? slugFor(listing.name, listing.city ?? '', taken);
    taken.add(id);

    // Only runs when GOOGLE_PLACES_API_KEY is set; without it every
    // placeId stays null, which is where the directory already was.
    const placeId =
      listing.latitude !== null && listing.longitude !== null
        ? await cached(`${listing.id}-place`, () =>
            findPlaceId(listing.name, { lat: listing.latitude!, lon: listing.longitude! }))
        : null;

    const course = toCourse(listing, detail, teeBody?.tees ?? [], id, placeId ?? null);
    if (course) courses.push(course);

    if ((index + 1) % 25 === 0) console.log(`  ${index + 1}/${listings.length}`);
  }

  // The source lists multi-course facilities once per course; one place
  // is one row here.
  const collapsed = collapseFacilities(courses);
  if (courses.length !== collapsed.courses.length) {
    console.log(`  collapsed ${courses.length - collapsed.courses.length} duplicate facility record(s)`);
  }
  courses = collapsed.courses;

  // A degraded network must not quietly replace a good directory with a
  // worse one. If the source returned far fewer courses than last time,
  // something is wrong upstream — stop, and leave the committed file be.
  const previousForCheck: Course[] = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : [];
  if (previousForCheck.length > 0 && courses.length < previousForCheck.length * 0.9) {
    console.error(
      `\nRefusing to write: produced ${courses.length} courses against ${previousForCheck.length} already on file.`,
    );
    console.error('Re-run when the source is healthy; the cache makes it cheap.');
    process.exit(1);
  }

  // Merge, never replace. A course the source has stopped listing —
  // Berkshire Hills is one — would otherwise be deleted outright, taking
  // any round booked against it out of the app with it.
  const produced = new Set(courses.map((c) => c.id));
  const previous: Course[] = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : [];
  const carried = previous.filter((c) => !produced.has(c.id));
  if (carried.length > 0) {
    console.log(`  carrying ${carried.length} course(s) the source no longer lists: ${carried.map((c) => c.id).join(', ')}`);
  }

  courses.push(...carried);
  courses.sort((a, b) => a.name.localeCompare(b.name));

  // Written and renamed, so an interrupted run never leaves the committed
  // directory truncated.
  const temp = `${OUT}.partial`;
  writeFileSync(temp, `${JSON.stringify(courses, null, 2)}\n`);
  renameSync(temp, OUT);

  // Written alongside the directory: an id that disappeared in the
  // collapse must still resolve, or a round booked against it vanishes.
  writeAliases(collapsed.aliases);

  const missing = (field: keyof Course) => courses.filter((c) => c[field] === null).length;
  console.log(`\nWrote ${courses.length} courses to ${path.relative(process.cwd(), OUT)}`);
  console.log(`  no website: ${missing('bookingUrl')}  no par: ${missing('par')}  no slope: ${missing('slope')}  no rating: ${missing('rating')}`);
  const withPlace = courses.length - missing('placeId');
  console.log(
    process.env.GOOGLE_PLACES_API_KEY
      ? `  place ids matched: ${withPlace}/${courses.length}`
      : '  no GOOGLE_PLACES_API_KEY — every placeId left null; re-run with one to fill them',
  );
}

if (process.argv[1] && process.argv[1].includes('ingest-courses')) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
