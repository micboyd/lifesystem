# MCP server for AdminLife — Phase 1 plan

Status: **approved 2026-12-19** with the decisions in §4. **2026-12-20:** §3.8 steps 1–2 are built, and so is the remote Streamable HTTP + OAuth server (brought forward from "later"). See §5 for what was built and where it differs from this plan. Next: deploy, then §3.8 step 3 (the small importers).

Goal: replace copy-paste JSON import/export with an MCP server, so Claude reads and changes
AdminLife data as me, through the production API, with one code path shared by the paste UI and
the MCP tools.

---

## 0. Where the codebase contradicts the brief

Decide these before Phase 2 starts. Each has a recommendation.

| #   | Brief assumes                           | What the code actually has                                                                                                                                                                                                                                                                                                                                       | Recommendation                                                                                                                                                                                                                                                                                         |
| --- | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A   | "Reuse the existing Zod schemas"        | **There is no Zod, or any schema library.** Validation is hand-written reader functions inside controllers (`readMeal`, `normaliseWorkouts`, `readBody` in nutrition phases, `planFinanceImport`, …). They're lenient: they coerce `"75"` to `75`, accept legacy keys (`meals`/`items`/a bare array) and collect human-readable errors.                                       | Add Zod in a new `shared/` package and port each importer's readers to a Zod schema **as that importer is refactored**, so the server and the MCP tool use the same schema. Before porting, pin the current behaviour with fixture tests (the files in `docs/imports/` plus the existing `*.test.ts`) so the port can't drift. |
| B   | "Tables", "soft deletes only"           | **MongoDB + Mongoose, and nothing is soft-deleted.** No model has `deletedAt` except `StarlingExclusion.archivedAt`. Every delete is a hard delete, and undo works by re-inserting the deleted documents with their original `_id` (`POST /api/restore`, `lib/restore.ts`). Several importers delete as a side effect (see §1, column "Deletes?").            | Adding `deletedAt` to the 10+ affected collections means changing every reader (lists, stats, totals, exports, Garmin sync). That's a large refactor. Instead: (1) MCP tools don't expose destructive modes in v1 (library `replace`, plan `replace`, undo-import). (2) Where an allowed write must remove documents, the full removed documents go into the audit log, and the existing `/api/restore` path can put them back. This is "recoverable", not "soft". **Your call:** this, or real soft deletes. |
| C   | Exporters are server functions to reuse | **Most exporters are client-only.** Calendar, planner, nutrition-phase, timebox, meal-library, exercise and the Fitness Export Center are pure functions in `client/src/lib/*` (or inline in components). Each one stitches together data from several list endpoints in the browser. Only the fitness library and training-plan exports exist on the server.                                       | Move those pure builders into `shared/` and add server read endpoints (`GET /api/export/...`) that call them. The drawers can keep building locally from the same shared function, so there's still one code path. The MCP read tools call the new endpoints.                                                                     |
| D   | Import = parse → validate → apply       | **Several imports are interactive, multi-request flows.** Name clashes are detected **in the browser** (`JsonImportPanel` + `ImportConflictList`), which sends back an `overwrite` map of `{name → id}`. Workouts need a `/import/preview` round trip to link fuzzy exercise names. Nutrition phases return a 400 with `missingMeals` and expect a retry with `skipMissingMeals`. | Move conflict detection to the server inside `applyX`, and turn every interactive choice into an explicit input (`on_conflict`, `links`, `missing_meals`). A dry run returns the conflicts and the choices, so Claude can show them to you and then re-call with decisions. The paste UI uses the same dry-run result, which lets the client-side conflict detection go.                  |
| E   | All importers are all-or-nothing        | Timebox import **skips bad items and imports the rest** (`importTimeboxes`). The others reject the whole payload.                                                                                                                                                                                                                                              | Make the MCP tool all-or-nothing (the dry run lists the bad items). Keep the UI's partial behaviour behind `{ partial: true }`.                                                                                                                                                                                                         |
| F   | "Don't reuse browser session cookies"   | The browser doesn't use cookies. It holds a **7-day JWT in `localStorage`** and sends it as `Authorization: Bearer`. `requireAuth` only understands JWTs.                                                                                                                                                                                                         | No conflict, just a note: personal access tokens (PATs) go in the same `Authorization: Bearer` header, and the middleware tells them apart by prefix.                                                                                                                                                                                                            |
| G   | Dry run is just "don't write"           | Deleting `FitnessPlanEntry` docs fires a **Garmin side effect** (`setGarminDeleteListener` → removes workouts from the watch calendar). `applyExerciseVideos` also writes outside the main flow. Mongo is Atlas (`mongodb+srv`), so transactions are available, but aborting a transaction won't undo a Garmin call.                                                              | Use the **plan → ops → execute** pattern that `lib/financeImport.ts` already uses. The planner is pure and builds a list of ops, a dry run returns the ops as a diff, and only `execute` touches Mongo or Garmin. Don't use "run inside a transaction, then abort".                                                                                     |
| H   | One deploy                              | API on Heroku (`Procfile` → `server/dist`), client on Netlify (`adminlife.co`, CORS allowlist in `server/src/index.ts`). `client/` and `server/` are separate npm packages with **no shared code** today.                                                                                                                                                          | Add a `shared/` package that both the server and `mcp/` depend on through `file:../shared`. Extend `heroku-postbuild` to build `shared` first.                                                                                                                                                                       |

---

## 1. Inventory

### 1a. Importers (writes)

All endpoints are behind `requireAuth`. "Batch" means the created docs are stamped with
`importBatch`, which makes them undoable through `DELETE /<resource>/import/last` (a hard delete).

