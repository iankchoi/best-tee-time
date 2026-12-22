# Core Search and Weather Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A local website that takes a starting point, a travel radius, a day and desired conditions, and returns the Massachusetts public courses that fit, each with its weather, daylight and course facts.

**Architecture:** Next.js App Router running locally, SQLite via `better-sqlite3` for the course directory and forecast snapshots. Pure functions for every calculation — distance, daylight, fit windows, sunset heuristic — each unit-tested without network or database. Network lives behind two thin clients (Open-Meteo, Google Places) that the pure layer never calls directly.

**Tech Stack:** TypeScript, Next.js (App Router), better-sqlite3, Vitest, Open-Meteo forecast and air-quality APIs, Google Places API.

**Spec:** `docs/superpowers/specs/2026-12-21-weather-aware-tee-time-finder-design.md`

## Scope

This is **plan 1 of 4**. It delivers working software on its own: the search flow, the results list and the course page, for every public course in Massachusetts, with no booking-platform credentials anywhere.

| Plan | Covers | Why separate |
|---|---|---|
| **1 — this plan** | Directory, weather, daylight, sunset heuristic, search, results, course page | Needs no credentials; the spec requires weather never wait on availability |
| 2 — Availability | GolfNow and per-course adapters, live tee times | Credentialed, fragile, ToS-sensitive; plugs into screens this plan builds |
| 3 — Rounds | Home screen, booking records, watcher and alerts, `.ics` and Google Calendar invites | Needs a booked round to exist, which needs plan 2 |
| 4 — Sunset training | Photo-scored labels, reanalysis features, model training | Spec: "the app consumes a model file; it does not train one" |

Entry point for this plan is the search wizard. Plan 3 adds the home screen in front of it.

## Global Constraints

- **Node 22+**, TypeScript strict mode.
- **Local only.** No deployment target, no cloud database, no credentials for booking platforms anywhere in this plan.
- **Forecast horizon is 7 days.** Beyond it the app reports weather as unknown; it never renders a forecast-derived claim for a date further out.
- **Daylight uses end of civil twilight**, not sunset. Pace default 255 minutes per 18 holes.
- **Sunset is a property of the evening, not the course** — one call per search radius, surfaced as a note, never a per-course ranking input.
- **Filters mark, they never hide.** A course stays in the list when it fails a condition; the failing part is labelled.
- **Google Places attribution is required** wherever a photo or rating is displayed.
- **Copy rule:** every forecast-derived claim states its horizon. No score out of 100 anywhere.
- **Palette and type** come from the reference mockup `docs/mockups/tee-flow.html` — Masters green `#0C6E5C` light / `#2FA98D` dark, red `#C0203C` / `#F07389`, Figtree via the bundled `font.css`. Every colour must clear 4.5:1 on its surface in both themes.

## Review Focus

Five conditions the spec implies that no task's happy path exercises, most likely first. Each has a test pinned to the task that owns the code.

1. **Browser geolocation is denied or unavailable** — the user blocks the prompt and must still be able to type a town and proceed. Pinned to Task 10.
2. **The weather provider is unreachable or rate-limited** — every screen depends on it; the app must report that weather is unavailable and still list courses by distance rather than render empty or crash. Pinned to Task 4.
3. **The chosen day is beyond the 7-day horizon** — there are no hours to score, so fit-window, sort-by-conditions and the sunset note must all report "not yet known" rather than operate on absent data. Pinned to Task 5.
4. **A course has no hour meeting the request** — `bestFitWindow` returns null and the label must say so, not render an empty or malformed range. Pinned to Task 5.
5. **Google Places has no photo or no rating for a course** — common for municipal courses; the card and course page must render without a broken image or a null rating. Pinned to Task 9.

---

## File Structure

```
app/
  layout.tsx                      Theme tokens, Figtree, shell
  page.tsx                        Search wizard (entry)
  results/page.tsx                Results list + adjustable chips
  course/[id]/page.tsx            Course page
  api/search/route.ts             Server route: prefs in, scored courses out
lib/
  courses/types.ts                Course, LatLon
  courses/directory.ts            Load and query the seeded directory
  geo/distance.ts                 Haversine, radius filter
  daylight/sun.ts                 Sunset and civil twilight
  daylight/holes.ts               Holes completable before dark
  weather/types.ts                HourlyConditions, DayForecast
  weather/horizon.ts              The 7-day rule
  weather/open-meteo.ts           Forecast client
  search/quality.ts               Hour → quality band
  search/fit-window.ts            Longest qualifying run + label
  search/sort.ts                  Sort comparators
  sunset/heuristic.ts             West-sampled sunset call
  places/client.ts                Photo, rating, attribution
  db/schema.ts                    SQLite tables
  db/snapshots.ts                 Forecast snapshot logging
data/ma-courses.json              Seeded course directory
```

---

## Task 1: Project scaffold and course directory

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `next.config.ts`
- Create: `lib/courses/types.ts`, `lib/courses/directory.ts`, `data/ma-courses.json`
- Create: `lib/db/schema.ts`
- Test: `lib/courses/directory.test.ts`

