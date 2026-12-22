#!/usr/bin/env python3
"""v8.28.0: admin pipeline data for pipeline.html.

Runs in the "Sync D-Tools opportunities" workflow right after sync_opportunities.py.
Reads D-Tools (projects where Anthony Ward is PM, their payments and change orders, and the open
opportunities he is a resource on) and writes ONE Firestore doc, pipeline/data, field `json`.
The Firestore rules let only admins read pipeline/**; only this service account writes it.

Each project / opportunity carries its own activity feed, built here from what changed since the
last run: stage changes, contract value changes, change orders created or changing state, payments
received, newly assigned work, and installer job reports (from jobs.json, written by the sync step
before this one). Detail calls (GetProject, GetChangeOrders, GetOpportunity) only happen for records
whose modifiedDate changed, so a quiet run costs one D-Tools list call per type and one Firestore read.
"""
import re
import json, os, sys, time, datetime, urllib.request, urllib.parse
sys.path.insert(0, os.path.dirname(__file__))
import fs

PM = 'Anthony Ward'
API_KEY = os.environ['DTS_API_KEY']
BASE = 'https://dtcloudapi.d-tools.cloud/api/v1'

def file_list(d):
    # v9.4.0: all attached files (proposal PDFs first), name + public url
    fs = [f for f in (d.get('files') or []) if f.get('url')]
    fs.sort(key=lambda f: (0 if str(f.get('name') or '').lower().endswith('.pdf') else 1, 0 if 'accepted' in str(f.get('name') or '').lower() else 1, str(f.get('name') or '')))
    return [{'name': f.get('name') or 'File', 'url': f['url']} for f in fs[:15]]
AUTH_BASIC = 'Basic RFRDbG91ZEFQSVVzZXI6MyNRdVkrMkR1QCV3Kk15JTU8Yi1aZzlV'  # public header from the D-Tools API docs
HEADERS = {'X-API-Key': API_KEY, 'Authorization': AUTH_BASIC, 'Accept': 'application/json'}
FEED_MAX, OPP_DETAIL_CAP = 30, 150
NOW = datetime.datetime.utcnow().strftime('%Y-%m-%dT%H:%M:%SZ')
calls = 0

def api(path, params):
    global calls
    calls += 1
    time.sleep(0.55)  # D-Tools allows 120 calls/minute, shared by every integration
    url = f'{BASE}/{path}?' + urllib.parse.urlencode(params, doseq=True)
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=60) as r:
        body = r.read().decode()
        return json.loads(body) if body else {}

def labor_q(items):
    """v10.9.0 quoted labor from Anthony's labor SKUs (QTY = hours): Installation Service (INSTALL_SERVICE), Programming (SRV-PROG)."""
    def hours(code):
        t = 0.0
        for i in (items or []):
            txt = ' '.join(str(i.get(k) or '') for k in ('name', 'shortName', 'partNumber', 'model')).upper()
            if code in txt and not (i.get('isOptional') and not i.get('isOptionalRecommended')):
                t += float(i.get('quantity') or 0) * float(i.get('unitLaborTime') or 3600) / 3600
        return round(t, 2)
    # older proposals (being phased out): a "Labor (Flat Rate)" allowance in dollars -> estimated hours at $200/hr (Anthony, Nov 25)
    flat = 0.0
    for i in (items or []):
        nm = ' '.join(str(i.get(k) or '') for k in ('name', 'shortName')).upper()
        pn = {str(i.get('partNumber') or '').strip().upper(), str(i.get('model') or '').strip().upper()}
        old_line = i.get('allowanceType') == 'Labor' or 'FLAT RATE' in nm or bool(pn & {'INSTALLATION', 'INSTALL'})  # "Labor (Flat Rate)", "Bang & Olufsen Installation" (part # Installation)
        if old_line and 'SUPPLIES' not in str(i.get('category') or '').upper() and 'INSTALL_SERVICE' not in nm and 'SRV-PROG' not in nm and not (i.get('isOptional') and not i.get('isOptionalRecommended')):
            flat += float(i.get('quantity') or 1) * float(i.get('unitPrice') or 0) / 200
    return {'install': hours('INSTALL_SERVICE'), 'prog': hours('SRV-PROG'), 'flat': round(flat, 2), 'v': 3}

