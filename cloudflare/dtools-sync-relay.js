// Cloudflare Worker: "asbc-dtools-relay" (deployed as yellow-cloud-830a). Paste into the Worker's code editor.
// 1) GET  /hook/<HOOK_SECRET>  starts the "Sync D-Tools opportunities" GitHub workflow (D-Tools webhook + cron-job.org).
// 2) POST /recap  (v8.22.0) instant Teams message when an installer submits a job report.
//    The Jobs page sends {quote: <id>} with the signed-in user's Firebase ID token. The Worker reads the quote from
//    Firestore WITH THAT TOKEN (so Firestore itself proves who is calling and what they may see), builds a card and
//    posts it to the Power Automate "Send webhook alerts to a chat" flow, once for the admin and once for the rep.
//    {test: true} sends only to the admin.
// 3) POST /notify (v8.33.0) Teams messages to the techs assigned to a job, sent by an ADMIN's signed-in session (the D-Tools
//    calendar sync): {kind: 'schedule', quote, change: 'new'|'updated'} when an install is added or its days/times/techs change,
//    {kind: 'nudge', quote} at the end of an install day when no job report was submitted. The caller must be an admin in config/users.
//    v11.10.0: or the app's service account (hourly GitHub workflow: nudges, sales-rep heads-ups, {kind:'admin', title, text, url} alerts).
// Variables and Secrets (Worker > Settings):
//   GITHUB_TOKEN  fine-grained token, only ASBCINC/LaborCalculator, "Actions: Read and write"
//   HOOK_SECRET   the random string in the webhook URL
//   TEAMS_HOOK    the Power Automate webhook URL (type: Secret)
//   ADMIN_EMAIL   optional: the work address that always gets the Teams message
// 4) POST /ramp (v9.6.0) Ramp receipts + project expenses, called by the app with the signed-in user's Firebase ID token.
//    {action:'txns', from, to, email?} card charges in that window (admins/management: everyone's or one person's; others: only their own)
//    {action:'attach', txn, image, title}  uploads the receipt photo to that charge and puts the project title in front of its memo
//    {action:'ping'}                  checks the Ramp keys work (admins)
//   RAMP_CLIENT_ID / RAMP_CLIENT_SECRET  Ramp developer app "Labor Calculator" (client credentials; scopes transactions:read,
//                 receipts:read/write, memos:read/write, users:read). Nothing here can move money or change cards.
//                 (if not set: every config/users entry with role "admin")
// 6) POST /invite (v11.1.0) {email}: an admin sends a Teams message to someone on User Roles who hasn't signed up or verified yet:
//    how to sign in, verify the email, and that the email can take a few minutes, may land in Junk, and comes from
//    noreply@asbc-calculator.firebaseapp.com ("Verify your email for asbc-calculator").
// 5) /photo (v10.6.0) install photos taken in the app, kept in Workers KV (binding PHOTOS; free plan: 1 GB, 1,000 saves a day).
//    POST {action:'put', quote, image: JPEG data URL}  caller must be able to read that job in Firestore (or it is a brand-new job-<time> id)
//    POST {action:'del', k}                            the tech who took it, or an admin
//    GET  /photo/<job id>/<random id>.jpg              serves the photo; the random id makes the link unguessable (like an "anyone with the link" share)
//    GET form: /dispatch?guard=<MIRROR_GUARD>&workflow=pw-run.yml&mode=dump (same for /mirror, items_json
//    capped at 7000 chars) so a task that can only fetch a URL can reach the same routes.
// 8) POST /dispatch (v11.38.0) same guard as /mirror, generic: {guard, workflow, inputs} dispatches one
//    of the allowed workflows on main. This is how the cloud-only dashboard tasks reach GitHub Actions
//    without holding a GitHub token of their own.
// 7) POST /mirror (v11.37.0) dashboard alerts and open tasks into the "Needs action" inbox, cloud-only.
//    The hourly dashboard pipeline task (the only thing that can read the dashboard database) maps the
//    alerts and tasks into inbox items and posts them here; the worker dispatches the dashboard-inbox
//    workflow, which writes them to Firestore with the app's service account. The inbox never re-adds
//    an id, so repeats are harmless.
//    {guard: MIRROR_GUARD, items: [{id, title, detail, project, source, kind, from, url, due, at}]}
//    MIRROR_GUARD  the guard string, shared with the pipeline task (Worker > Settings > Variables)
const WORKFLOW = 'https://api.github.com/repos/ASBCINC/LaborCalculator/actions/workflows/sync-opportunities.yml/dispatches';
const FS = 'https://firestore.googleapis.com/v1/projects/asbc-calculator/databases/(default)/documents/';
const APP_ORIGIN = 'https://asbcinc.github.io';
const PHOTO_KEY = /^[\w-]{1,100}\/[0-9a-f-]{36}\.jpg$/;
const PHOTO_BASE = 'https://yellow-cloud-830a.a-ward-612.workers.dev/photo/';
const CORS = { 'Access-Control-Allow-Origin': APP_ORIGIN, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Max-Age': '86400' };

async function startSync(env, why, mode) {
  const r = await fetch(WORKFLOW, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'asbc-dtools-relay', 'Content-Type': 'application/json' },
    body: JSON.stringify(mode ? { ref: 'main', inputs: { mode } } : { ref: 'main' })
  });
  console.log('dispatch', why, r.status);
  return r.status;
}

// v14.42.0 POST /syncNow: the "Sync now" / "Update opportunities" buttons (config/users is read with the caller's own token, so
// Firebase checks the sign-in). Starts one full run; a tap within 3 minutes of another joins the run already started.
// v14.43.0 everyone on the User Roles list may start one. Limits for everyone but admins: one start every 10 minutes for the whole
// team, SYNC_EACH a day per person and SYNC_TEAM a day together (each run costs database reads and D-Tools calls).
const SYNC_EACH = 5, SYNC_TEAM = 20;
async function syncNow(request, env) {
  const json = (o, st) => new Response(JSON.stringify(o), { status: st || 200, headers: { ...CORS, 'Content-Type': 'application/json' } });
  if (request.headers.get('Origin') !== APP_ORIGIN) return json({ error: 'not allowed' }, 403);
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'please sign in again' }, 401);
  let users = {};
  try { users = (await getDoc('config/users', token)).users || {}; } catch (e) { return json({ error: 'please sign in again' }, 403); }
  const caller = jwtEmail(token), me = users[caller] || {};
  const admin = !!caller && (caller === String(env.ADMIN_EMAIL || '-').toLowerCase() || me.role === 'admin' || me.access === 'admin');
  if (!admin && !(caller && users[caller])) return json({ error: 'you are not on the ASBC Tools list' }, 403);
  const now = Date.now();
  if (env.PHOTOS) { const last = +(await env.PHOTOS.get('syncnow:last') || 0); if (now - last < 180000) return json({ ok: true, already: true, startedAt: last });
    if (!admin && now - last < 600000) return json({ error: 'someone updated it a few minutes ago. You can update again in ' + Math.ceil((600000 - (now - last)) / 60000) + ' min', limit: true }, 429); }
  const day = new Date(now).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }), kMe = 'syncnow:' + day + ':' + caller, kAll = 'syncnow:' + day + ':team';
  let nMe = 0, nAll = 0;
  if (!admin && env.PHOTOS) {
    nMe = +(await env.PHOTOS.get(kMe) || 0); nAll = +(await env.PHOTOS.get(kAll) || 0);
    if (nMe >= SYNC_EACH) return json({ error: 'you have used your ' + SYNC_EACH + ' updates for today. It still updates by itself every hour', limit: true }, 429);
    if (nAll >= SYNC_TEAM) return json({ error: 'the team has used today\'s ' + SYNC_TEAM + ' updates. It still updates by itself every hour', limit: true }, 429);
  }
  const st = await startSync(env, 'button', 'full');
  if (st !== 204) return json({ error: 'GitHub said ' + st }, 502);
  if (env.PHOTOS) await env.PHOTOS.put('syncnow:last', String(now), { expirationTtl: 3600 });
  if (!admin && env.PHOTOS) { await env.PHOTOS.put(kMe, String(nMe + 1), { expirationTtl: 172800 }); await env.PHOTOS.put(kAll, String(nAll + 1), { expirationTtl: 172800 }); }
  return json({ ok: true, startedAt: now, ...(admin ? {} : { left: SYNC_EACH - nMe - 1 }) });
}

// Firestore REST value -> plain JS
function val(v) {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(val);
  if ('mapValue' in v) return obj(v.mapValue.fields);
  return null;
}
const obj = f => Object.fromEntries(Object.entries(f || {}).map(([k, v]) => [k, val(v)]));
async function getDoc(path, token) {
  const r = await fetch(FS + path, { headers: { Authorization: 'Bearer ' + token } });
  if (!r.ok) throw new Error(path + ' ' + r.status);
  return obj((await r.json()).fields);
}

const clip = (s, n) => { s = String(s || '').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const pt = iso => { try { return new Date(iso).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch (e) { return iso || ''; } };

function buildCard(q, id, users) {
  const j = q.job || {}, p = q.project || {}, rec = j.recap || {}, so = q.signoff || {}, sk = j.signoffSkip || {};
  const name = e => ((users[e] || {}).name) || e || '';
  const job = q.label || p.customerName || 'Job';
  const status = j.jobStatus || 'status not set';
  const hours = Math.round((j.log || []).reduce((a, r) => a + (Number(r.hours) || 0), 0) * 100) / 100;
  const techs = ((q.schedule || {}).techs || []).map(name).join(', ');
  const facts = [['Status', status], ['Client', p.dtoolsClientName], ['D-Tools #', p.dtoolsOppNumber], ['Sales rep', p.salesManagerName],
    ['Submitted', (name(j.submittedBy) + ' · ' + pt(j.submittedAt)).trim()], ['Techs', techs], ['Time on site', hours ? hours + ' hrs' : '']]
    .filter(([, v]) => v).map(([title, value]) => ({ title, value: String(value) }));
  let signoff = '';
  if (so.status === 'signed') signoff = 'Client signed off: ' + (so.name || '') + (so.concerns ? ' — CLIENT CONCERNS, see report' : '');
  else if (sk.status === 'not-present') signoff = 'No client signature: client not present' + (sk.reason ? ' — ' + clip(sk.reason, 120) : '');
  else if (sk.status === 'declined') signoff = 'No client signature: client declined' + (sk.reason ? ' — ' + clip(sk.reason, 120) : '');
  else if (j.jobStatus === 'Complete') signoff = 'Client sign-off: not recorded';
  const body = [
    { type: 'TextBlock', size: 'Medium', weight: 'Bolder', wrap: true, text: (Number(j.revision) > 1 ? 'Job report updated (rev ' + j.revision + '): ' : 'Job report submitted: ') + clip(job, 80) },
    { type: 'FactSet', facts }
  ];
  const section = (label, text) => { if (String(text || '').trim()) body.push({ type: 'TextBlock', wrap: true, spacing: 'Small', text: '**' + label + ':** ' + clip(text, 400) }); };
  if (Number(j.revision) > 1) section('What changed', j.changeSummary);  // v8.24.0: tech edited and resubmitted
  section('Work completed', rec.work);
  section('Problems', rec.issues);
  section('Open items / return visit', rec.followups);
  section('Client feedback', rec.client);
  (j.extras || []).filter(x => x && (x.desc || x.hours)).forEach(x =>
    body.push({ type: 'TextBlock', wrap: true, color: 'Attention', text: 'Possible change order: ' + clip(x.desc, 160) + (x.hours ? ' (' + x.hours + ' hrs)' : '') }));
  if (signoff) body.push({ type: 'TextBlock', wrap: true, color: so.concerns ? 'Attention' : 'Default', text: signoff });
  // v10.6.0 install photos taken in the app: up to 4 thumbnails (tap for full size), the rest are in the report
  const pics = ((j.photos || {}).list || []).filter(x => x && PHOTO_KEY.test(String(x.k || '')));
  if (pics.length) {
    body.push({ type: 'TextBlock', wrap: true, spacing: 'Medium', text: '**Install photos (' + pics.length + ')**' + (pics.length > 4 ? ' · ' + (pics.length - 4) + ' more in the report' : '') });
    body.push({ type: 'ImageSet', imageSize: 'Medium', images: pics.slice(0, 4).map(x => ({ type: 'Image', url: PHOTO_BASE + x.k, altText: 'Install photo', selectAction: { type: 'Action.OpenUrl', url: PHOTO_BASE + x.k } })) });
  }
  return {
    type: 'AdaptiveCard', $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', version: '1.4', body,
    actions: [{ type: 'Action.OpenUrl', title: 'View report', url: 'https://asbcinc.github.io/LaborCalculator/jobs.html?quote=' + encodeURIComponent(id) }]
  };
}

async function postTeams(env, to, card) {
  const push = pushFromCard(env, to, card).catch(e => console.log('push', e.message));  // v11.71.0 same message as a phone alert
  const r = await fetch(env.TEAMS_HOOK, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ to, type: 'message', attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', contentUrl: null, content: card }] }) });
  await push;
  return r.status;
}
// v11.71.0 phone alerts (Firebase Cloud Messaging). Every Teams message the relay sends also goes, as a short phone
// notification, to each phone that person turned alerts on for (pushTokens/{email}.tokens, written by push.js).
// Needs the secret FCM_SA = the app's service account JSON (same as the GitHub FIREBASE_SA); without it nothing is pushed.
let SA_TOK = null;
async function saToken(env) {
  if (SA_TOK && SA_TOK.exp > Date.now() + 60000) return SA_TOK.tok;
  const sa = JSON.parse(env.FCM_SA), now = Math.floor(Date.now() / 1000);
  const enc = o => b64u(new TextEncoder().encode(JSON.stringify(o)));
  const head = enc({ alg: 'RS256', typ: 'JWT' }), claim = enc({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/datastore', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 });
  const pem = String(sa.private_key).replace(/\\n/g, '\n').replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const key = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(pem), c => c.charCodeAt(0)), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = b64u(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(head + '.' + claim)));
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + head + '.' + claim + '.' + sig });
  const j = await r.json(); if (!j.access_token) throw new Error('token ' + r.status);
  SA_TOK = { tok: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 }; return SA_TOK.tok;
}
async function pushFromCard(env, to, card) {
  if (!env.FCM_SA) return;
  const tb = (card.body || []).filter(b => b.type === 'TextBlock' && b.text), facts = ((card.body || []).find(b => b.type === 'FactSet') || {}).facts || [];
  const title = clip(String((tb[0] || {}).text || 'ASBC Tools').replace(/\*\*/g, ''), 80);
  const body = clip(String((tb[1] || {}).text || facts.slice(0, 2).map(f => f.title + ': ' + f.value).join(' · ')).replace(/\*\*/g, ''), 160);
  const url = /^https:\/\/asbcinc\.github\.io\//.test(((card.actions || [])[0] || {}).url || '') ? card.actions[0].url : 'https://asbcinc.github.io/LaborCalculator/home.html';
  return pushTo(env, to, title, body, url);
}
async function pushTo(env, email, title, body, url) {
  const tok = await saToken(env), path = 'pushTokens/' + encodeURIComponent(String(email).toLowerCase());
  const r = await fetch(FS + path, { headers: { Authorization: 'Bearer ' + tok } }); if (!r.ok) return 0;
  const tokens = (obj((await r.json()).fields).tokens || []).filter(Boolean).slice(-5), dead = [];
  for (const t of tokens) {
    const q = await fetch('https://fcm.googleapis.com/v1/projects/asbc-calculator/messages:send', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: { token: t, data: { title, body, url }, webpush: { headers: { Urgency: 'high', TTL: '86400' }, fcm_options: { link: url } } } }) });
    if (q.status === 404 || q.status === 400) dead.push(t);
  }
  if (dead.length) await fetch(FS + path + '?updateMask.fieldPaths=tokens', { method: 'PATCH', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { tokens: { arrayValue: { values: tokens.filter(t => !dead.includes(t)).map(t => ({ stringValue: t })) } } } }) }).catch(() => {});
  return tokens.length - dead.length;
}

