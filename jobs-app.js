// BUILT FILE: do not edit. Edit src/jobs/*.js, then run: python3 scripts/release.py build

// v8.14.0 Jobs: Won -> Scheduled (admin assigns dates + techs) -> techs log actual hours per item,
// a daily time log and a recap -> Submitted -> admin approves (Closed; feeds Labor Calibration) or sends back.
firebase.initializeApp({ apiKey: "AIzaSyCSf560VkBf2esIH5rC-_Vcx349o7iIC-0", authDomain: "asbc-calculator.firebaseapp.com", projectId: "asbc-calculator" });
const db = firebase.firestore();
// v8.18.0: works offline on site. Data the tech has opened is kept on the device; saves made with no signal
// are queued and sync automatically when the connection returns.
try { db.enablePersistence()  /* v11.35.0 single-tab: a frozen background tab no longer holds up new pages */.catch(() => {}); } catch (e) {}
async function save(ref, data) {
  const p = ref.set(data, { merge: true });
  if (!navigator.onLine) { flash('No signal: saved on this device. It will sync automatically when you are back online.'); p.catch(() => {}); return; }
  // v11.70.0 weak signal (phone says online, nothing gets through): don't leave the tech waiting; it's already saved on the phone
  const slow = await Promise.race([p.then(() => false), new Promise(r => setTimeout(() => r(true), 6000))]);
  if (slow) { flash('Weak signal: saved on this device. It will sync automatically when the signal improves.'); p.catch(() => {}); }
}
function flash(t) { let b = document.getElementById('flash'); if (!b) { b = document.createElement('div'); b.id = 'flash'; b.className = 'no-print'; b.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;background:var(--tc-card,#FFFFFF);border:1px solid var(--tc-accent,#1F6FD1);color:var(--tc-tx,#1F2937);padding:10px 12px;border-radius:10px;font-size:13px;z-index:99'; document.body.appendChild(b); } b.textContent = t; b.style.display = ''; clearTimeout(b._t); b._t = setTimeout(() => b.style.display = 'none', 5000); }
window.addEventListener('offline', () => flash('You are offline. Keep working; your entries will sync later.'));
window.addEventListener('online', () => flash('Back online: syncing your saved entries.'));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hrs = v => (Math.round((Number(v) || 0) * 100) / 100).toFixed(2);
// v8.19.0: the installer's job status, picked on the recap
const JOB_STATUSES = ['In Progress', 'Complete', 'Sales Follow up', 'PM Follow up', 'Cancelled'];
const jsColor = s => ({ 'Complete': 'st-closed', 'In Progress': 'st-scheduled', 'Sales Follow up': 'st-submitted', 'PM Follow up': 'st-submitted', 'Cancelled': '' })[s] || '';
const jsBadge = s => s ? `<span class="st ${jsColor(s)}">${esc(String(s).toUpperCase())}</span>` : '';
const jsSelect = cur => `<div class="qmeta" style="margin-top:4px">Job status (required)</div><select id="jobStatus"><option value="">Select status…</option>${JOB_STATUSES.map(x => `<option ${x === cur ? 'selected' : ''}>${x}</option>`).join('')}</select>`;
// v8.20.0: customer sign-off (signoff.html). Required to submit a job as Complete, unless the tech records
// that the client was not present / declined, with a reason.
const SO_Q = [['look', 'Satisfied with the look and feel of the install'], ['av', 'Satisfied with sound and video quality'], ['confident', 'Confident operating the system'], ['issues', 'Any issues with the install']];
const SKIP = { 'not-present': 'Client not present', 'declined': 'Client declined to sign' };
const isSigned = q => !!(q && q.signoff && q.signoff.status === 'signed');
function signoffBox(q) {
  const so = q && q.signoff, sk = ((q && q.job) || {}).signoffSkip || {}, signed = isSigned(q);
  return `<div id="soCard" class="no-print" style="border-top:1px solid var(--line);margin-top:12px;padding-top:10px"><div class="sect" style="margin-top:0">Customer sign-off ${signed ? '<span class="st st-closed">SIGNED</span>' : '<span style="text-transform:none;letter-spacing:0;font-weight:400">(required to mark Complete)</span>'}</div>
    ${signed ? `<div class="qmeta">Signed by <b>${esc(so.name)}</b> · ${esc(new Date(so.signedAt).toLocaleString('en-US'))}${so.concerns ? ' · <span style="color:var(--tc-bad,#B42318)">client noted concerns</span>' : ''}</div>` : '<div class="qmeta">Fill in the recap first, then tap below and hand the device to the client.</div>'}
    <div class="qactions"><button type="button" class="qbtn ${signed ? '' : 'gold'}" id="soOpen">${signed ? 'Redo customer sign-off' : 'Open customer sign-off'}</button></div>
    ${signed ? '' : `<div class="qmeta" style="margin-top:8px">Can't get a signature?</div><div class="row2"><select id="soSkip"><option value="">—</option>${Object.entries(SKIP).map(([k, v]) => `<option value="${k}" ${sk.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select><input id="soReason" placeholder="Reason" value="${esc(sk.reason || '')}"></div>`}</div>`;
}
function signoffSkip() { const s = document.getElementById('soSkip'); if (!s || !s.value) return null; return { status: s.value, reason: (document.getElementById('soReason').value || '').trim(), at: new Date().toISOString(), by: ME.email }; }
function signoffProblem(q, jobStatus, skip) {
  if (jobStatus !== 'Complete' || isSigned(q)) return '';
  if (skip && skip.reason) return '';
  return skip ? 'Add a reason why the client could not sign.' : 'Complete jobs need the customer sign-off. Tap "Open customer sign-off", or pick "Client not present / declined" and give a reason.';
}
function signoffReport(q) {
  const so = q.signoff, sk = (q.job || {}).signoffSkip;
  if (isSigned(q)) {
    const a = so.answers || {}, good = (k, v) => k === 'issues' ? v === 'no' : v === 'yes';
    const sig = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(so.signature || '') ? `<img src="${so.signature}" alt="Client signature" style="display:block;max-width:320px;width:100%;background:var(--tc-card,#fff);border:1px solid #ccc;border-radius:8px;margin-top:8px">` : '';
    return `<div class="card" style="${so.concerns ? 'border-color:var(--tc-badline,#F1A9A0)' : ''}"><div class="sect" style="margin-top:0">Customer sign-off ${so.concerns ? '<span class="st" style="color:var(--tc-bad,#B42318);border-color:var(--tc-badline,#F1A9A0)">CLIENT CONCERNS</span>' : '<span class="st st-closed">SIGNED</span>'}</div>
      <table>${SO_Q.map(([k, t]) => `<tr><td>${t}</td><td class="right ${a[k] ? (good(k, a[k]) ? 'pos' : 'neg') : ''}"><b>${a[k] === 'yes' ? 'Yes' : a[k] === 'no' ? 'No' : '—'}</b></td></tr>`).join('')}</table>
      ${so.issuesText ? `<div class="qmeta" style="margin-top:8px">Issue described by the client</div><div style="white-space:pre-wrap">${esc(so.issuesText)}</div>` : ''}
      ${so.comments ? `<div class="qmeta" style="margin-top:8px">Client comments</div><div style="white-space:pre-wrap">${esc(so.comments)}</div>` : ''}
      <div style="margin-top:10px">✓ The client acknowledged that the installation meets their expectations.</div>${sig}
      <div class="qmeta" style="margin-top:4px">Signed by <b>${esc(so.name)}</b> · ${esc(new Date(so.signedAt).toLocaleString('en-US'))} · collected by ${esc(nameOf(so.collectedBy))}</div></div>`;
  }
  if (sk && sk.status) return `<div class="card"><div class="sect" style="margin-top:0">Customer sign-off</div><div style="color:var(--tc-orange,#A1440B)">${esc(SKIP[sk.status] || sk.status)}</div>${sk.reason ? `<div class="qmeta">${esc(sk.reason)}</div>` : ''}</div>`;
  if ((q.job || {}).jobStatus === 'Complete') return '<div class="card"><div class="sect" style="margin-top:0">Customer sign-off</div><div class="qmeta">Not collected.</div></div>';
  return '';
}
// v10.6.0: install photos are taken IN the app (phone camera), shrunk to ~1600px JPEG and kept in Cloudflare Workers KV
// through the relay (/photo). The job keeps the list in job.photos.list [{k, at, by}]; each photo saves the moment it is taken.
// Older jobs that used the Microsoft Forms link keep {uploaded: true} with no list (their photos are in Anthony's OneDrive).
const PHOTO_URL = 'https://yellow-cloud-830a.a-ward-612.workers.dev/photo';
let PHOTOS = [], PHOTO_JOB = '';
const PHOTO_LOCAL = {};  // v10.7.0 photos taken this visit show from the phone's own copy (a just-saved photo can take a moment to be readable)
const photoSrc = k => PHOTO_LOCAL[k] || (PHOTO_URL + '/' + k);
const PHOTO_DAYS = p => p.at && p.at >= '2026-12-22' ? 90 : 548;  // v14.12.0 new photos stay in the app 90 days (older ones keep their 18 months); SharePoint keeps them all
const photoLive = p => !p.at || Date.now() - Date.parse(p.at) < PHOTO_DAYS(p) * 864e5;
const photoThumbs = (list, del) => list.filter(photoLive).map(p => `<a href="${PHOTO_URL + '/' + p.k}" target="_blank" rel="noopener" style="position:relative;display:inline-block"><img src="${photoSrc(p.k)}" loading="lazy" alt="Install photo" style="width:96px;height:96px;object-fit:cover;border-radius:6px;border:1px solid var(--line)">${del ? `<button type="button" class="qbtn" data-delph="${esc(p.k)}" title="Remove photo" style="position:absolute;top:3px;right:3px;height:22px;padding:0 7px">✕</button>` : ''}</a>`).join('');
function photoBox(q) {
  const ph = ((q && q.job) || {}).photos || {};
  PHOTOS = (ph.list || []).slice();
  PHOTO_JOB = (typeof Q !== 'undefined' && q && q === Q && REF) ? REF.id : ((q && q.id) || '');
  return `<div class="no-print" style="border-top:1px solid var(--line);margin-top:12px;padding-top:10px"><div class="sect" style="margin-top:0">Install photos <span id="phCount" class="qmeta">${PHOTOS.length ? '(' + PHOTOS.length + ')' : ''}</span></div>
    <div class="qmeta">Tap Take photo to open the camera, or Upload photos to pick several from the phone. Each photo saves right away; tap ✕ to remove one. Photos are kept for 18 months in the app, and a copy goes to the job's folder in Teams (ASBC Projects › Install Photos).</div>
    ${ph.uploaded && !ph.list ? '<div class="qmeta">Earlier photos for this job were sent with the Microsoft Forms link (saved in Anthony\'s OneDrive).</div>' : ''}
    <div id="phGrid" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px">${photoThumbs(PHOTOS, true)}</div>
    <div class="qactions"><label class="qbtn gold" style="display:inline-flex;align-items:center;cursor:pointer">Take photo<input type="file" class="phIn" id="phCam" accept="image/*" capture="environment" hidden></label><label class="qbtn" style="display:inline-flex;align-items:center;cursor:pointer">Upload photos<input type="file" class="phIn" id="phLib" accept="image/*" multiple hidden></label></div>
    <div id="phMsg" class="qmeta"></div>${photoFolderLink(q)}</div>`;
}
function photosObj() {
  const was = ((typeof Q !== 'undefined' && Q && Q.job) || {}).photos || {};
  if (!PHOTOS.length) return was.uploaded && !was.list ? was : { uploaded: false, list: [] };
  const last = PHOTOS[PHOTOS.length - 1]; return { uploaded: true, list: PHOTOS.slice(), at: last.at, by: last.by };
}
function photosVal() { return document.getElementById('phGrid') ? photosObj() : undefined; }
function drawPhotos() { const g = document.getElementById('phGrid'); if (g) g.innerHTML = photoThumbs(PHOTOS, true); const c = document.getElementById('phCount'); if (c) c.textContent = PHOTOS.length ? '(' + PHOTOS.length + ')' : ''; }
// v13.4.0 each photo is also copied (by the relay) to the ASBC Projects team, channel "Install Photos": one folder per job, a subfolder
// per day, kept permanently in SharePoint. Folder name = the relay's photoFolder() (cloudflare/dtools-sync-relay.js); keep them the same.
const PHOTO_SITE = 'https://asbisplc.sharepoint.com/sites/ASBCProjects/Shared%20Documents/Install%20Photos/';
function photoFolder(q) {
  const p = (q && q.project) || {}, n = [p.dtoolsOppNumber || '', p.dtoolsProjectName || (q && q.label) || p.customerName || ''].filter(Boolean).join(' ');
  return (n.replace(/["*:<>?\/\\|#%~&{}]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 80)) || String((q && (q.id || q._id)) || PHOTO_JOB || '');
}
function photoFolderLink(q) {
  const ph = ((q && q.job) || {}).photos || {}; if (!(ph.list || []).length) return '';
  return `<div class="qmeta" style="margin-top:6px"><a href="${PHOTO_SITE + encodeURIComponent(photoFolder(q))}" target="_blank" rel="noopener" style="color:var(--tc-accent-tx,#1F6FD1)">Open photo folder (Teams › ASBC Projects › Install Photos)</a></div>`;
}
// Admin: copy earlier photos (taken before v13.4.0) to the Install Photos channel. Skips jobs already copied (quote.photosArchivedAt).
// v14.12.0 photos whose SharePoint copy failed at upload (sp === false) are sent again while the app still has them (admin, on
// the Jobs page). The app keeps photos 90 days, so a failed copy has to land before then; the weekly check flags any still missing.
window.asbcPhotoRetry = async function () {
  const db = firebase.firestore(), out = { jobs: 0, sent: 0, failed: 0 };
  const docs = (await db.collection('quotes').get()).docs.filter(d => ((((d.data().job || {}).photos || {}).list) || []).some(p => p.sp === false && photoLive(p)));
  for (const d of docs.slice(0, 10)) {
    const q = d.data(), ph = q.job.photos, list = ph.list.map(p => Object.assign({}, p)); out.jobs++;
    for (const p of list.filter(p => p.sp === false && photoLive(p))) {
      try { const blob = await (await fetch(PHOTO_URL + '/' + p.k)).blob();
        const image = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).replace(/^data:[^;]*;/, 'data:image/jpeg;')); fr.onerror = no; fr.readAsDataURL(blob); });
        const o = await photoCall({ action: 'archive', k: p.k, at: p.at, by: p.by, image }); if (o.ok) { p.sp = true; out.sent++; } else out.failed++; }
      catch (e) { out.failed++; }
    }
    await d.ref.update({ 'job.photos.list': list }).catch(e => console.warn('photo retry save', e));
  }
  return out;
};
// await window.asbcPhotoArchiveAll(jobs = 20) -> [{quote, name, sent, failed}]
window.asbcPhotoArchiveAll = async function (jobs) {
  const db = firebase.firestore(), out = [];
  const docs = (await db.collection('quotes').get()).docs.filter(d => { const q = d.data(); return !q.isTemplate && !q.photosArchivedAt && (((q.job || {}).photos || {}).list || []).length; });
  for (const d of docs.slice(0, jobs || 20)) {
    const q = d.data(), list = q.job.photos.list.filter(photoLive), r = { quote: d.id, name: photoFolder(Object.assign({ id: d.id }, q)), sent: 0, failed: 0 };
    for (const p of list) {
      try { const blob = await (await fetch(PHOTO_URL + '/' + p.k)).blob();
        const image = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).replace(/^data:[^;]*;/, 'data:image/jpeg;')); fr.onerror = no; fr.readAsDataURL(blob); });
        const o = await photoCall({ action: 'archive', k: p.k, at: p.at, by: p.by, image }); o.ok ? r.sent++ : r.failed++; }
      catch (e) { r.failed++; }
    }
    if (!r.failed) await d.ref.set({ photosArchivedAt: new Date().toISOString() }, { merge: true });
    out.push(r);
  }
  return out;
};
async function photoCall(body) {
  const token = await firebase.auth().currentUser.getIdToken();
  const r = await fetch(PHOTO_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body) });
  let o = {}; try { o = await r.json(); } catch (e) {} if (!r.ok || !o.ok) throw new Error(o.error || ('error ' + r.status)); return o;
}
async function savePhotos() {  // an existing job saves its photo list right away, so nothing is lost if the tech leaves the page
  if (typeof Q === 'undefined' || !Q || !REF || REF.id !== PHOTO_JOB) return;
  const photos = photosObj(); await REF.set({ job: { photos } }, { merge: true }); Q.job = Object.assign({}, Q.job || {}, { photos });
}
document.addEventListener('change', async e => {
  if (!e.target || !e.target.classList || !e.target.classList.contains('phIn')) return;
  const files = [...(e.target.files || [])].filter(f => /^image\//.test(f.type) || !f.type).slice(0, 30); e.target.value = ''; if (!files.length) return;
  const msg = t => { const m = document.getElementById('phMsg'); if (m) m.textContent = t; };
  if (!PHOTO_JOB) return msg('Open the job first.');
  let ok = 0, bad = 0;
  for (const [i, f] of files.entries()) {  // v10.6.0 one at a time so a phone on a weak signal isn't flooded
    try { msg('Saving photo ' + (i + 1) + ' of ' + files.length + '…'); const image = await asbcRamp.shrink(f);
      const o = await photoCall({ action: 'put', quote: PHOTO_JOB, image });
      PHOTO_LOCAL[o.k] = image; PHOTOS.push({ k: o.k, at: new Date().toISOString(), by: ME.email, sp: o.sp === true }); drawPhotos(); ok++;  // v14.12.0 sp false = SharePoint copy failed (retried)
    } catch (err) { bad++; console.warn('photo', err); }
  }
  try { if (ok) await savePhotos(); } catch (err) { console.warn('photo list', err); }
  msg((ok ? ok + ' photo' + (ok > 1 ? 's' : '') + ' saved.' : '') + (bad ? ' ' + bad + ' not saved; try those again.' : ''));
});
document.addEventListener('click', async e => {
  const b = e.target.closest && e.target.closest('[data-delph]'); if (!b) return; e.preventDefault(); e.stopPropagation();
  if (!confirm('Remove this photo?')) return; const k = b.dataset.delph, msg = t => { const m = document.getElementById('phMsg'); if (m) m.textContent = t; };
  try { await photoCall({ action: 'del', k }); PHOTOS = PHOTOS.filter(p => p.k !== k); drawPhotos(); await savePhotos(); msg('Photo removed.'); }
  catch (err) { msg('Could not remove: ' + err.message); }
}, true);
const photoReport = q => { const ph = (q.job || {}).photos; if (!ph || !ph.uploaded) return '';
  if ((ph.list || []).length) { const live = ph.list.filter(photoLive).length; return `<div class="card"><div class="sect" style="margin-top:0">Install photos (${live})</div>${live < ph.list.length ? `<div class="qmeta">${ph.list.length - live} older photo(s) are only in SharePoint now.${photoFolderLink(q).replace('<div class="qmeta" style="margin-top:6px">', ' ').replace(/<\/div>$/, '')}</div>` : ''}<div style="display:flex;flex-wrap:wrap;gap:6px">${photoThumbs(ph.list, false)}</div><div class="qmeta" style="margin-top:6px">Tap a photo to open it full size. Copies are kept permanently in Teams (ASBC Projects › Install Photos); the app shows them for 18 months.</div>${photoFolderLink(q)}</div>`; }
  return `<div class="card"><div class="sect" style="margin-top:0">Install photos</div><div>Uploaded by ${esc(nameOf(ph.by))} · ${esc(new Date(ph.at).toLocaleString('en-US'))}</div><div class="qmeta">Saved in Anthony's OneDrive (ASBC Job Photos form), under job: ${esc(label(q))}</div></div>`; };
// v11.4.0 IP / VLAN plan saved on the job by tool-ip.html (quote.ipPlan); shown on the recap and in the PDF.
const ipDevs = q => (((q && q.ipPlan) || {}).devices || []).filter(d => d && (d.name || d.ip));
const ipHref = id => './tool-ip.html?quote=' + encodeURIComponent(id || '');
const ipPlanCard = q => { const d = ipDevs(q), p = q.ipPlan || {}, id = (typeof REF !== 'undefined' && REF) ? REF.id : ''; if (!d.length) return '';
  const vn = v => { const x = (p.vlans || []).find(y => y.vid === v); return x ? v + (x.name ? ' ' + x.name : '') : v; };
  return `<div class="card"><div class="sect" style="margin-top:0">Network / IP plan (${d.length} device${d.length > 1 ? 's' : ''})</div>
    <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px"><tr>${['Device', 'Room', 'IP', 'VLAN', 'MAC'].map(h => `<th style="text-align:left;padding:4px 6px;border-bottom:1px solid var(--line)">${h}</th>`).join('')}</tr>
    ${d.map(x => `<tr>${[x.name, x.room, x.ip, vn(x.vlan), x.mac].map(c => `<td style="padding:4px 6px;border-bottom:1px solid var(--line)">${esc(c || '')}</td>`).join('')}</tr>`).join('')}</table></div>
    <div class="qmeta" style="margin-top:6px">VLANs: ${(p.vlans || []).map(v => esc(v.vid + (v.name ? ' ' + v.name : '') + (v.subnet ? ' (' + v.subnet + ')' : ''))).join(' · ') || '—'}${p.by ? ' · saved by ' + esc(nameOf(p.by)) : ''}</div>
    <div class="qactions no-print"><a class="qbtn" style="display:inline-flex;align-items:center;text-decoration:none" href="${ipHref(id)}">Open IP plan</a></div></div>`; };
// v10.6.0 Export PDF: the job report and its photos as one PDF to attach to the D-Tools project for records.
// Built in the browser with jsPDF (loaded only when the button is tapped); photos come from the relay.
function loadJsPdf() { return window.jspdf ? Promise.resolve() : new Promise((res, rej) => { const t = document.createElement('script'); t.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js'; t.onload = res; t.onerror = () => rej(new Error('could not load the PDF tool')); document.head.appendChild(t); }); }
async function imgData(url) { const r = await fetch(url); if (!r.ok) throw new Error('photo ' + r.status); const b = await r.blob(); return new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); }); }
async function jobPdf(btn, asData) {  // v11.69.0 asData: return the PDF as a data URI instead of downloading it (recap upload)
  if (!Q) return; const j = Q.job || {}, p = Q.project || {}, was = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = 'Building PDF…'; }
  try {
    await loadJsPdf();
    const doc = new window.jspdf.jsPDF({ unit: 'pt', format: 'letter' }), W = 612, H = 792, M = 40; let y = M;
    const need = h => { if (y + h > H - M) { doc.addPage(); y = M; } };
    const text = (t, o = {}) => { const sz = o.size || 10; doc.setFont('helvetica', o.bold ? 'bold' : 'normal'); doc.setFontSize(sz); doc.setTextColor(o.color || '#111111');
      doc.splitTextToSize(String(t == null ? '' : t), W - 2 * M - (o.indent || 0)).forEach(l => { need(sz * 1.4); doc.text(l, M + (o.indent || 0), y + sz); y += sz * 1.4; }); };
    const head = t => { y += 10; need(30); doc.setDrawColor('#C7A66A'); doc.setLineWidth(1); doc.line(M, y, W - M, y); y += 6; text(t, { bold: true, size: 12 }); y += 2; };
    const when = v => { try { return v ? new Date(v).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''; } catch (e) { return ''; } };
    text('ASBC Job Report', { bold: true, size: 18 }); text(label(Q), { bold: true, size: 13 }); y += 4;
    [['Client', p.dtoolsClientName || p.customerName], ['D-Tools #', p.dtoolsOppNumber], ['Sales rep', p.salesManagerName], ['Job status', j.jobStatus],
     ['Techs', ((Q.schedule || {}).techs || []).map(nameOf).join(', ')], ['Submitted', j.submittedBy ? nameOf(j.submittedBy) + ' · ' + when(j.submittedAt) : ''],
     ['Exported', when(new Date().toISOString()) + ' by ' + ((ME && ME.name) || '')]].filter(([, v]) => v).forEach(([k, v]) => text(k + ': ' + v));
    const rows = crewRows(j.log || []);
    if (rows.length) { head('Time on site');
      rows.forEach(r => { const t = rowTechs(r); text(fmtDate(r.date) + ': ' + hrs(r.hours) + ' hrs on site × ' + Math.max(1, t.length) + ' tech' + (t.length > 1 ? 's' : '') + ' = ' + hrs(rowLabor(r)) + ' labor hrs' + (t.length ? ' (' + t.map(nameOf).join(', ') + ')' : '')); });
      text('Total labor: ' + hrs(rows.reduce((a, r) => a + rowLabor(r), 0)) + ' hrs', { bold: true }); }
    const rc = j.recap || {};
    if (Object.values(rc).some(v => String(v || '').trim())) { head('Recap');
      [['work', 'Work completed'], ['issues', 'Problems / what took longer'], ['followups', 'Open items / return visit'], ['client', 'Client feedback']].forEach(([k, t]) => { if (String(rc[k] || '').trim()) { text(t, { bold: true }); text(rc[k], { indent: 10 }); y += 3; } }); }
    const P = prodList(Q), inst = j.installedItems || [];
    if (P.length) { head('Products'); const done = P.filter(x => inst.includes(x.name)), left = P.filter(x => !inst.includes(x.name));
      if (done.length) { text('Installed (' + done.length + ')', { bold: true }); done.forEach(x => text('- ' + x.name + (Number(x.qty) > 1 ? ' x' + x.qty : ''), { indent: 10 })); }
      if (left.length) { text('Not marked installed (' + left.length + ')', { bold: true, color: '#9a4b00' }); left.forEach(x => text('- ' + x.name + (Number(x.qty) > 1 ? ' x' + x.qty : ''), { indent: 10 })); } }
    const ex = (j.extras || []).filter(x => x && (x.desc || x.hours));
    if (ex.length) { head('Unplanned / extra work (possible change order)'); ex.forEach(x => text('- ' + (x.desc || '') + (x.hours ? ' (' + hrs(x.hours) + ' hrs)' : '') + (x.by ? ', ' + nameOf(x.by) : ''), { indent: 10 })); }
    const so = Q.signoff || {}, sk = j.signoffSkip || {};
    if (isSigned(Q)) { head('Customer sign-off'); const a = so.answers || {};
      SO_Q.forEach(([k, t]) => text(t + ': ' + (a[k] === 'yes' ? 'Yes' : a[k] === 'no' ? 'No' : '-')));
      if (so.issuesText) text('Issue described by the client: ' + so.issuesText); if (so.comments) text('Client comments: ' + so.comments);
      text('Signed by ' + (so.name || '') + ' · ' + when(so.signedAt) + (so.collectedBy ? ' · collected by ' + nameOf(so.collectedBy) : ''));
      if (/^data:image\/png;base64,/.test(so.signature || '')) { try { need(90); doc.addImage(so.signature, 'PNG', M, y + 4, 220, 80); y += 90; } catch (e) {} } }
    else if (sk.status) { head('Customer sign-off'); text((SKIP[sk.status] || sk.status) + (sk.reason ? ': ' + sk.reason : '')); }
    const ipd = ipDevs(Q);
    if (ipd.length) { head('Network / IP plan (' + ipd.length + ' devices)'); ((Q.ipPlan || {}).vlans || []).forEach(v => text('VLAN ' + v.vid + (v.name ? ' ' + v.name : '') + (v.subnet ? ': ' + v.subnet : '') + (v.gw ? ', gateway ' + v.gw : '') + (v.dhcp ? ', DHCP ' + v.dhcp : ''), { size: 9 }));
      y += 3; ipd.forEach(d => text([d.name, d.room, d.ip, d.vlan ? 'VLAN ' + d.vlan : '', d.mac, d.model].filter(Boolean).join(' · '), { size: 9, indent: 10 })); }
    const pics = (((j.photos || {}).list) || []).filter(photoLive);
    if (pics.length) { need(290); head('Install photos (' + pics.length + ')'); const cw = (W - 2 * M - 12) / 2, maxH = 230; let col = 0, rowH = 0, bad = 0;
      for (const [i, ph] of pics.entries()) {
        if (btn) btn.textContent = 'Adding photo ' + (i + 1) + ' of ' + pics.length + '…';
        let d; try { d = await imgData(photoSrc(ph.k)); } catch (e) { bad++; continue; }
        const pr = doc.getImageProperties(d), k = Math.min(cw / pr.width, maxH / pr.height), w = pr.width * k, h = pr.height * k;
        if (col === 0) { need(maxH + 8); rowH = 0; }
        doc.addImage(d, 'JPEG', M + col * (cw + 12) + (cw - w) / 2, y, w, h); rowH = Math.max(rowH, h);
        if (col === 1) { y += rowH + 8; col = 0; } else col = 1;
      }
      if (col === 1) y += rowH + 8; if (bad) text(bad + ' photo(s) could not be added.', { color: '#9a4b00' }); }
    const pages = doc.getNumberOfPages(); for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor('#777777'); doc.text(label(Q) + ' · page ' + i + ' of ' + pages, M, H - 20); }
    const fname = String(label(Q)).replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80) + ' - Job Report.pdf';
    if (asData) return { name: fname, blob: doc.output('blob') };
    doc.save(fname);
  } catch (e) { if (asData) throw e; alert('Could not build the PDF: ' + e.message); }
  if (btn) { btn.disabled = false; btn.textContent = was || 'Export PDF'; }
}

