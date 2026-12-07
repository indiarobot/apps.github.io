import { useEffect, useMemo, useState } from 'preact/hooks';
import { db } from '../db';
import type { Activity } from '../types';
import { ON_FOOT } from '../types';
import type { Samples } from '../import/samples';
import { hrDrift, smooth, splits } from '../analysis/activity';
import { duration, km, localDate, localTime, pace } from '../format';
import { LineChart } from './Chart';
import { conditions, heatAdjustedPace, heatSlowdownPct, type Weather } from '../analysis/heat';

const mmss = (secPerKm: number) => { const m = Math.floor(secPerKm / 60), s = Math.round(secPerKm % 60); return s === 60 ? `${m + 1}:00` : `${m}:${String(s).padStart(2, '0')}`; };

export function ActivityDetail({ activity: a, samplesVersion, dataVersion, reading }: { activity: Activity; samplesVersion: number; dataVersion: number; reading: boolean }) {
  const [s, setS] = useState<Samples | null | undefined>(undefined);
  const [wx, setWx] = useState<Weather | null>(null);
  useEffect(() => { db.weather.get(a.id).then((w) => setWx(w ?? null)); }, [a.id, dataVersion]);
  useEffect(() => { db.samples.get(a.id).then((v) => setS(v ?? null)); }, [a.id, samplesVersion]);
  useEffect(() => { scrollTo({ top: 0 }); }, [a.id]);

  const foot = ON_FOOT.has(a.type);
  const isRun = /Run/.test(a.type);
  const color = isRun ? 'var(--run)' : a.type === 'Hike' ? 'var(--hike)' : 'var(--walk)';

  const derived = useMemo(() => {
    if (!s) return null;
    const hasDist = s.dist.some((v) => !Number.isNaN(v));
    const x = hasDist ? Float32Array.from(s.dist, (d) => d / 1000) : Float32Array.from(s.t, (t) => t / 60);
    const sp = smooth(s.speed, 4);
    const paceY = Float32Array.from(sp, (v) => (v > 0.4 ? 1000 / v : NaN));
    const hrY = smooth(s.hr, 2);
    const hasHr = hrY.some((v) => !Number.isNaN(v));
    const hasPace = paceY.some((v) => !Number.isNaN(v));
    // Pace axis: middle 90% of values, rounded out to whole half-minutes.
    const vals = [...paceY].filter((v) => !Number.isNaN(v)).sort((p, q) => p - q);
    const q = (f: number) => vals[Math.floor((vals.length - 1) * f)];
    const paceDom: [number, number] = vals.length ? [Math.floor(q(0.05) / 30) * 30, Math.ceil(q(0.95) / 30) * 30 + 30] : [240, 720];
    const hrVals = [...hrY].filter((v) => !Number.isNaN(v));
    const hrDom: [number, number] = hrVals.length ? [Math.floor(Math.min(...hrVals) / 10) * 10, Math.ceil(Math.max(...hrVals) / 10) * 10] : [60, 180];
    const cadVals = [...s.cad].filter((v) => !Number.isNaN(v) && v > 20);
    const steps = foot && cadVals.length ? (cadVals.reduce((p, v) => p + v, 0) / cadVals.length) * 2 : null;
    const hrMean = hrVals.length ? [...s.hr].filter((v) => !Number.isNaN(v)).reduce((p, v, _, arr) => p + v / arr.length, 0) : null;
    return { hrMean, hasDist, x, paceY, hrY, hasHr, hasPace, paceDom, hrDom, splits: hasDist ? splits(s) : [], drift: hrDrift(s), steps };
  }, [s]);

  const fmtX = derived?.hasDist ? (v: number) => (v === 0 ? '0' : `${v.toFixed(v < 10 ? 1 : 0)} km`) : (v: number) => `${Math.round(v)} min`;
  const best = derived?.splits.filter((p) => p.meters === 1000).reduce<number | null>((b, p) => (b === null || p.seconds < b ? p.seconds : b), null);
  // Bars show speed: the fastest split fills the column.
  const fastest = derived?.splits.reduce((b, p) => Math.min(b, p.seconds / (p.meters / 1000)), Infinity) ?? 1;

  const cond = conditions(a, wx);
  const slow = cond ? heatSlowdownPct(cond.tempC, cond.humidity) : 0;
  const spk = a.distanceM && a.movingS && a.distanceM > 500 ? a.movingS / (a.distanceM / 1000) : null;

  return (
    <main class="enter">
      <a class="back" href="#" onClick={(e) => { e.preventDefault(); history.back(); }}>‹ All activities</a>
      <header class="dhead">
        <h1>{a.name || a.type}</h1>
        <div class="when">{localDate(a.startUtc)} at {localTime(a.startUtc)}, {a.type}</div>
      </header>

      <div class="kpis">
        {a.distanceM && a.distanceM > 50 ? <div class="kpi accent" style={{ borderColor: color }}><b class="display">{km(a.distanceM)}<small>km</small></b><span>Distance</span></div> : null}
        <div class="kpi"><b class="display">{duration(a.movingS)}</b><span>Moving time</span></div>
        {foot && pace(a.distanceM, a.movingS) && <div class="kpi"><b class="display">{pace(a.distanceM, a.movingS)}<small>/km</small></b><span>Average pace</span></div>}
        {(a.avgHr ?? derived?.hrMean) ? <div class="kpi"><b class="display">{Math.round((a.avgHr ?? derived?.hrMean)!)}<small>bpm</small></b><span>Average heart rate</span></div> : null}
        {a.elevGainM !== null && a.elevGainM > 0 && <div class="kpi"><b class="display">{Math.round(a.elevGainM)}<small>m</small></b><span>Climbed</span></div>}
        {derived?.steps && <div class="kpi"><b class="display">{Math.round(derived.steps)}</b><span>Steps per minute</span></div>}
        {cond ? <div class="kpi"><b class="display">{Math.round(cond.tempC)}°<small>C</small></b><span>{Math.round(cond.humidity * 100)}% humidity{cond.source === 'open-meteo' ? ', home city' : ''}</span></div>
          : a.tempC !== null && <div class="kpi"><b class="display">{Math.round(a.tempC)}°<small>C</small></b><span>Temperature</span></div>}
        {isRun && spk && slow >= 0.5 && <div class="kpi heat"><b class="display">{mmss(heatAdjustedPace(spk, slow))}<small>/km</small></b><span>Heat-adjusted pace, {slow.toFixed(slow < 3 ? 1 : 0)}% slowed</span></div>}
      </div>

      {s === undefined && <div class="pending">Loading…</div>}
      {s === null && (
        <div class="pending">
          {!a.file ? 'This activity was entered by hand, so there is no heart rate or pace detail.'
            : reading ? 'Still reading this activity file. It will appear here in a moment.'
            : "This activity's file couldn't be read, so only the summary is shown."}
        </div>
      )}

      {derived && derived.hasPace && foot && (
        <section class="chart">
          <h2>Pace</h2>
          <p>Faster is higher.</p>
          <LineChart data={{ x: derived.x, y: derived.paceY }} color={color} invert fmtY={mmss} fmtX={fmtX} domainY={derived.paceDom} />
        </section>
      )}
      {derived && derived.hasHr && (
        <section class="chart">
          <h2>Heart rate</h2>
          <p>{derived.drift === null ? 'Beats per minute.'
            : derived.drift < 5 ? `Steady: your pace per heartbeat dropped only ${Math.max(0, derived.drift).toFixed(1)}% from the first half to the second.`
            : `Your heart worked ${derived.drift.toFixed(1)}% harder for the same pace in the second half. Heat, hills or fatigue are the usual causes.`}</p>
          <LineChart data={{ x: derived.x, y: derived.hrY }} color="var(--danger)" fmtY={(v) => String(Math.round(v))} fmtX={fmtX} domainY={derived.hrDom} />
        </section>
      )}

      {derived && foot && derived.splits.length > 1 && (
        <section class="splits">
          <h2>Kilometre splits</h2>
          <table>
            <thead><tr><th>Km</th><th></th><th class="r">Pace</th><th class="r" title="Average heart rate">HR</th><th class="r">Climb</th></tr></thead>
            <tbody>
              {derived.splits.map((p, i) => {
                const spk = p.seconds / (p.meters / 1000);
                return (
                  <tr>
                    <td>{p.meters === 1000 ? p.km : (p.meters / 1000).toFixed(2)}</td>
                    <td class="barcell"><div class={`pbar${isRun ? ' run' : ''}${p.seconds === best ? ' best' : ''}`} style={{ width: `${(fastest / spk) * 100}%`, animationDelay: `${i * 40}ms`, color }} /></td>
                    <td class="r">{mmss(spk)}</td>
                    <td class="r">{p.avgHr ? Math.round(p.avgHr) : ''}</td>
                    <td class="r">{p.elevGain >= 1 ? `${Math.round(p.elevGain)} m` : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p class="note">Longer bars are faster. The outlined bar is your quickest full kilometre.</p>
        </section>
      )}
    </main>
  );
}