| Module                         | UI (client)                                                                                    | Endpoint / apply logic (server)                                                                                                                                | JSON shape (top level)                                                                                                                                                                          | Validation                                                                                                                                           | Touches                                                                                                                                                                  | Semantics                                                                                                                                                                                                      | Deletes?                                                                                                     |
| ------------------------------ | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Fitness: exercises             | `JsonImportPanel` in `StrengthLibraries.tsx`; `services/exercises.ts`                          | `POST /api/exercises/import` → `exerciseController.importExercises`                                                                                            | `[...]` \| `{exercises:[...]}` \| `{items, overwrite}`; item `{name, description?, muscleGroup?, equipment?, videoUrl?}`                                                                            | Inline in the controller: only `name` is required                                                                                                       | `Exercise`                                                                                                                                                                | Append as a batch; name clashes chosen in the UI are **overwritten in place** (same id)                                                                                                                                         | No (undo-import does)                                                                                         |
| Fitness: workouts              | `WorkoutImportPanel.tsx`; `services/workouts.ts`                                               | `POST /api/workouts/import/preview` + `/import` → `workoutController.previewImportWorkouts` / `importWorkouts`; `normaliseWorkouts` (exported)                 | `[...]` \| `{workouts, links?, overwrite?}`; item `{name, description?, duration?, showInPlanner?, level?, bring?, warmUp?/main?/coolDown? \| exercises?}`, each line a name or `{name, sets, reps, rest, notes, startMin, endMin, steps, videoUrl}` | `normaliseWorkouts` + `readLevel`, `readBringList`, `readWindow`, `readSteps`, `readVideoUrl`; fuzzy exercise matching (Levenshtein) in the preview                     | `Workout`, `Exercise` (auto-creates missing ones), exercise `videoUrl`                                                                                                     | Append as a batch + overwrite in place; exercises resolved by link → exact name → create                                                                                                                                                      | No                                                                                                           |
| Fitness: conditioning sessions | `JsonImportPanel` in `Fitness.tsx`; `services/conditioning.ts`                                 | `POST /api/conditioning/import` → `conditioningController.importSessions`; `lib/planPlacement.placeOnPlan`                                                     | `[...]` \| `{sessions}` \| `{items, overwrite}`; item `{name, duration, category, group?, purpose, level, parts/phases (each timed), howToUse, helpers, watch steps, plan?:[{date, part}]}` | Inline + `missingWindows`, `parsePlacements`, `readWatchSteps`, `readLevel`, `readHelpers`                                                           | `ConditioningSession`, `FitnessPlanEntry` (when `plan` is given), reads `ConditioningGroup`                                                                                | Append as a batch + overwrite in place + **places entries on the planner**                                                                                                                                                                      | No                                                                                                           |
| Fitness: library backup        | `LibraryBackupDrawer.tsx`; `services/fitnessLibrary.ts`                                        | `POST /api/fitness-library/import/preview` + `/import` → `fitnessLibraryController.previewImport` / `runImport`                                                | `{file:{format:'lifesystem-fitness-library', exercises, workouts, categories, sessions}, scope, mode:'add'\|'merge'\|'replace', exclude?, today?}`                                                  | `checkFile` + reuses `normaliseWorkouts`, `toPhasedParts`, `readWatchSteps`, …; status per row: new/changed/same/missing/duplicate                   | `Exercise`, `Workout`, `ConditioningGroup`, `ConditioningSession`; rewrites refs on `FitnessPlanEntry`, `WorkoutLog`, `ConditioningLog`                                  | add / merge (update in place) / **replace**                                                                                                                                                                    | **Yes in `replace`**: library items, duplicates, future planner entries                                     |
| Fitness: training plan         | `PlanImportPanel.tsx`, `PlanLibrary.tsx`; `services/plans.ts`                                  | `POST /api/plans/import?updateExisting=1&replace=<id>` → `trainingPlanController.importPlan` (≈450 lines); `lib/planSchedule.ts` (pure `ScheduleBuilder`, `applyOverrides`). Then `POST /api/plans/:id/apply` | `{planName, planStart, planEnd, goal?, phases?, exercises?, strengthWorkouts?, conditioning:{...}, overrides?, ...}` (sample: `docs/imports/rugby-plan-2027.json`, 78 kB)                     | Inline readers (`str/num/obj/arr/lineList`), `missingWindows`, date checks; warnings are collected in `IPlanWarning`                                         | `TrainingPlan`, `Exercise`, `Workout`, `ConditioningSession`, `ConditioningGroup`; apply → `FitnessPlanEntry`                                                             | Library items: create missing, optionally update in place. Plan: create, or **replace** an existing one. Apply: idempotent per window                                                                                         | **Yes**: `replace` clears that plan's planner entries; apply clears entries it placed earlier (both trigger Garmin) |
| Nutrition: meals               | `JsonImportPanel` in `MealLibrary.tsx`; `services/meals.ts`                                    | `POST /api/meals/import` → `mealController.importMeals` (+ `readMeal`)                                                                                         | `[...]` \| `{meals}` \| `{items, overwrite}`; item `{name, types?, macros?, ingredients?, batchOf?, box?, method?, notes?}` (sample: `docs/imports/chicken-tray-recipes.json`)                | Inline in the controller with good per-field messages                                                                                                          | `Meal`; overwrite also updates planned `MealPlanEntry` name/macros                                                                                                        | Append as a batch + overwrite in place                                                                                                                                                                                       | No (undo-import deletes planned entries)                                                                    |
| Nutrition: phases (plans)      | `JsonImportPanel` in `PhasesTab.tsx`; `services/nutritionPhases.ts`                            | `POST /api/nutrition-phases/import` → `nutritionPhaseController.importNutritionPhases`; `lib/menuImport.ts` (`parseMenu`, `readNewMeals`, `readPutOn`); `applyPlanMenu` in `nutritionMenuController` | `[...]` \| `{plans\|phases}` \| `{items, overwrite, skipMissingMeals?}`; item = phase fields + `menu?` (weekday → slot → meal name) + `meals?` + `putOnPlanner?:{from}`                          | `readBody` (targets, goal, adaptive, macro policy, strategy), `parseMenu`; a 400 response with `missingMeals` means "add these first?"                                       | `NutritionPhase`, reads `Meal`, `MealPlanEntry` (via `putOnPlanner`)                                                                                                     | Append as a batch + overwrite in place (follows the edit history rules); a menu key replaces the week                                                                                                                               | **Yes**: `applyPlanMenu` deletes the planned entries it replaces                                             |
| Finances: plan                 | `finance/FinanceImportPanel.tsx`; `services/finances.ts` (`importFinancePlan(doc, dryRun)`)    | `POST /api/finances/import?dryRun=1` → `financeImportController`; **pure planner** `lib/financeImport.planFinanceImport` (has tests)                            | `{month:'YYYY-MM', groups:[{name, type, rows:[{name, amount?, weekly?, budget?, oneOff?, end?, pot?}]}]}` (sample: `docs/imports/finance-plan-2026-12.json`)                                   | Inside `planFinanceImport`: collects all errors, then rejects                                                                                         | `FinanceGroup`, `FinancePot`, `FinanceRow`, `FinanceEntry`                                                                                                               | **Merge by name** "from this month onwards" (earlier months keep their amounts via `pastAmounts`). Already has a dry run and a summary diff                                                                                     | **Yes**: `clearEntry` deletes a month's `FinanceEntry` override when the planned amount changes                   |
| Timebox                        | `timebox/TimeboxImportDrawer.tsx`; `services/timeboxes.ts`                                     | `POST /api/timeboxes/import` → `timeboxController.importTimeboxes` + `readFields`                                                                              | `{date, items:[{date?, title, startTime\|start, endTime\|end, recurrence?, ...}]}` (max 200)                                                                                                  | `readFields`; **partial success**: bad items are skipped                                                                                         | `Timebox`                                                                                                                                                                 | Append only                                                                                                                                                                                                    | No                                                                                                           |
| Undo-delete (not an importer)  | `UndoDeleteContext`; `services/restore.ts`                                                     | `POST /api/restore` → `lib/restore.parseRestoreItems`                                                                                                          | `{items:[{kind, docs}] \| [{kind, unskip}]}`                                                                                                                                                   | `parseRestoreItems` (tested)                                                                                                                          | 8 kinds                                                                                                                                                                   | Re-insert with the original `_id`                                                                                                                                                                                   | No. **This is the "put it back" path used for §0-B**                                                       |