// v11.69.0 recap upload to D-Tools, step 1 of 2 (run nightly by the 24/7 PC's "recap PDFs" scheduled task, signed in as admin):
// builds the job report PDF of every Complete report not yet uploaded and parks it in the relay (/recap, 14 days).
// v13.0.0 the D-Tools upload is retired: Anthony downloads the PDF from the job and attaches it in D-Tools by hand (D-Tools to update card).
window.asbcRecapStashAll = async (days, limit) => {
  if (!ME || ME.access !== 'admin') throw new Error('admin only');
  const since = new Date(Date.now() - (days || 60) * 864e5).toISOString(), out = [], keep = [Q, REF];
  const snap = await db.collection('quotes').where('status', '==', 'closed').get();
  const todo = snap.docs.filter(d => { const q = d.data(), j = q.job || {};
    return !q.isTemplate && !q.jobDeleted && j.jobStatus === 'Complete' && j.submittedAt && j.submittedAt >= since
      && (j.dtoolsUploaded || {}).for !== j.submittedAt && (j.recapStash || {}).for !== j.submittedAt; }).slice(0, limit || 10);
  const token = await firebase.auth().currentUser.getIdToken();
  try {
    for (const d of todo) {
      Q = d.data(); REF = d.ref; const j = Q.job || {};
      try {
        const pdf = await jobPdf(null, true);
        const r = await fetch('https://yellow-cloud-830a.a-ward-612.workers.dev/recap?' + new URLSearchParams({ quote: d.id, for: j.submittedAt, name: pdf.name }), { method: 'POST',
          headers: { 'Content-Type': 'application/pdf', Authorization: 'Bearer ' + token }, body: pdf.blob });  // v11.72.1 raw bytes
        const o = await r.json().catch(() => ({})); if (!r.ok || !o.ok) throw new Error(o.error || ('relay ' + r.status));
        await d.ref.update({ 'job.recapStash': { for: j.submittedAt, at: new Date().toISOString(), size: o.size || 0 } });
        out.push({ quote: d.id, name: label(Q), ok: true, kb: Math.round((o.size || 0) / 1024) });
      } catch (e) { out.push({ quote: d.id, name: label(Q), ok: false, err: e.message }); }
    }
  } finally { [Q, REF] = keep; }
  return out;
};
// v10.9.8 client phone from D-Tools (primary contact), tap to call
const contactOf = q => Object.assign({}, (q.project || {}).clientContact || {}, (q.schedule || {}).contact || {});  // v14.6.2 the job's own (confirmed) contact wins over D-Tools'
const phoneLine = q => { const c = contactOf(q); return c && c.phone ? `<div class="qmeta" style="font-size:14px;margin-top:4px">📞 ${c.name ? esc(c.name) + ' · ' : ''}<a href="tel:${esc(String(c.phone).replace(/[^\d+]/g, ''))}" style="color:var(--tc-accent-tx,#1F6FD1)">${esc(c.phone)}</a></div>` : (c && c.email ? `<div class="qmeta" style="font-size:14px;margin-top:4px">✉️ ${c.name ? esc(c.name) + ' · ' : ''}<a href="mailto:${esc(c.email)}" style="color:var(--tc-accent-tx,#1F6FD1)">${esc(c.email)}</a></div>` : ''); };  // v14.6.0 email when there's no phone
// v10.9.6 where the quoted time comes from (replaces the old "Job report without a labor quote" line)
const quoteLine = q => { const h = quotedHrs(q);
  if (!h.est) return '<div class="qmeta" style="color:var(--tc-orange,#A1440B)">No labor quoted (no calculator quote or labor line on the D-Tools proposal)</div>';
  return `<div class="qmeta">Quoted: <b>${hrs(h.est)} hrs</b>${h.prog ? ' (install ' + hrs(h.inst) + ' · programming ' + hrs(h.prog) + ')' : ''} from the ${esc(h.src)}</div>`; };
