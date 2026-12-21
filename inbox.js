// v11.36.0 Anthony's private "Needs action" inbox on the Home dashboard: action items and requests from his texts, calls,
// emails, Teams and meetings (written by his Claude scheduled tasks through the built-in browser, where he is signed in).
// Firestore inbox/{id}; the rules let only the owner account read or write it. Done items are hidden and kept 30 days so the
// same item is never added twice. Replaces Microsoft To Do (Dec 6, 2026).
(function () {
  const SRC = { text: ['Text', '#0E7A4D'], call: ['Call', '#7C3AED'], email: ['Email', '#1F6FD1'], teams: ['Teams', '#4B53BC'],
    meeting: ['Meeting', '#B45309'], dtools: ['D-Tools', '#0F766E'], app: ['App', '#6B7280'] };
  const KIND = { request: 'Request', review: 'Review', blocker: 'Blocker', deadline: 'Deadline', action: '' };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const col = () => firebase.firestore().collection('inbox');
  const me = () => String(((firebase.auth().currentUser) || {}).email || '').toLowerCase();
  const isOwner = () => !!window.ASBCRoles && me() === ASBCRoles.OWNER;
  const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  const safeId = s => String(s || '').replace(/[^\w.-]/g, '_').slice(0, 120);

  // For the scheduled tasks: await asbcInboxAdd([{id, title, source, kind, from, project, detail, url, due, at}])
  async function add(items) {
    if (!isOwner()) throw new Error('owner only (sign in as Anthony)');
    let added = 0, skipped = 0;
    for (const it of (Array.isArray(items) ? items : []).slice(0, 100)) {
      const id = safeId(it && it.id);
      if (!id || !it.title) { skipped++; continue; }
      const ref = col().doc(id);
      if ((await ref.get()).exists) { skipped++; continue; }  // already there (open or done): never re-add
      await ref.set({ title: String(it.title).slice(0, 200), detail: String(it.detail || '').slice(0, 600), project: String(it.project || '').slice(0, 80),
        source: SRC[it.source] ? it.source : 'app', kind: KIND[it.kind] !== undefined ? it.kind : 'action', from: String(it.from || '').slice(0, 80),
        url: /^https?:\/\//.test(it.url || '') ? String(it.url).slice(0, 600) : '', due: /^\d{4}-\d{2}-\d{2}$/.test(it.due || '') ? it.due : '',
        at: it.at || new Date().toISOString(), done: false, addedAt: new Date().toISOString() });
      added++;
    }
    if (document.getElementById('inbox')) render(document.getElementById('inbox'));
    return { added, skipped };
  }
  async function openIds() { if (!isOwner()) throw new Error('owner only'); return (await col().where('done', '==', false).get()).docs.map(d => d.id); }

  let showAll = false;
  async function render(box) {
    if (!box || !isOwner()) return;
    let list = [];
    try { list = (await col().where('done', '==', false).get()).docs.map(d => ({ id: d.id, ...d.data() })); }
    catch (e) { box.innerHTML = '<div class="attn" style="border-color:var(--line)"><h2>Needs action</h2><div style="color:var(--muted);font-size:13px">Could not load: ' + esc(e.code || e.message) + '</div></div>'; return; }
    const t = today(), hot = i => (i.due && i.due <= t) || ['request', 'review', 'blocker'].includes(i.kind);
    list.sort((a, b) => (hot(b) - hot(a)) || String(a.due || '9999').localeCompare(String(b.due || '9999')) || String(b.at).localeCompare(String(a.at)));
    const counts = {}; list.forEach(i => counts[i.source] = (counts[i.source] || 0) + 1);
    const shown = showAll ? list : list.slice(0, 12);
    const when = i => { try { return new Date(i.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); } catch (e) { return ''; } };
    const dueTxt = i => !i.due ? '' : i.due < t ? `<b style="color:var(--tc-bad,#B42318)">overdue ${esc(new Date(i.due + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))}</b>` : i.due === t ? '<b style="color:var(--tc-bad,#B42318)">due today</b>' : 'due ' + esc(new Date(i.due + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }));
    box.innerHTML = `<div class="attn" style="border-color:${list.length ? '#F59E0B' : 'var(--line)'}"><h2>Needs action${list.length ? ' (' + list.length + ')' : ''} <span style="font-weight:500;text-transform:none;letter-spacing:0;color:var(--muted);font-size:12px">· only you see this</span></h2>
      ${list.length ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px">${Object.entries(counts).map(([s, n]) => `<span style="font-size:11px;font-weight:700;color:#FFFFFF;background:${SRC[s][1]};border-radius:999px;padding:2px 8px">${esc(SRC[s][0])} ${n}</span>`).join('')}</div>` : ''}
      ${shown.map(i => `<div class="ibx" style="display:flex;gap:10px;align-items:flex-start;padding:8px 0;border-top:1px solid var(--line)${['request', 'review'].includes(i.kind) ? ';background:var(--tc-warnbg,#FFF7E6);margin:0 -8px;padding:8px' : ''}">
        <div style="flex:1;min-width:0"><div style="font-size:14px;font-weight:600;color:var(--tc-tx,#1F2937)">${KIND[i.kind] ? `<span style="font-size:10px;font-weight:800;text-transform:uppercase;color:#FFFFFF;background:${i.kind === 'blocker' ? '#B42318' : '#EA580C'};border-radius:5px;padding:1px 6px;margin-right:6px">${esc(KIND[i.kind])}</span>` : ''}${i.url ? `<a href="${esc(i.url)}" target="_blank" rel="noopener" style="color:inherit">${esc(i.title)}</a>` : esc(i.title)}</div>
        <div style="font-size:12px;color:var(--muted);margin-top:2px"><span style="color:${SRC[i.source][1]};font-weight:700">${esc(SRC[i.source][0])}</span>${i.from ? ' · ' + esc(i.from) : ''}${i.project ? ' · ' + esc(i.project) : ''} · ${esc(when(i))}${i.due ? ' · ' + dueTxt(i) : ''}</div>
        ${i.detail ? `<div style="font-size:12px;color:var(--tc-muted,#4B5563);margin-top:2px;white-space:pre-wrap">${esc(i.detail)}</div>` : ''}</div>
        <button data-ibdone="${esc(i.id)}" style="flex:none;min-height:34px;padding:0 12px;border-radius:9px;border:1px solid #9BD3B4;background:var(--tc-goodbg,#E3F5EC);color:#14532D;font-weight:700;cursor:pointer">Done</button></div>`).join('') || '<div style="color:var(--muted);font-size:14px">Nothing waiting on you. New items from your texts, calls, emails and Teams show up here.</div>'}
      ${list.length > 12 ? `<button data-iball style="margin-top:8px;background:none;border:0;color:var(--tc-accent-tx,#1F6FD1);font-weight:600;cursor:pointer;padding:0">${showAll ? 'Show fewer' : 'Show all ' + list.length}</button>` : ''}</div>`;
    box.onclick = async e => {
      if (e.target.closest('[data-iball]')) { showAll = !showAll; return render(box); }
      const b = e.target.closest('[data-ibdone]'); if (!b) return;
      b.disabled = true; b.textContent = '✓';
      try { await col().doc(b.dataset.ibdone).update({ done: true, doneAt: new Date().toISOString() }); const row = b.closest('.ibx'); if (row) row.remove(); render(box); }
      catch (x) { b.disabled = false; b.textContent = 'Done'; alert('Could not update: ' + (x.code || x.message)); }
    };
    if (Math.random() < 0.1) {  // now and then: drop done items older than 30 days
      const cut = new Date(Date.now() - 30 * 864e5).toISOString();
      col().where('done', '==', true).get().then(s => s.docs.forEach(d => { if (String(d.data().doneAt || '') < cut) d.ref.delete().catch(() => {}); })).catch(() => {});
    }
  }
  window.asbcInbox = { add, render, openIds };
  window.asbcInboxAdd = add;
})();
