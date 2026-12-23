// @vitest-environment jsdom
import { describe, test, expect, afterEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Course } from '../../lib/courses/types';
import type { PlaceInfo } from '../../lib/places/client';
import type { DayForecast, HourlyConditions } from '../../lib/weather/types';
import type { SunsetCall } from '../../lib/sunset/heuristic';
import { sunTimes } from '../../lib/daylight/sun';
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
  platform: 'chronogolf',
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

type Overrides = Partial<Pick<CourseViewProps, 'place' | 'sunset' | 'forecast' | 'fit' | 'weather' | 'date'>>;

/** Renders CourseView for `course`, filling in every other prop with a
 * mild, fully-known default (plenty of daylight, a good sunset, a
 * genuine photo) so each test only has to override what it's actually
 * testing — the same shape as ResultsView's test helper. */
function renderCourse(course: Course, overrides: Overrides = {}) {
  const date = overrides.date ?? DATE;
  const { civilTwilightEnd } = sunTimes(course, localNoonFor(date));
  return render(
    <CourseView
      course={course}
      place={overrides.place ?? PLACE}
      weather={overrides.weather ?? 'ok'}
      forecast={overrides.forecast ?? FORECAST}
      fit={overrides.fit ?? { fromHour: 11, toHour: 17, intermittent: false }}
      sunset={overrides.sunset ?? SUNSET}
      civilTwilightEnd={civilTwilightEnd}
      date={date}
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

  test('every tee time states how many holes finish in the light', () => {
    renderCourse(STOW);
    expect(screen.getAllByText(/holes/).length).toBeGreaterThan(0);
  });

  test('the best-light marker is the latest slot that still finishes the round', () => {
    renderCourse(STOW);
    const marked = screen.getByText(/best light/i).closest('button')!;
    const all = screen.getAllByRole('button', { name: /[ap]m/ });
    const full = all.filter((b) => /All 18|18 holes/.test(b.textContent ?? ''));
    expect(marked).toBe(full[full.length - 1]);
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

  // Regression (A4): the tee-time grid must be built for the holes the
  // golfer actually asked for, not always the course's full 18.
  test('a 9-hole request on an 18-hole course caps the round and best light at 9, not 18', () => {
    render(
      <CourseView
        course={STOW}
        place={PLACE}
        weather="ok"
        forecast={FORECAST}
        fit={{ fromHour: 11, toHour: 17, intermittent: false }}
        sunset={SUNSET}
        civilTwilightEnd={sunTimes(STOW, localNoonFor(DATE)).civilTwilightEnd}
        date={DATE}
        requestedHoles={9}
      />,
    );
    expect(screen.queryByText(/18 holes/)).toBeNull();
    const flagged = screen.getByText(/best light/i).closest('button')!;
    expect(flagged.textContent).toMatch(/9 holes/);
  });

  // Regression (B2): filters mark tee times rather than hiding the
  // course — a slot whose own hour fails the search's quality/temp
  // floor should be visually dimmed and show its own temperature, while
  // a slot that clears the floor should not be.
  test('a slot colder than the search asked for is dimmed and shows its own temperature', () => {
    const cold = (h: number): HourlyConditions => ({
      hour: h,
      tempF: 40,
      precipProbability: 5,
      cloudLow: 10,
      cloudMid: 10,
      cloudHigh: 10,
      windMph: 6,
    });
    const mixedForecast: DayForecast = {
      date: DATE,
      highF: 68,
      hours: Array.from({ length: 24 }, (_, h) => (h < 11 ? cold(h) : hour(h))),
    };
    render(
      <CourseView
        course={STOW}
        place={PLACE}
        weather="ok"
        forecast={mixedForecast}
        fit={{ fromHour: 11, toHour: 17, intermittent: false }}
        sunset={SUNSET}
        civilTwilightEnd={sunTimes(STOW, localNoonFor(DATE)).civilTwilightEnd}
        date={DATE}
        minQuality={0}
        minTempF={55}
      />,
    );
    const morningButtons = screen.getAllByText(/40°/);
    expect(morningButtons.length).toBeGreaterThan(0);
    const morningButton = morningButtons[0].closest('button')!;
    expect(morningButton.className).toMatch(/\bdim\b/);
  });

  // Every seeded course currently has platform 'none', so the tee-sheet
  // branch below is the one a fixture reaches and the hand-entry branch
  // is the one the real app reaches. Both must offer the calendar.
  describe('calendar export', () => {
    test('no calendar links appear before a time is picked', () => {
      renderCourse(STOW);
      expect(screen.queryByRole('link', { name: /calendar/i })).toBeNull();
    });

    test('picking a tee time offers both calendar exports', async () => {
      renderCourse(STOW);
      await userEvent.click(screen.getAllByRole('button', { name: /[ap]m/ })[0]);
      expect(screen.getByRole('link', { name: /apple calendar/i })).toHaveAttribute(
        'href',
        expect.stringContaining('text/calendar'),
      );
      expect(screen.getByRole('link', { name: /google calendar/i })).toHaveAttribute(
        'href',
        expect.stringContaining('calendar.google.com'),
      );
    });

    test('the exported event follows the slot that was picked', async () => {
      renderCourse(STOW);
      const slots = screen.getAllByRole('button', { name: /[ap]m/ });
      const hrefFor = () =>
        screen.getByRole('link', { name: /google calendar/i }).getAttribute('href');

      await userEvent.click(slots[0]);
      const first = hrefFor();
      await userEvent.click(slots[slots.length - 1]);

      // A link that didn't move when the selection did would be exporting
      // some fixed default rather than the round the golfer chose.
      expect(hrefFor()).not.toBe(first);
    });

    test('a course with no tee sheet can still export, once a time is typed', async () => {
      renderCourse({ ...STOW, platform: 'none' });
      expect(screen.queryByRole('link', { name: /calendar/i })).toBeNull();
      await userEvent.type(screen.getByLabelText(/tee time/i), '08:10');
      expect(screen.getByRole('link', { name: /apple calendar/i })).toBeInTheDocument();
      expect(
        new URL(screen.getByRole('link', { name: /google calendar/i }).getAttribute('href')!)
          .searchParams.get('dates'),
      ).toMatch(/^20270413T1210/);
    });

    test('a half-typed time offers nothing rather than a wrong event', async () => {
      renderCourse({ ...STOW, platform: 'none' });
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

    test('a picked time alone is not a booking', async () => {
      // The spec is explicit that the app prompts on return from the deep
      // link rather than assuming: picking a slot is browsing, not booking.
      renderCourse(STOW);
      await userEvent.click(screen.getAllByRole('button', { name: /[ap]m/ })[0]);
      expect(screen.queryByRole('button', { name: /i booked this/i })).toBeNull();
    });

    test('the offer appears once the booking link has been followed', async () => {
      renderCourse(STOW);
      await userEvent.click(screen.getAllByRole('button', { name: /[ap]m/ })[0]);
      await userEvent.click(screen.getByRole('link', { name: /on their site/i }));
      expect(await screen.findByRole('button', { name: /i booked this/i })).toBeInTheDocument();
    });

    test('confirming posts the round the golfer actually picked', async () => {
      const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ round: { id: 1 } })));
      vi.stubGlobal('fetch', fetchSpy);

      renderCourse({ ...STOW, platform: 'none' });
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
      renderCourse({ ...STOW, platform: 'none' });
      await userEvent.type(screen.getByLabelText(/tee time/i), '08:10');
      await userEvent.click(screen.getByRole('button', { name: /i booked this/i }));

      expect(await screen.findByText(/on your home screen/i)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /i booked this/i })).toBeNull();
    });

    test('a failed save says so and leaves the offer in place', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500 })));
      renderCourse({ ...STOW, platform: 'none' });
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
    renderCourse({ ...STOW, platform: 'none' }, { date: 'nonsense' });
    await userEvent.type(screen.getByLabelText(/tee time/i), '08:10');
    expect(screen.queryByRole('link', { name: /calendar/i })).toBeNull();
  });

  test('a home button leads back to your rounds', () => {
    renderCourse(STOW);
    expect(screen.getByRole('link', { name: /home/i })).toHaveAttribute('href', '/');
  });

  describe('a course with no website', () => {
    test('still renders, without a dead booking button', () => {
      renderCourse({ ...STOW, bookingUrl: null, platform: 'none' });
      expect(screen.getByText(STOW.name)).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /booking site/i })).toBeNull();
    });

    test('can still have a round recorded', async () => {
      // Gating "I booked this" on following a link would make rounds at
      // these 11 courses unrecordable.
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ round: { id: 1 } }))));
      renderCourse({ ...STOW, bookingUrl: null, platform: 'none' });
      await userEvent.type(screen.getByLabelText(/tee time/i), '09:20');
      expect(screen.getByRole('button', { name: /i booked this/i })).toBeInTheDocument();
    });

    test('offers calendar exports that do not mention a missing link', async () => {
      renderCourse({ ...STOW, bookingUrl: null, platform: 'none' });
      await userEvent.type(screen.getByLabelText(/tee time/i), '09:20');
      const href = screen.getByRole('link', { name: /apple calendar/i }).getAttribute('href')!;
      expect(decodeURIComponent(href)).not.toContain('null');
    });
  });
});
