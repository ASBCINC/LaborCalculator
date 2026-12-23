"""v14.15.0 Client contacts for the Clients page, read-only from D-Tools (official API, X-API-Key).
v14.21.0: a FULL pull the first time and then once a night (after 8 PM Pacific, or `python3 scripts/sync_clients.py now`); every
other hourly run asks D-Tools only for clients changed since the last run (fromModifiedDate), usually one call. Pages through Clients/GetClients and
keeps clients/{D-Tools client id} for the clients ASBC Tools knows (a job or a synced opportunity), so not every D-Tools
customer is copied: name, number, contact person, phone, email, owner. The billing / home address comes from Clients/GetClient for
at most 25 clients a day that don't have one yet. A doc is written only when something changed. D-Tools stays the customer record."""
import json, os, re, sys, unicodedata, urllib.error
from datetime import datetime, timezone
from zoneinfo import ZoneInfo
import fs
from sync_pipeline import api, to_fs

PT = ZoneInfo('America/Los_Angeles')

def fold(s):
    s = unicodedata.normalize('NFD', str(s or ''))
    return re.sub(r'[^a-z0-9]+', ' ', ''.join(ch for ch in s if not unicodedata.combining(ch)).lower()).strip()

def address(d):
    """first usable postal address in a GetClient answer, one line"""
    cands = []
    for k, v in (d or {}).items():
        if 'address' in str(k).lower():
            cands += v if isinstance(v, list) else [v]
    for a in cands:
        if not isinstance(a, dict): continue
        line = ', '.join(str(a.get(k)).strip() for k in ('addressLine1', 'street', 'line1', 'addressLine2', 'line2', 'city') if a.get(k) and str(a.get(k)).strip())
        tail = ' '.join(str(a.get(k)).strip() for k in ('state', 'stateCode', 'postalCode', 'zip') if a.get(k) and str(a.get(k)).strip())
        s = (line + (', ' + tail if tail else '')).strip(', ')
        if len(s) > 6: return s
    return ''

def main():
    if not os.environ.get('FIREBASE_SA') or not os.environ.get('DTS_API_KEY'): print('secrets not set: skipped'); return
    import daily_alerts as da
    now = datetime.now(timezone.utc); lt = now.astimezone(PT); today = lt.date().isoformat()
    force = (sys.argv[1:] or [''])[0] == 'now'
    da.token()
    meta = da.get('config/clientsSync') or {}
    full = force or not meta.get('day') or (lt.hour >= 20 and meta.get('day') != today)
    since = meta.get('at') if not full else None
    # v14.22.1 ask D-Tools first: a changed-only run with no changes reads nothing from Firestore (read quota)
    got, page = [], 1
    while page <= 60:
        params = {'page': page, 'pageSize': 50, 'includeInactive': 'false'}
        if since: params['fromModifiedDate'] = since[:19]   # changed-only run
        try: res = api('Clients/GetClients', params)
        except urllib.error.HTTPError as e: print('::warning::GetClients failed', e.code, e.read().decode('utf-8', 'replace')[:200]); break
        L = res.get('clients') or []; got += L
        if len(L) < 50: break
        page += 1
    if not full and not got:
        da.setf('config/clientsSync', {'at': now.isoformat(), 'lastRun': 'changed', 'wrote': 0}); print('client contacts: no changes'); return
    known = set()
    for d in fs.list_docs('opportunities'): known.add(fold(fs.fields(d).get('clientName')))
    for d in fs.list_docs('quotes'):
        pr = fs.fields(d).get('project') or {}; known.add(fold(pr.get('dtoolsClientName') or pr.get('customerName')))
    known.discard('')
    have = {fs.doc_id(d): fs.fields(d) for d in fs.list_docs('clients')}
    seen, wrote = {}, 0
    for c in got:
        if fold(c.get('name')) not in known or not c.get('id'): continue
        seen[c['id']] = {'name': c.get('name') or '', 'key': fold(c.get('name')), 'number': c.get('number') or '', 'type': c.get('type') or '',
                         'contactName': (c.get('contactName') or '').strip(), 'phone': (c.get('mobile') or c.get('phone') or '').strip(),
                         'email': (c.get('email') or '').strip(), 'owner': c.get('owner') or '', 'dtoolsId': c['id']}
    lookups = 0
    for cid, rec in seen.items():
        old = have.get(cid) or {}
        rec['address'] = old.get('address') or ''
        if not rec['address'] and lookups < (60 if full else 25):
            lookups += 1
            try: rec['address'] = address(api('Clients/GetClient', {'id': cid}))
            except Exception as e: print('  GetClient', cid, str(e)[:80])
        if any(rec.get(k) != old.get(k) for k in rec):
            rec['at'] = now.isoformat()
            fs.call('clients/' + cid, 'PATCH', {'fields': {k: to_fs(v) for k, v in rec.items()}}); wrote += 1
    upd = {'at': now.isoformat(), 'lastRun': 'full' if full else 'changed', 'wrote': wrote}
    if full: upd.update({'day': today, 'matched': len(seen), 'pages': page})
    da.setf('config/clientsSync', upd)
    print(f'::notice::client contacts ({"full" if full else "changed since " + since[:16]}): {len(seen)} known clients matched ({page} pages), {wrote} updated, {lookups} address lookups')

if __name__ == '__main__':
    main()
