# Weather-First Tee Time Finder — Design

**Supersedes** `2026-12-21-weather-aware-tee-time-finder-design.md`. That document's Intent, Goals, Constraints and Screens are replaced by this one. What it says about **rounds, the watcher and calendar export still stands** — plans 1 and 3 were built from it and ship as they are, with one correction noted under "What actually breaks". Its **sunset-quality model does not**: see "The sunset is a time, not a forecast" below.

The single change that drives everything else: **the app stops trying to show which tee times are open.**

---

## Intent

Weather in Massachusetts is hyperlocal. Inside the hour's drive a golfer will happily make, it can be raining at one course and clear at another. Nobody checks course by course, because checking thirty courses by hand is tedious enough that you just go to your usual one and take what you get.

This app does that checking. You say where you're starting from, how far you'd drive, which day you're playing and what you'll put up with. It tells you which courses actually match, and at what hour of that day.

Then it gets out of the way: a link to the course's own site, where you book it yourself.

### Why this is a change

The previous design promised **actual open tee times**, read from each course's booking platform. Three findings killed that promise:

- **Coverage caps out around two thirds and falls as the directory grows.** 18 of 28 seeded courses answer on TeeItUp. At 276 courses the same 18 is 7%.
- **Every path is undocumented or gated.** The reachable one is the private API behind a booking page that already blocks scripted access to itself. The documented alternatives — GolfNow's affiliate API, Lightspeed, foreUP — are all manual-approval, no self-service.
- **Each platform is a separate integration.** Six courses sampled used four different systems, one of which was a municipal parks department's booking software.

Availability is the part of this problem everybody does badly. Weather comparison across a drive radius is the part nobody does at all. The app now does only the second.

**Availability work is parked, not abandoned.** The findings — the working endpoint, the 18 verified course aliases, the measured coverage — are kept in `docs/superpowers/plans/2026-12-23-live-tee-times.md`. If GolfNow approves an affiliate key, availability returns as a layer on top of this design.

### What the golfer gets, in order

1. **Which courses match, on the day you're playing.** Filtered, not labelled.
2. **Which hours at that course are the good ones**, with the day's figures hour by hour.
3. **How many holes you'd finish before dark** from any start time.
4. **A link to book**, and a way to tell the app what you booked so it can watch the weather for you.

---

## Goals

- Cover **every publicly bookable course in Massachusetts** — 276, against 28 today.
- Make the day's **weather the thing you search on**, with filters that genuinely narrow the list.
- Keep **raw figures visible** at every step. The golfer judges; the app reports.
- Keep the **round watcher** working exactly as it does now.
- Stay a **local, personal tool** with no accounts beyond a Google Places key.

## Non-goals

- Showing which tee times are open, or booking one.
- Covering states beyond Massachusetts.
- Serving anyone but the author.
- Predicting weather. The app reads a forecast; it does not produce one.
- Being right about course details the data source gets wrong. It reports what it has and says when it has nothing.

## Anti-goals

- **A score.** No 0–100, no stars, no "A−". The author said it plainly: *"I'd rather see the raw numbers and infer it myself."* A filter is a threshold on real data and is fine. A score is a judgment that hides its inputs and is not.
- **A wall of results.** Seventy courses with labels saying which ones don't fit is the single-screen version of this app that was already rejected once.
- **Invented data.** A plausible-looking slope rating is worse than a blank one. Missing stays `null`.
- **Alert fatigue.** The watcher speaks for rain and a big temperature swing, and otherwise stays silent.
- **Claiming to know what's open** — including by implication. A generated grid of tee times that reads as availability is the thing this revision exists to remove.

---

## Constraints

### Course data comes from an open source and will contain errors

