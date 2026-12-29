# AdminLife MCP

Lets Claude read and change your AdminLife data as you. There are two ways
to connect, and both use the same tools (`server/shared/src/mcp/tools.ts`):

| Build | Where it runs | Auth | Use it from |
| --- | --- | --- | --- |
| **Remote** (`/mcp` on the API) | Heroku, inside the API | OAuth (sign in on a consent page) | Claude (web, desktop, mobile) as a custom connector, Claude Code |
| **Stdio** (this folder) | Your machine | A personal access token | Claude Desktop, Claude Code |

## Tools

Every write is a **dry run by default** (`dry_run: false` to apply), checks every item before writing anything,
runs in one transaction and returns an `ApplyResult` (`ok`, `errors`, `warnings`, `summary`, `changes`, `auditId`).
Items are matched by name ignoring case, or by id; a name that matches two items is an error listing their ids.
Sending the same write again adds nothing.

**Finance and savings**

| Tool | Scope | Inputs | What it does |
| --- | --- | --- | --- |
| `get_finance_month` | read | `month?` | One month of the finance sheet: groups, rows, amounts, budgets, totals. Defaults to this month. |
| `apply_finance_plan` | write | `plan` | Applies a finance plan from a month onwards, with every change's before and after and the new totals. |
| `get_savings_targets` | read | | Every savings target, priority first: pot, monthly amount, months, interest, status and whether it counts in the total. Also the combined monthly amount, the next month it changes and the finishing order. |
| `save_savings_target` | write | `target?` (name or id to edit), `name?`, `mode?`, `target_amount?`, `monthly_amount?`, `starting_balance?`, `annual_interest_rate?`, `start_month?`, `end_month?`, `notes?`, `priority?`, `included?`, `rework?` | Adds a target or edits one. Only the fields sent change; a changed number reworks the figures with the app's own calculation. |

**Weekly review**

| Tool | Scope | Inputs | What it does |
| --- | --- | --- | --- |
| `get_weekly_review` | read | `today?` | The week as the Weekly review page scores it: training, food and weigh-ins, the weight trend against the Plan's rate, every active goal's verdict (at risk first), the next 14 days (training, events, goal dates, plan and phase changes), drinking days this month and last, sleep, everyday spending and the one focus. Parts that can't be read are listed in `missing`. |

**Goals**

| Tool | Scope | Inputs | What it does |
| --- | --- | --- | --- |
| `get_goals` | read | `status?`, `due_before?`, `tier?` | Every goal, fitness and life, with its tier, target, progress, checkpoints and a verdict (`done`, `on_track`, `at_risk`, `missed`, `no_data`) and its reason, judged as the Goals pages judge them. |
| `save_goals` | write | `goals?` (name, `new_name?`, `start?`, `due?`, `status?`, `tier?`, `notes?`, `served_by?`, `checkpoints?`, `track?`), `log?`, `tick?` | Adds or edits goals. `tier` is `half_year`, `full_year` or `stretch`, chosen by the user; `null` clears it to a supporting goal, and a third active half-year or full-year goal warns but saves. Tracks: `lift`, `reps`, `run` (with `on_date` for a race), `body` (kg and/or body fat, `needs_scan`), `number` and `milestones`. `log` records number-goal totals; `tick` ticks checkpoints by hand. |
| `delete_goals` | write, deletes | `goals` | Deletes goals by name or id, with their checkpoints and entries. The logs they read stay. |

**Body**

| Tool | Scope | Inputs | What it does |
| --- | --- | --- | --- |
| `get_body_log` | read | `start?`, `end?` | Weigh-ins (default: the last 90 days) with body fat and its method (scan, scale, estimate), tape measurements, notes and photo counts; the smoothed trend, kg per week over four weeks and the last two fortnights' averages. |
| `save_body_log` | write, deletes | `readings?` (date, `weight_kg`, `body_fat_pct`, `body_fat_method`, waist, chest, hips, neck, arms, thighs in cm, `notes`), `remove?` (dates) | One reading per day: on a day that has one, a field left out keeps its value and null clears it; a new day needs `weight_kg`. Removing a day with progress photos is refused. |

