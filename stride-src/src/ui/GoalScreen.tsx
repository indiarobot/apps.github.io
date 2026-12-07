import { useEffect, useMemo, useState } from 'preact/hooks';
import { db, getGoal, setGoal } from '../db';
import type { Activity } from '../types';
import { addWeeks, estimateMaxHr, kindOf, summarizeWeek, weekKey, weekStart } from '../analysis/week';
import { conditions, heatSlowdownPct, type Weather } from '../analysis/heat';
import { predictTime, recentFitness, trainingPaces } from '../analysis/vdot';
import { RACES, hms, landed, parseHms, planWeek, raceById, readiness, weeksToRace, type Goal, type RaceId } from '../analysis/plan';
import { localDate } from '../format';

const mmss = (s: number) => { const m = Math.floor(s / 60), x = Math.round(s % 60); return x === 60 ? `${m + 1}:00` : `${m}:${String(x).padStart(2, '0')}`; };
const dateFmt = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const shortFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function GoalForm({ initial, runner, onSave, onCancel }: { initial: Goal | null; runner: boolean; onSave: (g: Goal) => void; onCancel?: () => void }) {
  const [kind, setKind] = useState<Goal['kind']>(initial?.kind ?? (runner ? 'race' : 'habit'));
  const race0 = initial?.kind === 'race' ? initial : null;
  const [race, setRace] = useState<RaceId>(race0?.race ?? '10k');
  const [date, setDate] = useState(race0?.date ?? isoDay(addWeeks(new Date(), 10)));
  const [name, setName] = useState(race0?.name ?? '');
  const [target, setTarget] = useState(race0?.targetS ? hms(race0.targetS) : '');
  const [minutes, setMinutes] = useState(initial?.kind === 'habit' ? initial.minutes : 150);
  const targetS = target.trim() ? parseHms(target) : null;
  const badTarget = target.trim() !== '' && targetS === null;
  const past = date < isoDay(new Date());

  function save(e: Event) {
    e.preventDefault();
    const createdAt = initial?.createdAt ?? new Date().toISOString();
    if (kind === 'habit') onSave({ kind, minutes, createdAt });
    else if (!badTarget && !past && date) onSave({ kind, race, date, name: name.trim(), targetS, createdAt });
  }
  return (
    <form class="goalform" onSubmit={save}>
      <div class="choice" role="radiogroup" aria-label="Kind of goal">
        <button type="button" role="radio" aria-checked={kind === 'race'} onClick={() => setKind('race')}><b>Train for a race</b><span>A weekly running plan toward a date, with a time prediction.</span></button>
        <button type="button" role="radio" aria-checked={kind === 'habit'} onClick={() => setKind('habit')}><b>Build a walking habit</b><span>Reach and keep a weekly target of brisk minutes.</span></button>
      </div>
      {kind === 'race' ? (
        <div class="fields">
          <fieldset><legend>Distance</legend>
            <div class="pills">{RACES.map((r) => <button type="button" aria-pressed={race === r.id} onClick={() => setRace(r.id)}>{r.label}</button>)}</div>
          </fieldset>
          <label>Race day<input class="field" type="date" value={date} min={isoDay(new Date())} onInput={(e) => setDate((e.currentTarget as HTMLInputElement).value)} required /></label>
          {past && <small class="err">Choose a day from today on.</small>}
          <label>Target time <small>optional, h:mm:ss or mm:ss</small><input class="field" inputMode="numeric" placeholder="for example 55:00" value={target} onInput={(e) => setTarget((e.currentTarget as HTMLInputElement).value)} /></label>
          {badTarget && <small class="err">Write the time as h:mm:ss or mm:ss.</small>}
          <label>Race name <small>optional</small><input class="field" value={name} placeholder="for example Hyderabad 10K" onInput={(e) => setName((e.currentTarget as HTMLInputElement).value)} /></label>
        </div>
      ) : (
        <fieldset class="fields"><legend>Brisk minutes a week</legend>
          <div class="pills">{[150, 225, 300].map((m) => <button type="button" aria-pressed={minutes === m} onClick={() => setMinutes(m)}>{m}</button>)}</div>
          <small>The WHO recommends 150 to 300 minutes of moderate activity a week.</small>
        </fieldset>
      )}
      <div class="actions"><button class="btn" type="submit">Save goal</button>{onCancel && <button class="ghost" type="button" onClick={onCancel}>Cancel</button>}</div>
    </form>
  );
}

