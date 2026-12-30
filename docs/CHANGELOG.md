# ASBC Tools: change log and design notes

History moved out of CLAUDE.md on Dec 5, 2026 (v11.35.0). Sections near the top are the original Nov 16 guide and may be out of date;
the current operating guide is ../CLAUDE.md. Newest versions are at the bottom.

Owner: Anthony Ward. Live app: https://asbcinc.github.io/LaborCalculator/ (GitHub Pages, auto-deploys from `main`).
Adapted from Fo's Nov 16, 2026 handoff, with the release routine changed to use less usage.

## How changes ship (current setup)
Claude edits the local clone on Anthony's Work PC (`OneDrive - ASBISC ENTERPRISES PLC\Documents\GitHub\LaborCalculator`).
Cowork cannot push to GitHub, so **Anthony pushes with GitHub Desktop**. If Claude Code on the web gets GitHub
access later, the same routine applies, except Claude commits and pushes itself.

## Release routine (every change)
Version numbers (Anthony's rule, Nov 22, 2026): MAJOR.MINOR.PATCH.
- MAJOR (1st digit): major changes — new sections/pages that change how people use the app, security or sign-in changes, data model changes, anything that changes everyday workflow.
- MINOR (2nd): new features and upgrades within the existing app (reset PATCH to 0).
- PATCH (3rd): bug fixes and logic corrections only.

1. `python3 scripts/release.py check`: confirms local = GitHub `main` and shows live version. If not in sync,
   Anthony clicks **Fetch origin → Pull** first. Never edit a stale copy.
2. Locate code with `grep -n`, then read only the needed line ranges. **Never read the whole index.html** (~2,550 lines).
3. Edit in place with a short python read-modify-write (bytes in/out; files use CRLF line endings).
4. `python3 scripts/release.py bump X.Y.Z`: bumps APP_VERSION, BUILD_DATE and the sw.js cache name together.
   Skipping the cache name means devices keep the old app.
5. `python3 scripts/release.py lint`: syntax-checks inline JS and the modal-before-script rule. Must say `ok`.
6. Give Anthony a one-line commit message `vX.Y.Z: short description` and show what changed in a few lines.
   He commits to main and clicks **Push origin** in GitHub Desktop.
7. `python3 scripts/release.py verify X.Y.Z`: waits for the Pages deploy of that commit. Only then report it as live.
8. Remind him: tablet = triple-tap the ASBC logo; phone/laptop = hard refresh.

## Rollback (if a release breaks something)
Fast: `python3 scripts/release.py rollback <good> <new>` restores app files from the good version as a NEW version
(so tablets refresh), then Anthony commits `v<new>: rollback to v<good>` and pushes. Alternative: GitHub Desktop >
History > right-click the bad release > Revert changes in commit > Push. Then bump the version so devices pick it up.

Usage rules: no full-file reads, no screenshots unless the change is purely visual (then one, at reduced scale);
check behavior in the browser pane only when a change can't be verified from the code, using page text not images.
When Anthony sends several changes in a row, offer to ship them as one version.
Note: github.io itself is blocked from Claude's shells; verify uses the GitHub API + raw.githubusercontent.com.

## Files
`index.html` (whole app: HTML/CSS/JS), `log.html` (Quote Log), `sw.js` (service worker), `manifest.json` + icons,
`labor-catalog.json` (offline catalog fallback, STALE: 95 items vs ~92 live), `scripts/sync_opportunities.py` +
`.github/workflows/sync-opportunities.yml` (D-Tools sync; writes only changed opportunities + `config/sync`), `scripts/release.py`
(this routine), `scripts/fs.py` (Firestore helper; service account via secret FIREBASE_SA), `scripts/backup_firestore.py` +
`.github/workflows/nightly-backup.yml` (nightly copy of config/quotes/opportunities to the PRIVATE repo
ASBCINC/LaborCalculator-backups via secret BACKUP_TOKEN; also refreshes labor-catalog.json, so Pull before editing), `demo/` (demo copy).
Data restore: each day is a commit in LaborCalculator-backups (data/*.json); restore by writing docs back with scripts/fs.py.

## Settled business rules
- PRICING (v8.12.0) lives in `pricing.js`, shared by index.html and log.html (keep them in agreement): labor = billed hours x rate;
  billed = catalog hours + site conditions (Moderate/Difficult % on INSTALL hours) + project management % + commissioning %
  (min hrs), floored at the minimum hours; + 5% materials (on labor) + trip charge + recycling (none on an empty quote).
  All values admin-editable in Global Pricing (config/settings). Quotes saved before v8.12 (options.pricingV != 2) keep old math
  until someone taps "Use current pricing". The "Project Management" catalog category is hidden (PM is automatic).
- Materials fee fixed at 5% of base labor (`MATERIALS_MARKUP_PCT`), no dropdown/admin input; row under the hours lines,
  shows $ and "(automatically added to quote)", hidden at $0. He has changed this several times; just do what he asks.
- Total Estimate shows in the sticky summary and printed SOW. Recycling: changeable, default Yes, +$75.
- Labor rate $200/hr (config/settings, admin-editable), shown in the print disclaimer.
- Sales rep is a required dropdown (15 reps, fixed order in code); saving blocked until chosen.
- Spaces dropdown fed by 16 zonePresets in config/settings; first option "Select room for items"; room required
  before adding/changing items; no custom-room button (old custom lines still restore). "General" = legacy display only.
- Field labeled "Opportunity name" but Firestore key stays `customerName`.
- Printed SOW has no signature lines; disclaimer stays.
- Quotes started from a D-Tools opportunity save `dtoolsOpportunityId`.

## Leaderboard (v8.13.0)
`leaderboard-core.js` (shared) + `leaderboard.html`. Tally docs: `stats/<YYYY-MM>` {reps:{name:{quotes,total}}} and
`stats/quotedOpps` {opps:{oppId:{rep,at}}}. A quote counts once: first save, >=1 item, not a template, one per D-Tools opp (quote gets `counted`).
Stores: config/users store column, else STORE_DEFAULTS in leaderboard-core.js; store "none" = not ranked (Tom Virasak, president).
Reps see counts/coverage; only admin sees $. Admin "Rebuild tallies" backfills this + last month from saved quotes.

## Jobs / actuals (v8.14.0)
`jobs.html`. quote.status: draft > won (sync marks it when the D-Tools opp is Won, or admin) > scheduled (admin sets
quote.schedule {dates, techs[emails]}) > submitted (tech: quote.job {lines[{i,id,zone,actualHours,note}], log[{date,who,hours}], recap{work,issues,followups,client}})
> closed (admin approves; writes quote.actuals in the Labor Calibration format). Techs (role "tech": Eugene Fujimoto, Joseph Upperman,
Ivan Alecio, Mina Sedhom) never see prices or estimated hours; only Anthony assigns. Report prints to PDF via the browser.

## Score + weekly report (v8.17.0)
Leaderboard score = 10/quote + accuracy pts on approved jobs (|act-est|/est <=10% -> 10, <=25% -> 5), tallied in stats/<month>
{jobs, accPts, est, act} by `ASBCBoard.recordAccuracy` at approval. `weekly-report.yml` (Fri ~4-5 AM PT) runs scripts/weekly_report.py
-> doc reports/<secret REPORT_ID> {json}: last-7-day job recaps, 90-day accuracy by rep/item, month leaderboard. The Friday
"ASBC Friday pipeline meeting sheet" scheduled task reads it by URL. When Firestore is locked, rules must still allow GET
(not list) on reports/{id}.

## Data layer (Firebase Firestore only; the Google Sheet is a frozen archive)
- `config/catalog` and `config/settings` are SINGLE documents (read `d.fields.items`; not a collection).
- Catalog add-ons use `name|installHours|progHours;...`. Don't restructure without asking.
- Numbers: whole numbers come back as `integerValue`, decimals as `doubleValue`; always read both.
- `quotes`: one doc per quote, actuals merged in. `opportunities`: one doc per D-Tools GUID.
- Admin catalog editor writes straight to Firestore; Anthony edits it himself.
- Catalog load: localStorage cache → live Firestore → labor-catalog.json → frozen Sheet.
- Draft auto-save `asbcActiveDraft`; quotes older than 60 days are hidden from the Saved list but NOT deleted (since v8.9.16).

## D-Tools sync
Workflow every 15 min + manual run; secret `DTS_API_KEY` (created Nov 8, 2026). Needs BOTH X-API-Key and the public
Basic Authorization header; a bare 401 = header/secret problem. Upserts opportunities, deletes ones gone from D-Tools.
Quotes are read-only in the D-Tools API (can't push quotes). Check the sync only when asked or something looks wrong:
secret exists → recent runs (public API) → one manual call.

## Lessons already paid for
- Modal HTML must come BEFORE the main script (v8.7.0 blanked the app). Guard listeners.
- Recycling adds $75 even with 0 items (not gated; flag only if he reports an odd empty-quote total).
- New device install issues: delete the old shortcut, reinstall via the header Install button or Chrome menu.

## Bench (not committed)
Per-rep accuracy scoreboard on log.html; sync labor-catalog.json to the live catalog; gate recycling at 0 items;
D-Tools handoff panel (paste-ready labor block); Quote Log search wording.

## Customer sign-off (v8.20.0)
- signoff.html?quote=<id>: the assigned tech (or admin) opens it from the recap and hands the device to the client. 4 Yes/No questions (look, av, confident, issues), comments, acknowledgement, name, finger signature (600px PNG data URL).
- Saved as quotes/<id>.signoff {status:"signed", answers, issuesText, comments, name, signature, signedAt, collectedBy, concerns}. If no signature: job.signoffSkip {status:"not-present"|"declined", reason}.
- jobStatus "Complete" cannot be submitted without a signature or a skip reason. Reps can open the report (with signature) for their own jobs from the Quote Log ("Job report") or the email link.
- Sync job list + weekly report carry a signoff summary (no image); weekly report adds customerSignoffLast7Days.

## v8.21.0
- index.html: estimate panel compact sticky footer (total + buttons), Pricing details toggle (#pricingDetails, remembered), collapsible rooms, 60/40 split at lg (1024+) with Expand to 50/50, slide-up estimate below 1024, phone header/More menu/swipe categories/List default, PDF file name = opportunity name (setPrintTitle), Saved Quotes opens in same window.
- jobs.html: each item line and extra-work row records who did it (lines[].by / extras[].by: tech email, "*" = multiple); report shows a Who column.

## v8.24.0 (2026-11-22) mobile tech recap
- jobs.html recap is 4 steps (Time, Items/Extras, Recap, Photos & sign-off) with a sticky bottom bar, 16px fields, +/- quarter-hour steppers, autosave (1.2 s debounce).
- Submit runs checkJob(): must-fix = time log, job status, Work completed, sign-off/skip reason when Complete; please-check = item hours, photos. Shown in a slide-up sheet (sheet()); tapping an item jumps to the field.
- Edit & resubmit for the assigned tech or admin on Submitted AND Closed jobs. Edits autosave to quotes/<id>.jobDraft; Resubmit moves the old job into jobRevisions[], sets job.revision/changeSummary (diffJob), status back to submitted. Accuracy tally (ASBCBoard.recordAccuracy) only runs on the first approval (when quote.actuals is absent).
- "Other visits on this project" card: quotes with the same project.dtoolsOpportunityId.
- Relay Worker: Teams title "Job report updated (rev N)" + What changed (needs re-paste into Cloudflare).
- No approval step (v8.24.0): Submit/Resubmit sets status 'closed' (shown as SUBMITTED), saves quote.actuals via actualsFrom() and tallies estimate accuracy once. Legacy 'submitted' jobs show as 'Awaiting approval' and keep the admin Approve/Send back buttons.
- Duplicates allowed: the no-quote form no longer blocks a second report for the same opportunity; report view has '+ Another report for this project' (jobs.html?new=1&opp=&rep= prefills the form).

## v8.25.0 (2026-11-22) update button
- update-check.js (loaded by index.html and jobs.html): compares its ASBC_VERSION with the live sw.js cache name on open, on return to screen and every 30 min; shows a gold "Update available" pill. Tap: window.asbcBeforeUpdate() (jobs.html saves an open recap), clears caches, reloads. release.py bump now also updates ASBC_VERSION.
- sw.js fetches same-origin files with cache: no-cache (revalidates with GitHub Pages instead of its 10-minute cache).
- v8.24.1: Upload photos on the no-quote job report form (NEW.id picked when the form opens).

## v8.26.0 (2026-11-22) calendar
- calendar.html: month view of quotes with schedule.dates (role-filtered like the Jobs list). Team color from assigned techs first names: SF Team = Joseph, Eugene (orange); LA Team = Ivan, Mina (blue); both = split; else gray. Phones show color bars, tap a day for the list.
- Jobs > Schedule & assign has a time window (schedule.start / schedule.end, HH:MM) shown on the calendar and job header. Calendar links in the calculator header and Jobs header.

## v8.27.0 (2026-11-22) security
- Email confirmation: index.html shows a "Confirm your email" gate (sendEmailVerification, continue URL = app) until the account email is verified; other pages treat unverified as signed out.
- firestore.rules (in repo, deployed by pasting into Firebase console > Firestore > Rules): reads/writes only for verified + approved (config/users) accounts; config writes admin-only; opportunities read-only (sync service account writes); reports/<id> get-by-id public for the Friday sheet (no list); pipeline/** admin read; everything else closed. Undo = console Rules history.
- Deploy order: app first (so people can confirm their email), then rules.
- Rules PUBLISHED 2026-11-22 (were fully open: allow read, write: if true). Verified: unauthenticated REST reads of quotes/users/catalog/opportunities = 403, reports/<id> get = 200, reports list = 403; signed-in admin app pages load.

## v8.28.0 (2026-11-22) admin pipeline
- pipeline.html (admins only; link in calculator header for admins): projects where Anthony is PM in 5 stage columns (NEW, PLANNING, SCHEDULED, IN PROGRESS incl. Delayed, INSTALLED) + open opportunities he is a resource on. Tap a card for money, payments, change orders, dates and its own activity feed. No separate feed or calendar.
- Data: Firestore pipeline/data, field json, written by scripts/sync_pipeline.py (workflow step after the opportunities sync, continue-on-error). Feed events built from diffs: stage, contract value, change orders, payments, new assignment, job reports (jobs.json). Detail calls only for records whose modifiedDate changed; GetOpportunity capped at 150 per run.
- scripts/dtools_links.json: project name -> numeric D-Tools id (Open in D-Tools link) + seed stageAt from the Claude dashboard. Add new projects numbers there when needed.
- Not yet: email/Teams/text items from the Claude tasks (would need a relay ingest endpoint).

## v8.29.0 (2026-11-22) navigation + roles
- home.html = landing page after sign-in (manifest start_url). index.html (sign-in lives there) redirects to home unless ?calc=1 or ?quote=. Tiles by role.
- roles.js: admin, director (Sales Director), manager (Sales Manager), lead (Team Lead), installer. config/users[email].access + legacy role/allQuotes kept in step (LEGACY map). Pages guard with ASBCRoles.can(access, page).
- users.html (admin): set role + leaderboard store per person; writes config/users. Old Approved users textbox in the calculator admin panel is hidden in favor of it.
- Rules: installers read/update only quotes whose schedule.techs has their email, create only with themselves on it, no delete, no stats read; pipeline readable by admin + sales director. Directors and managers have no job recaps (Teams "View report" links will show the no-access page for them).

## v8.30.0 — calculator header
- index.html uses the same dark header/nav as the other pages (#hdrNav .hnav; ids asbcLogo, versionNumber, data-rate-display, repTicker, installAppButton, userBadge kept).

## v8.31.0 — D-Tools schedule -> Install Calendar
- dtools-schedule.js exposes window.asbcImportSchedule(projects) (admin only), loaded by calendar.html. The hourly 'ASBC D-Tools pull (v2)' scheduled task runs it from the built-in browser with each PM project's D-Tools tasks.
- Maps task assignees to lead/installer emails, merges with hand-added dates/techs (schedule.dtoolsImport), hash-skips unchanged (schedule.dtoolsHash); never reopens or creates jobs for Installed/Completed projects; new jobs are job-dt-<dtoolsId>.
- sync_opportunities.py patches schedule with a per-field updateMask so the time window and import fields survive.

## v8.31.1 — calendar sync reads D-Tools calendar events
- The D-Tools pull now reads Events/GetEvents3 (via the signed-in D-Tools page in the built-in browser), one task entry per event day, so multi-day installs get every day. Dashboard dtasks were stale and had one date per task.
- asbcImportSchedule: optional task.end sets schedule.end; 00:00 times count as all-day. Don't pass numeric D-Tools ids as dtoolsId (pipeline ids are GUIDs); it resolves by name.

## v8.32.0 — whole D-Tools calendar -> jobs + calendar events
- The D-Tools pull sends EVERY GetEvents3 event (projectIds []) with desc/address and mine (Anthony is PM) to asbcImportSchedule.
- Matching a project to a labor quote: D-Tools GUID, project number, project name, or the client's name (label/customerName/dtoolsClientName). A real quote wins over a job-dt placeholder; an empty placeholder (no job/signoff) is deleted and the quote gets the D-Tools link fields.
- schedule.times[date] = {start,end} per day; schedule.notes (event descriptions), schedule.address, schedule.dtoolsEventIds. Calendar shows per-day windows ('All day' for D-Tools all-day events); hand-saving a different window in Schedule & assign deletes times.
- Events with no calculator job (other PMs, finished, no quote) go to config/dtoolsEvents {events, at}; calendar.html shows them dashed with a D-T tag, team color from assigned names, description in the agenda.
- jobs.html: header shows per-day windows, address (maps link) and D-Tools notes; a new report's time log starts with one row per scheduled day per assigned tech.

## v8.32.1 / v8.33.0 — QC pass + navigation, health, notifications
- nav.js: shared role-aware header nav (<nav id="asbcNav" data-page=…>; children with data-keep stay). Used on home, calendar, jobs, pipeline, leaderboard, log, users. index.html keeps its built-in #hdrNav.
- roles.js: window.ASBCTeams {ofNames, ofEmails} (SF = Joseph/Eugene, LA = Ivan/Mina).
- health.js: window.asbcHealth() -> {issues[]} (passed install days w/o report, scheduled w/o date, complete w/o sign-off, unlinked won jobs, rep names not in User Roles, reps w/o store, stale calendar sync / pipeline data). Home shows it to admins; the D-Tools pull posts it to the dashboard on Mondays.
- Home tiles show counts (installs next 7 days, reports due/upcoming, saved quotes, active projects, people).
- dtools-schedule.js: config/dtoolsEvents now holds ALL events (job id + crew names); project.dtoolsProjectName is the job title (calendar/jobs label); schedule changes POST relay /notify {kind:'schedule'}; window.asbcRecapNudge() POSTs {kind:'nudge'} for today's jobs with no report (once per day, quote.nudged).
- Relay /notify: admin-only (Firestore read with the caller's token + config/users role), Teams card to each tech in schedule.techs via TEAMS_HOOK.
- Pipeline: 'Next install' line + install rows in the detail sheet from config/dtoolsEvents; NOT SCHEDULED flag on In Progress/Scheduled projects with no future event.
- Jobs: titles by D-Tools project name (Quote: <label> underneath), per-day windows + team color in the list, Archive (?archive=1) for reports whose last day is 30+ days old.
- index.html: loading splash instead of the sign-in flash (#authGate.ready); sales rep dropdown adds Admin/Director/Manager names from config/users.
- Data fix Nov 22: quote rep names Matt -> Matthew Stachnik, Josh Silva Bang & Olufsen SF -> Josh Silva, Stephen Sandberg -> Stefn Sandberg.
- v8.33.1: schedule-change alert compares days/times/techs as plain text (Firestore map key order made the first v8.33.0 run send 'schedule changed' to Mina, Eugene and Joseph for Harlesden and Gillis though nothing changed).

## v9.0.0 — D-Tools Calendar (left menu) + holidays (first release under the MAJOR.MINOR.PATCH rule; marks the v8.27–v8.33 sign-in/security, roles and navigation overhaul)
- The pull reads the next 60 days (from 7 days back) with GetEvents3 (project installs: times, techs, address, notes, task status) and Catalog GlobalCalendar/getGlobalCalendar {typeIds:[1,2]} (the left-menu Calendar's Event + Project Task; 'meetings' = scheduled events like store work, pickups, holds), plus Settings/GetCompanyHolidays?year= (empty in D-Tools today). Same captured page headers work for both APIs.
- asbcImportSchedule(projects, {meetings, holidays}): meetings become config/dtoolsEvents events with kind 'event' (one per day, crew/techs from assignees); holidays saved as config/dtoolsEvents.holidays.
- calendar.html: US holidays built in (usHolidays: New Year's, MLK, Presidents', Memorial, Juneteenth, July 4, Labor, Veterans, Thanksgiving + day after, Christmas Eve/Day, NYE) plus D-Tools company holidays, teal label on the day; D-Tools scheduled events tagged EVT.

## v9.1.0 — Pipeline one-screen PM view
- pipeline.html rebuilt: fixed-height layout (100dvh; header, KPI strip, toolbar fixed; only columns/panels scroll; normal scroll under 900px). Tabs (keys 1–6, remembered in localStorage asbcPipeView): Needs action (work queue + next 2 days + requests not tied to a project), Board (stage columns), Stores (column per store), Active jobs (next 7 working days from config/dtoolsEvents + Not scheduled), Revenue (by store + by rep), Opportunities.
- Store = the rep's store in config/users (SF/PA/WH/CM, 'Store not set'). Store chips filter every view and the KPI strip.
- Revenue: To collect = contract − paid (active projects); Due 30 days = unpaid payment terms due ≤ today+30 incl. overdue; Weighted opps = total × probability (null = 0); Projected = to collect + weighted.
- Messages: pipeline/feed {items:[{id, project (D-Tools project name), date, source outlook|teams|sms|call|transcript, kind, title, detail, url}], at} written by window.asbcImportFeed (dtools-schedule.js, admin) from the D-Tools pull step 7e (copies the Claude dashboard feed, last 30 days). Rules: match /pipeline/feed allow write: if admin() (published Nov 22). Tiles show the 2 newest messages; action/blocker/deadline ≤21 days count as REQUESTS and feed Needs action.

## v9.2.0 — Calendar customer card
- calendar.html: clicking a job (desktop grid chip or any agenda row) opens a card (infoJob/infoEv): customer, address (maps link), appointment days + times, assigned crew + team, sales rep, notes; 'Open job report' only for roles with recaps. Phones: tap the day, then the job in the list.

## v9.3.0 — Crew conflicts, parts ready, prep + labor-quote Teams, learned hours, labor profit, punch list, proposal PDFs
- sync_pipeline.py: from REST Projects/GetProject (refetched once for every project via 'parts' not in old): pdfs[] + proposalPdf (accepted/Q- PDF first), parts {total, ready, known, notReady[], names[]} (ready = installStatus staged/delivered/installed/received or orderStatus received/in stock).
- dtools-schedule.js: import copies project.proposalPdf and quote.parts from pipeline/data; asbcPrepReminders() (7:37 run: rep Teams 2 days before first install day, Fri covers Mon, Thu covers Mon/next; quote.prepSent); asbcOppLaborCheck() (7:37 run: opps in Proposal/Customer Review with no labor quote → rep Teams, max 10/run, config/oppLabor.seen; first run is a silent baseline).
- Relay /notify kinds: schedule, nudge, prep (to the rep, with checklist + parts), opp (reads opportunities/<id>). Admin check via config/users role/access or env ADMIN_EMAIL (no hard-coded address). Deployed 06110db9.
- health.js: window.asbcConflicts(events, users) = same tech, same day, two different jobs/events with overlapping times (all-day = whole day); Home shows double-bookings and open punch-list items.
- calendar.html: ⚠ on double-booked chips + red banner; Crew week view (techs × days, hours = D-Tools window, all-day 8 h); customer card shows parts readiness and proposal PDF link.
- jobs.html: header shows proposal PDF + parts; submit builds quote.punch from Open items (one per line/bullet), punch card with tick-off (by/at); recordItemHours → stats/items {id: {n, qty, est, act, name}} once per job.
- index.html: learned-hours note on products with 3+ jobs and ≥20% off the catalog (real hrs/unit vs catalog); admin Apply scales install+programming hours (quarter-hour rounding) and saves the catalog.
- pipeline.html: PARTS NOT READY (install ≤7 days), PUNCH badges + queue items, crew double-bookings and proposals without labor quotes in Needs action, proposal PDFs/parts/punch in the detail sheet, Labor profit table on Revenue (quoted = catalog hours × settings.hourlyRate, cost = log hours × settings.crewCostRate, admin-editable).
- Nov 22: Anthony skipped the rep Teams message for proposals without a labor quote — asbcOppLaborCheck() is NOT run by the D-Tools pull (the Needs action list of proposals without labor quotes stays). Crew cost rate set to $100/hr per tech (config/settings.crewCostRate).

## v9.6.0 Ramp expenses (Nov 23, 2026)
- Ramp developer app "Labor Calculator" (client credentials; scopes transactions:read, receipts:read/write, memos:read/write, users:read). Keys only in Cloudflare secrets RAMP_CLIENT_ID / RAMP_CLIENT_SECRET.
- Relay POST /ramp: txns (non-admins only see their own card), attach (receipt upload + project title prepended to memo; existing memo kept), ping.
- ramp.js: job report "Add receipt" -> matches the tech's charge (same amount, -3..+5 days) -> attach; no charge yet -> rampPending doc (photo held) and the hourly admin sync (calendar load) matches it later. Sync also adds charges whose memo contains a job's D-Tools project name or its 5-digit project number. quote.expenses[] feeds Job profit on the pipeline Revenue tab.
- No Ramp webhook: the relay has no database write access of its own, so the sync rides the admin calendar load (no extra Claude usage).

## v9.7.0 Project Expenses page (Nov 23, 2026)
- expenses.html (admin + management; tile on Home, "Expenses" in nav More): every D-Tools project from pipeline/data with its expenses = quote.expenses (job receipts, memo-synced) + projectExpenses/{projectId} (added on the page). By person, by type, totals.
- Admin adds: "from my Ramp charges" (own card, last 60 days, unclaimed; sets memo + optional receipt via relay attach) or "not in Ramp" (manual: type, vendor, amount, date, paid by, note). ✕ removes from the project only (ids kept in ignored lists so the sync won't re-add).
- Ramp sync also files memo-coded charges for D-Tools projects with no calculator job into projectExpenses. Pipeline Job profit includes projectExpenses (matched by project name).

## v9.9.0 Not-staged warning to reps (Nov 23, 2026)
- sync_pipeline.py: parts.notStaged = products whose D-Tools installStatus isn't Staged/Delivered/Installed (one-time refetch adds it).
- asbcPrepReminders (7:37 pull, 2 days before the first install day) passes `unstaged`; relay prep card then titles "Products not staged in D-Tools — upcoming install" with a "Not staged" list and an ask to stage or tell Anthony. Relay deployed e4baab83.
- Sent by hand Nov 23: Tamura (Nawel Girma, 10 lines) and La Cuesta (Noel Salinas, 3 lines). Harlesden all Staged; Gillis installing today.

## v9.10.0 Completion alerts to store managers (Nov 23, 2026)
- Relay /recap: when a submitted job report has jobStatus "Complete", the same Teams card also goes to the store manager from config/settings.completionNotify (store -> email): San Francisco + Palo Alto -> Adam Ravenkamp (Planning & Operations Manager), West Hollywood -> Kristina Adamiya. Store = the rep's store in config/users; reps without one fall back to the crew (Joseph/Eugene = SF, Ivan/Mina = WeHo). Costa Mesa -> Kristina Adamiya (set Nov 23). Relay deployed dda495c7.

## v9.11.0 Job status -> D-Tools project stage (Nov 23, 2026)
- jobs.html queueStage() on every submitted report: quote.dtoolsStage {want, from, done:false}. Complete -> Completed (Anthony chose Completed, not Installed); In Progress -> In Progress; Sales/PM Follow up, Cancelled -> Delayed.
- dtools-schedule.js: asbcPendingStages() (skips already-at-stage, already Completed, not found) and asbcStagesDone(results) (3 tries).
- Applied by the D-Tools pull step 7f on the 7:37/12:37/5:37 runs from the signed-in D-Tools page: Completed = PUT Project/api/v1/Projects/MarkProjectAsCompleted?id=; others = POST Projects/UpdateProjectsOpenStage?ids=&stageId= (ids from Catalog/api/v1/Stages/GetProjectStages: In Progress 3072, Delayed 3302). Not test-written yet; first real run will confirm. Step 6a no longer uses recaps.

## v10.0.0 Recap form: project hours + product checklist (Nov 23, 2026) — MAJOR (workflow change)
- Time log is one row per day: {date, hours (on site), techs:[emails]}; labor hours = hours × techs (old per-tech rows {date, who, hours} still read; regrouped by day when edited). job.siteHours / job.laborHours saved on every save.
- No per-item hours any more (job.lines = []). actuals = {totalEstHours: catalog hours of the quote, totalActualHours: labor hours}; stats/items (learned item hours) gets no new data.
- Step 2 "Products": D-Tools product lines (quote.parts.items, from sync_pipeline parts.items -> asbcImportSchedule) with an Installed checkbox -> job.installedItems; "Mark all installed". Complete with unchecked products = soft warning.
- Report "Total time" card: days, hours on site, labor hours; admin/management also see quoted labor (est × hourlyRate) − crew cost (labor hrs × crewCostRate) = Revenue / Loss.
- Pipeline Job profit uses job.laborHours.

## v10.0.1 Calculator defaults (Nov 23, 2026)
- New quotes start with Trip charge = No, Recycling = No (config/settings.defaultRecyclingToggle set to "no"), Crew size = 2. Saved quotes keep their own values.

## v10.1.0 Multi-day recaps (Nov 24, 2026)
- Recap time log shows a row for every scheduled day (also when reopening a saved/submitted report), lists the scheduled days, "+ Add another day" button.
- Submitted report: "+ Log another day" opens edit with today added (resubmits as the next revision; techs/rep notified as a revision).

## v10.2.0 Time quoted vs time on site + bid points (Nov 24, 2026)
- Report card shows quoted hours vs actual labor hours (site hrs × techs), hrs over/under and %, verdict; no dollars on the report (pipeline Job profit unchanged).
- Rep bid points (leaderboard-core accuracyPoints): within ±10% = +10, 10%+ under quote = +5, 10–25% over = −5, >25% over = −10. Scored once when a report is submitted with status Complete (quote.accScored), so multi-day jobs score on the final total.

## v10.3.0 Calendar: D-Tools links, who is free, on-demand sync (Nov 24, 2026)
- Job/event cards: "Open in D-Tools" (pipeline/data project url, matched by project name; admin/management/director).
- "Crew / who is free" view: Free cells on open weekdays, a Free crews row (SF/LA team free when both techs are), next fully free day per team (90 days), date picker to jump weeks.
- "Sync from D-Tools" (admin): "ASBC sync" bookmarklet run on a signed-in d-tools.cloud page reads GetEvents3 + getGlobalCalendar + holidays (same as the pull, -7..+60 days), returns to calendar.html#dtsync=<json> (fragment only), page confirms (15-min freshness) and runs asbcRawToProjects + asbcImportSchedule. MINE keyed by pipeline project num (numeric D-Tools id) and GUID. No Claude usage. Tested the read side live: 8 items, 5 events, ~16 KB.
- v10.3.1: who-is-free counts US holidays too (Thanksgiving showed as free).

## v10.4.0 Tech debt: auto-deploys, retired jobs.enc, merged job-report steps (Nov 24, 2026)
- .github/workflows/deploy-infra.yml: on push to cloudflare/** or firestore.rules: scripts/deploy_rules.py publishes firestore.rules with FIREBASE_SA (needs "Firebase Rules Admin" role); wrangler deploys cloudflare/ (wrangler.toml: yellow-cloud-830a, keep_vars) when secret CLOUDFLARE_API_TOKEN exists. Stop editing the relay/rules by hand.
- sync-opportunities.yml no longer publishes jobs.enc; it deletes the old `data` branch. JOBS_KEY secret can be deleted. jobs.json is still written locally for sync_pipeline.py.
- D-Tools pull: old step 5 (decrypt jobs.enc hourly) retired; 7g uses asbcPendingTasks()/asbcTasksDone() (quote.dtoolsTasks.for = job.submittedAt) on the 3 daily runs. Existing closed reports were marked handled.
- v10.4.1: asbcPendingStages returns the numeric D-Tools project id (pipeline p.num); the first real stage change (Gillis, Sales Follow up -> Delayed) failed 400 with the GUID.

## v10.5.0 System test fixes (Nov 24, 2026)
- Old reports (no installedItems) say the checklist wasnt on the form instead of 0 of N installed.
- Leaderboard: Costa Mesa store added; only managers/directors listed (management like Tom Virasak no longer shows as a rep); rebuild scores only Complete/accScored jobs.
- Parts readiness = D-Tools install status Staged/Delivered/Installed only (In Stock no longer counts); parts.rule=staged forces one refetch.
- Quote Log calibration = per job quoted vs actual labor hours on finished jobs; D-Tools-created no-quote jobs hidden from the log unless searched.
- Ramp memo matching uses the client LAST name only.
- Calculator speed: index.html no longer loads the Tailwind CDN; it uses prebuilt ./tailwind.css (cached in sw.js). If you add NEW Tailwind classes to index.html/pricing.js/leaderboard-core.js/roles.js, rebuild it: cd tools/tailwind && npx tailwindcss@3 -c tailwind.config.js -i in.css -o ../../tailwind.css --minify (content = those 4 files; colors brandGold #C7A66A, bgDark #050505, bgPanel #0D0D0D, textMuted #929292). Classes missing from the build silently render unstyled.
- Labor coverage: sync_opportunities.py checks each open opp's D-Tools quote for labor/install SKUs (cached by modifiedDate, max 60 calls/run) into config/oppLaborSku. Leaderboard coverage counts only opps with labor (unknown = counted). Retail-only deals are excluded.
- v10.6.0 Install photos: taken in the app (Take photo -> phone camera, or Upload photos -> pick up to 30 from the phone, saved one at a time, shrunk with asbcRamp.shrink to ~1600px JPEG), saved through the relay POST /photo {action:put|del} into Workers KV namespace asbc-job-photos (binding PHOTOS in cloudflare/wrangler.toml). Served by GET /photo/<job id>/<uuid>.jpg (unguessable link). Job keeps job.photos.list [{k,at,by}] and saves the list the moment a photo is taken. Old jobs with photos.uploaded and no list used the Microsoft Forms link (OneDrive). Free plan: 1 GB, 1,000 saves/day.
- v10.6.0 Photos expire after 548 days (KV expirationTtl). KV key "usage" = {months:{YYYY-MM: bytes}, live, warnedAt}; months older than the keep window drop out; Teams warning to admin at 80% of 1 GB, max once a week. Metadata has size for delete accounting.
- v10.6.0 Teams job-report card shows up to 4 install photo thumbnails (ImageSet, tap for full size) plus "N more in the report".
- v10.6.0 Quote Log Load fix: index.html boot replaced ?quote= with a bare path before sign-in finished, so the Home redirect fired; it now leaves ?calc=1. Quote Log rows show Labor/Prog hour totals; detail table splits labor and programming hours per line with totals.
- v10.7.0 Export PDF on the job report (jobPdf in jobs.html): jsPDF 2.5.1 lazy-loaded from cdnjs; header facts, time on site, recap, products installed/not, extra work, sign-off + signature, photos 2 per row, page footers. Saves "<job> - Job Report.pdf" for attaching to the D-Tools project.
- v10.8.0 App error log: diag.js (on every page, before Firebase) logs script errors, failed loads ("Could not load"), offline-during-load, and Jobs/Calculator pages not ready after 10 s (slow, then late with real time) to Firestore clientLogs (approved users create own; admins read/delete). Max 6 per page view. Jobs/Calculator call ASBCDiag.stage/ready/fail. Users page > "App problems" shows the last 30 days and clears older entries. update-check.js sets window.ASBC_VERSION for it (keep that when bumping).
- v10.9.0 THE D-TOOLS CALENDAR IS THE TRUTH. dtools-schedule.js importSchedule: every project scheduled with a crew becomes a job (placeholder 'job-dt-<id>', counted 'dtools-schedule') unless install done; labor quote auto-attaches only on exact D-Tools id / number / project name (rank: scheduled first, then locked, then newest); client-name-only match -> job.quoteSuggest (Jobs page Needs attention: Attach / Not it -> quoteSuggestNo). Quote saved after techs reported on the placeholder -> items/options/laborQuote copied onto the placeholder, quote gets mergedInto + jobHidden. Future installs whose D-Tools events vanished (inside the imported date window) -> schedule.dtoolsMissing; empty placeholders hidden; cleared when events return. D-Tools "Scheduled Events" = company events, calendar only (purple, "COMPANY EVENT · NO LABOR").
- v10.9.0 Quoted hours: jobs.html quotedHrs(q) = calculator quote (install/prog split from catalog) else q.dtoolsLabor {install, prog} from sync_pipeline.py laborQ (D-Tools project items whose name/partNumber has INSTALL_SERVICE / SRV-PROG; hours = quantity × unitLaborTime/3600, QTY = hours). actuals store estSource/estInstall/estProg. Labor coverage (sync_opportunities labor_item) = exactly INSTALL_SERVICE|SRV-PROG (cache rule 'sku2').
- v10.9.0 Jobs page: installers get techList (Hi <name> · Today big cards with time, map link, crew, status chip and one big button; Needs your report; Coming up; Submitted; "Unscheduled / emergency visit" fallback at the bottom). Admin gets attentionCard (possible quote match, removed from D-Tools, unscheduled visits to add to D-Tools, no labor quoted within 14 days). No To Do items from the job system (Anthony, Nov 25). Unscheduled visits are flagged unscheduled:true.
- v10.9.1 sync_pipeline.py other_jobs_labor(): placeholder jobs (counted 'dtools-schedule') for projects Anthony is NOT PM on get dtoolsLabor (+ rep from GetProject.salesperson if missing) via Projects/GetProjects search by number/name; at most 8 per run; dtoolsLaborAt marks done (not-found retries next run).
- v10.9.2-3 Older proposals (being phased out) carry a "Labor (Flat Rate)" allowance or a "Bang & Olufsen Installation" product (part # Installation) in dollars: laborQ/dtoolsLabor.flat = price ÷ $200/hr (Anthony, Nov 25); counted as install hours and labelled "estimated from the old Labor (Flat Rate) line". laborQ v:2 forces a one-time refetch. Opportunity labor coverage also counts the flat-rate line (cache rule 'sku3').
- v10.9.4-5 Jobs from other PMs' projects (MS-Chat Troubleshoot, Nov 25): sync_pipeline.py other_jobs_labor() now fills files, proposalPdf, dtoolsOpportunityId, rep, dtoolsLabor and the parts checklist (job_parts) for every 'dtools-schedule' job, refreshed when the D-Tools project's modifiedDate changes (max 15 searches/run). Importer stores project.dtoolsNum (= D-Tools numeric project id from the calendar) and events carry pid; calendar builds the Open-in-D-Tools link from it (dtLink) when the project isn't in the pipeline. Importer also uses the job's stored dtoolsOpportunityId for exact quote matching.
- v10.9.6 Job header shows 'Quoted: X hrs from the labor quote / D-Tools proposal' (quoteLine) instead of 'Job report without a labor quote'; orange only when nothing is quoted.
- v10.9.7 Completed-job Teams message also goes to the store's director(s): config/users access 'director' with the same store as the job (skipped if already sent as rep/admin/manager). Extra store -> director(s) in config/settings.completionDirectors (Costa Mesa -> Troy Ikeda, Nov 25).
- v10.9.8 Client phone: sync_pipeline client_contact() copies only the primary D-Tools contact's name + mobile/phone to pipeline projects (clientContact) and to other PMs' jobs (project.clientContact); importer copies it onto jobs. Shown tap-to-call on the job header, the techs' Today cards and the calendar info card.
- v11.0.0 (in preview) ASBC Tools look, D-Tools style (Anthony, Nov 27): Option B blue sidebar (sidebar.js), Level A logo (tools-icon-*.png, tools-favicon.svg), app name "ASBC Tools". scripts/build_tools_look.py recolors by usage (background/text/border maps; @media print and Tailwind bracket classes untouched) and adds tools.css + sidebar.js (not on signoff.html). Preview: `python3 scripts/build_tools_look.py` -> next/ (served at /LaborCalculator/next/). Go live: `python3 scripts/build_tools_look.py --live`, then delete next/, bump to 11.0.0. Until then edit the ROOT files only and rebuild next/.
- v11.0.0 (preview) Role dashboards: alerts.js asbcDashboard({access,email,name,store,users}) -> {alerts, cards} per role (admin = health.js + Jobs needs-attention + app log; management/director = store client concerns, jobs >25% over, store stats; manager/rep = unstaged products 2 days out, no labor quoted, new reports, own stats + rank; installer/lead = missed reports, punch items, today/week/month). Only when window.ASBC_TOOLS (set by the build's head script): Home becomes the Dashboard; techs land on My Jobs, reps on the Calculator (sidebar Dashboard = home.html?dash=1); techs/reps see their alerts as a strip (asbcAlertStrip) at the top of their page.
- v10.9.9 iPhone stall fix (jobs.html quick()): first reads (users, catalog, tech job list, a job) wait 5 s on the SDK, then read over Firestore REST with the user's ID token (restDoc/restQuery); ASBCDiag stage '… (server fallback)' marks it in the error log. Writes still go through the SDK.

- v11.0.0 LIVE (Nov 27): ASBC Tools look converted in place with scripts/build_tools_look.py --live; next/ removed; icons replaced (icon-*.png = Level A); sw cache 'asbc-tools-v'; release.py bumps asbc-tools-v. The app files ARE the new look now: edit them directly (light palette: bg #F3F5F8, cards #FFFFFF, lines #E3E7EE, text #1F2937, muted #4B5563, accent blue #1F6FD1, sidebar #2F7FD1, primary green #14945C). Do NOT run the build script again (it would re-map colors).
- v11.1.0 User Roles sign-in status + Teams invite: scripts/auth_status.py (hourly in sync-opportunities.yml, FIREBASE_SA, cloud-platform scope, Identity Toolkit accounts:batchGet) writes config/authStatus {json:{email:{verified,created,lastLogin}}}. users.html shows ✓ Verified / Signed up, not verified / Not signed up yet; "Send Teams invite" calls relay POST /invite {email} (admins only, person must be on User Roles), then records config/invites[email]=time. Invite card: steps + warning that the email can take minutes, may be in Junk, from noreply@asbc-calculator.firebaseapp.com, subject "Verify your email for asbc-calculator".
- v11.1.1 @asbis.com work emails allowed everywhere @asbc.us was: sign-in (index.html), User Roles save, relay Teams recipients (job alerts, schedule, prep, invites).

## v11.2.0 — Design Center (2026-11-27)
- New page design.html (sidebar "Design Center", every role). Two sections: "Vendor design centers & forms" and "ASBC tools".
- Links live in Firestore config/designCenter {links:[{id, section:'vendor'|'tool', name, url, desc, cat}]}; everyone approved reads, admins add/edit/remove on the page (existing config/{doc} rule). Links must be https:// or ./page in this app.
- roles.js PAGES.design + 'design' in all six roles; sidebar.js LINKS/PAGE; sw.js CORE_ASSETS.

## v11.3.0 — Design Center links + four in-house tools (2026-11-27)
- design.html SEED list (SEED_V=1): ProjectorCentral, AVIXA DISCAS, SANUS MountFinder + HeightFinder, AXIS Site Designer, plus the four tools. Shown to everyone until an admin opens the page, which writes them once to config/designCenter (seedV). Bump SEED_V only to push new starter links.
- New browser-only tools (nothing saved): tool-wire.html (speaker gauge, 8/4 Ω + 70/100 V), tool-poe.html (PoE budget), tool-tv.html (size by viewing angle + mount height), tool-rack.html (RU, BTU/hr, circuit load, print). sidebar.js maps them to 'design'; sw.js caches them.

## v11.4.0 — Shade sheet, lighting count, IP/VLAN plan (2026-11-27)
- tool-shades.html: 3-point measurements (fractions OK), order size (inside = narrowest W / longest H; outside = widest W + 2×overlap, longest H + overlap), out-of-square and depth flags, schedule, CSV, print. Draft in localStorage 'asbc-shades-v1'.
- tool-lighting.html: room presets → dimmers/switches/companions/keypads/Picos, wall boxes by gang, >4-gang warning, CSV, print. localStorage 'asbc-lighting-v1'.
- tool-ip.html: VLANs + devices, Next free IP (skips gateway, DHCP, used), IP/MAC checks. Saves to quotes/{id}.ipPlan {vlans, devices, updatedAt, by} (installers only on their own jobs per rules). Without ?quote= it keeps a local draft and offers a job picker (&draft=1 carries the draft over).
- jobs.html: ipPlanCard on the recap, IP plan button in report actions, link in edit step 4 (new tab), "Network / IP plan" section in the PDF.
- design.html SEED_V=2 adds the three tools (seeds now carry v so removed older seeds don't come back).

## v11.4.1 — Lighting count by switch location (2026-11-27)
- tool-lighting.html now models rooms → switch locations → positions {l: label/engraving, d: D dimmer | S switch | F fan | C companion | K scene keypad | H shade keypad | P wall Pico | B blank}. Gang = positions. Flags >4-gang, unlabeled positions, companions with no matching load label. Switch schedule draws faceplates left to right; CSV is one row per position.
- Storage key asbc-lighting-v2; old v1 count-only drafts convert automatically (Load 1, Load 2… labels).

## v11.5.0 — Knowledge Center (2026-11-27)
- knowledge.html (sidebar "Knowledge Center", every role): drill-down Category › Sub-category › Product › manuals, breadcrumbs, #hash paths (back button works), global search. Categories fixed in CATS (Audio, Video, Network, Control, Lighting & Shading, Security, Racks & Power); sub-categories/products come from the data.
- Data: config/knowledgeCenter {items:[{id, cat, sub, product, title, url, kind, src}], seedV}; admins add/edit/remove on the page.
- Seed (SEED_V=1): 50 entries for the 45 B&O PDFs pulled from BeoWise (bogob2b.custhelp.com) into Anthony's OneDrive › Documents › B&O Install Manuals/{Speakers,Sound systems,TVs,Accessories}; urls are SharePoint webUrls, so readers need access to that folder.
- BeoWise rate-limits (HTTP 429) fast crawls; ~1.6 s between requests worked.

## v11.5.1 — Knowledge Center: vendor manuals (2026-11-27)
- knowledge.html SEED_V=2 adds 90 links to public manufacturer docs: UniFi (gateway, APs, Protect, Access), Ruckus, Access Networks, WattBox, Kaleidescape, Lutron (RadioRA 3, Pico, Sivoia QS, Triathlon, Palladiom, drapery), Origin Acoustics. Seeds carry v; only versions newer than the stored seedV are added, so admin removals stick.
- Vendor links point at the manufacturer's own pages/PDFs (always current); UniFi uses techspecs.ui.com pages (Installation Guide tab).

## v11.5.2 — Knowledge Center: more brands + ASBC Standards (2026-11-27)
- New top branch "ASBC Standards" (first in CATS): B&O Installation Standards SOP, install team policy, project lifecycle SOP + summary, D-Tools sales pipeline training, scope of work template, service authorization form, AV content server guidelines, van stock list (all OneDrive webUrls; readers need sharing).
- SEED_V=3 adds 72: Control4, Josh.ai, Basalte, Lutron HomeWorks, Sonos, MantelMount/SANUS, Samsung Frame, Screen Innovations/Stewart, AVPro Edge/Binary/madVR, Middle Atlantic, Leviton SMC, Cat6/T568B refs, links to ASBC tools (./tool-*.html).
- Items show "from <src>"; some are distributor/retailer-hosted copies (Basalte, Sonos, Middle Atlantic) and say so. okUrl accepts ./page links; ./ links open in the same tab.

## v11.6.0 — Product watch: manuals + labor tiles for new proposal products (2026-11-27)
- scripts/sync_opportunities.py (hourly): when it reads an open opportunity's quote that has a labor line, every product line (not labor/wire/fees/client-supplied) is keyed BRAND|MODEL. Unseen keys go to config/productWatch {json:{known,queue,done,ready}}. Labor-check rule bumped sku4→sku5 so every open proposal is scanned once; until then everything is recorded as known only (baseline, `ready` set when done).
- knowledge.html: window.asbcPW helpers (admin): queue(), catalog(), manualsFor(text), addManuals(list), addTile({category,name,installHours,programmingHours}) (skips existing id/name, hours rounded to 0.25, 0–40), finish(key, {manuals, tile, coveredBy, hours, note}) (transaction; done keeps last 100). Admin-only "New products from proposals" panel shows the last 8.
- Daily Claude scheduled task "ASBC new product manuals & labor" (7:40 PM PT, on the work computer's built-in browser, signed in as admin) processes up to 10 queued products. Tiles are added automatically (Anthony's choice); catalog editor's persistCatalog keeps them (only standard fields used).

## v11.7.0 — Labor Review (2026-11-27)
- labor-review.html (admin only; roles PAGES.laborreview, sidebar "Labor Review"). Reads submitted job reports (quotes status submitted/closed with job.laborHours, last 12 months). Per job: quoted hours (same rule as jobs.html quotedHrs: calculator items, else dtoolsLabor) vs actual labor minus job.extrasHours. Per tile: each job's actual is shared across its catalog lines in proportion to their quoted hours (D-Tools-only jobs count for overruns, not tiles).
- window.asbcLR.data(days) → {week, tiles (2+ jobs), overrunsYear, jobsYear, lastReview}; asbcLR.save({summary, overruns:[{id,label,est,act,ratio,cause,tileRelated}], suggestions:[{id,installHours,programmingHours,jobs,ratio,reason}]}) → config/laborReview {json}. Apply (with confirm) writes the tile's hours to config/catalog; Dismiss just marks it. Last 12 reviews kept in history.
- Weekly Claude scheduled task "ASBC weekly labor review" (Fridays 3:20 PM PT, work computer's built-in browser, admin session) writes the review. Suggestions only; nothing changes until Anthony taps Apply.

## v11.8.0 — Code split + smoke test (2026-11-27)
- **Calculator and Jobs code moved out of the HTML.** Edit `src/calculator/NN-*.js` (setup, estimates, catalog-ui, quote-cart, print-ui, auth, admin, drafts-share, events-actuals, boot) and `src/jobs/NN-*.js` (core, photos-pdf, shared, list, steps, job-view, wire, new-report, boot). `python3 scripts/release.py build` joins them in file-name order into `calculator.js` / `jobs-app.js` (the files the pages load, same global script as before, so no behavior change). `bump` builds automatically; `lint` fails if a built file is stale. Never edit the built files.
- Ordering rule: the bundle is ONE classic script, so function declarations are hoisted across the src files; top-level statements still run in file order (boot files last).
- CSS moved to `calculator.css` and `jobs.css` (edit directly). APP_VERSION/BUILD_DATE now live in src/calculator/01-setup.js; check/verify read calculator.js.
- **Smoke test** (.github/workflows/smoke-test.yml, every push): release.py lint + `node tests/smoke.js`, which opens 20 pages at desktop and phone size with a stand-in Firebase (tests/mock-firebase.js, fixture data inside smoke.js) and fails on any JS error or a page that never renders. Add new pages to PAGES in tests/smoke.js. Run locally: `npm i --no-save playwright && npx playwright install chromium && node tests/smoke.js`.

## v11.9.0 — Calculator visual cleanup (2026-11-27)
- The calculator no longer uses dark Tailwind class names repainted by tools.css. 410 class uses were renamed to honest light-theme classes defined in calculator.css: bg-page, bg-card, bg-soft, bg-go (green button), bg-scrim, text-ink, text-ink2, text-mute, text-on (white on green), text-accent, text-bad, text-good, border-line, border-accent, divide-line, shadow-bar, hover/focus helpers hv-tint, hv-go, hv-text-on, hv-text-accent, hv-border-accent, fc-border-accent, fc-ring-accent, ph-mute. The calculator block in tools.css was removed. Use these names for new calculator markup.
- Bugs this fixed (old overrides beat the page's own styles): the selected category chip now shows blue; the printed estimate's title, client and sales manager were white-on-white and are visible again; item quantities show on the printout. Print zone headers are light gray (were black). Totals use the app font with tabular numbers (were monospace). Old gold accents (scrollbar hover, qty focus ring) are now blue/gray.
- Verified with before/after screenshots (desktop, phone, list view, modals, print) and the smoke test.

## v11.10.0 Less dependence on the work computer (Nov 27, 2026)
- ASBC sync bookmark v2 (calendar.html DT_BOOKMARK): opens the app in a NEW tab (window.open at click, then navigated), import as before
  (hash v:2 carries o = D-Tools origin). After the import, calendar.html pushStages(): asbcPendingStages() -> confirm list -> postMessage
  {t:'asbc-stages', P} to window.opener (origin checked: https://*.d-tools.cloud); the bookmark (still running in the D-Tools tab,
  origin + source checked) makes the stage calls (same as old pull step 7f, max 10) and posts {t:'asbc-stages-done', R} back;
  asbcStagesDone(R). D-Tools sign-in headers never leave d-tools.cloud. Old bookmarks still import (v:1) but can't push stages.
  Tested end-to-end with Playwright (stubbed D-Tools + mock Firebase): import, confirm, MarkProjectAsCompleted, done.
- Installer task statuses are now set by Anthony by hand. asbcImportSchedule() calls taskCheck(projects): a report's task update is
  marked done when D-Tools shows the target status on the techs' task for that project. Job report (closed, admin): "Mark recap
  uploaded to D-Tools" (job.dtoolsUploaded {for: submittedAt}) and "Mark D-Tools task updated" (dtoolsTasks).
- window.asbcDtoolsTodo() -> [{project, url, jobs, need:[stage → X | installer task → X | upload job recap], recap}] (60 days);
  the evening Claude pull posts it to Anthony's Claude dashboard on Fridays.
- config/syncStatus {okAt, problem, problemAt, via}: importSchedule clears the problem; window.asbcSyncProblem(reason) records one
  (scheduled run signed out of D-Tools etc.). health.js shows it in the stale-calendar item.
- scripts/daily_alerts.py (hourly sync workflow step): sales-rep prep heads-up (weekdays from 7 AM PT), recap nudge (5-9 PM PT),
  stale-calendar Teams alert to the admin once a day (8 AM-6 PM, 26 h / 74 h Mondays; config/syncAlert.sent). Calls relay /notify
  with an OAuth token for FIREBASE_SA (scopes datastore + userinfo.email); relay saCaller() verifies it with Google tokeninfo
  (must be @asbc-calculator.iam.gserviceaccount.com). New relay kind 'admin' {title, text, url, button}.
- Claude "ASBC D-Tools pull (v2)" now runs once, weekdays 5:37 PM PT: connector pull, calendar import (backup to the bookmark),
  dashboard tasks/messages, Monday data check, Friday D-Tools update list. Old steps 7f/7g/8/10 retired.
- Nov 27: Anthony removed the Installed stage in D-Tools; projects only move to Delayed, In Progress or Completed (job-report rule).
  The Claude pull's old 6a/6b (Installed / 30-day Completed) are retired; nothing changes stages automatically except the bookmark's
  confirmed job-report changes.
- Phone/tablet (Chrome): Sync dialog has "Copy bookmark code" + steps (bookmark any page, edit URL; run by typing "ASBC sync" in the
  address bar on D-Tools). Phones block the bookmark's pop-up, so it falls back to same-tab import; waiting stage changes are then
  pushed from Sync dialog → "Push stage changes (n)": confirm, the app opens D-Tools (window.open keeps window.opener), Anthony runs
  the bookmark there, it says {t:'asbc-hello'} to the opener, gets {t:'asbc-ready', P} and replies {t:'asbc-stages-done', R}.
  Tested with Playwright (pop-up blocked path + push from the app).

## v11.11.0 Hourly D-Tools calendar from the Company Calendar Feed (Nov 27, 2026)
- D-Tools Settings → Company Profile → Company Calendar Feed (generated Nov 27; iCal link = GitHub secret DTOOLS_ICS; revoke /
  regenerate on that page). Contains project events (UID event-<id> = GetEvents3 id, so 'ev'+id matches the bookmark), meetings
  (meeting-<id>), standalone tasks (task-<id>, ignored like the bookmark). Has: project name, dates/times, "Assigned to", address.
  Lacks: task status, event notes, holidays, project ids -> scripts/feed_import.js carries them from config/dtoolsEvents (last
  bookmark / evening import) by event id / project name; unknown other-PM projects are looked up in the D-Tools API (DTS_API_KEY).
- Feed quirk: timed entries are UTC as if entered in US Eastern -> read back in FEED_TZ=America/New_York (09:00 entered = 14:00Z).
  Guard: if 3+ matching timed entries all shift by the same whole hours vs the last import, the run stops (config/feedStatus.problem).
- scripts/feed_import.js runs hourly in sync-opportunities.yml (6 AM-9 PM PT only, so no overnight tech messages): firebase-admin +
  vm-loads roles.js and dtools-schedule.js and calls asbcImportSchedule (currentUser.isService skips the admin-role check; relay
  notify gets the SA OAuth token). Writes config/feedStatus {at, ok, problem, summary}. --dry / --force for manual runs.
- tests/feed_test.js (runs in the smoke workflow): synthetic feed -> build() -> real importer in Node with the stand-in Firebase.
  Checked against the real feed on Nov 27: the same 10 install events and 3 meetings as the last bookmark import, same times.

## v11.11.1 Update prompt fixed (Nov 27, 2026)
- Bug since v11.0.0: sw.js cache was renamed asbc-calc-v -> asbc-tools-v, but update-check.js still looked for asbc-calc-v, so the
  "Update available" button never appeared; installed copies (e.g. Eugene's iPhone, still on v10.9.7/10.9.8) stayed old.
- update-check.js now matches either name. sw.js carries a comment marker "…asbc-calc-v<version>" so copies older than v11.11.1 also
  see the new version and show the button; release.py bump/rollback keep the marker in step.

## v11.12.0 Link a calculator quote from the job (Nov 27, 2026)
- Job view header (admin): "Link a calculator quote" on a job with no quote items (e.g. a D-Tools calendar placeholder), or
  "Change linked quote" when job.laborQuote is set. Picker (linkQuotePicker in src/jobs/04-list.js): every saved calculator quote with
  items, not a template/deleted, no job report or sign-off of its own; same-client and same-rep quotes first; search by name/client/rep.
- Uses the existing attachQuote(jobId, pick, {open:true}): no report yet -> the quote takes over the job (schedule, D-Tools links) and
  the placeholder is removed; report exists -> items copied in, laborQuote set, quote hidden (mergedInto). Changing: the old quote's
  mergedInto is cleared (back to the Quote Log only). Tested with Playwright.

## v11.13.0 Background auto-update + load-timing trail (Nov 30, 2026)
- sw.js activate: when a new version replaces an older cache, every app page in the BACKGROUND (client.visibilityState hidden)
  is navigated to itself, so installed apps left open for days come back current (Eugene's iPhone was on v10.9.8 / v11.4.1 on
  Nov 30). Pages on screen are never reloaded (they show "Update available"). First install reloads nothing. Unit-tested.
- update-check.js: when it sees a newer version it also calls registration.update(), so the new service worker installs right away.
- diag.js: ASBCDiag.stage() keeps a timing trail; slow/late log entries carry `trail` ("signed in @0.4s → users and catalog
  loaded @1.2s → job list received (12) @9.8s → list @10.3s"). Jobs page marks: signed in, users and catalog loaded, job list
  received (n), job received. Use it to find which step is slow on a given phone.
- Nov 30 log reading: Eugene's slow loads on v11.4.1 were ~11 s at "loading job list" / "opening job"; old v10.9.x ones stuck at
  "loading users and catalog" (fixed since by the quick() server fallback).

## v11.13.1 (Nov 30, 2026)
- Calculator total bar: Save/Print was bg-white with no border (white on white after the v11.9.0 light theme); now an outlined blue button (bg-card border border-accent text-accent hv-tint).

## v11.14.0 D-Tools number on Project Expenses (Dec 1, 2026)
- Finance and operations go by the D-Tools number (e.g. NS-P-381-01783, pipeline project `number`): shown under each project in the
  Project Expenses list and as "D-Tools # ..." in the project heading; searchable; Ramp charges added from that page get
  "<project name> <number>" in front of their Ramp memo (memo matching in ramp.js already reads the trailing 5 digits).

## v11.15.0 Version under the logo (Dec 1, 2026)
- sidebar.js shows "v<version> · Updated <date>" under the ASBC Tools logo (desktop sidebar and the phone menu). APP_VER / APP_DATE in
  sidebar.js are set by release.py bump with everything else.

## v11.16.0 Jobs Save / Next bar (Dec 1, 2026)
- .actbar is now a floating card the width of the other cards (border, radius, shadow; sticky 8px above the bottom). It used to be
  a full-bleed strip with negative margins (-14px sides, -60px bottom) that ran past the card edges and slid over the Expenses card.
- The Expenses card is inserted above the bar; Back is display:none on step 1 (was an empty gap).

## v11.17.0 Jobs polish (Dec 1, 2026)
- Job header meta joins client / D-Tools # / Rep with no stray leading dot.
- Time on Site hours box: .stp input min-width 64px, #logT .stp min-width 180px (was one digit wide on computers).
- Expenses receipt picker is a styled button ("📎 Choose photo or PDF", shows the file name) instead of the browser default.
- Step 4 tab reads "Sign-off" on screens <= 520px (no "sign- / off" wrap).

## v11.18.0 Location check for the day timer (Dec 1, 2026)
- Anthony chose: prompts the tech confirms (no auto start/stop) + show on the report. Web apps only get location while the
  job is open (no background tracking).
- scripts/daily_alerts.py geocode_jobs(): every hourly run (weekends too) sets quotes.schedule.geo {lat,lng,addr,src,at} for
  scheduled jobs with an upcoming date whose address changed; US Census geocoder, Nominatim fallback; max 25 per run.
  importSchedule keeps sc.geo (schedule is merged) and a new address re-geocodes (geo.addr differs).
- Jobs page (src/jobs/06-job-view.js geo*): tech assigned + job today + site mapped -> "You're at <job>. Start your day?" within
  1,000 ft (or the GPS accuracy); while clocked in and > 2,000 ft away -> "You've left… End your day?". Not now / Still working
  hides it for that job, day and prompt (sessionStorage). My Jobs shows "Open job & start day" when at one of today's sites.
- Start/End store DISTANCE only: job.clocks[email].geo and job.geoLog [{date, tech, start:{ft,acc,at}|{off}|{noSite}, end}] (last 60);
  report "Time on site by day" lists "started on site, ended 3.4 mi away" per tech/day. Never coordinates, never a trail.
- Tested with Playwright geolocation (arrive -> prompt -> start 46 ft; move 3.4 mi -> end prompt -> geoLog).

## v11.19.0 Labor SKUs by store & month on Pipeline > Revenue (Dec 2, 2026)
- scripts/labor_revenue.py (hourly sync step): every store's D-Tools projects (any PM, archived included) created in the last
  ~15 months; GetProject only for new/modified ones (max 120 per run). Per project: installHrs/installAmt (INSTALL_SERVICE),
  progHrs/progAmt (SRV-PROG), flatAmt (older Labor (Flat Rate) lines), quantity x unitPrice, skipping optional lines not chosen;
  rep (salesperson), won (opportunityWonDate), completed. Writes pipeline/laborRevenue {json}.
- pipeline.html laborSku(): table under "Projected revenue by store": month rows (last 12) with a sub-row per store
  (store = rep's store in User Roles), hours and $ for install and programming, flat-rate column only when present, total row.
  Toggle Month sold / Month completed (LMODE). Respects the store filter chips.

## v11.20.0 Sales reps: sales vs labor by month (Dec 2, 2026)
- labor_revenue.py also stores each project's contract value (price from GetProjects, refreshed every run).
- pipeline.html repSales(): full-width panel under the Revenue view. Every rep with projects in the last 12 months, 3 lines each:
  Sales (contract value of projects sold/completed that month), Labor SKUs (install + programming + flat-rate labor), Labor %;
  12 month columns + period total; All reps total block; green = top labor seller each month; reps sorted by labor sold.
  Same Month sold / Month completed toggle and store filter as the Labor SKUs table.
- Dec 2: GitHub Pages build #232 for v11.20.0 failed on GitHub's side ("Docker pull failed" for ghcr.io/actions/jekyll-build-pages); that run type can't be re-run, so a new push redeploys.
- v11.20.1: D-Tools labor lines (type "Labor") have unitPrice null; their price is unitLaborPrice (e.g. INSTALL_SERVICE 4 h = 800). labor_revenue.py now uses it; records carry v:2 so every project is re-read once (cap 200 per run).

## v11.21.0 Sidebar menu for people with an old sign-in token (Dec 3, 2026)
- Gabe Clark (Sales Manager, v11.20.1) saw only "Dashboard" and his email under the logo: sidebar.js read config/users with a
  sign-in token from before his email was confirmed (rules need email_verified), the read failed silently, so access = none.
  The pages themselves refresh the token first; the sidebar now does too, retries once more (fresh token, then after 4 s), and
  remembers the last profile per device (localStorage asbcSideMe:<email>) so the menu shows at once.
- v11.21.1: auth_status.py merges several Firebase accounts with the same email (verified if any is; last sign-in = latest of lastLoginAt / lastRefreshAt across them; accounts = count). Gabe showed "Signed up, not verified, last sign-in Nov 17" while using the app.

## v11.22.0 Everyone sees every install on the Calendar (Dec 3, 2026)
- Anthony: all roles see all projects on the Calendar so they can plan around the schedule. Sales managers now load every job
  (same query as admins; rules allow non-installers to read quotes). Installers still load only their own job docs (rules), but
  every other crew's install shows from config/dtoolsEvents, and Crew / who's free lists all techs. Job report links stay
  role-limited (recaps permission).

## v11.23.0 Store Calendar (Dec 4, 2026)
- New page store-calendar.html (page key `storecal`, every role). Pick a store + week; grid of staff × days.
- Staff = users whose `store` matches with access manager/director, plus anyone with a shift there that week (cover).
- Scheduling: admins, or a Sales Director whose User Roles `store` equals the store (rules `storeBoss`). Presets in storeSettings/{store}.
- Collections: `shifts` {store, week (Monday), date, email, start, end, note}; `shiftRequests` {kind off|swap, from, to, status…}.
- Swaps finish when the coworker accepts (batch moves shift emails; rules `swapOk` checks the accepted request via getAfter).
- Day off: director approves (removes the rep's shifts on those dates) or denies with a reason.
- Teams alerts: relay /notify kinds `shift` (by request id) and `shiftWeek` (Notify staff button).

## v11.24.0 Time off for everyone (Dec 4, 2026)
- "Request time off" on the Store Calendar for every role, type Vacation or Sick (`type` on shiftRequests kind 'off'; sick can go back 14 days).
- Approver: the requester's store director(s); requests with no store (installers, office) or from a director go to the admin(s). Rules: directors can't approve their own; storeBoss('') = admin only.
- Teams: request → approver(s), approve/deny → requester (relay notifyShift).

## v11.25.0 Store Director roles (Dec 4, 2026)
- "Sales Director" renamed "Store Director" (access key stays `director`). New `assistant` = Assistant Store Director, same pages/rights as director.
- Checks updated: roles.js (ASBCRoles.isDirector), firestore.rules director(), relay dirs()/shiftWeek, alerts.js, calendar.html, health.js, leaderboard.html, src/calculator/06-auth.js, store-calendar.html.
- Time off: an Assistant's request goes to the Store Director; a Store Director's goes to the admin(s). Nobody approves their own (rules).

## v11.25.1 (Dec 4, 2026)
- "Calendar" renamed "Install Calendar" (sidebar, nav, page title/header, home link, pipeline button) to tell it apart from the Store Calendar.

## v11.26.0 Store Calendar notes (Dec 4, 2026)
- Store day notes: directors/assistants tap a date header; saved in storeSettings/{store}.notes {date: text} (mergeFields so removals stick; keeps 60 days). Shown under the date for everyone.
- Time-off notes show on the Vacation/Sick marker; pending swaps show "Swap pending with X" + note on the shift.

## v11.27.0 Bigger notes (Dec 4, 2026)
- Note boxes are textareas: day notes 1000 chars, shift/swap/time-off notes and deny reasons 500. Grid shows 2 lines; tapping a note (day header, shift, Vacation/Sick marker) opens the full text for everyone (viewDialog). Directors still get the edit dialog.

## v11.28.0 Add to Outlook (Dec 4, 2026)
- outlook-feed.js (Store + Install Calendar "Add to Outlook"): private token in icsTokens/{email}; link = relay /ics/{token}.ics (Outlook web subscribe link, webcal:// link, copy box, "Make a new link").
- scripts/ics_feeds.py (hourly workflow step) writes icsFeeds/{token}: own shifts, approved time off (all-day), installs as tech or sold rep (salesManagerName == name); from 30 days back; only writes on change; deletes replaced tokens.
- Rules: icsTokens owner/admin; icsFeeds get-by-token public, no list/write. Relay icsGet reads it with the web API key.

## v11.28.1 (Dec 4, 2026)
- Store Calendar grid: table-layout fixed (name column 160px, equal day columns), day cells 96px tall, notes show up to 4 lines before "…" (tap for full text).

## v11.29.0 Copy / paste shifts (Dec 4, 2026)
- Shift dialog "Copy shift" (directors/assistants/admins) puts {start,end,note} in CLIP; a green "Pasting" bar shows and tapping any day cell adds that shift (tap again = undo, same times). Done or Esc ends. Works across weeks and people; writes immediately.

## v11.30.0 Leaderboard removed (Dec 4, 2026)
- Page key `leaderboard` removed from roles/sidebar/nav/home; calculator header ticker and link removed; home cards link to the Quote Log; leaderboard.html is a redirect to Home.
- Kept: stats/<month> tally on quote save (home "Quotes this month" cards, weekly report) and leaderboard-core.js (used by index/jobs).

## v11.31.0 Install Calendar weather (Dec 4, 2026)
- calendar.html loadWx(): Open-Meteo (no key) daily code / high F / rain % for installs in the next 16 days, one multi-location request per load, sessionStorage 1 h. Position = schedule.geo, else team area (SF/LA). Company events skipped.
- Badge on month chips and agenda (red at 50%+ rain); "Weather" row in the job/event card.

## v11.32.0 Usage panel (Dec 4, 2026)
- sidebar.js logUse(): one merge write per person/page/day (localStorage gate) to usage/{email} {days:{date:{page:n}}, last, lastPage, ua}. Rules: own doc only, keys limited; admin read.
- users.html "Who's using ASBC Tools": last active, days used 7/30, top pages, last sign-in (authStatus), not-yet list.

## v11.33.0 Bug fixes from App problems (Dec 4, 2026)
- Jobs slow on iPhones (cache stall: 5 s per step): quick() 2 s head start, then devices that stalled read via REST for 3 days (localStorage asbcSdkSlow).
- Roles without Job Recaps (reps, directors) opening jobs.html?quote= (Teams/Outlook links) now go to calendar.html?job= which opens the job card; was "isn't part of your role" and a false "slow" log.
- diag: no "late" log after 5 min (page left in background).

## v11.34.0 Techs add themselves to a job (Dec 4, 2026)
- Jobs (installer view) "Add me to a job I'm working on": lists config/dtoolsEvents jobs (last 30 / next 14 days) the tech is not on; adds his email to schedule.techs + schedule.selfAdded (arrayUnion). Rules joinSelf(): installer may only add himself. The D-Tools import keeps hand-added techs. Admin list shows "(added self)".

## v11.35.0 Load speed (Dec 5, 2026)
- Jobs, Install Calendar, sign-off: Firestore persistence single-tab (was synchronizeTabs). Multi-tab mode routed new tabs through the primary tab; a frozen background tab stalled loads ~20 s (Jobs "users loaded @0.7s, job list @23.8s").
- Jobs: admin settings read via quick() (2 s then REST) instead of a bare SDK get.

## Dec 5, 2026: CLAUDE.md split
- CLAUDE.md is now a short current guide; this file keeps the full history. Add each new version here.

## v11.36.0 Needs action inbox (Dec 6, 2026)
- inbox.js: owner-only "Needs action" panel at the top of Home (Firestore inbox/{id}, rules isOwner()). Items from texts, calls, email, Teams, meetings, D-Tools; request/review highlighted; Done hides (kept 30 days so never re-added).
- Scheduled tasks add items with `await asbcInboxAdd([{id,title,source,kind,from,project,detail,url,due,at}])` on home.html?dash=1 in the built-in browser. Replaces Microsoft To Do.

## v11.37.0 Pipeline page removed (Dec 6, 2026)
- Anthony views projects in D-Tools now. Page key `pipeline` removed (roles, sidebar, nav, home, calculator header link, User Roles matrix); pipeline.html redirects to Home; "Active projects" $ card removed from the admin Home; labor_revenue.py step removed from the hourly workflow.
- Kept: sync_pipeline.py and pipeline/data (Install Calendar D-Tools links + client phone, Jobs quoted hours/parts/files, prep reminders, Project Expenses, health checks). The Needs action inbox on Home is the place for texts/emails/Teams/requests.

## v11.38.0 Room Render Prompt (Dec 7, 2026)
- tool-render.html (Design Center tool, seed v3): project form, amps, speakers (AV Proposal Builder shape), top-down SVG plan, imagePrompt() + Copy (clipboard in the click handler, else the prompt box is selected), concept-render upload shown in a proposal header via an object URL (never stored or uploaded), layout JSON download/load. Dark theme on this page only. Layout kept in sessionStorage.
- Wiring plan (same release): per-speaker connection, cable, estimated run and power from B&O rules (Theatre 8 PL / 8 WPL / 4 DPL, Core 2/2, Beolab 28/8 no PL daisy-chain, BeoAmp 2 two channels, gain mid, volume 5 with Theatre + Celestial), amp channel checks, cable list, labor from live config/catalog tiles (run tile by job type), Knowledge Center manual links. New project fields: ceil, eqX, eqY, job.
- Finish suggestions per product (Beolab 28/8/18/19/50/90, Beosound Theatre/Stage/Premiere) from the D-Tools Products export (names and finishes only, no prices); color field list follows the product; warns on a finish not listed for that product.

## v11.39.0 Mounting options (Dec 7, 2026)
- Room Render Prompt: per-speaker Mount (Beolab 28 floor/wall; Beolab 8 table/floor/wall/ceiling; Beolab 18 floor/wall; Beolab 17 table/floor/wall; 19/50/90 floor; in-ceiling fixed) and Display mount (stand, wall, Beovision Harmony floor/wall, motorized). Prompt describes both (also fixes "In-ceiling in-ceiling" and active speakers on amp wire called in-ceiling); Theatre sentence added when the processor is a Theatre. Labor adds the tiles' mount add-ons from the live catalog, Harmony tile, Theatre wall/motorized add-on, or TV wall mount by size / TV furniture setup.
- (same release) Speaker positions by surround role (Front L/C/R, wides, side and rear surrounds, front/top-middle/rear heights, subwoofers, or Custom feet); x/y worked out from the room size and main seat; 5.1 / 5.1.2 / 7.1 / 7.1.4 starter layouts (heights default to in-ceiling on the amps, two per amp, L/R channels; sub = Beolab 19); prompt names the role; plan shows role codes.

## v11.40.0 Room Render Prompt retired (Dec 7, 2026)
- Anthony: AI images were not usable without uploading product photos, so the tool was dropped. tool-render.html redirects to the Design Center; the s-render tile is filtered out of config/designCenter links (removed for good on the next admin save); sidebar/sw/smoke entries removed. The v11.38–v11.39 notes above describe what it did (wiring rules, finishes) if it is ever revived; git history has the code.

## v11.41.0 Directors enter time off for staff (Dec 8, 2026)
- Store Calendar "Request time off": a Store Director / Assistant / admin can pick a staff member ("For"); saved as approved (types vacation, sick, holiday), their shifts on those days removed, Teams message "X added … time off for you". Rules: storeBoss may create approved off requests for their store.
- Data: SF schedule Nov 29 2026 – Jan 2 2027 entered from BO_SF_Schedule_Final_Jan2.pdf (86 shifts, SF presets, store-closed/hours day notes); time off (REQ/HOL) added after this release.
- (same release) Relay POST /booking for the B&O SF showroom booking page (ASBCINC/B-OSF): origin + honeypot + 4 s + per-IP (5/day) and global (100/day) limits in PHOTOS KV; Teams card to j.model@asbc.us; Outlook email via optional BOOKING_HOOK (Power Automate HTTP trigger -> Send an email V2: to, subject, html, replyTo).

### v11.41.1 (Dec 8, 2026)
- Relay `/booking`: accept a Referer trimmed to `https://asbcinc.github.io/` (browsers drop the path on cross-site requests), which made every B-OSF booking fail with 403. The Origin check still limits callers to asbcinc.github.io.

### v11.42.0 (Dec 8, 2026)
- Install Calendar: **Request Team Scheduling** button. Form: team (SF/LA), type (Install, Repair, Store Help, Product Move, Event Help), date, time (+ optional end), details. Saves `teamRequests/{id}` {team,type,date,start,end,details,by,byName,status:hold,at}; the date turns yellow with "(hold request)" and the request shows in the day list. The requester, an admin, or the team scheduler (Ivan LA / Eugene SF, matched by first name) marks it "Scheduled, clear hold" or "Cancel request". `calendar.html?date=YYYY-MM-DD` opens that day.
- Relay `/notify` kind `teamReq`: Teams card to the admin(s) + the team scheduler, built from the Firestore doc read with the caller token; author only, once per request (KV `tr:<id>`).
- firestore.rules: `teamRequests` (read: approved; create: own, status hold, valid team/type/date, details <= 1000; update: hold -> scheduled/cancelled only).

### v11.43.0 (Dec 8, 2026)
- Team requests on the dashboards of the people involved (alerts.js, so also the strip on My Jobs and the Calculator): requester, team scheduler (Ivan LA / Eugene SF) and admins see open holds ("to schedule"); the requester also sees ones scheduled in the last 7 days.
- Auto-clear: scripts/daily_alerts.py `holds()` runs every hourly sync (weekends too, right after the D-Tools feed import). A NEW D-Tools event on the request date with that team assigned (not in the request `baseline` captured at creation) marks it scheduled (closedBy D-Tools, event, eventId). Requests made before v11.43.0 get a baseline on the first run.
- Relay `/notify` kind `teamReqDone`: Teams to requester + admin(s) + team scheduler (minus whoever did it), once per request (KV `trd:<id>`); sent by the hourly check (service account, closedBy D-Tools) or by the person who taps Scheduled / Cancel on the calendar.

### v11.43.1 (Dec 8, 2026)
- Store Calendar: time off could not be removed once approved (no button; only pending requests had Cancel). Tapping a time-off block now shows **Remove time off** for the person, the store's Store Director / Assistant, or an admin (sets status cancelled; rules already allowed it). "Your requests" shows Remove on approved time off. Shifts deleted at approval are not restored.

### v11.44.0 (Dec 9, 2026)
- Store Calendar: **move my shift to another day (no trade)**. Tapping your own upcoming shift -> "Move to another day instead" (or straight there if nobody else is on the team): new day + start/end (presets) + reason. Saves `shiftRequests` {kind:move, shiftA, date, timeA, dateB, startB, endB, timeB, status:pending}; the shift shows "Move to <day> requested". The store director/assistant (a director's own -> admin) sees it under "Requests to approve"; Approve moves the shift (date, week, start, end) in one batch with the request, after checking the shift still belongs to the requester and warning if they already work that day. Deny asks for a reason. No rules change (existing create/update rules cover it).
- Relay notifyShift: kind move -> Teams to the director(s) when requested, to the requester when approved/denied.

### v11.45.0 (Dec 10, 2026)
- Store Calendar time-off types: Vacation, Sick, Personal, Day off, Bereavement, Jury duty (anyone), plus Holiday (store director/admin entering for staff). Sick and Bereavement can be logged up to 2 weeks back. Each type has its own color on the calendar. firestore.rules type lists, relay Teams wording and the Outlook feed labels updated to match.

### v11.46.0 (Dec 10, 2026)
- Store Calendar: directors/assistants (and admins) mark anyone at their store off **without a request**: tapping an empty day or a shift for another person now shows "Or mark <name> off this day" with every time-off type; it saves approved time off (enteredBy), removes that day's shift and Teams-messages the person. The Time off dialog (title "Time off" for directors) still does date ranges via "For"; its button reads "Save time off" when someone else is picked. Shared helper markOff().

### v11.47.0 (Dec 11, 2026)
- Client appointment email. Install Calendar job card -> "Client email" row (admins, management, store directors/assistants, the job's sales rep): shows last send (clientEmails log) and flags "schedule changed since then"; "Email client appointment" opens a preview (To editable, type confirm/update, optional note, rendered preview) -> Send to client.
- Relay POST /clientEmail {quote, kind, to?, note?, preview?}: builds the email from Firestore with the caller token (dates + windows, address, installer first names, product-based prep checklist, rep contact); CC sales rep + admin + assigned installers; Reply-To the rep; sends via env.CLIENT_MAIL_HOOK (Power Automate HTTP trigger -> Send an email from a shared mailbox V2: to, cc, subject, html, replyTo). 40 sends/person/day.
- sync_pipeline client_contact v2 adds the client email from D-Tools contacts (refreshes each job once, 15 per run).
- firestore.rules: clientEmails (read/create by approved non-installers, by == self).
- (same release) The client sees a 1-hour ARRIVAL window from the scheduled start ("Arrival between 9:00 AM and 10:00 AM"), never the end time; the subject says "9:00 AM–10:00 AM arrival". The "schedule changed" check uses start times only.

### v11.47.1 (Dec 11, 2026)
- Client appointment email checklist ("Before we arrive, please have the following ready"): always lists Wi-Fi name/password for the technicians, streaming app/service logins if we set up streaming devices, pets secured away from the install area, install area cleared (outlets and equipment location reachable), plus the existing decision-maker/access/clear-path lines and product-based items.

### v11.47.2 (Dec 14, 2026)
- Install Calendar: an upcoming D-Tools event was shown faded (as done) when its PROJECT stage was Installed/Completed (e.g. a return visit on a project already marked Installed). Now an event fades only when its own status is Complete, or the project is Installed/Completed and the day has passed.
- v11.47.3: client appointment email also on D-Tools calendar events with no calculator job (e.g. return visits, other PMs' installs): Install Calendar event card -> Client email row. Relay /clientEmail {event: id} builds it from config/dtoolsEvents (all upcoming visits of that project, start times, address, crew by first name) plus pipeline/data for the rep, client contact (email) and products. Log key "ev:<project>". sync_pipeline refetches each project once for the client email (clientContact v2).

### v11.48.0 (Dec 14, 2026)
- Request Team Scheduling: several days (First day / Last day, "Weekdays only" on by default; up to 31 days) and optional specific technicians (checkboxes for the chosen team; none = anyone on the team). teamRequests gains dates[] and techs[] (date = first day, kept for older code). Every requested day turns yellow, labels show the technicians, dashboards/alerts show the range. Teams cards list the days and technicians. Auto-clear needs a NEW D-Tools event on every requested day (and, when technicians were picked, with one of them assigned). firestore.rules allow dates (<=31) and techs (<=4).

### v11.49.0 (Dec 14, 2026)
- Store Calendar weeks run Sunday-Saturday (WEEK = the Sunday; ?week= any date opens its Sun-Sat week). Stored shifts keep their Monday-based week key, so nothing is migrated: a view reads both stored weeks it overlaps (week in [monday(Sun), Mon]) and filters to the 7 days. Copy last week, publish and This week follow the new weeks.

### v11.50.0 (Dec 14, 2026) Reliability, speed, Approve in Teams, instant D-Tools updates
- Sync reliability: fs.py retries Firestore 429/5xx three times (10/30/60 s) and notes a final 429 in $SYNC_PROBLEMS; the hourly workflow's last step (always) adds one "Needs action" item a day (sync-fail-<date>) naming failed steps / limit errors (they used to be silent). New scripts/inbox_lib.js (the cloud jobs' inbox writer was missing, so sync_fail.mjs and the other jobs' failure paths could not run).
- .gitattributes `* text=auto eol=lf`: CRLF-only differences no longer show as changed files in GitHub Desktop.
- Weekly health check (scripts/health_check.py, Monday 7–noon PT, once): Teams card to the admin, "all green" or what needs attention: last D-Tools sync, calendar feed problem, failed sync days this week, relay settings (GET /health: true/false per setting, never values), last D-Tools webhook, backup age, app errors this week, stale team-request holds. Admin alert card accepts lines[] and good:true.
- Speed: Install Calendar loads jobs, D-Tools calendar, pipeline links and holds in parallel; dashboard loads stats alongside jobs; daily_alerts reads the quotes once per run instead of three times.
- Approve in Teams: with env.APPROVAL_HOOK (Power Automate "Post adaptive card and wait for a response" -> POST /decide), time off and shift-move requests reach directors as cards with Approve/Deny + note, and team requests reach Anthony/Ivan/Eugene with Mark scheduled/Decline. Cards carry an HMAC-signed ref (kind, id, recipient, 30-day expiry) so only that person can answer; /decide (once per request) starts apply-decision.yml -> scripts/apply_decision.py (service account) which re-checks permission and status, writes the decision like the app (decidedIn/closedIn: teams; approved time off removes clashing shifts; approved move moves the shift) and sends the usual Teams messages (notifyShift/notifyTeamReqDone accept the service account). Without APPROVAL_HOOK the plain cards are sent as before.
- Instant D-Tools updates: /hook/<HOOK_SECRET> now starts a light "calendar" run (workflow input mode=calendar: feed import + team-request holds) at most once per 2 minutes; the hourly cron still runs the full sync.
- Power Automate flow "ASBC Teams approvals" (built Dec 14): HTTP trigger {to, card} -> Teams "Post adaptive card and wait for a response" (Flow bot, chat, recipient = to) -> HTTP POST https://yellow-cloud-830a.a-ward-612.workers.dev/decide with body = the whole Teams response; /decide reads data.{ref,decision,reason} and responder.email. Its trigger URL goes in the Cloudflare secret APPROVAL_HOOK.

### v11.50.1 (Dec 14, 2026)
- Retired the B-OSF showroom booking page: relay POST /booking, its rate limits and BOOKING_HOOK removed; health check no longer looks for BOOKING_HOOK. (The ASBCINC/B-OSF repo and its GitHub Pages site are switched off on GitHub by Anthony.)

### v11.51.0 (Dec 14, 2026)
- Time off and shift-move approvals stay in the store: a request goes to that store's Store Director and Assistant Store Director(s) (never the requester); a Store Director's own request goes to the assistant(s) and an assistant's to the director. Admins only get it when the store has no director/assistant or the person has no store. firestore.rules, the Store Calendar approval list, relay notifyShift and apply_decision.py updated to match. (Includes v11.50.1.)

### v11.52.0 (Dec 14, 2026) Client contacts on webhook, Ramp tagging + job spend, Outlook invites, SharePoint recaps, thank-you survey
- D-Tools webhook quick run also refreshes client contacts (name/phone/email) for jobs in the next 3 weeks (scripts/refresh_contacts.py, max 15).
- Ramp one-tap tagging: relay hourly cron reads new memo-less charges (KV ramp:since / rampseen:<id>) -> ramp-tag.yml -> scripts/ramp_tag.py finds the cardholder's jobs around that day (assigned jobs and D-Tools visits +/-1 day; a rep's own jobs +/-7) -> relay {kind:'rampTag'} posts a Teams card with up to 4 job buttons + "Use what I typed" + "Not for a job" -> /decide writes "Project: <name>" to the Ramp memo.
- Job card "Expenses (Ramp)" (admins/management/directors): relay /ramp {action:'jobSpend'} = charges in the job window (-60/+14 days) whose memo names the project: total, count, missing receipts, last 5.
- Outlook invites: scripts/install_invites.py (hourly) sends each install day in the next 30 days as a meeting invite from Anthony's Outlook to the assigned installers (calculator jobs + D-Tools visits), cancels and re-sends on changes, cancels removed days (state config/installInvites; 25 changes/run). Through relay {kind:'invite'} -> INVITE_HOOK / INVITE_DELETE_HOOK (Power Automate).
- SharePoint: when a job report is submitted the relay also saves "<date> job report.html" and the photos to "Job Recaps/<project>" through SP_HOOK (Power Automate -> SharePoint Create file on the ASBC Projects site).
- Thank-you + survey: client email kind 'thanks' (button on completed jobs) with config/settings.surveyUrl and optional reviewUrls {store: url}/reviewUrl; CC the rep. Not counted as an appointment email for the "schedule changed" check.

## v11.53.0 (Dec 14, 2026)
- Removed the client thank-you + satisfaction survey email (button, dialog option and relay kind). Anthony decided not to use a survey.

## v11.54.0 (Dec 15, 2026)
- New Design Center tool: Room Placement Studio (tool-room.html). Place B&O speakers and TVs on a front elevation or floor plan to scale, change finishes, load product PNGs or a client wall photo, export a 1920x1080 PNG. Runs in the browser; nothing saved. Added to the Design Center tool list (seed v4), the offline cache and the sidebar.

## v11.55.0 (Dec 15, 2026)
- Room Placement Studio: Celestial round grilles are ceiling mounted. Front view shows them flush in the ceiling with a wide downward wash to ear level; floor plan shows an even coverage circle (about 11 ft across: 9 ft ceiling, 3.5 ft ear height, 90 degree spread) instead of a directional beam. No toe-in for ceiling speakers; export matches.

## v11.56.0 (Dec 17, 2026)
- Hourly sync: the "Report problems" step failed every clean run since Dec 15 (a bare [ -f ] && ... returned 1 under bash -e when there was no problems file). Syncs themselves were succeeding.
- Evening D-Tools pull: the account picker shows "ASBC Inc" (live) and "ASBC Inc." (trial expired); the script clicked the last match and landed on /subscription/expired, so no token. Now matches the live name exactly and backs out if it lands on the expired trial.

## v11.57.0 (Dec 17, 2026)
- Evening D-Tools pull: restored scripts/calendar_import.js from the cloud-takeover branch (commit 3cf573f); it never reached main, so the import step failed with "Cannot find module" once the D-Tools read started working in v11.56.0.

## v11.58.0 (Dec 17, 2026)
- Room Placement Studio: "Export PDF" replaces "Export PNG". Landscape letter PDF with the room picture (front view or floor plan), view/wall size/date header and a product schedule (qty, product, finish, mount, size), plus the ceiling-coverage assumption when Celestials are placed. jsPDF loads only when tapped.

## v11.59.0 (Dec 17, 2026)
- Room Placement Studio opens on the top-down floor plan (Front Elevation is one tap away).

## v11.60.0 (Dec 17, 2026)
- Room Placement Studio: added Beolab 8 in two versions: Floor Stand (30 x 114 x 30 cm, Beolab Floor tab) and Table / Wall (16.5 x 29 x 18.9 cm, Home & Sub tab). Finishes: natural aluminium, gold tone, black anthracite with oak, smoked oak, grey or anthracite fabric fronts.

## v11.61.0 (Dec 17, 2026)
- Jobs page: Install Calendar events with no job attached (service calls and other D-Tools calendar events, not meetings or holidays) now show under "Calendar events, no job yet" for the last 30 days and next 7. Installers see the ones they are on. "Start recap" creates the job once (doc ev-<event id>, fromEvent) and opens the normal job report. These jobs are not flagged as "unscheduled visit, add it to D-Tools".

## v11.62.0 (Dec 17, 2026)
- Jobs page: "Not needed" on each calendar event in "Calendar events, no job yet" removes it from everyone's list (hidden marker job ev-<event id>, jobDeleted). Deleting a recap that was started from an event now hides it and keeps the marker instead of deleting it, so the event does not come back to the list.

## v11.63.0 (Dec 17, 2026)
- Jobs page shows pending jobs only. Completed reports (submitted / closed, last 30 days) moved to their own page (jobs.html?done=1, "Completed jobs (N)" button; installers get a "Completed reports" button). It groups Awaiting approval and Approved & closed; open one to review, approve or edit. Archive (30+ days) unchanged. Installers keep a job submitted today on the main page to log the day; Needs attention still checks completed jobs.

## v11.64.0 (Dec 17, 2026)
- Jobs page: "Won: needs scheduling" replaced by "Needs scheduling, team requests": the open Request Team Scheduling holds from the Install Calendar (type, team or techs, dates, time, who asked, details), with Calendar, "Scheduled, clear hold" and "Cancel request" (same people and Teams notice as on the calendar). Won quotes are still reachable from the Quote Log.

## v11.65.0 (Dec 18, 2026)
- Send job to D-Tools (option 2). Install Calendar has a "Send job to D-Tools" button (admin, management, store director, assistant): pick a won project, a template (Install day, Rough-in, Trim, Programming, Service call, or custom task name and task group), installers, day(s), time, notes, "attach all project files" and "add approved parts". Admin entries are queued; others wait for Anthony to Approve in the same dialog (queue with Approve, Decline, Retry, Remove).
- The ASBC sync bookmark (v3, drag the new one) writes queued jobs in the D-Tools tab: finds the project by number, creates the task in the matching task group (first group if none matches), assigns users matched by name, links all project files, links approved parts not already on another task, and adds the D-Tools calendar event (category Project Task). Results (or the failing step) are written back to the queue. Max 5 jobs per run. New file dtools-tasks.js; Firestore dtoolsTasks; D-Tools calls documented in docs/dtools-write-api.md.

## v11.66.0 (Dec 18, 2026)
- Send job to D-Tools is now automatic: new GitHub workflow "Send jobs to D-Tools (hourly)" (dtools-jobs.yml, :23 past each hour). It checks the dtoolsTasks queue (stops in seconds when empty) and, when approved jobs are waiting, signs in to D-Tools headlessly like the evening pull and runs the same tasks() code as the ASBC sync bookmark (read out of calendar.html). Status SENDING while it works; results back in the queue; a failure adds a Needs-action item; jobs stuck in SENDING for 90+ min are marked failed (check D-Tools before Retry). The bookmark still works for right-now pushes. New file scripts/dtools_jobs.mjs.

## v11.67.0 (Dec 18, 2026)
- Send job to D-Tools: installer leads (access "lead": Ivan, Eugene) can use it, and their jobs go straight into the queue (no approval), so the hourly push writes them into D-Tools within about an hour. Store leadership / management requests still wait for Anthony. Firestore rules: dtLead() may read the queue and create approved entries.

## v11.68.0 (Dec 18, 2026)
- Install Calendar shows Send-job-to-D-Tools entries right away (blue "⏳" on the day; agenda row with status: waiting for approval / going to D-Tools / sending / failed / in D-Tools, syncing) until the D-Tools calendar sync brings the real event in (or 6 h after it was written).
- Follow-ups on completed projects: "What are you scheduling?" = Follow-up. Any project (completed ones are archived in D-Tools; suggestions from recent D-Tools calendar projects and finished job reports, or type the number/name). Writes a D-Tools calendar event (Scheduled Event) on the project with the follow-up notes and the people; if D-Tools refuses a plain event, it makes a "Follow-up" task in the first task group plus the event. No files or parts. Bookmark tasks() also searches archived projects and matches loosely by number or name (unique match only).

## v11.69.0 (Dec 18, 2026): D-Tools hand work automated, install weather alerts
- Hourly push (scripts/dtools_jobs.mjs, .github/workflows/dtools-jobs.yml) now also:
  - sets the installer task status from new job reports (last 14 days): Complete -> Completed, otherwise New -> In Progress. Finds the task from the D-Tools calendar events on the report dates (techs assigned), then due/scheduled dates, then the only open task with a tech on it; never guesses between several. Saves taskIds on quote.dtoolsTasks. 3 failed tries -> one Needs-action item.
  - attaches the job recap PDF to that task once it's parked in the relay (/recap), then marks job.dtoolsUploaded and deletes the parked copy.
  - once a day (the 5 PM Pacific run) makes the stage changes queued by job reports (same stages() code as the bookmark) and adds one "D-Tools stages updated" Needs-action note listing them.
- Jobs page: jobPdf(btn, asData) can return a data URI; window.asbcRecapStashAll() builds every unuploaded Complete recap and parks it in the relay (run nightly by the 24/7 PC scheduled task "ASBC recap PDFs to D-Tools").
- Relay: /recap (put = admin app session; get/del = service account; KV, 14 days); notify kind 'weather' (crew + admin).
- daily_alerts.py weather(): 5-9 PM Pacific every day, installs tomorrow with a site position: 50%+ rain, 35+ mph gusts or 100°F+ -> one Teams alert per job (quote.wxSent).
- New Claude scheduled task on the 24/7 PC: "ASBC 24/7 PC daily self-check" (10:17 PM): scheduled task runs, GitHub Actions, browser sign-ins, Drive sync -> one Needs-action item only when something's wrong.

## v11.69.1 (Dec 18, 2026)
- Hourly D-Tools push: the push step now installs firebase-admin together with playwright (a second `npm install --no-save` removed firebase-admin, so the first two runs failed before touching anything).

## v11.69.2 (Dec 18, 2026)
- Hourly push task status: crews are often assigned only on the D-Tools calendar event (task has no people), and LA installs are often Service Call events. Now matches events of types 1-3 and accepts their tasks even when the task itself has nobody on it. First live run: 6 of 10 set; the 4 LA jobs (Ivan/Mina) failed for this reason and retry automatically.

## v11.70.0 (Dec 18, 2026): offline-first and faster loads for the field
- Service worker: app files and the Firebase library are served from the phone's saved copy at once and refreshed in the background (new versions still arrive via the version bump, now fetched straight from GitHub with cache: 'reload'); pages are network-first with a 3.5 s fallback to the saved copy (any ?query); job photos from the relay are kept in their own 'asbc-photos' cache so a job's photos open with no signal.
- Firebase 10.5.0 -> 10.14.1 on every page (fixes the IndexedDB "Attempt to get records from database without an in-progress transaction" crash and the iPhone offline-cache stalls the REST fallback was working around; tested: persistence + reads with existing data).
- Jobs save(): on a weak signal (online but nothing gets through) the tech is told after 6 s that it's saved on the phone and will sync, instead of waiting.
- nav.js: offline / back-online banner on every page except Jobs (which has its own).
- Baseline before this release (clientLogs, last 14 days): Jobs page slow twice (12-24 s), 4 IndexedDB transaction errors, one 4G load that couldn't fetch its own files. Re-measure after two weeks.

## v11.71.0 (Dec 18, 2026): parts list, D-Tools notes both ways, phone alerts
- Jobs page, new Field card (src/jobs/06a-field.js) on scheduled/submitted/closed jobs (not reps): the D-Tools parts list grouped by room with install/order status and ETA; techs (assigned), leads and admins tap On site / Installed and add serial numbers (phone barcode reader where the browser has one — Android Chrome — else typed). D-Tools notes listed; "Add note to D-Tools". Saved on the phone first (offline OK) as quote.partMarks / quote.notesOut.
- Hourly push FIELDSYNC (scripts/dtools_jobs.mjs): for scheduled jobs from 2 days ago to 14 days ahead plus any job with unsent field changes (max 30): refreshes quote.dtParts and quote.dtNotes; sends install statuses (UpdateProjectItemFields installStatusId) and one "Serial numbers" project note per run and job, and each tech note (CreateProjectNote, signed "From ASBC Tools: <name>"). D-Tools items have no serial field, so serials live in the note (and on the job). Failures with waiting changes -> Needs-action item; they retry hourly.
- Phone alerts: push.js shows a "Turn on phone alerts" bar (Jobs, Calendar, Home) once VAPID is set; tokens in pushTokens/{email} (rules: own doc only). The relay sends every Teams message as a phone alert too (postTeams -> pushFromCard, FCM HTTP v1 with the FCM_SA secret; dead tokens removed). sw.js shows the notification and opens the linked page on tap. iPhone: installed app only (iOS 16.4+).
- Setup still needed: VAPID public key in push.js; Cloudflare secret FCM_SA = the service-account JSON. Until both are in, alerts stay off and nothing else changes.

## v11.71.1 (Dec 18, 2026)
- push.js: VAPID public key added (Firebase Cloud Messaging web push certificate), so the "Turn on phone alerts" bar appears. Alerts are sent once the Cloudflare secret FCM_SA is in.

## v11.71.2 (Dec 18, 2026)
- Phone alerts bar: shows the full error (code + message) and stays up with Try again instead of disappearing; a failed attempt no longer hides the bar for good ("Not now" hides it for a week). New storage key so everyone who hit an error sees it again.

## v11.71.3 (Dec 18, 2026)
- Phone alerts: messaging runs on a separate named Firebase app with the full web config (appId 1:1060301879727:web:3eb390503974dc60ea175a, sender 1060301879727); fixes installations/missing-app-config-values. The pages' own Firebase setup is unchanged.

## v11.72.0 (Dec 18, 2026): staging reminder to sales reps, 2 business days out
- daily_alerts.py prep(): sends 2 BUSINESS days before an install's first day (weekends skipped: Mon install -> Thu, Tue -> Fri, Sat/Sun -> Thu); a job missed on its day still goes out until the install starts; once per first date (prepSent). Unstaged products now come from the job's own D-Tools parts list (quote.dtParts, refreshed hourly; anything not STAGED / Delivered to Site / Installed), with room names; falls back to the pipeline list.
- Relay prep card: headline "Mark products Staged in D-Tools — install <day>: <job>" (or "Install <day>: please confirm the site is ready" when everything is staged); goes to the rep in Teams and, if they turned alerts on, their phone.

## v11.72.1 (Dec 21, 2026): recap PDFs actually reach D-Tools
- The 14 recap PDFs parked Dec 20 never uploaded: the relay turned each PDF into base64 text on the way out, which runs out of Worker CPU time on PDFs with photos, and the push skipped them without a word. Now the PDF travels as raw bytes both ways (/recap put with Content-Type application/pdf; get returns the bytes), the push logs each recap it fetches (or why not), and a PDF that expired from the relay is cleared so the 24/7 PC builds it again.

## v11.73.0 (Dec 21, 2026): off days and blocked days on the Install Calendar
- New "Off / blocked days" button (admins and install teams only; rules: techDays create/update/delete = admin or role tech) turns on tap-to-mark: a bar to pick Off day or Blocked and Everyone / individual installers, then tap days on the calendar (tap again to undo; one entry per day and type, people added/removed). "Add a range…" opens a form for longer stretches with a note. Off day = installer not working; Blocked = working but not to be scheduled.
- Calendar: purple "Off: All" / "Off: Ivan, Mina" and red "⛔ Blocked: Joseph" lines in the day box (striped day when everyone is off), agenda rows with Remove; team filter respected.
- Enforced: Send job to D-Tools refuses off/blocked people on those days; Request Team Scheduling refuses named techs who are off/blocked, or a whole team when everyone on it is; a red banner lists anything already on the D-Tools calendar (or a calculator job) for someone who is off/blocked that day.

## v11.74.0 (Dec 21, 2026): off / blocked days copy to D-Tools time off
- Hourly push DAYSYNC: each techDays entry (today-1 and later) becomes D-Tools time off per installer: Off = PTO (Absence), Blocked = Other Work (Contention), all day, note "ASBC Tools: …". People added on the calendar get one; people taken off, or the whole entry removed, are cancelled in D-Tools. Ids in techDays.dt; errors in dtErr (+ one Needs-action item).
- Calendar: removing an entry that is already in D-Tools marks it removed (hidden) until the push cancels it, then the entry is deleted. Agenda rows say "in D-Tools time off" / "copies within the hour" / the D-Tools error.
- Weekends and major holidays (New Year's Day, MLK, Presidents', Memorial, Juneteenth, July 4, Labor, Veterans, Thanksgiving + day after, Christmas Eve/Day, New Year's Eve, plus D-Tools company holidays) are off for every installer by default: striped on the calendar, not stored and not copied to D-Tools. Send job to D-Tools and team requests ask "Schedule anyway?" on those days; the red banner lists D-Tools work on them in the next two weeks.
- "✓ Working" (third choice in tap-to-mark and the range form; type 'work'): turns a weekend or holiday back into a work day for Everyone or chosen installers, so it isn't striped (when everyone) and scheduling doesn't ask. Stays in ASBC Tools (not copied to D-Tools). Any mark is undone by tapping the day again with the same choice or with Remove in the day list.
- sync-opportunities.yml catch-up: a failed Nightly backup is retried at most once every 20 h (it was restarted on every sync run, ~5 failure emails a day while BACKUP_TOKEN is bad).

## v11.75.0 (Dec 21, 2026): black & gold theme, demo only
- scripts/build_theme_vars.py (run once): 635 fixed light colors in pages, CSS and UI scripts became var(--tc-*, <same color>), so the light look is unchanged. Print blocks, signoff.html and the built files were left alone.
- tools.css: html[data-theme="dark"] block (black #0A0A0B, cards #141519, gold #C7A66A, white text, brightened status colors, black text on gold buttons, black sidebar with a gold active item; prints stay white). Also sets the pages' own --gold/--bg/--card/--line/--muted.
- diag.js sets the theme before the page draws: ?theme=dark or ?theme=light chooses it and remembers it on that device. sidebar.js shows a "☾ Black & gold / ☀ Light mode" switch only on devices that used ?theme= once (window.ASBC_THEME_SWITCH turns it on for everyone in v12). Nobody else sees any change.

## v11.75.1 (Dec 21, 2026)
- Install Calendar: days off for everyone (weekends, holidays, Off: All) are plain grey instead of purple stripes, darker grey in black & gold with the "Off" label toned down.

## v12.0.0 (Dec 21, 2026): What's new in 12

ASBC Tools is now the field app for the install teams, not just a labor calculator. Version 12 marks that, and changes the look.

**New look**
- Black & gold is the default for everyone (black, dark cards, gold buttons and highlights, white text). The sidebar has a "☀ Light mode / ☾ Black & gold" switch, remembered per device; ?theme=light / ?theme=dark also work. Prints, PDFs and the client sign-off page stay white. Phone status bar / installed-app color: black.
- Install Calendar: our own SF / LA team badges (orange and blue shields with a monogram) on every job and event, in the day list, the job card and the legend. Jobs with both teams show both; nobody assigned keeps the grey "No team" tag.

**Since v11.65 (the field-app features)**
- Send job to D-Tools (task, people, files, parts, calendar) and follow-ups on completed projects; leads schedule directly; hourly push.
- Installer task statuses, job recap PDFs and daily stage changes go to D-Tools automatically.
- Offline mode (pages, job photos, saving on a weak signal), Firebase 10.14.
- Parts list with On site / Installed and serial numbers; D-Tools notes both ways.
- Phone alerts for every Teams message; staging reminders to reps 2 business days before installs; weather alerts.
- Off / blocked / working days on the calendar, copied to D-Tools time off; weekends and holidays off by default.
- 24/7 PC automations and nightly self-check.

## v13.0.0 (Dec 21, 2026): Standalone scheduling (ASBC Tools is the schedule)
Why: D-Tools' updated terms (effective Jan 16, 2027) ban bots, AI agents and unofficial use of its app interface. Anthony decided the
Install Calendar in ASBC Tools is the scheduling truth and D-Tools is updated by hand.
**Removed (nothing signs in to D-Tools any more)**
- The hourly headless D-Tools push (dtools-jobs.yml, dtools_jobs.mjs), the evening pull (evening-dtools-pull.yml, evening_pull.mjs,
  calendar_import.js), the Company Calendar Feed import (feed_import.js), the ASBC sync bookmark and its stage push, and the doc of
  D-Tools' internal calls (docs/dtools-write-api.md). The stale "D-Tools calendar hasn't synced" alert and health checks.
- Opportunity names, clients, reps, stages, totals, parts and files still come in through the official D-Tools API (unchanged).
**Install Calendar is the truth**
- "Send job to D-Tools" is now **Schedule job**: a job goes straight onto the project's job (its labor quote, or a new job) and a follow-up
  becomes its own job; the crew gets the usual Teams/phone message. Store leadership requests still wait for Anthony's Approve.
- config/dtoolsEvents (the shared calendar copy) is rebuilt from ASBC Tools jobs by scripts/calendar_mirror.py (hourly) and by Anthony's
  calendar right after he schedules. Older D-Tools-only events (company events, service calls) stay until their day passes.
- Hold requests close when a job for that team lands on the calendar; staging reminders use the official-API parts list.
**D-Tools to update (Home, Anthony only)**
- One checklist, grouped by project, of everything D-Tools should also show: installs added / moved / re-crewed / removed, installer task
  status, recap PDFs to attach, stage changes, techs' notes, part statuses and serials, and time off (PTO / Other Work) to add or remove.
  Copy button for the details, Open in D-Tools link, and Done ✓ per item.

## v13.1.0 D-Tools scope of work on jobs (Dec 21, 2026)
- The job shows the D-Tools scope of work; window.asbcImportScope(items) (dtools-schedule.js) saves it on every job whose D-Tools project id matches. Read-only from D-Tools: the scheduled task reads get_project through the connector.

## v13.1.1 (Dec 21, 2026)
- Jobs made by "Schedule job" (counted 'asbc-schedule') now get their D-Tools files, proposal PDF, client contact, quoted labor and parts list
  from the official API, like the jobs the old calendar import made.

## v13.2.0 (Dec 21, 2026): Leads' scheduling shows up instantly
- Ivan and Eugene (access 'lead') can read every job, so their Schedule job finds the project's job and puts the visit on it right away,
  even when they schedule other techs (rules: leads may change only schedule / status / updatedAt on a job, and create jobs counted 'asbc-schedule').
- The shared Install Calendar copy (config/dtoolsEvents) updates the moment anyone schedules: admins rebuild it, leads patch just that
  job's days (rules: leads may change only events / at). Anthony's schedule edits on a job page (Schedule & assign) update it too.

## v13.3.0 (Dec 21, 2026): Anyone can request a schedule; Anthony, Ivan or Eugene approves
- Everyone signed in gets "Schedule job". Admins' and leads' entries go straight on the calendar; everyone else's show as
  "WAITING FOR APPROVAL" on the Install Calendar (visible to all) until Anthony, Ivan or Eugene approves or declines it.
- Teams heads-up on a new request to Anthony plus the team's scheduler (Ivan for LA techs, Eugene for SF; both if no tech picked);
  the requester hears back when it's approved (on the calendar) or declined (with an optional reason). Relay kinds schedReq / schedReqDone.
- Approvers get a Review button on pending requests in the day list. Requesters see only their own requests and can withdraw one.
- Rules: anyone approved reads and creates requests (status requested); leads approve / decline (status, result, decidedBy, reply only).

## v13.4.0 (Dec 21, 2026): Job photos copied to Teams
- Every photo a tech takes is also copied to the ASBC Projects team, channel "Install Photos" (SharePoint: sites/ASBCProjects/
  Shared Documents/Install Photos), one folder per job ("<project number> <project name>") and a subfolder per day. Kept permanently;
  the app still shows its own copy for 18 months. Relay: photoArchive() posts {folder, name, content} to the existing SP_HOOK flow
  ("ASBC job recap to SharePoint": HTTP -> SharePoint "Create file"). The submitted job report HTML now goes into the same job folder
  (was "Job Recaps/<project>"); its photos are no longer sent a second time.
- The job shows "Open photo folder"; admins can copy earlier photos with window.asbcPhotoArchiveAll(jobs) (sets quote.photosArchivedAt).

## v13.5.0 (Dec 21, 2026): "Verify job is good to go" on the D-Tools to update card
- Every upcoming scheduled job gets a Verify item with a checklist: crew, address, client contact, labor quoted, parts staged, scope of
  work, proposal PDF, and crew days off. "Good to go ✓" saves schedule.readyAck (the schedule he checked); a new date, time or crew asks again.

## v13.6.0 (Dec 21, 2026): Parts list straight from the D-Tools project (no task needed)
- sync_pipeline.py job_parts (v 2): every product line from GetProject (official API) with its D-Tools item id, room, install status,
  order status and brand (up to 200). New jobs_parts() copies it onto every open job of Anthony's projects each run (the retired calendar
  import used to do this); jobs on other PMs' projects get it through other_jobs_labor as before.
- The job's Parts card uses it first (grouped by room, order status shown), so techs see parts without creating a D-Tools task.

## v13.7.0 (Dec 21, 2026): ASBC logo
- New ASBC wordmark (white "asbc" on black, traced to a vector from the logo Anthony sent): sidebar (wordmark + "Tools"), browser tab icon
  (tools-favicon.svg), app icons (icon-192/512, maskable, apple-touch, tools-* copies) and the client sign-off page logo (asbc-logo.png).

## v13.8.0 (Dec 21, 2026): Sales reps confirm products are staged
- On the Install Calendar job card (where reps work) and a new "Product staging" card on the job page: the job's sales rep (or store leadership / management / admin) taps "Mark all products
  staged" (optional note) or Undo. Saved as quote.staged {all, by, byName, at, via, note}.
- The 2-business-day staging reminder in Teams now has an "All products staged ✓" button (relay postApproval kind staged ->
  apply-decision.yml -> quote.staged, checked against the job's rep). No reminder is sent once a job is marked staged.
- The Install Calendar job card and the "Verify job is good to go" check count the rep's confirmation as staged. The parts list from
  D-Tools still shows on the job.

## v13.9.0 (Dec 21, 2026): Team scheduling requests pick a project or opportunity
- Request Team Scheduling has a "Project or opportunity" picker (D-Tools projects in delivery first, then open opportunities, from the
  opportunities collection; free text allowed). Saved on the request as project {opp, number, name, client, kind, rep}; shown on the
  hold and on the Teams card to Anthony and the team's scheduler.
- Anthony, Ivan and Eugene get a "Schedule it" button on a hold: it opens Schedule job filled in from the request (project, days, techs,
  time, details). Once it's on the Install Calendar the hold clears itself and everyone involved is told.

## v13.9.1 (Dec 21, 2026)
- Install Calendar pop-ups (job card, event card, request forms) are capped at the window height and scroll inside; the title and ✕ stay
  at the top while scrolling. Long cards (many days, files, staging, client email) no longer run off the screen on a PC.

## v14.0.0 (Dec 21, 2026): Calendar round 1 (won jobs, edit/cancel/undo, history, clash check, readiness, visit colors)
- Home dashboards: "Won jobs to schedule" (won-jobs.js): D-Tools opportunities in a WON stage with no visit on the Install Calendar.
  Reps see their own, store leadership their store's reps, Anthony / management / leads all. "Schedule" opens Schedule job on the
  calendar filled in (calendar.html?schedule=<opportunity id>); straight on for Anthony and the leads, a request for everyone else.
- Job card on the calendar: "Edit schedule" (Anthony, Ivan, Eugene): change days, per-day times and crew, remove days, or Cancel visit;
  "History" lists every change (who, when, before/after) with Undo of the last one. All of it goes through asbcDtTasks.saveSchedule:
  double-booking + off-day check at the moment of saving (Save anyway allowed), a Firestore transaction, schedule.history (last 30),
  crew Teams message (relay kind schedule, change new / updated / cancelled), and the shared calendar copy updated.
- Schedule job also checks double bookings before booking. Leads now load every job on the calendar so they can edit them.
- Calendar entries: colored stripe by visit type (follow-up teal, service call purple, programming amber) and three readiness dots
  (staged · verified "Good to go" · job report; red when a past day has no report). Legend updated.
- "Other crews' schedule last updated …" stamp; weekday header stays put while scrolling; keyboard T = today, ← → = month.

## v14.1.0 (Dec 21, 2026): Calendar round 2 + everyone lands on the Dashboard
- Sign-in lands everyone on their Dashboard (home.html?dash=1); techs no longer go to My Jobs first, reps no longer to the Calculator.
- Won jobs to schedule: only the opportunity's owner (sales rep) and the project's PM (Anthony, from pipeline/data) see it.
- Calendar collection (11): one doc per job {job, events, at} in Firestore `calendar`, written by the app whenever an admin or lead
  schedules / edits / moves (asbcCalPut) and by calendar_mirror.py hourly (writes only changed docs, removes jobs no longer scheduled,
  keeps calendar/_meta and the 'legacy' doc). The calendar reads it once _meta exists (an admin's calendar seeds it the first time);
  config/dtoolsEvents stays for the scripts and as the fallback. Rules: everyone approved reads; admins and leads write.
- Multi-day jobs (17): consecutive days of a job join into one bar inside a week row (continuation days show ↳).
- Drag to reschedule (4): Anthony / Ivan / Eugene drag a job's day onto another day (desktop); same clash check, history, crew message.
- Quick actions (19): right-click a job (long-press on phone/tablet): open card, edit schedule, move this day to…, history, mark all
  products staged, open job page, directions, copy address.

## v14.2.0 (Dec 21, 2026): Calendar round 3 (visit plans, penciled-in dates, nightly calendar backup)
- Visit plans (5): Schedule job has "Visit plan": Rough-in → Trim → Programming, Rough-in → Trim → Install → Programming, or
  Install → Programming. Saved on the job as quote.plan {name, key, steps: [{name, dates}]}; each scheduled visit fills its step. The
  job card lists the steps (✓ done / scheduled / not scheduled) with "Schedule next step" (Schedule job filled in with the project,
  visit and last crew).
- Penciled-in dates (6): "✎ Pencil in" on the calendar (everyone except installers): holds a team or techs for a deal that isn't won
  yet, with a plain explanation in the form and a "what's this?" link in the legend. Dashed on the calendar for everyone; a warning
  when anyone books that crew that day (Schedule job, Edit schedule, drag); releases itself after 3/7/14/30 days unless booked or
  extended. Book it (Anthony / Ivan / Eugene) or Request booking (others) opens Schedule job filled in; once on the calendar the pencil
  is marked booked. Firestore `pencils` {opp, number, name, client, team, techs, dates, start, end, note, by, byName, at, expires, status}.
- Nightly calendar backup (13): calendar_mirror.py, first run after 8 PM Pacific each day, saves the last 7 + next 90 days (jobs and
  penciled-in dates) as "calendar-YYYY-MM-DD.csv" in ASBC Projects > Documents > Calendar Backups, through the relay's new /spfile
  (service account only) and the SP_HOOK flow. config/calBackup.sent records the day.
- Rules: pencils; leads may also set a job's plan and staged fields.

## v14.3.0 (Dec 21, 2026): "Can schedule" for installers (Joseph, Mina)
- User Roles: installers get a "Can schedule" checkbox (config/users <email>.canSchedule). With it they can put jobs on the Install
  Calendar directly (Schedule job), edit / move / cancel / undo, use Schedule it on holds and Book it on penciled-in dates, and see every
  job on the calendar. They still can't see labor quotes or prices, open the calculator, or approve other people's requests.
- Rules: new scheduler() = leads + installers with canSchedule; used for jobs (read, schedule fields, new scheduled jobs), the calendar
  collection, the shared calendar copy, Schedule job entries (their own), penciled-in dates and clearing team-request holds.

## v14.3.1 (Dec 21, 2026): Job address from the D-Tools project
- The D-Tools project's site address (official API GetProject siteAddress) is saved on each job as project.siteAddress and fills
  schedule.address when the job has no address yet (never overwrites one typed in). Done by sync_pipeline.py for Anthony's projects
  (jobs_parts) and other PMs' jobs (other_jobs_labor), and by refresh_contacts.py for jobs in the next 3 weeks. Used by the job card,
  directions, weather, Outlook invites and the "Verify job is good to go" check.

## v14.3.2 (Dec 21, 2026): Files and proposal PDF on every scheduled job
- Jobs with their own labor quote never got the D-Tools files / proposal link (only placeholder jobs did, and the retired calendar import
  used to copy them). Now jobs_parts() copies files, proposalPdf and the D-Tools project name from Anthony's projects onto every open job,
  and refresh_contacts.py adds files + proposal PDF (official API GetProject) for every job in the next 3 weeks.

## v14.4.0 (Dec 21, 2026): Backup upload of the proposal PDF and pictures
- Job card on the Install Calendar and the job page: "Upload PDF or pictures" (admins, management, store leadership, leads and
  schedulers, and the job's own sales rep). attach.js; saved as quote.attachments [{kind, name, url, k, proposal, at, by, byName}].
- PDFs (10 MB max) go to the job's SharePoint folder, ASBC Projects > Install Photos > <job> > Documents, through the new relay route
  /docfile (signed-in, approved, can read the job) and the SP_HOOK flow; the link opens the SharePoint file. Pictures go through the
  photo store (/photo) and are copied to the same job folder.
- A single PDF can be marked as the proposal; it shows as "Open proposal PDF" on the card and job page whenever D-Tools has none.
- Rules: leads / schedulers may also add attachments.

## v14.4.1 (Dec 21, 2026): Won jobs to schedule is the sales rep's list
- "Won jobs to schedule" on the Dashboard now shows only to the opportunity's owner (sales rep), no longer to the project PM.

## v14.5.0 (Dec 21, 2026): Live updates on the Install Calendar and the Dashboard
- live.js (asbcLive): Firestore listeners; when someone else books, moves, cancels, approves, pencils in, holds or marks time off,
  open screens refresh their data in about 2 seconds without a reload. Waits while a popup is open, a field has focus or the tab is
  hidden, then catches up. Scroll position kept.
- Calendar: loading moved into loadData(); the stamp reads "live, updated <time>".
- Dashboard: re-renders quietly (no loading flash) on job, won-deal, inbox, time-off and hold changes.

## v14.5.1 (Dec 21, 2026): No alerts from the old PC D-Tools pulls
- Dashboard Needs attention: removed "possible labor quote match(es) to confirm", "unscheduled visit(s) to add to the D-Tools calendar"
  and "install(s) removed from the D-Tools calendar" (all set only by the retired D-Tools calendar pull on the PC).
- Jobs page Needs attention: removed the two D-Tools calendar rows.

## v14.6.0 (Dec 21, 2026): Site address and client contact on requests
- Schedule job (job and follow-up) and Request Team Scheduling: new "Site address & client contact" section (address, contact
  name, phone, email; optional; opens by itself for follow-ups and team requests). Filled in from what the project's jobs already
  have (D-Tools contact / site address, or an earlier request) when a project is picked; editable.
- Saved on the request (site) and on the job as schedule.address and schedule.contact {name, phone, email}. "Schedule it" on a hold
  carries them over. The hold on the calendar and the Teams request card show them.
- Job card, job page and the "Verify job is good to go" checklist use the request's contact whenever D-Tools has no phone/email;
  the calendar job card also shows the client email.

## v14.6.1 (Dec 21, 2026): Required contact on Schedule job; edit it after booking
- Schedule job: "Confirm site address & client contact" is always open and required (address, contact, phone, email), still
  prefilled from D-Tools or an earlier request so it gets checked every time. Team requests keep it optional.
- Calendar job card "Site & contact" row and job page "Site & client contact" card with "Edit address & contact" (office,
  store leadership, leads, schedulers, the job's rep). Saves schedule.address / schedule.contact, adds a History entry, updates
  the calendar copy. Missing info shows in red.

## v14.6.2 (Dec 21, 2026): Client appointment email goes to the job's email
- The client email's To field is the email saved on the job (Site & contact), falling back to D-Tools' contact; relay /clientEmail
  uses the same. The job's own contact now wins over D-Tools' everywhere (job card, job page, client email).

## v14.6.3 (Dec 21, 2026): Client email includes the sales rep who asked for the visit
- Jobs record who asked for the visit: schedule.requestedBy / requestedByName (Schedule job requester; for "Schedule it" on a team
  request or "Book it" on a pencil, the rep who sent it).
- Client appointment email: that rep (when a sales rep / store director / assistant and not already the project's rep) is CC'd,
  named under "Your sales consultant" and in the "contact …" line, and can send the email themselves.

## v14.7.0 (Dec 21, 2026): Sales rep on follow-ups and jobs
- Schedule job (jobs and follow-ups): "Sales rep" picker (sales reps, store directors and assistants), prefilled from the project
  when known; saved as project.salesManagerName on the new job, or set on an existing job that has none.
- After booking: the calendar job card "Rep, site & contact" row and the job page card now also edit the sales rep; missing rep
  shows in red. Rules: leads / schedulers may change project.salesManagerName only.
- Requesting-rep check (client email CC) and rep lists use the role defaults (reps without an explicit access are sales reps).

## v14.8.0 (Dec 21, 2026): Clear items from Needs attention
- Dashboard Needs attention: "Clear" on each item and "Clear all". A cleared item stays hidden for that person until it changes
  (new count or different jobs), then comes back. "N cleared · show them again" restores them. Saved per person in
  dismissed/{email} (rules: own doc only); cleared marks older than 60 days are forgotten.

## v14.8.1 (Dec 21, 2026): Fix Clear; no Needs attention box for Anthony
- Fix: v14.8.0 put the Clear click handler inside the page markup, so its code showed as text under the alerts and Clear did nothing.
- Anthony's Dashboard has no Needs attention box (his Needs action inbox and D-Tools to update stay). Everyone else keeps it with Clear.

## v14.8.2 (Dec 21, 2026): Fix the smoke test; lighter live updates
- live.js called onSnapshot with an options object first; the test stand-in Firebase treated it as the callback and threw, so the
  Smoke test failed on every push since v14.5.0. Now onSnapshot(callback, onError).
- Product watch hit "RESOURCE_EXHAUSTED: Quota exceeded" (Firestore). Live refreshes are now throttled: calendar at most every
  15 s, Dashboard at most once a minute and only watching open jobs.

## v14.9.0 (Dec 21, 2026): Live updates that read only what changed
- live.js hands the listeners' latest snapshots to the refresh. Firestore listeners only pay for documents that changed, so a
  change now costs about 1 read per open screen instead of 80-450.
- Install Calendar: loadData(S) builds from the live snapshots (jobs, shared calendar copy, calendar collection, holds, pencils,
  time off, pending requests); pipeline links read once per visit. Refresh at most every 5 s.
- Dashboard: no automatic re-reads. It listens for changes to open jobs, holds and (Anthony) the inbox and shows a
  "New updates · Refresh" button; one tap re-reads once.

## v14.10.0 (Dec 22, 2026): Running job notes
- notes.js: quote.jobNotes [{id, at, by, byName, text}] added with arrayUnion (no clashes), newest first, up to 1000 characters
  each. "Job notes" on the Install Calendar job card and the job page, both showing the same notes. Anyone who can open the job adds;
  the writer or an admin can remove. The day list shows a 📝 count. Rules: leads / schedulers may add.

## v14.11.0 (Dec 22, 2026): Clients page
- clients.html (sidebar: Clients): every job and synced D-Tools opportunity grouped by client, searchable (client, project, address).
  A client shows contact and site addresses, D-Tools projects/opportunities, every visit (dates, crew, rep, report status, open
  punch list), installed products by room (from the jobs' parts lists), job and booking notes, photos and files. Read-only: the
  customer account stays in D-Tools. Admin, management, store leadership and leads see all clients; sales reps see their own.

## v14.12.0 (Dec 22, 2026): SharePoint is the photo archive; the app keeps photos 90 days
- Relay: new photos stay in the app's photo store 90 days (was 18 months); every photo is still copied to SharePoint (ASBC Projects >
  Install Photos > <job>) when it's taken and kept there for good. Photos taken before today keep their 18 months. The 80% storage
  alert keeps counting 18 months until those older photos are gone.
- Each photo records whether its SharePoint copy landed (sp). Failed copies are resent automatically when an admin opens the Jobs
  page, and the Monday weekly check lists any still missing.
- Job page: "N older photos are only in SharePoint now" with the folder link. Clients page: last 90 days shown, links to each job's
  SharePoint photo folder.

## v14.12.1 (Dec 22, 2026): Update button really updates
- "Update available" re-downloads the page, its scripts and styles bypassing the browser cache before reloading. Right after a
  release the browser could keep serving the old files (~10 minutes), so the button kept coming back.

## v14.13.0 (Dec 22, 2026): Schedule from the Clients page; installers see Clients
- Client page: "+ Schedule job", "+ Schedule repair / service" and "+ Schedule follow-up" open the Install Calendar's Schedule job
  form filled in with the client's most recent project (an open D-Tools project for a job), sales rep, site address and contact.
  Same approval rules: admins, leads and schedulers book directly, everyone else sends it for approval.
- Schedule job form: PRE.kind 'followup' opens it as a follow-up; PRE.project.rep fills in the sales rep.
- Installers have the Clients page, showing only the clients of jobs they're on (leads and schedulers see all).

## v14.13.1 (Dec 22, 2026): "Follow-up" is now "Warranty repair"
- Schedule job form, calendar legend, pending entries, job cards, D-Tools to update, Teams request cards, the calendar backup CSV
  and the Clients page say "Warranty repair" (internal kind stays 'followup'; jobs booked earlier keep their old label).
- Clients page: two buttons, "+ Schedule job" and "+ Schedule warranty repair" (the separate repair / service button is gone).

## v14.14.0 (Dec 22, 2026): Client reminder the day before; email to job
- Client reminder: the afternoon before each visit (2-8 PM PT, weekends too), scripts/daily_alerts.py client_reminders() sends the
  job's client contact a "Reminder: see you tomorrow" email from the shared mailbox (relay /clientEmail kind reminder, service account
  only, rep(s) CC'd, no admins or crew). Once per visit start; skipped without a client email or with schedule.noReminder (job card
  checkbox "Email the client a reminder the afternoon before"). Logged in clientEmails; quote.clientReminder = the day.
- Email to job: forward an email to Anthony with "#job" in the subject; Power Automate "ASBC email to job" posts it to the relay
  /mailjob (X-Mail-Secret = Cloudflare secret MAIL_SECRET) -> mail-to-job.yml -> scripts/mail_to_job.mjs saves it as a job note (matched
  by D-Tools number, client email, project or client name) or, when unclear, a Needs action item. Only ASBC / ASBIS senders.

## v14.15.0 (Dec 22, 2026): D-Tools client contacts on the Clients page
- scripts/sync_clients.py (hourly sync workflow, runs once a day after 8 PM PT): reads D-Tools clients through the official API
  (Clients/GetClients, 50 a page) and keeps clients/{id} {name, number, contactName, phone, email, owner, address} only for clients
  ASBC Tools knows (a job or a synced opportunity). Address from Clients/GetClient, 25 lookups a day. Writes only changes.
- Clients page: uses the D-Tools contact and address when the jobs have none ("From the D-Tools client record"); the list marks
  clients with "no contact". Rules: clients readable by office roles, leads and schedulers; written only by the service account.

## v14.16.0 (Dec 22, 2026): Edit client info on the Clients page
- "Edit client info" (office roles, leads, schedulers, and the client's own sales rep): contact person, phone, email, address and
  client notes (gate / access codes, parking, pets, preferences). Saved in clientInfo/{client}; shown first on the client page
  ("Edited in ASBC Tools by …"), ahead of the jobs' contacts and the D-Tools record. D-Tools is not changed.
- "Also update the N upcoming visits" (on by default) copies the contact and address onto those jobs (schedule.contact / address), so
  the crew, the appointment email and the day-before reminder use them.
- Rules: clientInfo readable and writable by office roles, leads and schedulers.

## v14.17.0 (Dec 22, 2026): Search everywhere; tidier calendar on phones
- Search: a Search button under the logo (a magnifier in the phone top bar) and Ctrl+K on every page. Finds jobs (number, client,
  address, contact email), clients, D-Tools projects and opportunities, and pages; arrows + Enter to open. Read once per visit;
  installers search their own jobs.
- Install Calendar on phones: the secondary buttons (Crew / who's free, Add to Outlook, Pencil in, Request Team Scheduling,
  Off / blocked days) sit behind "More ▾"; the legend folds into "Legend" (open on wide screens); short month name so it isn't cut off.
- The month list starts today, with "Show earlier days (N)".
- Clients page: photos that are gone are hidden instead of showing a broken image.

## v14.17.1 (Dec 22, 2026): Month name fits on phones
- Install Calendar on phones: the month label keeps room for "Dec 2026" (the other buttons wrap to the next line).

## v14.18.0 (Dec 22, 2026): My day for the crew
- myday.html (sidebar: My day; installers, leads, admins, management): the person's jobs for Today / Tomorrow in time order with
  the window, crew, site (map + Directions, "Route all stops" for several jobs), client (call / text / email), booking notes, job
  notes (add here), parts by room (staged ✓), files, links to the job and the calendar. Live (one listener on their jobs).
- On my way / Arrived / Done for the day, saved in quote.crewStatus[date] {omw, arrived, done: {at, by, byName}} with Undo; Done
  offers "Write the job report". On my way asks for an ETA and can email the client "on the way, about 9:40" (relay /clientEmail
  kind omw: the assigned crew may send it; the rep(s) CC'd).
- Install Calendar: the day list shows the crew status ("🚐 On the way 8:12", "📍 Arrived", "✅ Done").
- Dashboard: installers and leads get a My day card with today's job count. Leads, admins and management pick whose day to see.
- Rules: leads / schedulers may write crewStatus.

## v14.19.0 (Dec 22, 2026): Capacity view; sales-to-install handoff checklist
- Install Calendar "Crew & capacity" (was Crew / who's free): new "Capacity, next 8 weeks" table, booked hours / available hours per
  team and installer (8 h a workday, less weekends, holidays and off / blocked days), green under 60%, amber to 90%, red above.
- Won jobs to schedule: a "Handoff n/8" pill per job opens the checklist. Automatic: proposal PDF on the job, client phone / email
  (job, Clients page or D-Tools record), site address, all products staged. Ticked by the rep: products ordered, drawings / scope
  agreed, site checked, client knows what to expect (handoff/{opportunity id}). Schedule asks before booking an incomplete handoff.
- Rules: handoff readable and writable by office roles, reps, leads and schedulers.

## v14.20.0 (Dec 22, 2026): Polish round
- Phones: the Jobs list cards stack (the date / crew / Delete column pushed the page wider than the screen and cut off the logo);
  Quote Log and Project Expenses tables scroll sideways inside their box; no sideways page scrolling on the Jobs page.
- Black & gold mode: My day status chips and buttons, Clients page tags, the capacity grid and the handoff pills use the theme
  colours instead of fixed light ones.
- My day: ?who= also takes a first name (myday.html?who=joseph).

## v14.21.0 (Dec 22, 2026): Client contacts: changed-only every run
- scripts/sync_clients.py: the first run does a full pull right away (not waiting for 8 PM); after that each hourly sync asks
  D-Tools only for clients changed since the last run (fromModifiedDate, usually one call), with a full pull nightly as a safety
  net. Address lookups (25 a run) continue until every known client has one. All through the official API.

## v14.21.1 (Dec 22, 2026): Fix the hourly sync workflow file
- v14.21.0 put "v14.21.0: changed-only" in a step name; the colon made the workflow file invalid YAML, so "Sync D-Tools
  opportunities" could not start. Fixed; every workflow file is now checked with a YAML parser before release.

## v14.22.0 (Dec 22, 2026): Aluminum & glass look
- tools.css: Black & gold mode gets the "bold" preview (brushed dark-metal sidebar and top bar with a light sweep, polished metal
  buttons, polished gold primary buttons, frosted-glass popups and search, glass-edged cards over a dark ground with soft gold and
  blue glows). Light mode gets "brushed aluminum" (silver sidebar and top bar with dark text, aluminum buttons, anodized-blue primary
  buttons, milky glass cards and popups over soft grey).
- Glass blur on cards only on wide screens (phones keep solid cards so scrolling stays smooth); popups blur everywhere. Reduce
  transparency turns glass into solid panels; printing stays plain white.

## v14.22.1 (Dec 22, 2026): Client contacts sync reads less
- scripts/sync_clients.py asks D-Tools for changed clients first; a changed-only run with no changes reads nothing from
  Firestore (it used to read every opportunity, job and client each run). Full nightly runs look up 60 addresses.

## v14.23.0 (Dec 22, 2026): Fewer database reads (free daily quota)
- fs.py: the scripts of one sync run share one read of each collection (FS_CACHE folder; a write to a collection drops its copy).
  A run used to read every job up to 8 times (sync, pipeline, calendar copy, alerts, contacts, invites, feeds, health).
- Dashboard: every job is read once per load (roles.js asbcAllQuotes, 20 s) instead of five times; Anthony's dashboard no longer
  runs the hidden Needs attention checks (health, app log).
- Search keeps its list for 10 minutes per browser tab instead of re-reading every job and deal on each page.

## v14.23.1 (Dec 22, 2026): FIX "report submitted" Teams messages
- Relay: since v11.69.0 every POST /recap was routed to the PDF-parking route, which refused the app's request ("service account
  only"), so no Teams message went out when a job report was submitted. POST /recap without an action goes to the Teams recap again.
- The app marks a message that didn't go (quote.recapPending) and says so instead of "were notified"; the sync re-sends it every
  run (daily_alerts.py recap_retry, service account) and clears the mark. Gives up after 3 days.

## v14.24.0 (Dec 23, 2026): Backups stopped
- At Anthony's request: the nightly database backup has no schedule any more (manual start only) and the sync no longer starts or
  checks it (that step failed the 8:25 AM run); the nightly calendar CSV to SharePoint is no longer sent. Photos are still copied
  to SharePoint when taken (that is their permanent home, not a backup).

## v14.25.0 (Dec 23, 2026): Fewer database reads, part 2
- Sync schedule: hourly 6 AM-8 PM Pacific, overnight only at 8 PM, 11 PM, 2 AM and 5 AM (relay cron guard + the GitHub cron).
- roles.js asbcCol: a per-person device copy of opportunities (311) and D-Tools clients (304). First visit of a day reads all; after
  that only documents changed since the last look (opportunities.updatedAt / clients.at); full re-read every 24 h for deletions.
  Used by the Clients page, Search, Schedule job, Request Team Scheduling, Pencil in and Won jobs.

## v14.26.0 (Dec 23, 2026): Every sales rep can send the client appointment email
- Calendar job card "Email client appointment" and relay /clientEmail: sales reps (access manager) may send for any job, not only
  jobs where they are the project's rep or the requester. The job's rep is still CC'd and gets the replies.

## v14.27.0 (Dec 23, 2026): Installers see every client
- Clients page and Search: installers see all clients and jobs, not only the ones they're assigned to (Mina and Joseph do installs
  alone). Rules: installers may read every job, the D-Tools client contacts and client info / notes; they still write only to their
  own jobs and can't edit client info.

## v14.28.0 (Dec 23, 2026): Project numbers shown with jobs
- The D-Tools project number (e.g. P-487, JM-P-497-01868) shows next to the job name on the Install Calendar day list and job card,
  My day, and the Clients page visits. (Opportunity lists, Search, Won jobs and the Jobs list already showed it.)

## v14.29.0 (Dec 23, 2026): Install Calendar shows the client's name
- Month chips, the day list and the job card title show the client's name instead of the D-Tools project title (the project title
  stays in the chip's hover text and as a "Project" row on the job card; the project number stays next to the name). Entries with
  no client (store work, holds, company events) keep their own name.

## v14.30.0 (Dec 23, 2026): Projects page for large multi-phase projects
- projects.html (sidebar: Projects): projects the admin flags ("Track a project", or "Track as large project" on a client page).
  bigProjects/{opportunity id}: status (on track / at risk / blocked / complete), budget, phases (template Pre-wire, Rough-in, Trim,
  Install, Programming, Handover; rename, add, remove, reorder, dates, status), project log notes.
- Project page: header with % complete; a simple Gantt (phase bars by status, red when past the end date, dots for calendar visits,
  today line); phases with their visits and "Schedule visit" (opens Schedule job with the phase as the visit name); hours (quoted
  vs actual from job reports) and labor cost at the labor rate; expenses (same sources as Project Expenses) by type; total vs budget;
  project log plus the notes from every visit.
- Access: admin edits; management, store leadership and leads view and add log notes; sales reps see their own projects; installers
  don't have the page. calendar.html?schedule=<opp>&visit=<name>&date=<day> prefills the form.

## v14.31.0 (Dec 23, 2026): Leads send the appointment email and confirm staging
- Calendar job card: leads (Ivan, Eugene) get the Client email row (confirmation / updated appointment) and the Staging row
  ("Mark all products staged" / Undo), plus the same item in the card's More menu.
- Relay /clientEmail accepts access 'lead'; firestore.rules clientEmails read/create allow leads (the send log).

## v14.32.0 (Dec 23, 2026): Projects: add existing jobs, and tasks that aren't visits
- "+ Add existing job": link any job to a tracked project (bigProjects.jobs); its visits, hours, expenses and notes count there.
  The job itself is not changed. "remove from project" undoes it.
- Each visit has a phase picker (bigProjects.jobPhase); "by date" is the default. Jobs with no date show as "Not scheduled yet".
- Tasks (bigProjects.tasks): title, phase, responsible (3rd-party vendor / Client / ASBC), company or person, due date, done.
  Shown under their phase and as diamonds on the timeline. Admin adds, edits, ticks and deletes.

## v14.33.0 (Dec 23, 2026): Projects: files, several jobs at once, PDF export
- Project files box: upload PDF, Word, Excel, PowerPoint, DWG, CSV, text or pictures (10 MB each) to SharePoint
  "Install Photos/<number + project name>/Project Documents" (relay /docfile with project: <id>; bigProjects.files). Files from the
  project's jobs (D-Tools files, proposal, uploads) are listed too. Everyone with the page can add; admin or the uploader removes.
- "Add existing jobs" is a checklist with a filter: tick several jobs and add them in one go.
- Export PDF (highlighted once the project is Complete): summary, hours and cost, phases with visits and tasks, hours by visit,
  expenses, file list, project log and visit notes.
- firestore.rules: non-admins may update bigProjects notes and files.

## v14.34.0 (Dec 27, 2026): Help page with the sales rep scheduling guide
- help.html (sidebar: Help; every role except installers): how to pencil in a date and how long to hold, the ways to schedule,
  requesting a ready job (handoff checklist, required site address and client contact, approval, staging, the client appointment
  email), warranty repairs, the Clients page and the Projects page. Step numbers match the red pointers on the screenshots.
- help/*.webp: 15 screenshots of the real pages run with made-up sample clients (no client data). Print button on the page.
- Projects page: "Schedule visit" on a phase shows only for the install team (admin and leads). Sales roles no longer see it.

## v14.35.0 (Dec 27, 2026): Help: Labor Calculator and Design Center tools
- help.html: new sections for the Labor Calculator (opportunity, room, adding products, add-ons, pricing options, Save/Print, Share)
  and the Design Center tools (Speaker Wire, PoE Budget, TV Size, Rack Planner, Shade Measurement Sheet, Lighting Control Count,
  IP / VLAN Plan, Room Placement Studio). 11 more screenshots in help/ (sample data, numbered pointers).
- tools.css: green buttons (+ Add device, + Add item, + Add window, + Add room, Save to job) were white-on-white in the light
  theme since the aluminum finish (v14.22.0); they are green again.
- Installers get the Help page too (they use the Design Center tools).

## v14.36.0 (Dec 27, 2026): Installers with "Can schedule" approve requests and email the client
- Anyone with "Can schedule" ticked in User Roles (Joseph, Mina) can approve or decline scheduling requests (dtools-tasks.js
  canApprove; firestore.rules dtoolsTasks update for scheduler()) and gets the Client email row on the calendar job card
  (calendar.html canMailClient; relay /clientEmail accepts canSchedule; clientEmails read/create for scheduler()).

## v14.37.0 (Dec 28, 2026): Requests approve straight onto the calendar; Schedule job for Anthony and installers
- Team requests (holds): "Approve" puts the request on the Install Calendar from its own details (crew, days, times, project,
  site and contact, requesting rep). A small box asks for installers / end time only when the request left them out.
  "Change first" still opens Schedule job filled in. calendar.html approveReq + asbcDtTasks.book().
- Schedule job button: Anthony and every installer (leads and installers); hidden for sales roles. Every installer now schedules,
  moves, approves and emails the client (firestore.rules scheduler() includes role tech; relay /clientEmail too), so the
  "Can schedule" tick is no longer needed.
- Sales roles request instead: Won jobs > Schedule, a client page's + Schedule job / + Schedule warranty repair, and a penciled
  date's Request booking all open Request Team Scheduling filled in. Install and Repair requests require the project, site address
  and client contact; Store Help, Product Move and Event Help require none.
- Schedule job has the same types as the request form: Job on a project, Warranty repair, Store Help, Product Move, Event Help.
  The last three need no opportunity: they are saved as internal jobs (quote.internal, schedule.kind store|move|event, id job-int-…)
  that show on the calendar, My day and the crew's Outlook, and are left out of client emails and reminders, staging, the Clients
  and Projects pages, D-Tools to update, health checks and dashboard alerts.
- help.html rewritten for the new flow: sales request with Request Team Scheduling (install, repair, store help, product move,
  event help), a new section for Anthony and the installers (Approve, Change first, Schedule job types), refreshed screenshots.
- Relay: Teams messages about requests (new request, approved, cancelled) go to the whole team (Joseph and Eugene for SF, Ivan and Mina for LA), not only the lead.

## v14.38.0 (Dec 29, 2026): Parts requests read from D-Tools, Teams to Kristina and Adam
- The request stays in D-Tools (project > Items > request). scripts/parts_requests.py (new step in the hourly sync) reads the line
  items of every project in delivery whose D-Tools modified date changed (official API GetProject, read-only, 25 projects a run)
  and saves projectParts/{project id}: counts and items with phase, supplier, order and install status.
  Requested = install status "Planned" while order status is "Unordered"; ordered = any other order status; received = order
  status Received or install status Staged / Delivered / Installed.
- Teams (relay /notify kind partsReq, service account only) to management (Kristina, Adam) and the admin: when items on a project
  newly turn requested, and once more when they are still unordered 2 business days later. The first look at a project is saved
  quietly (no message for requests made before this went live).
- App (parts.js): Dashboard box "Parts requested in D-Tools" for the admin and management; "Parts order status" box by D-Tools
  phase on a tracked project's page; "Parts order" row on the calendar job card. firestore.rules: projectParts read-only.
- Parts messages go by the project's D-Tools fulfillment location: LA (West Hollywood, Costa Mesa) to Kristina, San Francisco and
  Palo Alto to Adam, no location to both with a line asking for it. The admin is not messaged. The Dashboard box follows the same split.

## v14.39.0 (Dec 29, 2026): Parts status on jobs: one line, list closed until opened
- Calendar job card "Parts order" row and the Jobs page Parts card open with one status line ("All parts ordered", "All parts
  received" or "Not all parts ordered" with the counts); the part list is folded and opens on a tap. The Jobs page list keeps the
  techs' On site / Installed / S/N buttons and stays open once a tech opens it.
- Projects page "Parts order status": the same status line, then every phase open with every part and its status.

## v14.40.0 (Dec 29, 2026): The D-Tools pull really runs hourly
- Found while checking the first parts run: every hourly start (:37) ran as a quick "calendar" run and skipped the D-Tools steps
  (opportunities, project data, parts, sign-in status, client contacts, Outlook feeds). They only ran on GitHub's own schedule,
  which fired 2 to 5 times a day (Dec 27-29). sync-opportunities.yml now decides in its first step: a calendar run that starts
  between :35 and :50 does the full pull (6 AM-8 PM Pacific, every third hour overnight); other calendar runs stay quick.

## v14.41.0 (Dec 30, 2026): Add to Outlook: only my jobs, or every job
- outlook-feed.js: "What should it show?" with Only my jobs (default, as before) or Every job on the Install Calendar. Saved as
  icsTokens/{email}.scope; the link stays the same, so nobody has to add it again when they switch.
- scripts/ics_feeds.py: scope 'all' adds every job (team: client (crew)), pending requests, penciled-in dates, days off and older
  D-Tools events. Other people's jobs are marked free, so they don't make you look busy. The extra collections are read only when someone chose 'all'.
- Fixes: jobs with a submitted report (or won with dates) no longer drop out of Outlook; a person taken off User Roles loses their feed.
- Parts from D-Tools: reads won projects only. It was also reading open proposals (177 instead of 61), so won projects such as
  MS-AZTECH-Part 2 had not been reached. A newly won project that already has a parts request now sends the Teams message
  (it was saved quietly on the first look). "In Stock" counts as received, not just ordered.

## v14.42.0 (Dec 30, 2026): Sync D-Tools from the Dashboard
- sync-now.js: "D-Tools sync" box at the bottom of the Dashboard, admins only: last run, Sync now, and progress until the run ends
  (GitHub's public API). The relay's new /syncNow checks the caller is an admin and starts one full run of
  sync-opportunities.yml; a second tap within 3 minutes joins that run. The GitHub token stays in Cloudflare.

## v14.43.0 (Dec 30, 2026): Install Calendar: Update opportunities
- Install Calendar toolbar: Today and Crew & capacity removed (the crew week and 8-week capacity views went with the button; the T key
  still jumps to today). New: Update opportunities with "Synced N min ago", for everyone.
  Limits (relay /syncNow; admins exempt): one start per 10 minutes for the team, 5 a day per person, 20 a day for the team.
- The Dashboard box and the calendar both show config/sync.lastRun, the last run that really pulled opportunities.
