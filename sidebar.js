// v11.0.0 ASBC Tools sidebar (D-Tools style). Desktop: fixed blue sidebar on the left. Phones: blue top bar with a
// menu button that slides the same sidebar in. Links follow the signed-in person's role (roles.js), like nav.js.
// The old top-menu links (nav.js / the calculator header) are hidden by tools.css; buttons marked data-keep stay in the page header.
(function () {
  if (window.ASBCSidebar) return;
  const APP_VER = '14.41.0', APP_DATE = '2026-12-30';  // v11.15.0 shown under the logo; kept in step by scripts/release.py bump
  const LINKS = [
    ['home', 'Dashboard', './home.html?dash=1', '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>'],
    ['myday', 'My day', './myday.html', '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'],  // v14.18.0
    ['calculator', 'Calculator', './index.html?calc=1', '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 12h2M12 12h2M8 16h2M12 16h2"/>'],
    ['recaps', 'Jobs', './jobs.html', '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>'],
    ['calendar', 'Install Calendar', './calendar.html', '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'],
    ['projects', 'Projects', './projects.html', '<path d="M4 6h9M4 12h14M4 18h7"/><circle cx="17" cy="6" r="1.5"/><circle cx="15" cy="18" r="1.5"/>'],  // v14.30.0
    ['clients', 'Clients', './clients.html', '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'],  // v14.11.0
    ['quotes', 'Quote Log', './log.html', '<path d="M7 4h10l3 3v13H4V4z"/><path d="M8 11h8M8 15h6"/>'],
    ['expenses', 'Project Expenses', './expenses.html', '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/>'],
    ['knowledge', 'Knowledge Center', './knowledge.html', '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5v14z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/><path d="M9 7h7M9 11h5"/>'],
    ['storecal', 'Store Calendar', './store-calendar.html', '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/><circle cx="9" cy="15" r="1.5"/><path d="M13 17c.5-1.5 1.5-2.5 3-2.5"/>'],
    ['design', 'Design Center', './design.html', '<circle cx="13.5" cy="6.5" r="1.5"/><circle cx="17.5" cy="10.5" r="1.5"/><circle cx="8.5" cy="7.5" r="1.5"/><circle cx="6.5" cy="12.5" r="1.5"/><path d="M12 2a10 10 0 0 0 0 20c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.4A5.6 5.6 0 0 0 22 9.8C22 5.5 17.5 2 12 2z"/>'],
    ['help', 'Help', './help.html', '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17h.01"/>'],  // v14.34.0
    ['laborreview', 'Labor Review', './labor-review.html', '<path d="M12 8v4l3 2"/><circle cx="12" cy="12" r="9"/>'],
    ['users', 'User Roles', './users.html', '<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0M16 11a3 3 0 1 0 0-6M21 20a6 6 0 0 0-4-5.6"/>']];
  const PAGE = { 'home.html': 'home', 'index.html': 'calculator', '': 'calculator', 'jobs.html': 'recaps', 'calendar.html': 'calendar', 'clients.html': 'clients', 'projects.html': 'projects', 'help.html': 'help', 'myday.html': 'myday', 'log.html': 'quotes', 'expenses.html': 'expenses', 'users.html': 'users', 'store-calendar.html': 'storecal', 'design.html': 'design', 'knowledge.html': 'knowledge', 'labor-review.html': 'laborreview', 'tool-wire.html': 'design', 'tool-poe.html': 'design', 'tool-tv.html': 'design', 'tool-rack.html': 'design', 'tool-shades.html': 'design', 'tool-lighting.html': 'design', 'tool-ip.html': 'design', 'tool-room.html': 'design' }[location.pathname.split('/').pop()] || '';
  const LOGO = '<svg aria-hidden="true" width="78" height="28" viewBox="0 0 1280 456" style="color:#FFFFFF;flex:none"><path fill="currentColor" fill-rule="evenodd" d="M0 0H1280V456H0ZM0.0 228.0L0.0 0.0L640.0 0.0L1280.0 0.0L1280.0 228.0L1280.0 456.0L640.0 456.0L0.0 456.0L0.0 228.0ZM559.5 435.8C591.6 424.9 612.4 403.9 621.2 373.4C623.3 366.3 623.5 363.4 623.5 345.5L623.5 325.5L619.2 313.0C608.7 281.9 589.1 262.3 558.9 252.8L548.5 249.6L486.5 249.0L424.5 248.5L421.2 246.7C411.1 241.2 415.5 227.8 428.1 226.0C437.7 224.6 645.3 224.7 648.3 226.1C653.7 228.5 653.5 224.8 653.8 332.5C653.9 405.3 654.3 433.1 655.2 434.7C658.1 440.4 638.0 440.1 961.2 439.8L1258.0 439.5L1260.7 436.7L1263.5 434.0L1263.8 409.0C1264.1 380.6 1263.6 376.9 1258.7 374.0L1255.5 372.0L1215.0 371.9C1192.7 371.9 1171.1 371.4 1167.0 370.9C1162.9 370.4 1140.4 369.7 1117.0 369.4C1068.7 368.8 1068.0 368.7 1062.9 361.7C1057.0 353.5 1056.9 352.4 1057.2 295.3L1057.5 243.5L1059.7 239.3C1061.0 237.0 1064.1 233.5 1066.6 231.5C1075.5 224.8 1071.9 225.0 1169.2 225.0L1257.0 225.0L1260.2 222.1L1263.5 219.2L1263.5 191.8C1263.5 160.9 1263.3 160.0 1256.3 158.1C1246.3 155.3 1076.4 157.0 1059.0 160.1C1040.2 163.3 1016.9 180.2 1006.3 198.1C991.4 223.3 990.9 226.6 990.4 303.0C990.1 343.6 989.6 363.4 988.8 365.3C987.2 369.4 983.2 371.0 975.0 371.0C960.4 371.0 961.0 373.7 960.9 314.3C960.8 248.6 960.1 232.9 956.5 222.5C946.6 193.4 931.9 177.4 903.5 164.7C888.2 157.8 887.3 157.8 802.5 157.3L726.5 156.9L724.2 154.8C720.2 151.0 720.0 147.7 720.0 84.8C720.0 19.7 720.0 20.1 714.9 17.4C711.0 15.4 665.5 15.4 660.7 17.3C654.2 20.1 654.5 16.1 654.0 85.4L653.5 148.5L651.8 151.7C650.8 153.4 649.4 155.2 648.8 155.7C648.1 156.1 596.0 156.8 533.0 157.1C405.5 157.7 410.9 157.4 394.5 164.7C357.8 180.9 340.9 217.1 350.6 258.9C356.9 286.3 376.0 306.2 403.5 314.1L415.5 317.5L477.5 318.0L539.5 318.5L543.6 320.7C563.0 331.1 560.6 363.5 539.7 372.6L535.5 374.5L431.5 374.8L327.5 375.1L323.2 373.4C320.4 372.4 318.4 370.8 317.2 368.7L315.5 365.5L315.3 303.1L315.0 240.7L313.0 229.1C308.3 201.9 290.5 178.7 265.5 167.0C244.9 157.5 239.7 157.0 144.2 157.0C63.6 157.0 65.0 156.9 60.5 162.0L58.5 164.2L58.5 188.4C58.5 215.5 58.9 217.8 64.7 220.5L68.2 222.2L142.8 222.1C221.0 222.0 230.9 222.4 238.9 226.2C244.1 228.7 248.2 234.6 251.0 243.7L252.9 250.0L253.1 306.7C253.3 368.9 253.3 368.8 247.4 372.7L244.6 374.5L174.7 374.8C96.4 375.1 98.3 375.2 89.3 368.1C77.0 358.4 76.2 338.6 87.6 326.1C94.8 318.0 90.3 318.6 157.8 318.0L218.2 317.5L221.0 314.3C224.5 310.4 225.4 302.2 224.9 277.2L224.5 260.1L222.4 257.3C218.3 251.8 220.2 252.0 155.5 252.3L95.5 252.5L84.6 254.8C25.2 267.3 -3.6 342.9 30.0 398.5C42.7 419.6 61.2 431.6 91.8 438.9C93.9 439.4 195.2 439.7 322.0 439.7L548.5 439.5L559.5 435.8ZM727.7 370.5C726.0 369.9 723.7 368.2 722.6 366.7L720.5 363.9L720.5 298.1L720.5 232.4L722.3 229.7C725.4 224.9 725.4 224.9 799.9 225.2L870.5 225.5L875.0 227.3C883.4 230.6 886.6 233.5 890.2 240.7L893.5 247.5L893.5 298.5L893.5 349.5L890.0 356.5C885.4 365.5 883.6 366.7 870.5 369.0L859.5 370.9L795.1 371.2C754.0 371.4 729.6 371.1 727.7 370.5Z"/></svg>';  // v13.7.0 ASBC wordmark
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = p => `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  let side, bar, scrim, ACC = null, ME_P = null;  // v14.17.0 ACC / ME_P: for Search
  function build() {
    document.documentElement.classList.add('has-side');
    side = document.createElement('aside'); side.id = 'asbcSide'; side.setAttribute('aria-label', 'Main menu');
    bar = document.createElement('div'); bar.id = 'asbcBar';
    const title = (LINKS.find(l => l[0] === PAGE) || [])[1] || document.title.split('|')[0].trim();
    bar.innerHTML = `<button type="button" id="asbcMenuBtn" aria-label="Open menu" aria-expanded="false"><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button><div class="t">${esc(title)}</div><a href="./home.html" class="lg" aria-label="ASBC Tools home">${LOGO.replace(/width="40" height="40"/, 'width="32" height="32"')}</a>`;
    scrim = document.createElement('div'); scrim.id = 'asbcScrim';
    document.body.prepend(scrim); document.body.prepend(side); document.body.prepend(bar);
    const open = v => { document.documentElement.classList.toggle('side-open', v); bar.querySelector('#asbcMenuBtn').setAttribute('aria-expanded', String(v)); };
    bar.querySelector('#asbcMenuBtn').onclick = () => open(!document.documentElement.classList.contains('side-open'));
    scrim.onclick = () => open(false);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') open(false); });
  }
  // v11.75.0 light / black & gold switch: shown on devices that opened the app with ?theme=dark (or light) once, until v12
  const themeOn = () => true;  // v12.0.0 everyone gets the light / black & gold switch
  const themeBtn = () => themeOn() ? `<button type="button" class="thm" id="asbcThm">${document.documentElement.getAttribute('data-theme') === 'dark' ? '☀ Light mode' : '☾ Black &amp; gold'}</button>` : '';
  function render(access, name, role) {
    if (!side) build();
    const links = access ? LINKS.filter(([k]) => k === 'home' || ASBCRoles.can(access, k)) : [LINKS[0]];
    const roleTxt = { admin: 'Admin', management: 'Management', director: 'Director', manager: 'Sales', lead: 'Lead tech', installer: 'Installer' }[access] || '';
    side.innerHTML = `<a class="brand" href="./home.html">${LOGO}<span>Tools</span></a>
      <div class="ver" title="App version and the date it was last updated">v${APP_VER} · Updated ${new Date(APP_DATE + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</div>
      ${access ? '<button type="button" id="asbcFind" class="find" title="Search jobs, clients, projects and pages (Ctrl+K)"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg><span>Search</span><kbd>Ctrl K</kbd></button>' : ''}
      <nav>${links.map(([k, t, h, p]) => `<a class="it${k === PAGE ? ' on' : ''}" href="${h}"${k === PAGE ? ' aria-current="page"' : ''}>${icon(p)}<span>${t}</span></a>`).join('')}</nav>
      ${name !== undefined ? `<div class="me"><div class="nm">${esc(name || '')}</div><div class="rl">${esc(roleTxt)}</div><button type="button" id="asbcSideOut">Sign out</button></div>` : ''}${themeBtn()}`;
    const thm = document.getElementById('asbcThm'); if (thm) thm.onclick = () => { const d = document.documentElement.getAttribute('data-theme') !== 'dark';
      try { localStorage.setItem('asbcTheme', d ? 'dark' : 'light'); } catch (e) {} if (d) document.documentElement.setAttribute('data-theme', 'dark'); else document.documentElement.removeAttribute('data-theme'); thm.outerHTML = themeBtn(); render(access, name, role); };
    if (access && bar && !bar.querySelector('#asbcBarFind')) { const b = document.createElement('button'); b.type = 'button'; b.id = 'asbcBarFind'; b.setAttribute('aria-label', 'Search');
      b.innerHTML = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>';
      b.style.cssText = 'background:none;border:0;padding:6px;margin-left:auto;cursor:pointer;display:flex'; b.onclick = () => find(); const lg = bar.lastElementChild; bar.insertBefore(b, lg); }
    ACC = access; const fb = document.getElementById('asbcFind'); if (fb) fb.onclick = () => { document.documentElement.classList.remove('side-open'); find(); };
    const out = document.getElementById('asbcSideOut');
    if (out) out.onclick = () => { if (confirm('Sign out on this device?')) firebase.auth().signOut().then(() => location.replace('./index.html')); };
  }
  function start() {
    render(null);
    if (!window.firebase || !firebase.apps || !firebase.apps.length) return;
    firebase.auth().onAuthStateChanged(async u => {
      if (!u) return render(null);
      const email = (u.email || '').toLowerCase();
      // v11.21.0 the User Roles read can be refused while the page still holds a sign-in token from before the email was
      // confirmed (Gabe's menu showed only Dashboard). Use the last profile this device saw at once, then retry with a fresh token.
      const KEY = 'asbcSideMe:' + email;
      let p = null; try { p = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}
      if (p) { ME_P = Object.assign({ email }, p); render(ASBCRoles.accessOf(p, email), p.name || email); }
      const read = async () => { const s = await firebase.firestore().collection('config').doc('users').get(); return ((s.exists && s.data().users) || {})[email] || null; };
      try { if (!(await u.getIdTokenResult()).claims.email_verified) { await u.reload(); await u.getIdToken(true); } } catch (e) {}  // same refresh the pages do
      let got;
      try { got = await read(); }
      catch (e) { try { await u.reload(); await u.getIdToken(true); got = await read(); } catch (e2) { await new Promise(r => setTimeout(r, 4000)); try { got = await read(); } catch (e3) { got = undefined; } } }
      if (got !== undefined) { p = got; ME_P = Object.assign({ email }, p || {}); try { if (p) localStorage.setItem(KEY, JSON.stringify({ name: p.name, access: p.access, role: p.role, allQuotes: p.allQuotes })); else localStorage.removeItem(KEY); } catch (e) {} }
      render(ASBCRoles.accessOf(p, email), (p && p.name) || (email === ASBCRoles.OWNER ? 'Anthony Ward' : email));
      if (p || email === ASBCRoles.OWNER) logUse(email);
    });
  }
  // v14.17.0 Search (Ctrl+K or the button under the logo): jobs, clients, D-Tools projects / opportunities and pages, read once
  // per page visit (installers: their own jobs). Enter opens the top result; arrows move.
  let FIND = null;
  const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  async function findData() {
    if (FIND) return FIND; const db = firebase.firestore(), email = (ME_P || {}).email || '', crew = false /* v14.27.0 installers search every job and client */, out = [];
    const CK = 'asbcFind:' + email + ':' + ACC;  // v14.23.0 reuse this tab's search list for 10 minutes (saves reading every job and deal on each page)
    try { const c = JSON.parse(sessionStorage.getItem(CK) || 'null'); if (c && Date.now() - c.at < 600000 && Array.isArray(c.list)) return (FIND = c.list); } catch (e) {}
    const jobHref = id => ASBCRoles.can(ACC, 'recaps') ? './jobs.html?quote=' + encodeURIComponent(id) : './calendar.html?job=' + encodeURIComponent(id);
    LINKS.filter(([k]) => k === 'home' || ASBCRoles.can(ACC, k)).forEach(([, t, h]) => out.push({ kind: 'Page', t, sub: '', h }));
    try { const qs = await (crew ? db.collection('quotes').where('schedule.techs', 'array-contains', email) : db.collection('quotes')).get(); const seen = new Set();
      qs.docs.forEach(d => { const q = d.data(); if (q.isTemplate || q.jobDeleted || q.mergedInto || !q.status || q.status === 'draft') return; const p = q.project || {}, sc = q.schedule || {};
        const t = p.dtoolsProjectName || q.label || p.customerName || d.id, cl = p.dtoolsClientName || p.customerName || '', ds = (sc.dates || []).slice().sort();
        out.push({ kind: 'Job', t, sub: [p.dtoolsOppNumber, cl, ds.length ? ds[ds.length - 1] : '', q.status].filter(Boolean).join(' · '), h: jobHref(d.id), x: [sc.address, p.siteAddress, (sc.contact || {}).email].join(' ') });
        if (cl && !crew && ASBCRoles.can(ACC, 'clients') && !seen.has(fold(cl))) { seen.add(fold(cl)); out.push({ kind: 'Client', t: cl, sub: '', h: './clients.html?c=' + encodeURIComponent(fold(cl)) }); } });
      if (!crew) { const os = await (window.asbcCol ? asbcCol('opportunities', 'updatedAt', 'ts') : db.collection('opportunities').get());
        os.docs.forEach(d => { const o = d.data(); if (!o.name) return; out.push({ kind: /in progress/i.test(o.stageGroup || '') ? 'Project' : 'Opportunity', t: o.name, sub: [o.number, o.clientName, o.stage, o.owner].filter(Boolean).join(' · '),
          h: o.clientName && ASBCRoles.can(ACC, 'clients') ? './clients.html?c=' + encodeURIComponent(fold(o.clientName)) : './calendar.html' });
          if (o.clientName && ASBCRoles.can(ACC, 'clients') && !seen.has(fold(o.clientName))) { seen.add(fold(o.clientName)); out.push({ kind: 'Client', t: o.clientName, sub: '', h: './clients.html?c=' + encodeURIComponent(fold(o.clientName)) }); } }); } }
    catch (e) { console.warn('search', e); }
    out.forEach(r => { r.f = fold([r.t, r.sub, r.x].join(' ')); delete r.x; });
    try { sessionStorage.setItem(CK, JSON.stringify({ at: Date.now(), list: out })); } catch (e) {}
    return (FIND = out);
  }
  function find() {
    if (!ACC || document.getElementById('asbcFindBg')) return;
    const bg = document.createElement('div'); bg.id = 'asbcFindBg';
    bg.innerHTML = `<div class="fbox" role="dialog" aria-label="Search"><input id="asbcFindQ" placeholder="Search jobs, clients, projects, pages…" autocomplete="off"><div id="asbcFindR"><div class="fhint">Loading…</div></div></div>`;
    document.body.appendChild(bg); const inp = bg.querySelector('#asbcFindQ'), res = bg.querySelector('#asbcFindR'); let sel = 0, hits = [];
    const close = () => bg.remove(); bg.onclick = e => { if (e.target === bg) close(); };
    const draw = () => { const t = fold(inp.value), words = t.split(' ').filter(Boolean), order = { Page: 0, Client: 1, Job: 2, Project: 3, Opportunity: 4 };
      hits = !words.length ? (FIND || []).filter(r => r.kind === 'Page') : (FIND || []).filter(r => words.every(w => r.f.includes(w)))
        .sort((a, b) => (fold(b.t).startsWith(words[0]) - fold(a.t).startsWith(words[0])) || order[a.kind] - order[b.kind]).slice(0, 30);
      sel = Math.min(sel, Math.max(0, hits.length - 1));
      res.innerHTML = hits.length ? hits.map((r, i) => `<a class="fr${i === sel ? ' on' : ''}" href="${esc(r.h)}"><span class="fk">${r.kind}</span><span class="ft">${esc(r.t)}</span>${r.sub ? `<span class="fs">${esc(r.sub)}</span>` : ''}</a>`).join('') : `<div class="fhint">${FIND ? 'Nothing matches.' : 'Loading…'}</div>`; };
    inp.oninput = () => { sel = 0; draw(); };
    inp.onkeydown = e => { if (e.key === 'Escape') close(); else if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, hits.length - 1); draw(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); draw(); e.preventDefault(); } else if (e.key === 'Enter' && hits[sel]) location.href = hits[sel].h; };
    inp.focus(); draw(); findData().then(draw);
  }
  document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); find(); } });
  // v11.32.0 usage tracking for the admin's "Who's using ASBC Tools" panel (User Roles): one small write per person,
  // page and day (gated on this device), into usage/{email}.days.{date}.{page}. Nothing else is recorded.
  function logUse(email) {
    if (!PAGE || !email || !firebase.firestore) return;
    const d = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }), k = 'asbcUse:' + email + ':' + d + ':' + PAGE;
    try { if (localStorage.getItem(k)) return;
      Object.keys(localStorage).filter(x => x.startsWith('asbcUse:') && !x.includes(':' + d + ':')).forEach(x => localStorage.removeItem(x)); } catch (e) {}
    firebase.firestore().collection('usage').doc(email).set({ days: { [d]: { [PAGE]: firebase.firestore.FieldValue.increment(1) } }, last: new Date().toISOString(), lastPage: PAGE,
      ua: /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) ? 'phone' : 'computer' }, { merge: true })
      .then(() => { try { localStorage.setItem(k, '1'); } catch (e) {} }).catch(() => {});
  }
  window.ASBCSidebar = { render };
  if (document.readyState === 'complete') start(); else window.addEventListener('load', start);
})();
