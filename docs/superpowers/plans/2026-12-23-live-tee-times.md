# Live Tee Times Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show the tee times a course actually has open, for every course whose booking platform this app can read, and leave every other course exactly as it is today.

**Architecture:** One `Adapter` per booking platform behind a single interface, chosen by a registry keyed off the course's platform. The search calls at most one adapter per course, through a cache, and never lets an adapter's failure take down a search. The existing tee-time grid stops *generating* times and starts *decorating* them, so real slots and the computed fallback render through the same code.

**Tech Stack:** TypeScript, Next.js App Router, Vitest. No new runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-12-21-weather-aware-tee-time-finder-design.md`

## What the spike found, and what it changes

Before writing this plan I probed the real platforms. Three findings change what the spec assumed, and the plan is written against these rather than against the spec's guesses.

**1. Availability reads anonymously. No login, no keychain, no credential broker.**

The spec says "What works in practice is adapters … authenticated with the user's own login," and calls the personal-tool decision load-bearing because of it. For TeeItUp (GolfNow's white-label) that is simply not required. This call returns a 200 and the day's tee sheet with no authentication of any kind:

```
GET https://phx-api-be-east-1b.kenna.io/v2/tee-times?date=YYYY-MM-DD
x-be-alias: <course-slug>
```

Verified against `braintree-municipal-golf-course`: 200, with a body shaped `[{ courseId, dayInfo: { dawn, sunrise, sunset, dusk }, teetimes: [...] }]`. Passing `facilityIds` *narrows to nothing* and returns `[]` — the parameter must be omitted, which is the kind of detail only a probe finds.

This removes an entire subsystem the spec anticipated: no OS keychain, no credential prompts, no per-course account registration, and none of the ToS exposure that comes from automating a logged-in session. **No task in this plan stores or sends a credential.**

**2. The booking *page* is bot-protected; the API behind it is not.**

`https://<course>.book.teeitup.com/` returns 403 to a plain client even with a browser user-agent. The API it calls does not. This matters for Task 4: facility and alias discovery cannot be done by scraping the booking page from a script, so the directory's per-course reference is recorded by hand, once, not discovered at runtime.

**3. The platform landscape is a long tail, not the spec's four names.**

The spec names foreUP, Chronogolf/Lightspeed, Teesnap and GolfNow. Six courses sampled from our own directory use *four* platforms, only one of which is on that list:

| Course | Platform |
|---|---|
| Braintree Municipal | TeeItUp (GolfNow white-label) |
| Crumpin-Fox | TeeItUp (`vip.teeitup.com`) |
| Fresh Pond | WebTrac — a municipal parks-and-rec system, not a golf platform |
| Cranberry Valley | Chelsea Reservations |
| Gannon, Captains, Juniper Hill | behind an interstitial; unresolved |

Also: **`Course.bookingUrl` is the course's homepage, not a tee sheet.** Nothing in the directory today points at a bookable page, so there is no existing field to derive a platform reference from.

The consequence for scope: a plan that tried to cover every platform would be four or five adapters deep before anything shipped, against platforms whose shapes are unknown. This plan builds the interface and **one** adapter — TeeItUp, the only one with a verified anonymous contract — and makes every other course degrade to exactly today's behaviour. Further adapters are later plans, which is the spec's own rule: *"If one needs constant repair, that platform is dropped rather than fought."*

**Known limitation, stated up front:** it is late December. Every tee sheet probed returns `teetimes: []`, which is correct for the season but means the adapter's *populated* path cannot be verified against live data until courses reopen. Task 2 therefore builds against a recorded fixture of the documented shape and Task 2's "Done when" verifies the shape, not live content. The first spring search is the real test, and the plan says so rather than pretending otherwise.

## Scope

This is **plan 2 of 4**.

| Plan | Covers | Status |
|---|---|---|
| 1 — Core search and weather | Directory, weather, daylight, fit windows, sunset heuristic, the four screens | merged |
| **2 — this plan** | Adapter interface, the TeeItUp adapter, live availability on the course and results screens | — |
| 3 — Rounds and watcher | Home screen, booked rounds, the watcher, calendar export | merged |
| 4 — Sunset training | Photo-scored labels, reanalysis features, model training | not started |

**Explicitly not in this plan:** booking a tee time (booking stays off-site — the spec is firm that the app is told about a round rather than making one), credential storage of any kind, a headless browser, and adapters for WebTrac, Chelsea, foreUP, Chronogolf or Teesnap.

## Global Constraints

