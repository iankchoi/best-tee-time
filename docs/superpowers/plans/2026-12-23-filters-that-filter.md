# Filters That Filter — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the results screen narrow 187 courses to the handful worth driving to, instantly, with wind finally counting.

**Architecture:** The server stops deciding which courses fit. It returns every course in radius with its playable hours attached; the browser computes the fit and does the hiding, so moving a chip costs no network. Wind becomes an exclusion from the playable day rather than a grade, which is the one form a conditions chip cannot switch off.

**Tech Stack:** TypeScript, React 19, Vitest, Testing Library. No new runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-12-23-weather-first-tee-time-finder-design.md`

## Scope

Plan 2 of 3 in the rescope. **Depends on plan A** — filtering 187 courses is only worth building once 187 courses exist and cost one request.

| Plan | Covers | Status |
|---|---|---|
| A — Every course, one request | 276 courses, batched weather, hidden courses | — |
| **B — this plan** | Wind, client-side filtering, the results screen | — |
| C — The course page | Hour strip, the generated grid's removal | — |

**Not in this plan:** the course page. It keeps its current shape, including the generated tee-time grid, until plan C. This plan may make that grid *shorter* — wind now removes hours from the playable day — which is correct and expected.

## Global Constraints

- **Node 22+**, TypeScript strict.
- **No score.** Filters are thresholds on real figures. Nothing is graded out of anything.
- **Hiding is for courses the weather rules out**, never for weather nobody has. Beyond-horizon and failed-forecast courses are grouped, not hidden.
- **The golfer can always get back.** No filter combination may produce a screen with no way forward.
- **Raw figures stay visible** on every course that is listed.
- **No new CSS classes.** `app/globals.css` already carries `.ccard`, `.tag`, `.tag.ok`, `.tag.none`, `.chip`, `.adjust`, `.adjlabel`, `.sortrow`, `.clist`, `.sample`.
- **Clients never throw.**

## Review Focus

Five conditions no happy path exercises, most likely first.

1. **Every course is filtered out.** Now reachable in one click — "Sunny and dry" on an overcast day hides all 187. A blank screen with no explanation and no way back is the worst outcome in this plan. Pinned to Task 4.
2. **A search past the seven-day horizon.** The day picker offers 21 days. If unknown weather were hidden, every such search would return nothing. Pinned to Tasks 2 and 4.
3. **One course's forecast failed while the rest succeeded.** It is neither a match nor a non-match, and must not be quietly filed as "doesn't fit". Pinned to Tasks 2 and 4.
4. **Narrowing the radius, then widening it again.** One is free and one needs the server; the golfer does both in the same breath while hunting for a usable list. Pinned to Task 4.
5. **A windy day at the loosest conditions setting.** 30mph at "Anything playable" must still remove those hours — this is the case a quality band could not express. Pinned to Task 1.

---

## File Structure

```
lib/search/wind.ts            The wind ceiling and the exclusion
app/api/courses/hidden/route.ts      Hide and un-hide, over HTTP
app/api/search/search.ts      MODIFY: return the day, not a verdict
lib/search/match.ts           Pure: course + prefs → fit, hours, verdict
lib/search/sort.ts            MODIFY: sort over the new row shape
components/results/ResultsView.tsx   MODIFY: filter in the browser, group the rest
components/results/CourseCard.tsx    MODIFY: drop the availability tag
components/wizard/WhatStep.tsx       MODIFY: the copy this plan reverses
```

---

## Task 1: Wind takes hours out of the day

**Files:**
- Create: `lib/search/wind.ts`
- Modify: `app/api/search/search.ts`
- Test: `lib/search/wind.test.ts`, `app/api/search/route.test.ts` (extend)

**Interfaces:**
- Produces:
  ```ts
  /** Above this, the hour is not golf. Deliberately conservative: the point
   *  is to remove the handful of hours nobody would play, not to second-guess
   *  a golfer who does not mind a breeze. */
  const UNPLAYABLE_WIND_MPH = 30;

  function isWindPlayable(hour: HourlyConditions): boolean;
  ```

**Why an exclusion and not a grade.** `Quality` is `0 | 1 | 2 | 3`, and the conditions chip's loosest setting is `minQuality: 0`, which every hour satisfies. A "gale is unplayable" rule expressed as a band would be switched off by exactly the golfer most likely to need it. Removing the hour from the playable day cannot be overridden by a chip, the same way darkness cannot.

- [ ] **Step 1: Write the failing tests**

```ts
test('a calm hour is playable', () => {
  expect(isWindPlayable(hour({ windMph: 8 }))).toBe(true);
});

