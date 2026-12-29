// v13.0.0 "D-Tools to update": Anthony's checklist on his Home dashboard (owner only). ASBC Tools is the scheduling truth and nothing
// signs in to D-Tools, so every change made here that D-Tools should also show is listed, grouped by project, until he ticks Done:
//   - installs added, moved, re-crewed or removed on the Install Calendar   (done = schedule.dtAck, the schedule as he last copied it;
//     jobs from the old D-Tools import start from schedule.dtoolsImport, which D-Tools already has)
//   - installer task status from job reports                                (done = quote.dtoolsTasks.for = job.submittedAt)
//   - recap PDF to attach for Complete job reports                         (done = job.dtoolsUploaded.for = job.submittedAt)
//   - project stage changes queued by job reports                          (done = dtoolsStage.done)
//   - techs' notes, part install statuses and serial numbers               (done = notesSent / partMarks.<id>.sent, .serialSent)
//   - off / blocked days (PTO / Other Work time off) and removed ones      (done = techDays.dtDone; a removed one is deleted)
//   - v13.5.0 "Verify job is good to go" for every upcoming scheduled job, with a readiness checklist
//     (done = schedule.readyAck, the schedule he verified; a changed date, time or crew asks again)
// Reads only until he taps Done. window.asbcDtUpdate.render(el), window.asbcDtUpdate.list() -> [{key, project, url, items[]}]
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const db = () => firebase.firestore(), FV = () => firebase.firestore.FieldValue, FP = (...a) => new firebase.firestore.FieldPath(...a);
  const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  const dayL = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const t12 = v => { if (!v) return ''; const [h, m] = String(v).split(':').map(Number); return ((h % 12) || 12) + ':' + String(m || 0).padStart(2, '0') + (h < 12 ? ' AM' : ' PM'); };
  const sorted = a => [...new Set((a || []).filter(Boolean))].sort();
  const sig = sc => JSON.stringify({ d: sorted(sc.dates), t: sorted(sc.techs), w: sorted(sc.dates).map(d => { const w = (sc.times || {})[d] || {}; return (w.start || sc.start || '') + '-' + (w.end || sc.end || ''); }) });
  const unsig = s => { try { return JSON.parse(s); } catch (e) { return null; } };
  const range = ds => { ds = sorted(ds); if (!ds.length) return ''; const runs = []; let a = ds[0], b = ds[0];
    const next = d => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); };
    for (const d of ds.slice(1)) { if (d === next(b)) b = d; else { runs.push([a, b]); a = b = d; } } runs.push([a, b]);
    return runs.map(([x, y]) => x === y ? dayL(x) : dayL(x) + ' – ' + dayL(y)).join(', '); };
  const label = q => (q.project || {}).dtoolsProjectName || q.label || (q.project || {}).customerName || 'Job';

  async function list() {
    const [qs, us, pd, td] = await Promise.all([window.asbcAllQuotes ? asbcAllQuotes() : db().collection('quotes').get(), db().collection('config').doc('users').get(), db().collection('pipeline').doc('data').get().catch(() => null),
      db().collection('techDays').get().catch(() => null)]);
    const DAYS = td ? td.docs.map(d => d.data()) : [];
    const users = (us.data() || {}).users || {}, nameOf = e => (users[e] || {}).name || e, first = e => String(nameOf(e)).split(' ')[0];
    let P = []; try { P = Object.values(JSON.parse(pd.data().json || '{}').projects || {}); } catch (e) {}
    const t = today(), since = new Date(Date.now() - 60 * 864e5).toISOString(), groups = {};
    const projOf = q => { const pr = q.project || {}; return P.find(x => pr.dtoolsOpportunityId && x.id === pr.dtoolsOpportunityId) || P.find(x => fold(x.name) === fold(pr.dtoolsProjectName || q.label)) || null; };
    const group = q => { const p = projOf(q), pr = q.project || {}, k = p ? p.id : fold(label(q));
      return groups[k] || (groups[k] = { key: k, project: p ? p.name : label(q), number: pr.dtoolsOppNumber || (p && p.number) || '', stage: p ? p.stage || '' : '', url: p ? p.url || '' : '', items: [] }); };
    const when = (sc, ds) => ds.map(d => { const w = (sc.times || {})[d] || {}, s = w.start || sc.start, e = w.end || sc.end; return dayL(d) + (s ? ' ' + t12(s) + (e ? '–' + t12(e) : '') : ''); }).join(' · ');
    for (const s of qs.docs) {
      const q = s.data(), id = s.id; if (q.isTemplate || q.internal || q.mergedInto) continue;
      const sc = q.schedule || {}, j = q.job || {}, cur = JSON.parse(sig(sc));
      // 1 schedule: added / changed / removed since he last copied it (or since the old D-Tools import)
      const base = sc.dtAck ? unsig(sc.dtAck) : (sc.dtoolsImport ? { d: sorted(sc.dtoolsImport.dates), t: sorted(sc.dtoolsImport.techs), w: null } : null);
      const fut = q.jobDeleted || q.jobHidden ? [] : cur.d.filter(d => d >= t), gone = base ? base.d.filter(d => d >= t && !fut.includes(d)) : [];
      const same = base && JSON.stringify(base.d.filter(d => d >= t)) === JSON.stringify(fut) && JSON.stringify(base.t) === JSON.stringify(cur.t) && (!base.w || JSON.stringify(base.w) === JSON.stringify(cur.w));
      if (!same && (fut.length || gone.length) && ['won', 'scheduled', 'submitted', 'closed'].includes(q.status)) {
        const crew = cur.t.map(nameOf).join(', ') || 'no crew', what = sc.kind === 'followup' ? 'Warranty repair' : 'Install task';
        const add = base ? fut.filter(d => !base.d.includes(d)) : fut;
        const txt = !fut.length ? `Remove ${what.toLowerCase()} on ${range(gone)}` : !base ? `Add ${what.toLowerCase()} · ${when(sc, fut)} · ${crew}` : `Update ${what.toLowerCase()} · ${when(sc, fut)} · ${crew}` + (add.length ? ' · new: ' + range(add) : '') + (gone.length ? ' · removed: ' + range(gone) : '');
        group(q).items.push({ id: 'sch:' + id, kind: 'schedule', text: txt, detail: (sc.notes || []).slice(-2).join(' · '), copy: `${label(q)} · ${txt}${(sc.notes || []).length ? ' · Notes: ' + sc.notes.slice(-2).join(' / ') : ''}${sc.address ? ' · ' + sc.address : ''}`,
          job: id, ack: () => s.ref.set({ schedule: { dtAck: q.jobDeleted || q.jobHidden ? JSON.stringify({ d: [], t: [], w: [] }) : sig(sc), dtAckAt: new Date().toISOString() } }, { merge: true }) });
      }
      if (q.jobDeleted) continue;
      // 1b v13.5.0 verify an upcoming job is good to go (crew, address, client contact, labor, parts, scope, proposal, days off)
      if (fut.length && q.status === 'scheduled' && !q.jobHidden && sc.readyAck !== sig(sc)) {
        const pr = q.project || {}, d = q.dtoolsLabor || {}, parts = q.parts || {};
        const hrs = (q.items || []).length ? 'labor quote' : ((Number(d.install) || 0) + (Number(d.flat) || 0) + (Number(d.prog) || 0)) > 0 ? 'D-Tools labor lines' : '';
        const firstN = e => String(nameOf(e)).split(' ')[0].toLowerCase();
        const offHit = DAYS.filter(x => !x.removed && ['off', 'block'].includes(x.type) && (x.dates || []).some(dd => fut.includes(dd)) && (x.all || cur.t.some(e => (x.people || []).includes(firstN(e)))));
        const chk = [[cur.t.length > 0, cur.t.length ? 'Crew: ' + cur.t.map(nameOf).join(', ') : 'No crew assigned'],
          [!!sc.address, sc.address ? 'Address on file' : 'No job address'],
          [!!((pr.clientContact || {}).phone || (pr.clientContact || {}).email || (sc.contact || {}).phone || (sc.contact || {}).email), (pr.clientContact || {}).phone || (pr.clientContact || {}).email || (sc.contact || {}).phone || (sc.contact || {}).email ? 'Client contact on file' : 'No client phone / email'],  // v14.6.0 + request contact
          [!!hrs, hrs ? 'Labor: ' + hrs : 'No labor quoted'],
          [(q.staged || {}).all || !parts.total || parts.ready >= parts.total, (q.staged || {}).all ? 'Rep marked all products staged (' + ((q.staged || {}).byName || '') + ')' : parts.total ? (parts.ready >= parts.total ? 'All ' + parts.total + ' parts staged' : (parts.total - parts.ready) + ' of ' + parts.total + ' parts not staged') : 'No parts list'],
          [!!pr.scopeOfWork, pr.scopeOfWork ? 'Scope of work on the job' : 'No scope of work'],
          [!!pr.proposalPdf, pr.proposalPdf ? 'Proposal PDF linked' : 'No proposal PDF'],
          [!offHit.length, offHit.length ? 'Crew member off / blocked that day' : 'No crew days off']];
        const bad = chk.filter(c => !c[0]).length;
        group(q).items.push({ id: 'rdy:' + id, kind: 'ready', text: `Verify job is good to go · ${when(sc, fut.slice(0, 3))}${fut.length > 3 ? ' +' + (fut.length - 3) + ' more days' : ''}` + (bad ? ` · ${bad} to check` : ' · all set'),
          detail: chk.map(c => (c[0] ? '✓ ' : '✗ ') + c[1]).join('\n'), job: id, link: './jobs.html?quote=' + encodeURIComponent(id), linkText: 'Open job',
          ack: () => s.ref.set({ schedule: { readyAck: sig(sc), readyAt: new Date().toISOString() } }, { merge: true }) });
      }
      // 2 + 3 job report: installer task status, recap PDF
      if (j.submittedAt && j.submittedAt >= since && ['submitted', 'closed'].includes(q.status)) {
        const ds = sorted((j.log || []).map(r => r.date)), target = j.jobStatus === 'Complete' ? 'Completed' : 'In Progress';
        if ((q.dtoolsTasks || {}).for !== j.submittedAt) group(q).items.push({ id: 'tsk:' + id, kind: 'task', text: `Set installer task → ${target}` + (ds.length ? ' (' + range(ds.slice(-3)) + ')' : ''), job: id,
          copy: `${label(q)} · installer task → ${target}`, ack: () => s.ref.set({ dtoolsTasks: { for: j.submittedAt, at: new Date().toISOString(), result: 'set by hand: ' + target } }, { merge: true }) });
        if (j.jobStatus === 'Complete' && (j.dtoolsUploaded || {}).for !== j.submittedAt) group(q).items.push({ id: 'rcp:' + id, kind: 'recap', text: 'Attach the job recap PDF to the installer task', job: id, link: './jobs.html?quote=' + encodeURIComponent(id), linkText: 'Open job (Export PDF)',
          ack: () => s.ref.set({ job: { dtoolsUploaded: { for: j.submittedAt, at: new Date().toISOString(), by: 'D-Tools to update' } } }, { merge: true }) });
      }
      // 4 stage change queued from a job report
      const w = q.dtoolsStage || {};
      if (w.done === false && w.want) { const g = group(q); if (!(g.stage && fold(g.stage) === fold(w.want))) g.items.push({ id: 'stg:' + id, kind: 'stage', text: `Change stage → ${w.want}` + (g.stage ? ' (now ' + g.stage + ')' : ''), job: id,
        copy: `${label(q)} · stage → ${w.want}`, ack: () => s.ref.set({ dtoolsStage: { done: true, result: 'set by hand → ' + w.want, appliedAt: new Date().toISOString() } }, { merge: true }) }); }
      // 5 field updates: notes, part statuses, serials
      const sent = new Set(q.notesSent || []), notes = (q.notesOut || []).filter(n => n && n.id && !sent.has(n.id));
      const parts = ((q.dtParts || {}).items || []).concat(((q.parts || {}).items || []).map(x => x.id ? x : Object.assign({ id: 'n:' + String(x.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60) }, x)));
      const pname = pid => (parts.find(p => String(p.id) === String(pid)) || {}).name || 'Item';
      const marks = Object.entries(q.partMarks || {}).filter(([, m]) => m && ((m.at && !m.sent && m.status) || ((m.serials || []).length && !m.serialSent)));
      if (notes.length || marks.length) {
        const lines = notes.map(n => `Note (${first(n.by)}): ${n.text}`).concat(marks.map(([pid, m]) => `${pname(pid)}: ${[m.at && !m.sent && m.status ? m.status : '', (m.serials || []).length && !m.serialSent ? 'S/N ' + m.serials.join(', ') : ''].filter(Boolean).join(' · ')}`));
        group(q).items.push({ id: 'fld:' + id, kind: 'field', text: `Field updates (${lines.length})`, detail: lines.join(' | '), copy: `${label(q)}\n` + lines.join('\n'), job: id,
          ack: async () => { const args = []; if (notes.length) args.push('notesSent', FV().arrayUnion(...notes.map(n => n.id)));
            marks.forEach(([pid, m]) => { args.push(FP('partMarks', pid, 'sent'), new Date().toISOString()); if ((m.serials || []).length) args.push(FP('partMarks', pid, 'serialSent'), true); });
            await s.ref.update(...args); } });
      }
    }
    // 6 time off
    const off = { key: 'timeoff', project: 'Time off (Resources → time off)', number: '', stage: '', url: '', items: [] };
    for (const d of (td ? td.docs : [])) {
      const x = d.data(); if (!['off', 'block'].includes(x.type)) continue;
      const kind = x.type === 'off' ? 'PTO' : 'Other Work', who = x.all ? 'All installers' : (x.removed ? x.removedPeople || [] : x.people || []).map(n => n.charAt(0).toUpperCase() + n.slice(1)).join(', ');
      const inD = (x.dt && Object.keys(x.dt).length) || x.dtDone;
      if (x.removed && inD) off.items.push({ id: 'tdr:' + d.id, kind: 'timeoff', text: `Remove time off (${kind}) · ${who || 'see note'} · ${range(x.dates)}`, copy: `Remove ${kind} · ${who} · ${range(x.dates)}`, ack: () => d.ref.delete() });
      else if (!x.removed && !inD && (x.to || '') >= t) off.items.push({ id: 'tda:' + d.id, kind: 'timeoff', text: `Add time off (${kind}) · ${who} · ${range(x.dates)}`, detail: x.note || '', copy: `${kind} · ${who} · ${range(x.dates)}${x.note ? ' · ' + x.note : ''}`,
        ack: () => d.ref.set({ dtDone: true, dtAt: new Date().toISOString() }, { merge: true }) });
    }
    const out = Object.values(groups).filter(g => g.items.length).sort((a, b) => a.project.localeCompare(b.project));
    if (off.items.length) out.push(off);
    return out;
  }

  const KIND = { schedule: ['Schedule', '#1F6FD1'], task: ['Task', '#0F766E'], recap: ['Recap', '#7C3AED'], stage: ['Stage', '#B45309'], field: ['Field', '#4B5563'], timeoff: ['Time off', '#6B7280'], ready: ['Verify', '#0E7A4D'] };
  async function render(el) {
    if (!el) return;
    el.innerHTML = '<div class="attn" style="border-color:var(--line)"><h2>D-Tools to update</h2><div style="color:var(--muted);font-size:14px">Checking…</div></div>';
    let L = []; try { L = await list(); } catch (e) { el.innerHTML = `<div class="attn"><h2>D-Tools to update</h2><div style="color:var(--muted);font-size:14px">Could not load: ${esc(e.code || e.message)}</div></div>`; return; }
    const n = L.reduce((a, g) => a + g.items.length, 0), ITEMS = {};
    L.forEach(g => g.items.forEach(i => { ITEMS[i.id] = i; }));
    const btn = 'border:1px solid var(--line);background:none;color:inherit;border-radius:8px;height:28px;padding:0 10px;font-size:12px;cursor:pointer';
    const item = i => `<div class="dtu-i" data-i="${esc(i.id)}" style="display:flex;gap:8px;align-items:flex-start;padding:7px 0;border-top:1px solid var(--line)">
      <span style="flex:none;font-size:10px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:#fff;background:${KIND[i.kind][1]};border-radius:6px;padding:2px 6px;margin-top:2px">${KIND[i.kind][0]}</span>
      <div style="flex:1;min-width:0;font-size:14px">${esc(i.text)}${i.detail ? `<div style="color:var(--muted);font-size:12px;margin-top:2px;white-space:pre-wrap">${esc(i.detail)}</div>` : ''}${i.link ? `<div><a href="${esc(i.link)}" style="font-size:12px;color:var(--gold)">${esc(i.linkText || 'Open')}</a></div>` : i.job ? `<div><a href="./jobs.html?quote=${encodeURIComponent(i.job)}" style="font-size:12px;color:var(--muted)">Open job</a></div>` : ''}</div>
      <div style="flex:none;display:flex;gap:4px">${i.copy ? `<button type="button" style="${btn}" data-copy="${esc(i.id)}" title="Copy the details">Copy</button>` : ''}<button type="button" style="${btn};border-color:var(--gold);color:var(--gold);font-weight:700" data-done="${esc(i.id)}" title="${i.kind === 'ready' ? 'Verified: good to go' : 'Done in D-Tools'}">${i.kind === 'ready' ? 'Good to go ✓' : 'Done ✓'}</button></div></div>`;
    const grp = g => `<div class="dtu-g" style="margin-top:10px"><div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline"><b style="font-size:14px">${esc(g.project)}${g.number ? ` <span style="color:var(--muted);font-weight:500;font-size:12px">${esc(g.number)}</span>` : ''}</b>
      ${g.url ? `<a href="${esc(g.url)}" target="_blank" rel="noopener" style="font-size:12px;color:var(--gold);white-space:nowrap">Open in D-Tools ↗</a>` : ''}</div>${g.items.map(item).join('')}</div>`;
    el.innerHTML = `<div class="attn"${n ? '' : ' style="border-color:var(--line)"'}><h2>D-Tools to update${n ? ' (' + n + ')' : ''}</h2>
      ${n ? `<div style="color:var(--muted);font-size:12px;margin-bottom:2px">Changes made in ASBC Tools that D-Tools should show too (make each one in D-Tools, then tap Done), and upcoming jobs to verify.</div>${L.slice(0, 12).map(grp).join('')}${L.length > 12 ? `<details><summary style="cursor:pointer;font-size:13px;margin-top:8px">${L.length - 12} more projects</summary>${L.slice(12).map(grp).join('')}</details>` : ''}`
        : '<div style="color:var(--muted);font-size:14px">All caught up. D-Tools matches ASBC Tools.</div>'}</div>`;
    el.onclick = async e => {
      const c = e.target.closest('[data-copy]'), d = e.target.closest('[data-done]');
      if (c) { const i = ITEMS[c.dataset.copy]; try { await navigator.clipboard.writeText(i.copy); c.textContent = 'Copied'; setTimeout(() => { c.textContent = 'Copy'; }, 1500); } catch (x) { prompt('Copy:', i.copy); } return; }
      if (d) { const i = ITEMS[d.dataset.done]; d.disabled = true; d.textContent = '…';
        try { await i.ack(); const row = d.closest('.dtu-i'), g = row.closest('.dtu-g'); row.remove(); if (g && !g.querySelector('.dtu-i')) g.remove();
          const h = el.querySelector('h2'), left = el.querySelectorAll('.dtu-i').length; h.textContent = 'D-Tools to update' + (left ? ' (' + left + ')' : ''); if (!left) render(el); }
        catch (x) { d.disabled = false; d.textContent = 'Done ✓'; alert('Could not save: ' + (x.code || x.message || x)); } }
    };
  }
  window.asbcDtUpdate = { list, render };
})();
