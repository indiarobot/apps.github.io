import type { Activity } from '../types';

/** Weather filled in from Open-Meteo for activities the export has no weather for. */
export interface Weather { activityId: string; tempC: number; humidity: number }
export interface Conditions { tempC: number; humidity: number; source: 'strava' | 'open-meteo' }

/** Temperature and humidity at the time of an activity: Strava's own values first, then Open-Meteo. */
export function conditions(a: Activity, wx?: Weather | null): Conditions | null {
  if (a.tempC !== null && a.humidity !== null) return { tempC: a.tempC, humidity: a.humidity, source: 'strava' };
  if (wx) return { tempC: wx.tempC, humidity: wx.humidity, source: 'open-meteo' };
  return null;
}

/** Dew point in °C (Magnus formula). humidity is 0 to 1. */
export function dewPointC(tempC: number, humidity: number): number {
  const a = 17.62, b = 243.12;
  const g = Math.log(Math.max(0.01, humidity)) + (a * tempC) / (b + tempC);
  return (b * g) / (a - g);
}

// Pace slowdown by temperature plus dew point in °F: a widely used runners' table
// (0% at 100 or below, about 1% at 120, 3% at 140, 6% at 160, 10% at 180).
const TABLE: [number, number][] = [[100, 0], [110, 0.5], [120, 1], [130, 2], [140, 3], [150, 4.5], [160, 6], [170, 8], [180, 10], [190, 12]];

/** Percent slower to expect at the same effort in this heat and humidity. */
export function heatSlowdownPct(tempC: number, humidity: number): number {
  const f = (c: number) => c * 9 / 5 + 32;
  const sum = f(tempC) + f(dewPointC(tempC, humidity));
  if (sum <= TABLE[0][0]) return 0;
  for (let i = 1; i < TABLE.length; i++) {
    const [x1, y1] = TABLE[i], [x0, y0] = TABLE[i - 1];
    if (sum <= x1) return y0 + ((sum - x0) / (x1 - x0)) * (y1 - y0);
  }
  return TABLE[TABLE.length - 1][1];
}

/** What a pace (seconds per km) would have been in cool weather at the same effort. */
export const heatAdjustedPace = (secPerKm: number, slowdownPct: number) => secPerKm / (1 + slowdownPct / 100);