test('a gale is not', () => {
  expect(isWindPlayable(hour({ windMph: 35 }))).toBe(false);
});

test('the ceiling itself is still playable', () => {
  expect(isWindPlayable(hour({ windMph: UNPLAYABLE_WIND_MPH }))).toBe(true);
});
```

```ts
// route.test.ts — Review focus 5
test('a windy hour is removed from the day even at the loosest conditions', async () => {
  stubWeather(dayWhereAfternoonIsWindy());
  const data = await search({ ...PREFS, minQuality: 0, minTempF: NO_TEMP_FLOOR }, 'distance');
  expect(data.rows[0].qualifyingHours).toBeLessThan(FULL_DAY_HOURS);
});

test('a day with no wind is unaffected', async () => {
  stubWeather(calmDay());
  const data = await search({ ...PREFS, minQuality: 0, minTempF: NO_TEMP_FLOOR }, 'distance');
  expect(data.rows[0].qualifyingHours).toBe(FULL_DAY_HOURS);
});

test('a course whose every hour is windy reports no qualifying hours, not a failure', async () => {
  stubWeather(galeAllDay());
  const data = await search(PREFS, 'distance');
  expect(data.rows[0]).toMatchObject({ status: 'ok', qualifyingHours: 0, fit: null });
});
```

- [ ] **Step 2: Run tests to verify they fail**

- [ ] **Step 3: Implement `isWindPlayable` and apply it inside `playableHours`**

`playableHours` (`app/api/search/search.ts:85`) already trims the day to daylight. Wind joins it there, so every downstream consumer — `bestFitWindow`, `countQualifyingHours`, and plan C's hour strip — inherits it without knowing about wind at all.

- [ ] **Step 4: Run the full suite**

Expected: PASS. Existing quality and fit-window tests are untouched — `qualityOf` does not change.

- [ ] **Step 5: Commit**

---

## Task 2: The search returns the day, not a verdict

**Files:**
- Modify: `app/api/search/search.ts`, `lib/search/sort.ts`
- Test: `app/api/search/route.test.ts` (extend), `lib/search/sort.test.ts` (extend)

**Interfaces:**
- Produces:
  ```ts
  type DayRow = {
    course: Course;
    miles: number;
    /** This course's own forecast outcome. 'beyond-horizon' and
     *  'unavailable' are kept apart: one is weather that does not exist
     *  yet, the other is weather we could not reach. */
    status: 'ok' | 'beyond-horizon' | 'unavailable';
    /** The hours this course can actually be played — daylight and wind
     *  already applied. Empty when status is not 'ok'. Trimmed to the
     *  playable span rather than all 24, which roughly halves the payload. */
    hours: HourlyConditions[];
    highF: number | null;
  };
  ```

`ScoredCourse` — with its server-computed `fit` and `qualifyingHours` — is replaced. Those are now the browser's job, because they change with every chip.

`SearchPrefs` loses `minQuality` and `minTempF`. The server no longer needs them: it returns the day and the browser decides what fits. It keeps `origin`, `radiusMiles` and `date`, which determine *which courses* and *which day* — the two things only the server can answer.

- [ ] **Step 1: Write the failing tests**

```ts
test('a row carries the hours a golfer could play, not the whole day', async () => {
  stubWeather(ordinaryDay());
  const [row] = (await search(PREFS, 'distance')).rows;
  expect(row.hours.length).toBeGreaterThan(0);
  expect(row.hours.length).toBeLessThan(24);
});

test('the search no longer decides what fits', async () => {
  // Two searches differing only in conditions must return identical rows:
  // the server has stopped having an opinion.
  const strict = await search({ ...PREFS }, 'distance');
  const loose = await search({ ...PREFS }, 'distance');
  expect(loose.rows.map((r) => r.course.id)).toEqual(strict.rows.map((r) => r.course.id));
});

