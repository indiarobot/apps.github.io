import { describe, expect, it } from 'vitest';
import { moderateMinutes, activityLoad, addWeeks, buildReport, estimateMaxHr, summarizeWeek, weekStart } from '../src/analysis/week';
import type { Activity } from '../src/types';
import type { Samples } from '../src/import/samples';

let n = 0;
function act(p: Partial<Activity> & { startUtc: string }): Activity {
  return { id: String(++n), name: '', type: 'Walk', distanceM: 5000, movingS: 3000, elapsedS: 3000, elevGainM: 0, avgHr: 110, maxHr: 130,
    relativeEffort: 10, steps: 6000, avgCadence: null, tempC: null, feelsLikeC: null, humidity: null, gear: null, file: null, ...p };
}
// Local-time ISO so tests don't depend on the machine's time zone.
const at = (y: number, m: number, d: number, h = 7) => new Date(y, m - 1, d, h).toISOString();

describe('weeks', () => {
  it('starts on Monday in local time', () => {
    const s = weekStart(new Date(2026, 11, 6, 22)); // Sunday 6 Dec 2026
    expect([s.getFullYear(), s.getMonth() + 1, s.getDate(), s.getDay()]).toEqual([2026, 11, 30, 1]);
    expect(addWeeks(s, 1).getDate()).toBe(7);
  });

  it('uses Relative Effort, else a sport-weighted fallback', () => {
    expect(activityLoad(act({ startUtc: at(2026, 12, 1), relativeEffort: 42 }))).toBe(42);
    expect(activityLoad(act({ startUtc: at(2026, 12, 1), relativeEffort: null, type: 'Run', movingS: 1800 }))).toBe(30);
  });

  it('sums a week and places minutes on the right day', () => {
    const start = weekStart(new Date(2026, 11, 2));
    const w = summarizeWeek(start, [act({ startUtc: at(2026, 12, 1) }), act({ startUtc: at(2026, 12, 3), type: 'Run', distanceM: 8000, movingS: 2400 })], new Map(), null);
    expect(w.activeMin).toBe(90);
    expect(w.km.Walk).toBe(5);
    expect(w.km.Run).toBe(8);
    expect(w.activeDays).toBe(2);
    expect(w.days[1].minutes.Walk).toBe(50); // Tue 1 Dec; the week starts Mon 30 Nov
    expect(w.days[3].minutes.Run).toBe(40);
  });
});

function samples(id: string, hr: number, speed: number, mins: number): Samples {
  const len = (mins * 60) / 5;
  const f = (v: number) => new Float32Array(len).fill(v);
  return { activityId: id, step: 5, t: Float32Array.from({ length: len }, (_, i) => i * 5), hr: f(hr), speed: f(speed), dist: f(NaN), alt: f(NaN), cad: f(NaN) };
}