- **Node 22+**, TypeScript strict mode. Local only. **No credentials anywhere in this plan** — if a task appears to need a login, stop; the platform is out of scope.
- **Adapters never throw.** Every failure mode resolves to a result object, matching `lib/weather/open-meteo.ts` and `lib/places/client.ts`. A rejected promise in a search that touches a dozen courses takes down the whole page.
- **An adapter failure never fails a search.** Partial results with the affected courses marked — the spec's assumed behaviour, now explicit.
- **Party size and conditions mark slots, they never hide them.** Where a platform does not report capacity, the app says so rather than guessing.
- **Every outbound request carries a timeout and goes through the cache.** No un-throttled loop over 28 courses.
- **Forecast data beyond 7 days is never rendered as a forecast**, unchanged. Availability has its own, shorter horizon set by each course's tee sheet.
- **No new CSS classes.** `app/globals.css` already carries `.slot`, `.slotgrid`, `.slot.dim`, `.slot .pick`, `.nosheet`, `.tag`, `.tag.ok`, `.tag.none`.
- **Copy describes the data, never judges the golfer.** "No times open" is a fact; "nothing good today" is a verdict.

## Review Focus

Five conditions the spec implies that no task's happy path exercises, most likely first. Each has a test pinned to the task that owns the code.

1. **The platform answers, but the sheet for that day is empty** — not yet open for booking, or the course is closed for the season. This is the *common* case today and must read as "no times open", never as "couldn't reach them". Pinned to Tasks 2 and 7.
2. **The platform answers with a shape the adapter does not recognise** — a field renamed, an array that is now an object. Must degrade to `unavailable`, never crash the page or render `undefined` as a tee time. Pinned to Task 2.
3. **One course's adapter hangs or fails while others succeed** — the search must return the rest, with that course marked, and must not wait on a dead socket. Pinned to Tasks 3 and 6.
4. **A course whose platform has no adapter sits in the same result list as courses that do** — today that is 26 of 28, so the mixed list is the normal view, not an edge case. Pinned to Tasks 1 and 7.
5. **The platform reports a tee time that cannot finish in daylight, or that fails the search's conditions** — it must still be listed and marked, never dropped, because the golfer may want a nine instead. Pinned to Task 5.

---

## File Structure

```
lib/availability/types.ts        OpenTeeTime, AvailabilityResult, Adapter
lib/availability/registry.ts     adapterFor(platform), the no-adapter case
lib/availability/teeitup.ts      The one verified adapter
lib/availability/cache.ts        TTL cache + per-host throttle + timeout
lib/courses/types.ts             MODIFY: teeSheetRef, widened Platform
data/ma-courses.json             MODIFY: platform + teeSheetRef per course
components/course/teeTimes.ts    MODIFY: decorate supplied slots
app/api/search/search.ts         MODIFY: availability per course
app/course/[id]/page.tsx         MODIFY: fetch availability
components/course/CourseView.tsx MODIFY: render real slots
components/results/CourseCard.tsx MODIFY: honest availability tag
```

---

## Task 1: The adapter interface and registry

**Files:**
- Create: `lib/availability/types.ts`, `lib/availability/registry.ts`
- Test: `lib/availability/registry.test.ts`

**Interfaces:**
- Consumes: `Course`, `Platform` from `lib/courses/types.ts`.
- Produces:
  ```ts
  /** One bookable time as a platform reports it. Named to avoid colliding
   *  with `TeeSlot` in components/course/teeTimes.ts, which is the decorated
   *  row this eventually becomes — raw availability in, rendered row out. */
  type OpenTeeTime = {
    /** HH:MM, 24h local. Same format as RoundEvent.teeTime, and sorts lexicographically. */
    teeTime: string;
    /** What the platform says the booking is for. Null when it does not say. */
    holes: 9 | 18 | null;
    /** Spaces left in the group. Null when the platform does not report capacity —
     *  the spec requires saying so rather than guessing. */
    playersAvailable: number | null;
    /** Null when not quoted. Never rendered as "free". */
    priceUsd: number | null;
  };

  type AvailabilityResult =
    | { status: 'ok'; slots: OpenTeeTime[] }
    | { status: 'no-adapter' }
    | { status: 'unavailable'; reason: string };

  type Adapter = {
    platform: Platform;
    fetchAvailability(course: Course, date: string): Promise<AvailabilityResult>;
  };

  function adapterFor(platform: Platform): Adapter | null;
  function fetchAvailability(course: Course, date: string): Promise<AvailabilityResult>;
  ```

`no-adapter` is a distinct status from `unavailable` because they say different things to a golfer: one means this app cannot read this course's sheet at all, the other means it could not reach it this time. Today 26 of 28 courses are the former.

