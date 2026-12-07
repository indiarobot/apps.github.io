import type { Activity } from '../types';

/**
 * Maps Strava's activities.csv rows to Activity records.
 *
 * The export repeats some column names (Distance, Elapsed Time, Max Heart Rate,
 * Relative Effort, Commute). The first Distance is in the account's display unit
 * (km here), the second in metres, so columns are looked up by name AND occurrence.
 */
export function columnIndex(header: string[], name: string, occurrence = 1): number {
  let seen = 0;
  for (let i = 0; i < header.length; i++) {
    if (header[i].trim() === name && ++seen === occurrence) return i;
  }
  return -1;
}

export function num(v: string | undefined): number | null {
  if (v === undefined) return null;
  const t = v.trim();
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

const MONTHS: Record<string, number> = {
  Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11,
};

/** Parses "Dec 7, 2026, 1:37:29 AM" as a UTC time. Returns null if the format is unknown. */
export function parseStravaDate(v: string): Date | null {
  const m = /^([A-Z][a-z]{2}) (\d{1,2}), (\d{4}),? (\d{1,2}):(\d{2}):(\d{2}) ?(AM|PM)$/.exec(v.trim());
  if (!m || !(m[1] in MONTHS)) return null;
  let h = Number(m[4]) % 12;
  if (m[7] === 'PM') h += 12;
  return new Date(Date.UTC(Number(m[3]), MONTHS[m[1]], Number(m[2]), h, Number(m[5]), Number(m[6])));
}

export interface MapResult { activities: Activity[]; skipped: number }

export function mapActivities(header: string[], rows: string[][]): MapResult {
  const c = (name: string, occ = 1) => columnIndex(header, name, occ);
  const at = (row: string[], i: number) => (i >= 0 ? row[i] : undefined);
  const idx = {
    id: c('Activity ID'),
    date: c('Activity Date'),
    name: c('Activity Name'),
    type: c('Activity Type'),
    distDisplay: c('Distance', 1),
    distM: c('Distance', 2),
    elapsed1: c('Elapsed Time', 1),
    elapsed2: c('Elapsed Time', 2),
    moving: c('Moving Time'),
    elev: c('Elevation Gain'),
    avgHr: c('Average Heart Rate'),
    maxHr: c('Max Heart Rate', 1),
    effort: c('Relative Effort', 1),
    steps: c('Total Steps'),
    cadence: c('Average Cadence'),
    temp: c('Weather Temperature'),
    feels: c('Apparent Temperature'),
    humidity: c('Humidity'),
    gear: c('Activity Gear'),
    file: c('Filename'),
  };
  if (idx.id < 0 || idx.date < 0 || idx.type < 0) {
    throw new Error('This activities.csv is missing Activity ID, Activity Date or Activity Type.');
  }

  const activities: Activity[] = [];
  let skipped = 0;
  for (const row of rows) {
    const id = at(row, idx.id)?.trim();
    const start = parseStravaDate(at(row, idx.date) ?? '');
    if (!id || !start) { skipped++; continue; }
    // Prefer the metres column; fall back to the display column, assumed km.
    const dm = num(at(row, idx.distM));
    const dd = num(at(row, idx.distDisplay));
    const text = (i: number) => { const v = at(row, i)?.trim(); return v ? v : null; };
    activities.push({
      id,
      startUtc: start.toISOString(),
      name: text(idx.name) ?? '',
      type: text(idx.type) ?? 'Unknown',
      distanceM: dm ?? (dd === null ? null : dd * 1000),
      movingS: num(at(row, idx.moving)),
      elapsedS: num(at(row, idx.elapsed2)) ?? num(at(row, idx.elapsed1)),
      elevGainM: num(at(row, idx.elev)),
      avgHr: num(at(row, idx.avgHr)),
      maxHr: num(at(row, idx.maxHr)),
      relativeEffort: num(at(row, idx.effort)),
      steps: num(at(row, idx.steps)),
      avgCadence: num(at(row, idx.cadence)),
      tempC: num(at(row, idx.temp)),
      feelsLikeC: num(at(row, idx.feels)),
      humidity: num(at(row, idx.humidity)),
      gear: text(idx.gear),
      file: text(idx.file),
    });
  }
  return { activities, skipped };
}

/** File type of an activity file path, e.g. "fit.gz", "gpx", "tcx.gz". */
export function fileType(path: string): string {
  const base = path.split('/').pop() ?? path;
  const dot = base.indexOf('.');
  return dot < 0 ? '(none)' : base.slice(dot + 1).toLowerCase();
}
