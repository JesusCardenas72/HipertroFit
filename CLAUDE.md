# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

openGym is a self-hosted gym & body-weight tracker PWA. Two containers (`api` + `web`) plus a
`./data` folder the user owns — no third-party account, no telemetry. Passkey (WebAuthn) login,
installable as a home-screen app, optional Capacitor shells for standalone Android/iOS builds.
License: AGPL-3.0-or-later.

## Project layout

```
frontend/  React 19 + Vite app (src/views, src/components, src/store, src/lib). Builds to static files.
           android/ + ios/ are the Capacitor shells for the standalone mobile app (docs/MOBILE.md).
api/       backend — server.js (Node, no framework), deps: @simplewebauthn/server, web-push.
web/       multi-stage Dockerfile (builds frontend → nginx) + nginx.conf.template (serves app, proxies /api).
mcp/       optional MCP server — read-only stdio bridge exposing a user's workouts/1RM/muscle
           balance to LLM clients (Claude Desktop, Cursor…). Not part of the Docker build; only
           runs when an LLM client spawns it.
media/     exercise img/gif, gitignored, fetched at runtime by the `media` compose service.
website/   static marketing site (plain HTML/CSS/JS), deployed separately by .gitlab-ci.yml.
docs/      SELF_HOSTING.md, MOBILE.md.
```

## Commands

```bash
# Local stack (api + web + media, prebuilt or built from source)
cp .env.example .env
docker compose up -d --build

# Frontend dev server (hot reload), proxies /api to :3000
cd frontend && npm install && npm run dev

# Frontend tests (training logic: progression, 1RM, session read-back)
cd frontend && npm test            # vitest run
cd frontend && npm run test:watch
npx vitest run src/lib/progression.test.js   # single file
npx vitest run -t "some test name"           # single test by name

# MCP server tests
cd mcp && npm test

# Production build
cd frontend && npm run build
cd frontend && npm run build:mobile   # + cap sync, points media at the CDN dataset
```

There is no linter/formatter configured (no ESLint/Prettier config in the repo) and no
TypeScript — match the existing style by hand.

The CI gate is `.gitlab-ci.yml` on GitLab, the canonical remote (see README): it runs the
`frontend/` tests on Node 22 — the same version as `web/Dockerfile` / `api/Dockerfile`
(`node:22-alpine`) — and additionally builds and publishes the Docker images, packages the
signed Android APK, and deploys the demo/docs site. The Gitea and GitHub workflow copies
(`.gitea/workflows/`, `.github/workflows/`) are dormant mirrors; neither host runs them.

## Architecture

### Frontend (`frontend/src`)

- **`store/useStore.js`** — single Zustand store holding the entire client-side app state (`S`),
  persisted to `localStorage` (`gym_state_v1`) and debounce-pushed to the server when signed in
  (`pushState`, see `lib/api.js`). Multi-device sync is a three-way merge (`lib/sync-merge.js`)
  against a fingerprint of the last state agreed with the server (`gym_sync_base`); `PUT
  /api/data` carries `baseRev` and answers 409 with the current state when another device saved
  first. Signed-in devices pull on foreground/focus and every minute. On the Capacitor mobile build it's also mirrored to a file via
  `lib/mobile.js` (`nativeSave`), since WebView storage can be evicted. `store/useUI.js` holds
  ephemeral UI state (modals, active sheet, etc.) separately from persisted data.
