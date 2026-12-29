// v13.0.0 "Schedule job": THE INSTALL CALENDAR IN ASBC TOOLS IS THE SCHEDULING TRUTH. Nothing signs in to D-Tools or writes to it;
// Anthony copies changes into D-Tools by hand from the "D-Tools to update" card on his Home dashboard (dtools-update.js).
// (v11.65.0 this was "Send job to D-Tools", written into D-Tools by a bookmark / headless push; both are retired.)
// Entries: Firestore dtoolsTasks {kind job|followup, status requested -> approved -> done | failed | declined, number, pname, opp, client, rep,
// name, people[] (names), dates[], start, end, desc, by, byName, at, approvedBy, result {ok, quote, err, at}}.
// Admins' and leads' entries are approved at once; everyone else's (v13.3.0: anyone signed in) wait as pending on the calendar until
// Anthony, Ivan or Eugene approves (Teams heads-up: relay kind schedReq; the requester hears back: schedReqDone).
// Approving puts it on the calendar: a job goes onto the project's job (its labor quote, or a job made for it, counted 'asbc-schedule');
// a follow-up becomes its own job ("Follow-up · project") so the crew can log a report for it. Techs get the usual schedule message.
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const db = () => firebase.firestore(), COL = () => db().collection('dtoolsTasks');
  const PRESETS = [
    { label: 'Install day', name: 'Install', start: '09:00', end: '17:00' },
    { label: 'Pre-wire / rough-in', name: 'Rough-In', start: '09:00', end: '17:00' },
    { label: 'Trim / finish', name: 'Trim', start: '09:00', end: '17:00' },
    { label: 'Programming', name: 'Programming', start: '09:00', end: '13:00' },
    { label: 'Service call', name: 'Service Call', start: '09:00', end: '12:00' }];
  // v14.2.0 visit plans: a project's visits in order. quote.plan {name, steps: [{name, dates: []}]}; a step is scheduled once it has days
  const PLANS = { phased: { label: 'Rough-in → Trim → Programming', steps: ['Rough-In', 'Trim', 'Programming'] },
    full: { label: 'Rough-in → Trim → Install → Programming', steps: ['Rough-In', 'Trim', 'Install', 'Programming'] },
    install: { label: 'Install → Programming', steps: ['Install', 'Programming'] } };
  const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const day = s => s ? new Date(s + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : '';
  const span = ds => ds.length > 1 ? day(ds[0]) + ' – ' + day(ds[ds.length - 1]) + ' (' + ds.length + ' days)' : day(ds[0]);
  const t12 = v => { if (!v) return ''; const [h, m] = v.split(':').map(Number); return ((h % 12) || 12) + ':' + String(m).padStart(2, '0') + (h < 12 ? ' AM' : ' PM'); };
  const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const canSend = me => !!me && !!me.access;  // v13.3.0 anyone can ask; admins and leads add directly and approve
  const canApprove = me => !!me && (['admin', 'lead', 'installer'].includes(me.access) || me.role === 'tech' || !!me.canSchedule);  /* v14.37.0 Anthony and every installer schedule and approve; sales roles request */
  const INT = { store: 'Store Help', move: 'Product Move', event: 'Event Help' };  // v14.37.0 work with no project (no opportunity, no client contact)  // approve / decline other people's requests
  const canDirect = me => canApprove(me) || !!(me && me.canSchedule);  // v14.3.0 schedule, edit, move, cancel and book directly (installers with "Can schedule")
  const RELAY = 'https://yellow-cloud-830a.a-ward-612.workers.dev';
  async function notify(body) {
    try { const t = await firebase.auth().currentUser.getIdToken();
      const r = await fetch(RELAY + '/notify', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify(body) });
      return r.status; } catch (e) { return 'error'; }
  }

  // ---- the shared calendar copy (config/dtoolsEvents): one event per job per day; same rules as scripts/calendar_mirror.py ----
  function mirrorEvents(pairs, users, today) {
    const add = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
    const lo = add(today, -7), hi = add(today, 120), nameOf = e => ((users || {})[e] || {}).name || e, out = [];
    for (const [id, q] of pairs) {
      if (!q || q.isTemplate || q.jobDeleted || q.jobHidden || !['won', 'scheduled', 'submitted', 'closed'].includes(q.status)) continue;
      const sc = q.schedule || {}, pr = q.project || {}, j = q.job || {}, techs = (sc.techs || []).filter(Boolean), people = techs.map(nameOf);
      const label = pr.dtoolsProjectName || q.label || pr.customerName || 'Job', done = j.jobStatus === 'Complete' && j.submittedAt ? 'Completed' : '';
      for (const d of [...new Set(sc.dates || [])].sort()) { if (d < lo || d > hi) continue; const w = (sc.times || {})[d] || {};
        out.push({ id: 'q:' + id + ':' + d, kind: sc.calEvent ? 'event' : 'job', job: id, date: d, start: String(w.start || sc.start || '').slice(0, 5), end: String(w.end || sc.end || '').slice(0, 5),
          name: label, client: pr.dtoolsClientName || '', number: pr.dtoolsOppNumber || '', techs, people, crew: people, desc: (sc.notes || []).join(' / '), address: sc.address || '', status: done, stage: '', source: 'asbc' }); }
    }
    return out;
  }
  async function mirrorSave() {  // admins only (config is admin-write); everyone else's changes reach it with the hourly scripts/calendar_mirror.py
    const users = ((await db().collection('config').doc('users').get()).data() || {}).users || {}, today = ymd(new Date());
    const ref = db().collection('config').doc('dtoolsEvents'), old = (await ref.get()).data() || {};
    const pairs = (await db().collection('quotes').get()).docs.map(d => [d.id, d.data()]);
    const first = old.source !== 'asbc';
    const keep = (old.events || []).filter(e => (e.date || '') >= today && (e.legacy || (first && !e.job && !String(e.id || '').startsWith('q:')))).map(e => Object.assign({}, e, { legacy: true }));
    const events = mirrorEvents(pairs, users, today).concat(keep);
    await ref.set({ events, at: new Date().toISOString(), source: 'asbc' }, { merge: true });
    return events.length;
  }

  async function mirrorPatch(id) {  // v13.2.0 one job's days in the shared copy (leads can't rebuild it all); admins rebuild everything
    if (!id) return 0;
    const users = ((await db().collection('config').doc('users').get()).data() || {}).users || {}, today = ymd(new Date());
    const ref = db().collection('config').doc('dtoolsEvents'), old = (await ref.get()).data() || {}, q = (await db().collection('quotes').doc(id).get()).data();
    const events = (old.events || []).filter(e => e.job !== id).concat(mirrorEvents([[id, q]], users, today));
    await ref.update({ events, at: new Date().toISOString() });
    return events.length;
  }
  async function calPut(id) {  // v14.1.0 this job's entry in the calendar collection (what everyone's Install Calendar reads)
    if (!id) return;
    const users = ((await db().collection('config').doc('users').get()).data() || {}).users || {}, q = (await db().collection('quotes').doc(id).get()).data();
    const events = mirrorEvents([[id, q]], users, ymd(new Date())), ref = db().collection('calendar').doc(id);
    if (events.length) await ref.set({ job: id, events, at: new Date().toISOString() }); else await ref.delete().catch(() => {});
  }
  const mirrorAfter = (ME, id) => Promise.all([(ME && ME.access === 'admin' ? mirrorSave() : mirrorPatch(id)), calPut(id)]).catch(e => console.warn('calendar copy', e));

  // ---- v14.0.0 every schedule change goes through saveSchedule: clash check at the moment of saving, a change history on the job
  // (schedule.history, last 30: {at, by, byName, action, before, after}) and undo. Used by the job card editor, drag to reschedule and undo.
  const snap = sc => ({ dates: [...new Set((sc && sc.dates) || [])].sort(), techs: [...new Set((sc && sc.techs) || [])].sort(), start: (sc && sc.start) || '', end: (sc && sc.end) || '', times: (sc && sc.times) || {} });
  const mins = v => { if (!v) return null; const [h, m] = String(v).split(':').map(Number); return h * 60 + (m || 0); };
  async function clashes(id, next, users) {
    const ev = ((await db().collection('config').doc('dtoolsEvents').get()).data() || {}).events || [], out = [];
    const nm = e => String(((users || {})[e] || {}).name || e).split(' ')[0];
    for (const d of next.dates || []) {
      const w = (next.times || {})[d] || {}, a = mins(w.start || next.start), b = mins(w.end || next.end) || (a != null ? a + 120 : null);
      for (const e of ev) {
        if (e.date !== d || (id && e.job === id)) continue;
        const hit = (e.techs || []).filter(t => (next.techs || []).includes(t)); if (!hit.length) continue;
        const c = mins(e.start), f = mins(e.end) || (c != null ? c + 120 : null);
        if (a == null || c == null || (a < f && c < b)) out.push(hit.map(nm).join(', ') + ' already on ' + (e.name || 'a job') + ' · ' + day(d) + (e.start ? ' ' + t12(e.start) + (e.end ? '–' + t12(e.end) : '') : ' (all day)'));
      }
    }
    try {  // v14.2.0 penciled-in dates (not booked) on the same crew and day
      const TM = { ivan: 'LA', mina: 'LA', joseph: 'SF', eugene: 'SF' }, teamOf = e => TM[String(((users || {})[e] || {}).name || '').split(' ')[0].toLowerCase()] || '', nowI = new Date().toISOString();
      for (const d0 of (await db().collection('pencils').where('status', '==', 'active').get()).docs) { const p = d0.data(); if ((p.expires || '') < nowI) continue;
        const who = (next.techs || []).filter(t => (p.techs || []).length ? p.techs.includes(t) : (p.team && teamOf(t) === p.team));
        const days = (next.dates || []).filter(d => (p.dates || []).includes(d)); if (who.length && days.length) out.push(who.map(nm).join(', ') + ' penciled in for ' + (p.name || 'a deal') + ' by ' + String(p.byName || '').split(' ')[0] + ' · ' + days.map(day).join(', ')); }
    } catch (e) {}
    const names = (next.techs || []).map(e => ((users || {})[e] || {}).name).filter(Boolean);
    return [...new Set(out.concat(window.asbcDayConflicts ? asbcDayConflicts(names, next.dates || []) : []))];
  }
  async function saveSchedule(id, next, action, ME, opt) {
    opt = opt || {};
    const users = opt.users || ((await db().collection('config').doc('users').get()).data() || {}).users || {};
    if (!opt.force) { const c = await clashes(id, next, users); if (c.length) { const e = new Error(c.slice(0, 4).join(' · ')); e.clash = c; throw e; } }
    const ref = db().collection('quotes').doc(id), now = new Date().toISOString(); let before = null, after = null, removed = [], techs = [];
    await db().runTransaction(async tx => {
      const s = await tx.get(ref), q = s.data() || {}, sc = q.schedule || {};
      before = snap(sc); after = snap(Object.assign({}, sc, next)); removed = before.dates.filter(d => !after.dates.includes(d)); techs = before.techs;
      const h = (sc.history || []).concat({ at: now, by: ME.email, byName: ME.name || ME.email, action, before, after }).slice(-30);
      const upd = { 'schedule.dates': after.dates, 'schedule.techs': after.techs, 'schedule.start': after.start, 'schedule.end': after.end, 'schedule.times': after.times,
        'schedule.history': h, 'schedule.native': true, 'schedule.updatedAt': now, 'schedule.updatedBy': ME.email };
      if (next.notes) upd['schedule.notes'] = next.notes;
      if (!after.dates.length && q.status === 'scheduled' && !(q.job || {}).submittedAt) upd.status = 'won';
      else if (after.dates.length && ['won', 'draft'].includes(q.status)) upd.status = 'scheduled';
      tx.update(ref, upd);
    });
    const today = ymd(new Date());
    if (after.dates.some(d => d >= today) && after.techs.length) notify({ kind: 'schedule', quote: id, change: before.dates.length ? 'updated' : 'new' });
    else if (!after.dates.length && removed.some(d => d >= today) && techs.length) notify({ kind: 'schedule', quote: id, change: 'cancelled', removed });
    await mirrorAfter(ME, id);
    return { before, after };
  }
  async function undoLast(id, ME) {
    const q = (await db().collection('quotes').doc(id).get()).data() || {}, h = (q.schedule || {}).history || [], last = h[h.length - 1];
    if (!last) throw new Error('No change to undo');
    return saveSchedule(id, last.before, 'undo (' + last.action + ')', ME);
  }

  // ---- put an approved entry on the calendar ----
  // v14.6.0 the request's site address / client contact onto the job's schedule (only the parts that were filled in)
  function siteSet(site, x) { const o = {}; if (x && (x.requestedBy || x.by)) { o.requestedBy = String(x.requestedBy || x.by).toLowerCase(); o.requestedByName = x.requestedByName || x.byName || ''; }  // v14.6.3 who asked for the visit (the rep is CC'd on the client email)
    if (!site) return o; if (site.address) o.address = site.address;
    const c = {}; ['name', 'phone', 'email'].forEach(k => { if (site[k]) c[k] = site[k]; }); if (Object.keys(c).length) o.contact = c; return o; }
  async function apply(x, USERS) {
    const users = USERS || ((await db().collection('config').doc('users').get()).data() || {}).users || {};
    const byName = {}; Object.entries(users).forEach(([e, u]) => { if (u && u.name) byName[fold(u.name)] = e; });
    const techs = [], others = []; (x.people || []).forEach(n => { const e = byName[fold(n)]; e ? techs.push(e) : others.push(n); });
    const dates = [...new Set(x.dates || [])].sort(), times = {}; dates.forEach(d => { times[d] = { start: x.start || '', end: x.end || '' }; });
    const fu = x.kind === 'followup', internal = !!INT[x.kind], now = new Date().toISOString(), me = (firebase.auth().currentUser || {}).email || '';
    const note = [internal ? (x.desc || '') : fu ? 'Warranty repair: ' + (x.desc || '') : (x.name && x.name !== 'Install' ? x.name + (x.desc ? ': ' + x.desc : '') : x.desc || ''), others.length ? 'Also: ' + others.join(', ') : ''].filter(Boolean).join(' · ');
    let ref = null, q = null, change = 'new';
    if (!fu && !internal) {  // the project's open job: its labor quote (or a job made earlier), matched by D-Tools id, number or name
      const all = (await db().collection('quotes').get()).docs.filter(d => { const v = d.data(); return !v.isTemplate && !v.jobDeleted && !v.mergedInto; });
      const hit = d => { const v = d.data(), p = v.project || {}; return (x.opp && p.dtoolsOpportunityId === x.opp) || (x.number && p.dtoolsOppNumber === x.number) || (x.pname && [p.dtoolsProjectName, v.label].some(n => fold(n) === fold(x.pname))); };
      const open = all.filter(d => hit(d) && ['won', 'scheduled'].includes(d.data().status) && !(d.data().job || {}).submittedAt)
        .sort((a, b) => (a.data().counted === 'asbc-schedule' || a.data().counted === 'dtools-schedule' ? 1 : 0) - (b.data().counted === 'asbc-schedule' || b.data().counted === 'dtools-schedule' ? 1 : 0) || (b.data().isLocked ? 1 : 0) - (a.data().isLocked ? 1 : 0));
      if (open[0]) { ref = open[0].ref; q = open[0].data(); }
    }
    if (ref) {
      if (x.rep && !(q.project || {}).salesManagerName) await ref.update({ 'project.salesManagerName': x.rep }).catch(e => console.warn('rep', e));  // v14.7.0
      const sc = q.schedule || {}; change = (sc.dates || []).length ? 'updated' : 'new';
      const nd = [...new Set((sc.dates || []).concat(dates))].sort();
      await ref.set({ status: 'scheduled', schedule: { dates: nd, techs: [...new Set((sc.techs || []).concat(techs))], start: sc.start || x.start || '', end: sc.end || x.end || '',
        times: Object.assign({}, sc.times || {}, times), notes: note ? (sc.notes || []).concat(dates.length > 1 ? note : day(dates[0]) + ': ' + note).slice(-12) : (sc.notes || []),
        native: true, updatedAt: now, updatedBy: me, scheduledVia: x.id || '', visit: x.name || '', kind: sc.kind || (fu ? 'followup' : 'job'), ...siteSet(x.site, x),
        history: (sc.history || []).concat({ at: now, by: me, byName: x.byName || me, action: 'scheduled (' + (x.name || 'visit') + ')', before: snap(sc), after: snap({ dates: nd, techs: [...new Set((sc.techs || []).concat(techs))], times: Object.assign({}, sc.times || {}, times) }) }).slice(-30) } }, { merge: true });
    } else {
      const id = (internal ? 'job-int-' : fu ? 'job-fu-' : 'job-asbc-') + String(x.id || Date.now().toString(36)).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
      ref = db().collection('quotes').doc(id);
      await ref.set({ id, label: internal ? INT[x.kind] + (x.desc ? ' · ' + String(x.desc).replace(/\s+/g, ' ').slice(0, 60) : '') : (fu ? 'Warranty repair · ' : '') + (x.pname || x.number || 'Job'), noQuote: true, ...(internal ? { internal: true } : {}), status: 'scheduled', items: [], isTemplate: false, counted: 'asbc-schedule', updatedAt: new Date(),
        project: internal ? { customerName: INT[x.kind], salesManagerName: '' } : { customerName: x.pname || '', dtoolsProjectName: x.pname || '', dtoolsOpportunityId: x.opp || null, dtoolsOppNumber: x.number || '', dtoolsClientName: x.client || '', salesManagerName: x.rep || '' },
        schedule: { dates, techs, start: x.start || '', end: x.end || '', times, notes: note ? [note] : [], kind: internal ? x.kind : fu ? 'followup' : 'job', visit: x.name || '', native: true, updatedAt: now, updatedBy: me, scheduledVia: x.id || '', ...siteSet(x.site, x),
          history: [{ at: now, by: me, byName: x.byName || me, action: 'scheduled (' + (x.name || 'visit') + ')', before: snap({}), after: snap({ dates, techs, times }) }] } }, { merge: true });
    }
    if (!fu && !internal) try {  // v14.2.0 visit plan: start it (x.plan) and put this visit's days on its step
      const cur = ((await ref.get()).data() || {}).plan || null, tpl = PLANS[x.plan];
      let plan = cur || (tpl ? { name: tpl.label, key: x.plan, steps: tpl.steps.map(n => ({ name: n, dates: [] })) } : null);
      if (plan) { const nm = String(x.name || '').toLowerCase(), st = plan.steps.find(s => s.name.toLowerCase() === nm && !(s.dates || []).length) || plan.steps.find(s => s.name.toLowerCase() === nm);
        if (st) st.dates = [...new Set((st.dates || []).concat(dates))].sort(); await ref.set({ plan }, { merge: true }); }
    } catch (e) { console.warn('visit plan', e); }
    if (x.fromPencil) await db().collection('pencils').doc(x.fromPencil).update({ status: 'booked', bookedAt: now, bookedQuote: ref.id }).catch(() => {});  // v14.2.0
    const st = dates.some(d => d >= ymd(new Date())) && techs.length ? await notify({ kind: 'schedule', quote: ref.id, change }) : '';
    return { ok: true, quote: ref.id, change, notified: st, notFound: others, at: now };
  }
  async function applyApproved(USERS) {  // approved entries not on the calendar yet (a lead's entry the rules stopped, or older queue items)
    const out = [];
    for (const d of (await COL().where('status', '==', 'approved').get()).docs) {
      try { const r = await apply(Object.assign({ id: d.id }, d.data()), USERS); await d.ref.set({ status: 'done', result: r }, { merge: true }); out.push(d.id); await calPut(r.quote).catch(() => {}); }
      catch (e) { try { await d.ref.set({ status: 'failed', result: { ok: false, err: String(e.message || e).slice(0, 200), at: new Date().toISOString() } }, { merge: true }); } catch (x) {} }
    }
    if (out.length) try { await mirrorSave(); } catch (e) {}
    return out;
  }

  // ---- the dialog: form + list ----
  // v14.6.0 site address + client contact on requests (follow-ups, jobs, team requests). Saved on the job as schedule.address and
  // schedule.contact {name, phone, email}; the job card shows them whenever D-Tools has no contact / address for the project.
  function siteHtml(px, open, req) {  // v14.6.0 req (Schedule job): every field required, always open
    const i = (id, lbl, type, ph, ac) => `<div><label for="${px}${id}" style="font-weight:600">${lbl}${req ? ' *' : ''}</label><input id="${px}${id}" type="${type}" placeholder="${ph}" autocomplete="${ac}" maxlength="160"${req ? ' required' : ''}></div>`;
    return `<details id="${px}Site" ${open || req ? 'open' : ''} style="border:1px solid var(--tc-line,#E3E7EE);border-radius:10px;padding:6px 10px;margin-top:8px"${req ? ' data-req="1"' : ''}><summary style="cursor:pointer;font-weight:700">${req ? 'Confirm site address &amp; client contact' : 'Site address &amp; client contact <span style="font-weight:400;color:var(--tc-muted,#4B5563)">(optional)</span>'}</summary>
      ${i('Addr', 'Site address', 'text', 'Street, city, state, ZIP', 'street-address')}
      <div class="rqrow">${i('CName', 'Client contact', 'text', 'Name', 'name')}${i('CPhone', 'Phone', 'tel', '(555) 555-5555', 'tel')}</div>
      ${i('CEmail', 'Email', 'email', 'client@example.com', 'email')}
      <div id="${px}SiteNote" style="color:var(--tc-muted,#4B5563);font-size:12px;margin-top:4px">${req ? 'Required. Filled in from D-Tools or an earlier request when we have it: check it is right for this visit before saving.' : 'Filled in from the project when we have it. Change it if the visit is somewhere else or with someone else.'}</div></details>`;
  }
  function siteRead(root, px) {
    const g = id => ((root.querySelector('#' + px + id) || {}).value || '').trim();
    const s = { address: g('Addr').slice(0, 200), name: g('CName').slice(0, 80), phone: g('CPhone').slice(0, 40), email: g('CEmail').slice(0, 120).toLowerCase() };
    if (s.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.email)) return { error: 'That client email doesn\'t look right.' };
    if (s.phone && s.phone.replace(/\D/g, '').length < 7) return { error: 'That phone number looks too short.' };
    const box = root.querySelector('#' + px + 'Site'); if (box && box.dataset.req && !(s.address && s.name && s.phone && s.email)) return { error: 'Fill in the site address, client contact, phone and email.' };
    return s.address || s.name || s.phone || s.email ? s : null;
  }
  function siteFill(root, px, s, force) {
    if (!s) return; const set = (id, v) => { const el = root.querySelector('#' + px + id); if (el && v && (force || !el.value.trim())) el.value = v; };
    set('Addr', s.address); set('CName', s.name); set('CPhone', s.phone); set('CEmail', s.email);
  }
  // what we already know for a project: its jobs' D-Tools contact / site address, or an earlier request's
  async function siteLookup(p) {
    if (!p || !(p.opp || p.number || p.name)) return null;
    try { let qs = p.opp ? await db().collection('quotes').where('project.dtoolsOpportunityId', '==', p.opp).limit(10).get() : null;
      if ((!qs || qs.empty) && p.number) qs = await db().collection('quotes').where('project.dtoolsOppNumber', '==', p.number).limit(10).get();
      for (const d of (qs ? qs.docs : [])) { const x = d.data(), pr = x.project || {}, c = pr.clientContact || {}, sc = x.schedule || {}, k = sc.contact || {};
        const s = { address: sc.address || pr.siteAddress || '', name: c.name || k.name || '', phone: c.phone || k.phone || '', email: c.email || k.email || '' };
        if (s.address || s.phone || s.email) return s; } } catch (e) {}
    return null;
  }
  // v14.7.0 sales reps (and store leadership) for the Sales rep pickers
  const repNames = USERS => [...new Set(Object.entries(USERS || {}).filter(([e, u]) => u && u.name && ['manager', 'director', 'assistant'].includes(window.ASBCRoles ? ASBCRoles.accessOf(u, e) : u.access)).map(([e, u]) => u.name))].sort();
  async function form(ME, USERS, SEL, PRE) {  // v13.9.0 PRE: filled in from a team scheduling request {reqId, project, dates, people, start, end, desc, type}
    document.querySelectorAll('.icbg').forEach(x => x.remove());
    const bg = document.createElement('div'); bg.className = 'icbg';
    const today = ymd(new Date()), def = SEL && SEL >= today ? SEL : today, admin = ME.access === 'admin', direct = canDirect(ME);  // admins', leads' and schedulers' jobs skip approval
    const techs = Object.entries(USERS || {}).filter(([e, u]) => u && u.role === 'tech' && u.name).map(([e, u]) => u.name).sort();
    const chip = 'display:flex;align-items:center;gap:6px;font-weight:600;border:1px solid var(--tc-line,#E3E7EE);border-radius:8px;padding:6px 10px';
    bg.innerHTML = `<form class="ic rqf" role="dialog" aria-label="Schedule job" style="max-height:92vh;overflow:auto"><div class="ich"><div class="ict">Schedule job</div><button type="button" class="btn" data-x aria-label="Close">✕</button></div>
      <label>What are you scheduling?</label><div style="display:flex;gap:6px;flex-wrap:wrap"><label style="${chip}"><input type="radio" name="dtKind" value="job" checked style="width:auto;height:auto">Job on a project</label><label style="${chip}"><input type="radio" name="dtKind" value="followup" style="width:auto;height:auto">Warranty repair on a completed project</label>${Object.entries(INT).map(([k, t]) => `<label style="${chip}"><input type="radio" name="dtKind" value="${k}" style="width:auto;height:auto">${t}</label>`).join('')}</div>
      <div id="dtProjBox">
      <label for="dtProj" id="dtProjLbl">Project (won, in delivery)</label><input id="dtProj" list="dtProjL" placeholder="Loading projects…" autocomplete="off" required><datalist id="dtProjL"></datalist>
      <label for="dtRep">Sales rep</label><select id="dtRep"><option value="">No sales rep</option>${repNames(USERS).map(n => `<option>${esc(n)}</option>`).join('')}</select>
      <div style="color:var(--tc-muted,#4B5563);font-size:12px;margin-top:2px">Filled in from the project when we know it. Pick one if it's blank: they get the job updates and are CC'd on the client email.</div>
      </div>
      <div id="dtJobOnly">
      <label for="dtPlan">Visit plan (optional)</label><select id="dtPlan"><option value="">Single visit</option>${Object.entries(PLANS).map(([k, p]) => `<option value="${k}">${esc(p.label)}</option>`).join('')}</select>
      <div style="color:var(--tc-muted,#4B5563);font-size:12px;margin-top:2px">A plan lists the project's visits in order. You schedule the first one now; the job card then shows what's next with a <b>Schedule next step</b> button.</div>
      <label for="dtPre">Template</label><select id="dtPre">${PRESETS.map((p, i) => `<option value="${i}">${esc(p.label)}</option>`).join('')}<option value="">Custom</option></select>
      <label for="dtName">What's the visit?</label><input id="dtName" required>
      </div>
      <label>Installers</label><div id="dtPeople" style="display:flex;gap:6px;flex-wrap:wrap">${techs.map(n => `<label style="display:flex;align-items:center;gap:4px;font-weight:500;border:1px solid var(--tc-line,#E3E7EE);border-radius:8px;padding:4px 8px"><input type="checkbox" value="${esc(n)}" style="width:auto;height:auto">${esc(n)}</label>`).join('')}</div>
      <input id="dtOther" placeholder="Anyone else (comma separated, optional)" style="margin-top:6px">
      <div class="rqrow"><div><label for="dtD1">First day</label><input type="date" id="dtD1" required min="${today}" value="${def}"></div><div><label for="dtD2">Last day</label><input type="date" id="dtD2" min="${today}" value="${def}"></div></div>
      <label style="display:flex;align-items:center;gap:8px;font-weight:600"><input type="checkbox" id="dtWk" checked style="width:auto;height:auto"> Weekdays only</label>
      <div class="rqrow"><div><label for="dtS">Start</label><input type="time" id="dtS" required></div><div><label for="dtE">End</label><input type="time" id="dtE" required></div></div>
      <label for="dtDesc" id="dtDescLbl">Notes for the crew</label><textarea id="dtDesc" rows="3" maxlength="1000"></textarea>
      ${siteHtml('dt', true, true)}
      <div id="dtErr" style="color:var(--tc-bad,#B42318);font-size:13px;min-height:16px"></div>
      <div style="display:flex;gap:8px;justify-content:flex-end"><button type="submit" class="btn" id="dtGo" style="border-color:var(--tc-accent,#1F6FD1);color:var(--tc-accent-tx,#1F6FD1)">${direct ? 'Put on the calendar' : 'Send for approval'}</button></div>
      <div style="color:var(--tc-muted,#4B5563);font-size:12px;margin-top:6px">${direct ? 'It goes on the Install Calendar right away and the crew gets the usual message.' + (admin ? ' It shows up on your <b>D-Tools to update</b> list on Home.' : '') : 'It shows as pending on the Install Calendar until Anthony, Ivan or Eugene approves it.'}</div>
      <div id="dtQ" style="margin-top:14px;border-top:1px solid var(--tc-line,#E3E7EE);padding-top:10px"></div></form>`;
    let changed = false;
    const close = () => { bg.remove(); if (changed) location.reload(); };
    bg.addEventListener('click', e => { if (e.target === bg || e.target.closest('[data-x]')) close(); });
    document.body.appendChild(bg);
    const $ = id => bg.querySelector('#' + id);
    const pre = () => { const p = PRESETS[$('dtPre').value]; if (!p) return; $('dtName').value = p.name; $('dtS').value = p.start; $('dtE').value = p.end; };
    $('dtPre').onchange = pre; pre();
    $('dtPlan').onchange = () => { const p = PLANS[$('dtPlan').value]; if (!p) return; const i = PRESETS.findIndex(x => x.name === p.steps[0]); if (i >= 0) { $('dtPre').value = String(i); pre(); } };
    $('dtD1').onchange = e => { if (!$('dtD2').value || $('dtD2').value < e.target.value) $('dtD2').value = e.target.value; };
    let PROJ = [];
    try { PROJ = (await (window.asbcCol ? asbcCol('opportunities', 'updatedAt', 'ts', o => o.stageGroup === 'In Progress') : db().collection('opportunities').where('stageGroup', '==', 'In Progress').get())).docs.map(d => ({ opp: d.id, ...d.data() })).filter(p => !/lost|on hold/i.test(p.stage || '')).sort((a, b) => String(a.name).localeCompare(String(b.name))); } catch (e) {}
    $('dtProjL').innerHTML = PROJ.map(p => `<option value="${esc(p.number + ' — ' + p.name)}">${esc((p.clientName || '') + ' · ' + (p.stage || ''))}</option>`).join('');
    $('dtProj').placeholder = PROJ.length ? 'Type a project number, name or client' : 'Could not load projects';
    // follow-ups on completed projects: suggestions from finished job reports (free text allowed)
    let DONE = null;
    const loadDone = async () => { if (DONE) return DONE; const m = {};
      try { const q = ME.access === 'lead' ? db().collection('quotes').where('schedule.techs', 'array-contains', ME.email) : db().collection('quotes').where('status', 'in', ['submitted', 'closed']);
        (await q.get()).docs.forEach(d => { const x = d.data(), pr = x.project || {}, n = pr.dtoolsOppNumber || ''; const k = n || fold(pr.dtoolsProjectName || x.label); if (k && !m[k]) m[k] = { number: n, name: pr.dtoolsProjectName || x.label || pr.customerName || '', client: pr.dtoolsClientName || '', opp: pr.dtoolsOpportunityId || '', rep: pr.salesManagerName || '' }; }); } catch (e) {}
      return (DONE = Object.values(m).sort((a, b) => String(a.name).localeCompare(String(b.name)))); };
    const kind = () => (bg.querySelector('input[name="dtKind"]:checked') || {}).value || 'job';
    const optOf = p => (p.number ? p.number + ' — ' : '') + p.name;
    const setKind = async () => { const fu = kind() === 'followup', internal = !!INT[kind()];
      $('dtJobOnly').style.display = fu || internal ? 'none' : ''; $('dtProjBox').style.display = internal ? 'none' : ''; $('dtProj').required = !internal;  // v14.37.0 store help, product moves and event help need no project
      { const sb = $('dtSite'); if (internal) delete sb.dataset.req; else sb.dataset.req = '1'; sb.querySelectorAll('input').forEach(i => { i.required = !internal; }); sb.querySelector('summary').textContent = internal ? 'Address & contact (optional)' : 'Confirm site address & client contact'; sb.querySelectorAll('label').forEach(l => { l.textContent = l.textContent.replace(/ \*$/, '') + (internal ? '' : ' *'); }); const sn = $('dtSiteNote'); if (sn) sn.textContent = internal ? 'Only if the crew needs an address or someone to call.' : 'Required. Filled in from D-Tools or an earlier request when we have it: check it is right for this visit before saving.'; }
      if (internal) { $('dtDescLbl').textContent = 'What needs doing?'; $('dtGo').textContent = direct ? 'Put ' + INT[kind()].toLowerCase() + ' on the calendar' : 'Send for approval'; $('dtS').value = $('dtS').value || '09:00'; $('dtE').value = $('dtE').value || '13:00'; return; }
      $('dtProjLbl').textContent = fu ? 'Project (completed or any; type the number or name if it is not listed)' : 'Project (won, in delivery)';
      $('dtDescLbl').textContent = fu ? 'What needs repairing?' : 'Notes for the crew';
      if (fu) $('dtSite').open = true;  // v14.6.0
      $('dtGo').textContent = fu ? (direct ? 'Put warranty repair on the calendar' : 'Send warranty repair for approval') : (direct ? 'Put on the calendar' : 'Send for approval');
      const L = fu ? (await loadDone()).concat(PROJ.map(p => ({ number: p.number, name: p.name, client: p.clientName || '' }))) : PROJ.map(p => ({ number: p.number, name: p.name, client: p.clientName || '' }));
      $('dtProjL').innerHTML = L.map(p => `<option value="${esc(optOf(p))}">${esc(p.client || '')}</option>`).join('');
      if (fu) { $('dtS').value = $('dtS').value || '10:00'; $('dtE').value = $('dtE').value || '11:00'; } };
    bg.querySelectorAll('input[name="dtKind"]').forEach(r => r.onchange = setKind);
    if (PRE) {  // v13.9.0
      const p = PRE.project || {}, hit = PROJ.find(x => (p.opp && x.opp === p.opp) || (p.number && x.number === p.number));
      if (INT[PRE.kind]) { bg.querySelector('input[name="dtKind"][value="' + PRE.kind + '"]').checked = true; await setKind(); }
      else if (PRE.kind === 'followup') { bg.querySelector('input[name="dtKind"][value="followup"]').checked = true; await setKind(); if (p.name || p.number) $('dtProj').value = (p.number ? p.number + ' — ' : '') + (p.name || ''); }  // v14.13.0 from the Clients page
      else if (hit) $('dtProj').value = optOf(hit); else if (p.name) { bg.querySelector('input[name="dtKind"][value="followup"]').checked = true; await setKind(); $('dtProj').value = (p.number ? p.number + ' — ' : '') + p.name; }
      const ds = (PRE.dates || []).slice().sort(); if (ds[0]) { $('dtD1').value = ds[0]; $('dtD2').value = ds[ds.length - 1]; }
      if (/repair|service/i.test(PRE.type || '')) { $('dtPre').value = '4'; pre(); }
      if (PRE.visit) { const i = PRESETS.findIndex(p => p.name.toLowerCase() === String(PRE.visit).toLowerCase()); if (i >= 0) { $('dtPre').value = String(i); pre(); } else { $('dtPre').value = ''; $('dtName').value = PRE.visit; } }  // v14.2.0 next plan step
      if (PRE.start) $('dtS').value = PRE.start; if (PRE.end) $('dtE').value = PRE.end; else if (PRE.start) { const [h, m] = PRE.start.split(':').map(Number); $('dtE').value = String(Math.min(h + 4, 23)).padStart(2, '0') + ':' + String(m).padStart(2, '0'); }
      bg.querySelectorAll('#dtPeople input').forEach(c => { c.checked = (PRE.people || []).includes(c.value); });
      $('dtDesc').value = String(PRE.desc || '').slice(0, 1000);
      if (PRE.site) { siteFill(bg, 'dt', PRE.site, true); $('dtSite').open = true; }  // v14.6.0 from a team request
    }
    // v14.6.0 picking a project fills in the address / contact we already have for it
    $('dtProj').addEventListener('change', async () => { const typed = $('dtProj').value.trim(), p = PROJ.find(x => optOf(x) === typed) || ((DONE || []).find(x => optOf(x) === typed));
      if (!p) return; const rp = p.owner || p.rep || ''; if (rp && !$('dtRep').value) { const o = [...$('dtRep').options].find(x => x.value && (x.value === rp || fold(x.value) === fold(rp))); if (o) $('dtRep').value = o.value; else { $('dtRep').insertAdjacentHTML('beforeend', `<option>${esc(rp)}</option>`); $('dtRep').value = rp; } }  // v14.7.0
      const s = await siteLookup({ opp: p.opp, number: p.number, name: p.name }); if (s) siteFill(bg, 'dt', s, false); });
    if (PRE && PRE.project && !PRE.site) siteLookup(PRE.project).then(s => s && siteFill(bg, 'dt', s, false));
    if (PRE && PRE.project && PRE.project.rep && !$('dtRep').value) { const o = [...$('dtRep').options].find(x => x.value && fold(x.value) === fold(PRE.project.rep)); if (o) $('dtRep').value = o.value; }  // v14.13.0
    bg.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault(); const err = $('dtErr'), v = id => $(id).value.trim();
      const fu = kind() === 'followup', typed = v('dtProj');
      const internal = !!INT[kind()];
      let p = internal ? { number: '', name: '', clientName: '', opp: '' } : PROJ.find(x => optOf(x) === typed) || PROJ.find(x => x.number === typed);
      if (p) p = { number: p.number, name: p.name, clientName: p.clientName, opp: p.opp, rep: p.owner || '' };
      if (internal && !v('dtDesc')) { err.textContent = 'Say what needs doing.'; return; }
      if (!p && fu) { const L = await loadDone(), q = L.find(x => optOf(x) === typed) || L.find(x => x.number && x.number === typed);
        p = q ? { number: q.number, name: q.name, clientName: q.client, opp: q.opp || '', rep: q.rep || '' } : (typed.length >= 3 ? { number: /^[A-Z]{1,4}-?P?-?\d/i.test(typed) && !/\s/.test(typed) ? typed : '', name: typed, clientName: '', opp: '', rep: '' } : null); }
      if (!p) { err.textContent = fu ? 'Type the project number or name (at least 3 characters).' : 'Pick the project from the list.'; return; }
      if (fu && !v('dtDesc')) { err.textContent = 'Say what needs repairing.'; return; }
      const site = siteRead(bg, 'dt'); if (site && site.error) { err.textContent = site.error; $('dtSite').open = true; return; }  // v14.6.0
      const a = v('dtD1'), z = v('dtD2') || a, wk = $('dtWk').checked, dates = [];
      if (z < a) { err.textContent = 'The last day must be on or after the first day.'; return; }
      for (let x = a; x <= z && dates.length < 31; x = ymd(new Date(new Date(x + 'T12:00:00').getTime() + 864e5))) { const w = new Date(x + 'T12:00:00').getDay(); if (!wk || (w > 0 && w < 6) || x === a) dates.push(x); }
      if ((!fu && !internal && !v('dtName')) || !v('dtS') || !v('dtE')) { err.textContent = fu ? 'Fill in start and end.' : 'Fill in what the visit is, start and end.'; return; }
      if (v('dtE') <= v('dtS')) { err.textContent = 'The end time must be after the start.'; return; }
      const people = [...bg.querySelectorAll('#dtPeople input:checked')].map(x => x.value).concat(v('dtOther').split(',').map(s => s.trim()).filter(Boolean)).slice(0, 8);
      { const hit = window.asbcDayConflicts ? asbcDayConflicts(people, dates) : [];  // v11.73.0 off / blocked days on the Install Calendar
        if (hit.length) { err.textContent = [...new Set(hit)].slice(0, 4).join(' · ') + '. Pick other people or days.'; return; } }
      { const base = window.asbcBaseOff ? asbcBaseOff(dates, people) : [];  // v11.74.0 weekends and major holidays are off for everyone by default
        if (base.length && !confirm('All installers are off on ' + base.join(', ') + '. Schedule anyway?')) return; }
      if (direct) {  // v14.0.0 double booking check at the moment of saving
        const byN = {}; Object.entries(USERS || {}).forEach(([e, u]) => { if (u && u.name) byN[fold(u.name)] = e; });
        const em = people.map(n => byN[fold(n)]).filter(Boolean), times = {}; dates.forEach(x => { times[x] = { start: v('dtS'), end: v('dtE') }; });
        try { const c = await clashes(null, { dates, techs: em, times, start: v('dtS'), end: v('dtE') }, USERS); if (c.length && !confirm('Heads up:\n• ' + c.slice(0, 6).join('\n• ') + '\n\nBook it anyway?')) return; } catch (x) {}
      }
      const d = { kind: internal ? kind() : fu ? 'followup' : 'job', status: direct ? 'approved' : 'requested', number: p.number || '', pname: p.name || '', opp: p.opp || '', client: p.clientName || '', rep: p.rep || '',
        name: internal ? INT[kind()] : fu ? 'Warranty repair' : v('dtName').slice(0, 120), people, dates, start: v('dtS'), end: v('dtE'), desc: v('dtDesc').slice(0, 1000), by: ME.email, byName: ME.name || ME.email, at: new Date().toISOString() };
      if (direct) { d.approvedBy = ME.email; d.approvedAt = d.at; }
      if (site) d.site = site;  // v14.6.0
      if ($('dtRep').value && !internal) d.rep = $('dtRep').value;  // v14.7.0 picked or confirmed sales rep
      if (PRE && PRE.reqBy) { d.requestedBy = PRE.reqBy; d.requestedByName = PRE.reqByName || ''; }  // v14.6.3 a team request: the rep who sent it
      if (!fu && !internal && $('dtPlan').value) d.plan = $('dtPlan').value;  // v14.2.0
      $('dtGo').disabled = true; err.textContent = '';
      try {
        if (PRE && PRE.reqId) d.fromRequest = PRE.reqId;
        if (PRE && PRE.penId) d.fromPencil = PRE.penId;  // v14.2.0
        const ref = await COL().add(d); let msg = 'Sent for approval (Anthony, Ivan or Eugene). It shows as pending on the calendar.';
        if (!direct) notify({ kind: 'schedReq', req: ref.id });
        if (direct) { try { const r = await apply(Object.assign({ id: ref.id }, d), USERS); await ref.set({ status: 'done', result: r }, { merge: true }).catch(() => {}); changed = true;
            await mirrorAfter(ME, r.quote);
            if (PRE && PRE.reqId) { try { await db().collection('teamRequests').doc(PRE.reqId).update({ status: 'scheduled', closedBy: ME.email, closedAt: firebase.firestore.FieldValue.serverTimestamp() }); notify({ kind: 'teamReqDone', req: PRE.reqId }); PRE.reqId = ''; } catch (x) {} }  // v13.9.0 the hold clears itself
            msg = 'On the Install Calendar.' + ((r.notFound || []).length ? ' Not in User Roles (added to the notes): ' + r.notFound.join(', ') + '.' : ''); }
          catch (x) { msg = 'Saved. Anthony\'s calendar adds it the next time it opens (' + (x.code || x.message || x) + ').'; } }
        bg.querySelector('form').reset(); pre(); $('dtD1').value = def; $('dtD2').value = def; $('dtGo').disabled = false; err.style.color = '#0E7A4D'; err.textContent = msg; listQ(); badge(ME); if (window.asbcPendReload) asbcPendReload();
      } catch (x) { $('dtGo').disabled = false; err.style.color = '#B42318'; err.textContent = 'Could not save: ' + (x.message || x); }
    });
    async function listQ() {
      const box = $('dtQ'); if (!box) return;
      let L = []; try { L = (await COL().get()).docs.map(d => ({ id: d.id, ...d.data() })); } catch (e) { box.innerHTML = ''; return; }
      if (!canApprove(ME)) L = L.filter(x => x.by === ME.email);  // v13.3.0 people who can't approve see their own requests
      const open = L.filter(x => ['requested', 'approved', 'failed'].includes(x.status)).sort((a, b) => String(a.at).localeCompare(String(b.at)));
      const recent = L.filter(x => ['done', 'declined'].includes(x.status)).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 5);
      const badgeOf = s => ({ requested: '<span style="color:var(--tc-warn,#92400E)">NEEDS APPROVAL</span>', approved: '<span style="color:var(--tc-accent-tx,#1F6FD1)">APPROVED</span>', failed: '<span style="color:var(--tc-bad,#B42318)">FAILED</span>', done: '<span style="color:var(--tc-good,#0E7A4D)">ON THE CALENDAR</span>', declined: '<span style="color:var(--tc-muted,#4B5563)">DECLINED</span>' }[s] || esc(s));
      const row = x => `<div style="border:1px solid var(--tc-line,#E3E7EE);border-radius:10px;padding:8px 10px;margin-bottom:6px;font-size:13px">
        <div style="display:flex;justify-content:space-between;gap:8px"><b>${esc(x.kind === 'followup' ? 'Warranty repair' : x.name)} · ${esc(x.pname || x.number)}</b><span style="font-size:11px;font-weight:700">${badgeOf(x.status)}</span></div>
        <div style="color:var(--tc-muted,#4B5563)">${esc(span(x.dates || []))} · ${esc(t12(x.start))}–${esc(t12(x.end))}${(x.people || []).length ? ' · ' + esc(x.people.join(', ')) : ''} · by ${esc(x.byName || x.by)}</div>
        ${x.result && x.result.err ? `<div style="color:var(--tc-bad,#B42318)">${esc(x.result.err)}</div>` : ''}${x.status === 'declined' && x.reply ? `<div style="color:var(--tc-muted,#4B5563)">Declined: ${esc(x.reply)}</div>` : ''}
        ${!canApprove(ME) && x.status === 'requested' ? `<div style="margin-top:6px"><button type="button" class="btn" style="height:28px" data-dq="${esc(x.id)}" data-st="del">Withdraw</button></div>` : ''}
        ${canApprove(ME) ? `<div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap">${x.status === 'requested' ? `<button type="button" class="btn" style="height:28px" data-dq="${esc(x.id)}" data-st="approved">Approve</button><button type="button" class="btn" style="height:28px" data-dq="${esc(x.id)}" data-st="declined">Decline</button>` : ''}${['approved', 'failed'].includes(x.status) ? `<button type="button" class="btn" style="height:28px" data-dq="${esc(x.id)}" data-st="approved">Put on calendar</button>` : ''}${admin && ['requested', 'approved', 'failed', 'declined'].includes(x.status) ? `<button type="button" class="btn" style="height:28px" data-dq="${esc(x.id)}" data-st="del">Remove</button>` : ''}</div>` : ''}</div>`;
      box.innerHTML = `<div style="font-weight:700;margin-bottom:6px">Waiting (${open.length})</div>${open.map(row).join('') || '<div style="color:var(--tc-muted,#4B5563);font-size:13px">Nothing waiting.</div>'}${recent.length ? `<details style="margin-top:6px"><summary style="cursor:pointer;font-size:13px">Recent (${recent.length})</summary>${recent.map(row).join('')}</details>` : ''}`;
    }
    bg.addEventListener('click', async e => { const b = e.target.closest('[data-dq]'); if (!b) return; b.disabled = true;
      try { const ref = COL().doc(b.dataset.dq);
        if (b.dataset.st === 'del') { if (!confirm('Remove this request? Jobs already on the calendar stay.')) { b.disabled = false; return; } await ref.delete(); }
        else if (b.dataset.st === 'approved') { const x = (await ref.get()).data() || {}; await ref.set({ status: 'approved', approvedBy: ME.email, approvedAt: new Date().toISOString(), result: null }, { merge: true });
          const r = await apply(Object.assign({ id: ref.id }, x), USERS); await ref.set({ status: 'done', result: r, decidedBy: ME.email }, { merge: true }); await mirrorAfter(ME, r.quote); changed = true;
          if (x.by && x.by !== ME.email) notify({ kind: 'schedReqDone', req: ref.id }); }
        else if (b.dataset.st === 'declined') { const why = prompt('Decline this request? Optional reason for the requester:', ''); if (why === null) { b.disabled = false; return; }
          await ref.set({ status: 'declined', decidedBy: ME.email, reply: String(why).slice(0, 300) }, { merge: true }); notify({ kind: 'schedReqDone', req: ref.id }); }
        else await ref.set({ status: b.dataset.st }, { merge: true });
        listQ(); badge(ME); if (window.asbcPendReload) asbcPendReload(); } catch (x) { b.disabled = false; alert('Could not update: ' + (x.message || x)); } });
    listQ();
  }
  async function badge(ME) {
    const b = document.getElementById('dtBtn'); if (!b || !canApprove(ME)) return;
    try { const s = await COL().where('status', 'in', ['requested', 'failed']).get(); const n = s.size; b.textContent = 'Schedule job' + (n ? ` (${n} waiting)` : ''); } catch (e) {}
  }
  window.asbcMirrorEvents = mirrorEvents;
  window.asbcMirrorSave = mirrorSave;
  window.asbcMirrorPatch = mirrorPatch;
  window.asbcCalPut = calPut;
  // v14.1.0 first fill of the calendar collection (admin; the calendar only switches to it once calendar/_meta exists)
  window.asbcCalSeed = async function () {
    const users = ((await db().collection('config').doc('users').get()).data() || {}).users || {}, today = ymd(new Date());
    const old = (await db().collection('config').doc('dtoolsEvents').get()).data() || {}, by = {};
    mirrorEvents((await db().collection('quotes').get()).docs.map(d => [d.id, d.data()]), users, today).forEach(e => (by[e.job] = by[e.job] || []).push(e));
    const leg = (old.events || []).filter(e => e.legacy && (e.date || '') >= today); if (leg.length) by.legacy = leg;
    const ids = Object.keys(by), at = new Date().toISOString();
    for (let i = 0; i < ids.length; i += 400) { const b = db().batch(); ids.slice(i, i + 400).forEach(k => b.set(db().collection('calendar').doc(k), { job: k === 'legacy' ? '' : k, events: by[k], at })); await b.commit(); }
    await db().collection('calendar').doc('_meta').set({ at, by: 'app', docs: ids.length });
    return ids.length;
  };
  // v14.6.1 edit the site address / client contact on a job that is already on the calendar (calendar job card, job page)
  const canSite = (me, q) => !!me && (['admin', 'management', 'director', 'assistant', 'lead'].includes(me.access) || !!me.canSchedule || (!!me.name && ((q && q.project) || {}).salesManagerName === me.name));
  const siteOf = q => { const p = (q && q.project) || {}, c = p.clientContact || {}, sc = (q && q.schedule) || {}, k = sc.contact || {};
    return { address: sc.address || p.siteAddress || '', name: k.name || c.name || '', phone: k.phone || c.phone || '', email: k.email || c.email || '' }; };
  function siteEdit(qid, q, ME, done, USERS) {  // v14.7.0 + sales rep
    const bg = document.createElement('div'); bg.className = 'icbg'; bg.style.zIndex = '1001';
    bg.innerHTML = `<form class="ic rqf" role="dialog" aria-label="Site and client contact" style="max-width:460px"><div class="ich"><div class="ict">Sales rep, site &amp; client contact</div><button type="button" class="btn" data-x aria-label="Close">✕</button></div>
      <div style="color:var(--tc-muted,#4B5563);font-size:13px">${esc(((q.project || {}).dtoolsProjectName) || q.label || '')}</div>
      <label for="seRep">Sales rep</label><select id="seRep"><option value="">No sales rep</option>${[...new Set(repNames(USERS || window.__asbcUsers || {}).concat((q.project || {}).salesManagerName ? [q.project.salesManagerName] : []))].sort().map(n => `<option ${n === (q.project || {}).salesManagerName ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
      ${siteHtml('se', true, false)}
      <div id="seErr" style="color:var(--tc-bad,#B42318);font-size:13px;min-height:16px;margin-top:6px"></div>
      <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn" data-x>Cancel</button><button type="submit" class="btn" id="seGo" style="background:var(--tc-accent,#1F6FD1);border-color:var(--tc-accent,#1F6FD1);color:var(--tc-on-accent,#FFFFFF)">Save</button></div></form>`;
    bg.addEventListener('click', e => { if (e.target === bg || e.target.closest('[data-x]')) bg.remove(); });
    document.body.appendChild(bg); siteFill(bg, 'se', siteOf(q), true);
    const sum = bg.querySelector('summary'); if (sum) sum.innerHTML = 'Address and contact for this job';
    bg.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault(); const err = bg.querySelector('#seErr'), s = siteRead(bg, 'se');
      if (s && s.error) { err.textContent = s.error; return; }
      const v = s || { address: '', name: '', phone: '', email: '' }, sc = q.schedule || {}, now = new Date().toISOString();
      const contact = {}; ['name', 'phone', 'email'].forEach(k => { if (v[k]) contact[k] = v[k]; });
      bg.querySelector('#seGo').disabled = true;
      try {
        const rep = bg.querySelector('#seRep').value, repCh = rep !== ((q.project || {}).salesManagerName || '');
        await db().collection('quotes').doc(qid).update({ ...(repCh ? { 'project.salesManagerName': rep } : {}), 'schedule.address': v.address || '', 'schedule.contact': contact, 'schedule.updatedAt': now, 'schedule.updatedBy': ME.email,  // update: a cleared field really clears
          'schedule.history': (sc.history || []).concat({ at: now, by: ME.email, byName: ME.name || ME.email, action: 'site / contact updated', before: snap(sc), after: snap(sc) }).slice(-30) });
        q.schedule = Object.assign({}, sc, { address: v.address || '', contact }); if (repCh) q.project = Object.assign({}, q.project || {}, { salesManagerName: rep }); await mirrorAfter(ME, qid);
        bg.remove(); if (done) done(q);
      } catch (x) { bg.querySelector('#seGo').disabled = false; err.textContent = 'Could not save: ' + (x.code || x.message || x); }
    });
  }
  window.asbcSite = { html: siteHtml, read: siteRead, fill: siteFill, lookup: siteLookup, edit: siteEdit, can: canSite, of: siteOf };  // v14.6.0
  // v14.37.0 Approve a request straight onto the calendar (no Schedule job form): d = the same record the form saves
  async function book(ME, USERS, d) {
    const ref = await COL().add(Object.assign({ status: 'approved', by: ME.email, byName: ME.name || ME.email, at: new Date().toISOString(), approvedBy: ME.email, approvedAt: new Date().toISOString() }, d));
    const r = await apply(Object.assign({ id: ref.id }, d), USERS); await ref.set({ status: 'done', result: r }, { merge: true }).catch(() => {});
    await mirrorAfter(ME, r.quote); return r;
  }
  window.asbcDtTasks = { INT, book, form, badge, canSend, canApprove, canDirect, apply, applyApproved, saveSchedule, undoLast, clashes, snap };
})();
