# StridePulse

Walking and running insights from your own Strava export. Everything runs in the browser: the zip is read on the device, stored in IndexedDB, and never uploaded.

## Develop

```
cd stride-src
npm install
npm run dev     # local dev server
npm test        # unit tests (made-up fixtures only, never real exports)
npm run build   # type-check, then build into ../stride (not committed)
```

## Hosting

Azure Static Web Apps only. `.github/workflows/stride-azure.yml` builds, tests and deploys on every push to `main`, and gives each pull request its own preview URL. It needs the repo secret `AZURE_STATIC_WEB_APPS_API_TOKEN_STRIDE` (the Static Web App's deployment token); without it the deploy step is skipped. `stride-src` and `stride` are excluded from the Jekyll site, so GitHub Pages does not serve the app.

`public/staticwebapp.config.json` sets a Content Security Policy whose `connect-src` allows only the app itself and Open-Meteo (geocoding, archive and forecast), so the browser blocks the page from sending data anywhere else. Open-Meteo is called only after the user sets a home city, and receives only that city's coordinates and activity dates.

## What the import reads

Only `activities.csv`, files under `activities/`, `shoes.csv` and `bikes.csv` (see `src/import/allowlist.ts`). Everything else in the archive, such as messages, logins, followers and photos, is never opened.

## Export format notes

- `Activity Date` is UTC, e.g. `Dec 7, 2026, 1:37:29 AM`. It is shown in the viewer's time zone.
- Some column names repeat (`Distance`, `Elapsed Time`, `Max Heart Rate`, `Relative Effort`, `Commute`), so columns are found by name and occurrence. The second `Distance` is metres.

## Rules added in week 4

- Moderate minutes (WHO check): runs and hikes in full; walks only at 4.5 km/h or faster, or at 64% of max heart rate or more; other sports in full except yoga and similar.
- Heat-adjusted pace (runs): slowdown from temperature plus dew point in °F (0% at 100, about 3% at 140, 10% at 180). Weather comes from the export when present, else the home city via Open-Meteo.
- Running fitness: Jack Daniels' VDOT from the best heat-adjusted run of 3 km or more in the last 12 weeks; predictions and training paces follow from it.
- Weekly plan: race goals grow running about 10% a week toward a peak for the distance, with one long run (about a third) and one quality session, and a taper in the last one or two weeks. Habit goals grow moderate minutes about 10% a week toward 150, 225 or 300.
- Single files: FIT, GPX or TCX; matched to stored activities by start within 2 minutes and distance within 15%.
- GPX distance: GPX has only GPS points (often every 5 to 10 s), and joining them cuts corners, so tracks read short (a 6.1 km walk measured 5.56 km). For activities in the export, the file's distance and speed are scaled to Strava's measured distance when the ratio is between 0.75 and 1.33.
