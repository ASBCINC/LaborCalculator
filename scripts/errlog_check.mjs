// Cloud replacement for the Monday 11:12 AM PT app error-log check (was: browser on users.html).
// Reads Firestore clientLogs for the last 7 days, writes config/diagCheck, and when there are
// real app problems adds ONE item to the "Needs action" inbox. Read-only otherwise. Dry mode
// (DRY=1) prints everything and writes nothing.
// usage: node scripts/errlog_check.mjs [--dry]
import * as admin from 'firebase-admin';
import { addItems } from './inbox_lib.js';

const DRY = process.env.DRY === '1' || process.argv.includes('--dry');
const DAYS = 7;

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

  const cut = new Date(Date.now() - DAYS * 864e5).toISOString();
  let logs;
  try {
    const sn = await db.collection('clientLogs').where('at', '>=', cut).orderBy('at', 'desc').limit(300).get();
    logs = sn.docs.map(d => d.data());
  } catch (e) {
    console.error('::error::could not read clientLogs: ' + (e.code || e.message));
    process.exit(2);
  }

  const KIND = { error: 'Error', failed: 'Could not load', slow: 'Slow (10 s+)', late: 'Loaded late', offline: 'Went offline' };
  const tally = (arr, key) => arr.reduce((m, x) => { const k = String(x[key] || '(none)'); m[k] = (m[k] || 0) + 1; return m; }, {});
  const byKind = tally(logs, 'kind'), byPage = tally(logs, 'page'), byUser = tally(logs, 'email');
  const hard = logs.filter(x => x.kind === 'error' || x.kind === 'failed');

  console.log(`error-log check: ${logs.length} clientLogs entries in the last ${DAYS} days ` +
    Object.entries(byKind).map(([k, n]) => `${KIND[k] || k} ${n}`).join(', ') + `; real problems (error/failed): ${hard.length}`);

  const diag = {
    at: new Date().toISOString(), windowDays: DAYS, total: logs.length,
    byKind, byPage, byUser,
    recent: logs.slice(0, 30).map(x => ({ at: x.at, email: x.email || '', page: x.page || '', kind: x.kind || '', msg: String(x.msg || '').slice(0, 200), secs: (x.secs === undefined || x.secs === null) ? null : x.secs, ver: x.ver || '' })),
  };

  let outcome = 'clean';
  if (DRY) {
    console.log('DRY: would write config/diagCheck:', JSON.stringify(diag));
    if (hard.length) {
      const title = `App problems: ${hard.length} in the last ${DAYS} days`;
      const detail = hard.slice(0, 8).map(x => `${String(x.at || '').slice(0, 16).replace('T', ' ')} ${(x.page || '')} ${(KIND[x.kind] || x.kind)} ${String(x.msg || '').slice(0, 80)}`).join(' | ');
      console.log(`DRY: would add inbox item id diag-${new Date().toISOString().slice(0, 10)} (source app, kind review): "${title}" — ${detail}`);
    } else console.log('DRY: no inbox item (no error/failed entries)');
  } else {
    await db.collection('config').doc('diagCheck').set(diag);
    console.log('wrote config/diagCheck');
    // Same cleanup users.html does on open: entries older than 30 days are dead weight.
    const oldCut = new Date(Date.now() - 30 * 864e5).toISOString();
    const old = await db.collection('clientLogs').where('at', '<', oldCut).limit(100).get();
    const batch = db.batch(); let n = 0;
    old.docs.forEach(d => { batch.delete(d.ref); n++; });
    if (n) { await batch.commit(); console.log(`cleared ${n} clientLogs entries older than 30 days`); }
    if (hard.length) {
      const title = `App problems: ${hard.length} in the last ${DAYS} days`;
      const detail = hard.slice(0, 8).map(x => `${String(x.at || '').slice(0, 16).replace('T', ' ')} ${(x.page || '')} ${(KIND[x.kind] || x.kind)} ${String(x.msg || '').slice(0, 80)}`).join(' | ');
      const r = await addItems(db, [{ id: `diag-${new Date().toISOString().slice(0, 10)}`, title, detail, source: 'app', kind: 'review' }]);
      outcome = r.added ? 'inbox item added' : 'inbox item already on file';
      console.log(outcome + ` (added ${r.added}, skipped ${r.skipped})`);
    }
  }
  console.log(`done (${DRY ? 'dry' : 'live'}): ${outcome}`);
})().catch(e => { console.error('::error::' + (e.code || e.message)); process.exit(2); });
