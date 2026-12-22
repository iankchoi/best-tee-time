import type { RefObject } from 'react';
import { Icon } from './icons';

type Props = {
  located: boolean;
  originLabel: string;
  townText: string;
  radiusMiles: number;
  /** Set while a typed town is being resolved; disables nothing, just labels the wait. */
  checkingTown: boolean;
  /** Set when the last resolve attempt failed, or when the golfer
   * reached the final step with no real origin at all (empty field,
   * geolocation declined or unavailable — see SearchWizard's
   * `hasValidOrigin`) — shown near the field, never silently swallowed. */
  townError: 'no-match' | 'unavailable' | 'no-origin' | null;
  onUseLocation: () => void;
  onTownChange: (value: string) => void;
  onRadiusChange: (value: number) => void;
  /** Receives focus on arrival at this step; see SearchWizard's step-change effect. */
  headingRef: RefObject<HTMLHeadingElement | null>;
};

const TOWN_ERROR_MESSAGE: Record<'no-match' | 'unavailable' | 'no-origin', string> = {
  'no-match': "Can't find that town in Massachusetts. Check the spelling, or use your location instead.",
  unavailable: "Couldn't check that town name just now. Try again in a moment.",
  'no-origin': 'Pick a starting point before continuing — use your location or type a town.',
};

/**
 * Step 1: where. Geolocation is an enhancement over the town field,
 * never a precondition for it — the field below is always rendered
 * and always enabled, whether or not a permission prompt has resolved
 * (or exists at all), so a denial or a browser with no Geolocation API
 * never traps the user.
 *
 * A typed town is resolved to coordinates (see lib/geo/geocode.ts)
 * before the wizard trusts it. An unresolved or failed lookup is
 * reported here rather than silently centering the search somewhere
 * the user never asked for.
 */
export function WhereStep({
  located,
  originLabel,
  townText,
  radiusMiles,
  checkingTown,
  townError,
  onUseLocation,
  onTownChange,
  onRadiusChange,
  headingRef,
}: Props) {
  return (
    <>
      <h1 ref={headingRef} tabIndex={-1}>
        Where are you starting from?
      </h1>
      <p className="sub">Everything else is measured from here.</p>
      <div className="locbox">
        {located ? (
          <div className="locfound">
            <span className="pin">
              <Icon name="pin" size={26} />
            </span>
            <span>
              {originLabel}
              <small>From your browser location</small>
            </span>
          </div>
        ) : (
          <>
            <button type="button" className="opt center" onClick={onUseLocation}>
              <Icon name="pin" size={22} />
              Use my location
            </button>
            <label className="vh" htmlFor="locIn">
              Town
            </label>
            <input
              id="locIn"
              className="textin"
              placeholder="Or type a town"
              value={townText}
              onChange={(e) => onTownChange(e.target.value)}
            />
            {checkingTown && (
              <p className="sub" style={{ margin: 0 }}>
                Checking that town…
              </p>
            )}
            {townError && (
              <div className="alert" role="alert">
                <p>{TOWN_ERROR_MESSAGE[townError]}</p>
              </div>
            )}
          </>
        )}
      </div>
      <h2>How far would you drive?</h2>
      <div className="rangewrap">
        <div className="rangeval">
          {radiusMiles} <span>miles</span>
        </div>
        <input
          type="range"
          min={5}
          max={75}
          step={5}
          value={radiusMiles}
          aria-label="Travel distance in miles"
          onChange={(e) => onRadiusChange(Number(e.target.value))}
        />
        <div className="rangeends">
          <span>5 mi</span>
          <span>75 mi</span>
        </div>
      </div>
    </>
  );
}