- **`lib/`** — pure, framework-free helpers, each paired with a same-directory `*.test.js`. This
  is where the domain logic lives, most importantly:
  - `progression.js` — the progression-rule engine (linear, Greyskull LP, double progression,
    time-based). Rules implement a shared policy interface; adding a new one plugs in here.
  - `onerm.js` — estimated 1RM from logged sets.
  - `finish-workout.js` — reduces a completed session back into state (weights advance, PRs, etc).
  - `file-workout.js` / `paused-workout.js` / `workout-parts.js` — every set is filed on the day it
    was ticked (`at`, stamped in the store's `update`). Pausing files what is done as a workout with
    `session` + `partial: true` (volume yes, a session of the microcycle no) and keeps the session in
    `S.paused`, which never expires; finishing turns the last part into the session. Anything that
    asks "what did I do last time" must read `wholeWorkouts(S)`, not `S.workouts`.
  - `recovery.js` / `recovery-view.js` — fatigue/muscle-recovery model.
  - `workout-model.js`, `supersetFlow.js` — in-session workout state machine, incl. supersets.
  - `exercises.js` — the exercise library: MoveKit first (`movekit-data.js`, 850), then what only the old
    ExerciseDB catalogue has (`exercises-data.js`, 1,324), plus user-defined. See *Exercise databases*.
  - `exercise-links.js` — which ids are one exercise. **Never compare logged exercise ids with `===` to
    read history**: use `entryIn`, `sameEx`, `exKey`, and `ofGroup`/`setOfGroup`/`weightOf` for maps by id.
  - `api.js` — the only place that talks to the backend (`fetch` wrapper, session cookie flows).
  - CONTRIBUTING.md is explicit: **anything that decides what you lift next, or reads a logged
    session back, is a pure helper here with a unit test beside it** — not verifiable by
    clicking, and the progression engine has already had two bugs that only a test caught.
- **`views/`** — one file per screen (Home, Workout, Plan, Library, Stats, History, Settings,
  Admin, Login, RoutineEdit), routed by `react-router-dom` from `App.jsx`.
- The running workout has five views of the same sets (`S.setView`, `SET_VIEWS` in `views/WorkoutSets.jsx`):
  drum, list, table, session (`components/SessionFlow.jsx`) and board (`components/WorkoutBoard.jsx` +
  `lib/board-view.js`: every exercise a row with its sets as squares, over the wheels of the set in front). They only
  draw: logging always goes through the handlers of `views/Workout.jsx`. Dragging exercises up and down a column is
  `lib/use-entry-drag.js`, shared by session and board.
  The board's card (`BoardNow`) is the main part of its screen and never changes place: its wheels are always
  there, on the set tapped or on one of its drops or bursts (`setParts`/`partFocus`), with no sheet; only the
  exercise in front is drawn whole, and the rest timer takes the foot's place at its very height.
  Under the exercise in front the board draws its last sessions as steps (`components/ExerciseMarks.jsx`); what a session comes
  to and whether it went over the one before is `lib/exercise-marks.js`, which the progress sheet's full history also reads.
- What removes something from a running workout (discard, remove an exercise, delete a set) goes behind a "⋯"
  (the header's or the set's), never beside the buttons pressed between sets, which are 44 px. The board's
  "⋯" (`BoardNow`) adds a warm-up and removes the set, or the drop or burst its wheels are on.
- Stats (`views/Stats.jsx`) is four sections, `useUI.statsTab`: muscles, strength, body and nutrition (only with its
  module on). A new card goes in one of them. The microcycle's buttons (`MicrocycleActions`) are only in Plan.
- Settings (`views/Settings.jsx`) is a short menu by topic plus one page per topic (`/settings/<page>`, the
  `PAGES` table). A new setting goes on the page of what it changes, never loose in the menu (only the module
  switches live there), and in `Settings.pages.test.jsx`, which pins where each one is.
- **`components/`** — shared UI (charts, modals, timers); `instr/` holds per-language exercise
  instruction text; `locales/` is the i18n string catalogue (`lib/i18n.js` / `i18n-core.js`).
- Mobile: `@capacitor/*` wraps the same web build into native shells under `frontend/android` and
  `frontend/ios` (see `docs/MOBILE.md`); `mobile.js` in `lib/` gates native-only behavior (file
  persistence, local notifications, wake lock) behind a `MOBILE` flag.

### Exercise databases

- MoveKit (CC BY 4.0; its posters and videos are **not** licensed and must never be used) is generated by
  `node scripts/build-movekit.mjs <checkout of movekit-dev/exercise-database>` (in `frontend/`) from the
  hand-reviewed tables in `frontend/scripts/movekit/`. Afterwards run
  `node scripts/build-coach-assets.mjs` from the root (CI checks it).
- An exercise both catalogues have **keeps its old id** and takes MoveKit's name (`was` = the old one, which
  `exercise-class.js` and searches still read); a new one is `mk<number>`. `EXDB` stays the raw old data.