// v8.21.0: who did each task (item lines and extra work)
const jobTechs = () => { const ids = ((typeof Q !== 'undefined' && Q && Q.schedule) || {}).techs || []; const list = techs().filter(t => ids.includes(t.email)); return list.length ? list : techs(); };
const techPick = (cls, attrs, sel) => { const cur = sel != null && sel !== '' ? sel : (ME && ME.role === 'tech' ? ME.email : '');
  return `<select class="${cls}" ${attrs} style="width:auto;max-width:48%;padding:8px 6px" title="Who did this"><option value="">Who did it…</option>${jobTechs().map(t => `<option value="${esc(t.email)}" ${t.email === cur ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}<option value="*" ${cur === '*' ? 'selected' : ''}>Multiple techs</option></select>`; };
const techLabel = v => v === '*' ? 'Multiple' : v ? nameOf(v) : '—';
const STATUS = { draft: 'Draft', won: 'Won', scheduled: 'Scheduled', submitted: 'Awaiting approval', closed: 'Submitted' };  // v8.24.0: no approval step; a submitted report is final (status closed)
const stBadge = s => `<span class="st st-${esc(s || 'draft')}">${esc((STATUS[s] || 'Draft').toUpperCase())}</span>`;
let ME = null, USERS = {}, CATALOG = new Map();
const app = () => document.getElementById('app');
const qid = new URLSearchParams(location.search).get('quote');
const techs = () => Object.entries(USERS).filter(([e, u]) => u.role === 'tech').map(([e, u]) => ({ email: e, name: u.name }));
const nameOf = e => (USERS[e] && USERS[e].name) || e;
const tWin = sc => { const f = v => { if (!v) return ''; const [h, m] = v.split(':').map(Number); return ((h % 12) || 12) + ':' + String(m).padStart(2, '0') + (h < 12 ? ' AM' : ' PM'); }; return f(sc.start) + (sc.end ? '–' + f(sc.end) : ''); };  // v8.26.0 time window
// v8.32.0: install days with their own D-Tools time window, e.g. "Mon, Nov 23 11:00 AM–4:00 PM"
const dayWins = (sc, sep) => (sc.dates || []).map(d => fmtDate(d) + (sc.times && sc.times[d] ? ' ' + tWin(sc.times[d]) : (!sc.times || !Object.keys(sc.times).length) && sc.start ? ' ' + tWin(sc) : sc.fromDtools ? ' (all day)' : '')).join(sep || ', ');
const fmtDate = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : '';
// v8.33.0: jobs linked to D-Tools are titled by the D-Tools project name; the quote's own name shows underneath when different
const label = q => (q.project && q.project.dtoolsProjectName) || q.label || (q.project && q.project.customerName) || 'Untitled';
const subLabel = q => { const a = q.label || (q.project && q.project.customerName) || ''; return a && a !== label(q) ? 'Quote: ' + a : ''; };
const teamCls = q => ASBCTeams.ofEmails((q.schedule || {}).techs, USERS);
// v10.9.0 quoted labor for a job: the calculator labor quote first, else the D-Tools proposal's INSTALL_SERVICE / SRV-PROG lines (QTY = hours)
function quotedHrs(q) {
  let inst = 0, prog = 0; const r = x => Math.round(x * 100) / 100;
  ((q && q.items) || []).forEach(it => { const c = it.isCustom ? it : (CATALOG.get(it.id) || {}), n = Number(it.qty) || 0;
    inst += ((Number(c.installHours) || 0) + (it.addon ? Number(it.addon.installHours) || 0 : 0)) * n;
    prog += ((Number(c.programmingHours) || 0) + (it.addon ? Number(it.addon.programmingHours) || 0 : 0)) * n; });
  if (inst + prog > 0) return { est: r(inst + prog), inst: r(inst), prog: r(prog), src: 'labor quote' + (q.laborQuote && q.laborQuote.label ? ' (' + q.laborQuote.label + ')' : '') };
  const d = (q && q.dtoolsLabor) || {}, df = Number(d.flat) || 0, di = (Number(d.install) || 0) + df, dp = Number(d.prog) || 0;
  if (di + dp > 0) return { est: r(di + dp), inst: r(di), prog: r(dp), src: 'D-Tools proposal' + (df ? ' (incl. ' + r(df) + ' hrs estimated from an older install line (Labor Flat Rate / Installation) at $200/hr)' : '') };
  return { est: 0, inst: 0, prog: 0, src: '' };
}
function lineEst(it) {
  const c = it.isCustom ? it : (CATALOG.get(it.id) || {});
  const per = (Number(c.installHours) || 0) + (Number(c.programmingHours) || 0) + (it.addon ? (Number(it.addon.installHours) || 0) + (Number(it.addon.programmingHours) || 0) : 0);
  return per * (Number(it.qty) || 0);
}
const lineName = it => (it.isCustom ? it.name : ((CATALOG.get(it.id) || {}).name || it.id)) + (it.addon && it.addon.name ? ' + ' + it.addon.name : '');

// v10.9.9 iPhone (mostly the installed app): the database's offline storage can stall the first reads for minutes
// (Eugene, Nov 25: stuck at "loading users and catalog" and on the job list). quick() waits 5 s, then reads the same
// data straight from the server over REST with the person's sign-in, so the page always loads. Writes still use the SDK.
const FS_REST = 'https://firestore.googleapis.com/v1/projects/asbc-calculator/databases/(default)/documents';
function fsVal(v) { if (!v) return null; if ('stringValue' in v) return v.stringValue; if ('integerValue' in v) return Number(v.integerValue); if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue; if ('timestampValue' in v) return v.timestampValue; if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fsVal); if ('mapValue' in v) return fsObj(v.mapValue.fields); return null; }
const fsObj = f => Object.fromEntries(Object.entries(f || {}).map(([k, v]) => [k, fsVal(v)]));
const restSnap = (id, fields) => { const d = fsObj(fields); return { id, exists: !!fields, data: () => d }; };
async function restDoc(path) {
  const tok = await firebase.auth().currentUser.getIdToken();
  const r = await fetch(FS_REST + '/' + path, { headers: { Authorization: 'Bearer ' + tok } });
  if (r.status === 404) return restSnap(path.split('/').pop(), null);
  if (!r.ok) throw new Error('read ' + r.status); const j = await r.json(); return restSnap(path.split('/').pop(), j.fields || {});
}
async function restQuery(field, op, value) {
  const tok = await firebase.auth().currentUser.getIdToken();
  const r = await fetch(FS_REST + ':runQuery', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'quotes' }], where: { fieldFilter: { field: { fieldPath: field }, op, value: { stringValue: value } } } } }) });
  if (!r.ok) throw new Error('query ' + r.status);
  return (await r.json()).filter(x => x.document).map(x => restSnap(x.document.name.split('/').pop(), x.document.fields || {}));
}
// v11.33.0 iPhones whose offline cache stalls waited 5 s per step (10 s+ for the job list). Now: 2 s head start for the SDK,
// and once a device has stalled, it reads straight from the server for 3 days (falling back to the SDK if that fails).
const SLOW_KEY = 'asbcSdkSlow';
const sdkSlow = () => { try { return Date.now() - Number(localStorage.getItem(SLOW_KEY) || 0) < 3 * 864e5; } catch (e) { return false; } };
async function quick(sdk, rest, what) {
  if (sdkSlow()) { try { return await rest(); } catch (e) { return sdk(); } }
  const r = await Promise.race([sdk().then(v => ({ v }), e => ({ e })), new Promise(res => setTimeout(() => res(null), 2000))]);
  if (r && 'v' in r) return r.v;
  window.ASBCDiag && ASBCDiag.stage(what + ' (server fallback)');
  if (!r) try { localStorage.setItem(SLOW_KEY, String(Date.now())); } catch (e) {}
  try { return await rest(); } catch (e) { if (r && r.e) throw r.e; return sdk(); }
}
// ---------- list ----------
async function showList() {
  document.getElementById('pageTitle').textContent = ME.role === 'tech' ? 'My Jobs' : 'Jobs';
  let docs;
  if (ME.role === 'tech') docs = await quick(() => db.collection('quotes').where('schedule.techs', 'array-contains', ME.email).get().then(x => x.docs), () => restQuery('schedule.techs', 'ARRAY_CONTAINS', ME.email), 'job list');
  else if (ME.role === 'rep' && !ME.allQuotes) docs = (await db.collection('quotes').where('project.salesManagerName', '==', ME.name).get()).docs;
  else docs = (await db.collection('quotes').where('status', 'in', ['won', 'scheduled', 'submitted', 'closed']).get()).docs;
  window.ASBCDiag && ASBCDiag.stage('job list received (' + docs.length + ')');  // v11.13.0
  window.__fromEv = new Set(docs.map(d => (d.data() || {}).fromEvent).filter(Boolean));  // v11.61.0 calendar events already turned into jobs
  const dated = q => ((q.schedule || {}).dates || []).length > 0;
  const jobs = docs.map(d => ({ _id: d.id, ...d.data() })).filter(q => q.status && q.status !== 'draft' && !q.jobDeleted && !q.mergedInto && !(q.jobHidden && !dated(q)) && !(ME.role !== 'admin' && (q.schedule || {}).dtoolsMissing && !q.job));  // v10.9.0 merged quotes and installs removed from D-Tools stay out  // removed undated jobs come back once they get dates; deleted jobs come back only if re-scheduled from the Quote Log
  const first = q => ((q.schedule && q.schedule.dates) || []).slice().sort()[0] || '';
  // v8.33.0: submitted reports whose last install day (or submission) is 30+ days old move to the Archive
  const cut = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const lastDay = q => ((q.schedule || {}).dates || []).slice().sort().pop() || String((q.job || {}).submittedAt || '').slice(0, 10) || '';
  const old = q => ['submitted', 'closed'].includes(q.status) && lastDay(q) && lastDay(q) < cut;
  const ARCH = new URLSearchParams(location.search).has('archive');
  const archived = jobs.filter(old);
  if (ARCH) { jobs.length = 0; archived.forEach(q => jobs.push(q)); } else { const keep = jobs.filter(q => !old(q)); jobs.length = 0; keep.forEach(q => jobs.push(q)); }
  // v11.63.0 completed jobs (submitted / closed) live on their own page (?done=1); the main page shows pending jobs only.
  // Installers keep a job submitted today on the main page so they can still log today's hours.
  const DONE = !ARCH && new URLSearchParams(location.search).has('done'), t0 = TODAY();
  const doneList = ARCH ? [] : jobs.filter(q => sentQ(q));
  const allCur = jobs.slice();  // the Needs attention card still looks at completed jobs too
  if (!ARCH) { const keep = DONE ? doneList : jobs.filter(q => !sentQ(q) || (ME.role === 'tech' && ((q.schedule || {}).dates || []).includes(t0))); jobs.length = 0; keep.forEach(q => jobs.push(q)); }
  window.__doneN = doneList.length;
  if (ME.role === 'tech' && !ARCH && !DONE) return techList(jobs, archived);  // v10.9.0 big-card layout for installers
  const groups = DONE ? [['Awaiting approval', jobs.filter(q => q.status === 'submitted')], ['Approved & closed', jobs.filter(q => q.status === 'closed')]] : ME.role === 'rep' ? [['Job reports', jobs.filter(q => ['submitted', 'closed'].includes(q.status))], ['Scheduled', jobs.filter(q => q.status === 'scheduled')]]
    : ME.role === 'tech'
    ? [['Assigned to you', jobs.filter(q => q.status === 'scheduled')], ['Submitted reports', jobs.filter(q => ['submitted', 'closed'].includes(q.status))]]
    : [['Older reports awaiting approval', jobs.filter(q => q.status === 'submitted')], ['Won: needs scheduling', jobs.filter(q => q.status === 'won')], ['Scheduled', jobs.filter(q => q.status === 'scheduled' && dated(q))], ['Not on the calendar', jobs.filter(q => q.status === 'scheduled' && !dated(q))], ['Submitted reports', jobs.filter(q => q.status === 'closed')]];
  if (!ARCH && !DONE) for (let i = groups.length - 1; i >= 0; i--) if (['Job reports', 'Older reports awaiting approval', 'Submitted reports', 'Won: needs scheduling'].includes(groups[i][0])) groups.splice(i, 1);
  const doneBtn = `<a class="qbtn" style="display:inline-flex;align-items:center;text-decoration:none" href="./jobs.html?done=1">✓ Completed jobs (${doneList.length}) ›</a>`;
  app().innerHTML = (DONE ? `<div class="qactions" style="margin:0 0 6px"><a class="qbtn" href="./jobs.html">‹ Back to pending jobs</a></div><div class="qmeta" style="margin:0 0 8px">Completed job reports from the last 30 days. Open one to review, approve or edit it.</div>` : ARCH ? `<div class="qactions" style="margin:0 0 6px"><a class="qbtn" href="./jobs.html">‹ Back to current jobs</a></div><div class="sect">Archive: reports older than 30 days (${archived.length})</div>` : ME.role === 'rep' ? `<div class="qactions" style="margin:0 0 6px">${doneBtn}</div>` : `<div class="qactions" style="margin:0 0 6px"><button class="qbtn gold" onclick="showNew()">+ Unscheduled / emergency visit</button>${doneBtn}</div>` + (ME.role === 'admin' ? attentionCard(allCur) : '')) + groups.filter(g => g[1].length || !['Not on the calendar', 'Older reports awaiting approval'].includes(g[0])).map(([t, list]) => `<div class="sect">${esc(t)} (${list.length})</div>` + (t === 'Not on the calendar' ? '<div class="qmeta" style="margin:-4px 0 8px">Marked scheduled but no install date. Open one to add dates, or Delete it.</div>' : '') +
    (list.length ? list.sort((a, b) => first(a).localeCompare(first(b))).map(q => `<a href="?quote=${encodeURIComponent(q._id)}" style="text-decoration:none;color:inherit"><div class="qrow ${teamCls(q)}">
      <div class="qtop"><div><div class="qname">${esc(label(q))} ${stBadge(q.status)} ${jsBadge((q.job || {}).jobStatus)}${isSigned(q) ? ' <span class="st st-closed">' + (q.signoff.concerns ? 'SIGNED · CONCERNS' : 'SIGNED') + '</span>' : ''}</div>
      <div class="qmeta">${esc((q.project || {}).dtoolsClientName || '')}${(q.project || {}).dtoolsOppNumber ? ' · #' + esc(q.project.dtoolsOppNumber) : ''} · Rep: ${esc((q.project || {}).salesManagerName || '—')}</div>${subLabel(q) ? `<div class="qmeta">${esc(subLabel(q))}</div>` : ''}</div>
      <div class="qnums"><div class="qnum-b" style="white-space:pre-line">${esc(dayWins(q.schedule || {}, '\n') || 'Not scheduled')}</div>
      <div class="qmeta">${esc(((q.schedule || {}).techs || []).map(e => nameOf(e) + (((q.schedule || {}).selfAdded || []).includes(e) ? ' (added self)' : '')).join(', '))}${teamCls(q) && teamCls(q) !== 'BOTH' ? ` <span class="tm ${teamCls(q)}">${teamCls(q)} Team</span>` : ''}</div>${ME.role === 'admin' ? `<button class="qbtn qbtn-del" style="margin-top:6px" onclick="event.preventDefault();event.stopPropagation();deleteJob('${esc(q._id)}')">Delete</button>` : ''}</div></div></div></a>`).join('') : '<div class="empty" style="padding:10px 0">None</div>')).join('')
    + (!ARCH && archived.length ? `<p class="qmeta" style="margin-top:14px"><a href="./jobs.html?archive=1" style="color:var(--tc-accent-tx,#1F6FD1)">Archive: ${archived.length} report${archived.length === 1 ? '' : 's'} older than 30 days ›</a></p>` : '')
    + (ME.role === 'admin' && !ARCH ? '<p class="qmeta" style="margin-top:14px">To schedule any quote (even one not yet Won), open it from the Quote Log and tap Job.</p>' : '');
  if (!ARCH && !DONE && ME.role !== 'rep') { const a = app().querySelector('.qactions'); a ? a.insertAdjacentHTML('afterend', '<div id="reqJobs"></div><div id="evJobs"></div>') : app().insertAdjacentHTML('afterbegin', '<div id="reqJobs"></div><div id="evJobs"></div>'); fillReqJobs(); fillEventJobs(); }
}

// ---------- v10.9.0 installer view: Today / Needs your report / Coming up / Submitted ----------
const TODAY = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
const mapLink = a => a ? `<a href="https://maps.google.com/?q=${encodeURIComponent(a)}" target="_blank" rel="noopener">${esc(a)}</a>` : '';
const sentQ = q => ['submitted', 'closed'].includes(q.status);
function dayWin(q, d) { const sc = q.schedule || {}; const w = (sc.times || {})[d] || (!sc.times || !Object.keys(sc.times).length ? sc : null); return w && w.start ? tWin(w) : 'All day'; }
function chip(q) { if (sentQ(q)) return '<span class="tchip sent">✓ Report submitted</span>'; if ((q.job || {}).savedAt) return '<span class="tchip saved">Report started, not submitted</span>'; return '<span class="tchip new">Report not started</span>'; }
function techList(jobs, archived) {
  window.__myJobs = new Set(jobs.concat(archived || []).map(q => q._id));  // v11.34.0 for joinDialog
  const t = TODAY(), first = (ME.name || '').split(' ')[0], ds = q => ((q.schedule || {}).dates || []).slice().sort();
  const todayJobs = jobs.filter(q => ds(q).includes(t));
  const late = jobs.filter(q => !todayJobs.includes(q) && q.status === 'scheduled' && ds(q).some(d => d < t) && !ds(q).some(d => d > t));
  const soon = jobs.filter(q => !todayJobs.includes(q) && !late.includes(q) && ds(q).some(d => d > t)).sort((a, b) => (ds(a).find(d => d > t) || '').localeCompare(ds(b).find(d => d > t) || ''));
  const done = jobs.filter(q => sentQ(q) && !todayJobs.includes(q) && !soon.includes(q));
  const crew = q => ((q.schedule || {}).techs || []).filter(e => e !== ME.email).map(e => nameOf(e).split(' ')[0]);
  const big = (q, kind) => { const d = kind === 'late' ? ds(q).filter(x => x < t).pop() : t, addr = (q.schedule || {}).address || '', cw = crew(q);
    const btn = sentQ(q) ? (kind === 'today' ? 'Open job · log today’s hours' : 'View report') : (q.job || {}).savedAt ? 'Continue job report' : 'Start job report';
    return `<div class="tcard ${kind === 'late' ? 'warn' : sentQ(q) ? 'done' : ''}"><div class="tname">${esc(label(q))}</div>
      <div class="tline">🕘 ${esc(kind === 'late' ? fmtDate(d) + ' · ' : '')}${esc(dayWin(q, d))}${ds(q).length > 1 ? ` · day ${ds(q).indexOf(d) + 1} of ${ds(q).length}` : ''}</div>
      ${addr ? `<div class="tline">📍 ${mapLink(addr)}</div>` : ''}${contactOf(q).phone ? `<div class="tline">📞 ${esc(contactOf(q).name || 'Client')} · <a href="tel:${esc(String(contactOf(q).phone).replace(/[^\d+]/g, ''))}">${esc(contactOf(q).phone)}</a></div>` : ''}${cw.length ? `<div class="tline">👷 With ${esc(cw.join(', '))}</div>` : ''}
      ${(q.schedule || {}).notes && q.schedule.notes.length ? `<div class="tline" style="font-size:13px;color:var(--muted)">${esc(q.schedule.notes.join(' · ')).slice(0, 220)}</div>` : ''}
      ${chip(q)}<a class="tbtn" href="?quote=${encodeURIComponent(q._id)}">${btn}</a></div>`; };
  const row = (q, d) => `<a class="trow" href="?quote=${encodeURIComponent(q._id)}"><div><div class="n">${esc(label(q))}</div><div class="qmeta">${esc(dayWin(q, d))}${(q.schedule || {}).address ? ' · ' + esc(q.schedule.address) : ''}</div></div><div class="d">${esc(fmtDate(d))} ›</div></a>`;
  const nextD = q => ds(q).find(d => d > t);
  if (window.ASBC_TOOLS && window.asbcDashboard) setTimeout(() => asbcDashboard({ access: ME.access, email: ME.email, name: ME.name, users: USERS }).then(d => { const b = document.getElementById('techAlerts'); if (b) b.innerHTML = asbcAlertStrip(d.alerts); }).catch(() => {}), 0);  // v11.0.0
  setTimeout(() => geoListCheck(todayJobs), 0);  // v11.18.0
  app().innerHTML = `<div id="techAlerts"></div><div id="geoList"></div><div class="hello">Hi <b>${esc(first || 'there')}</b> · ${esc(new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/Los_Angeles' }))}</div>
    <div class="tsec">Today</div>${todayJobs.length ? todayJobs.map(q => big(q, 'today')).join('') : '<div class="trow" style="color:var(--muted)">No jobs scheduled for you today.</div>'}
    ${late.length ? `<div class="tsec warn">Needs your report (${late.length})</div>${late.map(q => big(q, 'late')).join('')}` : ''}
    <div id="evJobs"></div>
    ${soon.length ? `<div class="tsec dim">Coming up</div>${soon.map(q => row(q, nextD(q))).join('')}` : ''}
    <a class="tbtn ghost" style="margin-top:16px" href="./jobs.html?done=1">✓ Completed reports (${window.__doneN || 0}) ›</a>
    ${archived.length ? `<p class="qmeta" style="margin-top:10px"><a href="./jobs.html?archive=1" style="color:var(--tc-accent-tx,#1F6FD1)">Older reports (${archived.length}) ›</a></p>` : ''}
    <div class="tsec dim" style="margin-top:26px">Not on the schedule?</div>
    <button class="tbtn ghost" onclick="joinDialog()">➕ Add me to a job I'm working on</button>
    <div class="qmeta" style="margin:6px 0 12px">For a scheduled job you helped on but weren't assigned to on the Install Calendar, so you can log your hours and close it out.</div>
    <button class="tbtn ghost" onclick="showNew()">🚨 Unscheduled / emergency visit</button>
    <div class="qmeta" style="margin-top:6px">Only for visits that are not on the Install Calendar. Scheduled jobs appear here automatically.</div>`;
  fillEventJobs();
}
// ---------- v10.9.0 admin: Needs attention (in the app, nothing goes to To Do) ----------
function attentionCard(jobs) {
  const t = TODAY(), soon = new Date(Date.now() + 14 * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }), items = [];
  const open = q => `<a class="qbtn" style="display:inline-flex;align-items:center;text-decoration:none" href="?quote=${encodeURIComponent(q._id)}">Open</a>`;
  jobs.forEach(q => { const sc = q.schedule || {}, ds = (sc.dates || []).slice().sort(), nm = esc(label(q));
    if (q.quoteSuggest && q.quoteSuggest.id && !(q.items || []).length) items.push(`<div class="row"><div><b>${nm}</b><div class="qmeta">Possible labor quote: “${esc(q.quoteSuggest.label || q.quoteSuggest.id)}” (same client name). Is it this job?</div></div><div style="display:flex;gap:6px"><button class="qbtn gold" onclick="attachQuote('${q._id}')">Attach</button><button class="qbtn" onclick="noSuggest('${q._id}')">Not it</button></div></div>`);
    // v14.5.1 removed: old D-Tools calendar pull alert
    // v14.5.1 removed: old D-Tools calendar pull alert
    if (q.status === 'scheduled' && ds.length && ds[0] <= soon && !(q.quoteSuggest && q.quoteSuggest.id) && quotedHrs(q).est === 0 && !q.noLaborAck) items.push(`<div class="row"><div><b>${nm}</b><div class="qmeta">No labor quoted (no calculator quote, no INSTALL_SERVICE / SRV-PROG / flat-rate labor in D-Tools) · ${esc(fmtDate(ds.find(d => d >= t) || ds[ds.length - 1]))} · Rep: ${esc((q.project || {}).salesManagerName || '—')}</div></div><div style="display:flex;gap:6px">${open(q)}<button class="qbtn" onclick="ackNoLabor('${q._id}')">OK</button></div></div>`);
  });
  return items.length ? `<div class="sect" style="color:var(--tc-warn,#8A5A00)">Needs attention (${items.length})</div><div class="attn">${items.join('')}</div>` : '';
}
async function flagSet(id, data) { await save(db.collection('quotes').doc(id), data); showList(); }
const noSuggest = id => db.collection('quotes').doc(id).get().then(s => flagSet(id, { quoteSuggest: null, quoteSuggestNo: ((s.data() || {}).quoteSuggest || {}).id || '' }));
const ackMissing = id => flagSet(id, { missingAck: true });
const ackUnsched = id => flagSet(id, { unschedAck: true });
const ackNoLabor = id => flagSet(id, { noLaborAck: true });
async function attachQuote(jobId, pick, opts) {  // v10.9.0 confirm a client-name match: the labor quote becomes (or joins) this scheduled job
  // v11.12.0 pick = any quote chosen from "Link a quote" on the job (else the suggested one); returns the id that now carries the job
  const jref = db.collection('quotes').doc(jobId), j = (await jref.get()).data() || {}, sid = pick || (j.quoteSuggest || {}).id; if (!sid) return;
  const qref = db.collection('quotes').doc(sid), q = (await qref.get()).data(); if (!q) return alert('That quote no longer exists.');
  const old = (j.laborQuote || {}).id && j.laborQuote.id !== sid ? j.laborQuote : null;
  if (!confirm((old ? 'Replace the linked quote "' + (old.label || old.id) + '" with "' : 'Attach the labor quote "') + (q.label || sid) + '" to the job "' + label(j) + '"?')) return;
  if (old) await db.collection('quotes').doc(old.id).set({ mergedInto: null }, { merge: true });  // the old quote goes back to the Quote Log only
  const pj = j.project || {}, link = Object.fromEntries(['dtoolsOpportunityId', 'dtoolsOppNumber', 'dtoolsProjectName', 'dtoolsClientName', 'proposalPdf', 'files'].filter(k => pj[k] && (!Array.isArray(pj[k]) || pj[k].length)).map(k => [k, pj[k]]));
  if (!j.job && !j.signoff) {  // nothing reported yet: the quote carries the job from now on
    await qref.set({ status: 'scheduled', schedule: j.schedule || {}, project: Object.assign({}, q.project || {}, link), dtoolsLabor: j.dtoolsLabor || null, parts: j.parts || q.parts || null, jobHidden: false, jobDeleted: false, mergedInto: null }, { merge: true });
    await jref.delete();
  } else {
    await jref.set({ items: q.items || [], options: q.options || {}, laborQuote: { id: sid, label: q.label || '', at: new Date().toISOString() }, quoteSuggest: null }, { merge: true });
    await qref.set({ jobHidden: true, mergedInto: jobId, project: Object.assign({}, q.project || {}, link) }, { merge: true });
  }
  if (opts && opts.open) return location.replace('?quote=' + encodeURIComponent(!j.job && !j.signoff ? sid : jobId));
  showList();
}
// v11.12.0 admin "Link a quote" on a job with no calculator quote (or "Change linked quote"): pick any saved calculator quote.
// Quotes that already carry their own job report are left out, so two reported jobs are never merged.
async function linkQuotePicker() {
  const jobId = qid, j = Q || {}, pj = j.project || {};
  document.querySelectorAll('.lqbg').forEach(x => x.remove());
  const bg = document.createElement('div'); bg.className = 'lqbg no-print';
  bg.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:60;display:flex;align-items:flex-start;justify-content:center;padding:6vh 12px;overflow:auto';
  bg.innerHTML = `<div class="card" style="width:min(640px,100%);margin:0"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><b>Link a calculator quote to “${esc(label(j))}”</b><button class="qbtn" data-x>✕</button></div>
    <input id="lqQ" type="search" placeholder="Search quote name, client or rep" style="margin:10px 0"><div id="lqL" class="qmeta">Loading quotes…</div></div>`;
  bg.addEventListener('click', e => { if (e.target === bg || e.target.closest('[data-x]')) bg.remove(); });
  document.body.appendChild(bg);
  const all = (await db.collection('quotes').get()).docs.map(d => ({ _id: d.id, ...d.data() }))
    .filter(q => q._id !== jobId && !q.isTemplate && !q.jobDeleted && (q.items || []).length && !q.job && !q.signoff && (!q.mergedInto || q.mergedInto === jobId));
  const f = s => String(s || '').toLowerCase(), names = [pj.dtoolsClientName, pj.customerName, pj.dtoolsProjectName, j.label].map(f).filter(Boolean);
  const client = q => (q.project || {}).dtoolsClientName || (q.project || {}).customerName || '';
  const near = q => names.some(n => [q.label, client(q), (q.project || {}).dtoolsProjectName].map(f).some(v => v && (v.includes(n) || n.includes(v))));
  const when = q => { const v = q.updatedAt || q.savedAt; return v && v.toMillis ? v.toMillis() : (Date.parse(v || '') || 0); };
  all.sort((a, b) => (near(b) - near(a)) || (((b.project || {}).salesManagerName === pj.salesManagerName) - ((a.project || {}).salesManagerName === pj.salesManagerName)) || when(b) - when(a));
  const draw = () => { const t = f(document.getElementById('lqQ').value);
    const list = all.filter(q => !t || [q.label, client(q), (q.project || {}).salesManagerName, (q.project || {}).dtoolsProjectName].map(f).some(v => v.includes(t))).slice(0, 40);
    document.getElementById('lqL').innerHTML = list.length ? list.map(q => `<div class="row" style="display:flex;justify-content:space-between;gap:8px;align-items:center;padding:8px 0;border-top:1px solid var(--line)">
      <div><b>${esc(q.label || q._id)}</b>${near(q) ? ' <span class="qmeta" style="color:var(--tc-good,#0E7A4D)">same client</span>' : ''}<div class="qmeta">${esc([client(q), 'Rep: ' + ((q.project || {}).salesManagerName || '—'), hrs(quotedHrs(q).est) + ' hrs', when(q) ? new Date(when(q)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''].filter(Boolean).join(' · '))}${((q.schedule || {}).dates || []).length ? ' · has its own install dates (this job\'s dates are used)' : ''}</div></div>
      <button class="qbtn gold" data-pick="${esc(q._id)}">Link</button></div>`).join('') : '<div class="qmeta">No matching calculator quotes. Quotes that already have their own job report are not listed.</div>'; };
  document.getElementById('lqQ').addEventListener('input', draw); draw();
  document.getElementById('lqL').addEventListener('click', async e => { const b = e.target.closest('[data-pick]'); if (!b) return; b.disabled = true; await attachQuote(jobId, b.dataset.pick, { open: true }); b.disabled = false; });
}
// v8.20.2: admin Delete on every job in the lists. A job report made without a quote (or a return visit) is deleted for good;
// a job built on a labor quote is taken off the Jobs page only, so the quote, its actuals and the client sign-off are kept
// (scheduling it again from the Quote Log brings it back).
async function deleteJob(id) {
  const ref = db.collection('quotes').doc(id); const s = await ref.get(); if (!s.exists) return showList();
  const q = s.data(), name = label(q);
  if (q.fromEvent) {  // v11.62.0 a recap started from a calendar event: hide it and keep a marker so the event isn't listed again
    if (!confirm('Delete the recap "' + name + '"?\n\nIt comes off the Jobs page and the calendar event won\'t be listed again. Anything already logged on it is no longer shown.')) return;
    await save(ref, { jobDeleted: true, jobDeletedAt: new Date().toISOString(), jobDeletedBy: ME.email });
  } else if (q.noQuote) {
    if (!confirm('Delete the job "' + name + '"?\n\nThis job has no labor quote, so its report, time log and sign-off are deleted permanently.')) return;
    await ref.delete();
  } else {
    if (!confirm('Delete the job "' + name + '" from the Jobs page?\n\nThe labor quote stays in the Quote Log with any hours and sign-off already recorded. Scheduling it again from the Quote Log brings the job back.')) return;
    await save(ref, { jobDeleted: true, jobDeletedAt: new Date().toISOString(), jobDeletedBy: ME.email });
  }
  showList();
}
// v8.20.1: admin can take an undated job off the Jobs page (reversible: scheduling it again from the Quote Log brings it back)
async function hideJob(id) {
  if (!confirm('Remove this job from the Jobs page? The quote stays in the Quote Log, and scheduling it again brings it back.')) return;
  await save(db.collection('quotes').doc(id), { jobHidden: true, jobHiddenAt: new Date().toISOString(), jobHiddenBy: ME.email });
  showList();
}


// v11.34.0 a tech who worked a job but isn't assigned to it in D-Tools adds himself to the app's crew (schedule.techs; the
// D-Tools import keeps hand-added techs). Jobs come from the D-Tools calendar copy (config/dtoolsEvents, readable by everyone):
// last 30 days and next 14. The rules allow an installer only to add his own email (recorded in schedule.selfAdded).
async function joinDialog() {
  document.querySelectorAll('.jbg').forEach(x => x.remove());
  const bg = document.createElement('div'); bg.className = 'jbg';
  bg.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:999;display:flex;align-items:flex-start;justify-content:center;padding:50px 12px;overflow:auto';
  bg.innerHTML = '<div style="background:var(--tc-card,#FFFFFF);color:var(--tc-tx,#1F2937);border-radius:14px;max-width:540px;width:100%;padding:16px;display:flex;flex-direction:column;gap:8px">Loading jobs…</div>';
  bg.addEventListener('click', e => { if (e.target === bg || e.target.closest('[data-jx]')) bg.remove(); });
  document.body.appendChild(bg); const md = bg.firstChild;
  let evs = [];
  try { const s = await db.collection('config').doc('dtoolsEvents').get(); evs = (s.exists && s.data().events) || []; }
  catch (e) { md.innerHTML = '<div>Could not load the schedule: ' + esc(e.code || e.message) + '</div><button class="qbtn" data-jx>Close</button>'; return; }
  const day = n => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }), lo = day(-30), hi = day(14), mine = window.__myJobs || new Set();
  const by = {};
  evs.filter(e => e.job && e.kind !== 'event' && e.date >= lo && e.date <= hi && !mine.has(e.job)).forEach(e => {
    const j = by[e.job] = by[e.job] || { id: e.job, name: e.name || 'Job', client: e.client || '', dates: new Set(), people: new Set(), addr: e.address || '' };
    j.dates.add(e.date); (e.people || []).forEach(p => j.people.add(p)); });
  const t = TODAY(), list = Object.values(by).map(j => Object.assign(j, { ds: [...j.dates].sort() }))
    .sort((a, b) => Math.abs(new Date(a.ds.find(d => d >= t) || a.ds[a.ds.length - 1]) - new Date(t)) - Math.abs(new Date(b.ds.find(d => d >= t) || b.ds[b.ds.length - 1]) - new Date(t)));
  md.innerHTML = `<div style="font-size:17px;font-weight:700">Add me to a job</div>
    <div class="qmeta">Jobs on the Install Calendar from the last 30 days and the next 2 weeks that you're not on yet. Pick the one you worked on.</div>
    <input id="jq" placeholder="Search job, client or crew" style="min-height:40px;border:1px solid var(--tc-line2,#D5DBE4);border-radius:9px;padding:0 10px;font-size:15px">
    <div id="jl" style="display:flex;flex-direction:column;gap:6px;max-height:55vh;overflow:auto"></div>
    <div class="qmeta">Not listed? Use "Unscheduled / emergency visit" instead.</div>
    <div style="text-align:right"><button class="qbtn" data-jx>Close</button></div>`;
  const draw = q => { const f = String(q || '').toLowerCase();
    const rows = list.filter(j => !f || [j.name, j.client, [...j.people].join(' '), j.addr].join(' ').toLowerCase().includes(f));
    md.querySelector('#jl').innerHTML = rows.map(j => `<div style="border:1px solid #E3E8EF;border-radius:10px;padding:8px 10px;display:flex;gap:8px;align-items:center;justify-content:space-between">
      <div style="min-width:0"><b>${esc(j.name)}</b><div class="qmeta">${esc(j.ds.map(fmtDate).join(', '))}${j.people.size ? ' · ' + esc([...j.people].join(', ')) : ' · nobody assigned'}</div>${j.addr ? `<div class="qmeta">${esc(j.addr)}</div>` : ''}</div>
      <button class="qbtn gold" data-join="${esc(j.id)}">Add me</button></div>`).join('') || '<div class="qmeta">No jobs match.</div>'; };
  draw(''); md.querySelector('#jq').oninput = e => draw(e.target.value);
  md.addEventListener('click', async e => { const b = e.target.closest('[data-join]'); if (!b) return; const j = by[b.dataset.join];
    if (!confirm(`Add yourself to ${j.name}? You'll be on the crew in the app so you can log your hours and close it out. Anthony can see that you added yourself.`)) return;
    b.disabled = true; b.textContent = 'Adding…';
    try { await db.collection('quotes').doc(j.id).update({ 'schedule.techs': firebase.firestore.FieldValue.arrayUnion(ME.email), 'schedule.selfAdded': firebase.firestore.FieldValue.arrayUnion(ME.email) });
      location.href = '?quote=' + encodeURIComponent(j.id); }
    catch (x) { b.disabled = false; b.textContent = 'Add me'; alert('Could not add you: ' + (x.code || x.message) + '. Ask Anthony to add you on the Install Calendar.'); } });
}

// ---------- v11.61.0 Install Calendar events (v13.0.0: older D-Tools-only events kept until their day passes) as jobs ----------
// Listed from config/dtoolsEvents: last 30 days and the next 7, not meetings or holidays, and for installers only the
// events they're on. "Start recap" creates the job once (doc id ev-<event id>, fromEvent = event id) and opens it,
// so the normal job report, hours, photos and sign-off work for it. Already-created ones drop off this list.
const EV_SKIP = /\b(meeting|holiday|pto|vacation|day off|out of office)\b/i;
async function fillEventJobs() {
  const box = document.getElementById('evJobs'); if (!box) return;
  let evs = []; try { const s = await db.collection('config').doc('dtoolsEvents').get(); evs = (s.exists && s.data().events) || []; } catch (e) { return; }
  const day = n => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }), lo = day(-30), hi = day(7), done = window.__fromEv || new Set();
  const list = evs.filter(e => !e.job && e.id && e.date >= lo && e.date <= hi && !EV_SKIP.test(e.name || '') && !done.has(e.id)
    && (ME.role !== 'tech' || (e.techs || []).includes(ME.email))).sort((a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || '')));
  window.__evs = Object.fromEntries(list.map(e => [e.id, e]));
  if (!list.length) { box.innerHTML = ''; return; }
  const t = TODAY(), crew = e => (e.techs || []).filter(x => x && x !== ME.email).map(x => nameOf(x).split(' ')[0]).concat((e.techs || []).length ? [] : (e.crew || []));
  box.innerHTML = `<div class="${ME.role === 'tech' ? 'tsec' : 'sect'}">Calendar events · no job yet (${list.length})</div>
    <div class="qmeta" style="margin:-4px 0 8px">Service calls and other visits on the Install Calendar. Start a recap to log hours, notes and photos for one.</div>` +
    list.map(e => `<div class="trow" style="align-items:center"><div style="min-width:0"><div class="n" style="font-weight:700">${esc(e.name || 'Calendar event')}</div>
      <div class="qmeta">${esc(fmtDate(e.date))}${e.start ? ' · ' + esc(tWin({ start: String(e.start).slice(0, 5), end: String(e.end || '').slice(0, 5) })) : ''}${e.date < t ? ' · past' : e.date === t ? ' · today' : ''}</div>
      ${e.address ? `<div class="qmeta">📍 ${mapLink(e.address)}</div>` : ''}${crew(e).length ? `<div class="qmeta">👷 ${esc(crew(e).join(', '))}</div>` : ''}</div>
      <div style="display:flex;flex-direction:column;gap:6px;flex:none"><button class="qbtn gold" onclick="startEventJob('${esc(e.id)}', this)">Start recap</button>
      <button class="qbtn" onclick="dismissEventJob('${esc(e.id)}', this)">Not needed</button></div></div>`).join('');
}
async function startEventJob(evId, btn) {
  const e = (window.__evs || {})[evId]; if (!e) return;
  btn.disabled = true; btn.textContent = 'Opening…';
  const id = 'ev-' + String(evId).replace(/[^\w-]/g, ''), ref = db.collection('quotes').doc(id), go = () => { location.href = '?quote=' + encodeURIComponent(id); };
  try {
    let exists = false;
    try { exists = (await ref.get()).exists; } catch (x) { exists = true; }  // an installer can't read a job he isn't on yet: treat it as existing and join below
    if (exists) {
      if (ME.role === 'tech') await ref.update({ 'schedule.techs': firebase.firestore.FieldValue.arrayUnion(ME.email), 'schedule.selfAdded': firebase.firestore.FieldValue.arrayUnion(ME.email) }).catch(() => {});
      return go();
    }
    const techs = [...new Set((e.techs || []).filter(x => /@/.test(x || '')).concat(ME.role === 'tech' ? [ME.email] : []))];
    const st = String(e.start || '').slice(0, 5), en = String(e.end || '').slice(0, 5), now = new Date().toISOString();
    await ref.set({
      id, label: e.name || 'Calendar event', noQuote: true, fromEvent: evId, status: 'scheduled', items: [],
      project: { customerName: e.client || e.name || '', dtoolsClientName: e.client || '', dtoolsOppNumber: e.number || '', salesManagerName: '' },
      schedule: Object.assign({ dates: [e.date], techs, address: e.address || '', fromEvent: true, updatedAt: now, updatedBy: ME.email }, st ? { times: { [e.date]: { start: st, end: en } } } : {}, e.desc ? { notes: [String(e.desc).slice(0, 400)] } : {}),
      updatedAt: new Date(), isTemplate: false, counted: 'no-quote'
    });
    go();
  } catch (x) { btn.disabled = false; btn.textContent = 'Start recap'; alert('Could not start the recap: ' + (x.code || x.message)); }
}

