// The failure path the takeover spec asks for: when a cloud job cannot reach D-Tools or Firestore,
// add ONE item to the "Needs action" inbox (id sync-fail-<date>, source app, kind blocker). The
// inbox never re-adds an id, so same-day repeats collapse into the one item.
import fs from 'fs';
import admin from 'firebase-admin';
import { addItems } from './inbox_lib.js';

function serviceAccount() {
  const raw = process.env.FIREBASE_SA;
  if (!raw) { console.error('FIREBASE_SA secret missing'); process.exit(0); }
  const json = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
  if (json.private_key && !json.private_key.includes('\n')) json.private_key = json.private_key.replace(/\\n/g, '\n');
  return json;
}

(async () => {
  const source = process.env.FAIL_SOURCE || 'ASBC cloud job';
  const msg = String(process.env.FAIL_MSG || 'a step failed').slice(0, 300);
  admin.initializeApp({ credential: admin.credential.cert(serviceAccount()) });
  const db = admin.firestore();
  const d = new Date().toISOString().slice(0, 10);
  const r = await addItems(db, [{ id: 'sync-fail-' + d, title: source + ' failed', source: 'app', kind: 'blocker', detail: msg, at: new Date().toISOString() }]);
  console.log('sync-fail item ' + (r.added ? 'added' : 'already on file') + ' (id sync-fail-' + d + ')');
})().catch(e => { console.error('sync-fail could not write: ' + (e.code || e.message)); process.exit(0); });
