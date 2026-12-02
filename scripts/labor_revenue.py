#!/usr/bin/env python3
"""v11.19.0 Labor SKU revenue for the Pipeline page's Revenue view: install (INSTALL_SERVICE) and programming (SRV-PROG)
labor on EVERY store's D-Tools projects (all project managers, archived/completed included) sold in the last 15 months.

Writes pipeline/laborRevenue, field `json` = {projects: {id: {name, number, rep, won, completed, installHrs, installAmt,
progHrs, progAmt, flatAmt, price, modified}}, generatedAt}. Store comes from the rep on the page (User Roles), month from `won`.
Amounts are the proposal's line prices (quantity x unit price) of accepted, non-optional lines; flatAmt = older proposals'
"Labor (Flat Rate)" allowance lines. Detail calls only for projects not seen before or modified since (max 200 per run).
"""
import json, os, sys, datetime
sys.path.insert(0, os.path.dirname(__file__))
import fs
import sync_pipeline as sp

def amounts(items):
    def line_ok(i): return not (i.get('isOptional') and not i.get('isOptionalRecommended'))
    out = {'installHrs': 0.0, 'installAmt': 0.0, 'progHrs': 0.0, 'progAmt': 0.0, 'flatAmt': 0.0}
    for i in items or []:
        if not line_ok(i): continue
        txt = ' '.join(str(i.get(k) or '') for k in ('name', 'shortName', 'partNumber', 'model')).upper()
        q = float(i.get('quantity') or 0)
        price = float(i.get('unitLaborPrice') if i.get('type') == 'Labor' and i.get('unitLaborPrice') is not None else (i.get('unitPrice') or i.get('unitLaborPrice') or 0))  # v11.20.1 labor lines carry their price in unitLaborPrice (unitPrice is null)
        hrs = q * float(i.get('unitLaborTime') or 3600) / 3600
        if 'INSTALL_SERVICE' in txt: out['installHrs'] += hrs; out['installAmt'] += q * price
        elif 'SRV-PROG' in txt: out['progHrs'] += hrs; out['progAmt'] += q * price
        else:
            nm = ' '.join(str(i.get(k) or '') for k in ('name', 'shortName')).upper()
            pn = {str(i.get('partNumber') or '').strip().upper(), str(i.get('model') or '').strip().upper()}
            if (i.get('allowanceType') == 'Labor' or 'FLAT RATE' in nm or pn & {'INSTALLATION', 'INSTALL'}) and 'SUPPLIES' not in str(i.get('category') or '').upper():
                out['flatAmt'] += (q or 1) * price
    return {k: round(v, 2) for k, v in out.items()}

def main():
    try: prev = json.loads(fs.fields(fs.call('pipeline/laborRevenue')).get('json') or '{}')
    except fs.FirestoreError as e:
        if e.code != 404: raise
        prev = {}
    old = prev.get('projects') or {}
    cutoff = (datetime.datetime.utcnow() - datetime.timedelta(days=470)).strftime('%Y-%m-%d')
    lite, page = [], 1
    while page <= 20:
        res = sp.api('Projects/GetProjects', {'includeArchived': 'true', 'page': page, 'pageSize': 100})
        got = res.get('projects') or []; lite += got
        if len(got) < 100: break
        page += 1
    out, fetched = {}, 0
    for p in lite:
        if (sp.utc(p.get('createdDate')) or '')[:10] < cutoff: continue
        pid, mod = p['id'], sp.utc(p.get('modifiedDate'))
        o = old.get(pid)
        price = sp.money(p.get('price'))  # v11.20.0 contract value (incl. accepted change orders and tax), refreshed every run
        if o and o.get('modified') == mod and o.get('v') == 2: out[pid] = dict(o, price=price); continue
        if fetched >= 200:
            if o: out[pid] = dict(o, price=price)
            continue
        try: d = sp.api('Projects/GetProject', {'id': pid}); fetched += 1
        except Exception as e:
            print(f'::warning::{p.get("name")}: {e}');
            if o: out[pid] = o
            continue
        rec = {'name': p.get('name'), 'number': p.get('number'), 'rep': d.get('salesperson') or '', 'won': sp.utc(d.get('opportunityWonDate')) or sp.utc(p.get('createdDate')),
               'completed': sp.utc(d.get('completedDate') or p.get('completedDate')), 'stage': p.get('stage'), 'modified': mod, 'price': price, 'v': 2}
        rec.update(amounts(d.get('items')))
        out[pid] = rec
    data = {'projects': out}
    if json.dumps(data, sort_keys=True) == json.dumps({'projects': old}, sort_keys=True):
        return print(f'::notice::Labor revenue unchanged ({len(out)} projects, {sp.calls} D-Tools calls)')
    data['generatedAt'] = sp.NOW
    fs.call('pipeline/laborRevenue', method='PATCH', body={'fields': {'json': fs.typed(json.dumps(data, ensure_ascii=False)), 'updatedAt': {'timestampValue': sp.NOW}}})
    print(f'::notice::Labor revenue: {len(out)} projects ({fetched} refreshed), {sp.calls} D-Tools calls')

if __name__ == '__main__':
    try: main()
    except fs.FirestoreError as e:
        print(f'::warning::Labor revenue skipped: {e}'); sys.exit(0 if e.code == 429 else 1)
