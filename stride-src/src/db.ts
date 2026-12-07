import Dexie, { type Table } from 'dexie';
import type { Activity, ImportSummary } from './types';
import type { Samples } from './import/samples';

export class StrideDB extends Dexie {
  activities!: Table<Activity, string>;
  meta!: Table<{ key: string; value: unknown }, string>;
  samples!: Table<Samples, string>;
  ratings!: Table<Rating, string>;
  constructor() {
    super('stride-notes');
    this.version(1).stores({
      activities: 'id, startUtc, type',
      meta: 'key',
    });
    this.version(2).stores({ samples: 'activityId' });
    this.version(3).stores({ ratings: 'id' });
  }
}

/** Helpful / Not helpful on one insight in one week. Kept on this device to rank insights later. */
export interface Rating { id: string; value: 'up' | 'down'; at: string }

export const db = new StrideDB();

export async function lastImport(): Promise<ImportSummary | null> {
  const row = await db.meta.get('lastImport');
  return (row?.value as ImportSummary) ?? null;
}

export async function deleteEverything(): Promise<void> {
  await db.delete();
  await db.open();
}
