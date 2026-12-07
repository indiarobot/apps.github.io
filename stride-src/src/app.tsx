import { useEffect, useState } from 'preact/hooks';
import { db, deleteEverything, lastImport } from './db';
import type { Activity, ImportSummary } from './types';
import type { WorkerMsg } from './import/worker';
import { ImportScreen } from './ui/ImportScreen';
import { Overview } from './ui/Overview';
import { ActivityDetail } from './ui/ActivityDetail';
import { WeekScreen } from './ui/WeekScreen';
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
const tabFromHash = (): 'week' | 'activities' => (location.hash === '#activities' ? 'activities' : 'week');

export function App() {
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [files, setFiles] = useState<FileProgress | null>(null);
  const [openId, setOpenId] = useState<string | null>(idFromHash());
  const [tab, setTab] = useState(tabFromHash());
  const [samplesVersion, setSamplesVersion] = useState(0);

  async function load(justImported = false) {
    const [activities, summary] = await Promise.all([db.activities.orderBy('startUtc').reverse().toArray(), lastImport()]);
    transition(() => setView(activities.length ? { kind: 'ready', activities, summary, justImported } : { kind: 'empty' }));
  }

  useEffect(() => {
    load();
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
    setOpenId(null);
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
      } else {
        worker.terminate();
        setFiles(null);
        transition(() => setView({ kind: 'empty', error: m.message }));
      }
    };
    worker.postMessage(file);
  }

  async function wipe() {
    await deleteEverything();
    transition(() => setView({ kind: 'empty' }));
  }

  const open = view.kind === 'ready' && openId ? view.activities.find((a) => a.id === openId) : undefined;

  return (
    <div class="shell">
      <header class="top">
        <a class="brand" href="#" onClick={(e) => { if (openId) { e.preventDefault(); history.back(); } }}><Logo />Stride Notes</a>
        {view.kind === 'ready' && !open && (
          <nav class="tabs" aria-label="Sections">
            <a href="#week" aria-current={tab === 'week' ? 'page' : undefined}>Week</a>
            <a href="#activities" aria-current={tab === 'activities' ? 'page' : undefined}>Activities</a>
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
      {view.kind === 'ready' && open && <ActivityDetail activity={open} samplesVersion={samplesVersion} reading={files !== null} />}
      {view.kind === 'ready' && !open && tab === 'week' && <WeekScreen activities={view.activities} samplesVersion={samplesVersion} />}
      {view.kind === 'ready' && !open && tab === 'activities' && (
        <Overview activities={view.activities} summary={view.summary} animate={view.justImported} files={files} onDelete={wipe} onImport={importZip} />
      )}
    </div>
  );
}
