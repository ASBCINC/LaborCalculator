// v14.42.0 "Sync D-Tools now" on the Dashboard (admin only): starts the "Sync D-Tools opportunities" GitHub workflow (full run)
// through the relay (/syncNow holds the GitHub token; the page never sees it) and follows the run on GitHub's public API.
// v14.43.0 also on the Install Calendar: everyone gets "Update opportunities" and the time they last came in. The relay limits everyone
// but admins: one start per 10 minutes for the team, 5 a day per person, 20 a day together.
// The time is config/sync.lastRun, written only by a run that really pulled opportunities (quick calendar runs don't count).
(function () {
  const RELAY = 'https://yellow-cloud-830a.a-ward-612.workers.dev/syncNow';
  const RUNS = 'https://api.github.com/repos/ASBCINC/LaborCalculator/actions/workflows/sync-opportunities.yml/runs?per_page=8';
  const S = { busy: false, msg: '', bad: false, el: null, barEl: null, last: 0 };  // kept while the Dashboard redraws itself
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const when = t => new Date(t).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', hour: 'numeric', minute: '2-digit' });
  const runs = async () => { const r = await fetch(RUNS, { cache: 'no-store' }); if (!r.ok) throw new Error('GitHub ' + r.status); return (await r.json()).workflow_runs || []; };
  async function readLast() { try { const t = ((await firebase.firestore().collection('config').doc('sync').get()).data() || {}).lastRun; S.last = t ? (t.toMillis ? t.toMillis() : Date.parse(t)) : 0; } catch (e) {} draw(); }
  const ago = t => { const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min ago' : when(t); };
  function drawBar() {
    const el = S.barEl; if (!el || !el.isConnected) return;
    const last = S.last ? 'Synced ' + ago(S.last) : '';
    el.innerHTML = '<button type="button" class="btn" data-go title="Pull the latest opportunities from D-Tools (about 2 minutes)"></button><span data-m role="status" style="font-size:12px;max-width:260px;line-height:1.25"></span>';
    const m = el.querySelector('[data-m]'), b = el.querySelector('[data-go]');
    m.textContent = S.msg || last; m.title = S.last ? 'Last D-Tools sync: ' + when(S.last) : ''; m.style.color = S.bad ? 'var(--tc-bad,#B42318)' : 'var(--tc-muted,#4B5563)';
    b.textContent = S.busy ? 'Updating…' : 'Update opportunities'; b.disabled = S.busy; b.onclick = go;
  }
  function draw() {
    drawBar(); const el = S.el; if (!el || !el.isConnected) return;
    el.innerHTML = `<div class="attn" style="border-color:var(--line);display:flex;align-items:center;gap:12px;flex-wrap:wrap"><div style="flex:1;min-width:200px"><h2 style="margin:0">D-Tools sync</h2><div data-m role="status" style="font-size:13px;margin-top:2px"></div></div>
      <button type="button" data-go style="min-height:40px;padding:0 16px;border-radius:10px;border:1px solid var(--tc-accent,#1F6FD1);background:var(--tc-accent,#1F6FD1);color:var(--tc-on-accent,#FFFFFF);font:600 14px system-ui,sans-serif;cursor:pointer"></button></div>`;
    const m = el.querySelector('[data-m]'), b = el.querySelector('[data-go]');
    m.textContent = S.msg || (S.last ? 'Last synced ' + when(S.last) + ' (' + ago(S.last) + '). ' : '') + 'Runs by itself every hour from 6 AM to 8 PM.'; m.style.color = S.bad ? 'var(--tc-bad,#B42318)' : 'var(--tc-muted,#4B5563)';
    b.textContent = S.busy ? 'Syncing…' : 'Sync now'; b.disabled = S.busy; b.style.opacity = S.busy ? .6 : 1; b.onclick = go;
  }
  const say = (msg, bad) => { S.msg = msg; S.bad = !!bad; draw(); };
  async function go() {
    if (S.busy) return;
    S.busy = true; say('Starting…');
    try {
      const t0 = Date.now(), tok = await firebase.auth().currentUser.getIdToken();
      const r = await fetch(RELAY, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: '{}' });
      const j = await r.json().catch(() => ({}));
      if (j.limit) { say('Not started: ' + j.error + '.'); return; }
      if (!r.ok) throw new Error(j.error || 'the relay said ' + r.status);
      const from = j.already ? j.startedAt : t0; let id = null, miss = 0;
      say(j.already ? 'A sync was already started a moment ago. Following that one…' : 'Started. It takes about 2 minutes; you can leave this page.' + (j.left >= 0 && j.left <= 2 ? ' ' + (j.left || 'No') + ' more update' + (j.left === 1 ? '' : 's') + ' today.' : ''));
      for (let i = 0; i < 30; i++) {  // up to 10 minutes
        await wait(20000);
        let L; try { L = await runs(); miss = 0; } catch (e) { if (++miss >= 3) { say('The sync is running, but GitHub is not answering status checks right now. Refresh this page in a few minutes.'); return; } continue; }
        const x = id ? L.find(y => y.id === id) : L.filter(y => y.event === 'workflow_dispatch' && Date.parse(y.created_at) >= from - 60000).pop();
        if (!x) continue;
        id = x.id;
        if (x.status !== 'completed') { say(x.status === 'in_progress' ? 'Syncing with D-Tools…' : 'Waiting for another sync to finish…'); continue; }
        if (x.conclusion === 'success') { await readLast(); say('Done at ' + when(x.updated_at) + '. Refresh the page to see new data.'); }
        else say('The sync ended with "' + x.conclusion + '". See GitHub › Actions › Sync D-Tools opportunities.', true);
        return;
      }
      say('Still running after 10 minutes. See GitHub › Actions › Sync D-Tools opportunities.', true);
    } catch (e) { say('Could not start the sync: ' + (e.message || e), true); }
    finally { S.busy = false; draw(); }
  }
  setInterval(() => { if (!S.busy && !S.msg && !document.hidden) draw(); }, 60000);  // keeps "min ago" right; no database reads
  window.asbcSyncNow = {
    render(el) { S.el = el; draw(); if (!S.last) readLast(); },
    bar(el) { S.barEl = el; draw(); if (!S.last) readLast(); }
  };
})();