async function recap(request, env) {
  const json = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { ...CORS, 'Content-Type': 'application/json' } });
  if (!env.TEAMS_HOOK) return json({ error: 'TEAMS_HOOK not set' }, 500);
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  let b = {}; try { b = await request.json(); } catch (e) {}
  const id = String(b.quote || '');
  if (!token || !/^[\w-]{1,100}$/.test(id)) return json({ error: 'bad request' }, 400);
  let q, users = {};
  try { q = await getDoc('quotes/' + encodeURIComponent(id), token); } catch (e) { return json({ error: 'cannot read job: ' + e.message }, 403); }
  if (!['submitted', 'closed'].includes(q.status) || !(q.job || {}).submittedAt) return json({ error: 'job not submitted' }, 409);
  try { users = (await getDoc('config/users', token)).users || {}; } catch (e) {}
  const work = e => /@(asbc\.us|asbis\.com)$/i.test(e);
  const admins = (env.ADMIN_EMAIL ? [String(env.ADMIN_EMAIL)] : Object.keys(users).filter(e => (users[e] || {}).role === 'admin'))
    .map(e => e.trim().toLowerCase()).filter(work);
  if (!admins.length) return json({ error: 'no admin recipient' }, 500);
  const card = buildCard(q, id, users);
  const repName = (q.project || {}).salesManagerName || '';
  const repEmail = (Object.keys(users).find(e => (users[e] || {}).name === repName) || '').toLowerCase();
  const sent = {};
  for (const a of admins) sent['admin' + (admins.length > 1 ? admins.indexOf(a) + 1 : '')] = await postTeams(env, a, card);
  if (!b.test && work(repEmail) && !admins.includes(repEmail)) sent.rep = await postTeams(env, repEmail, card);
  else if (!b.test) sent.rep = repEmail ? 'skipped (same as admin or not a work address)' : 'skipped (rep not found in users list)';
  // v9.10.0 completed jobs also go to the store's manager (config/settings.completionNotify: store name -> work email); v10.9.7 + the store's director
  if (!b.test && (q.job || {}).jobStatus === 'Complete') { let cn = {}; try { cn = (await getDoc('config/settings', token)).completionNotify || {}; } catch (e) {}
    const tn = ((q.schedule || {}).techs || []).map(e => String((users[e] || {}).name || e).split(/[\s@.]/)[0].toLowerCase());
    let store = (users[repEmail] || {}).store || ''; if (!store || store === 'none') store = tn.some(n => ['joseph', 'eugene'].includes(n)) ? 'San Francisco' : tn.some(n => ['ivan', 'mina'].includes(n)) ? 'West Hollywood' : '';
    const to = String(cn[store] || '').trim().toLowerCase();
    if (work(to) && !admins.includes(to) && to !== repEmail) sent.store = await postTeams(env, to, card); else sent.store = to ? 'skipped (same person)' : 'no store manager for ' + (store || 'unknown store');
    // v10.9.7 also the store director(s) for that store (User Roles: access "director" + store)
    let cd = {}; try { cd = (await getDoc('config/settings', token)).completionDirectors || {}; } catch (e) {}  // extra store -> director(s), e.g. Costa Mesa -> Troy Ikeda
    const dirs = [...new Set(Object.keys(users).filter(e => ['director', 'assistant'].includes((users[e] || {}).access) && (users[e] || {}).store === store)
      .concat([].concat(cd[store] || [])).map(e => String(e).trim().toLowerCase()))].filter(work);
    for (const d of dirs) sent['director ' + d.split('@')[0]] = (admins.includes(d) || d === repEmail || d === to) ? 'skipped (already sent)' : await postTeams(env, d, card);
    if (!dirs.length) sent.director = 'no director for ' + (store || 'unknown store'); }
  if (env.SP_HOOK && !b.test) { try { sent.sharepoint = await spSaveRecap(env, q, id, users); } catch (e) { sent.sharepoint = 'error: ' + e.message; } }  // v11.52.0
  console.log('recap', id, JSON.stringify(sent));
  return json({ ok: true, sent });
}

