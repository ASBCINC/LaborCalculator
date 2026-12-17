// v12.0.0 (branch cloud-takeover) Evening D-Tools calendar pull WITHOUT a laptop.
// Replaces the scheduled task that opened d-tools.cloud in a signed-in browser on the work PC.
// A headless Chromium job opens d-tools.cloud (signing in with credentials Anthony keeps in
// GitHub secrets), captures the app's own request headers exactly like the "ASBC sync"
// bookmark does, and replays the same three READ-ONLY calls the bookmark makes:
//   POST Project/api/v1/Events/GetEvents3, POST Catalog/api/v1/GlobalCalendar/getGlobalCalendar,
//   GET  Catalog/api/v1/Settings/GetCompanyHolidays?year=Y (this year and next).
// No stage writes, no task writes, no project writes: reads only.
// Output: the same {v:2, at, E, M, HO} payload the bookmark hands to calendar.html#dtsync=,
// written to RAW_OUT for scripts/calendar_import.js to import with the Firebase Admin SDK.
// Run: node scripts/evening_pull.mjs   (env: DTOOLS_EMAIL, DTOOLS_PASSWORD, RAW_OUT, DRY)
// Exit codes: 0 read ok; 2 D-Tools API read failed; 3 could not sign in / session expired.
import { chromium } from 'playwright';
import fs from 'fs';

const RAW_OUT = process.env.RAW_OUT || '/tmp/dtools_raw.json';
const EMAIL = process.env.DTOOLS_EMAIL || '';
const PASS = process.env.DTOOLS_PASSWORD || '';