export function GoalScreen({ activities, dataVersion, onChange }: { activities: Activity[]; dataVersion: number; onChange: () => void }) {
  const [goal, setG] = useState<Goal | null | undefined>(undefined);
  const [editing, setEditing] = useState(false);
  const [wx, setWx] = useState<Map<string, Weather>>(new Map());
  useEffect(() => { getGoal().then(setG); db.weather.toArray().then((l) => setWx(new Map(l.map((w) => [w.activityId, w])))); }, [dataVersion]);

  const now = new Date();
  const thisWeek = weekStart(now);
  const maxHr = useMemo(() => estimateMaxHr(activities, now), [activities]);
  const byWeek = useMemo(() => {
    const m = new Map<string, Activity[]>();
    for (const a of activities) { const k = weekKey(new Date(a.startUtc)); m.set(k, [...(m.get(k) ?? []), a]); }
    return m;
  }, [activities]);
  const stats = (w: Date) => summarizeWeek(w, byWeek.get(weekKey(w)) ?? [], new Map(), maxHr);
  const priorOf = (w: Date) => [1, 2, 3, 4].map((k) => stats(addWeeks(w, -k)));
  const fitness = useMemo(() => recentFitness(activities, now, (a) => { const c = conditions(a, wx.get(a.id)); return c ? heatSlowdownPct(c.tempC, c.humidity) : 0; }), [activities, wx]);
  const runner = activities.filter((a) => kindOf(a.type) === 'Run' && Date.parse(a.startUtc) > now.getTime() - 84 * 86400000).length >= 4;

  async function save(g: Goal | null) { await setGoal(g); setG(g); setEditing(false); onChange(); }

  if (goal === undefined) return <main class="enter" />;
  if (!goal || editing) {
    return (
      <main class="enter goal">
        <h1>{goal ? 'Change your goal' : 'Set a goal'}</h1>
        <p class="lead">StridePulse turns it into a plan for each week, based on what you actually did in the four weeks before.</p>
        <GoalForm initial={goal} runner={runner} onSave={save} onCancel={goal ? () => setEditing(false) : undefined} />
      </main>
    );
  }

  const plan = planWeek(goal, priorOf(thisWeek), thisWeek, fitness?.vdot ?? null);
  const cur = stats(thisWeek);
  const done = plan.unit === 'km' ? cur.km.Run : cur.moderateMin;
  // Weeks finished since the goal was set, newest first, at most six.
  const since = weekStart(new Date(goal.createdAt));
  const history: { start: Date; hit: boolean }[] = [];
  for (let w = addWeeks(thisWeek, -1); w >= since && history.length < 6; w = addWeeks(w, -1)) {
    history.push({ start: w, hit: landed(planWeek(goal, priorOf(w), w, fitness?.vdot ?? null), stats(w)) });
  }
  const race = goal.kind === 'race' ? raceById(goal.race) : null;
  const left = goal.kind === 'race' ? weeksToRace(goal.date, thisWeek) : null;
  const raceOver = goal.kind === 'race' && goal.date < isoDay(now);
  const longest6 = Math.max(0, ...activities.filter((a) => kindOf(a.type) === 'Run' && Date.parse(a.startUtc) > now.getTime() - 42 * 86400000).map((a) => (a.distanceM ?? 0) / 1000));
  const ready = goal.kind === 'race' ? readiness(goal, fitness?.vdot ?? null, priorOf(thisWeek), longest6) : null;
  const paces = fitness ? trainingPaces(fitness.vdot) : null;
  const pct = Math.min(100, (done / plan.hi) * 100);

  return (
    <main class="enter goal">
      <header class="ghead">
        <h1>{goal.kind === 'race' ? (goal.name || race!.label) : `${goal.minutes} brisk minutes a week`}</h1>
        <p>{goal.kind === 'race'
          ? <>{race!.label} on {dateFmt.format(new Date(goal.date + 'T00:00'))}{goal.targetS ? `, aiming for ${hms(goal.targetS)}` : ''}. {raceOver ? 'That day has passed.' : left === 0 ? "It's race week." : `${left} week${left === 1 ? '' : 's'} to go.`}</>
          : 'A habit goal for walking, hiking and running.'}</p>
        <div class="actions"><button class="ghost" onClick={() => setEditing(true)}>{raceOver ? 'Set a new goal' : 'Change goal'}</button><button class="ghost" onClick={() => save(null)}>Remove goal</button></div>
      </header>

      {!raceOver && (
        <section class="plan">
          <div class="phead">
            <div><span class="pweek">This week, {shortFmt.format(thisWeek)} to {shortFmt.format(new Date(thisWeek.getFullYear(), thisWeek.getMonth(), thisWeek.getDate() + 6))}</span>
              <div class="display pword">{plan.headline}</div></div>
            <div class="prange display">{plan.lo} to {plan.hi}<small>{plan.unit === 'km' ? ' km of running' : ' minutes'}</small></div>
          </div>
          <div class="pbar" role="progressbar" aria-label="Done so far this week" aria-valuenow={Math.round(done)} aria-valuemin={0} aria-valuemax={plan.hi}>
            <i style={{ width: `${pct}%` }} /><u style={{ left: `${(plan.lo / plan.hi) * 100}%` }} />
          </div>
          <p class="pdone">{plan.unit === 'km' ? `${done.toFixed(1)} km` : `${Math.round(done)} minutes`} done so far in your data.</p>
          <ol class="sessions">
            {plan.sessions.map((s) => <li class={s.kind}><span class="sday">{s.day === (goal.kind === 'race' ? goal.date : '') ? localDate(s.day + 'T09:00') : s.day}</span><div><b>{s.what}</b>{s.detail && <small>{s.detail}</small>}</div></li>)}
          </ol>
          {plan.note && <p class="note">{plan.note}</p>}
          {history.length > 0 && (
            <div class="adh">
              <span>{history.filter((h) => h.hit).length} of the last {history.length} week{history.length > 1 ? 's' : ''} landed in the plan's range</span>
              <ol aria-hidden="true">{[...history].reverse().map((h) => <li class={h.hit ? 'hit' : ''} title={shortFmt.format(h.start)} />)}</ol>
            </div>
          )}
        </section>
      )}

      {ready && !raceOver && (
        <section class={`ready ${ready.tone}`}>
          <h2>{ready.title}</h2>
          <ul>{ready.lines.map((l) => <li>{l}</li>)}</ul>
        </section>
      )}

      {fitness && paces && (
        <section class="fitness">
          <h2>Your running fitness</h2>
          <p>From your best recent run, {fitness.from.name || 'a run'} on {localDate(fitness.from.startUtc)}: {((fitness.from.distanceM ?? 0) / 1000).toFixed(1)} km{Math.abs(fitness.adjustedS - (fitness.from.movingS ?? 0)) > 5 ? ', with its time adjusted for heat' : ''}. Training runs are rarely flat out, so these are cautious.</p>
          <div class="ftables">
            <table><caption>Predicted race times</caption><tbody>
              {RACES.map((r) => <tr class={goal.kind === 'race' && goal.race === r.id ? 'mine' : ''}><th>{r.label}</th><td class="display">{hms(predictTime(fitness.vdot, r.m))}</td></tr>)}
            </tbody></table>
            <table><caption>Training paces per km</caption><tbody>
              <tr><th>Easy</th><td class="display">{mmss(paces.easy[0])} to {mmss(paces.easy[1])}</td></tr>
              <tr><th>Steady-hard</th><td class="display">{mmss(paces.threshold)}</td></tr>
              <tr><th>Fast intervals</th><td class="display">{mmss(paces.interval)}</td></tr>
            </tbody></table>
          </div>
          <p class="note">Fitness score {fitness.vdot.toFixed(1)}, using Jack Daniels' VDOT tables.</p>
        </section>
      )}
    </main>
  );
}
