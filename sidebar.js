// v11.0.0 ASBC Tools sidebar (D-Tools style). Desktop: fixed blue sidebar on the left. Phones: blue top bar with a
// menu button that slides the same sidebar in. Links follow the signed-in person's role (roles.js), like nav.js.
// The old top-menu links (nav.js / the calculator header) are hidden by tools.css; buttons marked data-keep stay in the page header.
(function () {
  if (window.ASBCSidebar) return;
  const APP_VER = '11.75.1', APP_DATE = '2026-12-21';  // v11.15.0 shown under the logo; kept in step by scripts/release.py bump
  const LINKS = [
    ['home', 'Dashboard', './home.html?dash=1', '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>'],
    ['calculator', 'Calculator', './index.html?calc=1', '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 12h2M12 12h2M8 16h2M12 16h2"/>'],
    ['recaps', 'Jobs', './jobs.html', '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>'],
    ['calendar', 'Install Calendar', './calendar.html', '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'],
    ['quotes', 'Quote Log', './log.html', '<path d="M7 4h10l3 3v13H4V4z"/><path d="M8 11h8M8 15h6"/>'],
    ['expenses', 'Project Expenses', './expenses.html', '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/>'],
    ['knowledge', 'Knowledge Center', './knowledge.html', '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5v14z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/><path d="M9 7h7M9 11h5"/>'],
    ['storecal', 'Store Calendar', './store-calendar.html', '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/><circle cx="9" cy="15" r="1.5"/><path d="M13 17c.5-1.5 1.5-2.5 3-2.5"/>'],
    ['design', 'Design Center', './design.html', '<circle cx="13.5" cy="6.5" r="1.5"/><circle cx="17.5" cy="10.5" r="1.5"/><circle cx="8.5" cy="7.5" r="1.5"/><circle cx="6.5" cy="12.5" r="1.5"/><path d="M12 2a10 10 0 0 0 0 20c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.4A5.6 5.6 0 0 0 22 9.8C22 5.5 17.5 2 12 2z"/>'],
    ['laborreview', 'Labor Review', './labor-review.html', '<path d="M12 8v4l3 2"/><circle cx="12" cy="12" r="9"/>'],
    ['users', 'User Roles', './users.html', '<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0M16 11a3 3 0 1 0 0-6M21 20a6 6 0 0 0-4-5.6"/>']];
  const PAGE = { 'home.html': 'home', 'index.html': 'calculator', '': 'calculator', 'jobs.html': 'recaps', 'calendar.html': 'calendar', 'log.html': 'quotes', 'expenses.html': 'expenses', 'users.html': 'users', 'store-calendar.html': 'storecal', 'design.html': 'design', 'knowledge.html': 'knowledge', 'labor-review.html': 'laborreview', 'tool-wire.html': 'design', 'tool-poe.html': 'design', 'tool-tv.html': 'design', 'tool-rack.html': 'design', 'tool-shades.html': 'design', 'tool-lighting.html': 'design', 'tool-ip.html': 'design', 'tool-room.html': 'design' }[location.pathname.split('/').pop()] || '';
  const LOGO = '<svg aria-hidden="true" width="40" height="40" viewBox="0 0 120 120"><rect x="4" y="4" width="112" height="112" rx="26" fill="#FFFFFF"/><path d="M36 92 L60 28 L84 92" fill="none" stroke="#2F7FD1" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/><rect x="38" y="62" width="44" height="12" rx="6" fill="#C7A66A"/><circle cx="60" cy="68" r="3.5" fill="#FFFFFF"/></svg>';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = p => `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  let side, bar, scrim;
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
  const themeOn = () => { try { return localStorage.getItem('asbcThemeTried') === '1' || window.ASBC_THEME_SWITCH === true; } catch (e) { return false; } };
  const themeBtn = () => themeOn() ? `<button type="button" class="thm" id="asbcThm">${document.documentElement.getAttribute('data-theme') === 'dark' ? '☀ Light mode' : '☾ Black &amp; gold'}</button>` : '';
  function render(access, name, role) {
    if (!side) build();
    const links = access ? LINKS.filter(([k]) => k === 'home' || ASBCRoles.can(access, k)) : [LINKS[0]];
    const roleTxt = { admin: 'Admin', management: 'Management', director: 'Director', manager: 'Sales', lead: 'Lead tech', installer: 'Installer' }[access] || '';
    side.innerHTML = `<a class="brand" href="./home.html">${LOGO}<span>ASBC<br>Tools</span></a>
      <div class="ver" title="App version and the date it was last updated">v${APP_VER} · Updated ${new Date(APP_DATE + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</div>
      <nav>${links.map(([k, t, h, p]) => `<a class="it${k === PAGE ? ' on' : ''}" href="${h}"${k === PAGE ? ' aria-current="page"' : ''}>${icon(p)}<span>${t}</span></a>`).join('')}</nav>
      ${name !== undefined ? `<div class="me"><div class="nm">${esc(name || '')}</div><div class="rl">${esc(roleTxt)}</div><button type="button" id="asbcSideOut">Sign out</button></div>` : ''}${themeBtn()}`;
    const thm = document.getElementById('asbcThm'); if (thm) thm.onclick = () => { const d = document.documentElement.getAttribute('data-theme') !== 'dark';
      try { localStorage.setItem('asbcTheme', d ? 'dark' : 'light'); } catch (e) {} if (d) document.documentElement.setAttribute('data-theme', 'dark'); else document.documentElement.removeAttribute('data-theme'); thm.outerHTML = themeBtn(); render(access, name, role); };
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
      if (p) render(ASBCRoles.accessOf(p, email), p.name || email);
      const read = async () => { const s = await firebase.firestore().collection('config').doc('users').get(); return ((s.exists && s.data().users) || {})[email] || null; };
      try { if (!(await u.getIdTokenResult()).claims.email_verified) { await u.reload(); await u.getIdToken(true); } } catch (e) {}  // same refresh the pages do
      let got;
      try { got = await read(); }
      catch (e) { try { await u.reload(); await u.getIdToken(true); got = await read(); } catch (e2) { await new Promise(r => setTimeout(r, 4000)); try { got = await read(); } catch (e3) { got = undefined; } } }
      if (got !== undefined) { p = got; try { if (p) localStorage.setItem(KEY, JSON.stringify({ name: p.name, access: p.access, role: p.role, allQuotes: p.allQuotes })); else localStorage.removeItem(KEY); } catch (e) {} }
      render(ASBCRoles.accessOf(p, email), (p && p.name) || (email === ASBCRoles.OWNER ? 'Anthony Ward' : email));
      if (p || email === ASBCRoles.OWNER) logUse(email);
    });
  }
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