- [ ] **Step 1: Write the failing tests**

```ts
test('a course on a platform with no adapter reports no-adapter, not a failure', async () => {
  expect(await fetchAvailability({ ...COURSE, platform: 'none' }, DATE)).toEqual({ status: 'no-adapter' });
});

test('a course on an unimplemented platform also reports no-adapter', async () => {
  expect(await fetchAvailability({ ...COURSE, platform: 'teesnap' }, DATE)).toEqual({ status: 'no-adapter' });
});

test('a course with a platform but no reference reports no-adapter rather than guessing one', async () => {
  expect(await fetchAvailability({ ...COURSE, platform: 'teeitup', teeSheetRef: null }, DATE))
    .toEqual({ status: 'no-adapter' });
});

test('a registered adapter is handed the course and the date', async () => {
  const seen: unknown[] = [];
  registerAdapter({ platform: 'teeitup', fetchAvailability: async (c, d) => { seen.push([c.id, d]); return OK; } });
  await fetchAvailability({ ...COURSE, platform: 'teeitup', teeSheetRef: 'x' }, DATE);
  expect(seen).toEqual([[COURSE.id, DATE]]);
});

test('an adapter that throws anyway is contained, not propagated', async () => {
  // The contract says adapters never throw; the registry is the backstop
  // if one ever does, because a rejected promise here takes down a search
  // across a dozen courses.
  registerAdapter({ platform: 'teeitup', fetchAvailability: async () => { throw new Error('boom'); } });
  const result = await fetchAvailability({ ...COURSE, platform: 'teeitup', teeSheetRef: 'x' }, DATE);
  expect(result).toMatchObject({ status: 'unavailable' });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run lib/availability/registry.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Define the types in `lib/availability/types.ts`**

- [ ] **Step 4: Implement `adapterFor`, `registerAdapter` and `fetchAvailability` in `lib/availability/registry.ts`**

A module-level `Map<Platform, Adapter>`. `registerAdapter` exists so a test can substitute one without reaching into the real adapter's network code; the real registration happens at module load in Task 2.

- [ ] **Step 5: Run tests to verify they pass**

- [ ] **Step 6: Commit**

---

## Task 2: The TeeItUp adapter

**Files:**
- Create: `lib/availability/teeitup.ts`
- Test: `lib/availability/teeitup.test.ts`

**Interfaces:**
- Consumes: `Adapter`, `OpenTeeTime`, `AvailabilityResult` (Task 1).
- Produces: a registered `Adapter` for `platform: 'teeitup'`.

**The verified contract**, from the spike — use these exact values:

```
GET https://phx-api-be-east-1b.kenna.io/v2/tee-times?date=YYYY-MM-DD
Header: x-be-alias: <course.teeSheetRef>
```

Do **not** send `facilityIds`; it narrows the result to nothing. No authentication header of any kind. Response body:

```json
[{ "courseId": 1, "dayInfo": { "dawn": "...", "sunrise": "...", "sunset": "...", "dusk": "..." },
   "teetimes": [ { "teetime": "2027-05-15T12:40:00.000Z", "players": [1,2,3,4],
                   "rates": [{ "golfRate": 4200, "holes": 18 }] } ] }]
```

`dayInfo` is ignored — this app computes its own sun times from the course's coordinates and does not need a second opinion. Timestamps are UTC and must be converted to local `HH:MM`. Rates are in cents.

- [ ] **Step 1: Write the failing tests**

```ts
test('reads the day\'s open tee times', async () => {
  stubFetch(FIXTURE_WITH_SLOTS);
  const result = await teeitup.fetchAvailability(BRAINTREE, '2027-05-15');
  expect(result).toMatchObject({ status: 'ok' });
  if (result.status !== 'ok') return;
  expect(result.slots[0]).toEqual({ teeTime: '08:40', holes: 18, playersAvailable: 4, priceUsd: 42 });
});

test('sends the course reference as the alias, and no facilityIds', async () => {
  const spy = stubFetch(EMPTY_SHEET);
  await teeitup.fetchAvailability(BRAINTREE, '2027-05-15');
  const [url, init] = spy.mock.calls[0];
  expect(new URL(url).searchParams.get('facilityIds')).toBeNull();
  expect(new URL(url).searchParams.get('date')).toBe('2027-05-15');
  expect((init.headers as Record<string, string>)['x-be-alias']).toBe(BRAINTREE.teeSheetRef);
});