// Review focus 2.
test('a day past the horizon returns every course, marked unknown', async () => {
  const data = await search({ ...PREFS, date: FAR_DATE }, 'distance');
  expect(data.rows.length).toBeGreaterThan(0);
  expect(data.rows.every((r) => r.status === 'beyond-horizon')).toBe(true);
  expect(data.rows.every((r) => r.hours.length === 0)).toBe(true);
});

// Review focus 3.
test('a course whose forecast failed is distinguishable from one past the horizon', async () => {
  stubWeatherWithOneFailure('b');
  const data = await search(PREFS, 'distance');
  expect(data.rows.find((r) => r.course.id === 'b')!.status).toBe('unavailable');
});

test('a course with no forecast reports no high rather than zero', async () => {
  stubWeatherWithOneFailure('b');
  expect((await search(PREFS, 'distance')).rows.find((r) => r.course.id === 'b')!.highF).toBeNull();
});
```

```ts
// sort.test.ts
test('sorting works on rows that carry no verdict', () => {
  expect(sortRows([far, near], 'distance').map((r) => r.course.id)).toEqual(['near', 'far']);
});

test('rows with unknown weather sort last whatever the key', () => {
  // They are not bad matches; they are simply not comparable on weather.
  expect(sortRows([unknown, known], 'temperature')[0]).toBe(known);
});
```

- [ ] **Step 2: Run tests to verify they fail**

- [ ] **Step 3: Reshape the row and strip the server's filtering**

- [ ] **Step 4: Move the sort keys that depend on weather onto the new shape**

`sortCourses(rows, key)` becomes `sortRows(rows, key)` — the name went with the `ScoredCourse` type it sorted, and leaving it would have the plans disagreeing about what the function is called.

`hours` and `temperature` sort on figures the row still carries; `rating` and `distance` never needed the forecast. Sorting by qualifying hours moves to the browser with the filtering — the server cannot know it.

- [ ] **Step 5: Run the full suite**

- [ ] **Step 6: Commit**

---

## Task 3: One place that decides what fits

**Files:**
- Create: `lib/search/match.ts`
- Test: `lib/search/match.test.ts`

**Interfaces:**
- Consumes: `DayRow` (Task 2), `bestFitWindow`, `countQualifyingHours`, `Quality`.
- Produces:
  ```ts
  type Verdict = 'fits' | 'does-not-fit' | 'unknown';

  type MatchedRow = DayRow & {
    fit: FitWindow | null;
    qualifyingHours: number;
    verdict: Verdict;
  };

  type Filters = { minQuality: Quality; minTempF: number; maxMiles: number };

  function matchRow(row: DayRow, filters: Filters): MatchedRow;
  function partition(rows: DayRow[], filters: Filters): {
    fits: MatchedRow[];
    doesNotFit: MatchedRow[];
    unknown: MatchedRow[];
  };
  ```

Pure, no React, no network — so the same code could run on either side, and so this task's tests need neither a DOM nor a server.

- [ ] **Step 1: Write the failing tests**

```ts
test('a course with qualifying hours fits', () => {
  expect(matchRow(goodDay(), LOOSE).verdict).toBe('fits');
});

test('a course with no qualifying hours does not', () => {
  expect(matchRow(coldDay(), WARM_ONLY).verdict).toBe('does-not-fit');
});

// Review focus 2 and 3 — the distinction this type exists for.
test('a course past the horizon is unknown, not a non-match', () => {
  expect(matchRow({ ...row(), status: 'beyond-horizon', hours: [] }, LOOSE).verdict).toBe('unknown');
});

test('a course whose forecast failed is unknown, not a non-match', () => {
  expect(matchRow({ ...row(), status: 'unavailable', hours: [] }, LOOSE).verdict).toBe('unknown');
});

test('a course beyond the distance asked for does not fit, whatever its weather', () => {
  expect(matchRow({ ...goodDay(), miles: 40 }, { ...LOOSE, maxMiles: 25 }).verdict).toBe('does-not-fit');
});

test('partition puts every row in exactly one group', () => {
  const rows = [goodDay(), coldDay(), unknownDay()];
  const p = partition(rows, LOOSE);
  expect(p.fits.length + p.doesNotFit.length + p.unknown.length).toBe(3);
});

