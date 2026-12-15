"""v11.52.0 Refresh the client contact (name, phone, email) on jobs scheduled in the next 3 weeks, straight from D-Tools.
Runs on the D-Tools webhook's quick "calendar" run, so a client email or phone fixed in D-Tools reaches the appointment
email and the installers within minutes. At most 15 jobs per run."""
import fs
from datetime import date, timedelta
from sync_pipeline import api, client_contact, to_fs

def main():
    today = date.today(); last = (today + timedelta(days=21)).isoformat(); n = 0
    for d in fs.list_docs('quotes'):
        q = fs.fields(d); pr = q.get('project') or {}; sc = q.get('schedule') or {}
        if q.get('status') != 'scheduled' or not any(today.isoformat() <= x <= last for x in sc.get('dates') or []): continue
        name, number = pr.get('dtoolsProjectName') or q.get('label') or '', pr.get('dtoolsOppNumber') or ''
        if not name or n >= 15: continue
        res = api('Projects/GetProjects', {'search': number or name, 'includeArchived': 'false', 'page': 1, 'pageSize': 10}); n += 1
        hit = next((p for p in (res.get('projects') or []) if p.get('name') == name or (number and p.get('number') == number)), None)
        if not hit: continue
        c = client_contact(api('Projects/GetProject', {'id': hit['id']}))
        if c != (pr.get('clientContact') or {}):
            fs.call('quotes/' + fs.doc_id(d), method='PATCH', body={'fields': {'project': {'mapValue': {'fields': {'clientContact': to_fs(c)}}}}}, params={'updateMask.fieldPaths': 'project.clientContact'})
            print('  updated contact:', name)
    print('checked', n, 'jobs')

if __name__ == '__main__':
    main()
