import { HomeView } from '../components/home/HomeView';
import { toISODate } from '../components/wizard/prefs';
import { refreshRounds } from './refresh-rounds';

/**
 * Never prerendered. Nothing here reads a dynamic API — no cookies, no
 * headers, no searchParams — so Next would otherwise build this page
 * once and serve that copy forever, running the watcher exactly one time
 * at build and never on a visit. The whole feature is "check on page
 * load", so the page has to actually be rendered on load.
 */
export const dynamic = 'force-dynamic';

/**
 * The app's front door: the rounds you have booked, with a red flag on
 * each booked day of the calendar and an alert when the weather for one
 * of them has turned. Most visits show no alert at all.
 *
 * The watcher runs here, on page load. Alerts live only in this site, so
 * one is never *seen* except when this page is opened — a scheduled job
 * would surface nothing sooner and would be one more thing to keep
 * running.
 */
export default async function Home() {
  const { rounds, changes, highs } = await refreshRounds(toISODate(new Date()));
  return <HomeView rounds={rounds} changes={changes} highs={highs} />;
}
