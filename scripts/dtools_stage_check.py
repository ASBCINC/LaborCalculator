#!/usr/bin/env python3
"""Read-only D-Tools stage check.

Compares each submitted/closed job report's status with the live D-Tools project
stage (the same match the calculator's ASBC sync bookmark uses) and prints what
the sync would change. Changes nothing: no Firestore writes, no D-Tools writes.
"""
import json, os, sys, urllib.request, urllib.parse, unicodedata
sys.path.insert(0, os.path.dirname(__file__))
import fs

API_KEY = os.environ['DTS_API_KEY']
BASE = 'https://dtcloudapi.d-tools.cloud/api/v1'
# Public Basic Authorization header documented in the D-Tools Cloud API docs.
AUTH_BASIC = 'Basic RFRDbG91ZEFQSVVzZXI6MyNRdVkrMkR1QCV3Kk15JTU8Yi1aZzlV'
HEADERS = {'X-API-Key': API_KEY, 'Authorization': AUTH_BASIC, 'Accept': 'application/json'}

def fold(s):
    s = unicodedata.normalize('NFD', s or '')
    s = ''.join(ch for ch in s if unicodedata.category(ch) != 'Mn')
    return ' '.join(s.lower().split())

def stage_for(js):
    s = fold(js)
    if 'complete' in s: return 'Completed'
    if 'in progress' in s: return 'In Progress'
    if 'follow up' in s: return 'Delayed'
    if 'cancel' in s: return 'Delayed'
    return None

def http(url):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=60) as r:
        body = r.read().decode()
        return json.loads(body) if body else {}

def get_project(pid):
    for key in ('id', 'projectId'):
        try:
            r = http(f'{BASE}/Projects/GetProject?' + urllib.parse.urlencode({key: pid}))
            if isinstance(r, dict) and (r.get('id') or r.get('resources') is not None or r.get('project')):
                return r.get('project') if isinstance(r.get('project'), dict) else r
        except Exception:
            continue
    return None

def main():
    try:
        s = fs.fields(fs.call('config/sync'))
        print(f'sync stamp: lastRun {s.get("lastRun")} total {s.get("total")} changed {s.get("changed")} deleted {s.get("deleted")}')
    except Exception as e:
        print(f'sync stamp unavailable: {e}')

    links = {}
    try:
        with open(os.path.join(os.path.dirname(__file__), 'dtools_links.json')) as fh:
            links = json.load(fh).get('projects', {})
    except Exception:
        pass
    by_fold = {fold(k): v for k, v in links.items()}

    rows, counts = [], {'ok': 0, 'change': 0, 'lock': 0, 'nolink': 0, 'nomap': 0, 'notfound': 0}
    for d in fs.list_docs('quotes'):
        f = fs.fields(d)
        if f.get('isTemplate'): continue
        if (f.get('status') or 'draft') not in ('submitted', 'closed'): continue
        j = f.get('job') or {}
        js = (j.get('jobStatus') or '').strip()
        if not js: continue
        proj = f.get('project') or {}
        opp = str(proj.get('dtoolsOpportunityId') or '').strip()
        name = f.get('label') or proj.get('customerName') or fs.doc_id(d)
        expected = stage_for(js)
        if not expected:
            counts['nomap'] += 1
            rows.append(f'  SKIP   {name}: report status "{js}" has no stage mapping')
            continue
        p, src = (get_project(opp) if opp else None), 'link'
        if not p and not opp:
            hit = by_fold.get(fold(name))
            if hit:
                p, src = get_project(str(hit.get('num', ''))), 'name'
        if not p:
            counts['nolink' if not opp else 'notfound'] += 1
            rows.append(f'  MISS   {name}: report {js} -> {expected}; D-Tools project not found ({src})')
            continue
        stage = str(p.get('stage') or '')
        num = p.get('number') or p.get('projectNumber') or ''
        tag = f'{name} [{num}]' if num else name
        if fold(stage) == fold(expected):
            counts['ok'] += 1
            rows.append(f'  OK     {tag}: report {js} = stage "{stage}"')
        elif fold(stage) == 'completed':
            counts['lock'] += 1
            rows.append(f'  LOCK   {tag}: project already Completed; sync would not reopen (report {js})')
        else:
            counts['change'] += 1
            rows.append(f'  CHANGE {tag}: stage "{stage or "none"}" -> "{expected}" (report {js})')
            print(f'::warning::stage change pending: {tag}: {stage or "none"} -> {expected}')
    print('D-Tools stage check (read-only):')
    print('\n'.join(rows) if rows else '  (no job reports found)')
    c = counts
    print(f"totals: {c['ok']} match, {c['change']} would change, {c['lock']} completed-locked, "
          f"{c['notfound']} project not found, {c['nolink']} no D-Tools link, {c['nomap']} unmapped status")

if __name__ == '__main__':
    import traceback
    try:
        main()
    except fs.FirestoreError as e:
        print(f'::error::{e}')
        sys.exit(1)
    except Exception as e:
        traceback.print_exc()
        print(f'::error::{type(e).__name__}: {str(e)[:300]}')
        sys.exit(1)
