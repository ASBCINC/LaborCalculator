"""v11.52.0 Outlook invites for installs. Each install day in the next 30 days becomes a meeting invite from Anthony's Outlook
to the assigned installers (Power Automate flows, through the relay's {kind:'invite'}), with the address, client, window and a
link to the job. When the day, time, address or crew changes the old invite is cancelled and a new one sent; removed days are
cancelled. State: config/installInvites.json = {key: {id, sig, date}}; key q:<quote>:<date> or e:<D-Tools event id>.
At most 25 changes per run (the hourly sync catches up).
"""
import json, html
from datetime import datetime, date, timedelta, timezone
from zoneinfo import ZoneInfo
import fs
import daily_alerts as da

PT = ZoneInfo('America/Los_Angeles')
APP = 'https://asbcinc.github.io/LaborCalculator/'

def plus(hm, h):
    t = datetime.strptime(hm, '%H:%M') + timedelta(hours=h); return t.strftime('%H:%M')

def main():
    tok = da.token()
    today = datetime.now(PT).date(); last = today + timedelta(days=30)
    users = (da.get('config/users') or {}).get('users') or {}
    crew = {e: u for e, u in users.items() if u.get('role') == 'tech' or u.get('access') in ('installer', 'lead')}
    by_first = {}
    for e, u in crew.items(): by_first.setdefault(str(u.get('name') or '').split(' ')[0].lower(), e)
    want = {}
    qids = set()
    for d in fs.list_docs('quotes'):
        q = fs.fields(d); qid = fs.doc_id(d); sc = q.get('schedule') or {}; p = q.get('project') or {}
        if q.get('status') != 'scheduled' or q.get('jobDeleted') or q.get('isTemplate'): continue
        qids.add(qid)
        techs = sorted(str(t).lower() for t in sc.get('techs') or [] if str(t).lower() in crew)
        times = sc.get('times') or {}
        for day in sc.get('dates') or []:
            if not (today.isoformat() <= day <= last.isoformat()): continue
            w = times.get(day) or (sc if not times else {})
            st, en = str(w.get('start') or '')[:5], str(w.get('end') or '')[:5]
            if not techs or not st: continue
            c = p.get('clientContact') or {}
            want['q:%s:%s' % (qid, day)] = {'date': day, 'start': st, 'end': en or plus(st, 2), 'attendees': techs, 'title': p.get('dtoolsProjectName') or q.get('label') or 'Install',
                'client': p.get('dtoolsClientName') or c.get('name') or '', 'phone': c.get('phone') or '', 'address': sc.get('address') or '', 'notes': ' / '.join(sc.get('notes') or []),
                'url': APP + 'jobs.html?quote=' + qid}
    for e in (da.get('config/dtoolsEvents') or {}).get('events') or []:
        day = e.get('date') or ''
        if e.get('kind') == 'event' or (e.get('job') and e.get('job') in qids) or not (today.isoformat() <= day <= last.isoformat()) or not e.get('start'): continue
        att = sorted({by_first[str(n).split(' ')[0].lower()] for n in e.get('people') or [] if str(n).split(' ')[0].lower() in by_first})
        if not att: continue
        want['e:%s' % e.get('id')] = {'date': day, 'start': str(e['start'])[:5], 'end': str(e.get('end') or '')[:5] or plus(str(e['start'])[:5], 2), 'attendees': att, 'title': e.get('name') or 'Install',
            'client': e.get('client') or '', 'phone': '', 'address': e.get('address') or '', 'notes': e.get('desc') or '', 'url': APP + 'calendar.html?date=' + day}
    doc = da.get('config/installInvites') or {}
    try: have = json.loads(doc.get('json') or '{}')
    except Exception: have = {}
    sig = lambda w: '|'.join([w['date'], w['start'], w['end'], w['address'], ','.join(w['attendees']), w['title']])
    ops, changed = 0, False
    for k, h in list(have.items()):
        if h.get('date', '') < today.isoformat(): have.pop(k); changed = True; continue
        if k not in want or want[k] and sig(want[k]) != h.get('sig'):
            if ops >= 25: break
            if h.get('id'): da.notify(tok, {'kind': 'invite', 'action': 'delete', 'id': h['id']}); ops += 1
            have.pop(k); changed = True; print('  cancelled', k)
    for k, w in want.items():
        if k in have or ops >= 25: continue
        body = ('<p><b>%s</b></p><p>Arrive: %s – %s<br>Address: %s<br>Client: %s %s</p>%s<p><a href="%s">Open in ASBC Tools</a></p>' % (
            html.escape(w['title']), w['start'], w['end'], html.escape(w['address']), html.escape(w['client']), html.escape(w['phone']),
            ('<p>Notes: %s</p>' % html.escape(w['notes'][:600])) if w['notes'] else '', w['url']))
        r = da.notify_json(tok, {'kind': 'invite', 'action': 'create', 'subject': 'Install: ' + w['title'] + (' (' + w['client'] + ')' if w['client'] else ''),
            'start': w['date'] + 'T' + w['start'] + ':00', 'end': w['date'] + 'T' + w['end'] + ':00', 'location': w['address'], 'body': body, 'attendees': w['attendees']})
        ops += 1
        if r and r.get('ok'): have[k] = {'id': r.get('id', ''), 'sig': sig(w), 'date': w['date']}; changed = True; print('  invited', k, w['attendees'])
        else: print('  invite failed', k, r)
    if changed: da.setf('config/installInvites', {'json': json.dumps(have), 'at': datetime.now(timezone.utc).isoformat()})
    print('invites:', len(have), 'on file,', ops, 'changes')

if __name__ == '__main__':
    main()
