'use client';

import { useEffect, useRef, useState } from 'react';
import type { Quality } from '../../lib/search/quality';
import { geocodeTown, type GeocodeMatch } from '../../lib/geo/geocode';
import { HomeLink, Icon, IconSprite } from './icons';
import { WhereStep } from './WhereStep';
import { WhenStep } from './WhenStep';
import { WhatStep } from './WhatStep';
import { WhoStep } from './WhoStep';
import { generateDayOptions } from './days';
import {
  DEFAULT_ORIGIN,
  DEFAULT_PREFS,
  prefsToQuery,
  readLastPrefs,
  saveLastPrefs,
  type Prefs,
} from './prefs';

const STEP_COUNT = 4;

/**
 * Four-step "where / when / what / who" wizard. One question per
 * screen, by design — an earlier single-screen version of this app
 * was abandoned because every filter competed for attention at once.
 *
 * Every step has a sensible default and Continue is never disabled by
 * *validation* — the one exception is the brief wait while a typed
 * town is being resolved to coordinates (see handleContinue), which
 * guards against a duplicate lookup rather than blocking the user.
 */
export function SearchWizard() {
  const [step, setStep] = useState(0);

  const [located, setLocated] = useState(false);
  const [geoCoords, setGeoCoords] = useState(DEFAULT_ORIGIN);
  const [townText, setTownText] = useState('');
  const [resolvedTown, setResolvedTown] = useState<{ text: string; match: GeocodeMatch } | null>(
    null,
  );
  const [checkingTown, setCheckingTown] = useState(false);
  const [townError, setTownError] = useState<'no-match' | 'unavailable' | 'no-origin' | null>(null);
  const [radiusMiles, setRadiusMiles] = useState(DEFAULT_PREFS.radiusMiles);

  const [days] = useState(() => generateDayOptions());
  const [date, setDate] = useState(days[0]?.date ?? DEFAULT_PREFS.date);

  const [minQuality, setMinQuality] = useState<Quality>(DEFAULT_PREFS.minQuality);
  const [minTempF, setMinTempF] = useState(DEFAULT_PREFS.minTempF);

  const [players, setPlayers] = useState<1 | 2 | 3 | 4>(DEFAULT_PREFS.players);
  const [holes, setHoles] = useState<9 | 18>(DEFAULT_PREFS.holes);

  // Read after mount, not in the initializer: this page is static and
  // server-rendered once for every visitor, so the server never knows
  // what (if anything) is in a particular browser's localStorage.
  // Reading it during the initial render would make that first client
  // render disagree with the server's HTML — a hydration mismatch —
  // whenever a previous run actually left something there.
  const [lastPrefs, setLastPrefs] = useState<Prefs | null>(null);
  useEffect(() => {
    // One-time read of an external store (localStorage) right after
    // mount, not a response to a React value changing — the pattern
    // this lint rule is meant to catch is reacting to props/state
    // inside an effect, which this isn't.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLastPrefs(readLastPrefs());
  }, []);

  // Moves focus to the new step's heading on every transition, so a
  // screen-reader user hears where they landed rather than staying on
  // a Continue/Back button that no longer describes the screen. Not
  // run on the very first render — nothing has "transitioned" yet, and
  // stealing focus from the page on load would be its own problem.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const hasMounted = useRef(false);
  useEffect(() => {
    if (!hasMounted.current) {
      hasMounted.current = true;
      return;
    }
    headingRef.current?.focus();
  }, [step]);

  /**
   * Whether there is a real origin to search from right now: either
   * geolocation succeeded, or the currently-typed town has actually
   * been resolved to coordinates. An empty town with geolocation
   * declined or unavailable does *not* count, even though an earlier
   * version of this function quietly treated it as "search
   * Massachusetts anyway" — see `currentOrigin`'s doc comment and A3
   * in the fix-wave report. `handleContinue` calls this before
   * `finish()` so the search never actually runs on a fabricated
   * origin, even though the step-one Continue button itself is never
   * disabled while this is false (see the module doc above).
   */
  function hasValidOrigin(): boolean {
    if (located) return true;
    const trimmed = townText.trim();
    return trimmed !== '' && resolvedTown !== null && resolvedTown.text === trimmed;
  }

  /**
   * The origin to search from, right now. Geolocation wins when
   * present; a non-empty town only ever contributes coordinates once
   * `resolvedTown` confirms it matches the current text — see
   * handleContinue, which is what keeps that in sync. An empty town
   * with no geolocation has no honest origin to report; `handleContinue`
   * never lets `finish()` run in that state (see `hasValidOrigin`), so
   * the fallback below is purely defensive and should never actually be
   * shown to anyone — it still reads "Boston", not "Massachusetts" (a
   * state is not a search origin), in case a future caller ever reaches
   * it before that gate runs.
   */
  function currentOrigin(): Prefs['origin'] {
    if (located) return { ...geoCoords, label: 'Your location' };

    const trimmed = townText.trim();
    if (resolvedTown && resolvedTown.text === trimmed) {
      return { lat: resolvedTown.match.lat, lon: resolvedTown.match.lon, label: resolvedTown.match.label };
    }

    // Shouldn't be reachable: handleContinue gates finish() on
    // hasValidOrigin(), which is false in exactly this situation.
    // Falling back here rather than throwing keeps a render-time call
    // to this function safe regardless.
    return { ...DEFAULT_ORIGIN, label: 'Boston' };
  }

  function currentPrefs(): Prefs {
    return {
      origin: currentOrigin(),
      radiusMiles,
      date,
      minQuality,
      minTempF,
      players,
      holes,
    };
  }

  function handleUseLocation() {
    // No navigator.geolocation (older or locked-down browser) or a
    // denial: the town field already typed is the way forward either
    // way, so there is nothing to recover from here.
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setGeoCoords({ lat: position.coords.latitude, lon: position.coords.longitude });
        setLocated(true);
      },
      () => {
        /* denied, unavailable, or timed out — stay on the town field */
      },
    );
  }

  function handleTownChange(value: string) {
    setTownText(value);
    // The error belonged to whatever was typed before; it may no
    // longer apply once the user starts fixing it.
    setTownError(null);
  }

  function finish(prefs: Prefs) {
    saveLastPrefs(prefs);
    // useRouter() needs an App Router context that isn't present when
    // this component is rendered directly in tests (see
    // app/page.test.tsx), which is the whole reason it's a plain
    // component rather than a route. A hard navigation is the
    // deliberate trade-off.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`/results?${prefsToQuery(prefs)}`);
  }

  async function handleContinue() {
    if (step === 0 && !located) {
      const trimmed = townText.trim();
      const alreadyResolved = resolvedTown && resolvedTown.text === trimmed;
      if (trimmed !== '' && !alreadyResolved) {
        setCheckingTown(true);
        setTownError(null);
        const result = await geocodeTown(trimmed);
        setCheckingTown(false);
        if (result.status === 'ok') {
          setResolvedTown({ text: trimmed, match: result.match });
        } else {
          // 'no-match' or 'unavailable': report it and stay on this
          // step rather than guessing a location the user never typed.
          setTownError(result.status);
          return;
        }
      }
    }

    if (step < STEP_COUNT - 1) {
      setStep(step + 1);
    } else if (hasValidOrigin()) {
      finish(currentPrefs());
    } else {
      // Reachable by emptying the town field after leaving step one —
      // e.g. a failed lookup followed by clearing the text — which lets
      // step one's own Continue advance (see its doc comment: the field
      // is empty, so handleContinue's resolution branch above never
      // runs) without ever having a real origin. Rather than run the
      // search on a fabricated one, send the golfer back to fix it.
      setStep(0);
      setTownError('no-origin');
    }
  }

  function handleBack() {
    if (step > 0) setStep(step - 1);
  }

  return (
    <div className="shell">
      <section id="sSetup">
        <IconSprite />
        <div className="topbar">
          {/* On the first step there is no previous step — but there is
              somewhere to go. Home is the app's front door, and a
              disabled control here would make the wizard a dead end. */}
          {step === 0 ? (
            /* eslint-disable-next-line @next/next/no-html-link-for-pages */
            <a className="back" href="/" aria-label="Back to your rounds">
              <Icon name="back" size={22} />
            </a>
          ) : (
            <button
              type="button"
              className="back"
              aria-label="Previous step"
              onClick={handleBack}
            >
              <Icon name="back" size={22} />
            </button>
          )}
          <div className="bar">
            <i style={{ width: `${((step + 1) / STEP_COUNT) * 100}%` }} />
          </div>
          <span className="barnum">
            {step + 1}/{STEP_COUNT}
          </span>
          <HomeLink />
        </div>

        <div>
          {step === 0 && (
            <WhereStep
              located={located}
              originLabel={located ? 'Your location' : townText}
              townText={townText}
              radiusMiles={radiusMiles}
              checkingTown={checkingTown}
              townError={townError}
              onUseLocation={handleUseLocation}
              onTownChange={handleTownChange}
              onTownPick={(match) => {
                // Picked from the suggestion list, so it is already resolved —
                // record both so handleContinue's gate passes without a
                // second geocode round trip.
                setTownText(match.label);
                setResolvedTown({ text: match.label, match });
                setTownError(null);
              }}
              onRadiusChange={setRadiusMiles}
              headingRef={headingRef}
            />
          )}
          {step === 1 && (
            <WhenStep days={days} selected={date} onSelect={setDate} headingRef={headingRef} />
          )}
          {step === 2 && (
            <WhatStep
              minQuality={minQuality}
              onQualityChange={setMinQuality}
              minTempF={minTempF}
              onTempChange={setMinTempF}
              headingRef={headingRef}
            />
          )}
          {step === 3 && (
            <WhoStep
              players={players}
              onPlayersChange={setPlayers}
              holes={holes}
              onHolesChange={setHoles}
              headingRef={headingRef}
            />
          )}
        </div>

        <button
          type="button"
          className="cta"
          onClick={() => void handleContinue()}
          disabled={checkingTown}
        >
          {checkingTown ? 'Checking…' : step === STEP_COUNT - 1 ? 'Find me a course' : 'Continue'}
        </button>
        {step === 0 && lastPrefs && (
          <button type="button" className="ghost" onClick={() => finish(lastPrefs)}>
            Skip, use what I had last time
          </button>
        )}
      </section>
    </div>
  );
}
