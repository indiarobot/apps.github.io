import { describe, expect, it } from 'vitest';
import { dewPointC, heatAdjustedPace, heatSlowdownPct } from '../src/analysis/heat';
import { predictTime, recentFitness, trainingPaces, vdotFrom } from '../src/analysis/vdot';
import { landed, parseHms, planWeek, readiness, weeksToRace, hms, type Goal } from '../src/analysis/plan';
import { streaks } from '../src/analysis/streaks';
import { addWeeks, summarizeWeek, weekStart } from '../src/analysis/week';
import { activityFromFile, findSame } from '../src/import/single';
import { toSamples, type RawPoint } from '../src/import/samples';
import type { Activity } from '../src/types';

let n = 0;
const act = (p: Partial<Activity> & { startUtc: string }): Activity => ({ id: String(++n), name: '', type: 'Run', distanceM: 5000, movingS: 1800, elapsedS: 1800, elevGainM: 0, avgHr: 150, maxHr: 175,
  relativeEffort: 40, steps: null, avgCadence: null, tempC: null, feelsLikeC: null, humidity: null, gear: null, file: null, ...p });

describe('heat', () => {
  it('computes dew point and the slowdown table', () => {
    expect(dewPointC(30, 0.7)).toBeCloseTo(23.9, 0);
    expect(heatSlowdownPct(15, 0.5)).toBe(0); // cool: 59 °F + 40 °F dew point
    const hot = heatSlowdownPct(32, 0.7); // 89.6 °F + about 79.6 °F = 169
    expect(hot).toBeGreaterThan(7); expect(hot).toBeLessThan(8.5);
    expect(heatAdjustedPace(360, 10)).toBeCloseTo(327.3, 1);
  });
});

describe('VDOT', () => {
  it('matches Daniels tables', () => {
    expect(vdotFrom(5000, 20 * 60)).toBeCloseTo(49.8, 0); // 20:00 5K is about VDOT 50
    const v = vdotFrom(10000, 50 * 60);
    expect(v).toBeCloseTo(40, 0);
    expect(predictTime(v, 10000)).toBeCloseTo(3000, -1);
    expect(predictTime(v, 21097.5) / 60).toBeGreaterThan(108); // half about 1:50
    expect(predictTime(v, 21097.5) / 60).toBeLessThan(112);
    const p = trainingPaces(v);
    expect(p.easy[0]).toBeLessThan(p.easy[1]);
    expect(p.threshold).toBeGreaterThan(p.interval);
    expect(p.threshold / 60).toBeGreaterThan(4.9); expect(p.threshold / 60).toBeLessThan(5.4); // T pace about 5:10 at VDOT 40
  });

  it('takes the best recent run, adjusted for heat, and ignores old ones', () => {
    const now = new Date(2026, 11, 7);
    const acts = [
      act({ startUtc: new Date(2026, 10, 20).toISOString(), distanceM: 10000, movingS: 3300 }),
      act({ startUtc: new Date(2026, 10, 25).toISOString(), distanceM: 5000, movingS: 1500, id: 'hot' }),
      act({ startUtc: new Date(2025, 10, 1).toISOString(), distanceM: 5000, movingS: 1100 }),
      act({ startUtc: new Date(2026, 10, 26).toISOString(), type: 'Walk', distanceM: 5000, movingS: 1000 }),
    ];
    const plain = recentFitness(acts, now)!;
    expect(plain.from.id).toBe('hot');
    const adj = recentFitness(acts, now, (a) => (a.id === 'hot' ? 8 : 0))!;
    expect(adj.vdot).toBeGreaterThan(plain.vdot);
  });
});

const weekWith = (start: Date, runKm: number[], mins = 0) => summarizeWeek(start, [
  ...runKm.map((km, i) => act({ startUtc: new Date(start.getFullYear(), start.getMonth(), start.getDate() + i, 7).toISOString(), distanceM: km * 1000, movingS: km * 360 })),
  ...(mins ? [act({ startUtc: new Date(start.getFullYear(), start.getMonth(), start.getDate() + 5, 7).toISOString(), type: 'Walk', distanceM: mins * 90, movingS: mins * 60 })] : []),
], new Map(), null);

