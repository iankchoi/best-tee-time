# Every Course, One Request — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Grow the directory from 28 hand-seeded courses to all 276 publicly bookable Massachusetts courses, and make a search over them cost one weather request instead of 276.

**Architecture:** A build-time ingest script writes `data/ma-courses.json` from OpenGolfAPI plus a Google Places lookup; the app reads it exactly as it reads the hand-seeded file today. The weather client gains a batched call that fetches many coordinates at once, which is what makes the larger directory affordable.

**Tech Stack:** TypeScript, Node, Vitest. No new runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-12-23-weather-first-tee-time-finder-design.md`

## Scope

Plan 1 of 3 in the rescope.

| Plan | Covers |
|---|---|
| **A — this plan** | Ingest 276 courses, batched weather client, snapshot dedupe, hidden courses |
| B — Filters that filter | Wind exclusion, client-side filtering, the results screen rework |
| C — The course page | Hour strip, removing the generated grid, minute-precision recording |

**Why the weather client is in this plan rather than B.** Expanding the directory without it makes the app worse, not better: a 50-mile search goes from 12 HTTP requests to 187, which is slow and close to Open-Meteo's free-tier ceiling. The two changes only make sense together.

**Not in this plan:** anything the golfer sees changes shape. After this plan the screens look as they do today — there are simply far more courses, and search is faster.

## Global Constraints

- **Node 22+**, TypeScript strict. Local only.
- **Never invent a course number.** Missing stays `null`. The source is community-derived and a plausible-looking slope is worse than a blank one.
- **Course ids are readable slugs, and existing ids never change.** `round.course_id` has no foreign key: a changed id makes an already-booked round vanish from the home screen and the watcher silently, with no error.
- **The ingest is re-runnable.** ~550 HTTP calls against a free service; it must resume rather than restart, and must never leave `data/ma-courses.json` half-written.
- **ODbL attribution is required** wherever this data is displayed.
- **Clients never throw.** Every failure resolves to a result object, matching `lib/weather/open-meteo.ts` and `lib/places/client.ts`.
- **No new CSS classes.**

## Review Focus

Five conditions no happy path exercises, most likely first. Each is pinned to the task that owns it.

1. **Two courses whose names produce the same slug** — Massachusetts has `"1 At Ponkapoag Golf Club"` and `"2 At Ponkapoag Golf Club"`, and Stow Acres North/South. A collision silently overwrites a course, and if it overwrites one with a booked round, that round disappears. Pinned to Task 2.
2. **The ingest dies halfway through 550 calls** — rate limit, network drop, laptop sleep. It must resume without re-fetching what it already has and without writing a partial directory. Pinned to Task 3.
3. **A batched weather request where one coordinate fails or returns short** — the response is positional, so a single missing entry silently shifts every course's forecast onto the wrong course. Pinned to Task 4.
4. **A course the Places lookup matches to the wrong place** — a golf course in another state with a similar name. Better to store nothing than the wrong photo. Pinned to Task 5.
5. **A search whose radius contains more courses than one URL can carry** — 276 coordinate pairs is a long query string. Pinned to Task 4.

---

## File Structure

```
scripts/ingest-courses.ts        The build-time ingest (not shipped to the browser)
lib/courses/slug.ts              Name → collision-free slug, with the legacy map
lib/courses/types.ts             MODIFY: nullable bookingUrl, type, sourceId
lib/weather/open-meteo.ts        MODIFY: fetchDayForecasts for many coordinates
lib/db/schema.ts                 MODIFY: hidden_course table
lib/db/snapshots.ts              MODIFY: dedupe per course/date/day
lib/courses/hidden.ts            Hide and un-hide a course
app/api/search/search.ts         MODIFY: one batched forecast call, skip hidden
data/ma-courses.json             REGENERATED: 276 courses
```

---

## Task 1: The course record grows up

**Files:**
- Modify: `lib/courses/types.ts`
- Modify: `components/course/CourseView.tsx`, `components/results/CourseCard.tsx` (booking link call sites)
- Test: `lib/courses/directory.test.ts` (extend), `app/course/page.test.tsx` (extend)

**Interfaces:**
- Produces:
  ```ts
  type CourseAccess = 'public' | 'municipal' | 'semi-private' | 'resort';

  type Course = {
    // unchanged: id, name, town, lat, lon, holes, par, yards, slope, rating, placeId
    /** Null for the 11 courses with no website at all. Every call site that
     *  renders a booking control must handle its absence. */
    bookingUrl: string | null;
    /** How the course describes itself. Semi-private and resort courses are
     *  included but marked, since some will not take public play. */
    access: CourseAccess;
    /** The OpenGolfAPI uuid this record came from, so a re-ingest can match
     *  a course whose name changed. Null for hand-seeded records. */
    sourceId: string | null;
  };
  ```

`platform` is **removed**. It is availability-by-implication, every value in it was found to be wrong during the availability spike, and plan C deletes its last consumer.

- [ ] **Step 1: Write the failing tests**

```ts
test('a course with no website is a valid course', () => {
  expect(() => assertCourse({ ...GW, bookingUrl: null })).not.toThrow();
});

