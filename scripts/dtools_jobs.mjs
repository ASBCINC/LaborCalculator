// v11.66.0 Hourly "Send job to D-Tools" push (option 3: no bookmark click). Run by .github/workflows/dtools-jobs.yml.
//   node scripts/dtools_jobs.mjs check  -> reads the dtoolsTasks queue (Firebase Admin); writes /tmp/dtq.json and count=N to
//                                          GITHUB_OUTPUT. Jobs stuck in "sending" over 90 min become failed (check D-Tools first).
//   node scripts/dtools_jobs.mjs push   -> only when count > 0: marks them "sending", signs in to D-Tools headlessly (same
//                                          sign-in as scripts/evening_pull.mjs), captures the app's own request headers and runs
//                                          the SAME tasks() code the ASBC sync bookmark runs (read out of calendar.html, so the two
//                                          never drift apart). Results go back to the queue; failures add one Needs-action item.
// v11.69.0 once a day (the 5 PM Pacific run, or STAGES=1) it also makes the D-Tools stage changes queued by job reports
//   (same stages() code as the bookmark) and drops one "here's what changed" note in the Needs-action inbox.
// v11.69.0 every run also (a) sets the installer task status from new job reports (Complete -> Completed, else In Progress)
//   and (b) attaches the job recap PDF to that task once the 24/7 PC has parked it in the relay (/recap). See jobSync() below.
// v11.71.0 field sync (FIELDSYNC below): for jobs in the next two weeks (and any job with unsent field changes) it refreshes
//   quote.dtParts (D-Tools product items: room, order/install status, ETA) and quote.dtNotes (project notes), sends the techs'
//   part marks (install status -> the D-Tools item; serial numbers -> one project note) and their notes (quote.notesOut).
// v11.74.0 off / blocked days (techDays, Install Calendar) -> D-Tools time off (DAYSYNC below): Off = reason PTO (Absence),
//   Blocked = reason "Other Work" (Contention); one commitment per person per entry, ids kept in techDays.dt {first: id}.
//   People added on the calendar get one, people taken off (or the whole entry removed: removed:true) are cancelled.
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

const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
async function pipeProjects(d) { try { const s = await d.collection('pipeline').doc('data').get(); return Object.values(JSON.parse((s.data() || {}).json || '{}').projects || {}); } catch (e) { return []; } }
const stageSlot = () => process.env.STAGES === '1' || Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', hourCycle: 'h23' }).format(new Date())) === 17;
async function pendingStages(d) {  // same rules as dtools-schedule.js pendingStages()
  const P = await pipeProjects(d), out = [];
  for (const s of (await d.collection('quotes').where('dtoolsStage.done', '==', false).get()).docs) {
    const q = s.data(), w = q.dtoolsStage || {}, pr = q.project || {};
    const p = P.find(x => x.id === pr.dtoolsOpportunityId) || P.find(x => fold(x.name) === fold(pr.dtoolsProjectName || q.label));
    const close = result => s.ref.set({ dtoolsStage: { done: true, result, appliedAt: new Date().toISOString() } }, { merge: true });
    if (!p) { await close('no open D-Tools project found'); continue; }
    if (String(p.stage || '').toLowerCase() === String(w.want).toLowerCase()) { await close('already ' + w.want); continue; }
    if (/completed/i.test(p.stage || '')) { await close('project already Completed; not reopened'); continue; }
    out.push({ quote: s.id, project: p.num || p.id, name: p.name, want: w.want, from: p.stage || '', url: p.url || '' });
  }
  return out.slice(0, 10);
}
async function stagesDone(d, R) {
  for (const r of (R || []).filter(r => r && r.quote)) { const ref = d.collection('quotes').doc(r.quote), t = (((await ref.get()).data() || {}).dtoolsStage || {}).tries || 0;
    await ref.set({ dtoolsStage: r.ok ? { done: true, result: r.from + ' → ' + r.want, appliedAt: new Date().toISOString(), via: 'hourly push' } : { done: t + 1 >= 3, tries: t + 1, result: 'failed: ' + (r.err || '') } }, { merge: true }); }
}

