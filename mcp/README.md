# AdminLife MCP

Lets Claude read and change your AdminLife data as you. There are two ways
to connect, and both use the same tools (`server/shared/src/mcp/tools.ts`):

| Build | Where it runs | Auth | Use it from |
| --- | --- | --- | --- |
| **Remote** (`/mcp` on the API) | Heroku, inside the API | OAuth (sign in on a consent page) | Claude (web, desktop, mobile) as a custom connector, Claude Code |
| **Stdio** (this folder) | Your machine | A personal access token | Claude Desktop, Claude Code |

## Tools

| Tool | Scope | What it does |
| --- | --- | --- |
| `get_finance_month` | read | One month of the finance sheet: groups, rows, amounts, budgets, totals. `month` defaults to this month. |
| `apply_finance_plan` | write | Applies a finance plan from a month onwards. **Dry run by default**: it returns every change with before/after values and the new totals. Pass `dry_run: false` to write. |
| `get_meal_library` | read | The meal library: names, slots, macros per serving, ingredients, method. Filter by `query` or `types`. |
| `get_nutrition_plans` | read | Nutrition Plans with the targets in force, opening targets and every dated change. `active_on` for only the Plans running that day. |
| `get_meal_planner` | read | The planner day by day (default: this week, at most 42 days): meals per slot with status, away notes, totals, and what's left against the Plan. |
| `plan_meals` | write | Adds meals to planner slots as planned. Only adds; a slot with an away note is refused. **Dry run by default**, with each day's totals before and after. |
| `save_meals` | write | Adds library meals or edits them by name (only the fields given). New macros flow into days still only planned. **Dry run by default.** |
| `adjust_plan_targets` | write | A dated target change on a Plan, kept in its history; earlier days keep their targets. **Dry run by default.** |
| `create_nutrition_plan` | write | A new Plan (cut / maintain / gain) with daily targets (calories required) and optional kg per week. Refused if it overlaps another Plan. **Dry run by default.** |
| `delete_nutrition_plan` | write, deletes | Deletes a Plan by name. Meals and planner entries are not touched. **Dry run by default.** |
| `delete_meals` | write, deletes | Deletes library meals by name (or id), or `all: true`. Their planned entries go; eaten and skipped ones stay as history. An unknown name is an error. **Dry run by default.** |
| `clear_meal_planner` | write, deletes | Removes planner entries between two dates (inclusive), optionally by slot or name. Planned only, unless `include_logged: true`; away notes stay. Up to 366 days. **Dry run by default.** |
| `get_fitness_library` | read | Exercises, workouts, conditioning categories and sessions, in the backup file's shape, with ids. |
| `get_fitness_planner` | read | The fitness planner day by day (at most 63 days): entries with ids, skipped state, plan, day and week flags, and logs. |
| `save_fitness_library` | write | Adds or edits library items by name (`merge`, default, or `add`), through the same import the app's library backup uses. Never removes. **Dry run by default.** |
| `edit_fitness_planner` | write, deletes | Adds, moves, skips and removes planner entries, and sets or removes day/week flags, all-or-nothing. A removed entry that was sent to Garmin comes off the watch. **Dry run by default.** |
| `delete_fitness_items` | write, deletes | Deletes exercises, workouts, sessions or categories by id or name, with the app's knock-on effects (an exercise leaves its workouts; session logs are unlinked). **Dry run by default.** |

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
  goes through `inProcessApi`. That calls the same `applyFinance` / `readFinanceMonth` functions the REST routes
  use, as you, with per-tool scope checks and rate limits.
- `server/src/oauth/`: the OAuth 2.1 server. It supports dynamic registration, PKCE S256 only, rotating refresh
  tokens, and only hashes are stored. Access tokens only work on `/mcp`.
- `mcp/`: the stdio build. Its `ApiClient` calls the REST API over HTTPS (`/api/export/finance-month`,
  `/api/finances/import?dryRun=1`).

Tests: `npm test --prefix server/shared` (golden planner cases, tools over an in-memory MCP client),
`npm test --prefix server` (OAuth flows, finance dry run vs apply, an end-to-end OAuth + MCP run),
`npm test --prefix mcp`.
