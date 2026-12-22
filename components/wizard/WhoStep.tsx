import type { RefObject } from 'react';
import { Icon } from './icons';

const PLAYER_COUNTS = [1, 2, 3, 4] as const;
const HOLE_COUNTS = [18, 9] as const;

type Props = {
  players: 1 | 2 | 3 | 4;
  onPlayersChange: (n: 1 | 2 | 3 | 4) => void;
  holes: 9 | 18;
  onHolesChange: (n: 9 | 18) => void;
  /** Receives focus on arrival at this step; see SearchWizard's step-change effect. */
  headingRef: RefObject<HTMLHeadingElement | null>;
};

/** Step 4: who. Last step, since who's coming changes what tee sheets have room. */
export function WhoStep({ players, onPlayersChange, holes, onHolesChange, headingRef }: Props) {
  return (
    <>
      <h1 ref={headingRef} tabIndex={-1}>
        Who is playing?
      </h1>
      <p className="sub">Courses hold different numbers of spots, so this changes what is open.</p>
      <div className="opts two">
        {PLAYER_COUNTS.map((n) => (
          <button
            key={n}
            type="button"
            className="opt"
            aria-pressed={n === players}
            onClick={() => onPlayersChange(n)}
          >
            <span className="lead">
              <Icon name="people" size={24} />
            </span>
            <span className="txt">{n === 1 ? '1 player' : `${n} players`}</span>
          </button>
        ))}
      </div>
      <h2>How many holes?</h2>
      <div className="opts two">
        {HOLE_COUNTS.map((h) => (
          <button
            key={h}
            type="button"
            className="opt center"
            aria-pressed={h === holes}
            onClick={() => onHolesChange(h)}
          >
            {h} holes
          </button>
        ))}
      </div>
    </>
  );
}