**Interfaces:**
- Produces:
  ```ts
  type LatLon = { lat: number; lon: number };
  type Platform = 'golfnow' | 'foreup' | 'chronogolf' | 'teesnap' | 'none';
  type Course = {
    id: string; name: string; town: string; lat: number; lon: number;
    holes: number; par: number | null; yards: number | null;
    slope: number | null; rating: number | null;
    placeId: string | null; bookingUrl: string; platform: Platform;
  };
  function allCourses(): Course[];
  function courseById(id: string): Course | undefined;
  ```

- [ ] **Step 1: Scaffold the project**

`npx create-next-app@latest . --typescript --app --no-tailwind --eslint`, then add `vitest` and `better-sqlite3`. Copy `docs/mockups/font.css` and `OFL.txt` into `public/`.

**Pin the test timezone to `America/New_York`** in `vitest.config.ts` (`test.env.TZ`). Every daylight and forecast assertion in this plan is written in local Massachusetts time; without the pin those tests pass on a laptop and fail under UTC.

- [ ] **Step 2: Write the failing test**

```ts
// lib/courses/directory.test.ts
test('loads every seeded course with coordinates inside Massachusetts', () => {
  const courses = allCourses();
  expect(courses.length).toBeGreaterThanOrEqual(20);
  for (const c of courses) {
    expect(c.lat).toBeGreaterThan(41.2); expect(c.lat).toBeLessThan(42.9);
    expect(c.lon).toBeGreaterThan(-73.6); expect(c.lon).toBeLessThan(-69.9);
  }
});

test('course ids are unique', () => {
  const ids = allCourses().map(c => c.id);
  expect(new Set(ids).size).toBe(ids.length);
});

test('courseById returns undefined for an unknown id', () => {
  expect(courseById('not-a-course')).toBeUndefined();
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run lib/courses/directory.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 4: Seed `data/ma-courses.json` with at least 20 real Massachusetts public courses**

Each entry carries every field in `Course`. `par`, `yards`, `slope`, `rating` may be `null` where unknown — they are nullable precisely because the state rating database will not cover every course. `platform` records which booking system the course uses so plan 2 can sequence adapters; `'none'` means book by phone.

- [ ] **Step 5: Implement `allCourses()` and `courseById(id)` in `lib/courses/directory.ts`**

Read the JSON once at module load and index by id.

- [ ] **Step 6: Define SQLite tables in `lib/db/schema.ts`**

One table for now: `forecast_snapshot(id, course_id, target_date, predicted_at, payload_json)`. Create on first open if absent.

- [ ] **Step 7: Run tests to verify they pass**

Run: `npx vitest run`
Expected: PASS

- [ ] **Step 8: Commit**

```bash
git add -A && git commit -m "feat: scaffold app and seed Massachusetts course directory"
```

---

## Task 2: Distance and radius

**Files:**
- Create: `lib/geo/distance.ts`
- Test: `lib/geo/distance.test.ts`

**Interfaces:**
- Consumes: `Course`, `LatLon` from Task 1.
- Produces:
  ```ts
  function distanceMiles(a: LatLon, b: LatLon): number;
  function coursesWithin(courses: Course[], origin: LatLon, radiusMiles: number): Course[];
  ```

- [ ] **Step 1: Write the failing test**

```ts
test('distance between Boston and Worcester is about 38 miles', () => {
  const d = distanceMiles({ lat: 42.3601, lon: -71.0589 }, { lat: 42.2626, lon: -71.8023 });
  expect(d).toBeGreaterThan(36); expect(d).toBeLessThan(40);
});

test('distance to self is zero', () => {
  expect(distanceMiles({ lat: 42.3, lon: -71.1 }, { lat: 42.3, lon: -71.1 })).toBeCloseTo(0);
});

test('coursesWithin returns nearest first and excludes beyond the radius', () => {
  const origin = { lat: 42.46, lon: -71.35 };          // Concord
  const near = coursesWithin(allCourses(), origin, 25);
  const far  = coursesWithin(allCourses(), origin, 75);
  expect(far.length).toBeGreaterThan(near.length);
  const ds = near.map(c => distanceMiles(origin, c));
  expect([...ds].sort((a, b) => a - b)).toEqual(ds);
  expect(Math.max(...ds)).toBeLessThanOrEqual(25);
});

