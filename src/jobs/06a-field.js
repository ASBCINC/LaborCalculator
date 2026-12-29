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