def utc(s):
    """D-Tools dates come without a zone and are UTC."""
    if not s: return None
    s = str(s)
    return s if s.endswith('Z') or '+' in s[10:] else s.split('.')[0] + 'Z'

def money(v):
    try: return round(float(v or 0), 2)
    except Exception: return 0.0

def push(rec, kind, text, link=None):
    ev = {'at': NOW, 'kind': kind, 'text': text[:240]}
    if link: ev['link'] = link
    rec.setdefault('feed', []).append(ev)
    rec['feed'] = rec['feed'][-FEED_MAX:]

def load_prev():
    try:
        d = fs.call('pipeline/data')
        return json.loads(fs.plain(d['fields']['json'])) if d.get('fields', {}).get('json') else {}
    except fs.FirestoreError as e:
        if e.code == 404: return {}
        raise

def run_query(body):
    headers, extra = fs._auth()
    url = fs.ROOT + ':runQuery' + ('?' + urllib.parse.urlencode(extra) if extra else '')
    req = urllib.request.Request(url, method='POST', headers={**headers, 'Content-Type': 'application/json'}, data=json.dumps(body).encode())
    with urllib.request.urlopen(req, timeout=60) as r:
        return [x['document'] for x in json.loads(r.read().decode()) if 'document' in x]

def site_address(d):
    """v14.3.1 the project's site address from GetProject (official API), one line: '123 Main St, Suite 4, Goleta, CA 93117'."""
    a = d.get('siteAddress') or {}
    line = ', '.join(x.strip() for x in (a.get('addressLine1'), a.get('addressLine2'), a.get('city')) if x and str(x).strip())
    tail = ' '.join(x.strip() for x in (a.get('state'), a.get('postalCode')) if x and str(x).strip())
    return (line + (', ' + tail if tail else '')).strip(', ')

def client_contact(d):
    """v10.9.8 the client's primary contact: name + best number (mobile first) for the techs; v11.47.0 + email for the
    appointment email (v: 2 marks the new shape so older entries are refreshed once). Nothing else is copied."""
    def mail(x):
        for k, v in (x or {}).items():
            if 'email' in str(k).lower() and isinstance(v, str) and '@' in v: return v.strip()
        return ''
    cs = [c for c in (d.get('contacts') or []) if c.get('isActive', True) is not False]
    c = next((c for c in cs if c.get('isPrimary') and (c.get('mobile') or c.get('phone'))), None) or next((c for c in cs if c.get('mobile') or c.get('phone')), None) \
        or next((c for c in cs if mail(c)), None)
    em = mail(c) or next((mail(x) for x in cs if x.get('isPrimary') and mail(x)), '') or next((mail(x) for x in cs if mail(x)), '') or mail(d.get('client')) or ''
    if not c and not em: return {'v': 2}
    name = (((c or {}).get('name') or ' '.join(x for x in ((c or {}).get('firstName'), (c or {}).get('lastName')) if x)) or '').strip()
    return {'v': 2, 'name': name, 'phone': ((c or {}).get('mobile') or (c or {}).get('phone') or '').strip(), 'email': em}

def to_fs(v):
    """plain Python -> Firestore REST value (maps and lists too)"""
    if v is None: return {'nullValue': None}
    if isinstance(v, bool): return {'booleanValue': v}
    if isinstance(v, int): return {'integerValue': str(v)}
    if isinstance(v, float): return {'doubleValue': v}
    if isinstance(v, dict): return {'mapValue': {'fields': {k: to_fs(x) for k, x in v.items()}}}
    if isinstance(v, (list, tuple)): return {'arrayValue': {'values': [to_fs(x) for x in v]}}
    return {'stringValue': str(v)}

