// Cloud port of labor-review.html's asbcLR for the Friday 3:20 PM PT weekly review (no browser).
//   node scripts/lr_data.mjs                -> dump mode: build(365) exactly like asbcLR.data(),
//                                              write JSON to $LR_OUT (default /tmp/lr_data.json), print a summary
//   node scripts/lr_data.mjs --save rev.json [--dry]
//                                           -> save mode: validate a review {summary, overruns, suggestions}
//                                              exactly like asbcLR.save and write config/laborReview.
// Suggestions only: this path never touches config/catalog. The Apply button stays in the browser.
import fs from 'fs';
import admin from 'firebase-admin';

const r2 = x => Math.round(x * 100) / 100, q4 = x => Math.round(x * 4) / 4;
const label = q => (q.project && q.project.dtoolsProjectName) || q.label || (q.project && q.project.customerName) || 'Untitled';

function serviceAccount() {
  const raw = process.env.FIREBASE_SA;
  if (!raw) { console.error('FIREBASE_SA secret missing'); process.exit(2); }
  const json = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
  if (json.private_key && !json.private_key.includes('\n')) json.private_key = json.private_key.replace(/\\n/g, '\n');
  return json;
}

function quoted(CATALOG, q) {
  let inst = 0, prog = 0; const lines = [];
  (q.items || []).forEach(it => { const c = it.isCustom ? it : (CATALOG.get(it.id) || {}), n = Number(it.qty) || 0; if (!n) return;
    const li = ((Number(c.installHours) || 0) + (it.addon ? Number(it.addon.installHours) || 0 : 0)) * n, lp = ((Number(c.programmingHours) || 0) + (it.addon ? Number(it.addon.programmingHours) || 0 : 0)) * n;
    inst += li; prog += lp; if (!it.isCustom && CATALOG.has(it.id) && li + lp > 0) lines.push({ id: it.id, name: c.name, qty: n, est: li + lp }); });
  if (inst + prog > 0) return { est: inst + prog, inst, prog, src: 'labor quote', lines };
  const d = q.dtoolsLabor || {}, di = (Number(d.install) || 0) + (Number(d.flat) || 0), dp = Number(d.prog) || 0;
  return { est: di + dp, inst: di, prog: dp, src: di + dp > 0 ? 'D-Tools proposal' : '', lines: [] };
}

async function build(db, CATALOG, days) {
  const since = Date.now() - (days || 365) * 864e5, qs = await db.collection('quotes').where('status', 'in', ['submitted', 'closed']).get();
  const jobs = [], tiles = {};
  qs.docs.forEach(doc => { const q = doc.data(), j = q.job || {}; if (q.jobDeleted || q.mergedInto || q.isTemplate) return;
    const at = Date.parse(j.submittedAt || j.savedAt || '') || 0, act = Number(j.laborHours) || 0; if (!at || at < since || !(act > 0)) return;
    const qt = quoted(CATALOG, q), extras = Number(j.extrasHours) || 0, adj = Math.max(0, act - extras), ratio = qt.est > 0 ? adj / qt.est : null;
    const rc = j.recap || {};
    jobs.push({ id: doc.id, label: label(q), date: new Date(at).toISOString().slice(0, 10), est: r2(qt.est), inst: r2(qt.inst), prog: r2(qt.prog), src: qt.src, act: r2(act), extras: r2(extras), ratio: ratio == null ? null : r2(ratio),
      techs: ((q.schedule || {}).techs || []).length, rep: (q.project || {}).salesManagerName || '', issues: String(rc.issues || '').slice(0, 600), work: String(rc.work || '').slice(0, 300),
      extrasList: (j.extras || []).filter(x => x && (x.desc || x.hours)).map(x => (x.desc || '') + (x.hours ? ' (' + x.hours + ' h)' : '')).slice(0, 5), items: qt.lines.map(l => l.name + ' ×' + l.qty) });
    if (ratio != null) qt.lines.forEach(l => { const t = tiles[l.id] || (tiles[l.id] = { id: l.id, name: l.name, jobs: 0, qty: 0, est: 0, attr: 0, recent: 0 });
      t.jobs++; t.qty += l.qty; t.est += l.est; t.attr += l.est * ratio; if (at > Date.now() - 90 * 864e5) t.recent++; }); });
  const tl = Object.values(tiles).map(t => { const c = CATALOG.get(t.id) || {}; return { id: t.id, name: t.name, category: c.category || '', installHours: Number(c.installHours) || 0, programmingHours: Number(c.programmingHours) || 0,
    jobs: t.jobs, recentJobs: t.recent, qty: t.qty, estHrs: r2(t.est), actualShare: r2(t.attr), ratio: r2(t.attr / t.est), perUnitNow: r2(t.est / t.qty), perUnitReal: r2(t.attr / t.qty) }; }).sort((a, b) => b.jobs - a.jobs);
  jobs.sort((a, b) => b.date.localeCompare(a.date));
  return { jobs, tiles: tl };
}

