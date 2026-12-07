import type { Samples } from '../import/samples';

export interface Split {
  /** 1-based km number */
  km: number;
  /** metres covered in this split (1000 except the last) */
  meters: number;
  seconds: number;
  avgHr: number | null;
  elevGain: number;
}

const finite = (v: number) => !Number.isNaN(v);

/** Kilometre splits, using interpolated crossing times. */
export function splits(s: Samples): Split[] {
  const out: Split[] = [];
  // Activities start at distance 0 at time 0; samples hold the last value of each 5 s bucket.
  let startT = 0, startD = 0, hrSum = 0, hrN = 0, gain = 0;
  let prevT = 0, prevD = 0, prevAlt = NaN;
  for (let i = 0; i < s.t.length; i++) {
    const t = s.t[i], d = s.dist[i];
    if (finite(s.hr[i])) { hrSum += s.hr[i]; hrN++; }
    if (finite(s.alt[i])) { if (finite(prevAlt) && s.alt[i] > prevAlt) gain += s.alt[i] - prevAlt; prevAlt = s.alt[i]; }
    if (!finite(d)) continue;
    while (d - startD >= 1000) {
      const target = startD + 1000;
      const f = d === prevD ? 1 : (target - prevD) / (d - prevD);
      const crossT = prevT + f * (t - prevT);
      out.push({ km: out.length + 1, meters: 1000, seconds: crossT - startT, avgHr: hrN ? hrSum / hrN : null, elevGain: gain });
      startT = crossT; startD = target; hrSum = 0; hrN = 0; gain = 0;
      prevT = crossT; prevD = target;
    }
    prevT = t; prevD = d;
  }
  const lastD = prevD - startD;
  if (finite(lastD) && lastD >= 100) {
    out.push({ km: out.length + 1, meters: lastD, seconds: prevT - startT, avgHr: hrN ? hrSum / hrN : null, elevGain: gain });
  }
  return out;
}

/**
 * Aerobic decoupling: how much speed per heartbeat fell from the first half to the second.
 * Under 5% is steady; above that, the effort drifted. Null when there's too little data.
 */
export function hrDrift(s: Samples): number | null {
  const pts: { speed: number; hr: number }[] = [];
  for (let i = 0; i < s.t.length; i++) if (finite(s.hr[i]) && finite(s.speed[i]) && s.speed[i] > 0.5 && s.hr[i] > 60) pts.push({ speed: s.speed[i], hr: s.hr[i] });
  if (pts.length * s.step < 20 * 60) return null;
  const half = Math.floor(pts.length / 2);
  const ef = (a: typeof pts) => a.reduce((x, p) => x + p.speed, 0) / a.reduce((x, p) => x + p.hr, 0);
  const e1 = ef(pts.slice(0, half)), e2 = ef(pts.slice(half));
  return ((e1 - e2) / e1) * 100;
}

/** Light moving average for charts. */
export function smooth(a: Float32Array, win = 3): Float32Array {
  const out = new Float32Array(a.length).fill(NaN);
  for (let i = 0; i < a.length; i++) {
    let sum = 0, n = 0;
    for (let j = Math.max(0, i - win); j <= Math.min(a.length - 1, i + win); j++) if (finite(a[j])) { sum += a[j]; n++; }
    if (n) out[i] = sum / n;
  }
  return out;
}