// v11.62.0 "Not needed": a hidden marker job (ev-<event id>, jobDeleted) so the event drops off everyone's list. Techs on the
// event are kept on the marker so their own list (which only loads their jobs) knows it was dismissed too.
async function dismissEventJob(evId, btn) {
  const e = (window.__evs || {})[evId]; if (!e) return;
  if (!confirm(`Remove "${e.name || 'this event'}" (${fmtDate(e.date)}) from the recap list?\n\nUse this when no recap is needed (for example a cancelled or internal visit).`)) return;
  btn.disabled = true;
  const id = 'ev-' + String(evId).replace(/[^\w-]/g, ''), ref = db.collection('quotes').doc(id), now = new Date().toISOString();
  const techs = [...new Set((e.techs || []).filter(x => /@/.test(x || '')).concat(ME.role === 'tech' ? [ME.email] : []))];
  try {
    let exists = false; try { exists = (await ref.get()).exists; } catch (x) { exists = true; }
    if (exists) await ref.update({ jobDeleted: true, jobDeletedAt: now, jobDeletedBy: ME.email });
    else await ref.set({ id, label: e.name || 'Calendar event', noQuote: true, fromEvent: evId, status: 'scheduled', items: [], jobDeleted: true, jobDeletedAt: now, jobDeletedBy: ME.email, dismissed: true,
      project: { customerName: e.client || e.name || '', dtoolsClientName: e.client || '', salesManagerName: '' }, schedule: { dates: [e.date], techs, fromEvent: true, updatedAt: now, updatedBy: ME.email }, updatedAt: new Date(), isTemplate: false, counted: 'no-quote' });
    (window.__fromEv = window.__fromEv || new Set()).add(evId);
    fillEventJobs();
  } catch (x) { btn.disabled = false; alert('Could not remove it: ' + (x.code || x.message)); }
}

