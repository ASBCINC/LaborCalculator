#!/usr/bin/env python3
"""v14.38.0 Parts requests: the request stays in D-Tools (project > Items > request), ASBC Tools reads the result.

Each run, for every won project in delivery (opportunities whose stage starts with "WON") whose D-Tools modified date changed since
the last look, read the project's line items (official API GetProject, read-only) and save projectParts/{project id}:
  {opp, number, name, client, rep, pm, modified, at, counts {total, unordered, requested, ordered, received},
   items [{id, name, qty, phase, supplier, order, install, st}], req {item id: {at, seeded, reminded}}}
An item counts as REQUESTED when D-Tools shows install status "Planned" while its order status is still "Unordered" (what a request
on the Items tab leaves behind; seen on MS-AZTECH-Part 2, Dec 29, 2026). ORDERED = any order status other than empty / Unordered;
RECEIVED = order status Received or In Stock, or install status Staged / Delivered / Installed.

Teams (relay /notify kind partsReq): by the project's D-Tools fulfillment location, LA (West Hollywood, Costa Mesa) -> Kristina,
SF / Palo Alto -> Adam, no location -> both, with a line asking for the location. The admin is not messaged.
  - new request: the first time items on a project turn requested (not on the first look at a project: those are saved quietly);
  - reminder: items still requested and unordered 2 business days after they were first seen (once).
Never writes to D-Tools. At most MAX_PROJECTS GetProject calls per run."""
import json, os, sys, time, datetime, urllib.request, urllib.parse, urllib.error
import fs

API_KEY = os.environ.get('DTS_API_KEY', '')
BASE = 'https://dtcloudapi.d-tools.cloud/api/v1'
AUTH_BASIC = 'Basic RFRDbG91ZEFQSVVzZXI6MyNRdVkrMkR1QCV3Kk15JTU8Yi1aZzlV'  # public header from the D-Tools API docs
HEADERS = {'X-API-Key': API_KEY, 'Authorization': AUTH_BASIC, 'Accept': 'application/json'}
RELAY = 'https://yellow-cloud-830a.a-ward-612.workers.dev/notify'
MAX_PROJECTS = 25
REMIND_DAYS = 2
QUIET_BEFORE = '2026-12-30T18:00:00'  # v14.41.0 only projects last changed before the feature settled in are saved quietly on the first look
NOW = datetime.datetime.now(datetime.timezone.utc)

def api(path, params):
    time.sleep(0.55)  # D-Tools allows 120 calls/minute, shared by every integration
    req = urllib.request.Request(f'{BASE}/{path}?' + urllib.parse.urlencode(params, doseq=True), headers=HEADERS)
    with urllib.request.urlopen(req, timeout=60) as r:
        body = r.read().decode(); return json.loads(body) if body else {}

def to_fs(v):
    if v is None: return {'nullValue': None}
    if isinstance(v, bool): return {'booleanValue': v}
    if isinstance(v, int): return {'integerValue': str(v)}
    if isinstance(v, float): return {'doubleValue': v}
    if isinstance(v, dict): return {'mapValue': {'fields': {k: to_fs(x) for k, x in v.items()}}}
    if isinstance(v, (list, tuple)): return {'arrayValue': {'values': [to_fs(x) for x in v]}}
    return {'stringValue': str(v)}

def token():
    from google.oauth2 import service_account
    from google.auth.transport.requests import Request
    c = service_account.Credentials.from_service_account_info(json.loads(os.environ['FIREBASE_SA']),
        scopes=['https://www.googleapis.com/auth/datastore', 'https://www.googleapis.com/auth/userinfo.email'])
    c.refresh(Request()); fs._token = c.token
    return c.token

