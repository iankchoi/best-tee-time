import { SearchWizard } from '../../components/wizard/SearchWizard';

/**
 * The preferences wizard, which used to be the app's front door. Home is
 * now the rounds you have booked, and this is where "Find a tee time"
 * leads.
 */
export default function SearchPage() {
  return <SearchWizard />;
}