- The Library and the picker list only `mainExercises(S)` (`lib/favorites.js`): MoveKit, the user's own and any other
  already used. The other databases are offered in one place, *Create your own exercise* → `otherExercisePicker`.
- One history per exercise, resolved when reading (`lib/exercise-links.js`): `S.exLinks` (the user's word,
  from the exercise sheet), then an import's `src` (`exercise-source-links.js`: RepDB, GymBells, LibreFit,
  Exercise API), then the table between catalogues. Sessions are never rewritten, so a link can be undone.
- `api/coach/core/exercise-links.js` repeats the rule for the Coach and the MCP server (`oneHistory` puts a
  state's sessions under one id per exercise); a parity test pins both.

### Nutrition (`views/Nutrition.jsx`, `components/FoodDay.jsx`, `sheets-food.jsx`, `sheets-goals.jsx`)

The app is two main modules, `'training'` and `'nutrition'` (`lib/modules.js`): both shown, or one alone
(Settings → Modules, `shownModules`/`showModules`; never both off). The bar of each case is in
`lib/screen-nav.js` (`setTabs`): with both, Nutrition takes the place of *Exercises* and the library opens
from Plan; nutrition alone has Nutrition, Weight (`views/Body.jsx`) and Settings. A hidden module has no
routes, and nothing in the one shown may depend on it: ask `isOn(S, 'training')` before following the plan
or a deload from nutrition, and send people to `TAB_ROUTES[0]`, not to `/home`. The Coach goes with
training; `trainingHidden`/`coachOff` in `api/coach/core/due.js` repeat the rule for the server. Plan and phases:
`docs/PLAN_NUTRICION.md`.

- Three views of the same pieces, picked in the Nutrition settings (`S.nutrition.layout`, `layoutOf`
  in `lib/nutrition-goals.js`; `a` by default): `a` the day as a list, `b` four sections (diary, foods,
  trends, targets), `c` the day on one screen with shortcuts. `views/Nutrition.jsx` only arranges them: the
  day's pieces are in `components/FoodDay.jsx`, the user's own foods in `FoodShelf.jsx`, the averages in
  `FoodTrends.jsx`. A new piece goes in one of those files and has to be reachable from all three.
- What the three share looks the same in all of them: `NutritionHead` (title, then guide and settings, always
  last and in that order) and `DayRow`. The gear opens `sheets-nutrition.jsx`, the one place for the module's
  settings (view, way to the targets, meals, water, mode without figures, guide and tips); the app's Settings
  opens that same sheet. Never put a setting or the guide in just one view.
- Targets (`sheets-goals.jsx`): an index and a short sheet per part. Each sheet sends only what it changed
  to `saveGoals` (`lib/nutrition-goals.js`), which decides what follows (forget the learned expenditure,
  date a new goal, drop breaks to come); never write `S.nutrition` whole from a sheet.
- The calorie ring tells the plan's calories (accent) from those that moving adds (`--move`, never the
  accent): `energyParts`/`spent` in `lib/food-day.js`. Only with movement tracked and no calories by hand.
- State: `S.nutrition` (profile, goal, meals), `S.foodLog` (flat list, each entry carries a **copy**
  of its values), `S.myFoods`, `S.foodPrefs`. The catalogue is never in `S`.
