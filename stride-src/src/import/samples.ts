/** One raw point from an activity file. Missing values are null. */
export interface RawPoint {
  /** Milliseconds since epoch */
  time: number;
  hr: number | null;
  /** metres per second */
  speed: number | null;
  /** cumulative metres */
  dist: number | null;
  alt: number | null;
  /** Cadence as stored in the file: strides (one foot) per minute for runs and walks. Double it for steps per minute. */
  cad: number | null;
  lat: number | null;
  lon: number | null;
}

/** Per-activity series, one sample every STEP seconds. NaN means no data. */
export interface Samples {
  activityId: string;
  step: number;
  /** seconds from start */
  t: Float32Array;
  hr: Float32Array;
  speed: Float32Array;
  dist: Float32Array;
  alt: Float32Array;
  cad: Float32Array;
}

export const STEP = 5;
const R = 6371008.8;

export function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Fill cumulative distance from GPS when the file has none, and speed from distance when missing. */
export function completePoints(points: RawPoint[]): RawPoint[] {
  const pts = points.filter((p) => Number.isFinite(p.time)).sort((a, b) => a.time - b.time);
  const hasDist = pts.some((p) => p.dist !== null);
  let acc = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[i - 1];
    if (!hasDist) {
      if (q && p.lat !== null && p.lon !== null && q.lat !== null && q.lon !== null) acc += haversine(q.lat, q.lon, p.lat, p.lon);
      p.dist = p.lat !== null ? acc : null;
    }
  }
  // Speed from a ~10 s window of distance when the file has no speed.
  if (!pts.some((p) => p.speed !== null)) {
    let j = 0;
    for (let i = 0; i < pts.length; i++) {
      // Keep at least the previous point in the window, so sparse files (a point every 8 s or more) still get a speed.
      while (j < i - 1 && pts[i].time - pts[j].time > 10_000) j++;
      const a = pts[j], b = pts[i];
      const dt = (b.time - a.time) / 1000;
      pts[i].speed = dt > 0 && a.dist !== null && b.dist !== null ? (b.dist - a.dist) / dt : null;
    }
  }
  return pts;
}

/** Downsamples to one sample per STEP seconds: mean of hr, speed, cadence; last distance and altitude. */
export function toSamples(activityId: string, points: RawPoint[]): Samples | null {
  const pts = completePoints(points);
  if (pts.length < 2) return null;
  const t0 = pts[0].time;
  const n = Math.floor((pts[pts.length - 1].time - t0) / 1000 / STEP) + 1;
  const mk = () => new Float32Array(n).fill(NaN);
  const s: Samples = { activityId, step: STEP, t: mk(), hr: mk(), speed: mk(), dist: mk(), alt: mk(), cad: mk() };
  const sum = { hr: new Float64Array(n), speed: new Float64Array(n), cad: new Float64Array(n) };
  const cnt = { hr: new Uint16Array(n), speed: new Uint16Array(n), cad: new Uint16Array(n) };
  for (const p of pts) {
    const i = Math.floor((p.time - t0) / 1000 / STEP);
    // Time of the last point in the bucket, matching the last distance and altitude kept below.
    s.t[i] = (p.time - t0) / 1000;
    for (const k of ['hr', 'speed', 'cad'] as const) {
      const v = p[k];
      if (v !== null && Number.isFinite(v)) { sum[k][i] += v; cnt[k][i]++; }
    }
    if (p.dist !== null) s.dist[i] = p.dist;
    if (p.alt !== null) s.alt[i] = p.alt;
  }
  for (let i = 0; i < n; i++) {
    for (const k of ['hr', 'speed', 'cad'] as const) if (cnt[k][i]) s[k][i] = sum[k][i] / cnt[k][i];
  }
  // Keep only buckets that had a point (pauses leave gaps), so arrays stay compact.
  const keep: number[] = [];
  for (let i = 0; i < n; i++) if (!Number.isNaN(s.t[i])) keep.push(i);
  const pick = (a: Float32Array) => Float32Array.from(keep, (i) => a[i]);
  return { activityId, step: STEP, t: pick(s.t), hr: pick(s.hr), speed: pick(s.speed), dist: pick(s.dist), alt: pick(s.alt), cad: pick(s.cad) };
}

/**
 * GPX files carry only GPS points, often one every 5 to 10 seconds, and joining those points
 * cuts corners, so the track reads shorter than the distance the watch or Strava measured
 * (a 6.1 km walk can come out near 5.6 km). When the export gives the measured distance,
 * stretch the file's distance and speed to match it so splits and pace agree with Strava.
 * Ratios outside 0.75 to 1.33 suggest a different problem (a trimmed file), so those are left alone.
 */
export function matchDistance(s: Samples, measuredM: number | null): Samples {
  const d = [...s.dist].filter((v) => !Number.isNaN(v));
  const gps = d.length ? d[d.length - 1] : 0;
  if (!measuredM || gps < 100) return s;
  const k = measuredM / gps;
  if (k < 0.75 || k > 1.33 || Math.abs(k - 1) < 0.005) return s;
  return { ...s, dist: s.dist.map((v) => v * k), speed: s.speed.map((v) => v * k) };
}