// ---------- v11.64.0 "Needs scheduling" = the open team scheduling requests from the Install Calendar ----------
// (teamRequests with status 'hold'; replaces the old "Won: needs scheduling" list). Clear / cancel works like the calendar:
// admin, the person who asked, or the team's scheduler (LA Ivan, SF Eugene); the relay tells everyone involved.
const REQ_TEAM = { SF: 'SF Team', LA: 'LA Team' }, REQ_SCHED_J = { LA: 'ivan', SF: 'eugene' };
const reqDs = r => (r.dates && r.dates.length ? r.dates : [r.date]).slice().sort();
const t12j = v => { if (!v) return ''; const [h, m] = String(v).split(':').map(Number); return ((h % 12) || 12) + ':' + String(m).padStart(2, '0') + (h < 12 ? ' AM' : ' PM'); };
async function fillReqJobs() {
  const box = document.getElementById('reqJobs'); if (!box) return;
  let reqs = []; try { reqs = (await db.collection('teamRequests').where('status', '==', 'hold').get()).docs.map(d => ({ _id: d.id, ...d.data() })); } catch (e) { box.innerHTML = ''; return; }
  reqs.sort((a, b) => reqDs(a)[0].localeCompare(reqDs(b)[0]));
  const me1 = String(nameOf(ME.email) || '').trim().split(/[\s@.]+/)[0].toLowerCase();
  const can = r => ME.access === 'admin' || ME.role === 'admin' || r.by === ME.email || me1 === REQ_SCHED_J[r.team];
  const t = TODAY();
  box.innerHTML = `<div class="sect">Needs scheduling · team requests (${reqs.length})</div>
    <div class="qmeta" style="margin:-4px 0 8px">Open "Request Team Scheduling" holds from the Install Calendar. Clear one once the job is on the calendar (that also happens on its own when it's scheduled).</div>` +
    (reqs.length ? reqs.map(r => { const ds = reqDs(r), when = r.start ? t12j(r.start) + (r.end ? '–' + t12j(r.end) : '') : 'Time TBD';
      return `<div class="qrow"><div class="qtop"><div style="min-width:0"><div class="qname">${esc(r.type || 'Request')} · ${esc(r.techs && r.techs.length ? r.techs.join(', ') : REQ_TEAM[r.team] || r.team)} <span class="st st-scheduled">HOLD</span>${ds[ds.length - 1] < t ? ' <span class="st st-submitted">PAST</span>' : ''}</div>
        <div class="qmeta">${esc(ds.length > 1 ? fmtDate(ds[0]) + ' – ' + fmtDate(ds[ds.length - 1]) + ' (' + ds.length + ' days)' : fmtDate(ds[0]))} · ${esc(when)} · ${esc(REQ_TEAM[r.team] || r.team || '')} · requested by ${esc(r.byName || nameOf(r.by))}</div>
        ${r.details ? `<div class="qmeta" style="white-space:pre-line">${esc(String(r.details).slice(0, 400))}</div>` : ''}</div>
        <div style="display:flex;flex-direction:column;gap:6px;flex:none"><a class="qbtn" style="display:inline-flex;align-items:center;text-decoration:none" href="./calendar.html?date=${encodeURIComponent(ds[0])}">Calendar</a>
        ${can(r) ? `<button class="qbtn gold" onclick="closeReq('${esc(r._id)}','scheduled',this)">Scheduled, clear hold</button><button class="qbtn" onclick="closeReq('${esc(r._id)}','cancelled',this)">Cancel request</button>` : ''}</div></div></div>`; }).join('')
      : '<div class="qmeta" style="margin-bottom:10px">No open requests.</div>');
}
async function closeReq(id, st, btn) {
  if (st === 'cancelled' && !confirm('Cancel this scheduling request? Everyone on it is told.')) return;
  btn.disabled = true;
  try {
    await db.collection('teamRequests').doc(id).update({ status: st, closedBy: ME.email, closedAt: firebase.firestore.FieldValue.serverTimestamp() });
    try { const tk = await firebase.auth().currentUser.getIdToken(); fetch('https://yellow-cloud-830a.a-ward-612.workers.dev/notify', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tk }, body: JSON.stringify({ kind: 'teamReqDone', req: id }) }).catch(() => {}); } catch (e) {}
    fillReqJobs();
  } catch (x) { btn.disabled = false; alert('Could not update the request: ' + (x.code || x.message)); }
}
// ---------- v8.24.0: steps, missing-field sheet, steppers, autosave, edit & resubmit ----------
let STEP = 1, EDIT = false, SAVE_T = null, ADD_DAY = false;  // v10.1.0 ADD_DAY: edit opened from "Log another day"
const STEP_NAMES = ['Time', 'Products', 'Recap', 'Photos &amp; sign-off'];  // v11.17.0 the long name shortens on phones (jobs.css .sn)
function stepNav(hasItems) { return `<div class="steps no-print">${STEP_NAMES.map((t, i) => `<button type="button" data-go="${i + 1}"><b>${i + 1}</b>${i === 3 ? '<span class="sn-l">' + t + '</span><span class="sn-s">Sign-off</span>' : t}</button>`).join('')}</div>`; }
function goStep(n) {
  const secs = document.querySelectorAll('.step'); if (!secs.length) return;
  STEP = Math.max(1, Math.min(secs.length, n));
  secs.forEach(x => x.classList.toggle('on', Number(x.dataset.step) === STEP));
  document.querySelectorAll('.steps button').forEach(b => b.classList.toggle('on', Number(b.dataset.go) === STEP));
  const back = document.getElementById('stepBack'), next = document.getElementById('stepNext'), sub = document.getElementById('submitJob');
  if (back) back.style.display = STEP > 1 ? '' : 'none';  // v11.16.0 no empty gap on step 1
  if (next) next.style.display = STEP < secs.length ? '' : 'none';
  if (sub) sub.style.display = STEP < secs.length ? 'none' : '';
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function stepOf(el) { const s = el && el.closest('.step'); return s ? Number(s.dataset.step) : 0; }
function actBar() {
  return `<div class="actbar no-print"><span id="saveState"></span>
    <button type="button" class="qbtn slim" id="stepBack">‹ Back</button>
    ${EDIT ? '<button type="button" class="qbtn slim" id="cancelEdit">Cancel</button>' : '<button type="button" class="qbtn slim" id="saveJob">Save</button>'}
    <button type="button" class="qbtn gold" id="stepNext">Next ›</button>
    <button type="button" class="qbtn gold" id="submitJob">${EDIT ? 'Resubmit to PM' : 'Submit to PM'}</button></div>`;
}
// Missing-field check. "Must fix" blocks the submit; "Please check" can be submitted anyway.
function checkJob(job) {
  const must = [], check = [];
  if (!(job.log || []).length) must.push(['Add at least one day of time on site (date and hours)', '#logT']);
  if (!job.jobStatus) must.push(['Pick a job status', '#jobStatus']);
  if (!((job.recap || {}).work || '').trim()) must.push(['Fill in "Work completed"', '.rc[data-k="work"]']);
  const soP = signoffProblem(Q, job.jobStatus, job.signoffSkip); if (soP) must.push([soP.replace(/\.$/, ''), '#soCard']);
  const P = prodList(Q), left = P.filter(x => !(job.installedItems || []).includes(x.name));
  if (P.length && left.length && job.jobStatus === 'Complete') check.push([left.length + ' product' + (left.length > 1 ? 's' : '') + ' not marked installed', '.pi']);
  if (!(job.photos && job.photos.uploaded) && document.getElementById('phGrid')) check.push(['No install photos taken', '#phGrid']);
  return { must, check };
}
function markMissing(list) {
  document.querySelectorAll('.miss').forEach(x => x.classList.remove('miss'));
  list.forEach(([, sel]) => { const el = document.querySelector(sel); if (el) el.classList.add('miss'); });
  document.querySelectorAll('.steps button').forEach(b => b.classList.toggle('bad', list.some(([, sel]) => stepOf(document.querySelector(sel)) === Number(b.dataset.go))));
}
function jumpTo(sel) {
  const el = document.querySelector(sel); if (!el) return; const n = stepOf(el); if (n) goStep(n);
  setTimeout(() => { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); const f = el.matches('input,select,textarea') ? el : el.querySelector('input:not([type=checkbox]),select,textarea'); if (f && f.type !== 'checkbox') f.focus({ preventScroll: true }); }, 250);
}
function sheet({ title, sub, must = [], check = [], okLabel }) {
  return new Promise(res => {
    const bg = document.createElement('div'); bg.className = 'sheetbg no-print';
    const row = ([t, sel]) => `<button type="button" class="it" data-sel="${esc(sel)}"><span>${esc(t)}</span><span>Fix ›</span></button>`;
    bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><h3>${esc(title)}</h3>${sub ? `<div class="qmeta" style="font-size:13px">${esc(sub)}</div>` : ''}
      ${must.length ? `<div class="grp" style="color:var(--tc-bad,#B42318)">Must fix before submitting</div>${must.map(row).join('')}` : ''}
      ${check.length ? `<div class="grp" style="color:var(--tc-warn,#8A5A00)">Please check</div>${check.map(row).join('')}` : ''}
      <div class="acts">${must.length || !okLabel ? '<button type="button" class="qbtn gold" data-x="0">OK, fix it</button>' : `<button type="button" class="qbtn" data-x="0">Go back</button><button type="button" class="qbtn gold" data-x="1">${esc(okLabel)}</button>`}</div></div>`;
    const done = (v, sel) => { bg.remove(); res(v); if (sel) jumpTo(sel); };
    bg.addEventListener('click', e => {
      const it = e.target.closest('.it'); if (it) return done(false, it.dataset.sel);
      const b = e.target.closest('[data-x]'); if (b) return done(b.dataset.x === '1', b.dataset.x === '0' && must[0] ? must[0][1] : null);
      if (e.target === bg) done(false);
    });
    document.body.appendChild(bg);
  });
}
// +/- buttons (quarter hours) on hour fields; number pad on phones
function steppers(root) {
  (root || document).querySelectorAll('input.ah, input.lh, input.exh').forEach(inp => {
    inp.setAttribute('inputmode', 'decimal'); if (inp.parentElement.classList.contains('stp')) return;
    const w = document.createElement('div'); w.className = 'stp'; inp.parentNode.insertBefore(w, inp);
    const mk = (t, d) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.setAttribute('aria-label', d > 0 ? 'Add 15 minutes' : 'Remove 15 minutes');
      b.onclick = () => { const v = Math.max(0, Math.round(((Number(inp.value) || 0) + d) * 4) / 4); inp.value = v ? v : ''; inp.dispatchEvent(new Event('input', { bubbles: true })); }; return b; };
    w.appendChild(mk('−', -0.25)); w.appendChild(inp); w.appendChild(mk('+', 0.25));
  });
}
// v8.25.0: save an open recap before the Update button reloads the page
window.asbcBeforeUpdate = async () => { if (REF && document.querySelector('.step')) { clearTimeout(SAVE_T); try { await REF.set(EDIT ? { jobDraft: collectJob() } : { job: collectJob() }, { merge: true }); } catch (e) {} } };
function saveState(t) { const el = document.getElementById('saveState'); if (el) el.textContent = t; }
function autosave() {
  if (!REF || !document.querySelector('.step')) return;
  clearTimeout(SAVE_T); saveState('Saving…');
  SAVE_T = setTimeout(() => {
    const data = EDIT ? { jobDraft: collectJob() } : { job: collectJob() };
    REF.set(data, { merge: true }).then(() => saveState('Saved ' + new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }))).catch(() => {});
    if (!navigator.onLine) saveState('Saved on this phone (offline)');
  }, 1200);
}
document.addEventListener('input', e => { if (!e.target.closest) return; const m = e.target.closest('.miss'); if (m) m.classList.remove('miss'); if (e.target.closest('.step')) autosave(); });
document.addEventListener('change', e => { if (!e.target.closest) return; const m = e.target.closest('.miss'); if (m) m.classList.remove('miss'); if (e.target.closest('.step')) autosave(); });
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-go]'); if (b) goStep(Number(b.dataset.go)); });
// v8.24.0: no approval step. Submitting files the report right away and records actual vs estimated hours (Labor Calibration).
// v9.3.0 learned hours: per catalog item, sum of quantity, quoted hours and actual hours from submitted reports (stats/items)
function recordItemHours(act) {
  try { const inc = firebase.firestore.FieldValue.increment, items = {};
    (act.lines || []).forEach(l => { if (!l.id || !(Number(l.qty) > 0)) return; const k = String(l.id);
      items[k] = { n: inc(1), qty: inc(Number(l.qty) || 1), est: inc(Math.round((Number(l.estHours) || 0) * 100) / 100), act: inc(Math.round((Number(l.actualHours) || 0) * 100) / 100), name: l.name }; });
    if (Object.keys(items).length) db.collection('stats').doc('items').set({ items, updatedAt: new Date() }, { merge: true }).catch(e => console.warn('item hours', e));
  } catch (e) { console.warn('item hours', e); }
}
// v9.3.0 punch list: one item per line/bullet of "Open items / return visit"
document.addEventListener('change', async e => { const c = e.target.closest('.pk'); if (!c || !REF || !Q) return; const pl = (Q.punch || []).slice(), i = Number(c.dataset.i); if (!pl[i]) return;
  pl[i] = Object.assign({}, pl[i], c.checked ? { done: true, by: ME.email, at: new Date().toISOString() } : { done: false, by: null, at: null }); Q.punch = pl; await save(REF, { punch: pl }); showJob(new URLSearchParams(location.search).get('quote')); });
function punchFrom(text) { return String(text || '').split(/\n|•|;/).map(x => x.replace(/^[\s\-–*\d.)]+/, '').trim()).filter(x => x.length > 2).slice(0, 15).map(t => ({ t, done: false })); }
function punchCard(canTick) {
  const pl = Q.punch || []; if (!pl.length) return '';
  const open = pl.filter(x => !x.done).length;
  return `<div class="card" style="border-color:${open ? '#8a6d2f' : 'var(--line)'}"><div class="sect" style="margin-top:0;color:${open ? '#8A5A00' : 'inherit'}">Punch list (${open} open of ${pl.length})</div>
    ${pl.map((x, i) => `<label class="chk" style="display:flex;gap:8px;align-items:flex-start;padding:4px 0"><input type="checkbox" class="pk" data-i="${i}" ${x.done ? 'checked' : ''} ${canTick ? '' : 'disabled'}><span style="${x.done ? 'text-decoration:line-through;color:var(--muted)' : ''}">${esc(x.t)}${x.done && x.by ? ` <span class="qmeta">· ${esc(nameOf(x.by))} ${esc(new Date(x.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))}</span>` : ''}</span></label>`).join('')}</div>`;
}
function actualsFrom(j) {  // v10.0.0 whole-project hours: quoted catalog hours vs labor hours (hours on site × techs)
  const qh = quotedHrs(Q), est = qh.est, act = j.laborHours != null ? j.laborHours : laborHours(j.log);
  if (!est || !act) return null;
  return { lines: [], estSource: qh.src, estInstall: qh.inst, estProg: qh.prog, totalEstHours: est, totalActualHours: act, siteHours: j.siteHours != null ? j.siteHours : siteHours(j.log),
    notes: [(j.recap || {}).issues, (j.recap || {}).followups].filter(Boolean).join(' | '), savedAt: new Date().toISOString(), source: 'job report (project hours)' };
}
// What changed between two submissions (revision history + Teams message)
function diffJob(a, b) {
  a = a || {}; b = b || {}; const out = [];
  const th = j => Math.round((j.log || []).reduce((x, r) => x + (Number(r.hours) || 0), 0) * 100) / 100;
  if (th(a) !== th(b)) out.push(`time on site ${hrs(th(a))} → ${hrs(th(b))} hrs`);
  if ((a.jobStatus || '') !== (b.jobStatus || '')) out.push(`status ${a.jobStatus || '—'} → ${b.jobStatus || '—'}`);
  const ih = (j, i) => ((j.lines || []).find(l => l.i === i) || {}).actualHours;
  const n = (b.lines || []).filter(l => (ih(a, l.i) ?? null) !== (l.actualHours ?? null)).length; if (n) out.push(n + ' item hour' + (n > 1 ? 's' : '') + ' changed');
  const lbl = { work: 'work completed', issues: 'problems', followups: 'open items', client: 'client feedback' };
  Object.keys(lbl).forEach(k => { if (((a.recap || {})[k] || '') !== ((b.recap || {})[k] || '')) out.push(lbl[k] + ' edited'); });
  const ex = j => JSON.stringify((j.extras || []).filter(x => x.desc || x.hours)); if (ex(a) !== ex(b)) out.push('extra work changed');
  { const n = j => ((j.photos || {}).list || []).length; if (n(a) !== n(b)) out.push('photos ' + n(a) + ' → ' + n(b)); else if (!!(a.photos || {}).uploaded !== !!(b.photos || {}).uploaded) out.push('photos ' + ((b.photos || {}).uploaded ? 'uploaded' : 'unmarked')); }
  return out.join('; ') || 'resubmitted with no changes to hours, status or recap';
}
function revisionsCard() {
  const j = Q.job || {}, revs = (Q.jobRevisions || []).slice().sort((x, y) => (y.revision || 1) - (x.revision || 1));
  if (!revs.length && !(j.revision > 1)) return '';
  const th = r => hrs((r.log || []).reduce((x, l) => x + (Number(l.hours) || 0), 0));
  return `<div class="card"><div class="sect" style="margin-top:0">Revisions</div>
    <div style="font-size:13px"><b>Rev ${j.revision || 1} (current)</b> · ${esc(nameOf(j.submittedBy))} · ${esc(j.submittedAt ? new Date(j.submittedAt).toLocaleString('en-US') : '')}${j.changeSummary ? `<div class="qmeta">Changed: ${esc(j.changeSummary)}</div>` : ''}</div>
    ${revs.map(r => `<div style="font-size:13px;margin-top:8px;color:var(--tc-tx2,#374151)">Rev ${r.revision || 1} · ${esc(nameOf(r.submittedBy))} · ${esc(r.submittedAt ? new Date(r.submittedAt).toLocaleString('en-US') : '')} · ${esc(r.jobStatus || '—')} · ${th(r)} hrs${r.changeSummary ? `<div class="qmeta">Changed: ${esc(r.changeSummary)}</div>` : ''}</div>`).join('')}</div>`;
}
// Other visits on the same D-Tools project (original install + return visits)
async function projectVisits() {
  const box = document.getElementById('visits'); if (!box) return;
  const opp = (Q.project || {}).dtoolsOpportunityId; if (!opp) return;
  try {
    const snap = await db.collection('quotes').where('project.dtoolsOpportunityId', '==', opp).get();
    const list = snap.docs.map(d => ({ _id: d.id, ...d.data() })).filter(q => q._id !== qid && q.status && q.status !== 'draft' && !q.jobDeleted && !q.isTemplate)
      .filter(q => ME.role !== 'tech' || ((q.schedule || {}).techs || []).includes(ME.email))
      .filter(q => ME.role !== 'rep' || ['submitted', 'closed'].includes(q.status));
    if (!list.length) return;
    box.innerHTML = `<div class="card no-print"><div class="sect" style="margin-top:0">Other visits on this project</div>${list.map(q => `<a href="?quote=${encodeURIComponent(q._id)}" class="qrow" style="display:block;text-decoration:none;color:inherit;margin:6px 0 0"><div class="qname" style="font-size:14px">${esc(label(q))} ${stBadge(q.status)} ${jsBadge((q.job || {}).jobStatus)}</div><div class="qmeta">${esc(((q.schedule || {}).dates || []).map(fmtDate).join(', ') || 'No dates')}${(q.job || {}).revision > 1 ? ' · rev ' + q.job.revision : ''}</div></a>`).join('')}</div>`;
  } catch (e) { console.warn('visits', e); }
}

// ---------- one job ----------
let Q = null, REF = null;
async function showJob(id) {
  REF = db.collection('quotes').doc(id);
  const s = await quick(() => REF.get(), () => restDoc('quotes/' + id), 'job');
  window.ASBCDiag && ASBCDiag.stage('job received');  // v11.13.0
  if (!s.exists) { app().innerHTML = '<div class="empty">Job not found.</div>'; return; }
  Q = s.data();
  const assigned = ((Q.schedule || {}).techs || []).includes(ME.email);
  const canEdit = (assigned || ME.role === 'admin') && ['submitted', 'closed'].includes(Q.status);
  if (EDIT && !canEdit) EDIT = false;
  if (EDIT) { Q._live = Q.job || {}; if (Q.jobDraft) Q.job = Object.assign({}, Q.job, Q.jobDraft); }
  if (ME.role === 'tech' && !assigned) { app().innerHTML = '<div class="empty">This job is not assigned to you.</div>'; return; }
  if (ME.role === 'rep' && !ME.allQuotes && (Q.project || {}).salesManagerName !== ME.name) { app().innerHTML = '<div class="empty">This job belongs to another sales rep.</div>'; return; }
  if (ME.role === 'rep' && !['submitted', 'closed'].includes(Q.status)) { app().innerHTML = '<div class="empty">The installer has not submitted a report for this job yet.</div>'; return; }
  document.getElementById('pageTitle').textContent = label(Q);
  const st = Q.status || 'draft';
  let html = `<div class="card"><div class="qtop"><div><div class="qname">${esc(label(Q))} ${stBadge(st)} ${jsBadge((Q.job || {}).jobStatus)}</div>
    <div class="qmeta">${esc([(Q.project || {}).dtoolsClientName || '', (Q.project || {}).dtoolsOppNumber ? 'D-Tools #' + Q.project.dtoolsOppNumber : '', 'Rep: ' + ((Q.project || {}).salesManagerName || '—')].filter(Boolean).join(' · '))}</div>
    ${subLabel(Q) ? `<div class="qmeta">${esc(subLabel(Q))}</div>` : ''}${quoteLine(Q)}${ME.role === 'admin' && (!(Q.items || []).length || Q.laborQuote) ? `<div class="no-print" style="margin-top:4px"><button class="qbtn" id="linkQuote" type="button" style="padding:4px 10px;font-size:13px">${Q.laborQuote ? 'Change linked quote' : 'Link a calculator quote'}</button></div>` : ''}${phoneLine(Q)}<div class="qmeta">Dates: ${esc(dayWins(Q.schedule || {}) || '—')} · Techs: ${esc(((Q.schedule || {}).techs || []).map(nameOf).join(', ') || '—')}</div>${(Q.schedule || {}).address ? `<div class="qmeta">Address: <a href="https://maps.google.com/?q=${encodeURIComponent(Q.schedule.address)}" target="_blank" rel="noopener" style="color:var(--tc-accent-tx,#1F6FD1)">${esc(Q.schedule.address)}</a></div>` : ''}${((Q.schedule || {}).notes || []).length ? `<div class="qmeta" style="white-space:pre-wrap;color:var(--tc-tx2,#374151)">D-Tools notes: ${esc(Q.schedule.notes.join('\n'))}</div>` : ''}${(window.asbcAttach ? asbcAttach.proposal(Q) : (Q.project || {}).proposalPdf) ? `<div class="qmeta"><a href="${esc(window.asbcAttach ? asbcAttach.proposal(Q) : Q.project.proposalPdf)}" target="_blank" rel="noopener" style="color:var(--tc-accent-tx,#1F6FD1)">Open proposal PDF</a></div>` : ''}${((Q.project || {}).files || []).filter(f => f.url !== (Q.project || {}).proposalPdf).map(f => `<div class="qmeta"><a href="${esc(f.url)}" target="_blank" rel="noopener" style="color:var(--tc-accent-tx,#1F6FD1)">${esc(f.name)}</a></div>`).join('')}${Q.parts && Q.parts.total ? `<div class="qmeta" style="color:${Q.parts.ready >= Q.parts.total ? '#0E7A4D' : '#B42318'}">Parts: ${Q.parts.ready >= Q.parts.total ? 'all ' + Q.parts.total + ' staged' : (Q.parts.total - Q.parts.ready) + ' of ' + Q.parts.total + ' not staged' + ((Q.parts.notReady || []).length ? ' (' + esc(Q.parts.notReady.join(', ')) + ')' : '')}</div>` : ''}</div></div>
    ${Q.job && Q.job.reviewNote && st === 'scheduled' ? `<div class="qmeta" style="color:var(--tc-orange,#A1440B);margin-top:6px">Sent back by ${esc(nameOf(Q.job.reviewedBy))}: ${esc(Q.job.reviewNote)}</div>` : ''}</div>`;
  if (ME.role === 'admin') html += scheduleCard(st);
  html += scopeCard(Q);
  html += notesCard(Q);  // v14.10.0
  html += siteCard(Q);  // v14.6.1
  html += filesCard(Q);  // v14.4.0
  if (['won', 'scheduled'].includes(st)) html += stagedCard(Q);  // v13.8.0
  html += '<div id="visits"></div>';
  if (['scheduled', 'submitted', 'closed'].includes(st) && ME.role !== 'rep') html += fieldCard(assigned || ME.role === 'admin' || ME.access === 'lead');  // v11.71.0 parts + D-Tools notes
  if (EDIT) html += `<div class="card no-print" style="border-color:var(--tc-warnline,#E0B860)"><div style="color:var(--tc-warn,#8A5A00);font-weight:700">Editing rev ${Q._live.revision || 1} of this report</div><div class="qmeta" style="font-size:12px">Changes save as you go but stay private until you tap Resubmit to PM.</div></div>` + logForm();
  else if (st === 'scheduled' && (assigned || ME.role === 'admin')) html += logForm();
  else if (st === 'submitted' || st === 'closed') html += report(ME.role === 'admin', canEdit);
  if (['scheduled', 'submitted', 'closed'].includes(st)) { const ex = expensesCard(assigned || ME.role === 'admin'), at = html.lastIndexOf('<div class="actbar');  // v9.6.0
    html = at >= 0 ? html.slice(0, at) + ex + html.slice(at) : html + ex; }  // v11.16.0 Expenses above the Save / Next bar, never under it
  app().innerHTML = html;
  steppers(); if (document.querySelector('.step')) { goStep(STEP); saveState(EDIT && Q.jobDraft ? 'Unsent edits restored' : ''); }
  wire(); projectVisits(); geoCheck();  // v11.18.0
}
// v9.6.0 Expenses: receipts go to the matching Ramp charge (photo + project title in the memo); charges whose Ramp memo
// names this project are added by the hourly sync. Waiting = the charge hasn't posted in Ramp yet; it's matched automatically.
function expensesCard(canAdd) {
  const ex = (Q.expenses || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const tot = ex.reduce((a, e) => a + (Number(e.amount) || 0), 0);
  const usd = n => '$' + (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `<div class="card"><div class="sect" style="margin-top:0">Expenses${ex.length ? ' · ' + usd(tot) : ''}</div>
    ${ex.map(e => `<div class="qmeta" style="display:flex;justify-content:space-between;gap:8px"><span>${esc(e.date || '')} · ${esc(e.merchant || 'Receipt')}${e.who || e.by ? ' · ' + esc(e.who || nameOf(e.by)) : ''}${e.note ? `<br><span style="color:var(--tc-orange,#A1440B)">${esc(e.note)}</span>` : ''}</span>
      <span style="white-space:nowrap">${usd(e.amount)} ${ME.role === 'admin' ? `<button class="qbtn no-print" data-rmx="${esc(e.id || e.pid || '')}" title="Not this job" style="padding:0 6px;min-height:0;height:22px">✕</button> ` : ''}${e.status === 'pending' ? '<span class="st" style="color:var(--tc-warn,#8A5A00)">WAITING FOR CHARGE</span>' : `<span class="st st-closed">IN RAMP${e.receipt ? ' · RECEIPT' : ''}</span>`}</span></div>`).join('') || '<div class="qmeta">No expenses on this job yet.</div>'}
    ${canAdd ? `<div class="no-print" style="border-top:1px solid var(--line);margin-top:10px;padding-top:10px">
      <div class="qmeta">Add a receipt: it's attached to your Ramp charge with this project in the memo. If the charge hasn't posted yet, it's matched automatically when it does.</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;align-items:center"><label class="qbtn" style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;max-width:260px;overflow:hidden"><input type="file" id="rcFile" accept="image/*,application/pdf" style="position:absolute;width:1px;height:1px;opacity:0" onchange="document.getElementById('rcName').textContent = this.files[0] ? this.files[0].name : 'Choose photo or PDF'">📎 <span id="rcName" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Choose photo or PDF</span></label>
      <input type="number" id="rcAmt" min="0" step="0.01" placeholder="Total $" style="width:110px"><input type="date" id="rcDate" value="${new Date().toISOString().slice(0, 10)}" style="width:150px">
      <button class="qbtn gold" id="rcSave">Add receipt</button><span class="qmeta" id="rcMsg"></span></div></div>` : ''}</div>`;
}
document.addEventListener('click', async e => {
  const rm = e.target.closest && e.target.closest('[data-rmx]');
  if (rm && REF && Q && ME.role === 'admin') { const k = rm.dataset.rmx; if (!k || !confirm('Remove this expense from the job? (Nothing changes in Ramp.)')) return;
    const keep = (Q.expenses || []).filter(x => (x.id || x.pid) !== k), gone = (Q.expenses || []).find(x => (x.id || x.pid) === k) || {};
    await REF.update({ expenses: keep, expensesIgnored: firebase.firestore.FieldValue.arrayUnion(k) }); if (gone.pid) await db.collection('rampPending').doc(gone.pid).delete().catch(() => {}); return showJob(REF.id); }
  if (!e.target.closest || !e.target.closest('#rcSave') || !REF || !Q) return;
  const msg = t => { const m = document.getElementById('rcMsg'); if (m) m.textContent = t; }, b = document.getElementById('rcSave');
  const f = (document.getElementById('rcFile').files || [])[0], amt = document.getElementById('rcAmt').value, d = document.getElementById('rcDate').value;
  if (!f) return msg('Pick the receipt photo first.'); if (!(Number(amt) > 0)) return msg('Enter the receipt total.');
  b.disabled = true; msg('Sending…');
  try { const r = await asbcRamp.addReceipt({ ref: REF, q: Q, file: f, amount: amt, date: d || new Date().toISOString().slice(0, 10), email: ME.email });
    msg(r.status === 'pending' ? 'Saved. Waiting for the charge to post in Ramp.' : 'Attached to the Ramp charge' + (r.note ? ' (' + r.note + ')' : '') + '.');
    setTimeout(() => showJob(REF.id), 1200); }
  catch (err) { msg('Could not add: ' + err.message); b.disabled = false; }
});
// v13.1.0 D-Tools scope of work on the job (synced by the scheduled scope task via window.asbcImportScope).
// Only basic formatting is kept; any other tag is unwrapped and every attribute removed before it is shown.
const SCOPE_TAGS = new Set(['H2', 'H3', 'H4', 'P', 'BR', 'UL', 'OL', 'LI', 'B', 'STRONG', 'I', 'EM', 'U', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH', 'DIV', 'SPAN']);
function scopeClean(h) {
  const d = new DOMParser().parseFromString(String(h || ''), 'text/html').body;
  let again = true;
  while (again) { again = false;
    d.querySelectorAll('*').forEach(el => { if (again) return;
      if (!SCOPE_TAGS.has(el.tagName)) { el.replaceWith(...el.childNodes); again = true; }
      else [...el.attributes].forEach(a => el.removeAttribute(a.name)); });
  }
  return d.innerHTML;
}
function scopeCard(q) {
  const pr = (q && q.project) || {};
  if (!pr.scopeOfWork) return '';
  const at = pr.scopeAt ? ' · from D-Tools ' + esc(new Date(pr.scopeAt).toLocaleDateString('en-US')) : '';
  return `<div class="card"><div class="sect" style="margin-top:0">Scope of work</div><div class="qmeta">Copied from D-Tools${at}</div><div style="margin-top:6px;line-height:1.45">${scopeClean(pr.scopeOfWork)}</div></div>`;
}

// v13.8.0 the sales rep confirms all products are staged (in the app, or with the button on the 2-day Teams staging reminder).
// quote.staged {all, by, byName, at, via: app|teams, note}. The job's rep, store leadership, management and admins can mark or undo it.
const canStage = q => ['admin', 'management', 'director', 'assistant'].includes(ME.access) || (!!ME.name && ((q.project || {}).salesManagerName || '') === ME.name);
// v14.10.0 running job notes (notes.js), shared with the Install Calendar job card
function notesCard(q) {
  if (!window.asbcNotes) return '';
  return `<div class="card" id="notesCard"><div class="sect" style="margin-top:0">Job notes</div>${asbcNotes.html(q, ME, { px: 'jnj', btn: 'qbtn', maxH: 400 })}</div>`;
}
document.addEventListener('click', async e => {
  if (typeof Q === 'undefined' || !Q || !REF || !window.asbcNotes) return;
  const redraw = () => { const el = document.getElementById('notesCard'); if (el) el.outerHTML = notesCard(Q); };
  const msg = t => { const m = document.getElementById('jnjMsg'); if (m) m.textContent = t; };
  if (e.target.closest('#jnjAdd')) { const ta = document.getElementById('jnjTxt');
    try { msg('Saving…'); await asbcNotes.add(REF.id, Q, ME, ta.value); redraw(); } catch (x) { msg(x.message === 'Type a note first.' ? x.message : 'Could not save: ' + (x.code || x.message)); } }
  const del = e.target.closest('#notesCard [data-jndel]');
  if (del) { e.preventDefault(); if (!confirm('Remove this note?')) return; try { await asbcNotes.remove(REF.id, Q, del.dataset.jndel); redraw(); } catch (x) { msg('Could not remove: ' + (x.code || x.message)); } }
});
// v14.6.1 site address / client contact, editable by the office, leads, schedulers and the job's rep
function siteCard(q) {
  if (!window.asbcSite || !asbcSite.can(ME, q)) return ''; const s = asbcSite.of(q), has = s.address || s.name || s.phone || s.email;
  const rp = (q.project || {}).salesManagerName || '';
  return `<div class="card" id="siteCard"><div class="sect" style="margin-top:0">Sales rep, site &amp; client contact</div><div class="qmeta"${rp ? '' : ' style="color:var(--tc-bad,#B42318)"'}>${rp ? 'Sales rep: ' + esc(rp) : 'No sales rep'}</div>
    ${has ? `<div class="qmeta">${s.address ? '📍 ' + esc(s.address) : 'No address'}</div><div class="qmeta">${esc([s.name, s.phone, s.email].filter(Boolean).join(' · ') || 'No contact')}</div>` : '<div class="qmeta" style="color:var(--tc-bad,#B42318)">Missing: add the address and client contact.</div>'}
    <div class="qactions no-print"><button class="qbtn" id="siteJob">Edit rep, address &amp; contact</button></div></div>`;
}
document.addEventListener('click', e => { if (!e.target.closest('#siteJob') || typeof Q === 'undefined' || !Q || !REF || !window.asbcSite) return;
  asbcSite.edit(REF.id, Q, ME, () => { const el = document.getElementById('siteCard'); if (el) el.outerHTML = siteCard(Q); }, typeof USERS !== 'undefined' ? USERS : (window.__asbcUsers || {})); });
// v14.4.0 backup PDFs (proposal, drawings) and pictures uploaded by the office or the crew lead (attach.js)
function filesCard(q) {
  if (!window.asbcAttach) return ''; const can = asbcAttach.canUpload(ME, q), body = asbcAttach.html(q); if (!can && !body) return '';
  return `<div class="card" id="filesCard"><div class="sect" style="margin-top:0">Uploaded files</div>${body || '<div class="qmeta">None. Upload here if D-Tools is missing the proposal or pictures.</div>'}
    ${can ? '<div class="qactions no-print"><button class="qbtn" id="atJob">Upload PDF or pictures</button></div><div class="qmeta" id="atJobMsg"></div>' : ''}</div>`;
}
document.addEventListener('click', e => { const b = e.target.closest('#atJob'); if (!b || typeof Q === 'undefined' || !Q || !REF || !window.asbcAttach) return;
  asbcAttach.pick(REF.id, Q, ME, () => { const el = document.getElementById('filesCard'); if (el) el.outerHTML = filesCard(Q); }, t => { const m = document.getElementById('atJobMsg'); if (m) m.textContent = t; }); });
function stagedCard(q) {
  const s = q.staged || {}, pt = q.parts || {}, can = canStage(q);
  const when = s.at ? new Date(s.at).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : '';
  return `<div class="card" id="stagedCard"><div class="sect" style="margin-top:0">Product staging</div>
    ${s.all ? `<div style="color:var(--tc-good,#0E7A4D);font-weight:700">✓ All products staged</div><div class="qmeta">Marked by ${esc(s.byName || nameOf(s.by))} · ${esc(when)}${s.via === 'teams' ? ' (in Teams)' : ''}${s.note ? ' · ' + esc(s.note) : ''}</div>`
      : `<div class="qmeta">${pt.total ? (pt.ready >= pt.total ? 'D-Tools shows all ' + pt.total + ' parts staged.' : (pt.total - pt.ready) + ' of ' + pt.total + ' parts not marked staged in D-Tools.') : 'No parts list from D-Tools.'} The sales rep confirms here when everything is staged for the install.</div>`}
    ${can ? `<div class="qactions no-print">${s.all ? '<button class="qbtn" id="stagedUndo">Undo</button>' : '<button class="qbtn gold" id="stagedAll">Mark all products staged</button>'}</div>` : ''}</div>`;
}
document.addEventListener('click', async e => {
  const b = e.target.closest('#stagedAll, #stagedUndo'); if (!b || typeof Q === 'undefined' || !Q || !REF) return;
  if (b.id === 'stagedAll') { const note = prompt('All products staged for this install? Optional note (e.g. where they are):', ''); if (note === null) return;
    Q.staged = { all: true, by: ME.email, byName: ME.name || ME.email, at: new Date().toISOString(), via: 'app', note: String(note).slice(0, 200) }; }
  else { if (!confirm('Undo "all products staged"?')) return; Q.staged = { all: false, by: ME.email, byName: ME.name || ME.email, at: new Date().toISOString(), via: 'app', note: 'undone' }; }
  b.disabled = true; await save(REF, { staged: Q.staged }); const el = document.getElementById('stagedCard'); if (el) el.outerHTML = stagedCard(Q);
});

function scheduleCard(st) {
  const sc = Q.schedule || {}; const dates = (sc.dates || []).concat(['']);
  return `<details class="card no-print" ${['draft', 'won'].includes(st) ? 'open' : ''}><summary>Schedule &amp; assign</summary>
    <div class="sect">Install date(s)</div><div id="dates">${dates.map(d => `<input type="date" class="dt" value="${esc(d)}" style="margin-bottom:6px">`).join('')}</div>
    <button type="button" class="qbtn" onclick="document.getElementById('dates').insertAdjacentHTML('beforeend','<input type=date class=dt style=margin-bottom:6px>')">+ Add date</button>
    <div class="sect">Time window (shown on the Calendar)</div><div class="row2"><input type="time" id="tStart" value="${esc(sc.start || '')}" aria-label="Start time"><input type="time" id="tEnd" value="${esc(sc.end || '')}" aria-label="End time"></div>
    <div class="sect">Technicians</div>${techs().map(t => `<label class="chk"><input type="checkbox" class="tk" value="${esc(t.email)}" ${(sc.techs || []).includes(t.email) ? 'checked' : ''}> ${esc(t.name)}</label>`).join('') || '<div class="qmeta">No techs on the Approved users list yet.</div>'}
    <div class="sect">Status</div><select id="stSel">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${k === st ? 'selected' : ''}>${v}</option>`).join('')}</select>
    <div class="qactions"><button class="qbtn gold" id="saveSched">Save schedule</button></div><div id="schedMsg" class="qmeta"></div></details>`;
}
// v10.0.0 crew time log: one row per day = hours on site + the techs on site. Labor hours = hours on site × techs.
// Older reports have one row per tech ({date, who, hours}); they count as hours × 1 and are regrouped by day when edited.
const rowLabor = r => (Number(r.hours) || 0) * (Array.isArray(r.techs) ? Math.max(1, r.techs.length) : 1);
const laborHours = log => Math.round((log || []).reduce((a, r) => a + rowLabor(r), 0) * 100) / 100;
const siteHours = log => { const by = {}; (log || []).forEach(r => { const k = r.date || '?'; by[k] = Array.isArray(r.techs) ? (by[k] || 0) + (Number(r.hours) || 0) : Math.max(by[k] || 0, Number(r.hours) || 0); }); return Math.round(Object.values(by).reduce((a, h) => a + h, 0) * 100) / 100; };
const rowTechs = r => Array.isArray(r.techs) ? r.techs : (r.who ? [r.who] : []);
function crewRows(log) {  // old per-tech rows -> one row per day
  if (!(log || []).length || (log || []).every(r => Array.isArray(r.techs))) return log || [];
  const by = {}; log.forEach(r => { const k = r.date || ''; const x = by[k] || (by[k] = { date: k, hours: 0, techs: [] }); x.hours = Math.max(x.hours, Number(r.hours) || 0); rowTechs(r).forEach(t => { if (!x.techs.includes(t)) x.techs.push(t); }); });
  return Object.values(by).sort((a, b) => a.date.localeCompare(b.date));
}
function logRowHtml(r) {
  const on = rowTechs(r), list = techs(), assigned = ((Q && Q.schedule) || {}).techs || [];
  const show = list.filter(t => assigned.includes(t.email) || on.includes(t.email) || t.email === ME.email).concat(list.filter(t => !(assigned.includes(t.email) || on.includes(t.email) || t.email === ME.email)));
  return `<tr><td><input type="date" class="ld" value="${esc(r.date || '')}"></td><td><input type="number" class="lh" min="0" step="0.25" inputmode="decimal" placeholder="hrs" value="${esc(r.hours ?? '')}"></td>
    <td class="lt">${show.map(t => `<label class="tchip"><input type="checkbox" class="lk" value="${esc(t.email)}" ${on.includes(t.email) ? 'checked' : ''}>${esc(String(t.name).split(' ')[0])}</label>`).join('')}</td></tr>`;
}
function logTable(rows) { return `<table id="logT"><tr><th style="width:150px">Date</th><th style="width:90px">Hours on site</th><th>Techs on site</th></tr>${rows.map(logRowHtml).join('')}</table>`; }
function collectLog() {
  return [...document.querySelectorAll('#logT tr')].slice(1).map(tr => { const t = [...tr.querySelectorAll('.lk:checked')].map(x => x.value);
    return { date: tr.querySelector('.ld').value, hours: Number(tr.querySelector('.lh').value) || 0, techs: t.length ? t : (ME.role === 'tech' ? [ME.email] : []) }; }).filter(r => r.date && r.hours);
}
// v10.0.0 products to bring out (D-Tools product lines on the project); techs tick each one installed
const prodList = q => ((q && q.parts && q.parts.items) || []).filter(x => x && x.name);
function productsCard(j) {
  const P = prodList(Q), done = new Set(j.installedItems || []);
  if (!P.length) return `<div class="card"><div class="sect" style="margin-top:0">Products to bring</div><div class="qmeta">No product list from D-Tools for this project yet.</div></div>`;
  return `<div class="card"><div class="sect" style="margin-top:0;display:flex;justify-content:space-between;align-items:center">Products to bring (${P.length})<button type="button" class="qbtn" id="allInst" style="height:26px;padding:0 10px">Mark all installed</button></div>
    <div class="qmeta">Check each product once it's installed.</div>
    ${P.map((x, i) => `<label class="prod"><input type="checkbox" class="pi" value="${esc(x.name)}" ${done.has(x.name) ? 'checked' : ''}><span>${esc(x.name)}${Number(x.qty) > 1 ? ' <b>×' + esc(x.qty) + '</b>' : ''}</span>${x.install ? `<span class="ds">D-Tools: ${esc(x.install)}</span>` : ''}</label>`).join('')}</div>`;
}
function productsReport(j) {
  const P = prodList(Q); if (!P.length) return '';
  if (!Array.isArray(j.installedItems)) return `<div class="card"><div class="sect" style="margin-top:0">Products</div><div class="qmeta">This report was submitted before the product checklist was on the form, so installs weren't ticked.</div></div>`;  // v10.5.0
  const done = new Set(j.installedItems || []), n = P.filter(x => done.has(x.name)).length;
  return `<div class="card"><div class="sect" style="margin-top:0">Products installed (${n} of ${P.length})</div>${P.map(x => `<div class="prod" style="padding:6px 0"><span class="${done.has(x.name) ? 'pl' : 'mi'}">${done.has(x.name) ? '✓' : '✗'}</span><span>${esc(x.name)}${Number(x.qty) > 1 ? ' ×' + esc(x.qty) : ''}</span></div>`).join('')}</div>`;
}
let SETTINGS = {};
function moneyCard(j, show) {  // v10.2.0 time quoted vs time on site (no dollars); bid points for the rep
  const lab = j.laborHours != null ? j.laborHours : laborHours(j.log), site = j.siteHours != null ? j.siteHours : siteHours(j.log);
  const days = new Set((j.log || []).map(r => r.date)).size, qh = quotedHrs(Q), est = qh.est;
  const d = est ? (lab - est) / est : 0, pts = est ? ASBCBoard.accuracyPoints(est, lab) : 0, diff = Math.round((lab - est) * 100) / 100;
  const verdict = !est ? '' : Math.abs(d) <= 0.10 ? ['Bid correctly', 'pl'] : d < 0 ? ['Finished under the quote', 'pl'] : ['Ran over the quote', 'mi'];
  return `<div class="card"><div class="print-only"><b>ASBC Job Report</b> · ${esc(label(Q))} · printed ${new Date().toLocaleDateString('en-US')}</div><div class="sect" style="margin-top:0">Time quoted vs time on site</div>
    <div style="display:flex;gap:22px;flex-wrap:wrap">${est ? `<div><div class="qmeta">Time quoted</div><div style="font-size:22px;font-weight:800">${hrs(est)} hrs</div><div class="qmeta">Install ${hrs(qh.inst)} · Programming ${hrs(qh.prog)} · from the ${esc(qh.src)}</div></div>` : ''}
    <div><div class="qmeta">Actual labor (${hrs(site)} hrs on site × techs)</div><div style="font-size:22px;font-weight:800;color:var(--gold)">${hrs(lab)} hrs</div></div>
    <div><div class="qmeta">Days</div><div style="font-size:22px;font-weight:800">${days}</div></div></div>
    ${est ? `<div style="margin-top:10px;font-size:15px"><b class="${verdict[1]}">${verdict[0]}</b>: ${diff > 0 ? hrs(diff) + ' hrs over' : diff < 0 ? hrs(-diff) + ' hrs under' : 'right on'} (${d > 0 ? '+' : ''}${Math.round(d * 100)}%)${show ? ` · <span class="${pts >= 0 ? 'pl' : 'mi'}">${pts > 0 ? '+' : ''}${pts} pts</span> to ${esc((Q.project || {}).salesManagerName || 'the rep')}` : ''}</div>`
      : `<div class="qmeta" style="margin-top:6px"><b style="color:var(--tc-orange,#A1440B)">No labor quoted</b>: no calculator labor quote and no INSTALL_SERVICE / SRV-PROG / flat-rate labor on the D-Tools proposal, so there is no quoted time to compare.</div>`}</div>`;
}
function logForm() {
  const j = Q.job || {}; const lines = j.lines || [];
  const items = (Q.items || []).map((it, i) => ({ it, i, prev: lines.find(l => l.i === i) || {} }));
  const zones = [...new Set(items.map(x => x.it.zone || 'General'))];
  // v8.32.0: a new report starts with one row per scheduled day per assigned tech (from the Calendar / D-Tools)
  const sc0 = Q.schedule || {}, who0 = (sc0.techs || []).length ? sc0.techs : (ME.role === 'tech' ? [ME.email] : []);
  const pre = (sc0.dates || []).map(d => ({ date: d, hours: '', techs: who0.slice() }));
  let log = (j.log && j.log.length ? crewRows(j.log) : pre.length ? pre : [{ date: new Date().toISOString().slice(0, 10), hours: '', techs: who0.slice() }]);
  // v10.1.0 multi-day jobs: every scheduled day gets a row, and "Log another day" adds the next one (next scheduled day without hours, else today)
  if (j.log && j.log.length) { const have = new Set(log.map(r => r.date)); (sc0.dates || []).filter(d => !have.has(d)).forEach(d => log.push({ date: d, hours: '', techs: who0.slice() })); log.sort((a, b) => String(a.date).localeCompare(String(b.date))); }
  if (ADD_DAY) { const today = new Date().toISOString().slice(0, 10); if (!log.some(r => r.date === today)) log.push({ date: today, hours: '', techs: who0.slice() }); ADD_DAY = false; }
  const tOpts = sel => techs().map(t => `<option value="${esc(t.email)}" ${t.email === sel ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
  const clock = ((j.clocks || {})[ME.email]) || null;
  const extras = (j.extras && j.extras.length) ? j.extras : [{ desc: '', hours: '' }];
  const timer = `<div class="card no-print"><div class="sect" style="margin-top:0">Day timer</div><div id="geoHint"></div>
    ${clock ? `<div class="qmeta">Clocked in at <b>${esc(new Date(clock.start).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }))}</b> (${esc(new Date(clock.start).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }))}).</div>
      <div class="qactions"><button class="qbtn gold" id="clockOut">End day</button><button class="qbtn" id="clockCancel">Cancel timer</button></div>`
    : `<div class="qmeta">Tap Start when you arrive; tap End when you leave. Your hours are added to the time log below.</div><div class="qmeta" style="font-size:12px">📍 Start and End note whether you were at the job site (distance only, nothing else is tracked).</div><div class="qactions"><button class="qbtn gold" id="clockIn">Start day</button></div>`}</div>`;
  const parent = Q.returnFor ? `<div class="card" style="border-color:var(--tc-warnline,#E0B860)"><div class="sect" style="margin-top:0;color:var(--tc-warn,#8A5A00)">Return visit</div><div class="qmeta">For: ${esc(Q.returnFor.label || '')}</div><div style="white-space:pre-wrap;margin-top:6px">${esc(Q.returnFor.openItems || '')}</div></div>` : '';
  const extrasCard = `<div class="card"><div class="sect" style="margin-top:0">Unplanned / extra work</div>
    <div class="qmeta">Anything done that was NOT on the quote (possible change order). Anthony and the sales rep are flagged.</div>
    <table id="exT"><tr><th>What was done</th><th style="width:80px">Hours</th><th style="width:130px">Who</th></tr>${extras.map(x => `<tr><td><input class="exd" value="${esc(x.desc || '')}" placeholder="e.g. Moved outlet behind TV"></td><td><input type="number" class="exh" min="0" step="0.25" value="${esc(x.hours ?? '')}"></td><td>${techPick('exw', '', x.by).replace('max-width:48%', 'max-width:100%;width:100%')}</td></tr>`).join('')}</table>
    <button type="button" class="qbtn" id="addEx" style="margin-top:6px">+ Add extra</button></div>`;
  return stepNav(true) + parent + `<section class="step" data-step="1">` + timer + `
    <div class="card"><div class="sect" style="margin-top:0">Time on site</div><div class="qmeta">One row per day: total hours on site, and check every tech who was there. Labor hours = hours × techs.</div>
    ${logTable(log)}
    <button type="button" class="qbtn" id="addLog" style="margin-top:6px">+ Add another day</button>${(sc0.dates || []).length > 1 ? `<div class="qmeta" style="margin-top:6px">Scheduled days: ${esc((sc0.dates || []).map(fmtDate).join(', '))}. Leave a day blank if nobody went; you can save now and come back to add the next day.</div>` : ''}</div></section>
    <section class="step" data-step="2">${productsCard(j)}${extrasCard}</section>
    <section class="step" data-step="3"><div class="card"><div class="sect" style="margin-top:0">Job recap</div>${jsSelect(((typeof Q !== 'undefined' && Q && Q.job) || {}).jobStatus || '')}
    ${[['work', 'Work completed'], ['issues', 'Problems / what took longer'], ['followups', 'Open items / return visit needed'], ['client', 'Client feedback']].map(([k, t]) => `<div class="qmeta" style="margin-top:8px;display:flex;justify-content:space-between;align-items:center">${t}<button type="button" class="qbtn bl" data-k="${k}" style="height:24px;padding:0 8px">• Bullet</button></div><textarea class="rc" data-k="${k}" rows="3" placeholder="${k === 'work' ? 'Required' : 'Optional'}">${esc((j.recap || {})[k] || '')}</textarea>`).join('')}
    </div></section>
    <section class="step" data-step="4"><div class="card">${photoBox(Q).replace('border-top:1px solid var(--line);margin-top:12px;padding-top:10px', '')}<div class="no-print" style="margin-top:12px"><a class="qbtn" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;text-decoration:none" href="${ipHref(REF && REF.id)}">${ipDevs(Q).length ? 'Network / IP plan (' + ipDevs(Q).length + ')' : '+ Network / IP plan'}</a><div class="qmeta">Opens in a new tab so this report stays open.</div></div>${signoffBox(Q)}<div id="jobMsg" class="qmeta"></div></div></section>${actBar()}`;
}
function collectJob() {
  const log = collectLog(), inst = document.querySelectorAll('.pi').length ? [...document.querySelectorAll('.pi:checked')].map(x => x.value) : ((Q.job || {}).installedItems || []);
  const recap = {}; document.querySelectorAll('.rc').forEach(t => recap[t.dataset.k] = t.value.trim());
  const extras = [...document.querySelectorAll('#exT tr')].slice(1).map(tr => ({ desc: tr.querySelector('.exd').value.trim(), hours: Number(tr.querySelector('.exh').value) || 0, by: (tr.querySelector('.exw') || {}).value || '' })).filter(x => x.desc || x.hours);
  const jsEl = document.getElementById('jobStatus');
  return Object.assign({}, Q.job || {}, { jobStatus: jsEl ? jsEl.value : ((Q.job || {}).jobStatus || ''), lines: [], log, siteHours: siteHours(log), laborHours: laborHours(log), installedItems: inst, recap, extras, signoffSkip: signoffSkip(), photos: photosVal() || (Q.job || {}).photos || null, extrasHours: Math.round(extras.reduce((a, x) => a + x.hours, 0) * 100) / 100, savedAt: new Date().toISOString(), savedBy: ME.email });
}
// v11.10.0 D-Tools updates Anthony makes by hand (weekly list on his dashboard): upload the recap, set the installer task.
function dtoolsMarks(j) {
  const up = (j.dtoolsUploaded || {}).for === j.submittedAt, tk = (Q.dtoolsTasks || {}).for === j.submittedAt;
  const d = x => x ? new Date(x).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
  return (j.jobStatus === 'Complete' ? (up ? `<span class="qmeta" style="align-self:center">✓ Recap uploaded to D-Tools ${esc(d(j.dtoolsUploaded.at))}</span>` : '<button class="qbtn" id="markUploaded">Mark recap uploaded to D-Tools</button>') : '')
    + (tk ? `<span class="qmeta" style="align-self:center">✓ D-Tools task: ${esc(Q.dtoolsTasks.result || 'updated')}</span>` : '<button class="qbtn" id="markTask">Mark D-Tools task updated</button>');
}
function report(admin, canEdit) {
  const j = Q.job || {}, show = admin || ME.access === 'management';
  const daily = () => `    <div class="card"><div class="sect" style="margin-top:0">Time on site by day</div><table><tr><th>Date</th><th class="right">Hours on site</th><th>Techs</th><th class="right">Labor hrs</th></tr>
    ${crewRows(j.log).map(r => `<tr><td>${esc(fmtDate(r.date))}</td><td class="right">${hrs(r.hours)}</td><td>${esc(rowTechs(r).map(nameOf).join(', ') || '—')}</td><td class="right">${hrs(rowLabor(r))}</td></tr>`).join('') || '<tr><td colspan=4>—</td></tr>'}</table>${geoReport(j)}</div>`;
  const recapCard = () => `    <div class="card"><div class="sect" style="margin-top:0">Recap ${jsBadge(j.jobStatus)}</div>${[['work', 'Work completed'], ['issues', 'Problems / what took longer'], ['followups', 'Open items / return visit'], ['client', 'Client feedback']].map(([k, t]) => `<div class="qmeta" style="margin-top:6px">${t}</div><div style="white-space:pre-wrap">${esc((j.recap || {})[k] || '—')}</div>`).join('')}
    <div class="qmeta" style="margin-top:10px">Submitted by ${esc(nameOf(j.submittedBy))}${j.submittedAt ? ' · ' + esc(new Date(j.submittedAt).toLocaleString('en-US')) : ''}${j.reviewedAt && (Q.status === 'closed') ? ' · Approved by ' + esc(nameOf(j.reviewedBy)) + ' ' + esc(new Date(j.reviewedAt).toLocaleDateString('en-US')) : ''}</div></div>`;
  const actions = revisionsCard() + `<div class="qactions no-print"><button class="qbtn" id="pdfJob">Export PDF</button><a class="qbtn" style="display:inline-flex;align-items:center;text-decoration:none" href="${ipHref(REF && REF.id)}">${ipDevs(Q).length ? 'IP plan' : '+ IP / VLAN plan'}</a>${canEdit ? '<button class="qbtn gold" id="addDayJob">+ Log another day</button><button class="qbtn" id="editJob">Edit &amp; resubmit</button>' : ''}${canEdit && (Q.project || {}).dtoolsOpportunityId ? `<a class="qbtn" style="display:inline-flex;align-items:center;text-decoration:none" href="?new=1&opp=${encodeURIComponent(Q.project.dtoolsOpportunityId)}&rep=${encodeURIComponent(Q.project.salesManagerName || '')}">+ Another report for this project</a>` : ''}<button class="qbtn" onclick="window.print()">Print / Save PDF</button>
    ${admin && (j.recap || {}).followups && !j.returnVisitId ? '<button class="qbtn" id="makeReturn" style="border-color:var(--tc-warnline,#E0B860);color:var(--tc-warn,#8A5A00)">Create return visit</button>' : ''}${admin && j.returnVisitId ? '<a class="qbtn" style="display:inline-flex;align-items:center;text-decoration:none" href="?quote=' + encodeURIComponent(j.returnVisitId) + '">Open return visit</a>' : ''}
    ${admin && Q.status === 'closed' && j.submittedAt ? dtoolsMarks(j) : ''}
    ${admin && Q.status === 'submitted' ? '<button class="qbtn gold" id="approveJob">Approve &amp; close</button><button class="qbtn qbtn-del" id="sendBack">Send back</button>' : ''}</div><div id="revMsg" class="qmeta no-print"></div>`;
  const ex = (j.extras || []).filter(x => x.desc || x.hours);
  const extrasCard = ex.length ? `<div class="card" style="border-color:#F3B98F"><div class="sect" style="margin-top:0;color:var(--tc-orange,#A1440B)">Unplanned / extra work: possible change order (${hrs(ex.reduce((a, x) => a + (Number(x.hours) || 0), 0))} hrs)</div>
    <table><tr><th>What was done</th><th class="right">Hours</th><th>Who</th></tr>${ex.map(x => `<tr><td>${esc(x.desc)}</td><td class="right">${hrs(x.hours)}</td><td>${esc(techLabel(x.by))}</td></tr>`).join('')}</table></div>` : '';
  const parentCard = Q.returnFor ? `<div class="card"><div class="qmeta">Return visit for <b>${esc(Q.returnFor.label || '')}</b>. Open items were:</div><div style="white-space:pre-wrap">${esc(Q.returnFor.openItems || '')}</div></div>` : '';
  return parentCard + moneyCard(j, show) + productsReport(j) + extrasCard + daily() + recapCard() + punchCard(admin || canEdit) + photoReport(Q) + ipPlanCard(Q) + signoffReport(Q) + actions;
}

// ---------- v11.18.0 location check for the day timer ----------
// The site's position (schedule.geo) is looked up from the job address by the hourly GitHub sync (scripts/daily_alerts.py).
// Only while the tech has the job open: offers Start day at the site and End day after leaving; Start/End store the DISTANCE
// from the site (never coordinates, never a trail). Anthony, Dec 1 2026: prompts (tech confirms) + show on the report.
const ONSITE_FT = 1000, LEFT_FT = 2000;
function geoPos(ms) {
  return new Promise(res => { if (!navigator.geolocation) return res(null); let done = false;
    const t = setTimeout(() => { done = true; res(null); }, ms || 8000);
    navigator.geolocation.getCurrentPosition(p => { if (done) return; done = true; clearTimeout(t); res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy * 3.281) }); },
      () => { if (done) return; done = true; clearTimeout(t); res(null); }, { enableHighAccuracy: true, maximumAge: 60000, timeout: ms || 8000 }); });
}
function feetTo(a, g) { const R = 20902231, r = x => x * Math.PI / 180, dLa = r(g.lat - a.lat), dLo = r(g.lng - a.lng);
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(g.lat)) * Math.sin(dLo / 2) ** 2; return Math.round(2 * R * Math.asin(Math.sqrt(h))); }
function geoStamp(p, q) { const g = ((q || Q).schedule || {}).geo; if (!p) return { at: new Date().toISOString(), off: true };
  return g && g.lat ? { at: new Date().toISOString(), ft: feetTo(p, g), acc: p.acc } : { at: new Date().toISOString(), noSite: true }; }
