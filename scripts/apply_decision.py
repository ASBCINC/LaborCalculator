"""v11.50.0 Approve in Teams: applies a decision someone made on a Teams card (relay /decide -> apply-decision workflow).
Inputs (env): KIND shift|team, ID, DECISION approved|denied, REASON, RESPONDER (work email, checked by the relay against the card).
Re-checks here, with the service account, that the responder may decide and that the request is still waiting; then writes
the same fields the app writes and asks the relay to send the usual Teams messages.
"""
import os, sys
from datetime import datetime, timezone
import fs
import daily_alerts as da

OWNER = 'a.ward@asbc.us'   # same as roles.js OWNER
SCHED = {'LA': 'ivan', 'SF': 'eugene'}

def first(n): return str(n or '').strip().split(' ')[0].lower()

def main():
    kind, rid, dec = os.environ.get('KIND', ''), os.environ.get('ID', ''), os.environ.get('DECISION', '')
    who, reason = os.environ.get('RESPONDER', '').strip().lower(), os.environ.get('REASON', '').strip()[:300]
    if kind not in ('shift', 'team', 'staged') or not rid or dec not in ('approved', 'denied') or '@' not in who: print('bad input'); return 1
    tok = da.token()
    users = (da.get('config/users') or {}).get('users') or {}
    me = users.get(who) or {}
    admin = who == OWNER or me.get('role') == 'admin' or me.get('access') == 'admin'
    now = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.000Z')
    if kind == 'staged':   # v13.8.0 the sales rep tapped "All products staged" on the 2-day staging reminder
        q = da.get('quotes/' + rid)
        if not q: print('job not found'); return 0
        if dec != 'approved': print('not staged'); return 0
        rep = (q.get('project') or {}).get('salesManagerName') or ''
        if not (admin or me.get('name') == rep or me.get('access') in ('director', 'assistant', 'management')): print('not allowed:', who); return 0
        if (q.get('staged') or {}).get('all'): print('already marked staged'); return 0
        st = {'mapValue': {'fields': {'all': fs.typed(True), 'by': fs.typed(who), 'byName': fs.typed(me.get('name') or who), 'at': fs.typed(now), 'via': fs.typed('teams'), 'note': fs.typed(reason)}}}
        fs.call('quotes/' + rid, 'PATCH', {'fields': {'staged': st}}, params={'updateMask.fieldPaths': ['staged']})
        print('staged', rid, 'by', who); return 0
    if kind == 'shift':
        r = da.get('shiftRequests/' + rid)
        if not r: print('request not found'); return 0
        if r.get('status') != 'pending': print('already', r.get('status')); return 0
        boss = me.get('access') in ('director', 'assistant') and r.get('store') and me.get('store') == r.get('store')
        if not (admin or (boss and r.get('from') != who)):   # v11.51.0 directors and assistants approve each other's
            print('not allowed:', who); return 0
        upd = {'status': fs.typed(dec), 'decidedAt': fs.typed(now), 'decidedBy': fs.typed(who), 'decidedIn': fs.typed('teams')}
        if reason: upd['reply'] = fs.typed(reason)
        if dec == 'approved' and r.get('kind') == 'move':
            s = da.get('shifts/' + str(r.get('shiftA')))
            if not s or s.get('email') != r.get('from'): print('shift gone or changed: not moved'); return 0
            from datetime import date, timedelta
            d = date.fromisoformat(r['dateB']); mon = (d - timedelta(days=d.weekday())).isoformat()
            fs.call('shifts/' + str(r['shiftA']), 'PATCH', {'fields': {'date': fs.typed(r['dateB']), 'week': fs.typed(mon), 'start': fs.typed(r.get('startB')), 'end': fs.typed(r.get('endB')),
                'updatedBy': fs.typed(who), 'updatedAt': fs.typed(now)}}, params={'updateMask.fieldPaths': ['date', 'week', 'start', 'end', 'updatedBy', 'updatedAt']})
        if dec == 'approved' and r.get('kind') == 'off' and r.get('store'):
            for d in fs.list_docs('shifts'):
                x = fs.fields(d)
                if x.get('store') == r.get('store') and x.get('email') == r.get('from') and x.get('date') in (r.get('dates') or []):
                    fs.call('shifts/' + fs.doc_id(d), 'DELETE'); print('  removed shift', x.get('date'))
        fs.call('shiftRequests/' + rid, 'PATCH', {'fields': upd}, params={'updateMask.fieldPaths': list(upd)})
        print('shift request', rid, dec, 'by', who, da.notify(tok, {'kind': 'shift', 'req': rid}))
    else:
        r = da.get('teamRequests/' + rid)
        if not r: print('request not found'); return 0
        if r.get('status') != 'hold': print('already', r.get('status')); return 0
        if not (admin or first(me.get('name')) == SCHED.get(r.get('team'))): print('not allowed:', who); return 0
        upd = {'status': fs.typed('scheduled' if dec == 'approved' else 'cancelled'), 'closedBy': fs.typed(who), 'closedAt': {'timestampValue': now}, 'closedIn': fs.typed('teams')}
        if reason: upd['reply'] = fs.typed(reason)
        fs.call('teamRequests/' + rid, 'PATCH', {'fields': upd}, params={'updateMask.fieldPaths': list(upd)})
        print('team request', rid, dec, 'by', who, da.notify(tok, {'kind': 'teamReqDone', 'req': rid}))
    return 0

if __name__ == '__main__':
    sys.exit(main())