test('sends no authorization of any kind', async () => {
  const spy = stubFetch(EMPTY_SHEET);
  await teeitup.fetchAvailability(BRAINTREE, '2027-05-15');
  const headers = spy.mock.calls[0][1].headers as Record<string, string>;
  expect(Object.keys(headers).map((k) => k.toLowerCase())).not.toContain('authorization');
  expect(Object.keys(headers).map((k) => k.toLowerCase())).not.toContain('cookie');
});

// Review focus 1 — this is the common case today, not an edge case.
test('a day with nothing open is ok with no slots, not a failure', async () => {
  stubFetch(EMPTY_SHEET); // the real December response: [{ dayInfo, teetimes: [] }]
  expect(await teeitup.fetchAvailability(BRAINTREE, '2026-12-27')).toEqual({ status: 'ok', slots: [] });
});

test('a sheet with no courses at all is ok with no slots', async () => {
  stubFetch([]);
  expect(await teeitup.fetchAvailability(BRAINTREE, '2026-12-27')).toEqual({ status: 'ok', slots: [] });
});

test('slots come back in time order', async () => {
  stubFetch(FIXTURE_OUT_OF_ORDER);
  const result = await teeitup.fetchAvailability(BRAINTREE, '2027-05-15');
  if (result.status !== 'ok') return;
  expect(result.slots.map((s) => s.teeTime)).toEqual([...result.slots.map((s) => s.teeTime)].sort());
});

test('a slot with no quoted rate reports no price rather than zero', async () => {
  stubFetch(FIXTURE_NO_RATES);
  const result = await teeitup.fetchAvailability(BRAINTREE, '2027-05-15');
  if (result.status !== 'ok') return;
  expect(result.slots[0]).toMatchObject({ priceUsd: null, holes: null });
});

test('a slot that does not say how many spaces are left says so', async () => {
  stubFetch(FIXTURE_NO_PLAYERS);
  const result = await teeitup.fetchAvailability(BRAINTREE, '2027-05-15');
  if (result.status !== 'ok') return;
  expect(result.slots[0].playersAvailable).toBeNull();
});

// Review focus 2.
test('a response shaped differently than expected is unavailable, not a crash', async () => {
  stubFetch({ teetimes: 'surprise' });
  expect(await teeitup.fetchAvailability(BRAINTREE, '2027-05-15')).toMatchObject({ status: 'unavailable' });
});

test('an entry missing its timestamp is skipped rather than rendered as a blank time', async () => {
  stubFetch(FIXTURE_ONE_BROKEN_ENTRY); // one good slot, one with no teetime field
  const result = await teeitup.fetchAvailability(BRAINTREE, '2027-05-15');
  if (result.status !== 'ok') return;
  expect(result.slots).toHaveLength(1);
});

test('a non-200 reports unavailable rather than throwing', async () => {
  stubFetchStatus(403);
  expect(await teeitup.fetchAvailability(BRAINTREE, '2027-05-15')).toMatchObject({ status: 'unavailable' });
});

test('a network rejection reports unavailable rather than throwing', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));
  expect(await teeitup.fetchAvailability(BRAINTREE, '2027-05-15')).toMatchObject({ status: 'unavailable' });
});

test('a body that is not JSON reports unavailable rather than throwing', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => { throw new Error('bad'); } }));
  expect(await teeitup.fetchAvailability(BRAINTREE, '2027-05-15')).toMatchObject({ status: 'unavailable' });
});
```

- [ ] **Step 2: Run tests to verify they fail**

- [ ] **Step 3: Implement the adapter in `lib/availability/teeitup.ts`**

Parse defensively: every field optional until proven present, one `try` around the whole mapping. Convert `teetime` from its UTC instant to local `HH:MM`. Divide `golfRate` by 100 for dollars. `players` is an array of selectable group sizes, so `playersAvailable` is its maximum; an absent or empty array is `null`, not `0`. Register with the registry at module load.

- [ ] **Step 4: Run tests to verify they pass**

- [ ] **Step 5: Record a live response for the record**

Run against the real API and save the body to `lib/availability/__fixtures__/teeitup-live.json`:

```bash
curl -s -H 'x-be-alias: braintree-municipal-golf-course' \
  "https://phx-api-be-east-1b.kenna.io/v2/tee-times?date=$(date -v+4d +%F)" \
  > lib/availability/__fixtures__/teeitup-live.json