function geoText(s) { if (!s || s.off) return 'location off'; if (s.noSite) return 'site not mapped';
  return s.ft <= Math.max(ONSITE_FT, s.acc || 0) ? 'on site' : s.ft < 5280 ? s.ft.toLocaleString() + ' ft away' : (s.ft / 5280).toFixed(1) + ' mi away'; }
function geoReport(j) { const L = (j.geoLog || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date))); if (!L.length) return '';
  return `<div class="qmeta" style="margin-top:8px">📍 ${L.map(x => esc(fmtDate(x.date) + ' · ' + nameOf(x.tech).split(' ')[0] + ': started ' + geoText(x.start) + ', ended ' + geoText(x.end))).join('<br>📍 ')}</div>`; }
async function geoCheck() {
  const el = document.getElementById('geoHint'), sc = Q.schedule || {}, g = sc.geo; if (!el || !g || !g.lat || !(sc.techs || []).includes(ME.email)) return;
  const clock = ((Q.job || {}).clocks || {})[ME.email], today = TODAY();
  if (!clock && !(sc.dates || []).includes(today)) return;
  const key = 'geoNo-' + qid + '-' + today + '-' + (clock ? 'end' : 'start'); try { if (sessionStorage.getItem(key)) return; } catch (e) {}
  const p = await geoPos(8000); if (!p || !document.body.contains(el)) return; const ft = feetTo(p, g);
  const no = '<button class="qbtn" type="button" data-geono>' + (clock ? 'Still working' : 'Not now') + '</button>';
  if (!clock && ft <= Math.max(ONSITE_FT, p.acc)) el.innerHTML = `<div class="geo">📍 You're at <b>${esc(label(Q))}</b>. Start your day?<div class="qactions"><button class="qbtn gold" type="button" data-geogo="clockIn">Start day</button>${no}</div></div>`;
  else if (clock && ft > LEFT_FT && ft > p.acc) el.innerHTML = `<div class="geo">📍 You've left <b>${esc(label(Q))}</b> (${esc(geoText({ ft }))}). End your day?<div class="qactions"><button class="qbtn gold" type="button" data-geogo="clockOut">End day</button>${no}</div></div>`;
  el.onclick = e => { const go = e.target.closest('[data-geogo]'); if (go) { const b = document.getElementById(go.dataset.geogo); if (b) b.click(); return; }
    if (e.target.closest('[data-geono]')) { try { sessionStorage.setItem(key, '1'); } catch (x) {} el.innerHTML = ''; } };
}
// My Jobs: a tech standing at one of today's sites gets a shortcut to it
async function geoListCheck(jobs) {
  const box = document.getElementById('geoList'), mine = (jobs || []).filter(q => ((q.schedule || {}).geo || {}).lat && !(((q.job || {}).clocks || {})[ME.email]));
  if (!box || !mine.length) return; const p = await geoPos(8000); if (!p || !document.body.contains(box)) return;
  const hit = mine.map(q => ({ q, ft: feetTo(p, q.schedule.geo) })).filter(x => x.ft <= Math.max(ONSITE_FT, p.acc)).sort((a, b) => a.ft - b.ft)[0];
  if (hit) box.innerHTML = `<div class="geo">📍 You're at <b>${esc(label(hit.q))}</b>. <a class="qbtn gold" style="display:inline-flex;align-items:center;text-decoration:none" href="?quote=${encodeURIComponent(hit.q._id)}">Open job &amp; start day</a></div>`;
}
// v11.71.0 Field card on a job: the D-Tools parts list (room, order and install status) and the D-Tools project notes.
// Techs mark parts On site / Installed and record serial numbers (typed or scanned); they can add a note to D-Tools.
// Everything saves on the phone first (works offline). v13.0.0: nothing writes to D-Tools any more; install statuses, serial numbers
// and notes are listed on Anthony's "D-Tools to update" card (Home) and he copies them in. The parts list is the last copy the retired
// push saved (quote.dtParts) or, since v13.6.0, the project's own line items from the official D-Tools API (quote.parts v 2: id, room,
// install and order status), so no D-Tools task is needed. Fields: partMarks {itemId: {status, serials[], by, at, sent}},
// notesOut [{id, text, by, at}] (sent ones are listed in notesSent).
const FIELD_ST = ['Delivered to Site', 'Installed'];
const stChip = s => { const c = /install/i.test(s) ? '#1F7A4D' : /deliver|site/i.test(s) ? '#B26B00' : /stag/i.test(s) ? '#1F6FD1' : '#6B7280';
  return s ? `<span style="display:inline-block;padding:1px 7px;border-radius:999px;font-size:11px;font-weight:600;color:#fff;background:${c}">${esc(s)}</span>` : ''; };
