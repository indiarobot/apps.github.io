import { useEffect, useMemo, useState } from 'preact/hooks';
import { db, type Rating } from '../db';
import type { Activity } from '../types';
import type { Samples } from '../import/samples';
import { streaks } from '../analysis/streaks';
import { INTENSITY, dayIntensity, typicalDayLoad, addWeeks, buildReport, estimateMaxHr, kindOf, summarizeWeek, weekKey, weekStart, type Insight, type Kind, type WeekStats } from '../analysis/week';

const n0 = new Intl.NumberFormat();
const dayFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const yearFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const wd = new Intl.DateTimeFormat(undefined, { weekday: 'narrow' });
const wdLong = new Intl.DateTimeFormat(undefined, { weekday: 'long' });
const KIND_NAME: Record<Kind, string> = { Walk: 'Walk', Hike: 'Hike', Run: 'Run', Other: 'Other' };
const KINDS: Kind[] = ['Walk', 'Hike', 'Run', 'Other'];
const VERDICT_TONE: Record<string, string> = { 'Back off': 'warn', 'Get moving': 'info', Build: 'info', 'Hold steady': 'good' };

function InsightCard({ insight: i, wk }: { insight: Insight; wk: string }) {
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState<Rating['value'] | null>(null);
  const id = `${wk}:${i.id}`;
  useEffect(() => { db.ratings.get(id).then((r) => setRating(r?.value ?? null)); }, [id]);
  const rate = async (value: Rating['value']) => { setRating(value); await db.ratings.put({ id, value, at: new Date().toISOString() }); };
  return (
    <li class={`insight ${i.tone}${open ? ' open' : ''}`}>
      <button class="ihead" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span class="dot" aria-hidden="true" />
        <span class="ititle">{i.title}</span>
        <svg class="chev" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" /></svg>
      </button>
      <div class="ibody"><div>
        <p>{i.body}</p>
        {i.action && <p class="iaction">{i.action}</p>}
        <p class="irule">Rule: {i.rule}.</p>
        <div class="rate" role="group" aria-label="Was this useful?">
          <button aria-pressed={rating === 'up'} onClick={() => rate('up')}>Helpful</button>
          <button aria-pressed={rating === 'down'} onClick={() => rate('down')}>Not helpful</button>
        </div>
      </div></div>
    </li>
  );
}

