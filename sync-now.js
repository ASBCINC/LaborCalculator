// v14.42.0 "Sync D-Tools now" on the Dashboard (admin only): starts the "Sync D-Tools opportunities" GitHub workflow (full run)
// through the relay (/syncNow holds the GitHub token; the page never sees it) and follows the run on GitHub's public API.
(function () {
  const RELAY = 'https://yellow-cloud-830a.a-ward-612.workers.dev/syncNow';
  const RUNS = 'https://api.github.com/repos/ASBCINC/LaborCalculator/actions/workflows/sync-opportunities.yml/runs?per_page=8';
  const S = { busy: false, msg: '', bad: false, el: null, loaded: false };  // kept while the Dashboard redraws itself
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const when = t => new Date(t).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', hour: 'numeric', minute: '2-digit' });
  const runs = async () => { const r = await fetch(RUNS, { cache: 'no-store' }); if (!r.ok) throw new Error('GitHub ' + r.status); return (await r.json()).workflow_runs || []; };
  function draw() {
    const el = S.el; if (!el || !el.isConnected) return;
    el.innerHTML = `<div class="attn" style="border-color:var(--line);display:flex;align-items:center;gap:12px;flex-wrap:wrap"><div style="flex:1;min-width:200px"><h2 style="margin:0">D-Tools sync</h2><div data-m role="status" style="font-size:13px;margin-top:2px"></div></div>
      <button type="button" data-go style="min-height:40px;padding:0 16px;border-radius:10px;border:1px solid var(--tc-accent,#1F6FD1);background:var(--tc-accent,#1F6FD1);color:var(--tc-on-accent,#FFFFFF);font:600 14px system-ui,sans-serif;cursor:pointer"></button></div>`;
    const m = el.querySelector('[data-m]'), b = el.querySelector('[data-go]');
    m.textContent = S.msg || 'Runs by itself every hour from 6 AM to 8 PM.'; m.style.color = S.bad ? 'var(--tc-bad,#B42318)' : 'var(--tc-muted,#4B5563)';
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
      if (!r.ok) throw new Error(j.error || 'the relay said ' + r.status);
      const from = j.already ? j.startedAt : t0; let id = null, miss = 0;
      say(j.already ? 'A sync was already started a moment ago. Following that one…' : 'Started. It takes about 2 minutes; you can leave this page.');
      for (let i = 0; i < 30; i++) {  // up to 10 minutes
        await wait(20000);
        let L; try { L = await runs(); miss = 0; } catch (e) { if (++miss >= 3) { say('The sync is running, but GitHub is not answering status checks right now. Refresh this page in a few minutes.'); return; } continue; }
        const x = id ? L.find(y => y.id === id) : L.filter(y => y.event === 'workflow_dispatch' && Date.parse(y.created_at) >= from - 60000).pop();
        if (!x) continue;
        id = x.id;
        if (x.status !== 'completed') { say(x.status === 'in_progress' ? 'Syncing with D-Tools…' : 'Waiting for another sync to finish…'); continue; }
        if (x.conclusion === 'success') say('Done at ' + when(x.updated_at) + '. Refresh the page to see new data.');
        else say('The sync ended with "' + x.conclusion + '". See GitHub › Actions › Sync D-Tools opportunities.', true);
        return;
      }
      say('Still running after 10 minutes. See GitHub › Actions › Sync D-Tools opportunities.', true);
    } catch (e) { say('Could not start the sync: ' + (e.message || e), true); }
    finally { S.busy = false; draw(); }
  }
  window.asbcSyncNow = { render(el) { S.el = el; draw();
    if (!S.loaded) { S.loaded = true; runs().then(L => { const x = L.find(y => y.status === 'completed'); if (x && !S.busy && !S.msg) say('Last run ' + when(x.updated_at) + (x.conclusion === 'success' ? '' : ' (' + x.conclusion + ')') + '. Runs by itself every hour from 6 AM to 8 PM.', x.conclusion !== 'success'); }).catch(() => {}); } } };
})();