document.addEventListener('toggle', e => { if (e.target && e.target.id === 'partsMore') window.__partsOpen = e.target.open; }, true);  // v14.39.0 the parts list stays as the tech left it when the card redraws
function fieldCard(canEdit) {
  const P = (Q.parts || {}).v === 2 ? Q.parts.items : ((Q.dtParts || {}).items || []).length ? Q.dtParts.items : ((Q.parts || {}).items || []).map(x => Object.assign({ id: 'n:' + String(x.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60) }, x)), M = Q.partMarks || {}, sentN = new Set(Q.notesSent || []);
  const by = {}; P.forEach(p => (by[p.loc || 'No room set'] = by[p.loc || 'No room set'] || []).push(p));
  const when = v => { try { return new Date(v).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } };
  const row = p => { const m = M[p.id] || {}, st = m.status || p.install, wait = m.at && !m.sent;
    return `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:6px 0;border-top:1px solid var(--line)">
      <div style="flex:1 1 200px;min-width:0"><b>${esc(p.name)}</b>${p.qty > 1 ? ' ×' + p.qty : ''} ${stChip(st)}${wait ? ' <span class="qmeta">⏳ Anthony updates D-Tools</span>' : ''}
        ${p.order && !/install|deliver/i.test(st || '') ? `<div class="qmeta">${esc(p.order)}${p.eta ? ' · ETA ' + esc(String(p.eta).slice(0, 10)) : ''}</div>` : ''}
        ${(m.serials || []).length ? `<div class="qmeta">S/N: ${m.serials.map(esc).join(', ')}</div>` : ''}</div>
      ${canEdit ? `<div class="no-print" style="display:flex;gap:4px;flex-wrap:wrap">${FIELD_ST.map(s => `<button class="qbtn" data-pmark="${p.id}" data-st="${esc(s)}" style="padding:2px 8px;min-height:30px${st === s ? ';background:#E8F5EE;border-color:#1F7A4D' : ''}">${s === 'Installed' ? 'Installed' : 'On site'}</button>`).join('')}
        <button class="qbtn" data-pserial="${p.id}" style="padding:2px 8px;min-height:30px">+ S/N</button></div>` : ''}</div>`; };
  const notes = ((Q.dtNotes || {}).list || []).slice(0, 15), out = (Q.notesOut || []).filter(n => !sentN.has(n.id));
  return `<div class="card" id="fieldCard"><div class="sect" style="margin-top:0">Parts${P.length ? ' (' + P.reduce((a, p) => a + (Number(p.qty) || 1), 0) + ')' : ''}</div>
    ${P.length ? (window.asbcParts ? asbcParts.head(P) : '') + `<details id="partsMore"${window.__partsOpen ? ' open' : ''} style="margin-top:4px"><summary class="no-print" style="cursor:pointer;font-size:13px;color:var(--tc-accent-tx,#1F6FD1)">Show the parts list</summary>` + Object.keys(by).sort().map(k => `<div style="margin-top:8px;font-weight:700;font-size:13px;color:var(--tc-muted,#4B5563)">${esc(k)}</div>${by[k].map(row).join('')}`).join('') + '</details>'
      : `<div class="qmeta">${Q.dtParts || Q.parts ? 'No products on this D-Tools project.' : 'No parts list for this job yet.'}</div>`}
    ${(Q.parts || {}).v === 2 ? '<div class="qmeta" style="margin-top:6px">From the D-Tools project (no task needed); statuses refresh with the hourly sync.</div>' : Q.dtParts && Q.dtParts.at ? `<div class="qmeta" style="margin-top:6px">From D-Tools ${esc(when(Q.dtParts.at))}</div>` : ''}
    <div class="sect">Project notes</div>
    ${out.map(n => `<div class="qmeta" style="padding:4px 0;border-top:1px solid var(--line)"><b>${esc(nameOf(n.by))}</b> · ${esc(when(n.at))} · ⏳ Anthony adds it to D-Tools<br>${esc(n.text)}</div>`).join('')}
    ${notes.map(n => `<div style="padding:4px 0;border-top:1px solid var(--line);font-size:13px"><span class="qmeta"><b>${esc(n.by || '')}</b> · ${esc(when(n.at))}</span><br>${esc(n.text)}</div>`).join('') || (out.length ? '' : '<div class="qmeta">No notes yet.</div>')}
    ${canEdit ? `<div class="no-print" style="margin-top:8px"><textarea id="dtNoteIn" rows="2" placeholder="Add a note for the office (Anthony copies it to D-Tools)" style="width:100%"></textarea>
      <button class="qbtn gold" id="dtNoteGo" style="margin-top:4px">Add note</button></div>` : ''}</div>`;
}
const fieldRedraw = () => { const el = document.getElementById('fieldCard'); if (el) el.outerHTML = fieldCard(true); };
async function fieldMark(id, patch) {
  const m = Object.assign({}, (Q.partMarks || {})[id] || {}, patch, { by: ME.email, at: new Date().toISOString(), sent: null });
  Q.partMarks = Object.assign({}, Q.partMarks || {}, { [id]: m }); fieldRedraw();
  await save(REF, { partMarks: { [id]: m } });
}
// serial numbers: the phone's barcode reader when the browser has one (Android Chrome), otherwise typed
async function scanSerial() {
  if (!('BarcodeDetector' in window) || !navigator.mediaDevices) return prompt('Serial number (type it, or paste):') || '';
  let stream; const bg = document.createElement('div');
  bg.style.cssText = 'position:fixed;inset:0;background:#000;z-index:80;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px';
  bg.innerHTML = '<video playsinline muted style="width:100%;max-height:70vh;object-fit:cover"></video><div style="color:#fff;font:600 14px system-ui">Point at the serial number barcode</div><div style="display:flex;gap:8px"><button class="qbtn" data-type>Type it instead</button><button class="qbtn" data-x>Cancel</button></div>';
  document.body.appendChild(bg);
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    const v = bg.querySelector('video'); v.srcObject = stream; await v.play();
    const det = new BarcodeDetector({ formats: ['code_128', 'code_39', 'code_93', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'qr_code', 'data_matrix', 'itf'] });
    return await new Promise(res => {
      let stop = false; bg.querySelector('[data-x]').onclick = () => { stop = true; res(''); }; bg.querySelector('[data-type]').onclick = () => { stop = true; res(prompt('Serial number:') || ''); };
      const tick = async () => { if (stop) return; try { const c = await det.detect(v); if (c.length && c[0].rawValue) { stop = true; return res(c[0].rawValue); } } catch (e) {} setTimeout(tick, 250); }; tick();
    });
  } catch (e) { return prompt('Camera not available. Serial number:') || ''; }
  finally { if (stream) stream.getTracks().forEach(t => t.stop()); bg.remove(); }
}
document.addEventListener('click', async e => {
  if (!e.target.closest || !REF || !Q) return;
  const mk = e.target.closest('[data-pmark]'), sn = e.target.closest('[data-pserial]'), ng = e.target.closest('#dtNoteGo');
  if (mk) { const id = mk.dataset.pmark, st = mk.dataset.st, cur = ((Q.partMarks || {})[id] || {}).status; await fieldMark(id, { status: cur === st ? '' : st }); return; }
  if (sn) { const id = sn.dataset.pserial, v = String(await scanSerial() || '').trim().slice(0, 60); if (!v) return;
    const m = (Q.partMarks || {})[id] || {}; await fieldMark(id, { serials: [...new Set((m.serials || []).concat(v))].slice(0, 20), status: m.status || '' }); return; }
  if (ng) { const t = String((document.getElementById('dtNoteIn') || {}).value || '').trim().slice(0, 1500); if (!t) return;
    const n = { id: 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), text: t, by: ME.email, at: new Date().toISOString() };
    Q.notesOut = (Q.notesOut || []).concat(n); fieldRedraw();
    await save(REF, { notesOut: firebase.firestore.FieldValue.arrayUnion(n) }); }
});
function wire() {
  const on = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };
  on('saveSched', async () => {
    const dates = [...document.querySelectorAll('.dt')].map(x => x.value).filter(Boolean).sort();
    const ts = [...document.querySelectorAll('.tk:checked')].map(x => x.value);
    let st = document.getElementById('stSel').value;
    if (['draft', 'won'].includes(st) && dates.length && ts.length) st = 'scheduled';
    const tS = document.getElementById('tStart').value || '', tE = document.getElementById('tEnd').value || '', sc0 = Q.schedule || {};
    const sched = { dates, techs: ts, start: tS, end: tE, updatedAt: new Date().toISOString(), updatedBy: ME.email };
    if (tS !== (sc0.start || '') || tE !== (sc0.end || '')) sched.times = firebase.firestore.FieldValue.delete();  // v8.32.0: a hand-set window replaces the per-day D-Tools windows
    await save(REF, { status: st, jobHidden: false, jobDeleted: false, schedule: sched });
    if (window.asbcMirrorSave) asbcMirrorSave().catch(e => console.warn('calendar copy', e));  // v13.2.0 other crews see it right away
    if (window.asbcCalPut) asbcCalPut(REF.id).catch(e => console.warn('calendar entry', e));  // v14.1.0
    showJob(qid);
  });
  on('addEx', () => { const tr = document.querySelector('#exT tr:last-child').cloneNode(true); tr.querySelectorAll('input').forEach(i => i.value = ''); document.getElementById('exT').appendChild(tr); });
  on('clockIn', async () => {
    const b = document.getElementById('clockIn'); if (b) { b.disabled = true; b.textContent = 'Starting…'; }
    const stamp = geoStamp(await geoPos(6000));  // v11.18.0 distance from the site at Start
    const clocks = Object.assign({}, (Q.job || {}).clocks, { [ME.email]: { start: new Date().toISOString(), geo: stamp } });
    await save(REF, { job: Object.assign({}, collectJob(), { clocks }) }); showJob(qid);
  });
  on('clockCancel', async () => {
    if (!confirm('Cancel the running timer? Nothing will be added to the time log.')) return;
    const clocks = Object.assign({}, (Q.job || {}).clocks); delete clocks[ME.email];
    await save(REF, { job: Object.assign({}, collectJob(), { clocks }) }); showJob(qid);
  });
  on('clockOut', async () => {
    const c = ((Q.job || {}).clocks || {})[ME.email]; if (!c) return;
    const posP = geoPos(6000);  // v11.18.0 distance from the site at End (asked while the confirm is open)
    const h = Math.max(0.25, Math.round((Date.now() - new Date(c.start).getTime()) / 3600000 * 4) / 4);
    if (!confirm('End day: ' + h.toFixed(2) + ' hours on site. Add to the time log?')) return;
    const endStamp = geoStamp(await posP);
    const job = collectJob();
    const day = new Date(c.start); const d = day.getFullYear() + '-' + String(day.getMonth() + 1).padStart(2, '0') + '-' + String(day.getDate()).padStart(2, '0');
    const row = (job.log || []).find(r => r.date === d);
    if (row) { row.hours = Math.max(Number(row.hours) || 0, h); row.techs = [...new Set((row.techs || []).concat([ME.email]))]; }
    else job.log = (job.log || []).concat([{ date: d, hours: h, techs: [ME.email] }]);
    job.siteHours = siteHours(job.log); job.laborHours = laborHours(job.log);
    job.clocks = Object.assign({}, job.clocks); delete job.clocks[ME.email];
    job.geoLog = ((Q.job || {}).geoLog || []).concat([{ date: d, tech: ME.email, start: c.geo || null, end: endStamp }]).slice(-60);
    await save(REF, { job }); showJob(qid);
  });
  on('makeReturn', async () => {
    const j = Q.job || {}; const id = 'job-' + Date.now();
    await db.collection('quotes').doc(id).set({
      id, label: 'Return visit: ' + label(Q), noQuote: true, status: 'scheduled', items: [],
      project: Object.assign({}, Q.project || {}), returnFor: { id: qid, label: label(Q), openItems: (j.recap || {}).followups || '' },
      schedule: { dates: [], techs: ((Q.schedule || {}).techs || []).slice(), updatedAt: new Date().toISOString(), updatedBy: ME.email },
      updatedAt: new Date(), isTemplate: false, counted: 'return-visit'
    });
    await save(REF, { job: Object.assign({}, j, { returnVisitId: id }) });
    location.href = '?quote=' + encodeURIComponent(id);
  });
  on('addLog', () => { const tr = document.querySelector('#logT tr:last-child').cloneNode(true); tr.querySelector('.lh').value = ''; const d = tr.querySelector('.ld'); if (d.value) { const x = new Date(d.value + 'T12:00:00'); x.setDate(x.getDate() + 1); d.value = x.toISOString().slice(0, 10); } document.getElementById('logT').appendChild(tr); });
  on('allInst', () => { document.querySelectorAll('.pi').forEach(c => c.checked = true); autosave(); });
  on('soOpen', async () => { await save(REF, { job: collectJob() }); location.href = './signoff.html?quote=' + encodeURIComponent(qid); });
  on('saveJob', async () => { clearTimeout(SAVE_T); await save(REF, { job: collectJob() }); saveState('Saved ' + new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })); flash('Saved. You can come back and finish later.'); });
  on('stepNext', () => goStep(STEP + 1));
  on('stepBack', () => goStep(STEP - 1));
  on('pdfJob', () => jobPdf(document.getElementById('pdfJob')));  // v10.6.0
  on('linkQuote', () => linkQuotePicker());  // v11.12.0
  on('markUploaded', async () => { const j = Q.job || {}; await save(REF, { job: Object.assign({}, j, { dtoolsUploaded: { for: j.submittedAt, at: new Date().toISOString(), by: ME.email } }) }); showJob(qid); });  // v11.10.0
  on('markTask', async () => { const j = Q.job || {}; await save(REF, { dtoolsTasks: { for: j.submittedAt, at: new Date().toISOString(), result: 'marked by ' + (ME.name || ME.email) } }); showJob(qid); });
  on('editJob', () => { EDIT = true; STEP = 1; showJob(qid); });
  on('addDayJob', () => { EDIT = true; ADD_DAY = true; STEP = 1; showJob(qid); });  // v10.1.0
  on('cancelEdit', async () => {
    clearTimeout(SAVE_T);
    if (!confirm('Discard your edits? The report stays as it was last submitted.')) return;
    await save(REF, { jobDraft: firebase.firestore.FieldValue.delete() }); EDIT = false; STEP = 1; showJob(qid);
  });
  on('submitJob', async () => {
    clearTimeout(SAVE_T);
    const job = collectJob();
    const { must, check } = checkJob(job);
    markMissing(must.concat(check));
    if (must.length) return sheet({ title: 'A few things are missing', sub: 'Tap an item to jump to it.', must, check });
    if (check.length && !(await sheet({ title: 'Before you submit', sub: 'These are optional. Tap one to fix it, or submit anyway.', check, okLabel: EDIT ? 'Resubmit anyway' : 'Submit anyway' }))) return;
    const now = new Date().toISOString();
    job.submittedAt = now; job.submittedBy = ME.email; job.reviewNote = '';
    if (EDIT) {
      const prev = Q._live || {};
      job.revision = (prev.revision || 1) + 1; job.changeSummary = diffJob(prev, job); job.firstSubmittedAt = prev.firstSubmittedAt || prev.submittedAt || now;
      delete job.reviewedAt; delete job.reviewedBy;
    } else { job.revision = job.revision || 1; job.firstSubmittedAt = job.firstSubmittedAt || now; }
    const data = { job, status: 'closed' }, act = actualsFrom(job); if (act) data.actuals = act;
    if (!(Q.punch || []).length) { const pl = punchFrom((job.recap || {}).followups); if (pl.length) data.punch = pl; }  // v9.3.0 punch list from Open items
    if (EDIT) { data.jobDraft = firebase.firestore.FieldValue.delete(); data.jobRevisions = firebase.firestore.FieldValue.arrayUnion(Object.assign({}, Q._live || {}, { revision: (Q._live || {}).revision || 1, clocks: null })); }
    await save(REF, data);
    if (act && job.jobStatus === 'Complete' && !Q.accScored) { try { await ASBCBoard.recordAccuracy(db, (Q.project || {}).salesManagerName, act.totalEstHours, act.totalActualHours); await REF.set({ accScored: { at: new Date().toISOString(), est: act.totalEstHours, act: act.totalActualHours } }, { merge: true }); } catch (err) { console.warn('accuracy tally', err); } }  // v10.2.0 scored once, when the job is marked Complete (all days logged)
    EDIT = false;
    const sentP = notifyRecap(qid);
    STEP = 1; await showJob(qid);
    const nr = await Promise.race([sentP, new Promise(r => setTimeout(() => r({ wait: true }), 8000))]);  // v14.23.1 say what really happened
    flash((job.revision > 1 ? 'Report resubmitted (rev ' + job.revision + '). ' : 'Report submitted. ') + (nr && nr.ok ? 'Anthony and the sales rep were notified.' : nr && nr.wait ? 'The Teams message is on its way.' : 'Saved. The Teams message didn\'t go yet; it will be sent automatically within the hour.'));
  });
  on('approveJob', async () => {
    const j = Q.job || {}; const lines = [];
    (Q.items || []).forEach((it, i) => { const l = (j.lines || []).find(x => x.i === i); if (l && l.actualHours != null && lineEst(it) > 0) lines.push({ id: it.id, name: lineName(it), zone: it.zone || 'General', qty: it.qty, estHours: Math.round(lineEst(it) * 100) / 100, actualHours: l.actualHours, note: l.note || '' }); });
    const actuals = { lines, totalEstHours: Math.round(lines.reduce((a, l) => a + l.estHours, 0) * 100) / 100, totalActualHours: Math.round(lines.reduce((a, l) => a + l.actualHours, 0) * 100) / 100,
      notes: [(j.recap || {}).issues, (j.recap || {}).followups].filter(Boolean).join(' | '), savedAt: new Date().toISOString(), source: 'job report' };
    if (!lines.length) { await REF.set({ status: 'closed', job: Object.assign({}, j, { reviewedAt: new Date().toISOString(), reviewedBy: ME.email }) }, { merge: true }); return showJob(qid); }
    await REF.set({ status: 'closed', actuals, job: Object.assign({}, j, { reviewedAt: new Date().toISOString(), reviewedBy: ME.email }) }, { merge: true });
    if (!Q.actuals) { try { await ASBCBoard.recordAccuracy(db, (Q.project || {}).salesManagerName, actuals.totalEstHours, actuals.totalActualHours); } catch (err) { console.warn('accuracy tally', err); } }  // v8.24.0: a resubmitted job is tallied once
    showJob(qid);
  });
  on('sendBack', async () => {
    const note = prompt('What needs fixing? (the tech will see this)'); if (note === null) return;
    await REF.set({ status: 'scheduled', job: Object.assign({}, Q.job || {}, { reviewNote: note, reviewedBy: ME.email, reviewedAt: new Date().toISOString() }) }, { merge: true });
    showJob(qid);
  });
}
// ---------- job report without a quote (v8.15.0) ----------
let NEW = { opps: [] };
function showNew() {
  NEW.id = 'job-' + Date.now();  // v8.24.1: id picked up front so the photo upload and the report share it
  document.getElementById('pageTitle').textContent = 'Unscheduled visit';
  const reps = Object.values(USERS).filter(u => (u.role || 'rep') === 'rep').map(u => u.name).sort();
  const cat = [...CATALOG.values()].filter(i => i.category !== 'Project Management').sort((a, b) => (a.category + a.name).localeCompare(b.category + b.name));
  const today = new Date().toISOString().slice(0, 10);
  app().innerHTML = `<div class="card"><div style="font-weight:800;font-size:16px">🚨 Unscheduled / emergency visit</div><div class="qmeta" style="font-size:13px;margin-top:4px">Only for a visit that is <b>not on the D-Tools calendar</b> (scheduled jobs are already in your list). Pick the sales rep and the D-Tools project, then enter your time and what you did. Anthony will add it to the calendar.</div>
    <div class="row2" style="margin-top:8px"><select id="nRep"><option value="">Sales rep…</option>${reps.map(r => `<option>${esc(r)}</option>`).join('')}</select>
    <select id="nOpp" disabled><option value="">Opportunity…</option></select></div><div id="nOppMsg" class="qmeta"></div></div>
    <div class="card"><div class="sect" style="margin-top:0">Time on site</div><div class="qmeta">One row per day: total hours on site, and check every tech who was there.</div>
    ${logTable([{ date: today, hours: '', techs: ME.role === 'tech' ? [ME.email] : [] }])}
    <button type="button" class="qbtn" id="addLog" style="margin-top:6px">+ Add day</button></div>
    <div class="card"><div class="sect" style="margin-top:0">Job recap</div>${jsSelect(((typeof Q !== 'undefined' && Q && Q.job) || {}).jobStatus || '')}
    ${[['work', 'Work completed'], ['issues', 'Problems / what took longer'], ['followups', 'Open items / return visit needed'], ['client', 'Client feedback']].map(([k, t]) => `<div class="qmeta" style="margin-top:8px;display:flex;justify-content:space-between;align-items:center">${t}<button type="button" class="qbtn bl" data-k="${k}" style="height:24px;padding:0 8px">• Bullet</button></div><textarea class="rc" data-k="${k}" rows="3"></textarea>`).join('')}
    ${photoBox({ id: NEW.id })}
    ${signoffBox(null)}
    <div class="qactions"><button class="qbtn gold" id="nSubmit">Submit to PM</button></div><div id="nMsg" class="qmeta"></div></div>`;
  document.getElementById('addLog').onclick = () => { const tr = document.querySelector('#logT tr:last-child').cloneNode(true); tr.querySelector('.lh').value = ''; document.getElementById('logT').appendChild(tr); };
  document.getElementById('nRep').onchange = async (e) => {
    const sel = document.getElementById('nOpp'); sel.disabled = true; sel.innerHTML = '<option value="">Loading…</option>';
    const snap = await db.collection('opportunities').where('owner', '==', e.target.value).get();
    NEW.opps = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(o => !o.isArchived && !/lost/i.test(o.stage || '')).sort((a, b) => String(b.modifiedDate || '').localeCompare(String(a.modifiedDate || '')));
    sel.innerHTML = '<option value="">' + (NEW.opps.length ? 'Pick the opportunity…' : 'No opportunities for this rep') + '</option>' + NEW.opps.map(o => `<option value="${esc(o.id)}">${esc(o.name)}${o.clientName ? ' - ' + esc(o.clientName) : ''} (${esc(o.stage || '')})</option>`).join('');
    sel.disabled = false;
  };
  document.getElementById('nOpp').onchange = async (e) => {
    const box = document.getElementById('nOppMsg'); box.innerHTML = ''; NEW.open = null;
    if (!e.target.value) return;
    let ex = []; try { ex = (await db.collection('quotes').where('project.dtoolsOpportunityId', '==', e.target.value).get()).docs.map(d => ({ _id: d.id, ...d.data() })).filter(q => !q.isTemplate); } catch (err) { ex = []; }  // v8.29.0: installers only read their own jobs
    NEW.closed = ex.length && !ex.some(q => ['draft', 'won', 'scheduled', undefined].includes(q.status));
    NEW.open = ex.find(q => ['draft', 'won', 'scheduled', undefined].includes(q.status)) || null;
    if (NEW.open) box.innerHTML = `<span style="color:var(--tc-warn,#8A5A00)">This opportunity already has a labor quote (${esc(label(NEW.open))}).</span> <button class="qbtn gold" onclick="attachToQuote()">Log hours on that quote instead</button>`;
    if (NEW.open) box.innerHTML += '<div class="qmeta" style="margin-top:4px">Or keep going to submit a separate report.</div>';
    else if (NEW.closed) box.innerHTML = '<span class="qmeta">This project already has a job report. You can submit another one (e.g. another day or visit).</span>';
  };
  document.getElementById('nSubmit').onclick = () => submitNew(false); steppers();
  const pre = new URLSearchParams(location.search);
  if (pre.get('new') && pre.get('rep')) (async () => { const r = document.getElementById('nRep'); r.value = pre.get('rep'); if (r.value) { await r.onchange({ target: r }); const o = document.getElementById('nOpp'); o.value = pre.get('opp') || ''; if (o.value) o.onchange({ target: o }); } })();
  document.getElementById('soOpen').onclick = () => submitNew(true);
}
async function attachToQuote() {
  const q = NEW.open; if (!q) return;
  const sc = q.schedule || {};
  const techList = ME.role === 'tech' ? [ME.email] : [];
  await db.collection('quotes').doc(q._id).set({ status: 'scheduled', schedule: { dates: sc.dates || [], techs: [...new Set((sc.techs || []).concat(techList))] } }, { merge: true });
  location.href = '?quote=' + encodeURIComponent(q._id);
}
// v8.22.0: instant Teams message to Anthony and the sales rep when a job report is submitted (relay Worker; never blocks the submit).
const RECAP_URL = 'https://yellow-cloud-830a.a-ward-612.workers.dev/recap';
// v9.11.0 job status -> D-Tools project stage, applied by the D-Tools pull (7:37 / 12:37 / 5:37) in Anthony's D-Tools session
const STAGE_FOR = { 'Complete': 'Completed', 'In Progress': 'In Progress', 'Sales Follow up': 'Delayed', 'PM Follow up': 'Delayed', 'Cancelled': 'Delayed' };
async function queueStage(id) { try { const ref = db.collection('quotes').doc(id), s = await ref.get(), js = ((s.data() || {}).job || {}).jobStatus, want = STAGE_FOR[js];
  if (want) await ref.set({ dtoolsStage: { want, from: js, at: new Date().toISOString(), by: ME.email, done: false, tries: 0, result: '' } }, { merge: true }); } catch (e) { console.warn('stage queue', e); } }