**Fitness**

| Tool | Scope | Inputs | What it does |
| --- | --- | --- | --- |
| `get_fitness_library` | read | `scope?`, `query?` | Exercises, workouts, conditioning categories and sessions (with `dayRole`: match or club), with ids. |
| `save_fitness_library` | write | `exercises?`, `workouts?`, `categories?`, `sessions?`, `mode?` | Adds or edits library items by name, through the app's library import. Never removes. |
| `delete_fitness_items` | write, deletes | `exercises?`, `workouts?`, `sessions?`, `categories?` | Deletes library items with the app's knock-on effects. |
| `get_training_plans` | read | `plan?`, `schedule?` | Training plans: dates, goal, phases (with dates and which is current), loads by exercise and date, readiness rules, the week at a glance and how many sessions are scheduled; with `schedule`, the day-by-day schedule. |
| `save_training_plan` | write | `plan?`, `name?`, `start?`, `end?`, `goal?`, `phases?`, `loads?`, `readiness_rules?`, `sessions?` | Makes a full plan in one call, or edits one. Phases merge by name; loads merge by exercise and start day, and can take a phase's dates. Refuses overlapping phases or loads outside the plan. `sessions` places library workouts and sessions (`date`, `part`, `repeat?`) on the plan and the planner; ones already placed aren't placed twice. |
| `delete_training_plan` | write, deletes | `plan`, `keep_completed?` | Deletes a plan and the planner entries it placed (off the watch too). Done sessions stay unless `keep_completed` is false. Logs and library items stay. |
| `get_fitness_planner` | read | `start?`, `end?`, `include_log_details?` | The planner day by day (at most 63 days): entries with ids, their location, plan and phase, the list of training locations, skipped state, flags and logs; with details, each planned workout's loads for that day and each log's sets. |
| `edit_fitness_planner` | write, deletes | `add?` (with `location?`, `plan?` and `repeat?`: `every_weeks`, `until`, `except`), `update?` (move, skip, `replace`, `location`, attach to a plan), `remove?`, `notes?`, `locations?` | Places, moves, swaps, skips and removes planner entries, sets where each is done, and adds, renames, recolours or deletes training locations. Re-sending an add places nothing new, even where an entry has since been moved or swapped. A removed entry sent to Garmin comes off the watch. |
| `save_fitness_logs` | write, deletes | `add?` (workout or session or `name`, `duration_min`, `distance_km`, `time`, `rpe`, `feel`, `notes`, `sets`), `update?`, `remove?` | Logs what was done, as the app logs it. The same item on the same day twice is refused. A run linked from the watch is let go, not deleted. |
| `get_personal_bests` | read | `exercise?`, `since?` | Per exercise: the heaviest set, best estimated one-rep max and biggest session, and when the heaviest set was last beaten. The fastest 1 km, 5 km, 10 km, half and full marathon from watch and logged runs (the fastest stretch of a longer run counts), and the longest run. |

**Nutrition**

| Tool | Scope | Inputs | What it does |
| --- | --- | --- | --- |
| `get_meal_library` | read | `query?`, `types?` | The meal library: slots, macros per serving, ingredients, method. |
| `get_nutrition_plans` | read | `active_on?` | Plans with their targets in force, every dated change, goal and training-day settings. |
| `get_meal_planner` | read | `start?`, `end?` | The planner day by day (at most 42 days): meals per slot, away notes, totals, the day's type (`rest`, `standard`, `hard`, with the reason) and its targets after the training-day shift. |
| `plan_meals` | write | `placements` | Adds meals to planner slots as planned. Only adds; a slot with an away note is refused. |
| `save_meals` | write | `meals` | Adds library meals or edits them by name. New macros flow into days still only planned. |
| `create_nutrition_plan` | write | `name`, `type`, `start_date`, `end_date`, `targets`, `weekly_rate_kg?`, `goal?`, `training_days?` (`hard_kcal`, `rest_kcal`, `balance_week`), `notes?` | A new Plan. With `training_days`, calories move by the day's training; `balance_week` keeps each Monday–Sunday week averaging the target. Refused if it overlaps another Plan. |
| `edit_nutrition_plan` | write | `plan`, `name?`, `type?`, `start_date?`, `end_date?`, `weekly_rate_kg?`, `goal?`, `training_days?`, `notes?` | Edits a Plan. Only the fields sent change; null clears one. Refuses an overlap, or dates that would strand a target change. |
| `adjust_plan_targets` | write | `plan`, `effective_from`, `targets`, `reason?` | A dated target change kept in the Plan's history. |
| `delete_nutrition_plan` | write, deletes | `plan` | Deletes a Plan by name. Meals and planner entries stay. |
| `delete_meals` | write, deletes | `meals?`, `all?` | Deletes library meals. Their planned entries go; eaten and skipped ones stay. |
| `clear_meal_planner` | write, deletes | `start`, `end`, `slots?`, `meal?`, `include_logged?` | Removes planner entries between two dates. Planned only unless `include_logged`. |

