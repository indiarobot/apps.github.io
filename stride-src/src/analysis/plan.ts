import type { WeekStats } from './week';
import { predictTime, trainingPaces, vdotFrom } from './vdot';

export const RACES = [
  { id: '5k', label: '5K', m: 5000, peakKm: 30, minWeekKm: 15, longKm: 8, longReadyKm: 5 },
  { id: '10k', label: '10K', m: 10000, peakKm: 40, minWeekKm: 20, longKm: 14, longReadyKm: 10 },
  { id: 'half', label: 'Half marathon', m: 21097.5, peakKm: 50, minWeekKm: 30, longKm: 19, longReadyKm: 16 },
  { id: 'full', label: 'Marathon', m: 42195, peakKm: 65, minWeekKm: 45, longKm: 32, longReadyKm: 28 },
] as const;
export type RaceId = (typeof RACES)[number]['id'];
export const raceById = (id: RaceId) => RACES.find((r) => r.id === id)!;

export type Goal =
  | { kind: 'race'; race: RaceId; name: string; date: string; targetS: number | null; createdAt: string }
  | { kind: 'habit'; minutes: number; createdAt: string };

export interface Session { day: string; what: string; detail?: string; kind: 'easy' | 'long' | 'quality' | 'race' | 'walk' | 'rest' }
export interface WeekPlan {
  /** Target range: km of running for a race goal, moderate minutes for a habit goal. */
  unit: 'km' | 'min'; lo: number; hi: number; target: number;
  headline: string; sessions: Session[]; note?: string;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const r = (x: number, to = 1) => Math.round(x / to) * to;
const mmss = (s: number) => { const m = Math.floor(s / 60), x = Math.round(s % 60); return x === 60 ? `${m + 1}:00` : `${m}:${String(x).padStart(2, '0')}`; };

/** Whole weeks from the Monday `weekStart` to the race date. 0 means race week. */
export function weeksToRace(date: string, weekStart: Date): number {
  const [y, m, d] = date.split('-').map(Number);
  return Math.floor((new Date(y, m - 1, d).getTime() - weekStart.getTime()) / (7 * 86400000));
}

/**
 * Next week's plan from the four weeks before it.
 * Race: grow running about 10% a week toward a peak for the distance, taper in the last two weeks.
 * Habit: grow moderate minutes about 10% a week toward the target.
 */
export function planWeek(goal: Goal, prior: WeekStats[], weekStart: Date, vdot: number | null): WeekPlan {
  if (goal.kind === 'habit') {
    const base = mean(prior.map((w) => w.moderateMin));
    const target = Math.max(60, Math.min(goal.minutes, r(Math.max(base * 1.1, base + 20), 10)));
    const days = Math.min(6, Math.max(3, Math.ceil(target / 35)));
    const each = Math.floor((target * 0.75) / (days - 1) / 5) * 5;
    const long = target - each * (days - 1);
    const sessions: Session[] = Array.from({ length: days - 1 }, (_, i) => ({ day: DAYS[days][i], what: `${each} min brisk walk`, detail: 'Fast enough that talking takes a little effort, about 4.5 km/h or more.', kind: 'walk' as const }));
    sessions.push({ day: 'Sat or Sun', what: `${long} min longer walk or hike`, kind: 'long' });
    return { unit: 'min', target, lo: r(target * 0.9, 5), hi: r(target * 1.1, 5), sessions,
      headline: target >= goal.minutes ? `Hold ${goal.minutes} moderate minutes` : `Build to ${target} moderate minutes`,
      note: base < goal.minutes ? `Your last four weeks averaged ${r(base)} minutes. Adding about 10% a week gets you to ${goal.minutes} without strain.` : undefined };
  }

  const race = raceById(goal.race);
  const left = weeksToRace(goal.date, weekStart);
  const base = mean(prior.map((w) => w.km.Run));
  const runsPerWeek = mean(prior.map((w) => w.runCount));
  const growth = base < 10 ? base + 3 : base * 1.1;
  let target = Math.min(race.peakKm, growth);
  let headline = 'Build';
  if (left <= 0) { target = Math.max(race.m / 1000 + 3, base * 0.5); headline = 'Race week'; }
  else if (left === 1) { target = base * 0.7; headline = 'Taper'; }
  else if (left === 2 && race.m > 20000) { target = base * 0.85; headline = 'Start the taper'; }
  else if (target >= race.peakKm - 0.5) headline = 'Hold your peak';
  target = Math.max(5, r(target));
  const days = Math.min(5, Math.max(3, Math.round(runsPerWeek) + (runsPerWeek < 3 ? 1 : 0)));
  const paces = vdot ? trainingPaces(vdot) : null;
  const easyPace = paces ? `${mmss(paces.easy[0])} to ${mmss(paces.easy[1])} /km` : 'an easy, chatty pace';
  const sessions: Session[] = [];

  if (left <= 0) {
    sessions.push({ day: 'Early in the week', what: `${r(Math.min(6, target * 0.3))} km easy with 4 short strides`, detail: easyPace, kind: 'easy' });
    sessions.push({ day: 'Two days before', what: '3 km very easy', kind: 'easy' });
    sessions.push({ day: goal.date, what: goal.name || race.label, detail: vdot ? `Predicted ${hms(predictTime(vdot, race.m))}. Start a little slower than that.` : undefined, kind: 'race' });
  } else {
    const long = Math.min(race.longKm, Math.max(3, r(target * 0.33)));
    const quality = days >= 3 && base >= 10 && left >= 2;
    let rest = target - long;
    if (quality) {
      const q = race.m <= 10000
        ? { what: '5 × 3 min fast, 2 min jog between', detail: paces ? `Fast at ${mmss(paces.interval)} /km` : 'Fast but controlled, not a sprint' }
        : { what: '3 × 8 min steady-hard, 2 min jog between', detail: paces ? `At ${mmss(paces.threshold)} /km` : 'Comfortably hard: a few words at a time' };
      sessions.push({ day: 'Tue or Wed', what: q.what, detail: `${q.detail}, plus 10 min easy before and after.`, kind: 'quality' });
      rest -= 6;
    }
    // Easy runs share what is left, at least 2 km each, so the sessions add up to the target.
    const easyCount = Math.max(1, Math.min(days - 1 - (quality ? 1 : 0), Math.floor(rest / 2)));
    const each = Math.max(2, r(rest / easyCount));
    for (let i = 0; i < easyCount; i++) sessions.push({ day: i === 0 ? 'Mon or Tue' : i === 1 ? 'Thu' : 'Fri', what: `${each} km easy`, detail: easyPace, kind: 'easy' });
    sessions.push({ day: 'Sat or Sun', what: `${long} km long run`, detail: `Easy pace, ${easyPace}. Walk breaks are fine.`, kind: 'long' });
    sessions.sort((a, b) => order(a.day) - order(b.day));
  }
  return { unit: 'km', target, lo: r(target * 0.9), hi: r(target * 1.1), headline, sessions,
    note: left > 0 ? `${left} week${left === 1 ? '' : 's'} to go. Your last four weeks averaged ${base.toFixed(1)} km of running.` : undefined };
}

const DAYS: Record<number, string[]> = { 3: ['Tue', 'Thu'], 4: ['Mon', 'Wed', 'Fri'], 5: ['Mon', 'Tue', 'Thu', 'Fri'], 6: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] };
const order = (d: string) => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].findIndex((x) => d.startsWith(x));

