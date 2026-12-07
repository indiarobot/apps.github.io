import type { Activity } from '../types';
import type { Samples } from '../import/samples';

export type Kind = 'Run' | 'Walk' | 'Hike' | 'Other';
export const kindOf = (type: string): Kind =>
  /Run/.test(type) ? 'Run' : type === 'Walk' ? 'Walk' : type === 'Hike' ? 'Hike' : 'Other';

/** Monday 00:00 in the viewer's time zone, as a local Date. */
export function weekStart(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (x.getDay() + 6) % 7; // Monday = 0
  x.setDate(x.getDate() - dow);
  return x;
}
export const weekKey = (d: Date) => { const s = weekStart(d); return `${s.getFullYear()}-${String(s.getMonth() + 1).padStart(2, '0')}-${String(s.getDate()).padStart(2, '0')}`; };
export function addWeeks(start: Date, n: number): Date { const x = new Date(start); x.setDate(x.getDate() + n * 7); return x; }

/**
 * Training load for one activity. Strava's Relative Effort when present (about 80% of
 * activities in a real export); otherwise minutes weighted by how demanding the sport usually is.
 */
const FALLBACK_PER_MIN: Record<Kind, number> = { Run: 1.0, Hike: 0.6, Walk: 0.3, Other: 0.5 };
export function activityLoad(a: Activity): number {
  if (a.relativeEffort !== null) return a.relativeEffort;
  return ((a.movingS ?? 0) / 60) * FALLBACK_PER_MIN[kindOf(a.type)];
}

/** Walking pace that counts as moderate activity (WHO: brisk walking, about 4.5 km/h or faster). */
export const MODERATE_WALK_MS = 4.5 / 3.6;
/** Heart rate at or above 64% of max counts as moderate intensity (ACSM). */
export const MODERATE_HR = 0.64;
const LIGHT_ONLY = /Yoga|Meditat|Stretch|Pilates/i;

/**
 * Minutes of one activity that count toward the WHO target of 150 to 300 moderate minutes.
 * Runs and hikes count in full. A walk counts when its average moving pace is brisk or its
 * average heart rate reaches moderate intensity; slow strolls do not. Other sports count in
 * full apart from light ones such as yoga.
 */
export function moderateMinutes(a: Activity, maxHr: number | null): number {
  const min = (a.movingS ?? 0) / 60;
  const k = kindOf(a.type);
  if (k === 'Run' || k === 'Hike') return min;
  if (k === 'Other') return LIGHT_ONLY.test(a.type) ? 0 : min;
  const brisk = !!a.distanceM && !!a.movingS && a.distanceM / a.movingS >= MODERATE_WALK_MS;
  const hrOk = !!maxHr && a.avgHr !== null && a.avgHr >= MODERATE_HR * maxHr;
  return brisk || hrOk ? min : 0;
}

export interface DayBar { date: Date; minutes: Record<Kind, number>; load: number }

export interface WeekStats {
  start: Date;
  activities: Activity[];
  activeMin: number;
  /** Minutes that count toward the WHO target. See moderateMinutes. */
  moderateMin: number;
  km: Record<Kind, number>;
  steps: number;
  load: number;
  /** Load from running and hiking only: the impact sports where sudden jumps lead to overuse injuries. */
  impactLoad: number;
  activeDays: number;
  days: DayBar[];
  runCount: number;
  longestRunKm: number;
  /** Share of on-foot heart-rate time above the easy ceiling (80% of max HR). Null without heart-rate data. */
  hardShare: number | null;
  /** Share of walking time faster than 5 km/h. Null without walks. */
  briskShare: number | null;
  /** On-foot activities with a feels-like temperature of 30 °C or more */
  hotCount: number;
}

export const EASY_CEILING = 0.8;
export const BRISK_MS = 5 / 3.6;
const isNum = (v: number) => !Number.isNaN(v);