test('every seeded course declares how it can be played', () => {
  expect(allCourses().every((c) => ACCESS_VALUES.includes(c.access))).toBe(true);
});

test('no course claims a booking link it does not have', () => {
  for (const c of allCourses()) {
    if (c.bookingUrl !== null) expect(c.bookingUrl).toMatch(/^https?:\/\//);
  }
});
```

```ts
// app/course/page.test.tsx
test('a course with no website still renders, without a dead booking button', () => {
  renderCourse({ ...STOW, bookingUrl: null });
  expect(screen.getByText(STOW.name)).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /booking site/i })).toBeNull();
});

test('a course with no website can still have a round recorded', () => {
  // 11 of 276 courses have no site. Gating "I booked this" on following a
  // link would make those rounds unrecordable.
  renderCourse({ ...STOW, bookingUrl: null });
  expect(screen.getByLabelText(/tee time/i)).toBeInTheDocument();
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run lib/courses app/course`
Expected: FAIL — `access` undefined, booking link still rendered.

- [ ] **Step 3: Change the type, drop `platform`, add `access` and `sourceId` to the 28 existing records**

Set `access` by hand for the 28; Task 3 sets it from the source for the rest.

- [ ] **Step 4: Handle an absent booking link at every call site**

- [ ] **Step 5: Run the full suite**

Expected: PASS, except tests that assert the tee-sheet branch — those belong to plan C. If any fail here, the branch is still reachable and this task is not done.

- [ ] **Step 6: Commit**

---

## Task 2: Slugs that do not collide

**Files:**
- Create: `lib/courses/slug.ts`
- Test: `lib/courses/slug.test.ts`

**Interfaces:**
- Produces:
  ```ts
  /** The 28 ids that already exist, keyed by OpenGolfAPI uuid. These never
   *  change: a booked round references its course by id and nothing enforces
   *  that reference. */
  const LEGACY_IDS: Readonly<Record<string, string>>;

  /** A readable, unique id. `taken` is every slug already assigned in this
   *  run; a collision gets a numeric suffix rather than overwriting. */
  function slugFor(name: string, town: string, taken: ReadonlySet<string>): string;
  ```

- [ ] **Step 1: Write the failing tests**

```ts
test('a plain name becomes a readable slug', () => {
  expect(slugFor('George Wright Golf Course', 'Boston', new Set())).toBe('george-wright-golf-course');
});

// Review focus 1.
test('two courses with the same name get different slugs', () => {
  const taken = new Set<string>();
  const a = slugFor('Stow Acres Country Club', 'Stow', taken); taken.add(a);
  const b = slugFor('Stow Acres Country Club', 'Stow', taken);
  expect(b).not.toBe(a);
});

test('a numbered course keeps its number', () => {
  // "1 At Ponkapoag Golf Club" and "2 At Ponkapoag..." are real entries.
  const taken = new Set<string>();
  const a = slugFor('1 At Ponkapoag Golf Club', 'Canton', taken); taken.add(a);
  const b = slugFor('2 At Ponkapoag Golf Club', 'Canton', taken);
  expect(a).not.toBe(b);
  expect(a).toContain('1');
});

test('punctuation and accents do not reach the slug', () => {
  expect(slugFor("The Captain's Golf Course", 'Brewster', new Set())).toBe('the-captains-golf-course');
});

test('a name that slugs to nothing still gets an id', () => {
  expect(slugFor('...', 'Boston', new Set()).length).toBeGreaterThan(0);
});

test('every legacy id maps to an id that exists today', () => {
  const ids = new Set(allCourses().map((c) => c.id));
  for (const id of Object.values(LEGACY_IDS)) expect(ids.has(id)).toBe(true);
});
```

- [ ] **Step 2: Run tests to verify they fail**

- [ ] **Step 3: Implement `slugFor` and populate `LEGACY_IDS`**

Lowercase, strip accents, drop anything but letters, digits and spaces, collapse to hyphens. On collision append `-2`, `-3`. Town is available as a tiebreaker before falling back to a number.

- [ ] **Step 4: Run tests to verify they pass**

- [ ] **Step 5: Commit**

---

## Task 3: The ingest

**Files:**
- Create: `scripts/ingest-courses.ts`
- Test: `scripts/ingest-courses.test.ts`
- Modify: `package.json` (an `ingest` script)

**Interfaces:**
- Consumes: `slugFor`, `LEGACY_IDS` (Task 2); `Course`, `CourseAccess` (Task 1).
- Produces: a regenerated `data/ma-courses.json`, and these pure functions, which are what the tests exercise:
  ```ts
  const PLAYABLE_ACCESS: Readonly<Record<string, CourseAccess>>;  // source type → access
  function isPlayable(sourceType: string | null): boolean;
  function pickTee(tees: SourceTee[]): SourceTee | null;
  function toCourse(listing: SourceListing, detail: SourceDetail | null, tees: SourceTee[], id: string): Course;
  ```

**The three endpoints**, measured: `/v1/courses/search?state=MA&limit=100&offset=N` (413 courses, 5 calls); `/v1/courses/{uuid}` for `holes`; `/v1/courses/{uuid}/tees` for slope, rating and yardage. The last two are **per course**, so a full run is roughly 550 calls.

- [ ] **Step 1: Write the failing tests**

```ts
test('public, municipal, semi-private and resort courses are playable; private is not', () => {
  for (const t of ['Public', 'Public/Municipal', 'Municipal', 'Semi-Private', 'Resort', 'Public/Resort', 'public'])
    expect(isPlayable(t)).toBe(true);
  for (const t of ['Private', 'Private/Resort', 'Military', 'Private/Community', null])
    expect(isPlayable(t)).toBe(false);
});

test('a course with no coordinates is dropped', () => {
  // The whole app is "what is the weather there". Without a point there is
  // nothing to ask about.
  expect(toCourse({ ...LISTING, latitude: null }, DETAIL, TEES, 'x')).toBeNull();
});

test('course numbers come from the white tees', () => {
  const c = toCourse(LISTING, DETAIL, BRAINTREE_TEES, 'x')!;
  expect(c).toMatchObject({ slope: 123, rating: 70, yards: 6212 });
});

test('a course with no tee data keeps nulls rather than guessing', () => {
  const c = toCourse(LISTING, DETAIL, [], 'x')!;
  expect(c).toMatchObject({ slope: null, rating: null, yards: null });
});

test('the longest tee is used when there is no white set', () => {
  const c = toCourse(LISTING, DETAIL, [BLUE_ONLY], 'x')!;
  expect(c.yards).toBe(BLUE_ONLY.yardage);
});

test('holes come from the detail call, since the listing has none', () => {
  expect(toCourse(LISTING, { holes: 9 }, TEES, 'x')!.holes).toBe(9);
});

test('a course whose detail call failed is kept, with holes defaulted and flagged', () => {
  // Dropping it loses a real course over one failed request.
  const c = toCourse(LISTING, null, TEES, 'x')!;
  expect(c.holes).toBe(18);
});

test('a malformed phone number is not carried into the record', () => {
  expect(Object.keys(toCourse(LISTING, DETAIL, TEES, 'x')!)).not.toContain('phone');
});

test('an existing course keeps its id', () => {
  const c = toCourse({ ...LISTING, id: BRAINTREE_UUID }, DETAIL, TEES, LEGACY_IDS[BRAINTREE_UUID])!;
  expect(c.id).toBe('braintree-municipal-golf-course');
});
```

- [ ] **Step 2: Run tests to verify they fail**

- [ ] **Step 3: Implement the pure mapping functions**

- [ ] **Step 4: Implement the runner: resumable, atomic**

Review focus 2. Per-course responses are cached to a git-ignored `.ingest-cache/` keyed by uuid, so a re-run after a failure re-fetches only what is missing. The directory is written to a temp file and renamed, so an interrupted run never leaves `data/ma-courses.json` truncated. Requests are spaced; a 429 backs off rather than hammering.

- [ ] **Step 5: Run the ingest for real, and sanity-check it**

```bash
npm run ingest
npx vitest run lib/courses
```

`lib/courses/directory.test.ts` already audits par, slope, rating and yardage for sane bounds. Against 276 community-derived records it may now fail — **that is the test doing its job.** Null the offending values and record which courses and which fields in the commit message.

- [ ] **Step 6: Attribute the source, as its licence requires**

ODbL-1.0 permits this use and requires credit. The API returns the exact
string to show. Put it in the course page's existing `.sample` attribution
slot — which already carries the Google Places line — and once at the foot
of the results list. A test asserts it renders on both screens, since a
licence term that only holds when someone remembers is not a licence term.

```ts
test('the course data licence is credited on screen', () => {
  renderResults(FIVE_ROWS);
  expect(screen.getByText(/OpenStreetMap contributors/i)).toBeInTheDocument();
});
```

- [ ] **Step 7: Commit** — the script and the regenerated directory in one commit.

---

## Task 4: One request for many courses

**Files:**
- Modify: `lib/weather/open-meteo.ts`
- Test: `lib/weather/open-meteo.test.ts` (extend)

**Interfaces:**
- Produces:
  ```ts
  /** Results are returned in the order the points were given, one per point. */
  function fetchDayForecasts(
    points: readonly LatLon[],
    date: string,
    today?: Date,
  ): Promise<ForecastResult[]>;

  /** Open-Meteo takes many coordinates per request, but the URL has a
   *  practical ceiling. Requests are chunked at this size. */
  const MAX_POINTS_PER_REQUEST = 150;
  ```

`fetchDayForecast` (singular) stays, unchanged, for the course page's single-course use.

- [ ] **Step 1: Write the failing tests**

```ts
test('many points come back in one request', async () => {
  const spy = stubFetch(multiLocationBody(3));
  const results = await fetchDayForecasts([A, B, C], DATE);
  expect(spy).toHaveBeenCalledTimes(1);
  expect(results).toHaveLength(3);
});

test('each result belongs to the point that asked for it', async () => {
  // The response is positional. Getting this wrong puts every course's
  // weather on a different course, silently and plausibly.
  stubFetch(multiLocationBody(3, [60, 70, 80]));
  const results = await fetchDayForecasts([A, B, C], DATE);
  expect(results.map((r) => r.status === 'ok' && r.forecast.highF)).toEqual([60, 70, 80]);
});

// Review focus 3.
test('a response with fewer entries than points asked for fails the lot rather than mis-pairing', async () => {
  stubFetch(multiLocationBody(2));
  const results = await fetchDayForecasts([A, B, C], DATE);
  expect(results).toHaveLength(3);
  expect(results.every((r) => r.status === 'unavailable')).toBe(true);
});

// Review focus 5.
test('more points than fit one request are split across several', async () => {
  const spy = stubFetchPerChunk();
  const results = await fetchDayForecasts(manyPoints(400), DATE);
  expect(spy.mock.calls.length).toBe(3);
  expect(results).toHaveLength(400);
});

test('one failed chunk does not lose the others', async () => {
  stubFetchChunks(['ok', 'fail', 'ok']);
  const results = await fetchDayForecasts(manyPoints(400), DATE);
  expect(results.filter((r) => r.status === 'ok').length).toBeGreaterThan(0);
  expect(results.filter((r) => r.status === 'unavailable').length).toBeGreaterThan(0);
});

test('a single point still works, and still returns an array', async () => {
  stubFetch(multiLocationBody(1));
  expect(await fetchDayForecasts([A], DATE)).toHaveLength(1);
});

test('beyond the horizon costs no request at all', async () => {
  const spy = stubFetch(multiLocationBody(3));
  const results = await fetchDayForecasts([A, B, C], FAR_DATE);
  expect(spy).not.toHaveBeenCalled();
  expect(results.every((r) => r.status === 'beyond-horizon')).toBe(true);
});

test('no points is no request', async () => {
  const spy = stubFetch(multiLocationBody(0));
  expect(await fetchDayForecasts([], DATE)).toEqual([]);
  expect(spy).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Run tests to verify they fail**

- [ ] **Step 3: Implement `fetchDayForecasts`**

Comma-joined `latitude` and `longitude`. The multi-location response is a JSON **array**; the single-location one is an object — the parser must handle being given either, since a one-point request may return either shape. Reuse `parseDayForecast` per entry. A chunk whose entry count does not match its point count marks that whole chunk `unavailable`: a positional mis-pairing is worse than no data, because it is plausible.

- [ ] **Step 4: Run tests to verify they pass**

- [ ] **Step 5: Commit**

---

## Task 5: Place ids for the photo and the rating

**Files:**
- Modify: `scripts/ingest-courses.ts`
- Create: `lib/places/find.ts`
- Test: `lib/places/find.test.ts`

**Interfaces:**
- Produces:
  ```ts
  /** Google Places Text Search, narrowed to a point. Returns null rather
   *  than a doubtful match: a wrong place id means a wrong photo on a
   *  course page, which is worse than the empty slot there today. */
  function findPlaceId(name: string, at: LatLon): Promise<string | null>;
  ```

Needs `GOOGLE_PLACES_API_KEY`. The ingest skips this step entirely when the key is absent, leaving `placeId: null` — exactly today's state — so the directory can be rebuilt without one.

- [ ] **Step 1: Write the failing tests**

```ts
test('a confident match returns its place id', async () => {
  stubPlaces([{ id: 'ChIJxyz', displayName: { text: 'George Wright Golf Course' }, location: NEAR }]);
  expect(await findPlaceId('George Wright Golf Course', BOSTON)).toBe('ChIJxyz');
});

// Review focus 4.
test('a match far from the course is rejected', async () => {
  stubPlaces([{ id: 'ChIJwrong', displayName: { text: 'George Wright Golf Course' }, location: FLORIDA }]);
  expect(await findPlaceId('George Wright Golf Course', BOSTON)).toBeNull();
});

test('a match whose name is unrelated is rejected', async () => {
  stubPlaces([{ id: 'ChIJwrong', displayName: { text: 'Boston Dry Cleaners' }, location: NEAR }]);
  expect(await findPlaceId('George Wright Golf Course', BOSTON)).toBeNull();
});

test('no results is null, not an error', async () => {
  stubPlaces([]);
  expect(await findPlaceId('Nowhere Golf Club', BOSTON)).toBeNull();
});

test('a provider failure is null rather than a throw', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
  expect(await findPlaceId('George Wright Golf Course', BOSTON)).toBeNull();
});

test('no api key means no request and no place id', async () => {
  const spy = stubPlaces([]);
  withoutKey(() => expect(findPlaceId('x', BOSTON)).resolves.toBeNull());
  expect(spy).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Run tests to verify they fail**

- [ ] **Step 3: Implement `findPlaceId`**

Text Search with a location bias around the course. Accept a result only when it is within a few kilometres **and** its name shares meaningful words with the course name. Reject otherwise.

- [ ] **Step 4: Wire it into the ingest, cached like the other per-course calls**

- [ ] **Step 5: Run the ingest with the key and report the match rate**

Record in the commit message how many of 276 matched. A low rate is a finding, not a failure to hide.

- [ ] **Step 6: Commit**

---

## Task 6: Hidden courses, and snapshots that do not grow forever

**Files:**
- Modify: `lib/db/schema.ts`, `lib/db/snapshots.ts`, `lib/db/connect.ts`
- Create: `lib/courses/hidden.ts`
- Modify: `app/api/search/search.ts`
- Test: `lib/courses/hidden.test.ts`, `lib/db/snapshots.test.ts` (extend)

**Interfaces:**
- Produces:
  ```ts
  function hideCourse(courseId: string): void;
  function unhideCourse(courseId: string): void;
  function hiddenCourseIds(): ReadonlySet<string>;
  ```

- [ ] **Step 1: Write the failing tests**

```ts
test('a hidden course stays hidden across a reload', () => {
  hideCourse('george-wright-golf-course');
  expect(hiddenCourseIds().has('george-wright-golf-course')).toBe(true);
});

test('hiding twice is not an error', () => {
  hideCourse('x'); expect(() => hideCourse('x')).not.toThrow();
});

test('un-hiding brings it back', () => {
  hideCourse('x'); unhideCourse('x');
  expect(hiddenCourseIds().has('x')).toBe(false);
});

test('a hidden course is left out of a search', async () => {
  hideCourse('george-wright-golf-course');
  const data = await search(PREFS, 'distance');
  expect(data.rows.find((r) => r.course.id === 'george-wright-golf-course')).toBeUndefined();
});

test('a hidden course costs no forecast', async () => {
  hideCourse('george-wright-golf-course');
  const spy = stubWeather();
  await search(PREFS, 'distance');
  expect(pointsAskedFor(spy)).not.toContainEqual(GW_POINT);
});

test('a hidden course that still has a booked round keeps it', () => {
  // Hiding is a search preference, not a delete.
  const r = createRound({ ...EVENT, courseId: 'george-wright-golf-course' });
  hideCourse('george-wright-golf-course');
  expect(allRounds().map((x) => x.id)).toContain(r.id);
});
```

```ts
// snapshots
test('the same forecast recorded twice in a day is stored once', () => {
  recordSnapshot('a', '2027-05-15', PAYLOAD);
  recordSnapshot('a', '2027-05-15', PAYLOAD);
  expect(snapshotsFor('a', '2027-05-15')).toHaveLength(1);
});

test('a forecast recorded again the next day is a new row', () => {
  // The point of snapshots is watching a prediction change over days.
  recordSnapshotAt('a', '2027-05-15', PAYLOAD, '2027-05-10T09:00:00Z');
  recordSnapshotAt('a', '2027-05-15', PAYLOAD, '2027-05-11T09:00:00Z');
  expect(snapshotsFor('a', '2027-05-15')).toHaveLength(2);
});
```

- [ ] **Step 2: Run tests to verify they fail**

- [ ] **Step 3: Add `hidden_course` to the schema and implement the three functions**

Follow `lib/rounds/store.ts`'s handle convention; wire into `ensureDb`.

- [ ] **Step 4: Dedupe snapshot writes per course, target date and calendar day**

- [ ] **Step 5: Skip hidden courses in `search()`, before the forecast call**

- [ ] **Step 6: Run the full suite**

- [ ] **Step 7: Commit**

---

## Task 7: The search uses one request

**Files:**
- Modify: `app/api/search/search.ts`
- Test: `app/api/search/route.test.ts` (extend)

**Interfaces:**
- Consumes: `fetchDayForecasts` (Task 4), `hiddenCourseIds` (Task 6).

- [ ] **Step 1: Write the failing tests**

```ts
test('a search over many courses makes one weather request', async () => {
  const spy = stubWeather();
  await search({ ...PREFS, radiusMiles: 50 }, 'distance');
  expect(spy).toHaveBeenCalledTimes(1);
});

test('each course gets its own forecast, not its neighbour\'s', async () => {
  stubWeatherPerPoint({ [A_POINT]: 60, [B_POINT]: 80 });
  const data = await search(PREFS, 'distance');
  expect(highFor(data, 'a')).toBe(60);
  expect(highFor(data, 'b')).toBe(80);
});

test('a course whose forecast failed is still listed, marked', async () => {
  stubWeatherWithOneFailure('b');
  const data = await search(PREFS, 'distance');
  expect(data.rows.find((r) => r.course.id === 'b')!.status).toBe('unavailable');
  expect(data.rows).toHaveLength(2);
});

test('a search matching no courses asks for no weather', async () => {
  const spy = stubWeather();
  await search({ ...PREFS, radiusMiles: 1 }, 'distance');
  expect(spy).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Run tests to verify they fail**

- [ ] **Step 3: Replace the per-course loop with one batched call**

The sunset heuristic keeps its own small set of requests; it samples points west of the search origin, not per course.

- [ ] **Step 4: Run the full suite and the production build**

Run: `npx vitest run && npx next build`

- [ ] **Step 5: Commit**

---

## Done when

- `npx vitest run` passes and `npx next build` succeeds.
- `data/ma-courses.json` holds 276 courses; every one has coordinates; none has a `platform`.
- `npm run ingest` run twice in a row does almost no network work the second time, and killing it midway leaves the committed directory intact.
- `npm run dev`, search 50 miles from Concord: far more courses than before, returned in about a second, and the dev server log shows **one** Open-Meteo request.
- Every course that already had a booked round still shows it on the home screen — ids did not move.
- Turning off the network leaves the results list standing with courses marked.

## Deliberately left for plan B and C

The screens do not change shape here. Filters still mark rather than hide, wind is still ignored, the course page still shows its generated grid. Those are plan B and plan C, and this plan is finished when the data and the fetching are right.
