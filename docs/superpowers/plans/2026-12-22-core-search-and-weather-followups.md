# Core Search and Weather — Follow-ups

Carried out of the execution ledger for plan 1 (`2026-12-22-core-search-and-weather.md`)
so the actionable items survive. Everything here was raised by a review, triaged,
and deliberately deferred — none of it is unknown.

Branch state at hand-off: **140 tests passing, `next build` clean, 31 commits.**

---

## 1. The blocker — needs you, not another agent

**The course directory is a stub.** Plan 1 cannot demonstrate its own "Done when" until this is fixed:

- **All 28 courses have `placeId: null`**, so every Google Places path — the photo, the star rating, the proxy route — is unreachable *even with a valid API key*.
- **`par` is null on 21 of 28, `slope` on 22 of 28.** Of the 12 courses within 25 miles of Concord, exactly one has any course numbers.
- **The directory holds 28 courses against the spec's ~150**, and it is clustered: a 10-mile radius from Concord returns zero courses, while the wizard's slider starts at 5 miles.

This was deliberately *not* automated. Task 1 shipped a fabricated slope of 136 for a course whose published slope is 125, and a review caught it; filling 28 place ids and dozens of missing ratings without a key to verify against would repeat that failure at scale. It needs `GOOGLE_PLACES_API_KEY` and a data pass.

**Do this first**, because one exercise closes four open items at once: the directory gap, the real Places photo-name shape (see §2), per-photo attribution terms, and whether the Places client works at all.

### Two things waiting on that key

- **`lib/places/client.ts` interpolates `placeId` into the Place Details URL without `encodeURIComponent`.** Harmless while every id is null; a place id containing a URL-special character would produce a malformed request and a silently photo-less course. Fix when you populate the ids.
- **The photo proxy validates resource names by shape** (four segments, `places`/`photos` positioned, no `..`). It should accept any real name, but nobody could confirm the real shape without a key. If a photo fails to load, check this first.

---

## 2. Defects in the plan, not the implementation

The final reviewer traced three findings to the plan. Worth correcting when drafting plan 2:

1. **The radius chip's preset buttons** (`10/25/50/75`) are mandated by a plan test, and contradict both the spec ("dragging the distance slider adds and removes courses as you drag") and the mockup, which reuses the wizard's 5–75 slider. A user who chose 40 miles opens the chip and sees four buttons, none of them 40.
2. **Task 11's chip enumeration omits the "when" chip.** The mockup has six chips including the day; the implementation ships three. The day is the most consequential choice in the app and currently can only be changed by walking back through the wizard.
3. **Task 12 specifies the tee-time grid as "holes-before-dark on each"** with no temperature, which silently dropped the spec's hour-level marking. The fix wave restored it, but the plan text still reads the old way.

---

## 3. Deferred, with reasons

Triaged by the whole-branch review as safe to wait:

| Item | Why it waits |
|---|---|
| Two `http://` booking URLs | External links from localhost; confirm those sites support TLS first |
| `coursesData as Course[]` unchecked assertion | `directory.test.ts` already catches implausible numbers |
| `acos` domain guard in `sun.ts` | Unreachable at Massachusetts latitudes |
| Host-timezone assumption in `sunTimes` | Documented in-code, pinned in tests, genuinely local-only app |
| `julianDate` uses the UTC calendar day | Not reachable from any caller; fix alongside a shared date helper |
| Fit-window edge tests (empty / single / all-24) | Behaviour verified by hand, nothing depends on it |
| "Clear everywhere" and "overcast west" share a tier | The note's wording covers both honestly; finer tiers are tuning |
| `aria-pressed` vs `radiogroup` semantics | Carried from the mockup, works with assistive tech, cross-cutting |
| Count line omits "N more sit further out" | `totalInRadius` is computed and never rendered |
| `README.md` is untouched `create-next-app` boilerplate | Claims next/font and Geist, and says "Deploy on Vercel" against an explicit non-goal |
| No caching or rate-limiting | Each search is `courses + 4` Open-Meteo calls, repeated per chip change. Fine at 28 courses, not at ~150 (free tier is 600/min) |
| No sunrise function | `PLAYABLE_START_HOUR = 6` stands in for it, and clips genuine early-summer play (June sunrise ≈ 05:10) |
| Server page modules untested | `parsePrefs`, `parseDayPrefs`, `ensureDb`, `notFound()` are the only glue with no test |
| Open-Meteo request URL unpinned by any test | Dropping `temperature_unit=fahrenheit` would ship Celsius labelled °F with a green suite |

Five further nits were parked after the final fix wave: the "skip" button bypasses the new origin gate for pre-existing localStorage; `sunsetHeading` reads the clock instead of its `now` prop; the course page still passes the search-wide weather status rather than the row's; a doc comment references a deleted constant; and the fit window and slot grid round "now" by different rules.

---

## 4. Unassigned spec surfaces

Present in the spec or mockup, owned by no plan. Assign before plan 2 starts, or they resurface as bugs:

- Real aerial and map tiles (currently honest, labelled schematics)
- The played-before flag on result cards (`.flagmark` CSS is ported and unused — needs booking history from plan 3)
- Statewide directory coverage
- The "when" chip and the radius slider (see §2)
