// v14.0.0 "Won jobs to schedule" on each person's Home dashboard: D-Tools opportunities in a WON stage (from the opportunities
// collection, official API sync) that have no visit on the Install Calendar yet. A sales rep sees their own; store directors and
// assistants see their store's reps; Anthony, management and the leads see all. "Schedule" opens Schedule job on the Install Calendar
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
    const [os, qs] = await Promise.all([db.collection('opportunities').where('stageGroup', '==', 'In Progress').get(), db.collection('quotes').get()]);
    const sched = new Set(), names = new Set();
    qs.docs.forEach(d => { const q = d.data(), p = q.project || {}; if (q.isTemplate || q.jobDeleted || !((q.schedule || {}).dates || []).length) return;
      if (p.dtoolsOpportunityId) sched.add(p.dtoolsOpportunityId); names.add(fold(p.dtoolsProjectName || q.label)); });
    const users = me.users || {}, storeOf = n => (Object.values(users).find(u => u && sameRep(u.name, n)) || {}).store || '';
    return os.docs.map(d => ({ id: d.id, ...d.data() }))
      .filter(o => /^won/i.test(o.stage || '') && !sched.has(o.id) && !names.has(fold(o.name)))
      .filter(o => ['admin', 'management', 'lead'].includes(me.access) || (['director', 'assistant'].includes(me.access) ? (me.store && storeOf(o.owner) === me.store) || sameRep(o.owner, me.name) : sameRep(o.owner, me.name)))
      .sort((a, b) => String(a.modifiedDate || '').localeCompare(String(b.modifiedDate || '')));
  }
  async function render(el, me) {
    if (!el) return;
    let L = []; try { L = await list(me); } catch (e) { el.innerHTML = ''; return; }
    const mine = !['admin', 'management', 'lead', 'director', 'assistant'].includes(me.access);
    const approver = ['admin', 'lead'].includes(me.access);
    el.innerHTML = `<div class="attn"${L.length ? '' : ' style="border-color:var(--line)"'}><h2>Won jobs to schedule${L.length ? ' (' + L.length + ')' : ''}</h2>
      <div style="color:var(--muted);font-size:12px;margin-bottom:4px">${mine ? 'Your' : 'D-Tools'} opportunities marked WON that aren't on the Install Calendar yet. ${approver ? 'Schedule puts the visit on the calendar right away.' : 'Schedule sends the dates and crew you want to Anthony, Ivan or Eugene to approve; it shows as pending on the calendar until then.'}</div>
      ${L.map(o => `<div style="display:flex;gap:8px;align-items:center;justify-content:space-between;padding:8px 0;border-top:1px solid var(--line)">
        <div style="min-width:0"><div style="font-weight:700;font-size:14px">${esc(o.name)}</div><div style="color:var(--muted);font-size:12px">${esc([o.number, o.clientName, mine ? '' : o.owner, money(o.price || o.total), o.modifiedDate ? 'won/updated ' + new Date(o.modifiedDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''].filter(Boolean).join(' · '))}</div></div>
        <a class="btn" href="./calendar.html?schedule=${encodeURIComponent(o.id)}" style="flex:none;border:1px solid var(--gold);color:var(--gold);border-radius:9px;padding:6px 12px;font-size:13px;font-weight:700;text-decoration:none">Schedule</a></div>`).join('')
        || '<div style="color:var(--muted);font-size:14px">Nothing waiting: every won job is on the calendar.</div>'}</div>`;
  }
  window.asbcWonJobs = { list, render };
})();