def job_parts(d):
    """product checklist + readiness for a job, same shape the calendar import writes (v10.0.0 / v10.5.0 rules)"""
    prods = [i for i in (d.get('items') or []) if i.get('type') == 'Product' and not i.get('isClientSupplied') and str(i.get('category') or '') != 'Installation Supplies' and not str(i.get('partNumber') or '').upper().startswith('INSTALL')]
    ready = lambda i: str(i.get('installStatus') or '').lower() in ('staged', 'delivered', 'installed')
    q = lambda i: int(i.get('quantity') or 1)
    nm = lambda i: i.get('model') or i.get('name') or 'Item'
    # v13.6.0 (v: 2) every product line with its D-Tools item id, room, install and order status, straight from the project
    # (official API GetProject): the techs' parts list works without a D-Tools task. Item ids key the techs' marks (partMarks).
    locs = {l.get('id'): l.get('fullName') or l.get('name') or '' for l in (d.get('locations') or [])}
    return {'v': 2, 'total': sum(q(i) for i in prods), 'ready': sum(q(i) for i in prods if ready(i)),
            'notReady': [nm(i) + (' ×' + str(q(i)) if q(i) > 1 else '') for i in prods if not ready(i)][:10],
            'items': [{'id': str(i.get('id') or ''), 'name': nm(i), 'qty': q(i), 'loc': locs.get(i.get('locationId'), ''), 'install': i.get('installStatus') or '',
                       'order': i.get('orderStatus') or '', 'brand': i.get('brand') or ''} for i in prods][:200]}

def jobs_parts(projects):
    """v13.6.0 copy each project's parts (pipeline rec['parts'], from GetProject) onto its open jobs: quote.parts {v, total, ready, notReady, items}."""
    norm = lambda s: re.sub(r'\s+', ' ', str(s or '')).strip().lower()
    by_id = {pid: r for pid, r in projects.items() if (r.get('parts') or {}).get('v') == 2 or r.get('siteAddress')}
    by_name = {norm(r.get('name')): r for r in by_id.values()}
    done = 0
    for d in fs.list_docs('quotes'):
        f = fs.fields(d); pr = f.get('project') or {}
        if f.get('isTemplate') or f.get('jobDeleted') or f.get('status') not in ('won', 'scheduled', 'submitted'): continue
        r = by_id.get(pr.get('dtoolsOpportunityId')) or by_name.get(norm(pr.get('dtoolsProjectName') or f.get('label')))
        if not r: continue
        p = r.get('parts') or {}; new = {'v': 2, 'total': p.get('total', 0), 'ready': p.get('ready', 0), 'items': p.get('items') or [],
                               'notReady': [x.get('name', '') + (' ×' + str(x['qty']) if (x.get('qty') or 0) > 1 else '') if isinstance(x, dict) else str(x) for x in (p.get('notReady') or [])][:10]}
        fields, mask, addr = {}, [], r.get('siteAddress') or ''
        if p.get('v') == 2 and json.dumps(new, sort_keys=True) != json.dumps(f.get('parts'), sort_keys=True): fields['parts'] = to_fs(new); mask.append('parts')
        proj = {}
        if addr and pr.get('siteAddress') != addr: proj['siteAddress'] = addr
        if r.get('files') is not None and json.dumps(r.get('files'), sort_keys=True) != json.dumps(pr.get('files'), sort_keys=True): proj['files'] = r.get('files') or []   # v14.3.2 files + proposal on every open job
        if r.get('proposalPdf') and r.get('proposalPdf') != pr.get('proposalPdf'): proj['proposalPdf'] = r['proposalPdf']
        if r.get('name') and not pr.get('dtoolsProjectName'): proj['dtoolsProjectName'] = r['name']
        if proj: fields['project'] = to_fs(proj); mask += ['project.' + k for k in proj]
        if addr and not (f.get('schedule') or {}).get('address'): fields['schedule'] = to_fs({'address': addr}); mask.append('schedule.address')   # v14.3.1 only when empty
        if not mask: continue
        fs.call('quotes/' + fs.doc_id(d), method='PATCH', body={'fields': fields}, params={'updateMask.fieldPaths': mask}); done += 1
    print(f'::notice::parts copied to {done} job(s)')