test('a row that fits still carries its window and its hour count', () => {
  const m = matchRow(goodDay(), LOOSE);
  expect(m.fit).not.toBeNull();
  expect(m.qualifyingHours).toBeGreaterThan(0);
});

test('a row that does not fit still carries its figures, for the group that shows them', () => {
  const m = matchRow(coldDay(), WARM_ONLY);
  expect(m.highF).not.toBeNull();
  expect(m.hours.length).toBeGreaterThan(0);
});
```

- [ ] **Step 2: Run tests to verify they fail**

- [ ] **Step 3: Implement `matchRow` and `partition`**

- [ ] **Step 4: Run tests to verify they pass**

- [ ] **Step 5: Commit**

---

## Task 4: The results screen hides, instantly

**Files:**
- Modify: `components/results/ResultsView.tsx`
- Test: `app/results/page.test.tsx` (rewrite the chip tests)

**Interfaces:**
- Consumes: `partition`, `Filters` (Task 3).

**What is retired.** `refetch`, the `AbortController` and the monotonic request-id guard all go. They existed because every chip change was a round trip; conditions, temperature and *narrowing* distance no longer are. **Widening the radius still re-fetches** — that is a genuinely different set of courses — so the server call and its stale-response guard survive for that one control.

- [ ] **Step 1: Write the failing tests**

```ts
test('courses that do not fit are not in the list', () => {
  renderResults(mixedRows());
  expect(screen.getAllByRole('article')).toHaveLength(FITTING_COUNT);
});

test('the count line reconciles with what is on screen', () => {
  renderResults(mixedRows());   // 9 in radius, 4 fit
  expect(screen.getByText(/9 within 25 miles/)).toBeInTheDocument();
  expect(screen.getByText(/4 fit/)).toBeInTheDocument();
});

test('tightening the conditions does not go back to the server', async () => {
  const spy = vi.fn();
  vi.stubGlobal('fetch', spy);
  renderResults(mixedRows());
  await userEvent.click(screen.getByRole('button', { name: /sunny and dry/i }));
  expect(spy).not.toHaveBeenCalled();
});

test('tightening the conditions shortens the list', async () => {
  renderResults(mixedRows());
  const before = screen.getAllByRole('article').length;
  await userEvent.click(screen.getByRole('button', { name: /sunny and dry/i }));
  expect(screen.getAllByRole('article').length).toBeLessThan(before);
});

// Review focus 1 — reachable in one click.
test('filtering everything out explains itself rather than going blank', async () => {
  renderResults(overcastRows());
  await userEvent.click(screen.getByRole('button', { name: /sunny and dry/i }));
  expect(screen.queryAllByRole('article')).toHaveLength(0);
  expect(screen.getByText(/none of the \d+ .* fit/i)).toBeInTheDocument();
});

test('and the way back is still on screen', async () => {
  renderResults(overcastRows());
  await userEvent.click(screen.getByRole('button', { name: /sunny and dry/i }));
  expect(screen.getByRole('button', { name: /anything playable/i })).toBeEnabled();
});

test('the courses that did not fit can be shown', async () => {
  renderResults(mixedRows());
  await userEvent.click(screen.getByRole('button', { name: /didn.t fit/i }));
  expect(screen.getAllByRole('article').length).toBe(TOTAL_COUNT);
});

// Review focus 2.
test('a day past the horizon lists every course under weather not known yet', () => {
  renderResults(beyondHorizonRows());
  expect(screen.getByText(/not known yet/i)).toBeInTheDocument();
  expect(screen.queryByText(/none of the/i)).toBeNull();
});

// Review focus 3.
test('a course whose forecast failed is not filed under did not fit', () => {
  renderResults(oneFailedRow());
  expect(within(screen.getByTestId('unknown-group')).getAllByRole('article')).toHaveLength(1);
});

// Review focus 4.
test('narrowing the radius is instant; widening asks the server', async () => {
  const spy = stubSearchFetch();
  renderResults(mixedRows());          // rendered at 25 miles
  await userEvent.click(screen.getByRole('button', { name: /10 mi/ }));
  expect(spy).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: /50 mi/ }));
  expect(spy).toHaveBeenCalledTimes(1);
});

