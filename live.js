// v14.5.0 Live updates: listens to Firestore and refreshes the page's data when someone else changes it, so a booking, approval,
// pencil or hold shows on every open screen within a couple of seconds, no reload. asbcLive(refs, refresh, opts)
//   refs: Firestore queries / doc refs to watch (the first snapshot of each is skipped: the page already loaded that data)
//   refresh: async (snaps) => {} re-renders. v14.9.0 snaps[i] = the latest snapshot of refs[i] (null until it arrives): a listener
//   only pays for the documents that changed, so refreshing from these costs ~1 read per change instead of re-reading everything.
//   (old note) re-reads and re-renders. Runs debounced (1.5 s), never while a popup (.icbg) is open, a field has focus
//   or the tab is hidden; it waits and runs once that ends. A listener that is refused by the rules is ignored.
(function () {
  function busy() {
    const a = document.activeElement;
    return document.hidden || !!document.querySelector('.icbg') || !!(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== 'button') || !!window.__asbcLiveHold;
  }
  window.asbcLive = function (refs, refresh, opts) {
    opts = opts || {}; let t = null, running = false, again = false, waiting = false, last = 0; const unsubs = [], snaps = refs.map(() => null);  // v14.8.2 last: at most one refresh per opts.minGap ms (Firestore read quota)
    const run = async () => {
      if (busy()) { waiting = true; return; }
      if (running) { again = true; return; }
      const gap = (opts.minGap || 0) - (Date.now() - last); if (gap > 0) { clearTimeout(t); t = setTimeout(run, gap); return; }
      running = true; waiting = false; last = Date.now();
      try { await refresh(snaps); if (opts.onDone) opts.onDone(); } catch (e) { console.warn('live refresh', e); }
      running = false; if (again) { again = false; kick(); }
    };
    const kick = () => { clearTimeout(t); t = setTimeout(run, opts.delay || 1500); };
    refs.forEach((r, i) => { if (!r) return;
      let first = true;
      try { unsubs.push(r.onSnapshot(s => { snaps[i] = s; if (first) { first = false; return; } if (s.metadata && s.metadata.hasPendingWrites) return; kick(); }, e => console.warn('live listener', e.code || e))); } catch (e) {}
    });
    // run what was held back once the popup closes, the field loses focus or the tab comes back
    const retry = () => { if (waiting) kick(); };
    document.addEventListener('visibilitychange', retry); document.addEventListener('focusout', () => setTimeout(retry, 50));
    new MutationObserver(() => { if (waiting && !document.querySelector('.icbg')) kick(); }).observe(document.body, { childList: true });
    return () => unsubs.forEach(u => { try { u(); } catch (e) {} });
  };
})();