test('a radius containing nothing returns an empty array, not a throw', () => {
  expect(coursesWithin(allCourses(), { lat: 42.46, lon: -71.35 }, 0)).toEqual([]);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/geo/distance.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement both functions in `lib/geo/distance.ts`**

Haversine with Earth radius 3958.8 miles. Straight-line by decision — no routing API.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/geo/distance.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: haversine distance and radius filtering"
```

---

## Task 3: Daylight

**Files:**
- Create: `lib/daylight/sun.ts`, `lib/daylight/holes.ts`
- Test: `lib/daylight/sun.test.ts`, `lib/daylight/holes.test.ts`

**Interfaces:**
- Consumes: `LatLon` from Task 1.
- Produces:
  ```ts
  const PACE_MINUTES_PER_18 = 255;
  function sunTimes(at: LatLon, date: Date): { sunset: Date; civilTwilightEnd: Date };
  function holesBeforeDark(teeTime: Date, civilTwilightEnd: Date, paceMinutesPer18?: number): number;
  ```

- [ ] **Step 1: Write the failing tests**

```ts
// sun.test.ts — Concord MA, 17 April 2027
const CONCORD = { lat: 42.46, lon: -71.35 };

test('sunset is in the expected evening window', () => {
  const { sunset } = sunTimes(CONCORD, new Date('2027-04-17T12:00:00-04:00'));
  const mins = sunset.getHours() * 60 + sunset.getMinutes();
  expect(mins).toBeGreaterThan(19 * 60);      // after 7:00pm
  expect(mins).toBeLessThan(19 * 60 + 40);    // before 7:40pm
});

test('civil twilight ends 25 to 40 minutes after sunset', () => {
  const { sunset, civilTwilightEnd } = sunTimes(CONCORD, new Date('2027-04-17T12:00:00-04:00'));
  const gap = (civilTwilightEnd.getTime() - sunset.getTime()) / 60000;
  expect(gap).toBeGreaterThan(25); expect(gap).toBeLessThan(40);
});

test('December sunset is far earlier than April sunset', () => {
  const apr = sunTimes(CONCORD, new Date('2027-04-17T12:00:00-04:00')).sunset.getHours();
  const dec = sunTimes(CONCORD, new Date('2027-12-17T12:00:00-05:00')).sunset.getHours();
  expect(dec).toBeLessThan(apr);
});
```

```ts
// holes.test.ts
const twilight = new Date('2027-04-17T19:52:00-04:00');

test('a tee time with ample light completes all 18', () => {
  expect(holesBeforeDark(new Date('2027-04-17T14:10:00-04:00'), twilight)).toBe(18);
});

test('a late tee time completes a partial round', () => {
  expect(holesBeforeDark(new Date('2027-04-17T17:10:00-04:00'), twilight)).toBe(11);
});

test('holes never exceed 18 however early the tee time', () => {
  expect(holesBeforeDark(new Date('2027-04-17T06:00:00-04:00'), twilight)).toBe(18);
});

test('a tee time after dark completes none', () => {
  expect(holesBeforeDark(new Date('2027-04-17T20:30:00-04:00'), twilight)).toBe(0);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run lib/daylight`
Expected: FAIL

- [ ] **Step 3: Implement `sunTimes` in `lib/daylight/sun.ts`**

Standard solar position algorithm. Sunset uses a solar altitude of −0.833°, civil twilight end −6°. Return local `Date` values.

- [ ] **Step 4: Implement `holesBeforeDark` in `lib/daylight/holes.ts`**

Minutes available divided by `paceMinutesPer18 / 18`, floored, clamped to 0–18.

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run lib/daylight`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "feat: sunset, civil twilight and holes before dark"
```

---

## Task 4: Weather client and horizon

**Files:**
- Create: `lib/weather/types.ts`, `lib/weather/horizon.ts`, `lib/weather/open-meteo.ts`
- Test: `lib/weather/horizon.test.ts`, `lib/weather/open-meteo.test.ts`

**Interfaces:**
- Consumes: `LatLon` from Task 1.
- Produces:
  ```ts
  const FORECAST_HORIZON_DAYS = 7;
  type HourlyConditions = {
    hour: number;              // 0–23 local
    tempF: number;
    precipProbability: number; // 0–100
    cloudLow: number; cloudMid: number; cloudHigh: number;
    windMph: number;
  };
  type DayForecast = { date: string; highF: number; hours: HourlyConditions[] };
  type ForecastResult =
    | { status: 'ok'; forecast: DayForecast }
    | { status: 'beyond-horizon' }
    | { status: 'unavailable'; reason: string };

  function isWithinForecastHorizon(date: string, today: Date): boolean;
  function fetchDayForecast(at: LatLon, date: string, today?: Date): Promise<ForecastResult>;
  ```

- [ ] **Step 1: Write the failing tests**

```ts
// horizon.test.ts
const TODAY = new Date('2027-04-13T09:00:00-04:00');

test('a date inside seven days is within the horizon', () => {
  expect(isWithinForecastHorizon('2027-04-17', TODAY)).toBe(true);
});

test('a date beyond seven days is outside the horizon', () => {
  expect(isWithinForecastHorizon('2027-04-28', TODAY)).toBe(false);
});

test('today is within the horizon', () => {
  expect(isWithinForecastHorizon('2027-04-13', TODAY)).toBe(true);
});
```

```ts
// open-meteo.test.ts — fetch is stubbed; no network in tests
test('a date beyond the horizon short-circuits without calling the network', async () => {
  const spy = vi.fn();
  vi.stubGlobal('fetch', spy);
  const r = await fetchDayForecast(CONCORD, '2027-04-28', TODAY);
  expect(r.status).toBe('beyond-horizon');
  expect(spy).not.toHaveBeenCalled();
});

test('a provider failure reports unavailable rather than throwing', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));
  const r = await fetchDayForecast(CONCORD, '2027-04-17', TODAY);
  expect(r.status).toBe('unavailable');
});

test('a non-200 response reports unavailable rather than throwing', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 429 }));
  const r = await fetchDayForecast(CONCORD, '2027-04-17', TODAY);
  expect(r.status).toBe('unavailable');
});