def notify(tok, body):
    req = urllib.request.Request(RELAY, method='POST', data=json.dumps(body).encode(),
        headers={'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok, 'User-Agent': 'asbc-parts-requests'})
    try:
        with urllib.request.urlopen(req, timeout=60) as r: return r.status
    except urllib.error.HTTPError as e:
        print('  relay', e.code, e.read().decode('utf-8', 'replace')[:200]); return e.code
    except Exception as e:
        print('  relay error', e); return 0

def status_of(order, install):
    o, i = str(order or '').strip().lower(), str(install or '').strip().lower()
    if 'receiv' in o or o == 'in stock' or i in ('staged', 'delivered', 'installed'): return 'received'
    if o and 'unorder' not in o: return 'ordered'
    if i == 'planned': return 'requested'
    return 'unordered'

def items_of(det):
    phases = {p.get('id'): p.get('name') or '' for p in (det.get('phases') or [])}
    out = []
    for i in (det.get('items') or []):
        if i.get('type') != 'Product' or i.get('isClientSupplied'): continue
        if str(i.get('category') or '') == 'Installation Supplies' or str(i.get('partNumber') or '').upper().startswith('INSTALL'): continue
        out.append({'id': str(i.get('id') or ''), 'name': str(i.get('model') or i.get('shortDescription') or i.get('name') or 'Item')[:80], 'brand': str(i.get('brand') or '')[:40],
                    'qty': int(i.get('quantity') or 1), 'phase': phases.get(i.get('phaseId'), ''), 'supplier': str(i.get('supplier') or '')[:40],
                    'order': str(i.get('orderStatus') or ''), 'install': str(i.get('installStatus') or ''), 'st': status_of(i.get('orderStatus'), i.get('installStatus'))})
    return out[:300]

def region_of(loc):
    """D-Tools fulfillment location -> who orders: LA (West Hollywood, Costa Mesa) = Kristina, SF (San Francisco, Palo Alto) = Adam, '' = not set"""
    s = str(loc or '').lower()
    if any(k in s for k in ('hollywood', 'costa mesa', 'los angeles')) or s.strip() in ('la', 'weho'): return 'LA'
    if any(k in s for k in ('san francisco', 'palo alto')) or s.strip() in ('sf', 'pa'): return 'SF'
    return ''

def business_days(since, now):
    d, n = since.date(), 0
    while d < now.date():
        d += datetime.timedelta(days=1)
        if d.weekday() < 5: n += 1
    return n

def line(i): return f"{i['qty']} × {(i['brand'] + ' ' if i['brand'] and i['brand'].lower() not in i['name'].lower() else '')}{i['name']}" + (f" ({i['phase']})" if i['phase'] else '')

def save(pid, doc):
    fs.call('projectParts/' + pid, method='PATCH', body={'fields': {k: to_fs(v) for k, v in doc.items()}})

def main():
    if not API_KEY: print('::warning::DTS_API_KEY not set, parts requests skipped'); return
    tok = token()
    opps = {fs.doc_id(d): fs.fields(d) for d in fs.list_docs('opportunities')}
    prev = {fs.doc_id(d): fs.fields(d) for d in fs.list_docs('projectParts')}
    live = {k: o for k, o in opps.items() if str(o.get('stage') or '').strip().upper().startswith('WON') and o.get('name')}  # v14.41.0 won only (In Progress also holds proposals, which used up the runs)
    todo = [k for k, o in live.items() if (prev.get(k) or {}).get('modified') != (o.get('modifiedDate') or '')]
    todo.sort(key=lambda k: (k in prev, str(live[k].get('modifiedDate') or '')), reverse=False)  # never-seen projects first
    looked = new_msgs = reminders = 0
    for pid in todo[:MAX_PROJECTS]:
        o, old = live[pid], prev.get(pid) or {}
        try: det = api('Projects/GetProject', {'id': pid})
        except urllib.error.HTTPError as e:
            if e.code in (400, 404): save(pid, {'opp': pid, 'name': o.get('name') or '', 'modified': o.get('modifiedDate') or '', 'at': NOW.isoformat(), 'none': True, 'items': [], 'counts': {}, 'req': {}}); continue
            print(f'::warning::parts for {o.get("name")}: D-Tools said {e.code}'); continue
        except Exception as e:
            print(f'::warning::parts for {o.get("name")}: {e}'); continue
        looked += 1
        items = items_of(det); first = (not old or old.get('none')) and str(o.get('modifiedDate') or '') < QUIET_BEFORE  # v14.41.0 a newly won project with a request already on it does send
        counts = {s: sum(i['qty'] for i in items if i['st'] == s) for s in ('unordered', 'requested', 'ordered', 'received')}; counts['total'] = sum(i['qty'] for i in items)
        oreq, req, fresh = old.get('req') or {}, {}, []
        for i in items:
            if i['st'] != 'requested': continue
            if i['id'] in oreq: req[i['id']] = oreq[i['id']]
            else:
                req[i['id']] = {'at': NOW.isoformat(), 'seeded': bool(first), 'reminded': bool(first)}  # first look: saved quietly, no Teams message
                if not first: fresh.append(i)
        doc = {'opp': pid, 'number': o.get('number') or det.get('number') or '', 'name': o.get('name') or '', 'client': o.get('clientName') or '', 'rep': o.get('owner') or det.get('salesperson') or '',
               'pm': det.get('projectManager') or '', 'location': str(det.get('fulfillmentLocation') or ''), 'region': region_of(det.get('fulfillmentLocation')), 'modified': o.get('modifiedDate') or '', 'at': NOW.isoformat(), 'items': items, 'counts': counts, 'req': req}
        save(pid, doc); prev[pid] = doc
        if fresh:
            noloc = [] if doc['region'] else ['No fulfillment location is set on this project in D-Tools, so this went to both of you. Which store is it for? Please set the location in D-Tools.']
            st = notify(tok, {'kind': 'partsReq', 'store': doc['region'], 'title': 'Parts requested: ' + (doc['number'] + ' ' if doc['number'] else '') + doc['name'],
                              'text': f"{len(fresh)} item{'s' if len(fresh) != 1 else ''} requested in D-Tools" + (f" · PM {doc['pm']}" if doc['pm'] else '') + (f" · Rep {doc['rep']}" if doc['rep'] else '') + '. Please order in D-Tools.',
                              'lines': noloc + [line(i) for i in fresh[:12]] + (['…and ' + str(len(fresh) - 12) + ' more'] if len(fresh) > 12 else [])})
            new_msgs += 1; print(f'::notice::parts requested on {doc["name"]}: {len(fresh)} item(s), Teams {st}')
    # reminders: still requested and unordered 2 business days after first seen (once per item)
    for pid, doc in prev.items():
        if pid not in live or not doc.get('req'): continue
        byid = {i.get('id'): i for i in (doc.get('items') or [])}; due = []
        for iid, r in doc['req'].items():
            if r.get('reminded') or iid not in byid or byid[iid].get('st') != 'requested': continue
            try: since = datetime.datetime.fromisoformat(str(r.get('at')))
            except Exception: continue
            if business_days(since, NOW) >= REMIND_DAYS: due.append(iid)
        if not due: continue
        st = notify(tok, {'kind': 'partsReq', 'store': str(doc.get('region') or ''), 'title': 'Still not ordered: ' + (str(doc.get('number') or '') + ' ' if doc.get('number') else '') + str(doc.get('name') or ''),
                          'text': f"{len(due)} item{'s' if len(due) != 1 else ''} requested {REMIND_DAYS}+ business days ago still show Unordered in D-Tools.",
                          'lines': [line(byid[i]) for i in due[:12]]})
        if st == 200:
            for iid in due: doc['req'][iid]['reminded'] = True
            fs.call('projectParts/' + pid, method='PATCH', body={'fields': {'req': to_fs(doc['req'])}}, params={'updateMask.fieldPaths': ['req']})
        reminders += 1
    print(f'parts requests: {len(live)} projects in delivery, {len(todo)} changed, {looked} read, {new_msgs} new-request message(s), {reminders} reminder(s)')

if __name__ == '__main__':
    main()
