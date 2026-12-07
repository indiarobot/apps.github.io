# Stride Notes

Walking and running insights from your own Strava export. Everything runs in the browser: the zip is read on the device, stored in IndexedDB, and never uploaded.

## Develop

```
cd stride-src
npm install
npm run dev     # local dev server
npm test        # unit tests (made-up fixtures only, never real exports)
npm run build   # type-check, then build into ../stride, which GitHub Pages serves
```

Commit the rebuilt `../stride` folder along with source changes.

## What the import reads

Only `activities.csv`, files under `activities/`, `shoes.csv` and `bikes.csv` (see `src/import/allowlist.ts`). Everything else in the archive, such as messages, logins, followers and photos, is never opened.

## Export format notes

- `Activity Date` is UTC, e.g. `Dec 7, 2026, 1:37:29 AM`. It is shown in the viewer's time zone.
- Some column names repeat (`Distance`, `Elapsed Time`, `Max Heart Rate`, `Relative Effort`, `Commute`), so columns are found by name and occurrence. The second `Distance` is metres.
