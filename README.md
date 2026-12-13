# lifesystem

Personal life app: today, calendar, fitness, nutrition, walking, money, goals and body tracking.

## Layout

```
client/            React + Vite + Tailwind front end (port 5173, proxies /api to 5000)
  src/pages/         one file per route
  src/components/    shared UI at the top level, one folder per module (fitness, nutrition, finance…)
  src/lib/           pure logic, each with a *.test.ts beside it
  src/services/      API calls, one file per resource
  src/context/       auth, calendars, data-sync and toast providers
  src/types/         shared TypeScript types
server/            Express + Mongoose API (port 5000)
  src/routes/        URL → controller wiring, mounted in src/index.ts
  src/controllers/   request handlers
  src/models/        Mongoose schemas
  src/lib/           pure logic (routes, imports, iCal, Cloudinary…) with tests
  src/garmin/        Garmin Connect provider, sync and history
  src/scripts/       maintenance scripts (run with npm run <name> --prefix server)
  garmin-service/    Python worker the server calls to talk to Garmin
docs/              plans and audits; docs/imports holds JSON ready to import in the app
backups/           local data dumps from the backup/wipe scripts (gitignored)
```

## Commands

```bash
npm run install:all    # install root, client and server
npm run dev            # server + client together
npm test --prefix client
npm test --prefix server
npm run build          # what Heroku runs (client then server)
```

Environment variables live in the root `.env` (MONGO_URI, JWT_SECRET, STARLING_ACCESS_TOKEN,
GARMIN_TOKEN_KEY, ORS_API_KEY, CLOUDINARY_URL, PORT).

## Maintenance scripts (server)

| Script                    | What it does                                               |
| ------------------------- | ---------------------------------------------------------- |
| `seed`                    | Create a login user                                        |
| `nutrition:backup`        | Dump every nutrition collection to `backups/`              |
| `nutrition:clear-orphans` | Remove planned meals whose plan was deleted (`--apply`)    |
| `meals:clear`             | Clear a user's meal library                                |
| `fitness:wipe`            | Back up then delete a user's fitness data                  |
| `conditioning:wipe`       | Back up then delete conditioning sessions                  |
| `fitness:restore`         | Restore from a wipe backup (`RESTORE_FILE=…`)              |
| `budgets:weekly`          | Convert month-sliced weekly budgets to true weekly budgets |
| `garmin:send-test`        | Send a test workout to Garmin                              |
| `route:demo`              | Try route generation against openrouteservice              |

Deploy: the API runs on Heroku (root `Procfile`: `npm start` → `server/dist/index.js`); the client
is a static Vite build (`client/public/_redirects` for SPA routing).
