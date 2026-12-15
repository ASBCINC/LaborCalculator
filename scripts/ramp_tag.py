"""v11.52.0 Ramp one-tap project tagging. Started by the relay (hourly Worker cron) with new Ramp card charges that have no memo:
ITEMS_JSON = [{txn, email, name, date, amount, merchant}]. For each, finds the jobs that person was on around that day
(their assigned calculator jobs and D-Tools calendar visits, +/- 1 day; for a sales rep with none, their own jobs +/- 7 days)
and asks the relay to post a Teams card with those jobs as buttons. The answer is written to the Ramp memo by the relay.
"""
import json, os
from datetime import date, timedelta
import fs
import daily_alerts as da

def label(q):
    p = q.get('project') or {}
    return p.get('dtoolsProjectName') or q.get('label') or p.get('customerName') or ''

def near(d, days, n):
    try: x = date.fromisoformat(str(d)[:10])
    except Exception: return False
    return any(abs((x - date.fromisoformat(str(y)[:10])).days) <= n for y in days if y)

def main():
    items = json.loads(os.environ.get('ITEMS_JSON') or '[]')
    if not items: print('nothing to tag'); return
    tok = da.token()
    users = (da.get('config/users') or {}).get('users') or {}
    quotes = [fs.fields(d) for d in fs.list_docs('quotes')]
    quotes = [q for q in quotes if q.get('status') in ('scheduled', 'submitted', 'closed') and not q.get('jobDeleted') and not q.get('isTemplate')]
    evs = (da.get('config/dtoolsEvents') or {}).get('events') or []
    for it in items[:20]:
        email, d = str(it.get('email', '')).lower(), it.get('date', '')
        me = users.get(email) or {}; first = str(me.get('name') or it.get('name') or '').split(' ')[0].lower()
        opts = []
        for q in quotes:
            sc = q.get('schedule') or {}
            if email in [str(t).lower() for t in sc.get('techs') or []] and near(d, sc.get('dates') or [], 1): opts.append(label(q))
        for e in evs:
            if e.get('kind') != 'event' and first and any(str(n).split(' ')[0].lower() == first for n in e.get('people') or []) and near(d, [e.get('date')], 1): opts.append(e.get('name') or '')
        if not opts and me.get('name'):
            for q in quotes:
                if (q.get('project') or {}).get('salesManagerName') == me.get('name') and near(d, (q.get('schedule') or {}).get('dates') or [], 7): opts.append(label(q))
        opts = [o for i, o in enumerate(opts) if o and o not in opts[:i]][:4]
        st = da.notify(tok, {'kind': 'rampTag', 'txn': it['txn'], 'to': email, 'amount': it.get('amount'), 'merchant': it.get('merchant'), 'date': d, 'options': opts})
        print(' ', it['txn'], email, d, opts, st)

if __name__ == '__main__':
    main()
