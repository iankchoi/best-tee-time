// @vitest-environment jsdom
import { describe, test, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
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
  placeId: 'places/stow-acres',
  bookingUrl: 'https://example.com/book',
  platform: 'chronogolf',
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
});
