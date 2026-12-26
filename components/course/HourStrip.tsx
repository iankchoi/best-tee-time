import { labelFor, type HourCell } from './hours';
import { Icon } from '../wizard/icons';

type Props = { cells: HourCell[] };

/** What the icon says, for readers that cannot see it. */
const CONDITION_WORD = {
  0: 'rain',
  1: 'cloudy',
  2: 'some cloud',
  3: 'clear',
} as const;

const CONDITION_ICON = {
  0: 'rain',
  1: 'cloud',
  2: 'cloud',
  3: 'sun',
} as const;

/**
 * "Good from 10am to 3pm" — the run, read back as a phrase.
 *
 * The end is the hour *after* the last qualifying one, matching how the
 * fit window is worded in the facts row above: a run of 10am through 2pm
 * is playable until 3pm. Reading it as the last qualifying hour instead
 * put two statements about the same window, an hour apart, on one
 * screen.
 */
function runPhrase(cells: HourCell[]): string | null {
  const run = cells.filter((c) => c.inBestRun);
  if (run.length === 0) return null;
  return `Good from ${run[0].label} to ${labelFor(run[run.length - 1].hour + 1)}`;
}

/**
 * The day at this course, hour by hour.
 *
 * Nothing here is pressable. It reports what the weather does and marks
 * the run that meets what the golfer asked for; the tee-time field
 * below records what he actually booked. An hour you could click would
 * read as a tee time you could take, which is the claim this app
 * stopped making.
 */
export function HourStrip({ cells }: Props) {
  const phrase = runPhrase(cells);

  return (
    <>
      {phrase && <p className="runphrase">{phrase}</p>}
      {/* A list, and focusable: it scrolls sideways, and a keyboard-only
          golfer could not otherwise reach the afternoon. Focusable is not
          pressable — nothing here does anything when activated. */}
      <ul
        className="hourstrip"
        data-testid="hour-strip"
        aria-label="The day, hour by hour"
        tabIndex={0}
      >
        {cells.map((cell) => (
          <li
            key={cell.hour}
            className={`hcell${cell.qualifies ? ' fits' : ''}${cell.inBestRun ? ' best' : ''}`}
          >
            <small>{cell.label}</small>
            <b>{Math.round(cell.tempF)}°</b>
            {/* The icon is aria-hidden, so the condition needs words of
                its own or it reaches a screen reader as nothing — and it
                is one of the three figures the spec asks for per hour. */}
            <Icon name={CONDITION_ICON[cell.quality]} size={15} />
            <span className="vh">{CONDITION_WORD[cell.quality]}</span>
            <small>{Math.round(cell.windMph)} mph</small>
          </li>
        ))}
      </ul>
    </>
  );
}