test('a good response maps to 24 hours with Fahrenheit and the day high', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => SAMPLE_OPEN_METEO }));
  const r = await fetchDayForecast(CONCORD, '2027-04-17', TODAY);
  expect(r.status).toBe('ok');
  if (r.status !== 'ok') return;
  expect(r.forecast.hours).toHaveLength(24);
  expect(r.forecast.highF).toBe(Math.max(...r.forecast.hours.map(h => h.tempF)));
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run lib/weather`
Expected: FAIL

- [ ] **Step 3: Implement `isWithinForecastHorizon` in `lib/weather/horizon.ts`**

Whole-day difference from `today`, inclusive of today, must be under `FORECAST_HORIZON_DAYS`.

- [ ] **Step 4: Implement `fetchDayForecast` in `lib/weather/open-meteo.ts`**

Check the horizon before any network call. Request hourly `temperature_2m`, `precipitation_probability`, `cloud_cover_low`, `cloud_cover_mid`, `cloud_cover_high`, `wind_speed_10m` in imperial units. Wrap the call so no rejection or non-200 escapes — every failure becomes `{ status: 'unavailable' }`. Add `SAMPLE_OPEN_METEO` as a fixture captured from one real response.

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run lib/weather`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "feat: Open-Meteo client with 7-day horizon and graceful failure"
```

---

## Task 5: Quality bands and fit window

**Files:**
- Create: `lib/search/quality.ts`, `lib/search/fit-window.ts`
- Test: `lib/search/quality.test.ts`, `lib/search/fit-window.test.ts`

**Interfaces:**
- Consumes: `HourlyConditions` from Task 4.
- Produces:
  ```ts
  type Quality = 0 | 1 | 2 | 3;        // 0 wet or cold, 1 marginal, 2 good, 3 ideal
  function qualityOf(h: HourlyConditions): Quality;

  type FitWindow = { fromHour: number; toHour: number; intermittent: boolean };
  function bestFitWindow(
    hours: HourlyConditions[], minQuality: Quality, minTempF: number
  ): FitWindow | null;
  function formatFitWindow(w: FitWindow | null): string;
  ```

- [ ] **Step 1: Write the failing tests**

```ts
// quality.test.ts
test('clear and dry is ideal', () => {
  expect(qualityOf(h({ precip: 0, low: 5, mid: 10, high: 10 }))).toBe(3);
});
test('rain is the lowest band however warm', () => {
  expect(qualityOf(h({ precip: 80, tempF: 75 }))).toBe(0);
});
test('heavy low cloud without rain is marginal, not ideal', () => {
  expect(qualityOf(h({ precip: 5, low: 90, mid: 60, high: 40 }))).toBe(1);
});
```

```ts
// fit-window.test.ts
test('names the longest unbroken qualifying run', () => {
  const w = bestFitWindow(dayWhere({ good: [11, 12, 13, 14, 15, 16, 17] }), 2, 55);
  expect(w).toEqual({ fromHour: 11, toHour: 18, intermittent: false });
});

test('marks a day whose good hours are split', () => {
  const w = bestFitWindow(dayWhere({ good: [8, 9, 14, 15, 16, 17] }), 2, 55);
  expect(w?.fromHour).toBe(14);
  expect(w?.intermittent).toBe(true);
});

test('returns null when no hour meets the request', () => {
  expect(bestFitWindow(dayWhere({ good: [] }), 2, 55)).toBeNull();
});

test('an hour below the temperature floor does not qualify however clear', () => {
  expect(bestFitWindow(dayWhere({ good: [13, 14], tempF: 48 }), 2, 55)).toBeNull();
});

test('formats a window as a plain time range', () => {
  expect(formatFitWindow({ fromHour: 11, toHour: 18, intermittent: false }))
    .toBe('Fits 11am to 6pm');
});

test('formats a split window with its caveat', () => {
  expect(formatFitWindow({ fromHour: 14, toHour: 18, intermittent: true }))
    .toBe('Fits 2pm to 6pm, then on and off');
});

test('formats the no-window case without an empty range', () => {
  expect(formatFitWindow(null)).toBe('Never quite what you asked for');
});