const t12 = v => { if (!v) return ''; const [h, m] = String(v).split(':').map(Number); return ((h % 12) || 12) + ':' + String(m).padStart(2, '0') + (h < 12 ? ' AM' : ' PM'); };
const dayTxt = d => { try { return new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }); } catch (e) { return d; } };
function scheduleLines(sc) {
  return (sc.dates || []).map(d => { const w = (sc.times || {})[d] || (!sc.times || !Object.keys(sc.times).length ? sc : null);
    return dayTxt(d) + (w && w.start ? ' · ' + t12(w.start) + (w.end ? '–' + t12(w.end) : '') : ' · all day'); }).join('\n');
}
// v11.10.0 the hourly GitHub workflow calls /notify with an OAuth token for the app's own service account (FIREBASE_SA).
// Google's tokeninfo proves the token is genuine and whose it is; only a service account of the asbc-calculator project passes.
async function saCaller(token) {
  if (!token || token.split('.').length === 3) return '';
  try { const r = await fetch('https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(token)); if (!r.ok) return '';
    const j = await r.json(), e = String(j.email || '').toLowerCase();
    return /@asbc-calculator\.iam\.gserviceaccount\.com$/.test(e) && String(j.email_verified) !== 'false' && Number(j.expires_in) > 0 ? e : ''; } catch (e) { return ''; }
}
// v11.23.0 Store Sales Calendar messages. The message is built here from Firestore (read with the CALLER's token), never
// from text the caller sends, and only goes to the people the request concerns:
//   {kind:'shift', req}: pending swap -> the coworker; pending day off -> the store's directors; accepted swap -> the requester
//   and the directors (FYI); approved / denied day off -> the requester; declined swap -> the requester.
//   {kind:'shiftWeek', store, week}: the store's director (or an admin) tells the store's staff the week's schedule is ready.
const STORE_URL = 'https://asbcinc.github.io/LaborCalculator/store-calendar.html';
// v11.50.0 Approve in Teams. When env.APPROVAL_HOOK is set (Power Automate: "When an HTTP request is received" -> "Post adaptive card
// and wait for a response" -> HTTP POST the answer to /decide), requests that need a decision arrive as cards with buttons.
// The card carries a signed reference (HMAC with HOOK_SECRET: kind, id, the person it was sent to, expiry), so /decide only
// accepts an answer from that person, for that request. The decision itself is applied by the apply-decision GitHub workflow
// (service account), which re-checks permissions and the request's status, then sends the usual Teams messages.
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function hmac(env, text) { const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.HOOK_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(text))); }
async function signRef(env, o) { const body = b64u(new TextEncoder().encode(JSON.stringify(o))); return body + '.' + await hmac(env, body); }
async function readRef(env, ref) {
  const [body, sig] = String(ref || '').split('.'); if (!body || !sig || !env.HOOK_SECRET || sig !== await hmac(env, body)) return null;
  try { const o = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(body.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)))); return o.exp > Date.now() ? o : null; } catch (e) { return null; }
}
async function postApproval(env, to, card, k, id, labels, buttons) {
  if (!env.APPROVAL_HOOK || !env.HOOK_SECRET) return postTeams(env, to, card);
  const ref = await signRef(env, { k, id, to: String(to).toLowerCase(), exp: Date.now() + 30 * 864e5 });
  const c = JSON.parse(JSON.stringify(card));
  c.body.push({ type: 'Input.Text', id: 'reason', isMultiline: true, maxLength: 300, placeholder: 'Note or reason (optional)' });
  c.actions = (buttons ? buttons.map(bt => ({ type: 'Action.Submit', title: bt.title, data: { decision: bt.decision, ref } }))
    : [{ type: 'Action.Submit', title: labels[0], style: 'positive', data: { decision: 'approved', ref } }, { type: 'Action.Submit', title: labels[1], style: 'destructive', data: { decision: 'denied', ref } }]).concat(c.actions || []);
  try { const r = await fetch(env.APPROVAL_HOOK, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to, card: JSON.stringify(c) }) });
    if (r.status >= 200 && r.status < 300) return r.status; } catch (e) {}
  return postTeams(env, to, card);
}
async function decide(request, env) {
  const json = (o, st) => new Response(JSON.stringify(o), { status: st || 200, headers: { 'Content-Type': 'application/json' } });
  let b = {}; try { b = await request.json(); } catch (e) {}
  // the flow posts the whole Teams response: {data: {decision, ref, reason}, responder: {email, userPrincipalName}}; a flat {ref, decision, reason, responder} also works
  const data = b.data || b, rs = b.responder && typeof b.responder === 'object' ? (b.responder.email || b.responder.userPrincipalName) : b.responder;
  b = { ref: data.ref, decision: data.decision, reason: data.reason, responder: rs };
  const ref = await readRef(env, b.ref), who = String(b.responder || '').trim().toLowerCase(), d = String(b.decision || '');
  if (!ref) return json({ error: 'expired or invalid card' }, 403);
  if (!who || who !== ref.to) return json({ error: 'this card was sent to someone else' }, 403);
  if (ref.k === 'ramp') return rampTagged(env, ref, d, String(b.reason || ''), who, json);  // v11.52.0
  if (!['approved', 'denied'].includes(d)) return json({ error: 'bad decision' }, 400);
  if (env.PHOTOS) { const k = 'dec:' + ref.k + ':' + ref.id; if (await env.PHOTOS.get(k)) return json({ ok: true, note: 'already decided' }); await env.PHOTOS.put(k, who + ' ' + d, { expirationTtl: 60 * 60 * 24 * 40 }); }
  const st = await dispatchGuarded(env, 'apply-decision.yml', { kind: ref.k, id: String(ref.id), decision: d, reason: String(b.reason || '').slice(0, 300), responder: who });
  return st === 204 ? json({ ok: true }) : json({ error: 'GitHub said ' + st }, 502);
}
async function notifyShift(token, b, env, json, sa) {
  if (!token) return json({ error: 'bad request' }, 400);
  let users = {}; try { users = (await getDoc('config/users', token)).users || {}; } catch (e) { return json({ error: 'cannot read users: ' + e.message }, 403); }
  let caller = jwtEmail(token), me = users[caller] || {}, isAdmin = (env.ADMIN_EMAIL && caller === String(env.ADMIN_EMAIL).toLowerCase()) || me.role === 'admin' || me.access === 'admin';
  if (!sa && !users[caller] && !isAdmin) return json({ error: 'not approved' }, 403);
  if (sa && b.kind === 'shiftWeek') return json({ error: 'not for the service account' }, 403);
  let approve = null;  // v11.50.0 set for requests that need a decision
  const work = e => /@(asbc\.us|asbis\.com)$/i.test(e || '');
  const nm = e => (users[e] || {}).name || e;
  const dirs = store => Object.keys(users).filter(e => ['director', 'assistant'].includes((users[e] || {}).access) && (users[e] || {}).store === store);
  const day = d => { try { return new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }); } catch (e) { return d; } };
  let to = [], title = '', lines = [], url = STORE_URL;
  if (b.kind === 'shiftWeek') {
    const store = String(b.store || ''), week = String(b.week || '');
    if (!isAdmin && !(['director', 'assistant'].includes(me.access) && me.store === store)) return json({ error: 'store director only' }, 403);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) return json({ error: 'bad week' }, 400);
    to = Object.keys(users).filter(e => (users[e] || {}).store === store && e !== caller);
    title = store + ' schedule is ready: week of ' + day(week);
    lines = [nm(caller) + ' published the store schedule for the week of ' + day(week) + '. Open it to see your shifts.'];
    url = STORE_URL + '?store=' + encodeURIComponent(store) + '&week=' + week;
  } else {
    const id = String(b.req || ''); if (!/^[\w-]{1,100}$/.test(id)) return json({ error: 'bad request' }, 400);
    let r; try { r = await getDoc('shiftRequests/' + id, token); } catch (e) { return json({ error: 'cannot read request: ' + e.message }, 403); }
    if (sa) { if (!['approved', 'denied'].includes(r.status)) return json({ error: 'nothing to send' }, 400); caller = String(r.decidedBy || '').toLowerCase(); me = users[caller] || {}; isAdmin = true; }  // v11.50.0 decision made in Teams
    const when = (r.dates || []).map(day).join(', ') || day(r.date || '');
    if (r.status === 'pending' && caller === r.from && ['off', 'move'].includes(r.kind)) approve = { k: 'shift', id };
    if (r.kind === 'swap') {
      const ret = r.dateB ? ' for your shift on ' + day(r.dateB) : ' (cover, nothing in return)';
      if (r.status === 'pending' && caller === r.from) { to = [r.to]; title = 'Shift swap request from ' + nm(r.from); lines = [nm(r.from) + ' asks you to take their shift on ' + day(r.date) + (r.timeA ? ' (' + r.timeA + ')' : '') + ret + '.', r.note ? 'Note: ' + r.note : '']; }
      else if (r.status === 'accepted' && caller === r.to) { to = [r.from].concat(dirs(r.store)); title = 'Shift swap done: ' + nm(r.from) + ' ↔ ' + nm(r.to); lines = [nm(r.to) + ' took ' + nm(r.from) + "'s shift on " + day(r.date) + (r.dateB ? ', and ' + nm(r.from) + ' took theirs on ' + day(r.dateB) : '') + '. The schedule is updated.']; }
      else if (r.status === 'declined' && caller === r.to) { to = [r.from]; title = 'Shift swap declined by ' + nm(r.to); lines = [nm(r.to) + " can't take your shift on " + day(r.date) + '.']; }
    } else if (r.kind === 'move') {
      // v11.44.0 move my own shift to another day (no trade): pending -> the store's director(s) (a director's own -> admins); decision -> the requester
      const admins = (env.ADMIN_EMAIL ? [String(env.ADMIN_EMAIL)] : Object.keys(users).filter(e => (users[e] || {}).role === 'admin')).map(e => e.trim().toLowerCase());
      const mv = day(r.date) + (r.timeA ? ' (' + r.timeA + ')' : '') + ' to ' + day(r.dateB) + (r.timeB ? ' (' + r.timeB + ')' : '');
      if (r.status === 'pending' && caller === r.from) { to = dirs(r.store).filter(e => e !== r.from); if (!to.length) to = admins; title = 'Shift move request from ' + nm(r.from); lines = [nm(r.from) + ' (' + r.store + ') asks to move their shift from ' + mv + '. No coworker trade needed.', r.note ? 'Reason: ' + r.note : '', 'Open the store calendar to approve or deny it.']; url = STORE_URL + '?store=' + encodeURIComponent(r.store); }
      else if (['approved', 'denied'].includes(r.status) && (isAdmin || (['director', 'assistant'].includes(me.access) && me.store === r.store))) { to = [r.from]; title = 'Shift move ' + r.status + ': ' + day(r.date) + ' → ' + day(r.dateB); lines = [nm(caller) + ' ' + r.status + ' moving your shift from ' + mv + '.' + (r.status === 'approved' ? ' The schedule is updated.' : ''), r.reply ? 'Reply: ' + r.reply : '']; url = STORE_URL + '?store=' + encodeURIComponent(r.store) + '&week=' + (r.dateB || ''); }
    } else if (r.kind === 'off') {
      // v11.24.0 time off for everyone: Vacation or Sick. Goes to the requester's store director(s); no store, or a director's own request, goes to the admin(s).
      const tl = ({ sick: 'Sick', holiday: 'Holiday', personal: 'Personal', off: 'Day off', bereavement: 'Bereavement', jury: 'Jury duty' })[r.type] || 'Vacation';  // v11.45.0
      const admins = (env.ADMIN_EMAIL ? [String(env.ADMIN_EMAIL)] : Object.keys(users).filter(e => (users[e] || {}).role === 'admin')).map(e => e.trim().toLowerCase());
      if (r.status === 'pending' && caller === r.from) { to = r.store ? dirs(r.store).filter(e => e !== r.from) : []; if (!to.length) to = admins;  /* v11.51.0 a director's request goes to the assistant(s) */ title = tl + ' time off request from ' + nm(r.from); lines = [nm(r.from) + (r.store ? ' (' + r.store + ')' : '') + ' asks for ' + tl.toLowerCase() + ' time off: ' + when + '.', r.note ? 'Note: ' + r.note : '', 'Open the store calendar to approve or deny it.']; url = STORE_URL + (r.store ? '?store=' + encodeURIComponent(r.store) : ''); }
      else if (['approved', 'denied'].includes(r.status) && (isAdmin || (['director', 'assistant'].includes(me.access) && r.store && me.store === r.store))) { to = [r.from]; title = tl + ' time off ' + r.status + ': ' + when; lines = [r.enteredBy ? nm(caller) + ' added ' + tl.toLowerCase() + ' time off for you on the store calendar: ' + when + '.' + (r.note ? ' ' + r.note : '') : nm(caller) + ' ' + r.status + ' your ' + tl.toLowerCase() + ' time off request for ' + when + '.', r.reply ? 'Reply: ' + r.reply : '']; }
    }
    if (!to.length) return json({ error: 'nothing to send for this request' }, 400);
  }
  to = [...new Set(to.map(e => String(e).toLowerCase()))].filter(work);
  if (!to.length) return json({ ok: true, sent: {}, note: 'no recipients' });
  const card = { type: 'AdaptiveCard', $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', version: '1.4',
    body: [{ type: 'TextBlock', size: 'Medium', weight: 'Bolder', wrap: true, text: clip(title, 140) }].concat(lines.filter(Boolean).map(t => ({ type: 'TextBlock', wrap: true, text: clip(t, 400) }))),
    actions: [{ type: 'Action.OpenUrl', title: 'Open store calendar', url }] };
  const sent = {}; for (const t of to.slice(0, 25)) sent[t] = approve ? await postApproval(env, t, card, approve.k, approve.id, ['Approve', 'Deny']) : await postTeams(env, t, card);
  console.log('notify shift', b.kind, JSON.stringify(sent));
  return json({ ok: true, sent });
}
// v11.42.0 Install Calendar "Request Team Scheduling": a new hold request goes to the admin(s) and the team's scheduler
// (LA Team: Ivan, SF Team: Eugene). Built from the Firestore doc read with the CALLER's token; only its author can send it, once.
const TEAM_SCHED = { LA: ['ivan', 'mina'], SF: ['eugene', 'joseph'] } /* v14.37.0 the whole team is told about requests: every installer can approve */, TEAM_LBL = { LA: 'LA Team', SF: 'SF Team' };
// v13.3.0 "Schedule job" requests (Firestore dtoolsTasks, status requested): anyone can ask; Anthony, Ivan or Eugene approves on the calendar.
// schedReq -> Teams card to the admin(s) plus the scheduler of each team in the request (Ivan for LA techs, Eugene for SF; both if neither).
// schedReqDone -> the requester, once it was approved (on the calendar) or declined. Once each per request (KV).
const SR_TEAM = { ivan: 'LA', mina: 'LA', joseph: 'SF', eugene: 'SF' };
function srCard(title, facts, text, date) {
  return { type: 'AdaptiveCard', $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', version: '1.4',
    body: [{ type: 'TextBlock', size: 'Medium', weight: 'Bolder', wrap: true, text: clip(title, 140) }, { type: 'FactSet', facts }].concat(text ? [{ type: 'TextBlock', wrap: true, text: clip(text, 800) }] : []),
    actions: [{ type: 'Action.OpenUrl', title: 'Open install calendar', url: 'https://asbcinc.github.io/LaborCalculator/calendar.html' + (date ? '?date=' + encodeURIComponent(date) : '') }] };
}
function srFacts(r, users) {
  const ds = (Array.isArray(r.dates) ? r.dates : []).slice().sort();
  const when = (ds.length > 1 ? dayTxt(ds[0]) + ' – ' + dayTxt(ds[ds.length - 1]) + ' (' + ds.length + ' days)' : dayTxt(ds[0] || '')) + (r.start ? ' · ' + t12(r.start) + (r.end ? '–' + t12(r.end) : '') : '');
  return [{ title: 'Project', value: clip((r.number ? r.number + ' — ' : '') + (r.pname || ''), 120) }, { title: 'Visit', value: clip(r.kind === 'followup' ? 'Warranty repair' : r.name || 'Job', 80) },
    { title: 'When', value: clip(when, 200) }, { title: 'Technicians', value: clip((r.people || []).join(', ') || 'Not picked', 120) }, { title: 'Requested by', value: clip((users[r.by] || {}).name || r.byName || r.by, 80) }];
}
async function notifySchedReq(token, b, env, json, done) {
  const id = String(b.req || '');
  if (!token || !/^[\w-]{1,100}$/.test(id)) return json({ error: 'bad request' }, 400);
  let users = {}, r;
  try { users = (await getDoc('config/users', token)).users || {}; r = await getDoc('dtoolsTasks/' + id, token); } catch (e) { return json({ error: 'cannot read request: ' + e.message }, 403); }
  const caller = jwtEmail(token), work = e => /@(asbc\.us|asbis\.com)$/i.test(e || '');
  const admins = (env.ADMIN_EMAIL ? [String(env.ADMIN_EMAIL)] : Object.keys(users).filter(e => (users[e] || {}).role === 'admin')).map(e => e.trim().toLowerCase());
  if (!done) {
    if (r.by !== caller || r.status !== 'requested') return json({ error: 'nothing to send for this request' }, 400);
    if (env.PHOTOS) { const k = 'sr:' + id; if (await env.PHOTOS.get(k)) return json({ ok: true, sent: {}, note: 'already sent' }); await env.PHOTOS.put(k, '1', { expirationTtl: 60 * 60 * 24 * 120 }); }
    let teams = [...new Set((r.people || []).map(n => SR_TEAM[String(n || '').trim().split(/\s+/)[0].toLowerCase()]).filter(Boolean))]; if (!teams.length) teams = ['LA', 'SF'];
    const sched = Object.keys(users).filter(e => teams.some(t => TEAM_SCHED[t].includes(String((users[e] || {}).name || '').trim().split(/\s+/)[0].toLowerCase()))).map(e => e.toLowerCase());
    const to = [...new Set(admins.concat(sched))].filter(e => work(e) && e !== caller);
    const card = srCard('Schedule request: ' + (r.pname || r.number || 'job'), srFacts(r, users), (r.desc ? r.desc + '\n\n' : '') + 'It shows as pending on the Install Calendar. Approve or decline it there (Schedule job).', (r.dates || [])[0]);
    const sent = {}; for (const t of to.slice(0, 10)) sent[t] = await postTeams(env, t, card);
    console.log('notify schedReq', id, JSON.stringify(sent)); return json({ ok: true, sent });
  }
  if (!['done', 'declined'].includes(r.status) || !r.decidedBy || r.decidedBy !== caller) return json({ error: 'nothing to send for this request' }, 400);
  if (env.PHOTOS) { const k = 'srd:' + id; if (await env.PHOTOS.get(k)) return json({ ok: true, sent: {}, note: 'already sent' }); await env.PHOTOS.put(k, '1', { expirationTtl: 60 * 60 * 24 * 120 }); }
  const to = [String(r.by || '').toLowerCase()].filter(e => work(e) && e !== caller);
  if (!to.length) return json({ ok: true, sent: {}, note: 'no recipients' });
  const ok = r.status === 'done', who = (users[caller] || {}).name || caller;
  const card = srCard((ok ? 'Approved: ' : 'Declined: ') + (r.pname || r.number || 'job'), srFacts(r, users), ok ? who + ' approved it. It is on the Install Calendar.' : who + ' declined it.' + (r.reply ? ' ' + r.reply : ''), (r.dates || [])[0]);
  const sent = {}; for (const t of to) sent[t] = await postTeams(env, t, card);
  console.log('notify schedReqDone', id, JSON.stringify(sent)); return json({ ok: true, sent });
}
async function notifyTeamReq(token, b, env, json) {
  const id = String(b.req || '');
  if (!token || !/^[\w-]{1,100}$/.test(id)) return json({ error: 'bad request' }, 400);
  let users = {}, r;
  try { users = (await getDoc('config/users', token)).users || {}; r = await getDoc('teamRequests/' + id, token); } catch (e) { return json({ error: 'cannot read request: ' + e.message }, 403); }
  if (r.by !== jwtEmail(token) || r.status !== 'hold' || !TEAM_SCHED[r.team]) return json({ error: 'nothing to send for this request' }, 400);
  if (env.PHOTOS) { const k = 'tr:' + id; if (await env.PHOTOS.get(k)) return json({ ok: true, sent: {}, note: 'already sent' }); await env.PHOTOS.put(k, '1', { expirationTtl: 60 * 60 * 24 * 120 }); }
  const work = e => /@(asbc\.us|asbis\.com)$/i.test(e || '');
  const admins = (env.ADMIN_EMAIL ? [String(env.ADMIN_EMAIL)] : Object.keys(users).filter(e => (users[e] || {}).role === 'admin')).map(e => e.trim().toLowerCase());
  const sched = Object.keys(users).filter(e => TEAM_SCHED[r.team].includes(String((users[e] || {}).name || '').trim().split(/\s+/)[0].toLowerCase())).map(e => e.toLowerCase());
  const to = [...new Set(admins.concat(sched))].filter(work);
  if (!to.length) return json({ ok: true, sent: {}, note: 'no recipients' });
  const rds = (Array.isArray(r.dates) && r.dates.length ? r.dates : [r.date]).slice().sort();  // v11.48.0 several days
  const when = (rds.length > 1 ? dayTxt(rds[0]) + ' – ' + dayTxt(rds[rds.length - 1]) + ' (' + rds.length + ' days: ' + rds.map(dayTxt).join(', ') + ')' : dayTxt(rds[0])) + (r.start ? ' · ' + t12(r.start) + (r.end ? '–' + t12(r.end) : '') : '');
  const techs = Array.isArray(r.techs) && r.techs.length ? r.techs.join(', ') : 'Anyone on the team';
  const card = { type: 'AdaptiveCard', $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', version: '1.4',
    body: [{ type: 'TextBlock', size: 'Medium', weight: 'Bolder', wrap: true, text: clip('Team scheduling request: ' + r.type + ' · ' + TEAM_LBL[r.team], 140) },
      { type: 'FactSet', facts: [{ title: 'Team', value: TEAM_LBL[r.team] }].concat(r.project && r.project.name ? [{ title: r.project.kind === 'opportunity' ? 'Opportunity' : 'Project', value: clip((r.project.number ? r.project.number + ' — ' : '') + r.project.name + (r.project.client ? ' (' + r.project.client + ')' : ''), 140) }] : []).concat([{ title: 'Technicians', value: clip(techs, 80) }, { title: 'Type', value: clip(r.type, 40) }, { title: 'When', value: clip(when, 400) },
        { title: 'Requested by', value: clip((users[r.by] || {}).name || r.byName || r.by, 80) }].concat(r.site && r.site.address ? [{ title: 'Site', value: clip(r.site.address, 200) }] : [])
          .concat(r.site && (r.site.name || r.site.phone || r.site.email) ? [{ title: 'Client contact', value: clip([r.site.name, r.site.phone, r.site.email].filter(Boolean).join(' · '), 200) }] : [])) },  // v14.6.0
      { type: 'TextBlock', wrap: true, text: clip(r.details, 1000) },
      { type: 'TextBlock', wrap: true, isSubtle: true, text: 'The date is on hold (yellow) on the Install Calendar until it is marked scheduled.' }],
    actions: [{ type: 'Action.OpenUrl', title: 'Open install calendar', url: 'https://asbcinc.github.io/LaborCalculator/calendar.html?date=' + encodeURIComponent(r.date) }] };
  const sent = {}; for (const t of to.slice(0, 10)) sent[t] = await postApproval(env, t, card, 'team', id, ['Mark scheduled', 'Decline']);
  console.log('notify teamReq', id, JSON.stringify(sent));
  return json({ ok: true, sent });
}
// v11.43.0 a hold was scheduled (by the hourly D-Tools check, as the service account, or by someone tapping "Scheduled" /
// "Cancel" on the calendar): tell everyone involved (requester, admin(s), the team's scheduler), except whoever did it. Once per request.
async function notifyTeamReqDone(token, b, env, json) {
  const id = String(b.req || '');
  if (!token || !/^[\w-]{1,100}$/.test(id)) return json({ error: 'bad request' }, 400);
  const sa = await saCaller(token), caller = sa ? '' : jwtEmail(token);
  let users = {}, r;
  try { users = (await getDoc('config/users', token)).users || {}; r = await getDoc('teamRequests/' + id, token); } catch (e) { return json({ error: 'cannot read request: ' + e.message }, 403); }
  if (!['scheduled', 'cancelled'].includes(r.status) || !TEAM_SCHED[r.team] || !(sa ? !!r.closedBy : r.closedBy === caller)) return json({ error: 'nothing to send for this request' }, 400);
  if (env.PHOTOS) { const k = 'trd:' + id; if (await env.PHOTOS.get(k)) return json({ ok: true, sent: {}, note: 'already sent' }); await env.PHOTOS.put(k, '1', { expirationTtl: 60 * 60 * 24 * 120 }); }
  const work = e => /@(asbc\.us|asbis\.com)$/i.test(e || ''), nm = e => (users[e] || {}).name || e;
  const admins = (env.ADMIN_EMAIL ? [String(env.ADMIN_EMAIL)] : Object.keys(users).filter(e => (users[e] || {}).role === 'admin')).map(e => e.trim().toLowerCase());
  const sched = Object.keys(users).filter(e => TEAM_SCHED[r.team].includes(String((users[e] || {}).name || '').trim().split(/\s+/)[0].toLowerCase())).map(e => e.toLowerCase());
  const closer = String(r.closedBy || '').toLowerCase();
  const to = [...new Set([String(r.by || '').toLowerCase()].concat(admins, sched))].filter(e => work(e) && e !== caller && e !== closer);
  if (!to.length) return json({ ok: true, sent: {}, note: 'no recipients' });
  const rds = (Array.isArray(r.dates) && r.dates.length ? r.dates : [r.date]).slice().sort();
  const when = (rds.length > 1 ? dayTxt(rds[0]) + ' – ' + dayTxt(rds[rds.length - 1]) + ' (' + rds.length + ' days)' : dayTxt(rds[0])) + (r.start ? ' · ' + t12(r.start) + (r.end ? '–' + t12(r.end) : '') : '') + (Array.isArray(r.techs) && r.techs.length ? ' · ' + r.techs.join(', ') : '');
  const done = r.status === 'scheduled', what = r.type + ' · ' + TEAM_LBL[r.team];
  const how = sa && r.closedBy === 'D-Tools' ? 'D-Tools now has it on the calendar' + (r.event ? ': ' + r.event : '') + '. The hold is cleared.'
    : sa ? nm(closer) + (done ? ' marked it scheduled in Teams. The hold is cleared.' : ' declined it in Teams' + (r.reply ? ': ' + r.reply : '') + '. The hold is cleared.')
    : done ? nm(caller) + ' marked it scheduled. The hold is cleared.' : nm(caller) + ' cancelled the request. The hold is cleared.';
  const card = { type: 'AdaptiveCard', $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', version: '1.4',
    body: [{ type: 'TextBlock', size: 'Medium', weight: 'Bolder', wrap: true, text: clip((done ? 'Team request scheduled: ' : 'Team request cancelled: ') + what, 140) },
      { type: 'FactSet', facts: [{ title: 'When', value: when }, { title: 'Requested by', value: clip(nm(r.by) || r.byName, 80) }] },
      { type: 'TextBlock', wrap: true, text: clip(how, 300) }, { type: 'TextBlock', wrap: true, isSubtle: true, text: clip(r.details, 400) }],
    actions: [{ type: 'Action.OpenUrl', title: 'Open install calendar', url: 'https://asbcinc.github.io/LaborCalculator/calendar.html?date=' + encodeURIComponent(r.date) }] };
  const sent = {}; for (const t of to.slice(0, 10)) sent[t] = await postTeams(env, t, card);
  console.log('notify teamReqDone', id, JSON.stringify(sent));
  return json({ ok: true, sent });
}
// v11.47.0 POST /clientEmail {quote, kind: 'confirm'|'update', to?, note?, preview?}: the client's appointment email for a scheduled job.
// Built here from Firestore (read with the CALLER's token), never from text the caller sends (except an optional short note and
// a corrected client address). Who may send: admins, management, store directors/assistants, and the job's own sales rep.
// CC: the sales rep, the admin(s) and the assigned installers; Reply-To: the sales rep. Delivery: env.CLIENT_MAIL_HOOK, a Power
// Automate flow ("When an HTTP request is received" -> "Send an email from a shared mailbox (V2)") so it goes out from the shared mailbox.
// preview:true returns {to, cc, subject, html} without sending.
const esch = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function prepList(names) {
  const t = (names || []).join(' ').toLowerCase(), out = [];
  if (/oled|beovision|\btv\b|contour|harmony|theatre|lg /.test(t)) out.push('The TV location is final, with power (and network if possible) at the TV.');
  if (/beolab|speaker|shape|celestial|in-wall|in-ceiling/.test(t)) out.push('Speaker locations are clear, with power near each powered speaker.');
  if (/eero|unifi|ubiquiti|switch|router|network|access point|poe/.test(t)) out.push('Your internet service is live, and the modem/router is easy to reach.');
  if (/motoriz|lift|mount/.test(t)) out.push('The wall or surface for any mount has been approved by you.');
  return out.concat([
    'Your Wi-Fi network name and password are ready for our technicians.',
    'If we are setting up streaming services or apps (e.g. Spotify, Apple Music, Netflix, YouTube), please have those account logins and passwords available.',
    'Pets are secured away from the installation area for the whole appointment.',
    'The installation area is clear of furniture, decor and valuables, with access to outlets and the equipment location.',
    'Someone who can make decisions is home for the whole appointment.',
    'Gate codes, parking and building access are arranged.',
    'There is a clear path for delivery and packaging removal.']);
}
async function clientEmail(request, env) {
  const json = (o, st) => new Response(JSON.stringify(o), { status: st || 200, headers: { ...CORS, 'Content-Type': 'application/json' } });
  if (request.headers.get('Origin') !== APP_ORIGIN && request.headers.get('X-ASBC-Job') !== 'reminder') return json({ error: 'not allowed' }, 403);  // v14.14.0 the daily job (service account, checked below)
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  let b = {}; try { b = await request.json(); } catch (e) {}
  const id = String(b.quote || ''), evId = String(b.event || ''), kind = b.kind === 'update' ? 'update' : b.kind === 'reminder' ? 'reminder' : b.kind === 'omw' ? 'omw' : 'confirm';  // v14.18.0 omw: the crew is on the way  // v14.14.0 reminder: the day before, sent by the daily job  // v11.53.0 thank-you/survey removed
  if (!token || !(/^[\w-]{1,100}$/.test(id) || /^[\w.:-]{1,120}$/.test(evId))) return json({ error: 'bad request' }, 400);
  let users = {};
  try { users = (await getDoc('config/users', token)).users || {}; } catch (e) { return json({ error: 'cannot read users: ' + e.message }, 403); }
  const sa = kind === 'reminder' && id ? await saCaller(token) : '';  // v14.14.0 only the service account sends reminders
  if (kind === 'reminder' && !sa) return json({ error: 'reminders are sent by the daily job' }, 403);
  const caller = sa || jwtEmail(token), me = users[caller] || {}, fold = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const byName = n => (Object.keys(users).find(e => fold((users[e] || {}).name) === fold(n)) || '').toLowerCase();
  const byFirst = n => { const f = String(n || '').trim().split(/\s+/)[0].toLowerCase(); return (Object.keys(users).find(e => String((users[e] || {}).name || '').trim().split(/\s+/)[0].toLowerCase() === f) || '').toLowerCase(); };
  // J = one shape for both sources: dates, start per date, address, crew names/emails, client, contact, rep, product names
  let J;
  if (id) {
    let q; try { q = await getDoc('quotes/' + encodeURIComponent(id), token); } catch (e) { return json({ error: 'cannot read job: ' + e.message }, 403); }
    const pr = q.project || {}, sc = q.schedule || {};
    const st = d => { const w = (sc.times || {})[d] || (!sc.times || !Object.keys(sc.times).length ? sc : null); return w && w.start ? String(w.start).slice(0, 5) : ''; };
    J = { dates: (sc.dates || []).slice().sort(), start: st, address: sc.address || '', crewEmails: (sc.techs || []).map(e => String(e).toLowerCase()),
      client: pr.dtoolsClientName || pr.customerName || '', contact: Object.assign({}, pr.clientContact || {}, sc.contact || {}) /* v14.6.2 the job's own contact wins */, repName: pr.salesManagerName || '', reqBy: String(sc.requestedBy || '').toLowerCase(), parts: ((q.parts || {}).names) || (q.items || []).map(i => i.name || '') };
    J.crewNames = J.crewEmails.map(e => (users[e] || {}).name || e);
  } else {
    // v11.47.3 a D-Tools calendar event with no calculator job (config/dtoolsEvents): all upcoming visits of the same project
    let ev = {}; try { ev = await getDoc('config/dtoolsEvents', token); } catch (e) { return json({ error: 'cannot read calendar: ' + e.message }, 403); }
    const all = ev.events || [], e0 = all.find(x => String(x.id) === evId);
    if (!e0) return json({ error: 'event not found' }, 404);
    const today = new Date(Date.now() - 8 * 3600e3).toISOString().slice(0, 10);
    const same = all.filter(x => x.name === e0.name && x.kind === e0.kind && (x.date >= today || x.date === e0.date)).sort((a, c) => String(a.date).localeCompare(String(c.date)));
    let pp = {}; try { const pd = await getDoc('pipeline/data', token); pp = Object.values((JSON.parse(pd.json || '{}').projects) || {}).find(p => fold(p.name) === fold(e0.name)) || {}; } catch (e) {}
    const people = [...new Set(same.flatMap(x => x.people || []))];
    J = { dates: [...new Set(same.map(x => x.date))], start: d => { const x = same.find(y => y.date === d && y.start) || {}; return x.start ? String(x.start).slice(0, 5) : ''; },
      address: e0.address || pp.address || '', crewNames: people, crewEmails: people.map(byFirst).filter(Boolean), client: e0.client || pp.client || '',
      contact: pp.clientContact || {}, repName: pp.rep || '', parts: ((pp.parts || {}).names) || [] };
  }
  const admin = !!sa || caller === String(env.ADMIN_EMAIL || '-').toLowerCase() || me.role === 'admin' || me.access === 'admin';
  const repEmail = J.repName ? byName(J.repName) : '';
  // v14.6.3 the sales rep who asked for the visit (Schedule job / team request / pencil), if not the project's rep: CC'd and named
  const ru = J.reqBy && users[J.reqBy], reqRep = ru && ['manager', 'director', 'assistant'].includes(ru.access || (ru.role === 'tech' || ru.role === 'admin' ? '' : ru.allQuotes ? 'director' : 'manager')) && J.reqBy !== repEmail ? J.reqBy : '';
  const crewCaller = kind === 'omw' && J.crewEmails.includes(caller);  // v14.18.0 the assigned crew sends their own on-my-way email
  const salesRep = me.access === 'manager' || (!me.access && me.role !== 'tech' && me.role !== 'admin' && !!users[caller]);  // v14.26.0 any sales rep may send the appointment email
  if (!(admin || crewCaller || salesRep || ['management', 'director', 'assistant', 'lead' /* v14.31.0 leads */].includes(me.access) || me.canSchedule === true || me.role === 'tech' /* v14.37.0 every installer */ || (repEmail && caller === repEmail) || (reqRep && caller === reqRep))) return json({ error: 'only admins, store leadership, leads and sales reps can email the client' }, 403);
  const dates = kind === 'reminder' && b.day ? J.dates.filter(d => d >= String(b.day)) : J.dates;  // v14.14.0 reminder: from tomorrow on
  if (!dates.length) return json({ error: 'this job has no scheduled dates yet' }, 409);
  const to = String(b.to || J.contact.email || '').trim().toLowerCase();
  const work = e => /@(asbc\.us|asbis\.com)$/i.test(e || '');
  const admins = (env.ADMIN_EMAIL ? [String(env.ADMIN_EMAIL)] : Object.keys(users).filter(e => (users[e] || {}).role === 'admin')).map(e => e.trim().toLowerCase());
  const cc = [...new Set([repEmail, reqRep].concat(kind === 'reminder' || kind === 'omw' ? [] : admins.concat(J.crewEmails)))].filter(e => e && work(e));  // v14.14.0 reminder: only the rep(s)
  // v11.47.0 the client sees a 1-hour ARRIVAL window starting at the scheduled time, never the end time
  const plus1h = v => { const [h, m] = v.split(':').map(Number); const x = (h * 60 + m + 60) % 1440; return String(Math.floor(x / 60)).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0'); };
  const win = d => { const st = J.start(d); return st ? 'Arrival between ' + t12(st) + ' and ' + t12(plus1h(st)) : 'Arrival time to be confirmed'; };
  const arr = d => { const st = J.start(d); return st ? t12(st) + '–' + t12(plus1h(st)) + ' arrival' : 'time TBC'; };
  const longDay = d => { try { return new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }); } catch (e) { return d; } };
  const client = (J.contact.name || J.client || '').trim(), hi = client ? 'Hello ' + client.split(/\s+/)[0] + ',' : 'Hello,';
  const crew = J.crewNames.map(n => String(n).split(/[\s@.]/)[0]).filter(Boolean);
  const reqLine = reqRep ? ((users[reqRep] || {}).name || reqRep) + ' (' + reqRep + ')' : '';
  const repLine = J.repName ? J.repName + (repEmail ? ' (' + repEmail + ')' : '') + (reqLine ? ' or ' + reqLine : '') : (reqLine || 'your Bang & Olufsen store');
  let first = dates[0], subject = (kind === 'update' ? 'Updated: ' : kind === 'reminder' ? 'Reminder: see you tomorrow · ' : '') + 'Your Bang & Olufsen installation: ' + dayTxt(first) + (dates.length > 1 ? ' (+' + (dates.length - 1) + ' more day' + (dates.length > 2 ? 's' : '') + ')' : '') + ', ' + arr(first);
  const note = String(b.note || '').trim().slice(0, 500);
  let html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:15px;color:#1F2937;line-height:1.5;max-width:620px">
