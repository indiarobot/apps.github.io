import { useEffect, useState } from 'preact/hooks';
import { db, getHome, setHome, type Home } from '../db';
import type { Activity, ImportSummary } from '../types';
import type { FileProgress } from '../app';
import { kindOf } from '../analysis/week';
import { localDate } from '../format';
import { searchCity, type Place } from '../weather';
import { Lock } from './icons';

export interface AddResult { added: number; matched: number; replaced: number; failed: string[] }
const n0 = new Intl.NumberFormat();
const mb = (b: number) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1e3))} KB` : `${(b / 1e6).toFixed(b < 1e7 ? 1 : 0)} MB`);
const plural = (n: number, one: string, many = `${one}s`) => `${n0.format(n)} ${n === 1 ? one : many}`;

function addMessage(r: AddResult): string {
  const parts: string[] = [];
  if (r.added) parts.push(`${plural(r.added, 'new activity', 'new activities')} added`);
  if (r.matched) parts.push(`detail added to ${plural(r.matched, 'activity', 'activities')} you already had`);
  if (r.replaced) parts.push(`${plural(r.replaced, 'activity', 'activities')} you already had updated from the new file`);
  if (r.failed.length) parts.push(`${r.failed.join(', ')} couldn't be read`);
  return parts.length ? `${parts.join('. ')}.`.replace(/^./, (c) => c.toUpperCase()) : 'Nothing to add.';
}

