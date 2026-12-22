// v14.14.0 Email to job. A Power Automate flow ("ASBC email to job") posts each email forwarded to Anthony with "#job" in the
// subject to the relay (/mailjob, shared secret), which starts this workflow. It finds the job the email is about and saves it as a
// job note (quote.jobNotes, same shape as the app's notes); when it can't tell which job, it lands in the Needs action inbox.
// Matching, best first: a D-Tools number (P-487, TP-P-392-01853) or "#job <number>", the client's email address, the project
// name, the client name. Only emails from ASBC / ASBIS addresses are accepted. Dry mode (--dry) prints and writes nothing.
import admin from 'firebase-admin';
import { addItems } from './inbox_lib.js';

const DRY = process.argv.includes('--dry');
function serviceAccount() {
  const raw = process.env.FIREBASE_SA;
  if (!raw) { console.error('FIREBASE_SA secret missing'); process.exit(2); }
  const json = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
  if (json.private_key && !json.private_key.includes('\n')) json.private_key = json.private_key.replace(/\\n/g, '\n');
  return json;
}
const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9@.]+/g, ' ').trim();
const strip = h => String(h || '').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<br\s*\/?>|<\/p>|<\/div>/gi, '\n').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&quot;/g, '"')
  .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim();

const m = JSON.parse(process.env.MAIL_JSON || '{}');
const from = String(m.from || '').toLowerCase().trim(), subject = String(m.subject || '').replace(/#job\b/ig, '').replace(/^\s*(fw|fwd|re)\s*:\s*/ig, '').trim();
const body = strip(m.body).slice(0, 6000);
if (!/@(asbc\.us|asbis\.com)$/i.test(from)) { console.log('ignored: not from an ASBC / ASBIS address:', from); process.exit(0); }

admin.initializeApp({ credential: admin.credential.cert(serviceAccount()) });
const db = admin.firestore();
const users = ((await db.doc('config/users').get()).data() || {}).users || {};
const byName = (users[from] || {}).name || m.fromName || from;
const text = fold(subject + ' \n ' + body), raw = (m.subject || '') + '\n' + body;

const quotes = (await db.collection('quotes').where('status', 'in', ['won', 'scheduled', 'submitted', 'closed']).get()).docs
  .map(d => ({ id: d.id, ref: d.ref, ...d.data() })).filter(q => !q.isTemplate && !q.jobDeleted && !q.mergedInto);
const recent = q => { const ds = ((q.schedule || {}).dates || []).slice().sort(), last = ds[ds.length - 1] || String((q.job || {}).submittedAt || '').slice(0, 10);
  return !last || last >= new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10); };
const nums = [...new Set((raw.match(/\b[A-Z]{1,4}-(?:P-)?\d{2,6}(?:-\d{3,6})?\b/g) || []).map(s => s.toUpperCase()))];
const score = q => {
  const p = q.project || {}, sc = q.schedule || {}, c = Object.assign({}, p.clientContact || {}, sc.contact || {});
  let s = 0;
  if (p.dtoolsOppNumber && nums.includes(String(p.dtoolsOppNumber).toUpperCase())) s += 100;
  if (nums.some(n => String(p.dtoolsProjectName || '').toUpperCase().startsWith(n + ' ') || String(p.dtoolsProjectName || '').toUpperCase().startsWith(n + '-'))) s += 80;
  if (c.email && text.includes(fold(c.email))) s += 60;
  const pn = fold(p.dtoolsProjectName || q.label || ''); if (pn.length >= 8 && text.includes(pn)) s += 50;
  const cn = fold(p.dtoolsClientName || p.customerName || ''); if (cn.length >= 6 && text.includes(cn)) s += 30;
  if (s && recent(q)) s += 5; if (s && ['won', 'scheduled'].includes(q.status)) s += 3;
  return s;
};
const ranked = quotes.map(q => [score(q), q]).filter(x => x[0] > 0).sort((a, b) => b[0] - a[0]);
const best = ranked[0], second = ranked[1];
const sure = best && best[0] >= 30 && (!second || best[0] - second[0] >= 20 || best[1].id === second[1].id);
const label = q => (q.project || {}).dtoolsProjectName || q.label || q.id;
console.log('email from', from, '·', subject.slice(0, 80), '· numbers', nums.join(', ') || 'none', '· candidates', ranked.slice(0, 3).map(([s, q]) => label(q) + ' ' + s).join(' | ') || 'none');

if (sure) {
  const q = best[1];
  const note = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), at: m.received || new Date().toISOString(), by: from, byName, src: 'email',
    text: ('📧 ' + (subject || '(no subject)') + '\n' + body).slice(0, 1000) };
  if (DRY) console.log('DRY would add a note to', label(q), JSON.stringify(note).slice(0, 300));
  else { await q.ref.update({ jobNotes: admin.firestore.FieldValue.arrayUnion(note) }); console.log('::notice::email saved as a job note on ' + label(q)); }
} else {
  const item = { id: 'mail-' + String(m.id || Date.now()).replace(/[^\w.-]+/g, '_').slice(-60), title: 'Email to job: which job? ' + (subject || '(no subject)').slice(0, 90),
    detail: ('From ' + byName + '. ' + (ranked.length ? 'Could be: ' + ranked.slice(0, 3).map(([, q]) => label(q)).join(', ') + '. ' : 'No job matched. ') +
      'Add the D-Tools number to the subject (e.g. "#job P-487") and forward it again, or add it as a job note.\n\n' + body).slice(0, 600),
    source: 'email', kind: 'action', from: byName, url: 'https://asbcinc.github.io/LaborCalculator/calendar.html', at: new Date().toISOString() };
  if (DRY) console.log('DRY would add to the inbox', JSON.stringify(item).slice(0, 300));
  else { const r = await addItems(db, [item]); console.log('::notice::no clear job; added to the Needs action inbox', JSON.stringify(r)); }
}