(async () => {
  admin.initializeApp({ credential: admin.credential.cert(serviceAccount()) });
  const db = admin.firestore();
  const CATALOG = new Map();
  try { const c = await db.collection('config').doc('catalog').get(); ((c.exists && c.data().items) || []).forEach(i => CATALOG.set(i.id, i)); } catch (e) {}
  let REVIEW = {};
  try { const d = await db.collection('config').doc('laborReview').get(); REVIEW = JSON.parse((d.exists && d.data().json) || '{}'); } catch (e) {}

  const saveIdx = process.argv.indexOf('--save');
  if (saveIdx > -1) {
    const file = process.argv[saveIdx + 1], review = JSON.parse(fs.readFileSync(file, 'utf8'));
    const DRY = process.argv.includes('--dry');
    const sug = (review.suggestions || []).filter(s => CATALOG.has(s.id) && isFinite(s.installHours) && isFinite(s.programmingHours) && s.installHours >= 0 && s.programmingHours >= 0 && s.installHours <= 40 && s.programmingHours <= 40)
      .map(s => { const c = CATALOG.get(s.id); return { id: s.id, name: c.name, curI: Number(c.installHours) || 0, curP: Number(c.programmingHours) || 0, installHours: q4(s.installHours), programmingHours: q4(s.programmingHours), jobs: s.jobs || 0, ratio: s.ratio || null, reason: String(s.reason || '').slice(0, 300) }; });
    const hist = (REVIEW.history || []).concat(REVIEW.weekOf ? [{ weekOf: REVIEW.weekOf, summary: REVIEW.summary, suggestions: (REVIEW.suggestions || []).length, applied: (REVIEW.suggestions || []).filter(s => s.status === 'applied').length }] : []).slice(-12);
    const next = { weekOf: new Date().toISOString().slice(0, 10), summary: String(review.summary || '').slice(0, 1200), overruns: (review.overruns || []).slice(0, 25), suggestions: sug, history: hist };
    console.log(`labor review save: ${sug.length} valid suggestions of ${(review.suggestions || []).length} given; ${next.overruns.length} overruns`);
    sug.forEach(s => console.log(`  ${s.name}: ${s.curI}+${s.curP}h -> ${s.installHours}+${s.programmingHours}h (${s.jobs} jobs) ${s.reason}`));
    if (DRY) { console.log('DRY: nothing written'); return; }
    await db.collection('config').doc('laborReview').set({ json: JSON.stringify(next), at: new Date() });
    console.log('wrote config/laborReview');
    return;
  }

  const days = Number(process.env.LR_DAYS) || 365;
  const L = await build(db, CATALOG, days), wk = Date.now() - 7 * 864e5;
  const data = { week: L.jobs.filter(j => Date.parse(j.date) >= wk), overrunsYear: L.jobs.filter(j => j.ratio != null && j.ratio > 1.2).length, jobsYear: L.jobs.length, tiles: L.tiles.filter(t => t.jobs >= 2),
    lastReview: { weekOf: REVIEW.weekOf || null, open: (REVIEW.suggestions || []).filter(s => !s.status).map(s => s.id) } };
  const out = process.env.LR_OUT || '/tmp/lr_data.json';
  fs.writeFileSync(out, JSON.stringify({ ...data, allJobs: L.jobs, allTiles: L.tiles, catalog: [...CATALOG.values()].map(c => ({ id: c.id, name: c.name, installHours: Number(c.installHours) || 0, programmingHours: Number(c.programmingHours) || 0 })) }, null, 1));
  console.log(`labor review data: ${data.jobsYear} job reports in the last ${days} days, ${data.overrunsYear} overruns >1.2, ${data.tiles.length} tiles with 2+ jobs, ${data.week.length} jobs this week; last review ${data.lastReview.weekOf || 'none'} (${data.lastReview.open.length} open)`);
  data.week.forEach(j => console.log(`  week: ${j.date} ${j.label} est ${j.est}h act ${j.act}h ratio ${j.ratio == null ? 'n/a' : j.ratio} — ${(j.issues || '').slice(0, 120)}`));
  console.log('dump written to ' + out);
})().catch(e => { console.error('::error::' + ((e && e.stack) || (e && e.code) || e.message)); process.exit(2); });
