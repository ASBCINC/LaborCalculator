// v11.65.0 "Send job to D-Tools" (option 2: the ASBC sync bookmark writes it, in Anthony's signed-in D-Tools tab).
// Queue: Firestore dtoolsTasks {status: requested -> approved -> done | failed | declined, number, pname, opp, name, group,
// people[], dates[], start, end, desc, files, parts, by, byName, at, approvedBy, result}. Admins' own entries start approved;
// store leadership / management requests wait for Anthony's Approve. The bookmark creates the task in the project's task
// group, assigns the users, links all project files and the approved parts not already on a task, and puts it on the
// D-Tools calendar (event category Project Task). D-Tools calls: docs/dtools-write-api.md.
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const db = () => firebase.firestore(), COL = () => db().collection('dtoolsTasks');
  const PRESETS = [
    { label: 'Install day', name: 'Install', group: 'Install', start: '09:00', end: '17:00' },
    { label: 'Pre-wire / rough-in', name: 'Rough-In', group: 'Rough-In', start: '09:00', end: '17:00' },
    { label: 'Trim / finish', name: 'Trim', group: 'Trim', start: '09:00', end: '17:00' },
    { label: 'Programming', name: 'Programming', group: 'Programming', start: '09:00', end: '13:00' },
    { label: 'Service call', name: 'Service Call', group: 'Service', start: '09:00', end: '12:00' }];
  const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const day = s => s ? new Date(s + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : '';
  const span = ds => ds.length > 1 ? day(ds[0]) + ' – ' + day(ds[ds.length - 1]) + ' (' + ds.length + ' days)' : day(ds[0]);
  const t12 = v => { if (!v) return ''; const [h, m] = v.split(':').map(Number); return ((h % 12) || 12) + ':' + String(m).padStart(2, '0') + (h < 12 ? ' AM' : ' PM'); };
  const canSend = me => !!me && ['admin', 'management', 'director', 'assistant', 'lead'].includes(me.access);  // v11.67.0 leads too

  // ---- queue handed to the bookmark (max 5 per run) and the results coming back ----
  async function queue() {
    const s = await COL().where('status', '==', 'approved').get();
    return s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.at).localeCompare(String(b.at))).slice(0, 5)
      .map(x => ({ id: x.id, kind: x.kind || 'job', number: x.number || '', pname: x.pname || '', name: x.name, group: x.group || '', people: x.people || [], dates: x.dates || [], start: x.start || '09:00', end: x.end || '17:00', desc: x.desc || '', files: !!x.files, parts: !!x.parts }));
  }
  async function done(TR, T) {
    const ok = new Set((T || []).map(x => x.id)), out = [];
    for (const r of (TR || []).filter(r => r && ok.has(r.id))) {
      const result = { mode: r.mode || '', note: r.note || '', ok: !!r.ok, step: r.step || '', err: r.err || '', taskId: r.taskId || null, project: r.project || null, group: r.group || '', users: r.users || 0, notFound: r.notFound || [], files: r.files || 0, parts: r.parts || 0, partsSkipped: r.partsSkipped || 0, at: new Date().toISOString() };
      try { await COL().doc(r.id).set({ status: r.ok ? 'done' : 'failed', result }, { merge: true }); } catch (e) {}
      const t = (T || []).find(x => x.id === r.id) || {};
      out.push(`${t.kind === 'followup' ? 'Follow-up' : (t.name || 'Task')} · ${t.pname || t.number}: ` + (r.ok && r.mode ? (r.mode === 'event' ? 'follow-up event added to the D-Tools calendar' : 'follow-up task + event added (' + (r.note || '') + ')') : r.ok ? `created${r.users ? ', ' + r.users + ' user(s)' : ''}${r.files ? ', ' + r.files + ' file(s)' : ''}${r.parts ? ', ' + r.parts + ' part(s)' : ''}${(r.notFound || []).length ? ' (not found in D-Tools: ' + r.notFound.join(', ') + ')' : ''}` : `FAILED at ${r.step}: ${r.err}${r.taskId ? ' (task ' + r.taskId + ' was created; check it in D-Tools)' : ''}`));
    }
    return out;
  }

  // ---- the dialog: form + queue ----
  async function form(ME, USERS, SEL) {
    document.querySelectorAll('.icbg').forEach(x => x.remove());
    const bg = document.createElement('div'); bg.className = 'icbg';
    const today = ymd(new Date()), def = SEL && SEL >= today ? SEL : today, admin = ME.access === 'admin', direct = admin || ME.access === 'lead';  // leads' jobs skip approval
    const techs = Object.entries(USERS || {}).filter(([e, u]) => u && u.role === 'tech' && u.name).map(([e, u]) => u.name).sort();
    bg.innerHTML = `<form class="ic rqf" role="dialog" aria-label="Send job to D-Tools" style="max-height:92vh;overflow:auto"><div class="ich"><div class="ict">Send job to D-Tools</div><button type="button" class="btn" data-x aria-label="Close">✕</button></div>
      <label>What are you scheduling?</label><div style="display:flex;gap:6px;flex-wrap:wrap"><label style="display:flex;align-items:center;gap:6px;font-weight:600;border:1px solid var(--tc-line,#E3E7EE);border-radius:8px;padding:6px 10px"><input type="radio" name="dtKind" value="job" checked style="width:auto;height:auto">Job on a project</label><label style="display:flex;align-items:center;gap:6px;font-weight:600;border:1px solid var(--tc-line,#E3E7EE);border-radius:8px;padding:6px 10px"><input type="radio" name="dtKind" value="followup" style="width:auto;height:auto">Follow-up on a completed project</label></div>
      <label for="dtProj" id="dtProjLbl">Project (won, in delivery)</label><input id="dtProj" list="dtProjL" placeholder="Loading projects…" autocomplete="off" required><datalist id="dtProjL"></datalist>
      <div id="dtJobOnly">
      <label for="dtPre">Template</label><select id="dtPre">${PRESETS.map((p, i) => `<option value="${i}">${esc(p.label)}</option>`).join('')}<option value="">Custom</option></select>
      <div class="rqrow"><div><label for="dtName">Task name</label><input id="dtName" required></div><div><label for="dtGroup">Task group in D-Tools</label><input id="dtGroup" placeholder="first group if blank"></div></div>
      </div>
      <label>Installers</label><div id="dtPeople" style="display:flex;gap:6px;flex-wrap:wrap">${techs.map(n => `<label style="display:flex;align-items:center;gap:4px;font-weight:500;border:1px solid var(--tc-line,#E3E7EE);border-radius:8px;padding:4px 8px"><input type="checkbox" value="${esc(n)}" style="width:auto;height:auto">${esc(n)}</label>`).join('')}</div>
      <input id="dtOther" placeholder="Other D-Tools users (comma separated, optional)" style="margin-top:6px">
      <div class="rqrow"><div><label for="dtD1">First day</label><input type="date" id="dtD1" required min="${today}" value="${def}"></div><div><label for="dtD2">Last day</label><input type="date" id="dtD2" min="${today}" value="${def}"></div></div>
      <label style="display:flex;align-items:center;gap:8px;font-weight:600"><input type="checkbox" id="dtWk" checked style="width:auto;height:auto"> Weekdays only</label>
      <div class="rqrow"><div><label for="dtS">Start</label><input type="time" id="dtS" required></div><div><label for="dtE">End</label><input type="time" id="dtE" required></div></div>
      <div id="dtJobOnly2"><label style="display:flex;align-items:center;gap:8px;font-weight:600"><input type="checkbox" id="dtFiles" checked style="width:auto;height:auto"> Attach all project files to the task</label>
      <label style="display:flex;align-items:center;gap:8px;font-weight:600"><input type="checkbox" id="dtParts" checked style="width:auto;height:auto"> Add the project's approved parts (ones not already on a task)</label></div>
      <label for="dtDesc" id="dtDescLbl">Notes for the calendar event</label><textarea id="dtDesc" rows="3" maxlength="1000"></textarea>
      <div id="dtErr" style="color:var(--tc-bad,#B42318);font-size:13px;min-height:16px"></div>
      <div style="display:flex;gap:8px;justify-content:flex-end"><button type="submit" class="btn" id="dtGo" style="border-color:var(--tc-accent,#1F6FD1);color:var(--tc-accent-tx,#1F6FD1)">${direct ? 'Add to the D-Tools queue' : 'Send for approval'}</button></div>
      <div style="color:var(--tc-muted,#4B5563);font-size:12px;margin-top:6px">${direct ? 'Queued jobs go into D-Tools automatically within about an hour (or right away when you click <b>ASBC sync</b> on D-Tools).' : 'Anthony approves it, then it goes into D-Tools automatically within about an hour.'}</div>
      <div id="dtQ" style="margin-top:14px;border-top:1px solid var(--tc-line,#E3E7EE);padding-top:10px"></div></form>`;
    bg.addEventListener('click', e => { if (e.target === bg || e.target.closest('[data-x]')) bg.remove(); });
    document.body.appendChild(bg);
    const $ = id => bg.querySelector('#' + id);
    const pre = () => { const p = PRESETS[$('dtPre').value]; if (!p) return; $('dtName').value = p.name; $('dtGroup').value = p.group; $('dtS').value = p.start; $('dtE').value = p.end; };
    $('dtPre').onchange = pre; pre();
    $('dtD1').onchange = e => { if (!$('dtD2').value || $('dtD2').value < e.target.value) $('dtD2').value = e.target.value; };
    let PROJ = [];
    try { PROJ = (await db().collection('opportunities').where('stageGroup', '==', 'In Progress').get()).docs.map(d => ({ opp: d.id, ...d.data() })).filter(p => !/lost|on hold/i.test(p.stage || '')).sort((a, b) => String(a.name).localeCompare(String(b.name))); } catch (e) {}
    $('dtProjL').innerHTML = PROJ.map(p => `<option value="${esc(p.number + ' — ' + p.name)}">${esc((p.clientName || '') + ' · ' + (p.stage || ''))}</option>`).join('');
    $('dtProj').placeholder = PROJ.length ? 'Type a project number, name or client' : 'Could not load projects';
    // v11.68.0 follow-ups on completed projects: any project (completed ones are archived in D-Tools, so free text is allowed and
    // the push finds it by number or name, archived included). Suggestions: recent D-Tools calendar projects + finished job reports.
    let DONE = null;
    const loadDone = async () => { if (DONE) return DONE; const m = {};
      try { ((await db().collection('config').doc('dtoolsEvents').get()).data() || {}).events.forEach(e => { if (e.number && e.kind !== 'event') m[e.number] = { number: e.number, name: e.name, client: e.client || '' }; }); } catch (e) {}
      try { const q = ME.access === 'lead' ? db().collection('quotes').where('schedule.techs', 'array-contains', ME.email) : db().collection('quotes').where('status', 'in', ['submitted', 'closed']);
        (await q.get()).docs.forEach(d => { const x = d.data(), pr = x.project || {}, n = pr.dtoolsOppNumber; if (n && !m[n]) m[n] = { number: n, name: pr.dtoolsProjectName || x.label || pr.customerName || '', client: pr.dtoolsClientName || '' }; }); } catch (e) {}
      return (DONE = Object.values(m).sort((a, b) => String(a.name).localeCompare(String(b.name)))); };
    const kind = () => (bg.querySelector('input[name="dtKind"]:checked') || {}).value || 'job';
    const setKind = async () => { const fu = kind() === 'followup';
      $('dtJobOnly').style.display = fu ? 'none' : ''; $('dtJobOnly2').style.display = fu ? 'none' : '';
      $('dtProjLbl').textContent = fu ? 'Project (completed or any; type the number or name if it is not listed)' : 'Project (won, in delivery)';
      $('dtDescLbl').textContent = fu ? 'What is the follow-up for? (shows on the D-Tools event)' : 'Notes for the calendar event';
      $('dtGo').textContent = fu ? (direct ? 'Add follow-up to D-Tools' : 'Send follow-up for approval') : (direct ? 'Add to the D-Tools queue' : 'Send for approval');
      const L = fu ? (await loadDone()).concat(PROJ.map(p => ({ number: p.number, name: p.name, client: p.clientName || '' }))) : PROJ.map(p => ({ number: p.number, name: p.name, client: p.clientName || '' }));
      $('dtProjL').innerHTML = L.map(p => `<option value="${esc(p.number + ' — ' + p.name)}">${esc(p.client || '')}</option>`).join('');
      if (fu) { $('dtS').value = $('dtS').value || '10:00'; $('dtE').value = $('dtE').value || '11:00'; } };
    bg.querySelectorAll('input[name="dtKind"]').forEach(r => r.onchange = setKind);
    bg.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault(); const err = $('dtErr'), v = id => $(id).value.trim();
      const fu = kind() === 'followup', typed = v('dtProj');
      let p = PROJ.find(x => (x.number + ' — ' + x.name) === typed) || PROJ.find(x => x.number === typed);
      if (!p && fu) { const L = await loadDone(), q = L.find(x => (x.number + ' — ' + x.name) === typed) || L.find(x => x.number === typed);
        p = q ? { number: q.number, name: q.name, clientName: q.client, opp: '' } : (typed.length >= 3 ? { number: /^[A-Z]{1,4}-?P?-?\d/i.test(typed) && !/\s/.test(typed) ? typed : '', name: typed, clientName: '', opp: '' } : null); }
      if (!p) { err.textContent = fu ? 'Type the project number or name (at least 3 characters).' : 'Pick the project from the list.'; return; }
      if (fu && !v('dtDesc')) { err.textContent = 'Say what the follow-up is for.'; return; }
      const a = v('dtD1'), z = v('dtD2') || a, wk = $('dtWk').checked, dates = [];
      if (z < a) { err.textContent = 'The last day must be on or after the first day.'; return; }
      for (let x = a; x <= z && dates.length < 31; x = ymd(new Date(new Date(x + 'T12:00:00').getTime() + 864e5))) { const w = new Date(x + 'T12:00:00').getDay(); if (!wk || (w > 0 && w < 6) || x === a) dates.push(x); }
      if ((!fu && !v('dtName')) || !v('dtS') || !v('dtE')) { err.textContent = fu ? 'Fill in start and end.' : 'Fill in task name, start and end.'; return; }
      if (v('dtE') <= v('dtS')) { err.textContent = 'The end time must be after the start.'; return; }
      const people = [...bg.querySelectorAll('#dtPeople input:checked')].map(x => x.value).concat(v('dtOther').split(',').map(s => s.trim()).filter(Boolean)).slice(0, 8);
      { const hit = window.asbcDayConflicts ? asbcDayConflicts(people, dates) : [];  // v11.73.0 off / blocked days on the Install Calendar
        if (hit.length) { err.textContent = [...new Set(hit)].slice(0, 4).join(' · ') + '. Pick other people or days.'; return; } }
      { const base = window.asbcBaseOff ? asbcBaseOff(dates, people) : [];  // v11.74.0 weekends and major holidays are off for everyone by default
        if (base.length && !confirm('All installers are off on ' + base.join(', ') + '. Schedule anyway?')) return; }
      const d = { kind: fu ? 'followup' : 'job', status: direct ? 'approved' : 'requested', number: p.number || '', pname: p.name || '', opp: p.opp || '', client: p.clientName || '', name: fu ? 'Follow-up' : v('dtName').slice(0, 120), group: fu ? '' : v('dtGroup').slice(0, 80), people, dates, start: v('dtS'), end: v('dtE'), desc: v('dtDesc').slice(0, 1000), files: !fu && $('dtFiles').checked, parts: !fu && $('dtParts').checked, by: ME.email, byName: ME.name || ME.email, at: new Date().toISOString() };
      if (direct) { d.approvedBy = ME.email; d.approvedAt = d.at; }
      $('dtGo').disabled = true; err.textContent = '';
      try { await COL().add(d); bg.querySelector('form').reset(); pre(); $('dtD1').value = def; $('dtD2').value = def; $('dtGo').disabled = false; err.style.color = '#0E7A4D'; err.textContent = direct ? 'Queued. It goes into D-Tools within about an hour (or click ASBC sync on D-Tools now).' : 'Sent to Anthony for approval.'; listQ(); badge(ME); if (window.asbcPendReload) asbcPendReload(); }
      catch (x) { $('dtGo').disabled = false; err.style.color = '#B42318'; err.textContent = 'Could not save: ' + (x.message || x); }
    });
    async function listQ() {
      const box = $('dtQ'); if (!box) return;
      let L = []; try { L = (await COL().get()).docs.map(d => ({ id: d.id, ...d.data() })); } catch (e) { box.innerHTML = ''; return; }
      const open = L.filter(x => ['requested', 'approved', 'sending', 'failed'].includes(x.status)).sort((a, b) => String(a.at).localeCompare(String(b.at)));
      const recent = L.filter(x => ['done', 'declined'].includes(x.status)).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 5);
      const badgeOf = s => ({ requested: '<span style="color:var(--tc-warn,#92400E)">NEEDS APPROVAL</span>', approved: '<span style="color:var(--tc-accent-tx,#1F6FD1)">QUEUED</span>', sending: '<span style="color:var(--tc-accent-tx,#1F6FD1)">SENDING…</span>', failed: '<span style="color:var(--tc-bad,#B42318)">FAILED</span>', done: '<span style="color:var(--tc-good,#0E7A4D)">IN D-TOOLS</span>', declined: '<span style="color:var(--tc-muted2,#6B7280)">DECLINED</span>' }[s] || s);
      const row = x => `<div style="border:1px solid var(--tc-line,#E3E7EE);border-radius:10px;padding:8px 10px;margin-bottom:6px;font-size:13px">
        <div style="display:flex;justify-content:space-between;gap:8px"><b>${esc(x.kind === 'followup' ? 'Follow-up' : x.name)} · ${esc(x.pname || x.number)}</b><span style="font-size:11px;font-weight:700">${badgeOf(x.status)}</span></div>
        <div style="color:var(--tc-muted,#4B5563)">${esc(span(x.dates || []))} · ${esc(t12(x.start))}–${esc(t12(x.end))}${(x.people || []).length ? ' · ' + esc(x.people.join(', ')) : ''} · by ${esc(x.byName || x.by)}</div>
        ${x.result && x.result.err ? `<div style="color:var(--tc-bad,#B42318)">Failed at ${esc(x.result.step)}: ${esc(x.result.err)}</div>` : ''}${x.result && x.result.ok && (x.result.notFound || []).length ? `<div style="color:var(--tc-warn,#92400E)">Not found in D-Tools: ${esc(x.result.notFound.join(', '))}</div>` : ''}
        ${admin ? `<div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap">${x.status === 'requested' ? `<button type="button" class="btn" style="height:28px" data-dq="${esc(x.id)}" data-st="approved">Approve</button><button type="button" class="btn" style="height:28px" data-dq="${esc(x.id)}" data-st="declined">Decline</button>` : ''}${x.status === 'failed' ? `<button type="button" class="btn" style="height:28px" data-dq="${esc(x.id)}" data-st="approved">Retry</button>` : ''}${['requested', 'approved', 'failed', 'declined'].includes(x.status) ? `<button type="button" class="btn" style="height:28px" data-dq="${esc(x.id)}" data-st="del">Remove</button>` : ''}</div>` : ''}</div>`;
      box.innerHTML = `<div style="font-weight:700;margin-bottom:6px">D-Tools queue (${open.length})</div>${open.map(row).join('') || '<div style="color:var(--tc-muted,#4B5563);font-size:13px">Nothing waiting.</div>'}${recent.length ? `<details style="margin-top:6px"><summary style="cursor:pointer;font-size:13px">Recent (${recent.length})</summary>${recent.map(row).join('')}</details>` : ''}`;
    }
    bg.addEventListener('click', async e => { const b = e.target.closest('[data-dq]'); if (!b) return; b.disabled = true;
      try { if (b.dataset.st === 'del') { if (!confirm('Remove this from the D-Tools queue? Nothing in D-Tools is changed.')) { b.disabled = false; return; } await COL().doc(b.dataset.dq).delete(); }
        else await COL().doc(b.dataset.dq).set(Object.assign({ status: b.dataset.st }, b.dataset.st === 'approved' ? { approvedBy: ME.email, approvedAt: new Date().toISOString(), result: null } : {}), { merge: true });
        listQ(); badge(ME); if (window.asbcPendReload) asbcPendReload(); } catch (x) { b.disabled = false; alert('Could not update: ' + (x.message || x)); } });
    listQ();
  }
  async function badge(ME) {
    const b = document.getElementById('dtBtn'); if (!b || !ME || ME.access !== 'admin') return;
    try { const s = await COL().where('status', 'in', ['requested', 'approved', 'failed']).get(); const n = s.size; b.textContent = 'Send job to D-Tools' + (n ? ` (${n})` : ''); } catch (e) {}
  }
  window.asbcDtTasks = { queue, done, form, badge, canSend };
})();
