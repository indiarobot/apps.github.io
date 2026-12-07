import { useEffect, useState } from 'preact/hooks';
import { db, deleteEverything, lastImport } from './db';
import type { Activity, ImportSummary } from './types';
import type { WorkerMsg } from './import/worker';
import { ImportScreen } from './ui/ImportScreen';
import { Overview } from './ui/Overview';
import { Logo } from './ui/icons';

type View =
  | { kind: 'loading' }
  | { kind: 'empty'; error?: string }
  | { kind: 'importing'; stage: string; pct: number }
  | { kind: 'ready'; activities: Activity[]; summary: ImportSummary | null; justImported: boolean };

/** Swap screens with a cross-fade where the browser supports View Transitions. */
function transition(fn: () => void) {
  const d = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (d.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) d.startViewTransition(fn);
  else fn();
}

export function App() {
  const [view, setView] = useState<View>({ kind: 'loading' });

  async function load(justImported = false) {
    const [activities, summary] = await Promise.all([db.activities.orderBy('startUtc').reverse().toArray(), lastImport()]);
    transition(() => setView(activities.length ? { kind: 'ready', activities, summary, justImported } : { kind: 'empty' }));
  }

  useEffect(() => { load(); }, []);

  function importZip(file: File) {
    if (!/\.zip$/i.test(file.name)) {
      setView({ kind: 'empty', error: `${file.name} isn't a zip file. Choose the export_….zip file Strava emailed you.` });
      return;
    }
    transition(() => setView({ kind: 'importing', stage: 'Opening the zip', pct: 2 }));
    const worker = new Worker(new URL('./import/worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<WorkerMsg>) => {
      const m = e.data;
      if (m.kind === 'progress') setView({ kind: 'importing', stage: m.stage, pct: m.pct });
      else {
        worker.terminate();
        if (m.kind === 'done') { setView({ kind: 'importing', stage: 'Done', pct: 100 }); setTimeout(() => load(true), 250); }
        else transition(() => setView({ kind: 'empty', error: m.message }));
      }
    };
    worker.postMessage(file);
  }

  async function wipe() {
    await deleteEverything();
    transition(() => setView({ kind: 'empty' }));
  }

  return (
    <div class="shell">
      <header class="top">
        <div class="brand"><Logo />Stride Notes</div>
        {view.kind === 'ready' && (
          <label class="ghost" style="display:inline-flex;align-items:center">
            Import a newer export
            <input type="file" accept=".zip,application/zip" hidden onChange={(e) => {
              const f = (e.currentTarget as HTMLInputElement).files?.[0]; if (f) importZip(f);
            }} />
          </label>
        )}
      </header>
      {view.kind === 'empty' && <ImportScreen onFile={importZip} error={view.error} />}
      {view.kind === 'importing' && (
        <section class="progress enter" aria-live="polite">
          <div class="stage">{view.stage}</div>
          <div class="bar" role="progressbar" aria-valuenow={view.pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${view.pct}%` }} /></div>
        </section>
      )}
      {view.kind === 'ready' && <Overview activities={view.activities} summary={view.summary} animate={view.justImported} onDelete={wipe} />}
    </div>
  );
}
