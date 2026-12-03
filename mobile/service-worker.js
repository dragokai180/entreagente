const cacheName='entreagente-mobile-v1';
const assets=['/mobile/offline.html','/mobile/icon-192.png','/mobile/icon-512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(cacheName).then(c=>c.addAll(assets)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('entreagente-mobile-')&&k!==cacheName).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  const request=e.request,url=new URL(request.url);
  if(request.method!=='GET'||url.origin!==self.location.origin)return;
  if(request.mode==='navigate')e.respondWith(fetch(request).catch(()=>caches.match('/mobile/offline.html')));
  else if(assets.includes(url.pathname))e.respondWith(caches.match(url.pathname).then(hit=>hit||fetch(request)));
});
