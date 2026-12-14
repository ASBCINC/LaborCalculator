// Cloud port of knowledge.html's asbcPW for the daily product watch (was: browser task, 7:40 PM PT).
//   node scripts/pw_run.mjs                  -> dump mode: read the productWatch queue, the labor catalog and
//                                               the Knowledge Center, write $PW_OUT (default /tmp/pw_data.json)
//   node scripts/pw_run.mjs --apply res.json [--dry]
//                                            -> apply mode: for each {key, manuals, tile, coveredBy, hours, note},
//                                               add manuals (https, deduped per product), optionally add ONE labor
//                                               tile, then take the product off the queue (finish). Validation and
//                                               ids mirror the browser functions exactly.
// Never changes anything except manuals and tiles, exactly like the old task.
import fs from 'fs';
import admin from 'firebase-admin';

const CATS = ['ASBC Standards', 'Audio', 'Video', 'Network', 'Control', 'Lighting & Shading', 'Security', 'Racks & Power'];
const slugify = v => String(v).trim().toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

function serviceAccount() {
  const raw = process.env.FIREBASE_SA;
  if (!raw) { console.error('FIREBASE_SA secret missing'); process.exit(2); }
  const json = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
  if (json.private_key && !json.private_key.includes('\n')) json.private_key = json.private_key.replace(/\\n/g, '\n');
  return json;
}

(async () => {
  admin.initializeApp({ credential: admin.credential.cert(serviceAccount()) });
  const db = admin.firestore();

  const pwDoc = await db.collection('config').doc('productWatch').get();
  const pw = JSON.parse((pwDoc.exists && pwDoc.data().json) || '{}');
  const catDoc = await db.collection('config').doc('catalog').get();
  const catalog = ((catDoc.exists && catDoc.data().items) || []).map(i => ({ id: i.id, category: i.category, name: i.name, installHours: i.installHours, programmingHours: i.programmingHours }));
  const kDoc = await db.collection('config').doc('knowledgeCenter').get();
  const knowledge = ((kDoc.exists && kDoc.data().items) || []).filter(x => x && x.title && x.url).map(x => ({ cat: x.cat, sub: x.sub, product: x.product, title: x.title }));

  const applyIdx = process.argv.indexOf('--apply');
  if (applyIdx > -1) {
    const DRY = process.argv.includes('--dry');
    const res = JSON.parse(fs.readFileSync(process.argv[applyIdx + 1], 'utf8'));
    const kItems = ((kDoc.exists && kDoc.data().items) || []).slice();
    const catItems = ((catDoc.exists && catDoc.data().items) || []).slice();
    let auto = 0;
    for (const it of (res.items || [])) {
      if (!it || !it.key) { console.log('skip an entry with no key'); continue; }
      const q = (pw.queue || []).find(x => x.key === it.key);
      const name = q ? (q.name || q.model || '') : it.key;
      // manuals: same rules as asbcPW.addManuals
      let added = 0;
      for (const m of (it.manuals || [])) {
        if (!m || !/^https:\/\/\S+$/i.test(m.url || '') || !m.product || !m.title || !CATS.some(c => c === m.cat)) { console.log(`  manual rejected (${(m && m.title) || '?'}): bad url, missing product/title, or unknown category`); continue; }
        if (kItems.some(x => x.url === m.url && x.product === m.product)) { console.log(`  manual already filed: ${m.title}`); continue; }
        const doc = { id: 'auto-' + Date.now().toString(36) + auto, cat: m.cat, sub: String(m.sub || '').slice(0, 60), product: String(m.product).slice(0, 80), title: String(m.title).slice(0, 160), url: m.url, kind: m.kind || 'Install guide', src: (m.src || '') + ' (auto)' };
        console.log(`  manual -> ${doc.cat}/${doc.sub}/${doc.product}: ${doc.title}`);
        kItems.push(doc); auto++; added++;
      }
      // tile: same rules as asbcPW.addTile
      let tileName = '', tileAdded = false;
      if (it.tile) {
        const t = it.tile, cat = String(t.category || '').trim(), nm = String(t.name || '').trim(), ih = Number(t.installHours), ph = Number(t.programmingHours || 0);
        if (!cat || !nm || !isFinite(ih) || ih < 0 || ih > 40 || !isFinite(ph) || ph < 0 || ph > 40) console.log('  tile rejected: bad category, name or hours');
        else {
          const id = slugify(cat) + '--' + slugify(nm);
          const existing = catItems.some(i => i.id === id || String(i.name).toLowerCase() === nm.toLowerCase());
          if (existing) { console.log(`  tile already covered: ${nm} (${id})`); tileName = nm; }
          else { const doc = { id, category: cat, name: nm, installHours: Math.round(ih * 4) / 4, programmingHours: Math.round(ph * 4) / 4, addons: '' };
            console.log(`  tile -> ${cat}/${nm}: ${doc.installHours}+${doc.programmingHours}h (${id})`);
            catItems.push(doc); tileName = nm; tileAdded = true; }
        }
      }
      const entry = { manuals: added, tile: tileName, coveredBy: it.coveredBy || '', hours: it.hours || '', note: String(it.note || '').slice(0, 200) };
      if (DRY) console.log(`DRY: would finish ${it.key} (${name}): ${added} manuals, ${tileAdded ? 'new tile ' + tileName : tileName ? 'covered by ' + (it.coveredBy || tileName) : 'no tile'}`);
      else {
        if (auto && !DRY) { await db.collection('config').doc('knowledgeCenter').set({ items: kItems, updatedAt: new Date() }, { merge: true }); auto = 0; }
        if (tileAdded && !DRY) await db.collection('config').doc('catalog').set({ items: catItems, updatedAt: new Date().toISOString() });
      }
      if (!DRY) {
        await db.runTransaction(async tx => {
          const d = await tx.get(db.collection('config').doc('productWatch'));
          const cur = JSON.parse((d.exists && d.data().json) || '{}'), q2 = cur.queue || [];
          const item = q2.find(x => x.key === it.key);
          cur.queue = q2.filter(x => x.key !== it.key);
          cur.done = (cur.done || []).concat([Object.assign({ key: it.key, name: item ? item.name : '', model: item ? item.model : '', brand: item ? item.brand : '', opp: item ? item.opp : '', at: new Date().toISOString() }, entry)]).slice(-100);
          tx.set(db.collection('config').doc('productWatch'), { json: JSON.stringify(cur), at: new Date() }, { merge: true });
        });
      }
    }
    if (!DRY && auto) { await db.collection('config').doc('knowledgeCenter').set({ items: kItems, updatedAt: new Date() }, { merge: true }); }
    console.log(`product watch apply done (${DRY ? 'dry' : 'live'})`);
    return;
  }

  const out = process.env.PW_OUT || '/tmp/pw_data.json';
  fs.writeFileSync(out, JSON.stringify({ queue: pw.queue || [], done: (pw.done || []).slice(-20), catalog, knowledge, cats: CATS }, null, 1));
  console.log(`product watch: ${(pw.queue || []).length} products waiting, ${(pw.done || []).length} done historically, ${catalog.length} labor tiles, ${knowledge.length} knowledge docs`);
  (pw.queue || []).forEach(q => console.log(`  queue: ${q.key} ${(q.brand || '')} ${(q.name || q.model || '')} (opp ${(q.opp || '').slice(0, 40)})`));
  console.log('dump written to ' + out);
})().catch(e => { console.error('::error::' + ((e && e.stack) || (e && e.code) || e.message)); process.exit(2); });
