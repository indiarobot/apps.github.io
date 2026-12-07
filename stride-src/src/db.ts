import Dexie, { type Table } from 'dexie';
import type { Activity, ImportSummary } from './types';
import type { Samples } from './import/samples';
import type { Weather } from './analysis/heat';
import type { Goal } from './analysis/plan';

export class StrideDB extends Dexie {
  activities!: Table<Activity, string>;
  meta!: Table<{ key: string; value: unknown }, string>;
  samples!: Table<Samples, string>;
  ratings!: Table<Rating, string>;
  weather!: Table<Weather, string>;
  constructor() {
    super('stride-notes');
    this.version(1).stores({
      activities: 'id, startUtc, type',
      meta: 'key',
    });
    this.version(2).stores({ samples: 'activityId' });
    this.version(3).stores({ ratings: 'id' });
    this.version(4).stores({ weather: 'activityId' });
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

/** Home city for weather. Only its coordinates and activity dates are sent to Open-Meteo. */
export interface Home { name: string; lat: number; lon: number }
export const getHome = async () => ((await db.meta.get('home'))?.value as Home | undefined) ?? null;
export const setHome = (h: Home | null) => (h ? db.meta.put({ key: 'home', value: h }) : db.meta.delete('home'));
export const getGoal = async () => ((await db.meta.get('goal'))?.value as Goal | undefined) ?? null;
export const setGoal = (g: Goal | null) => (g ? db.meta.put({ key: 'goal', value: g }) : db.meta.delete('goal'));
