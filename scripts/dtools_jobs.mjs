// v11.66.0 Hourly "Send job to D-Tools" push (option 3: no bookmark click). Run by .github/workflows/dtools-jobs.yml.
//   node scripts/dtools_jobs.mjs check  -> reads the dtoolsTasks queue (Firebase Admin); writes /tmp/dtq.json and count=N to
//                                          GITHUB_OUTPUT. Jobs stuck in "sending" over 90 min become failed (check D-Tools first).
//   node scripts/dtools_jobs.mjs push   -> only when count > 0: marks them "sending", signs in to D-Tools headlessly (same
//                                          sign-in as scripts/evening_pull.mjs), captures the app's own request headers and runs
//                                          the SAME tasks() code the ASBC sync bookmark runs (read out of calendar.html, so the two
//                                          never drift apart). Results go back to the queue; failures add one Needs-action item.
// env: FIREBASE_SA, DTOOLS_EMAIL, DTOOLS_PASSWORD. D-Tools calls: docs/dtools-write-api.md.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import admin from 'firebase-admin';
import { addItems } from './inbox_lib.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const Q = '/tmp/dtq.json', MODE = process.argv[2] || 'check';
const EMAIL = process.env.DTOOLS_EMAIL || '', PASS = process.env.DTOOLS_PASSWORD || '';

