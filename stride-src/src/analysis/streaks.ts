import type { Activity } from '../types';
import { addWeeks, kindOf, moderateMinutes, weekKey, weekStart } from './week';

export interface Streaks {
  /** Weeks in a row at 150 or more moderate minutes, counting this week once it gets there. */
  who: number; whoBest: number;
  /** Weeks in a row with at least one walk, hike or run. */
  active: number; activeBest: number;
}

export function streaks(acts: Activity[], now: Date, maxHr: number | null): Streaks {
  const mod = new Map<string, number>(), foot = new Set<string>();
  let first = now;
  for (const a of acts) {
    const d = new Date(a.startUtc);
    if (d < first) first = d;
    const k = weekKey(d);
    mod.set(k, (mod.get(k) ?? 0) + moderateMinutes(a, maxHr));
    if (kindOf(a.type) !== 'Other') foot.add(k);
  }
  const thisWeek = weekStart(now);
  const run = (ok: (k: string) => boolean) => {
    let current = 0, best = 0, cur = 0;
    // Walk forward from the first week so the best streak is found, then read the streak at the end.
    for (let w = weekStart(first); w <= thisWeek; w = addWeeks(w, 1)) {
      const k = weekKey(w);
      if (ok(k)) { cur++; best = Math.max(best, cur); }
      else if (weekKey(w) !== weekKey(thisWeek)) cur = 0; // this week isn't over, so it doesn't break a streak
    }
    current = cur;
    return [current, best];
  };
  const [who, whoBest] = run((k) => (mod.get(k) ?? 0) >= 150);
  const [active, activeBest] = run((k) => foot.has(k));
  return { who, whoBest, active, activeBest };
}
