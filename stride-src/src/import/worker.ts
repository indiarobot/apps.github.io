/// <reference lib="webworker" />
import { BlobReader, TextWriter, Uint8ArrayWriter, ZipReader, configure, type Entry } from '@zip.js/zip.js';
import Papa from 'papaparse';
import { isAllowed } from './allowlist';
import { fileType, mapActivities } from './csv';
import { fileSport, parseActivityFile } from './parsers';
import { activityFromFile, findSame } from './single';
import { matchDistance, toSamples, type Samples } from './samples';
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
  | { kind: 'error'; message: string }
  /** Single files added outside an export. */
  | { kind: 'added'; added: number; matched: number; replaced: number; failed: string[] };

export type WorkerIn = { kind: 'zip'; file: File } | { kind: 'files'; files: File[] };

const post = (m: WorkerMsg) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m);
const norm = (p: string) => p.replace(/^\.?\//, '');

self.onmessage = async (e: MessageEvent<WorkerIn>) => {
  if (e.data.kind === 'files') return addFiles(e.data.files);
  const file = e.data.file;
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
    const known = new Set(await db.activities.toCollection().primaryKeys());
    const summary: ImportSummary = {
      zipName: file.name,
      importedAt: new Date().toISOString(),
      activities: activities.length,
      added: activities.filter((a) => !known.has(a.id)).length,
      filesByType,
      skippedEntries,
      filesRead: 0,
      filesFailed: 0,
    };
    // A single file added earlier for an activity now in the export is replaced by the export's version.
    const singles = (await db.activities.toArray()).filter((a) => a.id.startsWith('file-'));
    const replaced = singles.filter((s) => findSame(s, activities)).map((s) => s.id);
    await db.transaction('rw', db.activities, db.meta, db.samples, db.weather, async () => {
      // Same activity id overwrites, so re-importing never duplicates.
      await db.activities.bulkPut(activities);
      await db.activities.bulkDelete(replaced);
      await db.samples.bulkDelete(replaced);
      await db.weather.bulkDelete(replaced);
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
        let s = toSamples(a.id, await parseActivityFile(entry.filename, bytes));
        // GPX has no measured distance of its own; FIT and TCX do and are kept as recorded.
        if (s && /\.gpx(\.gz)?$/i.test(entry.filename)) s = matchDistance(s, a.distanceM);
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

/** Adds FIT, GPX or TCX files. A file for an activity already stored replaces its detail; nothing is added twice. */
async function addFiles(files: File[]) {
  let added = 0, matched = 0, replaced = 0;
  const failed: string[] = [];
  try {
    const existing = await db.activities.toArray();
    const haveSamples = new Set(await db.samples.toCollection().primaryKeys());
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      post({ kind: 'progress', stage: `Reading ${f.name}`, pct: Math.round(((i + 0.5) / files.length) * 100) });
      try {
        if (!/\.(fit|gpx|tcx)(\.gz)?$/i.test(f.name)) throw new Error('type');
        const bytes = new Uint8Array(await f.arrayBuffer());
        const points = await parseActivityFile(f.name, bytes);
        const t0 = Math.min(...points.map((p) => p.time).filter(Number.isFinite));
        const s = toSamples(`file-${Math.round(t0 / 1000)}`, points);
        if (!s) throw new Error('empty');
        const a = activityFromFile(f.name, points, s, await fileSport(f.name, bytes).catch(() => null));
        const same = findSame(a, existing);
        if (same && same.id.startsWith('file-')) {
          // Added from a file before: the new upload replaces it entirely, keeping its id.
          const next = { ...a, id: same.id };
          await db.transaction('rw', db.activities, db.samples, db.weather, async () => {
            await db.activities.put(next); await db.samples.put({ ...s, activityId: same.id }); await db.weather.delete(same.id);
          });
          existing[existing.indexOf(same)] = next; replaced++; continue;
        }
        if (same) {
          // In the Strava export: keep Strava's summary figures, replace the detail with this file.
          await db.samples.put({ ...(/\.gpx(\.gz)?$/i.test(f.name) ? matchDistance(s, same.distanceM) : s), activityId: same.id });
          if (!same.file) await db.activities.update(same.id, { file: a.file });
          if (haveSamples.has(same.id)) replaced++; else matched++;
          haveSamples.add(same.id); continue;
        }
        await db.transaction('rw', db.activities, db.samples, async () => { await db.activities.put(a); await db.samples.put(s); });
        existing.push(a); haveSamples.add(a.id); added++;
      } catch {
        failed.push(f.name);
      }
    }
    post({ kind: 'added', added, matched, replaced, failed });
  } catch (err) {
    post({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
  }
}
