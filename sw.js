const NOM = 'remote-1';
const FICHIERS = ['./', 'style.css', 'app.js', 'icone.svg', 'icone.png', 'manifest.webmanifest'];
self.addEventListener('install', e => e.waitUntil(caches.open(NOM).then(c => c.addAll(FICHIERS.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(l => Promise.all(l.filter(n => n.startsWith('remote-') && n !== NOM).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(NOM);
    const garde = await c.match(e.request, { ignoreSearch: true });
    const reseau = fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) c.put(u.origin + u.pathname, r.clone()); return r; });
    if (!garde) return reseau;
    reseau.catch(() => { });
    return Promise.race([reseau.catch(() => garde), new Promise(f => setTimeout(() => f(garde), 1500))]);
  })());
});
