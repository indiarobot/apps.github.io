export const km = (m: number | null) => (m === null ? '' : (m / 1000).toFixed(2));

export function duration(s: number | null): string {
  if (s === null) return '';
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.round(s % 60);
  return h ? `${h} h ${String(m).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

/** Minutes per km, e.g. 6:12. */
export function pace(distanceM: number | null, movingS: number | null): string {
  if (!distanceM || !movingS || distanceM < 50) return '';
  const spk = movingS / (distanceM / 1000);
  const m = Math.floor(spk / 60), s = Math.round(spk % 60);
  return s === 60 ? `${m + 1}:00` : `${m}:${String(s).padStart(2, '0')}`;
}

const dateFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
/** Shown in the viewer's own time zone; the export itself is UTC. */
export const localDate = (iso: string) => dateFmt.format(new Date(iso));
export const localTime = (iso: string) => timeFmt.format(new Date(iso));
