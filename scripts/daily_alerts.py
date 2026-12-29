"""v11.10.0 Teams reminders that used to need the work computer (the Claude "D-Tools pull" ran them in a browser).

Runs from the hourly "Sync D-Tools opportunities" workflow; each part decides for itself whether it is due (Pacific time)
and remembers what it sent, so extra or late runs never send twice:
  - prep:  weekdays from 7 AM, sales-rep heads-up 2 business days before an install's first day (v11.72.0: weekends don't count)
  - nudge: weekdays 5-9 PM, techs on today's jobs with no job report yet (same as asbcRecapNudge)
  - (v13.0.0) the stale D-Tools calendar alert is gone: the Install Calendar in ASBC Tools is the scheduling truth.
Messages go through the relay's /notify with an OAuth token for the FIREBASE_SA service account (the relay checks it with Google).
"""
import json, os, re, sys, time, unicodedata, urllib.request, urllib.error
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
import fs

RELAY = 'https://yellow-cloud-830a.a-ward-612.workers.dev/notify'
PT = ZoneInfo('America/Los_Angeles')
APP = 'https://asbcinc.github.io/LaborCalculator/'

def token():
    from google.oauth2 import service_account
    from google.auth.transport.requests import Request
    c = service_account.Credentials.from_service_account_info(json.loads(os.environ['FIREBASE_SA']),
        scopes=['https://www.googleapis.com/auth/datastore', 'https://www.googleapis.com/auth/userinfo.email'])
    c.refresh(Request())
    fs._token = c.token   # fs.py uses the same token
    return c.token