Not importers, despite the name: the to-do clipboard (`useTodoClipboard`, which copies items between
days in `localStorage`) and the `JSON.parse` calls in `Today.tsx`, `BringList.tsx` and `SessionUI.tsx`
(local UI state). The calendar has **no importer**.

### 1b. Exporters (reads)

| Module                                 | Where                                                                                                                          | Runs on                               | Output                                                                                                                          | Data it needs                                                                                         |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Calendar                               | `lib/calendarExport.buildCalendarExport` (tested) ← `calendar/CalendarExportDrawer.tsx`                                        | **Client**                            | Events (recurring listed once) + a day-by-day "what's on / what's free" view, made for planning                                 | events, calendars, day statuses, month notes, reminders, birthdays                                    |
| Fitness planner                        | `lib/plannerExport.buildPlannerExport` (tested) ← `PlannerExportDrawer.tsx`                                                     | **Client**                            | Weeks → days → planned entries + completed logs + flags + totals                                                                 | fitness plan entries, plan notes, workout and conditioning logs, exercises                            |
| Fitness export center                  | `FitnessExportCenter.tsx` (`buildPayload`, inline)                                                                             | **Client**                            | Any of exercises / workouts / conditioning / workout logs / conditioning logs                                                     | 5 list endpoints                                                                                      |
| Exercise library                       | `lib/exerciseExport` (JSON + CSV, tested) ← `StrengthLibraries.tsx`                                                             | **Client**                            | Same shape as the exercise import                                                                                                  | exercises                                                                                             |
| Meal library                           | `MealLibrary.tsx` `downloadMealsJson` (inline)                                                                                 | **Client**                            | Meal list                                                                                                                       | meals                                                                                                 |
| Nutrition phases                       | `lib/phaseExport` (tested) ← `nutrition/PhaseExportDrawer.tsx`                                                                 | **Client**                            | Same shape as the phase import, plus the `adjustments` history                                                                       | phases, meals (to turn menu ids into names)                                                                     |
| Timebox                                | `lib/timeboxSnapshot.buildTimeboxSnapshot` (tested) ← `TimeboxDay.tsx`                                                         | **Client**                            | Same shape as the timebox import; notes left out (they carry dial-in PINs)                                                      | timeboxes per day, meal plan, user settings                                                           |
| Fitness library                        | `GET /api/fitness-library/export?scope=` → `fitnessLibraryController.exportLibrary`                                            | **Server**                            | `lifesystem-fitness-library` file (round-trips through the import)                                                                                | —                                                                                                     |
| Training plan                          | `GET /api/plans/:id/export` → `lib/planExport.buildPlanExport`                                                                  | **Server**                            | Plan document in import shape                                                                                                   | —                                                                                                     |
| Finances                               | **None.** The panel only copies a template                                                                                         | —                                     | —                                                                                                                               | Needed so Claude can see the current sheet before drafting a plan (new read endpoint)                          |

---

## 2. Backend

- **Hosting:** API on Heroku (`Procfile` → `node server/dist/index.js`, built by `heroku-postbuild`).
  Client is a static Vite build on Netlify (`adminlife.co`, `mb-lifesystem.netlify.app`).
- **Database:** MongoDB Atlas via Mongoose 8 (`server/src/config/db.ts`). Every document has `user`.
  Ownership is enforced per query (`{ _id, user: req.userId }`).
- **Auth:** home-grown email + bcrypt password → `jwt.sign({userId}, JWT_SECRET, {expiresIn:'7d'})`.
  The client keeps it in `localStorage` and sends it as `Authorization: Bearer` (axios interceptor in
  `client/src/services/api.ts`). `middleware/auth.requireAuth` verifies it and sets `req.userId`. There's
  no external provider, no roles and no rate limiting.
