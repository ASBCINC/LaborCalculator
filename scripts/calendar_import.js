// v12.0.0 (branch cloud-takeover) Headless import of the evening D-Tools pull: the same flow as
// calendar.html importFromHash (asbcRawToProjects with MINE from the pipeline, then
// asbcImportSchedule), run with the Firebase Admin SDK instead of a signed-in browser tab.
// Stage changes are NOT pushed from here (D-Tools stays read-only in this path; the bookmark
// and the hourly stage runner keep doing that, exactly as today).
// Run: node scripts/calendar_import.js [--dry]   (env: FIREBASE_SA, RAW_OUT)
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.resolve(__dirname, '..');
const RAW_OUT = process.env.RAW_OUT || '/tmp/dtools_raw.json';
const DRY = process.argv.includes('--dry') || !!process.env.DRY;
const { addItems } = require('./inbox_lib');

async function main() {
  if (!fs.existsSync(RAW_OUT)) throw new Error('no pull payload found at ' + RAW_OUT);
  const raw = JSON.parse(fs.readFileSync(RAW_OUT, 'utf8'));
  if (![1, 2].includes(raw.v)) throw new Error('unexpected payload version ' + raw.v);
  console.log('pull payload:', (raw.E || []).length, 'events,', (raw.M || []).length, 'meetings,', (raw.HO || []).length, 'holidays, pulled at', raw.at);
  if (Date.now() - new Date(raw.at).getTime() > 60 * 60000) console.log('::warning::the payload is more than an hour old');
  const admin = require('firebase-admin'), { GoogleAuth } = require('google-auth-library');
  const sa = JSON.parse(process.env.FIREBASE_SA);
  admin.initializeApp({ credential: admin.credential.cert(sa) });
  const db = admin.firestore(); db.settings({ ignoreUndefinedProperties: true });
  let pipe = {}; try { pipe = JSON.parse(((await db.collection('pipeline').doc('data').get()).data() || {}).json || '{}').projects || {}; } catch (e) {}
  const MINE = {}; Object.values(pipe).forEach(p => { if (p.id) MINE[p.id] = p.rep || ''; if (p.num) MINE[p.num] = p.rep || ''; });
  const auth = new GoogleAuth({ credentials: sa, scopes: ['https://www.googleapis.com/auth/datastore', 'https://www.googleapis.com/auth/userinfo.email'] });
  const token = await auth.getAccessToken();
  globalThis.window = globalThis;
  globalThis.firebase = { firestore: Object.assign(() => db, { FieldValue: admin.firestore.FieldValue }), auth: () => ({ currentUser: { email: sa.client_email, isService: true, getIdToken: async () => token } }) };
  for (const f of ['roles.js', 'dtools-schedule.js']) vm.runInThisContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), { filename: f });
  const R = window.asbcRawToProjects(raw, MINE);
  R.extra.via = 'pull';
  console.log('mapped:', R.projects.length, 'projects,', R.projects.filter(p => (p.tasks || []).length).length, 'with tasks,', (R.extra.meetings || []).length, 'meetings,', (R.extra.holidays || []).length, 'holidays');
  if (DRY) { console.log('DRY: what would be imported:'); console.log(JSON.stringify(R, null, 1).slice(0, 5000)); return; }
  const res = await window.asbcImportSchedule(R.projects, R.extra);
  const n = v => Array.isArray(v) ? v.length : (Number(v) || 0);
  const summary = `${n(res.updated)} updated, ${n(res.created)} new jobs, ${n(res.linked)} linked, ${n(res.events)} events, ${n(res.notified)} techs notified` + (res.tasksSeen ? `, ${res.tasksSeen} task update(s) confirmed` : '');
  console.log('import:', summary, JSON.stringify({ updated: res.updated, created: res.created, notified: res.notified, missing: res.missing, skipped: res.skipped }));
}
main().catch(async e => {
  console.log('::error::' + (e.stack || e.message));
  try {
    const admin = require('firebase-admin');  // failure path only on a real run: one inbox item + the sync status line
    if (!DRY && admin.apps.length) {
      const db = admin.firestore();
      const d = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
      await addItems(db, [{ id: 'sync-fail-' + d, title: 'Evening D-Tools pull failed', source: 'app', kind: 'blocker', detail: String(e.message || e).slice(0, 300), at: new Date().toISOString() }]);
      await db.collection('config').doc('syncStatus').set({ problem: String(e.message || e).slice(0, 120), problemAt: new Date().toISOString(), via: 'pull' }, { merge: true });
    }
  } catch (x) { console.log('the failure-path write also failed: ' + (x.message || x)); }
  process.exitCode = 1;
});
