import { toISODate } from './prefs';

export type DayOption = {
  /** YYYY-MM-DD, suitable for Prefs.date. */
  date: string;
  /** Three-letter weekday, e.g. "Fri". */
  label: string;
  /** Short month and day, e.g. "Dec 26". */
  dateLabel: string;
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
 * The next `count` days starting from `from` (inclusive), covering a
 * full week by default — any 7-day window necessarily contains every
 * weekday once, which is what lets a fixed test look for "Fri" and
 * "Sat" buttons regardless of which real date the suite runs on.
 */
export function generateDayOptions(count = 7, from: Date = new Date()): DayOption[] {
  const options: DayOption[] = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(from);
    d.setDate(d.getDate() + i);
    options.push({
      date: toISODate(d),
      label: WEEKDAYS[d.getDay()],
      dateLabel: `${MONTHS[d.getMonth()]} ${d.getDate()}`,
    });
  }
  return options;
}
