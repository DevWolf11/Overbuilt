'use strict';
// Multiplayer networking: rooms joined by a short code. The game has no server, so the host's browser is the
// room: everyone connects to the host and the host passes messages on (a star). Two ways to connect:
//  - 'p2p': WebRTC data channels through PeerJS (js/vendor/peer.min.js). Its free cloud server only
//    introduces the browsers to each other. STUN finds a direct path between them; when there is none (some
//    routers, mobile networks, VPNs, school networks) a TURN relay carries the link, over port 443 if need be.
//    PeerJS's own relays are gone (their names no longer resolve), so the game brings its own (N.ice).
//  - 'local': tabs of the same browser on this device, through a BroadcastChannel (offline, and handy for testing).
// Messages are small plain objects { t: type, ... }. Net stamps the sender's player id on them as `f`.

const NET_VERSION = 18; // 2: parts have a depth, paint and a host in spawns (an older peer would see, and shoot at, a different craft); 3: big messages travel in pieces; 4: the Chaff Dispenser (a part an older peer would drop) and chaff strength in 'cm'; 5: the look-alike jets' parts and paints (an older peer would drop them); 6: the warning receivers and the manned turret (parts an older peer would drop), turrets that hold fire on the ground; 7: the ground update: the Armour kind and its parts and paints, armour thickness in spawn rows, shells (`shot` k 'shell'), module hits (`hit` m), turret rings in part states, `gd` in snapshots, ground battles (`obj`, `seen`/`spot`, respawns, wrecks on `down`), ground-launched missiles with a boost; 8: the props (props.js): houses, walls, woods and rocks on Highland Ridge, the Runway and the space centre's island that stop shells and block sight (an older peer would see through, and shoot through, what we hit), and Armour in a sandbox starting at the tank yard; 9: every shot (an old weapon's too) stops at the props, every vehicle meets them (an older peer's bullets and craft would pass through what ours hit), and the props knocked over are shared (`crush`, the host's `fallen` for a player joining late); 10: the part limit is a room setting (`settings.cap`: off, craft past 600 parts that an older peer would drop); 11: the big update: aircraft shot apart and falling (`down.fall`, a cut wing's pv column, burning parts' hp column, a hit's wing side), wrecks on every screen in every mode (`down.w`, and the host's `wrecks` for a player joining late), radar parts (sets inside noses, a pod, a mast, active radar missiles: parts an older peer would drop), a radar switched off (`rdr`) and an active radar missile on its own seeker (`mp.a`), drones (the craft index `c` on a second craft's messages: a player's drone from their tank's bay flying beside it; `tc` on a missile after one; extras that never book a death, a kill or a ticket) and drone and counter-drone parts (parts an older peer would drop); 12: the spawn points update: the causeway to Shetland gone (an older peer would drive on, and shells would meet, a road over the sea), the ground levelled and new props at the sandbox's spawn points on the Faroes, Shetland and in Scotland (outposts, helipads, launch pads: what an older peer would see through and shoot through); 13: the drones' second balance and lock-on: a drone's charge wears the plate it meets, a computer's or a lock-on's hits differently, the anti-drone gun aims as surely at any speed, jammers reach half as far against a lock-on (an older peer would do different damage, and shoot differently, at the same drone); 14: the ships update: ships (kind `ship`), their parts and paints (an older peer would drop them or make a plane of them), holes on hits (`ho`, and the fires a hit lights, `fi`) and a ship's holes and fires for everyone (`hull`), missiles killed by point defence (`mkill`), ship torpedoes (`stor`) and the noisemakers that draw them (`cm`'s `nz`), a ship's fate (`down.sea`), naval battles (`game: 'naval'`, the Sound) and the room's sea (`sea`, `st`); 15: the carriers update: carriers and their parts (Hangar Decks, catapults, wires: an older peer would drop them), a carrier's own plane as a second craft (`spawn` with `c` and kind plane or heli, `hg` its Hangar Deck) and her AI aircraft as more (`c` 4-11), the room's AI aircraft (`aiAir`), the naval battle's Fleet ($300k) and a carrier's own starts astern; 16: carriers, the rest: a carrier's plane down safe elsewhere in her LAST FLIGHT kept as its player's main craft (`spawn` with `kept`: the host counts them flying again with no lineup slot or sortie spent, its tickets priced from then on; an older host would charge them a respawn); 17: the real tanks: each stock vehicle's own hull, turret and ring parts, whose solid pieces shells meet (an older peer would drop them, and shoot at a different craft); 18: the real planes: each stock plane's own airframe parts (an older peer would drop them)
const NET_MAX_BYTES = 256 * 1024; // the biggest message the host passes on
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PEER_PREFIX = 'rss-room-';
// Relays (TURN) for when two devices can't reach each other directly (a school network that blocks UDP, say).
// Either list a relay account's servers in NET_TURN, e.g.
//   { urls: ['turn:relay.example.com:80', 'turns:relay.example.com:443?transport=tcp'], username: '…', credential: '…' }
// (the TCP/TLS one on port 443 is what gets through strict networks), or set NET_TURN_URL to the account's
// credentials address, which answers with such a list (Metered: https://APP.metered.live/api/v1/turn/credentials?apiKey=KEY).
// Without a relay, players with no direct path between them can't connect.
const NET_TURN = (() => { // the game's relay account (Metered's free plan, 20 GB a month; the same login for every player)
  // (its servers are the account's region's: standard.relay.metered.ca since the move from the 500 MB test plan, which
  // used global.relay.metered.ca; a region change needs these addresses changed, or NET_TURN_URL set to the API)
  const username = '35614e9005a5bf26c6277e22', credential = '188QlNBD9NJVXeBC';
  return [{ urls: ['turn:standard.relay.metered.ca:80', 'turn:standard.relay.metered.ca:80?transport=tcp', 'turn:standard.relay.metered.ca:443', 'turns:standard.relay.metered.ca:443?transport=tcp'], username, credential }];
})();
const NET_TURN_URL = '';
const NET_STUN = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }, { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.relay.metered.ca:80'] }];
const NET_PIECE = 4000; // characters of JSON per piece: PeerJS's JSON channel refuses a message of 16300 bytes or more

const Net = (() => {
  const handlers = new Map();
  const N = {
    active: false, isHost: false, me: 0, code: '', transport: 'p2p', name: '',
    maxPlayers: 6, locked: false, lockReason: '',
    names: new Map(),     // pid -> name (everyone, kept by the host and sent round in `state`)
    pings: new Map(),     // pid -> round trip (ms), on the host
    hostOffset: 0,        // host clock minus ours (ms)
    offline: false,       // host: off the matchmaking server (no one new can join), trying again
    bytesIn: 0, bytesOut: 0,
  };
  const HOST_ONLY = new Set(['~', 'hello', 'welcome', 'reject', 'ping', 'closed', 'join', 'leave', 'warn', 'state', 'result', 'obj', 'spot', 'fallen', 'wrecks']); // (obj, spot: a ground battle's zones and tickets, and a team's spots; fallen: the props down, and wrecks: the room's wrecks, for one joining late)
  let joinGen = 0;
  let peer = null, chan = null, link = null, cid = '', nextPid = 2, pingTimer = 0, watchTimer = 0, lastHeard = 0;
  const links = new Map(); // host: pid -> { send, close, heard }
  const offsets = [];

  // ---------------------------------------------------------------- events
  N.on = (type, fn) => { if (!handlers.has(type)) handlers.set(type, new Set()); handlers.get(type).add(fn); return () => handlers.get(type).delete(fn); };
  N.off = (type, fn) => { if (handlers.has(type)) handlers.get(type).delete(fn); };
  function emit(msg) {
    const hs = handlers.get(msg.t);
    if (!hs) return;
    for (const fn of [...hs]) { try { fn(msg); } catch (e) { console.error('Net handler', msg.t, e); } }
  }

  // ---------------------------------------------------------------- helpers
  N.hostNow = () => performance.now() + N.hostOffset;
  N.makeCode = () => { let s = ''; for (let i = 0; i < 5; i++) s += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)]; return s; };
  const cleanCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  const size = (m) => { try { return JSON.stringify(m).length; } catch (e) { return 0; } };
  N.players = () => [...N.names.keys()].sort((a, b) => a - b);
  // The ICE servers for a connection: STUN, then the relays (NET_TURN, and those fetched from NET_TURN_URL once
  // a session; a fetch that fails or takes over 4 s is tried again next time, and play goes on without it).
  const iceOk = (x) => x && typeof x === 'object' && [].concat(x.urls).every((u) => typeof u === 'string' && /^(stuns?|turns?):/.test(u))
    && (x.username == null || typeof x.username === 'string') && (x.credential == null || typeof x.credential === 'string');
  let relays = null;
  N.ice = () => {
    if (!relays) {
      relays = !NET_TURN_URL || typeof fetch !== 'function' ? Promise.resolve([]) : Promise.race([
        fetch(NET_TURN_URL, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : [])).then((a) => (Array.isArray(a) ? a.filter(iceOk).slice(0, 12) : [])),
        new Promise((res) => setTimeout(() => res([]), 4000)),
      ]).catch(() => []);
      relays.then((a) => { if (!a.length && NET_TURN_URL) relays = null; });
    }
    return relays.then((fetched) => ({ iceServers: [...NET_STUN, ...NET_TURN, ...fetched] }));
  };
  // A PeerJS connection's send, splitting a big message into pieces ({ t: '~' }), and the matching
  // reassembly (which returns the whole message, or null while pieces are still to come or they're bad).
  function wire(conn) {
    let seq = 0;
    return (m) => {
      let s;
      try { s = JSON.stringify(m); } catch (e) { return; }
      try {
        if (s.length <= NET_PIECE) { conn.send(m); return; }
        const k = ++seq, n = Math.ceil(s.length / NET_PIECE);
        for (let i = 0; i < n; i++) conn.send({ t: '~', k, i, n, s: s.slice(i * NET_PIECE, (i + 1) * NET_PIECE) });
      } catch (e) { /* closing */ }
    };
  }
  function unwire() {
    const open = new Map();
    return (m) => {
      if (!m || m.t !== '~') return m;
      const { k, i, n, s } = m;
      if (!(Number.isInteger(n) && n > 1 && n <= Math.ceil(NET_MAX_BYTES / NET_PIECE) && Number.isInteger(i) && i >= 0 && i < n && typeof s === 'string' && s.length <= NET_PIECE)) return null;
      let p = open.get(k);
      if (!p) { open.clear(); p = { n, got: 0, s: [] }; open.set(k, p); } // (one message at a time: an ordered channel never interleaves them)
      if (p.n !== n || p.s[i] != null) return null;
      p.s[i] = s;
      if (++p.got < n) return null;
      open.delete(k);
      try { const w = JSON.parse(p.s.join('')); return w && w.t === '~' ? null : w; } catch (e) { return null; } // (never a piece in pieces)
    };
  }

  // ---------------------------------------------------------------- sending
  // to: a player id, or nothing for everyone else. Clients send through the host, which passes it on.
  N.send = (msg, to) => {
    if (!N.active) return;
    msg.f = N.me;
    if (to != null) msg.to = to; else delete msg.to;
    if (N.isHost) route(msg, N.me);
    else if (link) { N.bytesOut += size(msg); link.send(msg); }
  };
  // host: deliver a message from `from` (or the host itself) to its addressees
  function route(msg, from) {
    if (msg.to != null) {
      if (msg.to === N.me) { if (from !== N.me) emit(msg); return; }
      const l = links.get(msg.to);
      if (l) { N.bytesOut += size(msg); l.send(msg); }
      return;
    }
    for (const [pid, l] of links) if (pid !== from) { N.bytesOut += size(msg); l.send(msg); }
    if (from !== N.me) emit(msg);
  }

  // ---------------------------------------------------------------- host
  N.host = ({ transport = 'p2p', name = 'Pilot', maxPlayers = 6 } = {}) => new Promise((resolve, reject) => {
    N.leave();
    joinGen++; // (any join still pending is stale now)
    Object.assign(N, { transport, name, maxPlayers, isHost: true, me: 1, locked: false, hostOffset: 0, bytesIn: 0, bytesOut: 0 });
    N.names = new Map([[1, name]]); N.pings = new Map([[1, 0]]);
    nextPid = 2;
    let tries = 0, config = null;
    const gen = joinGen;
    const open = (code) => {
      N.code = code;
      if (transport === 'local') {
        chan = new BroadcastChannel(PEER_PREFIX + code);
        chan.onmessage = (e) => hostLocal(e.data);
        // nobody else answers to this room code? (a second tab already hosting it would)
        start(); resolve(code);
        return;
      }
      if (typeof Peer === 'undefined') { reject(new Error('Online play isn’t available (the networking library didn’t load)')); return; }
      peer = new Peer(PEER_PREFIX + code, { debug: 0, config });
      peer.on('open', () => { // (again: back on the server after losing it; never for a room already left)
        if (gen !== joinGen) return;
        if (N.active) { serverBack(); return; }
        start(); resolve(code);
      });
      peer.on('connection', (conn) => hostConn(conn));
      peer.on('error', (e) => {
        if (!N.active) {
          if (e.type === 'unavailable-id' && ++tries < 4) { peer.destroy(); open(N.makeCode()); return; }
          reject(new Error(netError(e))); return;
        }
        if (SERVER_LOST.has(e.type)) serverLost(); // (a live room never starts over under a new code: its players are on its links)
      });
      peer.on('disconnected', () => serverLost());
    };
    if (transport === 'local') { open(N.makeCode()); return; }
    N.ice().then((c) => { if (gen !== joinGen) { reject(new Error('Cancelled')); return; } config = c; open(N.makeCode()); }); // (unless something else started meanwhile)
  });
  function start() {
    N.active = true;
    clearInterval(pingTimer);
    pingTimer = setInterval(() => {
      const now = performance.now();
      for (const [pid, l] of links) {
        if (now - l.heard > 20000) { dropPlayer(pid, 'timed out'); continue; } // (a phone can stall for seconds loading a flight)
        l.send({ t: 'ping', f: 1, ts: now, rtt: N.pings.get(pid) || 0 });
      }
    }, 2000);
  }
  // The matchmaking server (PeerJS's) only lets new players in: the room runs on the direct links. When the host loses
  // it, say so once and try again quietly, waiting longer each time (2 s, 4, 8, 16, then every 30 s); when it's back,
  // say that, once. A link that keeps dropping is told at most every 5 minutes, and its waits start over only after it
  // has held for a minute. (Each failed try used to raise the warning again, every couple of seconds, for as long as
  // the server stayed out of reach: a notice that never went away.) N.offline: no one new can join meanwhile.
  const SERVER_LOST = new Set(['network', 'server-error', 'socket-error', 'socket-closed', 'unavailable-id']);
  let offTimer = 0, offWait = 2000, upAt = 0, toldAt = -Infinity, told = false;
  function serverLost() {
    if (!N.active || !N.isHost || !peer || peer.destroyed) return;
    if (!N.offline) {
      const now = performance.now();
      N.offline = true;
      if (now - upAt > 60000) offWait = 2000;
      if (now - toldAt > 300000) {
        toldAt = now; told = true;
        emit({ t: 'warn', text: 'Lost the matchmaking server: everyone in the room plays on, but no one new can join until it’s back. Trying again…' });
      }
    }
    if (offTimer) return; // (a try is already on its way)
    offTimer = setTimeout(() => {
      offTimer = 0;
      if (!N.active || !peer || peer.destroyed) return;
      if (peer.disconnected) { try { peer.reconnect(); } catch (e) { /* not disconnected after all */ } }
      else if (peer.open) serverBack(); // (it never went after all)
      else serverLost(); // (a try still on its way: look again later)
    }, offWait);
    offWait = Math.min(30000, offWait * 2);
  }
  function serverBack() {
    clearTimeout(offTimer); offTimer = 0;
    upAt = performance.now();
    if (!N.offline) return;
    N.offline = false;
    if (told) { told = false; emit({ t: 'warn', ok: true, text: 'Back on the matchmaking server: friends can join again' }); }
  }
  // a new client: assign it an id once it says hello
  function accept(hello, sendFn, closeFn) {
    if (hello.ver !== NET_VERSION) { sendFn({ t: 'reject', reason: 'Different game versions: reload the page on both devices' }); return 0; }
    if (N.locked) { sendFn({ t: 'reject', reason: N.lockReason || 'The match has already started' }); return 0; }
    if (N.names.size >= N.maxPlayers) { sendFn({ t: 'reject', reason: `The room is full (${N.maxPlayers} players)` }); return 0; }
    const pid = nextPid++;
    const nm = String(hello.name || 'Pilot').slice(0, 18) || 'Pilot';
    links.set(pid, { send: sendFn, close: closeFn, heard: performance.now() });
    N.names.set(pid, nm); N.pings.set(pid, 0);
    sendFn({ t: 'welcome', f: 1, pid, code: N.code, names: [...N.names] });
    emit({ t: 'join', f: pid, pid, name: nm });
    return pid;
  }
  function fromClient(pid, msg) {
    const l = links.get(pid);
    if (!l || !msg || typeof msg.t !== 'string') return;
    l.heard = performance.now();
    const n = size(msg);
    N.bytesIn += n;
    if (n > NET_MAX_BYTES) return; // (a padded message is not fanned out to everyone)
    msg.f = pid; // never trust the sender's own claim
    if (msg.t === 'pong') { N.pings.set(pid, Math.round(performance.now() - msg.ts)); return; }
    if (msg.t === 'bye') { dropPlayer(pid, 'left'); return; }
    if (HOST_ONLY.has(msg.t)) return; // (a client can't close the room, add or remove players, or set the clock)
    route(msg, pid);
  }
  function dropPlayer(pid, why) {
    const l = links.get(pid);
    if (!l) return;
    links.delete(pid);
    try { l.close(); } catch (e) { /* already closed */ }
    N.names.delete(pid); N.pings.delete(pid);
    emit({ t: 'leave', f: pid, pid, why });
  }
  N.kick = (pid, reason = 'Removed by the host') => {
    const l = links.get(pid);
    if (l) l.send({ t: 'closed', f: 1, reason });
    dropPlayer(pid, 'kicked');
  };
  function hostConn(conn) {
    let pid = 0; setTimeout(() => { if (!pid) conn.close(); }, 15000); // (a connection that never says hello goes)
    const send = wire(conn), whole = unwire();
    conn.on('data', (raw) => {
      if (!pid && raw && raw.t === '~') { conn.close(); return; } // (hello never comes in pieces)
      const msg = whole(raw);
      if (!msg) return;
      if (!pid) { if (msg.t === 'hello') pid = accept(msg, send, () => conn.close()); if (!pid) setTimeout(() => conn.close(), 500); return; }
      fromClient(pid, msg);
    });
    conn.on('close', () => { if (pid) dropPlayer(pid, 'left'); });
    conn.on('error', (e) => { if (pid && !(e && e.type === 'message-too-big')) dropPlayer(pid, 'connection error'); }); // (a refused message isn't a lost link)
  }
  const localPids = new Map(); // client channel id -> pid
  function hostLocal(env) {
    if (!env || env.to !== 'H' || !env.msg) return;
    let pid = localPids.get(env.from);
    if (!pid) {
      if (env.msg.t !== 'hello') return;
      const to = env.from, post = (m) => chan && chan.postMessage({ to, msg: m });
      pid = accept(env.msg, post, () => { localPids.delete(to); });
      if (pid) localPids.set(to, pid);
      return;
    }
    fromClient(pid, env.msg);
  }

  // ---------------------------------------------------------------- client
  // Joining online goes through stages, each with its own patience and its own message: reaching the
  // matchmaking server; the room's host answering (a phone host can't while its screen is off or another app
  // is in front, so wait up to a minute and say so); the direct link (or relay) between the two devices; and
  // the host letting us in. status(text) hears how it's going.
  let pendingJoin = null; // the join under way: its fail(), so leaving can cancel it
  N.join = (code, { transport = 'p2p', name = 'Pilot', status = () => {} } = {}) => new Promise((resolve, reject) => {
    N.leave();
    code = cleanCode(code);
    if (code.length < 4) { reject(new Error('Enter the room code')); return; }
    Object.assign(N, { transport, name, isHost: false, me: 0, code, hostOffset: 0, bytesIn: 0, bytesOut: 0 });
    N.names = new Map();
    let done = false, timer = 0, tick = 0;
    const gen = ++joinGen; // (a later join or host makes this attempt stale: it must not tear that one down)
    const stop = () => { done = true; clearTimeout(timer); clearInterval(tick); if (pendingJoin === fail) pendingJoin = null; };
    function fail(text, quiet) { if (done) return; stop(); if (!quiet && gen === joinGen) N.leave(); reject(new Error(text)); }
    pendingJoin = fail;
    if (transport === 'local') timer = setTimeout(() => fail('No room with that code is open in another tab'), 15000);
    const whole = unwire();
    const onMsg = (raw) => {
      const msg = whole(raw);
      if (!msg || typeof msg.t !== 'string') return;
      N.bytesIn += size(msg);
      lastHeard = performance.now();
      if (!done) {
        if (msg.t === 'reject') { fail(msg.reason || 'The host turned the request down'); return; }
        if (msg.t !== 'welcome') return;
        stop();
        N.me = msg.pid; N.names = new Map(msg.names); N.active = true;
        watch();
        resolve(msg.pid);
        return;
      }
      if (HOST_ONLY.has(msg.t) && msg.f !== 1) return; // (only the host closes the room or sets the clock)
      if (msg.t === 'ping') {
        if (link) link.send({ t: 'pong', ts: msg.ts }); // (a ping still on its way after the room closed here)
        if (msg.rtt > 0) { // host clock now = ts + about half a round trip
          offsets.push(msg.ts + msg.rtt / 2 - performance.now());
          if (offsets.length > 7) offsets.shift();
          const s = [...offsets].sort((a, b) => a - b);
          N.hostOffset = s[Math.floor(s.length / 2)];
        }
        return;
      }
      if (msg.t === 'closed') { closeAll(msg.reason || 'The room closed'); return; }
      emit(msg);
    };
    const hello = { t: 'hello', name, ver: NET_VERSION };
    if (transport === 'local') {
      cid = 'c' + Math.random().toString(36).slice(2, 10);
      chan = new BroadcastChannel(PEER_PREFIX + code);
      chan.onmessage = (e) => { const env = e.data; if (env && env.to === cid) onMsg(env.msg); };
      link = { send: (m) => chan && chan.postMessage({ to: 'H', from: cid, msg: m }), close: () => {} };
      link.send(hello);
      return;
    }
    if (typeof Peer === 'undefined') { fail('Online play isn’t available (the networking library didn’t load)'); return; }
    const t0 = performance.now(), NO_LINK = 'Found the host, but couldn’t connect to their device. Some routers, mobile networks and VPNs block direct links: try another network (Wi-Fi or mobile data), or turn off a VPN';
    let tOpen = 0, tIce = 0, tLink = 0, ice = 'new', said = '';
    const say = (text) => { if (text !== said) { said = text; try { status(text); } catch (e) { /* the screen's gone */ } } };
    tick = setInterval(() => {
      const now = performance.now();
      if (!tOpen) { if (now - t0 > 15000) fail('Couldn’t reach the matchmaking server: check the internet connection'); return; }
      if (!tIce && !tLink) { // the room exists (no 'No room' within a few seconds), but its host hasn't answered yet
        if (now - tOpen > 8000) say('Found the room, but the host’s game isn’t answering yet. It can’t while their screen is off or another app is in front: ask them to come back to the game');
        else if (now - tOpen > 3000) say('Found the room. Waiting for the host’s game to answer…');
        if (now - tOpen > 60000) fail('The host’s game didn’t answer. Ask them to keep the game open on screen while you join, then try again');
        return;
      }
      if (!tLink) { // the host answered: now the two devices find a path to each other
        say('Connecting to the host…');
        if (ice === 'failed' || now - tIce > 20000) fail(NO_LINK);
        return;
      }
      if (now - tLink > 15000) fail('Connected, but the host’s game didn’t let you in. Check the room is still open, then try again');
    }, 250);
    N.ice().then((config) => { if (!done) connect(config); });
    function connect(config) { // (with the relays to hand)
      peer = new Peer({ debug: 0, config });
      peer.on('error', (e) => {
        if (!done) { fail(e.type === 'peer-unavailable' ? 'No room with that code right now. Check the code; if it’s right, the host’s game may have been in the background a while (screen off or another app open): ask them to come back to it and try again, as the same code still works' : netError(e)); return; }
        // In the room, the matchmaking server no longer matters: the link to the host is direct, and says itself when
        // the host is gone (it closes, errs, or goes quiet for 25 s). So nothing is said here: no warning that changes
        // nothing, and no leaving when the server says the host isn't on it (as when the host's own link to the
        // server drops, while the room plays on).
      });
      peer.on('open', () => {
        if (done) return;
        tOpen = performance.now();
        const conn = peer.connect(PEER_PREFIX + code, { reliable: true, serialization: 'json' });
        const send = wire(conn);
        link = { send, close: () => conn.close() };
        conn.on('iceStateChanged', (s) => { ice = s; if (!tIce && s !== 'new') tIce = performance.now(); });
        const pc = conn.peerConnection; // (the host's answer is the host answering, even when ICE never gets as far as checking)
        if (pc) pc.addEventListener('signalingstatechange', () => { if (!tIce && pc.signalingState === 'stable') tIce = performance.now(); });
        conn.on('open', () => { tLink = performance.now(); if (!tIce) tIce = tLink; say('Connected. Waiting for the host to let you in…'); send(hello); });
        conn.on('data', onMsg);
        conn.on('close', () => { if (done) closeAll('The host left the room'); else fail(ice === 'failed' ? NO_LINK : 'The host’s device closed the connection: try again'); });
        conn.on('error', (e) => {
          if (e && e.type === 'message-too-big') return; // (a refused message isn't a lost link)
          if (done) closeAll('Lost the connection to the host');
          else if (e && e.type === 'negotiation-failed') ice = 'failed';
        });
      });
    }
  });
  // the host has gone quiet for too long: give up
  function watch() {
    lastHeard = performance.now();
    clearInterval(watchTimer);
    watchTimer = setInterval(() => { if (N.active && !N.isHost && performance.now() - lastHeard > 25000) closeAll('Lost the connection to the host'); }, 2000);
  }
  function closeAll(reason) {
    if (!N.active) return;
    N.leave(true);
    emit({ t: 'closed', reason });
  }

  // ---------------------------------------------------------------- leaving
  N.leave = (quiet) => {
    if (pendingJoin) { const f = pendingJoin; pendingJoin = null; f('Cancelled', true); } // (a join still under way stops here,
    joinGen++; //  and a room still waiting for its relays doesn't open after all)
    const was = N.active;
    if (was && !quiet) {
      if (N.isHost) for (const [, l] of links) { try { l.send({ t: 'closed', f: 1, reason: 'The host closed the room' }); } catch (e) { /* gone */ } }
      else if (link) { try { link.send({ t: 'bye' }); } catch (e) { /* gone */ } }
    }
    N.active = false; N.offline = false;
    clearInterval(pingTimer); clearInterval(watchTimer); clearTimeout(offTimer);
    offTimer = 0; offWait = 2000; upAt = 0; toldAt = -Infinity; told = false;
    for (const [, l] of links) { try { l.close(); } catch (e) { /* gone */ } }
    links.clear(); localPids.clear();
    if (link) { try { link.close(); } catch (e) { /* gone */ } }
    link = null;
    // let the goodbyes go out before the connections drop
    const p = peer, c = chan;
    peer = null; chan = null;
    setTimeout(() => { try { if (p) p.destroy(); } catch (e) { /* gone */ } try { if (c) c.close(); } catch (e) { /* gone */ } }, was ? 300 : 0);
    N.isHost = false; N.me = 0; N.code = ''; N.locked = false;
    offsets.length = 0;
  };
  N.lock = (on, reason) => { N.locked = !!on; N.lockReason = reason || ''; };

  function netError(e) {
    switch (e && e.type) {
      case 'browser-incompatible': return 'This browser can’t do peer-to-peer connections';
      case 'network': case 'server-error': case 'socket-error': case 'socket-closed': return 'Couldn’t reach the matchmaking server: check the internet connection';
      case 'unavailable-id': return 'That room code is taken: try again';
      default: return (e && e.message) || 'Connection failed';
    }
  }
  // A look at this network for online play (about 10 s at most): can it reach the matchmaking server, does a
  // STUN server answer over UDP (direct links can work), and does a relay get through, and how (relay: the
  // protocols the relay candidates came over, 'udp', 'tcp' or 'tls'; relaySetUp: is there one to try)?
  N.probe = async () => {
    const config = await N.ice();
    const res = { server: false, direct: false, relay: [], relaySetUp: config.iceServers.some((x) => [].concat(x.urls).some((u) => /^turns?:/.test(u))) };
    const server = new Promise((done) => {
      let p = null, t = 0;
      const end = (ok) => { clearTimeout(t); try { if (p) p.destroy(); } catch (e) { /* gone */ } done(ok); };
      if (typeof Peer === 'undefined') { end(false); return; }
      try { p = new Peer({ debug: 0, config }); } catch (e) { end(false); return; }
      t = setTimeout(() => end(false), 9000);
      p.on('open', () => end(true)); p.on('error', () => end(false));
    });
    const found = new Promise((done) => {
      const out = [];
      let pc = null, t = 0;
      const end = () => { clearTimeout(t); try { if (pc) pc.close(); } catch (e) { /* gone */ } done(out); };
      if (typeof RTCPeerConnection === 'undefined') { end(); return; }
      try { pc = new RTCPeerConnection(config); } catch (e) { end(); return; }
      t = setTimeout(end, 9000);
      pc.onicecandidate = (e) => { if (e.candidate) out.push(e.candidate); else end(); };
      pc.createDataChannel('probe');
      pc.createOffer().then((o) => pc.setLocalDescription(o)).catch(end);
    });
    const [ok, cands] = await Promise.all([server, found]);
    res.server = ok;
    for (const c of cands) {
      const type = c.type || (/ typ (\w+)/.exec(c.candidate || '') || [])[1];
      if (type === 'srflx') res.direct = true;
      if (type === 'relay') { const p = c.relayProtocol || 'udp'; if (!res.relay.includes(p)) res.relay.push(p); }
    }
    return res;
  };
  N._t = { wire, unwire, HOST_ONLY }; // (for the tests)
  addEventListener('pagehide', () => { if (N.active) N.leave(); });
  // back on screen after a phone put the game to sleep: get back onto the matchmaking server at once, so
  // friends waiting to join get through (the delayed reconnect on 'disconnected' still covers the rest)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && N.active && N.isHost && peer && peer.disconnected && !peer.destroyed) { clearTimeout(offTimer); offTimer = 0; try { peer.reconnect(); } catch (e) { /* gone */ } } // (a failed try sets up the next)
  });
  return N;
})();
