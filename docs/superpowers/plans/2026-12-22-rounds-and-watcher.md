# Rounds and Watcher Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A home screen showing the rounds you have booked, a watcher that tells you when the weather for one of them has turned, and one-click calendar export.

**Architecture:** Rounds live in the existing SQLite database beside forecast snapshots. The watcher is a pure comparison between the forecast recorded when a round was booked and the forecast now — run on page load, not on a schedule, because alerts only ever appear in the site. Calendar export is a generated `.ics` served as a `data:` URL plus a Google template link, so no credentials are involved.

**Tech Stack:** TypeScript, Next.js App Router, better-sqlite3, Vitest, Testing Library. No new runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-12-21-weather-aware-tee-time-finder-design.md`

## Scope

This is **plan 3 of 4**, built on plan 1 (merged: directory, weather, daylight, fit windows, sunset heuristic, the search flow).

| Plan | Covers | Status |
|---|---|---|
| 1 — Core search and weather | Directory, weather, daylight, fit windows, sunset heuristic, wizard/results/course screens | **merged** |
| 2 — Availability | GolfNow and per-course adapters, live tee times | not started |
| **3 — this plan** | Home screen, booked rounds, the watcher, calendar export | — |
| 4 — Sunset training | Photo-scored labels, reanalysis features, model training | not started |

**Not blocked by plan 2.** The spec is explicit that a round enters the app because *you tell it*, after following the booking deep link — it never polls a platform's reservations. So rounds and the watcher work today, against the tee-time grid plan 1 already renders.

### Three decisions taken after the spec was written

- **The watcher runs on page load only.** The spec described a scheduled local job. Since the author chose in-site alerts — not push, not email — an alert is only ever *seen* when the app is opened, so a background job surfaces nothing sooner. Dropping it removes a daemon and a class of "is it still running?" failure.
- **Calendar export is files and links only.** `.ics` for Apple/Outlook and a template URL for Google, both of which the spec already specifies. What is deferred is the spec's *Invite your group* control (line 211): real RSVP-able invitations need the Google Calendar API, a Google Cloud project, an OAuth consent screen and a client secret, and the author chose to defer that setup. **No "Invite your group" button ships in this plan** — the course page's three-button row becomes two. It is absent, not broken.
> **Correction, made while executing plan C (2026-12-26).** This plan's
> scope note below, and a ruling in its execution ledger, both rest on
> the claim that *all 28 seeded courses have `platform: 'none'`*. That
> was false: 16 of the 28 carried a platform (15 Chronogolf, 1 GolfNow)
> and took the tee-sheet branch. The claim came from reading one record
> and generalising, and it reached a code comment, a test comment and
> this document.
>
> The code it produced was right for a different reason. Putting the
> calendar links and "I booked this" in both branches was correct
> because 11 courses have no booking link at all and would otherwise
> have had unrecordable rounds — not because the tee-sheet branch never
> rendered. It rendered for a majority of courses.
>
> Plan C deletes that branch, and `Course.platform` with it.

- **Calendar buttons appear in two places.** The spec puts them on the course page, after a time is picked (line 168). They also belong on each home-screen round card, because a round entered by hand at a no-tee-sheet course never passes through that course-page moment and would otherwise have no route to a calendar.

## Global Constraints

- **Node 22+**, TypeScript strict mode. Local only — no cloud services, no credentials.
- **The watcher's baseline is the forecast as it stood when the round was booked**, not the last forecast that alerted.
- **Clearing is said once**, then the alert goes quiet. Rain that appears and then vanishes is worth one sentence — not silence, and not a standing warning.
- **Dismissing re-arms** for further change rather than muting the round.
- **Several changed rounds stack**; the home screen does not pick a favourite.
- **Only two things interrupt: rain appearing, and a large temperature swing.** Cloud-cover changes and sunset quality never do. Silence is the default state and most visits show no alert at all.
- **Rounds at courses with no tee sheet can still be tracked** — the weather watching is the point and needs no adapter. ~~All 28 seeded courses currently have `platform: 'none'`, so this is every round today.~~ **(false — see the correction above; 16 of 28 carried a platform)**
- **Forecast data beyond the 7-day horizon is unknown**, never rendered as a forecast. `FORECAST_HORIZON_DAYS = 7`, exported from `lib/weather/types.ts`.
- **No new CSS.** `app/globals.css` already carries the whole home screen from the mockup port: `.home-grid`, `.hleft`, `.hright`, `.hhead`, `.alert`, `.round`, `.round.lit`, `.rwhen`, `.rname`, `.rfacts`, `.rbottom`, `.cal`, `.calhead`, `.calnav`, `.calgrid`, `.cdow`, `.cday` (with `.pad`/`.today`/`.has`), `.cday .dot`, `.callegend`, `.calrow`, `.linkbtn`, `.flagmark`. Use these; reaching for a new class means you have missed the one that exists.
- **Palette and type** come from those tokens. Masters green carries structure, red is reserved (location pin, played-before flag, best-light marker, change alerts, calendar flags). Every colour must clear 4.5:1 on its surface in both themes.
- **Copy rule:** labels describe the data, never judge the golfer. No score out of 100 anywhere.

## Review Focus

Five conditions the spec implies that no task's happy path exercises, most likely first. Each has a test pinned to the task that owns the code.

1. **A round whose day is now in the past** — the home screen must not list last Tuesday's round among "upcoming" forever, and the watcher must not keep spending forecast calls on a day that has gone. Pinned to Tasks 2 and 7.
2. **A round booked further out than the forecast horizon** — there is no baseline forecast to record, so the watcher must hold its tongue rather than treat "unknown" as "changed". Pinned to Tasks 4 and 5.
3. **The weather provider is unreachable when the watcher runs** — a failed refresh must leave the round's stored state alone and say nothing, rather than reporting a change that is actually an outage. Pinned to Tasks 4 and 7.
4. **The same round changes twice before you look** — rain appears Monday and the temperature drops Tuesday; opening the app on Wednesday must not show two competing alerts for one round, nor silently drop the first. Pinned to Tasks 4 and 7.
5. **Two rounds booked on the same day** — the calendar has one square for them, and the spec says clicking a flagged day scrolls to *that round*. One flag, and clicking it must reach the earlier round rather than nothing. Pinned to Tasks 2 and 6.

---

## File Structure

```
lib/rounds/types.ts          Round, RoundEvent
lib/rounds/store.ts          Create, list, delete rounds (SQLite)
lib/rounds/watch.ts          Pure: baseline vs current forecast → RoundChange
lib/calendar/ics.ts          .ics text + data: URL
lib/calendar/google.ts       Google Calendar template URL
lib/db/schema.ts             MODIFY: add the `round` table
lib/db/connect.ts            MOVED from app/api/search/db.ts; wires both tables
app/page.tsx                 MODIFY: becomes the home screen
app/search/page.tsx          The wizard, moved off /
app/refresh-rounds.ts        One page-load watcher pass
app/api/rounds/route.ts      POST create, DELETE remove
components/home/HomeView.tsx       Two-column shell, alerts, rounds
components/home/MonthCalendar.tsx  Month grid with flags on booked days
components/home/RoundCard.tsx      One round: when, where, facts, actions
components/course/CourseView.tsx   MODIFY: calendar links + "I booked this"
```

---

## Task 1: The round table and a shared database handle

**Files:**
- Modify: `lib/db/schema.ts`
- Create: `lib/rounds/types.ts`, `lib/db/connect.ts`
- Delete: `app/api/search/db.ts`
- Modify: `app/api/search/route.ts:4`, `app/results/page.tsx:3`, `app/course/[id]/page.tsx:8`, `app/api/search/route.test.ts:16`
- Test: `lib/db/schema.test.ts` (extend)

**Why the move.** `ensureDb()` currently lives at `app/api/search/db.ts` and points `lib/db/snapshots.ts` at `data/app.db`. Rounds need that same handle — a second `openDb` on the same file would give two connections to one SQLite database for no reason. Moving it to `lib/db/connect.ts` and having it wire both tables is the change; the four call sites update their import path and nothing else. Keep the existing doc comment's reasoning: it explains why `ensureDb` is called from entry points rather than from `search()`, which is what lets `route.test.ts` wire `:memory:`.

**Interfaces:**
- Consumes: `openDb(path)` from `lib/db/schema.ts`, `setDb` from `lib/db/snapshots.ts`.
- Produces:
  ```ts
  // lib/db/connect.ts
  function ensureDb(): void;   // idempotent per process, same contract as before

  // lib/rounds/types.ts
  type RoundEvent = {
    courseId: string;
    date: string;          // YYYY-MM-DD
    teeTime: string;       // HH:MM, 24h local
    players: 1 | 2 | 3 | 4;
    holes: 9 | 18;
  };

  type Round = RoundEvent & {
    id: number;
    bookedAt: string;             // ISO 8601
    baselineJson: string | null;  // forecast at booking; null when none was knowable
    alertState: 'none' | 'raised' | 'dismissed';
    alertJson: string | null;     // the change currently raised, or the last dismissed
  };
  ```

`RoundEvent` is split out because the course page builds calendar links from a slot the golfer has picked but not yet recorded — there is no row and no id at that moment.

- [ ] **Step 1: Write the failing tests**

```ts
test('the round table round-trips a booking', () => {
  const db = openDb(':memory:');
  db.prepare(
    `INSERT INTO round (course_id, date, tee_time, players, holes, booked_at, baseline_json, alert_state, alert_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run('george-wright-golf-course', '2027-04-17', '14:20', 4, 18, new Date().toISOString(), '{}', 'none', null);
  const row = db.prepare('SELECT * FROM round').get() as Record<string, unknown>;
  expect(row.course_id).toBe('george-wright-golf-course');
  expect(row.alert_state).toBe('none');
});

test('opening a database creates the round table without disturbing snapshots', () => {
  const db = openDb(':memory:');
  expect(db.prepare('SELECT COUNT(*) AS n FROM round').get()).toEqual({ n: 0 });
  expect(db.prepare('SELECT COUNT(*) AS n FROM forecast_snapshot').get()).toEqual({ n: 0 });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run lib/db/schema.test.ts`
Expected: FAIL — `no such table: round`.

- [ ] **Step 3: Add the `round` table to `lib/db/schema.ts`**

Columns matching `Round` in snake_case, `id INTEGER PRIMARY KEY AUTOINCREMENT`, created with `CREATE TABLE IF NOT EXISTS` inside the existing `openDb`. Follow the `forecast_snapshot` declaration directly above it.

- [ ] **Step 4: Define `RoundEvent` and `Round` in `lib/rounds/types.ts`**

- [ ] **Step 5: Move `ensureDb` to `lib/db/connect.ts` and update its four call sites**

`route.test.ts:16`'s `vi.mock('./db', …)` becomes a mock of the new path.

- [ ] **Step 6: Run the full suite**

Run: `npx vitest run`
Expected: PASS — every pre-existing test, with only import paths changed.

- [ ] **Step 7: Commit**

---

## Task 2: The round store

**Files:**
- Create: `lib/rounds/store.ts`
- Modify: `lib/db/connect.ts`
- Test: `lib/rounds/store.test.ts`

**Interfaces:**
- Consumes: `Round`, `RoundEvent` (Task 1). **Follow `lib/db/snapshots.ts`'s handle convention exactly** — a module-level handle set by an exported `setDb`, throwing a named error when unset — so `ensureDb` can point both modules at one connection and tests can substitute `:memory:`.
- Produces:
  ```ts
  function setDb(database: Database.Database): void;
  function createRound(input: RoundEvent & { bookedAt: string; baselineJson: string | null }): Round;
  function upcomingRounds(today: string): Round[];   // date >= today, soonest first
  function allRounds(): Round[];
  function deleteRound(id: number): boolean;         // false when no such round
  function updateAlert(id: number, state: Round['alertState'], alertJson: string | null): void;
  ```

- [ ] **Step 1: Write the failing tests**

```ts
test('a created round comes back in upcoming, soonest first', () => {
  createRound({ ...EVENT, courseId: 'a', date: '2027-04-20' });
  createRound({ ...EVENT, courseId: 'b', date: '2027-04-17' });
  expect(upcomingRounds('2027-04-15').map((r) => r.courseId)).toEqual(['b', 'a']);
});

test('two rounds on the same day come back earliest tee time first', () => {
  createRound({ ...EVENT, courseId: 'late', date: '2027-04-17', teeTime: '15:40' });
  createRound({ ...EVENT, courseId: 'early', date: '2027-04-17', teeTime: '08:10' });
  expect(upcomingRounds('2027-04-15').map((r) => r.courseId)).toEqual(['early', 'late']);
});

test('a round whose day has passed is not upcoming', () => {
  createRound({ ...EVENT, date: '2027-04-10' });
  expect(upcomingRounds('2027-04-15')).toEqual([]);
  expect(allRounds()).toHaveLength(1);        // still on record, just not upcoming
});

test('a round booked for today is still upcoming', () => {
  createRound({ ...EVENT, date: '2027-04-15', teeTime: '16:00' });
  expect(upcomingRounds('2027-04-15')).toHaveLength(1);
});

test('a new round starts with no alert', () => {
  const r = createRound(EVENT);
  expect(r.alertState).toBe('none');
  expect(r.alertJson).toBeNull();
});

test('updateAlert records both the state and the change', () => {
  const r = createRound(EVENT);
  updateAlert(r.id, 'raised', '{"kind":"rain-appeared"}');
  expect(allRounds()[0]).toMatchObject({ alertState: 'raised', alertJson: '{"kind":"rain-appeared"}' });
});

test('deleting a round removes it', () => {
  const r = createRound(EVENT);
  expect(deleteRound(r.id)).toBe(true);
  expect(allRounds()).toEqual([]);
});

test('deleting a round that does not exist reports so', () => {
  expect(deleteRound(9999)).toBe(false);
});

test('a round with no knowable baseline stores null rather than an empty forecast', () => {
  const r = createRound({ ...EVENT, date: '2027-06-01', baselineJson: null });
  expect(r.baselineJson).toBeNull();
});

test('reading rounds before the database is wired fails loudly', () => {
  setDb(undefined as never);
  expect(() => allRounds()).toThrow(/not initialized/i);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run lib/rounds/store.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement the six functions in `lib/rounds/store.ts`**

Parameters bound, never interpolated. `upcomingRounds` orders by `date, tee_time` and compares `date` as a string — ISO dates sort lexicographically, which is why the format is pinned. Map snake_case columns to the camelCase `Round` fields as `snapshotsFor` does.

- [ ] **Step 4: Have `ensureDb` wire this store alongside snapshots**

- [ ] **Step 5: Run tests to verify they pass**

- [ ] **Step 6: Commit**

---

## Task 3: Calendar export

**Files:**
- Create: `lib/calendar/ics.ts`, `lib/calendar/google.ts`
- Modify: `components/course/CourseView.tsx`
- Test: `lib/calendar/ics.test.ts`, `lib/calendar/google.test.ts`, `app/course/page.test.tsx` (extend)

**Interfaces:**
- Consumes: `RoundEvent` (Task 1), `Course` from `lib/courses/types.ts`, `PACE_MINUTES_PER_18` from `lib/daylight/holes.ts` (= 255).
- Produces:
  ```ts
  function buildIcs(event: RoundEvent, course: Course): string;
  function icsDataUrl(event: RoundEvent, course: Course): string;   // data:text/calendar;charset=utf-8,<encoded>
  function googleCalendarUrl(event: RoundEvent, course: Course): string;
  ```

No API route and no download endpoint: a `data:` URL on an `<a download>` is a string a server component can render directly, and the file never leaves the machine.

`GW` in these tests is the seeded `george-wright-golf-course` record — name "George Wright Golf Course", town "Boston", `bookingUrl: 'https://cityofbostongolf.com/'`.

- [ ] **Step 1: Write the failing tests**

```ts
// ics.test.ts
test('produces a valid single-event calendar', () => {
  const ics = buildIcs(EVENT, GW);
  expect(ics).toMatch(/^BEGIN:VCALENDAR/);
  expect(ics.trimEnd()).toMatch(/END:VCALENDAR$/);
  expect(ics).toContain('VERSION:2.0');
  expect(ics).toContain('BEGIN:VEVENT');
  expect(ics).toContain('END:VEVENT');
});

test('the event names the course and carries its town', () => {
  const ics = buildIcs(EVENT, GW);
  expect(ics).toContain('SUMMARY:Golf — George Wright Golf Course');
  expect(ics).toContain('LOCATION:Boston\\, MA');
});

test('the event runs for the round, not a point in time', () => {
  // 2:20pm tee, 18 holes at 255 minutes → ends 18:35
  const ics = buildIcs({ ...EVENT, teeTime: '14:20', holes: 18 }, GW);
  expect(ics).toContain('DTSTART;TZID=America/New_York:20270417T142000');
  expect(ics).toContain('DTEND;TZID=America/New_York:20270417T183500');
});

test('a nine-hole round books half the time', () => {
  // 255 / 2 = 127.5 minutes → 2h 7m 30s
  const ics = buildIcs({ ...EVENT, teeTime: '14:20', holes: 9 }, GW);
  expect(ics).toContain('DTEND;TZID=America/New_York:20270417T162730');
});

test('lines use CRLF, as the format requires', () => {
  expect(buildIcs(EVENT, GW)).toContain('\r\n');
});

test('a comma in the course name is escaped, not left to split the field', () => {
  const ics = buildIcs(EVENT, { ...GW, name: 'Stow Acres, North' });
  expect(ics).toContain('SUMMARY:Golf — Stow Acres\\, North');
});

test('the data url is a calendar the browser will download', () => {
  const url = icsDataUrl(EVENT, GW);
  expect(url.startsWith('data:text/calendar;charset=utf-8,')).toBe(true);
  expect(decodeURIComponent(url.slice('data:text/calendar;charset=utf-8,'.length)))
    .toContain('BEGIN:VEVENT');
});
```

```ts
// google.test.ts
test('links to the Google Calendar template with the event prefilled', () => {
  const url = new URL(googleCalendarUrl(EVENT, GW));
  expect(url.origin + url.pathname).toBe('https://calendar.google.com/calendar/render');
  expect(url.searchParams.get('action')).toBe('TEMPLATE');
  expect(url.searchParams.get('text')).toBe('Golf — George Wright Golf Course');
  // April is EDT, UTC-4: 14:20 → 18:20Z, 18:35 → 22:35Z
  expect(url.searchParams.get('dates')).toBe('20270417T182000Z/20270417T223500Z');
  expect(url.searchParams.get('location')).toBe('Boston, MA');
});
```

```ts
// page.test.tsx
test('picking a tee time offers both calendar exports', async () => {
  renderCourse(GW);
  await userEvent.click(screen.getAllByRole('button', { name: /[ap]m/ })[0]);
  expect(screen.getByRole('link', { name: /apple/i }))
    .toHaveAttribute('href', expect.stringContaining('text/calendar'));
  expect(screen.getByRole('link', { name: /google/i }))
    .toHaveAttribute('href', expect.stringContaining('calendar.google.com'));
});

test('no calendar links appear before a time is picked', () => {
  renderCourse(GW);
  expect(screen.queryByRole('link', { name: /calendar/i })).toBeNull();
});
```

- [ ] **Step 2: Run tests to verify they fail**

- [ ] **Step 3: Implement `buildIcs` and `icsDataUrl` in `lib/calendar/ics.ts`**

Minimum viable VEVENT: `UID`, `DTSTAMP`, `DTSTART`/`DTEND` with `TZID=America/New_York`, `SUMMARY`, `LOCATION`, `DESCRIPTION`. Duration is `PACE_MINUTES_PER_18 * holes / 18`, which is not a whole number of minutes for 9 holes — carry the seconds rather than rounding, as the test pins. Escape `\`, `;` and `,` in text fields per RFC 5545, backslash first; fold nothing, since no line here reaches 75 octets.

> **Corrected during execution.** That last clause was wrong: 5 of the 28 seeded courses have a booking URL long enough to push `DESCRIPTION` past 75 octets (Mount Hood reaches 107), and `·` costs two octets while `—` costs three, so the count is not the character count. Folding is implemented, measured in octets and broken only between whole characters.

- [ ] **Step 4: Implement `googleCalendarUrl` in `lib/calendar/google.ts`**

Google's template takes UTC in `dates` — note the test's `Z` suffix and the 4-hour offset from Eastern Daylight Time in April.

- [ ] **Step 5: Add the two links to `CourseView.tsx`, in the existing `.calrow` beneath the booking link**

Two `.linkbtn` anchors, the Apple one carrying `download`. No *Invite your group* control — see Scope.

- [ ] **Step 6: Run tests to verify they pass**

- [ ] **Step 7: Commit**

---

## Task 4: The watcher

**Files:**
- Create: `lib/rounds/watch.ts`
- Test: `lib/rounds/watch.test.ts`

**Interfaces:**
- Consumes: `DayForecast`, `HourlyConditions` from `lib/weather/types.ts` (`DayForecast` carries `date`, `highF`, `hours`); `RoundEvent` (Task 1); `PACE_MINUTES_PER_18`.
- Produces:
  ```ts
  const RAIN_THRESHOLD = 40;        // precipProbability %, in any hour the round spans
  const TEMP_SWING_THRESHOLD = 8;   // °F change in the day's high

  type RoundChange =
    | { kind: 'rain-appeared'; note: string }
    | { kind: 'rain-cleared'; note: string }
    | { kind: 'colder'; note: string }
    | { kind: 'warmer'; note: string };

  function detectChange(
    event: RoundEvent,
    baseline: DayForecast | null,
    current: DayForecast | null,
  ): RoundChange | null;
  ```

The thresholds are the builder's call per the spec ("Start conservative; tune against real alerts"). 40% is where a rain forecast stops being a shrug; 8°F is roughly a jacket.

- [ ] **Step 1: Write the failing tests**

```ts
test('rain appearing where there was none is a change', () => {
  expect(detectChange(AFTERNOON, dryDay(), rainyAfternoon())?.kind).toBe('rain-appeared');
});

test('rain clearing is said once', () => {
  expect(detectChange(AFTERNOON, rainyAfternoon(), dryDay())?.kind).toBe('rain-cleared');
});

test("rain outside the hours the round spans is not this round's problem", () => {
  // tees off 08:00, done by 12:15; the rain arrives at 17:00
  expect(detectChange(MORNING, dryDay(), rainyEvening())).toBeNull();
});

test('a large temperature drop is a change', () => {
  expect(detectChange(AFTERNOON, dayWithHigh(64), dayWithHigh(52))?.kind).toBe('colder');
});

test('a large temperature rise is a change', () => {
  expect(detectChange(AFTERNOON, dayWithHigh(52), dayWithHigh(64))?.kind).toBe('warmer');
});

test('a small temperature drift is not', () => {
  expect(detectChange(AFTERNOON, dayWithHigh(64), dayWithHigh(61))).toBeNull();
});

test('cloud cover changing is never a change', () => {
  expect(detectChange(AFTERNOON, clearDay(), overcastButDryDay())).toBeNull();
});

test('an unchanged forecast says nothing', () => {
  expect(detectChange(AFTERNOON, dryDay(), dryDay())).toBeNull();
});

test('a round with no baseline cannot have changed', () => {
  // booked beyond the 7-day horizon: nothing was recorded to compare against
  expect(detectChange(AFTERNOON, null, rainyAfternoon())).toBeNull();
});

test('a missing current forecast is an outage, not a change', () => {
  expect(detectChange(AFTERNOON, dryDay(), null)).toBeNull();
});

test('rain and a temperature drop together report one change, not two', () => {
  const change = detectChange(AFTERNOON, dayWithHigh(64), { ...rainyAfternoon(), highF: 52 });
  expect(change?.kind).toBe('rain-appeared');   // rain outranks temperature
});

test('the note names the number that moved', () => {
  expect(detectChange(AFTERNOON, dayWithHigh(64), dayWithHigh(52))?.note).toMatch(/52|12/);
});
```

- [ ] **Step 2: Run tests to verify they fail**

- [ ] **Step 3: Implement `detectChange` in `lib/rounds/watch.ts`**

Pure — no network, no database, no clock. The round's hours run from its tee time to tee time plus pace, the same span the `.ics` books; rain is evaluated over those hours only, temperature over the day's high. When both rain and temperature qualify, rain is reported: the function returns one change so the home screen never shows two competing alerts for one round. `note` is one short factual sentence naming the number that moved.

- [ ] **Step 4: Run tests to verify they pass**

- [ ] **Step 5: Commit**

---

## Task 5: Recording a round

**Files:**
- Create: `app/api/rounds/route.ts`
- Modify: `components/course/CourseView.tsx`
- Test: `app/api/rounds/route.test.ts`, `app/course/page.test.tsx` (extend)

**Interfaces:**
- Consumes: `createRound`/`deleteRound` (Task 2), `ensureDb` (Task 1), `fetchDayForecast` from `lib/weather/open-meteo.ts`, `courseById` from `lib/courses/directory.ts`.
- Produces: `POST /api/rounds` with a `RoundEvent` body → `{ round: Round }`; `DELETE /api/rounds?id=N` → `{ ok: true }`.

Mock `lib/db/connect` in the test exactly as `app/api/search/route.test.ts:16` does, and wire `:memory:` through the store's `setDb`.

- [ ] **Step 1: Write the failing tests**

```ts
test('recording a round inside the horizon stores the forecast as its baseline', async () => {
  const res = await postRound({ ...EVENT, date: SOON });
  expect(res.status).toBe(200);
  expect((await res.json()).round.baselineJson).not.toBeNull();
});

test('recording a round beyond the horizon stores no baseline rather than a guess', async () => {
  const { round } = await (await postRound({ ...EVENT, date: FAR })).json();
  expect(round.baselineJson).toBeNull();
});

test('a provider outage still records the round, with no baseline', async () => {
  stubWeather({ status: 'unavailable', reason: 'offline' });
  const { round } = await (await postRound({ ...EVENT, date: SOON })).json();
  expect(round.baselineJson).toBeNull();
});

test('an unknown course is rejected', async () => {
  expect((await postRound({ ...EVENT, courseId: 'not-a-course' })).status).toBe(400);
});

test('a malformed tee time is rejected', async () => {
  expect((await postRound({ ...EVENT, teeTime: 'half four' })).status).toBe(400);
});

test('a malformed date is rejected', async () => {
  expect((await postRound({ ...EVENT, date: '17/04/2027' })).status).toBe(400);
});

test('an out-of-range group size is rejected', async () => {
  expect((await postRound({ ...EVENT, players: 7 })).status).toBe(400);
});

test('nothing is written when validation fails', async () => {
  await postRound({ ...EVENT, courseId: 'not-a-course' });
  expect(allRounds()).toEqual([]);
});

test('deleting a round it does not have reports not found', async () => {
  expect((await deleteRoundRequest(9999)).status).toBe(404);
});
```

```ts
// page.test.tsx
test('a tee time offers to record the round once its booking link has been followed', async () => {
  renderCourse(GW);
  await userEvent.click(screen.getAllByRole('button', { name: /[ap]m/ })[0]);
  await userEvent.click(screen.getByRole('link', { name: /booking site/i }));
  expect(await screen.findByRole('button', { name: /i booked this/i })).toBeInTheDocument();
});

test('the offer is absent until a time is picked', () => {
  renderCourse(GW);
  expect(screen.queryByRole('button', { name: /i booked this/i })).toBeNull();
});
```

- [ ] **Step 2: Run tests to verify they fail**

- [ ] **Step 3: Implement `app/api/rounds/route.ts`**

Validate before writing: `courseId` against the directory, `date` against `YYYY-MM-DD`, `teeTime` against `HH:MM`, `players` in 1–4, `holes` in {9, 18}. Then fetch the forecast for the round's date and store `JSON.stringify(forecast)` when the result is `ok`, and `null` for both `beyond-horizon` and `unavailable` — an absent baseline means "nothing to compare against", which is the honest state in either case.

- [ ] **Step 4: Add the "I booked this" affordance to `CourseView.tsx`**

Revealed after the booking link has been followed, carrying the selected slot. Follows the existing `.cta`/`.linkbtn` idiom.

- [ ] **Step 5: Run tests to verify they pass**

- [ ] **Step 6: Commit**

---

## Task 6: The home screen

**Files:**
- Create: `components/home/HomeView.tsx`, `components/home/RoundCard.tsx`, `components/home/MonthCalendar.tsx`
- Create: `app/search/page.tsx`
- Modify: `app/page.tsx`
- Move: `app/page.test.tsx` → `app/search/page.test.tsx`
- Test: `app/page.test.tsx` (new, covering the home screen)

**Interfaces:**
- Consumes: `upcomingRounds` (Task 2), `RoundChange` (Task 4), `icsDataUrl`/`googleCalendarUrl` (Task 3), `courseById`.
- Produces: `HomeView({ rounds, changes }: { rounds: Round[]; changes: Record<number, RoundChange> })` — presentational, taking already-refreshed data, so Task 7 owns all the I/O and this task's tests need no network.

**The entry point moves.** `app/page.tsx` currently renders `SearchWizard`; it becomes the home screen, and the wizard moves to `app/search/page.tsx`. `SearchWizard` itself is unchanged — only where it is mounted. Its existing tests import the component directly, so they pass unaltered; the file moves to `app/search/page.test.tsx` so its name still says what it covers.

- [ ] **Step 1: Write the failing tests**

```ts
test('with no rounds booked, the home screen routes you into a search', () => {
  renderHome({ rounds: [] });
  expect(screen.getByRole('link', { name: /find a tee time/i })).toHaveAttribute('href', '/search');
});

test('an upcoming round shows when, where, its group size and its holes', () => {
  renderHome({ rounds: [GW_ROUND] });            // 2027-04-17, 14:20, 4 players, 18 holes
  expect(screen.getByText(/George Wright/)).toBeInTheDocument();
  expect(screen.getByText(/2:20pm/)).toBeInTheDocument();
  expect(screen.getByText(/4 players/)).toBeInTheDocument();
  expect(screen.getByText(/18 holes/)).toBeInTheDocument();
});

test("a round links out to the course's own site", () => {
  renderHome({ rounds: [GW_ROUND] });
  expect(screen.getByRole('link', { name: /their site/i }))
    .toHaveAttribute('href', 'https://cityofbostongolf.com/');
});

test('a changed round raises exactly one alert', () => {
  renderHome({ rounds: [GW_ROUND], changes: { [GW_ROUND.id]: RAIN } });
  expect(screen.getAllByRole('alert')).toHaveLength(1);
});

test('two changed rounds stack rather than one winning', () => {
  renderHome({
    rounds: [GW_ROUND, OTHER_ROUND],
    changes: { [GW_ROUND.id]: RAIN, [OTHER_ROUND.id]: COLDER },
  });
  expect(screen.getAllByRole('alert')).toHaveLength(2);
});

test('an unchanged round is silent', () => {
  renderHome({ rounds: [GW_ROUND] });
  expect(screen.queryByRole('alert')).toBeNull();
});

test('dismissing an alert leaves the round listed', async () => {
  renderHome({ rounds: [GW_ROUND], changes: { [GW_ROUND.id]: RAIN } });
  await userEvent.click(screen.getByRole('button', { name: /dismiss/i }));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByText(/George Wright/)).toBeInTheDocument();
});

test('the calendar flags days that have a round', () => {
  renderHome({ rounds: [GW_ROUND] });            // 2027-04-17
  expect(screen.getByRole('button', { name: /17 April/ })).toHaveClass('has');
});

test('a day with no round is not a button', () => {
  renderHome({ rounds: [GW_ROUND] });
  expect(screen.queryByRole('button', { name: /18 April/ })).toBeNull();
});

test('clicking a flagged day highlights that round', async () => {
  renderHome({ rounds: [GW_ROUND] });
  await userEvent.click(screen.getByRole('button', { name: /17 April/ }));
  expect(screen.getByText(/George Wright/).closest('.round')).toHaveClass('lit');
});

test('two rounds on one day get one flag, and clicking it reaches the earlier one', async () => {
  renderHome({ rounds: [EARLY_ROUND, LATE_ROUND] });   // both 2027-04-17
  const flagged = screen.getAllByRole('button', { name: /17 April/ });
  expect(flagged).toHaveLength(1);
  await userEvent.click(flagged[0]);
  expect(screen.getByText(/George Wright/).closest('.round')).toHaveClass('lit');
});

test('a booked round offers both calendar exports', () => {
  renderHome({ rounds: [GW_ROUND] });
  expect(screen.getByRole('link', { name: /apple/i })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /google/i }))
    .toHaveAttribute('href', expect.stringContaining('calendar.google.com'));
});
```

- [ ] **Step 2: Run tests to verify they fail**

- [ ] **Step 3: Build the three components**

Two columns per the spec: `.hleft` holds the month calendar and the *Find a tee time* `.cta`; `.hright` holds the alerts, then the round cards. The stacking below 860px is already in the CSS (`.hright { order: 1 }`), so rounds come first on a phone without further work. Follow `ResultsView.tsx` as the pattern, including focus-to-heading on view change. A calendar day with a round gets `.has` plus the `.dot` flag; clicking it sets `.lit` on that round and scrolls it into view (`.round` already carries `scroll-margin-top`). Where a day holds more than one round the flag targets the earlier tee time — `upcomingRounds` already returns them in that order.

- [ ] **Step 4: Move the wizard to `app/search/page.tsx` and make `app/page.tsx` render `HomeView`**

For now `app/page.tsx` passes `rounds: []` — Task 7 gives it real data. Move the wizard's test file alongside its new route.

- [ ] **Step 5: Run the full suite**

Run: `npx vitest run`
Expected: PASS — including every pre-existing test, unchanged.

- [ ] **Step 6: Commit**

---

## Task 7: Wiring the watcher into page load

**Files:**
- Create: `app/refresh-rounds.ts`
- Modify: `app/page.tsx`
- Test: `app/refresh-rounds.test.ts`

**Interfaces:**
- Consumes: `upcomingRounds`/`allRounds`/`updateAlert` (Task 2), `detectChange` (Task 4), `fetchDayForecast`, `courseById`, `ensureDb`.
- Produces:
  ```ts
  function refreshRounds(today: string): Promise<{
    rounds: Round[];
    changes: Record<number, RoundChange>;
  }>;
  ```

Kept out of `page.tsx` so it is directly testable without rendering a server component.

- [ ] **Step 1: Write the failing tests**

```ts
test('a round whose forecast has turned comes back with its change raised', async () => {
  seedRound({ ...GW_ROUND, baselineJson: JSON.stringify(dryDay()) });
  stubWeather({ status: 'ok', forecast: rainyAfternoon() });
  const { changes } = await refreshRounds(TODAY);
  expect(Object.values(changes)[0].kind).toBe('rain-appeared');
});

