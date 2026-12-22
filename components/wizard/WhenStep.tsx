import type { RefObject } from 'react';
import { Icon } from './icons';
import type { DayOption } from './days';

type Props = {
  days: DayOption[];
  selected: string;
  onSelect: (date: string) => void;
  /** Receives focus on arrival at this step; see SearchWizard's step-change effect. */
  headingRef: RefObject<HTMLHeadingElement | null>;
};

/**
 * Step 2: when. Exactly one day, always — an earlier draft allowed
 * several, but every downstream screen (fit windows, sunset note,
 * course page) assumes a single day, so this is a single-select group
 * rather than a set of independent toggles. Clicking the already
 * selected day is a no-op rather than a way to end up with zero.
 */
export function WhenStep({ days, selected, onSelect, headingRef }: Props) {
  return (
    <>
      <h1 ref={headingRef} tabIndex={-1}>
        Which day could you play?
      </h1>
      <p className="sub">Pick one. Every other screen assumes a single day.</p>
      <div className="opts two">
        {days.map((d) => (
          <button
            key={d.date}
            type="button"
            className="opt"
            aria-pressed={d.date === selected}
            onClick={() => onSelect(d.date)}
          >
            <span className="lead">
              <Icon name="cal" size={22} />
            </span>
            <span className="txt">
              {d.label}
              <small>{d.dateLabel}</small>
            </span>
          </button>
        ))}
      </div>
    </>
  );
}
