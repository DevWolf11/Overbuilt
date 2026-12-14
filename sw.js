// Offline support: always try the network first so updates show up on the next load, and fall back to
// the cached copy when offline.
const CACHE = 'overbuilt-v62';
const SHELL = [
  './', 'index.html', 'css/style.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-tab.svg',
  'js/util.js', 'js/space.js', 'js/terrain.js', 'js/props.js', 'js/parts.js', 'js/vessel.js', 'js/gear.js', 'js/aim.js', 'js/armour.js', 'js/ui.js', 'js/audio.js',
  'js/world.js', 'js/controls.js', 'js/parts3d.js', 'js/render3d.js', 'js/vendor/three.min.js',
  'js/map.js', 'js/globe.js', 'js/combat.js', 'js/radar.js', 'js/death.js', 'js/gmode.js', 'js/groundai.js', 'js/drone.js', 'js/ship.js', 'js/carrier.js', 'js/builder.js', 'js/flight.js',
  'js/vendor/peer.min.js', 'js/net.js', 'js/mp.js', 'js/mpui.js', 'js/ghud.js', 'js/main.js',
  'assets/earth-height.png', 'assets/earth-color.jpg', 'assets/earth-night.jpg', 'assets/earth-lakes.png', 'assets/earth-urban.png',
  'assets/earth-regions.png', 'assets/earth-places.json', 'assets/earth-lines.bin',
  // the menus' stickers (the UI redesign)
  'assets/menu/st-ares.webp', 'assets/menu/st-buggy.webp', 'assets/menu/st-bumble.webp', 'assets/menu/st-camel.webp', 'assets/menu/st-dragonfly.webp',
  'assets/menu/st-fs16.webp', 'assets/menu/st-hummingbird.webp', 'assets/menu/st-ma1.webp', 'assets/menu/st-nimits.webp', 'assets/menu/st-olivar.webp',
  'assets/menu/st-sugoi57.webp', 'assets/menu/st-technical.webp', 'assets/menu/st-tk72.webp',
  'assets/menu/ins-air.svg', 'assets/menu/ins-ground.svg', 'assets/menu/ins-sea.svg', 'assets/menu/ins-space.svg', 'assets/menu/ins-sandbox.svg', 'assets/menu/topo.png',
];
self.addEventListener('install', (e) => {
  // bypass the browser's HTTP cache so a new version never caches old files
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res.ok && new URL(e.request.url).origin === location.origin) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || caches.match('index.html')))
  );
});
