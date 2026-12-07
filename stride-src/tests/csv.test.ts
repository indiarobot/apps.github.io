import { describe, expect, it } from 'vitest';
import { columnIndex, fileType, mapActivities, parseStravaDate } from '../src/import/csv';
import { isAllowed } from '../src/import/allowlist';

// Made-up rows in the shape of Strava's export, including its repeated column names.
const header = ['Activity ID', 'Activity Date', 'Activity Name', 'Activity Type', 'Elapsed Time', 'Distance', 'Max Heart Rate',
  'Relative Effort', 'Activity Gear', 'Filename', 'Elapsed Time', 'Moving Time', 'Distance', 'Elevation Gain', 'Max Heart Rate',
  'Average Heart Rate', 'Relative Effort', 'Weather Temperature', 'Apparent Temperature', 'Humidity', 'Total Steps'];
const row = ['1001', 'Dec 7, 2026, 1:37:29 AM', 'Morning Walk', 'Walk', '3433', '5.07', '125.0', '8', 'Test Shoe', 'activities/1001.fit.gz',
  '3433.0', '3397.0', '5070.2', '12.0', '', '115.0', '8.0', '21.0', '22.0', '0.58', '6492.0'];

describe('activities.csv mapping', () => {
  it('finds repeated column names by occurrence', () => {
    expect(columnIndex(header, 'Distance', 1)).toBe(5);
    expect(columnIndex(header, 'Distance', 2)).toBe(12);
    expect(columnIndex(header, 'Distance', 3)).toBe(-1);
  });

  it('reads Activity Date as UTC', () => {
    expect(parseStravaDate('Dec 7, 2026, 1:37:29 AM')?.toISOString()).toBe('2026-12-07T01:37:29.000Z');
    expect(parseStravaDate('Jan 1, 2024, 12:05:00 PM')?.toISOString()).toBe('2024-01-01T12:05:00.000Z');
    expect(parseStravaDate('Jan 1, 2024, 12:05:00 AM')?.toISOString()).toBe('2024-01-01T00:05:00.000Z');
    expect(parseStravaDate('2024-01-01')).toBeNull();
  });

  it('maps a row using metres, the first Max Heart Rate and weather', () => {
    const { activities, skipped } = mapActivities(header, [row, ['', 'bad date']]);
    expect(skipped).toBe(1);
    const a = activities[0];
    expect(a.distanceM).toBe(5070.2);
    expect(a.movingS).toBe(3397);
    expect(a.maxHr).toBe(125);
    expect(a.avgHr).toBe(115);
    expect(a.relativeEffort).toBe(8);
    expect(a.humidity).toBe(0.58);
    expect(a.steps).toBe(6492);
    expect(a.file).toBe('activities/1001.fit.gz');
  });

  it('falls back to the km column when metres is empty', () => {
    const r = [...row]; r[12] = '';
    expect(mapActivities(header, [r]).activities[0].distanceM).toBeCloseTo(5070);
  });

  it('rejects a file without the key columns', () => {
    expect(() => mapActivities(['Name'], [])).toThrow();
  });
});

describe('zip allow-list', () => {
  it('opens only the activity list, activity files and gear', () => {
    expect(isAllowed('activities.csv')).toBe('csv');
    expect(isAllowed('activities/123.fit.gz')).toBe('activityFile');
    expect(isAllowed('activities/123.TCX.gz')).toBe('activityFile');
    expect(isAllowed('shoes.csv')).toBe('gear');
    for (const p of ['messaging.json', 'logins.csv', 'followers.csv', 'media/abc.jpg', 'profile.jpg', 'activities/x/../../logins.csv']) {
      expect(isAllowed(p)).toBeNull();
    }
  });

  it('names file types', () => {
    expect(fileType('activities/1.fit.gz')).toBe('fit.gz');
    expect(fileType('activities/1.gpx')).toBe('gpx');
  });
});