- **Client → server:** axios, `baseURL = VITE_API_URL + '/api'`, JSON bodies up to 5 MB. Response envelope
  is `{ message, data, ... }`. 4xx errors carry `message` (sometimes `errors`/`issues`).
- **Tests:** vitest in both packages, pure `lib/` functions only (no DB tests today).

---

## 3. Proposal

### 3.1 Repo layout

```
shared/                         NEW npm package (@adminlife/shared), built with tsc
  src/schemas/                    Zod schemas, one per importer (ported from the controller readers)
  src/exports/                    pure export builders moved from client/src/lib (calendar, planner, phases, timebox, …)
  src/diff.ts                     ApplyResult / Change types + helpers (field-level before/after)
server/src/
  imports/                      NEW: one module per importer
    finance.ts                    planFinance(payload, state) → ops   |  applyFinance(ctx, payload, {dryRun})
    meals.ts, exercises.ts, workouts.ts, conditioning.ts, fitnessLibrary.ts,
    trainingPlan.ts, nutritionPhases.ts, timeboxes.ts
    *.test.ts                     dry run vs apply, validation failures, conflicts
  exports/                      NEW: server read endpoints wrapping shared/exports
  auth/
    tokens.ts                     PAT create / hash / verify
  middleware/
    auth.ts                       requireAuth now accepts JWT or PAT; adds req.auth
    scope.ts                      requireScope('read'|'write'); blocks PATs from account routes
    rateLimit.ts                  per-token limiter
  models/AccessToken.ts, AuditLog.ts   NEW
  controllers/*                   import handlers shrink to: parse request → applyX → respond
mcp/                            NEW npm package (@adminlife/mcp), not deployed to Heroku
  src/index.ts                    stdio server (McpServer + StdioServerTransport)
  src/api.ts                      fetch client: ADMINLIFE_API_URL + ADMINLIFE_TOKEN
  src/tools/{read,write}/*.ts     one file per tool; input schemas imported from @adminlife/shared
  README.md
client/src/
  components/profile/AccessTokensCard.tsx   NEW, on the Profile/settings page
```

`mcp/` talks to the API over HTTPS only. It has no Mongo driver and no `MONGO_URI`.

### 3.2 The shared apply contract

```ts
// shared/src/diff.ts
type Op = 'create' | 'update' | 'delete' | 'place'
interface Change {
  op: Op
  entity: string          // 'Meal', 'FinanceRow', 'FitnessPlanEntry', …
  id?: string             // missing on a dry-run create
  key: string             // human handle: name, or date+slot
  before?: Record<string, unknown>   // updates: changed fields only; deletes: the whole doc
  after?: Record<string, unknown>    // creates: compact doc; updates: changed fields only
}
interface ApplyResult<S = unknown> {
  dryRun: boolean
  ok: boolean                         // false → errors present, nothing written
  errors: { path: string; message: string }[]
  warnings: string[]
  decisions?: Decision[]              // choices the caller must make (name clashes, unmatched exercises, missing meals)
  summary: { created: number; updated: number; deleted: number } & S
  changes: Change[]
  auditId?: string                    // set when applied
}

// server/src/imports/<x>.ts
applyX(ctx: { userId: string; source: 'web' | 'mcp'; tokenId?: string },
       payload: unknown,
       opts: { dryRun: boolean }): Promise<ApplyResult>
```

Each `applyX` has the same three steps:

1. `schema.safeParse(payload)` (Zod, lenient preprocessors kept). On failure it returns `ok:false` and writes nothing.
2. `planX(parsed, currentState)` is **pure** and returns `{ ops, changes, decisions }`. Conflicts are found here, on the server.
3. If `dryRun` or there are unresolved `decisions`, return. Otherwise execute the ops in order
   (in a Mongo transaction where possible), write one `AuditLog`, and return.

The existing endpoints keep their URLs and response shapes for the paste UI, and gain `?dryRun=1`.
`/import/preview` endpoints become thin wrappers over `applyX(..., {dryRun:true})`.

### 3.3 Tool list

The write tools all take `dry_run: boolean = true`, and all of them return `ApplyResult`. The read tools
return compact projections, with no `_id`/`__v`/`user`/timestamps unless an id is needed to act on the item.

**Read**

| Tool                       | Input                                                                                     | Output                                                                                     | Backing                                       |
| -------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | --------------------------------------------- |
| `get_calendar`             | `start_month` (YYYY-MM), `months` (1–12, default 3), `include` (birthdays/reminders/…) | `CalendarExportPayload` (events + day-by-day free/busy)                                     | NEW `GET /api/export/calendar` → shared builder |
| `get_fitness_planner`      | `start`, `end` (dates, ≤ 16 weeks), `include_logs`, `include_details`                      | `PlannerExportPayload`                                                                      | NEW `GET /api/export/planner`                  |
| `get_fitness_library`      | `scope`: strength \| conditioning \| both, `query?`                                         | `lifesystem-fitness-library` file (importable as is)                                       | existing `GET /api/fitness-library/export`     |
| `get_fitness_logs`         | `start`, `end`, `kind`: workout \| conditioning \| both                                   | compact log rows (date, item, sets/reps/weights or duration)                                | NEW `GET /api/export/fitness-logs`             |
| `list_training_plans`      | —                                                                                         | `[{id, name, planStart, planEnd, applied}]`                                                 | existing `GET /api/plans`                      |
| `get_training_plan`        | `id` or `name`                                                                            | plan document in import shape                                                               | existing `GET /api/plans/:id/export`           |
| `get_meal_library`         | `query?`, `types?`                                                                        | meals in import shape                                                                       | NEW `GET /api/export/meals`                    |
| `get_nutrition_phases`     | `ids?` or `active_on?` (date)                                                             | phases in import shape + adjustments                                                       | NEW `GET /api/export/nutrition-phases`         |
| `get_timebox`              | `date`, `span`: day \| week                                                               | `TimeboxSnapshot`                                                                           | NEW `GET /api/export/timebox`                  |
| `get_finance_month`        | `month` (YYYY-MM)                                                                         | groups → rows with this month's amount, budget type, pot; totals                           | NEW `GET /api/export/finance-month`            |

