// v11.71.0 Phone alerts. Shows a "Turn on phone alerts" bar (Jobs, Calendar, Home) to signed-in people whose browser can get
// alerts and who haven't answered yet. On yes: asks for notification permission, gets this phone's Firebase Cloud Messaging
// token (through the app's own service worker) and saves it in pushTokens/{email}. The relay then sends each Teams message
// as a phone alert too. iPhone: only works in the installed app (Add to Home Screen), iOS 16.4+.
(function () {
  const VAPID = 'BIFmw751ffALR2ZTjvjk4TTMmb1Hos2p6LxtONKS1Ywgx5X4PovcJLrGm10mIzPtMG1LiC55GEBujfuSXEy3w_o';  // Firebase console > Project settings > Cloud Messaging > Web Push certificates > key pair (public key)
  // v11.71.3 messaging needs the web app's appId and sender id, which the pages' own Firebase setup leaves out; a separate
  // named app carries the full config so nothing else in the app changes
  const CFG = { apiKey: 'AIzaSyCSf560VkBf2esIH5rC-_Vcx349o7iIC-0', authDomain: 'asbc-calculator.firebaseapp.com', projectId: 'asbc-calculator',
    messagingSenderId: '1060301879727', appId: '1:1060301879727:web:3eb390503974dc60ea175a' };
  const pushApp = () => { try { return firebase.app('asbcPush'); } catch (e) { return firebase.initializeApp(CFG, 'asbcPush'); } };
  const KEY = 'asbcPushAsked2';  // v11.71.2 new key: everyone who saw an error gets the bar again
  const ok = () => VAPID && 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;
  const loadMsg = () => window.firebase && firebase.messaging ? Promise.resolve() : new Promise((res, rej) => { const s = document.createElement('script');
    s.src = 'https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js'; s.onload = res; s.onerror = () => rej(new Error('could not load messaging')); document.head.appendChild(s); });
  async function enable() {
    const u = firebase.auth().currentUser; if (!u) throw new Error('sign in first');
    if ((await Notification.requestPermission()) !== 'granted') throw new Error('alerts were not allowed');
    await loadMsg();
    const reg = await navigator.serviceWorker.ready;
    const tok = await pushApp().messaging().getToken({ vapidKey: VAPID, serviceWorkerRegistration: reg });
    if (!tok) throw new Error('no token');
    await firebase.firestore().collection('pushTokens').doc(u.email.toLowerCase()).set({ tokens: firebase.firestore.FieldValue.arrayUnion(tok), at: new Date().toISOString(), ua: navigator.userAgent.slice(0, 120) }, { merge: true });
    try { localStorage.setItem(KEY, 'on'); } catch (e) {}
    return tok;
  }
  function bar() {
    let asked = ''; try { asked = localStorage.getItem(KEY) || ''; } catch (e) {}
    const later = /^later:/.test(asked) && Date.now() - Number(asked.slice(6)) < 7 * 864e5;  // "Not now" asks again after a week
    if (!ok() || asked === 'on' || later || Notification.permission === 'denied' || document.getElementById('pushBar')) return;
    if (Notification.permission === 'granted' && asked === 'on') { enable().catch(() => {}); return; }  // already on: just refresh this phone's registration
    const b = document.createElement('div'); b.id = 'pushBar';
    b.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:9998;background:#111827;color:#fff;border-radius:12px;padding:10px 12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;font:14px/1.35 system-ui,sans-serif;box-shadow:0 6px 18px rgba(0,0,0,.3)';
    b.innerHTML = '<span style="flex:1 1 200px">🔔 Get a phone alert when a job is scheduled or changed?</span><button data-y style="background:#C7A66A;color:#111;border:0;border-radius:8px;padding:6px 12px;font-weight:700">Turn on</button><button data-n style="background:transparent;color:#ddd;border:1px solid #555;border-radius:8px;padding:6px 10px">Not now</button>';
    b.querySelector('[data-n]').onclick = () => { try { localStorage.setItem(KEY, 'later:' + Date.now()); } catch (e) {} b.remove(); };
    b.querySelector('[data-y]').onclick = async () => { b.querySelector('span').textContent = 'Turning on…';
      try { await enable(); b.querySelector('span').textContent = '✓ Phone alerts are on.'; setTimeout(() => b.remove(), 2500); }
      catch (e) { b.querySelector('span').textContent = 'Could not turn on alerts: ' + [e.code, e.message].filter(Boolean).join(' — ');  // stays up (with the full error) until closed; tries again next visit
        b.querySelector('[data-y]').textContent = 'Try again'; console.warn('push', e); } };
    document.body.appendChild(b);
  }
  window.asbcPush = { enable, supported: ok };
  const start = () => { if (!window.firebase || !firebase.auth) return; firebase.auth().onAuthStateChanged(u => { if (u && u.emailVerified) setTimeout(bar, 2500); }); };
  if (document.readyState === 'complete') start(); else addEventListener('load', start);
})();
