import type { HourCell } from './hours';
import { Icon } from '../wizard/icons';

type Props = { cells: HourCell[] };

const CONDITION_ICON = {
  0: 'rain',
  1: 'cloud',
  2: 'cloud',
  3: 'sun',
} as const;

/** "good from 10am to 2pm" — the run, read back as a phrase. */
function runPhrase(cells: HourCell[]): string | null {
  const run = cells.filter((c) => c.inBestRun);
  if (run.length === 0) return null;
  const last = run[run.length - 1];
  return run.length === 1
    ? `Good at ${run[0].label}`
    : `Good from ${run[0].label} to ${last.label}`;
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
      <div className="hourstrip" data-testid="hour-strip">
        {cells.map((cell) => (
          <div
            key={cell.hour}
            className={`hcell${cell.qualifies ? ' fits' : ''}${cell.inBestRun ? ' best' : ''}`}
          >
            <small>{cell.label}</small>
            <b>{Math.round(cell.tempF)}°</b>
            <Icon name={CONDITION_ICON[cell.quality]} size={15} />
            <small>{Math.round(cell.windMph)} mph</small>
          </div>
        ))}
      </div>
    </>
  );
}
