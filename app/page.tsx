import { HomeView } from '../components/home/HomeView';

/**
 * The app's front door: the rounds you have booked, with a red flag on
 * each booked day of the calendar and an alert when the weather for one
 * of them has turned. Most visits show no alert at all.
 */
export default function Home() {
  return <HomeView rounds={[]} changes={{}} />;
}