export function DataScreen({ activities, summary, files, weatherNote, dataVersion, onImport, onAddFiles, onDelete, onHomeChange }: {
  activities: Activity[]; summary: ImportSummary | null; files: FileProgress | null; weatherNote: string | null; dataVersion: number;
  onImport: (f: File) => void; onAddFiles: (f: File[], onStage: (s: string) => void) => Promise<AddResult>; onDelete: () => void; onHomeChange: () => void;
}) {
  const [home, setHomeState] = useState<Home | null>(null);
  const [editing, setEditing] = useState(false);
  const [q, setQ] = useState('');
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [searchErr, setSearchErr] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [usage, setUsage] = useState<number | null>(null);
  const [counts, setCounts] = useState({ samples: 0, weather: 0 });

  useEffect(() => { getHome().then((h) => { setHomeState(h); setEditing(!h); }); }, [dataVersion]);
  useEffect(() => {
    navigator.storage?.estimate?.().then((e) => setUsage(e.usage ?? null)).catch(() => {});
    Promise.all([db.samples.count(), db.weather.count()]).then(([samples, weather]) => setCounts({ samples, weather }));
  }, [activities, dataVersion, files?.read]);

  const latest = activities[0] ? new Date(activities[0].startUtc) : null;
  const days = latest ? Math.floor((Date.now() - latest.getTime()) / 86400000) : 0;
  const foot = activities.filter((a) => kindOf(a.type) !== 'Other');
  const stravaWx = foot.filter((a) => a.tempC !== null && a.humidity !== null).length;

  async function search(e: Event) {
    e.preventDefault();
    if (q.trim().length < 2) return;
    setSearchErr(null);
    try { setPlaces(await searchCity(q.trim())); } catch (err) { setSearchErr(err instanceof Error ? err.message : 'City search failed'); }
  }
  async function choose(p: Place | null) {
    const h = p ? { name: p.detail ? `${p.name}, ${p.detail.split(', ').pop()}` : p.name, lat: p.lat, lon: p.lon } : null;
    await setHome(h);
    await db.weather.clear(); // weather belongs to the old city
    setHomeState(h); setEditing(false); setPlaces(null); setQ('');
    onHomeChange();
  }
  async function add(list: FileList | null) {
    if (!list?.length) return;
    setAdded(null); setAdding('Starting');
    try { setAdded(addMessage(await onAddFiles([...list], setAdding))); }
    catch (err) { setAdded(err instanceof Error ? err.message : 'Those files could not be added.'); }
    setAdding(null);
  }

  return (
    <main class="enter data">
      <h1>Your data</h1>

      <section class={`fresh${days > 14 ? ' stale' : ''}`}>
        <div class="display">{latest ? (days <= 0 ? 'Up to date' : `${plural(days, 'day')} old`) : 'No activities'}</div>
        <p>
          {latest && <>Your newest activity is from {localDate(activities[0].startUtc)}. </>}
          {summary && <>You imported {summary.zipName} on {localDate(summary.importedAt)}{summary.added !== undefined ? `, which added ${plural(summary.added, 'new activity', 'new activities')}` : ''}. </>}
          {days > 14 && 'A Strava export is a snapshot, so request a fresh one or add recent files from your watch below.'}
        </p>
      </section>

      <dl class="dfigs">
        <div><dt>Activities</dt><dd class="display">{n0.format(activities.length)}</dd></div>
        <div><dt>With full detail</dt><dd class="display">{n0.format(counts.samples)}</dd></div>
        <div><dt>Weather known</dt><dd class="display">{n0.format(Math.min(foot.length, stravaWx + counts.weather))}<small> of {n0.format(foot.length)}</small></dd></div>
        {usage !== null && <div><dt>Space used</dt><dd class="display">{mb(usage)}</dd></div>}
      </dl>

      <section class="dsec">
        <h2>Add activities</h2>
        <p>Add FIT, GPX or TCX files from your watch or another app for activities after your export. Adding a file again for an activity you already have replaces it with the new upload, and importing the same export again adds nothing twice. Prefer FIT files: on Strava, Export Original gives the watch's own distance, while Export GPX keeps only GPS points and can read up to 10% short.</p>
        <div class="actions">
          <label class={`btn${adding ? ' busy' : ''}`}>
            {adding ?? 'Add activity files'}
            <input type="file" multiple accept=".fit,.gpx,.tcx,.gz" hidden disabled={!!adding} onChange={(e) => { const el = e.currentTarget as HTMLInputElement; add(el.files); el.value = ''; }} />
          </label>
          <label class="btn quiet">
            Import a newer export
            <input type="file" accept=".zip,application/zip" hidden onChange={(e) => { const f = (e.currentTarget as HTMLInputElement).files?.[0]; if (f) onImport(f); }} />
          </label>
        </div>
        {added && <p class="result" role="status">{added}</p>}
      </section>

      <section class="dsec">
        <h2>Home city for weather</h2>
        <p>Strava saved the weather for {plural(stravaWx, 'walk or run', 'walks and runs')}. For the rest, StridePulse looks up your home city's hourly weather to adjust pace for heat.</p>
        {home && !editing && (
          <div class="actions"><strong class="home">{home.name}</strong><button class="ghost" onClick={() => setEditing(true)}>Change</button><button class="ghost" onClick={() => choose(null)}>Remove</button></div>
        )}
        {editing && (
          <form class="actions" onSubmit={search}>
            <input class="field" type="search" placeholder="City, for example Hyderabad" value={q} onInput={(e) => setQ((e.currentTarget as HTMLInputElement).value)} aria-label="Home city" />
            <button class="btn" type="submit">Find</button>
            {home && <button class="ghost" type="button" onClick={() => { setEditing(false); setPlaces(null); }}>Cancel</button>}
          </form>
        )}
        {places && (places.length
          ? <ul class="places">{places.map((p) => <li><button onClick={() => choose(p)}><b>{p.name}</b><span>{p.detail}</span></button></li>)}</ul>
          : <p class="result">No city found by that name.</p>)}
        {searchErr && <p class="result" role="alert">{searchErr}</p>}
        {weatherNote && <p class="result" role="status">{weatherNote}</p>}
        <p class="private"><Lock />Only the city's map position and the dates of your activities go to Open-Meteo, a free weather service. Never your routes, times of day or names.</p>
      </section>

      <section class="dsec danger-zone">
        <h2>Delete everything</h2>
        <p>Removes every activity, file, goal, rating and setting from this browser. Your Strava account is not touched.</p>
        {confirming
          ? <div class="actions"><button class="danger solid" onClick={onDelete}>Delete everything now</button><button class="ghost" onClick={() => setConfirming(false)}>Keep it</button></div>
          : <button class="danger" onClick={() => setConfirming(true)}>Delete everything</button>}
      </section>
    </main>
  );
}