def notify(tok, body):
    req = urllib.request.Request(RELAY, method='POST', data=json.dumps(body).encode(),
        headers={'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok, 'User-Agent': 'asbc-daily-alerts'})
    try:
        with urllib.request.urlopen(req, timeout=60) as r: return r.status
    except urllib.error.HTTPError as e:
        print('  relay', e.code, e.read().decode('utf-8', 'replace')[:200]); return e.code
    except Exception as e:
        print('  relay error', e); return 0

def notify_json(tok, body):
    """v11.52.0 like notify() but returns the relay's JSON answer (or None)"""
    req = urllib.request.Request(RELAY, method='POST', data=json.dumps(body).encode(),
        headers={'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok, 'User-Agent': 'asbc-daily-alerts'})
    try:
        with urllib.request.urlopen(req, timeout=90) as r: return json.loads(r.read().decode() or '{}')
    except urllib.error.HTTPError as e:
        print('  relay', e.code, e.read().decode('utf-8', 'replace')[:200]); return None
    except Exception as e:
        print('  relay error', e); return None

def fold(s):
    s = unicodedata.normalize('NFD', str(s or ''))
    return re.sub(r'\s+', ' ', ''.join(ch for ch in s if not unicodedata.combining(ch)).lower()).strip()

def get(path):
    try: return fs.fields(fs.call(path))
    except fs.FirestoreError as e:
        if e.code == 404: return None
        raise

def setf(path, data):
    fs.call(path, 'PATCH', {'fields': {k: fs.typed(v) for k, v in data.items()}}, params={'updateMask.fieldPaths': list(data)})

def checklist(names):
    t, out = ' '.join(names or []).lower(), []
    if re.search(r'oled|beovision|tv|contour|harmony|theatre|lg ', t): out.append('TV location confirmed: wall blocking or stand, power and network at the TV')
    if re.search(r'beolab|speaker|shape|celestial|in-wall|in-ceiling', t): out.append('Speaker locations clear; power at each active speaker')
    if re.search(r'shape', t): out.append('Shape wall ready (paint dry, layout agreed), outlet near the amplifier tile')
    if re.search(r'eero|unifi|ubiquiti|switch|router|network|access point|poe', t): out.append('Internet live; access to modem/router and Wi-Fi name and password')
    if re.search(r'rack|core|amp|encore|wattbox|strong', t): out.append('Equipment location with power and ventilation')
    if re.search(r'motoriz|lift|mount', t): out.append('Mounting surface approved by the client (no surprises behind the wall)')
    out += ['Client (or someone with authority) home for the full window; gate/parking/access details',
            'Clear path for delivery and removal of packaging', 'Any payment due before install has been collected']
    return out

_SCHED = None
def scheduled():
    # v11.50.0 one read of the quotes per run (prep, nudge and the geocoder used to list them three times an hour)
    global _SCHED
    if _SCHED is not None: return _SCHED
    out = []
    for d in fs.list_docs('quotes'):
        q = fs.fields(d)
        if q.get('status') == 'scheduled' and not q.get('isTemplate') and not q.get('internal') and not q.get('jobDeleted'): out.append((fs.doc_id(d), q))
    _SCHED = out
    return out

def pipeline():
    p = get('pipeline/data') or {}
    try: return json.loads(p.get('json') or '{}').get('projects') or {}
    except Exception: return {}

def biz_back(d, n):
    """v11.72.0 the date n business days (Mon-Fri) before d: Mon -> Thu, Sat/Sun -> Thu for n=2"""
    x = datetime.fromisoformat(d)
    while n > 0:
        x -= timedelta(days=1)
        if x.weekday() < 5: n -= 1
    return x.date().isoformat()

STAGED = ('staged', 'delivered to site', 'delivered', 'installed')
def prep(tok, today, wd):
    """Sales-rep heads-up 2 BUSINESS days before an install's first day (weekends don't count: a Monday install is flagged
    on Thursday). Lists the products not yet Staged in D-Tools (from the D-Tools parts list read with the official API) so the rep marks them staged. A job missed on its day is still sent until
    the install starts. Once per first-install date (quote.prepSent)."""
    by = {fold(p.get('name')): p for p in pipeline().values()}
    for qid, q in scheduled():
        sc, pr = q.get('schedule') or {}, q.get('project') or {}
        first = min([d for d in sc.get('dates') or [] if d > today] or [''])
        if not first or q.get('prepSent') == first or not pr.get('salesManagerName') or today < biz_back(first, 2): continue
        if (q.get('staged') or {}).get('all'): continue   # v13.8.0 the rep already marked everything staged
        pp = by.get(fold(pr.get('dtoolsProjectName') or q.get('label'))) or {}
        parts = pp.get('parts') or {}
        # v13.0.0 D-Tools parts from the official API (pipeline / quote.parts); quote.dtParts was the retired push's copy
        qp = q.get('parts') or {}
        items = parts.get('items') or qp.get('items')
        if items:
            unstaged = [str(x.get('name') or 'Item') + (' ×' + str(x['qty']) if (x.get('qty') or 0) > 1 else '') for x in items if str(x.get('install') or '').strip().lower() not in STAGED]
            names = [x.get('name') or '' for x in items]
        else:
            unstaged = [x.get('name', '') + (' ×' + str(x['qty']) if (x.get('qty') or 0) > 1 else '') for x in parts.get('notStaged') or []]
            names = parts.get('names') or []
        st = notify(tok, {'kind': 'prep', 'quote': qid, 'checklist': checklist(names), 'unstaged': unstaged[:15]})
        if st == 200: setf('quotes/' + qid, {'prepSent': first})
        print('  prep', pr.get('dtoolsProjectName') or q.get('label'), first, len(unstaged), 'not staged', st)

def nudge(tok, today):
    for qid, q in scheduled():
        sc = q.get('schedule') or {}
        if today not in (sc.get('dates') or []) or not sc.get('techs') or (q.get('job') or {}).get('submittedAt') or q.get('nudged') == today: continue
        st = notify(tok, {'kind': 'nudge', 'quote': qid})
        if st == 200: setf('quotes/' + qid, {'nudged': today})
        print('  nudge', (q.get('project') or {}).get('dtoolsProjectName') or q.get('label'), st)

TEAM_NAMES = {'SF': ['joseph', 'eugene'], 'LA': ['ivan', 'mina']}
def team_of(people):
    f = [str(n or '').strip().split(' ')[0].lower() for n in people or []]
    sf, la = any(n in TEAM_NAMES['SF'] for n in f), any(n in TEAM_NAMES['LA'] for n in f)
    return 'BOTH' if sf and la else 'SF' if sf else 'LA' if la else ''

def setraw(path, fields):
    fs.call(path, 'PATCH', {'fields': fields}, params={'updateMask.fieldPaths': list(fields)})

def holds(tok):
    """v11.43.0 Install Calendar team requests: when the Install Calendar (config/dtoolsEvents, rebuilt from the jobs scheduled
    in ASBC Tools by calendar_mirror.py just before this; v13.0.0) has a NEW event on the request's date with that team assigned, the hold is marked scheduled and the
    relay tells the requester, the admin and the team's scheduler. 'New' = not in the request's baseline (the events already
    on that day for the team when it was asked)."""
    reqs = [(fs.doc_id(d), fs.fields(d)) for d in fs.list_docs('teamRequests')]
    reqs = [(i, r) for i, r in reqs if r.get('status') == 'hold']
    if not reqs: print('  no open holds'); return
    evs = (get('config/dtoolsEvents') or {}).get('events') or []
    for rid, r in reqs:
        days = sorted(r.get('dates') or [r.get('date')])   # v11.48.0 several days
        want = [str(t).lower() for t in (r.get('techs') or [])]   # v11.48.0 specific technicians (first names)
        def fits(e):
            if team_of(e.get('people')) not in (r.get('team'), 'BOTH'): return False
            return not want or any(str(n or '').strip().split(' ')[0].lower() in want for n in e.get('people') or [])
        on = [e for e in evs if e.get('date') in days and fits(e) and str(e.get('id') or '').startswith('q:')]   # v13.0.0 jobs scheduled in ASBC Tools only
        if 'baseline' not in r or any(not str(b).startswith('q:') for b in (r.get('baseline') or [])):   # v13.0.0 baselines from the D-Tools calendar are re-taken once
            setraw('teamRequests/' + rid, {'baseline': {'arrayValue': {'values': [{'stringValue': str(e.get('id'))} for e in on]}}}); print('  baseline', rid, len(on)); continue
        new = [e for e in on if str(e.get('id')) not in (r.get('baseline') or [])]
        if not new or any(not any(x.get('date') == d for x in new) for d in days): continue   # every requested day needs its new event
        e = new[0]
        setraw('teamRequests/' + rid, {'status': fs.typed('scheduled'), 'closedBy': fs.typed('Install Calendar'), 'closedAt': {'timestampValue': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')},
                                       'event': fs.typed(str(e.get('name') or 'D-Tools event')[:120]), 'eventId': fs.typed(str(e.get('id')))})
        print('  hold scheduled', rid, r.get('date'), r.get('team'), e.get('name'), notify(tok, {'kind': 'teamReqDone', 'req': rid}))

def geo_lookup(addr):
    """US Census geocoder (free, no key), then OpenStreetMap Nominatim as a fallback. -> (lat, lng, source) or None"""
    import urllib.parse
    tries = [('census', 'https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?' + urllib.parse.urlencode({'address': addr, 'benchmark': 'Public_AR_Current', 'format': 'json'})),
             ('osm', 'https://nominatim.openstreetmap.org/search?' + urllib.parse.urlencode({'q': addr, 'format': 'json', 'limit': 1, 'countrycodes': 'us'}))]
    for src, url in tries:
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'ASBC-Tools/1.0 (github.com/ASBCINC/LaborCalculator)', 'Accept': 'application/json'})
            with urllib.request.urlopen(req, timeout=20) as r: j = json.loads(r.read().decode())
            if src == 'census':
                m = ((j.get('result') or {}).get('addressMatches') or [])
                if m: c = m[0]['coordinates']; return float(c['y']), float(c['x']), src
            elif j: return float(j[0]['lat']), float(j[0]['lon']), src
        except Exception as e:
            print('  geocode', src, 'failed:', str(e)[:80])
        time.sleep(1.1)
    return None

def geocode_jobs(today):
    """v11.18.0 site position for the Jobs page location check: schedule.geo = {lat, lng, addr, src} for upcoming jobs."""
    n = 0
    for qid, q in scheduled():
        sc = q.get('schedule') or {}; addr = str(sc.get('address') or '').strip()
        if not addr or not any(d >= today for d in sc.get('dates') or []): continue
        g = sc.get('geo') or {}
        if g.get('addr') == addr: continue
        hit = geo_lookup(addr)
        geo = {'addr': addr, 'at': datetime.now(timezone.utc).isoformat()}
        if hit: geo.update({'lat': hit[0], 'lng': hit[1], 'src': hit[2]})
        else: geo['src'] = 'not found'
        fs.call('quotes/' + qid, 'PATCH', {'fields': {'schedule': {'mapValue': {'fields': {'geo': {'mapValue': {'fields': {k: fs.typed(v) for k, v in geo.items()}}}}}}}},
                params={'updateMask.fieldPaths': 'schedule.geo'})
        print('  geo', (q.get('project') or {}).get('dtoolsProjectName') or q.get('label'), geo.get('src')); n += 1
        if n >= 25: break

def weather(tok, today):
    """v11.69.0 evening before an install: rain (50%+), strong gusts (35+ mph) or 100°F+ at the job site tomorrow -> one Teams
    alert per job to its crew and the admin (relay kind 'weather'). Site position = schedule.geo from geocode_jobs(). Open-Meteo, no key."""
    tmr = (datetime.fromisoformat(today) + timedelta(days=1)).date().isoformat()
    jobs = [(qid, q) for qid, q in scheduled() if tmr in ((q.get('schedule') or {}).get('dates') or []) and q.get('wxSent') != tmr]
    jobs = [(qid, q, (q.get('schedule') or {}).get('geo') or {}) for qid, q in jobs]
    jobs = [j for j in jobs if j[2].get('lat') is not None]
    if not jobs: print('  no installs tomorrow with a site position (or all alerted)'); return
    for qid, q, g in jobs:
        url = ('https://api.open-meteo.com/v1/forecast?latitude=%s&longitude=%s&daily=precipitation_probability_max,precipitation_sum,wind_gusts_10m_max,temperature_2m_max'
               '&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timezone=America%%2FLos_Angeles&start_date=%s&end_date=%s') % (g['lat'], g['lng'], tmr, tmr)
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'ASBC-Tools/1.0'}), timeout=20) as r: d = json.loads(r.read().decode())['daily']
        except Exception as e: print('  weather lookup failed', qid, str(e)[:80]); continue
        rain, inch, gust, hi = (d.get(k, [None])[0] for k in ('precipitation_probability_max', 'precipitation_sum', 'wind_gusts_10m_max', 'temperature_2m_max'))
        why = ([f'{rain}% chance of rain' + (f' (about {inch:.2f} in)' if inch else '')] if (rain or 0) >= 50 else []) + \
              ([f'wind gusts to {round(gust)} mph'] if (gust or 0) >= 35 else []) + ([f'high of {round(hi)}°F'] if (hi or 0) >= 100 else [])
        name = (q.get('project') or {}).get('dtoolsProjectName') or q.get('label')
        if not why: print('  weather ok', name, rain, gust, hi); continue
        st = notify(tok, {'kind': 'weather', 'quote': qid, 'text': 'Tomorrow at the site: ' + ', '.join(why) + '.'})
        if st == 200: setf('quotes/' + qid, {'wxSent': tmr})
        print('  weather alert', name, why, st)

