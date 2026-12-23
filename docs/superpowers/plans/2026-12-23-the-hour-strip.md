# The Hour Strip — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the invented tee-time grid with the thing the app actually knows — the day, hour by hour — and make recording a round work the same way at every course.

**Architecture:** One hour strip, built from the playable hours the search already computes, showing each hour's own figures and marking the run that qualifies. Choosing when to play is informational; the round is recorded from a tee-time field, to the minute.

**Tech Stack:** TypeScript, React 19, Vitest, Testing Library. No new runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-12-23-weather-first-tee-time-finder-design.md`

## Scope

Plan 3 of 3 in the rescope. **Depends on plans A and B** — the strip renders the playable hours wind already trimmed, and the page shows photos only because the ingest found place ids.

| Plan | Covers | Status |
|---|---|---|
| A — Every course, one request | 276 courses, batched weather, hidden courses | — |
| B — Filters that filter | Wind, client-side filtering, the results screen | — |
| **C — this plan** | Hour strip, grid removal, minute-precision recording | — |

## The thing this plan removes, and why it is bigger than it looks

`components/course/teeTimes.ts` invents tee times at ten-minute intervals from first light and decorates them. On screen they are a grid of pressable slots. **They look exactly like availability and are not.** Removing them is the whole point of the rescope.

The removal is not cosmetic. `CourseView` has **two** recording paths, chosen by `course.platform`:

- Courses with a platform get the grid, a selected-slot index, a gate requiring the booking link to have been followed, and a booking button labelled with the chosen slot.
- Courses without get no grid and a hand-typed tee time.

**16 of the 28 seeded courses took the first path** — the comments in `CourseView.tsx` and `app/course/page.test.tsx` claiming "every seeded course currently has platform 'none'" are false, and a reader who trusts them will delete the wrong branch. Plan A removes `platform` from `Course` entirely; this plan removes its last consumer.

After this plan there is **one** path at every course: see the day, type the time you booked, confirm.

## Global Constraints

- **Node 22+**, TypeScript strict.
- **Nothing on this page may read as availability.** No pressable slots, no counts of open times, no language implying the app knows what is bookable.
- **Rounds record to the minute.** A round stored at the hour puts its calendar invite up to 59 minutes wrong and points the watcher at the wrong hours.
- **11 of 276 courses have no website.** A missing booking link must not block recording a round.
- **Raw figures per hour**: temperature, condition, wind. No score.
- **No new CSS classes beyond the strip itself.** `.slot`, `.slotgrid` and `.nosheet` are freed by this plan and may be reused or removed; `.facts`, `.fact`, `.facthead`, `.calrow`, `.linkbtn`, `.cta`, `.sunnote`, `.textin` stay as they are.
- **Everything plan 3 built keeps working**: recording a round, the watcher, both calendar exports.

## Review Focus

Five conditions no happy path exercises, most likely first.

1. **A typed tee time outside the playable day** — 4am, or an hour after dusk. The golfer can type anything, and holes-before-dark will cheerfully compute a negative. Pinned to Task 3.
2. **A course with no website.** 11 of them. The booking link is absent, and the old gate required following it before a round could be recorded. Pinned to Task 3.
3. **A day with no playable hours at all** — a gale, or a December afternoon past dusk. The strip has nothing to draw. Pinned to Task 2.
4. **A day past the forecast horizon.** No hours, no figures, but the course page must still open and still let a round be recorded — booking runs further ahead than weather does. Pinned to Tasks 2 and 3.
5. **A 9-hole course, or a 36-hole one.** Holes-before-dark is computed from a round capped at 18 and the course's own holes; the strip must not promise 18 at a 9-hole course. Pinned to Task 2.

---

## File Structure

```
components/course/hourStrip.ts        Pure: playable hours → strip cells
components/course/HourStrip.tsx       The strip
components/course/teeTimes.ts         DELETED
components/course/teeTimes.test.ts    DELETED
components/course/CourseView.tsx      MODIFY: one recording path
app/course/[id]/page.tsx              MODIFY: pass hours, not a grid
app/globals.css                       MODIFY: the strip's own rules
```

---

## Task 1: The strip's data

**Files:**
- Create: `components/course/hourStrip.ts`
- Test: `components/course/hourStrip.test.ts`

**Interfaces:**
- Consumes: `HourlyConditions`, `Quality`, `qualityOf`, `holesBeforeDark`.
- Produces:
  ```ts
  type HourCell = {
    hour: number;                 // 0-23 local
    label: string;                // "9am"
    tempF: number;
    quality: Quality;
    windMph: number;
    /** Meets the conditions and temperature the golfer asked for. */
    qualifies: boolean;
    /** Part of the longest qualifying run — the window the search is on. */
    inBestRun: boolean;
  };

  function buildHourStrip(
    hours: HourlyConditions[],
    minQuality: Quality,
    minTempF: number,
  ): HourCell[];
  ```

The hours arrive already trimmed to daylight and already stripped of unplayable wind, by plan B's `playableHours`. This function does not re-derive either.

- [ ] **Step 1: Write the failing tests**

```ts
test('every playable hour gets a cell, in order', () => {
  const cells = buildHourStrip(hoursFrom(6, 19), 0, NO_TEMP_FLOOR);
  expect(cells.map((c) => c.hour)).toEqual([6,7,8,9,10,11,12,13,14,15,16,17,18,19]);
});

