import { Icon } from './icons';

type Props = {
  located: boolean;
  originLabel: string;
  townText: string;
  radiusMiles: number;
  onUseLocation: () => void;
  onTownChange: (value: string) => void;
  onRadiusChange: (value: number) => void;
};

/**
 * Step 1: where. Geolocation is an enhancement over the town field,
 * never a precondition for it — the field below is always rendered
 * and always enabled, whether or not a permission prompt has resolved
 * (or exists at all), so a denial or a browser with no Geolocation API
 * never traps the user.
 */
export function WhereStep({
  located,
  originLabel,
  townText,
  radiusMiles,
  onUseLocation,
  onTownChange,
  onRadiusChange,
}: Props) {
  return (
    <>
      <h1>Where are you starting from?</h1>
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