const READ_JS = async () => {
  const H = {};
  const orig = XMLHttpRequest.prototype.setRequestHeader;
  XMLHttpRequest.prototype.setRequestHeader = function (k, v) { H[k] = v; return orig.apply(this, arguments); };
  try {
    history.pushState({}, '', location.pathname === '/projects' ? '/dashboard/opportunities' : '/projects');
    dispatchEvent(new PopStateEvent('popstate'));
    for (let i = 0; i < 24 && !H.DTToken; i++) await new Promise(r => setTimeout(r, 500));
  } finally { XMLHttpRequest.prototype.setRequestHeader = orig; }
  if (!H.DTToken) return { ok: false, reason: 'no DTToken captured (signed out, or the app did not fire a request)', headersSeen: Object.keys(H) };
  const h = { Authorization: H.Authorization, 'Ocp-Apim-Subscription-Key': H['Ocp-Apim-Subscription-Key'], DTToken: H.DTToken, 'Content-Type': 'application/json', Accept: 'application/json', 'Referrer-Full-URL': location.href };
  const A = 'https://api.d-tools.cloud/';
  const post = (u, b) => fetch(A + u, { method: 'POST', headers: h, body: JSON.stringify(b) }).then(r => { if (!r.ok) throw new Error(u + ' HTTP ' + r.status); return r.json(); });
  const dd = n => { const x = new Date(); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
  const F = dd(-7), T = dd(60), Y = new Date().getFullYear();
  try {
    const ev = (await post('Project/api/v1/Events/GetEvents3', { typeIds: [3, 4, 2, 1], startDate: F, endDate: T, projectIds: [], resourceIds: [], ignoreCompletedProjectEvents: false, ignoreCompletedServiceCallEvents: true, search: '' })).events || [];
    const gc = await post('Catalog/api/v1/GlobalCalendar/getGlobalCalendar', { typeIds: [1, 2], priorityIds: [], projectIds: [], startDate: F, endDate: T, search: '', userIds: [] });
    let hol = [];
    for (const y of [Y, Y + 1]) { try { hol = hol.concat(await fetch(A + 'Catalog/api/v1/Settings/GetCompanyHolidays?year=' + y, { headers: h }).then(r => r.json())); } catch (e) {} }
    const ST = { 1: 'New', 2: 'In Progress', 3: 'Completed' };
    const E = ev.map(e => { const t = e.tasks[0] || {}; return [e.projectId, e.project || e.name, e.projectNumber || '', e.client || '', e.projectStage || '', e.id, t.id || null, t.name || e.category || '', String(e.date || '').slice(0, 10), e.startTime, e.endTime, ST[t.statusId] || '', (e.resources || []).map(x => x.name), e.description || '', e.address || '']; });
    const M = (gc.meetings || []).map(m => [m.id, m.title, !!m.allDay, m.startDateTime, m.endDateTime, m.location || '', (m.resources || []).map(x => x.name)]);
    const HO = (Array.isArray(hol) ? hol : []).map(x => [String(x.date || x.holidayDate || x.startDate || '').slice(0, 10), x.name || x.title || x.description || 'Holiday']).filter(x => x[0] && x[0] !== 'Invalid Date');
    return { ok: true, raw: { v: 2, at: new Date().toISOString(), E, M, HO } };
  } catch (e) { return { ok: false, reason: 'D-Tools API read failed: ' + e.message }; }
};

// D-Tools sign-in is two steps: email first ("Enter your email address" + Next), then password.
const loginForm = async page => !!(await page.locator('input[type="email"], input[placeholder*="email" i], input[type="password"]').count());

async function signIn(page) {
  const emailSel = 'input[type="email"], input[placeholder*="email" i]';
  const el = page.locator(emailSel).first();
  await el.waitFor({ state: 'visible', timeout: 20000 });
  await el.fill(EMAIL);
  await page.locator('button:has-text("Next"), button[type="submit"], input[type="submit"]').first().click({ timeout: 10000 });
  const pw = page.locator('input[type="password"]').first();
  await pw.waitFor({ state: 'visible', timeout: 20000 });
  await pw.fill(PASS);
  await page.locator('button:has-text("Sign in"), button:has-text("Next"), button:has-text("Log in"), button[type="submit"], input[type="submit"]').first().click({ timeout: 10000 });
  // Microsoft-style "Stay signed in?" interstitial: answer Yes so the session sticks.
  // The Yes control is not always a plain button and may sit in an iframe, so try every frame.
  let answered = false;
  for (let pass = 0; pass < 2 && !answered; pass++) {
    for (const fr of page.frames()) {
      const cands = [];
      try { cands.push(fr.getByRole('button', { name: 'Yes', exact: true })); } catch (e) {}
      try { cands.push(fr.locator('text="Yes"').first()); } catch (e) {}
      for (const c of cands) { try { await c.click({ timeout: 2500 }); answered = true; break; } catch (e) {} }
      if (answered) break;
    }
    if (!answered) await page.waitForTimeout(3000);
  }
  console.log(answered ? 'answered the stay-signed-in prompt' : 'no stay-signed-in prompt seen');
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  await page.waitForURL(u => !String(u).includes('login.d-tools.cloud'), { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(5000);
  console.log('after sign-in, page URL:', page.url(), '| login form still visible:', await loginForm(page));
  if (String(page.url()).includes('login.d-tools.cloud')) {
    console.log('::error::sign-in did not land in the D-Tools app (still on the login host after the prompts)');
    await page.screenshot({ path: '/tmp/dt_fail.png', fullPage: true });
    process.exit(3);
  }
}


async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    page.setDefaultTimeout(60000);
    await page.goto('https://d-tools.cloud/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(5000);
    if (await loginForm(page)) {
      if (EMAIL && PASS) { console.log('sign-in page detected: signing in with the stored credentials'); await signIn(page); }
      else { console.log('::error::SESSION_EXPIRED: the sign-in page is showing and no DTOOLS_EMAIL/DTOOLS_PASSWORD secrets are set to sign in'); await page.screenshot({ path: '/tmp/dt_fail.png', fullPage: true }); process.exit(3); }
    }
    // After sign-in, D-Tools shows the account picker: two ASBC Inc entries, one an expired trial.
    if (String(page.url()).includes('authentication/accounts')) {
      console.log('account picker showing: picking the live account');
      try { await page.locator('text="OK"').first().click({ timeout: 4000 }); console.log('cookie banner dismissed'); } catch (e) {}
      let picked = false;
      for (let i = 0; i < 3 && !picked; i++) {
        // v11.56.0 the picker lists "ASBC Inc" (live) and "ASBC Inc." (trial expired); match the live name exactly
        const live = page.getByText('ASBC Inc', { exact: true }).first();
        try { await live.click({ timeout: 5000 }); } catch (e) {}
        await page.waitForTimeout(2500);
        if (String(page.url()).includes('subscription/expired')) { console.log('landed on the expired trial account; going back to the picker'); await page.goto('https://d-tools.cloud/authentication/accounts', { waitUntil: 'domcontentloaded', timeout: 60000 }); await page.waitForTimeout(2500); continue; }
        if (!String(page.url()).includes('authentication/accounts')) { picked = true; break; }
        const row = live.locator('..');  // the row's arrow control, if the name alone does not select
        try { await row.locator('button, a, [role="button"], svg, span').last().click({ timeout: 5000 }); } catch (e) {}
        await page.waitForTimeout(2500);
        if (String(page.url()).includes('subscription/expired')) { await page.goto('https://d-tools.cloud/authentication/accounts', { waitUntil: 'domcontentloaded', timeout: 60000 }); await page.waitForTimeout(2500); continue; }
        if (!String(page.url()).includes('authentication/accounts')) picked = true;
      }
      if (!picked) { console.log('::error::could not pick the account on the picker page'); await page.screenshot({ path: '/tmp/dt_fail.png', fullPage: true }); process.exit(3); }
      console.log('account picked, now at', page.url());
      await page.waitForTimeout(5000);
    }
    let out = null;
    for (let attempt = 1; attempt <= 2 && !out; attempt++) {
      out = await page.evaluate(READ_JS).catch(e => ({ ok: false, reason: 'page evaluate failed: ' + e.message }));
      if (out && out.ok) break;
      if (attempt === 1) {
        if (await loginForm(page)) {
          if (EMAIL && PASS) { console.log('not signed in: signing in with the stored credentials'); await signIn(page); }
          else { console.log('::error::SESSION_EXPIRED: no DTOOLS_EMAIL/DTOOLS_PASSWORD secrets are set to sign in'); await page.screenshot({ path: '/tmp/dt_fail.png', fullPage: true }); process.exit(3); }
        } else { console.log('app is up but no token yet; waiting and retrying once'); await page.waitForTimeout(8000); }
      }
    }
    if (!out || !out.ok) {
      const reason = (out && out.reason) || 'unknown failure';
      console.log('::error::' + reason);
      await page.screenshot({ path: '/tmp/dt_fail.png', fullPage: true }).catch(() => {});
      fs.writeFileSync('/tmp/dt_fail.html', await page.content().catch(() => ''));
      process.exit(reason.includes('sign-in') || reason.includes('DTToken') ? 3 : 2);
    }
    const raw = out.raw;
    fs.writeFileSync(RAW_OUT, JSON.stringify(raw));
    console.log(`read ok: ${(raw.E || []).length} events, ${(raw.M || []).length} meetings, ${(raw.HO || []).length} holidays (pulled ${raw.at})`);
    console.log('sample E row:', JSON.stringify((raw.E || [])[0] || null).slice(0, 400));
    console.log('sample M row:', JSON.stringify((raw.M || [])[0] || null).slice(0, 300));
    console.log('sample HO row:', JSON.stringify((raw.HO || [])[0] || null).slice(0, 200));
    if (process.env.DRY) console.log('DRY: payload written to ' + RAW_OUT + ' for the dry-run import print; nothing was imported');
  } finally { await browser.close().catch(() => {}); }
}
main().catch(e => { console.log('::error::' + e.stack); process.exitCode = 1; });