export function summarizeWeek(start: Date, acts: Activity[], samples: Map<string, Samples>, maxHr: number | null): WeekStats {
  const km: Record<Kind, number> = { Run: 0, Walk: 0, Hike: 0, Other: 0 };
  const days: DayBar[] = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start); d.setDate(d.getDate() + i);
    return { date: d, minutes: { Run: 0, Walk: 0, Hike: 0, Other: 0 }, load: 0 };
  });
  let activeMin = 0, moderateMin = 0, steps = 0, load = 0, impactLoad = 0, runCount = 0, longestRun = 0, hotCount = 0;
  let hardT = 0, hrT = 0, briskT = 0, walkT = 0;
  for (const a of acts) {
    const k = kindOf(a.type);
    const min = (a.movingS ?? 0) / 60;
    activeMin += min;
    moderateMin += moderateMinutes(a, maxHr);
    km[k] += (a.distanceM ?? 0) / 1000;
    steps += a.steps ?? 0;
    load += activityLoad(a);
    if (k === 'Run' || k === 'Hike') impactLoad += activityLoad(a);
    const d = new Date(a.startUtc);
    const idx = Math.floor((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - start.getTime()) / 86400000);
    if (idx >= 0 && idx < 7) { days[idx].minutes[k] += min; days[idx].load += activityLoad(a); }
    if (k === 'Run') { runCount++; longestRun = Math.max(longestRun, (a.distanceM ?? 0) / 1000); }
    if (k !== 'Other' && (a.feelsLikeC ?? a.tempC ?? -99) >= 30) hotCount++;
    const s = samples.get(a.id);
    if (k !== 'Other' && s) {
      for (let i = 0; i < s.t.length; i++) {
        if (maxHr && isNum(s.hr[i])) { hrT += s.step; if (s.hr[i] > EASY_CEILING * maxHr) hardT += s.step; }
        if ((k === 'Walk' || k === 'Hike') && isNum(s.speed[i]) && s.speed[i] > 0.3) { walkT += s.step; if (s.speed[i] >= BRISK_MS) briskT += s.step; }
      }
    } else if (k === 'Walk' && a.distanceM && a.movingS) {
      walkT += a.movingS; if (a.distanceM / a.movingS >= BRISK_MS) briskT += a.movingS;
    }
  }
  return {
    start, activities: acts, activeMin, moderateMin, km, steps, load, impactLoad, days, runCount, longestRunKm: longestRun, hotCount,
    activeDays: days.filter((d) => Object.values(d.minutes).some((m) => m > 0)).length,
    hardShare: hrT >= 600 ? hardT / hrT : null,
    briskShare: walkT >= 600 ? briskT / walkT : null,
  };
}

/** Highest max heart rate seen on foot in the last year, ignoring the top 1% of readings as likely glitches. */
export function estimateMaxHr(acts: Activity[], now: Date): number | null {
  const since = now.getTime() - 365 * 86400000;
  const v = acts.filter((a) => kindOf(a.type) !== 'Other' && a.maxHr && Date.parse(a.startUtc) >= since).map((a) => a.maxHr!).sort((x, y) => x - y);
  if (v.length < 5) return null;
  return v[Math.floor((v.length - 1) * 0.99)];
}

export type Verdict = 'Get moving' | 'Build' | 'Hold steady' | 'Back off';
export interface Insight { id: string; tone: 'warn' | 'good' | 'info'; title: string; body: string; action?: string; rule: string }

export interface WeekReport { stats: WeekStats; prior: WeekStats[]; ratio: number | null; verdict: Verdict; sentence: string; insights: Insight[] }

const r0 = (n: number) => Math.round(n);
const r1 = (n: number) => (Math.round(n * 10) / 10).toFixed(1);