- `lib/food-pack.js` loads the catalogue: `food-generics.js` (595 everyday foods, generated from
  `scripts/generic-foods.txt` + USDA by `scripts/build-generic-foods.mjs`) and
  `public/food/products-es.bin` (Open Food Facts, ODbL, generated by `scripts/build-food-pack.mjs`;
  gzip named `.bin` because Android's packager strips `.gz`). `food-search.js` searches both offline.
- `lib/off.js` is the only code that calls Open Food Facts, only on a button press or a scan (rate
  limits).
- Barcodes: `lib/scanner.js` reads them (Android: `BarcodeScannerPlugin.java` over Play services;
  browsers with `BarcodeDetector`; elsewhere the number is typed), `lib/barcode.js` decides which
  food it is — own foods, then the catalogue, then Open Food Facts.
- A product nobody has: `lib/label-camera.js` photographs its nutrition table (Android only:
  `NutritionLabelPlugin.java`, the phone's camera app + Play services' text reader, on the device) and
  `lib/nutrition-label.js` turns the words and their positions into values per 100 g. They only fill in
  `OwnFoodSheet`; the user checks and saves. Foods are always kept per 100 g: a label that only gives a
  serving is typed as it is and converted on save with the serving's weight, which `CalcRow.jsx` takes
  as a sum (`250/8`, parsed by `lib/calc.js`, never evaluated as code).
- `lib/recipes.js` (`S.recipes`): recipes. There are no "saved meals" any more: an old one (`kind: 'meal'`) is
  read as a recipe of one serving. `lib/food-day.js`: training/rest day targets — only carbs move, the Mon–Sun week keeps its
  mean — and `S.water`. `lib/expenditure.js` learns the real expenditure from diary + weigh-ins and
  only ever *proposes* (`S.nutrition.learned` once accepted).
- `lib/food-parts.js` + `components/FoodParts.jsx`: a recipe, once logged, unfolds in the diary to change its
  foods and amounts that day only. It is one `foodLog` record with `items` (its values are always their sum; its
  weight keeps the cooking yield). Days from before may hold one record per food sharing `grp` (an old saved
  meal): none are made now, but everything must still read them. Which are unfolded: `useUI.foodOpen`.
- `components/FoodDrag.jsx` + `lib/food-move.js` + `sheets-food-move.jsx`: hold a food or a recipe of the diary to
  drag it (among meals, a food also in and out of a recipe; never a recipe into another) on the springs of
  `routineMagnets.js`, or let go to delete, copy, cut or paste (`useUI.foodClip`). What can be held carries
  `foodRow(...)`. A move keeps the order through a sync by giving the record a `t` between its neighbours'. Only
  these gestures offer to write to `S.recipes` (`askToSave` → `saveToRecipe`), always after asking.
- `lib/nutrition-stats.js`: the diary as averages of full days (Stats trend, mesocycle report, stall
  causes, AI digest/export, MCP). `api/coach/core/context.js` `nutritionOf` repeats the rule for the
  Coach; a parity test pins them. Assistants get it only with `S.coach.share.nutrition` on (off by
  default), and never a food's name.
- `lib/activity.js`: with `S.nutrition.burn === 'tracked'` the activity level is dropped — inactive
  day + typed steps (`S.steps`) + logged weight sessions, per day; the carb split is then ignored.
- `lib/phone-steps.js` + `components/PhoneSteps.jsx`: the steps from Health Connect (`StepsPlugin.java`, the system's
  own API, so Android 14+ and no library), where a watch's app leaves them. They go into `S.steps`; `S.stepsAuto` marks
  the days that came from the phone, the only ones it may rewrite: typed by hand always wins (`setSteps` drops the mark).
  Today, while it is still counting, `activityOf` uses the usual steps until the phone goes past them.
- Each meal's header shows its macros and their share of the day (`shareOfDay` in `lib/food-log.js`:
  of the target, or of what was eaten without targets).
- `lib/nutrition-metrics.js` + `components/NutritionMetrics.jsx`: 13 measures against a reference range
  (`S.nutrition.metrics` = the ids picked), and `phaseReading` (weight + waist + strength over 8 weeks).
  A measure without enough data says so instead of judging; keep the ranges in step with `lib/evidence.js`.
- `lib/evidence.js` + `components/Evidence.jsx`: the science as topics with their sources (`REFS`), opened by
  `<Why topic="…" />` or the guide. A test pins that every text has its Spanish and every source is used.
  `lib/nutrition-tips.js`: at most one tip in the diary. The study behind it: `docs/ESTUDIO_NUTRICION.md`.
- Sending recipes and own foods (`lib/food-share.js`, `sheets-share.jsx`, from the Nutrition settings or the sheet of each):
  a file that is only ever **added** to what the receiver has. `openShared` opens that or a plan, picked by hand or
  handed over by Android (`lib/open-file.js`, `OpenFilePlugin.java`); a full backup is refused there on purpose.