<p>${esch(hi)}</p>
<p>${kind === 'update' ? 'Your installation appointment has <b>changed</b>. Here are the new details:' : kind === 'reminder' ? 'A quick reminder: our installation team will see you <b>tomorrow</b>. Here are the details:' : 'Your Bang &amp; Olufsen installation is scheduled. Here are the details:'}</p>
<table style="border-collapse:collapse;margin:8px 0 6px">${dates.map(d => `<tr><td style="padding:4px 14px 4px 0;font-weight:600">${esch(longDay(d))}</td><td style="padding:4px 0">${esch(win(d))}</td></tr>`).join('')}</table>
<p style="margin:0 0 12px;font-size:13px;color:#4B5563">Our installers will arrive within the one-hour window shown for each day.</p>
${J.address ? `<p style="margin:0 0 6px"><b>Address:</b> ${esch(J.address)}</p>` : ''}${crew.length ? `<p style="margin:0 0 6px"><b>Installation team:</b> ${esch(crew.join(', '))}</p>` : ''}${J.repName || reqRep ? `<p style="margin:0 0 6px"><b>Your sales consultant:</b> ${esch([J.repName, reqRep ? (users[reqRep] || {}).name || reqRep : ''].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(', '))}</p>` : ''}
${note ? `<p style="background:#F3F5F8;border-radius:8px;padding:10px 12px">${esch(note)}</p>` : ''}
<p style="margin:14px 0 4px"><b>Before we arrive, please have the following ready:</b></p><ul style="margin:0 0 14px;padding-left:20px">${prepList(J.parts).map(x => `<li>${esch(x)}</li>`).join('')}</ul>
<p>If this time doesn't work or anything changes, reply to this email or contact ${esch(repLine)}.</p>
<p>Thank you,<br>Bang &amp; Olufsen · ASBC Installation Team</p></div>`;
  const when = dates.map(d => d + ' ' + win(d)).join('; ');
  if (kind === 'omw') {  // v14.18.0 short "on the way" note with an arrival estimate (b.eta minutes, 5-180)
    const eta = Math.max(5, Math.min(180, Number(b.eta) || 30)), at = new Date(Date.now() + eta * 60e3).toLocaleTimeString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' });
    const who = crew.length ? crew.join(' and ') : 'Our installation team';
    subject = 'Your Bang & Olufsen installers are on the way (about ' + at + ')';
    html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:15px;color:#1F2937;line-height:1.5;max-width:620px"><p>${esch(hi)}</p>
<p>${esch(who)} ${crew.length > 1 ? 'are' : 'is'} on the way and should arrive at about <b>${esch(at)}</b>${J.address ? ' at ' + esch(J.address) : ''}.</p>
<p>If anything has changed, reply to this email or contact ${esch(repLine)}.</p><p>Thank you,<br>Bang &amp; Olufsen · ASBC Installation Team</p></div>`;
  }
  if (b.preview) return json({ ok: true, to, cc, replyTo: repEmail || reqRep || admins[0] || '', subject, html, kind, when });
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(to)) return json({ error: 'no valid client email' }, 400);
  if (!env.CLIENT_MAIL_HOOK) return json({ error: 'client email is not set up yet (CLIENT_MAIL_HOOK)' }, 503);
  if (env.PHOTOS) { const k = 'ce:' + caller + ':' + new Date().toISOString().slice(0, 10); const n = +(await env.PHOTOS.get(k) || 0); if (n >= 40) return json({ error: 'daily limit reached' }, 429); await env.PHOTOS.put(k, String(n + 1), { expirationTtl: 172800 }); }
  const r = await fetch(env.CLIENT_MAIL_HOOK, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to, cc: cc.join(';'), subject, html, replyTo: repEmail || reqRep || admins[0] || '' }) });
  console.log('clientEmail', id || evId, kind, r.status);
  if (!(r.status >= 200 && r.status < 300)) return json({ error: 'mail flow returned ' + r.status }, 502);
  return json({ ok: true, to, cc, subject, kind, when });
}
// v11.50.0 GET /health for the weekly health check: which settings exist (true/false only, never their values) and the last webhook run.
async function health(env) {
  const has = k => !!env[k];
  let hook = null; try { hook = env.PHOTOS ? +(await env.PHOTOS.get('hook:last') || 0) || null : null; } catch (e) {}
  return new Response(JSON.stringify({ ok: true, settings: { TEAMS_HOOK: has('TEAMS_HOOK'), CLIENT_MAIL_HOOK: has('CLIENT_MAIL_HOOK'), SP_HOOK: has('SP_HOOK'), MAIL_SECRET: has('MAIL_SECRET'), 
    APPROVAL_HOOK: has('APPROVAL_HOOK'), GITHUB_TOKEN: has('GITHUB_TOKEN'), HOOK_SECRET: has('HOOK_SECRET'), RAMP: has('RAMP_CLIENT_ID') && has('RAMP_CLIENT_SECRET'), PHOTOS: has('PHOTOS') },
    lastWebhookRun: hook ? new Date(hook).toISOString() : null }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}
// ---------- v11.52.0 Ramp: one-tap project tagging ----------
// Hourly (Worker cron) the relay reads new Ramp card charges with no memo and hands them to the ramp-tag GitHub workflow,
// which finds the jobs that person was on around that day (Firestore, service account) and asks the relay to post a Teams card
// ("Was this for NS-Smith?"). The answer comes back through /decide and the relay writes "Project: <name>" into the Ramp memo.
async function rampScan(env) {
  if (!env.RAMP_CLIENT_ID || !env.PHOTOS || !env.GITHUB_TOKEN) return;
  const now = new Date(), since = (await env.PHOTOS.get('ramp:since')) || new Date(now - 2 * 864e5).toISOString();
  const us = await rampUsers(env), byId = Object.fromEntries(us.map(u => [u.id, u]));
  const tx = await rampAll(env, `transactions?page_size=100&from_date=${since.slice(0, 19)}Z`.replace('ZZ', 'Z'), 3);
  const items = [];
  for (const t of tx) {
    if (String(t.memo || '').trim() || /declin/i.test(t.state || '') || items.length >= 20) continue;
    if (await env.PHOTOS.get('rampseen:' + t.id)) continue;
    const u = byId[(t.card_holder || {}).user_id || t.user_id] || {}; if (!u.email) continue;
    await env.PHOTOS.put('rampseen:' + t.id, '1', { expirationTtl: 60 * 864e2 });
    items.push({ txn: t.id, email: u.email, name: u.name, date: String(t.user_transaction_time || '').slice(0, 10), amount: money(t.amount), merchant: clip(t.merchant_name || t.merchant_descriptor || '', 60) });
  }
  await env.PHOTOS.put('ramp:since', new Date(now - 3600e3).toISOString());  // one hour overlap; rampseen stops repeats
  if (items.length) console.log('ramp scan', items.length, await dispatchGuarded(env, 'ramp-tag.yml', { items_json: JSON.stringify(items) }));
}
async function rampTagCard(env, b, json) {
  const txn = String(b.txn || ''), to = String(b.to || '').toLowerCase();
  if (!/^[\w-]{6,80}$/.test(txn) || !/@(asbc\.us|asbis\.com)$/i.test(to)) return json({ error: 'bad request' }, 400);
  const opts = (Array.isArray(b.options) ? b.options : []).map(x => clip(x, 80)).filter(Boolean).slice(0, 4);
  if (env.PHOTOS) await env.PHOTOS.put('rampopts:' + txn, JSON.stringify(opts), { expirationTtl: 30 * 864e2 });
  const card = { type: 'AdaptiveCard', $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', version: '1.4',
    body: [{ type: 'TextBlock', size: 'Medium', weight: 'Bolder', wrap: true, text: 'Which project was this charge for?' },
      { type: 'FactSet', facts: [{ title: 'Amount', value: '$' + Number(b.amount || 0).toFixed(2) }, { title: 'Merchant', value: clip(b.merchant || '—', 60) }, { title: 'Date', value: dayTxt(String(b.date || '')) }] },
      { type: 'TextBlock', wrap: true, isSubtle: true, text: opts.length ? 'Tap the job, or type another project name below and tap "Use what I typed".' : 'No job on your schedule that day. Type the project name below, or tap "Not for a job".' }],
    actions: [{ type: 'Action.OpenUrl', title: 'Open Expenses', url: 'https://asbcinc.github.io/LaborCalculator/expenses.html' }] };
  const buttons = opts.map((o, i) => ({ title: o, decision: 'o' + i })).concat([{ title: 'Use what I typed', decision: 'typed' }, { title: 'Not for a job', decision: 'none' }]);
  const st = await postApproval(env, to, card, 'ramp', txn, null, buttons);
  return json({ ok: true, sent: { [to]: st } });
}
async function rampTagged(env, ref, d, typed, who, json) {
  let opts = []; try { opts = JSON.parse((env.PHOTOS && await env.PHOTOS.get('rampopts:' + ref.id)) || '[]'); } catch (e) {}
  const name = /^o\d$/.test(d) ? opts[+d.slice(1)] : d === 'typed' ? clip(typed, 80) : d === 'none' ? 'Not for a job' : '';
  if (!name) return json({ error: d === 'typed' ? 'type the project name first' : 'bad choice' }, 400);
  if (env.PHOTOS) { const k = 'dec:ramp:' + ref.id; if (await env.PHOTOS.get(k)) return json({ ok: true, note: 'already tagged' }); await env.PHOTOS.put(k, who + ' ' + name, { expirationTtl: 40 * 864e2 }); }
  const t = await ramp(env, 'transactions/' + ref.id), old = String(t.memo || '').trim(), memo = (d === 'none' ? 'Not for a job' : 'Project: ' + name) + (old ? ' · ' + old : '');
  await ramp(env, 'memos/' + ref.id, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ memo }) });
  console.log('ramp tagged', ref.id, who, memo);
  return json({ ok: true, memo });
}
// ---------- v11.52.0 Outlook invites for installs (Power Automate flows hold the calendar access) ----------
// {kind:'invite', action:'create', subject, start, end, location, body, attendees} -> INVITE_HOOK, returns {id};
// {kind:'invite', action:'delete', id} -> INVITE_DELETE_HOOK. Called by scripts/install_invites.py (service account) from the hourly sync.
async function inviteProxy(env, b, json) {
  const del = b.action === 'delete', hook = del ? env.INVITE_DELETE_HOOK : env.INVITE_HOOK;
  if (!hook) return json({ error: (del ? 'INVITE_DELETE_HOOK' : 'INVITE_HOOK') + ' not set' }, 503);
  const body = del ? { id: String(b.id || '') } : { subject: clip(b.subject, 200), start: String(b.start || ''), end: String(b.end || ''), location: clip(b.location, 300), body: String(b.body || '').slice(0, 4000),
    attendees: (Array.isArray(b.attendees) ? b.attendees : []).filter(e => /@(asbc\.us|asbis\.com)$/i.test(e)).join(';') };
  const r = await fetch(hook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch (e) {}
  return json({ ok: r.status >= 200 && r.status < 300, status: r.status, id: j.id || '' }, r.status >= 200 && r.status < 300 ? 200 : 502);
}
// ---------- v11.52.0 job report + photos into SharePoint (env.SP_HOOK: Power Automate HTTP -> SharePoint "Create file") ----------
async function spSaveRecap(env, q, id, users) {
  const j = q.job || {}, p = q.project || {}, rec = j.recap || {}, nm = e => (users[e] || {}).name || e || '';
  const proj = String(p.dtoolsProjectName || q.label || p.customerName || id).replace(/[\\/:*?"<>|#%]+/g, '-').slice(0, 80);
  const day = String(j.submittedAt || new Date().toISOString()).slice(0, 10), folder = 'Install Photos/' + photoFolder(q, id);  // v13.4.0 (was Job Recaps/<project>)
  const row = (k, v) => v ? `<tr><td style="padding:4px 12px 4px 0;color:#4B5563;vertical-align:top">${esch(k)}</td><td style="padding:4px 0">${esch(v)}</td></tr>` : '';
  const sec = (k, v) => String(v || '').trim() ? `<h3 style="margin:14px 0 4px">${esch(k)}</h3><p style="white-space:pre-wrap;margin:0">${esch(v)}</p>` : '';
  const pics = ((j.photos || {}).list || []).filter(x => x && PHOTO_KEY.test(String(x.k || '')));
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esch(proj)} job report ${day}</title></head><body style="font-family:Segoe UI,Arial,sans-serif;max-width:760px;margin:24px auto;color:#1F2937">
<h1 style="font-size:22px">Job report: ${esch(proj)}</h1><table>${row('Status', j.jobStatus)}${row('Client', p.dtoolsClientName)}${row('D-Tools #', p.dtoolsOppNumber)}${row('Sales rep', p.salesManagerName)}
${row('Technicians', ((q.schedule || {}).techs || []).map(nm).join(', '))}${row('Install days', ((q.schedule || {}).dates || []).join(', '))}${row('Submitted', nm(j.submittedBy) + ' · ' + pt(j.submittedAt))}
${row('Time on site', (Math.round((j.log || []).reduce((a, r) => a + (Number(r.hours) || 0), 0) * 100) / 100) + ' hrs')}</table>
${sec('Work completed', rec.work)}${sec('Problems', rec.issues)}${sec('Open items / return visit', rec.followups)}${sec('Client feedback', rec.client)}
${(j.extras || []).filter(x => x && x.desc).map(x => `<p style="color:#B42318"><b>Possible change order:</b> ${esch(x.desc)}${x.hours ? ' (' + x.hours + ' hrs)' : ''}</p>`).join('')}
${pics.length ? `<h3>Photos (${pics.length})</h3><p>Saved in the dated folders here, as each photo was taken.</p>` : ''}
<p style="margin-top:20px"><a href="https://asbcinc.github.io/LaborCalculator/jobs.html?quote=${encodeURIComponent(id)}">Open in ASBC Tools</a></p></body></html>`;
  const b64 = bytes => { let s = ''; const a = new Uint8Array(bytes); for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode.apply(null, a.subarray(i, i + 32768)); return btoa(s); };
  const put = async (name, content) => (await fetch(env.SP_HOOK, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ folder, name, content }) })).status;
  const out = { report: await put(day + ' job report' + (Number(j.revision) > 1 ? ' rev ' + j.revision : '') + '.html', b64(new TextEncoder().encode(html))), photos: 0 };
  // v13.4.0 photos are copied to this folder as they're taken (photoArchive), so they're not sent again here
  return out;
}
function jwtEmail(token) { try { const p = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); return String(p.email || '').toLowerCase(); } catch (e) { return ''; } }
async function notifyTechs(request, env) {
  const json = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { ...CORS, 'Content-Type': 'application/json' } });
  if (!env.TEAMS_HOOK) return json({ error: 'TEAMS_HOOK not set' }, 500);
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  let b = {}; try { b = await request.json(); } catch (e) {}
  const kind = ['nudge', 'prep', 'weather', 'opp', 'admin', 'partsReq', 'shift', 'shiftWeek', 'teamReq', 'teamReqDone', 'schedReq', 'schedReqDone', 'rampTag', 'invite'].includes(b.kind) ? b.kind : 'schedule';
  if (kind === 'schedReq' || kind === 'schedReqDone') return notifySchedReq(token, b, env, json, kind === 'schedReqDone');  // v13.3.0
  if (kind === 'teamReq') return notifyTeamReq(token, b, env, json);
  if (kind === 'teamReqDone') return notifyTeamReqDone(token, b, env, json);
  if (kind === 'rampTag' || kind === 'invite') { const sa0 = await saCaller(token); if (!sa0) return json({ error: 'service account only' }, 403);
    return kind === 'rampTag' ? rampTagCard(env, b, json) : inviteProxy(env, b, json); }
  if (kind === 'opp') return notifyOpp(token, b, env, json);
  const sa = await saCaller(token);
  if (kind === 'shift' || kind === 'shiftWeek') return notifyShift(token, b, env, json, sa);
  if (kind === 'partsReq') {  // v14.38.0 parts requested in D-Tools (scripts/parts_requests.py): to Kristina (LA) or Adam (SF / Palo Alto)
    if (!sa) return json({ error: 'service account only' }, 403);
    let users = {}; try { users = (await getDoc('config/users', token)).users || {}; } catch (e) { return json({ error: 'cannot read users: ' + e.message }, 403); }
    const work = e => /@(asbc\.us|asbis\.com)$/i.test(e || '');
    // by store: LA (West Hollywood, Costa Mesa) -> Kristina; SF / Palo Alto -> Adam; no location -> both. The admin is not messaged.
    const who = { LA: ['kristina'], SF: ['adam'] }[String(b.store || '')] || ['kristina', 'adam'];
    const to = [...new Set(Object.keys(users).filter(e => { const u = users[e] || {}; return u.access === 'management' && who.includes(String(u.name || '').trim().split(/\s+/)[0].toLowerCase()); }).map(e => e.trim().toLowerCase()))].filter(work);
    if (!to.length) return json({ error: 'no recipient' }, 500);
    const card = { type: 'AdaptiveCard', $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', version: '1.4',
      body: [{ type: 'TextBlock', size: 'Medium', weight: 'Bolder', wrap: true, color: 'Warning', text: clip(b.title || 'Parts requested', 120) }, { type: 'TextBlock', wrap: true, text: clip(b.text || '', 400) }]
        .concat((Array.isArray(b.lines) ? b.lines : []).slice(0, 14).map(x => ({ type: 'TextBlock', wrap: true, spacing: 'Small', text: clip(x, 200) }))),
      actions: [{ type: 'Action.OpenUrl', title: 'Open the list', url: 'https://asbcinc.github.io/LaborCalculator/home.html?dash=1' }] };
    const sent = {}; for (const a of to) sent[a] = await postTeams(env, a, card);
    console.log('notify partsReq', JSON.stringify(sent));
    return json({ ok: true, sent });
  }
  if (kind === 'admin') {  // v11.10.0 system alert to the admin(s), e.g. "D-Tools calendar hasn't synced"
    let users = {}; try { users = (await getDoc('config/users', token)).users || {}; } catch (e) { return json({ error: 'cannot read users: ' + e.message }, 403); }
    const caller = sa || jwtEmail(token);
    if (!(sa || (env.ADMIN_EMAIL && caller === String(env.ADMIN_EMAIL).toLowerCase()) || (users[caller] || {}).role === 'admin' || (users[caller] || {}).access === 'admin')) return json({ error: 'admin only' }, 403);
    const admins = (env.ADMIN_EMAIL ? [String(env.ADMIN_EMAIL)] : Object.keys(users).filter(e => (users[e] || {}).role === 'admin')).map(e => e.trim().toLowerCase()).filter(e => /@(asbc\.us|asbis\.com)$/i.test(e));
    if (!admins.length) return json({ error: 'no admin recipient' }, 500);
    const url = /^https:\/\/asbcinc\.github\.io\/LaborCalculator\//.test(String(b.url || '')) ? String(b.url) : 'https://asbcinc.github.io/LaborCalculator/calendar.html';
    const card = { type: 'AdaptiveCard', $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', version: '1.4',
      body: [{ type: 'TextBlock', size: 'Medium', weight: 'Bolder', wrap: true, color: b.good ? 'Good' : 'Attention', text: clip(b.title || 'ASBC Tools alert', 120) }, { type: 'TextBlock', wrap: true, text: clip(b.text || '', 600) }]
        .concat((Array.isArray(b.lines) ? b.lines : []).slice(0, 14).map(t => ({ type: 'TextBlock', wrap: true, spacing: 'Small', text: clip(t, 200) }))),  // v11.50.0 weekly health check lines
      actions: [{ type: 'Action.OpenUrl', title: clip(b.button || 'Open', 40), url }] };
    const sent = {}; for (const a of admins) sent[a] = await postTeams(env, a, card);
    console.log('notify admin', JSON.stringify(sent));
    return json({ ok: true, sent });
  }
  const id = String(b.quote || '');
  if (!token || !/^[\w-]{1,100}$/.test(id)) return json({ error: 'bad request' }, 400);
  let q, users = {};
  try { q = await getDoc('quotes/' + encodeURIComponent(id), token); users = (await getDoc('config/users', token)).users || {}; }
  catch (e) { return json({ error: 'cannot read job: ' + e.message }, 403); }
  const caller = sa || jwtEmail(token);  // the token passed Firestore's own check above, so its email is genuine
  if (!(sa || (env.ADMIN_EMAIL && caller === String(env.ADMIN_EMAIL).toLowerCase()) || (users[caller] || {}).role === 'admin' || (users[caller] || {}).access === 'admin')) return json({ error: 'admin only' }, 403);
  const sc = q.schedule || {}, p = q.project || {};
  const techs = (sc.techs || []).map(e => String(e).toLowerCase()).filter(e => /@(asbc\.us|asbis\.com)$/i.test(e));
  const repEmail = (Object.keys(users).find(e => (users[e] || {}).name === p.salesManagerName) || '').toLowerCase();
  const adm = (env.ADMIN_EMAIL ? [String(env.ADMIN_EMAIL)] : Object.keys(users).filter(e => (users[e] || {}).role === 'admin')).map(e => e.trim().toLowerCase());
  const to = (kind === 'prep' ? [repEmail] : kind === 'weather' ? [...new Set(techs.concat(adm))] : techs).filter(e => /@(asbc\.us|asbis\.com)$/i.test(e));  // v11.69.0 weather: crew + admin
  if (!to.length) return json({ ok: true, sent: {}, note: kind === 'prep' ? 'rep not found' : 'no techs' });
  const name = e => ((users[e] || {}).name) || e;
  const job = p.dtoolsProjectName || q.label || p.customerName || 'Job';
  const url = 'https://asbcinc.github.io/LaborCalculator/jobs.html?quote=' + encodeURIComponent(id);
  const facts = [['When', scheduleLines(sc)], ['Address', sc.address], ['Client', p.dtoolsClientName], ['Crew', techs.map(name).join(', ')], ['Sales rep', p.salesManagerName]]
    .filter(([, v]) => v).map(([title, value]) => ({ title, value: String(value) }));
  const body = [{ type: 'TextBlock', size: 'Medium', weight: 'Bolder', wrap: true,
    text: kind === 'weather' ? 'Weather alert for tomorrow\'s install: ' + clip(job, 80) : kind === 'nudge' ? 'Reminder: submit today\'s job report — ' + clip(job, 80) : kind === 'prep' ? ((b.unstaged || []).length ? 'Stage the products — install ' + dayTxt((sc.dates || []).slice().sort().find(d => d >= new Date().toISOString().slice(0, 10)) || '') + ': ' : 'Install ' + dayTxt((sc.dates || []).slice().sort().find(d => d >= new Date().toISOString().slice(0, 10)) || '') + ': please confirm the site is ready — ') + clip(job, 80) : (b.change === 'new' ? 'New install scheduled: ' : b.change === 'cancelled' ? 'Visit cancelled: ' : 'Install schedule changed: ') + clip(job, 80) }];
  if (b.change === 'cancelled') body.push({ type: 'TextBlock', wrap: true, color: 'Attention', text: 'Removed from the Install Calendar: ' + clip((Array.isArray(b.removed) ? b.removed : []).map(dayTxt).join(', '), 300) + '. You are no longer scheduled for it.' });  // v14.0.0
  if (kind === 'weather') body.push({ type: 'TextBlock', wrap: true, color: 'Attention', text: clip(b.text || '', 400) + ' Plan for it (tarps, ladder safety, outdoor work first or moved) and tell Anthony if the day needs to move.' });
  if (kind === 'nudge') body.push({ type: 'TextBlock', wrap: true, text: 'No job report has been submitted for today yet. Open the job, log your time and submit the recap before you finish.' });
  body.push({ type: 'FactSet', facts });
  if (kind === 'prep') { const parts = q.parts || {}; const us = Array.isArray(b.unstaged) ? b.unstaged.slice(0, 15) : []; if (us.length) { facts.push({ title: 'Not staged', value: clip(us.join(', '), 300) }); body.push({ type: 'TextBlock', wrap: true, color: 'Attention', text: (b.unstaged.length) + ' product line(s) are not marked Staged yet. When everything is staged, tap All products staged below (or on the job in ASBC Tools), or tell Anthony what is missing.' }); } else if (parts.total) facts.push({ title: 'Parts', value: parts.ready >= parts.total ? 'All ' + parts.total + ' ready' : (parts.total - parts.ready) + ' of ' + parts.total + ' not staged: ' + clip((parts.notReady || []).join(', '), 200) });
    body.push({ type: 'TextBlock', wrap: true, weight: 'Bolder', spacing: 'Medium', text: 'Please confirm with the client:' });
    (Array.isArray(b.checklist) ? b.checklist : []).slice(0, 12).forEach(c => body.push({ type: 'TextBlock', wrap: true, spacing: 'Small', text: '• ' + clip(c, 160) })); }
  (sc.notes || []).forEach(n => body.push({ type: 'TextBlock', wrap: true, spacing: 'Small', text: '**Notes:** ' + clip(n, 300) }));
  const card = { type: 'AdaptiveCard', $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', version: '1.4', body,
    actions: [{ type: 'Action.OpenUrl', title: kind === 'nudge' ? 'Open job report' : 'View job', url }] };
  const sent = {};
  // v13.8.0 the rep confirms staging right on the card (relay /decide -> apply-decision.yml kind staged -> quote.staged)
  for (const t of to) sent[t] = kind === 'prep' && !(q.staged || {}).all ? await postApproval(env, t, card, 'staged', id, null, [{ title: 'All products staged ✓', decision: 'approved' }]) : await postTeams(env, t, card);
  console.log('notify', kind, id, JSON.stringify(sent));
  return json({ ok: true, sent });
}

// v9.3.0 opportunity in Proposal / Customer Review with no labor quote: Teams message to its sales rep (admin session only)
async function notifyOpp(token, b, env, json) {
  const id = String(b.opp || '');
  if (!token || !/^[\w-]{1,100}$/.test(id)) return json({ error: 'bad request' }, 400);
  let o, users = {};
  try { o = await getDoc('opportunities/' + encodeURIComponent(id), token); users = (await getDoc('config/users', token)).users || {}; }
  catch (e) { return json({ error: 'cannot read opportunity: ' + e.message }, 403); }
  const caller = jwtEmail(token);
  if (!((env.ADMIN_EMAIL && caller === String(env.ADMIN_EMAIL).toLowerCase()) || (users[caller] || {}).role === 'admin' || (users[caller] || {}).access === 'admin')) return json({ error: 'admin only' }, 403);
  const rep = (Object.keys(users).find(e => (users[e] || {}).name === o.owner) || '').toLowerCase();
  if (!/@(asbc\.us|asbis\.com)$/i.test(rep)) return json({ ok: true, sent: {}, note: 'rep not found' });
  const card = { type: 'AdaptiveCard', $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', version: '1.4', body: [
    { type: 'TextBlock', size: 'Medium', weight: 'Bolder', wrap: true, text: 'Labor quote needed: ' + clip(o.name, 90) },
    { type: 'TextBlock', wrap: true, text: 'This opportunity is in ' + (o.stage || 'Proposal') + ' but has no labor quote in the labor calculator. If it includes installation, please build the labor quote before the proposal goes to the client.' },
    { type: 'FactSet', facts: [['Client', o.clientName], ['Opportunity', o.number], ['Value', o.total ? '$' + Number(o.total).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '']].filter(([, v]) => v).map(([title, value]) => ({ title, value: String(value) })) }],
    actions: [{ type: 'Action.OpenUrl', title: 'Open the labor calculator', url: 'https://asbcinc.github.io/LaborCalculator/index.html?calc=1' }] };
  const st = await postTeams(env, rep, card);
  console.log('notify opp', id, rep, st);
  return json({ ok: true, sent: { [rep]: st } });
}
// ---------- v9.6.0 Ramp ----------
const RAMP = 'https://api.ramp.com/developer/v1/';
const RAMP_SCOPES = 'transactions:read receipts:read receipts:write memos:read memos:write users:read';
let rampTok = null, rampExp = 0;
async function rampToken(env) {
  if (rampTok && Date.now() < rampExp) return rampTok;
  if (!env.RAMP_CLIENT_ID || !env.RAMP_CLIENT_SECRET) throw new Error('RAMP_CLIENT_ID / RAMP_CLIENT_SECRET not set');
  const r = await fetch(RAMP + 'token', { method: 'POST', headers: { Authorization: 'Basic ' + btoa(env.RAMP_CLIENT_ID + ':' + env.RAMP_CLIENT_SECRET), 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: 'grant_type=client_credentials&scope=' + encodeURIComponent(RAMP_SCOPES) });
  const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch (e) {}
  if (!r.ok || !j.access_token) throw new Error('Ramp sign-in ' + r.status + ' ' + t.slice(0, 160));
  rampTok = j.access_token; rampExp = Date.now() + Math.max(60, (Number(j.expires_in) || 3600) - 300) * 1000; return rampTok;
}
async function ramp(env, path, opt) {
  opt = opt || {};
  const r = await fetch(path.startsWith('http') ? path : RAMP + path, Object.assign({}, opt, { headers: Object.assign({ Authorization: 'Bearer ' + await rampToken(env), Accept: 'application/json' }, opt.headers || {}) }));
  const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch (e) { j = { raw: t.slice(0, 200) }; }
  if (!r.ok) throw new Error((opt.method || 'GET') + ' ' + path.split('?')[0].replace(RAMP, '') + ' ' + r.status + ' ' + t.slice(0, 200));
  return j;
}
async function rampAll(env, path, max) {
  let out = [], next = path, n = 0;
  while (next && n++ < (max || 10)) { const j = await ramp(env, next); out = out.concat(j.data || []); next = j.page && j.page.next; }
  return out;
}
async function rampUsers(env) { return (await rampAll(env, 'users?page_size=100', 5)).map(u => ({ id: u.id, email: String(u.email || '').toLowerCase(), name: ((u.first_name || '') + ' ' + (u.last_name || '')).trim() })); }
const money = a => { if (a == null) return 0; if (typeof a === 'object') return Number(a.amount || 0) / (Number(a.minor_unit_conversion_rate) || 100); return Number(a) || 0; };
async function rampRoute(request, env) {
  const json = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { ...CORS, 'Content-Type': 'application/json' } });
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  let b = {}; try { b = await request.json(); } catch (e) {}
  if (!token) return json({ error: 'sign in first' }, 401);
  let users = {};
  try { users = (await getDoc('config/users', token)).users || {}; } catch (e) { return json({ error: 'not approved: ' + e.message }, 403); }
  const caller = jwtEmail(token), me = users[caller] || {};
  if (!users[caller] && caller !== String(env.ADMIN_EMAIL || '-').toLowerCase()) return json({ error: 'not approved' }, 403);
  const boss = caller === String(env.ADMIN_EMAIL || '-').toLowerCase() || me.role === 'admin' || ['admin', 'management'].includes(me.access);
  try {
    if (b.action === 'ping') { const u = await rampUsers(env); return json({ ok: true, users: u.length }); }
    if (b.action === 'txns') {
      const from = String(b.from || '').slice(0, 10), to = String(b.to || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return json({ error: 'from/to dates needed' }, 400);
      const us = await rampUsers(env), byId = Object.fromEntries(us.map(u => [u.id, u]));
      let q = `transactions?page_size=100&from_date=${from}T00:00:00Z&to_date=${to}T23:59:59Z`;
      if (!boss || b.email) { const who = boss ? String(b.email).toLowerCase() : caller; const mine = us.find(u => u.email === who); if (!mine) return json({ ok: true, txns: [], note: 'no Ramp user with ' + who }); q += '&user_id=' + mine.id; }
      const tx = await rampAll(env, q, boss ? 10 : 3);
      return json({ ok: true, txns: tx.map(t => { const uid = (t.card_holder || {}).user_id || t.user_id; const u = byId[uid] || {};
        return { id: t.id, amount: money(t.amount), date: String(t.user_transaction_time || t.settlement_date || '').slice(0, 10), merchant: t.merchant_name || t.merchant_descriptor || '',
          memo: t.memo || '', receipts: (t.receipts || []).length, state: t.state || '', email: u.email || '', who: u.name || [((t.card_holder || {}).first_name || ''), ((t.card_holder || {}).last_name || '')].join(' ').trim() }; }) });
    }
    // v11.52.0 Ramp spend on one job: charges in the job's window whose memo names the project (admins / management / directors)
    if (b.action === 'jobSpend') {
      if (!(boss || ['director', 'assistant'].includes(me.access))) return json({ error: 'not allowed' }, 403);
      const name = String(b.name || '').trim(), from = String(b.from || '').slice(0, 10), to = String(b.to || '').slice(0, 10);
      if (name.length < 3 || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return json({ error: 'name and from/to needed' }, 400);
      const f = x => String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
      const tx = (await rampAll(env, `transactions?page_size=100&from_date=${from}T00:00:00Z&to_date=${to}T23:59:59Z`, 6)).filter(t => f(t.memo).includes(f(name)));
      return json({ ok: true, total: Math.round(tx.reduce((a, t) => a + money(t.amount), 0) * 100) / 100, count: tx.length,
        noReceipt: tx.filter(t => !(t.receipts || []).length).length, items: tx.slice(0, 25).map(t => ({ date: String(t.user_transaction_time || '').slice(0, 10), amount: money(t.amount), merchant: t.merchant_name || '' })) });
    }
    if (b.action === 'attach') {
      const id = String(b.txn || ''); if (!/^[\w-]{6,80}$/.test(id)) return json({ error: 'bad txn' }, 400);
      const t = await ramp(env, 'transactions/' + id);
      const us = await rampUsers(env); const uid = (t.card_holder || {}).user_id || t.user_id; const owner = (us.find(u => u.id === uid) || {}).email || '';
      if (!boss && owner !== caller) return json({ error: 'that charge is not on your card' }, 403);
      const out = { ok: true, txn: id, amount: money(t.amount), merchant: t.merchant_name || '', date: String(t.user_transaction_time || '').slice(0, 10), receipt: false, memo: false };
      const m = /^data:([\w/+.-]+);base64,(.+)$/.exec(String(b.image || ''));
      if (m) {
        const bytes = Uint8Array.from(atob(m[2]), c => c.charCodeAt(0)); if (bytes.length > 9e6) return json({ error: 'receipt file too big' }, 413);
        const fd = new FormData();
        fd.append('transaction_id', id); if (uid) fd.append('user_id', uid); fd.append('idempotency_key', crypto.randomUUID());
        fd.append('receipt', new File([bytes], 'receipt.' + (m[1].includes('pdf') ? 'pdf' : 'jpg'), { type: m[1] }));
        try { await ramp(env, 'receipts', { method: 'POST', body: fd }); out.receipt = true; } catch (e) { out.receiptErr = e.message; }
      }
      const title = String(b.title || '').trim().slice(0, 120);
      if (title) {
        const old = String(t.memo || '').trim();
        if (old.toLowerCase().includes(title.toLowerCase())) out.memo = 'already';
        else { const memo = old ? title + ' · ' + old : title;
          try { await ramp(env, 'memos/' + id, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ memo }) }); out.memo = true; out.memoText = memo; }
          catch (e) { out.memoErr = e.message; } }
      }
      console.log('ramp attach', id, caller, JSON.stringify(out));
      return json(out);
    }
    return json({ error: 'unknown action' }, 400);
  } catch (e) { console.log('ramp error', e.message); return json({ error: e.message }, 502); }
}
// Photos delete themselves after PHOTO_KEEP_DAYS (KV expiration). A running total per month (KV key "usage", photo bytes by the
// month taken) counts only months still inside the keep window, so expired photos drop out; at 80% of the 1 GB free plan
// Anthony gets a Teams message (at most once a week).
const PHOTO_KEEP_DAYS = 90, PHOTO_USAGE_DAYS = 548, PHOTO_LIMIT = 1e9;  // v14.12.0 the app keeps photos 90 days; SharePoint keeps them for good. Usage still counts 18 months until the older (18-month) photos are gone
// v13.4.0 every photo is also copied to the ASBC Projects team, channel "Install Photos" (SharePoint), one folder per job and a
// subfolder per day: Install Photos/<project number> <project name>/<YYYY-MM-DD>/<time>_<first name>_<id>.jpg. The copy goes through the
// existing Power Automate flow "ASBC job recap to SharePoint" (secret SP_HOOK: HTTP {folder, name, content base64} -> SharePoint "Create file"
// in sites/ASBCProjects, /Shared Documents/<folder>). The job report HTML goes into the same job folder when the report is submitted.
// The app builds the same folder name for its "Open photo folder" link (src/jobs/02-photos-pdf.js photoFolder).
function photoFolder(q, id) {
  const p = (q && q.project) || {};
  const n = [p.dtoolsOppNumber || '', p.dtoolsProjectName || (q && q.label) || p.customerName || ''].filter(Boolean).join(' ');
  return (n.replace(/["*:<>?\/\\|#%~&{}]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 80)) || String(id);
}
async function photoArchive(env, q, id, k, b64, at, by, users) {
  if (!env.SP_HOOK) return 'no hook';
  const pt = new Date(at || Date.now()), d = pt.toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  const t = pt.toLocaleTimeString('en-GB', { timeZone: 'America/Los_Angeles', hour12: false }).replace(/:/g, '-');
  const who = String(((users || {})[by] || {}).name || String(by || '').split('@')[0] || 'tech').split(' ')[0].replace(/[^\w-]/g, '');
  const name = d + '_' + t + '_' + who + '_' + String(k).split('/').pop().slice(0, 8) + '.jpg';
  try { const r = await fetch(env.SP_HOOK, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folder: 'Install Photos/' + photoFolder(q, id) + '/' + d, name, content: b64 }) });
    return r.status; } catch (e) { return 'error: ' + e.message; }
}
async function photoUsage(env, month, delta, users) {
  const u = (await env.PHOTOS.get('usage', 'json')) || { months: {} };
  u.months[month] = Math.max(0, (u.months[month] || 0) + delta);
  const cut = new Date(Date.now() - PHOTO_USAGE_DAYS * 864e5).toISOString().slice(0, 7);
  Object.keys(u.months).forEach(m => { if (m < cut) delete u.months[m]; });
  const live = Object.values(u.months).reduce((a, b) => a + b, 0); u.live = live;
  if (users && live > 0.8 * PHOTO_LIMIT && (!u.warnedAt || Date.now() - Date.parse(u.warnedAt) > 7 * 864e5)) {
    const admins = (env.ADMIN_EMAIL ? [String(env.ADMIN_EMAIL)] : Object.keys(users).filter(e => (users[e] || {}).role === 'admin')).map(e => e.trim().toLowerCase()).filter(e => /@(asbc\.us|asbis\.com)$/i.test(e));
    const pct = Math.round(live / PHOTO_LIMIT * 100), card = { type: 'AdaptiveCard', $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', version: '1.4', body: [
      { type: 'TextBlock', weight: 'Bolder', size: 'Medium', wrap: true, color: 'Attention', text: 'Job photo storage is ' + pct + '% full' },
      { type: 'TextBlock', wrap: true, text: 'About ' + Math.round(live / 1e6) + ' MB of the 1 GB free Cloudflare plan is used by install photos. Photos delete themselves after 18 months; to make room sooner, shorten the keep time, move to Cloudflare R2 (10 GB free) or the $5/month Workers plan.' }] };
    for (const a of admins) await postTeams(env, a, card);
    u.warnedAt = new Date().toISOString();
  }
  await env.PHOTOS.put('usage', JSON.stringify(u));
}
// v11.69.0 job recap PDFs on their way to D-Tools. put: the admin's app session (24/7 PC, nightly asbcRecapStashAll);
// get / del: the hourly GitHub push (service account), which attaches the PDF to the installer task. Kept 14 days at most.
async function recapRoute(request, env) {
  const json = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { ...CORS, 'Content-Type': 'application/json' } });
  if (!env.PHOTOS) return json({ error: 'storage is not set up' }, 500);
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  // v11.72.1 the PDF travels as raw bytes both ways (base64 in the Worker ran out of CPU time on big PDFs with photos)
  const raw = /^application\/pdf/.test(request.headers.get('Content-Type') || ''), qs = new URL(request.url).searchParams;
  let b = {}; if (raw) b = { action: 'put', quote: qs.get('quote'), for: qs.get('for'), name: qs.get('name') }; else { try { b = await request.json(); } catch (e) {} }
  const id = String(b.quote || ''); if (!/^[\w-]{1,100}$/.test(id)) return json({ error: 'bad job id' }, 400);
  const k = 'recap:' + id;
  if (b.action === 'put') {
    if (!token) return json({ error: 'sign in first' }, 401);
    let users = {}; try { users = (await getDoc('config/users', token)).users || {}; await getDoc('quotes/' + encodeURIComponent(id), token); } catch (e) { return json({ error: 'not allowed' }, 403); }
    const caller = jwtEmail(token);
    if (!(caller === String(env.ADMIN_EMAIL || '-').toLowerCase() || (users[caller] || {}).role === 'admin' || (users[caller] || {}).access === 'admin')) return json({ error: 'admin only' }, 403);
    let bytes;
    if (raw) bytes = new Uint8Array(await request.arrayBuffer());
    else { const m = /^data:application\/pdf;(?:filename=[^;]*;)?base64,(.+)$/.exec(String(b.pdf || '')); if (!m) return json({ error: 'not a PDF' }, 400); bytes = Uint8Array.from(atob(m[1]), c => c.charCodeAt(0)); }
    if (bytes.length < 100 || bytes.length > 24e6) return json({ error: 'PDF missing or too big' }, 413);
    await env.PHOTOS.put(k, bytes, { expirationTtl: 14 * 86400, metadata: { for: String(b.for || '').slice(0, 40), name: String(b.name || 'Job Report.pdf').slice(0, 120), at: new Date().toISOString(), size: bytes.length } });
    console.log('recap put', id, caller, bytes.length);
    return json({ ok: true, size: bytes.length });
  }
  if (!(await saCaller(token))) return json({ error: 'service account only' }, 403);
  if (b.action === 'get') {
    const v = await env.PHOTOS.getWithMetadata(k, 'arrayBuffer'); if (!v || !v.value) return json({ ok: false, error: 'no recap PDF parked for this job' }, 404);
    return new Response(v.value, { status: 200, headers: { ...CORS, 'Content-Type': 'application/pdf', 'X-Recap-Name': encodeURIComponent((v.metadata || {}).name || 'Job Report.pdf'), 'X-Recap-For': encodeURIComponent((v.metadata || {}).for || '') } });
  }
  if (b.action === 'del') { await env.PHOTOS.delete(k); return json({ ok: true }); }
  return json({ error: 'bad action' }, 400);
}
async function photoRoute(request, env) {
  const json = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { ...CORS, 'Content-Type': 'application/json' } });
  if (!env.PHOTOS) return json({ error: 'photo storage is not set up' }, 500);
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  let b = {}; try { b = await request.json(); } catch (e) {}
  if (!token) return json({ error: 'sign in first' }, 401);
  let users = {};
  try { users = (await getDoc('config/users', token)).users || {}; } catch (e) { return json({ error: 'not approved' }, 403); }
  const caller = jwtEmail(token), admin = caller === String(env.ADMIN_EMAIL || '-').toLowerCase() || (users[caller] || {}).role === 'admin';
  if (!users[caller] && !admin) return json({ error: 'not approved' }, 403);
  if (b.action === 'put') {
    const id = String(b.quote || ''); if (!/^[\w-]{1,100}$/.test(id)) return json({ error: 'bad job id' }, 400);
    let ok = false;
    let qd = null; try { qd = await getDoc('quotes/' + encodeURIComponent(id), token); ok = true; }
    catch (e) { const t = Number((/^job-(\d{13})$/.exec(id) || [])[1]); ok = t > 0 && Math.abs(Date.now() - t) < 7 * 864e5; }  // new job report not saved yet
    if (!ok) return json({ error: 'you cannot add photos to that job' }, 403);
    const m = /^data:image\/jpeg;base64,(.+)$/.exec(String(b.image || '')); if (!m) return json({ error: 'not a photo' }, 400);
    const bytes = Uint8Array.from(atob(m[1]), c => c.charCodeAt(0)); if (bytes.length > 3e6) return json({ error: 'photo too big' }, 413);
    const k = id + '/' + crypto.randomUUID() + '.jpg', at = new Date().toISOString();
    await env.PHOTOS.put(k, bytes, { expirationTtl: PHOTO_KEEP_DAYS * 86400, metadata: { by: caller, at, size: bytes.length } });
    console.log('photo put', k, caller, bytes.length);
    try { await photoUsage(env, at.slice(0, 7), bytes.length, users); } catch (e) { console.log('photo usage', e.message); }
    const arch = await photoArchive(env, qd, id, k, m[1], at, caller, users); console.log('photo archive', k, arch);  // v13.4.0
    return json({ ok: true, k, url: new URL(request.url).origin + '/photo/' + k, archived: arch, sp: arch === 200 || arch === 202 });  // v14.12.0 sp: the SharePoint copy landed
  }
  if (b.action === 'archive') {  // v13.4.0 copy an earlier photo to the Install Photos channel (admin; the app sends the photo it already shows)
    if (!admin) return json({ error: 'admin only' }, 403);
    const k = String(b.k || ''), id = k.split('/')[0]; if (!PHOTO_KEY.test(k)) return json({ error: 'bad photo id' }, 400);
    const m = /^data:image\/jpeg;base64,(.+)$/.exec(String(b.image || '')); if (!m) return json({ error: 'not a photo' }, 400);
    let qd = null; try { qd = await getDoc('quotes/' + encodeURIComponent(id), token); } catch (e) {}
    const st = await photoArchive(env, qd, id, k, m[1], b.at, b.by, users);
    return json({ ok: st === 202 || st === 200, status: st });
  }
  if (b.action === 'del') {
    const k = String(b.k || ''); if (!PHOTO_KEY.test(k)) return json({ error: 'bad photo id' }, 400);
    const l = await env.PHOTOS.list({ prefix: k, limit: 1 }), meta = ((l.keys || [])[0] || {}).metadata || {};
    if (!(l.keys || []).length) return json({ ok: true, gone: true });
    if (!admin && meta.by !== caller) return json({ error: 'only the person who took it (or Anthony) can remove it' }, 403);
    await env.PHOTOS.delete(k); console.log('photo del', k, caller);
    if (meta.size && meta.at) { try { await photoUsage(env, String(meta.at).slice(0, 7), -meta.size, null); } catch (e) {} }
    return json({ ok: true });
  }
  return json({ error: 'unknown action' }, 400);
}
async function invite(request, env) {
  const json = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { ...CORS, 'Content-Type': 'application/json' } });
  if (!env.TEAMS_HOOK) return json({ error: 'TEAMS_HOOK not set' }, 500);
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  let b = {}; try { b = await request.json(); } catch (e) {}
  if (!token) return json({ error: 'sign in first' }, 401);
  let users = {}; try { users = (await getDoc('config/users', token)).users || {}; } catch (e) { return json({ error: 'not approved' }, 403); }
  const caller = jwtEmail(token), admin = caller === String(env.ADMIN_EMAIL || '-').toLowerCase() || (users[caller] || {}).role === 'admin' || (users[caller] || {}).access === 'admin';
  if (!admin) return json({ error: 'admins only' }, 403);
  const to = String(b.email || '').trim().toLowerCase();
  if (!/^[^@\s]+@(asbc\.us|asbis\.com)$/i.test(to) || !users[to]) return json({ error: 'that person is not on User Roles' }, 400);
  const first = String((users[to] || {}).name || '').split(' ')[0] || 'there', from = String((users[caller] || {}).name || 'Anthony Ward');
  const APP = 'https://asbcinc.github.io/LaborCalculator/';
  const card = { type: 'AdaptiveCard', $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', version: '1.4', body: [
    { type: 'TextBlock', size: 'Medium', weight: 'Bolder', wrap: true, text: 'You have been invited to ASBC Tools (Labor Calculator)' },
    { type: 'TextBlock', wrap: true, text: 'Hi ' + first + ', ' + from + ' added you to ASBC Tools. To get in:' },
    { type: 'TextBlock', wrap: true, spacing: 'Small', text: '1. Open ASBC Tools (button below) and sign in with your work email: ' + to + '\n2. Create your PIN.\n3. Open the verification email and click the link to verify your email address, then come back and sign in.' },
    { type: 'TextBlock', wrap: true, spacing: 'Medium', color: 'Attention', weight: 'Bolder', text: 'Heads up: the verification email can take a few minutes to arrive and may land in your Junk folder.' },
    { type: 'TextBlock', wrap: true, spacing: 'Small', text: 'Look for an email from **noreply@asbc-calculator.firebaseapp.com** with the subject **"Verify your email for asbc-calculator"**.' }],
    actions: [{ type: 'Action.OpenUrl', title: 'Open ASBC Tools', url: APP }] };
  const st = await postTeams(env, to, card);
  console.log('invite', to, caller, st);
  return json({ ok: st === 200 || st === 202, status: st });
}
async function photoGet(path, env) {
  const k = decodeURIComponent(path.slice('/photo/'.length));
  if (!env.PHOTOS || !PHOTO_KEY.test(k)) return new Response('Not found', { status: 404 });
  const v = await env.PHOTOS.get(k, 'arrayBuffer');
  if (!v) return new Response('Not found', { status: 404, headers: { 'Access-Control-Allow-Origin': APP_ORIGIN, 'Cache-Control': 'no-store' } });
  return new Response(v, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable', 'Access-Control-Allow-Origin': APP_ORIGIN } });
}
// v11.28.0 Outlook subscription feeds: GET /ics/{token}.ics serves icsFeeds/{token} (built hourly by scripts/ics_feeds.py).
// The Firestore rules let anyone get a feed by its exact token (no listing), so no credentials are needed here.
const ICS_EMPTY = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//ASBC Tools//EN\r\nX-WR-CALNAME:ASBC Tools\r\nREFRESH-INTERVAL;VALUE=DURATION:PT1H\r\nEND:VCALENDAR\r\n';
async function icsGet(path) {
  const tok = path.slice(5).replace(/\.ics$/i, '');
  if (!/^[a-f0-9]{40,80}$/.test(tok)) return new Response('Not found', { status: 404 });
  const r = await fetch('https://firestore.googleapis.com/v1/projects/asbc-calculator/databases/(default)/documents/icsFeeds/' + tok + '?key=AIzaSyCSf560VkBf2esIH5rC-_Vcx349o7iIC-0');
  let body = ICS_EMPTY;
  if (r.ok) { const j = await r.json(); body = (((j.fields || {}).ics || {}).stringValue) || ICS_EMPTY; }
  else if (r.status !== 404 && r.status !== 403) return new Response('Calendar temporarily unavailable', { status: 503 });
  return new Response(body, { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'max-age=600', 'Content-Disposition': 'inline; filename="asbc-tools.ics"' } });
}

// v11.50.1 the B-OSF showroom booking page and its POST /booking endpoint were retired (page no longer used).

const ALLOWED_WORKFLOWS = ['dashboard-inbox.yml', 'pw-run.yml', 'lr-data.yml', 'apply-decision.yml', 'ramp-tag.yml', 'mail-to-job.yml'];
function workflowUrl(wf) {
  return 'https://api.github.com/repos/ASBCINC/LaborCalculator/actions/workflows/' + wf + '/dispatches';
}
async function dispatchGuarded(env, workflow, inputs) {
  const r = await fetch(workflowUrl(workflow), {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'asbc-dtools-relay', 'Content-Type': 'application/json' },
    body: JSON.stringify(Object.assign({ ref: 'main' }, inputs && Object.keys(inputs).length ? { inputs: inputs } : {}))
  });
  console.log('dispatch', workflow, r.status);
  return r.status;
}
async function guardCheck(request, env) {
  let body;
  try { body = JSON.parse(await request.text()); } catch (e) { return { err: json({ error: 'bad JSON' }, 400) }; }
  if (!env.MIRROR_GUARD) return { err: json({ error: 'MIRROR_GUARD not configured' }, 503) };
  if (!body || body.guard !== env.MIRROR_GUARD) return { err: json({ error: 'bad guard' }, 401) };
  return { body: body };
}
async function mirrorRoute(request, env) {
  const g = await guardCheck(request, env);
  if (g.err) return g.err;
  const items = g.body.items || [];
  if (!Array.isArray(items) || !items.length) return json({ ok: true, skipped: 'no items' });
  const payload = JSON.stringify(items);
  if (payload.length > 60000) return json({ error: 'items too large for one dispatch (' + payload.length + ' chars); split them' }, 413);
  const st = await dispatchGuarded(env, 'dashboard-inbox.yml', { items_json: payload });
  return st === 204 ? json({ ok: true, items: items.length }) : json({ error: 'GitHub said ' + st }, 502);
}
async function dispatchRoute(request, env) {
  const g = await guardCheck(request, env);
  if (g.err) return g.err;
  const wf = String(g.body.workflow || '');
  if (ALLOWED_WORKFLOWS.indexOf(wf) === -1) return json({ error: 'workflow not allowed' }, 400);
  const st = await dispatchGuarded(env, wf, g.body.inputs || {});
  return st === 204 ? json({ ok: true }) : json({ error: 'GitHub said ' + st }, 502);
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path === '/notify') {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
      if (request.method === 'POST') return notifyTechs(request, env);
      return new Response('Not found', { status: 404 });
    }
    if (path === '/decide' && request.method === 'POST') return decide(request, env);  // v11.50.0 Approve in Teams
    if (path === '/syncNow') {  // v14.42.0
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
      if (request.method === 'POST') return syncNow(request, env);
      return new Response('Not found', { status: 404 });
    }
    if (path === '/clientEmail') {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
      if (request.method === 'POST') return clientEmail(request, env);
      return new Response('Not found', { status: 404 });
    }
    if (path === '/ramp') {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
      if (request.method === 'POST') return rampRoute(request, env);
      return new Response('Not found', { status: 404 });
    }
    if (path === '/invite') {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
      if (request.method === 'POST') return invite(request, env);
      return new Response('Not found', { status: 404 });
    }
    if (path === '/recap') {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
      if (request.method === 'POST') {  // v14.23.1 FIX: since v11.69.0 every POST went to the PDF route, so "report submitted" Teams messages were refused ("service account only")
        if (/^application\/pdf/.test(request.headers.get('Content-Type') || '')) return recapRoute(request, env);
        let pb = {}; try { pb = await request.clone().json(); } catch (e) {}
        return pb.action ? recapRoute(request, env) : recap(request, env);  // no action = the Teams message for a submitted report
      }
      return new Response('Not found', { status: 404 });
    }
    if (path === '/mailjob' && request.method === 'POST') {  // v14.14.0 Power Automate "ASBC email to job" -> mail-to-job.yml
      const json = (o, st) => new Response(JSON.stringify(o), { status: st || 200, headers: { 'Content-Type': 'application/json' } });
      if (!env.MAIL_SECRET || request.headers.get('X-Mail-Secret') !== env.MAIL_SECRET) return json({ error: 'not allowed' }, 403);
      let b = {}; try { b = await request.json(); } catch (e) { return json({ error: 'bad request' }, 400); }
      const strip = h => String(h || '').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<br\s*\/?>|<\/p>|<\/div>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim();
      const mail = { id: String(b.id || '').slice(-120), from: String(b.from || '').slice(0, 120), fromName: String(b.fromName || '').slice(0, 80), subject: String(b.subject || '').slice(0, 200),
        body: strip(b.body).slice(0, 6000), received: String(b.received || b.receivedDateTime || '').slice(0, 40) };  // the flow sends the whole trigger body (triggerBody())
      if (!/@(asbc\.us|asbis\.com)$/i.test(mail.from)) return json({ ok: true, note: 'ignored: not from a work address' });
      const st = await dispatchGuarded(env, 'mail-to-job.yml', { mail_json: JSON.stringify(mail) });
      return json({ ok: st === 204, status: st });
    }
    if (path === '/docfile') {  // v14.4.0 backup upload of a PDF (proposal, drawings) to the job's SharePoint folder: Install Photos/<job>/Documents
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
      const json = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { ...CORS, 'Content-Type': 'application/json' } });
      if (request.method !== 'POST') return json({ error: 'POST only' }, 405);
      if (!env.SP_HOOK) return json({ error: 'SharePoint is not set up' }, 500);
      const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, ''); if (!token) return json({ error: 'sign in first' }, 401);
      let b = {}; try { b = await request.json(); } catch (e) { return json({ error: 'bad request' }, 400); }
      const pid = String(b.project || ''), id = pid || String(b.quote || ''); if (!/^[\w-]{1,100}$/.test(id)) return json({ error: 'bad job id' }, 400);  /* v14.33.0 project: a tracked large project (Projects page) */
      let users = {}, q = null; try { users = (await getDoc('config/users', token)).users || {}; q = await getDoc((pid ? 'bigProjects/' : 'quotes/') + encodeURIComponent(id), token); } catch (e) { return json({ error: 'you cannot add files to that ' + (pid ? 'project' : 'job') }, 403); }
      if (!users[jwtEmail(token)] && jwtEmail(token) !== String(env.ADMIN_EMAIL || '-').toLowerCase()) return json({ error: 'not approved' }, 403);
      const ext = pid ? (/\.(pdf|docx?|xlsx?|pptx?|csv|txt|dwg|png|jpe?g)$/i.exec(String(b.name || '')) || [])[1] : 'pdf'; if (!ext) return json({ error: 'file type not allowed' }, 400);
      const m = (pid ? /^data:[^;,]*;base64,(.+)$/ : /^data:application\/pdf;base64,(.+)$/).exec(String(b.content || '')); if (!m) return json({ error: pid ? 'could not read the file' : 'not a PDF' }, 400);
      if (m[1].length > 14e6) return json({ error: 'File too big (10 MB max)' }, 413);
      const name = String(b.name || 'document.pdf').replace(/["*:<>?\/\\|#%~&{}]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90).replace(/\.[A-Za-z0-9]{2,5}$/, '') + '.' + String(ext).toLowerCase();
      const folder = 'Install Photos/' + (pid ? photoFolder({ project: { dtoolsOppNumber: q.number, dtoolsProjectName: q.name } }, id) + '/Project Documents' : photoFolder(q, id) + '/Documents');
      const r = await fetch(env.SP_HOOK, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ folder, name, content: m[1] }) });
      console.log('docfile', id, name, r.status);
      if (r.status >= 300) return json({ error: 'SharePoint said ' + r.status }, 502);
      return json({ ok: true, name, url: 'https://asbisplc.sharepoint.com/sites/ASBCProjects/Shared%20Documents/' + folder.split('/').map(encodeURIComponent).join('/') + '/' + encodeURIComponent(name) });
    }
    if (path === '/spfile' && request.method === 'POST') {  // v14.2.0 nightly calendar backup (service account only) -> SP_HOOK, folder "Calendar Backups"
      const json = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { 'Content-Type': 'application/json' } });
      const sa = await saCaller((request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')); if (!sa) return json({ error: 'service account only' }, 403);
      if (!env.SP_HOOK) return json({ error: 'SP_HOOK not set' }, 500);
      let b = {}; try { b = await request.json(); } catch (e) {}
      const folder = String(b.folder || ''), name = String(b.name || ''), content = String(b.content || '');
      if (!/^Calendar Backups(\/[\w .-]{1,40})?$/.test(folder) || !/^[\w .-]{1,80}\.csv$/.test(name) || !content || content.length > 4e6) return json({ error: 'bad file' }, 400);
      const r = await fetch(env.SP_HOOK, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ folder, name, content }) });
      return json({ ok: r.status < 300, status: r.status });
    }
    if (path === '/photo') {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
      if (request.method === 'POST') return photoRoute(request, env);
      return new Response('Not found', { status: 404 });
    }
    if ((path === '/dispatch' || path === '/mirror') && request.method === 'GET') {
      const q = new URL(request.url).searchParams;
      const g = q.get('guard') || '';
      if (!env.MIRROR_GUARD) return json({ error: 'MIRROR_GUARD not configured' }, 503);
      if (g !== env.MIRROR_GUARD) return json({ error: 'bad guard' }, 401);
      if (path === '/mirror') {
        const payload = q.get('items_json') || '[]';
        if (payload.length > 7000) return json({ error: 'items_json too long for the GET form (' + payload.length + ' chars); use POST' }, 413);
        const st = await dispatchGuarded(env, 'dashboard-inbox.yml', { items_json: payload });
        return st === 204 ? json({ ok: true }) : json({ error: 'GitHub said ' + st }, 502);
      }
      const wf = String(q.get('workflow') || '');
      if (ALLOWED_WORKFLOWS.indexOf(wf) === -1) return json({ error: 'workflow not allowed' }, 400);
      const inputs = {};
      q.forEach((v, k) => { if (k !== 'guard' && k !== 'workflow') inputs[k] = v; });
      const st = await dispatchGuarded(env, wf, inputs);
      return st === 204 ? json({ ok: true }) : json({ error: 'GitHub said ' + st }, 502);
    }
    if (path.startsWith('/photo/') && request.method === 'GET') return photoGet(path, env);
    if (path.startsWith('/ics/') && (request.method === 'GET' || request.method === 'HEAD')) return icsGet(path);
    if (path === '/dispatch') {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
      if (request.method === 'POST') return dispatchRoute(request, env);
      return new Response('Not found', { status: 404 });
    }
    if (path === '/mirror') {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
      if (request.method === 'POST') return mirrorRoute(request, env);
      return new Response('Not found', { status: 404 });
    }
    if (path === '/recap') {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
      if (request.method === 'POST') return recap(request, env);
      return new Response('Not found', { status: 404 });
    }
    if (path === '/health' && request.method === 'GET') return health(env);
    if (!env.HOOK_SECRET || path !== `/hook/${env.HOOK_SECRET}`) return new Response('Not found', { status: 404 });
    // v11.50.0 a D-Tools change starts a light "calendar" run (calendar feed + team-request holds, ~1 min) instead of the full
    // hourly sync, and a burst of webhook calls starts at most one run per 2 minutes (GitHub queues one more behind a running one).
    if (env.PHOTOS) { const last = +(await env.PHOTOS.get('hook:last') || 0); if (Date.now() - last < 120000) return new Response('ok: run already started', { status: 200 });
      await env.PHOTOS.put('hook:last', String(Date.now()), { expirationTtl: 3600 }); }
    const status = await startSync(env, 'webhook', 'calendar');
    return new Response(status === 204 ? 'ok: calendar sync started' : `GitHub said ${status}`, { status: status === 204 ? 200 : 502 });
  },
  async scheduled(event, env, ctx) {
    // v14.25.0 hourly 6 AM-8 PM Pacific; overnight only at 8 PM, 11 PM, 2 AM and 5 AM (fewer database reads)
    const h = Number(new Date().toLocaleString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', hour12: false })) % 24;
    if ((h >= 6 && h < 20) || h % 3 === 2) ctx.waitUntil(startSync(env, 'cron')); else console.log('cron: overnight, sync skipped at', h);
    ctx.waitUntil(rampScan(env).catch(e => console.log('ramp scan', e.message)));  // v11.52.0
  }
};
