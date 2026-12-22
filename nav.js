// v8.33.0 Shared top navigation for every page except the calculator (which has the same look built in).
// Each page puts <nav id="asbcNav" data-page="<page key>"></nav> in its header; anything inside it marked data-keep
// (e.g. Refresh, Install app) stays in front of the links. Links follow the signed-in person's role (roles.js).
(function () {
  const LINKS = [['home', 'Home', './home.html'], ['calendar', 'Install Calendar', './calendar.html'], ['calculator', 'Calculator', './index.html?calc=1'],
    ['recaps', 'Jobs', './jobs.html'], ['clients', 'Clients', './clients.html'], ['expenses', 'Expenses', './expenses.html'],
    ['quotes', 'Quotes', './log.html'], ['users', 'Users', './users.html']];
  const EXTRA = ['expenses', 'quotes', 'users'];  // folded into "More" on phones
  const css = `#asbcNav{display:flex;gap:6px;flex-wrap:wrap;align-items:center;justify-content:flex-end}
#asbcNav .hnav{display:inline-flex;align-items:center;gap:6px;height:36px;padding:0 12px;border-radius:9px;border:1px solid var(--tc-line,#E3E7EE);background:var(--tc-card,#FFFFFF);color:var(--tc-tx,#1F2937);font-size:13px;font-weight:600;text-decoration:none;white-space:nowrap;cursor:pointer;font-family:inherit}
#asbcNav .hnav:hover{border-color:var(--tc-accent,#1F6FD1)}#asbcNav .hnav.on{border-color:var(--tc-accent,#1F6FD1);color:var(--tc-accent-tx,#1F6FD1)}
#asbcNav .more{display:none;position:relative}#asbcNav .menu{display:none;position:absolute;right:0;top:40px;z-index:50;background:var(--tc-card,#FFFFFF);border:1px solid var(--tc-line,#E3E7EE);border-radius:10px;padding:6px;min-width:150px;box-shadow:0 8px 24px rgba(0,0,0,.5)}
#asbcNav .menu a{display:block;padding:9px 10px;border-radius:7px;color:var(--tc-tx,#1F2937);text-decoration:none;font-size:14px}#asbcNav .menu a:hover{background:var(--tc-card,#FFFFFF)}#asbcNav .more.open .menu{display:block}
@media(max-width:639px){#asbcNav .hnav{height:34px;padding:0 10px;font-size:12px}#asbcNav .navx{display:none}#asbcNav .more{display:inline-block}}
@media print{#asbcNav{display:none}}`;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function render(access, name) {
    const nav = document.getElementById('asbcNav'); if (!nav) return;
    if (!document.getElementById('asbcNavCss')) { const st = document.createElement('style'); st.id = 'asbcNavCss'; st.textContent = css; document.head.appendChild(st); }
    const page = nav.dataset.page || '';
    const keep = [...nav.querySelectorAll('[data-keep]')];
    const links = access ? LINKS.filter(([k]) => k === 'home' || ASBCRoles.can(access, k)) : [['home', 'Home', './home.html']];
    nav.innerHTML = '';
    keep.forEach(k => nav.appendChild(k));
    nav.insertAdjacentHTML('beforeend', links.map(([k, t, h]) => `<a class="hnav${k === page ? ' on' : ''}${EXTRA.includes(k) ? ' navx' : ''}" href="${h}">${t}</a>`).join(''));
    const extra = links.filter(([k]) => EXTRA.includes(k));
    if (extra.length) nav.insertAdjacentHTML('beforeend', `<span class="more"><button type="button" class="hnav" aria-haspopup="true">More ▾</button><span class="menu">${extra.map(([k, t, h]) => `<a href="${h}">${t}</a>`).join('')}</span></span>`);
    if (name !== undefined) nav.insertAdjacentHTML('beforeend', `<button type="button" class="hnav" id="asbcNavOut" title="Sign out on this device">${esc(String(name || '').split(' ')[0] || 'Me')} · Sign out</button>`);
    const more = nav.querySelector('.more');
    if (more) { more.querySelector('button').onclick = e => { e.stopPropagation(); more.classList.toggle('open'); }; document.addEventListener('click', () => more.classList.remove('open')); }
    const out = document.getElementById('asbcNavOut');
    if (out) out.onclick = () => { if (confirm('Sign out on this device?')) firebase.auth().signOut().then(() => location.replace('./index.html')); };
  }
  function start() {
    render(null);
    if (!window.firebase || !firebase.apps || !firebase.apps.length) return;
    firebase.auth().onAuthStateChanged(async u => {
      if (!u) return render(null);
      const email = (u.email || '').toLowerCase();
      let p = null;
      try { const s = await firebase.firestore().collection('config').doc('users').get(); p = ((s.exists && s.data().users) || {})[email] || null; } catch (e) {}
      render(ASBCRoles.accessOf(p, email), (p && p.name) || (email === ASBCRoles.OWNER ? 'Anthony Ward' : email));
    });
  }
  if (document.readyState === 'complete') start(); else window.addEventListener('load', start);
})();
// v11.70.0 offline banner: tells a tech the page is working from the phone's saved copy and that what they save
// (job reports, photos lists, sign-offs) goes up by itself once the signal is back.
(function () {
  if (/jobs\.html$/.test(location.pathname)) return;  // the Jobs page has its own offline messages
  let el = null;
  const show = () => {
    if (navigator.onLine) { if (el) { el.textContent = 'Back online — saving your changes…'; el.style.background = '#1F7A4D'; setTimeout(() => { if (el && navigator.onLine) { el.remove(); el = null; } }, 4000); } return; }
    if (!el) { el = document.createElement('div'); el.setAttribute('role', 'status');
      el.style.cssText = 'position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:9999;color:#fff;padding:8px 14px;border-radius:999px;font:600 13px/1.3 system-ui,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.25);max-width:92vw;text-align:center';
      (document.body || document.documentElement).appendChild(el); }
    el.style.background = '#8A5A00'; el.textContent = 'No signal — working offline. What you save will send when you are back online.';
  };
  addEventListener('online', show); addEventListener('offline', show);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show); else show();
})();