test('formats noon without a zero', () => {
  expect(formatFitWindow({ fromHour: 12, toHour: 15, intermittent: false }))
    .toBe('Fits noon to 3pm');
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run lib/search`
Expected: FAIL

- [ ] **Step 3: Implement `qualityOf` in `lib/search/quality.ts`**

Precipitation probability dominates: above a rain threshold the hour is band 0 regardless of anything else. Otherwise total cloud cover sets the band.

- [ ] **Step 4: Implement `bestFitWindow` and `formatFitWindow` in `lib/search/fit-window.ts`**

Scan for runs where `qualityOf(h) >= minQuality && h.tempF >= minTempF`; keep the longest; set `intermittent` when qualifying hours exist outside that run. `toHour` is exclusive — the end of the last qualifying hour. The copy strings are fixed by the tests; `formatFitWindow` never interpolates a null.

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run lib/search`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "feat: hour quality bands and fit-window labelling"
```

---

## Task 6: Sorting

**Files:**
- Create: `lib/search/sort.ts`
- Test: `lib/search/sort.test.ts`

**Interfaces:**
- Consumes: `Course` (Task 1), `DayForecast` (Task 4), `qualityOf` (Task 5).
- Produces:
  ```ts
  type SortKey = 'distance' | 'hours' | 'temperature' | 'rating';
  type ScoredCourse = {
    course: Course;
    miles: number;                           // named to avoid colliding with distanceMiles() from Task 2
    forecast: DayForecast | null;            // null beyond horizon or unavailable
    fit: FitWindow | null; qualifyingHours: number;
  };
  function sortCourses(rows: ScoredCourse[], key: SortKey): ScoredCourse[];
  ```

- [ ] **Step 1: Write the failing tests**

```ts
test('sorting by hours counts qualifying hours and never averages the day', () => {
  const washedMorningPerfectAfternoon = row({ qualifyingHours: 7 });
  const mediocreAllDay = row({ qualifyingHours: 3 });
  expect(sortCourses([mediocreAllDay, washedMorningPerfectAfternoon], 'hours')[0])
    .toBe(washedMorningPerfectAfternoon);
});

test('courses without a forecast sort last under every weather key', () => {
  const withWeather = row({ qualifyingHours: 2 });
  const without = row({ forecast: null, qualifyingHours: 0 });
  for (const key of ['hours', 'temperature'] as SortKey[]) {
    expect(sortCourses([without, withWeather], key)[0]).toBe(withWeather);
  }
});

test('distance sorting works with no forecast at all', () => {
  const near = row({ forecast: null, miles: 5 });
  const far  = row({ forecast: null, miles: 40 });
  expect(sortCourses([far, near], 'distance')[0]).toBe(near);
});

test('ties break on distance', () => {
  const near = row({ qualifyingHours: 4, miles: 8 });
  const far  = row({ qualifyingHours: 4, miles: 30 });
  expect(sortCourses([far, near], 'hours')[0]).toBe(near);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run lib/search/sort.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `sortCourses` in `lib/search/sort.ts`**

A comparator per key, each falling back to distance on a tie, with a null forecast always ranking last under weather keys.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run lib/search/sort.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: result sorting by distance, hours, temperature and rating"
```

---

## Task 7: Sunset heuristic

**Files:**
- Create: `lib/sunset/heuristic.ts`
- Test: `lib/sunset/heuristic.test.ts`

**Interfaces:**
- Consumes: `LatLon` (Task 1), `HourlyConditions` (Task 4).
- Produces:
  ```ts
  const SUNSET_HORIZON_DAYS = 2;
  const WEST_SAMPLE_OFFSETS_KM = [60, 120, 180];
  type SunsetCall =
    | { known: false; reason: 'too-far-out' | 'unavailable' }
    | { known: true; good: boolean; note: string };
  function westSamplePoints(at: LatLon): LatLon[];
  function scoreSunset(local: HourlyConditions, west: HourlyConditions[]): number;
  function sunsetCall(score: number | null, daysAhead: number): SunsetCall;
  ```

- [ ] **Step 1: Write the failing tests**

```ts
test('west sample points lie west of the origin at the same latitude', () => {
  const pts = westSamplePoints({ lat: 42.46, lon: -71.35 });
  expect(pts).toHaveLength(3);
  for (const p of pts) {
    expect(p.lon).toBeLessThan(-71.35);
    expect(p.lat).toBeCloseTo(42.46, 1);
  }
  expect(pts[2].lon).toBeLessThan(pts[0].lon);     // further west is further out
});

test('high cloud overhead with a clear western horizon scores well', () => {
  const s = scoreSunset(h({ low: 5, mid: 40, high: 60 }), [h({ low: 5, mid: 5, high: 10 })]);
  expect(s).toBeGreaterThan(60);
});

test('an overcast western horizon kills the score however good the local sky', () => {
  const s = scoreSunset(h({ low: 5, mid: 40, high: 60 }), [h({ low: 95, mid: 90, high: 90 })]);
  expect(s).toBeLessThan(25);
});

test('a clear sky everywhere is unremarkable, not excellent', () => {
  const s = scoreSunset(h({ low: 2, mid: 2, high: 2 }), [h({ low: 2, mid: 2, high: 2 })]);
  expect(s).toBeLessThan(50);
});

test('beyond two days the call is unknown, not a guess', () => {
  expect(sunsetCall(95, 4)).toEqual({ known: false, reason: 'too-far-out' });
});

test('a missing score reports unavailable', () => {
  expect(sunsetCall(null, 1)).toEqual({ known: false, reason: 'unavailable' });
});

test('a poor score inside the horizon is known but not good', () => {
  const call = sunsetCall(20, 1);
  expect(call).toMatchObject({ known: true, good: false });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run lib/sunset`
Expected: FAIL

- [ ] **Step 3: Implement the three functions in `lib/sunset/heuristic.ts`**

`westSamplePoints` converts each offset in `WEST_SAMPLE_OFFSETS_KM` to a longitude delta at the origin's latitude. `scoreSunset` rewards mid and high cloud locally, penalises local low cloud, and gates hard on the western samples — total cloud to the west caps the score, because light that never arrives cannot be caught. `sunsetCall` returns `known: false` beyond `SUNSET_HORIZON_DAYS` or on a null score, and otherwise sets `good` above a threshold with a note naming the reason.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run lib/sunset`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: west-sampled sunset heuristic"
```

---

## Task 8: Forecast snapshot logging

**Files:**
- Create: `lib/db/snapshots.ts`
- Test: `lib/db/snapshots.test.ts`

**Interfaces:**
- Consumes: `schema` from Task 1, `DayForecast` from Task 4.
- Produces:
  ```ts
  function recordSnapshot(courseId: string, targetDate: string, payload: unknown): void;
  function snapshotsFor(courseId: string, targetDate: string): Array<{ predictedAt: string; payload: unknown }>;
  ```

- [ ] **Step 1: Write the failing test**

```ts
test('a snapshot round-trips with its prediction time', () => {
  recordSnapshot('stow-acres-north', '2027-04-17', { highF: 64 });
  const rows = snapshotsFor('stow-acres-north', '2027-04-17');
  expect(rows).toHaveLength(1);
  expect(rows[0].payload).toEqual({ highF: 64 });
  expect(Date.parse(rows[0].predictedAt)).not.toBeNaN();
});

test('repeated predictions for the same day are all kept', () => {
  recordSnapshot('stow-acres-north', '2027-04-17', { highF: 64 });
  recordSnapshot('stow-acres-north', '2027-04-17', { highF: 58 });
  expect(snapshotsFor('stow-acres-north', '2027-04-17')).toHaveLength(2);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/db/snapshots.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement both functions in `lib/db/snapshots.ts`**

Insert, never update — the spec's point is that a forecast which was not saved cannot be reconstructed, so history accumulates. Tests use an in-memory database.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/db/snapshots.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: append-only forecast snapshot logging"
```

---

## Task 9: Google Places client

**Files:**
- Create: `lib/places/client.ts`
- Test: `lib/places/client.test.ts`

**Interfaces:**
- Produces:
  ```ts
  type PlaceInfo = {
    photoUrl: string | null; rating: number | null;
    ratingCount: number | null; attribution: string;
  };
  function getPlaceInfo(placeId: string | null): Promise<PlaceInfo>;
  ```

- [ ] **Step 1: Write the failing tests**

```ts
test('a course with no place id returns empty fields and still carries attribution', async () => {
  const info = await getPlaceInfo(null);
  expect(info).toMatchObject({ photoUrl: null, rating: null, ratingCount: null });
  expect(info.attribution).toMatch(/Google/);
});

test('a place with no photo returns a null photoUrl rather than a broken link', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true, json: async () => ({ rating: 4.3, userRatingCount: 812 })   // no photos key
  }));
  const info = await getPlaceInfo('abc');
  expect(info.photoUrl).toBeNull();
  expect(info.rating).toBe(4.3);
});

test('a place with no ratings yet returns nulls, not zero', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }));
  const info = await getPlaceInfo('abc');
  expect(info.rating).toBeNull();
  expect(info.ratingCount).toBeNull();
});