- Anything held and let go without dragging opens its menu, and the menu can share it: routines, folders and exercises
  (`sheets-hold.jsx`), the diary (`sheets-food-move.jsx`; a meal's header, its options). What is not dragged takes the gesture
  from `hold()` (`lib/use-hold.js`); the lists that are dragged have it in their own. One exercise is a file of its own
  (`lib/exercise-share.js`), with its set-up when it leaves a routine; a meal or a changed recipe travels as a recipe of one serving.
- Copying (`copyEntries` in `lib/food-log.js`) always makes new records, and one food out of a saved meal
  loses its `grp`. A quick add starred lives in `S.foodPrefs['q:<name>']` with its **totals**, not per
  100 g: `favQuicks`, never `favFoods`.
- `lib/cold-diary.js` + `lib/diary-db.js`: past 1.5 MB of saved state, the diary's oldest months leave
  `localStorage` for IndexedDB (never this month or the last). `S.foodLog` is whole in memory once
  `boot()` has read them back; anything new that sends or mirrors `S` elsewhere must wait for
  `wholeDiary()` in the store, or the missing months would sync as deletions. A month leaves
  `localStorage` only after the database confirms that very content. Tests: `store/useStore.cold.test.js`.
- `lib/food-quiet.js`: the mode without figures (`S.nutrition.quiet`). Records keep their values; every
  screen that prints kcal, macro grams, % or g/kg must check `quiet(S)` / `useQuiet()` and say it in words
  or not at all. No proposals of expenditure, and assistants get no averages, while it is on.
- `lib/diet-break.js` + `components/DietBreak.jsx`: days at maintenance inside a deficit, on dates
  (`S.nutrition.breaks`) or with every deload (`breakDeload`; its days are read from the microcycles, never
  copied). `S.nutrition.goal` stays `lose`: ask `dayTargets(S, iso)` for a day's target, not `targets(S)`.
  Weigh-ins of a break and the week after are `unsettled`: neither pace nor expenditure is read from them.
  `api/coach/core/diet-break.js` repeats the rule for the Coach; change one, change both (parity test).
- `lib/calorie-bank.js` + `components/CalorieBank.jsx`: the week (Mon–Sun) as one account (`S.nutrition.bank`, off
  by default): what a day leaves is there for another, what goes over is spread over the days left (15 % of a day
  at most, never under `FLOOR`). It never moves `dayTargets`. Only full days count, today only takes. Whatever
  changes the calories goes through `saveGoals` or `acceptExpenditure`, which keep the targets of the days gone
  by in `S.nutrition.bankHeld`. Not available under 18 or with a BMI below 18.5, nor shown in quiet mode.
- `lib/nutrition-math.js`: targets (`macroKg`: protein and fat per kg of adjusted weight when
  `S.nutrition.perKgOf === 'adjusted'`). Never a deficit under 18 or with a BMI below 18.5.
- Carbs are **without fibre** everywhere. Food-only changes reach Drive at most once an hour
  (`foodOnlyChange`/`foodWait` in `lib/drive-sync.js`).

### API (`api/server.js`)

Single file, no framework, plain `node:http`. Requests are dispatched through a `routes` object
keyed by `'METHOD /path'` (e.g. `routes['GET /api/health']`) matched against `req.method + ' ' +
url.pathname` — add a new endpoint by adding a key here. State is two flat JSON files under
`DATA_DIR` (`db.json`: users/credentials/subscriptions/invites; `state-<uid>.json`: per-user
workout data), written with a write-temp-then-rename atomic pattern (`atomicWrite`). Auth is
WebAuthn passkeys (`@simplewebauthn/server`) plus a signed session cookie (HMAC'd with a
`DATA_DIR/secret` generated on first boot) — no JWT/session-store dependency. Optional pieces
gated by env vars: `ADMIN_UIDS` (admin dashboard), `INVITE_ONLY` (signup needs a code),
`ALLOW_GUEST` (client-only guest mode never hits the server at all), plus a rotating
`data/audit.log` (JSONL) for sign-in/admin/AI events. `api/ai.js` is an optional relay for AI
analysis (`AI_BASE_URL`/`AI_MODEL`/`AI_API_KEY`, OpenAI-compatible, plain `fetch`): the browser
builds the digest + prompt (`frontend/src/lib/ai-digest.js`, `ai-prompt.js`), the server only adds
the key, a per-user daily cap and parses the answer. Without a server provider the user can bring
their own key: `frontend/src/lib/ai-provider.js` calls the provider straight from the device (key in
localStorage only, never in `S`); its request/parse code mirrors `api/ai.js` and a parity test keeps
them in step. `frontend/src/lib/ai-actions.js` turns findings/suggestions into reviewable proposals
(schedule a deload, ±sets on routine exercises to bring planned volume into 10–20) — computed by the
app, never from model text, applied only after confirmation and refused if the plan changed. The MCP
server exposes the digest (`training_analysis`) and proposals (`suggested_changes`), read-only.
`frontend/src/lib/ai-export.js` is the long version: the whole history in a range as one Markdown
file (coaching prompt + context + CSV tables per session, microcycle, week, exercise and set),
saved from *Analyze with AI* and exposed by the MCP server as `training_export`.
`docker compose --profile ai` adds an optional local Ollama. Web Push (`web-push`, VAPID keys
auto-generated into `data/vapid.json`) drives rest-timer-over and day-reminder notifications.

### MCP server (`mcp/src`)

Read-only stdio MCP bridge (`@modelcontextprotocol/sdk`) that lets an LLM client read a single
user's routines/workouts/body-weight/1RM/muscle-balance directly from the same `DATA_DIR` the API
writes to — no network call, no extra container. `state.js` loads/derives the data, `tools.js`
defines the exposed MCP tools (zod-validated schemas), `labels.js` maps internal keys to
human-readable labels, `index.js` wires it together. See `mcp/README.md` for the client-config
side (Claude Desktop / Cursor).

### Passkeys and self-hosting constraints

WebAuthn passkeys are bound to an exact hostname (`RP_ID`) and require HTTPS (localhost excepted)
— this shapes a lot of the API and Settings code (`RP_ID`/`ORIGIN` env vars, guest-mode fallback
when neither is available). Read `docs/SELF_HOSTING.md` before touching auth, session, or
notification code; it documents the exact env-var contract (`RP_ID`, `ORIGIN`, `PORT`,
`WEB_PORT`, `NGINX_PORT`, `BACKEND`, `SESSION_DAYS`, `ADMIN_UIDS`, `INVITE_ONLY`, `ALLOW_GUEST`,
`AUDIT_*`, `VAPID_SUBJECT`, `AI_*`) that real deployments depend on.

### Docker / deploy

`docker-compose.yml` has three services (plus `ollama`/`ollama-pull` behind the opt-in `ai` profile): `media` (one-shot exercise-asset downloader, gitignored
output), `api`, `web` (multi-stage build of `frontend/` served by nginx, which also proxies
`/api` → `api` and serves the shared media volume — single origin, required for passkeys).
`web/nginx.conf.template` is rendered from env vars at container start (`NGINX_PORT`, `BACKEND`,
`PORT`), so host/port remapping works against prebuilt images without a rebuild.

### Adding an exercise to a routine (product rules)

- **Exercise class → rep range.** `lib/exercise-class.js` classifies every exercise (name +
  target muscle + equipment, plus `OVERRIDES`) as heavy compound (5–12), stable machine
  (multi-joint on leverage/sled/Smith/cable, 8–10) or isolation (single-joint, 10–20).
- **Never configured before:** `routineExerciseConfig` seeds the config sheet with double
  progression, the class range and the heaviest work set of the last session (0 without
  history). Values in `S.exDefaults` still win (see `seedConfig`). The engine fallback
  (`policyFor` → linear) is deliberately unchanged so existing routines don't shift.
- **Already in another routine:** `addExerciseToRoutine` (`sheets.jsx`) copies that routine's
  whole config (minus `sg`, found by `previousRoutineConfig` in `lib/exercise-defaults.js`),
  shows it in a notice, and offers *Accept* (insert as is) or *Review and change* (opens
  `ExConfig` on it). Both RoutineEdit's "Add exercise" and "Add to routine" go through it.

## Guidelines from CONTRIBUTING.md worth knowing before changing code

- **Dependency-light is a hard constraint, not a preference.** Frontend: React + Router + Zustand
  and nothing else. `api/`: two dependencies total. New dependencies are a hard sell either side.
- Don't commit `media/` or `data/` (gitignored).
- Training-logic changes (progression, 1RM, session read-back) need a unit test in `src/lib`
  beside the code, not just manual clicking-through.