const RELAY = 'https://yellow-cloud-830a.a-ward-612.workers.dev';
async function relay(body) {
  const t = (await admin.app().options.credential.getAccessToken()).access_token;
  const r = await fetch(RELAY + '/recap', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify(body) });
  return r.json().catch(() => ({ ok: false, error: 'relay ' + r.status }));
}
// job reports whose installer task status still needs setting (same rules as dtools-schedule.js pendingTasks) and Complete
// reports whose recap PDF is parked and not uploaded yet. One item per job.
async function pendingJobs(d) {
  const P = await pipeProjects(d), since = new Date(Date.now() - 60 * 864e5).toISOString(), since14 = new Date(Date.now() - 14 * 864e5).toISOString(), out = [];  // statuses: reports from the last 14 days only
  const users = ((await d.collection('config').doc('users').get()).data() || {}).users || {};
  for (const s of (await d.collection('quotes').where('status', '==', 'closed').get()).docs) {
    const q = s.data(), j = q.job || {}, pr = q.project || {};
    if (q.isTemplate || q.jobDeleted || !j.submittedAt || j.submittedAt < since) continue;
    const dt = q.dtoolsTasks || {}, status = j.submittedAt >= since14 && dt.for !== j.submittedAt && !(dt.tries >= 3 && dt.triesFor === j.submittedAt);
    const upload = j.jobStatus === 'Complete' && (j.recapStash || {}).for === j.submittedAt && (j.dtoolsUploaded || {}).for !== j.submittedAt && !(j.uploadTries >= 3);
    if (!status && !upload) continue;
    const p = P.find(x => x.id === pr.dtoolsOpportunityId) || P.find(x => fold(x.name) === fold(pr.dtoolsProjectName || q.label)) || {};
    const techs = [...new Set((j.log || []).flatMap(r => Array.isArray(r.techs) ? r.techs : (r.who ? [r.who] : [])).concat((q.schedule || {}).techs || []))].map(e => (users[e] || {}).name || e);
    out.push({ quote: s.id, for: j.submittedAt, project: p.num || '', number: p.number || pr.dtoolsOppNumber || '', name: p.name || pr.dtoolsProjectName || q.label || '', url: p.url || '', techs,
      dates: [...new Set((j.log || []).map(r => r.date).filter(Boolean))].sort(), target: j.jobStatus === 'Complete' ? 'Completed' : 'In Progress',
      status, upload, taskIds: dt.for === j.submittedAt ? (dt.taskIds || []) : [] });
  }
  return out.slice(0, 10);
}
// runs IN the signed-in D-Tools page (calls: docs/dtools-write-api.md). Finds the installer task(s) for each job: tasks on D-Tools
// calendar events for that project around the report's dates, then tasks due/scheduled then, then the only open task with one
// of the techs on it. Never guesses between several.
const JOBSYNC = async (A, h, J) => {
  const H = Object.assign({}, h); delete H['Content-Type'];
  const post = (u, b) => fetch(A + u, { method: 'POST', headers: h, body: JSON.stringify(b) }).then(r => { if (!r.ok) throw new Error(u.split('?')[0].split('/').pop() + ' ' + r.status); return r.json().catch(() => ({})); });
  const day = (s, n) => { const x = new Date(s + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const f = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  let U = []; try { U = await fetch(A + 'Catalog/api/v1/Users/GetUsers', { headers: h }).then(r => r.json()); } catch (e) {}
  let PL = null;  // all projects (open, then archived) for jobs whose numeric project id isn't in the pipeline
  const plist = async ar => { let L = []; for (let pg = 1; pg <= 30; pg++) { let s = []; try { s = await post('Project/api/v1/Projects/GetProjectsByStages', { stageIds: [], stageGroupIds: [], priorityIds: [], buildingTypeIds: [], projectTypeIds: [], marketSectorIds: [], projectManagerIds: [], engineerIds: [], salespersonIds: [], leadTechnicianIds: [], siManagedTypeIds: [], fulfillmentLocationIds: [], branchIds: [], mappedIntegrationIds: [], unmappedIntegrationIds: [], archived: ar, fields: 'id,name,number', sort: '', page: pg, pageSize: 200 }) || []; } catch (e) { break; }
    const nw = s.flatMap(y => y.projects || []).filter(q => !L.some(z => z.id === q.id)); if (!nw.length) break; L = L.concat(nw); } return L; };
  const findPid = async x => { const n = f(x.number), m = f(x.name); if (!n && !m) return 0;
    for (const ar of [false, true]) { PL = PL || {}; if (!PL[ar]) PL[ar] = await plist(ar); const L = PL[ar];
      const hit = L.filter(p => (n && f(p.number) === n) || (m && f(p.name) === m)); if (hit.length === 1) return hit[0].id;
      const loose = L.filter(p => (n && f(p.number).includes(n)) || (m && f(p.name).includes(m))); if (loose.length === 1) return loose[0].id; }
    return 0; };
  const R = [];
  for (const x of J) {
    const r = { quote: x.quote, ok: false, taskIds: [], set: '', uploaded: false };
    try {
      const pid = Number(x.project) || await findPid(x); if (!pid) throw new Error('D-Tools project not found (' + (x.number || x.name) + ')');
      const tech = (U || []).filter(u => x.techs.some(n => f(n) === f(u.name) || (f(n).split(' ')[0] === f(u.name).split(' ')[0] && f(n).split(' ').length === 1))).map(u => u.id);
      const all = (await post('Project/api/v1/ProjectTasks/GetProjectTasks2', { includeNullOrEmptyDuDate: true, projectIds: [pid], resourceIds: [], statusIds: [1, 2, 3], search: '', sort: 'DueDate', page: 1, pageSize: 500 })).projectTasks || [];
      const mine = all.filter(t => !tech.length || (t.resourceIds || []).some(i => tech.includes(i)));  // a tech is on the task itself
      const near = all.filter(t => !(t.resourceIds || []).length || mine.includes(t));  // v11.69.2 or nobody is (crews are often only on the calendar event)
      let ids = (x.taskIds || []).filter(i => all.some(t => t.id === i)), how = 'saved';
      if (!ids.length && x.dates.length) { const a = day(x.dates[0], -3), b = day(x.dates[x.dates.length - 1], 1);
        const ev = (await post('Project/api/v1/Events/GetEvents3', { typeIds: [1, 2, 3], startDate: a, endDate: b, projectIds: [pid], resourceIds: [], ignoreCompletedProjectEvents: false, ignoreCompletedServiceCallEvents: true, search: '' })).events || [];
        ids = [...new Set(ev.filter(e => !tech.length || (e.resources || []).some(p => tech.includes(p.id) || tech.includes(p.resourceId) || U.some(u => tech.includes(u.id) && f(u.name) === f(p.name)))).flatMap(e => (e.tasks || []).map(t => t.id)))].filter(i => all.some(t => t.id === i)); how = 'calendar';
        if (!ids.length) { ids = near.filter(t => { const d = String(t.scheduledDate || t.dueDate || '').slice(0, 10); return d && d >= a && d <= b; }).map(t => t.id); how = 'due date'; } }
      if (!ids.length) { const open = mine.filter(t => t.statusId !== 3); if (open.length === 1) { ids = [open[0].id]; how = 'only open task'; } }
      if (!ids.length) throw new Error(near.length ? 'could not tell which of ' + near.length + ' tasks is this job (no task on the D-Tools calendar on the report dates)' : 'no task with ' + (x.techs.join(', ') || 'the techs') + ' on it');
      r.taskIds = ids; r.how = how; r.tasks = ids.map(i => (all.find(t => t.id === i) || {}).name || i);
      if (x.status) {
        if (x.target === 'Completed') { const go = ids.filter(i => (all.find(t => t.id === i) || {}).statusId !== 3);
          if (go.length) { const d = x.dates[x.dates.length - 1] || new Date().toISOString().slice(0, 10);
            const q = await fetch(A + 'Project/api/v1/ProjectTasks/MarkProjectTasksAsCompleted?projectId=' + pid + '&ids=' + go.join(',') + '&date=' + d.slice(5, 7) + '-' + d.slice(8, 10) + '-' + d.slice(0, 4), { method: 'PUT', headers: h });
            if (!q.ok) throw new Error('MarkProjectTasksAsCompleted ' + q.status); }
          r.set = go.length ? 'Completed' : 'already Completed';
        } else { const go = ids.filter(i => (all.find(t => t.id === i) || {}).statusId === 1);
          for (const i of go) await post('Project/api/v1/ProjectTasks/UpdateProjectTaskFields?id=' + i, [{ field: 'statusId', value: 2 }]);
          r.set = go.length ? 'In Progress' : 'already ' + ((all.find(t => t.id === ids[0]) || {}).status || 'set'); }
      }
      if (x.pdf) {
        const bin = atob(x.pdf), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        const fd = new FormData(); fd.append('files', new Blob([u8], { type: 'application/pdf' }), x.pdfName || 'Job Report.pdf');
        const q = await fetch(A + 'fileupload/api/v1/ProjectFileUpload/BulkUploadProjectTaskFiles?taskId=' + ids[0], { method: 'POST', headers: H, body: fd });
        if (!q.ok) throw new Error('recap upload ' + q.status); r.uploaded = true;
      }
      r.ok = true;
    } catch (e) { r.err = e.message; }
    R.push(r);
  }
  return R;
};

async function pendingField(d) {
  const P = await pipeProjects(d), today = new Date().toISOString().slice(0, 10), till = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10), out = [];
  const from = new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10);
  for (const s of (await d.collection('quotes').where('status', 'in', ['scheduled', 'submitted', 'closed']).get()).docs) {
    const q = s.data(), pr = q.project || {}; if (q.isTemplate || q.jobDeleted || q.mergedInto) continue;
    const marks = Object.entries(q.partMarks || {}).filter(([, m]) => m && m.at && !m.sent).map(([id, m]) => ({ id: Number(id), status: m.status || '', serials: (m.serials || []).filter(x => !(m.serialSent || []).includes(x)), by: m.by || '', at: m.at }));
    const notes = (q.notesOut || []).filter(n => n && n.id && !(q.notesSent || []).includes(n.id));
    const soon = q.status === 'scheduled' && ((q.schedule || {}).dates || []).some(x => x >= from && x <= till);
    if (!soon && !marks.length && !notes.length) continue;
    const p = P.find(x => x.id === pr.dtoolsOpportunityId) || P.find(x => fold(x.name) === fold(pr.dtoolsProjectName || q.label)) || {};
    out.push({ quote: s.id, project: p.num || '', number: p.number || pr.dtoolsOppNumber || '', name: p.name || pr.dtoolsProjectName || q.label || '', marks, notes });
  }
  out.sort((a, b) => (b.marks.length + b.notes.length) - (a.marks.length + a.notes.length));
  return out.slice(0, 30);
}
// runs IN the signed-in D-Tools page. Calls (recorded Dec 18, 2026): ProjectItems/GetProjectItems, ProjectItems/UpdateProjectItemFields
// [{field:'installStatusId', value}], ItemInstallStatuses/GetItemInstallStatuses, Notes/CreateProjectNote, Activities/GetActivities (notes).
const FIELDSYNC = async (A, h, F, names) => {
  const post = (u, b) => fetch(A + u, { method: 'POST', headers: h, body: JSON.stringify(b) }).then(r => { if (!r.ok) throw new Error(u.split('?')[0].split('/').pop() + ' ' + r.status); return r.json().catch(() => ({})); });
  const f = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const escH = s => String(s || '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  let ST = []; try { ST = await fetch(A + 'Catalog/api/v1/ItemInstallStatuses/GetItemInstallStatuses', { headers: h }).then(r => r.json()); } catch (e) {}
  const sid = n => (ST.find(s => f(s.name) === f(n)) || ST.find(s => f(s.stateName) === f(n)) || {}).id;
  let PL = null; const plist = async ar => { let L = []; for (let pg = 1; pg <= 30; pg++) { let s = []; try { s = await post('Project/api/v1/Projects/GetProjectsByStages', { stageIds: [], stageGroupIds: [], priorityIds: [], buildingTypeIds: [], projectTypeIds: [], marketSectorIds: [], projectManagerIds: [], engineerIds: [], salespersonIds: [], leadTechnicianIds: [], siManagedTypeIds: [], fulfillmentLocationIds: [], branchIds: [], mappedIntegrationIds: [], unmappedIntegrationIds: [], archived: ar, fields: 'id,name,number', sort: '', page: pg, pageSize: 200 }) || []; } catch (e) { break; }
    const nw = s.flatMap(y => y.projects || []).filter(q => !L.some(z => z.id === q.id)); if (!nw.length) break; L = L.concat(nw); } return L; };
  const findPid = async x => { const n = f(x.number), m = f(x.name); if (!n && !m) return 0; PL = PL || {};
    for (const ar of [false, true]) { if (!PL[ar]) PL[ar] = await plist(ar); const L = PL[ar];
      const hit = L.filter(p => (n && f(p.number) === n) || (m && f(p.name) === m)); if (hit.length === 1) return hit[0].id; } return 0; };
  const R = [];
  for (const x of F) {
    const r = { quote: x.quote, ok: false, sentMarks: [], sentNotes: [] };
    try {
      const pid = Number(x.project) || await findPid(x); if (!pid) throw new Error('D-Tools project not found');
      const ir = await post('Project/api/v1/ProjectItems/GetProjectItems?projectId=' + pid, { changeOrderId: null, approved: true, filterBy: null, page: 1, pageSize: 500, packageId: null, parentId: null, sort: null, search: '', includeItemsCount: false, ids: [], typeIds: [], includeTotalProjectRequiredQuantity: false, locationIds: [], systemIds: [], phaseIds: [], itemIds: [], supplierIds: [], orderStateIds: [], installStateIds: [], categoryIds: [], brandIds: [] });
      const items = (ir.items || []).filter(i => f(i.type) === 'product' && !i.clientSupplied && !/installation supplies/i.test(i.category || ''));
      for (const m of x.marks) {
        const it = items.find(i => i.id === m.id); if (!it) { r.sentMarks.push({ id: m.id, at: m.at, skip: 'item no longer on the project' }); continue; }
        if (m.status && f(m.status) !== f(it.installStatus)) { const v = sid(m.status); if (!v) throw new Error('install status "' + m.status + '" not found in D-Tools');
          const q = await fetch(A + 'Project/api/v1/ProjectItems/UpdateProjectItemFields?id=' + it.id, { method: 'PUT', headers: h, body: JSON.stringify([{ field: 'installStatusId', value: v }]) });
          if (!q.ok) throw new Error('UpdateProjectItemFields ' + q.status); it.installStatus = m.status; }
        r.sentMarks.push({ id: m.id, at: m.at, serials: m.serials });
      }
      const sn = x.marks.filter(m => m.serials.length).map(m => { const it = items.find(i => i.id === m.id) || {}; return `<li>${escH(it.location || 'No room')} · ${escH(it.model || it.shortName || it.name || 'Item')}: ${m.serials.map(escH).join(', ')}</li>`; });
      if (sn.length) await post('Catalog/api/v1/Notes/CreateProjectNote', { id: 0, objectId: pid, content: `<p><b>Serial numbers</b> (ASBC Tools, ${escH(names[x.marks.find(m => m.serials.length).by] || 'installer')}):</p><ul>${sn.join('')}</ul>`, correlationId: null, recipientIds: [], isPinned: false });
      for (const n of x.notes) { await post('Catalog/api/v1/Notes/CreateProjectNote', { id: 0, objectId: pid, content: `<p>${escH(n.text).replace(/\n/g, '<br>')}</p><p><i>From ASBC Tools: ${escH(names[n.by] || n.by)}</i></p>`, correlationId: null, recipientIds: [], isPinned: false }); r.sentNotes.push(n.id); }
      const ac = await fetch(A + 'Catalog/api/v1/Activities/GetActivities?entityId=22&objectId=' + pid + '&includeActivities=false&includeNotes=true&page=1&pageSize=20&activitySource=0', { headers: h }).then(q => q.json()).catch(() => ({}));
      const txt = s => { const d = document.createElement('div'); d.innerHTML = String(s || '').replace(/<\/(p|li|div)>/g, '\n').replace(/<br\s*\/?>/g, '\n'); return d.textContent.replace(/\n{3,}/g, '\n\n').trim().slice(0, 800); };
      r.notes = (ac.activities || []).filter(a => a.content).map(a => ({ id: a.id, by: a.user || a.endUserName || a.by || '', at: a.createdOn ? (/[zZ]|[+-]\d\d:?\d\d$/.test(a.createdOn) ? a.createdOn : a.createdOn + 'Z') : '', text: txt(a.content) })).slice(0, 20);
      r.parts = items.map(i => ({ id: i.id, name: i.model || i.shortName || i.name || 'Item', qty: Number(i.quantity) || 1, loc: i.location || '', install: i.installStatus || '', order: i.orderStatus || '', eta: i.orderEtaDate || '' })).slice(0, 300);
      r.ok = true;
    } catch (e) { r.err = e.message; }
    R.push(r);
  }
  return R;
};

async function pendingDays(d) {
  const from = new Date(Date.now() - 864e5).toISOString().slice(0, 10), out = [];
  const users = ((await d.collection('config').doc('users').get()).data() || {}).users || {};
  const full = {}; Object.values(users).filter(u => u && u.role === 'tech' && u.name).forEach(u => { full[String(u.name).trim().split(/\s+/)[0].toLowerCase()] = u.name; });
  for (const s of (await d.collection('techDays').where('to', '>=', from).get()).docs) {
    const x = s.data(); if (x.type === 'work') { if (x.removed) await s.ref.delete(); continue; }  // working overrides stay in ASBC Tools
    const dt = x.dt || {}, want = x.removed ? [] : (x.people || []);
    const add = want.filter(n => !dt[n]), drop = Object.keys(dt).filter(n => !want.includes(n));
    if (!add.length && !drop.length) { if (x.removed) await s.ref.delete(); continue; }
    out.push({ id: s.id, type: x.type, dates: (x.dates || []).filter(v => v >= from), note: x.note || '', byName: x.byName || '', add: add.map(n => ({ n, full: full[n] || n })), drop: drop.map(n => ({ n, cid: dt[n] })), removed: !!x.removed });
  }
  return out.slice(0, 20);
}
// runs IN the signed-in D-Tools page (calls found Dec 21, 2026: ResourceCommitments/CreateResourceCommitment {resourceId,
// reasonId, dates[], allDay, note}; PUT ResourceCommitments/CancelResourceCommitment?id=; ResourceCommitmentReasons/GetResourceCommitmentReasons?classId=)
const DAYSYNC = async (A, h, D) => {
  const f = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const get = u => fetch(A + u, { headers: h }).then(r => { if (!r.ok) throw new Error(u.split('?')[0].split('/').pop() + ' ' + r.status); return r.json(); });
  const U = await get('Catalog/api/v1/Users/GetUsers').catch(() => []);
  const R1 = await get('Catalog/api/v1/ResourceCommitmentReasons/GetResourceCommitmentReasons?classId=1&activeOnly=true').catch(() => []);
  const R2 = await get('Catalog/api/v1/ResourceCommitmentReasons/GetResourceCommitmentReasons?classId=2&activeOnly=true').catch(() => []);
  const reason = { off: (R1.find(r => f(r.name) === 'pto') || R1[0] || {}).id, block: (R2.find(r => f(r.name) === 'other work') || R2[0] || {}).id };
  const uid = full => { const hit = U.filter(u => f(u.name) === f(full)); if (hit.length === 1) return hit[0].id; const fn = f(full).split(' ')[0], h2 = U.filter(u => u.active !== false && f(u.name).split(' ')[0] === fn); return h2.length === 1 ? h2[0].id : 0; };
  const R = [];
  for (const x of D) {
    const r = { id: x.id, added: {}, dropped: [], errs: [] };
    for (const p of x.drop) {
      try { const q = await fetch(A + 'Catalog/api/v1/ResourceCommitments/CancelResourceCommitment?id=' + encodeURIComponent(p.cid), { method: 'PUT', headers: h }); if (!q.ok && q.status !== 404) throw new Error('cancel ' + q.status); r.dropped.push(p.n); }
      catch (e) { r.errs.push(p.n + ': ' + e.message); }
    }
    if (x.dates.length) for (const p of x.add) {
      try { const id = uid(p.full); if (!id) throw new Error('no D-Tools user named ' + p.full); if (!reason[x.type]) throw new Error('time-off reason not found in D-Tools');
        const q = await fetch(A + 'Catalog/api/v1/ResourceCommitments/CreateResourceCommitment', { method: 'POST', headers: h, body: JSON.stringify({ resourceId: id, reasonId: reason[x.type], dates: x.dates, allDay: true, note: ('ASBC Tools: ' + (x.type === 'off' ? 'Off' : 'Blocked, not available to schedule') + (x.note ? ' (' + x.note + ')' : '') + (x.byName ? ' · added by ' + x.byName : '')).slice(0, 250) }) });
        if (!q.ok) throw new Error('create ' + q.status); const j = await q.json(); r.added[p.n] = j.id; }
      catch (e) { r.errs.push(p.n + ': ' + e.message); }
    }
    R.push(r);
  }
  return R;
};

async function check() {
  const d = db(), col = d.collection('dtoolsTasks'), now = Date.now();
  for (const s of (await col.where('status', '==', 'sending').get()).docs) {
    const x = s.data(); if (now - new Date(x.sendingAt || 0).getTime() < 90 * 60000) continue;
    await s.ref.set({ status: 'failed', result: { ok: false, step: 'interrupted', err: 'the hourly push stopped part-way; check the project in D-Tools before tapping Retry (the task may already exist)', at: new Date().toISOString() } }, { merge: true });
    console.log('marked interrupted:', s.id);
  }
  const T = (await col.where('status', '==', 'approved').get()).docs.map(s => ({ id: s.id, ...s.data() })).sort((a, b) => String(a.at).localeCompare(String(b.at))).slice(0, 5).map(shape);
  const P = stageSlot() ? await pendingStages(d) : [], J = await pendingJobs(d), F = await pendingField(d), D = await pendingDays(d);
  console.log(`${D.length} off/blocked day entr(ies) to sync to D-Tools time off`);
  const users = ((await d.collection('config').doc('users').get()).data() || {}).users || {}, names = Object.fromEntries(Object.entries(users).map(([e, u]) => [e, (u || {}).name || e]));
  fs.writeFileSync(Q, JSON.stringify({ T, P, J, F, D, names }));
  console.log(`${F.length} job(s) for the field sync (parts/notes)` + (F.some(x => x.marks.length || x.notes.length) ? '; sending ' + F.reduce((a, x) => a + x.marks.length, 0) + ' part mark(s), ' + F.reduce((a, x) => a + x.notes.length, 0) + ' note(s)' : ''));
  console.log(`${J.length} job report(s) to sync` + (J.length ? ': ' + J.map(x => x.name + (x.status ? ' → ' + x.target : '') + (x.upload ? ' + recap' : '')).join('; ') : ''));
  console.log(`${T.length} approved job(s) waiting` + (T.length ? ': ' + T.map(x => x.name + ' / ' + (x.pname || x.number)).join('; ') : ''));
  console.log(stageSlot() ? `${P.length} stage change(s) waiting` + (P.length ? ': ' + P.map(x => x.name + ' → ' + x.want).join('; ') : '') : 'stage changes: only in the 5 PM run');
  out('count', T.length + P.length + J.length + F.length + D.length);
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
function bmSource(start, end) {  // a function out of the bookmark (calendar.html's DT_BOOKMARK string)
  const h = fs.readFileSync(path.join(ROOT, 'calendar.html'), 'utf8'), m = h.match(/const DT_BOOKMARK = ("(?:[^"\\]|\\.)*");/);
  if (!m) throw new Error('DT_BOOKMARK not found in calendar.html');
  const bm = JSON.parse(m[1]), a = bm.indexOf(start), b = bm.indexOf(end, a);
  if (a < 0 || b < 0) throw new Error(start + ' not found in the bookmark');
  return bm.slice(a, b + end.length);
}
function tasksSource() {  // the bookmark's own tasks() function, out of calendar.html's DT_BOOKMARK string
  const h = fs.readFileSync(path.join(ROOT, 'calendar.html'), 'utf8'), m = h.match(/const DT_BOOKMARK = ("(?:[^"\\]|\\.)*");/);
  if (!m) throw new Error('DT_BOOKMARK not found in calendar.html');
  const bm = JSON.parse(m[1]), a = bm.indexOf('const tasks=async T=>{'), b = bm.indexOf('R.push(r)}return R};', a);
  if (a < 0 || b < 0) throw new Error('tasks() not found in the bookmark');
  return bm.slice(a, b + 'R.push(r)}return R};'.length);
}

async function push() {
  const q0 = JSON.parse(fs.readFileSync(Q, 'utf8')), T = Array.isArray(q0) ? q0 : (q0.T || []), P = Array.isArray(q0) ? [] : (q0.P || []), J = (Array.isArray(q0) ? [] : (q0.J || [])), F = q0.F || [], D = q0.D || [], names = q0.names || {};
  if (!T.length && !P.length && !J.length && !F.length && !D.length) return console.log('nothing to push');
  db();
  for (const x of J.filter(x => x.upload)) {  // the parked recap PDF (v11.72.1 raw bytes from the relay)
    try { const t = (await admin.app().options.credential.getAccessToken()).access_token;
      const r = await fetch(RELAY + '/recap', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify({ action: 'get', quote: x.quote }) });
      if (r.ok && /pdf/.test(r.headers.get('content-type') || '')) { x.pdf = Buffer.from(await r.arrayBuffer()).toString('base64'); x.pdfName = decodeURIComponent(r.headers.get('x-recap-name') || '') || 'Job Report.pdf'; }
      else { const o = await r.json().catch(() => ({})); x.upload = false; x.noPdf = o.error || ('relay ' + r.status); }
    } catch (e) { x.upload = false; x.noPdf = e.message; }
    console.log(`recap ${x.name}: ` + (x.pdf ? `PDF ${Math.round(x.pdf.length * 0.75 / 1024)} KB` : 'NOT fetched: ' + x.noPdf));
  }
  for (const x of J.filter(x => /no recap PDF parked/.test(x.noPdf || '')))  // expired or lost: the 24/7 PC builds it again tonight
    await d.collection('quotes').doc(x.quote).update({ 'job.recapStash': admin.firestore.FieldValue.delete() }).catch(() => {});
  const d = db(), col = d.collection('dtoolsTasks'), src = tasksSource(), ssrc = bmSource('const stages=async P=>{', '}}return R};'), now = () => new Date().toISOString();
  for (const x of T) await col.doc(x.id).set({ status: 'sending', sendingAt: now() }, { merge: true });
  const back = async why => { for (const x of T) await col.doc(x.id).set({ status: 'approved', sendingAt: null }, { merge: true }); throw new Error(why); };
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: true });
  let TR, SR, JR, FR, DR;
  try {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    page.setDefaultTimeout(60000);
    await page.goto('https://d-tools.cloud/', { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(5000);
    try { if (await loginForm(page)) { if (!EMAIL || !PASS) throw new Error('no DTOOLS_EMAIL/DTOOLS_PASSWORD secrets'); await signIn(page); } await pickAccount(page); }
    catch (e) { await page.screenshot({ path: '/tmp/dt_fail.png', fullPage: true }).catch(() => {}); await back('D-Tools sign-in failed: ' + e.message); }
    const res = await page.evaluate(async ({ src, ssrc, jsrc, fsrc, dsrc, T, P, J, F, D, names }) => {
      const H = {}, o = XMLHttpRequest.prototype.setRequestHeader;
      XMLHttpRequest.prototype.setRequestHeader = function (k, v) { H[k] = v; return o.apply(this, arguments); };
      try { history.pushState({}, '', location.pathname === '/projects' ? '/dashboard/opportunities' : '/projects'); dispatchEvent(new PopStateEvent('popstate'));
        for (let i = 0; i < 30 && !H.DTToken; i++) await new Promise(r => setTimeout(r, 500)); } finally { XMLHttpRequest.prototype.setRequestHeader = o; }
      if (!H.DTToken) return { noToken: true };
      const A = 'https://api.d-tools.cloud/', h = { Authorization: H.Authorization, 'Ocp-Apim-Subscription-Key': H['Ocp-Apim-Subscription-Key'], DTToken: H.DTToken, 'Content-Type': 'application/json', Accept: 'application/json', 'Referrer-Full-URL': location.href };
      const tasks = new Function('A', 'h', src + ';return tasks;')(A, h), stages = new Function('A', 'h', ssrc + ';return stages;')(A, h);
      const jobSync = new Function('return ' + jsrc)();
      return { SR: P.length ? await stages(P.map(({ url, ...x }) => x)) : [], TR: T.length ? await tasks(T) : [], JR: J.length ? await jobSync(A, h, J.filter(x => x.status || x.pdf)) : [], FR: F.length ? await new Function('return ' + fsrc)()(A, h, F, names) : [], DR: D.length ? await new Function('return ' + dsrc)()(A, h, D) : [] };
    }, { src, ssrc, jsrc: JOBSYNC.toString(), fsrc: FIELDSYNC.toString(), dsrc: DAYSYNC.toString(), T, P, J, F, D, names });
    if (res.noToken) { await page.screenshot({ path: '/tmp/dt_fail.png', fullPage: true }).catch(() => {}); await back('no D-Tools session token (signed out?)'); }
    TR = res.TR; SR = res.SR; JR = res.JR; FR = res.FR; DR = res.DR;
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
  if (SR && SR.length) {
    await stagesDone(d, SR);
    const ok = SR.filter(r => r.ok), bad = SR.filter(r => !r.ok), day = now().slice(0, 10);
    SR.forEach(r => console.log(`stage ${r.name}: ` + (r.ok ? `${r.from || '?'} → ${r.want}` : 'FAILED ' + r.err)));
    fails.push({ id: 'dtstages-' + day, title: `D-Tools stages updated: ${ok.length} changed` + (bad.length ? `, ${bad.length} failed` : ''), source: 'dtools', kind: bad.length ? 'action' : 'review',
      detail: SR.map(r => `${r.name}: ` + (r.ok ? `${r.from || '?'} → ${r.want}` : `FAILED (${r.err}); tried again tomorrow, up to 3 times`)).join(' · ') + '. From job reports; made by the daily 5 PM push.', url: (SR.find(r => r.url) || {}).url || '' });
  }
  for (const r of JR || []) {  // installer task status + recap upload
    const x = J.find(y => y.quote === r.quote) || {}, ref = d.collection('quotes').doc(r.quote), cur = ((await ref.get()).data() || {}), dt = cur.dtoolsTasks || {}, at = now();
    console.log(`job ${x.name}: ` + (r.ok ? `task ${(r.tasks || []).join(', ')} (${r.how})` + (r.set ? ' → ' + r.set : '') + (r.uploaded ? ', recap attached' : '') : 'FAILED ' + r.err));
    if (r.ok) {
      if (x.status) await ref.set({ dtoolsTasks: { for: x.for, at, result: r.set ? (/^already/.test(r.set) ? r.set : 'set to ' + r.set) : 'checked', taskIds: r.taskIds, via: 'hourly push' } }, { merge: true });
      else if (r.taskIds.length && dt.for === x.for) await ref.set({ dtoolsTasks: { taskIds: r.taskIds } }, { merge: true });
      if (r.uploaded) { await ref.update({ 'job.dtoolsUploaded': { for: x.for, at, by: 'hourly push' } }); await relay({ action: 'del', quote: r.quote }).catch(() => {}); }
    } else {
      const tries = (dt.triesFor === x.for ? dt.tries || 0 : 0) + 1;
      if (x.status) await ref.set({ dtoolsTasks: { tries, triesFor: x.for, lastErr: r.err, lastAt: at } }, { merge: true });
      if (x.upload) await ref.update({ 'job.uploadTries': ((cur.job || {}).uploadTries || 0) + 1 });
      if (tries >= 3 || (!x.status && x.upload))
        fails.push({ id: 'dtsync-' + r.quote + '-' + String(x.for).slice(0, 16), title: `D-Tools task not updated: ${x.name}`.slice(0, 120), source: 'dtools', kind: 'action', project: x.name,
          detail: `${r.err}. Set the installer task to ${x.target}` + (x.upload ? ' and attach the job recap PDF' : '') + ' by hand in D-Tools (tried 3 times).', url: x.url || ('https://asbcinc.github.io/LaborCalculator/jobs.html?quote=' + encodeURIComponent(r.quote)) });
    }
  }
  for (const r of FR || []) {  // field sync results
    const x = F.find(y => y.quote === r.quote) || {}, ref = d.collection('quotes').doc(r.quote), at = now();
    if (!r.ok) { console.log(`field ${x.name}: FAILED ${r.err}`);
      if (x.marks.length || x.notes.length) fails.push({ id: 'dtfield-' + r.quote + '-' + at.slice(0, 10), title: `Tech updates not sent to D-Tools: ${x.name}`.slice(0, 120), source: 'dtools', kind: 'action', project: x.name, detail: `${r.err}. ${x.marks.length} part update(s), ${x.notes.length} note(s) are waiting; they retry every hour.`, url: 'https://asbcinc.github.io/LaborCalculator/jobs.html?quote=' + encodeURIComponent(r.quote) });
      continue; }
    await ref.update({ dtParts: { at, items: r.parts }, dtNotes: { at, list: r.notes } });
    const upd = {}, FV = admin.firestore.FieldValue, curM = (((await ref.get()).data() || {}).partMarks) || {};
    if (r.sentNotes.length) upd.notesSent = FV.arrayUnion(...r.sentNotes);
    for (const m of r.sentMarks) { const pm = {};
      if ((m.serials || []).length) pm.serialSent = FV.arrayUnion(...m.serials);
      if ((curM[m.id] || {}).at === m.at) pm.sent = at;  // a newer tap on the phone since this run read it stays unsent
      if (m.skip) pm.skip = m.skip;
      if (Object.keys(pm).length) (upd.partMarks = upd.partMarks || {})[m.id] = pm; }
    if (Object.keys(upd).length) await ref.set(upd, { merge: true });
    console.log(`field ${x.name}: ${r.parts.length} part line(s), ${r.notes.length} note(s)` + (r.sentMarks.length ? `, sent ${r.sentMarks.length} part mark(s)` : '') + (r.sentNotes.length ? `, sent ${r.sentNotes.length} note(s)` : ''));
  }
  for (const r of DR || []) {  // off / blocked days -> D-Tools time off
    const x = D.find(y => y.id === r.id) || {}, ref = d.collection('techDays').doc(r.id), FV = admin.firestore.FieldValue, upd = {};
    Object.entries(r.added).forEach(([n, id]) => { upd['dt.' + n] = id; }); r.dropped.forEach(n => { upd['dt.' + n] = FV.delete(); });
    upd.dtAt = now(); upd.dtErr = r.errs.join('; ').slice(0, 300);
    const left = Object.keys(x.drop ? Object.fromEntries(x.drop.map(p => [p.n, 1])) : {}).filter(n => !r.dropped.includes(n));
    if (x.removed && !left.length) await ref.delete().catch(() => {}); else await ref.update(upd).catch(e => console.log('techDays update', e.message));
    console.log(`time off ${x.type} ${x.dates && x.dates[0]}: +${Object.keys(r.added).join(',') || '-'} -${r.dropped.join(',') || '-'}` + (r.errs.length ? ' ERRORS ' + r.errs.join('; ') : ''));
    if (r.errs.length) fails.push({ id: 'dtdays-' + r.id + '-' + now().slice(0, 10), title: 'Off / blocked day not copied to D-Tools', source: 'dtools', kind: 'action', detail: r.errs.join('; ').slice(0, 500) + '. It retries every hour; add the time off in D-Tools by hand if it keeps failing.', url: 'https://asbcinc.github.io/LaborCalculator/calendar.html' });
  }
  if (fails.length) await addItems(d, fails);
}

(MODE === 'push' ? push() : check()).then(() => process.exit(0)).catch(async e => {
  console.log('::error::' + e.message);
  try { await addItems(db(), [{ id: 'dtjob-run-' + new Date().toISOString().slice(0, 13), title: 'Hourly D-Tools job push failed', detail: e.message.slice(0, 500) + ' The queued jobs are still waiting; they will be tried again next hour (or use ASBC sync).', source: 'dtools', kind: 'action', url: 'https://github.com/ASBCINC/LaborCalculator/actions/workflows/dtools-jobs.yml', at: new Date().toISOString() }]); } catch (x) {}
  process.exit(1);
});
