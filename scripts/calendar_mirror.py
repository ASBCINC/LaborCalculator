#!/usr/bin/env python3
"""v13.0.0 Install Calendar mirror: ASBC Tools is the scheduling truth (nothing reads or writes D-Tools' calendar any more).

Rebuilds config/dtoolsEvents (the shared calendar copy that installers, the Jobs page, Outlook invites, Ramp tagging,
hold requests and the relay read) from the jobs scheduled IN ASBC Tools: one event per job per day, id 'q:<quote>:<date>'.
The doc keeps its old name so every reader keeps working.

Events that came from the last D-Tools import and have no job (company events, service calls on finished projects) are kept
as `legacy` until their day passes, so nothing disappears on switch-over day. Company holidays are kept as they are.
The calendar page rebuilds the same doc right away when Anthony schedules something; this run is the hourly backup.
Run: python3 scripts/calendar_mirror.py [--dry]   (env: FIREBASE_SA)
"""
import os, sys, json
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
sys.path.insert(0, os.path.dirname(__file__))
import fs

PT = ZoneInfo('America/Los_Angeles')
DRY = '--dry' in sys.argv

def deep(v):
    if v is None: return {'nullValue': None}
    if isinstance(v, bool): return {'booleanValue': v}
    if isinstance(v, int): return {'integerValue': str(v)}
    if isinstance(v, float): return {'doubleValue': v}
    if isinstance(v, dict): return {'mapValue': {'fields': {k: deep(x) for k, x in v.items()}}}
    if isinstance(v, (list, tuple)): return {'arrayValue': {'values': [deep(x) for x in v]}}
    return {'stringValue': str(v)}

def get(path):
    try: return fs.fields(fs.call(path))
    except fs.FirestoreError as e:
        if e.code == 404: return None
        raise

def build(quotes, users, old, today):
    lo = (datetime.fromisoformat(today) - timedelta(days=7)).date().isoformat()
    hi = (datetime.fromisoformat(today) + timedelta(days=120)).date().isoformat()
    name_of = lambda e: (users.get(e) or {}).get('name') or e
    events = []
    for qid, q in quotes:
        if q.get('isTemplate') or q.get('jobDeleted') or q.get('jobHidden') or q.get('status') not in ('won', 'scheduled', 'submitted', 'closed'): continue
        sc, pr, j = q.get('schedule') or {}, q.get('project') or {}, q.get('job') or {}
        techs = [t for t in (sc.get('techs') or []) if t]
        people = [name_of(t) for t in techs]
        label = pr.get('dtoolsProjectName') or q.get('label') or pr.get('customerName') or 'Job'
        done = 'Completed' if j.get('jobStatus') == 'Complete' and j.get('submittedAt') else ''
        for d in sorted(set(sc.get('dates') or [])):
            if not (lo <= d <= hi): continue
            w = (sc.get('times') or {}).get(d) or {}
            events.append({'id': f'q:{qid}:{d}', 'kind': 'event' if sc.get('calEvent') else 'job', 'job': qid, 'date': d,
                           'start': str(w.get('start') or sc.get('start') or '')[:5], 'end': str(w.get('end') or sc.get('end') or '')[:5],
                           'name': label, 'client': pr.get('dtoolsClientName') or '', 'number': pr.get('dtoolsOppNumber') or '',
                           'techs': techs, 'people': people, 'crew': people, 'desc': ' / '.join(sc.get('notes') or []),
                           'address': sc.get('address') or '', 'status': done, 'stage': '', 'source': 'asbc'})
    first = (old or {}).get('source') != 'asbc'
    keep = [dict(e, legacy=True) for e in (old or {}).get('events') or []
            if (e.get('date') or '') >= today and (e.get('legacy') or (first and not e.get('job') and not str(e.get('id') or '').startswith('q:')))]
    return events + keep