test('a provider failure degrades to empty fields rather than throwing', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
  await expect(getPlaceInfo('abc')).resolves.toMatchObject({ photoUrl: null, rating: null });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run lib/places`
Expected: FAIL

- [ ] **Step 3: Implement `getPlaceInfo` in `lib/places/client.ts`**

Request only `photos`, `rating` and `userRatingCount`. Never throw — every failure path returns the empty shape with attribution intact, because the attribution string is required wherever Places data appears and a card must render without a photo. Read the API key from the environment; absent key behaves as "no place id".

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run lib/places`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: Google Places photo and rating client with safe empty states"
```

---

## Task 10: Search wizard

**Files:**
- Create: `app/layout.tsx`, `app/page.tsx`, `app/globals.css`
- Create: `components/wizard/*.tsx`
- Test: `app/page.test.tsx`

**Interfaces:**
- Produces:
  ```ts
  type Prefs = {
    origin: { lat: number; lon: number; label: string };
    radiusMiles: number;        // 5–75
    date: string;               // YYYY-MM-DD, a single day
    minQuality: Quality;
    minTempF: number;
    players: 1 | 2 | 3 | 4;
    holes: 9 | 18;
  };
  function prefsToQuery(p: Prefs): string;
  // the wizard is a component so it can be rendered in tests without a router:
  // components/wizard/SearchWizard.tsx exports SearchWizard; app/page.tsx renders it
  ```

- [ ] **Step 1: Write the failing tests**

```ts
test('geolocation denied still lets the user type a town and continue', async () => {
  stubGeolocation({ deny: true });
  render(<SearchWizard />);
  expect(await screen.findByRole('textbox', { name: /town/i })).toBeEnabled();
  await userEvent.type(screen.getByRole('textbox', { name: /town/i }), 'Concord');
  expect(screen.getByRole('button', { name: /continue/i })).toBeEnabled();
});

test('geolocation unavailable in the browser does not block the step', async () => {
  stubGeolocation({ missing: true });
  render(<SearchWizard />);
  expect(screen.getByRole('button', { name: /continue/i })).toBeEnabled();
});

test('the day selector takes exactly one day', async () => {
  render(<SearchWizard />);
  await goToStep(2);
  await userEvent.click(screen.getByRole('button', { name: /Fri/ }));
  await userEvent.click(screen.getByRole('button', { name: /Sat/ }));
  const pressed = screen.getAllByRole('button', { pressed: true });
  expect(pressed).toHaveLength(1);
});

test('the progress bar reports four steps', async () => {
  render(<SearchWizard />);
  expect(screen.getByText('1/4')).toBeInTheDocument();
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run app/page.test.tsx`
Expected: FAIL

- [ ] **Step 3: Build the four-step wizard in `app/page.tsx` and `components/wizard/`**

Steps in order: where (geolocation button plus a town field and a 5–75 mile slider), when (one day), what (conditions plus minimum temperature), who (players and holes). Markup, tokens and copy follow `docs/mockups/tee-flow.html`; port its CSS into `app/globals.css` unchanged so the verified contrast ratios survive. Geolocation is an enhancement over the text field, never a precondition — the field is present and enabled before any permission prompt resolves.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run app/page.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: four-step search wizard with geolocation fallback"
```

---

## Task 11: Search route and results screen

**Files:**
- Create: `app/api/search/route.ts`, `app/results/page.tsx`
- Create: `components/results/*.tsx`
- Test: `app/api/search/route.test.ts`, `app/results/page.test.tsx`

**Interfaces:**
- Consumes: `coursesWithin` (2), `fetchDayForecast` (4), `bestFitWindow`/`formatFitWindow` (5), `sortCourses` (6), `sunsetCall` (7), `recordSnapshot` (8).
- Produces:
  ```ts
  type SearchResponse = {
    rows: ScoredCourse[];
    weather: 'ok' | 'beyond-horizon' | 'unavailable';
    sunset: SunsetCall;
    totalInRadius: number;
  };
  ```

- [ ] **Step 1: Write the failing tests**

```ts
// route.test.ts
test('a date beyond the horizon returns courses with no forecast and says so', async () => {
  const res = await search({ ...PREFS, date: '2027-05-30' });
  expect(res.weather).toBe('beyond-horizon');
  expect(res.rows.length).toBeGreaterThan(0);
  expect(res.rows.every(r => r.forecast === null)).toBe(true);
  expect(res.sunset).toEqual({ known: false, reason: 'too-far-out' });
});

test('an unavailable provider still returns courses ordered by distance', async () => {
  stubWeather({ status: 'unavailable', reason: 'offline' });
  const res = await search(PREFS);
  expect(res.weather).toBe('unavailable');
  expect(res.rows.length).toBeGreaterThan(0);
});

test('a course failing the temperature floor is returned, not dropped', async () => {
  const res = await search({ ...PREFS, minTempF: 65 });
  expect(res.rows.length).toBe(res.totalInRadius);
});

test('one forecast snapshot is recorded per course inside the horizon', async () => {
  const res = await search(PREFS);
  expect(snapshotsFor(res.rows[0].course.id, PREFS.date)).toHaveLength(1);
});

test('the sunset call is made once for the search, not once per course', async () => {
  const spy = stubSunset();
  await search(PREFS);
  expect(spy).toHaveBeenCalledTimes(1);
});
```

```ts
// page.test.tsx
test('an empty radius explains itself instead of showing a blank list', async () => {
  renderResults({ rows: [], totalInRadius: 0, weather: 'ok' });
  expect(await screen.findByText(/widen the distance/i)).toBeInTheDocument();
});

test('widening the radius chip adds courses without a navigation', async () => {
  renderResults(FIVE_ROWS);              // 5 rows at 25 miles, 8 available at 50
  expect(screen.getAllByRole('article')).toHaveLength(5);
  await userEvent.click(screen.getByRole('button', { name: /25 mi/ }));
  await userEvent.click(screen.getByRole('button', { name: /50 mi/ }));
  expect(await screen.findAllByRole('article')).toHaveLength(8);
  expect(screen.getByText(/8 within 50 miles/i)).toBeInTheDocument();
});

test('beyond the horizon the card reports weather unknown rather than a window', () => {
  renderResults({ ...FIVE_ROWS, weather: 'beyond-horizon' });
  expect(screen.getAllByText(/not yet known/i).length).toBeGreaterThan(0);
  expect(screen.queryByText(/^Fits /)).toBeNull();
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run app/api app/results`
Expected: FAIL

- [ ] **Step 3: Implement `app/api/search/route.ts`**

Filter by radius, fetch one forecast per course inside the horizon, compute fit windows, record one snapshot per course, sort, and return `SearchResponse`. Courses that fail a condition stay in `rows` — only the radius removes a course.

The sunset call is assembled here, once per search, because Task 7 ships the pieces but nothing that fetches: take `westSamplePoints(origin)`, call `fetchDayForecast` for the origin and each west point, pass the sunset-hour `HourlyConditions` from each into `scoreSunset(local, west)`, and hand the result to `sunsetCall(score, daysAhead)`. Any west point that comes back unavailable yields a null score, which `sunsetCall` reports as `unavailable`.

- [ ] **Step 4: Build the results screen in `app/results/page.tsx`**

Editable chips above the list, a reconciling count line, and a card per course carrying name, distance, high temperature with condition icon, fit-window label and tee-sheet state. Beyond the horizon the weather elements read "not yet known". Markup and tokens follow the mockup.

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run app/api app/results`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "feat: search route and results screen with live chip editing"
```

---

## Task 12: Course page

**Files:**
- Create: `app/course/[id]/page.tsx`, `components/course/*.tsx`
- Test: `app/course/page.test.tsx`

**Interfaces:**
- Consumes: `courseById` (1), `getPlaceInfo` (9), `sunTimes`/`holesBeforeDark` (3), `sunsetCall` (7), the search route (11).

- [ ] **Step 1: Write the failing tests**

```ts
test('shows par, yardage, slope and rating when the directory has them', async () => {
  renderCourse(STOW);
  expect(await screen.findByText(/Par/)).toBeInTheDocument();
  expect(screen.getByText(/Slope/)).toBeInTheDocument();
});

test('a course missing course numbers renders without them rather than showing null', () => {
  renderCourse({ ...STOW, par: null, slope: null, yards: null, rating: null });
  expect(screen.queryByText(/null/)).toBeNull();
  expect(screen.queryByText(/Slope/)).toBeNull();
});

test('a course with no Places photo renders the page without a broken image', () => {
  renderCourse(STOW, { place: { photoUrl: null, rating: null, ratingCount: null, attribution: 'Google' } });
  expect(screen.queryByRole('img', { name: /photo of/i })).toBeNull();
  expect(screen.getByText(/Google/)).toBeInTheDocument();
});

test('every tee time states how many holes finish in the light', () => {
  renderCourse(STOW);
  expect(screen.getAllByText(/holes/).length).toBeGreaterThan(0);
});

test('the best-light marker is the latest slot that still finishes the round', () => {
  renderCourse(STOW);
  const marked = screen.getByText(/best light/i).closest('button')!;
  const all = screen.getAllByRole('button', { name: /[ap]m/ });
  const full = all.filter(b => /All 18|18 holes/.test(b.textContent ?? ''));
  expect(marked).toBe(full[full.length - 1]);
});

test('the sunset note is absent beyond two days rather than guessing', () => {
  renderCourse(STOW, { sunset: { known: false, reason: 'too-far-out' } });
  expect(screen.queryByText(/good sunset/i)).toBeNull();
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run app/course`
Expected: FAIL

- [ ] **Step 3: Build the course page in `app/course/[id]/page.tsx`**

Two columns per the mockup. Left: photo, aerial, location map, star rating with attribution, and the course numbers — each number omitted entirely when null. Right: the sunset note when `known && good`, the day's facts, and the tee times. Tee times in this plan are the day's grid with holes-before-dark on each; plan 2 replaces the source with live availability. Below 880px the columns stack.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run app/course`
Expected: PASS

- [ ] **Step 5: Run the whole suite and the production build**

Run: `npx vitest run && npx next build`
Expected: all tests PASS, build succeeds.

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "feat: course page with photos, ratings, course numbers and daylight"
```

---

## Done when

- `npx vitest run` passes and `npx next build` succeeds.
- `npm run dev`, enter Concord and 25 miles for a day inside a week: courses return ranked, each with a fit window, and the course page shows photo, rating, par, slope and tee times with holes-before-dark.
- The same search for a day three weeks out returns the same courses with weather reported as not yet known, and no fit windows.
- Turning off the network returns courses by distance with weather reported unavailable, and no screen throws.
