# Weather-Aware Tee Time Finder — Design

**Date:** 2026-12-21
**Status:** For approval

---

## Intent

Weather is hyperlocal. Golfers are not.

A golfer will happily drive 30–60 minutes for a round. Inside that radius, conditions genuinely diverge — rain clips the north side while the south stays dry, one course sits under cloud while another gets full sun. The information to exploit that already exists, but acting on it means checking a weather app course by course, cross-referencing each against whatever tee times are open, and doing it fast enough to still get a slot. Nobody does that. So people book the nearest or the habitual course and eat whatever weather shows up.

This app collapses that comparison into one decision.

Two features extend the same idea into time rather than space:

- **Daylight.** Given a tee time and a course, how many holes can you actually finish before the light goes? Deterministic and exact at any booking horizon.
- **Sunset quality.** Not when the sun sets, but whether it'll be a *good* one — worth staying out for, worth taking a later slot to catch.

## Who it's for

One user: the author. A personal tool, not a product. That decision is load-bearing — see Constraints.

## Goals

1. **Choose.** Say where you are, how far you'd drive, which day you want to play, and what you want to play in. Get back the courses that fit, with open tee times where they're readable.
2. **Decide.** On one course page, see what the course is and what the day looks like, then pick a time.
3. **Keep.** Add the round to your calendar and invite your group.
4. **Watch.** Once booked, get told only when something material changes about that round.
5. **Sunset.** When an evening is going to be worth staying out for, say so.

## Non-goals

- **Serving anyone but the author.** No accounts, no signup, no multi-tenancy.
- **Running in the cloud.** Local only — see Approaches.
- **Phone access.** A desk tool, used on the Mac in a browser. Layouts stack below ~880px but phones are not the target.
- **Push notifications, SMS, or email alerts.** Alerts appear in the site.
- **Booking inside the app.** *Claude's call:* surface the open slot, deep-link to the platform's own booking page. Completing a transaction programmatically raises the ToS stakes and the blast radius of a bug, and buys one tap.
- **Hosting review text.** Star rating and count only — see Constraints.
- **Course policies.** Dress code, cart rules, pace. *Dropped by the author* — each course publishes these only on its own site, so it's a scrape that quietly rots.
- **Being a weather app.** No radar loops, no ten-day outlooks.

## Anti-goals

Things that would make this a failure even if it technically worked:

- **Alert fatigue.** Silence is the default state. Only rain appearing and large temperature swings interrupt. Cloud-cover changes and sunset quality never do.
- **False precision.** A sunset score out of 100 implies accuracy the physics cannot support. Every forecast-derived claim carries its horizon honestly.
- **An endless bot-detection arms race.** If keeping availability working becomes the main engineering activity, the project has failed at its purpose.
- **Blocking the useful part behind the hard part.** Weather and daylight need no credentials and must never wait on availability work.
- **Too much on screen at once.** The first design put every filter, every course, and every hour in one view and was abandoned for that reason.

## Constraints

### No public tee time API exists

Every path to availability is gated:

- **GolfNow** has an affiliate API covering search, availability and reservations. Manually approved; requires being an account holder.
- **Lightspeed / Chronogolf** has a documented Partner API. Not publicly available, no self-service portal, credentials provisioned by hand after an application that asks you to evidence customer demand.
- **foreUP** is the same shape.
- Course operators frequently cannot get API access to their own tee sheets.

