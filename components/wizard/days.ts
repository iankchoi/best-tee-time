import { toISODate } from './prefs';
import { isWithinForecastHorizon } from '../../lib/weather/horizon';

export type DayOption = {
  /** YYYY-MM-DD, suitable for Prefs.date. */
  date: string;
  /** Three-letter weekday, e.g. "Fri". */
  label: string;
  /** Short month and day, e.g. "Dec 26". */
  dateLabel: string;
  /** Whether a forecast actually exists for this day yet — mirrors
   * `isWithinForecastHorizon`. The wizard still lets a golfer pick a
   * day beyond this (see B1 in the fix-wave report: tasks 4-6, 11 and
   * 12 all built and tested that "weather not yet known" path, and the
   * day picker's own 7-day default meant the UI could never actually
   * reach it), but WhenStep visually separates the two groups so the
   * choice is informed rather than silently generous. */
  weatherKnown: boolean;
};

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/**
 * The next `count` days starting from `from` (inclusive). Defaults to
 * 21 — three weeks — so the day picker can actually reach a day beyond
 * the 7-day forecast horizon (see B1 in the fix-wave report); the
 * default used to be a bare 7, which meant every selectable day was
 * always inside the horizon and the "weather not yet known" path built
 * for the results and course pages could never be reached from here.
 * Any multiple of 7 still necessarily contains every weekday at least
 * once, which is what lets a fixed test look for e.g. a "Fri" button
 * regardless of which real date the suite runs on.
 */
export function generateDayOptions(count = 21, from: Date = new Date()): DayOption[] {
  const options: DayOption[] = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(from);
    d.setDate(d.getDate() + i);
    options.push({
      date: toISODate(d),
      label: WEEKDAYS[d.getDay()],
      dateLabel: `${MONTHS[d.getMonth()]} ${d.getDate()}`,
      weatherKnown: isWithinForecastHorizon(toISODate(d), from),
    });
  }
  return options;
}
