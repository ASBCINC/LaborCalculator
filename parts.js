// v14.38.0 Parts requests, read from D-Tools. The request itself stays in D-Tools (project > Items > request); scripts/parts_requests.py
// reads each project's items hourly and saves projectParts/{D-Tools project id} {number, name, client, rep, pm, at, counts {total,
// unordered, requested, ordered, received}, items [{id, name, brand, qty, phase, supplier, order, install, st}], req {item id: {at}}}.
// Requested = D-Tools install status "Planned" while the order status is still "Unordered". Nothing here writes anywhere.
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const db = () => firebase.firestore();
  const LBL = { requested: 'Requested', ordered: 'Ordered', received: 'Received', unordered: 'Not ordered' };
  const COL = { requested: 'var(--tc-warn,#92400E)', ordered: 'var(--tc-accent-tx,#1F6FD1)', received: 'var(--tc-good,#0E7A4D)', unordered: 'var(--tc-muted,#4B5563)' };
  const tag = st => `<span style="display:inline-block;padding:1px 8px;border-radius:999px;font-size:11px;font-weight:700;border:1px solid var(--tc-line,#E3E7EE);color:${COL[st] || COL.unordered}">${LBL[st] || st}</span>`;
  const ago = iso => { const d = Math.floor((Date.now() - Date.parse(iso)) / 864e5); return isNaN(d) ? '' : d <= 0 ? 'today' : d === 1 ? 'yesterday' : d + ' days ago'; };
  const when = iso => { try { return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } };
  const nm = i => (i.brand && !String(i.name).toLowerCase().includes(String(i.brand).toLowerCase()) ? i.brand + ' ' : '') + i.name;
  const sum = c => { c = c || {}; return [['requested', 'requested'], ['ordered', 'ordered'], ['received', 'received'], ['unordered', 'not ordered']].filter(([k]) => c[k]).map(([k, t]) => `<b style="color:${COL[k]}">${c[k]}</b> ${t}`).join(' · ') || 'no products'; };
  // v14.39.0 the same rule as scripts/parts_requests.py, for a job's own parts list (quote.parts v2 items: order, install)
  const stOf = (order, install) => { const o = String(order || '').trim().toLowerCase(), i = String(install || '').trim().toLowerCase();
    return o.includes('receiv') || o === 'in stock' || ['staged', 'delivered', 'installed', 'delivered to site'].includes(i) ? 'received' : o && !o.includes('unorder') ? 'ordered' : i === 'planned' ? 'requested' : 'unordered'; };
  const norm = items => (items || []).filter(i => i && i.name).map(i => Object.assign({}, i, { qty: Number(i.qty) || 1, st: i.order || i.install ? stOf(i.order, i.install) : i.st || 'unordered' }));
  // one status line: are all the parts ordered?
  function head(items) {
    const L = norm(items); if (!L.length) return '';
    const c = {}; L.forEach(i => { c[i.st] = (c[i.st] || 0) + i.qty; }); const tot = L.reduce((a, i) => a + i.qty, 0), open = (c.requested || 0) + (c.unordered || 0);
    const big = (t, col) => `<b style="color:${col}">${t}</b>`;
    return `<div style="font-size:14px">${!open && c.received === tot ? big('✓ All parts received', COL.received) : !open ? big('✓ All parts ordered', COL.ordered) + (c.received ? ` <span style="font-size:12px;color:var(--tc-muted,#4B5563)">${c.received} of ${tot} received</span>` : '')
      : big('Not all parts ordered', 'var(--tc-bad,#B42318)') + ` <span style="font-size:12px;color:var(--tc-muted,#4B5563)">${[c.requested ? c.requested + ' requested' : '', c.unordered ? c.unordered + ' not ordered' : '', c.ordered ? c.ordered + ' ordered' : '', c.received ? c.received + ' received' : ''].filter(Boolean).join(' · ')}</span>`}</div>`;
  }
  // the status line plus a list that stays closed until it is opened
  function fold(items, note) {
    const L = norm(items); if (!L.length) return '';
    const ord = { requested: 0, unordered: 1, ordered: 2, received: 3 }; L.sort((a, b) => ord[a.st] - ord[b.st] || String(a.name).localeCompare(String(b.name)));
    return head(L) + `<details style="margin-top:4px"><summary style="cursor:pointer;font-size:13px;color:var(--tc-accent-tx,#1F6FD1)">Show the ${L.length} part line${L.length === 1 ? '' : 's'}</summary>
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:4px">${L.map(i => `<tr style="border-top:1px solid var(--tc-line,#E3E7EE)"><td style="padding:3px 0">${esc(nm(i))}${i.phase || i.loc ? ` <span style="font-size:12px;color:var(--tc-muted,#4B5563)">${esc(i.phase || i.loc)}</span>` : ''}</td><td style="text-align:right;white-space:nowrap;padding:3px 6px">${i.qty}</td><td style="white-space:nowrap;text-align:right">${tag(i.st)}</td></tr>`).join('')}</table>
      ${note ? `<div style="font-size:12px;color:var(--tc-muted,#4B5563);margin-top:4px">${note}</div>` : ''}</details>`;
  }
  async function get(opp) { if (!opp) return null; try { const d = await db().collection('projectParts').doc(String(opp)).get(); return d.exists && !d.data().none ? d.data() : null; } catch (e) { return null; } }
  // one line for the calendar job card
  function line(p) { if (!p || !(p.counts || {}).total) return ''; return `${sum(p.counts)}<div style="font-size:12px;color:var(--tc-muted,#4B5563);margin-top:2px">Order status from D-Tools, checked ${esc(when(p.at))}. Request parts in D-Tools: project › Items.</div>`; }
  // full box for a project page: by D-Tools phase
  function box(p) {
    if (!p) return '<div class="sub">No parts read from D-Tools for this project yet. It is checked every hour while the project is in delivery.</div>';
    const items = p.items || [], phases = [...new Set(items.map(i => i.phase || 'No phase'))], req = p.req || {};
    const row = i => `<tr><td>${esc(nm(i))}${i.supplier ? `<div style="font-size:12px;color:var(--tc-muted,#4B5563)">${esc(i.supplier)}</div>` : ''}</td><td style="text-align:right;white-space:nowrap">${i.qty}</td><td style="white-space:nowrap">${tag(i.st)}${i.st === 'requested' && req[i.id] && !req[i.id].seeded ? ` <span style="font-size:12px;color:var(--tc-muted,#4B5563)">${esc(ago(req[i.id].at))}</span>` : ''}</td></tr>`;
    return head(items) + `<div style="font-size:13px;margin:4px 0 8px">${sum(p.counts)}</div>` + phases.map(ph => { const L = items.filter(i => (i.phase || 'No phase') === ph), c = {}; L.forEach(i => { c[i.st] = (c[i.st] || 0) + i.qty; });
      return `<details open style="border-top:1px solid var(--tc-line,#E3E7EE);padding:6px 0"><summary style="cursor:pointer;font-weight:700;font-size:14px">${esc(ph)} <span style="font-weight:400;font-size:12px">${sum(c)}</span></summary>
        <table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:4px">${L.map(row).join('')}</table></details>`; }).join('') +
      `<div class="sub" style="margin-top:8px">Read from D-Tools every hour (last ${esc(when(p.at))}). To request parts, open the project in D-Tools › Items and request them there; Kristina and Adam get a Teams message when the request shows up here.</div>`;
  }
  // dashboard box for management and the admin: every project with requested items
  async function dash(el, me) {  // me {access, name}: Kristina sees LA projects, Adam SF / Palo Alto, both see projects with no location; the admin sees all
    if (!el) return; let L = [];
    try { L = (await db().collection('projectParts').where('counts.requested', '>', 0).get()).docs.map(d => d.data()); } catch (e) { el.innerHTML = ''; return; }
    { const f = String((me && me.name) || '').trim().split(/\s+/)[0].toLowerCase(), mine = (me && me.access === 'admin') ? null : f === 'kristina' ? 'LA' : f === 'adam' ? 'SF' : null; if (mine) L = L.filter(p => !p.region || p.region === mine); }
    const first = p => Object.values(p.req || {}).map(r => r.at).sort()[0] || p.at;
    L.sort((a, b) => String(first(a)).localeCompare(String(first(b))));
    el.innerHTML = `<div class="attn"${L.length ? '' : ' style="border-color:var(--line)"'}><h2>Parts requested in D-Tools${L.length ? ' (' + L.length + ')' : ''}</h2>
      <div style="color:var(--muted);font-size:12px;margin-bottom:4px">Projects with items requested and not ordered yet. Order them in D-Tools; they drop off this list once D-Tools shows them ordered.</div>
      ${L.map(p => { const R = (p.items || []).filter(i => i.st === 'requested'), seeded = Object.values(p.req || {}).every(r => r.seeded);
        return `<details style="border-top:1px solid var(--line);padding:8px 0"><summary style="cursor:pointer"><b style="font-size:14px">${esc(p.name)}</b> <span style="color:var(--muted);font-size:12px">${esc([p.number, p.client, p.location || 'no location set in D-Tools', p.pm ? 'PM ' + p.pm : '', R.length + ' item' + (R.length === 1 ? '' : 's'), seeded ? '' : 'requested ' + ago(first(p))].filter(Boolean).join(' · '))}</span></summary>
          <div style="font-size:13px;padding:6px 0 0 14px">${R.map(i => `<div>${i.qty} × ${esc(nm(i))}${i.phase ? ` <span style="color:var(--muted);font-size:12px">${esc(i.phase)}</span>` : ''}${i.supplier ? ` <span style="color:var(--muted);font-size:12px">· ${esc(i.supplier)}</span>` : ''}</div>`).join('')}</div></details>`; }).join('')
        || '<div style="color:var(--muted);font-size:14px">Nothing waiting to be ordered.</div>'}</div>`;
  }
  window.asbcParts = { get, line, box, dash, head, fold };
})();