def client_reminders(tok, today):
    """v14.14.0 the afternoon before a visit, the client gets a reminder email from the shared mailbox (relay /clientEmail kind
    'reminder', the job's contact email, the rep(s) CC'd). Once per visit start (the first day of each run of days), never for a job
    with schedule.noReminder, and only for jobs that have a client email. Logged in clientEmails; quote.clientReminder = that day."""
    tmr = (datetime.fromisoformat(today) + timedelta(days=1)).date().isoformat()
    day_before = (datetime.fromisoformat(tmr) - timedelta(days=1)).date().isoformat()
    url = RELAY.rsplit('/', 1)[0] + '/clientEmail'
    for qid, q in scheduled():
        sc = q.get('schedule') or {}; ds = sc.get('dates') or []
        if tmr not in ds or day_before in ds or sc.get('noReminder') or q.get('clientReminder') == tmr or (q.get('job') or {}).get('submittedAt'): continue
        c = dict((q.get('project') or {}).get('clientContact') or {}); c.update(sc.get('contact') or {})
        name = (q.get('project') or {}).get('dtoolsProjectName') or q.get('label')
        if not c.get('email'): print('  no client email, no reminder:', name); continue
        req = urllib.request.Request(url, method='POST', data=json.dumps({'quote': qid, 'kind': 'reminder', 'day': tmr}).encode(),
            headers={'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok, 'User-Agent': 'asbc-daily-alerts', 'X-ASBC-Job': 'reminder'})
        try:
            with urllib.request.urlopen(req, timeout=60) as r: o = json.loads(r.read().decode() or '{}')
        except urllib.error.HTTPError as e: print('  reminder failed', name, e.code, e.read().decode('utf-8', 'replace')[:160]); continue
        except Exception as e: print('  reminder error', name, e); continue
        setf('quotes/' + qid, {'clientReminder': tmr})
        try: fs.call('clientEmails', 'POST', {'fields': {k: fs.typed(v) for k, v in {'quote': qid, 'to': o.get('to', ''), 'kind': 'reminder', 'when': o.get('when', ''),
            'subject': o.get('subject', ''), 'by': 'daily-job', 'byName': 'Automatic reminder', 'at': datetime.now(timezone.utc).isoformat()}.items()}})
        except Exception as e: print('  reminder log', e)
        print('  client reminder sent', name)

def recap_retry(tok):
    """v14.23.1 "report submitted" Teams messages that didn't go (quote.recapPending, set by the app) are sent again through the
    relay /recap with the service account; cleared when the relay answers ok. Gives up after 3 days."""
    url = RELAY.rsplit('/', 1)[0] + '/recap'
    cut = (datetime.now(timezone.utc) - timedelta(days=3)).isoformat()
    for d in fs.list_docs('quotes'):
        q = fs.fields(d); rp = q.get('recapPending'); qid = fs.doc_id(d)
        if not isinstance(rp, dict) or not (q.get('job') or {}).get('submittedAt'): continue
        name = (q.get('project') or {}).get('dtoolsProjectName') or q.get('label')
        if str(rp.get('at') or '') < cut: print('  recap too old, dropped:', name); ok = True
        else:
            req = urllib.request.Request(url, method='POST', data=json.dumps({'quote': qid}).encode(),
                headers={'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok, 'User-Agent': 'asbc-daily-alerts'})
            try:
                with urllib.request.urlopen(req, timeout=90) as r: ok = bool(json.loads(r.read().decode() or '{}').get('ok'))
            except urllib.error.HTTPError as e: print('  recap resend failed', name, e.code, e.read().decode('utf-8', 'replace')[:160]); ok = False
            except Exception as e: print('  recap resend error', name, e); ok = False
            if ok: print('  recap message re-sent:', name)
        if ok: fs.call('quotes/' + qid, 'PATCH', {'fields': {}}, params={'updateMask.fieldPaths': 'recapPending'})

def main():
    if not os.environ.get('FIREBASE_SA'): print('FIREBASE_SA not set: skipped'); return
    now = datetime.now(timezone.utc); lt = now.astimezone(PT); today, wd, hr = lt.date().isoformat(), lt.weekday(), lt.hour
    only = (sys.argv[1:] or [''])[0]   # optional: prep | nudge | holds | geo | weather (manual runs)
    tok = token()
    if only in ('', 'holds'):
        try: print('team request holds'); holds(tok)
        except Exception as e: print('::warning::holds failed:', e)
    if only in ('', 'holds', 'recap'):   # every run, quick calendar runs too
        try: print('recap resend'); recap_retry(tok)
        except Exception as e: print('::warning::recap resend failed:', e)
    if only in ('holds', 'recap'): return
    if only in ('', 'geo'):
        try: print('job site locations'); geocode_jobs(today)
        except Exception as e: print('::warning::geocode failed:', e)
    if only == 'remind' or (not only and 14 <= hr < 20):   # v14.14.0 client reminder, the afternoon before (weekends too)
        try: print('client reminders'); client_reminders(tok, today)
        except Exception as e: print('::warning::client reminders failed:', e)
    if only == 'remind': return
    if only == 'weather' or (not only and 17 <= hr < 21):   # every evening (weekend installs too)
        try: print('install weather check'); weather(tok, today)
        except Exception as e: print('::warning::weather failed:', e)
    if only == 'weather': return
    if only == 'geo' or (wd > 4 and not only): print('weekend: nothing else to do' if wd > 4 else 'done'); return
    if only == 'prep' or (not only and 7 <= hr < 12): print('prep reminders'); prep(tok, today, wd)
    if only == 'nudge' or (not only and 17 <= hr < 21): print('recap nudges'); nudge(tok, today)

if __name__ == '__main__':
    main()