function db() {
  const raw = process.env.FIREBASE_SA; if (!raw) throw new Error('FIREBASE_SA secret missing');
  const sa = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
  if (sa.private_key && !sa.private_key.includes('\n')) sa.private_key = sa.private_key.replace(/\\n/g, '\n');
  if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.cert(sa) });
  return admin.firestore();
}
const shape = x => ({ id: x.id, kind: x.kind || 'job', number: x.number || '', pname: x.pname || '', name: x.name, group: x.group || '', people: x.people || [], dates: x.dates || [], start: x.start || '09:00', end: x.end || '17:00', desc: x.desc || '', files: !!x.files, parts: !!x.parts });
const out = (k, v) => { if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`); };

async function check() {
  const d = db(), col = d.collection('dtoolsTasks'), now = Date.now();
  for (const s of (await col.where('status', '==', 'sending').get()).docs) {
    const x = s.data(); if (now - new Date(x.sendingAt || 0).getTime() < 90 * 60000) continue;
    await s.ref.set({ status: 'failed', result: { ok: false, step: 'interrupted', err: 'the hourly push stopped part-way; check the project in D-Tools before tapping Retry (the task may already exist)', at: new Date().toISOString() } }, { merge: true });
    console.log('marked interrupted:', s.id);
  }
  const T = (await col.where('status', '==', 'approved').get()).docs.map(s => ({ id: s.id, ...s.data() })).sort((a, b) => String(a.at).localeCompare(String(b.at))).slice(0, 5).map(shape);
  fs.writeFileSync(Q, JSON.stringify(T));
  console.log(`${T.length} approved job(s) waiting` + (T.length ? ': ' + T.map(x => x.name + ' / ' + (x.pname || x.number)).join('; ') : ''));
  out('count', T.length);
}

const loginForm = async page => !!(await page.locator('input[type="email"], input[placeholder*="email" i], input[type="password"]').count());
async function signIn(page) {
  const el = page.locator('input[type="email"], input[placeholder*="email" i]').first();
  await el.waitFor({ state: 'visible', timeout: 20000 }); await el.fill(EMAIL);
  await page.locator('button:has-text("Next"), button[type="submit"], input[type="submit"]').first().click({ timeout: 10000 });
  const pw = page.locator('input[type="password"]').first();
  await pw.waitFor({ state: 'visible', timeout: 20000 }); await pw.fill(PASS);
  await page.locator('button:has-text("Sign in"), button:has-text("Next"), button:has-text("Log in"), button[type="submit"], input[type="submit"]').first().click({ timeout: 10000 });
  for (let pass = 0; pass < 2; pass++) { let ok = false;
    for (const fr of page.frames()) { for (const c of [fr.getByRole('button', { name: 'Yes', exact: true }), fr.locator('text="Yes"').first()]) { try { await c.click({ timeout: 2500 }); ok = true; break; } catch (e) {} } if (ok) break; }
    if (ok) break; await page.waitForTimeout(3000); }
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await page.waitForURL(u => !String(u).includes('login.d-tools.cloud'), { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(5000);
  if (String(page.url()).includes('login.d-tools.cloud')) throw new Error('sign-in did not land in the D-Tools app');
}
async function pickAccount(page) {
  if (!String(page.url()).includes('authentication/accounts')) return;
  try { await page.locator('text="OK"').first().click({ timeout: 4000 }); } catch (e) {}
  for (let i = 0; i < 3; i++) {
    const live = page.getByText('ASBC Inc', { exact: true }).first();  // "ASBC Inc." (trial expired) is the other entry
    try { await live.click({ timeout: 5000 }); } catch (e) {}
    await page.waitForTimeout(2500);
    if (String(page.url()).includes('subscription/expired')) { await page.goto('https://d-tools.cloud/authentication/accounts', { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(2500); continue; }
    if (!String(page.url()).includes('authentication/accounts')) { await page.waitForTimeout(5000); return; }
    try { await live.locator('..').locator('button, a, [role="button"], svg, span').last().click({ timeout: 5000 }); } catch (e) {}
    await page.waitForTimeout(2500);
    if (!String(page.url()).includes('authentication/accounts') && !String(page.url()).includes('subscription/expired')) { await page.waitForTimeout(5000); return; }
  }
  throw new Error('could not pick the live ASBC Inc account');
}
function tasksSource() {  // the bookmark's own tasks() function, out of calendar.html's DT_BOOKMARK string
  const h = fs.readFileSync(path.join(ROOT, 'calendar.html'), 'utf8'), m = h.match(/const DT_BOOKMARK = ("(?:[^"\\]|\\.)*");/);
  if (!m) throw new Error('DT_BOOKMARK not found in calendar.html');
  const bm = JSON.parse(m[1]), a = bm.indexOf('const tasks=async T=>{'), b = bm.indexOf('R.push(r)}return R};', a);
  if (a < 0 || b < 0) throw new Error('tasks() not found in the bookmark');
  return bm.slice(a, b + 'R.push(r)}return R};'.length);
}

async function push() {
  const T = JSON.parse(fs.readFileSync(Q, 'utf8')); if (!T.length) return console.log('nothing to push');
  const d = db(), col = d.collection('dtoolsTasks'), src = tasksSource(), now = () => new Date().toISOString();
  for (const x of T) await col.doc(x.id).set({ status: 'sending', sendingAt: now() }, { merge: true });
  const back = async why => { for (const x of T) await col.doc(x.id).set({ status: 'approved', sendingAt: null }, { merge: true }); throw new Error(why); };
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: true });
  let TR;
  try {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    page.setDefaultTimeout(60000);
    await page.goto('https://d-tools.cloud/', { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(5000);
    try { if (await loginForm(page)) { if (!EMAIL || !PASS) throw new Error('no DTOOLS_EMAIL/DTOOLS_PASSWORD secrets'); await signIn(page); } await pickAccount(page); }
    catch (e) { await page.screenshot({ path: '/tmp/dt_fail.png', fullPage: true }).catch(() => {}); await back('D-Tools sign-in failed: ' + e.message); }
    const res = await page.evaluate(async ({ src, T }) => {
      const H = {}, o = XMLHttpRequest.prototype.setRequestHeader;
      XMLHttpRequest.prototype.setRequestHeader = function (k, v) { H[k] = v; return o.apply(this, arguments); };
      try { history.pushState({}, '', location.pathname === '/projects' ? '/dashboard/opportunities' : '/projects'); dispatchEvent(new PopStateEvent('popstate'));
        for (let i = 0; i < 30 && !H.DTToken; i++) await new Promise(r => setTimeout(r, 500)); } finally { XMLHttpRequest.prototype.setRequestHeader = o; }
      if (!H.DTToken) return { noToken: true };
      const A = 'https://api.d-tools.cloud/', h = { Authorization: H.Authorization, 'Ocp-Apim-Subscription-Key': H['Ocp-Apim-Subscription-Key'], DTToken: H.DTToken, 'Content-Type': 'application/json', Accept: 'application/json', 'Referrer-Full-URL': location.href };
      const tasks = new Function('A', 'h', src + ';return tasks;')(A, h);
      return { TR: await tasks(T) };
    }, { src, T });
    if (res.noToken) { await page.screenshot({ path: '/tmp/dt_fail.png', fullPage: true }).catch(() => {}); await back('no D-Tools session token (signed out?)'); }
    TR = res.TR;
  } finally { await browser.close().catch(() => {}); }
  const fails = [];
  for (const r of TR || []) {
    const t = T.find(x => x.id === r.id) || {};
    const result = { mode: r.mode || '', note: r.note || '', ok: !!r.ok, step: r.step || '', err: r.err || '', taskId: r.taskId || null, project: r.project || null, group: r.group || '', users: r.users || 0, notFound: r.notFound || [], files: r.files || 0, parts: r.parts || 0, partsSkipped: r.partsSkipped || 0, via: 'hourly', at: now() };
    await col.doc(r.id).set({ status: r.ok ? 'done' : 'failed', sendingAt: null, result }, { merge: true });
    console.log(`${t.kind === 'followup' ? 'Follow-up' : t.name} / ${t.pname || t.number}: ` + (r.ok && r.mode ? `follow-up (${r.mode})` : r.ok ? `created task ${r.taskId} in ${r.group}, ${r.users} user(s), ${r.files} file(s), ${r.parts} part(s)` + ((r.notFound || []).length ? `; not found: ${r.notFound.join(', ')}` : '') : `FAILED at ${r.step}: ${r.err}`));
    if (!r.ok) fails.push({ id: 'dtjob-fail-' + r.id, title: `D-Tools job not created: ${t.name} · ${t.pname || t.number}`.slice(0, 120), detail: `Failed at ${r.step}: ${r.err}.${r.taskId ? ' The task was created (id ' + r.taskId + '); check it in D-Tools before tapping Retry.' : ''} Open the Install Calendar > Send job to D-Tools to Retry or Remove it.`, project: t.pname || '', source: 'dtools', kind: 'action', url: 'https://asbcinc.github.io/LaborCalculator/calendar.html', at: now() });
  }
  for (const x of T.filter(x => !(TR || []).some(r => r.id === x.id))) await col.doc(x.id).set({ status: 'approved', sendingAt: null }, { merge: true });  // not reached this run (max 5)
  if (fails.length) await addItems(d, fails);
}

(MODE === 'push' ? push() : check()).then(() => process.exit(0)).catch(async e => {
  console.log('::error::' + e.message);
  try { await addItems(db(), [{ id: 'dtjob-run-' + new Date().toISOString().slice(0, 13), title: 'Hourly D-Tools job push failed', detail: e.message.slice(0, 500) + ' The queued jobs are still waiting; they will be tried again next hour (or use ASBC sync).', source: 'dtools', kind: 'action', url: 'https://github.com/ASBCINC/LaborCalculator/actions/workflows/dtools-jobs.yml', at: new Date().toISOString() }]); } catch (x) {}
  process.exit(1);
});
