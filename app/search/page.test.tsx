// @vitest-environment jsdom
import { afterEach, describe, test, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SearchWizard } from '../../components/wizard/SearchWizard';

/**
 * Stubs `navigator.geolocation` for one test.
 *
 * `{ missing: true }` genuinely removes the API (jsdom does not
 * implement it by default, so this is really just making sure nothing
 * left over from an earlier test re-adds it) rather than setting a
 * flag the component reads, so a component that checks
 * `navigator.geolocation` directly is tested honestly.
 *
 * `{ deny: true }` adds a `getCurrentPosition` that always calls its
 * error callback, as a real browser does when the user clicks "Block".
 * With neither flag, it succeeds with a fixed Massachusetts position.
 */
function stubGeolocation(opts: { deny?: boolean; missing?: boolean } = {}) {
  if ('geolocation' in navigator) {
    delete (navigator as unknown as { geolocation?: unknown }).geolocation;
  }
  if (opts.missing) return;

  const getCurrentPosition = vi.fn(
    (success: PositionCallback, error?: PositionErrorCallback) => {
      if (opts.deny) {
        error?.({
          code: 1,
          message: 'User denied Geolocation',
          PERMISSION_DENIED: 1,
          POSITION_UNAVAILABLE: 2,
          TIMEOUT: 3,
        } as GeolocationPositionError);
      } else {
        success({
          coords: {
            latitude: 42.46,
            longitude: -71.35,
            accuracy: 10,
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
            toJSON() {
              return this;
            },
          },
          timestamp: Date.now(),
          toJSON() {
            return this;
          },
        } as GeolocationPosition);
      }
    },
  );

  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { getCurrentPosition, watchPosition: vi.fn(), clearWatch: vi.fn() },
  });
}

afterEach(() => {
  if ('geolocation' in navigator) {
    delete (navigator as unknown as { geolocation?: unknown }).geolocation;
  }
  vi.unstubAllGlobals();
});

// A Massachusetts hit behind two same-named towns in other states —
// the geocoder must pick the Massachusetts one, not the first one.
const CONCORD_MA_RESULTS = {
  results: [
    { name: 'Concord', latitude: 37.97798, longitude: -122.03107, admin1: 'California', country_code: 'US' },
    { name: 'Concord', latitude: 42.46037, longitude: -71.34895, admin1: 'Massachusetts', country_code: 'US' },
  ],
};

/** Clicks "Continue" until the wizard reaches 1-indexed step `n`. */
async function goToStep(n: number) {
  const user = userEvent.setup();
  for (let i = 1; i < n; i++) {
    await user.click(screen.getByRole('button', { name: /continue/i }));
  }
}