def other_jobs_labor():
    """v13.1.1: also jobs made by "Schedule job" (counted asbc-schedule). v10.9.4 jobs the D-Tools calendar created for projects Anthony is NOT the PM on (not in the pipeline):
    quoted labor, rep, D-Tools id, files / proposal PDF and the product checklist, refreshed when the project changes."""
    docs = run_query({'structuredQuery': {'from': [{'collectionId': 'quotes'}], 'where': {'fieldFilter': {'field': {'fieldPath': 'counted'}, 'op': 'IN', 'value': {'arrayValue': {'values': [{'stringValue': 'dtools-schedule'}, {'stringValue': 'asbc-schedule'}]}}}}, 'limit': 200}})
    done = 0
    for d in docs:
        f = fs.fields(d)
        if f.get('status') not in ('scheduled', 'submitted') or done >= 15: continue
        pr = f.get('project') or {}
        name, number = pr.get('dtoolsProjectName') or f.get('label') or '', pr.get('dtoolsOppNumber') or ''
        if not name: continue
        res = api('Projects/GetProjects', {'search': number or name, 'includeArchived': 'false', 'page': 1, 'pageSize': 10}); done += 1
        hit = next((p for p in (res.get('projects') or []) if p.get('name') == name or (number and p.get('number') == number)), None)
        if not hit:
            print(f'::warning::details for {name}: project not found by D-Tools search'); continue
        if f.get('dtoolsModified') == hit.get('modifiedDate') and 'siteAddress' in pr and (f.get('parts') or {}).get('v') == 2 and (f.get('dtoolsLabor') or {}).get('v') == 3 and (pr.get('clientContact') or {}).get('v') == 2: continue  # nothing changed in D-Tools
        det = api('Projects/GetProject', {'id': hit['id']})
        files = file_list(det)
        pdfs = [x for x in files if str(x.get('name') or '').lower().endswith('.pdf')]
        proj = {'files': files, 'proposalPdf': pdfs[0]['url'] if pdfs else '', 'dtoolsOpportunityId': hit['id'], 'clientContact': client_contact(det), 'siteAddress': site_address(det)}
        if det.get('salesperson') and not pr.get('salesManagerName'): proj['salesManagerName'] = det['salesperson']
        fields = {'dtoolsLabor': to_fs(labor_q(det.get('items'))), 'dtoolsLaborAt': {'timestampValue': NOW}, 'dtoolsModified': to_fs(hit.get('modifiedDate')),
                  'project': to_fs(proj)}
        mask = ['dtoolsLabor', 'dtoolsLaborAt', 'dtoolsModified'] + ['project.' + k for k in proj]
        if det.get('items') is not None: fields['parts'] = to_fs(job_parts(det)); mask.append('parts')
        if proj['siteAddress'] and not (f.get('schedule') or {}).get('address'):   # v14.3.1 never overwrite an address someone typed in
            fields['schedule'] = to_fs({'address': proj['siteAddress']}); mask.append('schedule.address')
        fs.call('quotes/' + fs.doc_id(d), method='PATCH', body={'fields': fields}, params={'updateMask.fieldPaths': mask})
        print(f'::notice::details for {name}: {len(files)} files, labor {labor_q(det.get("items"))}')

