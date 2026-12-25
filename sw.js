// Offline support: always try the network first so updates show up on the next load, and fall back to
// the cached copy when offline.
const CACHE = 'overbuilt-v69';
const SHELL = [
  './', 'index.html', 'css/style.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-tab.svg',
  'js/util.js', 'js/space.js', 'js/terrain.js', 'js/props.js', 'js/parts.js', 'js/vessel.js', 'js/gear.js', 'js/aim.js', 'js/armour.js', 'js/ui.js', 'js/audio.js',
  'js/world.js', 'js/controls.js', 'js/parts3d.js', 'js/tankmodels.js', 'js/render3d.js', 'js/vendor/three.min.js',
  'js/map.js', 'js/globe.js', 'js/combat.js', 'js/radar.js', 'js/death.js', 'js/gmode.js', 'js/groundai.js', 'js/drone.js', 'js/ship.js', 'js/carrier.js', 'js/builder.js', 'js/flight.js',
  'js/vendor/peer.min.js', 'js/net.js', 'js/mp.js', 'js/mpui.js', 'js/ghud.js', 'js/updates.js', 'js/main.js',
  'assets/earth-height.png', 'assets/earth-color.jpg', 'assets/earth-night.jpg', 'assets/earth-lakes.png', 'assets/earth-urban.png',
  'assets/earth-regions.png', 'assets/earth-places.json', 'assets/earth-lines.bin',
  // the menus' stickers (the UI redesign)
  'assets/menu/st-ares.webp', 'assets/menu/st-buggy.webp', 'assets/menu/st-bumble.webp', 'assets/menu/st-camel.webp', 'assets/menu/st-dragonfly.webp',
  'assets/menu/st-fs16.webp', 'assets/menu/st-hummingbird.webp', 'assets/menu/st-ma1.webp', 'assets/menu/st-nimits.webp', 'assets/menu/st-olivar.webp',
  'assets/menu/st-sugoi57.webp', 'assets/menu/st-technical.webp', 'assets/menu/st-tk72.webp',
  'assets/menu/ins-air.svg', 'assets/menu/ins-ground.svg', 'assets/menu/ins-sea.svg', 'assets/menu/ins-space.svg', 'assets/menu/ins-sandbox.svg', 'assets/menu/topo.png',
  // the recordings (the sounds update)
  'assets/sfx/arty1.mp3', 'assets/sfx/arty2.mp3', 'assets/sfx/autocan.mp3', 'assets/sfx/bell1.mp3', 'assets/sfx/bell2.mp3', 'assets/sfx/blast.mp3',
  'assets/sfx/boom.mp3', 'assets/sfx/bow.mp3', 'assets/sfx/cannon1.mp3', 'assets/sfx/cannon2.mp3', 'assets/sfx/car_hi.mp3', 'assets/sfx/car_lo.mp3',
  'assets/sfx/clang1.mp3', 'assets/sfx/clang2.mp3', 'assets/sfx/click.mp3', 'assets/sfx/diesel.mp3', 'assets/sfx/distant.mp3',
  'assets/sfx/drone.mp3', 'assets/sfx/expl1.mp3', 'assets/sfx/expl2.mp3', 'assets/sfx/expl3.mp3', 'assets/sfx/ferry.mp3', 'assets/sfx/fire.mp3',
  'assets/sfx/gatling.mp3', 'assets/sfx/gun.mp3', 'assets/sfx/gun_big.mp3', 'assets/sfx/gurgle.mp3', 'assets/sfx/hiss.mp3', 'assets/sfx/ignite.mp3',
  'assets/sfx/jet_ab.mp3', 'assets/sfx/jet_hi.mp3', 'assets/sfx/jet_lo.mp3', 'assets/sfx/launch.mp3', 'assets/sfx/outboard.mp3',
  'assets/sfx/ping1.mp3', 'assets/sfx/ping2.mp3', 'assets/sfx/prop.mp3', 'assets/sfx/ricochet.mp3', 'assets/sfx/rocket.mp3', 'assets/sfx/rotor.mp3',
  'assets/sfx/splash.mp3', 'assets/sfx/tank_hi.mp3', 'assets/sfx/tank_lo.mp3', 'assets/sfx/thud.mp3', 'assets/sfx/wind.mp3',
  'assets/sfx/beep.mp3', 'assets/sfx/flare.mp3', 'assets/sfx/hum.mp3', 'assets/sfx/klaxon.mp3', 'assets/sfx/pop.mp3', 'assets/sfx/stall.mp3',
];
self.addEventListener('install', (e) => {
  // bypass the browser's HTTP cache so a new version never caches old files
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Cam-Strike, the easter egg (cam-strike/), is none of this worker's business: never cached (30 MB nobody asked to keep),
// never answered from the cache (offline it fails as any page would, not as Overbuilt's home)
const EGG = new URL('cam-strike/', self.registration.scope).pathname;
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  if (new URL(e.request.url).pathname.startsWith(EGG)) return;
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
