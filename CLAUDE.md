# ASBC Tools (LaborCalculator): operating guide for Claude

Owner: Anthony Ward (PM, ASBC Inc.). Live: https://asbcinc.github.io/LaborCalculator/ (GitHub Pages from `main`).
Firebase project `asbc-calculator` (Firestore + Auth: email + PIN, verified email required by the rules).
Full version history and older design notes: `docs/CHANGELOG.md`. Read it only when you need the background of a feature
(grep it for the version or feature name; never read it whole).

## How changes ship
- Claude edits the local clone on Anthony's work PC (device path `$HOME/mnt/GitHub/LaborCalculator`).
- **Anthony pushes with GitHub Desktop** and says "pushed". Claude never runs git pull/fetch/commit/push on his repo.
- Every change, in order:
  1. Find code with `grep -n`, read only the needed lines (never whole big files), edit with a short python
     read-modify-write (assert the match count).
  2. Jobs / calculator code lives in `src/jobs/*.js` and `src/calculator/*.js`; run `python3 scripts/release.py build`
     to rebuild `jobs-app.js` / `calculator.js`. Never edit the built files directly.
  3. `python3 scripts/release.py bump X.Y.Z` (APP_VERSION, BUILD_DATE, sw.js cache `asbc-tools-v`, sidebar APP_VER/APP_DATE,
     update marker). Skipping it means devices keep the old app.
  4. `python3 scripts/release.py lint` must say `ok`.
  5. Test in the cloud with Playwright (`tests/smoke.js` + `tests/mock-firebase.js`; the mock's `where` ignores filters).
  6. Add a short entry to `docs/CHANGELOG.md` (`## vX.Y.Z Title (date)` + 1–3 lines).
  7. Give Anthony a one-line commit message `vX.Y.Z: description` and the changed files.
  8. After "pushed": `python3 scripts/release.py verify X.Y.Z`.
- Versions: MAJOR = workflow/security/data-model change, MINOR = feature, PATCH = fix. Several asks in a row can ship as one version.
- Rollback: `python3 scripts/release.py rollback <good> <new>`, then Anthony pushes `v<new>: rollback to v<good>`.

## Standing rules (Anthony)
- Never type passwords or secrets; secrets go in GitHub/Cloudflare secrets set by Anthony, never in chat.
- Keep usage low; drop a feature rather than add heavy usage.
- Alerts go to **Teams** (relay). The only scheduled email is the weekly pipeline update. Claude scheduled tasks send no emails/texts/Teams.
- No to-do lists in the job system. Ask before data corrections or test writes to live Firestore.
- Update only the Claude project dashboard, never his GitHub dashboard.
- Don't move page files (jobs.html, calendar.html, …): their URLs are in Teams messages, Outlook feeds, bookmarks and the installed app.

## Architecture
- Static pages at the repo root, Firebase compat SDK 10.5.0. Every page loads `diag.js` (error/slow log → `clientLogs`),
  `sidebar.js` (menu, version, usage log), `roles.js` (`DEFS`/`PAGES`/`accessOf`/`can`/`deny`/`isDirector`).
- Roles (config/users[email].access): admin, management, director (Store Director), assistant (Assistant Store Director,
  same rights as director), manager (Sales Manager), lead (Team Lead), installer. Firestore `installer()` = role tech, no allQuotes.
- Pages: index (calculator), jobs (job reports), calendar (Install Calendar), store-calendar, pipeline, expenses, log (Quote Log),
  users (User Roles, admin), design + tool-*.html (Design Center), knowledge, labor-review, signoff, home.
- `sw.js`: network-first, cache `asbc-tools-vX`; add new files to CORE_ASSETS. `update-check.js` prompts for new versions.
- Firestore persistence is single-tab (multi-tab stalled pages behind frozen background tabs). Jobs reads use `quick()`
  (2 s SDK head start, then REST; devices that stalled use REST for 3 days).
- `firestore.rules` and the Cloudflare relay deploy automatically on push (`deploy-infra.yml`).

## Relay (Cloudflare Worker yellow-cloud-830a, `cloudflare/dtools-sync-relay.js`)
- `/notify` (Firebase ID token or the FIREBASE_SA OAuth token): kinds schedule, nudge, prep, opp, admin, shift, shiftWeek → Teams via `postTeams` (TEAMS_HOOK workflow).
- `/photo` (job photos in KV), `/recap`, `/invite`, `/ramp`, `/ics/{token}.ics` (Outlook feeds from `icsFeeds/{token}`), `/hook/{secret}` (starts the sync).

## GitHub Actions
- `sync-opportunities.yml` hourly (:07): sync_opportunities, sync_pipeline, labor_revenue, auth_status,
  calendar_mirror.py (rebuilds config/dtoolsEvents from the jobs scheduled in ASBC Tools; v13.0.0),
  daily_alerts.py (prep / nudge / holds / weather / geocode), ics_feeds.py (Outlook), catch-up of backup/weekly report.
- `nightly-backup.yml` (to private repo LaborCalculator-backups), `weekly-report.yml` (Fri), `smoke-test.yml`, `deploy-infra.yml`.
- Scripts use `scripts/fs.py` (Firestore REST, secret FIREBASE_SA).

## D-Tools (v13.0.0: ASBC Tools is standalone for scheduling)
- THE INSTALL CALENDAR IN ASBC TOOLS IS THE SCHEDULING TRUTH. Nothing signs in to D-Tools, uses its internal (app) API, or writes to it:
  the headless push, evening pull, calendar feed import, ASBC sync bookmark and recap upload were removed (new D-Tools terms, Jan 16, 2027).
- Never add code that signs in to d-tools.cloud, replays the app's requests, or writes to D-Tools. Reads use ONLY the official API
  (dtcloudapi.d-tools.cloud with the X-API-Key: sync_opportunities, sync_pipeline, dtools_stage_check) and the read-only connector.
- "Schedule job" (dtools-tasks.js) puts jobs/follow-ups straight onto quotes (`schedule.native`, new jobs counted 'asbc-schedule').
- Anthony copies changes into D-Tools by hand from the "D-Tools to update" card on Home (dtools-update.js; acks: schedule.dtAck,
  dtoolsTasks.for, job.dtoolsUploaded.for, dtoolsStage.done, notesSent / partMarks.<id>.sent, techDays.dtDone).
- Labor lines: type 'Labor', price in `unitLaborPrice` (unitPrice null); hours = quantity × unitLaborTime / 3600.
- The "subtitle" on an opportunity is the project number finance/operations use (e.g. NS-P-…).

## Key data
- `quotes/{id}`: status draft > won > scheduled > submitted > closed; `schedule` {dates, techs, times, address, geo, notes, selfAdded};
  `job` (report), `signoff`, `actuals`. Installers read/update only jobs they're on (or add only themselves: rules `joinSelf`).
- `config/*` single docs: users, catalog (add-ons `Name|install|prog;...`), settings, dtoolsEvents, knowledgeCenter, designCenter, authStatus, syncStatus, feedStatus.
- Store Calendar: `shifts`, `shiftRequests` (swap / off with type vacation|sick), `storeSettings/{store}` (presets, notes). Rules `storeBoss`, `swapOk`.
- `usage/{email}` (page/day counters, admin read), `icsTokens/{email}` + `icsFeeds/{token}`, `pipeline/data`, `pipeline/laborRevenue`, `stats/<YYYY-MM>`.
- Firestore REST numbers come back as integerValue or doubleValue; read both.

## Gotchas
- Modal HTML must come before the main script; guard listeners.
- Avoid class names that clash with tools.css (e.g. `.req` is a flex row).
- New Tailwind classes in index.html need tailwind.css rebuilt (see CHANGELOG v10.5.0).
- github.io is blocked from Claude's shells; `verify` uses the GitHub API + raw.githubusercontent.com.
- Read live app data (e.g. clientLogs) through the built-in browser on users.html, where Anthony is signed in.
