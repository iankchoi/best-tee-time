// @vitest-environment jsdom
import { afterEach, describe, test, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Round } from '../lib/rounds/types';
import type { RoundChange } from '../lib/rounds/watch';
import { HomeView } from '../components/home/HomeView';
import { courseById } from '../lib/courses/directory';

/** Two real directory records, so the names and booking links under test
 * are the ones a golfer would actually see. */
const GW_ROUND: Round = {
  id: 1,
  courseId: 'george-wright-golf-course',
  date: '2027-04-17',
  teeTime: '14:20',
  players: 4,
  holes: 18,
  bookedAt: '2027-04-10T09:30:00.000Z',
  baselineJson: '{}',
  alertState: 'none',
  alertJson: null,
};

const OTHER_ROUND: Round = {
  ...GW_ROUND,
  id: 2,
  courseId: 'fresh-pond-golf-course',
  date: '2027-04-24',
  teeTime: '09:00',
  players: 2,
  holes: 9,
};

/** Both on 2027-04-17, in the order upcomingRounds returns them. */
const EARLY_ROUND: Round = { ...GW_ROUND, id: 3, teeTime: '08:10' };
const LATE_ROUND: Round = {
  ...GW_ROUND,
  id: 4,
  courseId: 'fresh-pond-golf-course',
  teeTime: '16:40',
};

const RAIN: RoundChange = {
  kind: 'rain-appeared',
  note: 'Rain now 70% during your round, up from 5%.',
};
const COLDER: RoundChange = {
  kind: 'colder',
  note: 'High now 52°, 12° colder than when you booked.',
};

/** The month the fixture rounds live in, so the calendar opens on them
 * rather than on whatever month the test is run in. */
const APRIL_2027 = { year: 2027, month: 3 };