```

Add a test asserting the adapter parses that recorded body without reporting `unavailable`. Out of season this proves shape, not content — which is the honest claim and the reason the file is committed.

- [ ] **Step 6: Commit**

---

## Task 3: Caching, throttling and timeouts

**Files:**
- Create: `lib/availability/cache.ts`
- Modify: `lib/availability/teeitup.ts`
- Test: `lib/availability/cache.test.ts`

**Interfaces:**
- Produces:
  ```ts
  const AVAILABILITY_TTL_MS = 120_000;
  const REQUEST_TIMEOUT_MS = 6_000;
  const MIN_REQUEST_SPACING_MS = 150;

  function cachedJson(url: string, headers: Record<string, string>): Promise<
    { status: 'ok'; body: unknown } | { status: 'unavailable'; reason: string }
  >;
  function clearAvailabilityCache(): void;   // tests only
  ```

Two minutes is long enough that chip-tweaking on the results screen does not re-hit a platform a dozen times, and short enough that a slot taken five minutes ago is not still offered. The spacing is a courtesy to a service nobody asked to be polled.

- [ ] **Step 1: Write the failing tests**

```ts
test('a repeated request inside the window is served from cache', async () => {
  const spy = stubFetch(BODY);
  await cachedJson(URL_A, H); await cachedJson(URL_A, H);
  expect(spy).toHaveBeenCalledTimes(1);
});

test('a different course is a different request', async () => {
  const spy = stubFetch(BODY);
  await cachedJson(URL_A, { 'x-be-alias': 'a' });
  await cachedJson(URL_A, { 'x-be-alias': 'b' });
  expect(spy).toHaveBeenCalledTimes(2);  // the alias is part of the key, not just the url
});

test('the cache expires', async () => {
  vi.useFakeTimers();
  const spy = stubFetch(BODY);
  await cachedJson(URL_A, H);
  vi.advanceTimersByTime(AVAILABILITY_TTL_MS + 1);
  await cachedJson(URL_A, H);
  expect(spy).toHaveBeenCalledTimes(2);
});

test('a failure is not cached, so the next look can succeed', async () => {
  const spy = stubFetchStatus(500);
  await cachedJson(URL_A, H); await cachedJson(URL_A, H);
  expect(spy).toHaveBeenCalledTimes(2);
});

// Review focus 3.
test('a request that never answers gives up rather than hanging the search', async () => {
  vi.stubGlobal('fetch', vi.fn((_u, init) => new Promise((_res, rej) => {
    (init.signal as AbortSignal).addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
  })));
  vi.useFakeTimers();
  const pending = cachedJson(URL_A, H);
  vi.advanceTimersByTime(REQUEST_TIMEOUT_MS + 1);
  await expect(pending).resolves.toMatchObject({ status: 'unavailable' });
});

