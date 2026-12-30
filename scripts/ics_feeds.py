"""v11.28.0 Outlook calendar feeds ("Add to Outlook" on the Store and Install Calendars).

For everyone who made a link (icsTokens/{email} = {token}), builds an iCalendar file with:
  - their Store Calendar shifts (shifts, email == them)
  - their approved time off (shiftRequests kind 'off', status 'approved') as all-day Vacation / Sick
  - installs they're on (schedule.techs) or sold (project.salesManagerName == their name)
v14.41.0 icsTokens/{email}.scope 'all' = the whole Install Calendar instead of only their own installs: every job, pending requests,
penciled-in dates, days off and the older D-Tools events. People taken off the User Roles list lose their feed.
from 30 days back on, and writes it to icsFeeds/{token} {ics, email, updatedAt}. The relay serves it at /ics/{token}.ics.
Only writes when a feed changed; removes feeds whose token was replaced. Runs in the hourly sync workflow.
"""
import json, os, re, sys, unicodedata
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
import fs

PT = ZoneInfo('America/Los_Angeles')
OWNER = 'a.ward@asbc.us'  # same as firestore.rules isOwner()
TEAMS = {'SF': ('joseph', 'eugene'), 'LA': ('ivan', 'mina')}
APP = 'https://asbcinc.github.io/LaborCalculator/'
VTZ = ['BEGIN:VTIMEZONE', 'TZID:America/Los_Angeles',
       'BEGIN:DAYLIGHT', 'TZOFFSETFROM:-0800', 'TZOFFSETTO:-0700', 'TZNAME:PDT', 'DTSTART:19700308T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU', 'END:DAYLIGHT',
       'BEGIN:STANDARD', 'TZOFFSETFROM:-0700', 'TZOFFSETTO:-0800', 'TZNAME:PST', 'DTSTART:19701101T020000', 'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU', 'END:STANDARD',
       'END:VTIMEZONE']

def fold(s):
    s = unicodedata.normalize('NFD', str(s or ''))
    return re.sub(r'\s+', ' ', ''.join(ch for ch in s if not unicodedata.combining(ch)).lower()).strip()

def txt(s):
    return str(s or '').replace('\\', '\\\\').replace(';', '\\;').replace(',', '\\,').replace('\r', '').replace('\n', '\\n')

def line(s):  # fold at 73 bytes per RFC 5545
    b, out = s.encode('utf-8'), []
    while len(b) > 73:
        cut = 73
        while cut > 0 and (b[cut] & 0xC0) == 0x80: cut -= 1
        out.append(b[:cut].decode('utf-8')); b = b' ' + b[cut:]
    out.append(b.decode('utf-8'))
    return '\r\n'.join(out)

def dt(d, t):
    return d.replace('-', '') + 'T' + (t or '00:00').replace(':', '')[:4].ljust(4, '0') + '00'

def nextday(d):
    return (datetime.strptime(d, '%Y-%m-%d') + timedelta(days=1)).strftime('%Y%m%d')

def first(s): return re.split(r'[\s@.]+', str(s or '').strip())[0].lower()

def team_of(names):
    t = [k for k, m in TEAMS.items() if any(first(n) in m for n in names)]
    return '+'.join(t)

def event(uid, summary, start=None, end=None, day=None, location='', desc='', url='', free=False):
    ev = ['BEGIN:VEVENT', 'UID:' + uid + '@asbc-tools', 'DTSTAMP:' + STAMP]
    if day: ev += ['DTSTART;VALUE=DATE:' + day.replace('-', ''), 'DTEND;VALUE=DATE:' + nextday(day)]
    else: ev += ['DTSTART;TZID=America/Los_Angeles:' + start, 'DTEND;TZID=America/Los_Angeles:' + end]
    ev.append('SUMMARY:' + txt(summary))
    if location: ev.append('LOCATION:' + txt(location))
    if desc: ev.append('DESCRIPTION:' + txt(desc))
    if url: ev.append('URL:' + url)
    if free: ev.append('TRANSP:TRANSPARENT')
    return ev + ['END:VEVENT']

def timed(uid, title, d, start, end, **k):
    s, e = str(start or '')[:5], str(end or '')[:5]
    if s and e and e > s: return event(uid, title, dt(d, s), dt(d, e), **k)
    return event(uid, title, day=d, **k)

