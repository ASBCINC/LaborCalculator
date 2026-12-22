// v14.4.0 Backup files on a job: a PDF (proposal, drawings) or pictures uploaded from the Install Calendar job card or the job page,
// for when D-Tools has no file or the sync misses it. quote.attachments [{kind: pdf|image, name, url, k, proposal, at, by, byName}].
// PDFs go to the job's SharePoint folder (relay /docfile -> ASBC Projects > Install Photos > <job> > Documents); pictures go through the
// photo store (relay /photo) and are copied to the same job folder. A PDF marked as the proposal shows as "Open proposal PDF" when the
// job has none from D-Tools. Who can add: admins, management, store leadership, leads / schedulers, and the job's own sales rep.
(function () {
  const RELAY = 'https://yellow-cloud-830a.a-ward-612.workers.dev';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const canUpload = (me, q) => !!me && (['admin', 'management', 'director', 'assistant', 'lead'].includes(me.access) || !!me.canSchedule || (!!me.name && ((q && q.project) || {}).salesManagerName === me.name));
  const proposal = q => ((q && q.project) || {}).proposalPdf || ((((q && q.attachments) || []).filter(a => a && a.kind === 'pdf' && a.proposal).pop()) || {}).url || '';
  const list = q => ((q && q.attachments) || []).filter(a => a && a.url);
  function html(q) {
    const L = list(q); if (!L.length) return '';
    return L.map(a => a.kind === 'image' ? `<a href="${esc(a.url)}" target="_blank" rel="noopener" title="${esc(a.name || 'Picture')}"><img src="${esc(a.url)}" alt="" loading="lazy" style="width:56px;height:56px;object-fit:cover;border-radius:6px;margin:2px 4px 2px 0;vertical-align:middle"></a>`
      : `<div><a href="${esc(a.url)}" target="_blank" rel="noopener">📄 ${esc(a.name || 'PDF')}</a>${a.proposal ? ' <span style="font-size:11px;opacity:.75">(proposal)</span>' : ''}</div>`).join('');
  }
  async function token() { return firebase.auth().currentUser.getIdToken(); }
  async function post(path, body) {
    const r = await fetch(RELAY + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await token() }, body: JSON.stringify(body) });
    let o = {}; try { o = await r.json(); } catch (e) {} if (!r.ok || !o.ok) throw new Error(o.error || ('error ' + r.status)); return o;
  }
  const dataUrl = f => new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result)); fr.onerror = no; fr.readAsDataURL(f); });
  async function jpeg(f) {  // ~1600 px JPEG, like the techs' photos
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = URL.createObjectURL(f); });
    const k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(img.src); return c.toDataURL('image/jpeg', 0.85);
  }
  // pick(qid, q, me, done(entries)) opens the file chooser, uploads, saves quote.attachments
  function pick(qid, q, me, done, say) {
    const inp = document.createElement('input'); inp.type = 'file'; inp.multiple = true; inp.accept = 'application/pdf,image/*';
    inp.onchange = async () => {
      const files = [...(inp.files || [])].slice(0, 10); if (!files.length) return; const out = [], fail = [];
      const pdfs = files.filter(f => /pdf/i.test(f.type) || /\.pdf$/i.test(f.name));
      const prop = pdfs.length && !((q.project || {}).proposalPdf) ? (pdfs.length === 1 ? (confirm('Use "' + pdfs[0].name + '" as this job\'s proposal? It shows as "Open proposal PDF" while D-Tools has none.') ? pdfs[0] : null) : null) : null;
      for (const f of files) {
        try { if (say) say('Uploading ' + f.name + '…');
          const isPdf = /pdf/i.test(f.type) || /\.pdf$/i.test(f.name), base = { at: new Date().toISOString(), by: me.email, byName: me.name || me.email };
          if (isPdf) { if (f.size > 10e6) throw new Error('over 10 MB'); const o = await post('/docfile', { quote: qid, name: f.name, content: (await dataUrl(f)).replace(/^data:[^;]*;/, 'data:application/pdf;') });
            out.push(Object.assign({ kind: 'pdf', name: o.name, url: o.url, proposal: f === prop }, base)); }
          else if (/^image\//.test(f.type)) { const o = await post('/photo', { action: 'put', quote: qid, image: await jpeg(f) }); out.push(Object.assign({ kind: 'image', name: f.name, url: o.url, k: o.k }, base)); }
          else throw new Error('not a PDF or picture');
        } catch (e) { fail.push(f.name + ' (' + (e.message || e) + ')'); }
      }
      if (out.length) await firebase.firestore().collection('quotes').doc(qid).set({ attachments: firebase.firestore.FieldValue.arrayUnion(...out) }, { merge: true });
      q.attachments = (q.attachments || []).concat(out);
      if (say) say((out.length ? out.length + ' file(s) added. ' : '') + (fail.length ? 'Could not add: ' + fail.join(', ') : ''));
      if (done) done(out, fail);
    };
    inp.click();
  }
  window.asbcAttach = { canUpload, proposal, list, html, pick };
})();
