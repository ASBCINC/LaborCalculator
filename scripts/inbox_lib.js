// Cloud port of inbox.js asbcInboxAdd (v11.36.0) for the GitHub Actions scripts: same fields and
// the same rule that an id is never re-added, whether its item is open or Done. The owner-only
// rule does not apply here: the service account is an admin in the Firestore rules.
const KIND = { request: 'Request', review: 'Review', blocker: 'Blocker', deadline: 'Deadline', action: '' };
const SRC = new Set(['text', 'call', 'email', 'teams', 'meeting', 'dtools', 'app']);
const safeId = s => String(s || '').replace(/[^\w.-]/g, '_').slice(0, 120);

async function addItems(db, items) {
  let added = 0, skipped = 0;
  for (const it of (Array.isArray(items) ? items : []).slice(0, 100)) {
    const id = safeId(it && it.id);
    if (!id || !it.title) { skipped++; continue; }
    const ref = db.collection('inbox').doc(id);
    if ((await ref.get()).exists) { skipped++; continue; }  // already there (open or done): never re-add
    await ref.set({ title: String(it.title).slice(0, 200), detail: String(it.detail || '').slice(0, 600), project: String(it.project || '').slice(0, 80),
      source: SRC.has(it.source) ? it.source : 'app', kind: KIND[it.kind] !== undefined ? it.kind : 'action', from: String(it.from || '').slice(0, 80),
      url: /^https?:\/\//.test(it.url || '') ? String(it.url).slice(0, 600) : '', due: /^\d{4}-\d{2}-\d{2}$/.test(it.due || '') ? it.due : '',
      at: it.at || new Date().toISOString(), done: false, addedAt: new Date().toISOString() });
    added++;
  }
  return { added, skipped };
}
module.exports = { addItems, safeId };
