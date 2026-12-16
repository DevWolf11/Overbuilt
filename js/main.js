'use strict';
// App shell: canvas sizing, scenes (home, hangar, flight), menus and the main loop.

// The home's mode tiles: the kinds of craft each opens the hangar on (the first is the one a fresh blueprint takes)
const MODE_GO = { air: ['plane', 'heli', 'drone'], ground: ['tank', 'car'], sea: ['ship'], space: ['rocket'] };
// A sticker for each kind (assets/menu: the game's own 2D art, baked by test/tools/menu-stickers.*): the Resume thumbnail
const MODE_STICKER = { rocket: 'assets/menu/st-ares.webp', plane: 'assets/menu/st-fs16.webp', heli: 'assets/menu/st-hummingbird.webp', drone: 'assets/menu/st-bumble.webp',
  car: 'assets/menu/st-technical.webp', tank: 'assets/menu/st-ma1.webp', ship: 'assets/menu/st-olivar.webp' };

const App = {
  scene: 'home',

  init() {
    Terrain.loadEarth(EARTH_MAP_FILES); // the real Earth's heights and colours
    this.canvas = $('#view');
    this.ctx = this.canvas.getContext('2d');
    this.resize();
    addEventListener('resize', () => this.resize());
    document.querySelectorAll('[data-icon]').forEach((n) => n.prepend(icon(n.dataset.icon)));
    Builder.init(this.canvas);
    Flight.init(this.canvas);
    Controls.init(); // (the floating stick, touch or desktop controls, the HUD's size, the custom layout, key tips)
    if (typeof Ship !== 'undefined') Ship.setSea(Settings.get('sea') || 'moderate'); // (the ships update: the sea state, Settings → Sea)
    this.init3D();
    this.syncCalm();
    this.bindHome();
    // a dialog closes on a tap outside it or Escape (not the end-of-flight or end-of-battle ones: no ✕ on those)
    const locked = () => (App.scene === 'flight' && Flight.ended) || MP.modalLocked;
    UI.locked = locked;
    $('#modal').addEventListener('pointerdown', (e) => { if (e.target.id === 'modal' && !locked()) UI.closeModal(); });
    addEventListener('keydown', (e) => { if (e.code === 'Escape' && UI.modalOpen && !locked()) { e.preventDefault(); e.stopImmediatePropagation(); UI.closeModal(); } }, true);
    Spawns.bind(); // (the sandbox's Start button and its picker: mpui.js)
    addEventListener('keydown', (e) => { if (e.code === 'Escape' && !UI.modalOpen && !$('#start-map').hidden) { e.preventDefault(); e.stopImmediatePropagation(); Spawns.close(); } }, true);
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    // phones kill background tabs without warning: save the flight whenever the page is hidden
    const stash = () => { if (this.scene === 'flight') Flight.save(); };
    document.addEventListener('visibilitychange', () => { if (document.hidden) stash(); });
    addEventListener('pagehide', stash);
    this.watchInput();
    this.last = performance.now();
    this.loop = (t) => this.frame(t);
    requestAnimationFrame(this.loop);
    this.toHome();
  },

  resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.dpr = dpr;
    this.W = innerWidth; this.H = innerHeight;
    this.canvas.width = Math.round(this.W * dpr);
    this.canvas.height = Math.round(this.H * dpr);
    if (Render3D.ready) Render3D.resize(this.W, this.H, this.dpr);
    if (typeof Builder !== 'undefined' && Builder.canvas) Builder.layout();
    if (typeof Controls !== 'undefined' && this.scene === 'flight') Controls.resize(); else if (typeof Controls !== 'undefined') Controls.applyScale(); // (the HUD's size, and the stick's place)
    this.ink = false; this.dirty = true; // (resizing a canvas wipes it)
  },

  // ---------------------------------------------------------------- main loop
  // Battery first: a frame does only the work that can change what is on screen. The frame cap (Settings)
  // lets a 90-144 Hz screen do at most 60 frames' work a second. A picture that can't have changed (the
  // idle hangar, 2D or 3D) isn't drawn again: the canvases keep the last one until something changes, with
  // a redraw every half second as a safety net. Anything under a dialog (a paused flight too) draws 10 times a
  // second. The home and multiplayer screens draw nothing at all: their canvas is hidden (style.css).
  frame(t) {
    requestAnimationFrame(this.loop);
    const fps = Settings.get('fps'), cap = fps > 0 ? 1000 / fps : 0;
    if (cap) { // too soon after the last frame: skip this one (on average no more than fps frames a second)
      if (t < this.due - 2) return;
      this.due = t + cap - clamp(t - this.due, 0, cap);
    }
    const dt = Math.min(0.1, (t - this.last) / 1000);
    this.last = t;
    if (this.poked) { this.poked = false; this.dirty = true; this.busyUntil = t + 1000; }
    try {
      let in3d = false;
      const modal = !this.modals[0].hidden || !this.modals[1].hidden || !this.modals[2].hidden;
      if (this.scene === 'build') {
        in3d = this.preview3D();
        const view = in3d ? 'build3d' : 'build2d', force = this.stale(view, t) || Builder.dirty;
        if (!in3d) {
          if (force) { Builder.render(this.ctx, this.W, this.H, this.dpr); this.ink = true; this.drew(t); }
        } else {
          Render3D.setVisible(true);
          this.lag += dt;
          // the 3D view draws while anything in it moves (Render3D knows), for a second after the player
          // does anything, and when asked to; the turntable turns 10 frames a second under a dialog
          if (!modal || force || t >= this.next - 2) {
            if (Render3D.renderBuilder(Builder, this.lag, force || t < this.busyUntil)) this.drew(t, 100);
            this.lag = 0;
          }
          this.clear2D();
        }
      } else if (this.scene === 'flight') {
        Flight.update(dt);
        const globe = Flight.running && Flight.mapMode && GlobeView.active && this.use3D();
        in3d = (this.use3D() && !Flight.mapMode && Flight.running) || globe;
        if (in3d) Render3D.setVisible(true);
        // paused, or a dialog over the flight: the world stands still (or goes on, dimmed and blurred behind
        // the dialog), so 10 frames a second show it, beacons still blinking
        const calm = !!Flight.paused || modal, force = this.stale(globe ? 'globe' : in3d ? 'flight3d' : 'flight2d', t);
        this.lag += dt;
        if (!calm || force || t >= this.next - 2) {
          const d = this.lag;
          this.lag = 0;
          if (globe) {
            Flight.updateCamera();
            GlobeView.render(this.ctx, this.W, this.H, this.dpr, Flight, d);
          } else if (in3d) {
            Flight.updateCamera();
            Render3D.renderFlight(Flight, d, calm || d !== dt); // (several frames' time in one isn't a slow frame)
            this.clear2D();
            if (!HUDC.got) HUDC.read(); // (the HUD canvases' palette, from the Field HUD's tokens: once)
            World.drawOverlay3D(this.ctx, this.W, this.H, this.dpr, Flight);
            if (Flight.flyAim) Flight.drawFlyAim(this.ctx, this.W, this.H, this.dpr); // (a plane in Aim: the circle and its one cross, nose and guns)
            Combat.drawHUD(this.ctx, this.W, this.H, this.dpr, Flight);
            if (Combat.S.dr) Drone.drawMarks(this.ctx, this.W, this.H, this.dpr, Flight); // (the big update: hostile drones seen, by eye or a drone sensor)
            if (Flight.impactCam || (Flight.active && Flight.active.kind === 'drone')) Drone.drawOSD(this.ctx, this.W, this.H, this.dpr, Flight); // (the big update: a drone's FPV display, or its impact view)
            else if (Flight.groundAim) GHUD.draw(this.ctx, this.W, this.H, this.dpr, Flight); // (aiming a ground vehicle's guns)
            if (Combat.S.cv && Flight.active && Flight.active.kind === 'plane') Carrier.drawAid(this.ctx, this.W, this.H, this.dpr, Flight); // [C2] (a plane coming aboard a carrier: the landing aid)
            if (MP.live) MPUI.drawHUD(this.ctx, this.W, this.H, this.dpr, Flight);
          } else { Combat.noHUD(); Flight.render(this.ctx, this.W, this.H, this.dpr); } // (the 2D view: no scope nor markers to tap)
          this.ink = true;
          this.drew(t, 100);
        }
      } else { // home and the multiplayer screens: no backdrop (the UI redesign: #view is hidden there), so an idle menu
        // draws no frames; the 2D canvas is cleared once on the way in (and on a redraw asked for), nothing more
        const force = this.stale('home', t);
        if (force && (this.dirty || this.ink)) { this.clear2D(); this.drew(t, 1000); }
      }
      if (!in3d && Render3D.ready) Render3D.setVisible(false);
      // the props of the battlefields (props.js), laid out 3 ms a frame ahead of need: while Armour is being
      // built, and on the multiplayer screens (the Practice Battle and ground battles start there), so a launch doesn't
      // lay them out all at once (once a session: about 0.6 s of work on a desktop); the space centre's while anything
      // else is built; and in 3D flight, those within 10 km of the craft (any height), a slice a frame: every shot and
      // every craft meets them, but only once they're in (and drawn)
      if (typeof Props !== 'undefined') {
        if (EARTH.mapped && ((this.scene === 'build' && Builder.kind === 'tank') || this.scene === 'mp' || (MP.live && MP.ground)) && !Props.done()) Props.tick(3);
        else if (this.scene === 'build' && Render3D.supported && !Render3D.failed) Props.tick(3, ['runway', 'isle']);
        else if (this.scene === 'flight' && in3d && Flight.running && Flight.active && Flight.active.body === EARTH) Props.warm(Flight.active.x, Flight.active.y, Flight.active.z, 1.5); // (in 3D only: the 2D view draws none)
      }
    } catch (err) {
      console.error(err);
    }
  },
  // Is the view's picture out of date: a redraw asked for, another view than the last one drawn, or none
  // drawn for a while (a safety net for a change nobody asked to redraw for)
  stale(view, t) {
    if (view !== this.view) { this.view = view; this.dirty = true; this.lag = 0; }
    return this.dirty || t - this.drawnAt > this.heartbeat;
  },
  // (gap: a slow view's next frame is due that long after this one, on average, whatever the screen's rate)
  drew(t, gap = 0) { this.dirty = false; Builder.dirty = false; this.drawnAt = t; this.next = t + gap - clamp(t - this.next, 0, gap); },
  redraw() { this.dirty = true; },
  heartbeat: 500, // ms
  lag: 0, drawnAt: -1e9, next: 0, due: 0, busyUntil: 0, ink: true,
  // Anything the player does may change a still picture: draw it again, and keep the 3D hangar drawing for a
  // second while it eases into place. (A mouse only passing over changes nothing; the 3D hangar's hover
  // highlight asks for its own redraw.)
  watchInput() {
    const poke = (e) => { if (e.type !== 'pointermove' || e.buttons || e.pointerType !== 'mouse') this.poked = true; };
    for (const k of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'wheel', 'keydown', 'keyup', 'touchstart', 'touchend', 'input', 'change', 'click'])
      addEventListener(k, poke, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.redraw(); });
    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', () => this.redraw()); // (the blueprint's labels)
    this.modals = [$('#modal'), $('#spawn-map'), $('#start-map')];
  },

  // the 2D canvas over the 3D view: cleared only when something was drawn on it
  clear2D() { if (!this.ink) return; this.ctx.setTransform(1, 0, 0, 1, 0, 0); this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height); this.ink = false; },

  // ---------------------------------------------------------------- 3D view
  // Flight is always drawn in 3D; the flat 2D renderer is only a fallback for devices without WebGL.
  // The hangar is a 2D blueprint with an optional 3D preview.
  use3D() {
    if (this.scene === 'flight' && Silly.on('retro2d')) return false;
    if (!Render3D.supported || Render3D.failed || !Render3D.ready) {
      if ((Render3D.failed || !Render3D.supported) && this.scene === 'flight' && !this.warned3d) { this.warned3d = true; UI.toast('3D isn’t available on this device: flying in 2D'); }
      return false;
    }
    return true;
  },
  preview3D() { return !!Settings.get('build3d') && this.use3D(); },
  init3D() {
    const show = Render3D.supported;
    document.querySelectorAll('.view3d-toggle').forEach((b) => { b.hidden = !show; b.addEventListener('click', () => this.setPreview3D(!Settings.get('build3d'))); });
    if (show) this.load3D();
    this.sync3D();
  },
  load3D() {
    Render3D.load().then(() => { Render3D.resize(this.W, this.H, this.dpr); this.sync3D(); }).catch((e) => {
      console.error(e);
      this.sync3D();
    });
  },
  setPreview3D(on) {
    if (on && !Render3D.supported) { UI.toast('3D view isn’t available on this device'); return; }
    Settings.set('build3d', !!on);
    if (on && !Render3D.ready) UI.toast('Loading 3D view…');
    Sound.click();
    this.sync3D();
  },
  sync3D() {
    const on = !!Settings.get('build3d') && Render3D.supported && !Render3D.failed;
    document.querySelectorAll('.view3d-toggle').forEach((b) => {
      b.setAttribute('aria-pressed', String(on));
      b.title = on ? `Back to the 2D blueprint (${Keys.k('b3d')})` : `3D preview (${Keys.k('b3d')})`;
      b.setAttribute('aria-label', b.title);
    });
    // the 3D hint shows when the 3D view comes on, then fades after a while
    const hint = $('#build-3d-hint');
    hint.hidden = !on;
    hint.classList.remove('faded');
    clearTimeout(this.hintTimer);
    if (on) this.hintTimer = setTimeout(() => hint.classList.add('faded'), 9000);
    this.hint3D();
    const grid = $('#btn-grid'); if (grid) grid.hidden = on; // the grid is a 2D mode
  },
  // (its words for the kind being built: Armour's parts go on a hull or a turret, not a wing)
  hint3D() {
    const hint = $('#build-3d-hint'), kind = typeof Builder !== 'undefined' ? Builder.kind : null, on = kind === 'tank' ? 'the hull or a turret' : kind === 'ship' ? 'her hull, deck or a turret' : 'any wing or body';
    // (the big update) a drone is built by taps: the frame first, then its motors go on its arms; Armour and ships: on top,
    // to the middle while Centre is on
    const centre = kind === 'tank' || kind === 'ship' ? (Builder.snapC ? ' (on top, to its middle: Centre off to put them anywhere)' : ' (Centre off: on top too)') : '';
    const how = kind === 'drone' ? 'tap a frame, then the parts: motors go on its arms (symmetry places them in pairs)' : `drop parts onto ${on}: they attach where you drop them${centre}`;
    const t = isTouch
      ? `3D · ${how} · drag to turn · tap a part, then drag it to move · pinch to zoom`
      : `3D · ${how} · drag empty space to turn · right-drag to pan · ${Keys.k('bIn')} ${Keys.k('bOut')} in and out`;
    if (hint && hint.textContent !== t) hint.textContent = t;
  },

  showScene(name) {
    const was = this.scene;
    this.scene = name;
    $('#home').hidden = name !== 'home';
    $('#build-ui').hidden = name !== 'build';
    $('#flight-ui').hidden = name !== 'flight';
    $('#mp-ui').hidden = name !== 'mp';
    document.body.classList.toggle('flying', name === 'flight'); // (the HUD's panels lose their blur: style.css)
    document.body.dataset.scene = name; // (the menus hide the canvas: style.css)
    // a menu's one entrance: its pieces slap on (.slap under .enter, 0.55 s, staggered), then nothing moves
    const root = name === 'home' ? $('#home') : name === 'mp' ? $('#mp-ui') : null;
    if (root && was !== name && !document.body.classList.contains('calm')) {
      root.classList.remove('enter'); void root.offsetWidth; root.classList.add('enter');
      clearTimeout(this.enterT); this.enterT = setTimeout(() => root.classList.remove('enter'), 700);
    }
    if (name === 'build') Builder.layout();
    MPUI.renderBar();
    this.redraw();
  },
  // the multiplayer room: connect, lobby, settings and chat
  showMP() {
    if (this.scene === 'flight' && Flight.running) { if (Flight.mp) MP.leaveFlight(); else { Flight.save(); Flight.stop(); } }
    this.showScene('mp');
  },

  // ---------------------------------------------------------------- home
  bindHome() {
    $('#home-build').addEventListener('click', () => this.toBuild());
    $('#home-resume').addEventListener('click', () => this.resumeFlight());
    $('#home-settings').addEventListener('click', () => this.showSettings());
    $('#home-help').addEventListener('click', () => this.showHelp());
    $('#home-dv').addEventListener('click', () => this.showDeltaV());
    $('#home-fs').addEventListener('click', () => this.toggleFullscreen());
    $('#btn-home').addEventListener('click', () => { if (MP.active) MPUI.leave(); else this.toHome(); });
    $('#home-mp').addEventListener('click', () => MPUI.open());
    // what's new: How to fly, at its section
    // the news line (and a phone's NEW tag): the newest update (UPDATES[0], js/updates.js), opening the log on it
    const news = UPDATES[0];
    $('#home-new-title').textContent = news.title;
    $('#home-newtag').textContent = `New · ${news.tag || news.title} ▸`;
    $('#home-newtag').setAttribute('aria-label', `New: ${news.title}`);
    for (const id of ['#home-new', '#home-newtag']) $(id).addEventListener('click', () => this.showUpdates(news.pr));
    $('#home-updates').addEventListener('click', () => this.showUpdates());
    this.bindEgg();
    // solo play, one tap from home (the multiplayer screen's own practice buttons do the same)
    $('#home-practice').addEventListener('click', () => { if (!MPUI.connecting && !MP.active) MPUI.practice(); });
    $('#home-practice-naval').addEventListener('click', () => { if (!MPUI.connecting && !MP.active) MPUI.practiceNaval(); });
    $('#home-stock').addEventListener('click', () => { this.toBuild(); Builder.openHangar(); });
    // the mode board: the hangar on that kind of craft
    for (const b of document.querySelectorAll('#home .mode[data-go]')) b.addEventListener('click', () => this.toBuild({ go: b.dataset.go }));
    $('#home-nparts').textContent = Object.values(PARTS).filter((d) => !d.retired).length;
    $('#home-ntemplates').textContent = Object.keys(TEMPLATES).length;
    // the naval practice needs the Earth map: its button waits for it
    MPUI.practiceNavalBtn(false);
    const em = Terrain.earthMap;
    if (em && em.promise) em.promise.then(() => MPUI.practiceNavalBtn(false), () => MPUI.practiceNavalBtn(false));
    // a first run: how to fly, once (it came after picking a mode when there were modes to pick)
    if (!store.get('rss.seenHelp', false)) { store.set('rss.seenHelp', true); setTimeout(() => this.showHelp(), 250); }
  },

  toHome() {
    if (this.scene === 'flight') { Flight.save(); Flight.stop(); }
    if (MP.active) { MP.end(); return; } // (MP.end comes back here once the room is closed)
    this.showScene('home');
    const saved = store.get('rss.flight', null);
    $('#home-resume').hidden = !(saved && saved.vessels && saved.vessels.length);
    if (saved && saved.vessels && saved.vessels.length) {
      const av = saved.vessels[clamp(saved.active || 0, 0, saved.vessels.length - 1)];
      $('#home-resume-sub').textContent = `${av.name} · ${BODY_BY_ID[av.body] ? BODY_BY_ID[av.body].name : ''} · T+ ${fmt.clock(saved.time || 0)}`;
      // its thumbnail: the sticker of its kind of craft (a saved flight can't be drawn here without the hangar's canvas)
      const k = hasOwn(MODE_STICKER, av.kind) ? av.kind : 'plane';
      $('#home-resume .thumb').style.backgroundImage = `url("${MODE_STICKER[k]}")`;
    }
    if (!MPUI.connecting) MPUI.practiceNavalBtn(false);
  },

  // Fullscreen, from the home's button and Settings
  toggleFullscreen() {
    try {
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen().catch(() => UI.toast('Fullscreen isn’t available here'));
    } catch (e) { UI.toast('Fullscreen isn’t available here'); }
  },
  // calm mode (the battery saver's 30 fps, or Low graphics): no entrances, no transitions in the menus
  syncCalm() { document.body.classList.toggle('calm', Settings.get('fps') === 30 || Settings.get('quality') === 'low'); },

  // ---------------------------------------------------------------- scenes
  // o.go (the home's mode tiles): the hangar on that kind of craft. Already building one of its kinds, the blueprint stays;
  // else the newest hangar design of one of them, else the first civil stock one of its first kind, loaded through the
  // hangar's own guard (unsaved work is never lost without asking)
  toBuild(o) {
    if (this.scene === 'flight') { if (Flight.mp) MP.leaveFlight(); else { Flight.save(); Flight.stop(); } }
    this.showScene('build');
    Builder.buildPalette();
    Builder.changed(true);
    Builder.fitView();
    const kinds = o && o.go && MODE_GO[o.go];
    if (!kinds || kinds.includes(Builder.kind) || (typeof MP !== 'undefined' && MP.borrowed)) return;
    const d = Builder.designs().find((x) => kinds.includes(x.kind)) || null;
    const key = d ? null : Object.keys(TEMPLATES).find((k) => TEMPLATES[k].kind === kinds[0] && !TEMPLATES[k].military) || Object.keys(TEMPLATES).find((k) => TEMPLATES[k].kind === kinds[0]);
    if (!d && !key) return;
    const go = () => { if (d) { Builder.loadDesign(d); Builder.markSaved(d); } else Builder.loadTemplate(key); Builder.buildPalette(); };
    if (Builder.unsavedWork()) Builder.confirmLeave(go); else go();
  },

  launch() {
    if (!Builder.ctrl) { UI.toast('Add a Command Pod or Probe Core first'); return; }
    if (MP.live) { MP.launch(); return; } // in a room: fly into the shared world (or, in a battle, mark ready)
    const s = Builder.statsData;
    const go = () => this.afterEarth(() => {
      if (s.loose) UI.toast(`${s.loose} loose part(s) left in the hangar`);
      store.set('rss.flight', null);
      this.showScene('flight');
      // where it starts: the spot picked in Sandbox (Spawns, mpui.js), else as ever (Armour: Highland Ridge's north pad, as
      // Flight.revert)
      const at = Spawns.solo(Builder.kind), place = at.place;
      Flight.start(Builder.serialize(), place ? { place } : undefined);
      if (at.fell) UI.toast(`${Spawns.current(Builder.kind).name} needs the Earth map and the 3D view: starting ${at.sp ? 'at the ' + at.sp.name : 'as usual'}`, 'warn');
      if (Builder.kind === 'tank' && !place) UI.toast(this.use3D() ? 'The Earth map isn’t in: Armour starts on the runway, away from the Tank Range' : 'In the 2D view Armour starts on the runway: the Tank Range on Highland Ridge is in 3D', 'warn');
      const k = (id) => Keys.k(id), sp = k('stage');
      // (a plane's and a helicopter's: the stage box's own word, START ENGINES on a twin, BOOSTER on a glider's JATO; none
      // when the box offers nothing to start)
      const act = Flight.active && Builder.kind !== 'rocket' ? Flight.stageAct(Flight.active) : null, go = act && act.act === 'stage' ? `Press ${act.word.toUpperCase()} (${sp})${act.start ? ' to start it' : ''}` : undefined;
      const tip = { rocket: `Press STAGE (${sp}) to ignite`, plane: go, car: `Drive with ${k('fwd')}/${k('back')} and steer with ${k('left')}/${k('right')}`, heli: go,
        tank: Controls.touch ? 'Left thumb drives; drag the view, or slide on FIRE, to aim' : `Drive with ${k('fwd')}/${k('back')}, turn with ${k('left')}/${k('right')}, aim with the mouse`,
        ship: Controls.touch ? 'The lever is her engine telegraph, the stick her rudder' : `${k('fwd')}/${k('back')} ring the telegraph, ${k('left')}/${k('right')} the rudder` }[Builder.kind]; // (the ships update)
      if (Settings.get('hints') && tip) UI.toast(tip);
      // radar: an old jet whose radar missiles have nothing to guide them (always said: the weapon chip says it too, and
      // a toast with the same words shows once); a craft's first flight with a radar, how to use it (once ever)
      const P = Builder.parts, rocks = P.some((p) => { const w = p.def.weapon; return w && w.radar && w.seek === 'air' && !p.def.aim; }), sets = P.some((p) => p.def.radarSet);
      if (rocks && !sets) UI.toast('No radar on board: radar missiles can\'t lock. Fit one in the builder (Radar tab).', 'warn');
      if (sets && Settings.get('hints') && !store.get('rss.radarTip', false)) {
        UI.toast(Controls.touch ? 'Your radar: the scope on the left. Tap a target, or RDR for the next one; hold RDR to go silent.' : `Radar: ${k('radarNext')} next target, ${k('radarPower')} on or off`);
        store.set('rss.radarTip', true);
      }
    });
    const saved = store.get('rss.flight', null);
    if (saved && saved.vessels && saved.vessels.length) {
      UI.modal({
        title: 'Abandon the saved flight?', body: 'Launching a new rocket replaces the flight you saved earlier.',
        actions: [{ label: 'Cancel' }, { label: 'Resume saved flight', onClick: () => this.resumeFlight() }, { label: 'Launch new', primary: true, onClick: go }],
      });
      return;
    }
    go();
  },

  resumeFlight() {
    const saved = store.get('rss.flight', null);
    if (!saved) return;
    this.afterEarth(() => {
      this.showScene('flight');
      try { Flight.restore(saved); } catch (e) { console.error(e); UI.toast('That saved flight could not be loaded'); store.set('rss.flight', null); this.toBuild(); }
    });
  },
  // Flights need the Earth map's terrain (or the knowledge that it can't load): it usually arrives long before launch.
  afterEarth(fn) {
    const em = Terrain.earthMap;
    if (em.state !== 'loading') { fn(); return; }
    UI.toast('Loading Earth…');
    em.promise.then(fn);
  },

  // ---------------------------------------------------------------- menus
  // The easter egg: tap the home's OVERBUILT logo ten times, each within 1.5 s of the last (a jolt each; from the seventh,
  // a countdown), and the game this repository held before Overbuilt, Cam-Strike, is offered. It lives apart in
  // cam-strike/ (its own page, its own ES modules and three.js, nothing in SHELL, passed over by sw.js): nothing of it
  // loads until Play takes the player there, and the way back is its menu's Back to Overbuilt. From file:// its modules
  // can't load, so it says so.
  bindEgg() {
    const logo = $('#home .logo');
    if (!logo) return;
    let taps = 0, last = 0;
    logo.addEventListener('click', () => {
      const now = performance.now();
      taps = now - last < 1500 ? taps + 1 : 1; last = now;
      logo.classList.remove('knock'); void logo.offsetWidth; logo.classList.add('knock');
      if (taps >= 10) { taps = 0; this.showEgg(); } else if (taps >= 7) UI.toast(`${10 - taps} more…`);
    });
  },
  showEgg() {
    Sound.unlock(); Sound.boom(0.4);
    const local = location.protocol === 'file:', off = navigator.onLine === false;
    const body = el('div', { class: 'egg' },
      el('p', { text: 'Before Overbuilt was a game about building machines, this place held a different game: Cam-Strike, a 5v5 bomb-defusal shooter with bots, four maps, grenades and online play. It was retired on 16 October 2026 when the rocket game moved in, but it never really left.' }),
      el('p', { text: local ? 'It needs the website version of the game to run (it can\'t start from a file on your device).'
        : off ? 'It needs a connection the first time: it isn\'t kept offline the way Overbuilt is.'
        : 'It\'s exactly as it was left. It loads on its own page (about 30 MB, only now), and its menu has a way back. Overbuilt is untouched.' }));
    const go = () => { location.href = 'cam-strike/index.html'; };
    UI.modal({ kicker: 'You found something', title: 'Cam-Strike', body,
      actions: local ? [{ label: 'Close', primary: true }] : [{ label: 'Not now' }, { label: 'Play Cam-Strike', primary: true, onClick: go }] });
  },

  // the updates log, in the sheet: a section an era (UPDATE_ERAS, the rail), an entry an update (UPDATES, newest first),
  // each a <details>: shut, its date, title and one line; open, the whole story. at: the pr to open (the home's news line
  // opens the newest), scrolled to under its era's heading. All by textContent: the log is data, never HTML.
  showUpdates(at) {
    const body = el('div', { class: 'upd-log' }), open = [];
    for (const era of UPDATE_ERAS) {
      const list = UPDATES.filter((u) => updateEra(u) === era);
      if (!list.length) continue;
      const sec = el('section', { id: `set-sec-upd-${era.id}`, class: 'sheet-sec upd-sec', style: `--c:${era.c}` });
      const h = el('h3', {}, el('span', { class: 'sw' }), el('span', { text: era.label }), el('span', { class: 'upd-n', text: `${list.length}` }));
      sec.append(h, el('p', { class: 'intro', text: era.intro }));
      for (const u of list) {
        const d = el('details', { class: 'upd', id: `upd-${u.pr}` });
        const s = el('summary');
        s.append(el('span', { class: 'upd-meta' }, el('span', { class: 'upd-date', text: updateDate(u.date) }), el('span', { class: 'upd-pr', text: `#${u.pr}` })),
          el('b', { class: 'upd-title', text: u.title }), el('span', { class: 'upd-short', text: u.short }));
        if (u === UPDATES[0]) s.querySelector('.upd-meta').append(el('span', { class: 'tag hot upd-new', text: 'New' }));
        const full = el('div', { class: 'upd-full' });
        for (const p of u.full) {
          const m = /^\*\*(.+?)\*\*\s*([\s\S]*)$/.exec(p), para = el('p');
          if (m) para.append(el('b', { text: m[1] }), document.createTextNode(' ' + m[2])); else para.textContent = p;
          full.append(para);
        }
        d.append(s, full);
        if (u.pr === at) { d.open = true; open.push(d); }
        sec.append(d);
      }
      body.append(sec);
    }
    const rail = UPDATE_ERAS.map((e) => ({ id: `set-sec-upd-${e.id}`, label: e.short || e.label, icon: e.icon, c: e.c }));
    const first = UPDATES[UPDATES.length - 1];
    const hit = open[0], era = hit && updateEra(UPDATES.find((u) => u.pr === at));
    UI._spyTo = era ? `set-sec-upd-${era.id}` : null;
    UI.modal({ kicker: 'What changed', title: 'Updates', size: 'sheet', rail, body, note: `${UPDATES.length} updates since ${updateDate(first.date)}`, actions: [{ label: 'Close', primary: true }] });
    // an entry further down its era: under the era's sticky heading once the rail has put the era at the top
    if (hit && hit.previousElementSibling && hit.previousElementSibling.tagName === 'DETAILS') requestAnimationFrame(() => requestAnimationFrame(() => {
      const pane = hit.closest('.modal-body'), sec = hit.closest('section');
      if (!pane || !hit.isConnected) return;
      pane.scrollTop += hit.getBoundingClientRect().top - pane.getBoundingClientRect().top - sec.querySelector('h3').offsetHeight - 6;
    }));
  },

  // the manual, in the sheet: a section a kind of craft (the rail down its side), its words as ever, with its keys as
  // bound now (Keys) and the lists of Flight.controlsHelp, groundHelp, droneHelp and shipHelp under Keys. topic: the
  // section to open on, set-sec-<topic>
  showHelp(topic) {
    const k = (id) => Keys.k(id), T = Controls.touch, tilt = Settings.get('droneStick') === 'tilt'; // (tilt: the drone stick's Tilt layout swaps turning and sliding)
    const L = {
      build: `<li><b>Build.</b> Drag parts from the tray onto the craft: they attach to whatever you drop them on, right where you drop them, and things attached to a part move with it. Tap a tray part to stack it automatically, or drag a part back onto the tray to remove it. Press ${k('bRotate')} (or the turn button) to rotate the selected part a quarter turn. The yellow disc is the centre of mass; the purple arrow is where the stage-1 engines push.</li>`,
      depth: `<li><b>Depth and paint.</b> The blueprint is a side view; in 3D, drop engines, pods and missiles anywhere along a wing, as many as fit. In 2D, ${k('bIn')} and ${k('bOut')} (or the Depth slider) move the selected part in and out across the craft. With symmetry on, a plane's parts come in left and right pairs. Paint any part, Match it to what it hangs on, or paint the whole craft (All). ${k('bGrid')} switches on a grid in 2D.</li>`,
      stage: `<li><b>Stage.</b> Orange numbers show the firing order. Separators split the rocket, and fuel can't flow through them. Solid boosters can't be shut down.</li>`,
      launch: `<li><b>Launch.</b> Hit STAGE to light the engines. Climb straight up to about 3 km, then lean east (${k('right')}) a little at a time. ${k('fwd')}/${k('back')} lean the rocket towards or away from you and ${k('rollL')}/${k('rollR')} roll it: the world is fully 3D, so you can fly in any direction.</li>`,
      orbit: `<li><b>Orbit.</b> Once apoapsis clears 30 km, cut the engines, coast up, press PRO and burn until periapsis also clears 30 km.</li>`,
      travel: `<li><b>Travel.</b> In the map, tap a planet or moon to target it. The HUD tells you when the transfer window opens. Warp to it, burn prograde until an encounter appears, then burn retrograde at periapsis to be captured.</li>`,
      hot: `<li><b>Come home hot.</b> Returns from the Moon and planets heat the leading part. Lead with a heat shield, then open the parachute below 250 m/s.</li>`,
      planes: `<li><b>Planes.</b> Built nose-right with wings, a tail and landing gear; they take off from the runway. START ENGINE (${k('stage')}) starts it; once it runs, the same box (or ${k('engine')}) shuts the engine down and lights it again, the throttle left where it was. Full throttle, then pull back (${k('back')}), or lift the circle, at about 55 m/s. In Aim (${k('apAim')}; Settings → Planes start in can start every flight in it, or in any autopilot mode): ${T ? 'the stick moves the circle (it keeps moving while you hold it over, and stays where you leave it); drag anywhere else on the view to look round, and it swings back when you let go; double-tap the view to put the circle on the nose' : 'move the mouse (click the view to capture it)'}, and the plane flies its nose to the circle, the cross is where it points now and where the guns shoot; keys still fly it by hand (the circle follows), hold ${k('camera')} to look round. Or fly the stick: bank with ${k('left')}/${k('right')} to turn, ${k('rollL')}/${k('rollR')} use the rudder, and the autopilot holds your pitch and bank when you let go (${k('apHold')}); Off (${k('apOff')}) is yours alone: the stick asks for g, the plane stays trimmed and stops rolling when you let go, but it can stall and over-g. Fast jets can break the sound barrier: watch for the vapour cone at Mach 1. Every wing has a speed limit (the builder shows it): past it, it flutters and tears off, so slow down when the Overspeed warning comes up.</li>`,
      missiles: `<li><b>Missiles.</b> A hostile missile in sight, within 4 km, shows a red MSL marker. Only a warning receiver (RWR, in the Weapons tab) tells you one is homing on you: the basic one that it's coming, the advanced one what kind, from where and what to do. Without one, keep looking around. ${k('cm')} drops flares and chaff; flying solo, with an RWR on board, they go out by themselves.</li>`,
      radar: `<li><b>Radar.</b> Aircraft have no radar unless you fit one (Builder → Radar: a set inside the nose, cockpit or fuselage, or a pod, a mast or a rotodome outside). Without one, radar missiles can't lock and you see other aircraft only by eye, about 6 km (less for stealthy ones). With one, the scope on the left shows what it sees; ${T ? 'tap a target or RDR' : k('radarNext')} for the next target, ${T ? 'hold RDR' : k('radarPower')} to go silent. A pulse radar can't look down; better ones can, but a low target flying across the beam can hide (notching). Active radar missiles fly on alone for the last 6 km.</li>`,
      cars: `<li><b>Cars and helicopters.</b> Cars drive with ${k('fwd')}/${k('back')} and steer with ${k('left')}/${k('right')}. Helicopters start with START ROTOR (${k('stage')}) and lift off as you raise the throttle (${k('thrUp')}); the stick tilts them to fly that way and they level out when you let go, ${k('rollL')}/${k('rollR')} turn. Hold ${k('brake')} (or Brake) to stop on the ground. Once nothing is left to stage, the stage box (or ${k('engine')}) switches a car's or helicopter's engine off and on.</li>`,
      armour: `<li><b>Armour (tanks, SPAA, launchers).</b> ${k('fwd')}/${k('back')} drive, ${k('left')}/${k('right')} turn: tracks turn on the spot. The camera looks where you aim and the turret follows at its own pace; the small circle shows where the gun points as it catches up, and fills as it reloads. Click the view to capture the mouse: it aims, left click fires, the right button (or ${k('sight')}) is the gunner's sight. ${Keys.k('shell1')}–${Keys.k('shell4')} choose the next shell, ${k('mg')} the machine guns, ${k('cm')} smoke. On a phone the left thumb drives, the right thumb fires on FIRE and aims by sliding on it or dragging the view.</li>`,
      drones: `<li><b>Drones.</b> Build one from the Drone kind's four tabs: a frame, a flight controller, motors (symmetry places them in pairs), a battery, a link and a camera; a shaped charge makes it a kamikaze. It starts in first person (FPV), ${k('dView')} for the chase view. Level (${k('dLevel')}) ${T ? `the stick flies it, sideways ${tilt ? 'slides' : 'turns'} it, the round arrow buttons by the stick ${tilt ? 'turn' : 'slide'} it; the throttle box is the climb lever: drag up to climb, down to descend, and let go: it springs back and holds the height` : `${k('fwd')}/${k('back')} fly it forward and back, ${k('left')}/${k('right')} ${tilt ? 'slide' : 'turn'} it, ${k('rollL')}/${k('rollR')} ${tilt ? 'turn' : 'slide'} it, ${k('thrUp')}/${k('thrDown')} climb and descend`} (Settings → Drone stick: Tilt swaps turning and sliding); let go and it stops and hovers. Acro (${k('dAcro')}) is for experts: the stick sets rates, nothing levels it and the throttle is yours. ${k('dHome')} flies it home, ${k('dLand')} lands it, and ${k('dLock')} locks on to the vehicle in the middle of the picture: the drone flies the attack itself, up to 30 m, in and down onto its roof, until any stick takes it back. The battery drains with thrust (warnings at 25% and 10%); a radio link reaches only so far and jammers cut it (a cheap FPV falls, a GPS one flies home); a fibre spool can't be jammed. From a tank: a Drone Rack, Hangar or Launch Tubes carry drones; ${k('drone')} launches one and switches between it and the tank (the tank parks, its crew keeps working), Home docks it again. Tanks answer drones with jammers, a detector, a drone radar, an anti-drone gun, a laser and a roof cage.</li>`,
      ships: `<li><b>Ships.</b> Build one from the Ship kind's tabs: hull segments end to end (a bow, midsections, a stern), a wheelhouse, engines inside, screws and rudders under the stern; guns go on as a tank's. She starts in the bay, afloat and bow out to sea. ${T ? 'The lever on the left is her engine telegraph: drag it up to ring ahead (Flank at the top, Stop just under the middle, astern below; FLANK and STOP ring them at once); the stick is her rudder' : `${k('fwd')}/${k('back')} ring the engine telegraph a step at a time (Stop, Slow, Half, Full, Flank ahead; Slow, Half, Full astern), ${k('thrFull')} flank speed, ${k('thrCut')} all stop; ${k('left')}/${k('right')} put the rudder over`}: ships are heavy, so speed builds and dies slowly. Let go of the rudder and she holds her new heading (${k('sHold')}: hand steering instead). Her speed is in knots. Armed, her guns aim and fire as a tank's. ${k('sView')} is the bridge view; ${k('sCiws')} lets her CIWS fire by itself, ${k('sDc')} tells damage control what to fight first. Settings → Sea sets the swell: calm, moderate or rough. On a carrier, ${k('drone')} ${T ? '(FLY) ' : ''}puts one of her planes on a catapult or her ski jump (a helicopter on her deck) and you fly it: full throttle, then ${k('catapult')} ${T ? '(LAUNCH) ' : ''}to launch; come back down the landing aid's glide with the Tailhook down and a wire catches you (fly over them and it's a bolter: go round); ${k('drone')} ${T ? '(SHIP) ' : ''}takes you back to her, and stopped on her deck strikes the plane below to be ready again in 45 s. Her air wing flies itself too: ${k('sCap')} ${T ? '(AIR, then CAP) ' : ''}puts two fighters up over her to take on enemy aircraft, ${k('sStrike')} ${T ? '(STRIKE) ' : ''}sends a pair at the nearest enemy ship she can see, each again calls it back, and ${k('sRecall')} ${T ? '(RECALL) ' : ''}brings everything home to land on her wires (the helm panel's AIR line counts them; in a room, only while its AI aircraft setting is on).</li>`,
      camera: `<li><b>Camera.</b> Drag to look around, scroll or pinch to zoom, ${k('camera')} to reset. It follows behind planes, cars and helicopters and beside rockets; in Aim it follows the circle a moment behind${T ? ', and a drag looks round (only the stick moves the circle)' : ', and a drag moves the circle instead: hold ' + k('camera') + ' to look round'}. On touch screens the stick flies the craft: put your left thumb down anywhere in the bottom-left corner and it comes to you (in Aim it moves the circle).</li>`,
      controls: `<li><b>Your controls.</b> Settings → Keys rebinds every key (two per action); Settings → Edit controls moves, sizes and fades the touch controls (also from the pause menu on a phone); UI size (also in Edit controls) makes the whole HUD bigger or smaller, as far as it fits; Touch controls switches between the phone's controls and a desktop's key hints.</li>`,
    };
    const S = [
      { id: 'basics', label: 'Basics', icon: 'star', c: 'var(--yellow)', li: ['build', 'depth', 'stage', 'camera', 'controls'] },
      { id: 'rockets', label: 'Rockets', icon: 'rocket', c: 'var(--space-a)', art: MODE_STICKER.rocket, tall: true, li: ['launch', 'orbit', 'travel', 'hot'] },
      { id: 'planes', label: 'Planes', icon: 'plane', c: 'var(--air-a)', art: MODE_STICKER.plane, li: ['planes', 'missiles', 'radar'] },
      { id: 'cars', label: 'Cars & helis', icon: 'heli', c: 'var(--ground-a)', art: MODE_STICKER.heli, li: ['cars'] },
      { id: 'armour', label: 'Armour', icon: 'tank', c: 'var(--ground-a)', art: MODE_STICKER.tank, li: ['armour'] },
      { id: 'drones', label: 'Drones', icon: 'drone', c: 'var(--air-a)', art: MODE_STICKER.drone, li: ['drones'] },
      { id: 'ships', label: 'Ships & carriers', icon: 'ship', c: 'var(--sea-a)', art: MODE_STICKER.ship, li: ['ships'] },
    ];
    let n = 1;
    const body = S.map((x) => {
      const html = `<section id="set-sec-${x.id}" class="sheet-sec help-sec" style="--c:${x.c}"><h3><span class="sw"></span>${x.label}</h3>${x.art ? `<img class="sticker help-art${x.tall ? ' tall' : ''}" src="${x.art}" alt="">` : ''}<ol class="howto" start="${n}">${x.li.map((i) => L[i]).join('')}</ol></section>`;
      n += x.li.length;
      return html;
    }).join('') + `<section id="set-sec-keys" class="sheet-sec help-sec" style="--c:var(--paper)"><h3><span class="sw"></span>Keys</h3>${Flight.controlsHelp()}<h3 class="summary-h">Armour and armed cars</h3>${Flight.groundHelp()}<h3 class="summary-h">Drones</h3>${Flight.droneHelp()}<h3 class="summary-h">Ships</h3>${Flight.shipHelp()}</section>`;
    const rail = S.map((x) => ({ id: `set-sec-${x.id}`, label: x.label, icon: x.icon, c: x.c })).concat([{ id: 'set-sec-keys', label: 'Keys', icon: 'keys', c: 'var(--paper)' }]);
    UI._spyTo = topic ? `set-sec-${topic}` : null;
    UI.modal({ kicker: 'Flight manual', title: 'How to fly', size: 'sheet', rail, body, actions: [{ label: 'Got it', primary: true }] });
  },

  showDeltaV() {
    const rows = deltaVChart();
    const t = el('table', { class: 'dv-table' });
    t.innerHTML = `<thead><tr><th>Body</th><th>Land ↔ orbit</th><th>From Earth orbit</th><th>Capture</th><th>Trip</th></tr></thead>`;
    const tb = el('tbody');
    for (const r of rows) {
      const tr = el('tr');
      tr.innerHTML = `<td><span class="dot" style="background:${r.body.colors.map}"></span>${r.body.name}</td>
        <td>${r.landable ? Math.round(r.ascent).toLocaleString('en-US') : '—'}</td>
        <td>${r.body === EARTH ? '—' : Math.round(r.travel).toLocaleString('en-US')}</td>
        <td>${r.body === EARTH ? '—' : Math.round(r.arrive).toLocaleString('en-US')}</td>
        <td>${r.time ? fmt.duration(r.time) : '—'}</td>`;
      tb.append(tr);
    }
    t.append(tb);
    const wrap = el('div', { class: 'dv-wrap' }, t);
    wrap.append(el('p', { class: 'muted small', text: 'Δv in m/s, measured from low orbits, assuming Hohmann transfers and a good launch. Thick atmospheres cost more to climb out of; parachutes and aerobraking save fuel on the way down.' }));
    UI.modal({ kicker: 'Reference', title: 'Δv map', body: wrap, cls: 'violet wide', actions: [{ label: 'Close' }] }); // (space's one corner of the menus: violet)
  },

  // Settings, in the sheet: a section a subject (the rail down its side remembers the last one, rss.setTab), every
  // control the same element it always was (its id, value and change event), wrapped: a short choice as a row of
  // buttons (UI.seg), a box as a switch (UI.toggle), a range as a slider with its value (UI.range)
  showSettings() {
    const pane = el('div', { class: 'settings' });
    const sec = (id, label, c, intro, tag) => {
      const h = el('h3', null, el('span', { class: 'sw' }), document.createTextNode(label));
      if (tag) h.append(el('span', { class: 'tag', text: tag }));
      const s = el('section', { id: `set-sec-${id}`, class: 'sheet-sec', style: `--c:${c}` }, h);
      if (intro) s.append(el('p', { class: 'intro', text: intro }));
      pane.append(s);
      return s;
    };
    // a row: the label (and for a choice, a line saying it in full) left, the control right
    const row = (label, ctl, o = {}) => {
      const lbl = el('span', { class: 'lbl', text: label }), c = el('span', { class: 'ctl' }, ctl);
      return el(o.toggle ? 'label' : 'div', { class: 'setting' + (o.toggle ? ' inline' : ' wide') }, lbl, c);
    };
    const seg = (label, sel) => { const r = row(label, sel); const w = UI.seg(sel, { label }); r.firstChild.append(w.hint); return r; };
    const tog = (label, cb) => { const r = row(label, cb, { toggle: true }); UI.toggle(cb, label); return r; };
    const rng = (label, input, f) => { const r = row(label, input); UI.range(input, f); return r; };
    const opts = (e, list) => { for (const [v, t, short] of list) e.append(el('option', { value: v, text: t, ...(short ? { 'data-short': short } : {}) })); return e; };
    const vol = el('input', { id: 'set-volume', type: 'range', min: '0', max: '1', step: '0.05', value: String(Settings.get('volume')) });
    vol.addEventListener('input', () => { Settings.set('volume', +vol.value); Sound.unlock(); Sound.applyVolume(); });
    const q = opts(el('select', { id: 'set-quality' }), [['high', 'High: clouds, trees, shadows, sharper ground, effects'], ['low', 'Low: faster on older phones (soft shadows under vehicles only)']]);
    q.value = Settings.get('quality');
    q.addEventListener('change', () => { Settings.set('quality', q.value); this.syncCalm(); });
    const fps = opts(el('select', { id: 'set-fps' }), [['30', '30 fps: battery saver, coolest'], ['60', '60 fps: saves battery, runs cooler'], ['0', 'Unlimited: as fast as the screen refreshes']]);
    fps.value = Settings.get('fps') === 30 ? '30' : Settings.get('fps') > 0 ? '60' : '0';
    fps.addEventListener('change', () => { Settings.set('fps', +fps.value); this.syncCalm(); });
    const hints = el('input', { id: 'set-hints', type: 'checkbox' }); hints.checked = Settings.get('hints');
    hints.addEventListener('change', () => Settings.set('hints', hints.checked));
    const marks = el('input', { id: 'set-markers', type: 'checkbox' }); marks.checked = Settings.get('markers');
    marks.addEventListener('change', () => Settings.set('markers', marks.checked));
    const reMs = el('input', { id: 'set-repeat-ms', type: 'checkbox' }); reMs.checked = !!Settings.get('repeatMs'); // (off: each milestone once ever)
    reMs.addEventListener('change', () => Settings.set('repeatMs', reMs.checked));
    const tg = opts(el('select', { id: 'set-targets' }), [['practice', 'Practice: targets don’t fight back'], ['hostile', 'Hostile: AA, SAMs and enemy fighters'], ['off', 'Off: no targets']]);
    tg.value = Settings.get('targets');
    tg.addEventListener('change', () => Settings.set('targets', tg.value));
    // ground vehicles' aim: easing onto the lead point, Arcade or Realistic aim flying solo (a room's lobby decides there), the mouse's speed
    const assist = el('input', { id: 'set-aim-assist', type: 'checkbox' }); assist.checked = !!Settings.get('aimAssist');
    assist.addEventListener('change', () => Settings.set('aimAssist', assist.checked));
    const am = opts(el('select', { id: 'set-aim-mode' }), [['arcade', 'Arcade: guns lifted for the range you aim at'], ['realistic', 'Realistic: set the sight\'s range yourself']]);
    am.value = Settings.get('aimMode') === 'realistic' ? 'realistic' : 'arcade';
    am.addEventListener('change', () => Settings.set('aimMode', am.value));
    const sens = el('input', { id: 'set-aim-sens', type: 'range', min: '0.3', max: '3', step: '0.1', value: String(Settings.get('aimSens') || 1) });
    sens.addEventListener('input', () => Settings.set('aimSens', +sens.value));
    // planes: the autopilot mode a new flight starts in (hold by default; Aim, the mouse aim, only in 3D)
    const pa = opts(el('select', { id: 'set-plane-start', class: 'select' }), [['hold', 'Hold: the autopilot holds pitch and bank'], ['level', 'Level: holds the altitude'], ['heading', 'Heading: holds heading and altitude'], ['manual', 'Off: you fly it'], ['aim', `Aim: it flies to the circle (${isTouch ? 'the stick' : 'the mouse'})`]]);
    pa.value = ['level', 'heading', 'manual', 'aim'].includes(Settings.get('planeStart')) ? Settings.get('planeStart') : 'hold';
    pa.addEventListener('change', () => Settings.set('planeStart', pa.value));
    // (the big update) drones: the stick's layout, the mode a multirotor starts in, the view a drone starts in
    const sel = (id, key, list, def) => {
      const e = opts(el('select', { id }), list);
      e.value = list.some(([v]) => v === Settings.get(key)) ? Settings.get(key) : def;
      e.addEventListener('change', () => Settings.set(key, e.value));
      return e;
    };
    const dStick = sel('set-drone-stick', 'droneStick', [['turn', `Turn: sideways turns, ${Keys.k('rollL')}/${Keys.k('rollR')} slide`], ['tilt', `Tilt: sideways slides, ${Keys.k('rollL')}/${Keys.k('rollR')} turn`]], 'turn');
    const dStart = sel('set-drone-start', 'droneStart', [['level', 'Level: stops and holds its height'], ['acro', 'Acro: no self-levelling']], 'level');
    const dView = sel('set-drone-view', 'droneView', [['fpv', 'First person', 'FPV'], ['fpvLevel', 'First person, level horizon', 'FPV level'], ['chase', 'Chase']], 'fpv');
    // (the ships update) the sea state: the swell ships ride (ship.js waves); a room's host's decides there
    const seaS = sel('set-sea', 'sea', [['calm', 'Calm: a gentle swell'], ['moderate', 'Moderate: a metre of swell'], ['rough', 'Rough: big seas, small boats struggle']], 'moderate');
    seaS.addEventListener('change', () => { if (typeof Ship !== 'undefined') Ship.setSea(seaS.value); });
    // the controls (controls.js): touch controls or a desktop's key hints, the HUD's size, the floating stick, the keys and the layout
    const tu = opts(el('select', { id: 'set-touch-ui' }), [['auto', `Auto: ${isTouch ? 'on' : 'off'} here`, 'Auto'], ['on', 'On: stick and buttons'], ['off', 'Off: keys, with hints']]);
    tu.value = ['on', 'off'].includes(Settings.get('touchUI')) ? Settings.get('touchUI') : 'auto';
    tu.addEventListener('change', () => { Settings.set('touchUI', tu.value); Controls.applyMode(); Controls.relayout(); this.redraw(); });
    const pct = (id, key, min, max, def, after) => {
      const v0 = Math.round(clamp(+Settings.get(key) || def, min / 100, max / 100) * 100);
      const r = el('input', { id, type: 'range', min: String(min), max: String(max), step: '5', value: String(v0) });
      r.addEventListener('input', () => { Settings.set(key, +r.value / 100); if (after) after(); });
      return r;
    };
    const uiSize = pct('set-ui-size', 'uiSize', 50, 150, 1, () => Controls.relayout()); // (the whole HUD; over 100% as far as it fits: Controls.fit)
    const stSize = pct('set-stick-size', 'stickSize', 75, 150, 1, () => Controls.relayout());
    const stSens = pct('set-stick-sens', 'stickSens', 50, 200, 1);
    const inv = el('input', { id: 'set-aim-invert', type: 'checkbox' }); inv.checked = !!Settings.get('aimInvert');
    inv.addEventListener('change', () => Settings.set('aimInvert', inv.checked));
    const hap = el('input', { id: 'set-haptics', type: 'checkbox' }); hap.checked = Settings.get('haptics') !== false;
    hap.addEventListener('change', () => Settings.set('haptics', hap.checked));
    // the rail's tools (and on a phone the footer's icons, which press them): Keys, the touch layout, fullscreen
    const keys = el('button', { id: 'set-keys', class: 'chunk ghost small', type: 'button' }, icon('keys'), el('span', { text: 'Keys…' }));
    keys.addEventListener('click', () => Controls.keysScreen({ onClose: () => this.showSettings() }));
    const lay = el('button', { id: 'set-layout', class: 'chunk ghost small', type: 'button' }, icon('layout'), el('span', { text: 'Edit touch layout…' }));
    lay.addEventListener('click', () => { UI.closeModal(); Controls.edit({ done: () => this.showSettings() }); });
    const fs = el('button', { class: 'chunk ghost small', type: 'button' }, icon('full'), el('span', { text: 'Fullscreen' }));
    fs.addEventListener('click', () => this.toggleFullscreen());
    const pc = (v) => `${v}%`;
    sec('general', 'General', 'var(--yellow)', 'Sound, picture and the little helpers. Battery tip: 30 fps and Low keep a phone cool.', 'Saved on this device').append(
      rng('Volume', vol, (v) => `${Math.round(v * 100)}%`), seg('Graphics', q), seg('Frame rate', fps), seg('Targets near the islands', tg),
      tog('Flight hints', hints), tog('Prograde markers', marks), tog('Repeat milestones every flight', reMs));
    sec('controls', 'Controls', 'var(--sandbox-a)', 'Touch controls or a desktop’s key hints, the HUD’s size and the floating stick.').append(
      seg('Touch controls', tu), rng('UI size', uiSize, pc), rng('Stick size', stSize, pc), rng('Aim stick speed', stSens, pc),
      tog('Aim stick: invert up and down', inv), tog('Stick haptics', hap));
    sec('fly', 'Flying & aim', 'var(--air-a)', 'How a plane flight starts, and how ground vehicles aim.').append(
      row('Planes start in', pa), tog('Aim assist (ground)', assist), seg('Ground aim (solo)', am), rng(isTouch ? 'Aim speed (drag)' : 'Mouse aim speed', sens, (v) => `${v.toFixed(1)}×`)); // (a finger's drag too: fine aim in a phone's 6x sight)
    sec('drones', 'Drones', 'var(--ground-a)', 'The stick’s layout, and the mode and view a drone starts in.').append(
      seg('Drone stick', dStick), seg('Drones start in', dStart), seg('Drone view', dView));
    sec('ships', 'Ships', 'var(--sea-a)', 'The swell ships ride (a room’s host sets the room’s).').append(seg('Sea', seaS));
    const rail = [{ id: 'set-sec-general', label: 'General', icon: 'star', c: 'var(--yellow)' }, { id: 'set-sec-controls', label: 'Controls', icon: 'stick', c: 'var(--sandbox-a)' },
      { id: 'set-sec-fly', label: 'Flying & aim', icon: 'plane', c: 'var(--air-a)' }, { id: 'set-sec-drones', label: 'Drones', icon: 'drone', c: 'var(--ground-a)' }, { id: 'set-sec-ships', label: 'Ships', icon: 'wave', c: 'var(--sea-a)' }];
    if (Silly.unlocked) { sec('silly', 'Silly', 'var(--hot)').append(this.sillySettings()); rail.push({ id: 'set-sec-silly', label: 'Silly', icon: 'sparkle', c: 'var(--hot)' }); }
    rail.key = 'rss.setTab';
    const tool = (b, ic, aria) => ({ label: '', icon: ic, aria, cls: 'ptool icon-only', keepOpen: true, onClick: () => b.click() });
    UI.modal({ kicker: 'Settings', title: 'Options', body: pane, size: 'sheet', rail, tools: [keys, lay, fs], note: 'Changes apply at once.',
      actions: [tool(keys, 'keys', 'Keys'), tool(lay, 'layout', 'Edit touch layout'), tool(fs, 'full', 'Fullscreen'), { label: 'Done', primary: true }] });
    const title = $('#modal-card .modal-title');
    if (Silly.unlocked) { title.append(el('span', { class: 'tag hot silly-tag', text: 'Silly mode' })); return; }
    // the secret: tap the title seven times (it wobbles; from the third, a countdown)
    let taps = 0;
    title.addEventListener('click', () => {
      if (Silly.unlocked) return;
      title.classList.remove('wobble'); void title.offsetWidth; title.classList.add('wobble');
      if (++taps >= 7) {
        Silly.unlock(); Sound.unlock(); Sound.boom(0.6);
        UI.toast('You found the silly settings. No refunds.');
        UI._spyTo = 'set-sec-silly';
        this.showSettings();
      } else if (taps >= 3) UI.toast(`${7 - taps} more…`);
    });
  },

  sillySettings() {
    const box = el('div', { class: 'silly' },
      el('div', { class: 'silly-head vh', text: 'Silly settings' }),
      el('p', { class: 'muted small', text: 'Unofficial, unbalanced and mostly unsafe. Battles switch them off; sandbox rooms don’t, and we won’t tell.' }));
    const boxes = [];
    for (const [k, label, desc] of Silly.list) {
      const cb = el('input', { type: 'checkbox', 'data-silly': k });
      cb.checked = Silly.on(k);
      cb.addEventListener('change', () => Silly.set(k, cb.checked));
      boxes.push(cb);
      box.append(el('label', { class: 'silly-row' }, el('span', null, el('b', { text: label }), el('small', { text: desc })), cb));
      UI.toggle(cb, label);
    }
    const off = el('button', { class: 'chunk ghost small', type: 'button', text: 'All off' });
    off.addEventListener('click', () => { for (const cb of boxes) if (cb.checked) { cb.checked = false; cb.dispatchEvent(new Event('change', { bubbles: true })); } });
    box.append(off);
    return box;
  },
};

// the real Earth map, baked by tools/bake-earth.py (the single-file build swaps in data: URLs)
const EARTH_MAP_FILES = {
  height: 'assets/earth-height.png', color: 'assets/earth-color.jpg', night: 'assets/earth-night.jpg', lakes: 'assets/earth-lakes.png',
  urban: 'assets/earth-urban.png', regions: 'assets/earth-regions.png', places: 'assets/earth-places.json', lines: 'assets/earth-lines.bin',
};

addEventListener('DOMContentLoaded', () => App.init());

if ('serviceWorker' in navigator && location.protocol === 'https:' && !window.RSS_NO_SW) {
  addEventListener('load', () => { navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {}); });
  // a new version took over: reload into it, unless that would interrupt a flight
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return;
    if (App.scene === 'flight' || MP.active) UI.toast('A new version is ready. It loads next time you open the game.');
    else location.reload();
  });
}
