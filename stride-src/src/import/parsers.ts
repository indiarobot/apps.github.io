import { Decoder, Stream } from '@garmin/fitsdk';
import type { RawPoint } from './samples';

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const SEMI = 180 / 2 ** 31;

export function parseFit(bytes: Uint8Array): RawPoint[] {
  const stream = Stream.fromByteArray(bytes);
  if (!Decoder.isFIT(stream)) throw new Error('Not a FIT file');
  const decoder = new Decoder(stream);
  const { messages } = decoder.read({ convertTypesToStrings: false, includeUnknownData: false, mergeHeartRates: true });
  const records = (messages.recordMesgs ?? []) as Record<string, unknown>[];
  return records.map((r) => {
    const ts = r.timestamp instanceof Date ? r.timestamp.getTime() : NaN;
    const lat = num(r.positionLat), lon = num(r.positionLong);
    return {
      time: ts,
      hr: num(r.heartRate),
      speed: num(r.enhancedSpeed) ?? num(r.speed),
      dist: num(r.distance),
      alt: num(r.enhancedAltitude) ?? num(r.altitude),
      cad: num(r.cadence) === null ? null : num(r.cadence)! + (num(r.fractionalCadence) ?? 0),
      lat: lat === null ? null : lat * SEMI,
      lon: lon === null ? null : lon * SEMI,
    };
  });
}

/** Text of the first matching tag inside a block, ignoring XML namespaces. */
function tag(block: string, name: string): string | null {
  const m = new RegExp(`<(?:[\\w-]+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`).exec(block);
  return m ? m[1].trim() : null;
}
const tagNum = (block: string, name: string) => { const v = tag(block, name); return v === null ? null : num(Number(v)); };
const attr = (open: string, name: string) => { const m = new RegExp(`\\b${name}="([^"]*)"`).exec(open); return m ? num(Number(m[1])) : null; };

/** GPX track points. Workers have no DOMParser, so this reads the few tags it needs directly. */
export function parseGpx(xml: string): RawPoint[] {
  const out: RawPoint[] = [];
  const re = /<trkpt\b([^>]*)>([\s\S]*?)<\/trkpt>/g;
  for (let m; (m = re.exec(xml)); ) {
    const [, open, body] = m;
    const time = tag(body, 'time');
    out.push({
      time: time ? Date.parse(time) : NaN,
      hr: tagNum(body, 'hr'),
      speed: tagNum(body, 'speed'),
      dist: null,
      alt: tagNum(body, 'ele'),
      cad: tagNum(body, 'cad'),
      lat: attr(open, 'lat'),
      lon: attr(open, 'lon'),
    });
  }
  return out;
}

export function parseTcx(xml: string): RawPoint[] {
  const out: RawPoint[] = [];
  const re = /<(?:[\w-]+:)?Trackpoint\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?Trackpoint>/g;
  for (let m; (m = re.exec(xml)); ) {
    const body = m[1];
    const time = tag(body, 'Time');
    const hrBlock = tag(body, 'HeartRateBpm');
    const runCad = tagNum(body, 'RunCadence');
    out.push({
      time: time ? Date.parse(time) : NaN,
      hr: hrBlock ? tagNum(hrBlock, 'Value') : null,
      speed: tagNum(body, 'Speed'),
      dist: tagNum(body, 'DistanceMeters'),
      alt: tagNum(body, 'AltitudeMeters'),
      cad: runCad ?? tagNum(body, 'Cadence'),
      lat: tagNum(body, 'LatitudeDegrees'),
      lon: tagNum(body, 'LongitudeDegrees'),
    });
  }
  return out;
}

export async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Parses any supported activity file by its name. */
export async function parseActivityFile(name: string, data: Uint8Array): Promise<RawPoint[]> {
  const lower = name.toLowerCase();
  const bytes = lower.endsWith('.gz') ? await gunzip(data) : data;
  const base = lower.replace(/\.gz$/, '');
  if (base.endsWith('.fit')) return parseFit(bytes);
  // Some exported GPX/TCX files start with blank space before the XML declaration; trim handles it.
  const text = new TextDecoder().decode(bytes).trim();
  if (base.endsWith('.gpx')) return parseGpx(text);
  if (base.endsWith('.tcx')) return parseTcx(text);
  throw new Error(`Unsupported file ${name}`);
}

// FIT sport numbers from the FIT profile.
const FIT_SPORT: Record<number, string> = { 1: 'Run', 11: 'Walk', 17: 'Hike', 2: 'Ride' };

/** The sport recorded in a file, as a Strava activity type, or null when the file doesn't say. */
export async function fileSport(name: string, data: Uint8Array): Promise<string | null> {
  const lower = name.toLowerCase();
  const bytes = lower.endsWith('.gz') ? await gunzip(data) : data;
  const base = lower.replace(/\.gz$/, '');
  if (base.endsWith('.fit')) {
    const d = new Decoder(Stream.fromByteArray(bytes));
    const { messages } = d.read({ convertTypesToStrings: false, includeUnknownData: false });
    const sport = (messages.sessionMesgs?.[0] as Record<string, unknown> | undefined)?.sport;
    return typeof sport === 'number' ? FIT_SPORT[sport] ?? 'Workout' : null;
  }
  const text = new TextDecoder().decode(bytes.slice(0, 4096));
  const t = (/<(?:\w+:)?type>([^<]+)</.exec(text)?.[1] ?? /Sport="([^"]+)"/.exec(text)?.[1] ?? '').toLowerCase();
  if (/run/.test(t)) return 'Run';
  if (/walk/.test(t)) return 'Walk';
  if (/hik/.test(t)) return 'Hike';
  if (/bik|cycl|ride/.test(t)) return 'Ride';
  return null;
}