export function WeekScreen({ activities, samplesVersion }: { activities: Activity[]; samplesVersion: number }) {
  const latest = useMemo(() => weekStart(new Date(activities[0]?.startUtc ?? Date.now())), [activities]);
  const [offset, setOffset] = useState(0);
  const start = addWeeks(latest, -offset);
  const byWeek = useMemo(() => {
    const m = new Map<string, Activity[]>();
    for (const a of activities) { const k = weekKey(new Date(a.startUtc)); m.set(k, [...(m.get(k) ?? []), a]); }
    return m;
  }, [activities]);
  const maxHr = useMemo(() => estimateMaxHr(activities, new Date()), [activities]);
  const earliest = useMemo(() => weekStart(new Date(activities[activities.length - 1]?.startUtc ?? Date.now())), [activities]);

  const weeks = [0, 1, 2, 3, 4].map((k) => addWeeks(start, -k));
  const ids = weeks.flatMap((w) => (byWeek.get(weekKey(w)) ?? []).filter((a) => kindOf(a.type) !== 'Other' && a.file).map((a) => a.id));
  const [samples, setSamples] = useState<Map<string, Samples>>(new Map());
  useEffect(() => {
    let live = true;
    db.samples.bulkGet(ids).then((list) => { if (live) setSamples(new Map(list.filter((s): s is Samples => !!s).map((s) => [s.activityId, s]))); });
    return () => { live = false; };
  }, [weekKey(start), samplesVersion, activities]);

  const report = useMemo(() => {
    const stats = weeks.map((w) => summarizeWeek(w, byWeek.get(weekKey(w)) ?? [], samples, maxHr));
    const isCurrent = weekKey(new Date()) === weekKey(start);
    return buildReport(stats[0], stats.slice(1), isCurrent);
  }, [samples, maxHr, weekKey(start)]);
  const s = report.stats;
  const end = new Date(start); end.setDate(end.getDate() + 6);
  const maxDay = Math.max(30, ...s.days.map((d) => KINDS.reduce((x, k) => x + d.minutes[k], 0)));
  const usual = report.prior.filter((w) => w.activities.length).length >= 2 ? report.prior.reduce((x, w) => x + w.moderateMin, 0) / report.prior.length : null;
  const st = useMemo(() => streaks(activities, new Date(), maxHr), [activities, maxHr]);
  const wk = weekKey(start);
  const typical = typicalDayLoad(report.prior);

  return (
    <main class="enter week">
      <nav class="weeknav" aria-label="Choose week">
        <button class="ghost" disabled={start <= earliest} onClick={() => setOffset(offset + 1)} aria-label="Previous week">‹</button>
        <span>{dayFmt.format(start)} to {yearFmt.format(end)}</span>
        <button class="ghost" disabled={offset === 0} onClick={() => setOffset(offset - 1)} aria-label="Next week">›</button>
      </nav>

      <section class={`verdict ${VERDICT_TONE[report.verdict]}`} key={wk}>
        <div class="display vword">{report.verdict}</div>
        <p>{report.sentence}</p>
      </section>

      <div class="wfigs">
        <div class="wfig">
          <b class="display">{n0.format(Math.round(s.moderateMin))}<small>min</small></b>
          <span>Moderate{usual !== null ? `, usually ${n0.format(Math.round(usual))}` : ''}</span>
          <div class="who" aria-label="WHO weekly range 150 to 300 minutes">
            <i style={{ width: `${Math.min(100, (s.moderateMin / 360) * 100)}%` }} />
            <u style={{ left: `${(150 / 360) * 100}%` }} /><u style={{ left: `${(300 / 360) * 100}%` }} />
          </div>
          <small class="whonote">WHO range 150 to 300</small>
        </div>
        <div class="wfig walk"><b class="display">{(s.km.Walk + s.km.Hike).toFixed(1)}<small>km</small></b><span>Walked and hiked</span></div>
        <div class="wfig run"><b class="display">{s.km.Run.toFixed(1)}<small>km</small></b><span>Run</span></div>
        {s.steps > 0 && <div class="wfig"><b class="display">{n0.format(Math.round(s.steps / 1000))}<small>k</small></b><span>Steps</span></div>}
        {report.ratio !== null && <div class="wfig"><b class="display">{report.ratio.toFixed(2)}<small>×</small></b><span>Run and hike load vs usual</span></div>}
      </div>

      {offset === 0 && (st.who > 1 || st.active > 1) && (
        <div class="streaks">
          {st.who > 1 && <div><b class="display">{st.who}</b><span>weeks in a row at 150+ moderate minutes{st.whoBest > st.who ? `. Your best is ${st.whoBest}` : st.who > 1 ? ', your best yet' : ''}</span></div>}
          {st.active > 1 && <div><b class="display">{st.active}</b><span>weeks in a row with a walk, hike or run{st.activeBest > st.active ? `. Your best is ${st.activeBest}` : ''}</span></div>}
        </div>
      )}

      <div class="daybars" role="img" aria-label={`Active minutes each day, coloured by how hard the day was. ${s.days.map((d) => `${wdLong.format(d.date)} ${Math.round(KINDS.reduce((x, k) => x + d.minutes[k], 0))} minutes${d.load > 0 ? `, ${INTENSITY[dayIntensity(d.load, typical)].toLowerCase()}` : ''}`).join('; ')}`}>
        {s.days.map((d) => {
          const total = KINDS.reduce((x, k) => x + d.minutes[k], 0);
          const lvl = total > 0 ? dayIntensity(d.load, typical) : null;
          const parts = KINDS.filter((k) => d.minutes[k] > 0).map((k) => `${KIND_NAME[k]} ${Math.round(d.minutes[k])} min`).join(', ');
          return (
            <div class="day" title={total ? `${wdLong.format(d.date)}: ${Math.round(total)} min, ${INTENSITY[lvl!].toLowerCase()}. ${parts}` : undefined}>
              <div class={`stack${lvl !== null ? ` i${lvl}` : ''}`} style={{ height: `${(total / maxDay) * 100}%` }} />
              <span class="dmin">{total ? Math.round(total) : ''}</span>
              <span class="dname">{wd.format(d.date)}</span>
            </div>
          );
        })}
      </div>
      <ul class="ilegend" aria-hidden="true">
        {INTENSITY.map((name, i) => <li><i class={`i${i}`} />{name}</li>)}
        <li class="lnote">{typical ? 'compared with your usual active day' : 'by Relative Effort'}</li>
      </ul>

      <h2 class="ih">What this week says</h2>
      {s.activities.length === 0
        ? <p class="pending">No activities this week in your export. If you've been active since, import a newer export.</p>
        : <ul class="insights">{report.insights.map((i) => <InsightCard insight={i} wk={wk} key={`${wk}:${i.id}`} />)}</ul>}
      {maxHr && <p class="note">Effort zones use a max heart rate of {Math.round(maxHr)} bpm, the highest reliable reading from your last year of walks and runs.</p>}
    </main>
  );
}

export type { WeekStats };
