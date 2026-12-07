# Stride Notes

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

`public/staticwebapp.config.json` sets a Content Security Policy with `connect-src 'self'`, so the browser itself blocks the page from sending data to any other server.

## What the import reads

Only `activities.csv`, files under `activities/`, `shoes.csv` and `bikes.csv` (see `src/import/allowlist.ts`). Everything else in the archive, such as messages, logins, followers and photos, is never opened.

## Export format notes

- `Activity Date` is UTC, e.g. `Dec 7, 2026, 1:37:29 AM`. It is shown in the viewer's time zone.
- Some column names repeat (`Distance`, `Elapsed Time`, `Max Heart Rate`, `Relative Effort`, `Commute`), so columns are found by name and occurrence. The second `Distance` is metres.
