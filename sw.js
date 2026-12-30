const PREFIX='bravia-remote-';
const CACHE=PREFIX+'20261228-6-818664ee3db29e4a';
const ASSETS=['./','./index.html','./app.mjs','./api.mjs','./storage.mjs','./channels.mjs','./guide.mjs','./style.css','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(PREFIX)&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url),scope=new URL(self.registration.scope);
 if(e.request.method!=='GET'||u.origin!==scope.origin||!u.pathname.startsWith(scope.pathname))return;
 if(e.request.mode==='navigate'){e.respondWith(fetch(e.request).catch(()=>caches.match('./index.html')));return;}
 const allowed=ASSETS.some(a=>new URL(a,scope).href===u.href);
 if(allowed)e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request)));
});