What works in practice is adapters modeled on the private APIs behind each platform's booking pages, authenticated with the user's own login. [jleboube/teetime-search](https://github.com/jleboube/teetime-search) is a working example covering foreUP, Chronogolf/Lightspeed and Teesnap.

**This is why the personal-tool decision is load-bearing.** Automating with your own credentials from your own machine is a ToS gray area the author accepts for himself. Doing it for strangers is a different legal posture and would force the partner-agreement path.

### Statewide coverage collides with per-course logins

Massachusetts has roughly 250 courses, perhaps 150 public. But foreUP, Chronogolf and Teesnap deploy **per course** — an account at one does not work at another. Full statewide availability would mean registering at every public course in the state.

Only **GolfNow**, as an aggregator, covers broad swaths of Massachusetts public golf from a single login. It is also the most aggressively bot-protected target of the group. This drives the staging strategy below.

### Forecast skill varies by quantity and horizon

| Signal | At 7 days | At 3–4 days | At 1–2 days |
|---|---|---|---|
| Precipitation | weak | **good** | strong |
| Cloud cover | weak | moderate | good |
| Temperature | moderate | good | strong |
| Sunset quality | unusable | unusable | **usable** |
| Daylight / sunset time | **exact** | **exact** | **exact** |

Daylight is astronomy, not meteorology — exact at any range, and quietly the most trustworthy output in the app.

### Booking runs further ahead than weather does

**Booking is unbounded; weather stops at 7 days.** If a course opens its tee sheet 60 days out, the app shows those times. But point forecasts for rain and cloud hold up for roughly five to seven days, and past that the ensemble spread swamps the signal — a twelve-day "forecast" describes mid-April in eastern Massachusetts, not that Thursday.

The failure this avoids is specific and quiet. This app exists because weather differs across a 40-mile radius; the models cannot resolve that difference at ten days out, so every course converges on the same regional smear. A long-range search would return a flat list where nothing distinguishes anything, while still looking perfectly functional.

So beyond 7 days the app shows availability and says the weather is not yet known. It does not rank by conditions out there, and the conditions filter has nothing to act on — past a week it is a plain tee time finder, which is honest about what it can do.

### Sunsets barely vary across a drive radius

The colour of a sunset comes from conditions along a light path running 100–200 km west. Two courses 25 miles apart share most of that path, so when the sky is lit, both usually get it.

What varies at drive-radius scale is whether you can **see** it — a low overcast over one course and not another. **Therefore the sunset is a property of the evening, not of a course.** It is one call for the whole radius, surfaced as a note, never as a per-course tiebreaker.

### Photos and ratings are licensed, not free

- **Photos:** Google's Places Photo endpoint serves them legitimately with a key, a free tier and an attribution requirement. Scraping image results is both harder and more brittle. The sanctioned route is less work.
- **Star rating and count are facts** and returning them is what the Places API is for. **Review text is not** — Google's terms govern display, attribution and caching, and GolfNow's reviews are its own. Link out instead.
- **Course numbers** (par, yardage, slope, rating) are published by the state rating database and change rarely. Build once, refresh annually.

### Cancellation windows limit rebooking

Many courses close cancellation 24–48 hours out, and the good replacement slot is usually gone. The watcher earns its keep through the occasional genuine save, not as a routine rebooking habit.

## Approaches

The architectural question was: where does this run when the author isn't using it?

That question **dissolved** once three things were decided — the app is a website used on the Mac, alerts appear in the site rather than on a phone, and sunset never notifies. Nothing needs to run while the author is asleep, and nothing needs to reach a device he isn't at.

### A — Everything local — **chosen**

A local web app. Adapters use credentials from the OS keychain. A scheduled local job refreshes watched bookings while the Mac is awake; page load reconciles anything missed.

**Why this one.** No hosting, no cloud database of golf passwords, no datacenter-IP fight — requests to booking platforms originate from the author's home IP, where they look like a golfer rather than a scraper. It is also simply less to build and less to maintain.

**Trades away:** nothing the author asked for. The Mac must be awake for scheduled refreshes, but he must be at the Mac to see an alert anyway.

**One exception, deliberately taken:** Google Calendar invites require OAuth to the author's Google account. This is the only part of the app that touches an external service, and it is the only way "type in your group's emails and invites go out" actually works. See Decisions.

### B — Everything in the cloud — rejected

Next.js on Vercel with scheduled functions. Would give phone access and always-on watching. Rejected because personal booking logins would live in a cloud database stored reversibly, adapter traffic would arrive from a datacenter IP into exactly the detection these platforms run, and neither phone access nor always-on watching is wanted.

### C — Split by what needs secrets — rejected

Weather, daylight and the watcher in the cloud holding no credentials; availability fetched from the Mac. This was the recommendation *before* the website-on-Mac and in-site-alerts decisions removed its justification. Retained here because the reasoning is worth keeping if phone access is ever revived.

## The screens

Four, in this order. The design deliberately shows one thing at a time; an earlier single-screen version was rejected as overwhelming.

### 1. Home — "Your rounds"

Two columns, fits without scrolling.

- **Left:** a month calendar with a red flag on each booked day. Clicking a flagged day scrolls to that round and highlights it. Below it, the primary action: *Find a tee time*.
- **Right:** a change alert when there is one, then each upcoming round with its date, time, weather, group size and holes, and a link out to the course's own site.

The alert is the watcher's only voice. Most visits show none.

### 2. Preferences — four steps

One question per screen with a progress bar.

1. **Where** — browser geolocation or a typed town, plus a travel-distance slider (5–75 miles).
2. **When** — a single day. One day keeps every downstream surface single-valued: one row per course, one temperature, one window, one grid of tee times.
3. **What** — conditions you want, plus a minimum temperature. Inert beyond 7 days, where there is no forecast to filter on.
4. **Who** — number of players and 9 or 18.

A *skip* escape on step one reuses the previous run's answers.

### 3. Results — "Courses that fit"

A list of courses inside the radius, nearest first. Each card: name, distance, a played-before flag if marked, the high temperature with a condition icon, the window that fits what you asked for, and whether tee times are readable.

**Your choices ride along the top as editable chips.** Tapping one opens the same control inline; changing it re-filters the list immediately. Dragging the distance slider adds and removes courses as you drag.

### 4. Course — two columns, fits without scrolling

- **Left — what the course is:** a photo, an aerial view, a location map, the star rating and count, and par, yardage, slope and rating.
- **Right — what you do about it:** the sunset note when there is one, the day's facts, the open tee times as a grid, and once a time is picked, the booking link plus *Add to Apple Calendar*, *Add to Google Calendar* and *Invite your group*.

## Look

- **Treatment:** Duolingo-style. One decision per screen, large targets, chunky buttons with pressed depth, generous spacing. Chosen directly to fix the density problem.
- **Palette:** Masters. Deep green carries everything structural; red is reserved so it stays meaningful — the location pin, the played-before flag, the map pin, the best-light marker and the change alert. Red on a Masters leaderboard means under par; here it means *look at this*.
- **Type:** Figtree throughout, heavy weights for headings.
- **Both themes** are defined at token level, and every colour has been checked to clear 4.5:1 on every surface it appears against in both.

## Decisions

### Made by the author

- **Personal tool**, not a product.
- **Real availability required** — conditions-only was explicitly rejected.
- **A local website on the Mac.** Not an iOS app, not hosted.
- **Course scope is every public-booking course in Massachusetts** as the database; searches are bounded by the travel radius.
- **Geolocation plus an explicit travel distance**, set by the user.
- **One day per search**, chosen in the selector.
- **Booking runs as far ahead as the course allows; weather stops at 7 days.**
- **The sunset model is trained on internet data** — photographs scored for vividness, paired with that day's conditions — rather than on the author's own rounds.
- **Four screens**, home first.
- **Duolingo-style treatment**, Masters palette.
- **Alerts appear in the site**, only for rain appearing and large temperature swings. Cloud changes do *not* alert.
- **The watcher attaches to a booking, not a calendar.** Tracking starts at booking and runs until tee-off, whatever the horizon.
- **The sunset model stays, but never notifies.** Its output is a note — "this day has a really nice sunset" — not a score.
- **The author is willing to rate sunsets** — now a small validation set rather than the training set.
- **Raw numbers over prose.** Earlier mockups explained each tee time in a sentence; the author preferred the figures and his own inference.
- **Sorting is user-chosen**, not fixed.
- **Policies are out of scope.** Reviews are star-rating-and-count only.
- **Google account connection is acceptable** for calendar invites.
- **A course photo and an aerial view**, both shown.

### Claude's calls — flagged, correct freely

- **Availability ships progressively; weather does not wait for it.** Weather and daylight cover every public course in Massachusetts from day one, needing no credentials. Availability starts with GolfNow for breadth, then per-course adapters for courses actually played. **Courses without a working adapter still appear**, with full weather and a visible "no tee sheet" state. Hiding them would make the comparison quietly lie.
- **Apply for GolfNow affiliate API access in parallel.** The gate is being an account holder plus approval. If it lands it replaces the most fragile adapter with a supported one. The build does not depend on it.
- **Filters mark tee times; they never hide courses.** A course whose high is 61° but which is 49° at 8am should not vanish from a 55° search — the cold starts dim and the warm afternoon stays visible. The count above the list stays honest about how many matched.
- **Name the window, not the count.** "Fits 11am to 7pm" beats "10 hours you would like": ten good hours are useless if they are the ten you are at work. Where the good weather is broken up, name the longest unbroken stretch and say it is intermittent.
- **Sorting by conditions counts hours, it never averages them.** Averaging lets a washed-out morning cancel a perfect afternoon.
- **Stack:** TypeScript and Next.js, run locally. SQLite for storage — file-based, no server to operate.
- **Forecast source:** needs genuine hourly `cloud_cover_low / mid / high`, precipitation and temperature. Open-Meteo is the leading candidate: free, no key, and its split cloud-layer data plus aerosol optical depth is exactly what the sunset model needs. Kept behind an interface so it can be swapped.
- **Photos and ratings from the Google Places API**, with required attribution. Aerial imagery from a static-tile API. No scraping.
- **Calendar:** an `.ics` file covers Apple and Outlook in one click, and a template URL covers Google. **Group invites go through the Google Calendar API** with your partners as attendees, so they get real RSVP-able invitations and changes propagate. A mailed `.ics` is an event file, not an invitation.
- **Usable light extends past sunset.** Civil twilight adds roughly 25–30 minutes depending on latitude and season. Holes-remaining uses end-of-civil-twilight, or it under-promises by nearly two holes.
- **Straight-line distance, not routed drive time.** Within Massachusetts it is a good enough proxy and avoids a routing API and its bill.

### How a round enters the app

Booking happens off-site, so the app has to be told. **The author confirms the round on returning from the deep link** — the app prompts, it does not poll the platform's reservations. Polling would add a "my reservations" method to every adapter and drag the Mac back into an always-on role for a feature that does not need it.

**Rounds at courses with no tee sheet can still be tracked.** They are entered by hand. The weather watching is the point and it needs no adapter — otherwise the courses the design insists on keeping visible would be the only ones that cannot be watched.

### Daylight, on screen

Holes-before-dark is one of the two headline extensions in the Intent and must not stay abstract. **Every tee time shows how many holes finish in usable light**, computed to end of civil twilight.

The red *best light* marker means **the latest slot that still finishes the round in usable light** — not the prettiest sunset, which is the sunset note's job. Red is reserved across the app; this is one of its five meanings.

### The alert lifecycle

Thresholds are the builder's. The lifecycle is not, because this is where the alert-fatigue anti-goal lives.

- **Baseline is the forecast as it stood when the round was booked.**
- **Clearing is said once**, then the alert goes quiet. Rain that appears and then vanishes is worth one sentence, not silence and not a standing warning.
- **Dismissing re-arms** for further change rather than muting the round.
- **Several changed rounds stack**; the home screen does not pick a favourite.

### Results controls

**Sorting is a control beside the filter chips**: distance, qualifying hours, temperature, rating. Default nearest-first. Beyond 7 days only distance and rating mean anything.

**Party size marks slots, it does not hide them** — the same rule as temperature. Where an adapter does not report capacity, the app says so rather than guessing.

### Smaller calls

- **Adapters are HTTP-first.** A headless browser only where a platform leaves no alternative. If one needs constant repair, that platform is dropped rather than fought — this is the arms-race anti-goal given an actual trigger.
- **Group emails come from a saved list of regular partners**, with free text for one-offs. Step 4 collects a *number* of players; the addresses belong to the invite action, not the search.
- **The sunset note describes the selected play day**, not tonight, and says it is too far out to tell beyond two days rather than guessing.

### The sunset model, in two stages

**v1 ships a heuristic, not a model.** Good sunsets need mid- and high-level cloud to catch the light, a relatively clear western horizon for that light to arrive through, and not so much low cloud that it is all blocked. Crucially, **the sky that matters is 100–200 km west of the course, not above it** — at sunset the light travels nearly horizontally, so the model samples the forecast grid to the west. Clean air gives vivid colour; haze mutes it, which is what aerosol optical depth measures. All of this is expressible as a scoring function over data the forecast API already returns.

**The trained model is a separate offline project**, built from internet data rather than from the author's own rounds. It is a well-posed supervised problem:

- **Labels come from photographs.** Score an archived sunset photo for how vivid it actually was — saturation and redness near the horizon — and that score is the label. The photo is used *only* to manufacture the label.
- **Features come from reanalysis.** For the photo's place and timestamp, pull the cloud fraction at three levels, aerosol optical depth, and humidity, at the location and at sampled points to its west. ERA5 covers decades and is free, so features are effectively unlimited.
- **Inference uses no photo at all** — a course's coordinates plus a forecast, producing a predicted score.

**Train on sunsets anywhere, not only Massachusetts.** The physics is identical worldwide and global data multiplies the training set enormously. The model only becomes local at inference.

**Two known hazards, to be designed around rather than discovered:**

1. **Selection bias is the real enemy.** People photograph good sunsets and never photograph grey ones, so a photo-only dataset is almost entirely positives, and a model trained on it learns to predict "nice" every night. True negatives have to come from a source that fires regardless of quality — archived sky webcams are the usual answer.
2. **Camera processing adds noise.** HDR, filters and phone auto-enhance change saturation, so two photos of the same sky disagree. Survivable with volume and normalization.

**The app consumes a model file; it does not train one.** That boundary keeps the two projects from blocking each other, and the heuristic serves until a trained model beats it.

**Keep storing the forecast snapshot at prediction time.** It is nearly free and it is the only way to check later whether predictions were any good. A handful of the author's own ratings are worth keeping too — not as training data, but as a small honest test set, since a model trained on a noisy proxy needs something clean to be measured against.

### Left to the builder

- Adapter interface shape and per-platform implementations.
- Credential storage specifics (OS keychain assumed).
- Caching and rate-limiting against weather, Places and booking platforms.
- Data model for watched bookings, forecast snapshots and sunset ratings.
- Numeric thresholds for "rain appearing" and "large temperature swing." Start conservative; tune against real alerts.
- Pace-of-play defaults for holes-remaining, and whether they are per-course or global.
- How the Massachusetts course directory is assembled and kept current.
- Behaviour when an adapter fails mid-search — partial results with a warning, assumed.
- How far west, and at how many points, the sunset heuristic samples.
- Which photo archive supplies training images, and the image-scoring function that turns one into a label.
- How far ahead each booking platform opens its tee sheet, and whether that is discoverable or has to be configured per course.

## Open questions

One, and it does not block planning:

- **Login friction per platform.** If a booking platform demands an OTP or captcha at every login, its adapter stops being a background job and becomes something the author babysits at each fetch. Unknown until adapters are attempted. Sequence platforms with durable sessions first.

---

## Summary

A local website that answers one question well — *given where I am, how far I'd drive, the day I want to play and what I want to play in, where should I play?* — and then stays quiet until rain or cold shows up for a round already booked. Weather covers every public course in Massachusetts from day one because it needs no credentials; availability is the hard part and grows at its own pace. Booking runs as far ahead as the courses allow, weather only as far ahead as it is real. The sunset is a note about the evening, shipped as physics and later replaced by a model trained offline on photographs of real skies.

**Reference mockup:** `docs/mockups/tee-flow.html`
