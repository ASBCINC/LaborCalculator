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
      ${addr ? `<div class="tline">📍 ${mapLink(addr)}</div>` : ''}${((q.project || {}).clientContact || {}).phone ? `<div class="tline">📞 ${esc(q.project.clientContact.name || 'Client')} · <a href="tel:${esc(String(q.project.clientContact.phone).replace(/[^\d+]/g, ''))}">${esc(q.project.clientContact.phone)}</a></div>` : ''}${cw.length ? `<div class="tline">👷 With ${esc(cw.join(', '))}</div>` : ''}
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
    if (sc.dtoolsMissing && !q.missingAck) items.push(`<div class="row"><div><b>${nm}</b><div class="qmeta">Removed from the D-Tools calendar (${esc(ds.map(fmtDate).join(', '))}). ${q.job ? 'Hours were already logged, so the job was kept.' : 'Hidden from the techs.'}</div></div><div style="display:flex;gap:6px">${open(q)}<button class="qbtn" onclick="ackMissing('${q._id}')">OK</button></div></div>`);
    if ((q.unscheduled || q.counted === 'no-quote') && !sc.fromDtools && !q.fromEvent && !q.unschedAck && ['submitted', 'closed', 'scheduled'].includes(q.status)) items.push(`<div class="row"><div><b>${nm}</b><div class="qmeta">Unscheduled visit by ${esc(nameOf((q.job || {}).submittedBy || (sc.techs || [])[0] || ''))}${ds.length ? ' on ' + esc(fmtDate(ds[0])) : ''}: add it to the D-Tools calendar so the records match.</div></div><div style="display:flex;gap:6px">${open(q)}<button class="qbtn" onclick="ackUnsched('${q._id}')">It’s on D-Tools</button></div></div>`);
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