test('a cell carries its own figures', () => {
  const [cell] = buildHourStrip([hour(9, { tempF: 58, windMph: 11 })], 0, NO_TEMP_FLOOR);
  expect(cell).toMatchObject({ label: '9am', tempF: 58, windMph: 11 });
});

test('an hour below the temperature floor does not qualify', () => {
  const [cell] = buildHourStrip([hour(9, { tempF: 48 })], 0, 55);
  expect(cell.qualifies).toBe(false);
});

test('the longest qualifying run is marked', () => {
  // 7-8 qualify, 11-15 qualify: the longer run is the one called out.
  const cells = buildHourStrip(dayWhereGood([7,8,11,12,13,14,15]), 2, NO_TEMP_FLOOR);
  expect(cells.filter((c) => c.inBestRun).map((c) => c.hour)).toEqual([11,12,13,14,15]);
});

test('hours outside the best run still show they qualify', () => {
  const cells = buildHourStrip(dayWhereGood([7,8,11,12,13,14,15]), 2, NO_TEMP_FLOOR);
  const seven = cells.find((c) => c.hour === 7)!;
  expect(seven).toMatchObject({ qualifies: true, inBestRun: false });
});

// Review focus 3.
test('a day with no playable hours is an empty strip, not an error', () => {
  expect(buildHourStrip([], 0, NO_TEMP_FLOOR)).toEqual([]);
});

test('a day where nothing qualifies still draws every hour', () => {
  const cells = buildHourStrip(hoursFrom(6, 19), 3, 75);
  expect(cells).toHaveLength(14);
  expect(cells.every((c) => !c.qualifies)).toBe(true);
});

