import type { Activity } from '../types';
import type { RawPoint, Samples } from './samples';

/** Builds an activity record from a single file added outside an export. */
export function activityFromFile(fileName: string, points: RawPoint[], s: Samples, sport: string | null): Activity {
  const t0 = Math.min(...points.filter((p) => Number.isFinite(p.time)).map((p) => p.time));
  const finite = (a: Float32Array) => [...a].filter((v) => !Number.isNaN(v));
  const dist = finite(s.dist);
  const distanceM = dist.length ? Math.max(...dist) : null;
  // Moving time: time between samples where distance grew at walking speed or more (0.3 m/s).
  // Gaps over a minute are pauses. Works for sparse GPS files too.
  let movingS = 0;
  for (let i = 1; i < s.t.length; i++) {
    const dt = s.t[i] - s.t[i - 1], dd = s.dist[i] - s.dist[i - 1];
    if (dt > 0 && dt <= 60 && dd / dt > 0.3) movingS += dt;
  }
  movingS = Math.round(movingS) || (s.t.length ? Math.round(s.t[s.t.length - 1]) : 0);
  const hr = finite(s.hr), alt = finite(s.alt);
  let climb = 0;
  for (let i = 1; i < alt.length; i++) if (alt[i] - alt[i - 1] > 0.5) climb += alt[i] - alt[i - 1];
  const speed = distanceM && movingS ? distanceM / movingS : 0;
  const type = sport ?? (speed > 2.2 ? 'Run' : 'Walk'); // about 8 km/h
  const cad = finite(s.cad).filter((v) => v > 20);
  return {
    id: s.activityId, startUtc: new Date(t0).toISOString(),
    name: `${type} added from ${fileName.replace(/\.gz$/i, '')}`, type,
    distanceM, movingS, elapsedS: s.t.length ? Math.round(s.t[s.t.length - 1]) : null,
    elevGainM: alt.length ? Math.round(climb) : null,
    avgHr: hr.length ? hr.reduce((a, b) => a + b, 0) / hr.length : null, maxHr: hr.length ? Math.max(...hr) : null,
    relativeEffort: null, steps: null, avgCadence: cad.length ? cad.reduce((a, b) => a + b, 0) / cad.length : null,
    tempC: null, feelsLikeC: null, humidity: null, gear: null, file: `added/${fileName}`,
  };
}

/** An activity already stored that is the same outing: start within 2 minutes and distance within 15% (GPS tracks can read about 10% short). */
export function findSame(a: Activity, existing: Activity[]): Activity | undefined {
  const t = Date.parse(a.startUtc);
  return existing.find((e) => Math.abs(Date.parse(e.startUtc) - t) <= 120_000 &&
    (!a.distanceM || !e.distanceM || Math.abs(a.distanceM - e.distanceM) <= 0.15 * Math.max(a.distanceM, e.distanceM)));
}
