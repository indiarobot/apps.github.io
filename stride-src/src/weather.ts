import { db, type Home } from './db';
import type { Activity } from './types';
import type { Weather } from './analysis/heat';
import { kindOf } from './analysis/week';

export interface Place { name: string; detail: string; lat: number; lon: number }

/** City search. Sends only what was typed. */
export async function searchCity(q: string): Promise<Place[]> {
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=6&language=en&format=json&name=${encodeURIComponent(q)}`);
  if (!r.ok) throw new Error(`City search failed (${r.status})`);
  const j = await r.json() as { results?: { name: string; admin1?: string; country?: string; latitude: number; longitude: number }[] };
  return (j.results ?? []).map((x) => ({ name: x.name, detail: [x.admin1, x.country].filter(Boolean).join(', '), lat: x.latitude, lon: x.longitude }));
}

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** Hour key in UTC, matching Open-Meteo's timezone=GMT output, e.g. 2026-12-07T01:00 */
const hourKey = (ms: number) => new Date(Math.round(ms / 3600000) * 3600000).toISOString().slice(0, 13) + ':00';

/** Activities on foot that have no Strava weather and no filled weather yet. */
export async function needingWeather(acts: Activity[]): Promise<Activity[]> {
  const have = new Set(await db.weather.toCollection().primaryKeys());
  return acts.filter((a) => kindOf(a.type) !== 'Other' && (a.tempC === null || a.humidity === null) && !have.has(a.id));
}

/**
 * Hourly temperature and humidity for the home city, one request per year of history.
 * Open-Meteo's archive lags a few days, so the last 60 days come from its forecast service instead.
 */
export async function fillWeather(home: Home, acts: Activity[], onProgress?: (done: number, total: number) => void): Promise<number> {
  const todo = await needingWeather(acts);
  if (!todo.length) return 0;
  const mid = (a: Activity) => Date.parse(a.startUtc) + ((a.elapsedS ?? a.movingS ?? 0) * 1000) / 2;
  const recentCut = Date.now() - 60 * 86400000;
  const groups = new Map<string, Activity[]>();
  for (const a of todo) {
    const t = mid(a);
    const g = t >= recentCut ? 'recent' : String(new Date(t).getUTCFullYear());
    groups.set(g, [...(groups.get(g) ?? []), a]);
  }
  let filled = 0, done = 0;
  for (const [g, list] of groups) {
    const times = list.map(mid);
    const start = day(Math.min(...times)), end = day(Math.max(...times));
    const host = g === 'recent' ? 'https://api.open-meteo.com/v1/forecast' : 'https://archive-api.open-meteo.com/v1/archive';
    const url = `${host}?latitude=${home.lat.toFixed(2)}&longitude=${home.lon.toFixed(2)}&start_date=${start}&end_date=${end}&hourly=temperature_2m,relative_humidity_2m&timezone=GMT`;
    const r = await fetch(url);
    if (!r.ok) throw new Error(r.status === 429 ? 'Open-Meteo is busy. Try again later.' : `Weather lookup failed (${r.status})`);
    const j = await r.json() as { hourly?: { time: string[]; temperature_2m: (number | null)[]; relative_humidity_2m: (number | null)[] } };
    const idx = new Map((j.hourly?.time ?? []).map((t, i) => [t, i]));
    const rows: Weather[] = [];
    for (const a of list) {
      const i = idx.get(hourKey(mid(a)));
      const t = i === undefined ? null : j.hourly!.temperature_2m[i], h = i === undefined ? null : j.hourly!.relative_humidity_2m[i];
      if (t !== null && h !== null && t !== undefined && h !== undefined) rows.push({ activityId: a.id, tempC: t, humidity: h / 100 });
    }
    await db.weather.bulkPut(rows);
    filled += rows.length; done += list.length;
    onProgress?.(done, todo.length);
  }
  return filled;
}
