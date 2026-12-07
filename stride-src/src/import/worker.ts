/// <reference lib="webworker" />
import { BlobReader, TextWriter, Uint8ArrayWriter, ZipReader, configure, type Entry } from '@zip.js/zip.js';
import Papa from 'papaparse';
import { isAllowed } from './allowlist';
import { fileType, mapActivities } from './csv';
import { parseActivityFile } from './parsers';
import { toSamples, type Samples } from './samples';
import { db } from '../db';
import type { ImportSummary } from '../types';

// Already inside a worker, so zip.js should not start its own.
configure({ useWebWorkers: false });

export type WorkerMsg =
  | { kind: 'progress'; stage: string; pct: number }
  /** The activity list is saved and the overview can show; files continue in the background. */
  | { kind: 'listReady'; summary: ImportSummary }
  | { kind: 'files'; read: number; total: number }
  | { kind: 'done'; summary: ImportSummary }
  | { kind: 'error'; message: string };

const post = (m: WorkerMsg) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m);
const norm = (p: string) => p.replace(/^\.?\//, '');

self.onmessage = async (e: MessageEvent<File>) => {
  const file = e.data;
  let reader: ZipReader<unknown> | null = null;
  try {
    post({ kind: 'progress', stage: 'Opening the zip', pct: 2 });
    reader = new ZipReader(new BlobReader(file));
    const entries = await reader.getEntries();

    const filesByType: Record<string, number> = {};
    const fileEntries = new Map<string, Entry>();
    let skippedEntries = 0;
    let csvEntry: Entry | undefined;
    for (const entry of entries) {
      if (entry.directory) continue;
      const kind = isAllowed(entry.filename);
      if (kind === 'csv') csvEntry = entry;
      else if (kind === 'activityFile') {
        const t = fileType(entry.filename);
        filesByType[t] = (filesByType[t] ?? 0) + 1;
        fileEntries.set(norm(entry.filename), entry);
      } else if (!kind) skippedEntries++;
    }
    if (!csvEntry || csvEntry.directory) {
      throw new Error("This zip has no activities.csv. Is it the archive from Strava's 'Download your account'?");
    }

    post({ kind: 'progress', stage: 'Reading the activity list', pct: 20 });
    const text = await csvEntry.getData!(new TextWriter());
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
      filesRead: 0,
      filesFailed: 0,
    };
    await db.transaction('rw', db.activities, db.meta, async () => {
      // Same activity id overwrites, so re-importing never duplicates.
      await db.activities.bulkPut(activities);
      await db.meta.put({ key: 'lastImport', value: summary });
    });
    post({ kind: 'listReady', summary });

    // Activity files, newest first, skipping ones already read in an earlier import.
    const have = new Set(await db.samples.toCollection().primaryKeys());
    const todo = activities
      .filter((a) => a.file && fileEntries.has(norm(a.file)) && !have.has(a.id))
      .sort((a, b) => (a.startUtc < b.startUtc ? 1 : -1));
    let read = have.size, failed = 0;
    const total = have.size + todo.length;
    let batch: Samples[] = [];
    post({ kind: 'files', read, total });
    for (let i = 0; i < todo.length; i++) {
      const a = todo[i];
      const entry = fileEntries.get(norm(a.file!))!;
      try {
        if (entry.directory) throw new Error('directory');
        const bytes = await entry.getData!(new Uint8ArrayWriter());
        const s = toSamples(a.id, await parseActivityFile(entry.filename, bytes));
        if (s) batch.push(s); else failed++;
      } catch {
        failed++;
      }
      read++;
      if (batch.length >= 20 || i === todo.length - 1) {
        await db.samples.bulkPut(batch);
        batch = [];
        post({ kind: 'files', read, total });
      }
    }
    summary.filesRead = read - failed;
    summary.filesFailed = failed;
    await db.meta.put({ key: 'lastImport', value: summary });
    post({ kind: 'done', summary });
  } catch (err) {
    post({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
  } finally {
    await reader?.close().catch(() => {});
  }
};
