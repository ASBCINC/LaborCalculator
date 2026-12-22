// v14.10.0 Job notes: a running log on each job, added from the Install Calendar job card or the job page, newest first.
// quote.jobNotes [{id, at, by, byName, text}] (arrayUnion, so two people adding at once don't clash). Anyone who can open the job
// can add (office, reps, leads, the job's crew); a note can be removed by whoever wrote it, or an admin. Live updates carry them.
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const when = iso => { try { return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } };
  const list = q => ((q && q.jobNotes) || []).filter(n => n && n.text).slice().sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const canDel = (me, n) => !!me && (me.access === 'admin' || me.email === n.by);
  function html(q, me, opts) {
    opts = opts || {}; const L = list(q), px = opts.px || 'jn';
    const items = L.map(n => `<div style="border-top:1px solid var(--tc-line,#E3E7EE);padding:6px 0"><div style="font-size:12px;color:var(--tc-muted,#4B5563)">${esc((n.byName || n.by || '').split(' ')[0])} · ${esc(when(n.at))}${canDel(me, n) ? ` · <a href="#" data-jndel="${esc(n.id)}" style="color:var(--tc-muted,#4B5563)">remove</a>` : ''}</div><div style="white-space:pre-wrap;font-size:14px">${esc(n.text)}</div></div>`).join('');
    return `<div data-jnbox="${px}"><textarea id="${px}Txt" rows="2" maxlength="1000" placeholder="Add a note: access codes, parking, client requests, what's left to do…" style="width:100%;box-sizing:border-box;font:inherit;padding:8px;border:1px solid var(--tc-line,#E3E7EE);border-radius:8px"></textarea>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin:4px 0"><span id="${px}Msg" style="font-size:12px;color:var(--tc-muted,#4B5563)">${L.length ? L.length + ' note' + (L.length > 1 ? 's' : '') : 'No notes yet'}</span><button type="button" class="${opts.btn || 'btn'}" id="${px}Add" style="height:32px">Add note</button></div>
      <div style="max-height:${opts.maxH || 260}px;overflow:auto">${items}</div></div>`;
  }
  async function add(qid, q, me, text) {
    text = String(text || '').trim().slice(0, 1000); if (!text) throw new Error('Type a note first.');
    const n = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), at: new Date().toISOString(), by: me.email, byName: me.name || me.email, text };
    await firebase.firestore().collection('quotes').doc(qid).update({ jobNotes: firebase.firestore.FieldValue.arrayUnion(n) });
    q.jobNotes = (q.jobNotes || []).concat(n); return n;
  }
  async function remove(qid, q, id) {
    const n = (q.jobNotes || []).find(x => x.id === id); if (!n) return;
    await firebase.firestore().collection('quotes').doc(qid).update({ jobNotes: firebase.firestore.FieldValue.arrayRemove(n) });
    q.jobNotes = (q.jobNotes || []).filter(x => x.id !== id);
  }
  // wire(container, qid, q, me, redraw): Add / remove buttons inside html()
  function wire(root, qid, q, me, redraw, px) {
    px = px || 'jn'; const box = root.querySelector(`[data-jnbox="${px}"]`); if (!box) return;
    const msg = t => { const m = box.querySelector('#' + px + 'Msg'); if (m) m.textContent = t; };
    box.querySelector('#' + px + 'Add').onclick = async () => { const ta = box.querySelector('#' + px + 'Txt');
      try { msg('Saving…'); await add(qid, q, me, ta.value); ta.value = ''; redraw(); } catch (e) { msg(e.message === 'Type a note first.' ? e.message : 'Could not save: ' + (e.code || e.message)); } };
    box.querySelectorAll('[data-jndel]').forEach(a => a.onclick = async e => { e.preventDefault(); if (!confirm('Remove this note?')) return;
      try { await remove(qid, q, a.dataset.jndel); redraw(); } catch (x) { msg('Could not remove: ' + (x.code || x.message)); } });
  }
  window.asbcNotes = { html, wire, list, add, remove };
})();
