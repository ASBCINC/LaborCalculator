// v11.50.0 shared "Needs action" inbox writer for the cloud jobs (firebase-admin). Same rules as inbox.js in the app:
// one doc per id in inbox/{id}; an id that already exists (open or done) is never added again.
const SRC = ['email', 'teams', 'text', 'call', 'meeting', 'dtools', 'app'];
const KIND = ['blocker', 'deadline', 'request', 'review', 'action'];
const safeId = s => String(s || '').replace(/[^\w.-]+/g, '_').slice(0, 120);
async function addItems(db, items) {
  let added = 0, skipped = 0;
  for (const it of (Array.isArray(items) ? items : []).slice(0, 100)) {
    const id = safeId(it && it.id);
    if (!id || !it.title) { skipped++; continue; }
    const ref = db.collection('inbox').doc(id);
    if ((await ref.get()).exists) { skipped++; continue; }
    await ref.set({ title: String(it.title).slice(0, 200), detail: String(it.detail || '').slice(0, 600), project: String(it.project || '').slice(0, 80),
      source: SRC.includes(it.source) ? it.source : 'app', kind: KIND.includes(it.kind) ? it.kind : 'action', from: String(it.from || '').slice(0, 80),
      url: /^https?:\/\//.test(it.url || '') ? String(it.url).slice(0, 600) : '', due: /^\d{4}-\d{2}-\d{2}$/.test(it.due || '') ? it.due : '',
      at: it.at || new Date().toISOString(), done: false, addedAt: new Date().toISOString() });
    added++;
  }
  return { added, skipped };
}
exports.addItems = addItems;
