import { useEffect, useState } from 'preact/hooks';
import { db, deleteEverything, getHome, lastImport } from './db';
import type { Activity, ImportSummary } from './types';
import type { WorkerIn, WorkerMsg } from './import/worker';
import { ImportScreen } from './ui/ImportScreen';
import { Overview } from './ui/Overview';
import { ActivityDetail } from './ui/ActivityDetail';
import { WeekScreen } from './ui/WeekScreen';
import { GoalScreen } from './ui/GoalScreen';
import { DataScreen, type AddResult } from './ui/DataScreen';
import { fillWeather } from './weather';
import { Logo } from './ui/icons';

type View =
  | { kind: 'loading' }
  | { kind: 'empty'; error?: string }
  | { kind: 'importing'; stage: string; pct: number }
  | { kind: 'ready'; activities: Activity[]; summary: ImportSummary | null; justImported: boolean };

export interface FileProgress { read: number; total: number }

/** Swap screens with a cross-fade where the browser supports View Transitions. */
export function transition(fn: () => void) {
  const d = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (d.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) d.startViewTransition(fn);
  else fn();
}

const idFromHash = () => (location.hash.startsWith('#activity-') ? decodeURIComponent(location.hash.slice(10)) : null);
type Tab = 'week' | 'activities' | 'goal' | 'data';
const TABS: [Tab, string][] = [['week', 'Week'], ['activities', 'Activities'], ['goal', 'Goal'], ['data', 'Data']];
const tabFromHash = (): Tab => (TABS.find(([t]) => location.hash === `#${t}`)?.[0] ?? 'week');

export function App() {
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [files, setFiles] = useState<FileProgress | null>(null);
  const [openId, setOpenId] = useState<string | null>(idFromHash());
  const [tab, setTab] = useState(tabFromHash());
  const [samplesVersion, setSamplesVersion] = useState(0);
  /** Bumped when weather, goal or home city change, so screens reread them. */
  const [dataVersion, setDataVersion] = useState(0);
  const [weatherNote, setWeatherNote] = useState<string | null>(null);

  /** Fills weather from the home city for activities the export has none for. */
  async function refreshWeather(activities?: Activity[]) {
    const home = await getHome();
    if (!home) return;
    const acts = activities ?? (await db.activities.toArray());
    try {
      setWeatherNote('Looking up weather');
      const n = await fillWeather(home, acts, (d, t) => setWeatherNote(`Looking up weather, ${d} of ${t}`));
      setWeatherNote(n ? `Weather added for ${n} activit${n === 1 ? 'y' : 'ies'}` : null);
      setDataVersion((v) => v + 1);
    } catch (e) {
      setWeatherNote(e instanceof Error ? e.message : 'Weather lookup failed');
    }
  }

  async function load(justImported = false) {
    const [activities, summary] = await Promise.all([db.activities.orderBy('startUtc').reverse().toArray(), lastImport()]);
    transition(() => setView(activities.length ? { kind: 'ready', activities, summary, justImported } : { kind: 'empty' }));
    return activities;
  }

  useEffect(() => {
    load().then((acts) => refreshWeather(acts));
    const onHash = () => transition(() => { setOpenId(idFromHash()); if (!idFromHash()) setTab(tabFromHash()); });
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => { if (!openId) scrollTo({ top: 0 }); }, [openId === null]);

  function importZip(file: File) {
    if (!/\.zip$/i.test(file.name)) {
      setView({ kind: 'empty', error: `${file.name} isn't a zip file. Choose the export_….zip file Strava emailed you.` });
      return;
    }
    if (location.hash) history.replaceState(null, '', location.pathname);
    setOpenId(null); setTab('week');
    transition(() => setView({ kind: 'importing', stage: 'Opening the zip', pct: 2 }));
    const worker = new Worker(new URL('./import/worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<WorkerMsg>) => {
      const m = e.data;
      if (m.kind === 'progress') setView({ kind: 'importing', stage: m.stage, pct: m.pct });
      else if (m.kind === 'listReady') { setView({ kind: 'importing', stage: 'Done', pct: 100 }); setTimeout(() => load(true), 250); }
      else if (m.kind === 'files') { setFiles({ read: m.read, total: m.total }); setSamplesVersion((v) => v + 1); }
      else if (m.kind === 'done') {
        worker.terminate();
        setFiles(null);
        setView((v) => (v.kind === 'ready' ? { ...v, summary: m.summary } : v));
        refreshWeather();
      } else if (m.kind === 'error') {
        worker.terminate();
        setFiles(null);
        transition(() => setView({ kind: 'empty', error: m.message }));
      }
    };
    worker.postMessage({ kind: 'zip', file } satisfies WorkerIn);
  }

  /** Adds single FIT, GPX or TCX files without leaving the Data screen. */
  function addFiles(list: File[], onStage: (s: string) => void): Promise<AddResult> {
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./import/worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = async (e: MessageEvent<WorkerMsg>) => {
        const m = e.data;
        if (m.kind === 'progress') onStage(m.stage);
        else if (m.kind === 'added') {
          worker.terminate();
          const acts = await db.activities.orderBy('startUtc').reverse().toArray();
          setView((v) => (v.kind === 'ready' ? { ...v, activities: acts, justImported: false } : v));
          setSamplesVersion((v) => v + 1);
          refreshWeather(acts);
          resolve(m);
        } else if (m.kind === 'error') { worker.terminate(); reject(new Error(m.message)); }
      };
      worker.postMessage({ kind: 'files', files: list } satisfies WorkerIn);
    });
  }

  async function wipe() {
    await deleteEverything();
    transition(() => setView({ kind: 'empty' }));
  }

  const open = view.kind === 'ready' && openId ? view.activities.find((a) => a.id === openId) : undefined;

  return (
    <div class="shell">
      <header class="top">
        <a class="brand" aria-label="StridePulse home" hidden={view.kind === 'empty'} href="#" onClick={(e) => { if (openId) { e.preventDefault(); history.back(); } }}><Logo /></a>
        {view.kind === 'ready' && !open && (
          <nav class="tabs" aria-label="Sections">
            {TABS.map(([t, label]) => <a href={`#${t}`} aria-current={tab === t ? 'page' : undefined}>{label}</a>)}
          </nav>
        )}
      </header>
      {view.kind === 'empty' && <ImportScreen onFile={importZip} error={view.error} />}
      {view.kind === 'importing' && (
        <section class="progress enter" aria-live="polite">
          <div class="stage">{view.stage}</div>
          <div class="bar" role="progressbar" aria-valuenow={view.pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${view.pct}%` }} /></div>
        </section>
      )}
      {view.kind === 'ready' && open && <ActivityDetail activity={open} samplesVersion={samplesVersion} dataVersion={dataVersion} reading={files !== null} />}
      {view.kind === 'ready' && !open && tab === 'week' && <WeekScreen activities={view.activities} samplesVersion={samplesVersion} />}
      {view.kind === 'ready' && !open && tab === 'activities' && <Overview activities={view.activities} animate={view.justImported} files={files} />}
      {view.kind === 'ready' && !open && tab === 'goal' && <GoalScreen activities={view.activities} dataVersion={dataVersion} onChange={() => setDataVersion((v) => v + 1)} />}
      {view.kind === 'ready' && !open && tab === 'data' && (
        <DataScreen activities={view.activities} summary={view.summary} files={files} weatherNote={weatherNote} dataVersion={dataVersion}
          onImport={importZip} onAddFiles={addFiles} onDelete={wipe}
          onHomeChange={() => { setDataVersion((v) => v + 1); refreshWeather(view.activities); }} />
      )}
    </div>
  );
}