[OpenGolfAPI](https://opengolfapi.org/) serves 413 Massachusetts courses with no API key. Licence is ODbL-1.0 — commercial use allowed, **attribution required**.

**276 are publicly playable with coordinates.** Coordinates are non-negotiable; the entire app is "what is the weather *there*". The rest are private and excluded.

It is community-derived, from OpenStreetMap plus public records. Some "Semi-Private" entries will not take public play; some coordinates will be off; some ratings will be stale. Measured gaps across the 276: **11 have no website at all**, 3 have no par. The phone numbers are malformed and are not ingested.

The app therefore needs a way for the author to hide a course he finds is wrong.

### The data arrives from three endpoints, not one

| Field | Endpoint | Cost |
|---|---|---|
| name, coordinates, city, type, par, website | `/v1/courses/search?state=MA` | one call, 413 courses |
| **holes**, address, hole-by-hole scorecard | `/v1/courses/{id}` | one call **per course** |
| slope, course rating, yardage (per tee) | `/v1/courses/{id}/tees` | one call **per course** |

`holes` is required and load-bearing — holes-before-dark is item 3 of what the golfer gets — and it is **not** in the bulk listing. Ingest is a build-time script making roughly 550 calls with retry and resume, not a single fetch.

### The forecast is cheap at this scale — but the current client cannot do it

A single Open-Meteo request accepts many coordinates at once: **200 courses, seven days of hourly data including wind, 0.64 seconds, 1.4 MB.** Measured.

**That measurement describes a client this app does not have.** `lib/weather/open-meteo.ts` builds a single-location URL and its parser rejects the multi-location response outright. Today a 50-mile search fires one HTTP request per course — 187 of them — which is both slow and close to Open-Meteo's free-tier rate ceiling.

So the scale conclusion holds (nothing needs precomputing or a scheduled job) **only after the weather client is rewritten to batch coordinates.** That rewrite is required work, not an optimisation.

### Forecast snapshots stop being nearly free

`recordSnapshot` inserts a full day's forecast per course per search, with no dedupe and no index. At 28 courses that was negligible. At a 50-mile radius it is 187 rows and roughly 470KB **per search**, forever. Snapshot writes must be deduped per course, target date and day, or the database grows without bound.

### Forecast skill still runs out at seven days

Unchanged. Beyond seven days the app says it does not know rather than showing a number. **This now collides with hiding** — see the decision below.

### Wind is already paid for and currently thrown away

The app fetches `windMph` for every hour and no code reads it. Quality is computed from rain and cloud only, so a calm overcast morning currently grades *worse* than a 25mph sunny one. For golf that is backwards.

### The sunset is a time, not a forecast

Sunset **time** stays, and does real work: it sets the end of the playable day and answers "how many holes before dark". It is computed from the course's own coordinates and needs no weather at all.

Sunset **quality** is gone. Predicting whether an evening will be a colourful one meant scoring cloud cover at the origin and three sample points to the west — four extra forecast requests per search — to produce a sentence the golfer could not act on. It never ranked a course, never changed which hours were playable, and was an invented heuristic rather than anything a provider reports. The app does not guess at it.

---

## Approaches

### 1 — Server filters, browser re-fetches on every change

The existing architecture, extended. Every chip change is a round trip. Smallest change, rejected because the core activity has changed: with filters that hide, the golfer adjusts them repeatedly to get a useful list, and ~0.6s per adjustment turns exploring into waiting.

### 2 — Server fetches once, the browser filters — **chosen**

The server returns every course in radius with its day's conditions attached — about 200KB at the default 25-mile radius, ~500KB at 50 miles, ~70KB gzipped either way. Filtering happens in the browser with no network at all.

Costs more client-side code and retires plan 1's refetch-and-guard logic. Buys an interaction where conditions can be slid around and the list responds immediately — which is now the main thing the screen is for.

### 3 — Precompute all 276 forecasts into the database on a schedule

Rejected twice over: it needs a background job, deliberately refused for the watcher, and the batched-request measurement means it buys nothing.

---

## Decisions

### Made by the author

- **You already know which day you are playing.** Searches stay single-day. The app answers *"Saturday — which course, and what hour?"*
- **Good weather is dry, calm and clear.** Plus warm enough, which stays a separate control because what counts as too cold is personal and seasonal.
- **Every publicly bookable course in Massachusetts**, not a curated subset.
- **Filters hide.** A course that does not match is out of the list, not in it wearing a label.
- **Availability is parked**, with its findings kept.
- **The browser does the filtering** (approach 2).
- **Rounds are recorded to the minute, not the hour.** The hour strip tells you when the weather is good; you then enter the tee time you actually booked. Reason: real tee times are at 7:40, not 7:00, and an hour-rounded round would put every calendar invite up to 59 minutes wrong and point the watcher at the wrong hours.
- **The author will obtain a Google Places key**, so the course photo and star rating stay on the page. Ingest gains a place-id lookup step per course.

### Claude's calls — flagged, correct freely

- **Wind excludes an hour from play; it does not join the quality grade.** An hour above the wind ceiling is dropped from the playable day entirely, the way hours after dark already are. Reason: `Quality` is `0|1|2|3` with 0 as the floor, and the conditions chip's loosest setting accepts quality 0 — so a "gale is unplayable" rule expressed as a band would be silently switched off by the very golfer most likely to need it. Exclusion cannot be overridden by a chip. Exact ceilings are the builder's; start conservative.
- **Unknown weather is not the same as a bad match.** Courses whose forecast is beyond the horizon or whose fetch failed are **not hidden** — they appear in a separate group below the matches, labelled for what they are. Reason: the day picker offers 21 days on purpose, and hiding everything unknown would make any search past a week return an empty screen. Hiding is for courses the weather rules out, not for weather nobody has.
- **Course ids stay slugs.** The ingest maps OpenGolfAPI's UUIDs onto readable slugs, with an explicit mapping for the 28 existing records. Reason: `round.course_id` and `forecast_snapshot.course_id` are bare text with no foreign key, and a changed id makes an already-booked round **silently vanish** from the home screen and the watcher — no error, no warning.
- **The distance chip narrows instantly; widening re-fetches.** The server returns courses out to the radius you asked for; dragging the slider down filters client-side, dragging it up goes back to the server. Reason: narrowing is the common move and should be free.
- **Hiding a course is the whole answer for now; correcting one is not in scope.** Reason: an overrides layer is substantial work and the author has not yet used the directory enough to know what needs correcting.
- **Semi-private courses are included and marked**, along with `Public/Resort`. 276 rather than 273.
- **One tee supplies the course numbers** — the middle (white) set, falling back to the longest available. Note the source returns *gendered* rows with different ratings for identical yardage; the men's row is used, and that choice should be visible to the author.
- **The aerial and map drawings stay.** They are drawn in code and need no data source, unlike the photo.
- **Missing numbers stay `null`.** Carried forward and now load-bearing.
- **Forecast snapshots keep being recorded**, deduped per course and target date and day.
- **The results card's "Tee times / No tee sheet" tag is removed.** It is availability by implication.

### What actually breaks, and must be rebuilt

The previous design's claim that the course page merely loses a grid is wrong, and the code comments asserting *"every seeded course has platform 'none'"* are **false**: 16 of the 28 seeded courses carry a platform (15 Chronogolf, 1 GolfNow) and take the tee-sheet branch. Removing the grid therefore deletes the round-recording path for a **majority** of today's courses, not a minority.

Consequently:

- `CourseView` loses its `platform` branch entirely. The hand-entered tee time becomes the single recording control for every course, which is also what the minute-precision decision requires.
- With no booking link at 11 courses, `Course.bookingUrl` becomes nullable and "I booked this" can no longer be gated on having followed a link.
- `components/course/teeTimes.ts` and its tests are deleted; the hour strip replaces them.
- Eight tests in `app/course/page.test.tsx` assert the generated grid and are rewritten.
- The quality and fit-window tests change when wind enters.
- The results-screen chip tests change when refetching retires.

Also corrected from the previous design: **"every number was checked against a published scorecard" overstated it.** 21 of the 28 records have par, yardage, slope and rating all `null`. Seven carry numbers, and those were verified. There is far less hand-verified data to protect than the reconciliation question implied.

### What the screens become

**Home — "Your rounds".** Unchanged.

**Preferences — four steps.** Unchanged in shape. The conditions step's subtitle currently reads *"This marks tee times rather than hiding courses"* and must be rewritten, since this revision reverses exactly that.

**Results — "Courses that fit".** The screen that changes most.

- Only matching courses are listed. A line above reports what was filtered: *"43 within 50 miles. 12 fit."*
- Below the matches, two collapsed groups: the courses that did not fit, and the courses whose weather is not known yet.
- Chips for distance, conditions and temperature, filtering instantly.
- Each course shows name, distance, the day's high, the window that fits, and how many hours qualify.
- Default sort becomes most-qualifying-hours-first. On a uniformly good day most courses tie at the full playable span and ties break on distance — which is the right answer on such a day. The sort earns its keep on mixed days, which is when the app does too.

**Course — the day, hour by hour.**

- Left: photo, aerial and map drawings, star rating, par/slope/rating/yardage.
- Right: an **hour-by-hour strip** from first light to dusk — temperature, condition and wind per hour, with the qualifying run marked.
- Holes you would finish before dark from a chosen start time.
- A link to the course's site, and a tee-time field to record what you booked.

### The hour strip

The one genuinely new piece of interface, and the app's answer to "what time should I play?"

It shows every hour the course is playable in daylight, each with its own figures, marked as qualifying or not against what the golfer asked for. The contiguous qualifying run is called out, since that is what the search is on.

It is **informational**. Recording a round goes through the tee-time field, to the minute.

---

## What's left to the builder

- Exact wind ceiling for excluding an hour.
- Ingest script structure: ~550 calls with retry and resume, the Places place-id lookup, the UUID→slug mapping, and how it is re-run.
- Whether the 28 existing records' hand-entered values win over ingested ones, field by field.
- The hour strip's visual form.
- Client-side filtering mechanics, and what `ScoredCourse` and `SearchPrefs` become when filtering moves.
- Snapshot dedupe key and index.
- Where the ODbL attribution appears.
- Pace-of-play defaults. Unchanged, still open.
- How a hidden course is un-hidden.
- Whether the results screen caps how many it lists.

## Open questions

- **Semi-private courses that do not take public play.** The data cannot distinguish them; hiding is the mitigation. If the proportion is high the directory will feel unreliable before it is pruned.
- **Whether 276 courses makes a 50-mile search useful or overwhelming**, even with hiding. The filters are the bet. If it is still too many, the next move is a cap or a tighter default radius — not a score.
- **Place-id match quality.** Looking up 276 courses in Google Places by name and location will mismatch some. Unknown until run.

---

## Summary

A local website that answers one question well: *given where I am, how far I'd drive, the day I'm playing and what I'll put up with — which Massachusetts course has the best weather, and at what hour?* It covers every publicly bookable course in the state, filters rather than labels, shows raw figures rather than scores, and links out to the course to book. It then stays quiet until rain or cold shows up for a round already booked.

It no longer claims to know which tee times are open, because it never reliably could.