export function hms(s: number): string {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = Math.round(s % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
}
export function parseHms(t: string): number | null {
  const p = t.trim().split(':').map(Number);
  if (!p.length || p.some((x) => !Number.isFinite(x) || x < 0)) return null;
  const s = p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p.length === 2 ? p[0] * 60 + p[1] : null;
  return s && s > 0 ? s : null;
}

export interface Readiness { tone: 'good' | 'info' | 'warn'; title: string; lines: string[] }
/** How ready recent training looks for the race: predicted time against target, volume, and long run. */
export function readiness(goal: Extract<Goal, { kind: 'race' }>, vdot: number | null, prior: WeekStats[], longest6wKm: number): Readiness {
  const race = raceById(goal.race);
  const base = mean(prior.map((w) => w.km.Run));
  const lines: string[] = [];
  let score = 0;
  if (vdot && goal.targetS) {
    const pred = predictTime(vdot, race.m), need = vdotFrom(race.m, goal.targetS);
    const gap = pred / goal.targetS - 1;
    lines.push(gap <= 0.02 ? `Your recent running predicts ${hms(pred)}, in line with your ${hms(goal.targetS)} target.`
      : `Your recent running predicts ${hms(pred)}. ${hms(goal.targetS)} needs a fitness score of ${need.toFixed(1)}, up from ${vdot.toFixed(1)}.`);
    score += gap <= 0.02 ? 2 : gap <= 0.06 ? 1 : 0;
  } else if (vdot) { lines.push(`Your recent running predicts ${hms(predictTime(vdot, race.m))}.`); score += 1; }
  else lines.push('No run of 3 km or more in the last 12 weeks, so there is no time prediction yet.');
  lines.push(base >= race.minWeekKm ? `Weekly running of ${base.toFixed(0)} km is enough for a ${race.label}.` : `Weekly running averages ${base.toFixed(1)} km. About ${race.minWeekKm} km a week suits a ${race.label}.`);
  if (base >= race.minWeekKm) score += 1;
  lines.push(longest6wKm >= race.longReadyKm ? `Your longest run in six weeks, ${longest6wKm.toFixed(1)} km, covers the long-run need.` : `Your longest run in six weeks is ${longest6wKm.toFixed(1)} km. Aim to reach ${race.longReadyKm} km before race week.`);
  if (longest6wKm >= race.longReadyKm) score += 1;
  return score >= 3 ? { tone: 'good', title: 'On track', lines } : score >= 2 ? { tone: 'info', title: 'Getting there', lines } : { tone: 'warn', title: 'Needs more running', lines };
}

/** Whether a finished week landed in its plan's range. */
export function landed(plan: WeekPlan, week: WeekStats): boolean {
  const v = plan.unit === 'km' ? week.km.Run : week.moderateMin;
  return v >= plan.lo && v <= plan.hi * 1.05;
}