test('the raised change is persisted, so it survives to the next page load', async () => {
  seedRound({ ...GW_ROUND, baselineJson: JSON.stringify(dryDay()) });
  stubWeather({ status: 'ok', forecast: rainyAfternoon() });
  await refreshRounds(TODAY);
  expect(allRounds()[0].alertState).toBe('raised');
});

test('a dismissed round stays quiet while the same change persists', async () => {
  seedRound({ ...GW_ROUND, baselineJson: JSON.stringify(dryDay()),
              alertState: 'dismissed', alertJson: JSON.stringify(RAIN) });
  stubWeather({ status: 'ok', forecast: rainyAfternoon() });
  expect(await refreshRounds(TODAY)).toMatchObject({ changes: {} });
});

test('a dismissed round speaks again when the weather moves further', async () => {
  seedRound({ ...GW_ROUND, baselineJson: JSON.stringify(dayWithHigh(64)),
              alertState: 'dismissed', alertJson: JSON.stringify(RAIN) });
  stubWeather({ status: 'ok', forecast: dayWithHigh(50) });
  const { changes } = await refreshRounds(TODAY);
  expect(Object.values(changes)[0].kind).toBe('colder');
});

test('the baseline is never overwritten by a later forecast', async () => {
  const baseline = JSON.stringify(dryDay());
  seedRound({ ...GW_ROUND, baselineJson: baseline });
  stubWeather({ status: 'ok', forecast: rainyAfternoon() });
  await refreshRounds(TODAY);
  expect(allRounds()[0].baselineJson).toBe(baseline);
});