**Write**

| Tool                          | Input (besides `dry_run`)                                                                                                       | Replaces                                       | Notes                                                                                                   |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `apply_finance_plan`          | `plan` (finance plan schema)                                                                                                    | FinanceImportPanel                             | Already pure. `clearEntry` deletes are captured in the audit log as full docs                                     |
| `import_meals`                | `meals[]`, `on_conflict`: `ask` \| `overwrite` \| `skip` \| `duplicate` (default `ask` → returns `decisions`)                    | Meal JsonImportPanel                           |                                                                                                         |
| `import_exercises`            | `exercises[]`, `on_conflict`                                                                                                    | Exercise JsonImportPanel                       |                                                                                                         |
| `import_workouts`             | `workouts[]`, `on_conflict`, `exercise_links?: {name → exerciseId \| 'create'}`                                                  | WorkoutImportPanel (preview + import)          | Dry run lists unmatched/fuzzy exercise names as `decisions`                                              |
| `import_conditioning_sessions`| `sessions[]`, `on_conflict`                                                                                                     | Conditioning JsonImportPanel                   | Includes `plan` placements                                                                             |
| `import_nutrition_phases`     | `phases[]`, `on_conflict`, `missing_meals`: `ask` \| `skip` \| `create`                                                          | Phases JsonImportPanel                         | `create` uses the meal specs in the payload                                                             |
| `apply_fitness_library`       | `file`, `scope`, `mode`: `add` \| `merge`, `exclude?`                                                                           | LibraryBackupDrawer                            | **`replace` not exposed** (§0-B)                                                                         |
| `import_training_plan`        | `plan`, `update_existing_items?`                                                                                                | PlanImportPanel                                | **`replace` not exposed** (it clears planner entries). Creates a new plan, or errors on a name clash         |
| `schedule_training_plan`      | `plan_id`, `start?`, `end?`, `kinds?`                                                                                           | "Apply" in PlanLibrary                         | **Not in v1** (decision 3): it deletes the entries this plan placed earlier in the window, and their Garmin copies |
| `add_timeboxes`               | `date`, `blocks[]`                                                                                                              | TimeboxImportDrawer                            | All-or-nothing for MCP                                                                                  |

Left out on purpose: undo-import, bulk-delete, `unapplyPlan`, plan/library `replace`, account and settings changes.

### 3.4 Refactors

In order. Each step leaves the paste UI working, and each lands as its own commit.

1. **`shared/` package + build wiring** (root `install:all`, `heroku-postbuild`, both tsconfigs).
2. **Finance first.** It's already plan → ops. Wrap it in `applyFinance`, add field-level before/after to its `changes`, and add tests. This proves the contract end to end.
3. **Exercises, meals, conditioning, timeboxes.** These are small. Move the readers to Zod, move conflict detection server-side, add `on_conflict`, and stop the client's `ImportConflictList` from computing the overwrite map (it renders `decisions` from a dry run instead).
4. **Workouts.** Fold `previewImportWorkouts` into the dry run.
5. **Nutrition phases.** Split `applyPlanMenu` into plan and execute, and turn `missingMeals` into `decisions`.
6. **Fitness library.** Already has a preview with statuses. Wrap it and gate `replace` to `source: 'web'`.
7. **Training plan.** The big one (≈450 lines in `importPlan`). `ScheduleBuilder` is already pure. Pull the library-ensure and plan-save steps into ops.
8. **Exporters.** Move the client `lib/*Export` builders into `shared/exports` (tests move with them), then add the `/api/export/*` endpoints. The client drawers import from `@adminlife/shared`.

### 3.5 Auth

**Personal access tokens**

- Model `AccessToken { user, name, prefix (first 8 chars, shown in the UI), hash (sha256 of the token), scopes: ('read'|'write')[], createdAt, lastUsedAt, lastUsedIp?, expiresAt?, revokedAt? }`.
- Format `alpat_<32 random bytes base64url>`. The token is high-entropy, so a fast sha256 with a unique index is
  right here (bcrypt would mean a full scan). Compare with `timingSafeEqual`.
- Shown **once**, at creation. Revoking sets `revokedAt`, which is itself a soft delete.
- `requireAuth`: a bearer starting with `alpat_` goes down the PAT path. It looks up by hash, rejects revoked or
  expired tokens, sets `req.userId` and `req.auth = { kind: 'pat', tokenId, scopes }`, and updates
  `lastUsedAt` (throttled to once a minute). Anything else goes down the JWT path, unchanged, with `req.auth = { kind: 'session' }`.
- `requireScope`: on PATs, `GET` needs `read` and anything else needs `write`. **PATs are refused outright** on
  `/api/users/*` (password, profile), `/api/tokens/*` and Garmin account linking, so a leaked token can't take over the account.
- Routes: `GET/POST/DELETE /api/tokens` (session-only), behind `AccessTokensCard` in Profile (create → copy once → list with last used → revoke).

**MCP server**

- Reads `ADMINLIFE_API_URL` and `ADMINLIFE_TOKEN` from env. It sends `Authorization: Bearer <pat>` plus
  `X-AdminLife-Client: mcp/<version>` and `X-AdminLife-Tool: <tool name>`, which go into the audit log.

**OAuth (claude.ai remote connector): built 2026-12-20, see §5**

- The tools only depend on an `ApiClient` interface (`get/post` with auth already attached). The stdio build
  injects a PAT client. A later Streamable-HTTP build, hosted as `/mcp` on the same Heroku app, would inject a
  client built from an OAuth access token.