describe('weekly report', () => {
  const start = weekStart(new Date(2026, 11, 2));
  const priorWeek = (k: number, effort: number) => summarizeWeek(addWeeks(start, -k), [act({ startUtc: addWeeks(new Date(2026, 11, 2, 7), -k).toISOString(), type: 'Run', relativeEffort: effort, movingS: 9600 })], new Map(), 190);

  it('flags a load spike and says back off', () => {
    const prior = [1, 2, 3, 4].map((k) => priorWeek(k, 40));
    const w = summarizeWeek(start, [act({ startUtc: at(2026, 12, 1), type: 'Run', relativeEffort: 80, movingS: 9600 })], new Map(), 190);
    const r = buildReport(w, prior, false);
    expect(r.ratio).toBeCloseTo(2);
    expect(r.verdict).toBe('Back off');
    expect(r.insights[0].id).toBe('load-spike');
  });

  it('says build when under 150 minutes, hold steady when inside the range', () => {
    const prior = [1, 2, 3, 4].map((k) => priorWeek(k, 40));
    const low = summarizeWeek(start, [act({ startUtc: at(2026, 12, 1), relativeEffort: 30, movingS: 3600 })], new Map(), 190);
    expect(buildReport(low, prior, false).verdict).toBe('Build');
    const ok = summarizeWeek(start, [act({ startUtc: at(2026, 12, 1), relativeEffort: 40, movingS: 10800, distanceM: 15000 })], new Map(), 190);
    const r = buildReport(ok, prior, false);
    expect(r.verdict).toBe('Hold steady');
    expect(r.insights.some((i) => i.id === 'active-ok')).toBe(true);
  });

  it('does not judge load without at least two earlier weeks of data', () => {
    const w = summarizeWeek(start, [act({ startUtc: at(2026, 12, 1), type: 'Run', relativeEffort: 500, movingS: 10800 })], new Map(), 190);
    expect(buildReport(w, [], false).ratio).toBeNull();
  });

  it('finds hard effort and brisk walking from samples', () => {
    const a = act({ startUtc: at(2026, 12, 1), id: 'w1' });
    const s = new Map([['w1', samples('w1', 170, 1.5, 40)]]);
    const w = summarizeWeek(start, [a], s, 190); // 170 > 0.8 × 190 = 152
    expect(w.hardShare).toBe(1);
    expect(w.briskShare).toBe(1); // 1.5 m/s = 5.4 km/h
    expect(buildReport(w, [], false).insights.map((i) => i.id)).toContain('too-hard');
  });

  it('does not call a jump in walking a load spike', () => {
    const prior = [1, 2, 3, 4].map((k) => summarizeWeek(addWeeks(start, -k), [act({ startUtc: addWeeks(new Date(2026, 11, 2, 7), -k).toISOString(), relativeEffort: 10, movingS: 3000 })], new Map(), 190));
    const w = summarizeWeek(start, [act({ startUtc: at(2026, 12, 1), relativeEffort: 90, movingS: 17000, distanceM: 24000 })], new Map(), 190);
    const r = buildReport(w, prior, false);
    expect(r.ratio).toBeNull();
    expect(r.verdict).toBe('Hold steady');
  });

  it('estimates max heart rate from the last year on foot', () => {
    const now = new Date(2026, 11, 7);
    const acts = [150, 160, 170, 175, 180, 230].map((m) => act({ startUtc: at(2026, 6, 1), maxHr: m }));
    expect(estimateMaxHr(acts, now)).toBe(180); // 230 is treated as a glitch
    expect(estimateMaxHr(acts.slice(0, 3), now)).toBeNull();
  });
});

describe('moderate minutes', () => {
  it('counts brisk walks, runs and hikes, but not slow strolls', () => {
    const t = at(2026, 12, 1);
    expect(moderateMinutes(act({ startUtc: t, distanceM: 4000, movingS: 3000, avgHr: null }), null)).toBe(50); // 4.8 km/h
    expect(moderateMinutes(act({ startUtc: t, distanceM: 2000, movingS: 3000, avgHr: null }), null)).toBe(0); // 2.4 km/h
    expect(moderateMinutes(act({ startUtc: t, distanceM: 2000, movingS: 3000, avgHr: 130 }), 190)).toBe(50); // 68% of max
    expect(moderateMinutes(act({ startUtc: t, type: 'Hike', distanceM: 2000, movingS: 3000 }), null)).toBe(50);
    expect(moderateMinutes(act({ startUtc: t, type: 'Yoga', distanceM: 0, movingS: 3000 }), null)).toBe(0);
  });

  it('keeps slow strolls out of the WHO check and says so', () => {
    const start = weekStart(new Date(2026, 11, 2));
    const w = summarizeWeek(start, [act({ startUtc: at(2026, 12, 1), distanceM: 6000, movingS: 12000, avgHr: null })], new Map(), null);
    expect(w.activeMin).toBe(200);
    expect(w.moderateMin).toBe(0);
    const r = buildReport(w, [], false);
    const who = r.insights.find((i) => i.id === 'active-low')!;
    expect(who.body).toMatch(/200 more minutes were slow walking/);
  });
});

describe('day intensity', () => {
  it('rates a day against the usual active day', async () => {
    const { dayIntensity } = await import('../src/analysis/week');
    expect(dayIntensity(20, 50)).toBe(0);
    expect(dayIntensity(50, 50)).toBe(1);
    expect(dayIntensity(70, 50)).toBe(2);
    expect(dayIntensity(100, 50)).toBe(3);
    expect(dayIntensity(30, null)).toBe(1); // fixed bands without history
    expect(dayIntensity(130, null)).toBe(3);
  });
  it('stores each day’s load', () => {
    const start = weekStart(new Date(2026, 11, 2));
    const w = summarizeWeek(start, [act({ startUtc: at(2026, 12, 1), relativeEffort: 33 })], new Map(), null);
    expect(w.days[1].load).toBe(33);
  });
});
