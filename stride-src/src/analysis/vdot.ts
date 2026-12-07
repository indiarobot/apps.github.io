import type { Activity } from '../types';
import { kindOf } from './week';

// Jack Daniels' running formula: oxygen cost of a pace, and the share of VO2max sustainable for a duration.
const vo2 = (mPerMin: number) => -4.6 + 0.182258 * mPerMin + 0.000104 * mPerMin * mPerMin;
const pctMax = (min: number) => 0.8 + 0.1894393 * Math.exp(-0.012778 * min) + 0.2989558 * Math.exp(-0.1932605 * min);

/** VDOT for running distanceM in timeS. */
export function vdotFrom(distanceM: number, timeS: number): number {
  const min = timeS / 60;
  return vo2(distanceM / min) / pctMax(min);
}

/** Predicted time in seconds for a distance at a VDOT, by bisection. */
export function predictTime(vdot: number, distanceM: number): number {
  let lo = distanceM / 1000 * 120, hi = distanceM / 1000 * 1200; // 2:00 to 20:00 per km
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (vdotFrom(distanceM, mid) > vdot) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Seconds per km where the oxygen cost equals fraction × VDOT. */
function paceAt(vdot: number, fraction: number): number {
  const target = vdot * fraction;
  // Solve 0.000104 v² + 0.182258 v − (4.6 + target) = 0 for v in m/min.
  const a = 0.000104, b = 0.182258, c = -(4.6 + target);
  const v = (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
  return 60000 / v;
}

export interface Paces { easy: [number, number]; marathon: number; threshold: number; interval: number }
/** Training paces in seconds per km, using Daniels' usual intensity bands. */
export function trainingPaces(vdot: number): Paces {
  return { easy: [paceAt(vdot, 0.74), paceAt(vdot, 0.62)], marathon: paceAt(vdot, 0.8), threshold: paceAt(vdot, 0.88), interval: paceAt(vdot, 0.975) };
}

export interface Fitness { vdot: number; from: Activity; adjustedS: number }

/**
 * Running fitness from the best recent run of 3 km or more in the last 12 weeks.
 * Times are corrected for heat first. Training runs are rarely all-out, so this is a floor, not a ceiling.
 */
export function recentFitness(acts: Activity[], now: Date, slowdownPct: (a: Activity) => number = () => 0): Fitness | null {
  const since = now.getTime() - 84 * 86400000;
  let best: Fitness | null = null;
  for (const a of acts) {
    if (kindOf(a.type) !== 'Run' || !a.distanceM || !a.movingS || a.distanceM < 3000) continue;
    if (Date.parse(a.startUtc) < since) continue;
    const adjustedS = a.movingS / (1 + slowdownPct(a) / 100);
    const pace = adjustedS / (a.distanceM / 1000);
    if (pace < 150 || pace > 900) continue; // GPS glitches, or walking breaks recorded as a run
    const v = vdotFrom(a.distanceM, adjustedS);
    if (!best || v > best.vdot) best = { vdot: v, from: a, adjustedS };
  }
  return best;
}