- The server side is ready for that: an OAuth access token would be one more `req.auth.kind` (`'oauth'`) with the
  same `scopes` and `tokenId`, so scope checks, rate limits and the audit log don't change. The PKCE
  authorize/token endpoints and dynamic client registration would be new routes. Nothing in the tools changes.

### 3.6 Safety

- **Deletes (changed 2026-12-22, see §5):** originally no deletes through MCP. Now explicit delete tools exist
  (`delete_meals`, `clear_meal_planner`, `delete_nutrition_plan`, `delete_training_plan`, `delete_fitness_items`, removals in
  `edit_fitness_planner`). Each is a dry run by default, is marked `destructiveHint`, runs in one transaction with its
  audit entry, and records every removed document whole. Library items are **soft-deleted** (§3.6a); planner
  entries, flags and Plans are removed, recoverable from the audit entry (planner entries also through `/api/restore`).
  Destructive modes of the old importers (library/plan `replace`, undo-import) are still not exposed.
- **Audit log:** `AuditLog { user, at, source: 'mcp' | 'web' | 'pat', tokenId?, tool?, route, summary, changes (capped at ~1 MB; above that only the summary is kept, and the full diff is truncated), requestId }`.
  Every applied write gets one, including from the web UI (cheap, and useful). Dry runs aren't logged. There's no
  delete endpoint for audit entries.
- **Rate limit:** an in-memory token bucket per PAT (e.g. 120 reads and 20 writes a minute, 429 with `Retry-After`).
  This is fine on one Heroku dyno; if the app scales out, it moves to a Mongo TTL collection. Failed PAT lookups are
  limited per IP to stop token guessing.
- The write tools default to `dry_run: true`, and their descriptions tell Claude to show you the diff and get a yes before
  calling again with `dry_run: false`.

### 3.6a Soft deletes (approved: must look exactly like delete does today)

A Mongoose plugin, `server/src/lib/softDelete.ts`, applied model by model:

- It adds `deletedAt: Date | null` (default `null`) and `deletedBy: { source, tokenId?, auditId? }`.
- Query middleware on `find`, `findOne`, `findOneAndUpdate`, `countDocuments`, `distinct`, `updateOne`,
  `updateMany` and `aggregate` (as a leading `$match`) adds `deletedAt: null` unless the query sets
  `{ withDeleted: true }`. **No existing reader changes:** lists, stats, totals, exports and Garmin sync keep
  calling `find` as they do now, and a deleted item disappears from them just as it does today.
- On these models, `deleteOne`, `deleteMany` and `findOneAndDelete` are routed to `softDeleteOne` and
  `softDeleteMany` (set `deletedAt`), for **both web and MCP**. So deleting in the UI behaves as it does now,
  and the existing undo toast still works.
- **Undo:** `/api/restore` today re-inserts the deleted documents by their original `_id`. With soft deletes
  that `_id` still exists, so the insert would collide and be silently skipped. `restoreDeleted` therefore
  first clears `deletedAt` on matching soft-deleted ids, and only inserts the ones it doesn't find.
- **Unique indexes** become partial on `deletedAt: null` (e.g. `FinanceEntry {user,row,month}`). Otherwise a
  deleted month override would block a new one. The change ships as a boot migration, like the existing ones in
  `index.ts`.
- **Garmin:** the `FitnessPlanEntry` hooks that take deleted entries off the watch calendar fire on soft deletes
  too, so the watch behaves exactly as before.
- **v1 scope:** the collections an MCP write can remove from, which are `FinanceEntry`, `MealPlanEntry` and
  `FitnessPlanEntry`. Other models get the plugin when a tool needs it.
- **Purge:** a maintenance script (`npm run softdeleted:purge`, default 90 days) hard-deletes old soft-deleted
  rows, so the planner collections don't grow without limit. It's manual for now.

### 3.7 Tests

- `server/src/imports/*.test.ts` for each `applyX`: invalid payload → `ok:false` and nothing written; dry run → diff and
  nothing written; apply → the same diff is written; conflicts → `decisions`; re-applying is idempotent where it should be.
  This needs a real Mongo, so add `mongodb-memory-server` (in replica-set mode, so transactions work) as a server dev dependency.
- Pure `planX` functions get fast unit tests with no DB.
- Golden tests: the three files in `docs/imports/` must produce the same writes before and after the Zod port.
- Auth: PAT hashing/verification, scope rules, revocation, refusal on account routes, rate limiter.
- `mcp/`: tool input schemas round-trip; a fake `ApiClient` checks that each tool calls the right endpoint with `dryRun`.

### 3.8 Rough order of work (Phase 2)

1. PAT model + middleware + scopes + rate limit + audit log + tokens UI.
2. `shared/` + finance end to end + MCP skeleton (stdio) with `get_finance_month` and `apply_finance_plan`. **Good checkpoint to try it in Claude Desktop.**
3. Small importers (exercises, meals, conditioning, timeboxes).
4. Workouts, nutrition phases, fitness library.
5. Training plan import (+ schedule, if approved).
6. Export endpoints + remaining read tools.
7. README + Claude Desktop / Claude Code config.

---

## 4. Decisions (approved 2026-12-19)

1. **Validation:** port the readers to Zod in `shared/`, pinned by golden tests on `docs/imports/`.
2. **Deletes:** real soft deletes (§3.6a) that look exactly like delete does today, plus destructive modes stay out of MCP.
3. **`schedule_training_plan`:** not in v1.
4. **Audit log:** every applied write, from the web UI too, tagged with its source.

---

## 5. Status (2026-12-20, updated 2026-12-24)

Built, with tests:

