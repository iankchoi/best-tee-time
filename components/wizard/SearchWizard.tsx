'use client';

import { useEffect, useState } from 'react';
import type { Quality } from '../../lib/search/quality';
import { Icon, IconSprite } from './icons';
import { WhereStep } from './WhereStep';
import { WhenStep } from './WhenStep';
import { WhatStep } from './WhatStep';
import { WhoStep } from './WhoStep';
import { generateDayOptions } from './days';
import {
  DEFAULT_PREFS,
  FALLBACK_ORIGIN,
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
 * Every step has a sensible default and Continue is never disabled:
 * nothing here blocks the user from reaching the end, which is also
 * what keeps geolocation a pure enhancement (see WhereStep) rather
 * than something the rest of the flow waits on.
 */
export function SearchWizard() {
  const [step, setStep] = useState(0);

  const [located, setLocated] = useState(false);
  const [coords, setCoords] = useState(FALLBACK_ORIGIN);
  const [townText, setTownText] = useState('');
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

  function currentPrefs(): Prefs {
    return {
      origin: {
        ...coords,
        label: located ? 'Your location' : townText.trim() || 'Massachusetts',
      },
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
        setCoords({ lat: position.coords.latitude, lon: position.coords.longitude });
        setLocated(true);
      },
      () => {
        /* denied, unavailable, or timed out — stay on the town field */
      },
    );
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

  function handleContinue() {
    if (step < STEP_COUNT - 1) {
      setStep(step + 1);
    } else {
      finish(currentPrefs());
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
          <button
            type="button"
            className="back"
            aria-label="Previous step"
            onClick={handleBack}
            disabled={step === 0}
          >
            <Icon name="back" size={22} />
          </button>
          <div className="bar">
            <i style={{ width: `${((step + 1) / STEP_COUNT) * 100}%` }} />
          </div>
          <span className="barnum">
            {step + 1}/{STEP_COUNT}
          </span>
        </div>

        <div>
          {step === 0 && (
            <WhereStep
              located={located}
              originLabel={located ? 'Your location' : townText}
              townText={townText}
              radiusMiles={radiusMiles}
              onUseLocation={handleUseLocation}
              onTownChange={setTownText}
              onRadiusChange={setRadiusMiles}
            />
          )}
          {step === 1 && <WhenStep days={days} selected={date} onSelect={setDate} />}
          {step === 2 && (
            <WhatStep
              minQuality={minQuality}
              onQualityChange={setMinQuality}
              minTempF={minTempF}
              onTempChange={setMinTempF}
            />
          )}
          {step === 3 && (
            <WhoStep
              players={players}
              onPlayersChange={setPlayers}
              holes={holes}
              onHolesChange={setHoles}
            />
          )}
        </div>

        <button type="button" className="cta" onClick={handleContinue}>
          {step === STEP_COUNT - 1 ? 'Find me a course' : 'Continue'}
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