**Calendar**

| Tool | Scope | Inputs | What it does |
| --- | --- | --- | --- |
| `get_calendar` | read | `start?`, `end?`, `calendar?`, `query?` | Calendars and every event between two days (at most a year), repeats expanded into occurrences, with ids, part of the day, time, notes, location, type and flags. Imported meetings are marked read-only. |
| `edit_calendar_events` | write, deletes | `add?`, `update?`, `remove?` | Adds, edits and removes events with the app's rules. `occurrence_date` changes or removes one occurrence of a repeating event; without it the whole series. Two events on one calendar can't share a part of a day. |
| `edit_calendars` | write, deletes | `add?`, `update?`, `remove?` | Adds, renames, recolours, shows or hides calendars, or sets the default. A removed calendar's events move to the default, as in the app; the default can't be removed. |
| `get_blocks` | read | `start?`, `end?` | Blocks (what a stretch of time is for) touching the range, or all of them, with ids, dates, colour and note. The one covering today is marked `current`. |
| `edit_blocks` | write, deletes | `add?`, `update?`, `remove?` | Adds, edits and removes blocks. Two blocks can't share a day, checked on the final result of the whole call, so two can move together. |

Deletes are allowed, but every one is a dry run first, and each applied write
runs in one MongoDB transaction with its audit entry (source `mcp`, the tool
name, and every removed document in full). Library meals, exercises,
workouts, conditioning sessions and categories are soft-deleted (`deletedAt`)
and can be put back; planner entries, flags and Plans are removed, and their
whole documents stay in the audit entry. When a finance plan replaces a manual
figure, that figure is soft-deleted too.

## 1. Claude custom connector (remote, OAuth)

Production URL:

```
https://lifesystem-1c9a52d99924.herokuapp.com/mcp
```

(This is the Heroku API host, not adminlife.co. adminlife.co is the Netlify client.)

1. In Claude, go to **Settings → Connectors → Add custom connector**.
2. Name it `AdminLife` and paste the URL. Leave the OAuth client ID and secret empty, because Claude registers itself.
3. Click **Connect**. A small AdminLife page opens. Sign in with your AdminLife email and password. Untick
   "Allow changes" if you only want Claude to read.
4. In a chat, turn on the connector from the tools menu.

To disconnect, use **Profile → Access tokens → Connected apps → Disconnect** in AdminLife (or remove it in Claude).

Heroku config the server needs (set once):

```bash
heroku config:set -a lifesystem OAUTH_SECRET="$(node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))")"
heroku config:set -a lifesystem PUBLIC_BASE_URL=https://lifesystem-1c9a52d99924.herokuapp.com
```

### Trying it before deploying (tunnel)

Run your local API through a public tunnel, so Claude's servers can reach it.

```bash
cloudflared tunnel --url http://localhost:5000
```

It prints a URL like `https://random-words.trycloudflare.com`. In the repo-root `.env`, set:

```
PUBLIC_BASE_URL=https://random-words.trycloudflare.com
OAUTH_SECRET=<32+ random characters>
```

Restart the API (`npm run dev --prefix server`), then add the connector in Claude with
`https://random-words.trycloudflare.com/mcp`.

