/** Formats a Date as a bare clock time like "7am" or "2:20pm" — the
 * on-the-hour case drops the ":00" the way people actually say it. */
export function formatClockTime(d: Date): string {
  const h24 = d.getHours();
  const period = h24 < 12 ? 'am' : 'pm';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const minutes = d.getMinutes();
  return minutes === 0 ? `${h12}${period}` : `${h12}:${String(minutes).padStart(2, '0')}${period}`;
}