def main():
    if not os.environ.get('FIREBASE_SA'): print('FIREBASE_SA not set: skipped'); return
    today = datetime.now(timezone.utc).astimezone(PT).date().isoformat()
    users = (get('config/users') or {}).get('users') or {}
    old = get('config/dtoolsEvents') or {}
    quotes = [(fs.doc_id(d), fs.fields(d)) for d in fs.list_docs('quotes')]
    events = build(quotes, users, old, today)
    legacy = sum(1 for e in events if e.get('legacy'))
    print(f'calendar mirror: {len(events) - legacy} job days from ASBC Tools, {legacy} older D-Tools events kept until they pass')
    if DRY: print(json.dumps(events[:5], indent=1)); return
    body = {'fields': {'events': deep(events), 'at': deep(datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z')), 'source': deep('asbc')}}
    fs.call('config/dtoolsEvents', 'PATCH', body, params={'updateMask.fieldPaths': ['events', 'at', 'source']})
    # v14.1.0 the calendar collection: one doc per job (plus 'legacy'), written only when it changed; jobs no longer on the calendar removed
    want = {}
    for e in events:
        k = 'legacy' if e.get('legacy') or not e.get('job') else str(e['job'])
        want.setdefault(k, []).append(e)
    have = {fs.doc_id(d): fs.fields(d) for d in fs.list_docs('calendar')}
    now = datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z'); w = dl = 0
    for k, evs in want.items():
        if json.dumps((have.get(k) or {}).get('events'), sort_keys=True) == json.dumps(evs, sort_keys=True): continue
        fs.call('calendar/' + k, 'PATCH', {'fields': {'job': deep('' if k == 'legacy' else k), 'events': deep(evs), 'at': deep(now)}}); w += 1
    for k in have:
        if k not in want and k != '_meta': fs.call('calendar/' + k, 'DELETE'); dl += 1
    fs.call('calendar/_meta', 'PATCH', {'fields': {'at': deep(now), 'by': deep('calendar_mirror.py'), 'docs': deep(len(want))}})
    print(f'calendar collection: {w} written, {dl} removed, {len(want)} docs')
    try: backup_csv(events, users, quotes, today)
    except Exception as ex: print('::warning::calendar backup failed:', ex)

def backup_csv(events, users, quotes, today):
    # v14.2.0 once a day (first run after 8 PM Pacific): the next 90 days (and last 7) as a spreadsheet in SharePoint,
    # ASBC Projects > Documents > Calendar Backups > calendar-YYYY-MM-DD.csv, through the relay (/spfile -> SP_HOOK)
    import csv, io, base64, urllib.request
    lt = datetime.now(timezone.utc).astimezone(PT)
    if lt.hour < 20 or (get('config/calBackup') or {}).get('sent') == today: return
    hi = (datetime.fromisoformat(today) + timedelta(days=90)).date().isoformat()
    qmap = dict(quotes)
    rows = [['Date', 'Start', 'End', 'Project #', 'Project', 'Client', 'Crew', 'Visit', 'Address', 'Staged', 'Report', 'Notes', 'Source']]
    for e in sorted(events, key=lambda x: (x.get('date') or '', x.get('start') or '')):
        if (e.get('date') or '') > hi: continue
        q = qmap.get(e.get('job')) or {}; sc = q.get('schedule') or {}
        rows.append([e.get('date'), e.get('start'), e.get('end'), e.get('number'), e.get('name'), e.get('client'), ', '.join(e.get('people') or e.get('crew') or []),
                     sc.get('visit') or ('Warranty repair' if sc.get('kind') == 'followup' else ''), e.get('address'), 'yes' if (q.get('staged') or {}).get('all') else '',
                     'submitted' if (q.get('job') or {}).get('submittedAt') else '', e.get('desc'), 'older D-Tools event' if e.get('legacy') else 'ASBC Tools'])
    try:
        for d in fs.list_docs('pencils'):
            p = fs.fields(d)
            if p.get('status') != 'active' or (p.get('expires') or '') < datetime.now(timezone.utc).isoformat(): continue
            crew = ', '.join((users.get(t) or {}).get('name') or t for t in (p.get('techs') or [])) or (p.get('team') or '') + ' team'
            for dd in p.get('dates') or []: rows.append([dd, p.get('start'), p.get('end'), p.get('number'), p.get('name'), p.get('client'), crew, 'PENCILED IN (not booked)', '', '', '', p.get('note'), 'penciled by ' + (p.get('byName') or '')])
    except Exception as ex: print('pencils for backup:', ex)
    buf = io.StringIO(); csv.writer(buf).writerows([[('' if c is None else str(c)) for c in r] for r in rows])
    from daily_alerts import token
    tok = token()
    body = json.dumps({'folder': 'Calendar Backups', 'name': f'calendar-{today}.csv', 'content': base64.b64encode(buf.getvalue().encode('utf-8-sig')).decode()}).encode()
    req = urllib.request.Request('https://yellow-cloud-830a.a-ward-612.workers.dev/spfile', method='POST', data=body, headers={'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok, 'User-Agent': 'asbc-cal-backup'})
    with urllib.request.urlopen(req, timeout=60) as r: res = json.loads(r.read().decode() or '{}')
    print('calendar backup:', len(rows) - 1, 'rows ->', res)
    if res.get('ok'): fs.call('config/calBackup', 'PATCH', {'fields': {'sent': deep(today), 'rows': deep(len(rows) - 1)}}, params={'updateMask.fieldPaths': ['sent', 'rows']})

if __name__ == '__main__':
    main()
