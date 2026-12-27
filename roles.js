// v8.29.0 Roles and what each one can open. Used by every page (home, calculator, calendar, job recaps,
// quote log, user roles). The Firestore rules enforce the database side
// (user roles admin-only, pipeline admin + sales director, installers only their assigned jobs).
// A user's role is config/users[email].access. Older entries without it are read from role/allQuotes.
(function () {
  const DEFS = {
    admin:     { label: 'Admin',          pages: ['projects', 'myday', 'calendar', 'clients', 'calculator', 'recaps', 'expenses', 'quotes', 'users', 'storecal', 'design', 'knowledge', 'laborreview', 'help'], quotes: 'all',  recaps: 'all' },
    management:{ label: 'Management',     pages: ['projects', 'myday', 'calendar', 'clients', 'calculator', 'recaps', 'expenses', 'quotes', 'storecal', 'design', 'knowledge', 'help'], quotes: 'all',  recaps: 'all-view' },  // v9.5.0 non-store managers: see everything read-only, no User Roles
    director:  { label: 'Store Director', pages: ['projects', 'calendar', 'clients', 'calculator', 'quotes', 'storecal', 'design', 'knowledge', 'help'],                    quotes: 'all',  recaps: 'none' },
    assistant: { label: 'Assistant Store Director', pages: ['projects', 'calendar', 'clients', 'calculator', 'quotes', 'storecal', 'design', 'knowledge', 'help'],          quotes: 'all',  recaps: 'none' },  // v11.25.0 same rights as Store Director
    manager:   { label: 'Sales Manager',  pages: ['projects', 'calendar', 'clients', 'calculator', 'quotes', 'storecal', 'design', 'knowledge', 'help'],                                quotes: 'own',  recaps: 'none' },
    lead:      { label: 'Team Lead',      pages: ['projects', 'myday', 'calendar', 'clients', 'calculator', 'recaps', 'quotes', 'storecal', 'design', 'knowledge', 'help'],                                     quotes: 'all',  recaps: 'assigned' },
    installer: { label: 'Installer',      pages: ['myday', 'calendar', 'clients', 'recaps', 'storecal', 'design', 'knowledge', 'help'],                                                             quotes: 'none', recaps: 'assigned' }
  };
  const ORDER = ['admin', 'management', 'director', 'assistant', 'manager', 'lead', 'installer'];
  const PAGES = {
    calendar:    { label: 'Install Calendar',   href: './calendar.html' },
    myday:       { label: 'My day',             href: './myday.html' },  // v14.18.0
    clients:     { label: 'Clients',            href: './clients.html' },  // v14.11.0
    projects:    { label: 'Projects',           href: './projects.html' },  // v14.30.0 large multi-phase projects
    calculator:  { label: 'Labor Calculator',   href: './index.html?calc=1' },
    recaps:      { label: 'Job Recaps',         href: './jobs.html' },
    expenses:    { label: 'Project Expenses',   href: './expenses.html' },
    quotes:      { label: 'Quote Log',          href: './log.html' },
    users:       { label: 'User Roles',         href: './users.html' },
    storecal:    { label: 'Store Calendar',     href: './store-calendar.html' },
    design:      { label: 'Design Center',      href: './design.html' },
    knowledge:   { label: 'Knowledge Center',   href: './knowledge.html' },
    help:        { label: 'Help',               href: './help.html' },  // v14.34.0 sales rep scheduling guide
    laborreview: { label: 'Labor Review',       href: './labor-review.html' }
  };
  // The fields older code reads (role: admin | rep | tech, allQuotes) for each role.
  const LEGACY = { admin: { role: 'admin', allQuotes: true }, management: { role: 'rep', allQuotes: true }, director: { role: 'rep', allQuotes: true }, assistant: { role: 'rep', allQuotes: true }, manager: { role: 'rep', allQuotes: false },
                   lead: { role: 'tech', allQuotes: true }, installer: { role: 'tech', allQuotes: false } };
  const OWNER = 'a.ward@asbc.us';
  function accessOf(p, email) {
    if (String(email || '').toLowerCase() === OWNER) return 'admin';
    if (!p) return null;
    if (p.access && DEFS[p.access]) return p.access;
    if (p.role === 'admin') return 'admin';
    if (p.role === 'tech') return p.allQuotes ? 'lead' : 'installer';
    return p.allQuotes ? 'director' : 'manager';
  }
  const isDirector = a => a === 'director' || a === 'assistant';  // v11.25.0 Store Director or Assistant Store Director
  const can = (access, page) => !!(DEFS[access] && DEFS[access].pages.includes(page));
  function deny(page, el) {
    const box = el || document.body;
    box.innerHTML = `<div style="max-width:520px;margin:60px auto;text-align:center;color:var(--tc-tx2,#374151);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif">
      <div style="font-size:18px;font-weight:700;color:var(--tc-tx,#1F2937)">${(PAGES[page] || {}).label || 'This page'} isn't part of your role</div>
      <div style="margin-top:8px;font-size:14px">Ask Anthony if you need access.</div>
      <a href="./home.html" style="display:inline-block;margin-top:16px;padding:10px 16px;border-radius:10px;background:var(--tc-accent,#1F6FD1);color:var(--tc-on-accent,#FFFFFF);font-weight:700;text-decoration:none">Back to Home</a></div>`;
  }
  // v14.23.0 one read of every job per page load (the Dashboard read them 5 times: alerts, health, D-Tools to update, won jobs x2)
  let _qP = null, _qAt = 0;
  window.asbcAllQuotes = function () { if (!_qP || Date.now() - _qAt > 20000) { _qAt = Date.now(); _qP = firebase.firestore().collection('quotes').get(); _qP.catch(() => { _qP = null; }); } return _qP; };
  // v14.25.0 device copy of a big, slow-changing collection (opportunities: 311 docs, clients: 304). The first visit of a day reads
  // it all; after that only documents changed since the last look are read (field = the collection's "last changed" field, kind
  // 'ts' for a Firestore timestamp, 'iso' for an ISO string). Kept per signed-in person in localStorage; a full re-read every 24 h
  // picks up deletions. Returns a snapshot-like { docs: [{ id, data() }], size, empty }. Falls back to a plain read on any problem.
  window.asbcCol = async function (name, field, kind, where) {
    const db = firebase.firestore(), u = firebase.auth().currentUser, key = 'asbcCol:' + name + ':' + ((u && u.email) || '').toLowerCase();
    const wrap = docs => { const L = Object.entries(docs).filter(([, d]) => !where || where(d)).map(([id, d]) => ({ id, data: () => d })); return { docs: L, size: L.length, empty: !L.length, forEach: f => L.forEach(f) }; };
    const plain = async () => { const o = {}; (await db.collection(name).get()).docs.forEach(d => { o[d.id] = d.data(); }); return o; };
    try {
      let st = null; try { st = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) {}
      const started = new Date(Date.now() - 5 * 60000).toISOString();  // 5 min overlap for clock differences
      if (!st || !st.docs || Date.now() - (st.full || 0) > 24 * 3600e3) st = { full: Date.now(), last: started, docs: await plain() };
      else { const since = kind === 'ts' ? firebase.firestore.Timestamp.fromDate(new Date(st.last)) : st.last;
        (await db.collection(name).where(field, '>', since).get()).docs.forEach(d => { st.docs[d.id] = d.data(); }); st.last = started; }
      try { localStorage.setItem(key, JSON.stringify(st)); } catch (e) { try { localStorage.removeItem(key); } catch (e2) {} }
      return wrap(JSON.parse(JSON.stringify(st.docs)));
    } catch (e) { console.warn('asbcCol', name, e); return wrap(await plain()); }
  };
  window.ASBCRoles = { DEFS, ORDER, PAGES, LEGACY, OWNER, accessOf, can, deny, isDirector };
  // v8.33.0 install teams by the assigned techs' first names: SF Team = Joseph, Eugene (orange); LA Team = Ivan, Mina (blue)
  const TEAMS = { SF: ['joseph', 'eugene'], LA: ['ivan', 'mina'] };
  function ofNames(names) { const f = (names || []).map(n => String(n || '').trim().split(/[\s@.]+/)[0].toLowerCase());
    const sf = f.some(n => TEAMS.SF.includes(n)), la = f.some(n => TEAMS.LA.includes(n)); return sf && la ? 'BOTH' : sf ? 'SF' : la ? 'LA' : ''; }
  const ofEmails = (emails, users) => ofNames((emails || []).map(e => ((users || {})[e] || {}).name || e));
  window.ASBCTeams = { TEAMS, ofNames, ofEmails };
})();
