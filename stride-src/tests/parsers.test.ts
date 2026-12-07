import { describe, expect, it } from 'vitest';
import { Encoder, Profile } from '@garmin/fitsdk';
import { parseActivityFile, parseGpx, parseTcx } from '../src/import/parsers';
import { toSamples } from '../src/import/samples';
import { hrDrift, splits } from '../src/analysis/activity';

const START = Date.UTC(2026, 11, 5, 2, 0, 0);

/** Made-up 2.5 km run at a steady 3 m/s (5:33 /km), one record per second. */
function makeFit(): Uint8Array {
  const enc = new Encoder();
  enc.onMesg(Profile.MesgNum.FILE_ID, <any>{ manufacturer: 'development', product: 1, timeCreated: new Date(START), type: 'activity' });
  for (let i = 0; i <= 833; i++) {
    enc.onMesg(Profile.MesgNum.RECORD, <any>{
      timestamp: new Date(START + i * 1000),
      distance: i * 3,
      speed: 3,
      heartRate: 140 + Math.floor(i / 100),
      cadence: 85,
      altitude: 500 + (i % 100 === 0 ? 1 : 0),
    });
  }
  return enc.close();
}

async function gzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const gpx = `<?xml version="1.0"?>
<gpx xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"><trk><trkseg>
${Array.from({ length: 121 }, (_, i) => `<trkpt lat="${(17.4 + i * 0.00003).toFixed(6)}" lon="78.4"><ele>540</ele><time>${new Date(START + i * 5000).toISOString()}</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${110 + (i % 3)}</gpxtpx:hr><gpxtpx:cad>55</gpxtpx:cad></gpxtpx:TrackPointExtension></extensions></trkpt>`).join('\n')}
</trkseg></trk></gpx>`;

const tcx = `<TrainingCenterDatabase><Activities><Activity Sport="Running"><Lap><Track>
${Array.from({ length: 61 }, (_, i) => `<Trackpoint><Time>${new Date(START + i * 10000).toISOString()}</Time><DistanceMeters>${i * 25}</DistanceMeters><HeartRateBpm><Value>${130 + i % 5}</Value></HeartRateBpm><Extensions><ns3:TPX><ns3:RunCadence>82</ns3:RunCadence></ns3:TPX></Extensions></Trackpoint>`).join('\n')}
</Track></Lap></Activity></Activities></TrainingCenterDatabase>`;

describe('activity files', () => {
  it('reads a gzipped FIT file into 5-second samples', async () => {
    const pts = await parseActivityFile('activities/1.fit.gz', await gzip(makeFit()));
    expect(pts.length).toBe(834);
    expect(pts[10].hr).toBe(140);
    expect(pts[10].speed).toBeCloseTo(3);
    expect(pts[10].cad).toBe(85);
    const s = toSamples('1', pts)!;
    expect(s.t.length).toBe(167);
    expect(s.dist[s.dist.length - 1]).toBeCloseTo(2499, 0);
  });

  it('computes km splits and a steady heart-rate drift', async () => {
    const s = toSamples('1', await parseActivityFile('a.fit', makeFit()))!;
    const sp = splits(s);
    expect(sp.map((p) => Math.round(p.meters))).toEqual([1000, 1000, 499]);
    expect(sp[0].seconds).toBeCloseTo(333.3, 0);
    expect(hrDrift(s)).toBeNull(); // under 20 minutes
  });

  it('reads GPX, deriving distance and speed from GPS', () => {
    const pts = parseGpx(gpx);
    expect(pts.length).toBe(121);
    const s = toSamples('2', pts)!;
    const total = s.dist[s.dist.length - 1];
    expect(total).toBeGreaterThan(390);
    expect(total).toBeLessThan(410); // 120 × 0.00003° of latitude is about 400 m
    expect(s.hr[0]).toBe(110);
    expect(s.cad[0]).toBe(55);
    expect(s.speed[60]).toBeCloseTo(total / 600, 1);
  });

  it('reads TCX with namespaced extensions', () => {
    const pts = parseTcx(tcx);
    expect(pts.length).toBe(61);
    expect(pts[5].dist).toBe(125);
    expect(pts[5].hr).toBe(130);
    expect(pts[5].cad).toBe(82);
  });

  it('rejects unknown files', async () => {
    await expect(parseActivityFile('x.txt', new Uint8Array())).rejects.toThrow();
  });
});