test('a failed widen keeps the list that was already there', async () => {
  stubSearchFetchFailure();
  renderResults(mixedRows());
  await userEvent.click(screen.getByRole('button', { name: /50 mi/ }));
  expect(await screen.findByText(/couldn.t/i)).toBeInTheDocument();
  expect(screen.getAllByRole('article').length).toBeGreaterThan(0);
});

test('sorting by good hours puts the best day first', async () => {
  renderResults(mixedRows());
  await userEvent.selectOptions(screen.getByLabelText(/sort/i), 'hours');
  const names = screen.getAllByRole('article').map((a) => a.textContent);
  expect(names[0]).toContain(MOST_HOURS_COURSE);
});
```

- [ ] **Step 2: Run tests to verify they fail**

- [ ] **Step 3: Filter in the browser and render the three groups**

Matches first. Below them, two collapsed disclosures: the courses that did not fit, and the courses whose weather is not known yet. The second is absent when empty — on an ordinary search inside the horizon it always is.

- [ ] **Step 4: Keep the server call for widening only**

- [ ] **Step 5: Run the full suite**

- [ ] **Step 6: Commit**

---

## Task 5: Hiding a course you do not want to see

**Files:**
- Create: `app/api/courses/hidden/route.ts`
- Modify: `components/results/CourseCard.tsx`, `components/results/ResultsView.tsx`
- Test: `app/api/courses/hidden/route.test.ts`, `app/results/page.test.tsx` (extend)

**Interfaces:**
- Consumes: `hideCourse`, `unhideCourse`, `hiddenCourseIds` from `lib/courses/hidden.ts` (plan A), `ensureDb`.
- Produces: `POST /api/courses/hidden` `{ courseId, hidden }` → `{ ok: true }`.

**Added after the plan was written, at the author's request.** Plan A built the store and taught the search to honour it, but nothing in the app can hide anything — so the directory's known-bad records (a semi-private that does not take public play, a driving range listed as a course, anything the source still gets wrong at 248 records) have a stated mitigation and no way to use it. The results screen is where you notice such a course, so that is where the control goes.

Hiding is **not** a filter. A filter answers "not today"; hiding answers "not ever, this record is wrong". So a hidden course does not appear in the "didn't fit" group — it is gone from the screen, with a count at the foot of the list as the way back.

- [ ] **Step 1: Write the failing tests**

```ts
// route
test('hiding a course sticks', async () => {
  expect((await post({ courseId: 'george-wright-golf-course', hidden: true })).status).toBe(200);
  expect(hiddenCourseIds().has('george-wright-golf-course')).toBe(true);
});

test('un-hiding brings it back', async () => {
  await post({ courseId: 'x', hidden: true });
  await post({ courseId: 'x', hidden: false });
  expect(hiddenCourseIds().has('x')).toBe(false);
});

test('a course this app has never heard of is rejected', async () => {
  expect((await post({ courseId: 'not-a-course', hidden: true })).status).toBe(400);
});

test('a malformed body is rejected rather than throwing', async () => {
  expect((await postRaw('not json')).status).toBe(400);
});

test('nothing is written when validation fails', async () => {
  await post({ courseId: 'not-a-course', hidden: true });
  expect(hiddenCourseIds().size).toBe(0);
});
```

```ts
// results screen
test('each course offers a way to hide it', () => {
  renderResults(mixedRows());
  expect(screen.getAllByRole('button', { name: /hide/i }).length).toBeGreaterThan(0);
});

test('hiding a course removes it from the list at once', async () => {
  stubFetchOk();
  renderResults(mixedRows());
  const before = screen.getAllByRole('article').length;
  await userEvent.click(screen.getAllByRole('button', { name: /hide/i })[0]);
  expect(screen.getAllByRole('article').length).toBe(before - 1);
});

test('hiding tells the server, so it stays hidden next search', async () => {
  const spy = stubFetchOk();
  renderResults(mixedRows());
  await userEvent.click(screen.getAllByRole('button', { name: /hide/i })[0]);
  expect(spy.mock.calls[0][0]).toContain('/api/courses/hidden');
});

test('a hidden course is not in the didn\'t-fit group either', async () => {
  // Hiding says "this record is wrong", not "not today".
  stubFetchOk();
  renderResults(mixedRows());
  const name = within(screen.getAllByRole('article')[0]).getByRole('link').textContent;
  await userEvent.click(screen.getAllByRole('button', { name: /hide/i })[0]);
  await userEvent.click(screen.getByRole('button', { name: /didn.t fit/i }));
  expect(screen.queryByText(name!)).toBeNull();
});

