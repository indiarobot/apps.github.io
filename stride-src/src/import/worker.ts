/// <reference lib="webworker" />
import { BlobReader, TextWriter, ZipReader, configure } from '@zip.js/zip.js';
import Papa from 'papaparse';
import { isAllowed } from './allowlist';
import { fileType, mapActivities } from './csv';
import { db } from '../db';
import type { ImportSummary } from '../types';

// Already inside a worker, so zip.js should not start its own.
configure({ useWebWorkers: false });

export type WorkerMsg =
  | { kind: 'progress'; stage: string; pct: number }
  | { kind: 'done'; summary: ImportSummary }
  | { kind: 'error'; message: string };

const post = (m: WorkerMsg) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m);

self.onmessage = async (e: MessageEvent<File>) => {
  const file = e.data;
  try {
    post({ kind: 'progress', stage: 'Opening the zip', pct: 2 });
    const reader = new ZipReader(new BlobReader(file));
    const entries = await reader.getEntries();

    const filesByType: Record<string, number> = {};
    let skippedEntries = 0;
    let csvEntry: (typeof entries)[number] | undefined;
    for (const entry of entries) {
      if (entry.directory) continue;
      const kind = isAllowed(entry.filename);
      if (kind === 'csv') csvEntry = entry;
      else if (kind === 'activityFile') {
        const t = fileType(entry.filename);
        filesByType[t] = (filesByType[t] ?? 0) + 1;
      } else if (!kind) skippedEntries++;
    }
    if (!csvEntry || !('getData' in csvEntry) || !csvEntry.getData) {
      throw new Error("This zip has no activities.csv. Is it the archive from Strava's 'Download your account'?");
    }

    post({ kind: 'progress', stage: 'Reading the activity list', pct: 20 });
    const text = await csvEntry.getData(new TextWriter());
    await reader.close();

    const parsed = Papa.parse<string[]>(text, { skipEmptyLines: true });
    const [header, ...rows] = parsed.data;
    if (!header) throw new Error('activities.csv is empty.');
    const { activities } = mapActivities(header, rows);

    post({ kind: 'progress', stage: `Saving ${activities.length} activities`, pct: 70 });
    const summary: ImportSummary = {
      zipName: file.name,
      importedAt: new Date().toISOString(),
      activities: activities.length,
      filesByType,
      skippedEntries,
    };
    await db.transaction('rw', db.activities, db.meta, async () => {
      // Same activity id overwrites, so re-importing never duplicates.
      await db.activities.bulkPut(activities);
      await db.meta.put({ key: 'lastImport', value: summary });
    });
    post({ kind: 'done', summary });
  } catch (err) {
    post({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