describe('plan', () => {
  const ws = weekStart(new Date(2026, 11, 7));
  const prior = [1, 2, 3, 4].map((k) => weekWith(addWeeks(ws, -k), [5, 5, 10]));
  const race = (weeks: number, race: 'half' | '10k' = 'half'): Goal => {
    const d = addWeeks(ws, weeks); d.setDate(d.getDate() + 6);
    return { kind: 'race', race, name: '', date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, targetS: null, createdAt: '' };
  };

  it('counts weeks to race day', () => {
    expect(weeksToRace(race(0).kind === 'race' ? (race(0) as { date: string }).date : '', ws)).toBe(0);
    expect(weeksToRace((race(8) as { date: string }).date, ws)).toBe(8);
  });

  it('grows about 10%, with a long run and one quality session', () => {
    const p = planWeek(race(10), prior, ws, 40);
    expect(p.unit).toBe('km');
    expect(p.target).toBe(22);
    expect(p.lo).toBeLessThan(p.target); expect(p.hi).toBeGreaterThan(p.target);
    expect(p.sessions.filter((s) => s.kind === 'long')).toHaveLength(1);
    expect(p.sessions.filter((s) => s.kind === 'quality')).toHaveLength(1);
    expect(p.sessions.at(-1)!.kind).toBe('long');
  });

  it('tapers before the race and plans race week', () => {
    expect(planWeek(race(1), prior, ws, 40).headline).toBe('Taper');
    const rw = planWeek(race(0), prior, ws, 40);
    expect(rw.headline).toBe('Race week');
    expect(rw.sessions.at(-1)!.kind).toBe('race');
  });

  it('builds a walking habit toward the target', () => {
    const walkPrior = [1, 2, 3, 4].map((k) => weekWith(addWeeks(ws, -k), [], 100));
    const p = planWeek({ kind: 'habit', minutes: 150, createdAt: '' }, walkPrior, ws, null);
    expect(p.unit).toBe('min');
    expect(p.target).toBe(120);
    expect(p.sessions.length).toBeGreaterThanOrEqual(3);
    expect(landed(p, weekWith(ws, [], 120))).toBe(true);
    expect(landed(p, weekWith(ws, [], 40))).toBe(false);
  });

  it('judges readiness from prediction, volume and long run', () => {
    const g = race(8, '10k') as Extract<Goal, { kind: 'race' }>;
    const r = readiness({ ...g, targetS: 50 * 60 }, 40, prior, 11);
    expect(r.title).toBe('On track');
    expect(readiness({ ...g, targetS: 40 * 60 }, 40, prior, 6).tone).toBe('warn');
  });

  it('reads and writes times', () => {
    expect(parseHms('1:45:00')).toBe(6300);
    expect(parseHms('52:30')).toBe(3150);
    expect(parseHms('abc')).toBeNull();
    expect(hms(6300)).toBe('1:45:00');
  });
});

describe('streaks', () => {
  it('counts weeks in a row and keeps the best', () => {
    const now = new Date(2026, 11, 9, 12); // Wednesday
    const mk = (weeksAgo: number, min: number) => act({ type: 'Hike', startUtc: addWeeks(new Date(2026, 11, 8, 7), -weeksAgo).toISOString(), movingS: min * 60 });
    // Best: 4 weeks long ago. Current: last 2 finished weeks; this week not yet at 150, which doesn't break it.
    const acts = [mk(10, 160), mk(9, 160), mk(8, 160), mk(7, 160), mk(2, 200), mk(1, 200), mk(0, 30)];
    const s = streaks(acts, now, null);
    expect(s.who).toBe(2);
    expect(s.whoBest).toBe(4);
    expect(s.active).toBe(3);
  });
});