| Piece | Where | Notes |
| --- | --- | --- |
| PATs, scopes, rate limits, tokens UI | `lib/accessTokens.ts`, `middleware/auth.ts`, `AccessTokensCard.tsx` | Done 2026-12-19. Since then: `hasScope` / `requireScope('read'\|'write')`, and `req.auth` gained `kind: 'oauth'`. |
| Audit on every applied write | `lib/audit.ts` | `auditWrites` middleware logs every successful write under `/api`, web included, unless the handler already logged it with a diff. Bodies are never stored. Imports log the full field-level diff. |
| `shared/` (`@adminlife/shared`) | `server/shared/src` | Lives **inside `server/`**, because Heroku deploys only `server/` (subdir buildpack, `PROJECT_PATH=server`), so a root `shared/` wouldn't reach it. Wired by `file:./shared` (server) and `file:../server/shared` (mcp). The server's `prebuild` installs and builds it; `tsconfig.build.json` leaves tests out of the Heroku build. The server and `mcp/` use its SDK copy through re-exports, so there's one `McpServer`. |
| Finance end to end | `server/shared/src/finance`, `server/src/imports/finance.ts` | The planner was ported to Zod readers and pinned by 16 golden cases (`server/shared/test/golden/finance`, recorded from the old planner first). `applyFinance` is plan → ops → execute and has a dry run. The paste UI and MCP both use it. |
| Finance read | `GET /api/export/finance-month` | `buildFinanceMonth` in shared. |
| Soft deletes | `server/src/lib/softDelete.ts` on `FinanceEntry` | See the differences below. |
| Remote MCP | `server/src/mcp/`, `POST /mcp` | Stateless Streamable HTTP. Tools run in-process through `inProcessApi`, with per-tool scope and rate limits and audit source `mcp` + tool name. `GET`/`DELETE /mcp` answer 405 (there are no sessions). |
| OAuth 2.1 | `server/src/oauth/` | RFC 9728 / 8414 metadata, dynamic registration, `/authorize` consent page (AdminLife email + password), `/token` (PKCE S256 only, rotating refresh tokens), `/revoke`. Codes, clients and grants are in Mongo, hashed like PATs. Profile lists connected apps with Disconnect. |
| Stdio MCP | `mcp/` | Fetch `ApiClient` (`ADMINLIFE_API_URL`, `ADMINLIFE_TOKEN`). Same tools. |
| Tools | `get_finance_month`, `apply_finance_plan` | `apply_finance_plan` is a dry run unless `dry_run: false`. |
| Nutrition tools (2026-12-20) | `server/shared/src/nutrition`, `server/src/imports/nutrition.ts` | `get_meal_library`, `get_nutrition_plans`, `get_meal_planner`; writes `plan_meals`, `save_meals`, `adjust_plan_targets` (dry run by default, audited as `nutrition.*`). Pure Zod planners in shared. REST for stdio: `GET /api/export/{meals,nutrition-plans,meal-planner}`, `POST /api/meal-plan/apply`, `/api/meals/save`, `/api/nutrition-phases/adjust-targets` (`?dryRun=1`). These replace §3.3's `import_meals` / `import_nutrition_phases` for now. `plan_meals` only adds and refuses away-note slots. (Deletes came later: see the next rows.) |
| Nutrition deletes and Plans (2026-12-22) | same files | `delete_meals` (names / ids / `all`; planned entries go, eaten and skipped stay), `clear_meal_planner` (date range, slots, name, `include_logged`; away notes stay; ≤ 366 days), `create_nutrition_plan` (no overlaps), `delete_nutrition_plan` (meals and entries untouched; note the app's own delete also removes the Plan's planned meals), `save_meals` `newName`. REST: `POST /api/meals/delete`, `/api/meal-plan/clear-range`, `/api/nutrition-phases/{create,delete}`. `Meal` has the soft-delete plugin. |
| Fitness tools (2026-12-22) | `server/src/imports/fitness.ts`, `server/shared/src/fitness` | `get_fitness_library`, `get_fitness_planner`; writes `save_fitness_library` (wraps the library backup import, `add`/`merge` only), `edit_fitness_planner` (add / move / skip / remove entries, flags), `delete_fitness_items`. REST: `GET /api/export/fitness-{library,planner}`, `POST /api/fitness-library/{save,delete}`, `/api/fitness-plan/apply`. `Exercise`, `Workout`, `ConditioningSession`, `ConditioningGroup` have the soft-delete plugin. Training plans and logs came later: see the 2027 rows. |
| Calendar tools (2026-12-22) | `server/src/imports/calendar.ts`, `server/shared/src/calendar` | `get_calendar` (calendars + events over ≤ 92 days, repeats expanded, imported meetings flagged); writes `edit_calendar_events` (add / partial update / remove; `occurrence_date` detaches or removes one occurrence of a series; the editor's own `parseBody` and per-calendar slot-clash rule, checked against the whole batch; imported meetings refused) and `edit_calendars` (add / rename / recolour / show-hide / make default / delete, events moving to the default). One transaction with the audit entry. Event and calendar deletes are hard, as in the app (no soft-delete plugin: the iCal sync's `deleteMany` would pile up hidden rows); the audit keeps each removed document whole. REST: `GET /api/export/calendar`, `POST /api/events/apply`, `/api/calendars/apply`. Not yet: day statuses, month notes, birthdays. |
| Shared judging (2026-12-24) | `server/shared/src/judging/` | One copy of the rules the app and the server both judge by: goal verdicts and checkpoints, training-plan phases and loads (`phaseOn`, `loadsOn`, `checkPlanShape`), day types and training-day calories (`classifyDay`, `balancedModifier`), savings figures (`planFigures`), the weekly review's scores, weight and nutrition trends, plan pace and drinking days. The client imports the zod-free files from source (Vite alias); the server builds them. |
| Body (2026-12-24) | `imports/body.ts`, `shared/src/body` | `get_body_log`, `save_body_log`. `WeightLog` gained `bodyFatMethod` (scan / scale / estimate); tape measurements were already there. The weigh-in drawer asks for the method once body fat is typed. |
| Goals (2026-12-24) | `imports/goals.ts`, `shared/src/goals` | `get_goals`, `save_goals`, `delete_goals` across fitness and life goals. New tracks: run `on_date` (a race), body (kg / body fat, `needsScan`); checkpoints and `served_by`. REST: `GET /api/export/goals`, `POST /api/goals/{apply,delete}`. |
| Training plans (2026-12-24) | `imports/trainingPlans.ts`, `shared/src/fitness` | `get_training_plans`, `save_training_plan` (phases with real dates, loads by exercise and date or phase). `edit_fitness_planner` gained `plan`, `repeat` (`every_weeks`, `until`, `except`) and `replace`; a re-sent add places nothing new even after a move or a swap. `get_fitness_planner` shows each entry's phase and, with details, its loads; the logging screen fills them in. REST: `GET /api/export/training-plans`, `POST /api/plans/save`. |
| Logs and bests (2026-12-24) | `imports/logs.ts`, `shared/src/logs` | `save_fitness_logs`, `get_personal_bests`. `ConditioningLog` gained `distanceKm` and `durationSec`; the conditioning wrap-up asks for them on Cardio and Endurance sessions. REST: `POST /api/workout-logs/apply`, `GET /api/export/personal-bests`. |
| Nutrition by training day (2026-12-24) | `imports/nutrition.ts`, `shared/src/nutrition` | `edit_nutrition_plan`; `create_nutrition_plan` takes `goal` and `training_days` (`hard_kcal`, `rest_kcal`, `balance_week`). `get_meal_planner` gives each day's type and reason and its shifted targets. Sessions carry `dayRole` (match / club), set in the session editor's Day choice. REST: `POST /api/nutrition-phases/edit`. |
| Savings (2026-12-24) | `imports/savings.ts`, `shared/src/savings` | `get_savings_targets`, `save_savings_target`, on the Savings page's own calculation. REST: `GET /api/export/savings-targets`, `POST /api/savings-targets/save`. |
| Weekly review (2026-12-24) | `imports/review.ts`, `shared/src/review` | `get_weekly_review`. The Weekly review page gained a Goals section (at risk; due in the next two weeks). REST: `GET /api/export/weekly-review`. |
| 2027 end to end (2026-12-24) | `server/src/mcp/plan2027.e2e.test.ts` | Over OAuth and `/mcp` on the in-memory DB: a five-phase year with bench loads; weekly Tuesday repeats with an except, a move and a replace that survive re-sending; five goals; a race-day run on the wrong vs the right day; 22% body fat from scales vs a scan; a cut whose training-day calories average the target over the week; the weekly review showing a missed checkpoint as at risk. |
| Blocks (2026-12-29) | `imports/blocks.ts`, `shared/src/blocks` | `get_blocks`, `edit_blocks`: named stretches of time shown on the calendar's year view and Home. The app writes through the same function. REST: `GET /api/blocks`, `POST /api/blocks/apply`. |
| Full training plans (2026-12-29) | `imports/trainingPlans.ts`, `imports/placements.ts` | `save_training_plan` takes `sessions`, so one call makes a whole plan and puts it on the planner, in one transaction (the placement code is shared with `edit_fitness_planner`). `delete_training_plan` removes a plan and the entries it placed; done sessions stay by default, and the library is left alone. REST: `POST /api/plans/delete`. |
| Training locations (2026-12-29) | `models/FitnessLocation.ts`, `lib/entryLocations.ts`, `imports/fitness.ts` | `get_fitness_planner` lists the user's locations and each entry's; `edit_fitness_planner` takes `location` on `add` and `update`, and `locations` to add, rename, recolour or delete them (deleting clears it from entries). An entry placed without one goes where that item is usually done. REST: `/api/fitness-plan/locations`. |

