// @vitest-environment jsdom
import { describe, test, expect, afterEach, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Course } from '../../lib/courses/types';
import type { PlaceInfo } from '../../lib/places/client';
import type { DayForecast, HourlyConditions } from '../../lib/weather/types';
import type { SunsetCall } from '../../lib/sunset/heuristic';
import { sunTimes } from '../../lib/daylight/sun';
import { bestFitWindow } from '../../lib/search/fit-window';
import { NO_TEMP_FLOOR } from '../../components/wizard/prefs';
import { CourseView, type CourseViewProps } from '../../components/course/CourseView';

/** A fully-populated fixture course, standing in for a real directory
 * entry that happens to have every optional number filled in — most of
 * the real seeded courses don't (see directory.ts), which is exactly
 * what the "missing numbers" test below overrides away. */
const STOW: Course = {
  id: 'stow-acres-north',
  name: 'Stow Acres Country Club, North',
  town: 'Stow',
  lat: 42.4301,
  lon: -71.5023,
  holes: 18,
  par: 72,
  yards: 6939,
  slope: 128,
  rating: 73.1,
  // Bare place id, not a resource name — see Course.placeId's doc
  // comment / C1 in the fix-wave report.
  placeId: 'stow-acres',
  bookingUrl: 'https://example.com/book',
  access: 'public',
  sourceId: null,
};

// A mid-April date: long enough days that an early tee time comfortably
// finishes 18 holes before civil twilight ends, which every "best
// light" assertion below depends on.
const DATE = '2027-04-13';

function localNoonFor(dateStr: string): Date {
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(year, month - 1, day, 12, 0, 0);
}

function hour(h: number): HourlyConditions {
  return { hour: h, tempF: 68, precipProbability: 5, cloudLow: 10, cloudMid: 40, cloudHigh: 40, windMph: 6 };
}

const FORECAST: DayForecast = {
  date: DATE,
  highF: 68,
  hours: Array.from({ length: 24 }, (_, h) => hour(h)),
};

const PLACE: PlaceInfo = {
  photoUrl: '/api/place-photo?name=places%2Fstow-acres%2Fphotos%2F1',
  rating: 4.3,
  ratingCount: 512,
  attribution: 'Photo and rating provided by Google',
};

const SUNSET: SunsetCall = {
  known: true,
  good: true,
  note: 'Cloud overhead with a clear path to the west — good odds of a colorful sunset.',
};

type Overrides = Partial<
  Pick<CourseViewProps, 'place' | 'sunset' | 'forecast' | 'fit' | 'weather' | 'date' | 'minQuality' | 'minTempF' | 'playableHours' | 'requestedHoles'>
>;

/** Renders CourseView for `course`, filling in every other prop with a
 * mild, fully-known default (plenty of daylight, a good sunset, a
 * genuine photo) so each test only has to override what it's actually
 * testing — the same shape as ResultsView's test helper. */
/** `'forecast' in overrides` rather than `??`: nullish coalescing would
 *  swallow an explicit null, so "this day has no forecast" — the
 *  beyond-horizon case — could never actually be rendered. */
/**
 * The hours a render is working from.
 *
 * The default is daylight only — 6am to 7pm — because that is what the
 * search actually hands this component: hours after dusk and hours too
 * windy to play are already gone. Defaulting to all 24 made the strip
 * read "Good from midnight to midnight" and meant no test could
 * exercise a time outside the playable day.
 */
function hoursFor(overrides: Overrides): HourlyConditions[] {
  if (overrides.playableHours) return overrides.playableHours;
  if ('forecast' in overrides) {
    return (overrides.forecast?.hours ?? []).filter((h) => h.hour >= 6 && h.hour <= 19);
  }
  return FORECAST.hours.filter((h) => h.hour >= 6 && h.hour <= 19);
}