/** prior: the four weeks before, newest first. */
export function buildReport(stats: WeekStats, prior: WeekStats[], isCurrentWeek: boolean): WeekReport {
  const insights: Insight[] = [];
  // Load spikes are judged on running and hiking only. A jump in walking is low risk and usually welcome.
  const withData = prior.filter((w) => w.impactLoad > 0);
  const chronic = withData.length >= 2 ? prior.reduce((s, w) => s + w.impactLoad, 0) / prior.length : null;
  const ratio = chronic && chronic > 0 && stats.impactLoad >= 40 ? stats.impactLoad / chronic : null;
  const so = isCurrentWeek ? ' so far' : '';

  // 1. Load spike or dip against the last four weeks
  if (ratio !== null && ratio > 1.3) {
    insights.push({ id: 'load-spike', tone: 'warn', title: `Your running and hiking load jumped ${r0((ratio - 1) * 100)}%`,
      body: `This week's running and hiking load${so} is ${r1(ratio)}× your average of the four weeks before. Jumps above 30% in a week are linked with more overuse injuries.`,
      action: 'Make your next two sessions easy, and keep your longest effort the same length as last week.',
      rule: 'Running and hiking load this week ÷ weekly average of the previous 4 weeks is above 1.3 (Relative Effort, or minutes when missing)' });
  }
  // 2. WHO activity guideline, on moderate minutes only
  const min = stats.moderateMin;
  const slow = stats.activeMin - stats.moderateMin;
  const slowNote = slow >= 10 ? ` ${r0(slow)} more minutes were slow walking, which is good for you but doesn't count toward the target.` : '';
  if (min < 150) {
    insights.push({ id: 'active-low', tone: isCurrentWeek ? 'info' : 'warn', title: `${r0(min)} moderate minutes${so}, short of 150`,
      body: `The WHO recommends 150 to 300 minutes of moderate activity a week. Brisk walking counts.${slowNote}`,
      action: `Add ${r0(150 - min)} more minutes, for example ${Math.max(1, Math.ceil((150 - min) / 30))} brisk walk${Math.ceil((150 - min) / 30) > 1 ? 's' : ''} of 30 minutes.`,
      rule: 'Moderate minutes under 150: runs and hikes in full, walks at 4.5 km/h or faster or above 64% of max heart rate, other sports except yoga' });
  } else {
    insights.push({ id: 'active-ok', tone: 'good', title: `${r0(min)} moderate minutes${so}`,
      body: (min <= 300 ? 'Inside the WHO range of 150 to 300 minutes a week.' : 'Above the WHO range of 150 to 300 minutes, which brings extra health benefit.') + slowNote,
      rule: 'Moderate minutes of 150 or more: runs and hikes in full, walks at 4.5 km/h or faster or above 64% of max heart rate, other sports except yoga' });
  }
  // 3. Weekly ramp in distance on foot
  const foot = (w: WeekStats) => w.km.Run + w.km.Walk + w.km.Hike;
  const last = prior[0];
  if (!isCurrentWeek && last && foot(last) >= 5 && foot(stats) > foot(last) * 1.1 && foot(stats) - foot(last) >= 3) {
    insights.push({ id: 'ramp', tone: 'info', title: `Distance on foot up ${r0((foot(stats) / foot(last) - 1) * 100)}% on last week`,
      body: `${r1(foot(stats))} km against ${r1(foot(last))} km. Growing more than about 10% a week leaves little time to adapt.`,
      action: 'Hold this distance next week before building again.', rule: 'Walking, hiking and running distance rose more than 10% and 3 km on the previous week' });
  }
  // 4. Easy runs and walks done too hard (80/20)
  if (stats.hardShare !== null && stats.hardShare > 0.35) {
    insights.push({ id: 'too-hard', tone: 'warn', title: `${r0(stats.hardShare * 100)}% of your time on foot was hard`,
      body: 'Most endurance gains come from easy effort. A common target is about 80% easy and 20% hard.',
      action: 'Slow your easy days down until you can talk in full sentences.',
      rule: 'Heart rate above 80% of your max for more than 35% of walking and running time' });
  }
  // 5. Long-run share
  if (stats.runCount >= 2 && stats.km.Run >= 10 && stats.longestRunKm > 0.35 * stats.km.Run) {
    insights.push({ id: 'long-run', tone: 'info', title: `Your longest run was ${r0((stats.longestRunKm / stats.km.Run) * 100)}% of the week`,
      body: `${r1(stats.longestRunKm)} of ${r1(stats.km.Run)} km came in one run. Above about 35%, the long run carries a lot of the week's strain.`,
      action: 'Add a short easy run, or trim the long run slightly, to spread the load.',
      rule: 'Longest run is more than 35% of weekly running distance' });
  }
  // 6. Brisk walking, compared with the previous four weeks
  if (stats.briskShare !== null) {
    const priorBrisk = prior.map((w) => w.briskShare).filter((v): v is number => v !== null);
    const base = priorBrisk.length ? priorBrisk.reduce((s, v) => s + v, 0) / priorBrisk.length : null;
    const pct = r0(stats.briskShare * 100);
    const delta = base === null ? 0 : stats.briskShare - base;
    insights.push({ id: 'brisk', tone: delta >= 0.05 ? 'good' : delta <= -0.1 ? 'info' : 'good',
      title: delta >= 0.05 ? 'Your walks are getting brisker' : delta <= -0.1 ? 'Your walks were slower this week' : `${pct}% of walking time was brisk`,
      body: `${pct}% of walking time was faster than 5 km/h${base !== null ? `, against ${r0(base * 100)}% over the previous four weeks` : ''}. Brisk walking counts as moderate activity.`,
      rule: 'Share of walking time at 5 km/h or faster, from activity files where available' });
  }
  // 7. Heat
  if (stats.hotCount > 0) {
    insights.push({ id: 'heat', tone: 'info', title: `${stats.hotCount} session${stats.hotCount > 1 ? 's' : ''} in 30 °C or hotter`,
      body: 'Heat raises heart rate and slows pace at the same effort, so slower times on hot days are expected.',
      action: 'Go early, drink before you start, and judge effort by feel rather than pace.', rule: 'Feels-like temperature of 30 °C or more' });
  }

  let verdict: Verdict, sentence: string;
  if (ratio !== null && ratio > 1.3) { verdict = 'Back off'; sentence = 'You ran and hiked a lot more than usual. Keep the next few days easy so your body can catch up.'; }
  else if (min < 60 && !isCurrentWeek) { verdict = 'Get moving'; sentence = 'A quiet week. Short, easy walks are the best way back in.'; }
  else if (min < 150) { verdict = 'Build'; sentence = isCurrentWeek ? 'Room for more this week. Add an easy walk or run.' : 'You were under the WHO minimum. Add a little more next week.'; }
  else { verdict = 'Hold steady'; sentence = 'A balanced week. Keep this rhythm going.'; }

  const order = { warn: 0, info: 1, good: 2 };
  insights.sort((a, b) => order[a.tone] - order[b.tone]);
  return { stats, prior, ratio, verdict, sentence, insights };
}

export const INTENSITY = ['Light', 'Moderate', 'Hard', 'Very hard'] as const;
export type Intensity = 0 | 1 | 2 | 3;

/** Median load of active days in the given weeks: what a usual day looks like for this person. Null with fewer than 5 active days. */
export function typicalDayLoad(weeks: WeekStats[]): number | null {
  const v = weeks.flatMap((w) => w.days.map((d) => d.load)).filter((x) => x > 0).sort((a, b) => a - b);
  return v.length >= 5 ? v[Math.floor(v.length / 2)] : null;
}

/**
 * How hard a day was relative to the usual active day: under 0.6× light, under 1.2× moderate,
 * under 1.8× hard, else very hard. Without enough history, fixed Relative Effort bands (25, 60, 120).
 */
export function dayIntensity(load: number, typical: number | null): Intensity {
  const r = typical ? load / typical : null;
  const [a, b, c] = r === null ? [load / 25, load / 60, load / 120] : [r / 0.6, r / 1.2, r / 1.8];
  return c >= 1 ? 3 : b >= 1 ? 2 : a >= 1 ? 1 : 0;
}