Left out of the 2027 work, as agreed: moving training and food when a match moves; fixtures and tries;
temporary calorie changes with an end date. Also not done: the weekly review's
week patterns aren't in `get_weekly_review`; Coach goals read `no_data` over MCP (the server has no Coach
report); the timeline's cycling shift still counts sessions without their category.

Where this differs from §3:

- **Soft-delete index:** §3.6a planned partial unique indexes on `deletedAt: null` plus a boot migration.
  Instead, an upsert on the unique key revives the soft-deleted document (`$set deletedAt: null`). So
  `FinanceEntry`'s `{user,row,month}` index and its existing data are unchanged, and no migration runs.
  `deleteOne`/`deleteMany`/`findOneAndDelete` on the model are soft for web and MCP alike. Reads (including `.lean()` and `aggregate`) skip deleted rows. `MealPlanEntry` and `FitnessPlanEntry` don't have the plugin yet (no tool needs them yet).
- **Transactions:** finance ops run in order without a transaction; if one fails part-way, the audit entry is still
  written, marked `failed`, with the full intended diff. Since 2026-12-22 every nutrition and fitness write runs in
  one transaction (`lib/transaction.ts`) with its audit entry, so a failure rolls back and is recorded as
  `failed, rolledBack`. One limit: removing a planner entry that is on Garmin calls Garmin straight away, and a
  rollback can't undo that call, so those removals run last.
- **OAuth audience:** OAuth access tokens only work on `/mcp`, not `/api`. `/mcp` also accepts PATs (for
  Claude Code with a header).
- **Dry-run scope:** `apply_finance_plan` needs `write` even for a dry run, to match `POST` needing `write` over HTTP.
- **Tests:** they use `mongodb-memory-server` for real DB tests (soft deletes, apply, the end-to-end OAuth + MCP run).
  The nutrition, fitness and end-to-end tests and `dev:memory` run it as a one-node replica set, which transactions need.
- **Build:** the server moved to `module`/`moduleResolution: Node16` (needed for the SDK's `exports`). The Express
  app is built in `server/src/app.ts`, and `index.ts` connects and listens.
- **Dev:** `npm run dev:memory --prefix server` runs the API on throwaway in-memory data with a test user.

Env: `OAUTH_SECRET` and `PUBLIC_BASE_URL` (see `.env.example`). Setup is in `mcp/README.md`.