async function notifyRecap(id, test) { if (!test) await queueStage(id); try { const token = await firebase.auth().currentUser.getIdToken(); const r = await fetch(RECAP_URL, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ quote: id, test: !!test }) }); const o = r.ok ? await r.json() : { error: r.status };
    // v14.23.1 a message that didn't go is marked on the job; the hourly sync sends it again (scripts/daily_alerts.py recap_retry)
    if (!test) { try { await db.collection('quotes').doc(id).set({ recapPending: o && o.ok ? firebase.firestore.FieldValue.delete() : { at: new Date().toISOString(), err: String((o && o.error) || 'failed').slice(0, 120) } }, { merge: true }); } catch (e2) {} }
    return o; } catch (e) { console.warn('recap notify', e); if (!test) { try { await db.collection('quotes').doc(id).set({ recapPending: { at: new Date().toISOString(), err: String(e).slice(0, 120) } }, { merge: true }); } catch (e2) {} } return { error: String(e) }; } }
async function submitNew(toSign) {  // toSign: save as an open job and go to the customer sign-off page
  const msg = t => document.getElementById('nMsg').textContent = t;
  const rep = document.getElementById('nRep').value, oppId = document.getElementById('nOpp').value;
  const opp = NEW.opps.find(o => o.id === oppId);
  const log = collectLog();
  const recap = {}; document.querySelectorAll('.rc').forEach(t => recap[t.dataset.k] = t.value.trim());
  const jobStatus = (document.getElementById('jobStatus') || {}).value || '';
  const skip = signoffSkip();
  const must = [];  // v8.24.0: one slide-up list of everything missing
  if (!rep) must.push(['Pick the sales rep', '#nRep']); else if (!oppId) must.push(['Pick the D-Tools opportunity', '#nOpp']);
  if (!log.length) must.push(['Enter time on site (date and hours)', '#logT']);
  if (!recap.work) must.push(['Fill in "Work completed"', '.rc[data-k="work"]']);
  if (!jobStatus && !toSign) must.push(['Pick a job status', '#jobStatus']);
  if (!toSign) { const soP = signoffProblem(null, jobStatus, skip); if (soP) must.push([soP.replace(/\.$/, ''), '#soCard']); }
  if (must.length) { markMissing(must); return sheet({ title: 'A few things are missing', sub: 'Tap an item to jump to it.', must }); }
  const items = [], lines = [];
  const job = { jobStatus, lines, log, siteHours: siteHours(log), laborHours: laborHours(log), totalHours: laborHours(log), recap, signoffSkip: skip, savedAt: new Date().toISOString(), savedBy: ME.email, submittedAt: new Date().toISOString(), submittedBy: ME.email, reviewNote: '', revision: 1, photos: photosVal() || null };
  if (toSign) { delete job.submittedAt; delete job.submittedBy; }
  const dates = [...new Set(log.map(r => r.date))].sort();
  const techList = [...new Set(log.flatMap(rowTechs).filter(Boolean).concat(ME.role === 'tech' ? [ME.email] : []))];
  const id = NEW.id || ('job-' + Date.now());
  await db.collection('quotes').doc(id).set({
    id, label: opp.name, noQuote: true, unscheduled: true, status: toSign ? 'scheduled' : 'closed', items,
    project: { customerName: opp.name, salesManagerName: rep, dtoolsOpportunityId: oppId, dtoolsOppNumber: opp.number || '', dtoolsClientName: opp.clientName || '' },
    schedule: { dates, techs: techList, updatedAt: new Date().toISOString(), updatedBy: ME.email },
    job, updatedAt: new Date(), isTemplate: false, counted: 'no-quote'
  });
  if (!toSign) await notifyRecap(id);
  location.href = (toSign ? './signoff.html' : '') + '?quote=' + encodeURIComponent(id);
}

// ---------- bullet points in recap boxes (v8.15.3) ----------
// "• Bullet" starts a bullet on the current line; Enter on a bullet line starts the next bullet;
// Enter on an empty bullet ends the list.
const BUL = '\u2022 ';
document.addEventListener('click', e => {
  const b = e.target.closest('.bl'); if (!b) return;
  const ta = document.querySelector(`.rc[data-k="${b.dataset.k}"]`); if (!ta) return;
  const v = ta.value, pos = ta.selectionStart ?? v.length;
  const lineStart = v.lastIndexOf('\n', pos - 1) + 1;
  if (v.slice(lineStart, lineStart + BUL.length) === BUL) { ta.focus(); return; }
  const lineEmpty = v.slice(lineStart, pos).trim() === '' && (v.indexOf('\n', pos) === -1 ? v.slice(pos) : v.slice(pos, v.indexOf('\n', pos))).trim() === '';
  const insertAt = lineEmpty ? lineStart : lineStart;
  ta.value = v.slice(0, insertAt) + BUL + v.slice(insertAt);
  ta.focus(); const c = pos + BUL.length; ta.setSelectionRange(c, c);
});
document.addEventListener('keydown', e => {
  const ta = e.target; if (!ta.classList || !ta.classList.contains('rc') || e.key !== 'Enter' || e.shiftKey) return;
  const v = ta.value, pos = ta.selectionStart, lineStart = v.lastIndexOf('\n', pos - 1) + 1, line = v.slice(lineStart, pos);
  if (!line.startsWith(BUL)) return;
  e.preventDefault();
  if (line.trim() === BUL.trim()) { ta.value = v.slice(0, lineStart) + v.slice(pos); ta.setSelectionRange(lineStart, lineStart); return; }
  ta.value = v.slice(0, pos) + '\n' + BUL + v.slice(pos); const c = pos + 1 + BUL.length; ta.setSelectionRange(c, c);
});

// ---------- install as an app (v8.15.2) ----------
// Same installable app as the calculator; when a tech opens it, sign-in sends them straight to Jobs.
(function () {
  const btn = document.getElementById('installBtn');
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (standalone) return;
  let deferred = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; btn.style.display = ''; });
  window.addEventListener('appinstalled', () => { btn.style.display = 'none'; });
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  btn.style.display = ''; // always offered in the browser; hidden once running as the installed app
  btn.addEventListener('click', async () => {
    if (deferred) { deferred.prompt(); await deferred.userChoice; deferred = null; btn.style.display = 'none'; return; }
    alert(ios ? 'To install: tap the Share button (square with an arrow) at the bottom of Safari, then "Add to Home Screen".'
              : 'To install: open the browser menu (⋮) and choose "Install app" or "Add to Home screen".');
  });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
})();

firebase.auth().onAuthStateChanged(async (u) => {
  window.ASBCDiag && ASBCDiag.stage('signed in');  // v11.13.0
  if (!u || !u.emailVerified) { window.ASBCDiag && ASBCDiag.ready('signed out'); app().innerHTML = '<div class="empty">Sign in (and confirm your email) on the <a href="./" style="text-decoration:underline">calculator</a> first, then reopen Jobs.</div>'; return; }
 try { if (!(await u.getIdTokenResult()).claims.email_verified) { await u.reload(); await u.getIdToken(true); } } catch (e) {}  // v8.28.1: refresh a sign-in token issued before the email was confirmed
  window.ASBCDiag && ASBCDiag.stage('loading users and catalog');
  const [us, cs] = await Promise.all([quick(() => db.collection('config').doc('users').get(), () => restDoc('config/users'), 'users').catch(() => null), quick(() => db.collection('config').doc('catalog').get(), () => restDoc('config/catalog'), 'catalog').catch(() => null)]);
  USERS = (us && us.exists && us.data().users) || {};
  if (cs && cs.exists) (cs.data().items || []).forEach(i => CATALOG.set(i.id, i));
  const email = (u.email || '').toLowerCase();
  const p = USERS[email] || (email === 'a.ward@asbc.us' ? { name: 'Anthony Ward', role: 'admin' } : null);
  if (!p) { app().innerHTML = '<div class="empty">' + esc(email) + ' is not approved yet. Ask Anthony.</div>'; return; }
  ME = { email, name: p.name, role: p.role || 'rep', allQuotes: !!p.allQuotes, access: ASBCRoles.accessOf(p, email), canSchedule: !!p.canSchedule };  // v14.7.0 canSchedule
  window.ASBCDiag && ASBCDiag.stage('users and catalog loaded');
  if (!ASBCRoles.can(ME.access, 'recaps')) {  // v8.29.0 roles. v11.33.0 sales reps and directors open a job link (Teams alert, Outlook) as the job card on the Install Calendar
    const jq = new URLSearchParams(location.search).get('quote');
    window.ASBCDiag && ASBCDiag.ready('redirected');
    if (jq && ASBCRoles.can(ME.access, 'calendar')) { location.replace('./calendar.html?job=' + encodeURIComponent(jq)); return; }
    return ASBCRoles.deny('recaps', app());
  }
  if (['admin', 'management'].includes(ME.access)) { try { const st = await quick(() => db.collection('config').doc('settings').get(), () => restDoc('config/settings'), 'settings'); SETTINGS = (st.exists && st.data()) || {}; } catch (e) {} }  // v10.0.0 rates for revenue/loss
    window.ASBCDiag && ASBCDiag.stage(qid ? 'opening job' : 'loading job list');
    try { if (qid) await showJob(qid); else if (new URLSearchParams(location.search).get('new') && ME.role !== 'rep') showNew(); else await showList(); window.ASBCDiag && ASBCDiag.ready(qid ? 'job' : 'list'); }
    catch (e) { app().innerHTML = '<div class="empty">Could not load: ' + esc(e.message) + '</div>'; window.ASBCDiag && ASBCDiag.fail('Could not load: ' + e.message); }  // v10.8.0 error log
  if (ME.access === 'admin' && window.asbcPhotoRetry) setTimeout(() => asbcPhotoRetry().then(r => { if (r.jobs) console.log('photo SharePoint retry', r); }).catch(e => console.warn('photo retry', e)), 8000);  // v14.12.0
});
