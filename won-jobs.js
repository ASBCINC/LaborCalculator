// v14.0.0 "Won jobs to schedule" on each person's Home dashboard: D-Tools opportunities in a WON stage (from the opportunities
// collection, official API sync) that have no visit on the Install Calendar yet. v14.1.0: only the opportunity's owner (sales rep) and
// (until v14.4.1) the project's PM see it (Anthony: the projects he is PM on, from pipeline/data). "Schedule" opens Schedule job on the Install Calendar
// already filled in (calendar.html?schedule=<opportunity id>): it goes straight on the calendar for Anthony and the leads, and is sent
// for approval for everyone else. window.asbcWonJobs.render(el, me = {access, name, store, users})
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const sameRep = (a, b) => { a = fold(a); b = fold(b); if (!a || !b) return false; if (a === b) return true;
    const x = a.split(' '), y = b.split(' '); return x[x.length - 1] === y[y.length - 1] && x[0][0] === y[0][0]; };  // "Josh Silva" = "Joshua Silva"
  const money = n => n ? '$' + Math.round(Number(n)).toLocaleString('en-US') : '';
  async function list(me) {
    const db = firebase.firestore();
    const [os, qs] = await Promise.all([window.asbcCol ? asbcCol('opportunities', 'updatedAt', 'ts', o => o.stageGroup === 'In Progress') : db.collection('opportunities').where('stageGroup', '==', 'In Progress').get(), window.asbcAllQuotes ? asbcAllQuotes() : db.collection('quotes').get()]);
    const sched = new Set(), names = new Set();
    qs.docs.forEach(d => { const q = d.data(), p = q.project || {}; if (q.isTemplate || q.jobDeleted || !((q.schedule || {}).dates || []).length) return;
      if (p.dtoolsOpportunityId) sched.add(p.dtoolsOpportunityId); names.add(fold(p.dtoolsProjectName || q.label)); });
    let pm = new Set(); if (false) try {  // v14.4.1 PM no longer sees it: scheduling won jobs is up to the sales rep
      const pd = await db.collection('pipeline').doc('data').get(); pm = new Set(Object.keys(JSON.parse((pd.data() || {}).json || '{}').projects || {})); } catch (e) {}
    return os.docs.map(d => ({ id: d.id, ...d.data() }))
      .filter(o => /^won/i.test(o.stage || '') && !sched.has(o.id) && !names.has(fold(o.name)))
      .filter(o => sameRep(o.owner, me.name) || pm.has(o.id))
      .sort((a, b) => String(a.modifiedDate || '').localeCompare(String(b.modifiedDate || '')));
  }
  // v14.19.0 handoff checklist: what the crew needs before a won job is scheduled. Four items are checked from the data (proposal,
  // client contact, site address, products staged); four are ticked by the rep (handoff/{opportunity id}.items).
  const MANUAL = [['ordered', 'Products ordered'], ['drawings', 'Drawings / scope agreed with the client'], ['survey', 'Site checked (power, network, mounting)'], ['briefed', 'Client knows what to expect on install day']];
  async function checks(o, quotes, db) {
    const qs = quotes.filter(q => (q.project || {}).dtoolsOpportunityId === o.id || fold((q.project || {}).dtoolsProjectName || q.label) === fold(o.name));
    const has = f => qs.some(f), key = fold(o.clientName).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    let info = null, dt = null; try { const ci = await db.collection('clientInfo').doc(key).get(); info = ci.exists ? ci.data() : null; } catch (e) {}
    try { const c = await db.collection('clients').where('key', '==', fold(o.clientName).replace(/[^a-z0-9]+/g, ' ').trim()).limit(1).get(); dt = c.empty ? null : c.docs[0].data(); } catch (e) {}
    let h = {}; try { const d = await db.collection('handoff').doc(o.id).get(); h = (d.exists && d.data().items) || {}; } catch (e) {}
    const auto = [['proposal', 'Proposal PDF on the job', has(q => (q.project || {}).proposalPdf || (q.attachments || []).some(a => a.proposal))],
      ['contact', 'Client phone / email on file', has(q => { const c = Object.assign({}, (q.project || {}).clientContact || {}, (q.schedule || {}).contact || {}); return c.phone || c.email; }) || !!(info && (info.phone || info.email)) || !!(dt && (dt.phone || dt.email))],
      ['address', 'Site address on file', has(q => (q.schedule || {}).address || (q.project || {}).siteAddress) || !!(info && info.address) || !!(dt && dt.address)],
      ['staged', 'All products staged', has(q => (q.staged || {}).all)]];
    return { auto, manual: MANUAL.map(([k, t]) => [k, t, !!h[k], h[k]]), done: auto.filter(x => x[2]).length + MANUAL.filter(([k]) => h[k]).length, total: auto.length + MANUAL.length };
  }
  async function render(el, me) {
    if (!el) return;
    let L = []; try { L = await list(me); } catch (e) { el.innerHTML = ''; return; }
    const db = firebase.firestore(); let quotes = []; try { quotes = (await (window.asbcAllQuotes ? asbcAllQuotes() : db.collection('quotes').get())).docs.map(d => d.data()).filter(q => !q.isTemplate && !q.jobDeleted); } catch (e) {}
    const CK = {}; await Promise.all(L.map(async o => { CK[o.id] = await checks(o, quotes, db).catch(() => null); }));
    const mine = true;
    const approver = ['admin', 'lead'].includes(me.access);
    el.innerHTML = `<div class="attn"${L.length ? '' : ' style="border-color:var(--line)"'}><h2>Won jobs to schedule${L.length ? ' (' + L.length + ')' : ''}</h2>
      <div style="color:var(--muted);font-size:12px;margin-bottom:4px">Your opportunities and projects marked WON that aren't on the Install Calendar yet. ${approver ? 'Schedule puts the visit on the calendar right away.' : 'Schedule sends the dates and crew you want to Anthony, Ivan or Eugene to approve; it shows as pending on the calendar until then.'}</div>
      ${L.map(o => `<div style="display:flex;gap:8px;align-items:center;justify-content:space-between;padding:8px 0;border-top:1px solid var(--line)">
        <div style="min-width:0"><div style="font-weight:700;font-size:14px">${esc(o.name)}</div><div style="color:var(--muted);font-size:12px">${esc([o.number, o.clientName, sameRep(o.owner, me.name) ? '' : 'rep ' + o.owner, money(o.price || o.total), o.modifiedDate ? 'won/updated ' + new Date(o.modifiedDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''].filter(Boolean).join(' · '))}</div></div>
        <div style="display:flex;gap:6px;align-items:center;flex:none">${CK[o.id] ? `<button type="button" data-ho="${esc(o.id)}" style="font:inherit;font-size:12px;font-weight:700;border-radius:999px;padding:3px 9px;cursor:pointer;border:1px solid var(--line);background:${CK[o.id].done === CK[o.id].total ? 'var(--tc-goodbg,#E7F7EE);color:var(--tc-good,#0E7A4D)' : 'var(--tc-warnbg,#FEF3C7);color:var(--tc-warn,#92400E)'}">Handoff ${CK[o.id].done}/${CK[o.id].total}</button>` : ''}
        <a class="btn" data-sch="${esc(o.id)}" href="./calendar.html?schedule=${encodeURIComponent(o.id)}" style="flex:none;border:1px solid var(--gold);color:var(--gold);border-radius:9px;padding:6px 12px;font-size:13px;font-weight:700;text-decoration:none">Schedule</a></div></div>
        ${CK[o.id] ? `<div data-hobox="${esc(o.id)}" style="display:none;padding:4px 0 8px 4px;font-size:13px">${CK[o.id].auto.map(([k, t, ok]) => `<div>${ok ? '✅' : '⬜'} ${esc(t)} <span style="color:var(--muted);font-size:11px">(automatic)</span></div>`).join('')}
          ${CK[o.id].manual.map(([k, t, ok, v]) => `<label style="display:flex;gap:6px;align-items:center;cursor:pointer"><input type="checkbox" data-hk="${esc(o.id)}|${k}" ${ok ? 'checked' : ''} style="width:auto;height:auto"> ${esc(t)}${ok && v && v.byName ? ` <span style="color:var(--muted);font-size:11px">· ${esc(String(v.byName).split(' ')[0])}</span>` : ''}</label>`).join('')}</div>` : ''}`).join('')
        || '<div style="color:var(--muted);font-size:14px">Nothing waiting: every won job is on the calendar.</div>'}</div>`;
  }
  // v14.19.0 handoff: open/close the checklist, tick items, and ask before scheduling an incomplete handoff
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-ho]'); if (b) { const box = document.querySelector(`[data-hobox="${CSS.escape(b.dataset.ho)}"]`); if (box) box.style.display = box.style.display === 'none' ? '' : 'none'; return; }
    const a = e.target.closest('[data-sch]'); if (a) { const pill = document.querySelector(`[data-ho="${CSS.escape(a.dataset.sch)}"]`), m = pill && /(\d+)\/(\d+)/.exec(pill.textContent);
      if (m && m[1] !== m[2] && !confirm('The handoff checklist is ' + m[1] + ' of ' + m[2] + '. Schedule anyway?')) e.preventDefault(); }
  });
  document.addEventListener('change', async e => {
    const c = e.target.closest('[data-hk]'); if (!c) return; const [id, k] = c.dataset.hk.split('|'), u = firebase.auth().currentUser, ref = firebase.firestore().collection('handoff').doc(id);
    try { await ref.set({ items: { [k]: c.checked ? { at: new Date().toISOString(), by: (u.email || '').toLowerCase(), byName: u.displayName || u.email } : firebase.firestore.FieldValue.delete() } }, { merge: true });
      const pill = document.querySelector(`[data-ho="${CSS.escape(id)}"]`), m = pill && /(\d+)\/(\d+)/.exec(pill.textContent);
      if (m) { const n = +m[1] + (c.checked ? 1 : -1); pill.textContent = 'Handoff ' + n + '/' + m[2]; pill.style.background = n === +m[2] ? 'var(--tc-goodbg,#E7F7EE)' : 'var(--tc-warnbg,#FEF3C7)'; pill.style.color = n === +m[2] ? 'var(--tc-good,#0E7A4D)' : 'var(--tc-warn,#92400E)'; } }
    catch (x) { c.checked = !c.checked; alert('Could not save: ' + (x.code || x.message)); }
  });
  window.asbcWonJobs = { list, render };
})();
