// Cloud copy of the dashboard's alerts and open tasks into the "Needs action" inbox (was: step 12 of
// the evening sync, run through the browser). The hourly dashboard pipeline task maps the alerts and
// tasks into inbox items and posts them to the relay /mirror, which dispatches this workflow. The
// inbox itself dedupes (an id is never added twice, open or Done), so repeats are harmless.
// Dry mode (--dry) prints what it would add and writes nothing.
import admin from 'firebase-admin';
import { addItems } from './inbox_lib.js';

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
  const DRY = process.argv.includes('--dry');
  const items = JSON.parse(process.env.ITEMS_JSON || '[]');
  console.log('dashboard inbox copy: ' + items.length + ' items');
  items.forEach(i => console.log('  ' + (i.id || '(no id)') + ' [' + (i.source || 'app') + '/' + (i.kind || 'action') + '] ' + String(i.title || '').slice(0, 100)));
  if (DRY) { console.log('DRY: nothing written'); return; }
  const r = await addItems(db, items);
  console.log('added ' + r.added + ', skipped ' + r.skipped + ' (already on file)');
})().catch(e => { console.error('::error::' + ((e && e.stack) || (e && e.code) || e.message)); process.exit(2); });