describe('SearchWizard', () => {
  test('geolocation denied still lets the user type a town and continue', async () => {
    stubGeolocation({ deny: true });
    render(<SearchWizard />);
    expect(await screen.findByLabelText(/town/i)).toBeEnabled();
    await userEvent.type(screen.getByLabelText(/town/i), 'Concord');
    expect(screen.getByRole('button', { name: /continue/i })).toBeEnabled();
  });

  test('geolocation unavailable in the browser does not block the step', async () => {
    stubGeolocation({ missing: true });
    render(<SearchWizard />);
    expect(screen.getByRole('button', { name: /continue/i })).toBeEnabled();
  });

  test('the day selector takes exactly one day', async () => {
    render(<SearchWizard />);
    await goToStep(2);
    // The day picker now spans three weeks (see B1 in the fix-wave
    // report), so "Fri"/"Sat" each match multiple buttons — one per
    // week. Any pair of distinct day buttons exercises the same
    // single-select behavior, so the first match of each is enough.
    await userEvent.click(screen.getAllByRole('button', { name: /Fri/ })[0]);
    await userEvent.click(screen.getAllByRole('button', { name: /Sat/ })[0]);
    const pressed = screen.getAllByRole('button', { pressed: true });
    expect(pressed).toHaveLength(1);
  });

  // Regression (B1): the day picker must actually be able to reach a
  // day beyond the forecast horizon, and that day must be visually
  // distinguishable from one inside it, not just silently selectable.
  test('a day beyond the forecast horizon is visibly distinct and still selectable', async () => {
    render(<SearchWizard />);
    await goToStep(2);
    expect(screen.getAllByText(/weather not yet known/i).length).toBeGreaterThan(0);

    const farDayLabel = screen.getAllByText(/weather not yet known/i)[0];
    const farDayButton = farDayLabel.closest('button')!;
    expect(farDayButton.className).toMatch(/\bhorizon\b/);

    await userEvent.click(farDayButton);
    expect(farDayButton).toHaveAttribute('aria-pressed', 'true');
  });

  test('the progress bar reports four steps', async () => {
    render(<SearchWizard />);
    expect(screen.getByText('1/4')).toBeInTheDocument();
  });

  test('a resolvable town advances past step one', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => CONCORD_MA_RESULTS }));
    render(<SearchWizard />);
    await userEvent.type(screen.getByLabelText(/town/i), 'Concord');
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));
    expect(await screen.findByText('2/4')).toBeInTheDocument();
  });

  test('a town with no Massachusetts match is reported, not silently guessed', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ results: [] }) }));
    render(<SearchWizard />);
    await userEvent.type(screen.getByLabelText(/town/i), 'Nowhereville');
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));
    expect(await screen.findByText(/can.t find that town/i)).toBeInTheDocument();
    // Still on step one: the search never proceeded with a guess.
    expect(screen.getByText('1/4')).toBeInTheDocument();
  });

  test('a geocoding provider failure is reported, not silently guessed', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));
    render(<SearchWizard />);
    await userEvent.type(screen.getByLabelText(/town/i), 'Concord');
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));
    expect(await screen.findByText(/couldn.t check that town/i)).toBeInTheDocument();
    expect(screen.getByText('1/4')).toBeInTheDocument();
  });

  // Regression (A3): emptying the town field after a failed lookup
  // (with geolocation declined/unavailable) used to let Continue sail
  // straight through to the end, where the search would quietly run
  // against a Massachusetts-labelled Boston nobody asked for. The
  // final step must refuse to finish without a real origin.
  test('an empty town with no geolocation is blocked from finishing, not silently defaulted', async () => {
    stubGeolocation({ deny: true });

    // jsdom's window.location.assign can't be spied on directly
    // (it isn't configurable), so swap the whole object for a mock
    // one with a stub assign, and put the real one back afterward.
    const assignSpy = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, assign: assignSpy },
    });

    try {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ results: [] }) }));

      render(<SearchWizard />);
      const user = userEvent.setup();

      // Type an unresolvable town, get turned back, then clear it — the
      // loophole: an empty field never re-triggers the resolution check.
      await user.type(screen.getByLabelText(/town/i), 'Nowhereville');
      await user.click(screen.getByRole('button', { name: /continue/i }));
      expect(await screen.findByText(/can.t find that town/i)).toBeInTheDocument();
      await user.clear(screen.getByLabelText(/town/i));

      const ctaName = /continue|find me a course/i;
      await user.click(screen.getByRole('button', { name: ctaName })); // step 1 -> 2
      await user.click(screen.getByRole('button', { name: ctaName })); // step 2 -> 3
      await user.click(screen.getByRole('button', { name: ctaName })); // step 3 -> 4
      await user.click(screen.getByRole('button', { name: ctaName })); // attempt to finish

      expect(screen.getByText('1/4')).toBeInTheDocument();
      expect(await screen.findByText(/pick a starting point/i)).toBeInTheDocument();
      expect(assignSpy).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
    }
  });

  test('focus moves to the new step heading after a transition', async () => {
    render(<SearchWizard />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /continue/i }));
    expect(await screen.findByRole('heading', { level: 1 })).toHaveFocus();
  });

  // Home is the app's front door now, so the first step of the wizard
  // must lead back to it. A disabled control there is a dead end.
  test('the first step leads back to the home screen', () => {
    stubGeolocation({ missing: true });
    render(<SearchWizard />);
    expect(screen.getByRole('link', { name: /back to your rounds/i })).toHaveAttribute('href', '/');
  });

  test('a home button is there on every step, not only the first', async () => {
    stubGeolocation({ missing: true });
    render(<SearchWizard />);
    expect(screen.getByRole('link', { name: /^home$/i })).toHaveAttribute('href', '/');

    await userEvent.click(screen.getByRole('button', { name: /next|continue/i }));
    expect(screen.getByRole('link', { name: /^home$/i })).toHaveAttribute('href', '/');
  });

  test('the conditions step no longer promises that nothing will be hidden', async () => {
    stubGeolocation({ missing: true });
    render(<SearchWizard />);
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));
    expect(screen.queryByText(/marks tee times/i)).toBeNull();
  });

  test('it says what the filter actually does', async () => {
    stubGeolocation({ missing: true });
    render(<SearchWizard />);
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));
    expect(screen.getByText(/hidden, not just marked/i)).toBeInTheDocument();
  });
});