describe('single files', () => {
  const pts: RawPoint[] = Array.from({ length: 361 }, (_, i) => ({ time: Date.UTC(2026, 11, 6, 1) + i * 5000, hr: 140, speed: 2.8, dist: i * 14, alt: 500 + (i % 20), cad: 85, lat: null, lon: null }));

  it('builds an activity and guesses the sport from speed', () => {
    const s = toSamples('file-1', pts)!;
    const a = activityFromFile('morning.fit', pts, s, null);
    expect(a.type).toBe('Run');
    expect(a.startUtc).toBe('2026-12-06T01:00:00.000Z');
    expect(a.distanceM).toBe(5040);
    expect(a.movingS).toBeGreaterThan(1700);
    expect(a.avgHr).toBe(140);
  });

  it('matches the same outing already stored', () => {
    const s = toSamples('file-1', pts)!;
    const a = activityFromFile('morning.fit', pts, s, 'Run');
    const existing = [act({ startUtc: '2026-12-06T01:01:00.000Z', distanceM: 5100 }), act({ startUtc: '2026-12-06T09:00:00.000Z' })];
    expect(findSame(a, existing)).toBe(existing[0]);
    expect(findSame(a, [existing[1]])).toBeUndefined();
  });
});

describe('plan sessions add up', () => {
  const ws = weekStart(new Date(2026, 11, 7));
  const sum = (p: ReturnType<typeof planWeek>) => p.sessions.reduce((s, x) => s + (Number(/^(\d+) (km|min)/.exec(x.what)?.[1] ?? (x.kind === 'quality' ? 6 : 0))), 0);
  it('for a new runner and for a walker', () => {
    const empty = [1, 2, 3, 4].map((k) => weekWith(addWeeks(ws, -k), []));
    const g: Goal = { kind: 'race', race: '10k', name: '', date: '2027-02-14', targetS: null, createdAt: '' };
    const p = planWeek(g, empty, ws, null);
    expect(sum(p)).toBeGreaterThanOrEqual(p.lo); expect(sum(p)).toBeLessThanOrEqual(p.hi);
    const h = planWeek({ kind: 'habit', minutes: 150, createdAt: '' }, [1, 2, 3, 4].map((k) => weekWith(addWeeks(ws, -k), [], 160)), ws, null);
    expect(sum(h)).toBe(150);
    expect(h.sessions.at(-1)!.what).toMatch(/^50 min/);
  });
});

describe('GPX distance', () => {
  it('stretches a short GPS track to the measured distance', async () => {
    const { matchDistance } = await import('../src/import/samples');
    const pts: RawPoint[] = Array.from({ length: 100 }, (_, i) => ({ time: i * 5000, hr: null, speed: 1.2, dist: i * 56.1, alt: null, cad: null, lat: null, lon: null }));
    const s = toSamples('g', pts)!;
    const m = matchDistance(s, 6100);
    expect(m.dist[m.dist.length - 1]).toBeCloseTo(6100, -1);
    expect(m.speed[0]).toBeCloseTo(1.2 * 6100 / 5553.9, 2);
    expect(matchDistance(s, 12000)).toBe(s); // too far off: left alone
    expect(matchDistance(s, null)).toBe(s);
  });

  it('matches a GPX walk that reads 9% short to the export activity', () => {
    const a = act({ startUtc: '2026-12-07T12:43:38.000Z', distanceM: 5560 });
    expect(findSame(a, [act({ startUtc: '2026-12-07T12:43:00.000Z', distanceM: 6100 })])).toBeDefined();
  });
});

describe('sparse GPS files', () => {
  it('gets speed and moving time from points 8 s apart', () => {
    const pts: RawPoint[] = Array.from({ length: 300 }, (_, i) => ({ time: i * 8000, hr: null, speed: null, dist: null, alt: null, cad: null, lat: 17.4 + i * 1e-4, lon: 78.3 }));
    const s = toSamples('sp', pts)!;
    expect([...s.speed].filter((v) => !Number.isNaN(v)).length).toBeGreaterThan(290);
    const a = activityFromFile('w.gpx', pts, s, 'Walk');
    expect(a.movingS).toBeGreaterThan(2350); // 299 × 8 s = 2392 s
    expect(a.movingS).toBeLessThanOrEqual(2392);
  });
});