test('every request carries an abort signal', async () => {
  const spy = stubFetch(BODY);
  await cachedJson(URL_A, H);
  expect(spy.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
});
```

- [ ] **Step 2: Run tests to verify they fail**

- [ ] **Step 3: Implement `cachedJson` in `lib/availability/cache.ts`**

Key on the URL plus the sorted headers. `AbortSignal.timeout(REQUEST_TIMEOUT_MS)` for the deadline. Successes cached, failures not. In-process `Map` only — a restart losing the cache costs one round of requests, and a second store is not worth its own failure mode.

- [ ] **Step 4: Route the adapter's request through `cachedJson`**

- [ ] **Step 5: Run tests to verify they pass**

- [ ] **Step 6: Commit**

---

## Task 4: The directory learns which sheet each course uses

**Files:**
- Modify: `lib/courses/types.ts`, `data/ma-courses.json`
- Test: `lib/courses/directory.test.ts` (extend)

**Interfaces:**
- Produces: `Platform` widened to `'teeitup' | 'foreup' | 'chronogolf' | 'teesnap' | 'webtrac' | 'chelsea' | 'unknown' | 'none'`, and a new `Course` field:
  ```ts
  /** The id this course is known by on its booking platform — the
   *  `x-be-alias` for TeeItUp. Null when unknown or when the platform
   *  has no adapter; the registry treats null as no-adapter rather than
   *  guessing a slug from the course name. */
  teeSheetRef: string | null;
  ```

`'unknown'` is a real value, not a placeholder: a course whose booking link disappears behind an interstitial is genuinely unresolved, and recording that is more honest than calling it `'none'` (which means "has no online sheet"). `'golfnow'` is dropped in favour of `'teeitup'`, which is what the deployments actually are.

**The data pass is research, not invention.** For each course: open its site, follow its booking link, record the platform and — for TeeItUp — the subdomain slug, which is the alias. **Never guess an alias from the course name**; an unverified alias returns an empty sheet that is indistinguishable from a closed course, which is the worst possible failure here. Record `'unknown'` and move on. Two are already verified: `braintree-municipal-golf-course` (confirmed 200 in the spike) and Crumpin-Fox (`vip.teeitup.com/crumpinfox` — the alias form needs checking, since `crumpinfox` returned 404).

- [ ] **Step 1: Write the failing tests**

```ts
test('every course declares a platform', () => {
  expect(allCourses().every((c) => c.platform !== undefined)).toBe(true);
});

test('a course with a tee-sheet reference is on a platform that can use one', () => {
  for (const c of allCourses()) {
    if (c.teeSheetRef !== null) expect(c.platform).not.toBe('none');
  }
});

test('no course claims a platform this app can read without a reference to use', () => {
  // A readable platform with a null ref is a half-finished data entry:
  // it would look supported and always come back empty.
  for (const c of allCourses()) {
    if (c.platform === 'teeitup') expect(c.teeSheetRef).not.toBeNull();
  }
});

test('Braintree carries the alias the spike verified', () => {
  expect(courseById('braintree-municipal-golf-course')).toMatchObject({
    platform: 'teeitup',
    teeSheetRef: 'braintree-municipal-golf-course',
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

- [ ] **Step 3: Widen `Platform` and add `teeSheetRef` to `Course`**

- [ ] **Step 4: Do the per-course research and fill `data/ma-courses.json`**

Verify each TeeItUp alias with the spike's own curl before recording it — a 200 (even with an empty `teetimes`) confirms the alias; a 404 with `"Booking Engine Settings not found"` means it is wrong.

- [ ] **Step 5: Run tests to verify they pass, then the full suite**

Run: `npx vitest run`
Expected: PASS — `platform` already existed, so nothing downstream should move.

- [ ] **Step 6: Commit**

---

## Task 5: The tee-time grid decorates supplied slots

**Files:**
- Modify: `components/course/teeTimes.ts`
- Test: `components/course/teeTimes.test.ts` (extend)

**Interfaces:**
- Consumes: `OpenTeeTime` (Task 1).
- Produces: `buildTeeTimes` gains an optional source of real times. Its existing signature and every current caller keep working; when `slots` is supplied it decorates those instead of generating a schedule.
  ```ts
  buildTeeTimes(date, civilTwilightEnd, roundHoles, options: {
    now?: Date;
    forecastHours?: HourlyConditions[];
    minQuality?: Quality;
    minTempF?: number;
    /** Real availability. When present, these times replace the generated
     *  grid; holes-before-dark, dimming and best-light are computed over
     *  them exactly as before. */
    slots?: OpenTeeTime[];
  })
  ```

`TeeSlot` in that file — the decorated row, with `time: Date`, `holes`, `bestLight`, `tempF`, `dim` — also gains one field, so capacity survives the journey to the screen:

```ts
/** Spaces the platform said were left, or null when it did not say or
 *  when this row came from the generated grid rather than a real sheet. */
playersAvailable: number | null;
```

The rest of the decoration — holes before dark, the temperature at that hour, dimming against the search's floors, the best-light marker — is already written and already tested. This task changes *where the times come from*, not what is computed about them.

- [ ] **Step 1: Write the failing tests**

```ts
test('supplied slots replace the generated grid', () => {
  const rows = buildTeeTimes(DATE, DUSK, 18, { slots: [slot('07:10'), slot('13:40')] });
  expect(rows.map((r) => formatClockTime(r.time))).toEqual(['7:10am', '1:40pm']);
});

test('a supplied slot still reports how many holes finish in the light', () => {
  const rows = buildTeeTimes(DATE, DUSK, 18, { slots: [slot('07:10')] });
  expect(rows[0].holes).toBe(18);
});

// Review focus 5: marked, never dropped.
test('a slot too late to finish the round is listed, not hidden', () => {
  const rows = buildTeeTimes(DATE, DUSK, 18, { slots: [slot('07:10'), slot('18:30')] });
  expect(rows).toHaveLength(2);
  expect(rows[1].holes).toBeLessThan(18);
});

test('a slot that fails the search\'s temperature floor is dimmed, not hidden', () => {
  const rows = buildTeeTimes(DATE, DUSK, 18, {
    slots: [slot('06:00')], forecastHours: COLD_MORNING, minTempF: 55,
  });
  expect(rows).toHaveLength(1);
  expect(rows[0].dim).toBe(true);
});

test('the capacity a platform reported rides along', () => {
  const rows = buildTeeTimes(DATE, DUSK, 18, { slots: [{ ...slot('07:10'), playersAvailable: 2 }] });
  expect(rows[0].playersAvailable).toBe(2);
});

test('a platform that did not report capacity leaves it unknown rather than assuming four', () => {
  const rows = buildTeeTimes(DATE, DUSK, 18, { slots: [{ ...slot('07:10'), playersAvailable: null }] });
  expect(rows[0].playersAvailable).toBeNull();
});

test('an empty slot list is an empty grid, not a generated one', () => {
  expect(buildTeeTimes(DATE, DUSK, 18, { slots: [] })).toEqual([]);
});

test('no slots option at all still generates the grid, as before', () => {
  expect(buildTeeTimes(DATE, DUSK, 18, {}).length).toBeGreaterThan(0);
});
```

- [ ] **Step 2: Run tests to verify they fail**

- [ ] **Step 3: Thread `slots` through `buildTeeTimes`**

Note `slots: []` and `slots: undefined` must behave differently — an empty sheet is not the same as no sheet. That distinction is what the last two tests pin.

- [ ] **Step 4: Run the full suite**

Run: `npx vitest run`
Expected: PASS — every existing `buildTeeTimes` test unchanged.

- [ ] **Step 5: Commit**

---

## Task 6: The search fetches availability

**Files:**
- Modify: `app/api/search/search.ts`, `app/course/[id]/page.tsx`
- Test: `app/api/search/route.test.ts` (extend)

**Interfaces:**
- Consumes: `fetchAvailability` (Task 1).
- Produces: `ScoredCourse` gains `availability: { status: AvailabilityResult['status']; count: number | null }`, and the course page passes the slots it fetched into `CourseView`.

Availability is fetched **concurrently across courses** (`Promise.all`), because a dozen sequential 6-second timeouts is a minute of staring at a blank page.

- [ ] **Step 1: Write the failing tests**

```ts
// Review focus 3.
test('one course failing leaves the rest of the search intact', async () => {
  stubAdapter((course) => course.id === 'a' ? FAILS : OK_WITH(3));
  const data = await search(PREFS, 'distance');
  expect(data.rows).toHaveLength(2);
  expect(data.rows.find((r) => r.course.id === 'a')!.availability.status).toBe('unavailable');
  expect(data.rows.find((r) => r.course.id === 'b')!.availability.count).toBe(3);
});

// Review focus 4: today this is 26 of 28 courses.
test('a course with no adapter reports no-adapter and still appears', async () => {
  const data = await search(PREFS, 'distance');
  const row = data.rows.find((r) => r.course.platform === 'none')!;
  expect(row.availability).toEqual({ status: 'no-adapter', count: null });
});

test('an empty sheet is a count of zero, not a missing count', async () => {
  stubAdapter(() => ({ status: 'ok', slots: [] }));
  expect((await search(PREFS, 'distance')).rows[0].availability).toEqual({ status: 'ok', count: 0 });
});

test('courses are asked concurrently, not one after another', async () => {
  // Twelve courses behind a 6s timeout, asked in series, is a minute.
  let open = 0, peak = 0;
  stubAdapter(async () => { open++; peak = Math.max(peak, open); await tick(); open--; return OK_WITH(1); });
  await search(PREFS, 'distance');
  expect(peak).toBeGreaterThan(1);
});

test('availability is never fetched beyond what the search needs', async () => {
  // A search that matched no courses must not ask any platform anything.
  const spy = stubAdapter(() => OK_WITH(1));
  await search({ ...PREFS, radiusMiles: 1 }, 'distance');
  expect(spy).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Run tests to verify they fail**

- [ ] **Step 3: Fetch availability in `search()` and thread it onto each row**

- [ ] **Step 4: Pass the course page's own slots into `CourseView`**

- [ ] **Step 5: Run the full suite**

- [ ] **Step 6: Commit**

---

## Task 7: The screens tell the truth about availability

**Files:**
- Modify: `components/course/CourseView.tsx`, `components/results/CourseCard.tsx`
- Test: `app/course/page.test.tsx`, `app/results/page.test.tsx` (extend)

**Interfaces:**
- Consumes: Task 6's `availability`, Task 5's decorated rows.

**The four states, and the exact copy for each.** The results tag and the course page's grid must agree:

| State | Results tag | Course page |
|---|---|---|
| `ok`, slots > 0 | `12 open` | the real grid |
| `ok`, slots 0 | `None open` | "No times open on <Weekday>." |
| `no-adapter` | `No tee sheet` | today's `.nosheet` box, unchanged |
| `unavailable` | `Couldn't reach` | "Couldn't reach their tee sheet just now." plus the booking link |

`unavailable` must never read like `None open`: one is the app's failure and the other is the course's sheet, and a golfer who confuses them drives somewhere for nothing.

- [ ] **Step 1: Write the failing tests**

```ts
// results
test('a course with open times says how many', () => {
  renderResults(rowsWith({ status: 'ok', count: 12 }));
  expect(screen.getByText('12 open')).toBeInTheDocument();
});

// Review focus 1.
test('a course whose sheet is empty says none open, not no tee sheet', () => {
  renderResults(rowsWith({ status: 'ok', count: 0 }));
  expect(screen.getByText(/none open/i)).toBeInTheDocument();
  expect(screen.queryByText(/no tee sheet/i)).toBeNull();
});

test('a course this app cannot read still says no tee sheet', () => {
  renderResults(rowsWith({ status: 'no-adapter', count: null }));
  expect(screen.getByText(/no tee sheet/i)).toBeInTheDocument();
});

// Review focus 3, as a golfer sees it.
test('a course that could not be reached is not reported as empty', () => {
  renderResults(rowsWith({ status: 'unavailable', count: null }));
  expect(screen.getByText(/couldn't reach/i)).toBeInTheDocument();
  expect(screen.queryByText(/none open/i)).toBeNull();
});

// course page
test('real tee times replace the generated grid', () => {
  renderCourse(BRAINTREE, { slots: [slot('07:10'), slot('13:40')] });
  expect(screen.getAllByRole('button', { name: /[ap]m/ })).toHaveLength(2);
});

test('a slot says how many spaces are left when the platform reported it', () => {
  renderCourse(BRAINTREE, { slots: [{ ...slot('07:10'), playersAvailable: 2 }] });
  expect(screen.getByText(/2 spots/i)).toBeInTheDocument();
});

test('a slot whose capacity is unknown says so rather than implying a foursome', () => {
  renderCourse(BRAINTREE, { slots: [{ ...slot('07:10'), playersAvailable: null }] });
  expect(screen.queryByText(/spots/i)).toBeNull();
});

test('an empty sheet says no times open, and still offers the booking link', () => {
  renderCourse(BRAINTREE, { slots: [], availability: 'ok' });
  expect(screen.getByText(/no times open/i)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /booking site/i })).toBeInTheDocument();
});

test('an unreachable sheet says so and still offers the booking link', () => {
  renderCourse(BRAINTREE, { availability: 'unavailable' });
  expect(screen.getByText(/couldn't reach/i)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /booking site/i })).toBeInTheDocument();
});

test('recording a round still works from a real slot', async () => {
  // The whole of plan 3 hangs off picking a time; real slots must feed it
  // exactly as generated ones did.
  renderCourse(BRAINTREE, { slots: [slot('07:10')] });
  await userEvent.click(screen.getAllByRole('button', { name: /[ap]m/ })[0]);
  await userEvent.click(screen.getByRole('link', { name: /on their site/i }));
  expect(await screen.findByRole('button', { name: /i booked this/i })).toBeInTheDocument();
});
```

- [ ] **Step 2: Run tests to verify they fail**

- [ ] **Step 3: Render the four states**

Reuse `.tag`, `.tag.ok`, `.tag.none` and `.nosheet`; no new classes.

- [ ] **Step 4: Run the full suite and the production build**

Run: `npx vitest run && npx next build`
Expected: all PASS, build clean.

- [ ] **Step 5: Commit**

---

## Done when

- `npx vitest run` passes and `npx next build` succeeds.
- `npm run dev`, search a radius that includes Braintree: its card reports a real availability state, and every other course still reads "No tee sheet" exactly as before.
- Opening Braintree's page shows either its real open times or an honest "No times open" — and never a generated grid presented as real availability.
- Pulling the network out mid-search leaves the results list standing, with the affected course marked "Couldn't reach".
- `grep -rli "password\|credential\|keychain\|cookie" lib/availability --include="*.ts" | grep -v test` returns nothing. (The adapter's *tests* do mention `authorization`, asserting it is never sent — so the production files are what this checks.)
- The round-recording flow from plan 3 still works from a real slot.

## What this plan deliberately leaves undone

- **26 of 28 courses stay unreadable** until their platforms get adapters. That is the honest state of this problem, not a gap in the work.
- **The populated path is unverified against live data** until courses reopen in spring. Task 2 builds against a recorded response and says so.
- **WebTrac, Chelsea, foreUP, Chronogolf and Teesnap** each need their own spike before they can be planned — none has a verified anonymous contract yet, and two were not on the spec's radar at all.