def main():
    prev = load_prev()
    first = not prev
    seed = json.load(open(os.path.join(os.path.dirname(__file__), 'dtools_links.json')))
    tenant = seed.get('tenant')
    link_of = lambda num: f'https://d-tools.cloud/?payload=null&tenantId={tenant}&RedirectToEntity=Project&RedirectToId={num}' if num else 'https://d-tools.cloud/'

    # ---------- projects (Anthony is the PM) ----------
    res = api('Projects/GetProjects', {'projectManagers': PM, 'includeArchived': 'false', 'page': 1, 'pageSize': 100})
    lite = res.get('projects') or []
    pprev = prev.get('projects') or {}
    projects = {}
    for p in lite:
        pid, old = p['id'], pprev.get(p['id']) or {}
        rec = dict(old)
        s = (seed['projects'].get(p.get('name')) or {})
        rec.update({'id': pid, 'name': p.get('name'), 'number': p.get('number'), 'client': p.get('clientName'),
                    'stage': p.get('stage'), 'stageGroup': p.get('stageGroup'), 'priority': p.get('priority'),
                    'price': money(p.get('price')), 'modified': utc(p.get('modifiedDate')), 'created': utc(p.get('createdDate')),
                    'num': rec.get('num') or s.get('num')})
        rec['url'] = link_of(rec.get('num'))
        if not old:
            rec['stageAt'] = s.get('stageAt') or utc(p.get('modifiedDate'))
            if not first: push(rec, 'new', f"Project assigned to you ({p.get('stage')})", rec['url'])
        else:
            if old.get('stage') != p.get('stage'):
                rec['stageAt'] = NOW
                push(rec, 'stage', f"Stage: {old.get('stage') or '—'} → {p.get('stage')}")
            if old.get('price') is not None and abs(money(old.get('price')) - rec['price']) >= 0.01:
                push(rec, 'value', f"Contract value ${old['price']:,.2f} → ${rec['price']:,.2f}")
        if not old or old.get('modified') != rec['modified'] or not old.get('detailAt') or 'parts' not in old or 'files' not in old or (old.get('parts') or {}).get('rule') != 'staged' or (old.get('laborQ') or {}).get('v') != 3 or (old.get('clientContact') or {}).get('v') != 2 or (old.get('parts') or {}).get('v') != 2 or 'siteAddress' not in old:  # v13.6.0 parts with rooms + ids, v14.3.1 site address  # v11.47.3 + client email  # v9.3.0/9.4.0: one-time refetch for parts, proposal PDF, all files
            try:
                d = api('Projects/GetProject', {'id': pid})
                rec.update({'rep': d.get('salesperson'), 'start': utc(d.get('startDate')), 'end': utc(d.get('endDate')),
                            'won': utc(d.get('opportunityWonDate'))})
                pays = [{'name': x.get('name') or 'Payment', 'amount': money(x.get('totalAmount') or x.get('amount')),
                         'paid': money(x.get('paidAmount')), 'status': x.get('status') or '', 'due': utc(x.get('dueDate')),
                         'paidDate': utc(x.get('paidDate'))} for x in (d.get('payments') or [])]
                oldpaid = {x['name']: x.get('paid', 0) for x in (old.get('payments') or [])}
                if old:
                    for x in pays:
                        gain = x['paid'] - oldpaid.get(x['name'], 0)
                        if gain >= 0.01: push(rec, 'payment', f"Payment received: {x['name']} ${gain:,.2f}")
                rec['payments'] = pays
                # v9.3.0: proposal PDF (D-Tools project files) and parts readiness (product items' order/install status)
                pdfs = [f for f in (d.get('files') or []) if str(f.get('name') or '').lower().endswith('.pdf') and f.get('url')]
                pdfs.sort(key=lambda f: (0 if 'accepted' in f['name'].lower() else 1, 0 if re.search(r'\bQ-\d+', f['name']) else 1))
                rec['pdfs'] = [{'name': f['name'], 'url': f['url']} for f in pdfs[:6]]
                rec['proposalPdf'] = rec['pdfs'][0]['url'] if rec['pdfs'] else None
                rec['files'] = file_list(d)  # v9.4.0: every file attached to the project/opportunity
                rec['siteAddress'] = site_address(d)  # v14.3.1
                prods = [i for i in (d.get('items') or []) if i.get('type') == 'Product' and not i.get('isClientSupplied') and str(i.get('category') or '') != 'Installation Supplies' and not str(i.get('partNumber') or '').upper().startswith('INSTALL')]  # v9.3.1: skip materials/consumables fee lines
                ready = lambda i: str(i.get('installStatus') or '').lower() in ('staged', 'delivered', 'installed')  # v10.5.0 ready = set to Staged (or later) in D-Tools; In Stock alone isn't staged
                rec['parts'] = {'rule': 'staged', 'total': sum(int(i.get('quantity') or 1) for i in prods), 'ready': sum(int(i.get('quantity') or 1) for i in prods if ready(i)), 'known': bool(d.get('items') is not None),
                                'notReady': [{'name': i.get('model') or i.get('name') or 'Item', 'qty': i.get('quantity') or 1, 'order': i.get('orderStatus') or '', 'install': i.get('installStatus') or ''} for i in prods if not ready(i)][:10],
                                'names': [i.get('model') or i.get('name') or '' for i in prods][:20],
                                # v10.0.0 / v13.6.0: every product line (id, room, install + order status), for the techs' parts list
                                'v': 2, 'items': job_parts(d)['items'],
                                # v9.9.0: products not yet set to Staged (or later) in D-Tools, for the rep's 2-day warning
                                'notStaged': [{'name': i.get('model') or i.get('name') or 'Item', 'qty': i.get('quantity') or 1, 'install': i.get('installStatus') or ''} for i in prods if str(i.get('installStatus') or '').lower() not in ('staged', 'delivered', 'installed')][:15]}
                rec['laborQ'] = labor_q(d.get('items'))  # v10.9.0
                rec['clientContact'] = client_contact(d)  # v10.9.8
                rec['paid'] = round(sum(x['paid'] for x in pays), 2)
                cos = api('ChangeOrders/GetChangeOrders', {'projectId': pid})
                cos = cos if isinstance(cos, list) else (cos.get('changeOrders') or [])
                cos = [{'id': c.get('id'), 'number': f"CO-{c.get('number')}" if c.get('number') is not None else (c.get('number2') or 'CO'),
                        'name': c.get('name') or '', 'state': c.get('state') or c.get('systemState') or '', 'price': money(c.get('price'))} for c in cos]
                oldco = {c['id']: c.get('state') for c in (old.get('cos') or [])}
                if old:
                    for c in cos:
                        if c['id'] not in oldco: push(rec, 'co', f"Change order {c['number']} created: {c['name']} (${c['price']:,.2f}, {c['state']})")
                        elif oldco[c['id']] != c['state']: push(rec, 'co', f"Change order {c['number']} {c['name']}: {oldco[c['id']]} → {c['state']}")
                rec['cos'] = cos
                rec['detailAt'] = NOW
            except Exception as e:
                print(f'::warning::project detail {p.get("name")}: {e}')
        projects[pid] = rec

    # ---------- opportunities Anthony is a resource on ----------
    oprev, checked = prev.get('opps') or {}, dict(prev.get('oppChecked') or {})
    opps_all, page = [], 1
    while page < 40:
        r = api('Opportunities/GetOpportunities', {'includeArchived': 'false', 'page': page, 'pageSize': 200})
        batch = r if isinstance(r, list) else (r.get('opportunities') or [])
        new = [o for o in batch if o['id'] not in {x['id'] for x in opps_all}]
        opps_all += new
        if len(batch) < 200 or not new: break
        page += 1
    open_opps = [o for o in opps_all if not o.get('isArchived') and (o.get('systemState') or 'Open') in ('Open', 'On Hold', 'New')]
    opps, detail_calls = {}, 0
    for o in open_opps:
        oid, old, mod = o['id'], oprev.get(o['id']), utc(o.get('modifiedDate'))
        if checked.get(oid) == mod:
            if not old: continue
            mine = True; d = None
        else:
            if detail_calls >= OPP_DETAIL_CAP: 
                if old: opps[oid] = old
                continue
            detail_calls += 1
            try: d = api('Opportunities/GetOpportunity', {'id': oid})
            except Exception as e:
                print(f'::warning::opportunity {o.get("name")}: {e}'); continue
            names = {(x.get('name') or f"{x.get('firstName') or ''} {x.get('lastName') or ''}").strip().lower() for x in (d.get('resources') or [])}
            mine = PM.lower() in names
            checked[oid] = mod
            if not mine: continue
            if d and d.get('files') is not None: o['_files'] = file_list(d)
        rec = dict(old or {})
        src = d or o
        rec.update({'id': oid, 'name': o.get('name'), 'number': o.get('number'), 'client': o.get('clientName'),
                    'stage': o.get('stage'), 'stageGroup': o.get('stageGroup'), 'owner': o.get('owner'),
                    'total': money(o.get('total') or o.get('price')), 'probability': src.get('probability'),
                    'estClose': utc(src.get('estimatedCloseDate')), 'modified': mod})
        if not old:
            rec['stageAt'] = mod
            if not first: push(rec, 'new', f"Opportunity added with you as a resource ({o.get('stage')})")
        elif old.get('stage') != o.get('stage'):
            rec['stageAt'] = NOW
            push(rec, 'stage', f"Stage: {old.get('stage') or '—'} → {o.get('stage')}")
        if o.get('_files') is not None: rec['files'] = o['_files']
        opps[oid] = rec
    live = {o['id'] for o in open_opps}
    checked = {k: v for k, v in checked.items() if k in live}

    # ---------- installer job reports -> that project's feed ----------
    try:
        subs = json.load(open('jobs.json', encoding='utf-8')).get('submissions') or []
    except Exception:
        subs = []
    for sub in subs:
        rec = projects.get(sub.get('dtoolsId')) or opps.get(sub.get('dtoolsId'))
        if not rec: continue
        keys = rec.setdefault('jobKeys', [])
        if sub['key'] in keys: continue
        keys.append(sub['key']); rec['jobKeys'] = keys[-40:]
        work = (sub.get('work') or '').replace('\n', ' ').strip()
        push(rec, 'job', f"Job report ({sub.get('jobStatus') or 'no status'}) by {sub.get('submittedBy') or 'tech'}: {work[:140]}", sub.get('link'))

    # v13.6.0 the D-Tools parts list onto every open job of Anthony's projects (the retired calendar import used to copy it)
    try: jobs_parts(projects)
    except Exception as e: print(f'::warning::parts for jobs: {e}')
    # v10.9.0 jobs the D-Tools calendar created for projects Anthony is NOT the PM on: fetch their quoted labor once
    try: other_jobs_labor()
    except Exception as e: print(f'::warning::labor for other jobs: {e}')
    data = {'projects': projects, 'opps': opps, 'oppChecked': checked}
    if json.dumps(data, sort_keys=True) == json.dumps({k: prev.get(k) for k in data}, sort_keys=True):
        print(f'::notice::Pipeline unchanged ({len(projects)} projects, {len(opps)} opportunities, {calls} D-Tools calls)'); return
    data['generatedAt'] = NOW
    fs.call('pipeline/data', method='PATCH', body={'fields': {'json': fs.typed(json.dumps(data, ensure_ascii=False)), 'updatedAt': {'timestampValue': NOW}}})
    print(f'::notice::Pipeline updated: {len(projects)} projects, {len(opps)} opportunities, {calls} D-Tools calls')

if __name__ == '__main__':
    try:
        main()
    except fs.FirestoreError as e:
        print(f'::warning::Pipeline sync skipped: {e}'); sys.exit(0 if e.code == 429 else 1)
