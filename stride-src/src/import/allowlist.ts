/**
 * The archive holds about 40 files, many personal (logins, messages, followers,
 * reactions, photos). The app opens only these entries and never reads the rest.
 */
export function isAllowed(path: string): 'csv' | 'activityFile' | 'gear' | null {
  const p = path.replace(/^\.?\//, '');
  if (p === 'activities.csv') return 'csv';
  if (p === 'shoes.csv' || p === 'bikes.csv') return 'gear';
  if (/^activities\/[^/]+\.(fit|gpx|tcx)(\.gz)?$/i.test(p)) return 'activityFile';
  return null;
}