def whole_calendar(jobs, users, since, now):
    """v14.41.0 everything on the Install Calendar except the jobs themselves (main adds those): a list of event lines."""
    evs, cal = [], APP + 'calendar.html'
    who = lambda t: (users.get(str(t).lower()) or {}).get('name') or str(t)
    for d in fs.list_docs('teamRequests'):
        r, i = fs.fields(d), fs.doc_id(d)
        if r.get('status') != 'hold': continue
        crew = ', '.join(who(t).split(' ')[0] for t in r.get('techs') or []) or str(r.get('team') or '') + ' team'
        p = r.get('project') or {}
        for x in r.get('dates') or [r.get('date')]:
            if x and str(x) >= since: evs += timed('req-' + i + '-' + str(x), 'PENDING: ' + ' · '.join(y for y in [str(r.get('type') or 'Request'), str(p.get('client') or p.get('name') or '')] if y) + ' (' + crew + ')',
                                                   str(x), r.get('start'), r.get('end'), desc='Waiting for approval. Asked by ' + str(r.get('byName') or r.get('by') or '') + '\n' + str(r.get('details') or ''), url=cal, free=True)
    for d in fs.list_docs('pencils'):
        p, i = fs.fields(d), fs.doc_id(d)
        if p.get('status') != 'active' or str(p.get('expires') or '') < now.astimezone(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S'): continue
        crew = ', '.join(who(t).split(' ')[0] for t in p.get('techs') or []) or (str(p.get('team')) + ' team' if p.get('team') else 'any crew')
        for x in p.get('dates') or []:
            if str(x) >= since: evs += timed('pen-' + i + '-' + str(x), 'PENCILED: ' + str(p.get('client') or p.get('name') or '') + ' (' + crew + ')', str(x), p.get('start'), p.get('end'),
                                             desc='Not booked. Penciled in by ' + str(p.get('byName') or p.get('by') or '') + ('\n' + str(p['note']) if p.get('note') else ''), url=cal, free=True)
    for d in fs.list_docs('techDays'):
        x, i = fs.fields(d), fs.doc_id(d)
        if x.get('removed') or not (x.get('all') or x.get('people')): continue
        names = 'All' if x.get('all') else ', '.join(str(n).capitalize() for n in x.get('people') or [])
        lbl = {'off': 'Off: ', 'work': 'Working: '}.get(x.get('type'), 'Blocked: ')
        for y in x.get('dates') or []:
            if str(y) >= since: evs += event('day-' + i + '-' + str(y), lbl + names, day=str(y), desc=x.get('note') or '', url=cal, free=True)
    for e in (fs.fields(fs.call('config/dtoolsEvents')).get('events') or []):  # older D-Tools events with no job in ASBC Tools
        if not e.get('legacy') or str(e.get('date') or '') < since: continue
        crew = ', '.join(str(n).split(' ')[0] for n in e.get('people') or [])
        evs += timed('leg-' + re.sub(r'[^A-Za-z0-9-]', '-', str(e.get('id') or '')) + '-' + str(e['date']), str(e.get('client') or e.get('name') or 'Event') + (' (' + crew + ')' if crew else ''),
                     str(e['date']), e.get('start'), e.get('end'), location=e.get('address') or '', desc=e.get('desc') or '', url=cal, free=True)
    return evs

def main():
    global STAMP
    if not os.environ.get('FIREBASE_SA'): print('FIREBASE_SA not set: skipped'); return
    now = datetime.now(PT); today = now.strftime('%Y-%m-%d'); since = (now - timedelta(days=30)).strftime('%Y-%m-%d')
    STAMP = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    tokens, scope = {}, {}
    users = (fs.fields(fs.call('config/users')).get('users') or {})
    for d in fs.list_docs('icsTokens'):
        f = fs.fields(d)
        em = fs.doc_id(d).lower()
        if users and em != OWNER and em not in users: continue  # v14.41.0 no longer on the User Roles list: their link stops working
        if f.get('token') and re.fullmatch(r'[a-f0-9]{40,80}', f['token']): tokens[em] = f['token']; scope[em] = 'all' if f.get('scope') == 'all' else 'mine'
    old = {fs.doc_id(d): fs.fields(d) for d in fs.list_docs('icsFeeds')}
    keep = set(tokens.values())
    for t in old:
        if t not in keep:
            try: fs.call('icsFeeds/' + t, 'DELETE'); print('removed old feed', t[:6])
            except Exception as e: print('  could not remove', t[:6], e)
    if not tokens: print('no Outlook links yet'); return
    shifts = [(fs.doc_id(d), fs.fields(d)) for d in fs.list_docs('shifts')]
    shifts = [(i, s) for i, s in shifts if str(s.get('date') or '') >= since]
    offs = [(fs.doc_id(d), fs.fields(d)) for d in fs.list_docs('shiftRequests')]
    offs = [(i, r) for i, r in offs if r.get('kind') == 'off' and r.get('status') == 'approved' and any(str(x) >= since for x in r.get('dates') or [])]
    jobs = []
    for d in fs.list_docs('quotes'):
        q = fs.fields(d)
        if q.get('isTemplate') or q.get('jobDeleted') or q.get('status') not in ('won', 'scheduled', 'submitted', 'closed'): continue  # v14.41.0 same statuses as the Install Calendar
        sc = q.get('schedule') or {}
        if any(str(x) >= since for x in sc.get('dates') or []): jobs.append((fs.doc_id(d), q))
    rest = whole_calendar(jobs, users, since, now) if 'all' in scope.values() else []
    written = 0
    for email, token in tokens.items():
        u = users.get(email) or {}
        name = u.get('name') or email
        evs = []
        for i, s in shifts:
            if str(s.get('email') or '').lower() != email or not s.get('start') or not s.get('end'): continue
            evs += event('shift-' + i, 'Shift: ' + str(s.get('store') or ''), dt(s['date'], s['start']), dt(s['date'], s['end']),
                         location='B&O ' + str(s.get('store') or ''), desc=s.get('note') or '', url=APP + 'store-calendar.html?store=' + str(s.get('store') or '').replace(' ', '%20') + '&week=' + str(s.get('week') or ''))
        for i, r in offs:
            if str(r.get('from') or '').lower() != email: continue
            lbl = {'sick': 'Sick', 'holiday': 'Holiday', 'personal': 'Personal', 'off': 'Day off', 'bereavement': 'Bereavement', 'jury': 'Jury duty'}.get(r.get('type'), 'Vacation')
            for d in r.get('dates') or []:
                if str(d) >= since: evs += event('off-' + i + '-' + str(d), lbl + ' (approved)', day=str(d), desc=r.get('note') or '')
        for i, q in jobs:
            sc, p = q.get('schedule') or {}, q.get('project') or {}
            techs = [str(t).lower() for t in sc.get('techs') or []]
            sold = fold(p.get('salesManagerName')) and fold(p.get('salesManagerName')) == fold(name)
            whole = scope[email] == 'all'
            if email not in techs and not sold and not whole: continue
            job = p.get('dtoolsProjectName') or q.get('label') or p.get('customerName') or 'Job'
            crew = ', '.join((users.get(t) or {}).get('name') or t for t in techs)
            desc = '\n'.join(x for x in [('Client: ' + str(p.get('dtoolsClientName') or p.get('customerName') or '')) if (p.get('dtoolsClientName') or p.get('customerName')) else '',
                                         ('Crew: ' + crew) if crew else '', ('Sales rep: ' + str(p.get('salesManagerName'))) if p.get('salesManagerName') else '',
                                         'Job: ' + APP + 'jobs.html?quote=' + i] if x)
            times = sc.get('times') or {}
            for d in sc.get('dates') or []:
                d = str(d)
                if d < since: continue
                w = times.get(d) if times else sc
                if whole:
                    names, tm = [((users.get(t) or {}).get('name') or t).split(' ')[0] for t in techs], team_of([(users.get(t) or {}).get('name') or t for t in techs])
                    title = (tm + ': ' if tm else '') + str(job if q.get('internal') else p.get('dtoolsClientName') or p.get('customerName') or job) + ' (' + (', '.join(names) or 'nobody assigned') + ')'
                else: title = ('' if q.get('internal') else 'Install: ') + str(job) + ('' if email in techs else ' (your sale)')
                free = email not in techs  # someone else's job must not make this person look busy
                if w and w.get('start') and w.get('end') and w['end'] > w['start']:
                    evs += event('inst-' + i + '-' + d, title, dt(d, w['start']), dt(d, w['end']), location=sc.get('address') or '', desc=desc, url=APP + 'jobs.html?quote=' + i, free=free)
                else:
                    evs += event('inst-' + i + '-' + d, title, day=d, location=sc.get('address') or '', desc=desc, url=APP + 'jobs.html?quote=' + i, free=free)
        if scope[email] == 'all': evs += rest
        cal = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ASBC Tools//Store and Install Calendars//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
               'X-WR-CALNAME:ASBC Tools', 'X-WR-TIMEZONE:America/Los_Angeles', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'] + VTZ + evs + ['END:VCALENDAR']
        ics = '\r\n'.join(line(x) for x in cal) + '\r\n'
        prev = (old.get(token) or {}).get('ics') or ''
        if re.sub(r'DTSTAMP:\S+', '', prev) == re.sub(r'DTSTAMP:\S+', '', ics): continue
        fs.call('icsFeeds/' + token, 'PATCH', {'fields': {'ics': fs.typed(ics), 'email': fs.typed(email), 'updatedAt': fs.typed(datetime.now(timezone.utc).isoformat())}})
        written += 1
    print(f'Outlook feeds: {len(tokens)} link(s), {written} updated, {sum(1 for v in scope.values() if v == "all")} with the whole Install Calendar')

if __name__ == '__main__':
    try: main()
    except Exception as e:
        print('ics_feeds failed:', e); sys.exit(1)