function renderCourse(course: Course, overrides: Overrides = {}) {
  const date = overrides.date ?? DATE;
  const { civilTwilightEnd } = sunTimes(course, localNoonFor(date));
  return render(
    <CourseView
      course={course}
      place={overrides.place ?? PLACE}
      weather={overrides.weather ?? 'ok'}
      forecast={'forecast' in overrides ? (overrides.forecast as DayForecast | null) : FORECAST}
      fit={overrides.fit ?? bestFitWindow(hoursFor(overrides), overrides.minQuality ?? 0, overrides.minTempF ?? NO_TEMP_FLOOR)}
      sunset={overrides.sunset ?? SUNSET}
      civilTwilightEnd={civilTwilightEnd}
      date={date}
      minQuality={overrides.minQuality}
      minTempF={overrides.minTempF}
      requestedHoles={overrides.requestedHoles}
      playableHours={hoursFor(overrides)}
    />,
  );
}

describe('course page', () => {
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

  test('the sunset note is absent beyond two days rather than guessing', () => {
    renderCourse(STOW, { sunset: { known: false, reason: 'too-far-out' } });
    expect(screen.queryByText(/good sunset/i)).toBeNull();
  });

  // Regression (A5): the sunset heading must name the day the page is
  // actually showing, not always "tonight".
  describe('sunset heading names the selected play day', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    test('the play day itself reads "tonight"', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2027, 3, 13, 9, 0)); // same day as DATE
      renderCourse(STOW);
      expect(screen.getByText(/good sunset tonight/i)).toBeInTheDocument();
    });

    test('a play day one day out reads "tomorrow evening"', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2027, 3, 12, 9, 0)); // the day before DATE
      renderCourse(STOW);
      expect(screen.getByText(/good sunset tomorrow evening/i)).toBeInTheDocument();
    });

    test('a play day two days out names the weekday', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2027, 3, 11, 9, 0)); // two days before DATE (a Tuesday)
      renderCourse(STOW);
      expect(screen.getByText(/good sunset tuesday evening/i)).toBeInTheDocument();
    });
  });

  describe('calendar export', () => {
    test('no calendar links appear before a time is picked', () => {
      renderCourse(STOW);
      expect(screen.queryByRole('link', { name: /calendar/i })).toBeNull();
    });

    test('a course with no tee sheet can still export, once a time is typed', async () => {
      renderCourse({ ...STOW });
      expect(screen.queryByRole('link', { name: /calendar/i })).toBeNull();
      await userEvent.type(screen.getByLabelText(/tee time/i), '08:10');
      expect(screen.getByRole('link', { name: /apple calendar/i })).toBeInTheDocument();
      expect(
        new URL(screen.getByRole('link', { name: /google calendar/i }).getAttribute('href')!)
          .searchParams.get('dates'),
      ).toMatch(/^20270413T1210/);
    });

    test('a half-typed time offers nothing rather than a wrong event', async () => {
      renderCourse({ ...STOW });
      await userEvent.type(screen.getByLabelText(/tee time/i), '08:');
      expect(screen.queryByRole('link', { name: /calendar/i })).toBeNull();
    });
  });

  describe('recording a round', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    test('the offer is absent until a time is picked', () => {
      renderCourse(STOW);
      expect(screen.queryByRole('button', { name: /i booked this/i })).toBeNull();
    });

    test('confirming posts the round the golfer actually picked', async () => {
      const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ round: { id: 1 } })));
      vi.stubGlobal('fetch', fetchSpy);

      renderCourse({ ...STOW });
      await userEvent.type(screen.getByLabelText(/tee time/i), '08:10');
      await userEvent.click(screen.getByRole('button', { name: /i booked this/i }));

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe('/api/rounds');
      expect(JSON.parse(init.body as string)).toEqual({
        courseId: STOW.id,
        date: DATE,
        teeTime: '08:10',
        players: 4,
        holes: 18,
      });
    });

    test('a recorded round says so rather than inviting a second one', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ round: { id: 1 } }))));
      renderCourse({ ...STOW });
      await userEvent.type(screen.getByLabelText(/tee time/i), '08:10');
      await userEvent.click(screen.getByRole('button', { name: /i booked this/i }));

      expect(await screen.findByText(/on your home screen/i)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /i booked this/i })).toBeNull();
    });

    test('a failed save says so and leaves the offer in place', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500 })));
      renderCourse({ ...STOW });
      await userEvent.type(screen.getByLabelText(/tee time/i), '08:10');
      await userEvent.click(screen.getByRole('button', { name: /i booked this/i }));

      expect(await screen.findByText(/could not save/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /i booked this/i })).toBeInTheDocument();
    });
  });

  // Regression: `date` reached the calendar builders unvalidated, so a
  // stale bookmark or a hand-typed URL produced
  // `DTSTART;TZID=America/New_York:NaNNaNNaNTNaNNaNNaN` in a file the
  // golfer would have downloaded without noticing.
  test('a nonsense date never reaches a calendar link', async () => {
    renderCourse({ ...STOW }, { date: 'nonsense' });
    await userEvent.type(screen.getByLabelText(/tee time/i), '08:10');
    expect(screen.queryByRole('link', { name: /calendar/i })).toBeNull();
  });

  test('a home button leads back to your rounds', () => {
    renderCourse(STOW);
    expect(screen.getByRole('link', { name: /home/i })).toHaveAttribute('href', '/');
  });

  describe('a course with no website', () => {
    test('still renders, without a dead booking button', () => {
      renderCourse({ ...STOW, bookingUrl: null });
      expect(screen.getByText(STOW.name)).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /booking site/i })).toBeNull();
    });

    test('can still have a round recorded', async () => {
      // Gating "I booked this" on following a link would make rounds at
      // these 11 courses unrecordable.
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ round: { id: 1 } }))));
      renderCourse({ ...STOW, bookingUrl: null });
      await userEvent.type(screen.getByLabelText(/tee time/i), '09:20');
      expect(screen.getByRole('button', { name: /i booked this/i })).toBeInTheDocument();
    });

    test('offers calendar exports that do not mention a missing link', async () => {
      renderCourse({ ...STOW, bookingUrl: null });
      await userEvent.type(screen.getByLabelText(/tee time/i), '09:20');
      const href = screen.getByRole('link', { name: /apple calendar/i }).getAttribute('href')!;
      expect(decodeURIComponent(href)).not.toContain('null');
    });
  });

  describe('the hour strip', () => {
    test('shows every playable hour with its temperature', () => {
      renderCourse(STOW);
      const strip = screen.getByTestId('hour-strip');
      expect(within(strip).getByText('9am')).toBeInTheDocument();
      expect(within(strip).getAllByText(/\d+°/).length).toBeGreaterThan(5);
    });

    test('reports wind, which nothing on this page used to', () => {
      renderCourse(STOW);
      const strip = screen.getByTestId('hour-strip');
      expect(within(strip).getAllByText(/\d+\s*mph/i).length).toBeGreaterThan(0);
    });

    test('nothing in the strip is pressable', () => {
      // A pressable hour is a tee time by implication, which is the
      // thing this whole revision removes.
      renderCourse(STOW);
      expect(within(screen.getByTestId('hour-strip')).queryAllByRole('button')).toHaveLength(0);
    });

    test('the good window is called out', () => {
      renderCourse(STOW);
      expect(screen.getByText(/good from/i)).toBeInTheDocument();
    });

    test('the window it names matches the one in the facts row', () => {
      // Two statements about the same hours, an hour apart, is worse
      // than one: the facts row reads the window end-exclusive ("to
      // 5pm") and the strip was reading it as the last qualifying hour.
      renderCourse(STOW);
      const facts = screen
        .getAllByText(/^Fits /)
        .map((el) => el.textContent!)
        .find((text) => /to/.test(text))!;
      const phrase = screen.getByText(/good from/i).textContent!;
      const hours = (text: string) => text.match(/\d{1,2}(am|pm)|noon|midnight/g);
      expect(hours(phrase)).toEqual(hours(facts));
    });

    // Review focus 3.
    test('a day with no playable hours says so rather than drawing nothing', () => {
      renderCourse(STOW, { forecast: { ...FORECAST, hours: [] } });
      expect(screen.getByText(/no playable hours/i)).toBeInTheDocument();
      expect(screen.queryByTestId('hour-strip')).toBeNull();
    });

    // Review focus 4.
    test('a provider outage is not reported as the forecast being too far out', () => {
      // CourseView already words those two differently in the facts row,
      // for the stated reason that a network outage must not read as
      // "ask again closer to the date". The hours paragraph was keying
      // on a null forecast alone and saying the latter for both.
      renderCourse(STOW, { weather: 'unavailable', forecast: null });
      expect(screen.queryByText(/forecast doesn.t reach/i)).toBeNull();
      expect(screen.getByText(/couldn.t reach the weather service/i)).toBeInTheDocument();
    });

    test('a day past the forecast horizon opens without inventing a strip', () => {
      renderCourse(STOW, { weather: 'beyond-horizon', forecast: null });
      expect(screen.getByText(STOW.name)).toBeInTheDocument();
      expect(screen.queryByTestId('hour-strip')).toBeNull();
      expect(screen.getAllByText(/not yet known/i).length).toBeGreaterThan(0);
    });

    test('a day where nothing qualifies still draws the hours', () => {
      // The figures are what the golfer judges on; hiding them because
      // none met a threshold would be the app deciding for him.
      renderCourse(STOW, { minQuality: 3, minTempF: 90 });
      expect(screen.getByTestId('hour-strip')).toBeInTheDocument();
      expect(screen.queryByText(/good from/i)).toBeNull();
    });
  });

  describe('recording a round, one way at every course', () => {
    afterEach(() => vi.unstubAllGlobals());

    const okFetch = () => {
      const spy = vi.fn(async (_url: string, _init?: RequestInit) =>
        new Response(JSON.stringify({ round: { id: 1 } })));
      vi.stubGlobal('fetch', spy);
      return spy;
    };

    test('every course offers the same control', () => {
      for (const c of [STOW, { ...STOW, bookingUrl: null }]) {
        cleanup();
        renderCourse(c);
        expect(screen.getByLabelText(/tee time/i)).toBeInTheDocument();
      }
    });

    test('a typed tee time is recorded to the minute', async () => {
      const spy = okFetch();
      renderCourse(STOW);
      await userEvent.type(screen.getByLabelText(/tee time/i), '13:40');
      await userEvent.click(screen.getByRole('button', { name: /i booked this/i }));
      expect(JSON.parse(spy.mock.calls[0][1]!.body as string)).toMatchObject({
        teeTime: '13:40',
      });
    });

    // Review focus 2.
    test('a course with no website can still have a round recorded', async () => {
      const spy = okFetch();
      renderCourse({ ...STOW, bookingUrl: null });
      await userEvent.type(screen.getByLabelText(/tee time/i), '09:20');
      await userEvent.click(screen.getByRole('button', { name: /i booked this/i }));
      expect(spy).toHaveBeenCalledTimes(1);
    });

    test('a half-typed time offers nothing', async () => {
      renderCourse(STOW);
      await userEvent.type(screen.getByLabelText(/tee time/i), '09:');
      expect(screen.queryByRole('button', { name: /i booked this/i })).toBeNull();
    });

    test('the chosen time says how many holes finish in the light', async () => {
      renderCourse(STOW);
      await userEvent.type(screen.getByLabelText(/tee time/i), '07:10');
      expect(screen.getByText(/18 holes before dark/i)).toBeInTheDocument();
    });

    // Review focus 1, the other half: a time before first light.
    test('a tee time before dawn does not promise a full round', async () => {
      // holesBeforeDark measures backwards from dusk only, so 4am looked
      // like sixteen hours of daylight and clamped up to eighteen holes.
      renderCourse(STOW);
      await userEvent.type(screen.getByLabelText(/tee time/i), '04:00');
      expect(screen.queryByText(/18 holes before dark/i)).toBeNull();
      expect(screen.getByText(/before the course is playable|won.t finish before dark/i))
        .toBeInTheDocument();
    });

    test('a tee time inside the playable day is unaffected', async () => {
      renderCourse(STOW);
      await userEvent.type(screen.getByLabelText(/tee time/i), '07:10');
      expect(screen.getByText(/18 holes before dark/i)).toBeInTheDocument();
    });

    // Review focus 1.
    test('a tee time after dusk says the round will not finish, not a negative', async () => {
      renderCourse(STOW);
      await userEvent.type(screen.getByLabelText(/tee time/i), '23:30');
      expect(screen.getByText(/won.t finish before dark/i)).toBeInTheDocument();
      expect(screen.queryByText(/-\d+ holes/)).toBeNull();
    });

    test('and records anyway, because the golfer may know better', async () => {
      const spy = okFetch();
      renderCourse(STOW);
      await userEvent.type(screen.getByLabelText(/tee time/i), '23:30');
      await userEvent.click(screen.getByRole('button', { name: /i booked this/i }));
      expect(spy).toHaveBeenCalledTimes(1);
    });

    test('a nine-hole request at an eighteen-hole course is held to nine', async () => {
      // requestedHoles comes from the query string and is still live;
      // the grid test that used to cover it went with the grid.
      renderCourse(STOW, { requestedHoles: 9 });
      await userEvent.type(screen.getByLabelText(/tee time/i), '07:10');
      expect(screen.getByText(/9 holes before dark/i)).toBeInTheDocument();
      expect(screen.queryByText(/18 holes before dark/i)).toBeNull();
    });

    test('a nine-hole request is what gets recorded', async () => {
      const spy = okFetch();
      renderCourse(STOW, { requestedHoles: 9 });
      await userEvent.type(screen.getByLabelText(/tee time/i), '07:10');
      await userEvent.click(screen.getByRole('button', { name: /i booked this/i }));
      expect(JSON.parse(spy.mock.calls[0][1]!.body as string)).toMatchObject({ holes: 9 });
    });

    // Review focus 5.
    test('a nine-hole course never promises eighteen', async () => {
      renderCourse({ ...STOW, holes: 9 });
      await userEvent.type(screen.getByLabelText(/tee time/i), '07:10');
      expect(screen.getByText(/9 holes before dark/i)).toBeInTheDocument();
    });

    test('a thirty-six-hole course is treated as a round of eighteen', async () => {
      renderCourse({ ...STOW, holes: 36 });
      await userEvent.type(screen.getByLabelText(/tee time/i), '07:10');
      expect(screen.getByText(/18 holes before dark/i)).toBeInTheDocument();
    });

    // Review focus 4.
    test('a round can be recorded for a day whose weather is unknown', async () => {
      const spy = okFetch();
      renderCourse(STOW, { weather: 'beyond-horizon', forecast: null });
      await userEvent.type(screen.getByLabelText(/tee time/i), '09:20');
      await userEvent.click(screen.getByRole('button', { name: /i booked this/i }));
      expect(spy).toHaveBeenCalledTimes(1);
    });

    test('both calendar exports still work from a typed time', async () => {
      renderCourse(STOW);
      await userEvent.type(screen.getByLabelText(/tee time/i), '13:40');
      expect(screen.getByRole('link', { name: /apple calendar/i })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /google calendar/i })).toBeInTheDocument();
    });

    test('nothing on the page looks like a list of open times', () => {
      renderCourse(STOW);
      expect(screen.queryAllByRole('button', { name: /^\d{1,2}:\d{2}[ap]m$/ })).toHaveLength(0);
      expect(screen.queryByText(/open tee times|no tee sheet/i)).toBeNull();
    });
  });
});