Your local `.env` points at the production database, so this reads and writes your real data. To try it on
throwaway data, run `npm run dev:memory --prefix server` instead. It starts on port 5055 with an in-memory
database and a test user (`DEV_EMAIL` / `DEV_PASSWORD` in `.env.example`). Tunnel port 5055 in that case.

The tunnel URL changes every time you start cloudflared, so update `PUBLIC_BASE_URL` and re-add the
connector each time. ngrok (`ngrok http 5000`) works the same way.

### MCP Inspector

```bash
npx @modelcontextprotocol/inspector
```

Choose transport **Streamable HTTP** and URL `http://localhost:5000/mcp` (or `:5055` with `dev:memory`).
Click **Connect**: the Inspector runs the OAuth flow in your browser, and its `localhost:6274` callback is
allowed. Then use **Tools → List Tools**, and call either tool.

## 2. Claude Code

Remote, with OAuth:

```bash
claude mcp add --transport http adminlife https://lifesystem-1c9a52d99924.herokuapp.com/mcp
```

Then run `/mcp` in Claude Code and choose **Authenticate** to sign in.

Or stdio, with a token (see below for building it):

```bash
claude mcp add adminlife -e ADMINLIFE_API_URL=https://lifesystem-1c9a52d99924.herokuapp.com -e ADMINLIFE_TOKEN=alpat_… -- node /absolute/path/to/lifesystem/mcp/dist/index.js
```

## 3. Claude Desktop (stdio)

1. Make a token in AdminLife: **Profile → Access tokens**. Tick "Allow changes" if Claude should be able to
   apply plans. Copy the token; it's only shown once.
2. Build this package (it builds `shared` first):

   ```bash
   npm install --prefix mcp && npm run build --prefix mcp
   ```

3. Add it to `~/Library/Application Support/Claude/claude_desktop_config.json`:

   ```json
   {
     "mcpServers": {
       "adminlife": {
         "command": "node",
         "args": ["/absolute/path/to/lifesystem/mcp/dist/index.js"],
         "env": {
           "ADMINLIFE_API_URL": "https://lifesystem-1c9a52d99924.herokuapp.com",
           "ADMINLIFE_TOKEN": "alpat_…"
         }
       }
     }
   }
   ```

4. Restart Claude Desktop.

Claude Desktop can also use the remote connector (section 1) instead, with no token or local build.

## How it fits together

- `server/shared/` (`@adminlife/shared`): the Zod finance reader and planner, the apply contract (`ApplyResult`), the tool
  definitions, and `createAdminLifeMcpServer(apiFor)`. The tools only see an `ApiClient` interface.
- `server/src/mcp/`: the remote build. `/mcp` checks the bearer token (OAuth or PAT), and then each tool call
  goes through `inProcessApi`. That calls the same read and apply functions (`server/src/imports/`) the REST
  routes use, as you, with per-tool scope checks and rate limits (per token: 120 reads and 20 writes a minute;
  a dry run counts as a write).
- `server/shared/src/judging/`: the rules both the app and the server judge by (goal verdicts, phases and loads,
  day types and training-day calories, savings figures, the weekly review's scores, weight and nutrition trends),
  so a verdict over MCP is the verdict on the page.
- `server/src/oauth/`: the OAuth 2.1 server. It supports dynamic registration, PKCE S256 only, rotating refresh
  tokens, and only hashes are stored. Access tokens only work on `/mcp`.
- `mcp/`: the stdio build. Its `ApiClient` calls the REST API over HTTPS: reads under `/api/export/*`
  (for example `/api/export/goals`, `/api/export/weekly-review`), writes on each area's apply route with
  `?dryRun=1` for a dry run (for example `/api/goals/apply`, `/api/plans/save`, `/api/workout-logs/apply`).

Tests: `npm test --prefix server/shared` (golden planner cases, tools over an in-memory MCP client),
`npm test --prefix server` (OAuth flows, every tool's dry run / bad input / audit / re-run, and two end-to-end
OAuth + MCP runs: `src/mcp/e2e.test.ts`, and `src/mcp/plan2027.e2e.test.ts`, which builds a 2027 plan end to end),
`npm test --prefix mcp`.
