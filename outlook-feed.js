// v11.28.0 "Add to Outlook": each person's private calendar subscription link (their store shifts, approved time off
// and the installs they're on or sold). The hourly GitHub sync (scripts/ics_feeds.py) writes the calendar into
// icsFeeds/{token}; the relay serves it at /ics/{token}.ics. The token lives in icsTokens/{email} (owner + admin only).
(function () {
  const BASE = 'https://yellow-cloud-830a.a-ward-612.workers.dev/ics/';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const newToken = () => { const a = new Uint8Array(24); crypto.getRandomValues(a); return [...a].map(b => b.toString(16).padStart(2, '0')).join(''); };
  async function tokenFor(email, reset) {
    const ref = firebase.firestore().collection('icsTokens').doc(email);
    if (!reset) { const s = await ref.get(); if (s.exists && s.data().token) return s.data().token; }
    const token = newToken();
    await ref.set({ token, email, createdAt: new Date().toISOString() });
    return token;
  }
  function box(html) {
    document.querySelectorAll('.asbc-ol').forEach(x => x.remove());
    const bg = document.createElement('div'); bg.className = 'asbc-ol';
    bg.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:9999;display:flex;align-items:flex-start;justify-content:center;padding:60px 12px;overflow:auto';
    bg.innerHTML = `<div style="background:var(--tc-card,#FFFFFF);color:var(--tc-tx,#1F2937);border-radius:14px;max-width:520px;width:100%;padding:18px;box-shadow:0 20px 50px rgba(0,0,0,.25);display:flex;flex-direction:column;gap:10px;font-size:14px;line-height:1.45">${html}</div>`;
    bg.addEventListener('click', e => { if (e.target === bg || e.target.closest('[data-olx]')) bg.remove(); });
    document.body.appendChild(bg); return bg;
  }
  const btn = (extra) => `style="min-height:40px;padding:0 14px;border-radius:10px;border:1px solid var(--tc-line2,#D5DBE4);background:var(--tc-card,#FFFFFF);color:var(--tc-tx,#1F2937);font-weight:600;font-size:14px;cursor:pointer;${extra || ''}"`;
  async function open() {
    const u = firebase.auth().currentUser; if (!u) return;
    const email = String(u.email || '').toLowerCase();
    let bg = box('<div>Getting your link…</div>');
    let token;
    try { token = await tokenFor(email, false); } catch (e) { bg.firstChild.innerHTML = `<div>Could not create your link: ${esc(e.code || e.message)}</div><div style="text-align:right"><button data-olx ${btn()}>Close</button></div>`; return; }
    const draw = () => {
      const url = BASE + token + '.ics', web = 'webcal://' + url.replace(/^https:\/\//, '');
      const owa = 'https://outlook.office.com/owa?path=%2Fcalendar%2Faction%2Fcompose&rru=addsubscription&url=' + encodeURIComponent(url) + '&name=' + encodeURIComponent('ASBC Tools');
      bg.firstChild.innerHTML = `<h3 style="margin:0;font-size:17px">Add to Outlook</h3>
        <div style="color:var(--tc-muted2,#6B7280)">Your own store shifts, approved time off and the installs you're on or sold show up in Outlook as a separate "ASBC Tools" calendar. Changes reach Outlook within a few hours.</div>
        <a href="${esc(owa)}" target="_blank" rel="noopener" ${btn('background:var(--tc-accent,#1F6FD1);border-color:var(--tc-accent,#1F6FD1);color:var(--tc-on-accent,#FFFFFF);display:flex;align-items:center;justify-content:center;text-decoration:none')}>Add in Outlook (work account)</a>
        <a href="${esc(web)}" ${btn('display:flex;align-items:center;justify-content:center;text-decoration:none')}>Open in my calendar app (phone / desktop)</a>
        <div style="font-size:12px;font-weight:600;color:var(--tc-tx2,#374151);margin-top:4px">Or copy the link: Outlook → Calendar → Add calendar → Subscribe from web</div>
        <div style="display:flex;gap:8px"><input readonly value="${esc(url)}" style="flex:1;min-width:0;min-height:40px;border:1px solid var(--tc-line2,#D5DBE4);border-radius:9px;padding:0 10px;font-size:13px"><button data-olcopy ${btn()}>Copy</button></div>
        <div style="font-size:12px;color:var(--tc-muted2,#6B7280)">Keep this link to yourself: anyone with it can see your schedule. If it gets shared, make a new one (the old link stops working).</div>
        <div style="display:flex;gap:8px;justify-content:space-between;flex-wrap:wrap"><button data-olreset ${btn('color:var(--tc-bad,#B42318)')}>Make a new link</button><button data-olx ${btn()}>Close</button></div>`;
      bg.querySelector('[data-olcopy]').onclick = async e => { try { await navigator.clipboard.writeText(url); e.target.textContent = 'Copied'; } catch (x) { bg.querySelector('input').select(); } };
      bg.querySelector('[data-olreset]').onclick = async () => {
        if (!confirm('Make a new link? The old one stops working, so you will need to add the new one in Outlook again.')) return;
        try { token = await tokenFor(email, true); draw(); } catch (e) { alert('Could not make a new link: ' + (e.code || e.message)); }
      };
    };
    draw();
  }
  window.ASBCOutlook = { open };
})();
