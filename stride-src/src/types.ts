export interface Activity {
  id: string;
  /** Start time in UTC, ISO 8601. Strava's export writes Activity Date in UTC. */
  startUtc: string;
  name: string;
  type: string;
  distanceM: number | null;
  movingS: number | null;
  elapsedS: number | null;
  elevGainM: number | null;
  avgHr: number | null;
  maxHr: number | null;
  relativeEffort: number | null;
  steps: number | null;
  avgCadence: number | null;
  tempC: number | null;
  feelsLikeC: number | null;
  /** 0 to 1 */
  humidity: number | null;
  gear: string | null;
  /** Path inside the zip, e.g. activities/123.fit.gz, or null for manual entries. */
  file: string | null;
}

export const ON_FOOT = new Set(['Walk', 'Run', 'Hike', 'Trail Run', 'Virtual Run']);

export interface ImportSummary {
  zipName: string;
  importedAt: string;
  activities: number;
  /** Activities that were not on this device before this import. */
  added?: number;
  filesByType: Record<string, number>;
  skippedEntries: number;
  /** Activity files read into samples, and files that could not be read. */
  filesRead?: number;
  filesFailed?: number;
}