test('the count of hidden courses is the way back', async () => {
  stubFetchOk();
  renderResults(mixedRows());
  await userEvent.click(screen.getAllByRole('button', { name: /hide/i })[0]);
  expect(screen.getByText(/1 hidden/i)).toBeInTheDocument();
});

test('a failed hide says so and leaves the course listed', async () => {
  stubFetchFailure();
  renderResults(mixedRows());
  const before = screen.getAllByRole('article').length;
  await userEvent.click(screen.getAllByRole('button', { name: /hide/i })[0]);
  expect(await screen.findByText(/couldn.t hide/i)).toBeInTheDocument();
  expect(screen.getAllByRole('article').length).toBe(before);
});
```

- [ ] **Step 2: Run tests to verify they fail**

- [ ] **Step 3: Implement the route**

Validate `courseId` against the directory before writing, matching `app/api/rounds/route.ts`.

- [ ] **Step 4: Add the control to the card and the count to the list**

Reuse `.linkbtn`; no new classes. Unlike dismissing an alert, hiding is **not** optimistic — a failed hide must leave the course on screen, because a course that vanishes locally and reappears next search is worse than one that never vanished.

- [ ] **Step 5: Run the full suite**

- [ ] **Step 6: Commit**

---

## Task 6: The copy stops describing the old behaviour

**Files:**
- Modify: `components/wizard/WhatStep.tsx`, `components/results/CourseCard.tsx`
- Test: `app/search/page.test.tsx`, `app/results/page.test.tsx` (extend)

**Two things on screen still describe an app that no longer exists.** The conditions step reads *"This marks tee times rather than hiding courses."* — the exact sentence this plan reverses. And every course card carries a **"Tee times" / "No tee sheet"** tag, which is availability by implication and is the thing the rescope exists to remove.

- [ ] **Step 1: Write the failing tests**

```ts
// search
test('the conditions step does not promise that nothing will be hidden', () => {
  renderWizardAtConditions();
  expect(screen.queryByText(/marks tee times/i)).toBeNull();
});

test('it says what the filter actually does', () => {
  renderWizardAtConditions();
  expect(screen.getByText(/hide|only show|narrow/i)).toBeInTheDocument();
});
```

```ts
// results
test('a course card makes no claim about tee times', () => {
  renderResults(mixedRows());
  const card = screen.getAllByRole('article')[0];
  expect(within(card).queryByText(/tee sheet|tee times/i)).toBeNull();
});

test('a card still shows the figures the golfer judges on', () => {
  renderResults(mixedRows());
  const card = screen.getAllByRole('article')[0];
  expect(within(card).getByText(/\d+°/)).toBeInTheDocument();
  expect(within(card).getByText(/fits/i)).toBeInTheDocument();
  expect(within(card).getByText(/\d+ mi/)).toBeInTheDocument();
});
```

- [ ] **Step 2: Run tests to verify they fail**

- [ ] **Step 3: Rewrite the subtitle and delete the availability tag**

- [ ] **Step 4: Run the full suite and the production build**

Run: `npx vitest run && npx next build`

- [ ] **Step 5: Commit**

---

## Done when

- `npx vitest run` passes and `npx next build` succeeds.
- `npm run dev`, search 50 miles from Concord on a mixed day: a short list of courses that fit, with the rest folded away below.
- Clicking through the three conditions settings re-sorts and re-sizes the list with **no network request** in the dev-server log.
- Setting conditions no course can meet gives a sentence explaining it and a chip to loosen, never a blank page.
- Searching a day two weeks out lists every course under "weather not known yet" rather than nothing.
- Dragging the radius down is instant; dragging it up fetches once.
- Nothing anywhere on the results screen mentions tee times.
- Hiding a course removes it from the list and from the didn't-fit group, survives a reload, and can be undone from the count at the foot of the list.

## Deliberately left for plan C

The course page still shows its generated tee-time grid. Wind will have made it shorter, which is correct. Replacing it with the hour strip, and moving round recording to minute precision, is plan C.