test('noon and midnight read as words, not zeros', () => {
  expect(buildHourStrip([hour(12)], 0, NO_TEMP_FLOOR)[0].label).toBe('noon');
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run components/course/hourStrip.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `buildHourStrip`**

Reuse `bestFitWindow` for the run rather than re-deriving it, so the strip and the results card can never disagree about which window is the good one.

- [ ] **Step 4: Run tests to verify they pass**

- [ ] **Step 5: Commit**

---

## Task 2: The strip on screen

**Files:**
- Create: `components/course/HourStrip.tsx`
- Modify: `app/globals.css`
- Test: `app/course/page.test.tsx` (extend)

**Interfaces:**
- Consumes: `HourCell` (Task 1).
- Produces: `HourStrip({ cells, civilTwilightEnd, courseHoles, requestedHoles })`.

Each cell shows its hour, temperature, a condition icon and its wind. The qualifying run is drawn as a continuous band behind the cells it covers. Nothing in the strip is pressable — it reports, and the tee-time field records.

**CSS is new here and that is expected.** The strip has no mockup ancestor. Keep it to one block of rules named for the component, reusing the existing palette tokens and the `.tag` idiom for cell contents.

- [ ] **Step 1: Write the failing tests**

```ts
test('the strip shows every playable hour with its temperature', () => {
  renderCourse(STOW);
  expect(screen.getByText('9am')).toBeInTheDocument();
  expect(screen.getAllByText(/\d+°/).length).toBeGreaterThan(5);
});

test('the strip reports wind, which nothing on this page used to', () => {
  renderCourse(STOW, { forecast: breezyDay() });
  expect(screen.getAllByText(/\d+\s*mph/i).length).toBeGreaterThan(0);
});

test('nothing in the strip is pressable', () => {
  // A pressable hour is a tee time by implication, which is the thing
  // this whole revision removes.
  renderCourse(STOW);
  const strip = screen.getByTestId('hour-strip');
  expect(within(strip).queryAllByRole('button')).toHaveLength(0);
});

test('the good window is called out', () => {
  renderCourse(STOW);
  expect(screen.getByText(/10am to 2pm|good from/i)).toBeInTheDocument();
});

// Review focus 3.
test('a day with no playable hours says so rather than drawing nothing', () => {
  renderCourse(STOW, { forecast: galeAllDay() });
  expect(screen.getByText(/no playable hours|too windy/i)).toBeInTheDocument();
});

// Review focus 4.
test('a day past the forecast horizon opens the page without inventing a strip', () => {
  renderCourse(STOW, { weather: 'beyond-horizon', forecast: null });
  expect(screen.getByText(STOW.name)).toBeInTheDocument();
  expect(screen.getByText(/not yet known/i)).toBeInTheDocument();
  expect(screen.queryByTestId('hour-strip')).toBeNull();
});

// Review focus 5.
test('a nine-hole course never promises eighteen', () => {
  renderCourse({ ...STOW, holes: 9 });
  expect(screen.queryByText(/18 holes/)).toBeNull();
});

test('a thirty-six-hole course is treated as a round of eighteen', () => {
  renderCourse({ ...STOW, holes: 36 });
  expect(screen.getByText(/18 holes/)).toBeInTheDocument();
});
```

- [ ] **Step 2: Run tests to verify they fail**

- [ ] **Step 3: Build `HourStrip` and its CSS**

Horizontally scrollable inside its own container on narrow screens — the page body must never scroll sideways.

- [ ] **Step 4: Run tests to verify they pass**

- [ ] **Step 5: Commit**

---

## Task 3: One way to record a round

**Files:**
- Modify: `components/course/CourseView.tsx`, `app/course/[id]/page.tsx`
- Delete: `components/course/teeTimes.ts`, `components/course/teeTimes.test.ts`
- Test: `app/course/page.test.tsx` (rewrite the grid tests)

**What goes:** the `hasTeeSheet` branch, the slot grid, the `selected` index, the `wentToBook` gate, and the `.nosheet` box. **What stays:** the tee-time field, "I booked this", both calendar links, and the booking link when there is one.

**The gate is removed, not relocated.** It required following the booking link before a round could be recorded — unworkable at the 11 courses with no link, and pointless now that typing a specific time is itself the deliberate act.

- [ ] **Step 1: Write the failing tests**

```ts
test('every course offers the same way to record a round', () => {
  // There is no longer a second path for courses with a booking platform.
  for (const c of [STOW, { ...STOW, bookingUrl: null }]) {
    cleanup(); renderCourse(c);
    expect(screen.getByLabelText(/tee time/i)).toBeInTheDocument();
  }
});

test('a typed tee time is recorded to the minute', async () => {
  const spy = stubFetchOk();
  renderCourse(STOW);
  await userEvent.type(screen.getByLabelText(/tee time/i), '13:40');
  await userEvent.click(screen.getByRole('button', { name: /i booked this/i }));
  expect(JSON.parse(spy.mock.calls[0][1].body)).toMatchObject({ teeTime: '13:40' });
});

// Review focus 2.
test('a course with no website can still have a round recorded', async () => {
  const spy = stubFetchOk();
  renderCourse({ ...STOW, bookingUrl: null });
  await userEvent.type(screen.getByLabelText(/tee time/i), '09:20');
  await userEvent.click(screen.getByRole('button', { name: /i booked this/i }));
  expect(spy).toHaveBeenCalledTimes(1);
});

test('no booking link is rendered when there is no website', () => {
  renderCourse({ ...STOW, bookingUrl: null });
  expect(screen.queryByRole('link', { name: /booking site|their site/i })).toBeNull();
});

test('a half-typed time offers nothing', async () => {
  renderCourse(STOW);
  await userEvent.type(screen.getByLabelText(/tee time/i), '09:');
  expect(screen.queryByRole('button', { name: /i booked this/i })).toBeNull();
});

// Review focus 1.
test('a tee time after dark says the round will not finish, rather than negative holes', async () => {
  renderCourse(STOW);
  await userEvent.type(screen.getByLabelText(/tee time/i), '23:30');
  expect(screen.getByText(/won.t finish|after dark|no daylight/i)).toBeInTheDocument();
  expect(screen.queryByText(/-\d+ holes/)).toBeNull();
});

test('a tee time in the dark can still be recorded', async () => {
  // The golfer may know something the app does not. It reports, it does
  // not refuse.
  const spy = stubFetchOk();
  renderCourse(STOW);
  await userEvent.type(screen.getByLabelText(/tee time/i), '23:30');
  await userEvent.click(screen.getByRole('button', { name: /i booked this/i }));
  expect(spy).toHaveBeenCalledTimes(1);
});

test('the chosen time says how many holes finish in the light', async () => {
  renderCourse(STOW);
  await userEvent.type(screen.getByLabelText(/tee time/i), '07:10');
  expect(screen.getByText(/18 holes/)).toBeInTheDocument();
});

// Review focus 4.
test('a round can be recorded for a day whose weather is unknown', async () => {
  const spy = stubFetchOk();
  renderCourse(STOW, { weather: 'beyond-horizon', forecast: null });
  await userEvent.type(screen.getByLabelText(/tee time/i), '09:20');
  await userEvent.click(screen.getByRole('button', { name: /i booked this/i }));
  expect(spy).toHaveBeenCalledTimes(1);
});

test('both calendar exports still work from a typed time', async () => {
  renderCourse(STOW);
  await userEvent.type(screen.getByLabelText(/tee time/i), '13:40');
  expect(screen.getByRole('link', { name: /apple calendar/i })).toBeInTheDocument();
  expect(new URL(screen.getByRole('link', { name: /google calendar/i }).getAttribute('href')!)
    .searchParams.get('dates')).toContain('T1740');  // 13:40 EDT → 17:40Z
});

test('nothing on the page looks like a list of open times', () => {
  renderCourse(STOW);
  expect(screen.queryAllByRole('button', { name: /^\d{1,2}:\d{2}[ap]m$/ })).toHaveLength(0);
  expect(screen.queryByText(/open tee times|no tee sheet/i)).toBeNull();
});
```

- [ ] **Step 2: Run tests to verify they fail**

- [ ] **Step 3: Collapse to one path and delete the grid**

Delete `teeTimes.ts` and its test file outright. `formatClockTime` is used elsewhere — move it rather than losing it.

- [ ] **Step 4: Report holes-before-dark from the typed time**

Review focus 1: a time past civil twilight reports that the round will not finish in daylight, and never a negative hole count. It is a statement, not a refusal — the round still records.

- [ ] **Step 5: Run the full suite**

Expected: PASS, including every plan-3 test for rounds, the watcher and calendar export.

- [ ] **Step 6: Commit**

---

## Task 4: The false comments go with the code

**Files:**
- Modify: `components/course/CourseView.tsx`, `app/course/page.test.tsx`, `docs/superpowers/plans/2026-12-22-rounds-and-watcher.md`
- Test: none — this task changes comments and prose only, and is verified by the suite still passing.

Two comments in the codebase assert that *"every seeded course currently has platform 'none'"*. That was false when written — 16 of 28 carried a platform — and it was the stated reason for a ruling in plan 3's ledger. The code the ruling produced was right; the reason was wrong.

Leaving a false claim in a comment is worse than leaving none: the next reader trusts it.

- [ ] **Step 1: Remove or correct every comment asserting the platform claim**

`grep -rn "platform 'none'" components app docs` finds them.

- [ ] **Step 2: Add a correction note to plan 3's document**

One paragraph: what the ruling said, what was actually true, and that the resulting code was correct for a different reason — both branches needed the affordance because 11 courses have no booking link, not because no course had a tee sheet.

- [ ] **Step 3: Run the full suite and the production build**

Run: `npx vitest run && npx next build`

- [ ] **Step 4: Commit**

---

## Done when

- `npx vitest run` passes and `npx next build` succeeds.
- `components/course/teeTimes.ts` no longer exists.
- `npm run dev`, open any course: an hour-by-hour strip with temperature, condition and wind, the good window marked, and nothing pressable in it.
- Typing `13:40` records a round at 13:40 — checked in the database, not just on screen — and its calendar invite opens at 1:40pm.
- A course with no website still records a round.
- A time after dusk reports that the round will not finish, and records anyway.
- The home screen still lists every round, the watcher still raises and clears, both calendar exports still open.
- `grep -ri "tee sheet\|open tee times" components app` returns nothing outside the parked availability plan.

## What the rescope leaves undone

- **Availability**, parked with its findings in `docs/superpowers/plans/2026-12-23-live-tee-times.md`.
- **Correcting a bad course record.** Hiding one is the whole answer for now.
- **The sunset model.** Plan 4 of the original sequence is untouched and still wanted; the heuristic ships until it is beaten.