test('a provider outage changes nothing and raises nothing', async () => {
  seedRound({ ...GW_ROUND, baselineJson: JSON.stringify(dryDay()), alertState: 'none' });
  stubWeather({ status: 'unavailable', reason: 'offline' });
  const { rounds, changes } = await refreshRounds(TODAY);
  expect(changes).toEqual({});
  expect(rounds).toHaveLength(1);
  expect(allRounds()[0].alertState).toBe('none');
});

test('a round beyond the horizon is returned without a weather claim', async () => {
  seedRound({ ...GW_ROUND, date: FAR, baselineJson: null });
  const { rounds, changes } = await refreshRounds(TODAY);
  expect(rounds).toHaveLength(1);
  expect(changes).toEqual({});
});

test('a past round is neither refreshed nor returned', async () => {
  seedRound({ ...GW_ROUND, date: '2020-01-01' });
  const spy = stubWeather({ status: 'ok', forecast: dryDay() });
  expect(await refreshRounds(TODAY)).toMatchObject({ rounds: [] });
  expect(spy).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Run tests to verify they fail**

- [ ] **Step 3: Implement `refreshRounds` and call it from `app/page.tsx`**

For each upcoming round: fetch the current forecast for its course and date, call `detectChange` against its stored baseline, and persist with `updateAlert`. A round in `dismissed` state re-raises only when the detected change differs from the one stored in `alertJson` — that is what "dismissing re-arms" means, and it is why `alertJson` holds the change rather than a bare flag. The baseline column is never written here.

- [ ] **Step 4: Run the full suite and the production build**

Run: `npx vitest run && npx next build`
Expected: all tests PASS, build succeeds.

- [ ] **Step 5: Commit**

---

## Done when

- `npx vitest run` passes and `npx next build` succeeds.
- `npm run dev`, open `/`: with nothing booked, the screen offers a search. Complete one, open a course, pick a time, follow the booking link and record the round — it appears on the home screen with a flag on the calendar, and clicking that flag highlights it.
- Re-opening the home screen with a changed forecast raises exactly one alert for that round; dismissing it clears the alert and leaves the round listed.
- Turning off the network and re-opening raises nothing and loses nothing.
- Both calendar exports open with the event prefilled for the right day and duration.
