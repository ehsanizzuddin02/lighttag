// Light Tag service worker: keeps the big AI models and 3D engine on the phone so the game starts fast.
const CACHE='lighttag-v26';
const BIG=['cdn.jsdelivr.net','unpkg.com','storage.googleapis.com','fonts.googleapis.com','fonts.gstatic.com'];
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(CACHE).then(c=>c.addAll(['./','./index.html','./manifest.webmanifest','./icon-192.png','./icon-512.png','./lib/qrcode.js','./lib/jsQR.js']).catch(()=>{})))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n!==CACHE).map(n=>caches.delete(n)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const r=e.request;if(r.method!=='GET')return;const u=new URL(r.url);
  // game page and settings: always try the newest version first, fall back to the saved copy when offline
  // 3D models (soldier, guns): big and never change, so keep the saved copy
  if(u.origin===location.origin&&u.pathname.includes('/models/')){e.respondWith(caches.match(r).then(m=>m||fetch(r).then(res=>{if(res.ok){const c=res.clone();caches.open(CACHE).then(x=>x.put(r,c))}return res})));return}
  if(u.origin===location.origin){e.respondWith(fetch(r,{cache:'no-cache'}).then(res=>{const c=res.clone();caches.open(CACHE).then(x=>x.put(r,c));return res}).catch(()=>caches.match(r)));return}
  // libraries and AI models (fixed versions): use the saved copy, download once
  if(BIG.some(h=>u.hostname.endsWith(h))){e.respondWith(caches.match(r).then(m=>m||fetch(r).then(res=>{if(res.ok){const c=res.clone();caches.open(CACHE).then(x=>x.put(r,c))}return res})));}
});
