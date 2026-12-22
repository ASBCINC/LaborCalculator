"""v11.50.0 Weekly health check: one Teams message to the admin on Monday mornings (Pacific), "all green" or what needs attention.
Runs from the hourly "Sync D-Tools opportunities" workflow; it sends once per Monday (config/healthCheck.sent) and only between
7 AM and noon Pacific. Read-only apart from that marker. Manual run: python3 scripts/health_check.py now
"""
import json, os, sys, urllib.request
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
import fs
import daily_alerts as da

PT = ZoneInfo('America/Los_Angeles')
RELAY = 'https://yellow-cloud-830a.a-ward-612.workers.dev'

def ago(iso, now):
    try: return (now - datetime.fromisoformat(str(iso).replace('Z', '+00:00'))).total_seconds() / 3600
    except Exception: return None

def main():
    if not os.environ.get('FIREBASE_SA'): print('FIREBASE_SA not set: skipped'); return
    now = datetime.now(timezone.utc); lt = now.astimezone(PT); today = lt.date().isoformat()
    force = (sys.argv[1:] or [''])[0] == 'now'
    if not force and (lt.weekday() != 0 or not (7 <= lt.hour < 12)): print('not Monday morning: skipped'); return
    tok = da.token()
    if not force and (da.get('config/healthCheck') or {}).get('sent') == today: print('already sent today'); return
    bad, good = [], []
    def check(ok, okText, badText): (good if ok else bad).append('✅ ' + okText if ok else '⚠️ ' + badText)
    # 1 Install Calendar mirror (v13.0.0: ASBC Tools is the scheduling truth; the D-Tools calendar sync is retired)
    ev = da.get('config/dtoolsEvents') or {}; h = ago(ev.get('at'), now)
    check(h is not None and h < 30, f'Install Calendar mirror ran {h:.0f} h ago' if h is not None else '', f'Install Calendar mirror last ran {h:.0f} h ago (Sync D-Tools opportunities workflow)' if h is not None else 'Install Calendar mirror has never run')
    # 2 sync problems this week (Needs-action items sync-fail-<date>)
    fails = [fs.doc_id(d) for d in fs.list_docs('inbox') if fs.doc_id(d).startswith('sync-fail-') and fs.doc_id(d)[10:] >= (lt.date() - timedelta(days=7)).isoformat()]
    check(not fails, 'No failed sync runs this week', f'{len(fails)} day(s) with failed sync runs this week ({", ".join(sorted(x[10:] for x in fails))}); see the Needs-action items')
    # 3 relay settings and webhook
    try:
        with urllib.request.urlopen(urllib.request.Request(RELAY + '/health', headers={'User-Agent': 'asbc-health'}), timeout=30) as r: hj = json.loads(r.read().decode())
        sset = hj.get('settings') or {}
        miss = [k for k, label in [('TEAMS_HOOK', 'Teams messages'), ('CLIENT_MAIL_HOOK', 'client appointment email')] if not sset.get(k)]
        check(not miss, 'Relay settings OK (Teams, client email)', 'Relay missing: ' + ', '.join(miss) + ' (Cloudflare > yellow-cloud-830a > Settings > Variables and Secrets)')
        wh = hj.get('lastWebhookRun'); wa = ago(wh, now) if wh else None
        check(wa is not None and wa < 24 * 7, f'D-Tools webhook last fired {wa:.0f} h ago' if wa is not None else '', 'D-Tools webhook has not fired in a week (instant calendar updates may be off; the hourly sync still runs)')
    except Exception as e:
        bad.append('⚠️ Relay (yellow-cloud-830a) did not answer: ' + str(e)[:80])
    # 4 backup age (from the workflow's catch-up step)
    b = os.environ.get('BACKUP_AGE_H')
    if b and b.isdigit(): check(int(b) <= 30, f'Nightly backup {b} h old', f'Nightly backup is {b} h old')
    # 5 app errors this week
    try:
        since = (now - timedelta(days=7)).isoformat()
        logs = [fs.fields(d) for d in fs.list_docs('clientLogs')]
        errs = [x for x in logs if str(x.get('at', '')) >= since and x.get('kind') in ('error', 'failed') and 'diag test' not in str(x.get('msg', ''))]
        check(len(errs) < 5, f'{len(errs)} app error(s) logged this week', f'{len(errs)} app errors logged this week (User Roles > app log)')
    except Exception as e: print('clientLogs', e)
    # 6 old team-request holds
    try:
        old = [fs.fields(d) for d in fs.list_docs('teamRequests')]
        stale = [r for r in old if r.get('status') == 'hold' and max(r.get('dates') or [r.get('date') or '']) < (lt.date() - timedelta(days=2)).isoformat()]
        check(not stale, 'No stale team-request holds', f'{len(stale)} team-request hold(s) are past their dates; clear them on the Install Calendar')
    except Exception as e: print('teamRequests', e)
    # 7 v14.12.0 photos whose SharePoint copy failed (the app keeps photos only 90 days)
    try:
        miss = []
        for d in fs.list_docs('quotes'):
            q = fs.fields(d); lst = (((q.get('job') or {}).get('photos') or {}).get('list')) or []
            n = sum(1 for p in lst if isinstance(p, dict) and p.get('sp') is False)
            if n: miss.append(f"{(q.get('project') or {}).get('dtoolsProjectName') or q.get('label') or fs.doc_id(d)} ({n})")
        check(not miss, 'All job photos are in SharePoint', f'{len(miss)} job(s) with photos not copied to SharePoint yet: open the Jobs page as admin to resend ({", ".join(miss[:5])})')
    except Exception as e: print('photos', e)
    title = 'ASBC Tools weekly check: all green' if not bad else f'ASBC Tools weekly check: {len(bad)} item(s) need attention'
    st = da.notify(tok, {'kind': 'admin', 'title': title, 'text': 'Week of ' + lt.strftime('%b %-d') + '.', 'lines': bad + good, 'good': not bad,
                         'url': 'https://asbcinc.github.io/LaborCalculator/home.html?dash=1', 'button': 'Open dashboard'})
    print(title, st)
    if st == 200: da.setf('config/healthCheck', {'sent': today, 'at': now.isoformat()})

if __name__ == '__main__':
    main()