function renderHome(props: {
  rounds: Round[];
  changes?: Record<number, RoundChange>;
  highs?: Record<number, number>;
}) {
  return render(
    <HomeView
      rounds={props.rounds}
      changes={props.changes ?? {}}
      highs={props.highs ?? {}}
      initialMonth={APRIL_2027}
    />,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('home screen', () => {
  test('with no rounds booked, the home screen routes you into a search', () => {
    renderHome({ rounds: [] });
    expect(screen.getByRole('link', { name: /find a tee time/i })).toHaveAttribute(
      'href',
      '/search',
    );
  });

  test('with no rounds booked, it says so rather than showing an empty list', () => {
    renderHome({ rounds: [] });
    expect(screen.getByText(/nothing booked/i)).toBeInTheDocument();
  });

  test('the search link is there with rounds booked too', () => {
    renderHome({ rounds: [GW_ROUND] });
    expect(screen.getByRole('link', { name: /find a tee time/i })).toBeInTheDocument();
  });

  test('an upcoming round shows when, where, its group size and its holes', () => {
    renderHome({ rounds: [GW_ROUND] });
    expect(screen.getByText(/George Wright/)).toBeInTheDocument();
    expect(screen.getByText(/2:20pm/)).toBeInTheDocument();
    expect(screen.getByText(/4 players/)).toBeInTheDocument();
    expect(screen.getByText(/18 holes/)).toBeInTheDocument();
  });

  test("a round links out to the course's own site", () => {
    renderHome({ rounds: [GW_ROUND] });
    expect(screen.getByRole('link', { name: /their site/i })).toHaveAttribute(
      'href',
      courseById('george-wright-golf-course')!.bookingUrl!,
    );
  });

  test('a changed round raises exactly one alert', () => {
    renderHome({ rounds: [GW_ROUND], changes: { [GW_ROUND.id]: RAIN } });
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('alert')).toHaveTextContent(/70%/);
  });

  test('two changed rounds stack rather than one winning', () => {
    renderHome({
      rounds: [GW_ROUND, OTHER_ROUND],
      changes: { [GW_ROUND.id]: RAIN, [OTHER_ROUND.id]: COLDER },
    });
    expect(screen.getAllByRole('alert')).toHaveLength(2);
  });

  test('an alert names the round it is about', () => {
    renderHome({
      rounds: [GW_ROUND, OTHER_ROUND],
      changes: { [OTHER_ROUND.id]: COLDER },
    });
    expect(screen.getByRole('alert')).toHaveTextContent(/Fresh Pond/);
  });

  test('an unchanged round is silent', () => {
    renderHome({ rounds: [GW_ROUND] });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('dismissing an alert leaves the round listed', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')));
    renderHome({ rounds: [GW_ROUND], changes: { [GW_ROUND.id]: RAIN } });
    await userEvent.click(screen.getByRole('button', { name: /dismiss/i }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText(/George Wright/)).toBeInTheDocument();
  });

  test('dismissing tells the server, so it stays dismissed next time', async () => {
    const fetchSpy = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', fetchSpy);
    renderHome({ rounds: [GW_ROUND], changes: { [GW_ROUND.id]: RAIN } });
    await userEvent.click(screen.getByRole('button', { name: /dismiss/i }));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url] = fetchSpy.mock.calls[0] as unknown as [string];
    expect(url).toContain('/api/rounds');
  });

  test('the calendar flags days that have a round', () => {
    renderHome({ rounds: [GW_ROUND] }); // 2027-04-17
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

  // Highlighting a round that is off-screen does nothing on its own, so
  // the scroll is half this feature. jsdom implements no scrolling, so
  // vitest.setup.ts fills in `scrollIntoView` as a spy — until it did,
  // this call threw inside the click handler and the suite reported an
  // unhandled error while still passing.
  test('clicking a flagged day scrolls to the round it highlighted', async () => {
    renderHome({ rounds: [GW_ROUND] });
    const round = document.getElementById(`round-${GW_ROUND.id}`);
    expect(round, 'the round needs a DOM id for the scroll to find it').not.toBeNull();

    const scrolled = vi.mocked(round!.scrollIntoView);
    scrolled.mockClear();
    await userEvent.click(screen.getByRole('button', { name: /17 April/ }));

    expect(scrolled).toHaveBeenCalledTimes(1);
  });

  test('two rounds on one day get one flag, and clicking it reaches the earlier one', async () => {
    renderHome({ rounds: [EARLY_ROUND, LATE_ROUND] });
    const flagged = screen.getAllByRole('button', { name: /17 April/ });
    expect(flagged).toHaveLength(1);
    await userEvent.click(flagged[0]);
    // EARLY_ROUND tees off at 8:10 at George Wright; LATE_ROUND at 4:40
    // at Fresh Pond. The earlier one is the one that lights up.
    expect(screen.getByText(/George Wright/).closest('.round')).toHaveClass('lit');
    expect(screen.getByText(/Fresh Pond/).closest('.round')).not.toHaveClass('lit');
  });

  test('a booked round offers both calendar exports', () => {
    renderHome({ rounds: [GW_ROUND] });
    expect(screen.getByRole('link', { name: /apple calendar/i })).toHaveAttribute(
      'href',
      expect.stringContaining('text/calendar'),
    );
    expect(screen.getByRole('link', { name: /google calendar/i })).toHaveAttribute(
      'href',
      expect.stringContaining('calendar.google.com'),
    );
  });

  test('a round shows the forecast as it stands now, not as it stood at booking', () => {
    // The alert beside the card reports the current high. A card reading
    // the baseline would contradict it on exactly the rounds the watcher
    // has most to say about.
    renderHome({
      // booked when the high was 64°
      rounds: [{ ...GW_ROUND, baselineJson: JSON.stringify({ highF: 64 }) }],
      highs: { [GW_ROUND.id]: 52 },
    });
    // Scoped to the card: the alert's own text also carries a figure, and
    // a screen-wide query would pass on that alone.
    const card = screen.getByRole('article');
    expect(within(card).getByText(/52°/)).toBeInTheDocument();
    expect(within(card).queryByText(/64°/)).toBeNull();
  });

  test('a round with no forecast yet is listed without a weather claim', () => {
    renderHome({ rounds: [GW_ROUND] }); // no high supplied
    expect(screen.getByText(/George Wright/)).toBeInTheDocument();
    expect(within(screen.getByRole('article')).getByText(/not yet known/i)).toBeInTheDocument();
  });

  test('a round at a course no longer in the directory is skipped, not crashed on', () => {
    renderHome({ rounds: [{ ...GW_ROUND, courseId: 'a-course-that-closed' }] });
    expect(screen.getByText(/nothing booked/i)).toBeInTheDocument();
  });
});
