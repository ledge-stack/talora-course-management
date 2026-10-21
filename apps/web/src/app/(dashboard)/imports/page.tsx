import { redirect } from 'next/navigation';

/** Keep old bookmarks working by sending them to the current roster import flow. */
export default function ImportsPage() {
  redirect('/roster/import');
}
