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
 *
 * `days` is split into two visually distinct groups — inside the
 * forecast horizon and beyond it — rather than one undifferentiated
 * grid, so picking a day the weather isn't known for yet is an informed
 * choice rather than something that looks identical to any other day
 * (see B1 in the fix-wave report).
 */
export function WhenStep({ days, selected, onSelect, headingRef }: Props) {
  const knownDays = days.filter((d) => d.weatherKnown);
  const unknownDays = days.filter((d) => !d.weatherKnown);

  function dayButton(d: DayOption) {
    return (
      <button
        key={d.date}
        type="button"
        className={`opt${d.weatherKnown ? '' : ' horizon'}`}
        aria-pressed={d.date === selected}
        onClick={() => onSelect(d.date)}
      >
        <span className="lead">
          <Icon name="cal" size={22} />
        </span>
        <span className="txt">
          {d.label}
          <small>{d.weatherKnown ? d.dateLabel : `${d.dateLabel} · weather not yet known`}</small>
        </span>
      </button>
    );
  }

  return (
    <>
      <h1 ref={headingRef} tabIndex={-1}>
        Which day could you play?
      </h1>
      <p className="sub">Pick one. Every other screen assumes a single day.</p>
      <div className="opts two">{knownDays.map(dayButton)}</div>

      {unknownDays.length > 0 && (
        <>
          <p className="sub" style={{ marginTop: '1rem' }}>
            Further out — the forecast doesn&apos;t reach these days yet.
          </p>
          <div className="opts two">{unknownDays.map(dayButton)}</div>
        </>
      )}
    </>
  );
}
