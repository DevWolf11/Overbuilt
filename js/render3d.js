'use strict';
// The flight view, drawn with three.js: sky, planets, terrain and scenery, the space centre, vessels
// (meshes from Parts3D), particles and the sound-barrier vapour cone, plus a turntable in the hangar.
// The planets orbit in the sim's XY plane; craft fly in full 3D. Everything is placed relative to the
// focus (floating origin) inside groups turned into the local surface frame: y up, x east, z north.

const Render3D = (() => {
  // the flight camera's field of view (50°; a ground vehicle's gunner sight narrows it: setFov) and the tangent of half of it,
  // which project(), metresPerPixelAt, glow sizes and pixel culling all read
  let FOV = 50, TANH = Math.tan((FOV * Math.PI) / 360);
  const PW = 2.2;     // terrain grid spacing exponent: dense under the craft, coarse at the horizon
  const TILE = 12;    // metres per repeat of the ground detail texture
  const UVP = 12;     // the terrain's UVs wrap every TILE·UVP m (the water's ripples and the far ground variation sample the same
                      // UVs at 1/4 and 3/4 of the detail's scale: whole repeats, so a patch swap east or west never shifts them)
  const HAZE_H = 1600; // m: Earth's haze thins by e every HAZE_H (the fog's height falloff, patchFog)
  const TILT = 0.26;  // the light leans a little towards the camera so faces seen head-on get some sun
  let THREE = null, renderer = null, canvas = null, loading = null, supported = null;
  let W = 1, H = 1, DPR = 1, shown = false, mode = 'flight', high = null, clock = 0, frameNo = 0, maxAniso = 1;
  let spaceScene, spaceWorld, localScene, localWorld, studio, camera, bcam;
  const api = { ready: false, failed: false, envMap: null };

  // ------------------------------------------------------------------ colour helpers (noise and terrain live in terrain.js)
  const { hashI, vnoise2, vnoise3, fbm3, cfgOf, grid, setCol, setRow, contAt, height, h3dAt, trackHalf, trackBlend, apronW } = Terrain;
  const LIN = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const c = i / 255; LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  const lin = (c) => LIN[c < 0 ? 0 : c > 255 ? 255 : Math.round(c)];
  const C = (hex) => hexToRgb(hex);
  function mixC(a, b, t, out) {
    out[0] = a[0] + (b[0] - a[0]) * t; out[1] = a[1] + (b[1] - a[1]) * t; out[2] = a[2] + (b[2] - a[2]) * t;
    return out;
  }
  const setCol3 = (col, c, k = 1) => col.setRGB(lin(c[0]) * k, lin(c[1]) * k, lin(c[2]) * k);
  const lum = (c) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;


  // Colours (sRGB 0..255) for ground and planet maps. tex: painting a whole-planet texture.
  const P = {
    sand: C('#d2bf8e'), wet: C('#b9a676'), seabed: C('#3d5b5a'), grassA: C('#77a152'), grassB: C('#4a6b3c'), forest: C('#3e5f35'),
    arid: C('#b39c66'), hill: C('#6b7148'), rockE: C('#77705f'), basalt: C('#4a4844'), snow: C('#eef3f6'), concrete: C('#9fa3a7'),
    oceanD: C('#123a6a'), oceanS: C('#2873ab'), ice: C('#e9f1f6'), marsDust: C('#d58e5f'), venA: C('#e8cd8c'), venB: C('#c9a35f'),
    venC: C('#f4e2b4'), jupA: C('#e6d1ae'), jupB: C('#c08d5c'), jupC: C('#9c6b45'), jupD: C('#d9b88a'), spot: C('#c2603f'),
    eurA: C('#e5eff4'), eurB: C('#c8d6de'), linea: C('#9b6a4c'),
  };
  // The water's depth (waterHook): sig, how much of the light from below the water takes per metre of it, evenly (the
  // rest is the water's own colour); tint, how much more it takes of red, green and blue per metre (underTint, on the
  // ground's colour under it); veil, the most things sinking away are drawn through (render only: S.sinks)
  const WATER = { sig: 0.09, tint: [0.16, 0.035, 0.012], river: 1.5, sinks: 4 };
  const T1 = [0, 0, 0], T2 = [0, 0, 0], BIO = [0, 0, 0], BIOL = [0, 0, 0];
  // the sea's own colour (the light it scatters back) d m deep: turquoise over the sand of the shallows (the floor's light
  // in it), blue-green, then deep blue offshore and on the far cells (far: patchJob's), as the water was before its depth
  const seaBody = (d, far, out) => mixC(mixC(SEA_SHAL, SEA_BODY, smoothstep(1, 24, d), out), SEA_DEEP, Math.max(smoothstep(12, 50, d), far), out);
  const SEA_SHAL = C('#1f7584'), SEA_BODY = C('#145a74'), SEA_DEEP = C('#0f3d6e'), LAKE_B = [16, 52, 64], FOAM = [238, 246, 250], ASPHALT = [74, 77, 82], URBAN = [132, 126, 116], HEDGE = [70, 96, 52], LAKE_S = [52, 128, 150], LAKE_D = [22, 70, 104];
  const AIRGRASS = [96, 132, 66], FQP = { w: 0, h: 0, f: null }; // an airfield's mown grass
  const FIELDS = [[196, 176, 104], [118, 158, 72], [140, 112, 76], [160, 186, 104], [96, 132, 64], [184, 160, 92]];
  const FIELD_AVG = [0, 1, 2].map((q) => FIELDS.reduce((s, f) => s + f[q], 0) / FIELDS.length);
  let SHORE = 1e9; // estimated distance to the waterline (m): height over the local slope
  let FAR = 0; // 0..1: how coarse the terrain cell being painted is (thin bands like beaches fade out)
  // the real Earth's colour (Blue Marble) under a point, lifted a little: the photo is dark. Where the
  // photo shows water but the ground is land (the space centre's island, coasts the two maps disagree
  // on), BIOW says how much to trust it: 0 for open water.
  let BIOW = 1;
  let CLIFF = 0; // the Faroes and Shetland: sea cliffs, not beaches (set per vertex, like BIOL)
  function bioAt(a, z) {
    Terrain.earthColor(a, z, BIO);
    for (let k = 0; k < 3; k++) BIOL[k] = Math.min(255, 255 * Math.pow(BIO[k] / 255, 0.8) * 1.08);
    BIOW = 1 - smoothstep(4, 22, BIO[2] - Math.max(BIO[0], BIO[1]));
    return BIOL;
  }
  // how green the ground is (0 desert, ice, rock .. 1 forest), for trees
  const vegOf = (c) => lerp(0.8, (1 - smoothstep(0.22, 0.45, lum(c))) * (c[1] >= c[0] * 0.92 ? 1 : 0.35), BIOW);
  // The sea floor (h < 0), seen through clear water now (the water's depth: waterHook): wet sand at the waterline, clean
  // sand down to a few metres, then darker weedy ground in patches and rock outcrops by 30 m; rock, not sand, under the
  // cliffs. (The water itself takes the colour away with depth: the tint in groundPaint, then the water's own shader.)
  const SEA_ROCK = C('#5a5a52');
  function seabed(h, n, cliff, out) {
    mixC(P.wet, P.sand, smoothstep(-0.3, -2.5, h), out);
    mixC(out, P.seabed, smoothstep(-4, -26, h) * (0.55 + 0.45 * n), out);
    mixC(out, SEA_ROCK, smoothstep(-5, -24, h) * smoothstep(0.5, 0.75, n) * 0.6, out);
    return cliff > 0 ? mixC(out, mixC(P.seabed, P.basalt, 0.5, T1), cliff * 0.9, out) : out;
  }
  function paint(c, h, n, cont, dark, slope, lat, tex, out) {
    const p = c.pal, al = Math.abs(lat);
    switch (c.kind) {
      case 'earth': {
        if (c.mapped) { // the real Earth: BIOL holds the map's colour here
          if (tex) { // a texel is ~2 km: blend land and sea by how much of it is land, so coasts stay smooth
            const t = smoothstep(-700, -30, h);
            mixC(P.oceanD, P.oceanS, 0.55 * t * t, out);
            mixC(out, BIOL, 0.25, out);
            if (BIOW < 1) mixC(mixC(P.grassB, P.arid, 0.25, T2), BIOL, BIOW, BIOL); // land the photo shows as sea
            return mixC(out, BIOL, smoothstep(-5, 5, h), out);
          }
          if (h < 0) seabed(h, n, CLIFF, out); // (rock, not sand, under the cliffs)
          else {
            mixC(P.grassA, P.grassB, clamp(n * 1.2 - 0.1, 0, 1), out);
            mixC(out, BIOL, 0.72 * BIOW, out);
            mixC(out, P.sand, (1 - smoothstep(18, 45, SHORE)) * (1 - FAR) * (1 - CLIFF), out); // a beach some tens of metres wide, however gentle the coast
            if (SHORE < 6) mixC(out, mixC(P.wet, P.sand, SHORE / 6, T1), (1 - FAR) * (1 - CLIFF * 0.7), out);
            const k = 0.9 + 0.2 * n; out[0] *= k; out[1] *= k; out[2] *= k; // meadows and woods, lighter and darker
            mixC(out, P.rockE, smoothstep(650, 1000, h) * 0.6, out);
            // snow where the photo is bright and colourless (ice, snowfields), not merely bright (desert sand)
            const mx = Math.max(BIOL[0], BIOL[1], BIOL[2]), sat = mx > 0 ? (mx - Math.min(BIOL[0], BIOL[1], BIOL[2])) / mx : 0;
            mixC(out, P.snow, Math.max(smoothstep(0.62, 0.8, lum(BIOL)) * (1 - smoothstep(0.08, 0.2, sat)) * BIOW, smoothstep(1050, 1300, h)), out);
          }
          if (!tex && h >= 0) mixC(out, CLIFF > 0 ? mixC(P.rockE, P.basalt, CLIFF, T1) : P.rockE, Math.max(smoothstep(0.28, 0.55, slope), CLIFF * smoothstep(0.1, 0.3, slope) * smoothstep(1, 5, h)), out);
          else if (!tex) mixC(out, P.basalt, smoothstep(0.3, 0.6, slope) * 0.7, out); // (steep sea floor: rock)
          return out;
        }
        if (h < 0) {
          if (tex) mixC(P.oceanD, P.oceanS, smoothstep(-160, -8, h), out);
          else seabed(h, n, 0, out);
        } else if (h < 4) mixC(P.wet, P.sand, h / 4, out);
        else {
          mixC(P.grassA, P.grassB, clamp(n * 1.2 - 0.1, 0, 1), out);
          mixC(out, P.forest, smoothstep(0.1, 0.5, cont / 300) * 0.6, out);
          if (tex || h > 60) mixC(out, P.arid, smoothstep(0.55, 0.8, n + (cont - 60) / 600) * (1 - smoothstep(0.3, 0.8, al)) * 0.8, out);
          mixC(out, P.sand, 1 - smoothstep(4, 14, h), out);
          mixC(out, P.hill, smoothstep(140, 260, h), out);
          mixC(out, P.rockE, smoothstep(260, 380, h), out);
          mixC(out, P.snow, smoothstep(470, 560, h), out);
        }
        if (!tex && h >= 0) mixC(out, P.rockE, smoothstep(0.28, 0.55, slope), out);
        if (tex) mixC(out, P.ice, smoothstep(1.12, 1.2, al + n * 0.08), out);
        return out;
      }
      case 'mars': {
        mixC(p.surface, p.map, n, out);
        mixC(out, p.deep, smoothstep(0.05, 0.35, -cont / c.cont) * 0.55, out);
        mixC(out, P.marsDust, smoothstep(0.1, 0.4, cont / c.cont) * 0.5, out);
        break;
      }
      case 'venus': {
        if (tex) {
          mixC(P.venA, P.venB, n, out);
          return mixC(out, P.venC, smoothstep(0.15, 0.5, cont / c.cont), out);
        }
        mixC(p.surface, p.ground, n, out);
        mixC(out, p.deep, smoothstep(0.1, 0.4, -cont / c.cont) * 0.5, out);
        break;
      }
      case 'jupiter': {
        const w = Math.sin(lat * 11 + n * 1.6 + cont / 40) + 0.5 * Math.sin(lat * 23 + n * 2.5);
        mixC(P.jupA, P.jupB, smoothstep(-0.6, 0.6, w), out);
        mixC(out, P.jupC, smoothstep(0.9, 1.4, w) * 0.7, out);
        mixC(out, P.jupD, smoothstep(0.7, 1, Math.abs(lat)) * 0.6, out);
        return out;
      }
      case 'europa': {
        mixC(P.eurA, P.eurB, n, out);
        const line = Math.abs(cont / c.cont - 0.12 * (n - 0.5));
        mixC(out, P.linea, (1 - smoothstep(0.012, 0.035, line)) * 0.75, out);
        break;
      }
      default: {
        mixC(p.surface, p.ground, clamp(0.25 + 0.6 * n, 0, 1), out);
        mixC(out, p.deep, smoothstep(0.0, 0.3, -cont / c.cont) * 0.55, out); // dark maria
      }
    }
    if (dark > 0) mixC(out, dark > 0 ? p.deep : out, Math.min(dark, 1) * 0.55, out);
    else if (dark < 0) mixC(out, p.surface, Math.min(-dark, 1) * 0.5, out);
    if (!tex) mixC(out, p.rock, smoothstep(0.3, 0.7, slope) * 0.7, out);
    if (tex && c.b.caps) mixC(out, P.ice, smoothstep(1.2, 1.27, al + n * 0.06), out);
    return out;
  }

  // ------------------------------------------------------------------ geometry and texture helpers
  function sphereGeo(nw, nh) {
    const pos = [], nor = [], uv = [], idx = [];
    for (let j = 0; j <= nh; j++) {
      const lat = -Math.PI / 2 + (j / nh) * Math.PI, cl = Math.cos(lat), sl = Math.sin(lat);
      for (let i = 0; i <= nw; i++) {
        const lon = (i / nw) * TAU, x = cl * Math.cos(lon), y = cl * Math.sin(lon);
        pos.push(x, y, sl); nor.push(x, y, sl); uv.push(i / nw, j / nh);
      }
    }
    for (let j = 0; j < nh; j++) for (let i = 0; i < nw; i++) {
      const a = j * (nw + 1) + i, b = a + 1, c = a + nw + 1, d = c + 1;
      if (j > 0) idx.push(a, b, d);
      if (j < nh - 1) idx.push(a, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  }
  // Merges simple geometries into one with vertex colours (static scenery, built once).
  class Batch {
    constructor() { this.p = []; this.n = []; this.c = []; this.uv = []; }
    add(geo, m, col) {
      const g = geo.index ? geo.toNonIndexed() : geo, pa = g.attributes.position, na = g.attributes.normal, ua = g.attributes.uv;
      const nm = new THREE.Matrix3().getNormalMatrix(m), v = new THREE.Vector3();
      for (let i = 0; i < pa.count; i++) {
        v.fromBufferAttribute(pa, i).applyMatrix4(m); this.p.push(v.x, v.y, v.z);
        v.fromBufferAttribute(na, i).applyMatrix3(nm).normalize(); this.n.push(v.x, v.y, v.z);
        this.c.push(col.r, col.g, col.b);
        this.uv.push(ua ? ua.getX(i) : 0, ua ? ua.getY(i) : 0);
      }
      if (g !== geo) g.dispose();
      geo.dispose();
      return this;
    }
    box(x, y, z, w, h, d, col, rz = 0, ry = 0) {
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, rz)), new THREE.Vector3(1, 1, 1));
      return this.add(new THREE.BoxGeometry(w, h, d), m, col);
    }
    // a beam between two points
    beam(a, b, t, col) {
      const d = new THREE.Vector3().subVectors(b, a), len = d.length();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
      const m = new THREE.Matrix4().compose(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
      return this.add(new THREE.BoxGeometry(t, len, t), m, col);
    }
    geo(geo, x, y, z, col, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
      return this.add(geo, m, col);
    }
    build() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
      return g;
    }
  }
  // Baked darkening: the light left at each vertex, f(x, y, z, ny, trunk) in 0..1, multiplied into its colour (a colour
  // attribute of white made if it has none; instance colours multiply on top), once per geometry (userData.ao). trunk: the
  // vertex has trunkCol's colour (a tree's trunk, told from its crown by colour, not height: crowns reach below trunk
  // tops). Scenery and props sit on the ground: darker at the foot, under crowns, under eaves. Positions untouched
  // (colliders and the arena's ground are Props' and the physics': nothing they meet changes)
  function aoBake(g, f, trunkCol) {
    if (g.userData.ao) return g;
    g.userData.ao = true;
    const p = g.attributes.position, n = g.attributes.normal;
    let c = g.attributes.color;
    if (!c) { c = new THREE.Float32BufferAttribute(new Float32Array(p.count * 3).fill(1), 3); g.setAttribute('color', c); }
    for (let i = 0; i < p.count; i++) {
      const t = !!trunkCol && Math.abs(c.getX(i) - trunkCol.r) < 1e-3 && Math.abs(c.getZ(i) - trunkCol.b) < 1e-3;
      const k = f(p.getX(i), p.getY(i), p.getZ(i), n ? n.getY(i) : 0, t);
      c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k);
    }
    return g;
  }
  // the rules, by piece (y in each piece's own unit space; ny the normal's up; t a trunk's vertex)
  const AO = {
    box: (x, y, z, ny) => (ny > 0.9 ? 1 : 0.74 + 0.26 * smoothstep(-0.5, 0.15, y)), // (y −0.5..0.5; its top lit)
    roof: (x, y) => 0.82 + 0.18 * y, // (a roof or a spire: y 0..1)
    cyl: (x, y) => 0.78 + 0.22 * smoothstep(-0.5, 0.2, y),
    con: (x, y, z, ny, t) => (t ? 0.7 + 0.3 * smoothstep(0, 2.6, y) : (0.62 + 0.38 * smoothstep(2, 9.5, y)) * (ny < 0 ? 0.8 : 1)), // (a conifer)
    brd: (x, y, z, ny, t) => (t ? 0.7 + 0.3 * smoothstep(0, 4.5, y) : (0.6 + 0.4 * (0.5 + 0.5 * ny)) * (0.8 + 0.2 * smoothstep(4, 9, y))), // (a broadleaf tree)
    bush: (x, y) => 0.65 + 0.35 * smoothstep(0.1, 1.0, y),
    rock: (x, y) => 0.62 + 0.38 * smoothstep(0, 0.7, y), // (a prop's: y 0..0.9)
    hedge: (x, y) => 0.7 + 0.3 * smoothstep(-0.5, 0.4, y),
    wall: (x, y) => 0.78 + 0.22 * smoothstep(0, 0.25, y), // (the scenery's villages: walls y 0..1, roofs, rocks centred ±0.7)
    pyr: (x, y) => 0.85 + 0.15 * y,
    stone: (x, y) => 0.62 + 0.38 * smoothstep(-0.7, 0.4, y),
  };
  const col = (hex) => new THREE.Color(hex);
  function canvasTex(w, h, draw, srgb = true, repeat = false) {
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const g = cv.getContext('2d');
    draw(g, w, h);
    const t = new THREE.CanvasTexture(cv);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = maxAniso;
    return t;
  }
  // Tileable height noise -> greyscale detail map and its normal map (ground, water ripples).
  function noiseMaps(size, cells, oct, lo, hi, bump, seed) {
    const H2 = new Float32Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      let v = 0, a = 0.5, f = cells;
      for (let o = 0; o < oct; o++) { v += a * vnoise2((x / size) * f, (y / size) * f, f, seed + o, f); f *= 2; a *= 0.5; }
      H2[y * size + x] = v;
    }
    const at = (x, y) => H2[(((y % size) + size) % size) * size + (((x % size) + size) % size)];
    const map = canvasTex(size, size, (g) => {
      const im = g.createImageData(size, size);
      for (let i = 0; i < size * size; i++) { const v = Math.round(lerp(lo, hi, clamp(H2[i] * 1.3 - 0.15, 0, 1))); im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; }
      g.putImageData(im, 0, 0);
    }, true, true);
    const nrm = canvasTex(size, size, (g) => {
      const im = g.createImageData(size, size);
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const dx = (at(x + 1, y) - at(x - 1, y)) * bump, dy = (at(x, y - 1) - at(x, y + 1)) * bump, l = Math.hypot(dx, dy, 1), i = (y * size + x) * 4;
        im.data[i] = (-dx / l * 0.5 + 0.5) * 255; im.data[i + 1] = (-dy / l * 0.5 + 0.5) * 255; im.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; im.data[i + 3] = 255;
      }
      g.putImageData(im, 0, 0);
    }, false, true);
    return { map, nrm };
  }

  // ------------------------------------------------------------------ three.js chunk patches
  // patchChunks(THREE): edits to three's own shader chunks, made once, first thing in init (before any material
  // compiles): the flight Sun's shadow filter (patchShadow) and the haze before tone mapping (patchFog). Each checks the
  // r159 text it edits and, on any mismatch, leaves its chunk alone, warns once and keeps its flag false
  // (Render3D.info().patched), so a three.js upgrade fails loudly, never silently. Idempotent. test/fx.test.js runs it on
  // Node's copy of three (Render3D._patchChunks).
  const PATCHED = { fog: false, shadow: false };
  // The shadow filter. Flight draws with three's PCF shadow type (renderFlight switches renderer.shadowMap.type round
  // the local scene's render; the hangar keeps PCF_SOFT, three's own 16 taps, byte for byte), and patchShadow replaces
  // the PCF branch of getShadow (17 taps, used by nothing else here) with 4 bilinear taps that fade out over the box's
  // outer 12%, so a shadow never stops in a hard line. A compile-time switch, not a branch on a uniform: a uniform branch
  // still carries both filters in every lit shader, and a GPU that runs both sides under a mask (SwiftShader does)
  // paid 20 taps for 16 and ~2% on every quiet scene. (Unpatched, flight keeps PCF_SOFT: nothing changes.)
  const SH_P = '\t\tif ( frustumTest ) {\n\t\t#if defined( SHADOWMAP_TYPE_PCF )\n', SH_A = '#elif defined( SHADOWMAP_TYPE_PCF_SOFT )', SH_ON = '/* ob: 4 taps */';
  const SH_SIG = 'float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowBias, float shadowRadius, vec4 shadowCoord ) {';
  const SH_4 = `\t\t\t${SH_ON}
			vec2 ts = vec2( 1.0 ) / shadowMapSize, st = shadowCoord.xy * shadowMapSize - 0.5, fq = fract( st ), q = ( floor( st ) + 0.5 ) * ts;
			shadow = mix( mix( texture2DCompare( shadowMap, q, shadowCoord.z ), texture2DCompare( shadowMap, q + vec2( ts.x, 0.0 ), shadowCoord.z ), fq.x ),
				mix( texture2DCompare( shadowMap, q + vec2( 0.0, ts.y ), shadowCoord.z ), texture2DCompare( shadowMap, q + ts, shadowCoord.z ), fq.x ), fq.y );
			shadow = mix( shadow, 1.0, smoothstep( 0.88, 1.0, max( abs( shadowCoord.x * 2.0 - 1.0 ), abs( shadowCoord.y * 2.0 - 1.0 ) ) ) );
		`;
  const chunkOnce = (s, a) => s.indexOf(a) >= 0 && s.indexOf(a) === s.lastIndexOf(a);
  function patchShadow(C) {
    const s = C && C.shadowmap_pars_fragment;
    if (typeof s !== 'string') return warnPatch('shadow', 'no shadowmap_pars_fragment');
    if (s.includes(SH_ON)) return (PATCHED.shadow = true); // (patched already: a second call changes nothing)
    // r159's text: in getShadow( …, vec4 shadowCoord ), inside its frustum test, the PCF branch (17 taps, ending in
    // 1 / 17) right before the soft one, each anchor once
    const p = s.indexOf(SH_P), a = s.indexOf(SH_A), body = p >= 0 && a > p ? s.slice(p + SH_P.length, a) : '';
    if (!chunkOnce(s, SH_P) || !chunkOnce(s, SH_A) || !chunkOnce(s, SH_SIG) || s.indexOf(SH_SIG) > p || (body.match(/texture2DCompare/g) || []).length !== 17 || !body.includes('* ( 1.0 / 17.0 );'))
      return warnPatch('shadow', 'anchors not found');
    C.shadowmap_pars_fragment = s.slice(0, p + SH_P.length) + SH_4 + s.slice(a);
    return (PATCHED.shadow = true);
  }
  function warnPatch(name, why) {
    PATCHED[name] = false;
    console.warn(`Render3D: three.js's ${name} chunks aren't r159's (${why}): left as they are`);
    return false;
  }
  // The haze (spec-graphics §6.1). r159 mixes FogExp2 in after tone mapping and the sRGB encode, with a colour that is
  // encoded but not tone-mapped, so fully fogged ground could never match the (tone-mapped) sky. patchFog moves the EXP2
  // fog to the start of tonemapping_fragment, in linear colour, where every fogged built-in includes it right before its
  // colour-space encode, and makes it a height fog: fogDensity is the extinction (1/m) at the camera, thinning by e every
  // HAZE_H up (fogH.x) along the ray, the planet's curvature lowering far points (fogH.y), shaped 1 − exp(−τ^1.5) so
  // fight ranges stay clear and far views haze hard (obFog). Its colour is the sky's own at the horizon in the fragment's
  // azimuth (obFogCol: fogLin with the sunset side and the Sun's aureole), so ground fogged out melts into the sky behind
  // it. The linear THREE.Fog (the hangar) keeps three's formula and place. Shared uniforms (FOGX: one write a frame reaches
  // every material, clones keep typed arrays by reference) go into UniformsLib.fog and every ShaderLib entry with fog. A
  // ShaderMaterial with fog: true must include fog_pars_fragment; defining OB_NOFOG it fogs itself with obFog/obFogCol
  // (PART, DECAL).
  const FOGX = { sun: new Float32Array(4), sunH: new Float32Array(3), sunset: new Float32Array(3), glow: new Float32Array(3), lin: new Float32Array(3), h: new Float32Array(2) };
  const OB_FOGT_FN = `
float obFogT( float dens, float d, float h ) {
	h += ( d * d - h * h ) * fogH.y;
	float x = clamp( - h * fogH.x, -30.0, 30.0 );
#ifdef GL_FRAGMENT_PRECISION_HIGH
	return abs( x ) < 1e-3 ? dens * ( 1.0 + 0.5 * x ) : dens * ( exp( x ) - 1.0 ) / x;
#else
	return abs( x ) < 1e-3 ? dens * ( 1.0 + 0.5 * x ) : ( exp( log( max( dens, 1e-30 ) ) + x ) - dens ) / x;
#endif
}`;
  const OB_FOG_FN = `${OB_FOGT_FN}
float obFogF( float t, float d ) {
	float v = max( t * d, 0.0 );
	return 1.0 - exp( - v * sqrt( v ) );
}
float obFog( float dens, float d, float h ) { return obFogF( obFogT( dens, d, h ), d ); }`;
  // (obFogT: the mean density along the ray, dens the extinction at the camera, d the distance, h the height over the
  // camera. The curvature term: far points sit lower in the view's flat frame than over the planet, 0.8 of the drop.
  // highp holds e^30; a GPU without highp fragments takes the log-space form, which never leaves the density's own range.
  // obFogF: the haze for that mean density over d, 1 − exp(−τ^1.5), τ^1.5 as v·√v.)
  // The built-in materials work out the mean density and the haze's colour a vertex (both change slowly and smoothly over
  // a triangle; near the ground the mean density is the camera's own, so even a long runway quad gets it right, and where
  // the colour would go wrong across a big triangle round the camera the haze is nil), and only the distance, the shaping
  // and the mix a pixel: about the work three's own fog did. Particles, decals and clouds take obFog and obFogCol whole
  const OB_FOGC_FN = `
vec3 obFogCol( vec3 dir, vec3 base ) {
	float az = clamp( dot( dir, fogSunH ) * 0.5 + 0.5, 0.0, 1.0 );
	float s = max( dot( dir, fogSunV.xyz ), 0.0 ), s2 = s * s, s4 = s2 * s2;
	return mix( base, fogSunset, fogSunV.w * az * az * sqrt( az ) ) + fogGlow * ( s4 * s4 );
}`;
  // (the sky's colour at el = 0 in dir's azimuth, SKY_FS: base its band, the sunset side az^2.5, the aureole s^8, in
  // products and a root, no pow; dir, fogSunV in view space. fogSunH: the Sun's direction along the ground there (the
  // scene's up taken out, normalised, renderFlight), so dir·fogSunH is the azimuth's cosine times the elevation's: the
  // sky's own az at the horizon, where the haze meets it, and a little nearer 0.5 above and below it, at one dot)
  // The haze a pixel, from the vertex's mean density (vFogT, ×4096: 2^12, so exact) and the pixel's distance. highp: the
  // haze as ever. A GPU without highp fragments (WebGL1; phones run mediump as half floats: 6.1e-5 the smallest normal,
  // 65504 the largest) would see the mean density (≤ 6e-5) underflow and the distance (past 256 m: its square) overflow,
  // a white or NaN screen: there both are taken in units of 4096 m (the density per 4096 m: 0.004-0.25), the distance
  // capped at 28 (a varying past 65 km on an axis is Infinity in a half float: the haze out there is near whole anyway),
  // so nothing leaves the half float's range and nothing is NaN.
  const OB_HAZE_FN = `
float obHaze() {
#ifdef GL_FRAGMENT_PRECISION_HIGH
	return obFogF( vFogT * ( 1.0 / 4096.0 ), length( vFogPos ) );
#else
	float v = max( vFogT * min( length( vFogPos * ( 1.0 / 4096.0 ) ), 28.0 ), 0.0 );
	return 1.0 - exp( - v * sqrt( v ) );
#endif
}`;
  // r159's text of the five chunks (each must match exactly, or nothing is patched)
  const FOG_R159 = {
    fog_pars_vertex: '#ifdef USE_FOG\n\tvarying float vFogDepth;\n#endif',
    fog_vertex: '#ifdef USE_FOG\n\tvFogDepth = - mvPosition.z;\n#endif',
    fog_pars_fragment: '#ifdef USE_FOG\n\tuniform vec3 fogColor;\n\tvarying float vFogDepth;\n\t#ifdef FOG_EXP2\n\t\tuniform float fogDensity;\n\t#else\n\t\tuniform float fogNear;\n\t\tuniform float fogFar;\n\t#endif\n#endif',
    fog_fragment: '#ifdef USE_FOG\n\t#ifdef FOG_EXP2\n\t\tfloat fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );\n\t#else\n\t\tfloat fogFactor = smoothstep( fogNear, fogFar, vFogDepth );\n\t#endif\n\tgl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );\n#endif',
    tonemapping_fragment: '#if defined( TONE_MAPPING )\n\tgl_FragColor.rgb = toneMapping( gl_FragColor.rgb );\n#endif',
  };
  const FOG_OB = {
    fog_pars_vertex: '#ifdef USE_FOG\n\tvarying float vFogDepth;\n\t#ifdef FOG_EXP2\n\t\tvarying vec3 vFogPos, vFogC;\n\t\tvarying float vFogT;\n'
      + '\t\tuniform float fogDensity; uniform vec4 fogSunV; uniform vec3 fogSunH, fogSunset, fogGlow, fogLin; uniform vec2 fogH;' + OB_FOGT_FN + OB_FOGC_FN + '\n\t#endif\n#endif',
    fog_vertex: '#ifdef USE_FOG\n\tvFogDepth = - mvPosition.z;\n\t#ifdef FOG_EXP2\n\t\tvFogPos = mvPosition.xyz;\n'
      + '\t\tfloat obD = length( mvPosition.xyz );\n'
      + '\t\tvFogT = obFogT( fogDensity, obD, dot( mvPosition.xyz, viewMatrix[ 1 ].xyz ) ) * 4096.0;\n'
      + '\t\tvFogC = obFogCol( mvPosition.xyz / max( obD, 1e-6 ), fogLin );\n\t#endif\n#endif',
    fog_pars_fragment: '#ifdef USE_FOG\n\tuniform vec3 fogColor;\n\tvarying float vFogDepth;\n\t#ifdef FOG_EXP2\n\t\t#define OB_FOG\n\t\tuniform float fogDensity;\n\t\tvarying vec3 vFogPos, vFogC;\n\t\tvarying float vFogT;\n'
      + '\t\tuniform vec4 fogSunV; uniform vec3 fogSunH, fogSunset, fogGlow, fogLin; uniform vec2 fogH;' + OB_FOG_FN + OB_FOGC_FN + OB_HAZE_FN
      + '\n\t#else\n\t\tuniform float fogNear;\n\t\tuniform float fogFar;\n\t#endif\n#endif',
    fog_fragment: '#if defined( USE_FOG ) && ! defined( FOG_EXP2 )\n\tfloat fogFactor = smoothstep( fogNear, fogFar, vFogDepth );\n\tgl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );\n#endif',
    tonemapping_fragment: '#if defined( USE_FOG ) && defined( FOG_EXP2 ) && ! defined( OB_NOFOG )\n'
      + '\tgl_FragColor.rgb = mix( gl_FragColor.rgb, vFogC, obHaze() );\n#endif\n'
      + FOG_R159.tonemapping_fragment,
  };
  const FOG_U = { fogSunV: 'sun', fogSunH: 'sunH', fogSunset: 'sunset', fogGlow: 'glow', fogLin: 'lin', fogH: 'h' };
  function patchFog(T) {
    const C = T && T.ShaderChunk, L = T && T.UniformsLib, SL = T && T.ShaderLib;
    if (!C || !L || !L.fog || !SL) return warnPatch('fog', 'no ShaderChunk, UniformsLib.fog or ShaderLib');
    const names = Object.keys(FOG_R159);
    if (typeof C.fog_pars_fragment === 'string' && C.fog_pars_fragment.includes('OB_FOG')) { // (patched already, by this Render3D or another: a second call changes nothing)
      if (!names.every((k) => C[k] === FOG_OB[k]) || !L.fog.fogSunV) return warnPatch('fog', 'patched by something else');
      for (const [u, k] of Object.entries(FOG_U)) FOGX[k] = L.fog[u].value; // (the arrays every material already shares)
      return (PATCHED.fog = true);
    }
    const bad = names.filter((k) => C[k] !== FOG_R159[k]);
    if (bad.length) return warnPatch('fog', bad.join(', ') + ' not as expected');
    for (const k of names) C[k] = FOG_OB[k];
    const add = (U) => { for (const [u, k] of Object.entries(FOG_U)) U[u] = { value: FOGX[k] }; };
    add(L.fog);
    for (const k of Object.keys(SL)) if (SL[k] && SL[k].uniforms && SL[k].uniforms.fogColor) add(SL[k].uniforms);
    return (PATCHED.fog = true);
  }
  function patchChunks(T) { patchShadow(T.ShaderChunk); patchFog(T); return PATCHED; }

  // ------------------------------------------------------------------ shaders
  const LOGV = '#include <common>\n#include <logdepthbuf_pars_vertex>\n';
  const LOGF = '#include <common>\n#include <logdepthbuf_pars_fragment>\n';
  const OUT = '#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';
  const smat = (o) => new THREE.ShaderMaterial(Object.assign({ extensions: { fragDepth: true } }, o));
  const SKY_VS = `varying vec3 vDir;
void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
  // uNadir, uKeep: only directions whose cosine from straight down lies in uKeep are drawn (groundCut: the rest is
  // under the ground, or plain sky, where the haze would add nothing). At el = 0 it is the fog's colour (obFogCol, the
  // haze patch: the band, the sunset side and the aureole s^8, not the Sun's own glare), so fogged ground meets it seamlessly
  const SKY_FS = `#include <common>
uniform vec3 uZen, uHor, uSunset, uGlow, uUp, uSun, uNadir, uCiC, uCiE, uCiN;
uniform float uDip, uSunsetK, uGlare, uAlpha, uCiA;
uniform vec2 uKeep, uCiP;
uniform vec4 uCiO;
uniform sampler2D uCi;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float cn = dot(d, uNadir);
  if (cn < uKeep.x || cn > uKeep.y) discard;
  float e = dot(d, uUp), el = asin(clamp(e, -1.0, 1.0)) + uDip;
  vec3 c = mix(uHor, uZen, pow(clamp(el / 1.25, 0.0, 1.0), 0.62));
  c += (uHor * 0.08 + 0.01) * uGlare * exp(-max(el, 0.0) * 22.0); // (the bright haze line just over the horizon)
  vec3 hd = d - uUp * e, hs = uSun - uUp * dot(uSun, uUp);
  float az = clamp(dot(hd, hs) / max(length(hd) * length(hs), 1e-4), -1.0, 1.0) * 0.5 + 0.5; // (clamped: opposite the Sun's azimuth the cosine is -1, and a GPU's rounding below it made pow(az, 2.5) a NaN, a black line up the sky)
  c = mix(c, uSunset, uSunsetK * pow(az, 2.5) * (1.0 - smoothstep(-0.05, 0.55, el)));
  c *= mix(1.0, 0.55, smoothstep(0.0, -0.2, el));
  float s = max(dot(d, uSun), 0.0), s2 = s * s, s4 = s2 * s2, s8 = s4 * s4;
  c += uGlow * uGlare * (0.9 * pow(s, 1800.0) + 0.22 * pow(s, 90.0) + 0.1 * s8) + uSunset * uSunsetK * 0.35 * s8; // (+ a warm aureole round a low Sun)
  if (uCiA > 0.0 && e > 0.0) { // (the clouds update) cirrus: a thin layer uCiP.x m overhead, its streaks times its patches, thinning to the horizon
    vec2 q = vec2(dot(d, uCiE), dot(d, uCiN)) * (uCiP.x / max(e, 0.03)) * uCiP.y;
    float ci = texture2D(uCi, q + uCiO.xy).r * texture2D(uCi, mat2(0.8, 0.6, -0.6, 0.8) * q * 0.55 + uCiO.zw).g;
    c = mix(c, uCiC, ci * uCiA * smoothstep(0.0, 0.2, e));
  }
  gl_FragColor = vec4(c, uAlpha);
  ${OUT}
}`;
  const STAR_VS = `attribute float aSize; attribute vec3 aCol;
uniform float uPx;
varying vec3 vCol;
void main() { vCol = aCol; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = aSize * uPx; }`;
  const STAR_FS = `uniform float uAlpha;
varying vec3 vCol;
void main() { vec2 q = gl_PointCoord * 2.0 - 1.0; float a = max(0.0, 1.0 - dot(q, q)); gl_FragColor = vec4(vCol * a * a * uAlpha, 1.0); }`;
  const BAND_FS = `uniform float uAlpha, uCut; uniform vec3 uN, uNadir;
varying vec3 vDir;
float h3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float n3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
void main() {
  vec3 d = normalize(vDir);
  if (dot(d, uNadir) > uCut) discard; // (under the ground: groundCut)
  float b = exp(-pow(dot(d, uN), 2.0) / 0.018);
  float n = n3(d * 6.0) * 0.6 + n3(d * 15.0) * 0.3 + n3(d * 40.0) * 0.1;
  gl_FragColor = vec4(vec3(0.55, 0.6, 0.75) * b * smoothstep(0.35, 0.9, n) * uAlpha * 0.16, 1.0);
}`;
  const GLOW_VS = `${LOGV}attribute float aSize; attribute vec3 aCol;
uniform float uScale, uMin;
varying vec3 vCol;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(uMin, aSize * uScale / max(-mv.z, 1e-3));
  vCol = aCol;
  #include <logdepthbuf_vertex>
}`;
  const GLOW_FS = `${LOGF}uniform float uAlpha;
varying vec3 vCol;
void main() {
  #include <logdepthbuf_fragment>
  vec2 q = gl_PointCoord * 2.0 - 1.0; float r2 = dot(q, q);
  if (r2 > 1.0) discard;
  float a = 1.0 - r2;
  gl_FragColor = vec4(vCol * a * a * uAlpha, 1.0);
  ${OUT}
}`;
  const CLOUD_MAX = 6000;
  // uK: the clouds' extinction per metre on the way to the Sun, into a puff (per unit of its baked thickness), the powder
  // effect's strength. CLOUD_Q by quality (Low, High): the cells looked at round the field's middle (lay, m: a cloud is
  // laid out if its nearest puff is within lod[3] + CLOUD_IN of the middle), the clouds whose
  // detail puffs are laid out (det: within this of the middle, the detail's fade plus the way the eye can go before the
  // field is rebuilt round it), the reach of a cloud's other core puffs (mid) past those that stay (a cloud's first, a
  // tower's foot and crown; grow: how much they grow as the others go; far2, farW: past far2 they shrink by farW, so a far
  // cloud, always there, covers what the old half's one in two did), core and detail puffs per mid-sized cloud as the old
  // layout had them (nc, nd: half of them are laid out), the puffs' sizes (kS: stay, other core, detail) and the fades
  // from the eye (lod: the detail out from .. to, every puff out from .. to: the edge of the field, as far off as the old
  // field's hard edge was)
  const CLOUD_K = [0.025, 1.2, 0.5, 0]; // (w: the fade in once the atlas is baked, updateClouds)
  const CLOUD_SUN = 1.0, CLOUD_AMB = 0.45, CLOUD_MOON = 0.3; // (the Moon: a full Moon high up lights the clouds a tenth as much as the Sun at noon)
  const CIRRUS_TILE = 26000, CIRRUS_H = 9000; // (cirrus: its streaks repeat every 26 km, 9 km up; SKY_FS, renderFlight) // (the Sun's light on the clouds over its light on the ground; the sky's irradiance to a white cloud's light, about 1 / π)
  const CLOUD_Q = [{ lay: 13500, det: 4000, mid: 4000, grow: 0.1, kS: [0.95, 1, 1], nc: 2, nd: 1, farG: 0.5, farS: 0.8, lod: [2000, 3000, 8000, 10000] }, { lay: 18500, det: 7800, mid: 7000, far2: 10000, farW: -0.05, grow: 0.22, kS: [0.9, 0.94, 0.94], nc: 4, nd: 3, farG: 0.35, farS: 0.8, lod: [4500, 6000, 13000, 15000] }];
  const CLOUD_IN = 1800; // (how far past a puff's reach it is still laid out: the way the eye goes before the field is rebuilt round it, and then some)
  // Cumulus puffs (the clouds update): upright octagons facing the eye, each a puff from a 4x4 atlas (cumulusAtlas: a
  // baked normal, the puff's thickness and its density), lit as a little volume in a cloud:
  // - the Sun's light reaches the puff through the cloud: Beer's law along the way out of the cloud's ellipsoid towards
  //   the Sun from the puff's place in it (worked out a puff, in the vertex shader), with a multiple-scattering tail
  //   (octaves of ever weaker extinction), so the side away from the Sun and the base are in the cloud's own shadow;
  // - and into the puff to the pixel, through its thickness turned from the Sun (the same law), so each lobe is round;
  // - a two-lobed Henyey-Greenstein phase: a cloud in front of the Sun glows at its thin edges (the silver lining) and
  //   stays dark in its thick middle; the powder effect darkens thin edges with the Sun behind the eye;
  // - the sky's own light (skyCoeffs' irradiance, the env cube's formula: blue from above, the ground's from below,
  //   warm at sunset, grey-blue at night), less of it low in the cloud;
  // - nothing under the cloud's base (one flat base a cloud, worked out a vertex: the quad is a plane);
  // - and the detail puffs fading out with distance as the core puffs grow, the far ones fading out before the edge of
  //   the field (uLod), so nothing pops when the field is rebuilt round the eye or a cloud changes its level of detail.
  // Instance rows (16 floats, cumulusJob): aP centre (the cloud frame), width (m); aC tilt (rad), atlas cell + 0.5 (its
  // sign: mirrored), height over width, opacity; aD the offset in the cloud over its radii (x, y, z), height of the middle over the cloud's base (m); aE the
  // cloud's height over its width, the distance it is gone by (0: it stays; the detail's and the other core
  // puffs' fade out), half width (m), height (m).
  // Their haze is the ground's (obFog, obFogCol: the same height fog, the sky's horizon colour in their direction)
  const CLOUD_VS = `${LOGV}attribute vec4 aP, aC, aD, aE;
uniform vec3 uSunQ, uFogC; uniform vec4 uLod, uK, uMid; uniform float uFogD, uDet; uniform vec2 fogH, uFar;
uniform vec4 fogSunV; uniform vec3 fogSunH, fogSunset, fogGlow;${OB_FOG_FN}${OB_FOGC_FN}
varying vec2 vUv; varying vec3 vL, vUp, vFogC, vD; varying vec4 vS, vX; varying float vA, vK, vB, vF;
void main() {
  vec4 c = modelViewMatrix * vec4(aP.xyz, 1.0);
  vec3 up = normalize(modelViewMatrix[1].xyz);
  // a puff that goes with distance (along the ground: as the field is laid out, so from high up the clouds below keep
  // their detail) shrinks into its cloud over the last quarter of its reach (aE.y), fading only at the very end (a fading
  // puff is a ghost; a shrinking one is a lump the cloud loses); those that go last grow as the rest go (uMid: the reach
  // of the other core puffs and how much those that stay grow as they go; past z those that stay shrink by w: a far
  // cloud's one puff)
  float d = length(c.xyz), el = dot(c.xyz, up) / d, dh = d * sqrt(max(1.0 - el * el, 0.0)), go = aE.y > 0.0 ? smoothstep(aE.y * 0.75, aE.y, dh) : 0.0;
  // looking straight up at a cloud (lup) its turrets are behind its base: they shrink away and its core grows over them (one body
  // with one base, not balls stacked); looking down at one (ld) its core spreads (the lumpy mass of its tops). At the
  // field's edge a puff shrinks as it fades (no ghost discs); a puff that goes shrinks to 40 % as it fades, so neither a
  // ghost disc nor a lone dot is left; from above everything spreads a little, into clustered tops; and far off (2.5-8 km)
  // the core puffs grow by half again: far clouds, near the horizon, are most of the sky's cover from low down
  float lk = smoothstep(0.35, 0.9, el), lup = smoothstep(0.55, 0.95, el), ld = smoothstep(0.1, 0.5, -el), edge = smoothstep(uLod.z, uLod.w, dh), det = aE.y > 0.0 && aE.y <= uLod.y + 1.0 ? 1.0 : 0.0;
  go = max(go, det * lup); // (only nearly overhead: elsewhere a cloud's turrets are its sunlit sides)
  float far = smoothstep(2500.0, 7000.0, dh) * (1.0 - det);
  float s = aP.w * (aE.y > 0.0 && aE.y <= uMid.x ? 1.0 - 0.6 * go : 1.0 + 0.2 * smoothstep(uLod.x, uLod.y, dh) + uMid.y * smoothstep(uMid.x * 0.75, uMid.x, dh)
    + (aE.y > 0.0 ? -0.6 * go : uMid.w * smoothstep(uMid.z * 0.75, uMid.z, dh))) * (1.0 + 0.2 * lup * (1.0 - det) + ld * (0.45 - 0.15 * det) + uFar.x * far) * (1.0 - 0.6 * edge), sq = aC.z * (1.0 - 0.25 * lup), hb = aD.w * (1.0 - 0.6 * lup); // (and from below, flatter, its puffs drawn down onto its base: one base, not a ball)
  c.xyz -= up * (aD.w - hb);
  // far off the core puffs move apart along the ground as they grow (a far cloud a wide heap, not puffs piled on one another)
  c.xyz += mat3(modelViewMatrix) * vec3(aD.x, 0.0, aD.z) * (aE.z * uFar.y * far);
  vA = aC.w * uK.w * (1.0 - smoothstep(0.1, 0.55, go)) * (1.0 - smoothstep(0.2, 0.75, edge)) * smoothstep(s * 0.6, s * 2.0, -c.z); // (right up close a puff would fill the screen: it thins out)
  if (vA < 0.003) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; } // (out of the clip box: no pixels)
  // upright: the quad's up is the cloud's up as seen (the bases stay flat and the tops heaped as the view banks), tilted a little
  float lu = length(up.xy), ct = cos(aC.x), st = sin(aC.x);
  vec2 ey = lu > 1e-4 ? up.xy / lu : vec2(0.0, 1.0);
  ey = vec2(ct * ey.x - st * ey.y, st * ey.x + ct * ey.y);
  // (a mirrored puff, aC.y < 0: its quad's across runs the other way, and its corners with it, so each corner lands where
  // it would unmirrored and the octagon still winds counter-clockwise (the material culls back faces) while its texture,
  // its light and its base cut are the mirror image)
  vec2 ex = vec2(ey.y, -ey.x) * sign(aC.y), q = position.xy * vec2(sign(aC.y), 1.0);
  // what is under the cloud's base is never drawn: a corner under it moves up its quad onto the base's soft edge (its
  // texture with it), so a core puff standing on the base is drawn as half an octagon (unless the view looks steeply up
  // or down, where the pixels' own cut does it). Looking up at a cloud the cut slides down (under) and softens, and its
  // lumps flatten (vK): from below its base is a dark, soft-edged disc, not a ruled line under a heap of balls; looking
  // down at one it slides to the puff's foot: from above the base is the round near edge of a cloud, not a loaf's
  float soft = max(max(12.0, s * 0.08), d * 0.004) + s * sq * 0.2 * lk, hy = dot(ey, up.xy) * s * sq; // (a few pixels far off: no stairs)
  float under = s * sq * (0.25 * lk + 0.35 * smoothstep(0.15, 0.5, -el));
  float h0 = hb + under + dot(ex, up.xy) * s * q.x + hy * q.y;
  if (h0 < -soft && hy > 0.3 * s * sq) q.y = min(q.y + (-soft - h0) / hy, 0.5);
  vec2 off = ex * (q.x * s) + ey * (q.y * s * sq);
  vec4 mv = c + vec4(off, 0.0, 0.0);
  gl_Position = projectionMatrix * mv;
  vec3 v = normalize(mv.xyz);
  float cell = floor(abs(aC.y));
  vUv = (vec2(mod(cell, 4.0), floor(cell * 0.25)) + q + 0.5) * 0.25;
  vL = vec3(dot(uSunQ.xy, ex), dot(uSunQ.xy, ey), uSunQ.z); // the Sun and the cloud's up in the quad's frame
  vUp = vec3(dot(up.xy, ex), dot(up.xy, ey), up.z);
  // the cloud's light, worked out at each corner from where it is in the cloud (so it runs on unbroken from puff to puff:
  // one cloud, not a heap of balls), on the cloud's face where the view ray through the corner comes out towards the
  // eye: the Sun's, along the way out of the cloud's ellipsoid towards the Sun (in half widths, the Sun's height scaled
  // by the cloud's shape) times the extinction, by Beer's law in three octaves; and how far the face there looks up (the
  // sky's light). In the cloud frame: the Sun, the corner's offset and the way to the eye
  mat3 R = mat3(modelViewMatrix);
  vec3 sf = uSunQ * R, of = vec3(off, 0.0) * R, L = vec3(sf.x, sf.y / aE.x, sf.z);
  vec3 o = aD.xyz + vec3(of.x, of.y / aE.x, of.z) / aE.z, e = -mv.xyz * R;
  e.y /= aE.x;
  float oo = dot(o, o);
  if (oo > 0.81) { o *= 0.9 * inversesqrt(oo); oo = 0.81; }
  // out along the view ray to the cloud's face (the eye sees its face, not its middle), a little inside it
  float Ae = dot(e, e), Be = dot(o, e);
  o += e * ((sqrt(max(Be * Be - Ae * (oo - 1.0), 0.0)) - Be) / Ae * 0.85);
  // looking up at it, the face is its bottom: under the corner, on the ellipsoid's underside (one grey base, its rim lit)
  o = mix(o, vec3(o.x * 0.35, -0.6, o.z * 0.35), lup); // (its middle's light all over, so its puffs meet without a seam)
  oo = dot(o, o);
  float tu = o.y / aE.x * inversesqrt(max(o.x * o.x + o.y * o.y / (aE.x * aE.x) + o.z * o.z, 1e-6));
  float A = dot(L, L), B = dot(o, L), od = (sqrt(max(B * B - A * (oo - 1.0), 0.0)) - B) / A * aE.z * uK.x, h = hb + under + dot(off, up.xy);
  // vS: that light, the height over the cloud's base (the flat base: a pixel), the base's softness, less sky light low in it
  // (the floor: a cloud never charcoal under a high Sun; with the light low, at dusk or by a low Moon, its far side may fall into shadow)
  vS = vec4(max((exp(-od) + 0.6 * exp(-0.25 * od) + 0.4 * exp(-0.06 * od)) * 0.5, mix(0.16, 0.3, smoothstep(0.05, 0.4, dot(uSunQ, up)))), h, soft, 0.75 + 0.25 * smoothstep(0.0, 0.75, (h - under) / aE.w));
  // the phase (a two-lobed Henyey-Greenstein: g 0.6 forwards, the silver lining round a cloud in front of the Sun, and
  // -0.2 back; 1 on average over the sphere; / 1.35 for the pixel's own Beer's law), how much powder (none looking towards
  // the Sun), the haze, the face's look up; and the haze's colour. A corner's, all slow across a puff (as three's own fog)
  float cv = dot(v, uSunQ), f1 = 1.36 - 1.2 * cv, f2 = 1.04 + 0.4 * cv;
  vX = vec4((0.448 * inversesqrt(f1) / f1 + 0.288 * inversesqrt(f2) / f2) * (1.0 / 1.35), uK.z * (1.0 - smoothstep(-0.2, 0.6, cv)), obFog(uFogD, d, dot(c.xyz, viewMatrix[1].xyz)), tu);
  vFogC = obFogCol(v, uFogC); vK = 1.0 - 0.95 * lup;
  // looking up at a cloud, the lowest part of every puff is its underside, in the base's shade: puffs at different depths
  // meet the flat base on different lines of the screen, and what shows between those lines is the underside, not a
  // sunlit band (vB: how much; a corner's, by its height over the base)
  vB = (1.0 - smoothstep(0.0, 0.5 * aE.w, h - under)) * smoothstep(0.03, 0.2, el);
  vF = far; // (far off a puff's soft fringe firms up: a far cloud's outline, not a haze round it)
  // close up (the puff over a sixth of the view's height), on High: finer billows than the atlas holds (vD: where in the
  // detail noise, how much; each puff its own patch of it)
  vD = vec3((q * vec2(sign(aC.y), sq)) * 2.2 + fract(aP.xz * 0.0137), uDet * smoothstep(0.1, 0.35, s / d) * (1.0 - lup)); // (not on a base seen from below: it is smooth)
  #include <logdepthbuf_vertex>
}`;
  const CLOUD_FS = `${LOGF}uniform sampler2D uAtlas, uCi; uniform vec3 uSunC, uAmb[3], uNight; uniform vec4 uK; uniform float uNw;
varying vec2 vUv; varying vec3 vL, vUp, vFogC, vD; varying vec4 vS, vX; varying float vA, vK, vB, vF;
void main() {
  #include <logdepthbuf_fragment>
  vec4 t = texture2D(uAtlas, vUv);
#ifndef OB_LO
  if (vD.z > 0.01) { // (close up: the cirrus' patches, G, as fine billows eaten into the puff's soft edge: the ramp stays soft, so puffs still melt into one cloud)
    float nd = texture2D(uCi, vD.xy).g - 0.5, ea = 1.0 - t.a;
    t.a = mix(t.a, t.a * clamp(1.0 + nd * 2.2 * ea, 0.0, 1.0), vD.z); // (only ever thinner, and only where it is thin: never past the puff's own edge)
    t.b = clamp(t.b - nd * 0.5 * vD.z * ea, 0.0, 1.0); // (the edge's, not the middle's: no grain inside)
  }
#endif
  float a = mix(t.a, sqrt(t.a), 0.5 + 0.5 * vF) * vA * smoothstep(0.0, vS.z, vS.y); // (nothing under the cloud's base)
  if (a < 0.006) discard;
  vec2 nq = t.rg * 2.0 - 1.0;
  vec3 n = vec3(nq, sqrt(max(1.0 - dot(nq, nq), 0.0)));
  // the Sun: through the cloud to here (vS.x), then into the puff through its thickness turned from the Sun (Beer's law
  // and a multiple-scattering tail), less at thin edges with the Sun behind the eye (the powder effect: the light that got
  // in went on through), times the phase
  float dp = t.b * (1.0 - mix(vL.z, dot(n, vL), uNw)) * uK.y * vK; // (uNw: the puff's own normal, weak by night: the cloud's light, not a ball's)
#ifdef OB_LO
  // (Low: Beer's law into the puff and the powder effect as rational stand-ins for the exponentials, a third of the work)
  float sun = vS.x * (1.0 / (1.0 + dp + 0.5 * dp * dp) + 0.35 / (1.0 + 0.3 * dp)) * (1.0 - vX.y / (1.0 + 6.0 * t.b + 18.0 * t.b * t.b)) * vX.x * (1.0 - 0.3 * vB);
#else
  float sun = vS.x * (exp(-dp) + 0.35 * exp(-0.3 * dp)) * (1.0 - vX.y * exp(-t.b * 6.0)) * vX.x * (1.0 - 0.3 * vB);
#endif
  // the sky: its irradiance on the face (quadratic in how far it looks up: the cloud's face, a third the puff's own)
  float tu = mix(mix(vX.w, dot(n, vUp), 0.3 * vK), -0.2, vB); // (an underside: lit by the sky round it and the ground under it)
  vec3 amb = max(uAmb[0] + uAmb[1] * tu + uAmb[2] * (1.5 * tu * tu - 0.5), 0.0) * vS.w;
  amb = mix(amb, vec3(dot(amb, vec3(0.2126, 0.7152, 0.0722))), 0.45); // (light scattered many times in a cloud is whiter than the sky that lit it)
  amb += uNight * (0.3 + 0.7 * clamp(0.5 + 0.5 * tu, 0.0, 1.0)); // (a moonless night: starlight and airglow from above, its tops a little lighter than its base)
  gl_FragColor = vec4(mix(uSunC * sun + amb, vFogC, vX.z), a);
  ${OUT}
}`;
  // The cumulus puffs' atlas (the clouds update), baked once: 16 puffs of 128 px in a 4x4 grid, v up (the puffs stand
  // upright, CLOUD_VS). Each is a heap of round lobes, their heights (sphere caps) joined smoothly (a 4-norm, no creases),
  // with two octaves of billows on them and wisps at the edge. Cells 0-7 are cauliflower turrets (a body with lobes heaped
  // on its upper side) for a cloud's outside, 8-13 rounder billows for its body, 14-15 flat lenses for stratocumulus.
  // R, G: the normal of the heap seen as a height (B is its z, worked out in the shader); B: its thickness (0..1, the
  // light's way in); A: its density, 1 - exp(-k h) of the thickness with a soft, wispy fringe, nothing past r 0.46 (the
  // octagon's corners). A DataTexture: no canvas, so no premultiplied alpha rounding the normals at thin edges. Baked a
  // slice a frame (updateClouds: some 50 ms of JS on a desktop, four times that on a phone, too much for one frame); the
  // clouds fade in over a second once it is done (uK.w).
  function cumulusLobesRaw(cell) {
    const H = (k, s) => hashI(cell, k, s + 101), L = [];
    const ring = (cx, cy, m, a0, a1, d0, d1, r0, r1, sq, k0) => { // m lobes round (cx, cy) from angle a0 to a1 (from straight up)
      for (let k = 0; k < m; k++) {
        const a = a0 + ((k + 0.5 + (H(k0 + k, 1) - 0.5) * 0.6) / m) * (a1 - a0), dd = d0 + (d1 - d0) * H(k0 + k, 2);
        L.push([cx + Math.sin(a) * dd, cy + Math.cos(a) * dd * sq, r0 + (r1 - r0) * H(k0 + k, 3), 1]);
      }
    };
    if (cell < 8) { // a turret: a body crowned with lobes, and smaller bumps on them
      L.push([0.5 + (H(0, 1) - 0.5) * 0.05, 0.37, 0.19 + 0.03 * H(0, 3), 1]);
      ring(0.5, 0.37, 7 + Math.floor(H(0, 4) * 3), -1.95, 1.95, 0.16, 0.22, 0.085, 0.135, 0.95, 1);
      ring(0.5, 0.37, 5, -1.3, 1.3, 0.28, 0.31, 0.045, 0.07, 0.95, 20);
    } else if (cell < 14) { // a dome's billow: a broad body with lobes round its upper two thirds (a core puff's lower half is under its cloud's base)
      L.push([0.5, 0.47, 0.27 + 0.03 * H(0, 3), 1]);
      ring(0.5, 0.47, 8 + Math.floor(H(0, 4) * 3), -2.2, 2.2, 0.2, 0.27, 0.08, 0.13, 0.9, 1);
      ring(0.5, 0.47, 4, -1.1, 1.1, 0.33, 0.35, 0.04, 0.06, 0.9, 20);
    } else { // a lens: lobes along a line, flattened
      const m = 7 + Math.floor(H(0, 4) * 3);
      for (let k = 0; k < m; k++) L.push([0.12 + (0.76 * (k + 0.5)) / m + (H(k, 1) - 0.5) * 0.04, 0.47 + (H(k, 2) - 0.5) * 0.07, 0.1 + 0.06 * H(k, 3) * Math.sin((Math.PI * (k + 0.5)) / m), 0.62]);
    }
    return L;
  }
  // A puff's lobes filling its cell: scaled about the middle until the heap reaches r 0.44 (the octagon's inner circle),
  // so the quad holds as little clear sky as it can: as much cloud on screen for 40-60 % fewer pixels. CUMULUS_FIT[cell]:
  // the scale's inverse, by which cumulusJob makes the puff's quad smaller to keep its cloud the size it was
  const CUMULUS_FIT = new Float32Array(16);
  function cumulusLobes(cell) {
    const L = cumulusLobesRaw(cell);
    let ext = 0;
    for (const [lx, ly, lr, sq] of L) ext = Math.max(ext, Math.hypot(lx - 0.5, (ly - 0.5)) + lr * Math.max(1, 1 / sq) * 1.1);
    const k = clamp(0.44 / ext, 1, 1.8);
    CUMULUS_FIT[cell] = 1 / k;
    return L.map(([lx, ly, lr, sq]) => [0.5 + (lx - 0.5) * k, 0.5 + (ly - 0.5) * k, lr * k, sq]);
  }
  for (let c = 0; c < 16; c++) cumulusLobes(c); // (CUMULUS_FIT ready before any layout)
  function* cumulusAtlas(out, N = 128) {
    const hi = N > 128, W = 4 * N, step = hi ? 255 : 2047, late = (i) => (i & step) === step && (!hi || jobLate()); // (the sharp one runs as a job: it gives the frame back when the slice is spent)
    const data = new Uint8Array(W * W * 4), h = new Float32Array(N * N), w = new Float32Array(N * N), LB = new Float64Array(64 * 4), rim = new Float32Array(N * N);
    for (let y = 0; y < N; y++) { for (let x = 0; x < N; x++) { const u = (x + 0.5) / N - 0.5, v = (y + 0.5) / N - 0.5; rim[y * N + x] = 1 - smoothstep(0.41, 0.46, Math.sqrt(u * u + v * v)); } if (hi && jobLate()) yield; } // (nothing past the octagon's inner circle)
    // value noise at frequency f over the cell from a lattice of hashes made once a cell (the same as vnoise2(u·f, v·f, 0, s))
    const lat = (f, s) => { const n = f + 2, t = new Float32Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) t[j * n + i] = hashI(i, j, s); return { f, n, t }; };
    const latS = (f, s) => { const n = f + 2; return { f, n, t: new Float32Array(n * n), s, j: 0 }; }; // (the sharp atlas: its lattices filled a row at a time, giving the frame back between rows)
    function* fill(L) { for (; L.j < L.n; L.j++) { for (let i = 0; i < L.n; i++) L.t[L.j * L.n + i] = hashI(i, L.j, L.s); if (jobLate()) yield; } }
    const vn = (L, u, v) => {
      const x = u * L.f, y = v * L.f, ix = Math.floor(x), iy = Math.floor(y), n = L.n, t = L.t, k = iy * n + ix;
      let fx = x - ix, fy = y - iy; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
      const a = t[k], b = t[k + 1], c = t[k + n], d = t[k + n + 1];
      return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
    };
    for (let cell = 0; cell < 16; cell++) {
      const ox = (cell & 3) * N, oy = (cell >> 2) * N, L = cumulusLobes(cell), nl = L.length, sd = 400 + cell * 7;
      const mk = hi ? latS : lat, B1 = mk(11, sd), B2 = mk(23, sd + 1), W1 = mk(34, sd + 2), W2 = mk(71, sd + 3), B3 = hi ? mk(47, sd + 4) : null, W3 = hi ? mk(141, sd + 5) : null;
      if (hi) for (const L of [B1, B2, W1, W2, B3, W3]) yield* fill(L);
      for (let k = 0; k < nl; k++) { LB[k * 4] = L[k][0]; LB[k * 4 + 1] = L[k][1]; LB[k * 4 + 2] = L[k][2] * L[k][2]; LB[k * 4 + 3] = 1 / L[k][3]; }
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const u = (x + 0.5) / N, v = (y + 0.5) / N;
        let s4 = 0, sf = 0;
        for (let k = 0; k < nl * 4; k += 4) {
          const dx = u - LB[k], dy = (v - LB[k + 1]) * LB[k + 3], r2 = dx * dx + dy * dy, q = LB[k + 2] - r2, f = 1 - r2 / (1.82 * LB[k + 2]); // (f: a soft halo 35 % wider than the lobe)
          if (q > 0) s4 += q * q;
          if (f > sf) sf = f;
        }
        const i = y * N + x;
        if (sf <= 0) { h[i] = 0; w[i] = 0; if (late(i)) yield; continue; } // (clear: nothing reaches here)
        h[i] = Math.sqrt(Math.sqrt(s4)) * (hi ? 0.925 + 0.15 * (vn(B1, u, v) * 0.55 + vn(B2, u, v) * 0.3 + vn(B3, u, v) * 0.15) : 0.93 + 0.14 * (vn(B1, u, v) * 0.65 + vn(B2, u, v) * 0.35)); // fine billows on the heap (the sharp atlas: a third, finer octave)
        w[i] = sf * sf * (hi ? vn(W1, u, v) * 0.45 + vn(W2, u, v) * 0.35 + vn(W3, u, v) * 0.2 : vn(W1, u, v) * 0.6 + vn(W2, u, v) * 0.4); // wisps round the edge
        if (late(i)) yield;
      }
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const i = y * N + x, xl = x > 0 ? i - 1 : i, xr = x < N - 1 ? i + 1 : i, yd = y > 0 ? i - N : i, yu = y < N - 1 ? i + N : i;
        let gx = ((h[xr] - h[xl]) * N) / 2, gy = ((h[yu] - h[yd]) * N) / 2;
        const g2 = gx * gx + gy * gy;
        const gm = hi ? 6 : 5; // (the gradient in cells of the cell: N/2 per unit either way)
        if (g2 > gm * gm) { const k = gm / Math.sqrt(g2); gx *= k; gy *= k; } // (the rim of a lobe: near flat to the eye, not a spike)
        const l = Math.sqrt(gx * gx + gy * gy + 1), dens = h[i] + 0.05 * w[i] - 0.016, o = ((oy + y) * W + ox + x) * 4;
        data[o] = Math.round(((-gx / l) * 0.5 + 0.5) * 255); data[o + 1] = Math.round(((-gy / l) * 0.5 + 0.5) * 255);
        data[o + 2] = Math.round(Math.min(h[i] / 0.3, 1) * 255);
        data[o + 3] = dens > 0 ? Math.round(255 * smoothstep(0, 0.13, dens) * rim[i]) : 0; // (a soft edge ramp at either size: puffs melt into one cloud)
        if (late(i)) yield;
      }
    }
    const t = new THREE.DataTexture(data, W, W, THREE.RGBAFormat);
    t.colorSpace = THREE.NoColorSpace; // (normals, not colours)
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
    t.needsUpdate = true;
    out.tex = t;
    if (hi) return; // (the sharp atlas: the cumulus only; the cirrus comes with the first)
    // the cirrus (SKY_FS): R its streaks (fibres along u, a little hooked), G its patches; it tiles
    const CN = 256, cd = new Uint8Array(CN * CN * 4), pv = (x, y, p, sd) => vnoise2(x, y, p, sd, p);
    for (let y = 0; y < CN; y++) {
      for (let x = 0; x < CN; x++) {
        const v = y / CN, u = x / CN + 0.05 * (pv((x / CN) * 3, v * 3, 3, 731) - 0.5);
        let f = 0, a = 0.5, fx = 5, fy = 36;
        for (let o = 0; o < 4; o++) { f += a * vnoise2(u * fx, v * fy, fx, 740 + o, fy); fx *= 2; fy *= 2; a *= 0.5; }
        const g = pv((x / CN) * 4, v * 4, 4, 750) * 0.6 + pv((x / CN) * 9, v * 9, 9, 751) * 0.4, o = (y * CN + x) * 4;
        cd[o] = Math.round(255 * smoothstep(0.47, 0.8, f / 0.9375)); cd[o + 1] = Math.round(255 * smoothstep(0.38, 0.68, g)); cd[o + 3] = 255;
      }
      if ((y & 15) === 15) yield;
    }
    const ct = new THREE.DataTexture(cd, CN, CN, THREE.RGBAFormat);
    ct.wrapS = ct.wrapT = THREE.RepeatWrapping; ct.magFilter = THREE.LinearFilter; ct.minFilter = THREE.LinearMipmapLinearFilter; ct.generateMipmaps = true; ct.needsUpdate = true;
    out.ci = ct;
  }
  // Four lumpy puffs in a 2x2 atlas: alpha is the density, RGB the normal of that density seen as a height. (Smoke and
  // the contact shadows' decals; the cumulus have their own, cumulusAtlas)
  function cloudAtlas() {
    const N = 128, cv = document.createElement('canvas');
    cv.width = cv.height = 2 * N;
    const g = cv.getContext('2d'), im = g.createImageData(2 * N, 2 * N), d = im.data, h = new Float32Array(N * N);
    for (let cell = 0; cell < 4; cell++) {
      const ox = (cell & 1) * N, oy = (cell >> 1) * N, lumps = [];
      for (let k = 0; k < 7; k++) lumps.push([0.5 + (hashI(cell, k, 1) - 0.5) * 0.44, 0.52 + (hashI(cell, k, 2) - 0.5) * 0.34, 0.16 + 0.13 * hashI(cell, k, 3)]);
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const u = (x + 0.5) / N, v = (y + 0.5) / N;
        let m = 0;
        for (const [lx, ly, lr] of lumps) { const r = Math.hypot(u - lx, v - ly) / lr; if (r < 1) m = Math.max(m, Math.sqrt(1 - r * r) * lr * 4); }
        const n = vnoise2(u * 7, v * 7, 0, cell * 7 + 1) * 0.6 + vnoise2(u * 19, v * 19, 0, cell * 7 + 2) * 0.4;
        const wisp = vnoise2(u * 41, v * 41, 0, cell * 7 + 3); // fine noise eats into the edges
        h[y * N + x] = Math.max(0, m * (0.7 + 0.6 * n) - 0.08 - 0.22 * wisp * (1 - smoothstep(0.1, 0.6, m))) * (1 - smoothstep(0.38, 0.5, Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5))));
      }
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const H = (xx, yy) => h[clamp(yy, 0, N - 1) * N + clamp(xx, 0, N - 1)];
        const dx = (H(x + 1, y) - H(x - 1, y)) * 9, dy = (H(x, y + 1) - H(x, y - 1)) * 9; // canvas rows run down, v up
        const l = Math.hypot(dx, dy, 1), o = ((oy + y) * 2 * N + ox + x) * 4;
        d[o] = ((-dx / l) * 0.5 + 0.5) * 255; d[o + 1] = ((dy / l) * 0.5 + 0.5) * 255; d[o + 2] = ((1 / l) * 0.5 + 0.5) * 255;
        d[o + 3] = 255 * Math.pow(smoothstep(0.0, 0.55, h[y * N + x]), 1.3);
      }
    }
    g.putImageData(im, 0, 0);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.NoColorSpace; // normals, not colours
    return t;
  }
  const SUN_VS = `${LOGV}varying vec3 vN, vV; varying vec2 vUv;
void main() {
  vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal); vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;
  const SUN_FS = `${LOGF}uniform sampler2D uMap; uniform float uK;
varying vec3 vN, vV; varying vec2 vUv;
void main() {
  #include <logdepthbuf_fragment>
  float mu = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
  vec3 c = texture2D(uMap, vUv).rgb * uK * (0.3 + 0.7 * pow(mu, 0.5));
  gl_FragColor = vec4(c, 1.0);
  ${OUT}
}`;
  // Atmosphere seen from outside: brightness from how far the view ray passes through the air shell.
  const ATM_VS = `${LOGV}varying vec3 vP;
void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}`;
  const ATM_FS = `${LOGF}uniform vec3 uCam, uSun, uCol; uniform float uR0, uK;
varying vec3 vP;
void main() {
  #include <logdepthbuf_fragment>
  vec3 d = normalize(vP - uCam);
  vec3 q = uCam - d * dot(uCam, d);
  float b = length(q), H = 1.0 - uR0;
  float g = b > uR0 ? pow(clamp(1.0 - (b - uR0) / H, 0.0, 1.0), 2.4) : exp(-(uR0 - b) / (H * 0.55)) * 0.85 + 0.15 * smoothstep(0.0, uR0, b);
  float sl = dot(normalize(q), uSun);
  vec3 c = uCol * g * smoothstep(-0.35, 0.45, sl) + vec3(1.0, 0.45, 0.2) * g * 0.5 * (1.0 - smoothstep(0.0, 0.35, abs(sl + 0.05)));
  gl_FragColor = vec4(c * uK, 1.0);
  ${OUT}
}`;
  // Every particle but sparks, chunks and timers (updateParticles): one premultiplied mesh sorted back to front, so lit,
  // textured smoke and additive fire, flashes and rings share one draw. iMisc: x size (m), y style + 8 × atlas cell,
  // z the quad's turn (rad), w by style: heat (SMOKE, FIRE), the least size in device px (GLOW, STAR), occlusion (DISC:
  // 1 "over", 0 added light). Styles: 0 DISC, 1 RING, 2 SMOKE, 3 FIRE, 4 GLOW (a big flash), 5 STAR (a muzzle flash),
  // 6 GLINT. A big soft puff is pulled towards the eye (no straight cut into the ground), keeping its size on screen,
  // and thins out as the eye nears it; a flash never shrinks under its floor at range nor grows past uGlowMax device
  // px up close (a blast beside the camera doesn't white the screen out)
  const PART_VS = `${LOGV}#include <fog_pars_vertex>
attribute vec4 iPos; attribute vec4 iCol; attribute vec4 iMisc;
uniform vec3 uSunV, uUpV; uniform float uScale, uGlowMax;
varying vec2 vUv, vCo; varying vec4 vCol; varying vec3 vL, vV; varying float vStyle, vW, vFade, vGr;
void main() {
  float cell = floor(iMisc.y / 8.0), st = iMisc.y - 8.0 * cell, cr = cos(iMisc.z), sr = sin(iMisc.z);
  vec4 mvPosition = modelViewMatrix * vec4(iPos.xyz, 1.0);
  float d = max(-mvPosition.z, 1e-3), s = iMisc.x, soft = (st > 1.5 && st < 3.5) ? 1.0 : 0.0;
  if (st > 3.5 && st < 5.5) s = min(max(s, iMisc.w * d / uScale), max(uGlowMax, iMisc.w) * d / uScale); // GLOW, STAR: between their floor and the cap (device px)
  vec2 q = position.xy, p = vec2(cr * q.x - sr * q.y, sr * q.x + cr * q.y);
  float pull = soft * min(0.4 * s, 0.5 * max(d - 0.2, 0.0));
  mvPosition.z += pull;
  mvPosition.xy += p * s * (d - pull) / d;
  gl_Position = projectionMatrix * mvPosition;
  vUv = q; vCol = iCol; vStyle = st; vW = iMisc.w;
  vCo = vec2(mod(cell, 2.0), floor(cell / 2.0)); // (the atlas cell's corner, worked out here from the exact attribute: an
  // interpolated cell number can come out a hair under its whole value, and mod/floor of it in the fragment shader then
  // picked another cell over a straight-edged part of a big puff close by)
  vGr = (iPos.w + dot(vec3(p * s, 0.0), uUpV)) / max(s, 1e-3); // (how high over the ground this corner is, in sizes: iPos.w the centre's height)
  vFade = mix(1.0, smoothstep(s * 0.25, s, d), soft);
  if (st > 0.5 && st < 1.5) vFade = clamp(uGlowMax * d / (s * uScale), 0.0, 1.0); // RING: a shock ring sweeping past the eye fades as it outgrows the cap
  vL = vec3(cr * uSunV.x + sr * uSunV.y, -sr * uSunV.x + cr * uSunV.y, uSunV.z); // the Sun in the turned quad's frame
  vV = normalize(mvPosition.xyz);
  #include <logdepthbuf_vertex>
  #include <fog_vertex>
}`;
  // (OB_FOG: the haze patch's fog, before tone mapping; without it, three's own after it, as before. Added light is
  // dimmed by the fog, smoke takes its colour. A puff by the ground thins out towards it, so the ground doesn't cut it
  // off in a straight line)
  const PART_FS = `${LOGF}#include <fog_pars_fragment>
uniform sampler2D uMap; uniform vec3 uSunC, uAmb, uSunV; uniform float uFloor;
varying vec2 vUv, vCo; varying vec4 vCol; varying vec3 vL, vV; varying float vStyle, vW, vFade, vGr;
const vec3 SOOT = vec3(0.042, 0.036, 0.033);
vec3 heatRamp(float h) {
  vec3 c = mix(vec3(0.20, 0.05, 0.02), vec3(1.6, 0.35, 0.06), smoothstep(0.0, 0.35, h));
  c = mix(c, vec3(3.0, 1.35, 0.35), smoothstep(0.3, 0.7, h));
  return mix(c, vec3(4.0, 3.4, 2.4), smoothstep(0.7, 1.0, h));
}
void main() {
  #include <logdepthbuf_fragment>
  float r = length(vUv), a = 0.0, occ = 1.0; vec3 c = vCol.rgb;
  if (vStyle > 1.5 && vStyle < 3.5) {
    vec4 t = texture2D(uMap, (vCo + vUv * 0.5 + 0.5) * 0.5);
    float l = clamp(dot(normalize(t.rgb * 2.0 - 1.0), normalize(vL)) * 0.5 + 0.5, 0.0, 1.0);
    vec3 lit = max(uAmb + uSunC * l, vec3(uFloor));
    if (vStyle < 2.5) {
      c = vCol.rgb * lit + uSunC * vCol.rgb * pow(max(dot(vV, uSunV), 0.0), 6.0) * 0.6 * (1.0 - t.a);
      c += heatRamp(vW * 0.6) * vW * 1.2 * t.a * t.a; // (fire smoke glows in its dense core at first, fading out with its heat)
      a = t.a;
    } else {
      float hl = vW * (0.55 + 0.65 * t.a);
      vec3 tint = mix(vec3(1.0), vCol.rgb / max(max(vCol.r, vCol.g), 1e-3), 0.35);
      occ = max(1.0 - smoothstep(0.08, 0.3, hl), 0.75 * t.a); // (its dense core hides what is behind it: a fireball, not a glow on the sky)
      c = mix(heatRamp(hl) * tint, SOOT * lit, occ);
      a = pow(t.a, 0.8);
    }
    a *= smoothstep(-0.05, 0.35, vGr);
    a *= 1.0 - smoothstep(0.62, 0.88, r); // (the atlas's lumps run into its cells' square edges: rounded off here, so a big puff close by never shows a straight cut)
  } else {
    if (r > 1.0) discard;
    if (vStyle < 0.5) { a = pow(1.0 - r * r, 1.7); occ = vW; }
    else if (vStyle < 1.5) { a = 0.45 * smoothstep(0.7, 0.86, r) * (1.0 - smoothstep(0.88, 1.0, r)); occ = 0.0; }
    else if (vStyle < 4.5) { a = min(1.0, exp(-3.0 * r * r) + 0.6 * exp(-40.0 * r * r)); c *= 2.2; occ = 0.0; }
    else if (vStyle < 5.5) { float an = atan(vUv.y, vUv.x);
      a = min(1.0, exp(-6.0 * r * r) * 0.8 + pow(abs(cos(3.0 * an)), 16.0) * (1.0 - r) * 0.7); c *= 2.0; occ = 0.0; }
    else { a = pow(1.0 - r * r, 1.7); occ = 0.0; }
  }
  a *= vCol.a * vFade;
  if (a < 0.004) discard;
#ifdef OB_FOG
#ifdef GL_FRAGMENT_PRECISION_HIGH
  float ff = obFog(fogDensity, length(vFogPos), dot(vFogPos, viewMatrix[1].xyz));
#else
  float ff = obHaze();
#endif
  c = mix(c * (1.0 - ff), mix(c, obFogCol(normalize(vFogPos), fogLin), ff), occ);
#endif
  gl_FragColor = vec4(c, 1.0);
  ${OUT}
#if defined(USE_FOG) && !defined(OB_FOG)
#ifdef FOG_EXP2
  float ff0 = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
#else
  float ff0 = smoothstep(fogNear, fogFar, vFogDepth);
#endif
  gl_FragColor.rgb = mix(gl_FragColor.rgb * (1.0 - ff0), mix(gl_FragColor.rgb, fogColor, ff0), occ);
#endif
  gl_FragColor = vec4(gl_FragColor.rgb * a, a * occ);
}`;
  // Tracers, sparks (and a drone's laser beam): one glowing capsule each from its head (iA) to its tail (iB), in screen
  // space, never thinner than iF device px however far; iC: HDR colour and core width (m; negative: a beam, as bright
  // all along, no white-hot head). Tone-mapped and premultiplied: the core covers what is behind it (its colour shows
  // on the sky), the halo adds light, the head burns white
  const STREAK_VS = `${LOGV}attribute vec3 iA, iB; attribute vec4 iC; attribute float iF;
uniform float uScale; uniform vec2 uRes;
varying vec2 vQ; varying vec3 vC; varying float vBeam;
void main() {
  vec4 a = modelViewMatrix * vec4(iA, 1.0), b = modelViewMatrix * vec4(iB, 1.0);
  const float NZ = -0.1;
  vBeam = iC.w < 0.0 ? 1.0 : 0.0;
  if (a.z > NZ && b.z > NZ) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vQ = vec2(0.0); vC = vec3(0.0); return; }
  if (a.z > NZ) a = mix(b, a, (b.z - NZ) / (b.z - a.z)); else if (b.z > NZ) b = mix(a, b, (a.z - NZ) / (a.z - b.z));
  vec4 A = projectionMatrix * a, B = projectionMatrix * b;
  vec2 sa = A.xy / A.w * uRes * 0.5, sb = B.xy / B.w * uRes * 0.5, dir = sb - sa;
  float len = length(dir); dir = len > 1e-3 ? dir / len : vec2(1.0, 0.0);
  bool head = position.x < 0.5;
  vec4 P = head ? A : B;
  float core = max(iF, abs(iC.w) * uScale / P.w), halo = 2.5 * core;
  P.xy += (vec2(-dir.y, dir.x) * position.y * halo * 0.5 + dir * (head ? -0.5 : 0.5) * halo) / (uRes * 0.5) * P.w;
  gl_Position = P; vQ = position.xy; vC = iC.rgb;
  #include <logdepthbuf_vertex>
}`;
  const STREAK_FS = `${LOGF}varying vec2 vQ; varying vec3 vC; varying float vBeam;
void main() {
  #include <logdepthbuf_fragment>
  float t = abs(vQ.y), x = clamp(vQ.x, 0.0, 1.0);
  float core = 1.0 - smoothstep(0.3, 0.4, t), glow = 0.5 * exp(-6.0 * t * t) * (1.0 - core);
  float fade = mix(mix(1.0, 0.15, x), 1.0, vBeam), head = exp(-x * 10.0) * (1.0 - vBeam);
  gl_FragColor = vec4(mix(vC, vec3(2.4, 2.25, 2.0), head), 1.0);
  ${OUT}
  vec3 cc = gl_FragColor.rgb;
  gl_FragColor = vec4(vC * glow * fade, 1.0);
  ${OUT}
  float a = 0.9 * core * fade;
  gl_FragColor = vec4(cc * a + gl_FragColor.rgb, a); // (premultiplied: the core covers what is behind it, so its colour shows even on the sky; the halo adds light)
}`;
  // A sinking thing's colour through the water over it (its veil's first pass, multiplied in: S.veils): red goes first, then
  // green, along the eye's path through the water (uD, its top's depth, over the cosine the eye looks down at) and the
  // Sun's down to it, as underTint takes the sea floor's; the veil's water (OB_VEIL) is drawn over it next
  const VEILM_VS = `${LOGV}varying vec3 vN, vV;
void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  vN = normalMatrix * normal; vV = - mvPosition.xyz;
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
}`;
  const VEILM_FS = `${LOGF}uniform vec3 uTint; uniform float uD, uSig;
varying vec3 vN, vV;
void main() {
  #include <logdepthbuf_fragment>
  float c = clamp(dot(normalize(vN), normalize(vV)), 0.04, 1.0);
  gl_FragColor = vec4(pow(exp(- uTint * (uD / c + uD) - uSig * uD), vec3(1.0 / 2.2)), 1.0);
}`;
  // Contact shadows and scorch marks (syncDecals): a flat quad on the ground as drawn, x and y ±0.5 (vUv ±1 across its
  // ellipse; its instance's third axis the ground's normal), drawn 30 cm nearer the eye (more far off) so the ground
  // never cuts it. Its opacity and kind ride in the instance matrix's fourth row (an affine matrix's 0, 0, 0): the
  // opacity, then 0 a soft blob or 1-4 a scorch from that cell of the cumulus atlas (an irregular burnt blotch: a black
  // core, a brown rim). It fades as the ground under it does into the haze (OB_FOG: the haze package's fog; without it
  // three's own)
  const DECAL_VS = `${LOGV}#include <fog_pars_vertex>
varying vec2 vUv; varying float vO, vK;
void main() {
  vUv = position.xy * 2.0; vO = instanceMatrix[0][3]; vK = instanceMatrix[1][3];
  mat4 im = instanceMatrix; im[0][3] = 0.0; im[1][3] = 0.0;
  vec4 mvPosition = modelViewMatrix * im * vec4(position, 1.0);
  float d = max(length(mvPosition.xyz), 1e-3);
  gl_Position = projectionMatrix * vec4(mvPosition.xyz * (1.0 - min(0.5, (0.3 + 4e-4 * d) / d)), 1.0);
  #include <logdepthbuf_vertex>
  #include <fog_vertex>
}`;
  const DECAL_FS = `${LOGF}#include <fog_pars_fragment>
uniform sampler2D uMap;
varying vec2 vUv; varying float vO, vK;
void main() {
  #include <logdepthbuf_fragment>
  float r2 = dot(vUv, vUv); if (r2 > 1.0) discard;
  vec3 c = vec3(0.0); float a;
  if (vK < 0.5) a = vO * (1.0 - smoothstep(0.2, 1.0, r2)); // (dark right under it, gone 40 % past its footprint)
  else { float cell = floor(vK - 0.5); // (a whole number however the constant varying comes out: 0.9999999 would pick another cell)
    vec4 t = texture2D(uMap, (vec2(mod(cell, 2.0), floor(cell / 2.0)) + vUv * 0.5 + 0.5) * 0.5, 1.0); // (a mip level coarser: the lumps, not the cloud's finest wisps)
    a = vO * smoothstep(0.05, 0.5, t.a) * (1.0 - smoothstep(0.75, 1.0, r2)); c = mix(vec3(0.09, 0.06, 0.04), vec3(0.015, 0.012, 0.01), smoothstep(0.3, 0.8, t.a)); }
#ifdef OB_FOG
#ifdef GL_FRAGMENT_PRECISION_HIGH
  a *= 1.0 - obFog(fogDensity, length(vFogPos), dot(vFogPos, viewMatrix[1].xyz));
#else
  a *= 1.0 - obHaze();
#endif
#elif defined(USE_FOG) && defined(FOG_EXP2)
  a *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
#endif
  if (a < 0.004) discard;
  gl_FragColor = vec4(c, a);
  ${OUT}
}`;
  const SHEATH_FS = `${LOGF}uniform float uK, uT;
varying vec3 vN, vV; varying vec2 vUv;
void main() {
  #include <logdepthbuf_fragment>
  float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
  float along = vUv.y;
  float fl = 0.85 + 0.15 * sin(uT * 37.0 + along * 20.0);
  vec3 c = mix(vec3(1.0, 0.35, 0.08), vec3(1.0, 0.9, 0.7), smoothstep(0.5, 1.0, along));
  gl_FragColor = vec4(c * pow(f, 1.6) * smoothstep(0.0, 0.6, along) * uK * fl * 2.5, 1.0);
  ${OUT}
}`;

  // Condensation cone around a craft near Mach 1: dense where the shock meets the hull, wispy behind.
  const VAPOR_FS = `${LOGF}uniform float uK, uT;
varying vec3 vN, vV; varying vec2 vUv;
void main() {
  #include <logdepthbuf_fragment>
  float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
  float along = vUv.y; // 0 at the nose, 1 at the rim
  float streak = 0.8 + 0.2 * sin(vUv.x * 62.83 + uT * 9.0) * sin(vUv.x * 25.13 - uT * 5.0 + along * 6.0);
  float body = smoothstep(0.08, 0.8, along) * (1.0 - smoothstep(0.9, 1.0, along));
  float a = uK * (0.32 + 0.68 * pow(f, 1.1)) * body * streak;
  gl_FragColor = vec4(vec3(0.94, 0.97, 1.0), clamp(a, 0.0, 0.8));
  ${OUT}
}`;

  // ------------------------------------------------------------------ setup
  const S = {}; // scene objects
  const tmpV = () => new THREE.Vector3();
  let V1, V2, Q1, M1, M2, RAY, NDC, FRU, PV, SPH, envCube, envCam, envScene, envUni, envKey = '', envTime = -9;

  function init() {
    THREE = window.THREE;
    patchChunks(THREE); // (before any material compiles)
    canvas = document.getElementById('view3d');
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.id = 'view3d';
      canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;display:block';
      document.body.prepend(canvas);
    }
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.autoClear = false;
    renderer.localClippingEnabled = true; // (the planets: groundCut)
    maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); api.ready = false; api.failed = true; });
    V1 = tmpV(); V2 = tmpV(); Q1 = new THREE.Quaternion(); M1 = new THREE.Matrix4(); M2 = new THREE.Matrix4(); RAY = new THREE.Raycaster(); NDC = new THREE.Vector2();
    FRU = new THREE.Frustum(); PV = new THREE.Matrix4(); SPH = new THREE.Sphere();
    camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 5e12);
    bcam = new THREE.PerspectiveCamera(FOV, 1, 0.05, 2e4);
    spaceScene = new THREE.Scene(); spaceWorld = new THREE.Group(); spaceScene.add(spaceWorld);
    localScene = new THREE.Scene(); localWorld = new THREE.Group(); localScene.add(localWorld);
    localScene.fog = new THREE.FogExp2(0x000000, 0);
    high = Settings.high;
    initEnv();
    localScene.environment = envCube.texture;
    initSky();
    initBodies();
    initLocal();
    initTerrain();
    initSpaceCentre();
    initParticles();
    initDecals();
    initStudio();
    if (typeof Parts3D !== 'undefined') { Parts3D.envMap = api.envMap; Parts3D.init(THREE, renderer); }
    // the first flight frames drawn (and the first after a quality change) keep the effect meshes on show with nothing
    // in them, so their programs compile while loading, not at the first explosion (renderFlight counts it down)
    S.warm = 3;
    api.ready = true;
  }

  // Image-based lighting: a small sky (or studio) cube, filtered by three into a PMREM whenever it changes.
  function initEnv() {
    envCube = new THREE.WebGLCubeRenderTarget(64, { type: renderer.capabilities.isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType });
    envCam = new THREE.CubeCamera(0.1, 100, envCube);
    envScene = new THREE.Scene();
    envUni = { uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uGround: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunK: { value: 0 }, uFx: { value: 0 } };
    S.envS = new THREE.Color(); S.envG = new THREE.Color(); S.envH = new THREE.Color(); // (the flight's, every frame)
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: envUni, vertexShader: SKY_VS,
      fragmentShader: `uniform vec3 uZen, uHor, uGround, uSun; uniform float uSunK, uFx; varying vec3 vDir;
void main() { vec3 d = normalize(vDir); float e = d.y;
  vec3 c = e > 0.0 ? mix(uHor, uZen, pow(e, 0.6)) : mix(uHor, uGround, pow(min(-e * 3.0, 1.0), 0.6));
  c += vec3(1.0, 0.95, 0.85) * uSunK * pow(max(dot(d, uSun), 0.0), 64.0);
  c += uFx * (uHor * 0.25 * exp(-abs(e) * 30.0) + vec3(1.0, 0.95, 0.85) * uSunK * 0.06 * pow(max(dot(d, uSun), 0.0), 6.0));
  gl_FragColor = vec4(c, 1.0); }`,
    })));
    api.envMap = envCube.texture;
    skyLight();
  }
  // The sky light (the performance update): the rough surfaces that fill most of the screen in flight (the ground, trees,
  // rocks, houses, the props, debris) take their sky light from the env cube's own formula, worked out here on the CPU,
  // instead of two lookups in three's filtered cube a pixel (getIBLIrradiance, getIBLRadiance: 15-20% of a phone's
  // frame on the bench). The cube is zonal round two axes, the scene's up (the sky's gradient and its horizon line) and
  // the Sun (its glare and halo), so its irradiance to second order is a quadratic in n·up plus one in n·sun (Funk-Hecke:
  // E(t) = h0/4 + h1/2 t + 5 h2/16 P2(t), h_l = 2π ∫ f P_l). Rough radiance is the irradiance / π along the blurred
  // reflection, as three's roughest level is. Shiny things (craft, water, glass) keep the real cube
  function skyLight() {
    const U = S.skyL = { obUp: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] }, obSunC: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] }, obSunD: { value: new THREE.Vector3(0, 1, 0) } };
    S.skyHook = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.fragmentShader = sh.fragmentShader.replace('#include <envmap_physical_pars_fragment>', SKY_IBL);
    };
  }
  const SKY_IBL = `#ifdef USE_ENVMAP
uniform vec3 obUp[ 3 ], obSunC[ 3 ], obSunD;
vec3 obSky( const in vec3 n ) {
	float t = n.y, s = dot( n, obSunD );
	return max( obUp[ 0 ] + obUp[ 1 ] * t + obUp[ 2 ] * ( 1.5 * t * t - 0.5 ) + obSunC[ 0 ] + obSunC[ 1 ] * s + obSunC[ 2 ] * ( 1.5 * s * s - 0.5 ), 0.0 );
}
vec3 getIBLIrradiance( const in vec3 normal ) {
	return obSky( inverseTransformDirection( normal, viewMatrix ) ) * envMapIntensity;
}
vec3 getIBLRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness ) {
	vec3 reflectVec = normalize( mix( reflect( - viewDir, normal ), normal, roughness * roughness ) );
	return obSky( inverseTransformDirection( reflectVec, viewMatrix ) ) * ( envMapIntensity * RECIPROCAL_PI );
}
#endif`;
  // the sky light's coefficients for the cube as updateEnv just drew it (its fragment shader, initEnv, in JS)
  const SKYP = new Float64Array(3);
  function skyCoeffs() {
    const L = S.skyL;
    if (!L) return;
    const z = envUni.uZen.value, h = envUni.uHor.value, g = envUni.uGround.value, fx = envUni.uFx.value, sk = envUni.uSunK.value;
    // the gradient and the horizon line, round up: h_l = 2π ∫ c(t) P_l(t) dt, by the midpoint rule (the line is 2° wide)
    const N = 2048, hl = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let i = 0; i < N; i++) {
      const t = -1 + (2 * (i + 0.5)) / N, P = SKYP;
      P[0] = 1; P[1] = t; P[2] = 1.5 * t * t - 0.5;
      const w = t > 0 ? Math.pow(t, 0.6) : Math.pow(Math.min(-t * 3, 1), 0.6), lineK = fx * 0.25 * Math.exp(-Math.abs(t) * 30), o = t > 0 ? z : g;
      const r = h.r + (o.r - h.r) * w + h.r * lineK, gg = h.g + (o.g - h.g) * w + h.g * lineK, b = h.b + (o.b - h.b) * w + h.b * lineK;
      for (let l = 0; l < 3; l++) { hl[l * 3] += r * P[l]; hl[l * 3 + 1] += gg * P[l]; hl[l * 3 + 2] += b * P[l]; }
    }
    const dt = (2 / N) * 2 * Math.PI, E = [0.25, 0.5, 5 / 16];
    for (let l = 0; l < 3; l++) L.obUp.value[l].set(hl[l * 3] * dt * E[l], hl[l * 3 + 1] * dt * E[l], hl[l * 3 + 2] * dt * E[l]);
    // the Sun: k max(t, 0)^n for its glare (n 64) and halo (n 6), exactly: 2π ∫0..1 t^n P_l = 2π (1/(n+1), 1/(n+2), (3/(n+3) − 1/(n+1))/2)
    const I = (n) => [1 / (n + 1), 1 / (n + 2), (3 / (n + 3) - 1 / (n + 1)) / 2];
    const a = I(64), c = I(6), kA = sk, kC = fx * sk * 0.06;
    for (let l = 0; l < 3; l++) { const k = 2 * Math.PI * (kA * a[l] + kC * c[l]) * E[l]; L.obSunC.value[l].set(k, k * 0.95, k * 0.85); }
    L.obSunD.value.copy(envUni.uSun.value).normalize();
    L.snap = { zen: z.clone(), hor: h.clone(), ground: g.clone(), sun: envUni.uSun.value.clone(), sunK: sk, fx }; // (tests: the cube as drawn; renderFlight moves uZen on afterwards)
  }
  function updateEnv(zen, hor, ground, sun, sunK, key) {
    // only when the sky changed noticeably, and at most every 0.4 s
    if (!key && clock - envTime < 0.4) return;
    const k = key || zen.getHexString() + hor.getHexString() + ground.getHexString() + Math.round(sunK * 4) + Math.round(sun.x * 3) + Math.round(sun.y * 3);
    if (k === envKey) return;
    envKey = k; envTime = clock;
    envUni.uZen.value.copy(zen); envUni.uHor.value.copy(hor); envUni.uGround.value.copy(ground); envUni.uSun.value.copy(sun); envUni.uSunK.value = sunK;
    envUni.uFx.value = key === 'studio' ? 0 : 1; // (flight's reflections gain a bright horizon line and a soft halo round the Sun; the studio's cube stays as it was: c + 0·x)
    envCam.update(renderer, envScene);
    skyCoeffs();
  }

  function initSky() {
    const U = S.skyU = {
      uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uSunset: { value: new THREE.Color('#ff8a4a') }, uGlow: { value: new THREE.Color(1, 0.93, 0.8) },
      uUp: { value: new THREE.Vector3(0, 1, 0) }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uDip: { value: 0 }, uSunsetK: { value: 0 }, uGlare: { value: 0 }, uAlpha: { value: 1 },
      uNadir: { value: new THREE.Vector3(0, -1, 0) }, uKeep: { value: new THREE.Vector2(-2, 2) },
      uCi: { value: null }, uCiA: { value: 0 }, uCiC: { value: new THREE.Color() }, uCiE: { value: new THREE.Vector3(1, 0, 0) }, uCiN: { value: new THREE.Vector3(0, 0, -1) },
      uCiP: { value: new THREE.Vector2(9000, 1 / CIRRUS_TILE) }, uCiO: { value: new THREE.Vector4() }, // (cirrus: CLOUD_VS's neighbours, the clouds update)
    };
    U.uCi.value = new THREE.DataTexture(new Uint8Array(4), 1, 1); U.uCi.value.needsUpdate = true; // (none until it is baked with the puffs' atlas)
    const dome = new THREE.SphereGeometry(1000, 48, 24);
    S.sky = new THREE.Mesh(dome, new THREE.ShaderMaterial({ uniforms: U, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthTest: false, depthWrite: false }));
    S.sky.renderOrder = -10; S.sky.frustumCulled = false;
    S.haze = new THREE.Mesh(dome, new THREE.ShaderMaterial({ uniforms: Object.assign({}, U, { uAlpha: { value: 0 }, uKeep: { value: new THREE.Vector2(-2, 2) }, uCiA: { value: 0 } }), vertexShader: SKY_VS, fragmentShader: SKY_FS,
      side: THREE.BackSide, depthTest: false, depthWrite: false, transparent: true }));
    S.haze.renderOrder = 50; S.haze.frustumCulled = false;
    spaceScene.add(S.sky, S.haze);
    // stars at infinity, turning with the view; a third of them crowd a faint Milky Way band
    const rnd = mulberry32(11), n = 3000, pos = [], size = [], cl = [];
    const bn = new THREE.Vector3(0.25, 0.55, 0.8).normalize(), u = new THREE.Vector3(1, 0, 0).cross(bn).normalize(), w = bn.clone().cross(u), d = tmpV();
    for (let i = 0; i < n; i++) {
      if (i % 3 === 0) { const a = rnd() * TAU, off = (rnd() - 0.5) * 0.25; d.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(w, Math.sin(a)).addScaledVector(bn, off).normalize(); }
      else { const z = rnd() * 2 - 1, a = rnd() * TAU, r = Math.sqrt(1 - z * z); d.set(r * Math.cos(a), r * Math.sin(a), z); }
      pos.push(d.x * 1e5, d.y * 1e5, d.z * 1e5);
      const m = rnd() * rnd();
      size.push(0.9 + m * 2.6);
      const c = m > 0.7 ? [1, 0.9, 0.75] : m < 0.15 ? [0.75, 0.82, 1] : [0.92, 0.95, 1];
      const k = 0.35 + 0.65 * m;
      cl.push(c[0] * k, c[1] * k, c[2] * k);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    sg.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 1));
    sg.setAttribute('aCol', new THREE.Float32BufferAttribute(cl, 3));
    S.starU = { uAlpha: { value: 1 }, uPx: { value: 1 } };
    S.stars = new THREE.Points(sg, new THREE.ShaderMaterial({ uniforms: S.starU, vertexShader: STAR_VS, fragmentShader: STAR_FS, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false }));
    S.stars.renderOrder = -9; S.stars.frustumCulled = false;
    S.bandU = { uAlpha: { value: 1 }, uN: { value: bn }, uNadir: { value: new THREE.Vector3(0, 0, -1) }, uCut: { value: 2 } }; // (uNadir: in the far layer's frame)
    S.band = new THREE.Mesh(new THREE.SphereGeometry(9e4, 48, 24), new THREE.ShaderMaterial({ uniforms: S.bandU, vertexShader: SKY_VS, fragmentShader: BAND_FS,
      side: THREE.BackSide, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false }));
    S.band.renderOrder = -9.5; S.band.frustumCulled = false;
    spaceWorld.add(S.stars, S.band);
    // lights for the far layer: planets are lit by the Sun wherever the camera is
    S.sunS = new THREE.DirectionalLight(0xffffff, 3.1);
    S.ambS = new THREE.AmbientLight(0xffffff, 0.04);
    spaceScene.add(S.sunS, S.sunS.target, S.ambS);
  }

  // ------------------------------------------------------------------ planets
  // jobs: the maps being painted, a slice a frame. Earth's go first; another body's join the queue once it is
  // drawn bigger than a dot (updateBodies), so the worlds most players never get near cost nothing.
  const bodies = [], jobs = [], WAIT = {};
  // (the deadline of the job slice running now, runJobs; the planet and cloud maps' loops look at it every few dozen
  // pixels and give the frame back when it has passed, so a slice keeps to its few milliseconds on a slow phone too. A row
  // of the Earth's map took ~25 ms there, six times the slice. Outside runJobs (finishJob) it is never reached)
  let jobDue = Infinity;
  const jobLate = () => performance.now() > jobDue;
  function initBodies() {
    const geo = sphereGeo(160, 80);
    S.sphere = geo;
    const flatN = canvasTex(2, 2, (g) => { g.fillStyle = '#8080ff'; g.fillRect(0, 0, 2, 2); }, false);
    S.flatN = flatN;
    S.glowTex = canvasTex(256, 256, (g) => {
      const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
      gr.addColorStop(0, 'rgba(255,248,225,1)'); gr.addColorStop(0.1, 'rgba(255,230,170,0.55)'); gr.addColorStop(0.35, 'rgba(255,190,110,0.16)'); gr.addColorStop(1, 'rgba(255,160,80,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    });
    for (const b of BODIES) {
      const e = { b, ready: false };
      if (b.star) {
        e.sunU = { uMap: { value: sunTexture() }, uK: { value: 7 } };
        e.mesh = new THREE.Mesh(geo, smat({ uniforms: e.sunU, vertexShader: SUN_VS, fragmentShader: SUN_FS }));
        e.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: S.glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false, color: new THREE.Color(2.2, 1.9, 1.5) }));
        spaceWorld.add(e.glow);
        e.ready = true;
      } else {
        const ph = canvasTex(2, 1, (g) => { g.fillStyle = b.colors.map; g.fillRect(0, 0, 2, 1); });
        e.mat = new THREE.MeshStandardMaterial({ map: ph, normalMap: flatN, roughness: 1, metalness: 0 });
        if (b.ocean) e.mat.roughnessMap = canvasTex(2, 1, (g) => { g.fillStyle = '#fff'; g.fillRect(0, 0, 2, 1); }, false);
        e.clip = new THREE.Plane(new THREE.Vector3(0, 0, 1), 1e30); // (groundCut: what the ground hides of it, when we're on it)
        e.mat.clippingPlanes = [e.clip];
        e.mesh = new THREE.Mesh(geo, e.mat);
        e.job = bodyJob(e);
        if (b === EARTH) { jobs.push(e.job); e.queued = true; e.job.lazy = true; } // (wanted soon, not yet: updateBodies)
      }
      e.mesh.scale.setScalar(b.radius);
      e.mesh.matrixAutoUpdate = true;
      spaceWorld.add(e.mesh);
      if (b.atmoHeight) {
        const hc = b.colors.halo.split(',').map((x) => +x);
        e.atmU = { uCam: { value: tmpV() }, uSun: { value: tmpV() }, uCol: { value: new THREE.Color().setRGB(hc[0] / 255, hc[1] / 255, hc[2] / 255, THREE.SRGBColorSpace) }, uR0: { value: 0 }, uK: { value: 1 } };
        e.atm = new THREE.Mesh(geo, smat({ uniforms: e.atmU, vertexShader: ATM_VS, fragmentShader: ATM_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
        e.atmR = b.radius + b.atmoHeight * 1.6;
        e.atmU.uR0.value = b.radius / e.atmR;
        e.atm.scale.setScalar(e.atmR);
        e.atm.renderOrder = 2;
        spaceWorld.add(e.atm);
      }
      if (b.clouds || b.haze) {
        // Earth: a drifting cloud layer; hazy worlds: their cloud deck (the planet map) over the surface
        e.deckAlt = b.clouds ? 5000 : b.atmoHeight * 0.75;
        e.deckMat = new THREE.MeshStandardMaterial({ map: b.clouds ? canvasTex(2, 1, (g) => { g.fillStyle = 'rgba(255,255,255,0)'; g.fillRect(0, 0, 2, 1); }) : e.mat.map,
          transparent: true, depthWrite: false, roughness: 1, metalness: 0 });
        e.deck = new THREE.Mesh(geo, e.deckMat);
        e.deck.scale.setScalar(b.radius + e.deckAlt);
        e.deck.renderOrder = 1;
        spaceWorld.add(e.deck);
        if (b.clouds) { e.cloudJob = cloudJob(e); e.cloudJob.lazy = true; jobs.push(e.cloudJob); } // (the deck shows from high up: updateBodies)
      }
      bodies.push(e);
    }
    // far planets as dots once they shrink below a few pixels
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(BODIES.length * 3), 3));
    g.setAttribute('aSize', new THREE.Float32BufferAttribute(new Float32Array(BODIES.length), 1));
    g.setAttribute('aCol', new THREE.Float32BufferAttribute(new Float32Array(BODIES.length * 3), 3));
    S.dotU = { uScale: { value: 1 }, uMin: { value: 0 }, uAlpha: { value: 1 } };
    S.dots = new THREE.Points(g, smat({ uniforms: S.dotU, vertexShader: GLOW_VS, fragmentShader: GLOW_FS, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    S.dots.frustumCulled = false;
    spaceWorld.add(S.dots);
  }
  function sunTexture() {
    return canvasTex(512, 256, (g, w, h) => {
      const im = g.createImageData(w, h);
      for (let y = 0; y < h; y++) {
        const lat = Math.PI / 2 - ((y + 0.5) / h) * Math.PI, cl = Math.cos(lat);
        for (let x = 0; x < w; x++) {
          const lon = ((x + 0.5) / w) * TAU, px = cl * Math.cos(lon), py = cl * Math.sin(lon), pz = Math.sin(lat);
          const n = fbm3(px * 24, py * 24, pz * 24, 3, 5) * 0.5 + fbm3(px * 5, py * 5, pz * 5, 2, 9) * 0.5;
          const spot = smoothstep(0.28, 0.4, fbm3(px * 4 + 9, py * 4, pz * 4, 2, 21)) * (1 - smoothstep(0.2, 0.5, Math.abs(Math.abs(lat) - 0.3)));
          const k = clamp(0.85 + n * 0.5 - spot * 0.6, 0, 1.2), i = (y * w + x) * 4;
          im.data[i] = 255 * Math.min(1, k * 1.05); im.data[i + 1] = 255 * clamp(k * 0.78, 0, 1); im.data[i + 2] = 255 * clamp(k * 0.42, 0, 1); im.data[i + 3] = 255;
        }
      }
      g.putImageData(im, 0, 0);
    });
  }
  // Planet maps are painted from the same terrain field as the near-surface mesh, a few rows per frame.
  // lo: a quick map 2^lo times narrower (1/4^lo of the work) for a world that has to show at once, its full maps following
  // a slice a frame (updateBodies). The first flight used to paint the whole Earth in one frame: 10 s on a slowed phone
  function* bodyJob(e, lo = 0) {
    while (e.b === EARTH && Terrain.earthMap.state === 'loading') yield WAIT; // paint the real Earth once it has loaded
    const b = e.b, c = cfgOf(b);
    const TF = (c.mapped ? 2048 : b.radius >= 50000 ? 1024 : 512) >> (Settings.high ? 0 : 1), TW = lo ? Math.max(64, TF >> lo) : TF, TH = TW / 2, no = c.k.length;
    const G = grid(TW, 1, no), hs = new Float32Array(TW * TH), dk = new Float32Array(TW * TH), ns = new Float32Array(TW * TH), cs = new Float32Array(TW * TH);
    const lk = c.mapped ? new Float32Array(TW * TH) : null; // lakes
    const cell = (TAU * c.R) / TW;
    for (let i = 0; i < TW; i++) { setCol(c, G, i, ((i + 0.5) / TW) * TAU, cell); if ((i & 255) === 255 && jobLate()) yield; }
    yield;
    // (the continents' heights on the rows either side of a band of SUB rows: slot 0 the band's top, 1 its bottom. The next
    // band's top is this one's bottom, so it is moved up, not worked out again: on the real Earth's map (SUB 1) that halved
    // the work at each row's end: two rows of the map's lookups (2049 each), 1-3 ms here and 3-4 ms on a 4× slowed CPU, that
    // ran without a look at the slice's time and overran it by that much (test/browser/graphics.mjs's 4 ms slice). Now they
    // look at it every 64 lookups, as the pixels do every 32)
    const SUB = c.mapped ? 1 : 4, sw = TW / SUB + 1, sub = new Float32Array(sw * 2);
    let prevRow = -1;
    function* fillSub(ry, slot) {
      const phi = Math.PI / 2 - ((Math.min(ry * SUB, TH - 1) + 0.5) / TH) * Math.PI;
      for (let k = 0; k < sw; k++) {
        sub[slot * sw + k] = contAt(c, ((Math.min(k * SUB, TW) + 0.5) / TW) * TAU, phi);
        if ((k & 63) === 63 && jobLate()) yield;
      }
    }
    for (let y = 0; y < TH; y++) {
      const ry = Math.floor(y / SUB);
      if (ry !== prevRow) {
        if (prevRow >= 0 && ry === prevRow + 1) sub.copyWithin(0, sw, 2 * sw); else yield* fillSub(ry, 0);
        yield* fillSub(ry + 1, 1); prevRow = ry; yield;
      }
      const ty = (y - ry * SUB) / SUB, phi = Math.PI / 2 - ((y + 0.5) / TH) * Math.PI;
      setRow(c, G, 0, phi * c.R, cell);
      for (let x = 0; x < TW; x++) {
        const kx = Math.floor(x / SUB), tx = (x - kx * SUB) / SUB;
        const cont = lerp(lerp(sub[kx], sub[kx + 1], tx), lerp(sub[sw + kx], sub[sw + kx + 1], tx), ty);
        const i = y * TW + x;
        hs[i] = height(c, G, x, 0, cont); dk[i] = Terrain.dark(); cs[i] = cont;
        if (lk) lk[i] = Terrain.water.pres;
        ns[i] = vnoise2((x / TW) * 64, (y / TH) * 32, 64, c.seed + 5) * 0.65 + vnoise2((x / TW) * 256, (y / TH) * 128, 256, c.seed + 6) * 0.35;
        if ((x & 31) === 31 && jobLate()) yield;
      }
    }
    const cv = document.createElement('canvas'); cv.width = TW; cv.height = TH;
    const nv = document.createElement('canvas'); nv.width = TW; nv.height = TH;
    // (the pixels go into each canvas a band of BAND rows at a time, painted into one band's image and put as it fills: the
    // whole map's four images were 32 MB to make and four puts at the end that took 20-25 ms in one step on the full Earth)
    const BAND = 64, g = cv.getContext('2d'), gn = nv.getContext('2d'), im = g.createImageData(TW, BAND), imn = gn.createImageData(TW, BAND);
    let rv = null, imr = null, lv = null, iml = null;
    if (b.ocean) { rv = document.createElement('canvas'); rv.width = TW; rv.height = TH; imr = rv.getContext('2d').createImageData(TW, BAND); }
    if (c.mapped && Terrain.earthMap.night) { lv = document.createElement('canvas'); lv.width = TW; lv.height = TH; iml = lv.getContext('2d').createImageData(TW, BAND); }
    const puts = [[g, im], [gn, imn]];
    if (imr) puts.push([rv.getContext('2d'), imr]);
    if (iml) puts.push([lv.getContext('2d'), iml]);
    const out = [0, 0, 0], k = c.relief;
    for (let y = 0; y < TH; y++) {
      const lat = Math.PI / 2 - ((y + 0.5) / TH) * Math.PI, dxm = cell * Math.max(Math.cos(lat), 0.02), dym = (Math.PI * c.R) / TH, yb = y % BAND;
      for (let x = 0; x < TW; x++) {
        const i = y * TW + x, h = hs[i], i4 = (yb * TW + x) * 4;
        if (c.mapped) bioAt(((x + 0.5) / TW) * TAU, lat * c.R);
        paint(c, h, ns[i], cs[i], dk[i], 0, lat, true, out);
        if (lk && lk[i] > 0.05) mixC(out, LAKE_D, lk[i] * 0.85, out);
        if (iml) { const v = 255 * Math.pow(clamp((Terrain.nightAt(((x + 0.5) / TW) * TAU, lat * c.R) - 0.1) / 0.6, 0, 1), 1.3); iml.data[i4] = iml.data[i4 + 1] = iml.data[i4 + 2] = v; iml.data[i4 + 3] = 255; }
        im.data[i4] = out[0]; im.data[i4 + 1] = out[1]; im.data[i4 + 2] = out[2]; im.data[i4 + 3] = 255;
        const sea = b.ocean && h < 0;
        const hx = (q) => (b.ocean ? Math.max(0, q) : q);
        const gx = sea ? 0 : (hx(hs[y * TW + ((x + 1) % TW)]) - hx(hs[y * TW + ((x + TW - 1) % TW)])) / (2 * dxm) * k;
        const gy = sea ? 0 : (hx(hs[Math.max(0, y - 1) * TW + x]) - hx(hs[Math.min(TH - 1, y + 1) * TW + x])) / (2 * dym) * k;
        const l = Math.hypot(gx, gy, 1);
        imn.data[i4] = (-gx / l * 0.5 + 0.5) * 255; imn.data[i4 + 1] = (-gy / l * 0.5 + 0.5) * 255; imn.data[i4 + 2] = (0.5 / l + 0.5) * 255; imn.data[i4 + 3] = 255;
        if (imr) { const r = c.mapped ? lerp(90, 255, smoothstep(-5, 5, h)) : sea ? 90 : 255; imr.data[i4] = imr.data[i4 + 1] = imr.data[i4 + 2] = r; imr.data[i4 + 3] = 255; }
        if ((x & 63) === 63 && jobLate()) yield;
      }
      if (yb === BAND - 1 || y === TH - 1) for (const [q, d] of puts) { q.putImageData(d, 0, y - yb, 0, 0, TW, yb + 1); if (jobLate()) yield; } // (the band filled: into its canvas)
      if ((y & 15) === 15) yield;
    }
    const old = [e.mat.map, e.mat.normalMap !== S.flatN ? e.mat.normalMap : null, e.mat.roughnessMap];
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = maxAniso;
    e.mat.map = tex;
    e.mat.normalMap = new THREE.CanvasTexture(nv);
    if (imr) e.mat.roughnessMap = new THREE.CanvasTexture(rv);
    if (iml) { // city lights on the night side
      const nt = new THREE.CanvasTexture(lv);
      nt.colorSpace = THREE.SRGBColorSpace;
      e.mat.emissiveMap = nt; e.mat.emissive.setRGB(1, 0.78, 0.5); e.mat.emissiveIntensity = 1.3;
      e.sunV = new THREE.Vector3(1, 0, 0);
      const U = { value: e.sunV };
      e.mat.onBeforeCompile = (sh) => {
        sh.uniforms.uSunV = U;
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uSunV;')
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= smoothstep(0.06, -0.2, dot(normal, uSunV));');
      };
      e.mat.needsUpdate = true;
    }
    if (e.deckMat && !b.clouds) e.deckMat.map = tex;
    for (const t of old) if (t && t !== e.mat.map && t !== e.mat.roughnessMap) t.dispose();
    if (lo) e.lo = true; else e.ready = true;
  }
  function* cloudJob(e) {
    const TW = Settings.high ? 1024 : 512, TH = TW / 2, cv = document.createElement('canvas');
    cv.width = TW; cv.height = TH;
    const g = cv.getContext('2d'), im = g.createImageData(TW, TH);
    for (let y = 0; y < TH; y++) {
      const lat = Math.PI / 2 - ((y + 0.5) / TH) * Math.PI, cl = Math.cos(lat), band = 0.12 * Math.cos(lat * 6) - 0.05;
      for (let x = 0; x < TW; x++) {
        const lon = ((x + 0.5) / TW) * TAU, px = cl * Math.cos(lon), py = cl * Math.sin(lon), pz = Math.sin(lat);
        const n = fbm3(px * 5 + 3, py * 5, pz * 9, 5, 77) + band + 0.08 * fbm3(px * 30, py * 30, pz * 30, 2, 78);
        const a = smoothstep(0.02, 0.32, n), i = (y * TW + x) * 4;
        im.data[i] = im.data[i + 1] = im.data[i + 2] = 255 - 30 * (1 - a); im.data[i + 3] = 235 * a;
        if ((x & 31) === 31 && jobLate()) yield;
      }
      if ((y & 7) === 7) yield;
    }
    g.putImageData(im, 0, 0);
    const old = e.deckMat.map, t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    e.deckMat.map = t;
    old.dispose();
  }
  // (a job waiting for something, Earth's for its map, goes to the back of the queue)
  // Lazy jobs (a world's maps nobody sees yet: the other worlds painted ahead of need, the Earth's own map and cloud deck
  // while the ground hides all but its rim) get 1 ms a frame (0.6 on Low) while nothing more urgent waits; the rest ms.
  // A phone spent 4 ms of every frame painting planets for the first minute of a flight. (Measuring and the tests,
  // bench.pin: every job at full speed, as before)
  function runJobs(ms) {
    if (!jobs.length) { const e = bodies.find((q) => !q.ready && !q.queued && q.job); if (e) { jobs.push(e.job); e.queued = true; e.job.lazy = true; } } // idle: the other worlds, one at a time, after Earth's
    if (!jobs.length) return;
    const u = jobs.findIndex((j) => !j.lazy);
    if (u > 0) jobs.unshift(jobs.splice(u, 1)[0]);
    else if (u < 0 && !api.bench.pin) ms = Math.min(ms, Settings.high ? 1 : 0.6);
    const t0 = performance.now();
    jobDue = t0 + ms;
    for (let idle = 0; jobs.length && idle < jobs.length && performance.now() - t0 < ms;) {
      const r = jobs[0].next();
      if (r.done) { jobs.shift(); idle = 0; } else if (r.value === WAIT) { jobs.push(jobs.shift()); idle++; } else idle = 0;
    }
    jobDue = Infinity;
  }
  // all at once (queued or not), unless it has to wait
  function finishJob(j) {
    for (let r = j.next(); !r.done; r = j.next()) if (r.value === WAIT) return;
    const i = jobs.indexOf(j);
    if (i >= 0) jobs.splice(i, 1);
  }

  // ------------------------------------------------------------------ the local layer: lights, terrain, scenery
  function initLocal() {
    S.sun = new THREE.DirectionalLight(0xffffff, 3);
    S.sun.castShadow = Settings.high;
    S.sun.shadow.mapSize.set(2048, 2048);
    S.sun.shadow.bias = -0.0004; S.sun.shadow.normalBias = 0.03;
    S.sunV = new THREE.Vector3(0, 1, 0); // the Sun's direction this frame (renderFlight; sunDir there is a shared temporary)
    for (const k of ['c', 'x', 'y', 'z', 'f', 'a', 'o']) SB[k] = new THREE.Vector3(); // (the shadow box and the stand-ins' state: shadowProxies; f, a, o renderFlight's own)
    for (const k of ['c', 'ax', 'az', 'lc', 'lx', 'ly', 'lz']) PX[k] = new THREE.Vector3();
    PX.inv = new THREE.Matrix4();
    S.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
    S.engine = new THREE.PointLight(0xff9a4a, 0, 80, 2);
    localScene.add(S.sun, S.sun.target, S.hemi);
    localWorld.add(S.engine);
    // reentry plasma: a glowing, stretched shell around the leading end
    const sg = new THREE.SphereGeometry(1, 24, 16, 0, TAU, 0, Math.PI);
    S.sheathU = { uK: { value: 0 }, uT: { value: 0 } };
    S.sheath = new THREE.Mesh(sg, smat({ uniforms: S.sheathU, vertexShader: SUN_VS, fragmentShader: SHEATH_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    S.sheath.visible = false;
    localWorld.add(S.sheath);
    // the sound-barrier vapour cone: a bell, nose forwards (+y), open towards the tail
    S.vaporU = { uK: { value: 0 }, uT: { value: 0 } };
    const bell = [];
    for (let i = 0; i <= 16; i++) { const t = i / 16; bell.push(new THREE.Vector2(0.02 + 0.98 * Math.pow(t, 0.55), 0.5 - t)); } // nose to rim
    S.vapor = new THREE.Mesh(new THREE.LatheGeometry(bell, 48), smat({ uniforms: S.vaporU, vertexShader: SUN_VS, fragmentShader: VAPOR_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    S.vapor.visible = false; S.vapor.renderOrder = 4; S.vaporK = 0;
    localWorld.add(S.vapor);
    // glowing point lights (runway edge lights, beacons)
    S.glowU = { uScale: { value: 1 }, uMin: { value: 1.5 }, uAlpha: { value: 0 } };
    S.blinkU = { uScale: S.glowU.uScale, uMin: { value: 2 }, uAlpha: { value: 0 } };
  }

  // The terrain patch on show, and a second one built behind it a few milliseconds a frame (patchJob) and
  // swapped in when it is ready, so moving fast never stalls a frame for a whole rebuild. terr: what they share.
  const terr = {};
  let patch = {}, patchB = {}, pjob = null, pjobMs = 0, pjobSlice = 0;
  function initTerrain() {
    const det = noiseMaps(256, 24, 4, 208, 255, 6, 3);
    // (the ground's normal map trilinear only: its grain fades far off anyway (holeHook), and the anisotropic taps it
    // spent on grazing ground pay for the 48 m variation's sample on High; the colour map keeps its anisotropy)
    det.nrm.anisotropy = 1;
    const rip = noiseMaps(256, 16, 3, 255, 255, 3.5, 9);
    rip.nrm.repeat.set(0.25, 0.25); // (a 48 m tile: the ripple map's 16 cells make ~3 m ripples)
    rip.nrm.anisotropy = 1; // (trilinear only: the ripples calm far off anyway, and a grazing sea would take up to 8 taps a sample)
    S.waterN = rip.nrm; S.waterT = 0;
    terr.mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: det.map, normalMap: det.nrm, normalScale: new THREE.Vector2(0.7, 0.7), roughness: 0.95, metalness: 0 });
    // cities glow at night: aNight (per vertex) times uNight (how dark it is)
    terr.nightU = { value: 0 };
    terr.nightHook = (sh) => {
      sh.uniforms.uNight = terr.nightU;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aNight;\nvarying float vNight;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvNight = aNight;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;\nvarying float vNight;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.66, 0.32) * vNight * uNight;');
    };
    // ...and where an arena's own ground is drawn (arenaBand), the patch is cut away: a rectangle in its UVs (u0, v0, u1,
    // v1; none while it is (1, 1, 0, 0))
    terr.holeU = { value: new THREE.Vector4(1, 1, 0, 0) };
    // ...and a second rectangle where the near ground is drawn round the craft (nearCommit; none while (1, 1, 0, 0))
    terr.holeU2 = { value: new THREE.Vector4(1, 1, 0, 0) };
    // (one hook for the patch, the arena's own ground and the near ground, each with its own cuts: the same shader, so one
    // program. The near ground is cut where the arena's ground is drawn, the arena's ground nowhere)
    terr.noHole = () => ({ value: new THREE.Vector4(1, 1, 0, 0) });
    terr.holeHook = (U, U2 = terr.noHole()) => (sh) => {
      S.skyHook(sh); // (the sky light, skyLight)
      terr.nightHook(sh);
      sh.uniforms.uHole = U; sh.uniforms.uHole2 = U2;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vHole;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvHole = uv;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 uHole, uHole2;\nvarying vec2 vHole;')
        .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n\tif ((vHole.x > uHole.x && vHole.x < uHole.z && vHole.y > uHole.y && vHole.y < uHole.w) || (vHole.x > uHole2.x && vHole.x < uHole2.z && vHole.y > uHole2.y && vHole.y < uHole2.w)) discard;')
        // less tiling (High): the detail map again at a quarter of its scale (a 48 m repeat), turned 90° and moved off its
        // own grain, darkening and lightening the ground (WebGL 2: at the mip level its footprint picks, without the
        // anisotropic taps a second grazing sample would cost: most of its price on the bench); no far shimmer (both): the normal map's grain fades from
        // 80 m to a quarter by 700 m (spec-graphics §10.3; in this one hook, so the patch and the arena's ground keep one
        // program; heights untouched)
        .replace('#include <map_fragment>', `#include <map_fragment>
#ifdef OB_HI
\tvec2 obVq = vec2( - vMapUv.y, vMapUv.x ) * 0.25 + vec2( 0.37, 0.61 );
#if __VERSION__ >= 300
\tvec2 obVt = obVq * vec2( textureSize( map, 0 ) ), obVx = dFdx( obVt ), obVy = dFdy( obVt );
\tfloat obV = textureLod( map, obVq, 0.5 * log2( max( max( dot( obVx, obVx ), dot( obVy, obVy ) ), 1e-8 ) ) ).g;
#else
\tfloat obV = texture2D( map, obVq ).g;
#endif
\tdiffuseColor.rgb *= mix( 1.0, obV * 1.22, 0.55 );
#endif`)
        .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;',
          'mapN.xy *= normalScale * ( 1.0 - 0.75 * smoothstep( 80.0, 700.0, length( vViewPosition ) ) );'));
    };
    terr.mat.onBeforeCompile = terr.holeHook(terr.holeU, terr.holeU2);
    if (Settings.high) terr.mat.defines.OB_HI = ''; // (the 48 m variation: High only; the arena's material copies it, applyQuality flips both)
    terr.oceanMat = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: 0.08, metalness: 0.1, normalMap: rip.nrm, normalScale: new THREE.Vector2(0.45, 0.45), envMapIntensity: 1.2 });
    // Moving water (spec-graphics §7): the sea, lakes and rivers share the ground's UVs (allocSlot), so the ripple map
    // drifts across them (its offset, renderFlight); on High a second set 16 m across, turned 90°, drifts the other way
    // over it (uWaveB); far off the ripples calm down (no glitter shimmer) and the surface roughens, so the Sun's path
    // widens towards the horizon. Foam and depth stay in the vertex colours
    S.waveB = { value: new THREE.Vector2() };
    S.veil0 = { value: new THREE.Vector4() }; // (the water's own veil uniform: unused, OB_VEIL off)
    // [WP2] the ocean cut away under the swell near a ship (updateSwell): a rectangle in the patch's UVs, none while it is
    // (1, 1, 0, 0); only where the water is the sea's (a vertex at sea level, uSeaR from the planet's centre)
    S.seaHole = { value: new THREE.Vector4(1, 1, 0, 0) }; S.seaR = { value: EARTH.radius };
    if (Settings.high) terr.oceanMat.defines.OB_HI = '';
    terr.oceanMat.onBeforeCompile = waterHook;
    // Water with depth (waterHook, OB_DEEP): the water takes the light from the ground under it by how much of it the eye
    // looks through, so the floor shows through clear shallows and deep water is the water's own colour; Fresnel makes
    // it a mirror at a glance; surf foam and a line where it meets the shore. On a three.js whose chunks aren't r159's the
    // water is drawn as before (patchJob then puts its alpha in its colours, as it did)
    S.deepW = deepOK();
    if (S.deepW) terr.oceanMat.defines.OB_DEEP = '';
    else warnOnce('deep', 'three.js\'s chunks aren\'t r159\'s: the water is drawn without its depth');
    // [WP15] the sea's looks (OB_SEA: the waves everywhere at sea, whitecaps, the sea state; seaFrame) on the ocean; lakes
    // and rivers keep the water as it was, the very program (terr.lakeMat: the ocean's defines but OB_SEA), so an inland
    // scene draws them to the bit and at the same cost
    terr.lakeMat = terr.oceanMat;
    if (S.deepW && swellOK()) {
      terr.lakeMat = terr.oceanMat.clone(); terr.lakeMat.onBeforeCompile = waterHook; terr.lakeMat.defines = { ...terr.oceanMat.defines };
      terr.oceanMat.defines.OB_SEA = '';
    }
    for (const P of [patch, patchB]) { P.frame = new THREE.Group(); P.frame.visible = false; localWorld.add(P.frame); }
    allocPatch();
    // scenery: trees (Earth) and rocks, placed per grid cell around the craft
    const tr = new Batch(), trunk = col('#5a4130'), leaf = col('#ffffff');
    tr.geo(new THREE.CylinderGeometry(0.18, 0.3, 2.4, 6), 0, 1.2, 0, trunk);
    tr.geo(new THREE.ConeGeometry(2, 4.2, 8), 0, 3.6, 0, leaf).geo(new THREE.ConeGeometry(1.55, 3.6, 8), 0, 5.6, 0, leaf).geo(new THREE.ConeGeometry(1, 3, 8), 0, 7.4, 0, leaf);
    const br = new Batch();
    br.geo(new THREE.CylinderGeometry(0.22, 0.36, 3.4, 6), 0, 1.7, 0, trunk);
    br.geo(new THREE.IcosahedronGeometry(2.4, 1), 0, 4.8, 0, leaf, 0, 0, 0, 1, 0.85, 1).geo(new THREE.IcosahedronGeometry(1.7, 1), 1.1, 5.9, 0.4, leaf).geo(new THREE.IcosahedronGeometry(1.6, 1), -0.9, 5.6, -0.7, leaf);
    const smat2 = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, flatShading: true });
    smat2.onBeforeCompile = S.skyHook; // (the sky light: these rough things, rocks, houses and roofs below too)
    const rock = new THREE.IcosahedronGeometry(1, 1), rp = rock.attributes.position;
    for (let i = 0; i < rp.count; i++) {
      V1.fromBufferAttribute(rp, i);
      const k = 0.75 + 0.5 * hashI(Math.round(V1.x * 100), Math.round(V1.y * 100) + Math.round(V1.z * 1e4), 3);
      rp.setXYZ(i, V1.x * k, V1.y * k * 0.7, V1.z * k);
    }
    rock.computeVertexNormals();
    // far trees: one low-poly crown each (a few pixels tall out there; the detailed ones cost ~10x more)
    const trF = new Batch().geo(new THREE.ConeGeometry(2.1, 7.6, 6), 0, 4.6, 0, leaf);
    const brF = new Batch().geo(new THREE.IcosahedronGeometry(2.7, 0), 0, 5, 0, leaf, 0, 0, 0, 1, 0.9, 1);
    const inst = (g) => { const m = new THREE.InstancedMesh(g, smat2, 7000); m.count = 0; m.frustumCulled = false; return m; };
    const gTrees = [aoBake(tr.build(), AO.con, trunk), aoBake(br.build(), AO.brd, trunk)], gFar = [aoBake(trF.build(), AO.con, trunk), aoBake(brF.build(), AO.brd, trunk)]; // (baked darkening: aoBake)
    const rockMat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, flatShading: true, vertexColors: true });
    rockMat.onBeforeCompile = S.skyHook;
    aoBake(rock, AO.stone);
    // villages (walls and roofs) and boats at sea, on Earth
    const unit = aoBake(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), AO.wall);
    const pyr = new THREE.ConeGeometry(0.75, 1, 4); pyr.rotateY(Math.PI / 4); pyr.translate(0, 0.5, 0); aoBake(pyr, AO.pyr);
    // half the sky light: shaded walls lit by the blue sky alone turned whole cities blue
    const hmat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, envMapIntensity: 0.5, vertexColors: true });
    const roofMat = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, flatShading: true, envMapIntensity: 0.6, vertexColors: true });
    hmat.onBeforeCompile = roofMat.onBeforeCompile = S.skyHook;
    const boatG = boatGeo(), boatMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0 });
    S.cityU = { uScale: { value: 1 }, uMin: { value: 1.6 }, uAlpha: { value: 0 } };
    const lightMat = smat({ uniforms: S.cityU, vertexShader: GLOW_VS, fragmentShader: GLOW_FS, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    // two sets, like the terrain: the scenery on show and the next one, filled a slice a frame (sceneryJob)
    const mkSet = () => {
      const set = { trees: gTrees.map(inst), treesFar: gFar.map(inst), frame: new THREE.Group(), b: null, a0: 0, z0: 0, rad: 0 };
      set.rocks = new THREE.InstancedMesh(rock, rockMat, 5000);
      set.rocks.count = 0; set.rocks.frustumCulled = false; set.rocks.receiveShadow = true;
      set.walls = new THREE.InstancedMesh(unit, hmat, 7000); set.roofs = new THREE.InstancedMesh(pyr, roofMat, 7000);
      set.boats = new THREE.InstancedMesh(boatG, boatMat, 200);
      // the buildings and boats cast no shadow themselves: their stand-ins below do, holding only the ones the Sun's
      // shadow box can reach (shadowProxies), a few dozen of a town's thousands
      for (const m of [set.walls, set.roofs, set.boats]) { m.count = 0; m.frustumCulled = false; m.castShadow = false; m.receiveShadow = true; }
      set.wallsS = shadowProxy(unit, hmat, 256); set.roofsS = shadowProxy(pyr, roofMat, 256); set.boatsS = shadowProxy(boatG, boatMat, 32);
      set.casts = [[set.walls, set.wallsS], [set.roofs, set.roofsS], [set.boats, set.boatsS]]; set.sph = [null, null, null];
      set.ver = 0; set.sphVer = -1; // (ver: bumped each time the set is filled, so the stand-ins are chosen again; sph: the instances' spheres)
      // city lights: a glowing point on many buildings at night
      const cg = new THREE.BufferGeometry(), CL = 7000;
      cg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CL * 3), 3).setUsage(THREE.DynamicDrawUsage));
      cg.setAttribute('aCol', new THREE.BufferAttribute(new Float32Array(CL * 3), 3).setUsage(THREE.DynamicDrawUsage));
      cg.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(CL), 1).setUsage(THREE.DynamicDrawUsage));
      cg.setDrawRange(0, 0);
      set.cityLights = new THREE.Points(cg, lightMat);
      set.cityLights.frustumCulled = false;
      set.frame.add(set.trees[0], set.trees[1], set.treesFar[0], set.treesFar[1], set.rocks, set.walls, set.roofs, set.boats, set.cityLights, set.wallsS, set.roofsS, set.boatsS);
      set.frame.visible = false;
      localWorld.add(set.frame);
      return set;
    };
    S.scen = [mkSet(), mkSet()];
    S.scenery = { dirty: true, job: null, ms: 0, slice: 0 };
    // cumulus puffs (CLOUD_VS): one draw of octagons (a square's corners cut: 17 % fewer pixels; a corner in the middle too,
    // where the cloud's face is nearest the eye, for the light worked out at the corners), their rows interleaved in
    // one buffer that sortPuffs fills far to near. uMap: the smoke's and the decals' atlas (cloudAtlas), uAtlas the puffs'
    S.cloudU = { uMap: { value: cloudAtlas() }, uAtlas: { value: null }, uSunQ: { value: new THREE.Vector3(0, 1, 0) }, uSunC: { value: new THREE.Color() },
      uAmb: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] }, uLod: { value: new THREE.Vector4() }, uDet: { value: 0 }, uFar: { value: new THREE.Vector2() }, uNight: { value: new THREE.Vector3() }, uNw: { value: 1 }, uCi: { value: S.skyU.uCi.value }, uMid: { value: new THREE.Vector4(1, 0, 1, 0) }, uK: { value: new THREE.Vector4(...CLOUD_K) },
      uFogC: { value: new THREE.Color() }, uFogD: { value: 0 },
      fogH: { value: FOGX.h }, fogSunV: { value: FOGX.sun }, fogSunH: { value: FOGX.sunH }, fogSunset: { value: FOGX.sunset }, fogGlow: { value: FOGX.glow } }; // (the haze's shared arrays: patchFog)
    const og = new THREE.InstancedBufferGeometry(), ov = [0, 0, 0], ou = [0.5, 0.5], oi = [], orad = 0.5 / Math.cos(Math.PI / 8);
    for (let k = 0; k < 8; k++) { const a = Math.PI / 8 + (k * Math.PI) / 4, x = orad * Math.cos(a), y = orad * Math.sin(a); ov.push(x, y, 0); ou.push(x + 0.5, y + 0.5); oi.push(0, 1 + k, 1 + ((k + 1) & 7)); }
    og.setIndex(oi); og.setAttribute('position', new THREE.Float32BufferAttribute(ov, 3)); og.setAttribute('uv', new THREE.Float32BufferAttribute(ou, 2));
    S.puffBuf = new THREE.InstancedInterleavedBuffer(new Float32Array(CLOUD_MAX * 16), 16).setUsage(THREE.DynamicDrawUsage);
    ['aP', 'aC', 'aD', 'aE'].forEach((k, i) => og.setAttribute(k, new THREE.InterleavedBufferAttribute(S.puffBuf, 4, i * 4)));
    og.instanceCount = 0;
    S.puffs = new THREE.Mesh(og, smat({ uniforms: S.cloudU, vertexShader: CLOUD_VS, fragmentShader: CLOUD_FS, transparent: true, depthWrite: false }));
    S.puffs.frustumCulled = false; S.puffs.renderOrder = 3; S.puffs.visible = false;
    // the murk inside a cloud (updateClouds): a sheet 120 m ahead of the eye over the whole view, in the cloud's light
    // there, after the clouds and over the sky (the fog greys only what is fogged: the ground went grey while the sky and
    // the clouds round about stayed sharp); the craft, nearer, stays clear of it. Drawn only inside a cloud
    S.murkU = { uC: { value: new THREE.Color() }, uA: { value: 0 } };
    S.murk = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), smat({ uniforms: S.murkU, transparent: true, depthWrite: false,
      vertexShader: `${LOGV}void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);\n  #include <logdepthbuf_vertex>\n}`,
      fragmentShader: `${LOGF}uniform vec3 uC; uniform float uA;\nvoid main() {\n  #include <logdepthbuf_fragment>\n  gl_FragColor = vec4(uC, uA);\n  ${OUT}\n}` }));
    S.murk.frustumCulled = false; S.murk.renderOrder = 3.5; S.murk.visible = false;
    localScene.add(S.murk);
    S.cloudFrame = new THREE.Group();
    S.cloudFrame.add(S.puffs);
    localWorld.add(S.cloudFrame);
    S.cloudFogC = new THREE.Color(); S.cloudLV = new THREE.Vector3(0, 1, 0); // (the clouds' light's direction this frame, the Sun's and the Moon's: updateClouds)
    S.fogLin = new THREE.Color(); // (the fog's colour this frame, linear: the sky's at the horizon, renderFlight)
    S.fogUp = new THREE.Vector3(); // (the scene's up in the view's axes, renderFlight)
    S.clouds = { a0: null, b: null, list: null, n: 0, vols: [], job: null, sortAt: -9, inside: 0, atlas: cumulusAtlas(CL), at0: null, on: false, fade: 0 };
  }
  const WATER_NM = 'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;\n\tmapN.xy *= normalScale;';
  const warned = {};
  const warnOnce = (k, why) => { if (!warned[k]) { warned[k] = true; console.warn(`Render3D: ${why}`); } };
  // r159's text the water's depth replaces or reads (deepOK checks it once, at init)
  const WATER_OPQ = 'gl_FragColor = vec4( outgoingLight, diffuseColor.a );';
  function deepOK() {
    const C = THREE.ShaderChunk;
    return C.normal_fragment_maps.includes(WATER_NM) && C.opaque_fragment.includes(WATER_OPQ) && C.normal_fragment_begin.includes('vec3 nonPerturbedNormal = normal;')
      && C.begin_vertex.includes('vec3 transformed') && C.envmap_physical_pars_fragment.indexOf('vec3 getIBLIrradiance') > 0 && C.envmap_physical_pars_fragment.indexOf('vec3 getIBLRadiance') > C.envmap_physical_pars_fragment.indexOf('vec3 getIBLIrradiance');
  }
  // The water's sky light (OB_DEEP): the light its own colour scatters from the sky worked out as the ground's is (the sky
  // light's formula, SKY_IBL), not looked up in the filtered cube; its reflection keeps the real cube (three's radiance).
  // One cube lookup a water pixel less pays for its depth (spec: within +3% of a phone's frame at the coast)
  // (and the water's reflection never looks below the horizon: a ripple tilted away from the eye at a glance reflects
  // the ray down, where the env cube holds the ground's dark green (uGround), and the sea showed black-green specks in
  // the middle distance, worst in clear shallows. A ray reflected down meets the next wave and sees the sky low down
  // again, so it is kept just above the horizon: the haze's colour, as the sea round it reflects there)
  const WATER_RV = 'reflectVec = inverseTransformDirection( reflectVec, viewMatrix );';
  const waterEnv = () => {
    const E = THREE.ShaderChunk.envmap_physical_pars_fragment, i0 = E.indexOf('vec3 getIBLIrradiance'), i1 = E.indexOf('vec3 getIBLRadiance');
    let R = E.slice(i1);
    if (R.includes(WATER_RV)) R = R.replace(WATER_RV, WATER_RV + '\n\t\t\treflectVec.y = max( reflectVec.y, 0.02 );');
    else warnOnce('waterRV', 'three.js\'s env map chunk isn\'t r159\'s: the water may reflect the ground below the horizon');
    return E.slice(0, i0) + SKY_IBL.slice(SKY_IBL.indexOf('uniform vec3 obUp'), SKY_IBL.indexOf('vec3 getIBLRadiance')) + SEA_ENV + R + '\n#ifdef OB_SEA\n#undef getIBLRadiance\n#endif';
  };
  // [WP15] The sea's reflection worked out from the env cube's own formula (initEnv's sky: the gradient over the horizon,
  // the Sun's glare and halo, the bright horizon line; its uniforms, as the cube was last drawn), blurred as three's
  // filtered cube is at that roughness (each lobe's angular variance plus 2·roughness⁴, the PMREM's own, its height
  // scaled to keep its light), instead of two of the filtered cube's lookups and its face and mip arithmetic a pixel:
  // the cost the sea's looks pay with. The reflected ray kept 0.02 over the horizon, as WATER_RV keeps it (the specks).
  // Three's own is renamed away (the define), so the lights' call takes this one.
  const SEA_ENV = `
#ifdef OB_SEA
uniform vec3 obEnvZ, obEnvH, obEnvS;
uniform vec2 obEnvK;
vec3 getIBLRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness ) {
	vec3 r = normalize( mix( reflect( - viewDir, normal ), normal, roughness * roughness ) );
	r = inverseTransformDirection( r, viewMatrix );
	float e = max( r.y, 0.02 ), v2 = 2.0 * pow2( pow2( roughness ) ), s = dot( r, obEnvS ) - 1.0;
	float vg = 0.015625 + v2, vh = 0.16667 + v2, wl = 0.03333 + 0.7 * sqrt( v2 );
	vec3 c = mix( obEnvH, obEnvZ, exp2( 0.6 * log2( e ) ) ) + obEnvK.y * obEnvH * ( 0.25 * 0.03333 / wl ) * exp( - e / wl );
	c += vec3( 1.0, 0.95, 0.85 ) * obEnvK.x * ( ( 0.015625 / vg ) * exp( s / vg ) + obEnvK.y * 0.06 * ( 0.16667 / vh ) * exp( s / vh ) );
	return c * envMapIntensity;
}
#define getIBLRadiance obIBLRadiance3
#endif
`;
  // The water's depth, a pixel (OB_DEEP): vWat.x the water's depth under it (m; below 0 the ground stands over it, hidden),
  // .y the surf (patchJob), .z how much water there is (a lake's edge, a river's). The light from below is the ground drawn
  // under the water times exp(-sig·path), the path the depth over the cosine the eye looks down at; the rest is the water's
  // own colour (its vertex colour, lit: the light it scatters); foam on the surf, broken up by the ripples, and a line where
  // it is no deeper than 30 cm; Fresnel on the rippled surface lets less through at a glance. Blended as any see-through
  // thing (alpha, after the tone mapping): the colour is what the water gives (its light, the reflection) over how much
  // of the pixel it covers, and a bright reflection (the Sun's glints) covers it whole, or the tone mapping would cap it.
  // A veil (OB_VEIL: S.sinks) is a patch of the same water over something sinking away, drawn only where that thing is
  // (the stencil): its depth uVeil.x, the thing's own, and at least uVeil.y of the water's colour (it fades away at the end)
  const WATER_DEEP = `
#ifdef OB_DEEP
#ifdef OB_HI
	vec3 obV = normalize( vViewPosition );
	float obCos = clamp( dot( nonPerturbedNormal, obV ), 0.0, 1.0 );
#else
	float obCos = vWatL.x; // (Low: the eye's angle and the Fresnel a vertex, waterHook)
#endif
	float obDep = max( vWat.x, 0.0 ), obAl = 1.0, obFo = 0.0;
#ifdef OB_VEIL
	obDep = uVeil.x;
#endif
	float obT = OB_SIG * obDep / max( obCos, 0.04 );
	// (deep water, or seen at a glance through enough of it, with no surf: the floor can't show (under 0.3 % of its
	// light) and it is the water's own colour, as the open sea is; most of the sea's pixels skip the rest)
	if ( obT < 6.0 || vWat.y > 0.0 ) {
		float obAw = 1.0 - exp( - obT );
#ifdef OB_VEIL
		obAw = max( obAw, uVeil.y );
#else
		float obS = max( vWat.y, 0.7 * ( 1.0 - smoothstep( 0.03, 0.3, vWat.x ) ) * step( 0.0, vWat.x ) );
		obFo = 0.6 * obS * smoothstep( 1.0 - obS, 1.5 - obS, obRip );
#endif
		obAl = 1.0 - ( 1.0 - obAw ) * ( 1.0 - obFo );
		diffuseColor.rgb = ( diffuseColor.rgb * obAw * ( 1.0 - obFo ) + vec3( 0.88, 0.92, 0.94 ) * obFo ) / max( obAl, 1e-3 );
	}
#ifdef OB_HI
	float obF1 = 1.0 - clamp( dot( normal, obV ), 0.0, 1.0 ), obF2 = obF1 * obF1;
	float obFr = 0.02 + 0.98 * obF2 * obF2 * obF1;
#else
	float obFr = vWatL.y;
#endif
#endif`;
  // [WP15] The sea's looks (OB_SEA: the ocean's material, its swell patch and its veils while ship.js is loaded; on a
  // three.js whose chunks aren't r159's, or with Render3D.bench.oldSea, the water above as it was). The waves are the
  // physics' own four sines (Ship.waveUniforms, as the swell patch's heights: SWELL_FN) everywhere at sea, in the shading:
  // per vertex their share (the depth's fade, SHIP.FADE, times the sea's own water: a vertex at sea level, a veil over the
  // sea) and each one's slope a·k faded out where the pixel can't hold it (its footprint along the view over a third of
  // its wavelength: nothing shimmers far off), what is faded out widening the Sun's path instead (the roughness takes its
  // slope variance); per pixel their phases, slopes (the normal: tilted along the ripple map's own frame, tbn, whose u
  // runs west and v south), height and the crests' sharpness (Σ a·k²·sin), cheaply (obSin4: |error| < 0.002). Whitecaps
  // on the sharpest crests by the sea state (none Calm), each crossing of waves 1 and 3 flaring and fading in its own
  // cycle (SEA_LOOK.gateT s) and fading out toward its cell's edges, broken up by the ripples, likelier where waves 1 and
  // 3 run in big groups and the wind patch blows (the gate: a smooth shift of their threshold, so no edge is straight),
  // an even whitening where the waves are too small to see; faint foam lanes along the wind near the eye in Rough (High).
  // The ripples' strength and the roughness by sea state (Calm glassy, its swell gentler and in groups), and
  // kilometre-wide wind patches and slicks (a vertex's value noise, 2 and 1 km, periodic over SEA_LOOK.per m so the anchor
  // can wrap; the sea's sheet has its vertices' noises, these and the waves' groups, worked out once a patch on the CPU:
  // seaNoiseAt) varying both and the colour. Light through the thin crests' tops facing the Sun while it is up (a
  // blue-green glow by the height and how far the eye looks into the Sun) and darker troughs. Lakes and rivers keep the
  // old water's program (terr.lakeMat), and a veil over something sinking in a lake is the old water (obSea).
  const SEA_VS_PARS = `
#ifdef OB_SEA
uniform vec4 uSeaUV, uSeaK, uSeaIK, uSeaA, uSeaS, uSeaO, uSeaF, uSeaG;
#if defined( OB_VEIL )
uniform vec4 uVeil;
#endif
varying vec2 vSeaP;
varying vec4 vSeaA, vSeaB;
varying vec2 vSeaC;
#if ! defined( OB_SWELL ) && ! defined( OB_VEIL ) && ! defined( OB_SEAGN )
attribute vec4 aSeaN; // (the sea's sheet: its noises a vertex, worked out once a patch on the CPU: seaNoiseAt)
attribute float aSeaP;
#endif
float obH21( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
vec4 obH24( vec2 p ) { vec4 q = fract( vec4( p.xyxy ) * vec4( 0.1031, 0.103, 0.0973, 0.1099 ) ); q += dot( q, q.wzxy + 33.33 ); return fract( ( q.xxyz + q.yzzw ) * q.zywx ); }
float obVN( vec2 p, float per ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( obH21( mod( i, per ) ), obH21( mod( i + vec2( 1.0, 0.0 ), per ) ), f.x ), mix( obH21( mod( i + vec2( 0.0, 1.0 ), per ) ), obH21( mod( i + 1.0, per ) ), f.x ), f.y ); }
vec4 obVN4( vec2 p, float per ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( obH24( mod( i, per ) ), obH24( mod( i + vec2( 1.0, 0.0 ), per ) ), f.x ), mix( obH24( mod( i + vec2( 0.0, 1.0 ), per ) ), obH24( mod( i + 1.0, per ) ), f.x ), f.y ); }
#endif`;
  // (vSeaP: the pixel's metres east and north of the waves' anchor; vSeaA: each wave's slope a·k, faded; vSeaB: x the
  // ripples' strength, y the roughness, z the whitecaps' gate, w the waves' share; vSeaC: x how much of the biggest wave is
  // faded out (the even whitening far off), y the wind patch's tint. A veil over a lake (uVeil.z 0) is the old water:
  // obSea, a constant 1 in every other program, so its mixes fold away)
  const SEA_VS = `
#ifdef OB_SEA
	// (a vertex of the sea's sheet that no triangle of it can bring on screen works nothing out: further outside the
	// view's frustum than its cells reach (patchJob's spacing: a cell is under 0.33 of its distance from the eye plus 2 % of
	// the patch's span and 200 m, with the eye anywhere up to a quarter span off its middle; the margin, half the distance
	// plus uSeaS.z, 3 % of the span and 300 m, is half as much again). Most of the sheet lies there, all round the eye, so a
	// scene with little or no sea on screen pays little for the sea's looks; bench.seaAll turns it off, the same picture.
	// The sheet's blocks out of view aren't drawn at all, seaSheet: this is for the vertices of a block partly in view)
#if ! defined( OB_SWELL ) && ! defined( OB_VEIL )
	vec2 obTn = vec2( 1.0 / projectionMatrix[ 0 ][ 0 ], 1.0 / projectionMatrix[ 1 ][ 1 ] ), obOf = ( abs( mvPosition.xy ) + mvPosition.z * obTn ) * inversesqrt( 1.0 + obTn * obTn );
	if ( max( max( obOf.x, obOf.y ), mvPosition.z ) > 0.5 * length( mvPosition.xyz ) + uSeaS.z ) {
		vSeaP = vec2( 0.0 ); vSeaA = vec4( 0.0 ); vSeaB = vec4( 0.0 ); vSeaC = vec2( 0.0 );
	} else {
#endif
#if defined( OB_SWELL )
	vec2 obSp = aSwell.xy; // (the swell's grid: its metres east and north of its middle, the anchor)
	float obSs = uSeaS.w;
#elif defined( OB_VEIL )
	vec2 obSp = uv * uSeaUV.xz + uSeaUV.yw;
	float obSs = uSeaS.w * uVeil.z;
#else
	vec2 obSp = uv * uSeaUV.xz + uSeaUV.yw; // (the patch's UVs: TILE m, u west, v south; every vertex of the sea's sheet is the sea's)
	float obSs = uSeaS.w;
#endif
	vSeaP = obSp;
	float obDf = obSs * smoothstep( OB_FADE.x, OB_FADE.y, aWater.x ), obVd = length( mvPosition.xyz );
	float obFt = obVd * uSeaS.x / max( abs( dot( vNormal, mvPosition.xyz ) ) / obVd, 0.03 ); // (vNormal: three's, normalised)
	vec4 obLw = 6.2831853 * uSeaIK, obFd = 1.0 - smoothstep( obLw * 0.1, obLw * 0.33, vec4( obFt ) ), obAk = uSeaA * uSeaK;
	// (the noises only where they can show: the wave groups where the waves are, the wind patches on the sea and its
	// shore; a vertex well under the ground (40 m: the sea's sheet runs on under the land) takes the patches' mean, 0.5, as
	// a vertex off the sea does. The sea's sheet has them from its attributes, worked out once a patch: seaNoiseAt)
#if ! defined( OB_SWELL ) && ! defined( OB_VEIL ) && ! defined( OB_SEAGN )
	vec4 obGr = aSeaN;
	float obWp = mix( 0.5, aSeaP, obSs ); // (the wind patches)
#else
	vec2 obQ = obSp + uSeaO.xy;
	vec4 obGr = vec4( 0.5 );
	float obWp = 0.5;
	if ( obDf > 0.0 ) obGr = obVN4( obQ / 256.0, 128.0 );
	if ( obSs > 0.0 && aWater.x > - 40.0 ) obWp = mix( 0.5, 0.62 * obVN( obQ / 2048.0, 16.0 ) + 0.38 * obVN( obQ / 1024.0 + 17.3, 32.0 ), obSs ); // (the wind patches)
#endif
	// (the slopes shaded: each wave's in the groups (256 m) past 250-700 m, everywhere in Calm (uSeaG.z), scaled by the
	// sea state's uSeaG.y (Calm's gentler: a glassy sea, not corduroy))
	vSeaA = obAk * obFd * obDf * uSeaG.y * mix( vec4( 1.0 ), 0.2 + 1.6 * obGr, max( smoothstep( 250.0, 700.0, obVd ), uSeaG.z ) );
	// (the roughness: the sea state's, near and far, by the wind patch, widened by the slopes faded out; the ripples'
	// strength: the sea state's by the wind patch, calming from 300 m to 3 km as the water's always did)
	float obRo = mix( uSeaF.x, uSeaF.y, smoothstep( 200.0, 4000.0, obVd ) ) * ( 0.75 + 0.5 * obWp );
	obRo = sqrt( sqrt( obRo * obRo * obRo * obRo + 0.5 * dot( obAk * obAk, 1.0 - obFd * obFd ) * obDf ) );
	// (the whitecaps' gate: more where waves 1 and 3, whose crossings break, run in big groups and where the wind patch
	// blows harder; it moves their threshold, smoothly, so a whitecap's edge is never a triangle's straight line)
	float obGt = clamp( 0.5 * ( obGr.y + obGr.w ) + 0.8 * ( obWp - 0.5 ), 0.0, 1.0 );
	vSeaB = vec4( uSeaS.y * ( 0.55 + 0.9 * obWp ) * mix( 1.0, 0.3, smoothstep( 300.0, 3000.0, obVd ) ), obRo, obGt, obDf );
	vSeaC = vec2( obDf * ( 1.0 - obFd.x ), 0.93 + 0.14 * obWp );
#if ! defined( OB_SWELL ) && ! defined( OB_VEIL )
	}
#endif
#endif`;
  const SEA_FS_PARS = `
#ifdef OB_SEA
uniform vec4 uSeaK, uSeaIK, uSeaDE, uSeaDN, uSeaPh, uSeaS, uSeaW, uSeaF, uSeaN, uSeaG;
uniform vec3 uSeaZ;
varying vec2 vSeaP;
varying vec4 vSeaA, vSeaB;
varying vec2 vSeaC;
float obH21( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
vec4 obSin4( vec4 a ) { vec4 x = fract( a * 0.15915494 + 0.5 ) * 2.0 - 1.0, y = 4.0 * x * ( 1.0 - abs( x ) ); return 0.225 * ( y * abs( y ) - y ) + y; }
#endif`;
  // the waves at the pixel, the whitecaps, the ripples' strength and the roughness (after the ripple map's sample, before
  // it is scaled: obRk scales it)
  const SEA_FS_A = `
#ifdef OB_SEA
#ifdef OB_VEIL
	float obSea = uVeil.z;
#else
	const float obSea = 1.0;
#endif
#ifdef GL_FRAGMENT_PRECISION_HIGH
	vec4 obSA = vSeaA;
#else
	vec4 obSA = vSeaA * ( 1.0 - smoothstep( 600.0, 1200.0, length( vViewPosition ) ) ); // (a GPU without highp fragments: half floats lose the waves' phase past a kilometre or so, so they stop there)
#endif
	vec4 obPh = uSeaK * ( uSeaDE * vSeaP.x + uSeaDN * vSeaP.y ) + uSeaPh, obSn = obSin4( obPh ), obAc = obSA * obSin4( obPh + 1.5707963 );
	vec2 obSl = vec2( dot( obAc, uSeaDE ), dot( obAc, uSeaDN ) ); // (the slopes east and north)
	float obEn = dot( obSA * uSeaIK, obSn ) * uSeaF.z; // (the height over the most the sea state's can be: -1..1, less where the waves fade out far off)
	float obCr = dot( obSA * uSeaK, obSn ) * uSeaW.z; // (the crest's sharpness over the sea state's sharpest: -1..1 where the waves are whole)
	// (each crossing of waves 1 and 3 (whole periods, centred on their crests: the cell an interference peak rides in,
	// moving with it) breaks or not at random, in cycles of SEA_LOOK.gateT s at a random phase: a whitecap flares and
	// fades, spreading thin, and fades out toward its cell's edges (the two waves' troughs), so none is cut off straight.
	// The cycles' clock, uSeaW.w, is folded to 16 cycles: a half float holds its fraction (a GPU without highp))
	vec2 obCq = obPh.yw * 0.15915494 + 0.25, obCf = fract( obCq );
	vec2 obCi = mod( floor( obCq ) + uSeaN.xy, 1024.0 ), obCw = smoothstep( 0.0, 0.2, obCf ) * smoothstep( 0.0, 0.2, 1.0 - obCf );
	float obR0 = obH21( obCi ), obLf = fract( uSeaW.w + obR0 ), obCy = mod( floor( uSeaW.w + obR0 ), 16.0 );
	float obBr = step( fract( obR0 * 13.71 + obCy * 0.6180339 ), uSeaN.z ) * smoothstep( 0.0, 0.05, obLf ) * ( 1.0 - obLf ) * ( 1.0 - obLf ) * obCw.x * obCw.y;
	float obTh = uSeaW.x - 0.12 * obLf + 0.2 * ( 0.5 - vSeaB.z ); // (the gate: the crests break lower where it is high)
	float obWc = smoothstep( obTh, obTh + 0.07, obCr + 0.45 * ( obRip - 0.5 ) ) * obBr * vSeaB.w;
	obWc = obWc * obWc * mix( 0.3, 1.0, smoothstep( 0.3, 0.75, obRip + 0.3 * obLf ) ) * ( 1.0 - vSeaC.x ) + uSeaW.y * vSeaC.x; // (foam, broken up by the ripples, not a solid oval)
#ifdef OB_HI
	if ( uSeaG.x > 0.0 ) {
		// (Rough: faint foam lanes along the wind near the eye (gone by 220 m, and where a pixel spans a lane): one in a
		// few 6 m strips across the wind, a soft line under a metre wide, near straight (a metre's waver), broken along
		// its length every few tens of metres, tapering in and out)
		vec2 obWd = vec2( uSeaDE.x, uSeaDN.x );
		float obLx = dot( vSeaP, vec2( - obWd.y, obWd.x ) ) / 6.0 + 0.15 * obSn.x, obLi = floor( obLx ), obLr = obH21( vec2( mod( obLi, 1024.0 ), 3.0 ) );
		float obLy = dot( vSeaP, obWd ) / 36.0 + 17.0 * obLr, obLj = floor( obLy ), obLt = fract( obLy );
		obLt = obLt * obLt * ( 3.0 - 2.0 * obLt );
		float obLa = mix( obH21( vec2( mod( obLj, 1024.0 ), obLi ) ), obH21( vec2( mod( obLj + 1.0, 1024.0 ), obLi ) ), obLt );
		float obLu = ( fract( obLx ) - 0.5 - 0.3 * ( fract( obLr * 3.1 ) - 0.5 ) ) / ( 0.06 + 0.05 * fract( obLr * 7.3 ) );
		float obLn = step( 0.62, obLr ) * exp2( - 1.44 * obLu * obLu ) * smoothstep( 0.45, 0.85, obLa ) * ( 1.0 - smoothstep( 60.0, 220.0, length( vViewPosition ) ) ) * ( 1.0 - smoothstep( 0.12, 0.3, fwidth( obLx ) ) );
		obWc = max( obWc, 0.04 * uSeaG.x * obLn * ( 0.5 + obRip ) * vSeaB.w );
	}
#endif
	roughnessFactor = mix( roughnessFactor, max( vSeaB.y, 0.5 * obWc ), obSea );
#ifdef OB_VEIL
	mapN.xy *= normalScale * mix( mix( 1.0, 0.3, smoothstep( 300.0, 3000.0, length( vViewPosition ) ) ), vSeaB.x, obSea );
#else
	mapN.xy *= normalScale * vSeaB.x;
#endif
#else
	mapN.xy *= normalScale * mix( 1.0, 0.3, smoothstep( 300.0, 3000.0, length( vViewPosition ) ) );
#endif`;
  // the waves' slopes on the rippled normal (after the ripple map's normal, before the water's depth: its Fresnel)
  const SEA_FS_B = `
#ifdef OB_SEA
	normal = mix( normal, normalize( normal + obSl.x * tbn[ 0 ] + obSl.y * tbn[ 1 ] ), obSea );
#endif`;
  // the whitecaps in the water's colour and cover (after the water's depth), the troughs darker
  const SEA_FS_C = `
#ifdef OB_SEA
	float obAl2 = 1.0 - ( 1.0 - obAl ) * ( 1.0 - obWc );
	diffuseColor.rgb = mix( diffuseColor.rgb, ( diffuseColor.rgb * ( obAl * ( 1.0 - obWc ) * ( 1.0 + 0.25 * obEn * vSeaB.w ) * vSeaC.y ) + vec3( 0.86, 0.9, 0.93 ) * obWc ) / max( obAl2, 1e-3 ), obSea );
	obAl = mix( obAl, obAl2, obSea );
	obFo = mix( obFo, 1.0 - ( 1.0 - obFo ) * ( 1.0 - obWc ), obSea );
#endif`;
  // the light through thin crests: the Sun's, on the crests' tops (the height's top third), most where the eye looks into
  // the Sun, gone as it sets (uSeaF.w) (High: on Low the troughs' shading alone, SEA_FS_C, to keep a phone's frame time)
  const SEA_FS_D = `
#if defined( OB_SEA ) && defined( OB_HI )
#if NUM_DIR_LIGHTS > 0
	float obBk = clamp( dot( normalize( vViewPosition ), - directionalLights[ 0 ].direction ), 0.0, 1.0 ), obHc = smoothstep( 0.3, 0.9, obEn );
	obBk *= obBk;
	obC += directionalLights[ 0 ].color * vec3( 0.012, 0.075, 0.062 ) * ( uSeaF.w * vSeaB.w * obHc * obHc * ( 1.0 - obFr ) * ( 1.0 - obFo ) * ( 0.04 + obBk * obBk ) );
#endif
#endif`;
  // What pays for the sea's looks (OB_SEA only; copies of three's chunks, each left alone if its r159 text isn't there):
  // the ripple map's frame from the sphere (u west, v south: uSeaZ, the planet's axis in the view) in place of three's
  // from screen derivatives; no geometric roughness (the sea's own widening of the Sun's path is vSeaB.y's); the point
  // light (the engine's glow, a flash) on the water by its own falloff (decay 2: squares, no pow) and a GGX lobe without
  // the Fresnel and visibility terms, in place of three's full BRDF (that light is dark nearly always)
  const SEA_FS_LIGHT = `
#ifdef OB_SEA
#if NUM_POINT_LIGHTS > 0
void obPointInfo( const in PointLight pl, const in vec3 p, out IncidentLight light ) {
	vec3 lv = pl.position - p; float d2 = max( dot( lv, lv ), 1e-4 ), q = d2 / max( pl.distance * pl.distance, 1e-4 ), f = saturate( 1.0 - q * q );
	light.direction = lv * inversesqrt( d2 ); light.color = pl.color * ( f * f / max( d2, 0.01 ) ); light.visible = true;
}
void obDirectCheap( const in IncidentLight L, const in vec3 n, const in vec3 v, const in PhysicalMaterial m, inout ReflectedLight r ) {
	vec3 irr = saturate( dot( n, L.direction ) ) * L.color, h = normalize( L.direction + v );
	float a2 = pow2( pow2( m.roughness ) ), dn = pow2( saturate( dot( n, h ) ) ) * ( a2 - 1.0 ) + 1.0;
	r.directSpecular += irr * m.specularColor * ( 0.25 * RECIPROCAL_PI * a2 / pow2( dn ) );
	r.directDiffuse += irr * BRDF_Lambert( m.diffuseColor );
}
#endif
#endif`;
  const seaChunks = () => {
    const C = THREE.ShaderChunk, out = {};
    const nb = C.normal_fragment_begin, tf = nb.match(/mat3 tbn = getTangentFrame\( - vViewPosition, normal,[\s\S]*?\);/);
    if (tf) out.nb = nb.replace(tf[0], `#ifdef OB_SEA\n\t\tvec3 obE0 = normalize( cross( normal, uSeaZ ) );\n\t\tmat3 tbn = mat3( - obE0, cross( obE0, normal ), normal );\n\t\t#else\n\t\t${tf[0]}\n\t\t#endif`);
    const pf = C.lights_physical_fragment, GR = 'vec3 dxy = max( abs( dFdx( nonPerturbedNormal ) ), abs( dFdy( nonPerturbedNormal ) ) );\nfloat geometryRoughness = max( max( dxy.x, dxy.y ), dxy.z );';
    if (pf.includes(GR)) out.pf = pf.replace(GR, `#ifdef OB_SEA\nfloat geometryRoughness = 0.0;\n#else\n${GR}\n#endif`);
    const lb = C.lights_fragment_begin, i0 = lb.indexOf('#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )'), PI = 'getPointLightInfo( pointLight, geometryPosition, directLight );', RD = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
    const i1 = i0 >= 0 ? lb.indexOf(PI, i0) : -1, i2 = i1 >= 0 ? lb.indexOf(RD, i1) : -1, i3 = lb.indexOf('#if ( NUM_SPOT_LIGHTS > 0 )');
    if (i0 >= 0 && i1 > i0 && i2 > i1 && (i3 < 0 || i2 < i3)) out.lb = lb.slice(0, i1) + `#ifdef OB_SEA\n\t\tobPointInfo( pointLight, geometryPosition, directLight );\n\t\t#else\n\t\t${PI}\n\t\t#endif` + lb.slice(i1 + PI.length, i2) + `#ifdef OB_SEA\n\t\tobDirectCheap( directLight, geometryNormal, geometryViewDir, material, reflectedLight );\n\t\t#else\n\t\t${RD}\n\t\t#endif` + lb.slice(i2 + RD.length);
    if (!out.nb || !out.pf || !out.lb) warnOnce('seaChunks', 'three.js\'s chunks aren\'t r159\'s: the sea\'s looks pay more for themselves');
    return out;
  };
  function waterHook(sh) {
    const nm = THREE.ShaderChunk.normal_fragment_maps;
    if (!nm.includes(WATER_NM) || !sh.fragmentShader.includes('#include <roughnessmap_fragment>')) { warnOnce('water', 'three.js\'s normal map chunk isn\'t r159\'s: the water keeps still ripples'); return; }
    const deep = S.deepW && 'OB_DEEP' in sh.defines;
    sh.uniforms.uWaveB = S.waveB;
    // [WP2] the sea's hole under the swell (OB_SEAHOLE: the ocean's own material while a flight has a ship in it, so an old
    // flight's program is the old one; never the swell itself nor a veil): its UVs, and whether it is the sea's water
    sh.uniforms.uSeaHole = S.seaHole; sh.uniforms.uSeaR = S.seaR;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n#if defined( OB_SEAHOLE ) && ! defined( OB_SWELL ) && ! defined( OB_VEIL )\nvarying vec3 vSeaH;\nuniform float uSeaR;\n#endif')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n#if defined( OB_SEAHOLE ) && ! defined( OB_SWELL ) && ! defined( OB_VEIL )\n\tvSeaH = vec3( uv, step( abs( length( position + vec3( 0.0, uSeaR, 0.0 ) ) - uSeaR ), 0.5 ) );\n#endif');
    sh.fragmentShader = sh.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n#if defined( OB_SEAHOLE ) && ! defined( OB_SWELL ) && ! defined( OB_VEIL )\n\tif ( vSeaH.z > 0.5 && vSeaH.x > uSeaHole.x && vSeaH.x < uSeaHole.z && vSeaH.y > uSeaHole.y && vSeaH.y < uSeaHole.w ) discard;\n#endif');
    if (deep) {
      sh.uniforms.uVeil = this && this.userData && this.userData.veil ? this.userData.veil : S.veil0; // (a veil's own: its material's)
      Object.assign(sh.uniforms, S.skyL);
      sh.fragmentShader = sh.fragmentShader.replace('#include <envmap_physical_pars_fragment>', waterEnv());
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aWater;\nvarying vec3 vWat;\n#ifndef OB_HI\nvarying vec2 vWatL;\n#endif' + seaFade() + SEA_VS_PARS).replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvWat = aWater;')
        .replace('#include <logdepthbuf_vertex>', `#include <logdepthbuf_vertex>
#ifndef OB_HI
	float obC = clamp( dot( normalize( vNormal ), normalize( - mvPosition.xyz ) ), 0.0, 1.0 ), obF1 = 1.0 - obC, obF2 = obF1 * obF1;
	vWatL = vec2( obC, 0.02 + 0.98 * obF2 * obF2 * obF1 ); // (Low: the eye's angle to the water and its Fresnel, a vertex: on the unrippled surface)
#endif` + SEA_VS);
      Object.assign(sh.uniforms, seaUniforms()); // [WP15] (the sea's looks: OB_SEA)
      Object.assign(sh.uniforms, S.seaEnv); // (the env cube's colours, Sun and glare as last drawn: SEA_ENV)
      const SC = seaChunks();
      if (SC.nb) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', SC.nb);
      if (SC.pf) sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_fragment>', SC.pf);
      if (SC.lb) sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_begin>', SC.lb);
      sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>' + SEA_FS_LIGHT);
    }
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec2 uWaveB;\n#if defined( OB_SEAHOLE ) && ! defined( OB_SWELL ) && ! defined( OB_VEIL )\nvarying vec3 vSeaH;\nuniform vec4 uSeaHole;\n#endif' + (deep ? `\nvarying vec3 vWat;\nuniform vec4 uVeil;\n#ifndef OB_HI\nvarying vec2 vWatL;\n#endif\n#define OB_SIG ${WATER.sig.toFixed(4)}` + SEA_FS_PARS : ''))
      .replace('#include <normal_fragment_maps>', nm.replace(WATER_NM, `vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
#ifdef OB_HI
	vec3 mapB = texture2D( normalMap, vec2( - vNormalMapUv.y, vNormalMapUv.x ) * 3.0 + uWaveB ).xyz * 2.0 - 1.0;
	mapN = normalize( vec3( mapN.xy + vec2( mapB.y, - mapB.x ) * 0.6, mapN.z * mapB.z ) );
#ifdef OB_SEA
#ifdef OB_VEIL
	if ( uVeil.z > 0.5 ) { // (a veil over a lake: the old water's ripples, as the lake round it)
#endif
	vec3 mapC = texture2D( normalMap, mat2( 0.7986, 0.6018, - 0.6018, 0.7986 ) * vNormalMapUv * 0.29 + vec2( 0.31, 0.77 ) ).xyz * 2.0 - 1.0; // ([WP15] no tiling: 3.4× the tile, turned 37°)
	mapN = normalize( vec3( mapN.xy + mat2( 0.7986, - 0.6018, 0.6018, 0.7986 ) * mapC.xy * 0.7, mapN.z * mapC.z ) );
#ifdef OB_VEIL
	}
#endif
#endif
#endif
	float obRip = clamp( 0.5 + 0.9 * ( mapN.x - mapN.y ), 0.0, 1.0 );` + (deep ? SEA_FS_A : `
	mapN.xy *= normalScale * mix( 1.0, 0.3, smoothstep( 300.0, 3000.0, length( vViewPosition ) ) );`)) + (deep ? SEA_FS_B + WATER_DEEP + SEA_FS_C : ''))
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix( roughness, 0.22, smoothstep( 200.0, 4000.0, length( vViewPosition ) ) );');
    if (deep) sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `vec3 obC = totalDiffuse * obAl * ( 1.0 - obFr ) + totalSpecular * ( 1.0 - obFo ) + totalEmissiveRadiance;${SEA_FS_D}
	float obA = 1.0 - ( 1.0 - obAl ) * ( 1.0 - obFr ) * ( 1.0 - clamp( dot( totalSpecular, vec3( 0.3, 0.6, 0.1 ) ) * 1.5 - 0.1, 0.0, 1.0 ) );
	gl_FragColor = vec4( obC / max( obA, 1e-3 ), obA * vWat.z );`);
  }
  // (mapB: the same map at 3× its scale turned 90°, its slopes turned back into mapN's frame; far off the ripples calm
  // to 30 % from 300 m to 3 km and the roughness rises to 0.22 by 4 km)
  function allocPatch() {
    pjob = null;
    allocSlot(patch); allocSlot(patchB);
  }
  function allocSlot(patch) {
    const n = Settings.high ? 96 : 64, m = Settings.high ? 56 : 36, nc = 2 * n + 1, nr = 2 * m + 1, N = nc * nr;
    if (patch.nc === nc && patch.nr === nr) return;
    if (patch.mesh) { patch.frame.remove(patch.mesh, patch.ocean, patch.inland); patch.mesh.geometry.dispose(); patch.ocean.geometry.dispose(); patch.inland.geometry.dispose(); }
    Object.assign(patch, {
      n, m, nc, nr, sx: new Float64Array(nc), sz: new Float64Array(nr), h: new Float32Array(N), dk: new Float32Array(N), cont: new Float32Array(N), tn: new Float32Array(N),
      wl: new Float32Array(N), wp: new Float32Array(N), lk: new Float32Array(N), road: new Float32Array(N), river: new Float32Array(N), // inland water, roads, rivers (the real Earth)
      hide: new Uint8Array(N), // water vertices out of sight (cullWater)
      seaBk: null, // ([WP15] the sea's sheet's blocks: seaCullBuild, made with its geometry's index)
      G: null, b: null, a0: 0, span: 0, at: -9, active: false,
    });
    const idx = new Uint16Array((nc - 1) * (nr - 1) * 6);
    let k = 0;
    for (let j = 0; j < nr - 1; j++) for (let i = 0; i < nc - 1; i++) {
      const a = j * nc + i, b = a + 1, c = a + nc, d = c + 1;
      idx[k++] = a; idx[k++] = b; idx[k++] = c; idx[k++] = b; idx[k++] = d; idx[k++] = c;
    }
    // the water sheets get their own copy of the index, cut down to what can show with each patch (cullWater)
    const mk = (cols, ix) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(N * 3), 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * cols), cols).setUsage(THREE.DynamicDrawUsage));
      g.setIndex(new THREE.BufferAttribute(ix || idx.slice(), 1).setUsage(ix ? THREE.StaticDrawUsage : THREE.DynamicDrawUsage));
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1);
      // (the water's: its depth under each vertex, m (signed: below 0 the ground stands over it), the surf's foam and how
      // much water there is (a lake's or a river's edge): waterHook)
      if (cols === 4) g.setAttribute('aWater', new THREE.BufferAttribute(new Float32Array(N * 3), 3).setUsage(THREE.DynamicDrawUsage));
      return g;
    };
    const tg = mk(3); // (the ground's own copy too: the cells under the near ground are left out of it, cullGround)
    patch.idx0 = idx; patch.cull = null;
    tg.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(N * 2), 2).setUsage(THREE.DynamicDrawUsage));
    tg.setAttribute('aNight', new THREE.BufferAttribute(new Float32Array(N), 1).setUsage(THREE.DynamicDrawUsage)); // city lights
    patch.mesh = new THREE.Mesh(tg, terr.mat);
    patch.mesh.receiveShadow = true;
    patch.ocean = new THREE.Mesh(mk(4), terr.oceanMat);
    if ('OB_SEA' in terr.oceanMat.defines) { // [WP15] (the sea's noises a vertex, patchJob: seaNoiseAt; SEA_VS)
      const og = patch.ocean.geometry;
      og.setAttribute('aSeaN', new THREE.BufferAttribute(new Float32Array(N * 4).fill(0.5), 4).setUsage(THREE.DynamicDrawUsage));
      og.setAttribute('aSeaP', new THREE.BufferAttribute(new Float32Array(N).fill(0.5), 1).setUsage(THREE.DynamicDrawUsage));
    }
    patch.ocean.receiveShadow = false; // shadows fall on the sea floor, seen through the water
    patch.ocean.renderOrder = 1;
    // lakes and rivers: their own water surface, at their own level
    patch.inland = new THREE.Mesh(mk(4), terr.lakeMat); // ([WP15] the water as it was: initTerrain)
    patch.inland.renderOrder = 1;
    patch.inland.visible = false;
    // the water's ripples run on the ground's UVs: the very same attribute (no copy, one upload; the three are made and
    // disposed together, and cullWater edits only the water's indices)
    patch.ocean.geometry.setAttribute('uv', tg.attributes.uv); patch.inland.geometry.setAttribute('uv', tg.attributes.uv);
    patch.frame.add(patch.mesh, patch.ocean, patch.inland);
    patch.frame.visible = false;
  }
  const cellOf = (a, i) => (a[Math.min(i + 1, a.length - 1)] - a[Math.max(i - 1, 0)]) / 2;
  // What the heavy rebuilds cost (ms: last, worst, count), for Render3D.info().
  const costs = {};
  const note = (name, dt) => { const c = costs[name] || (costs[name] = { last: 0, max: 0, n: 0 }); c.last = +dt.toFixed(1); c.max = Math.max(c.max, c.last); c.n++; };
  const timed = (name, fn) => function (...args) {
    const t0 = performance.now(), r = fn.apply(this, args);
    note(name, performance.now() - t0);
    return r;
  };
  // A ground vertex's colour (into out, sRGB 0..255) as the terrain patch paints it, and its night glow (returned): the
  // planet's own colour (paint), then on the real Earth its fields, towns, river banks, far water, roads, airfield grass,
  // and the runway's concrete shoulders. X: distance along the equator (the grid's al), zn: depth for the
  // colour noise (the patch's row, from its centre), ang, Z, phi, ea, half: the grid's angle, depth, latitude, east and
  // track half-width there; cell: the cell size (finer detail fades on coarse cells); h, cn, dk: height, continent and
  // crater darkness; slope, tan: of the ground; wl, wp, rdw, rvw: water level and presence, road and river (Terrain.water).
  // (The patch and the arenas' ground mesh both paint with it, so they look alike.)
  function groundPaint(c, b, X, zn, ang, Z, phi, ea, half, cell, h, cn, dk, slope, tan, wl, wp, rdw, rvw, out) {
    SHORE = Math.max(0, h) / tan;
    // each octave fades to its mean once the cells outgrow it (aliased noise smears into blotches far off)
    const f90 = 1 - smoothstep(35, 110, cell), f23 = 1 - smoothstep(9, 28, cell);
    const nn = lerp(0.5, vnoise2(X / 90, zn / 90, 0, c.seed + 3), f90) * 0.7 + lerp(0.5, vnoise2(X / 23, zn / 23, 0, c.seed + 4), f23) * 0.3;
    if (c.mapped) { bioAt(ang, Z); FAR = smoothstep(60, 400, cell); CLIFF = Terrain.cliffAt(ang, Z); }
    paint(c, h, nn, cn, dk, slope * 3, phi, false, out);
    CLIFF = 0;
    let night = 0;
    if (c.mapped && h >= 0) {
      // airfields (EARTH.airfields): kept grass, no fields or streets painted across them
      const fw = b === EARTH && Terrain.fieldAt ? Terrain.fieldAt(ea, Z, FQP).w : 0;
      const u = Terrain.urbanAt(ang, Z) * (1 - fw);
      // farmland: a patchwork of fields on gentle, green-to-dry lowland, in some regions and not others
      const bl = lum(BIOL), farm = BIOW * smoothstep(0.17, 0.24, bl) * (1 - smoothstep(0.42, 0.52, bl)) * (1 - smoothstep(0.08, 0.2, slope)) * smoothstep(3, 8, h) * (1 - smoothstep(350, 650, h))
        * smoothstep(0.42, 0.6, vnoise2(X / 2600, Z / 2600, 0, c.seed + 90)) * (1 - FAR) * (1 - smoothstep(0.15, 0.4, u)) * (1 - fw);
      if (farm > 0.01) {
        const th = 0.5 + 1.2 * vnoise2(X / 9000, Z / 9000, 0, c.seed + 91), ct = Math.cos(th), st = Math.sin(th), fx = X * ct - Z * st, fz = X * st + Z * ct;
        const cx = Math.floor(fx / 150), cz = Math.floor(fz / 95), hsh = hashI(cx, cz, 92), edge = Math.min(fx - cx * 150, (cx + 1) * 150 - fx, fz - cz * 95, (cz + 1) * 95 - fz);
        const fc = mixC(FIELDS[Math.floor(hsh * FIELDS.length)], FIELD_AVG, smoothstep(30, 100, cell), T1); // far off, the fields' average
        const hedge = edge < 2.5 ? 1 - smoothstep(3, 10, cell) : 0; // hedges are thinner than a coarse cell: fade, don't alias
        mixC(out, fc, farm * 0.6, out);
        if (hedge > 0) mixC(out, HEDGE, farm * 0.75 * hedge, out);
      }
      // built-up land: blocks of grey with darker streets
      if (u > 0.12) {
        // on cells too coarse for 64 m blocks, their average: a vertex that happens to fall on a street would
        // otherwise paint a whole row or column of the grid as asphalt (long dark streaks)
        const bx = Math.floor(X / 64), bz = Math.floor(Z / 64), street = Math.min(X - bx * 64, (bx + 1) * 64 - X, Z - bz * 64, (bz + 1) * 64 - Z) < 6;
        const fine = 1 - smoothstep(10, 28, cell), sh = 0.96 + (0.28 * hashI(bx, bz, 93) - 0.14) * fine, park = !street && hashI(bx, bz, 94) < 0.22 && fine > 0.5;
        T2[0] = URBAN[0] * sh; T2[1] = URBAN[1] * sh; T2[2] = URBAN[2] * sh;
        if (!park) mixC(T2, ASPHALT, fine * (street ? 1 : 0) + (1 - fine) * 0.17, T2);
        if (!park) mixC(out, T2, smoothstep(0.12, 0.55, u) * 0.7, out);
      }
      if (rvw > 0) mixC(out, P.wet, rvw * 0.5, out);          // river banks
      if (wp > 0.05 && cell > 90) mixC(out, LAKE_D, wp * smoothstep(90, 160, cell) * smoothstep(0, 2, wl - h), out); // far water, painted on
      if (rdw > 0) mixC(out, ASPHALT, rdw, out);              // roads
      if (fw > 0) mixC(out, AIRGRASS, fw * 0.45, out);
      night = clamp(Math.max(0, Terrain.nightAt(ang, Z) - 0.08) * 1.2 + u * 0.1 + rdw * 0.1, 0, 1) * (0.15 + 0.85 * smoothstep(30, 400, cell));
    }
    if (b === EARTH && h > 6 && ea > 560 && ea < EARTH.roadEnd) { // concrete shoulders along the runway and the road down the headland
      mixC(out, P.concrete, (1 - smoothstep(half - 4, half + 3, Math.abs(Z))) * 0.85 * (1 - smoothstep(30, 120, cell)), out);
    }
    const wd = b.ocean && h < 0 ? -h : wp > 0.5 && wl > h ? wl - h : 0; // (the water over this ground: the sea's, a lake's)
    if (wd > 0) underTint(out, wd);
    return night;
  }
  // Ground under water as it looks from above through it: red goes first, then green (per metre of water down and back
  // up, beyond what the water's own shader takes evenly: WATER.sig), so sand under a few metres turns turquoise and the
  // deeper floor teal. On the ground's own colour, so the patch, the near ground and the arena's ground agree.
  function underTint(out, d) {
    const q = Math.min(d, 30), s = WATER.sig * q; // (and the Sun's light down to it: evenly)
    for (let k = 0; k < 3; k++) out[k] *= Math.pow(Math.exp(-WATER.tint[k] * 2 * q - s), 1 / 2.2);
    return out;
  }
  // Fill a patch slot centred on (a0, z0), yielding every row or so (patchJob runs it a slice a frame);
  // camAlt: the camera's height, for how far out the sea can be cut down to what shows (cullWater).
  function* patchJob(patch, b, a0, z0, span, camAlt) {
    patch.ready = false; patch.ver = (patch.ver || 0) + 1; // (ver: an arena seam worked out against what it held is stale once it is rebuilt)
    const c = cfgOf(b), R = c.R, no = c.k.length, { nc, nr, n, m, sx, sz } = patch, kl = latK(z0, R);
    if (!patch.G || patch.G.no !== no) { patch.G = grid(nc, nr, no); patch.G.no = no; }
    const G = patch.G, hs = patch.h, dk = patch.dk, cn = patch.cont;
    for (let i = 0; i < nc; i++) { const u = (i - n) / n; sx[i] = Math.sign(u) * Math.pow(Math.abs(u), PW) * span; }
    for (let j = 0; j < nr; j++) { const u = (j - m) / m; sz[j] = Math.sign(u) * Math.pow(Math.abs(u), PW) * span; }
    for (let i = 0; i < nc; i++) setCol(c, G, i, a0 + sx[i] / (R * kl), cellOf(sx, i));
    for (let j = 0; j < nr; j++) setRow(c, G, j, z0 + sz[j], cellOf(sz, j));
    // continents vary slowly: sample every 4th vertex and interpolate
    const ST = c.mapped ? 1 : 4, ci = [], cj = [];
    for (let i = 0; i < nc; i += ST) ci.push(i);
    if (ci[ci.length - 1] !== nc - 1) ci.push(nc - 1);
    for (let j = 0; j < nr; j += ST) cj.push(j);
    if (cj[cj.length - 1] !== nr - 1) cj.push(nr - 1);
    const sub = new Float32Array(ci.length * cj.length);
    for (let q = 0; q < cj.length; q++) {
      for (let p = 0; p < ci.length; p++) sub[q * ci.length + p] = contAt(c, G.ang[ci[p]], G.phi[cj[q]]);
      if ((q & 7) === 7) yield;
    }
    for (let q = 0; q < cj.length - 1; q++) for (let j = cj[q]; j <= cj[q + 1]; j++) {
      const ty = (j - cj[q]) / (cj[q + 1] - cj[q]);
      for (let p = 0; p < ci.length - 1; p++) for (let i = ci[p]; i <= ci[p + 1]; i++) {
        const tx = (i - ci[p]) / (ci[p + 1] - ci[p]), L = ci.length;
        cn[j * nc + i] = lerp(lerp(sub[q * L + p], sub[q * L + p + 1], tx), lerp(sub[(q + 1) * L + p], sub[(q + 1) * L + p + 1], tx), ty);
      }
    }
    const EW = Terrain.water, wl = patch.wl, wp = patch.wp, lk = patch.lk, rdw = patch.road, rvw = patch.river;
    for (let j = 0; j < nr; j++) {
      for (let i = 0; i < nc; i++) {
        const k = j * nc + i;
        hs[k] = height(c, G, i, j, cn[k], true); dk[k] = Terrain.dark(); // (not the arenas' berms: they have their own mesh)
        if (c.mapped) { wl[k] = EW.level; wp[k] = EW.pres; lk[k] = EW.lake; rdw[k] = EW.road; rvw[k] = EW.river; }
        if (b === EARTH && Terrain.fieldAt && Terrain.fieldAt(G.ea[i], G.z[j], FQP).w > 0) hs[k] = fieldGround(FQP, G.ea[i], G.z[j], Math.max(G.dx[i], G.dz[j]), hs[k]);
      }
      yield;
    }
    if (b === EARTH) yield* paveGround(G, nc, nr, (k) => hs[k], (k, h) => { hs[k] = h; }); // (every runway's paving over the ground drawn round it)
    // positions in the frame at a0 (origin on the sea-level sphere, x east, y up, z depth)
    const pos = patch.mesh.geometry.attributes.position.array, nor = patch.mesh.geometry.attributes.normal.array;
    const uv = patch.mesh.geometry.attributes.uv.array, colr = patch.mesh.geometry.attributes.color.array;
    const sd = new Float64Array(nc), cd = new Float64Array(nc);
    for (let i = 0; i < nc; i++) { sd[i] = Math.sin(sx[i] / (R * kl)); cd[i] = Math.cos(sx[i] / (R * kl)); }
    let al0 = (a0 % TAU) * R * kl;
    if (al0 < 0) al0 += TAU * R * kl;
    const uo = al0 % (TILE * UVP), vo = z0 % (TILE * UVP); // (whole TILE·UVP repeats: the detail map at ×1 samples what it did with % TILE, and the water's 1/4 and 3/4 are seamless east and west)
    for (let j = 0; j < nr; j++) {
      const cp = Math.cos(G.phi[j]), sp = Math.sin(G.phi[j]);
      for (let i = 0; i < nc; i++) {
        const k = j * nc + i, r = R + hs[k];
        pos[k * 3] = -r * cp * sd[i]; pos[k * 3 + 1] = r * cp * cd[i] - R; pos[k * 3 + 2] = r * sp;
        uv[k * 2] = (sx[i] + uo) / TILE; uv[k * 2 + 1] = (sz[j] + vo) / TILE;
      }
    }
    const out = [0, 0, 0], tn = patch.tn, nightA = patch.mesh.geometry.attributes.aNight.array;
    for (let jk = 0; jk < nr * nc; jk++) {
      const j = (jk / nc) | 0, i = jk - j * nc;
      const k = j * nc + i, i0 = i > 0 ? k - 1 : k, i1 = i < nc - 1 ? k + 1 : k, j0 = j > 0 ? k - nc : k, j1 = j < nr - 1 ? k + nc : k;
      const ax = pos[i1 * 3] - pos[i0 * 3], ay = pos[i1 * 3 + 1] - pos[i0 * 3 + 1], az = pos[i1 * 3 + 2] - pos[i0 * 3 + 2];
      const bx = pos[j1 * 3] - pos[j0 * 3], by = pos[j1 * 3 + 1] - pos[j0 * 3 + 1], bz = pos[j1 * 3 + 2] - pos[j0 * 3 + 2];
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      nor[k * 3] = nx; nor[k * 3 + 1] = ny; nor[k * 3 + 2] = nz;
      // slope against the local vertical
      const cp = Math.cos(G.phi[j]), ux = -cp * sd[i], uy = cp * cd[i], uz = Math.sin(G.phi[j]);
      const cu = nx * ux + ny * uy + nz * uz, slope = 1 - cu, tan = Math.max(0.004, Math.sqrt(Math.max(0, 1 - cu * cu)) / Math.max(cu, 0.1));
      tn[k] = tan;
      nightA[k] = groundPaint(c, b, G.al[i], sz[j], G.ang[i], G.z[j], G.phi[j], G.ea[i], G.half[i], Math.max(G.dx[i], G.dz[j]), hs[k], cn[k], dk[k], slope, tan, wl[k], wp[k], rdw[k], rvw[k], out);
      colr[k * 3] = lin(out[0]); colr[k * 3 + 1] = lin(out[1]); colr[k * 3 + 2] = lin(out[2]);
      if (i === nc - 1) yield;
    }
    const tg = patch.mesh.geometry;
    for (const a of ['position', 'normal', 'uv', 'color', 'aNight']) tg.attributes[a].needsUpdate = true;
    // the frame sits on the equator at a0; away from it the patch lies far off its origin, so centre the
    // culling sphere on the patch's middle vertex or the whole ground gets culled at high latitudes
    const mid = (patch.m * nc + patch.n) * 3;
    for (const g of [tg, patch.ocean.geometry, patch.inland.geometry]) g.boundingSphere.center.set(pos[mid], pos[mid + 1], pos[mid + 2]);
    tg.boundingSphere.radius = span * 1.6 + c.hmax;
    patch.ocean.visible = !!b.ocean;
    if (!b.ocean) patch.seaBk = null; // ([WP15] no sea's sheet to cut into blocks: seaSheet leaves it be)
    if (b.ocean) {
      const og = patch.ocean.geometry, op = og.attributes.position.array, on = og.attributes.normal.array, oc = og.attributes.color.array, ow = og.attributes.aWater.array;
      const deep = SEA_DEEP, shal = C('#2b8bb8');
      // [WP15] the sea's noises a vertex (seaNoiseAt: Earth's sea only), at its game east and north: the UVs' metres as
      // seaFrame's uSeaUV has them, without the anchor
      const sN = b === EARTH && S.deepW && og.attributes.aSeaN ? og.attributes.aSeaN.array : null, sP = sN && og.attributes.aSeaP.array, eW = -wrapAngle(a0 - EARTH.padAngle) * R;
      for (let j = 0; j < nr; j++) {
        const cp = Math.cos(G.phi[j]), sp = Math.sin(G.phi[j]);
        for (let i = 0; i < nc; i++) {
          const k = j * nc + i, ux = -cp * sd[i], uy = cp * cd[i];
          op[k * 3] = R * ux; op[k * 3 + 1] = R * uy - R; op[k * 3 + 2] = R * sp;
          on[k * 3] = ux; on[k * 3 + 1] = uy; on[k * 3 + 2] = sp;
          const far = b === EARTH ? smoothstep(60, 400, Math.max(G.dx[i], G.dz[j])) : 0, t = Math.max(smoothstep(0, 30, -hs[k]), far);
          const foam = (1 - smoothstep(3, 16, Math.max(0, -hs[k]) / tn[k])) * (1 - smoothstep(0.2, 1.2, hs[k])) * (1 - far) * 0.85; // surf at the waterline
          if (S.deepW) { // (the water's depth, waterHook: the colour of the water itself, deepening offshore; foam and depth apart)
            seaBody(-hs[k], far, out);
            ow[k * 3] = -hs[k]; ow[k * 3 + 1] = foam; ow[k * 3 + 2] = 1;
            if (sN) seaNoiseAt(eW - sx[i] / kl, -z0 - sz[j], -hs[k], sN, sP, k); // [WP15]
            oc[k * 4] = lin(out[0]); oc[k * 4 + 1] = lin(out[1]); oc[k * 4 + 2] = lin(out[2]); oc[k * 4 + 3] = 1;
            continue;
          }
          mixC(shal, deep, t, out);
          if (foam > 0) mixC(out, FOAM, foam, out);
          oc[k * 4] = lin(out[0]); oc[k * 4 + 1] = lin(out[1]); oc[k * 4 + 2] = lin(out[2]); oc[k * 4 + 3] = Math.max(0.6 + 0.34 * t, foam);
        }
        if ((j & 7) === 7) yield;
      }
      for (const a of ['position', 'normal', 'color', 'aWater']) og.attributes[a].needsUpdate = true;
      if (sN) og.attributes.aSeaN.needsUpdate = og.attributes.aSeaP.needsUpdate = true; // [WP15]
      og.boundingSphere.radius = span * 1.6;
      // the sea runs on under the land, out of sight wherever a triangle's corners all stand well above it: those are
      // left out, within half the horizon. "Well above": 1.5 m, and more far off, where a pixel spans more ground (the
      // depth a pixel's edge samples get is worked out at its centre, so near-level surfaces far away can swap)
      const lim = 0.5 * Math.sqrt(2 * R * camAlt + camAlt * camAlt), hide = patch.hide;
      for (let j = 0; j < nr; j++) for (let i = 0; i < nc; i++) {
        const k = j * nc + i;
        hide[k] = Math.abs(sx[i]) <= lim && Math.abs(sz[j]) <= lim && hs[k] >= Math.max(1.5, Math.hypot(sx[i], sz[j], camAlt) / 200) ? 1 : 0;
      }
      if (terr.lakeMat !== terr.oceanMat) seaCullBuild(patch, og); else cullWater(patch, og); // ([WP15] the sea's sheet in blocks, drawn as they come into view: seaSheet)
    }
    // lakes and rivers: a water surface at their own level where there is water, tucked under the ground elsewhere
    let inland = false;
    if (c.mapped) {
      const ig = patch.inland.geometry, ip = ig.attributes.position.array, inr = ig.attributes.normal.array, ic = ig.attributes.color.array, iw = ig.attributes.aWater.array;
      for (let j = 0; j < nr; j++) {
        const cp = Math.cos(G.phi[j]), sp = Math.sin(G.phi[j]);
        for (let i = 0; i < nc; i++) {
          // rivers only where the cells can follow them (their level is the centre line's); lakes are flat, so everywhere
          const fine = Math.max(G.dx[i], G.dz[j]) < 160, k = j * nc + i, ux = -cp * sd[i], uy = cp * cd[i], on = wp[k] > 0.01 && (fine || lk[k] > 0.5);
          let lv = on ? wl[k] : NaN;
          if (!on) for (const q of [k - 1, k + 1, k - nc, k + nc]) if (q >= 0 && q < wp.length && wp[q] > 0.01 && (fine || lk[q] > 0.5) && !(wl[q] <= lv)) lv = wl[q];
          const r = R + (lv === lv ? lv : hs[k] - 6);
          if (on) inland = true;
          patch.hide[k] = lv === lv ? 0 : 1; // (tucked under the ground)
          ip[k * 3] = r * ux; ip[k * 3 + 1] = r * uy - R; ip[k * 3 + 2] = r * sp;
          inr[k * 3] = ux; inr[k * 3 + 1] = uy; inr[k * 3 + 2] = sp;
          const t = smoothstep(0, 14, (lv === lv ? lv : 0) - hs[k]);
          mixC(LAKE_S, LAKE_D, t, out);
          // (the water's depth, waterHook: a lake's from its floor; a river's at least WATER.river, its bed not being
          // carved in the ground; none where it is tucked away)
          iw[k * 3] = lv === lv ? Math.max(lv - hs[k], lk[k] > 0.5 ? -9 : Math.min(WATER.river, (lv - hs[k] + 0.3) * 4)) : -6; iw[k * 3 + 1] = 0; iw[k * 3 + 2] = on ? wp[k] : 0;
          if (S.deepW) mixC(LAKE_D, LAKE_B, smoothstep(4, 30, (lv === lv ? lv : 0) - hs[k]) * 0.5, out);
          ic[k * 4] = lin(out[0]); ic[k * 4 + 1] = lin(out[1]); ic[k * 4 + 2] = lin(out[2]); ic[k * 4 + 3] = on ? wp[k] * (0.55 + 0.37 * t) * smoothstep(0.1, 1.2, wl[k] - hs[k]) : 0;
        }
        if ((j & 7) === 7) yield;
      }
      for (const a of ['position', 'normal', 'color', 'aWater']) ig.attributes[a].needsUpdate = true;
      ig.boundingSphere.radius = span * 1.6 + c.hmax;
      cullWater(patch, ig);
    }
    patch.inland.visible = inland;
    // how far below sea level the ground goes (its lowest point, and how far the flat outer cells sag below the
    // surface through their corners), for groundCut
    let minH = 0;
    for (let k = 0; k < hs.length; k++) if (hs[k] < minH) minH = hs[k];
    const cell = Math.max(sx[nc - 1] - sx[nc - 2], sz[nr - 1] - sz[nr - 2]);
    Object.assign(patch, { b, a0, z0, kl, uo, vo, span, minH, sag: (cell * cell) / (8 * R), at: clock, ready: true });
  }
  // Cut a water sheet's index down to the triangles with a corner in sight (patch.hide: 1 where a vertex is not),
  // in the same order (triangles under the ground never passed the depth test, so the picture is the same).
  function cullWater(patch, g) {
    const { nc, nr, hide } = patch, ix = g.index, a = ix.array;
    let n = 0;
    for (let j = 0; j < nr - 1; j++) for (let i = 0; i < nc - 1; i++) {
      const p = j * nc + i, q = p + 1, r = p + nc, s = r + 1;
      if (!(hide[p] && hide[q] && hide[r])) { a[n++] = p; a[n++] = q; a[n++] = r; }
      if (!(hide[q] && hide[s] && hide[r])) { a[n++] = q; a[n++] = s; a[n++] = r; }
    }
    g.setDrawRange(0, n);
    ix.clearUpdateRanges(); ix.addUpdateRange(0, Math.max(n, 1)); ix.needsUpdate = true;
  }
  // The rendered ground round an airfield's paving stays under it (render only; q: Terrain.fieldAt's answer here).
  // Within a mesh cell or so of the runway it never rises over the strip's level: a coarse cell reaching in from
  // higher ground beyond the levelled strip would tilt up across it. Near the apron and taxiways, which follow the
  // ground, it sinks by as much as the detail coarse cells leave out can raise it (terrain.js: Earth's 40 m and
  // 160 m waves, 1.2 and 4 m high, dropped from cells of 12-24 and 48-96 m; damped by the levelling, 1 - w).
  function fieldGround(q, e, z, cell, h) {
    if (q.f.pad) return h; // (a Ground Battle pad: levelled, no paving to keep it under)
    const f = q.f, de = e - f.e, dz = z - f.z, u = de * f.c + dz * f.s, v = -de * f.s + dz * f.c, reach = cell * 1.5 + 2;
    if (Math.hypot(Math.max(Math.abs(u) - f.hl, 0), Math.max(Math.abs(v) - 22.5, 0)) < reach) h = Math.min(h, f.h);
    const L = fieldLayout(f);
    if (L) for (const [u0, u1, v0, v1] of L.pads) {
      if (Math.hypot(Math.max(u0 - u, 0, u - u1), Math.max(v0 - v, 0, v - v1)) < reach) return h - (1 - q.w) * (1.2 * smoothstep(12, 24, cell) + 4 * smoothstep(48, 96, cell));
    }
    return h;
  }
  // Every runway's paving kept over the coarse ground drawn round it (render only; once a patch's heights are worked
  // out, before its positions). The patch's cells grow with distance (100-400 m with the plane a few km off), and one
  // reaching across a runway from the higher ground beside it was drawn over the strip: up to 20 m over the space
  // centre's (initSpaceCentre's strips, 4 cm over the track's profile, which no clamp covered), all or half of it gone,
  // most from the side; up to 5 m over an airfield's last few hundred metres (fieldGround runs only where fieldAt says a
  // point is on the field). Only the corners of the triangles over a strip move, and only as far as it takes to bring
  // the triangle's surface over the strip down to the paving's level: at the points where the two can be furthest apart
  // (the corners of the part of the triangle over the strip and, on the space centre's, where it crosses a bend in the
  // track's profile), the least lowering in all that meets every such limit, each corner by its share, none under its
  // floor (the coast: below). A hill a cell away keeps its height: the first version of this fix lowered every vertex
  // within a cell and a half to the strip's level and drew hills 2-3 km off 20-80 m low, popping back up as the plane
  // came near. The sea beside a lowered corner rises to keep the coast where it was drawn. A generator: patchJob runs it
  // a few rounds a slice (a thousand limits or so with the craft on a runway, up to 1.5 ms a slice on High at the strip's very end, 0.2-0.9 ms elsewhere).
  // get(k), set(k, h): the heights of the patch's vertex k = j nc + i (its triangles split from the +a corner to the +z one).
  let paveNodes = null;
  const PAVE_SHORE = 0.3; // (the height under which a corner is left alone: the sea is drawn at 0 m)
  const PAVE_NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]]; // (a vertex's six edges: its cells split from the +a corner to the +z one)
  function* paveGround(G, nc, nr, get, set) {
    const rw = EARTH.runway, F = EARTH.airfields;
    if (!paveNodes) { // (the space centre's strips' vertices along the track: 10 m in the numbered ends, about 20 m between)
      paveNodes = [];
      const add = (e0, e1, step) => { const n = Math.ceil((e1 - e0) / step); for (let i = paveNodes.length ? 1 : 0; i <= n; i++) paveNodes.push(e0 + ((e1 - e0) * i) / n); };
      add(rw.from, rw.from + 60, 10); add(rw.from + 60, rw.to - 60, 20); add(rw.to - 60, rw.to, 10);
    }
    // the strip's level along it, as few straight pieces as keep within 2 cm under it (each a limit per triangle edge
    // it crosses: the strips' own vertices, 10-20 m apart, made thousands, and the limits converge slower the more alike)
    const mid = (rw.from + rw.to) / 2, ph = paveNodes.map((e) => terrainHeight(EARTH, siteAngle(EARTH, e))), nu = [paveNodes[0] - mid], nh = [ph[0] - 0.02];
    for (let i = 0, j = 2; i < ph.length - 1; j++) {
      let ok = j < ph.length;
      for (let q = i + 1; ok && q < j; q++) ok = ph[i] + ((ph[j] - ph[i]) * (paveNodes[q] - paveNodes[i])) / (paveNodes[j] - paveNodes[i]) - 0.02 <= ph[q];
      if (!ok) { i = j - 1; nu.push(paveNodes[i] - mid); nh.push(ph[i] - 0.02); }
    }
    const strips = [{ E: mid, Z: 0, c: 1, s: 0, hl: (rw.to - rw.from) / 2, h: null }];
    for (const k in F) strips.push({ E: F[k].e, Z: F[k].z, c: F[k].c, s: F[k].s, hl: F[k].hl, h: F[k].h });
    const HW = 22.5, KV = [], KW = [], KT = [], loc = new Map(), ids = [], U = [0, 0, 0], V = [0, 0, 0], I = [0, 0, 0];
    const level = (S, u) => { // the paving's level at u, less 1 mm (and the space centre's 2 cm pieces); the strips stand 4-5 cm over it
      if (S.h !== null) return S.h - 0.001;
      let a = 0, b = nu.length - 1;
      if (u <= nu[0]) return nh[0] - 0.001;
      if (u >= nu[b]) return nh[b] - 0.001;
      while (b - a > 1) { const m = (a + b) >> 1; if (nu[m] <= u) a = m; else b = m; }
      return nh[a] + ((nh[b] - nh[a]) * (u - nu[a])) / (nu[b] - nu[a]) - 0.001;
    };
    const clip = (P, ax, sg, lim) => { // P's part where sg * P[ax] <= lim
      const O = [];
      for (let q = 0; q < P.length; q++) {
        const A = P[q], B = P[(q + 1) % P.length], da = sg * A[ax] - lim, db = sg * B[ax] - lim;
        if (da <= 0) O.push(A);
        if ((da < 0 && db > 0) || (da > 0 && db < 0)) { const t = da / (da - db); O.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]); }
      }
      return O;
    };
    const limit = (S, p) => { // a limit at p: the triangle I's surface there at or under the paving's level
      const d = (V[1] - V[2]) * (U[0] - U[2]) + (U[2] - U[1]) * (V[0] - V[2]);
      if (Math.abs(d) < 1e-9) return;
      const w0 = Math.max(0, ((V[1] - V[2]) * (p[0] - U[2]) + (U[2] - U[1]) * (p[1] - V[2])) / d), w1 = Math.max(0, ((V[2] - V[0]) * (p[0] - U[2]) + (U[0] - U[2]) * (p[1] - V[2])) / d);
      const w2 = Math.max(0, 1 - w0 - w1), sw = w0 + w1 + w2; // (on an edge, rounding can leave a weight a hair under 0)
      KV.push(I[0], I[1], I[2]); KW.push(w0 / sw, w1 / sw, w2 / sw); KT.push(level(S, p[0]));
    };
    for (const S of strips) {
      const ex = S.hl * Math.abs(S.c) + HW * Math.abs(S.s), ez = S.hl * Math.abs(S.s) + HW * Math.abs(S.c);
      for (let i = 0; i < nc - 1; i++) {
        if (G.ea[i + 1] > S.E + ex || G.ea[i] < S.E - ex) continue; // (game east falls as i rises)
        for (let j = 0; j < nr - 1; j++) {
          if (G.z[j] > S.Z + ez || G.z[j + 1] < S.Z - ez) continue;
          const k = j * nc + i;
          for (const T of [[k, k + 1, k + nc], [k + 1, k + nc + 1, k + nc]]) {
            for (let q = 0; q < 3; q++) {
              const ii = T[q] % nc, jj = (T[q] - ii) / nc, de = G.ea[ii] - S.E, dz = G.z[jj] - S.Z;
              U[q] = de * S.c + dz * S.s; V[q] = -de * S.s + dz * S.c; I[q] = T[q];
            }
            if (Math.min(...U) >= S.hl || Math.max(...U) <= -S.hl || Math.min(...V) >= HW || Math.max(...V) <= -HW) continue;
            let P = [[U[0], V[0]], [U[1], V[1]], [U[2], V[2]]];
            P = clip(clip(clip(clip(P, 0, 1, S.hl), 0, -1, S.hl), 1, 1, HW), 1, -1, HW);
            if (!P.length) continue;
            for (let q = 0; q < P.length; q++) {
              limit(S, P[q]);
              if (S.h !== null) continue;
              const A = P[q], B = P[(q + 1) % P.length], lo = Math.min(A[0], B[0]), hi = Math.max(A[0], B[0]);
              if (hi - lo < 1e-6) continue;
              for (const u of nu) if (u > lo && u < hi) { const t = (u - A[0]) / (B[0] - A[0]); limit(S, [u, A[1] + (B[1] - A[1]) * t]); }
            }
          }
        }
      }
    }
    const n = KT.length;
    if (!n) return;
    yield;
    // the corners' heights, by their own index here (H), and each limit's corners by it (KI)
    const KI = new Int32Array(n * 3);
    for (let q = 0; q < n * 3; q++) { let x = loc.get(KV[q]); if (x === undefined) { x = ids.length; loc.set(KV[q], x); ids.push(KV[q]); } KI[q] = x; }
    const H = new Float64Array(ids.length), H0 = new Float64Array(ids.length), L0 = new Float64Array(ids.length).fill(Infinity), mu = new Float64Array(ids.length);
    const lam = new Float64Array(n), W2 = new Float64Array(n);
    for (let x = 0; x < ids.length; x++) H0[x] = H[x] = get(ids[x]);
    for (let c = 0; c < n; c++) { W2[c] = KW[c * 3] ** 2 + KW[c * 3 + 1] ** 2 + KW[c * 3 + 2] ** 2; for (let q = 0; q < 3; q++) L0[KI[c * 3 + q]] = Math.min(L0[KI[c * 3 + q]], KT[c]); }
    // Each corner's floor: PAVE_SHORE, or where it stands if lower. A corner in the sea is never moved, and none is
    // taken under the sea's 0 m surface (sharing a limit's lowering among all its corners, a shore vertex at +1 m
    // among them, had drawn land beside the runways as sea). The floor is not the paving's own level: a corner just
    // under it pinned there left the whole lowering to the far corner of a long, thin cell, a hillside 2 km off pulled
    // down 40 m that swelled back up on the approach. (The pavings are all 20 m up or more, so every limit can be met.)
    for (let x = 0; x < ids.length; x++) L0[x] = Math.min(H0[x], PAVE_SHORE);
    const over = (c) => H[KI[c * 3]] * KW[c * 3] + H[KI[c * 3 + 1]] * KW[c * 3 + 1] + H[KI[c * 3 + 2]] * KW[c * 3 + 2] - KT[c];
    // the least lowering (in the sum of squares) that meets every limit over the floors: Hildreth's method, each limit
    // in turn taking back what it had asked of its corners and asking again what it needs now (lam: what each asks, by
    // its weights), then each of its corners' floors the same (mu: what each gives back). The lowering is all but
    // settled within ten rounds (what follows shuffles the asks among limits that agree), so 16 at most.
    for (let it = 0; it < 16; it++) {
      let most = 0;
      for (let c = 0; c < n; c++) {
        const l = Math.max(0, lam[c] + over(c) / W2[c]), d = l - lam[c];
        if (d === 0) continue;
        lam[c] = l; most = Math.max(most, Math.abs(d));
        for (let q = 0; q < 3; q++) {
          const x = KI[c * 3 + q], m = Math.max(0, mu[x] + L0[x] - (H[x] -= d * KW[c * 3 + q]));
          H[x] += m - mu[x]; mu[x] = m;
        }
      }
      if (most < 0.001) break;
      if (it % 4 === 3) yield;
    }
    // What is left over (lowering only ever helps every other limit) comes from the corners still over their floors.
    // Every limit is met so: its corners all on their floors stand at PAVE_SHORE or under, below its level. (Only a
    // paving under PAVE_SHORE would take its corners over it under their floors.)
    for (let c = 0; c < n; c++) {
      let x = over(c);
      for (let r = 0; r < 3 && x > 1e-9; r++) {
        let sw = 0;
        for (let q = 0; q < 3; q++) if (KW[c * 3 + q] > 1e-9 && H[KI[c * 3 + q]] > L0[KI[c * 3 + q]]) sw += KW[c * 3 + q];
        if (!sw) break;
        for (let q = 0; q < 3; q++) {
          const y = KI[c * 3 + q], w = KW[c * 3 + q];
          if (w <= 1e-9 || H[y] <= L0[y]) continue;
          const d = Math.min(x / sw, H[y] - L0[y]);
          H[y] -= d; x -= d * w;
        }
      }
      if (x > 1e-9) for (let q = 0; q < 3; q++) if (KW[c * 3 + q] > 1e-9 && H0[KI[c * 3 + q]] > KT[c]) H[KI[c * 3 + q]] -= x; // (never here, as above)
    }
    // The shore kept. A corner lowered beside a vertex in the sea (under PAVE_SHORE, which the floors never move) would
    // move the coast drawn along their edge inland: a runway runs 500 m from the sea, and a cell reaching from 57 m
    // ground over its strip to -20 m sea a few hundred metres off drew a band of the land beside it as sea (27 m wide
    // along kilometres of coast). So the sea vertex rises (staying under 0) until the point on that edge that stood at
    // PAVE_SHORE stands at 0 or over again, as far as the limits it is in allow (their paving first) and the sea beside
    // it (below). Then no land drawn becomes sea: in any triangle, what stood at PAVE_SHORE or more lies between its corners there (on their floors,
    // at PAVE_SHORE or more) and the points on its edges that stood at PAVE_SHORE (each at 0 or over now: its land end
    // lowered and its sea end raised to match, or either end unmoved or raised).
    const up = new Map(), lims = new Map();
    for (let x = 0; x < ids.length; x++) {
      if (!(H[x] < H0[x])) continue;
      const i = ids[x] % nc, j = (ids[x] - i) / nc;
      for (const [di, dj] of PAVE_NB) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= nc || jj >= nr) continue;
        const k = jj * nc + ii, hb = get(k);
        if (hb >= PAVE_SHORE) continue;
        const t = (PAVE_SHORE - H0[x]) / (hb - H0[x]), need = (-(1 - t) * H[x]) / t; // (t: where along the edge from x it stood at PAVE_SHORE)
        if (need > (up.has(k) ? up.get(k) : hb)) up.set(k, need);
      }
    }
    if (up.size) for (let c = 0; c < n; c++) for (let q = 0; q < 3; q++) { const k = ids[KI[c * 3 + q]]; if (up.has(k)) { if (!lims.has(k)) lims.set(k, []); lims.get(k).push(c, q); } }
    for (const [k, need] of up) {
      // and no higher than keeps the sea drawn beside it sea: along each edge to land, the point that stood at 0 stays
      // at PAVE_SHORE or under (raised for the land alone, a sea vertex drew slivers of land up to 8 m out of the sea
      // where it also met land left as it was, past a strip's end). Where the two disagree (a coarse cell far off: the
      // land beside it can't keep its coast both ways) it goes halfway, the coast moving a little each way (each 4 m
      // at most, where all for the land had raised the sea up to 8 m and all for the sea sunk the land up to 7 m).
      const x = loc.get(k), hb = get(k), i = k % nc, j = (k - i) / nc;
      let h = need, cap = Infinity;
      for (const [di, dj] of PAVE_NB) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= nc || jj >= nr) continue;
        const ky = jj * nc + ii, hy = get(ky), y = loc.get(ky);
        if (!(hy > 0)) continue;
        const s = -hb / (hy - hb); // (where along the edge from k it stood at 0)
        cap = Math.min(cap, (PAVE_SHORE - s * (y === undefined ? hy : H[y])) / (1 - s));
      }
      if (cap < h) h = Math.max(hb, (h + cap) / 2);
      if (x === undefined) { if (h > hb) set(k, h); continue; }
      let d = h - H[x];
      const L = lims.get(k);
      for (let p = 0; p < L.length; p += 2) { const w = KW[L[p] * 3 + L[p + 1]]; if (w > 1e-9) d = Math.min(d, -over(L[p]) / w); }
      if (d > 0) H[x] += d;
    }
    for (let x = 0; x < ids.length; x++) if (H[x] !== H0[x]) set(ids[x], H[x]);
  }
  // Swap the freshly built patch in (the scenery is placed on the patch on show, so it follows).
  function swapPatch() {
    const old = patch;
    patch = patchB; patchB = old;
    old.frame.visible = false;
    S.scenery.dirty = true;
    patchGen++;
  }
  // A whole patch at once, when there is nothing usable on show (another body, a jump across the map).
  function buildPatchNow(b, a0, z0, span, camAlt) {
    pjob = null;
    if (bandWait) { bandWait = false; AR.bjob = null; AR.bDone = false; NF.waits = false; NF.ready = null; } // (the patch waiting for the arena's and the near ground's seams is overwritten)
    const job = patchJob(patchB, b, a0, z0, span, camAlt);
    while (!job.next().done);
    swapPatch();
  }
  // Height of the rendered terrain mesh (what the eye sees), or null outside it.
  function bsearch(a, v) {
    let lo = 0, hi = a.length - 2;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (a[mid] <= v) lo = mid; else hi = mid - 1; }
    return lo;
  }
  function meshHeight(b, a, zz) {
    if (!patch.b || patch.b !== b) return null;
    const s = wrapAngle(a - patch.a0) * b.radius * patch.kl, sx = patch.sx, sz = patch.sz, z = zz - patch.z0;
    if (Math.abs(s) >= patch.span * 0.999 || Math.abs(z) >= patch.span * 0.999) return null;
    const i = bsearch(sx, s), j = bsearch(sz, z), nc = patch.nc;
    const tx = (s - sx[i]) / (sx[i + 1] - sx[i]), tz = (z - sz[j]) / (sz[j + 1] - sz[j]), h = patch.h, k = j * nc + i;
    return lerp(lerp(h[k], h[k + 1], tx), lerp(h[k + nc], h[k + nc + 1], tx), tz);
  }
  // The ground as drawn (not the sea over it): an arena's own mesh inside its footprint, the near ground round the craft
  // inside its cut (the physics' own heights, berms and all), else the patch with the arenas' berms added (the patch
  // leaves them to the arena mesh); off the patch, the ground the physics has.
  function drawnAt(b, a, z) {
    if (b === EARTH) { const h = arenaAt(a, z); if (h != null) return h; }
    const hn = nearAt(b, a, z);
    if (hn != null) return hn;
    const h = meshHeight(b, a, z);
    if (h == null) return Terrain.heightAt(b, a, z);
    return b === EARTH ? h + Terrain.bermAt(-wrapAngle(a - EARTH.padAngle) * b.radius, z) : h;
  }
  function groundAt(b, a, z) {
    if (b.star) return 0;
    let h = b === EARTH ? arenaAt(a, z) : null;
    if (h == null) h = nearAt(b, a, z);
    if (h == null) h = meshHeight(b, a, z);
    if (h == null) h = h3dAt(cfgOf(b), a, z);
    return b.ocean ? Math.max(h, 0) : h;
  }
  // Distance from the edge of the track (where the ground is the 2D profile).
  function offTrack(b, a, z) { return Math.abs(z) - (b === EARTH ? trackHalf(-wrapAngle(a - EARTH.padAngle) * b.radius) : 25); }
  // Built ground at one point.
  function builtAt(b, a, z) {
    const e = b === EARTH ? -wrapAngle(a - EARTH.padAngle) * b.radius : 1e9;
    const half = b === EARTH ? trackHalf(e) : 25, bl = b === EARTH ? trackBlend(e) : 150;
    let B = 1 - smoothstep(half, half + bl, Math.abs(z));
    if (b === EARTH && e > 0 && e < 2000) B = Math.max(B, apronW(e, z));
    return B;
  }

  // ------------------------------------------------------------------ the Ground Battle arenas' own ground
  // What you see is what you hit. Inside an arena marked clear (Highland Ridge, on the real map) the terrain patch is cut
  // away and the ground is drawn by a mesh of its own, built once from the very heights the physics stands on (the map's
  // relief, the pads, the berms), so a shell bursts on the crest you see and a tank behind a rise is behind the rise you
  // see. It is a quadtree on the height map's own texel grid (the map is bilinear: its creases fall on the mesh's lines):
  // cells about 32 m across, split down to 2 m wherever the ground between their corners is more than tol off (looked at
  // in the middle and halfway along each edge) and always over a berm. Outside the box it blends over ARENA.hole metres
  // into the patch's own drawn ground, colours and normals (done again whenever the patch is swapped), and the patch is cut
  // away (its shader discards) only that far out; beyond, to the rim, the mesh runs on 0.4 m under the patch, so the seam
  // has neither a crack nor two surfaces fighting. Built a few milliseconds a frame once the camera is within 6 km in
  // ground play (groundPlay: an old plane from a nearby airfield never pays for it), then kept for the session. Its
  // colours are the patch's own, taken at each vertex from the patch on show (arenaBandJob), so it looks just as the
  // patch would; its own (groundPaint at a fine cell) only where the patch doesn't reach.
  const ARENA = { near: 6000, rim: 200, hole: 150, kx: 8, ky: 16, D: 16, tuck: 0.4, lit: [500, 1200] };
  // The arena's jobs (arenaGeoJob, arenaMeshJob, arenaBandJob) yield once the frame's slice is spent (arenaUntil: set by
  // updateArena before each step, its budget's end), looked at every few units of work, so no step runs much past it
  // however slow the device; their few big allocations each have a step of their own
  let arenaUntil = Infinity;
  const spent = () => performance.now() >= arenaUntil;
  const AR = { A: null, hi: null, job: null, ms: 0, slice: 0, step: 0, nStep: 0, stepAt: '', geo: null, mesh: null, frame: null, on: false, gen: -1, a0: 0, k: 0, bjob: null, bP: null, bms: 0, bb: null, bDone: false };
  let patchGen = 0, bandWait = false; // (counts patch swaps: the arena's seam follows the patch on show; a done patch waiting for its seams: the arena's, the near ground's, seamSync)
  // The quadtree and its vertices (pure: no GPU), a few heights at a time. hi: the quality (tol 0.1 m, else 0.13).
  function* arenaGeoJob(A, hi) {
    const c = cfgOf(EARTH), R = EARTH.radius, EM = Terrain.earthMap, W = EM.W, HH = EM.H, B = A.box, tol = hi ? 0.1 : 0.13;
    const { kx, ky, D } = ARENA, far = ARENA.rim + 50, Ef = (a) => -wrapAngle(a - EARTH.padAngle) * R;
    // the box and its rim on the texel grid (X east along the map's rows, Y south down its columns)
    let X0 = Infinity, X1 = -Infinity, Y0 = Infinity, Y1 = -Infinity;
    for (const [e, z] of [[B.e0 - far, B.z0 - far], [B.e1 + far, B.z0 - far], [B.e0 - far, B.z1 + far], [B.e1 + far, B.z1 + far]]) {
      const g = Terrain.toGeo(siteAngle(EARTH, e), z / R), X = (g.lon / TAU + 0.5) * W - 0.5, Y = (0.5 - g.lat / Math.PI) * HH - 0.5;
      X0 = Math.min(X0, X); X1 = Math.max(X1, X); Y0 = Math.min(Y0, Y); Y1 = Math.max(Y1, Y);
    }
    X0 = Math.floor(X0); Y0 = Math.floor(Y0);
    const NX = Math.ceil((X1 - X0) * kx), NY = Math.ceil((Y1 - Y0) * ky), fx = kx * D, fy = ky * D, K = NX * D + 1;
    // points on the finest grid: where they are (cheap), and their heights when asked (h3dAt: the physics' own)
    // (which point a grid spot is: an open-addressed table of its own, sized once, so it never stops a frame to grow as a
    // Map does: about 2.7 slots a point; it doubles in the unlikely case it fills past half)
    // Each point's angle, depth, east and height (NaN until asked), and its ground's darkness, road, river, water level
    // and presence (float32, as the mesh keeps them): typed arrays the table's half long, doubled with it (plain arrays
    // grow by half as they fill: nine copies in one step, tens of milliseconds on a phone).
    let HB = 18, hk = new Int32Array(1 << HB).fill(-1), hv = new Int32Array(1 << HB);
    const slot = (k) => { const m = (1 << HB) - 1; let h = Math.imul(k, 0x9E3779B1) >>> (32 - HB); while (hk[h] !== -1 && hk[h] !== k) h = (h + 1) & m; return h; };
    const find = (k) => { const h = slot(k); return hk[h] === k ? hv[h] : undefined; };
    const PA = [Float64Array, Float64Array, Float64Array, Float64Array, Float32Array, Float32Array, Float32Array, Float32Array, Float32Array], P = [];
    yield;
    for (const T of PA) { P.push(new T(1 << (HB - 1))); yield; }
    let [pa, pz, pe, ph, pdk, prd, prv, pwl, pwp] = P, np = 0;
    const o = {};
    let evals = 0;
    const pt = (ix, iy) => {
      const k = iy * K + ix, h = slot(k);
      if (hk[h] === k) return hv[h];
      Terrain.toSim(((X0 + ix / fx + 0.5) / W - 0.5) * TAU, (0.5 - (Y0 + iy / fy + 0.5) / HH) * Math.PI, o);
      const i = np++;
      hk[h] = k; hv[h] = i;
      pa[i] = o.a; pz[i] = o.phi * R; pe[i] = Ef(o.a); ph[i] = NaN;
      if (np >= 1 << (HB - 1)) { // (grow: every point again into a table twice the size, and the points' arrays with it)
        const ok = hk, ov = hv;
        HB++; hk = new Int32Array(1 << HB).fill(-1); hv = new Int32Array(1 << HB);
        for (let q = 0; q < ok.length; q++) if (ok[q] !== -1) { const g = slot(ok[q]); hk[g] = ok[q]; hv[g] = ov[q]; }
        const up = (a) => { const b = new a.constructor(1 << (HB - 1)); b.set(a); return b; };
        [pa, pz, pe, ph, pdk, prd, prv, pwl, pwp] = [pa, pz, pe, ph, pdk, prd, prv, pwl, pwp].map(up);
      }
      return i;
    };
    const hOf = (i) => {
      if (ph[i] === ph[i]) return ph[i];
      const h = h3dAt(c, pa[i], pz[i]), EW = Terrain.water;
      ph[i] = h; pdk[i] = Terrain.dark(); prd[i] = EW.road; prv[i] = EW.river; pwl[i] = EW.level; pwp[i] = EW.pres;
      evals++;
      return h;
    };
    const inside = (i, m) => pe[i] >= B.e0 - m && pe[i] <= B.e1 + m && pz[i] >= B.z0 - m && pz[i] <= B.z1 + m;
    const berms = A.berms || [], roads = A === EARTH.arenas.highland && typeof Props !== 'undefined' && Props.paintReady();
    const TP = [0.5, 0.5, 0.5, 0, 0, 0.5, 1, 0.5, 0.5, 1];
    yield;
    const node = (X, Y, s) => ({ ix: X, iy: Y, s, k: null, v: [pt(X, Y), pt(X + s, Y), pt(X, Y + s), pt(X + s, Y + s)], c: -1, f: null });
    const roots = new Array(NX * NY).fill(null), todo = [];
    for (let j = 0, m = 0; j < NY; j++) {
      for (let i = 0; i < NX; i++) {
        if ((++m & 7) === 0 && spent()) yield;
        const ix = i * D, iy = j * D, v = [pt(ix, iy), pt(ix + D, iy), pt(ix, iy + D), pt(ix + D, iy + D)];
        if (!v.some((q) => inside(q, far))) continue; // (off the rim: no cell)
        todo.push((roots[j * NX + i] = { ix, iy, s: D, k: null, v, c: -1, f: null }));
      }
    }
    yield;
    let steps = 0;
    while (todo.length) {
      const N = todo.pop(), v = N.v;
      if (spent()) yield; // (a cell is up to nine heights)
      let e0 = Infinity, e1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const q of v) { e0 = Math.min(e0, pe[q]); e1 = Math.max(e1, pe[q]); z0 = Math.min(z0, pz[q]); z1 = Math.max(z1, pz[q]); }
      for (const q of v) hOf(q);
      if (N.s < 2 || e1 < B.e0 || e0 > B.e1 || z1 < B.z0 || z0 > B.z1) continue; // (the finest, or wholly outside the box: as it is)
      let split = false;
      for (const bm of berms) if (e1 > bm.e - 19 && e0 < bm.e + 19 && z1 > bm.z - 19 && z0 < bm.z + 19) { split = true; break; }
      if (!split && N.s > 4 && roads && Props.roadIn(e0, e1, z0, z1, 0.5)) split = true; // (and down to about 8 m along the dirt roads painted on it: props.js; 4 m cells made more points than its table holds, and the table grew inside one step)
      const h00 = ph[v[0]], h10 = ph[v[1]], h01 = ph[v[2]], h11 = ph[v[3]], s = N.s, hs = s / 2;
      N.c = pt(N.ix + hs, N.iy + hs);
      for (let t = 0; t < 10 && !split; t += 2) {
        const x = TP[t], y = TP[t + 1], q = pt(N.ix + x * s, N.iy + y * s);
        if (Math.abs(hOf(q) - ((h00 * (1 - x) + h10 * x) * (1 - y) + (h01 * (1 - x) + h11 * x) * y)) > tol) split = true;
      }
      if (split) {
        const X = N.ix, Y = N.iy;
        N.k = [node(X, Y, hs), node(X + hs, Y, hs), node(X, Y + hs, hs), node(X + hs, Y + hs, hs)];
        todo.push(N.k[0], N.k[1], N.k[2], N.k[3]);
      }
    }
    // the mesh's vertices: the leaves' corners, and the middles of leaves with a finer neighbour's corners on their edges
    // (drawn as a fan round the middle, so no crack opens along a T-junction); those outside the box first (the seam's)
    const leaves = [], corner = new Uint8Array(np);
    const walk = (N) => { if (N.k) for (const q of N.k) walk(q); else { leaves.push(N); for (const q of N.v) corner[q] = 1; } };
    for (let r = 0; r < roots.length; r++) { if (roots[r]) walk(roots[r]); if ((r & 3) === 3 && spent()) yield; }
    yield;
    let nt = 0; // (the triangles' corners: two triangles a leaf, or its fan's)
    for (const N of leaves) {
      if ((++steps & 15) === 0 && spent()) yield;
      if (N.s < 2) { nt += 6; continue; }
      const s = N.s, f = [];
      // the loop round its edge, counter-clockwise in (x, y): along y = 0, x = 1, y = 1, x = 0; u is how far round (0..4)
      const edge = (side) => {
        for (let t = 0; t < s; t++) {
          const x = side === 0 ? t : side === 1 ? s : side === 2 ? s - t : 0, y = side === 0 ? 0 : side === 1 ? t : side === 2 ? s : s - t;
          const q = find((N.iy + y) * K + N.ix + x);
          if (q !== undefined && corner[q]) f.push(side + t / s, x / s, y / s, q);
        }
      };
      for (let side = 0; side < 4; side++) edge(side);
      if (f.length > 16) { N.f = f; if (N.c < 0) N.c = pt(N.ix + s / 2, N.iy + s / 2); hOf(N.c); } // (more than its 4 corners)
      nt += N.f ? (f.length / 4) * 3 : 6;
    }
    const use = new Int32Array(np).fill(-1), list = [];
    yield;
    for (let l = 0; l < leaves.length; l++) { const N = leaves[l]; for (const q of N.v) use[q] = 0; if (N.f) use[N.c] = 0; if ((l & 255) === 255 && spent()) yield; }
    yield;
    const dOf = (i) => Math.hypot(Math.max(B.e0 - pe[i], 0, pe[i] - B.e1), Math.max(B.z0 - pz[i], 0, pz[i] - B.z1));
    for (const pass of [0, 1]) for (let i = 0; i < np; i++) { if (use[i] === 0 && (dOf(i) > 0) === !pass) { use[i] = 1; list.push(i); } if ((i & 511) === 511 && spent()) yield; }
    const n = list.length, mv = new Int32Array(np).fill(-1);
    yield;
    for (let k = 0; k < n; k++) { mv[list[k]] = k; if ((k & 4095) === 4095 && spent()) yield; }
    let nb = 0;
    while (nb < n && dOf(list[nb]) > 0) nb++;
    yield;
    const va = new Float64Array(n), vz = new Float64Array(n), ve = new Float64Array(n), vd = new Float32Array(n), hx = new Float64Array(n), H = new Float32Array(n);
    const dk = new Float32Array(n), rd = new Float32Array(n), rv = new Float32Array(n), wl = new Float32Array(n), wp = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      const q = list[k];
      va[k] = pa[q]; vz[k] = pz[q]; ve[k] = pe[q]; vd[k] = dOf(q); hx[k] = H[k] = hOf(q);
      dk[k] = pdk[q]; rd[k] = prd[q]; rv[k] = prv[q]; wl[k] = pwl[q]; wp[k] = pwp[q];
      if ((k & 511) === 511 && spent()) yield;
    }
    yield;
    // the triangles: two a leaf, or its fan (straight into the index buffer the mesh draws)
    const tri = n < 65536 ? new Uint16Array(nt) : new Uint32Array(nt);
    yield;
    for (let l = 0, w = 0; l < leaves.length; l++) {
      const N = leaves[l], v = N.v, m = [mv[v[0]], mv[v[1]], mv[v[2]], mv[v[3]]];
      N.v = m;
      if ((l & 255) === 255 && spent()) yield;
      if (!N.f) { tri[w++] = m[0]; tri[w++] = m[1]; tri[w++] = m[2]; tri[w++] = m[1]; tri[w++] = m[3]; tri[w++] = m[2]; continue; }
      const f = N.f, cm = mv[N.c], L = f.length / 4;
      for (let k = 0; k < L; k++) { f[k * 4 + 3] = mv[f[k * 4 + 3]]; }
      for (let k = 0; k < L; k++) { tri[w++] = cm; tri[w++] = f[k * 4 + 3]; tri[w++] = f[((k + 1) % L) * 4 + 3]; }
      N.c = cm;
    }
    yield;
    // The quadtree, packed into typed arrays for the session (geoAt walks them): as objects (36k cells, their corner and
    // child lists, the fans) it would be 3.6 MB of the heap that every major collection marks for as long as the game
    // runs. Per cell: its corner (ix, iy) and size s, its first child (the four in a row; -1: a leaf), its four corners
    // v (vertex indices), its middle c, and its fan's run in Fa (f0, -1: none; fl long). root: each root cell's, or -1.
    let nn = 0, nf = 0;
    const count = (N) => { nn++; if (N.f) nf += N.f.length; if (N.k) for (const q of N.k) count(q); };
    for (let r = 0; r < roots.length; r++) { if (roots[r]) count(roots[r]); if ((r & 3) === 3 && spent()) yield; }
    const Q = { ix: new Int32Array(nn), iy: new Int32Array(nn), s: new Int32Array(nn), k: new Int32Array(nn), v: new Int32Array(nn * 4), c: new Int32Array(nn), f0: new Int32Array(nn), fl: new Int32Array(nn), Fa: new Float64Array(nf), root: new Int32Array(roots.length).fill(-1) };
    yield;
    let at = 0, fa = 0;
    const pack = (N, q) => {
      Q.ix[q] = N.ix; Q.iy[q] = N.iy; Q.s[q] = N.s; Q.c[q] = N.c; Q.v.set(N.v, q * 4);
      if (N.f) { Q.f0[q] = fa; Q.fl[q] = N.f.length; Q.Fa.set(N.f, fa); fa += N.f.length; } else { Q.f0[q] = -1; Q.fl[q] = 0; }
      if (!N.k) { Q.k[q] = -1; return; }
      const k0 = (Q.k[q] = at); at += 4;
      for (let i = 0; i < 4; i++) pack(N.k[i], k0 + i);
    };
    for (let r = 0; r < roots.length; r++) { if (roots[r]) { const q = at++; Q.root[r] = q; pack(roots[r], q); } if ((r & 3) === 3 && spent()) yield; }
    yield;
    return { A, W, HH, X0, Y0, NX, NY, fx, fy, Q, n, nb, va, vz, ve, vd, hx, H, dk, rd, rv, wl, wp, tri, leaves: leaves.length, evals, pts: np };
  }
  // The ground on the mesh at (a, z): its own triangles' height (Hv: the heights to read, G.H as drawn), or null off it
  function geoAt(G, a, z, Hv = G.H) {
    const g = Terrain.toGeo(a, z / EARTH.radius), D = ARENA.D;
    const fx = ((g.lon / TAU + 0.5) * G.W - 0.5 - G.X0) * G.fx, fy = ((0.5 - g.lat / Math.PI) * G.HH - 0.5 - G.Y0) * G.fy;
    const i = Math.floor(fx / D), j = Math.floor(fy / D);
    if (i < 0 || j < 0 || i >= G.NX || j >= G.NY) return null;
    const Q = G.Q;
    let N = Q.root[j * G.NX + i];
    if (N < 0) return null;
    while (Q.k[N] >= 0) { const h = Q.s[N] / 2; N = Q.k[N] + (fy - Q.iy[N] >= h ? 2 : 0) + (fx - Q.ix[N] >= h ? 1 : 0); }
    const x = (fx - Q.ix[N]) / Q.s[N], y = (fy - Q.iy[N]) / Q.s[N], m = N * 4, V = Q.v;
    if (Q.f0[N] < 0) {
      if (x + y <= 1) return Hv[V[m]] + (Hv[V[m + 1]] - Hv[V[m]]) * x + (Hv[V[m + 2]] - Hv[V[m]]) * y;
      return Hv[V[m + 3]] + (Hv[V[m + 2]] - Hv[V[m + 3]]) * (1 - x) + (Hv[V[m + 1]] - Hv[V[m + 3]]) * (1 - y);
    }
    // a fan: the edge segment the ray from the middle through the point meets, then that triangle's plane
    const dx = x - 0.5, dy = y - 0.5, mx = Math.max(Math.abs(dx), Math.abs(dy));
    if (mx < 1e-9) return Hv[Q.c[N]];
    const ex = 0.5 + (dx * 0.5) / mx, ey = 0.5 + (dy * 0.5) / mx;
    const u = -dy >= Math.abs(dx) ? ex : dx >= Math.abs(dy) ? 1 + ey : dy >= Math.abs(dx) ? 3 - ex : 4 - ey, f = Q.Fa, o = Q.f0[N], L = Q.fl[N] / 4;
    let k = L - 1;
    for (let q = 0; q < L - 1; q++) if (u >= f[o + q * 4] && u < f[o + (q + 1) * 4]) { k = q; break; }
    const k1 = (k + 1) % L, ax = f[o + k * 4 + 1] - 0.5, ay = f[o + k * 4 + 2] - 0.5, bx = f[o + k1 * 4 + 1] - 0.5, by = f[o + k1 * 4 + 2] - 0.5, det = ax * by - ay * bx;
    const s = (dx * by - dy * bx) / det, t = (ax * dy - ay * dx) / det, hc = Hv[Q.c[N]];
    return hc + (Hv[f[o + k * 4 + 3]] - hc) * s + (Hv[f[o + k1 * 4 + 3]] - hc) * t;
  }
  // The ground as drawn on the arena on show at (a, z), within the patch's cut; null elsewhere
  function arenaAt(a, z) {
    if (!AR.on) return null;
    const B = AR.A.box, h = ARENA.hole, e = -wrapAngle(a - EARTH.padAngle) * EARTH.radius;
    if (e < B.e0 - h || e > B.e1 + h || z < B.z0 - h || z > B.z1 + h) return null;
    return geoAt(AR.geo, a, z);
  }
  // The patch as drawn at (a, z): the height on its own triangle there, with its colour (linear), normal (its frame) and
  // night glow (bilinear) into o; false off it
  function patchAt(P, a, z, o) {
    if (!P.b || !P.ready) return false;
    const s = wrapAngle(a - P.a0) * P.b.radius * P.kl, zz = z - P.z0, sx = P.sx, sz = P.sz;
    if (Math.abs(s) >= P.span * 0.999 || Math.abs(zz) >= P.span * 0.999) return false;
    const i = bsearch(sx, s), j = bsearch(sz, zz), nc = P.nc, k = j * nc + i, h = P.h;
    const tx = (s - sx[i]) / (sx[i + 1] - sx[i]), tz = (zz - sz[j]) / (sz[j + 1] - sz[j]);
    o.h = tx + tz <= 1 ? h[k] + (h[k + 1] - h[k]) * tx + (h[k + nc] - h[k]) * tz : h[k + nc + 1] + (h[k + nc] - h[k + nc + 1]) * (1 - tx) + (h[k + 1] - h[k + nc + 1]) * (1 - tz);
    const g = P.mesh.geometry.attributes, w00 = (1 - tx) * (1 - tz), w10 = tx * (1 - tz), w01 = (1 - tx) * tz, w11 = tx * tz;
    const col = g.color.array, nor = g.normal.array, nt = g.aNight.array, k0 = k * 3, k1 = k0 + 3, k2 = (k + nc) * 3, k3 = k2 + 3;
    for (let c = 0; c < 3; c++) {
      o.c[c] = col[k0 + c] * w00 + col[k1 + c] * w10 + col[k2 + c] * w01 + col[k3 + c] * w11;
      o.n[c] = nor[k0 + c] * w00 + nor[k1 + c] * w10 + nor[k2 + c] * w01 + nor[k3 + c] * w11;
    }
    o.night = nt[k] * w00 + nt[k + 1] * w10 + nt[k + nc] * w01 + nt[k + nc + 1] * w11;
    return true;
  }
  const PQ = { h: 0, c: [0, 0, 0], n: [0, 0, 0], night: 0 };
  // Highland Ridge's dirt roads and fields (props.js), painted over the arena ground's colours at each vertex (linear)
  const PPC = [0, 0, 0];
  const propPainted = (G) => G.A === EARTH.arenas.highland && typeof Props !== 'undefined' && Props.paintReady();
  function propPaint(G, k, col, q) {
    PPC[0] = col[q]; PPC[1] = col[q + 1]; PPC[2] = col[q + 2];
    Props.paint(G.ve[k], G.vz[k], PPC);
    col[q] = PPC[0]; col[q + 1] = PPC[1]; col[q + 2] = PPC[2];
  }
  // The GPU side, once the quadtree is done, a few hundred vertices a step: positions (in a frame at the arena's middle
  // angle), normals, colours; then the mesh (not shown until its seam is ready: arenaBandJob)
  function* arenaMeshJob() {
    const G = AR.geo, n = G.n, R = EARTH.radius, a0 = (AR.a0 = siteAngle(EARTH, (G.A.box.e0 + G.A.box.e1) / 2)), c = cfgOf(EARTH), cell = AR.hi ? 20 : 25, painted = propPainted(G);
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), uv = new Float32Array(n * 2), night = new Float32Array(n);
    G.pos = pos; G.nor = nor; G.col = col; G.uv = uv; G.night = night;
    yield;
    for (let k = 0; k < n; k += 500) { arenaPos(G, k, Math.min(n, k + 500), G.hx); if (spent()) yield; }
    // normals from the triangles round each vertex (and flipped so every triangle faces up)
    const T = G.tri, k0 = T[0], ph0 = G.vz[k0] / R, cp0 = Math.cos(ph0);
    let flip = false;
    for (let t = 0; t < T.length; t += 3) {
      const A = T[t] * 3, B = T[t + 1] * 3, C = T[t + 2] * 3;
      const ux = pos[B] - pos[A], uy = pos[B + 1] - pos[A + 1], uz = pos[B + 2] - pos[A + 2], wx = pos[C] - pos[A], wy = pos[C + 1] - pos[A + 1], wz = pos[C + 2] - pos[A + 2];
      let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      if (t === 0) flip = -nx * cp0 * Math.sin(G.va[k0] - a0) + ny * cp0 * Math.cos(G.va[k0] - a0) + nz * Math.sin(ph0) < 0;
      if (flip) { nx = -nx; ny = -ny; nz = -nz; }
      nor[A] += nx; nor[A + 1] += ny; nor[A + 2] += nz; nor[B] += nx; nor[B + 1] += ny; nor[B + 2] += nz; nor[C] += nx; nor[C + 1] += ny; nor[C + 2] += nz;
      if (t % 1536 === 1533 && spent()) yield;
    }
    if (flip) for (let t = 0; t < T.length; t += 3) { const q = T[t + 1]; T[t + 1] = T[t + 2]; T[t + 2] = q; if (t % 6144 === 6141 && spent()) yield; }
    yield;
    const out = [0, 0, 0];
    for (let k = 0; k < n; k++) {
      const q = k * 3, l = Math.hypot(nor[q], nor[q + 1], nor[q + 2]) || 1;
      nor[q] /= l; nor[q + 1] /= l; nor[q + 2] /= l;
      const phi = G.vz[k] / R, cp = Math.cos(phi), d = G.va[k] - a0;
      const cu = -nor[q] * cp * Math.sin(d) + nor[q + 1] * cp * Math.cos(d) + nor[q + 2] * Math.sin(phi), tan = Math.max(0.004, Math.sqrt(Math.max(0, 1 - cu * cu)) / Math.max(cu, 0.1));
      let al = (G.va[k] % TAU) * R;
      if (al < 0) al += TAU * R;
      night[k] = groundPaint(c, EARTH, al, G.vz[k], G.va[k], G.vz[k], phi, G.ve[k], trackHalf(G.ve[k]), cell, G.hx[k], contAt(c, G.va[k], phi), G.dk[k], 1 - cu, tan, G.wl[k], G.wp[k], G.rd[k], G.rv[k], out);
      col[q] = lin(out[0]); col[q + 1] = lin(out[1]); col[q + 2] = lin(out[2]);
      if (painted) propPaint(G, k, col, q);
      if ((k & 7) === 7 && spent()) yield; // (a vertex's paint is the dearest work here)
    }
    G.ocol = col.slice(); yield; G.onor = nor.slice(); yield; G.onight = night.slice(); // (its own, before the seam blends them into the patch's)
    yield;
    const geo = new THREE.BufferGeometry(), dyn = (a, k) => new THREE.BufferAttribute(a, k).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', dyn(pos, 3)); geo.setAttribute('normal', dyn(nor, 3)); geo.setAttribute('color', dyn(col, 3));
    geo.setAttribute('uv', dyn(uv, 2)); geo.setAttribute('aNight', dyn(night, 1));
    geo.setIndex(new THREE.BufferAttribute(T, 1)); // (arenaGeoJob's own: 16 bits a corner under 65,536 vertices)
    yield;
    // its bounding sphere, as geometry.computeBoundingSphere finds it (the box's middle, out to the farthest vertex), a
    // slice at a time: one pass over 32k vertices is too much for one step on a phone
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity, r2 = 0;
    for (let k = 0; k < n; k++) {
      const x = pos[k * 3], y = pos[k * 3 + 1], z = pos[k * 3 + 2];
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); z0 = Math.min(z0, z); x1 = Math.max(x1, x); y1 = Math.max(y1, y); z1 = Math.max(z1, z);
      if ((k & 2047) === 2047 && spent()) yield;
    }
    const cx = (x0 + x1) * 0.5, cy = (y0 + y1) * 0.5, cz = (z0 + z1) * 0.5;
    for (let k = 0; k < n; k++) {
      const dx = cx - pos[k * 3], dy = cy - pos[k * 3 + 1], dz = cz - pos[k * 3 + 2];
      r2 = Math.max(r2, dx * dx + dy * dy + dz * dz);
      if ((k & 2047) === 2047 && spent()) yield;
    }
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), Math.sqrt(r2));
    G.tri = null;
    if (!terr.amat) { // the patch's material with a cut of its own that never cuts: the patch's compiled program, no stall
      const m = terr.mat;
      terr.amat = new THREE.MeshStandardMaterial({ vertexColors: true, map: m.map, normalMap: m.normalMap, normalScale: m.normalScale, roughness: m.roughness, metalness: m.metalness, defines: { ...m.defines } });
      terr.amat.onBeforeCompile = terr.holeHook(terr.noHole());
    }
    AR.mesh = new THREE.Mesh(geo, terr.amat);
    AR.mesh.receiveShadow = true;
    if (!AR.frame) { AR.frame = new THREE.Group(); localWorld.add(AR.frame); }
    AR.frame.visible = false;
    AR.frame.add(AR.mesh);
    AR.gen = -1;
    AR.bb = { H: new Float32Array(G.nb), col: new Float32Array(n * 3), nor: new Float32Array(n * 3), night: new Float32Array(n), uv: new Float32Array(n * 2), hole: [1, 1, 0, 0] };
  }
  // vertices k0..k1 placed at heights hs (by vertex), in the arena's frame
  function arenaPos(G, k0, k1, hs) {
    const R = EARTH.radius, a0 = AR.a0, pos = G.pos;
    for (let k = k0; k < k1; k++) {
      const ph = G.vz[k] / R, cp = Math.cos(ph), r = R + hs[k], d = G.va[k] - a0;
      pos[k * 3] = -r * cp * Math.sin(d); pos[k * 3 + 1] = r * cp * Math.cos(d) - R; pos[k * 3 + 2] = r * Math.sin(ph);
    }
  }
  // The seam, against patch P, a few hundred vertices a step into side buffers (bb): every vertex takes the patch's own
  // colour and night glow there (so the ground looks just as the patch would draw it, its colours averaged far off as the
  // patch's are, and the seam can't show), and its detail-texture UVs, so the texture runs on across; the vertices outside
  // the box blend into the patch's drawn ground and normals over ARENA.hole m and then run tucked under it. Inside, the
  // mesh keeps its own normals near the camera (the berms and the fine relief are lit) and takes the patch's far off
  // (ARENA.lit: from 500 m to 1.2 km round the patch's middle), where the patch's own are smoothed over its wider cells, so
  // it is lit as the patch is. And the patch's cut (its shader's hole, in its UVs) is set to the box and that blend.
  // Worked out against the patch about to go up while it waits (bandWait), so the two swap together.
  function* arenaBandJob(P, bb) {
    const G = AR.geo, nb = G.nb, n = G.n, R = EARTH.radius, hole = ARENA.hole, H = bb.H, col = bb.col, nor = bb.nor, night = bb.night, painted = propPainted(G);
    const dl = P.a0 - AR.a0, cs = Math.cos(dl), sn = Math.sin(dl), [l0, l1] = ARENA.lit;
    for (let k = 0; k < n; k++) {
      const d = G.vd[k], q = k * 3;
      if ((k & 15) === 15 && spent()) yield;
      if (!patchAt(P, G.va[k], G.vz[k], PQ)) { // (off the patch: its own colours, heights and normals)
        for (let c = 0; c < 3; c++) { col[q + c] = G.ocol[q + c]; nor[q + c] = G.onor[q + c]; }
        night[k] = G.onight[k];
        if (k < nb) H[k] = G.hx[k];
        continue;
      }
      for (let c = 0; c < 3; c++) col[q + c] = PQ.c[c];
      if (painted) propPaint(G, k, col, q);
      night[k] = PQ.night;
      const far = smoothstep(l0, l1, Math.hypot(wrapAngle(G.va[k] - P.a0) * R * P.kl, G.vz[k] - P.z0)); // (the patch's normals far off)
      let w = far;
      if (k < nb) { const wb = smoothstep(0, hole, d); H[k] = lerp(G.hx[k], PQ.h, wb) - ARENA.tuck * smoothstep(hole, hole + 12, d); w = Math.max(w, wb); }
      if (w <= 0) { nor[q] = G.onor[q]; nor[q + 1] = G.onor[q + 1]; nor[q + 2] = G.onor[q + 2]; continue; }
      const px = PQ.n[0] * cs - PQ.n[1] * sn, py = PQ.n[0] * sn + PQ.n[1] * cs, pz = PQ.n[2]; // (into the arena's frame)
      const nx = lerp(G.onor[q], px, w), ny = lerp(G.onor[q + 1], py, w), nz = lerp(G.onor[q + 2], pz, w), l = Math.hypot(nx, ny, nz) || 1;
      nor[q] = nx / l; nor[q + 1] = ny / l; nor[q + 2] = nz / l;
    }
    // the detail texture's UVs as the patch has them (metres along its rows and columns from its middle, offset by TILE)
    let al0 = (P.a0 % TAU) * R * P.kl;
    if (al0 < 0) al0 += TAU * R * P.kl;
    const uo = al0 % (TILE * UVP), vo = P.z0 % (TILE * UVP), uv = bb.uv; // (as the patch has them: buildPatch)
    for (let k = 0; k < n; k++) { uv[k * 2] = (wrapAngle(G.va[k] - P.a0) * R * P.kl + uo) / TILE; uv[k * 2 + 1] = (G.vz[k] - P.z0 + vo) / TILE; if ((k & 2047) === 2047 && spent()) yield; }
    // the patch's cut, in its UVs: east is decreasing angle, so the box's east side is the low end of its rows
    const B = AR.A.box, sOf = (e) => wrapAngle(siteAngle(EARTH, e) - P.a0) * R * P.kl;
    bb.hole[0] = (sOf(B.e1 + hole) + uo) / TILE; bb.hole[1] = (B.z0 - hole - P.z0 + vo) / TILE; bb.hole[2] = (sOf(B.e0 - hole) + uo) / TILE; bb.hole[3] = (B.z1 + hole - P.z0 + vo) / TILE;
  }
  // the seam worked out (bb) into the mesh and the patch's cut, at once
  const BAND_ATTR = ['position'], ALL_ATTR = ['normal', 'color', 'aNight', 'uv'];
  function arenaBandApply(bb) {
    const G = AR.geo, nb = G.nb;
    G.H.set(bb.H); G.col.set(bb.col); G.nor.set(bb.nor); G.night.set(bb.night); G.uv.set(bb.uv);
    arenaPos(G, 0, nb, G.H);
    const at = AR.mesh.geometry.attributes;
    for (const a of BAND_ATTR) { const A = at[a], k = A.itemSize; A.clearUpdateRanges(); A.addUpdateRange(0, Math.max(1, nb * k)); A.needsUpdate = true; }
    for (const a of ALL_ATTR) { const A = at[a]; A.clearUpdateRanges(); A.needsUpdate = true; }
    terr.holeU.value.set(bb.hole[0], bb.hole[1], bb.hole[2], bb.hole[3]);
  }
  // Ground play, where the arena's own ground is worth its cost: a ground battle, the Practice Battle or the Tank Range
  // on, or a vehicle of the ground update flown, watched or about (a sandbox friend's tank). An old plane from Wick or
  // Carrier South, over the ridge or near it, keeps the plain patch and the cost it had before the arenas.
  const gvGround = (u) => !!u && (u.kind === 'tank' || (u.gv && isGround(u.kind)));
  function groundPlay(F, v) {
    if (gvGround(v) || gvGround(F.active) || (typeof MP !== 'undefined' && MP.live && MP.ground) || (typeof GroundAI !== 'undefined' && (GroundAI.battle || GroundAI.range))) return true;
    if (F.active && F.active.kind === 'drone') return true; // (a drone flown alone: the spawn points update starts one beside Highland Ridge's north pad, as Combat.frame's Props.play)
    if (F.vessels) for (const u of F.vessels) if (gvGround(u)) return true;
    return false;
  }
  // The clear arena the camera is within 6 km of, on the real map, in ground play; else the one it is in, for a craft on
  // the ground there or one whose arena ground is on show (an old car, a plane landed on the berms); else null
  function arenaNear(F, v) {
    if (!EARTH.mapped || !EARTH.arenas) return null;
    const play = groundPlay(F, v);
    if (!play && !(AR.on || v.landed || isGround(v.kind))) return null;
    const L = focusSpot(F, EARTH), e = -wrapAngle(L.a - EARTH.padAngle) * EARTH.radius, z = L.z;
    for (const k in EARTH.arenas) {
      const A = EARTH.arenas[k], B = A.box;
      if (!A.clear || !B) continue;
      const d = Math.hypot(Math.max(B.e0 - e, 0, e - B.e1), Math.max(B.z0 - z, 0, z - B.z1));
      if (play ? d < ARENA.near : d === 0) return A;
    }
    return null;
  }
  // Every flight frame, after the patch: build the arena's ground (a slice a frame), work its seam out against the patch
  // on show (or the one waiting to go up: then the two go up together), show it, or put it away (the patch whole again)
  function updateArena(F, b, v) {
    const A = !api.arenaOff && b === EARTH && patch.active && patch.ready && patch.b === b ? arenaNear(F, v) : null;
    AR.on = false;
    if (A && (AR.A !== A || AR.hi !== Settings.high)) arenaReset(A, F, b);
    if (!A) { AR.bjob = null; AR.bDone = false; arenaHide(); return; } // (a patch waiting goes up in seamSync)
    const t0 = performance.now(), budget = Settings.high ? 3 : 2;
    arenaUntil = t0 + budget;
    if (!AR.mesh) {
      while (!AR.mesh && performance.now() - t0 < budget) {
        if (!AR.job) AR.job = AR.geo ? arenaMeshJob() : arenaGeoJob(A, AR.hi);
        const ts = performance.now(), r = AR.job.next(), dts = performance.now() - ts;
        if (dts > AR.step) { AR.step = dts; AR.stepAt = (AR.geo ? 'mesh ' : 'tree ') + AR.nStep; }
        AR.nStep++;
        if (r.done) { AR.job = null; if (!AR.geo) AR.geo = r.value; AR.nStep = 0; }
      }
      const dt = performance.now() - t0;
      AR.ms += dt; AR.slice = Math.max(AR.slice, dt);
      if (!AR.mesh) { arenaHide(); return; }
      note('arena', AR.ms); note('arenaSlice', AR.slice);
    }
    if (!AR.bjob && !bandWait && !AR.bDone && AR.gen !== patchGen) { AR.bjob = arenaBandJob(patch, AR.bb); AR.bP = patch; AR.bVer = patch.ver; AR.bms = 0; }
    if (AR.bjob) {
      const t1 = performance.now();
      let done = false;
      arenaUntil = t1 + budget;
      while (!done && performance.now() - t1 < budget) done = AR.bjob.next().done;
      AR.bms += performance.now() - t1;
      if (done) {
        AR.bjob = null;
        if (AR.bP === patch && AR.bVer === patch.ver) { arenaBandApply(AR.bb); AR.gen = patchGen; note('arenaBand', AR.bms); }
        else if (bandWait && AR.bP === patchB) AR.bDone = true; // (applied as the patch it waits for goes up: seamSync)
      }
    }
    if (AR.gen !== patchGen) { arenaHide(); return; } // (its seam isn't ready for the patch on show: the patch whole meanwhile)
    AR.on = true;
    AR.frame.visible = true;
    placeFrame(AR.frame, EARTH, AR.a0, F.time);
  }
  function arenaHide() { if (AR.frame) AR.frame.visible = false; if (terr.holeU) terr.holeU.value.set(1, 1, 0, 0); }
  // A patch job done near an arena on show: the new patch waits for the arena's seam against it (true), else goes up now
  function arenaWaits(P) {
    if (!AR.on || !AR.mesh) return false;
    AR.bjob = arenaBandJob(P, AR.bb); AR.bP = P; AR.bVer = P.ver; AR.bms = 0; AR.bDone = false;
    return true;
  }
  // the patch that waited goes up now, shown at once if the one it replaces was (no frame without ground)
  function upNow(F, b) {
    const was = patch.active;
    bandWait = false; swapPatch();
    if (was) { patch.active = true; patch.frame.visible = true; placeFrame(patch.frame, b, patch.a0, F.time); }
  }
  // A fresh start (another arena, or the quality changed): the old mesh goes
  function arenaReset(A, F, b) {
    if (AR.mesh) { AR.frame.remove(AR.mesh); AR.mesh.geometry.dispose(); AR.mesh = null; }
    AR.bDone = false; // (a patch waiting for this arena's seam goes up in seamSync)
    AR.A = A; AR.hi = Settings.high; AR.job = null; AR.bjob = null; AR.geo = null; AR.on = false; AR.gen = -1; AR.ms = AR.slice = AR.step = AR.nStep = 0;
  }

  // ------------------------------------------------------------------ the near ground: what you see is what you hit, everywhere
  // The terrain patch's cells grow with distance (1.5 m under the craft when it is built, 30 m 100 m off, 60 m at 300 m)
  // and the craft moves up to 1.2% of its span (about 400 m on the ground) before the next one, so outside Highland Ridge
  // the ground drawn round a craft is metres off the ground the physics has (2 m lattice of exact heights, bilinear,
  // terrain.js latticeAt): tanks and landed planes sank into drawn hills and hovered over drawn dips. Round the focus
  // craft, whenever it is on or near the ground (a ground vehicle, or anything within NEAR.on m of the ground), the patch
  // is cut away (its second hole, terr.holeU2) and the ground is drawn by a mesh of its own on the physics' own lattice,
  // its vertices the physics' own node heights (the same sums as Terrain's cell(): tileHeights). It is a window of square
  // tiles 32 m across (16 lattice cells), centred on the craft's tile and following it a tile at a time. Each tile is
  // drawn with the coarsest cells that keep to the nodes worked out under it (nearClass, tileLayout; the whole tile, or
  // each 16 m quarter): within NEAR.acc of the craft (64 m on High, 32 m on Low) within 4 cm of every node (every node
  // in the window's middle tiles, every other one round them), so a flat runway takes 32 m cells and a bumpy hillside
  // 2-4 m ones; past that, 8 m cells at the least, coarser where they keep within 15-40 cm. 2 m or 4 m cells seen at a
  // grazing angle 40 m off and more are slivers a pixel high, and a GPU shades every pixel of each 2 × 2 quad a triangle
  // touches: that was the near ground's cost (groundFill measures it). Where a block meets a coarser one, its vertices on
  // that edge go on the coarser one's chords (tileDraw), so no crack opens. Over its outer 32 m it
  // blends into the patch's drawn ground and normals, then runs 4 m on tucked 0.4 m under it (the rim's tiles keep a row
  // of vertices where the tuck ends), so the seam has neither a crack nor two surfaces fighting; its colours, night glow
  // and texture UVs are the patch's own at each node (patchTri: on the patch's own triangle), so it looks just as the
  // patch would, and it shares the patch's compiled program. Near a clear arena whose own ground is on show it is the
  // patch's ground from that mesh's rim (NEAR.ar) and cut where it is drawn (the arena's hole), so the two hand over
  // without a seam. Built a slice a frame (nearJob: tiles nearest first, the heights cached per tile for as long as the
  // window may come back), swapped in whole (nearCommit: one frame, the hole with it), worked out again against each new
  // patch before that goes up (nearWaits, seamSync). It fades in and out over NEAR.fade swaps (all of it the patch's
  // ground at the first), so nothing pops as a plane comes down to it or climbs away; a plane at altitude pays nothing.
  const NEAR = {
    T: 16,                              // lattice cells a tile's side (the physics' 2 m: terrain.js GS)
    q: { hi: [11, 5], lo: [9, 3] },     // tiles a side: the whole window, its middle whose every node is worked out (2 m)
    acc: { hi: 64, lo: 32 },            // m from the craft within which the ground drawn keeps to every node within tol
    qs: 8, qkeep: 5,                    // the point the cells are chosen round: the focus to every 8th node (16 m), kept until it is 5 off
    slack: 16,                          // m the focus may be off that point (5 nodes each way, and a job's frames)
    tol: 0.04, ctol: 0.04,              // m, and linear colour: how far the cells drawn there may stray from the nodes
    far: [[40, 4, 0.15], [Infinity, 4, 0.4]], // past acc: [up to m further, the least step (lattice cells), the tolerance for coarser]
    rim: 8,                             // the rim's step (16 m cells), with a row of vertices where the tuck ends
    edge: 2, blend: 16, tuck: 0.4,      // lattice cells round the rim tucked under the patch, the blend inside them; m tucked
    on: 150, off: 250,                  // m over the ground: shown under `on`, kept up to `off`
    fast: [120, 160],                   // m/s over the ground: followed under the first, given up over the second
    ar: [300, 340],                     // m from a clear arena's box (its ground on show): the patch's own to the first
    fade: 3,                            // swaps a fade in or out takes
    hys: 4,                             // lattice cells the focus strays out of the middle tile before the window follows
    anchor: 2000,                       // m the window may move off its frame's origin before the frame moves (float32 positions)
  };
  const GS = Terrain.GS;
  let nearUntil = Infinity;
  const nspent = () => performance.now() >= nearUntil;
  const NCAP = 4 * (NEAR.T / 2 + 1) ** 2, NICAP = NEAR.T * NEAR.T * 6; // (a slot's vertices and indices at most: a tile at 2 m in four blocks)
  const NF = {
    b: null, c: null, n: 0, hi: null, NT: 0, NF: 0, tiles: new Map(), pool: 0, fseq: 0,
    job: null, tg: null, ready: null, waits: false, cur: null, shown: false, want: false,
    frame: null, mesh: null, H: null, sv: null, lay: null, lb: null, nv: null, ni: null, idx: null, hole: [1, 1, 0, 0],
    evals: 0, pids: 0, size: 0, rT: 0, cms: [], sb: null, vis: null, visN: -1, drawn: 0, ms: 0, slice: 0, step: 0, commits: 0, sp: 0, fa: NaN, fz: NaN, ft: 0, anc: null, ancN: 0,
  };
  const nkey = (TI, TJ) => TI * 131072 + TJ;
  const slotOf = (TI, TJ, N) => (((TI % N) + N) % N) + N * (((TJ % N) + N) % N);
  function nearTile() {
    const N = NCAP;
    return { TI: 0, TJ: 0, h: new Float32Array(N).fill(NaN), nk: 0, pP: null, pver: -1, pok: new Uint8Array(N), hp: new Float32Array(N), col: new Float32Array(N * 3),
      pn: new Float32Array(N * 3), night: new Float32Array(N), uv: new Float32Array(N * 2), fk: '', fver: 0, fh: new Float32Array(N), fp: new Float32Array(N * 3),
      fn: new Float32Array(N * 3), hmin: 0, hmax: 0, lk: '', ds: 0, blk: null, bk: '', dk: '', dver: 0, dnv: 0, pokN: 0,
      dh: new Float32Array(N), dp: new Float32Array(N * 3), dn: new Float32Array(N * 3), dc: new Float32Array(N * 3), du: new Float32Array(N * 2), dg: new Float32Array(N), di: new Uint16Array(NICAP), dni: 0 };
  }
  // The tile at (TI, TJ) (lattice nodes TI·T..TI·T+T across, TJ·T.. deep), from the cache or a fresh one: a tile in neither
  // the window being built nor the one on show is reused, the farthest first
  function nearTileAt(TI, TJ, tg) {
    const k = nkey(TI, TJ);
    let t = NF.tiles.get(k);
    if (t) return t;
    const NT = NF.NT, cap = NT * NT + 4 * NT;
    if (NF.pool < cap) { t = nearTile(); NF.pool++; } else {
      const cI = tg.ti0 + (NT - 1) / 2, cJ = tg.tj0 + (NT - 1) / 2, C = NF.cur, inW = (W, q) => W && q.TI >= W.ti0 && q.TI < W.ti0 + NT && q.TJ >= W.tj0 && q.TJ < W.tj0 + NT;
      let best = null, bd = -Infinity;
      for (const q of NF.tiles.values()) {
        if (inW(tg, q)) continue;
        const d = (q.TI - cI) ** 2 + (q.TJ - cJ) ** 2 + (inW(C, q) ? -1e6 : 0);
        if (d > bd) { bd = d; best = q; }
      }
      t = best;
      NF.tiles.delete(nkey(t.TI, t.TJ));
      t.h.fill(NaN); t.nk = 0; t.pP = null; t.pver = -1; t.pok.fill(0); t.pokN = 0; t.fk = ''; t.lk = ''; t.dk = ''; t.ds = 0; t.blk = null; t.bk = '';
    }
    t.TI = TI; t.TJ = TJ;
    NF.tiles.set(k, t);
    return t;
  }
  // A tile's heights at the physics' own lattice nodes, exactly as Terrain's cell() works each out (h3dAt: setCol, setRow
  // and height at a node, here on a grid of the tile's own rows and columns, the same sums in the same order): the nodes
  // at columns xs and rows zs (lattice cells into the tile) not worked out yet. c: the body's terrain, n: the lattice's
  // nodes round it, G: a grid(T+1, T+1)
  function* tileHeights(t, xs, zs, c, n, G, ev) {
    const T = NEAR.T, N1 = T + 1, TAU2 = Math.PI * 2;
    const cols = () => { for (const ii of xs) { const ia = t.TI * T + ii, iw = ((ia % n) + n) % n; setCol(c, G, ii, (iw * TAU2) / n, 0, true); } for (const jj of zs) setRow(c, G, jj, (t.TJ * T + jj) * GS, 0); };
    cols();
    for (const jj of zs) {
      for (const ii of xs) {
        const k = jj * N1 + ii;
        if (t.h[k] === t.h[k]) continue;
        t.h[k] = height(c, G, ii, jj, contAt(c, G.ang[ii], G.phi[jj]));
        t.nk++; ev.n++;
        // (a height is 15-20 µs, 4x that on a slow phone: the slice is looked at after each; after a pause the grid is set
        // up again, since nearGeo may have used it meanwhile)
        if (ev.yield && nspent()) { yield; cols(); }
      }
    }
  }
  // are the nodes at columns xs and rows zs of tile t all worked out?
  function tileHas(t, xs, zs) { for (const jj of zs) for (const ii of xs) if (t.h[jj * (NEAR.T + 1) + ii] !== t.h[jj * (NEAR.T + 1) + ii]) return false; return true; }
  // The lattice cells into a tile of every st-th node from o to o + n, and of the rim's tuck row on the sides in m
  // (bits: low, high), in order (cached: one array per kind, so two blocks with the same nodes along an edge share it)
  const NODES = new Map();
  function nodesOf(st, m, o = 0, n = NEAR.T) {
    const key = `${st}.${m}.${o}.${n}`;
    let r = NODES.get(key);
    if (r) return r;
    const T = NEAR.T, s = new Set();
    for (let i = o; i <= o + n; i += st) s.add(i);
    if (m & 1) s.add(NEAR.edge);
    if (m & 2) s.add(T - NEAR.edge);
    r = [...s].sort((x, y) => x - y);
    r.k = key;
    NODES.set(key, r);
    return r;
  }
  // What tile (TI, TJ) of window tg (NT tiles a side, its middle NFn) is, by how near its nearest point comes to the
  // focus (tg.qa, tg.qz: lattice nodes, every 8th; a window is worked out again when the focus is 5 nodes off it: up to
  // NEAR.slack off it, with the frames a job takes): ks, the nodes worked out under it (every node in the window's
  // middle, every other one round it, every 4th further out and on the rim);
  // the steps it may be drawn with (ds0 the least, 16 the most: one cell); tol and ctol, how far the cells drawn may
  // stray from those nodes (m, and linear colour); on the rim (ia, iz: its sides on the window's edge, bits low, high)
  // its fixed step and the tuck's row. k: the class as a key
  function nearClass(tg, TI, TJ, NT, NFn, hi) {
    const T = NEAR.T, dI = TI - (tg.ti0 + (NT - 1) / 2), dJ = TJ - (tg.tj0 + (NT - 1) / 2);
    const gap = (f, I) => Math.max(0, I * T - f, f - (I + 1) * T) * GS, d = Math.max(0, Math.hypot(gap(tg.qa, TI), gap(tg.qz, TJ)) - NEAR.slack);
    const ia = (TI === tg.ti0 ? 1 : 0) | (TI === tg.ti0 + NT - 1 ? 2 : 0), iz = (TJ === tg.tj0 ? 1 : 0) | (TJ === tg.tj0 + NT - 1 ? 2 : 0);
    if (ia || iz) return { ks: 4, ia, iz, ds0: NEAR.rim, ds1: NEAR.rim, tol: 0, ctol: 0, k: `r${ia}${iz}` };
    // (the nodes worked out go by the window alone, so they change only when it moves: every one in its middle, every
    // other one in the ring round it, which holds wherever the focus may be within acc of it, every 4th further out)
    const ring = Math.max(Math.abs(dI), Math.abs(dJ)), m = (NFn - 1) / 2, ks = ring <= m ? 1 : ring <= m + 1 ? 2 : 4, acc = NEAR.acc[hi ? 'hi' : 'lo'];
    if (d < acc) return { ks, ia: 0, iz: 0, ds0: ks, ds1: 16, tol: NEAR.tol, ctol: NEAR.ctol, k: `a${ks}` };
    const f = NEAR.far.find((q) => d < acc + q[0]);
    return { ks, ia: 0, iz: 0, ds0: Math.max(f[1], ks), ds1: 16, tol: f[2], ctol: Infinity, k: `f${ks}.${f[1]}` };
  }
  // is tile (TI, TJ) in window tg's middle (every node worked out)?
  const nearFine = (tg, TI, TJ) => TI >= tg.fi0 && TI < tg.fi0 + NF.NF && TJ >= tg.fj0 && TJ < tg.fj0 + NF.NF;
  // Do cells of step st over the block of tile t from (ox, oz), n lattice cells a side, keep its nodes at every ks-th
  // (heights H, colours C if given; triangles as drawn) within tol and ctol?
  function cellsKeep(t, ox, oz, n, st, ks, H, C, tol, ctol) {
    const N1 = NEAR.T + 1, cc = C && ctol < Infinity;
    for (let jj = oz; jj <= oz + n; jj += ks) for (let ii = ox; ii <= ox + n; ii += ks) {
      const li = ii - ox, lj = jj - oz;
      if (li % st === 0 && lj % st === 0) continue;
      const i0 = ox + Math.min(li - (li % st), n - st), j0 = oz + Math.min(lj - (lj % st), n - st), tx = (ii - i0) / st, tz = (jj - j0) / st;
      let k0, k1, k2, w1, w2;
      if (tx + tz <= 1) { k0 = j0 * N1 + i0; k1 = k0 + st; k2 = k0 + st * N1; w1 = tx; w2 = tz; } else { k0 = (j0 + st) * N1 + i0 + st; k1 = k0 - st; k2 = k0 - st * N1; w1 = 1 - tx; w2 = 1 - tz; }
      const w0 = 1 - w1 - w2, k = jj * N1 + ii;
      if (!(Math.abs(H[k0] * w0 + H[k1] * w1 + H[k2] * w2 - H[k]) <= tol)) return false;
      if (cc) for (let q = 0; q < 3; q++) if (Math.abs(C[k0 * 3 + q] * w0 + C[k1 * 3 + q] * w1 + C[k2 * 3 + q] * w2 - C[k * 3 + q]) > ctol) return false;
    }
    return true;
  }
  // The cells tile t of class c is drawn with (heights H, colours C): the whole tile with the coarsest step that keeps its
  // nodes, 32 m or 16 m cells, else each 16 m quarter with its own (8 m down to the nodes worked out); t.blk: its blocks
  // ({ ox, oz, xs, zs }: their nodes along each axis, lattice cells into the tile), t.ds its finest step. true when
  // that changed
  function tileLayout(t, c, H, C) {
    const T = NEAR.T, h = T / 2, lo = Math.max(c.ds0, c.ks);
    let blk = null, ds = lo;
    for (let st = c.ds1; st >= Math.max(lo, h) && !blk; st >>= 1) if (st === lo || cellsKeep(t, 0, 0, T, st, c.ks, H, C, c.tol, c.ctol)) { blk = [{ ox: 0, oz: 0, xs: nodesOf(st, c.ia), zs: nodesOf(st, c.iz) }]; ds = st; }
    if (!blk) {
      const q = [0, 0, 0, 0];
      for (let b = 0; b < 4; b++) {
        q[b] = lo;
        for (let st = h; st > lo; st >>= 1) if (cellsKeep(t, (b & 1) * h, (b >> 1) * h, h, st, c.ks, H, C, c.tol, c.ctol)) { q[b] = st; break; }
      }
      ds = Math.min(...q);
      blk = q[0] === q[1] && q[0] === q[2] && q[0] === q[3] ? [{ ox: 0, oz: 0, xs: nodesOf(q[0], c.ia), zs: nodesOf(q[0], c.iz) }]
        : q.map((st, b) => ({ ox: (b & 1) * h, oz: (b >> 1) * h, xs: nodesOf(st, 0, (b & 1) * h, h), zs: nodesOf(st, 0, (b >> 1) * h, h) }));
    }
    const bk = blk.map((b) => `${b.xs.k}/${b.zs.k}`).join(' ');
    if (t.bk === bk) return false;
    t.blk = blk; t.bk = bk; t.ds = ds;
    return true;
  }
  // the block of t (its blocks, if a tile) holding the point (x, z) lattice cells into the tile, or null
  const blockAt = (t, x, z) => { if (!t || !t.blk) return null; for (const b of t.blk) if (x >= b.xs[0] && x <= b.xs[b.xs.length - 1] && z >= b.zs[0] && z <= b.zs[b.zs.length - 1]) return b; return null; };
  // Tile t's vertices as drawn, block by block: its nodes (heights H; full: every attribute, from its final look), but
  // a vertex on an edge whose other side (another block of it, or of a neighbour: nb, -a, +a, -z, +z; null outside the
  // window) has no node there goes on that side's chord, as that side draws the edge (its ends themselves where they
  // are drawn), so no crack opens (the nodes along an edge are nested: a coarser step's are a finer one's, the rim's
  // tuck row on both sides or neither); and its triangles (local)
  function tileDraw(t, nb, H, full) {
    const T = NEAR.T, N1 = T + 1, h = T / 2, split = t.blk.length > 1;
    // (the node list along the line through (x, z) of the block on the side (dx, dz) of it, or null)
    const side = (x, z, dx, dz, along) => {
      let o = t, px = x + dx * 0.5, pz = z + dz * 0.5;
      if (px < 0) { o = nb[0]; px += T; } else if (px > T) { o = nb[1]; px -= T; } else if (pz < 0) { o = nb[2]; pz += T; } else if (pz > T) { o = nb[3]; pz -= T; }
      const b = blockAt(o, px, pz);
      return b ? (along ? b.zs : b.xs) : null;
    };
    // (the point (x, z) as drawn: the nodes and weights it is made of, W the list it goes into)
    const resolve = (x, z, w, W) => {
      for (let e = 0; e < 2; e++) { // (e 0: the line x = const, along z; 1: z = const, along x)
        const c = e === 0 ? x : z, y = e === 0 ? z : x;
        if (!(c === 0 || c === T || (split && c === h))) continue;
        for (const sd of [-1, 1]) {
          const ot = e === 0 ? side(x, z, sd, 0, true) : side(x, z, 0, sd, false);
          if (!ot || ot.includes(y)) continue;
          let m = 0;
          while (m + 1 < ot.length - 1 && ot[m + 1] <= y) m++;
          if (!(ot[m] < y && ot[m + 1] > y)) continue;
          const s0 = (y - ot[m]) / (ot[m + 1] - ot[m]);
          if (e === 0) { resolve(x, ot[m], w * (1 - s0), W); resolve(x, ot[m + 1], w * s0, W); } else { resolve(ot[m], z, w * (1 - s0), W); resolve(ot[m + 1], z, w * s0, W); }
          return;
        }
      }
      W.push(z * N1 + x, w);
    };
    const RW = [];
    let v = 0, n = 0;
    for (const b of t.blk) {
      const xs = b.xs, zs = b.zs, nx = xs.length, nz = zs.length, v0 = v;
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++, v++) {
        RW.length = 0;
        if (i === 0 || j === 0 || i === nx - 1 || j === nz - 1) resolve(xs[i], zs[j], 1, RW); else RW.push(zs[j] * N1 + xs[i], 1);
        let hh = 0;
        for (let r = 0; r < RW.length; r += 2) hh += H[RW[r]] * RW[r + 1];
        t.dh[v] = hh;
        if (!full) continue;
        for (let q = 0; q < 3; q++) { t.dp[v * 3 + q] = 0; t.dn[v * 3 + q] = 0; t.dc[v * 3 + q] = 0; }
        t.du[v * 2] = t.du[v * 2 + 1] = 0; t.dg[v] = 0;
        for (let r = 0; r < RW.length; r += 2) {
          const k = RW[r], w = RW[r + 1];
          for (let q = 0; q < 3; q++) { t.dp[v * 3 + q] += t.fp[k * 3 + q] * w; t.dn[v * 3 + q] += t.fn[k * 3 + q] * w; t.dc[v * 3 + q] += t.col[k * 3 + q] * w; }
          t.du[v * 2] += t.uv[k * 2] * w; t.du[v * 2 + 1] += t.uv[k * 2 + 1] * w; t.dg[v] += t.night[k] * w;
        }
        if (RW.length > 2) { const l = Math.hypot(t.dn[v * 3], t.dn[v * 3 + 1], t.dn[v * 3 + 2]) || 1; for (let q = 0; q < 3; q++) t.dn[v * 3 + q] /= l; }
      }
      for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
        const a = v0 + j * nx + i, b2 = a + 1, c = a + nx, d = c + 1;
        t.di[n++] = a; t.di[n++] = b2; t.di[n++] = c; t.di[n++] = b2; t.di[n++] = d; t.di[n++] = c;
      }
      b.v0 = v0;
    }
    t.dnv = v; t.dni = n;
  }
  // The drawn ground's height at (lx, lz) lattice cells into a tile drawn as blocks blk (heights H from base), as its
  // triangles draw it
  function layAt(blk, H, base, lx, lz) {
    let B = blk[0];
    for (const b of blk) if (lx >= b.xs[0] && lx <= b.xs[b.xs.length - 1] && lz >= b.zs[0] && lz <= b.zs[b.zs.length - 1]) { B = b; break; }
    const xs = B.xs, zs = B.zs, nx = xs.length;
    let i = 0, j = 0;
    while (i < nx - 2 && xs[i + 1] <= lx) i++;
    while (j < zs.length - 2 && zs[j + 1] <= lz) j++;
    const tx = (lx - xs[i]) / (xs[i + 1] - xs[i]), tz = (lz - zs[j]) / (zs[j + 1] - zs[j]), k = base + B.v0 + j * nx + i;
    return tx + tz <= 1 ? H[k] + (H[k + 1] - H[k]) * tx + (H[k + nx] - H[k]) * tz : H[k + nx + 1] + (H[k + nx] - H[k + nx + 1]) * (1 - tx) + (H[k + 1] - H[k + nx + 1]) * (1 - tz);
  }
  // The patch as drawn at (a, z), on its own triangle (as its index splits each cell): height, colour (linear), normal
  // (its frame), night glow into o; false off it
  function patchTri(P, a, z, o) {
    const s = wrapAngle(a - P.a0) * P.b.radius * P.kl, zz = z - P.z0, sx = P.sx, sz = P.sz;
    if (Math.abs(s) >= P.span * 0.999 || Math.abs(zz) >= P.span * 0.999) return false;
    const i = bsearch(sx, s), j = bsearch(sz, zz), nc = P.nc, k = j * nc + i;
    const tx = (s - sx[i]) / (sx[i + 1] - sx[i]), tz = (zz - sz[j]) / (sz[j + 1] - sz[j]);
    let k0, k1, k2, w1, w2;
    if (tx + tz <= 1) { k0 = k; k1 = k + 1; k2 = k + nc; w1 = tx; w2 = tz; } else { k0 = k + nc + 1; k1 = k + nc; k2 = k + 1; w1 = 1 - tx; w2 = 1 - tz; }
    const w0 = 1 - w1 - w2, h = P.h, g = P.mesh.geometry.attributes, col = g.color.array, nor = g.normal.array, nt = g.aNight.array;
    o.h = h[k0] * w0 + h[k1] * w1 + h[k2] * w2;
    for (let q = 0; q < 3; q++) {
      o.c[q] = col[k0 * 3 + q] * w0 + col[k1 * 3 + q] * w1 + col[k2 * 3 + q] * w2;
      o.n[q] = nor[k0 * 3 + q] * w0 + nor[k1 * 3 + q] * w1 + nor[k2 * 3 + q] * w2;
    }
    o.night = nt[k0] * w0 + nt[k1] * w1 + nt[k2] * w2;
    return true;
  }
  const PT = { h: 0, c: [0, 0, 0], n: [0, 0, 0], night: 0 };
  // A tile's look from patch P at each node worked out (and not looked at yet against this patch): drawn height,
  // colour, normal, night glow, and the detail texture's UVs as the patch has them. Off the patch (it reaches tens of
  // km: never near the craft) its own height and a plain up
  function* tilePatch(t, P) {
    const T = NEAR.T, N1 = T + 1, n = NF.n, R = P.b.radius, TAU2 = Math.PI * 2;
    if (t.pP !== P || t.pver !== P.ver) { t.pok.fill(0); t.pP = P; t.pver = P.ver; t.pokN = 0; }
    if (t.pokN === t.nk) return; // (every node worked out already looked at)
    let al0 = (P.a0 % TAU2) * R * P.kl;
    if (al0 < 0) al0 += TAU2 * R * P.kl;
    const uo = al0 % (TILE * UVP), vo = P.z0 % (TILE * UVP);
    for (let jj = 0; jj < N1; jj++) {
      const z = (t.TJ * T + jj) * GS;
      let any = false;
      for (let ii = 0; ii < N1; ii++) {
        const k = jj * N1 + ii;
        if (t.pok[k] || t.h[k] !== t.h[k]) continue;
        const a = ((t.TI * T + ii) * TAU2) / n;
        if (patchTri(P, a, z, PT)) {
          t.hp[k] = PT.h; t.night[k] = PT.night;
          for (let q = 0; q < 3; q++) { t.col[k * 3 + q] = PT.c[q]; t.pn[k * 3 + q] = PT.n[q]; }
        } else { t.hp[k] = t.h[k]; t.night[k] = 0; t.col[k * 3] = t.col[k * 3 + 1] = t.col[k * 3 + 2] = 0.2; t.pn[k * 3] = t.pn[k * 3 + 2] = 0; t.pn[k * 3 + 1] = 1; }
        t.uv[k * 2] = (wrapAngle(a - P.a0) * R * P.kl + uo) / TILE; t.uv[k * 2 + 1] = (z - P.z0 + vo) / TILE;
        t.pok[k] = 1; t.pokN++; any = true;
      }
      if (any && nspent()) yield; // (a row at a time: a fine tile is a few ms on a slow phone)
    }
  }
  // a lattice node's height from the cache (NaN where not worked out)
  function nodeH(ia, iz) {
    const T = NEAR.T, TI = Math.floor(ia / T), TJ = Math.floor(iz / T), t = NF.tiles.get(nkey(TI, TJ));
    return t ? t.h[(iz - TJ * T) * (T + 1) + ia - TI * T] : NaN;
  }
  const FT = { sd: new Float64Array(NEAR.T + 1), cd: new Float64Array(NEAR.T + 1), e: new Float64Array(NEAR.T + 1) };
  // A tile's nodes worked out as the window tg draws them: height (the physics' own, blended into the patch's over the
  // rim, by the arena's rim, and by the fade, tucked at the very rim), position in the frame at the window's anchor, and
  // normal (its own from the lattice's slopes between the nearest nodes worked out, the patch's as it blends)
  function* tileFinal(t, tg) {
    const T = NEAR.T, N1 = T + 1, n = NF.n, R = NF.b.radius, TAU2 = Math.PI * 2, NT = NF.NT;
    const IA0 = tg.ti0 * T, IA1 = (tg.ti0 + NT) * T, IZ0 = tg.tj0 * T, IZ1 = (tg.tj0 + NT) * T, { edge, blend, tuck } = NEAR;
    const A = tg.anc, P = tg.P, dl = P.a0 - A.a, cs = Math.cos(dl), sn = Math.sin(dl), g = tg.gs / NEAR.fade, B = tg.box, dA0 = (R * TAU2) / n;
    const hh = (ii, jj) => (ii >= 0 && ii < N1 && jj >= 0 && jj < N1 ? t.h[jj * N1 + ii] : nodeH(t.TI * T + ii, t.TJ * T + jj));
    // (the slope along one axis at a node: between the nearest nodes worked out each side, within 4 cells; one-sided
    // where only one side has one, e.g. the window's rim)
    const slope = (ii, jj, du, dv, h0, L) => {
      let p = NaN, m = NaN, qp = 0, qm = 0;
      for (let q = 1; q <= 4 && (p !== p || m !== m); q++) {
        if (p !== p) { p = hh(ii + du * q, jj + dv * q); qp = q; }
        if (m !== m) { m = hh(ii - du * q, jj - dv * q); qm = q; }
      }
      return p === p && m === m ? (p - m) / ((qp + qm) * L) : p === p ? (p - h0) / (qp * L) : m === m ? (h0 - m) / (qm * L) : 0;
    };
    let hmin = Infinity, hmax = -Infinity;
    const SD = FT.sd, CD = FT.cd, AE = FT.e; // (each column's turn off the anchor, and its distance east of the pad)
    for (let ii = 0; ii < N1; ii++) { const a = ((t.TI * T + ii) * TAU2) / n, d = a - A.a; SD[ii] = Math.sin(d); CD[ii] = Math.cos(d); AE[ii] = B ? -wrapAngle(a - EARTH.padAngle) * R : 0; }
    for (let jj = 0; jj < N1; jj++) {
      const iz = t.TJ * T + jj, z = iz * GS, ph = z / R, cp = Math.cos(ph), sp = Math.sin(ph), dA = dA0 * Math.max(cp, 0.05);
      let any = false;
      for (let ii = 0; ii < N1; ii++) {
        const k = jj * N1 + ii, h0 = t.h[k];
        if (h0 !== h0) continue;
        any = true;
        const ia = t.TI * T + ii, sd = SD[ii], cd = CD[ii];
        const dE = Math.min(ia - IA0, IA1 - ia, iz - IZ0, IZ1 - iz);
        let w = Math.max(g, 1 - smoothstep(edge, edge + blend, dE));
        if (B && w < 1) {
          const e = AE[ii];
          w = Math.max(w, 1 - smoothstep(NEAR.ar[0], NEAR.ar[1], Math.hypot(Math.max(B.e0 - e, 0, e - B.e1), Math.max(B.z0 - z, 0, z - B.z1))));
        }
        const h = h0 + (t.hp[k] - h0) * w - tuck * (1 - smoothstep(0, edge, dE)), r = R + h;
        t.fh[k] = h; if (h < hmin) hmin = h; if (h > hmax) hmax = h;
        t.fp[k * 3] = -r * cp * sd; t.fp[k * 3 + 1] = r * cp * cd - R - A.y; t.fp[k * 3 + 2] = r * sp - A.zz;
        const sa = slope(ii, jj, 1, 0, h0, dA), sz = slope(ii, jj, 0, 1, h0, GS);
        // up (-cp sd, cp cd, sp), along a (-cd, -sd, 0), along z (sp sd, -sp cd, cp): n = up - sa·(along a) - sz·(along z)
        let nx = -cp * sd + sa * cd - sz * sp * sd, ny = cp * cd + sa * sd + sz * sp * cd, nz = sp - sz * cp;
        if (w > 0) {
          const pn = t.pn, px = pn[k * 3] * cs - pn[k * 3 + 1] * sn, py = pn[k * 3] * sn + pn[k * 3 + 1] * cs, pz = pn[k * 3 + 2]; // (into the window's frame)
          const l0 = Math.hypot(nx, ny, nz) || 1, l1 = Math.hypot(px, py, pz) || 1;
          nx = (nx / l0) * (1 - w) + (px / l1) * w; ny = (ny / l0) * (1 - w) + (py / l1) * w; nz = (nz / l0) * (1 - w) + (pz / l1) * w;
        }
        const l = Math.hypot(nx, ny, nz) || 1;
        t.fn[k * 3] = nx / l; t.fn[k * 3 + 1] = ny / l; t.fn[k * 3 + 2] = nz / l;
      }
      if (any && nspent()) yield;
    }
    t.hmin = hmin; t.hmax = hmax;
    t.fver = ++NF.fseq;
  }
  // Everything window tg needs, a slice at a time: each tile's class (nearClass), the heights it needs (tiles nearest the
  // middle first), then the patch's look at each node, then the nodes as drawn, the steps the tiles are drawn with and
  // their vertices; done, it is ready to go up (nearCommit). Each step is skipped for a tile whose inputs are unchanged
  function* nearJob(tg) {
    const NT = NF.NT, T = NEAR.T, cI = tg.ti0 + (NT - 1) / 2, cJ = tg.tj0 + (NT - 1) / 2, list = [], cls = [];
    for (let q = 0; q < NT; q++) for (let p = 0; p < NT; p++) { list.push(tg.ti0 + p, tg.tj0 + q); cls.push(nearClass(tg, tg.ti0 + p, tg.tj0 + q, NT, NF.NF, NF.hi)); }
    const dd = (x) => (list[2 * x] - cI) ** 2 + (list[2 * x + 1] - cJ) ** 2, ord = NF.ord && NF.ord.length === NT * NT ? NF.ord : (NF.ord = [...Array(NT * NT).keys()].sort((x, y) => dd(x) - dd(y))); // (the same order for every window of a size)
    const G = grid(T + 1, T + 1, NF.c.k.length), ev = { n: 0, yield: true };
    NF.ph = 'heights';
    for (const o of ord) {
      const c = cls[o], t = nearTileAt(list[2 * o], list[2 * o + 1], tg), xs = nodesOf(c.ks, c.ia), zs = nodesOf(c.ks, c.iz);
      if (!tileHas(t, xs, zs)) yield* tileHeights(t, xs, zs, NF.c, NF.n, G, ev);
      if (nspent()) yield;
    }
    NF.evals += ev.n;
    yield;
    const at = (TI, TJ) => (TI >= tg.ti0 && TI < tg.ti0 + NT && TJ >= tg.tj0 && TJ < tg.tj0 + NT ? NF.tiles.get(nkey(TI, TJ)) : null);
    NF.ph = 'patch';
    for (const o of ord) { yield* tilePatch(NF.tiles.get(nkey(list[2 * o], list[2 * o + 1])), tg.P); if (nspent()) yield; }
    NF.ph = 'final';
    for (const o of ord) {
      const TI = list[2 * o], TJ = list[2 * o + 1], t = NF.tiles.get(nkey(TI, TJ));
      // (what its nodes depend on: the nodes worked out under it and round it (its slopes), how near the window's rim it is
      // (two tiles in, the blend is over), and the window's own: patch, arena, fade, frame)
      const side = [TI - tg.ti0, tg.ti0 + NT - 1 - TI, TJ - tg.tj0, tg.tj0 + NT - 1 - TJ].map((q) => Math.min(q, 2)).join('');
      const nk = (q) => (q ? q.nk : 0), fk = `${t.nk}.${nk(NF.tiles.get(nkey(TI - 1, TJ)))}.${nk(NF.tiles.get(nkey(TI + 1, TJ)))}.${nk(NF.tiles.get(nkey(TI, TJ - 1)))}.${nk(NF.tiles.get(nkey(TI, TJ + 1)))}:${side}:${tg.fkey}`;
      if (t.fk !== fk) { t.fk = ''; yield* tileFinal(t, tg); t.fk = fk; if (nspent()) yield; }
    }
    NF.ph = 'layout';
    for (let o = 0; o < NT * NT; o++) {
      const t = NF.tiles.get(nkey(list[2 * o], list[2 * o + 1])), c = cls[o], lk = `${t.fver}:${c.k}:${c.ds0}:${c.tol}`;
      if (t.lk !== lk) { tileLayout(t, c, t.fh, t.col); t.lk = lk; }
    }
    NF.ph = 'draw';
    for (const o of ord) {
      const TI = list[2 * o], TJ = list[2 * o + 1], t = NF.tiles.get(nkey(TI, TJ)), nb = [at(TI - 1, TJ), at(TI + 1, TJ), at(TI, TJ - 1), at(TI, TJ + 1)];
      const dk = t.lk + ':' + t.bk + ':' + (nb[0] ? nb[0].bk : '-') + ',' + (nb[1] ? nb[1].bk : '-') + ',' + (nb[2] ? nb[2].bk : '-') + ',' + (nb[3] ? nb[3].bk : '-');
      if (t.dk !== dk) { tileDraw(t, nb, t.fh, true); t.dk = dk; t.dver = ++NF.fseq; if (nspent()) yield; }
    }
    return true;
  }
  // The GPU side: one mesh in a frame at the window's anchor, NT² slots of up to 17 × 17 vertices, each tile in the
  // slot its place modulo the window takes, so a move rewrites only the tiles it brings in and those whose look or cells
  // change; each slot's triangles kept apart (NF.idx), and the index drawn holds those of the slots in view (nearCull)
  function nearAlloc() {
    if (NF.mesh) { NF.frame.remove(NF.mesh); NF.mesh.geometry.dispose(); }
    NF.size = NF.NT * 100 + NF.NF;
    if (!terr.nmat) { // the patch's material with the arena's cut (its ground drawn there) and none of its own: the patch's program
      const m = terr.mat;
      terr.nmat = new THREE.MeshStandardMaterial({ vertexColors: true, map: m.map, normalMap: m.normalMap, normalScale: m.normalScale, roughness: m.roughness, metalness: m.metalness, defines: { ...m.defines } });
      terr.nmat.onBeforeCompile = terr.holeHook(terr.holeU);
    }
    if (!NF.frame) { NF.frame = new THREE.Group(); NF.frame.visible = false; localWorld.add(NF.frame); }
    const N = NF.NT * NF.NT, V = N * NCAP;
    const geo = new THREE.BufferGeometry(), dyn = (n) => new THREE.BufferAttribute(new Float32Array(V * n), n).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', dyn(3)); geo.setAttribute('normal', dyn(3)); geo.setAttribute('color', dyn(3)); geo.setAttribute('uv', dyn(2)); geo.setAttribute('aNight', dyn(1));
    geo.setIndex(new THREE.BufferAttribute(new (V < 65536 ? Uint16Array : Uint32Array)(N * NICAP), 1).setUsage(THREE.DynamicDrawUsage)); // (the tiles in view only: nearCull)
    geo.setDrawRange(0, 0);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1);
    const m = new THREE.Mesh(geo, terr.nmat);
    m.receiveShadow = true;
    NF.frame.add(m);
    NF.mesh = m; NF.H = new Float32Array(V).fill(NaN); NF.sv = new Float64Array(N).fill(-2); NF.lay = new Array(N).fill(null); NF.lb = new Array(N).fill(null); NF.nv = new Uint16Array(N); NF.ni = new Uint16Array(N);
    NF.idx = new (V < 65536 ? Uint16Array : Uint32Array)(N * NICAP); NF.sb = new Float32Array(N * 4).fill(-1); NF.vis = new Uint8Array(N); NF.visN = -1;
  }
  // a tile's vertices and triangles into slot s, and its heights and nodes for nearAt
  function nearUpload(t, s) {
    const at = NF.mesh.geometry.attributes, base = s * NCAP, nv = t.dnv;
    at.position.array.set(t.dp.subarray(0, nv * 3), base * 3); at.normal.array.set(t.dn.subarray(0, nv * 3), base * 3);
    at.color.array.set(t.dc.subarray(0, nv * 3), base * 3); at.uv.array.set(t.du.subarray(0, nv * 2), base * 2);
    at.aNight.array.set(t.dg.subarray(0, nv), base); NF.H.set(t.dh.subarray(0, nv), base);
    const I = NF.idx, i0 = s * NICAP;
    for (let q = 0; q < t.dni; q++) I[i0 + q] = base + t.di[q];
    NF.nv[s] = nv; NF.ni[s] = t.dni; NF.lay[s] = t; NF.lb[s] = t.blk;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let v = 0, P = t.dp; v < nv; v++) {
      const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    const sb = NF.sb; // (the tile's bounding sphere, for nearCull)
    sb[s * 4] = (x0 + x1) / 2; sb[s * 4 + 1] = (y0 + y1) / 2; sb[s * 4 + 2] = (z0 + z1) / 2; sb[s * 4 + 3] = Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + 1;
    NF.visN = -1; // (what is in view is looked at again)
  }
  // Window tg goes up: the tiles that changed into their slots (one frame), its hole cut in the patch, the frame and bounds
  function nearCommit(tg) {
    const tc = performance.now();
    const NT = NF.NT, T = NEAR.T, dirty = [];
    if (NF.size !== NT * 100 + NF.NF) nearAlloc(); // (made when first needed, again at a new quality's sizes)
    let hmin = Infinity, hmax = -Infinity;
    for (let q = 0; q < NT; q++) for (let p = 0; p < NT; p++) {
      const TI = tg.ti0 + p, TJ = tg.tj0 + q, t = NF.tiles.get(nkey(TI, TJ)), s = slotOf(TI, TJ, NT);
      hmin = Math.min(hmin, t.hmin); hmax = Math.max(hmax, t.hmax);
      if (NF.sv[s] !== t.dver || NF.lay[s] !== t) { nearUpload(t, s); NF.sv[s] = t.dver; dirty.push(s); }
    }
    if (dirty.length) {
      const at = NF.mesh.geometry.attributes, N = NT * NT;
      for (const [name, k] of [['position', 3], ['normal', 3], ['color', 3], ['uv', 2], ['aNight', 1]]) {
        const A = at[name];
        A.clearUpdateRanges();
        if (dirty.length < N / 3) for (const s of dirty) A.addUpdateRange(s * NCAP * k, NF.nv[s] * k); // (else the whole buffer)
        A.needsUpdate = true;
      }
    }
    // the patch's cut: the window less its tucked rim, in the patch's UVs
    const P = tg.P, R = NF.b.radius, n = NF.n, TAU2 = Math.PI * 2, e = NEAR.edge;
    let al0 = (P.a0 % TAU2) * R * P.kl;
    if (al0 < 0) al0 += TAU2 * R * P.kl;
    const uo = al0 % (TILE * UVP), vo = P.z0 % (TILE * UVP), uOf = (ia) => (wrapAngle((ia * TAU2) / n - P.a0) * R * P.kl + uo) / TILE, vOf = (iz) => (iz * GS - P.z0 + vo) / TILE;
    const IA0 = tg.ti0 * T + e, IA1 = (tg.ti0 + NT) * T - e, IZ0 = tg.tj0 * T + e, IZ1 = (tg.tj0 + NT) * T - e;
    NF.hole[0] = uOf(IA0); NF.hole[1] = vOf(IZ0); NF.hole[2] = uOf(IA1); NF.hole[3] = vOf(IZ1);
    // the frame at the anchor, the mesh's bounds round the window's middle
    const A = tg.anc, m = NF.mesh;
    m.position.set(0, A.y, A.zz);
    const cia = (tg.ti0 + NT / 2) * T, ciz = (tg.tj0 + NT / 2) * T, d = (cia * TAU2) / n - A.a, ph = (ciz * GS) / R, r = R + (hmin + hmax) / 2;
    m.geometry.boundingSphere.center.set(-r * Math.cos(ph) * Math.sin(d), r * Math.cos(ph) * Math.cos(d) - R - A.y, r * Math.sin(ph) - A.zz);
    m.geometry.boundingSphere.radius = NT * T * GS * 0.72 + (hmax - hmin) / 2 + 2;
    NF.cur = tg; NF.commits++;
    const dc = performance.now() - tc;
    note('nearCommit', dc); NF.cms.push(+dc.toFixed(2)); if (NF.cms.length > 32) NF.cms.shift(); // (the last 32 swaps' times: nearInfo)
  }
  // the near ground on show, or put away (the patch whole again)
  function nearShow(F, on) {
    NF.shown = !!on;
    cullGround(patch, on ? NF.hole : null);
    if (!NF.frame) return;
    NF.frame.visible = NF.shown;
    if (on) { terr.holeU2.value.set(NF.hole[0], NF.hole[1], NF.hole[2], NF.hole[3]); placeFrame(NF.frame, NF.b, NF.cur.anc.a, F.time); } else if (terr.holeU2) terr.holeU2.value.set(1, 1, 0, 0);
  }
  // Only the tiles in view are drawn: each frame, just before the local scene is drawn, each slot's bounding sphere is
  // tested against the view (in the mesh's own frame), and when the set in view changed the index is rewritten to hold
  // theirs alone (in portrait a phone sees about a quarter of the window, a desktop about a third)
  const NC = { f: null, m: null, sp: null };
  function nearCull() {
    if (!NF.shown || !NF.mesh) return;
    if (!NC.f) { NC.f = new THREE.Frustum(); NC.m = new THREE.Matrix4(); NC.sp = new THREE.Sphere(); }
    localWorld.updateMatrix(); NF.frame.updateMatrix();
    const m = NF.mesh, sb = NF.sb, vis = NF.vis, N = sb.length / 4;
    m.updateMatrix();
    NC.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(localWorld.matrix).multiply(NF.frame.matrix).multiply(m.matrix);
    NC.f.setFromProjectionMatrix(NC.m);
    let changed = NF.visN < 0, nv = 0;
    for (let q = 0; q < N; q++) {
      const r = sb[q * 4 + 3];
      let on = 0;
      if (r > 0) { NC.sp.center.set(sb[q * 4], sb[q * 4 + 1], sb[q * 4 + 2]); NC.sp.radius = r + 2; on = NC.f.intersectsSphere(NC.sp) ? 1 : 0; }
      if (on !== vis[q]) { vis[q] = on; changed = true; }
      nv += on;
    }
    if (!changed) return;
    const ix = m.geometry.index, a = ix.array, I = NF.idx;
    let n = 0;
    for (let q = 0; q < N; q++) if (vis[q] && NF.ni[q]) { a.set(I.subarray(q * NICAP, q * NICAP + NF.ni[q]), n); n += NF.ni[q]; }
    m.geometry.setDrawRange(0, n);
    ix.clearUpdateRanges(); ix.addUpdateRange(0, Math.max(1, n)); ix.needsUpdate = true;
    NF.visN = nv; NF.drawn = n / 3;
  }
  // The patch's cells wholly inside the near ground's cut (hole, in its UVs; null: none) left out of its ground's index,
  // so they aren't drawn at all rather than drawn and thrown away pixel by pixel (the cut's shader test still trims the
  // cells across its edge). Its UVs run with its columns and rows, so those cells are a block of them.
  function cullGround(P, hole) {
    if (!P.mesh || !P.idx0) return;
    let c = null;
    if (hole && P.ready && P.b) {
      const R = P.b.radius, TAU2 = Math.PI * 2;
      let al0 = (P.a0 % TAU2) * R * P.kl;
      if (al0 < 0) al0 += TAU2 * R * P.kl;
      const uo = al0 % (TILE * UVP), vo = P.z0 % (TILE * UVP), sx = P.sx, sz = P.sz;
      const s0 = hole[0] * TILE - uo, s1 = hole[2] * TILE - uo, z0 = hole[1] * TILE - vo, z1 = hole[3] * TILE - vo; // (back to the patch's offsets)
      const ia = bsearch(sx, s0) + 1, ib = bsearch(sx, s1) - 1, ja = bsearch(sz, z0) + 1, jb = bsearch(sz, z1) - 1; // (cells i..i+1 within s0..s1)
      if (ib >= ia && jb >= ja) c = [ia, ib, ja, jb];
    }
    const C = P.cull;
    if (c ? C && C[0] === c[0] && C[1] === c[1] && C[2] === c[2] && C[3] === c[3] : !C) return;
    const g = P.mesh.geometry, ix = g.index, a = ix.array, I0 = P.idx0, nc = P.nc, row = (nc - 1) * 6;
    let n, from;
    if (!c) { a.set(I0); n = I0.length; from = 0; } else {
      const [ia, ib, ja, jb] = c;
      from = ja * row; n = from;
      a.set(I0.subarray(0, from));
      for (let j = ja; j <= jb; j++) {
        const r = j * row;
        a.set(I0.subarray(r, r + ia * 6), n); n += ia * 6;
        a.set(I0.subarray(r + (ib + 1) * 6, r + row), n); n += row - (ib + 1) * 6;
      }
      a.set(I0.subarray((jb + 1) * row), n); n += I0.length - (jb + 1) * row;
    }
    P.cull = c;
    g.setDrawRange(0, n);
    ix.clearUpdateRanges(); ix.addUpdateRange(from, Math.max(1, n - from)); ix.needsUpdate = true;
  }
  // A fresh start (another body, or the quality changed)
  function nearReset(b) {
    NF.tiles.clear(); NF.pool = 0; NF.job = null; NF.tg = null; NF.ready = null; NF.waits = false; NF.cur = null; NF.anc = null;
    NF.b = b; NF.c = b ? cfgOf(b) : null; NF.n = b ? Math.max(8, Math.round((Math.PI * 2 * b.radius) / GS)) : 0;
    const hi = Settings.high, [NT, NFn] = NEAR.q[hi ? 'hi' : 'lo'];
    NF.hi = hi; NF.NT = NT; NF.NF = NFn;
    if (NF.sv) { NF.sv.fill(-2); NF.lay.fill(null); NF.lb.fill(null); } // (every slot written afresh at the next swap)
  }
  // A patch job done with the near ground on show: the patch waits for the near ground worked out against it (true)
  function nearWaits(P) {
    if (!NF.shown || !NF.cur) return false;
    NF.waits = true; NF.job = null; NF.ready = null;
    return true;
  }
  // Is the focus on or near the ground (and slow enough to follow)? a ground vehicle always; else within NEAR.on m of the
  // ground (kept to NEAR.off)
  function nearWanted(F, b, v) {
    if (api.nearOff || b.star || !patch.active || !patch.ready || patch.b !== b) return false;
    const L = focusSpot(F, b);
    const n = Math.max(8, Math.round((Math.PI * 2 * b.radius) / GS));
    let fa = ((L.a % (Math.PI * 2)) / (Math.PI * 2)) * n;
    if (fa < 0) fa += n;
    const fz = L.z / GS, dt = F.time - NF.ft;
    // its speed over the ground (lattice cells a second, smoothed): a jump (a teleport, a new flight) starts afresh
    if (dt > 0 && dt < 1 && NF.fa === NF.fa) {
      let dfa = fa - NF.fa; dfa -= n * Math.round(dfa / n);
      const sp = (Math.hypot(dfa * Math.max(0.05, Math.cos(L.z / b.radius)), fz - NF.fz) * GS) / dt;
      NF.sp += (sp - NF.sp) * Math.min(1, dt * 4);
    } else if (dt !== 0) NF.sp = 0;
    NF.fa = fa; NF.fz = fz; NF.ft = F.time;
    if (NF.sp > (NF.want ? NEAR.fast[1] : NEAR.fast[0])) return false;
    if (!(v && isGround(v.kind))) {
      const h = Terrain.heightAt(b, L.a, L.z);
      if (b.ocean && h < -3) return false; // (over the sea, or on a carrier's deck: the sea floor is all there is under it)
      if (!(L.r - b.radius - (b.ocean ? Math.max(h, 0) : h) < (NF.want ? NEAR.off : NEAR.on))) return false;
    }
    // inside a clear arena whose own ground is on show (or being built: it will be), that is the ground: nothing for us
    if (b === EARTH && AR.A && (AR.on || AR.job || AR.mesh)) {
      const B = AR.A.box, e = -wrapAngle(L.a - EARTH.padAngle) * b.radius, m = NEAR.ar[0] - (NF.NT * NEAR.T * GS) / 2 - 20;
      if (e > B.e0 - m && e < B.e1 + m && L.z > B.z0 - m && L.z < B.z1 + m) return false;
    }
    return true;
  }
  // Every flight frame, after the patch and the arena: follow the focus a tile at a time, build a slice, show what is
  // ready; then the patch waiting for its seams goes up (seamSync)
  function updateNear(F, b, v) {
    const t0 = performance.now();
    NF.rT = F.time; // (the time drawn: rayGround)
    if (NF.b !== b || NF.hi !== Settings.high) { nearShow(F, false); nearReset(b); }
    const want = nearWanted(F, b, v);
    if (want !== NF.want) { NF.want = want; S.scenery.dirty = true; } // (trees and houses seat on the ground drawn: sceneryJob)
    const C = NF.cur;
    // what is on show stays only while it was worked out against the patch on show
    const fresh = C && C.P === patch && C.pver === patch.ver && patch.active;
    if (!want && (!C || C.gs >= NEAR.fade || !fresh || api.nearOff)) { // (nearOff, tests: at once)
      nearShow(F, false); NF.cur = null; NF.job = null; NF.tg = null; NF.ready = null; NF.waits = false;
      seamSync(F, b);
      return;
    }
    const T = NEAR.T, NT = NF.NT, n = NF.n;
    // the window: centred on the focus's tile, kept while the focus stays within NEAR.hys cells of its middle tile
    let fa = NF.fa;
    const ref = C ? (C.ti0 + NT / 2) * T : NF.tg ? (NF.tg.ti0 + NT / 2) * T : fa;
    fa += n * Math.round((ref - fa) / n);
    const fz = NF.fz;
    let ci = Math.floor(fa / T), cj = Math.floor(fz / T);
    const W = C || NF.tg;
    if (W && (NF.waits || !want)) { ci = W.ti0 + (NT - 1) / 2; cj = W.tj0 + (NT - 1) / 2; } // (waiting for a patch, or fading out: where it is)
    else if (W) {
      const mi = W.ti0 + (NT - 1) / 2, mj = W.tj0 + (NT - 1) / 2;
      if (fa > mi * T - NEAR.hys && fa < (mi + 1) * T + NEAR.hys && fz > mj * T - NEAR.hys && fz < (mj + 1) * T + NEAR.hys) { ci = mi; cj = mj; }
    }
    // far off what is on show (a jump): put it away and start again, faded in
    if (C && (Math.abs(ci - (C.ti0 + (NT - 1) / 2)) > NT || Math.abs(cj - (C.tj0 + (NT - 1) / 2)) > NT)) { nearShow(F, false); NF.cur = null; }
    const cur = NF.cur, gs = !cur || !fresh ? NEAR.fade : NF.waits ? cur.gs : want ? Math.max(0, cur.gs - 1) : Math.min(NEAR.fade, cur.gs + 1);
    const P = NF.waits ? patchB : patch, R = b.radius;
    const box = b === EARTH && AR.on && AR.A ? AR.A.box : null;
    // the frame's anchor: kept while the window is within NEAR.anchor m of it
    const ca = ((ci + 0.5) * T * Math.PI * 2) / n, cz = (cj + 0.5) * T * GS;
    if (!NF.anc || Math.hypot(wrapAngle(ca - NF.anc.a) * R * Math.max(0.05, Math.cos(cz / R)), cz - NF.anc.z) > NEAR.anchor) {
      NF.anc = { a: ca, z: cz, y: R * Math.cos(cz / R) - R, zz: R * Math.sin(cz / R), id: ++NF.ancN };
    }
    const ti0 = ci - (NT - 1) / 2, tj0 = cj - (NT - 1) / 2, fi0 = ci - (NF.NF - 1) / 2, fj0 = cj - (NF.NF - 1) / 2;
    // (the point the tiles' cells are chosen round: the focus to every 8th node, 16 m, kept until the focus is 5 nodes off
    // it; held while waiting or fading out)
    const Q = NEAR.qs;
    let qa = Math.round(fa / Q) * Q, qz = Math.round(fz / Q) * Q;
    if (W && (NF.waits || !want || (Math.abs(fa - W.qa) <= NEAR.qkeep && Math.abs(fz - W.qz) <= NEAR.qkeep))) { qa = W.qa; qz = W.qz; }
    // (on show as wanted, nothing waiting or building: the common frame, nothing to work out)
    if (cur && fresh && want && !NF.job && !NF.ready && !NF.waits && cur.gs === 0 && cur.ti0 === ti0 && cur.tj0 === tj0 && cur.qa === qa && cur.qz === qz && cur.anc === NF.anc && cur.P === patch && !!cur.box === !!box) {
      nearShow(F, true);
      seamSync(F, b);
      note('nearFrame', performance.now() - t0);
      return;
    }
    const fkey = `${P.nid || (P.nid = ++NF.pids)}.${P.ver}|${box ? 1 : 0}|${gs}|${NF.anc.id}`, wkey = `${ti0},${tj0}|${fkey}`, key = `${wkey}|${qa},${qz}`;
    // (on show already as wanted: nothing to build; a job under way for this window but another point the cells are
    // chosen round runs on: a fast craft would otherwise restart it every few frames)
    const done = cur && fresh && cur.key === key && cur.P === P;
    if (!done && !NF.ready && (!NF.tg || NF.tg.P !== P || (NF.tg.key !== key && !(NF.job && NF.tg.wkey === wkey)))) {
      NF.tg = { b, ti0, tj0, fi0, fj0, qa, qz, P, pver: P.ver, box, gs, anc: NF.anc, key, wkey, fkey };
      NF.job = nearJob(NF.tg);
    }
    if (NF.job) {
      // a few milliseconds a frame; more while nothing is on show yet, or while the focus is out of the fine window on show
      const lag = !cur || !fresh || !nearFine(cur, Math.floor(fa / T), Math.floor(fz / T));
      const budget = (Settings.high ? 3 : 2) + (lag ? 3 : 0), t1 = performance.now();
      nearUntil = t1 + budget;
      let r = null;
      while (performance.now() - t1 < budget) {
        const ts = performance.now();
        r = NF.job.next();
        const dts = performance.now() - ts;
        if (dts > NF.step) { NF.step = dts; NF.stepAt = NF.ph; }
        if (r.done) break;
      }
      nearUntil = Infinity;
      const dt = performance.now() - t1;
      NF.ms += dt; NF.slice = Math.max(NF.slice, dt);
      if (r && r.done) {
        NF.job = null;
        const tg = NF.tg;
        NF.tg = null;
        note('near', NF.ms); note('nearSlice', NF.slice); NF.ms = 0; NF.slice = 0;
        if (tg.P === patch && tg.pver === patch.ver) nearCommit(tg);
        else if (tg.P === patchB && NF.waits) NF.ready = tg; // (goes up with the patch it waits for: seamSync)
      }
    }
    const show = NF.cur && NF.cur.P === patch && NF.cur.pver === patch.ver && patch.active;
    if (show && !(NF.cur.gs >= NEAR.fade && !want)) nearShow(F, true); else nearShow(F, false);
    seamSync(F, b);
    note('nearFrame', performance.now() - t0);
  }
  // The patch that waited for its seams goes up once neither the arena's nor the near ground's is still being worked out,
  // and both go up with it, in the same frame
  function seamSync(F, b) {
    if (!bandWait) return;
    if (AR.bjob && AR.bP === patchB) return;
    if (NF.waits && !NF.ready) return;
    upNow(F, b);
    if (AR.bDone && AR.bP === patch && AR.bVer === patch.ver) { arenaBandApply(AR.bb); AR.gen = patchGen; note('arenaBand', AR.bms); }
    AR.bDone = false;
    const r = NF.ready;
    NF.ready = null; NF.waits = false;
    if (r && r.P === patch && r.pver === patch.ver) { nearCommit(r); nearShow(F, NF.want || r.gs < NEAR.fade); } else nearShow(F, false);
  }
  // The near ground as drawn at (a, z) on body b, where it is drawn (inside its cut), else null: its own triangles' height
  // The near ground as drawn at (a, z) on body b, where it is drawn (inside its cut), else null: its own triangles' height
  function nearAt(b, a, z) {
    if (!NF.shown || b !== NF.b || !NF.cur) return null;
    const C = NF.cur, T = NEAR.T, n = NF.n, e = NEAR.edge, TAU2 = Math.PI * 2;
    let fa = ((a % TAU2) / TAU2) * n;
    if (fa < 0) fa += n;
    fa += n * Math.round(((C.ti0 + NF.NT / 2) * T - fa) / n);
    const fz = z / GS;
    if (fa < C.ti0 * T + e || fa > (C.ti0 + NF.NT) * T - e || fz < C.tj0 * T + e || fz > (C.tj0 + NF.NT) * T - e) return null;
    const TI = Math.min(Math.floor(fa / T), C.ti0 + NF.NT - 1), TJ = Math.min(Math.floor(fz / T), C.tj0 + NF.NT - 1), s = slotOf(TI, TJ, NF.NT);
    return NF.lb[s] ? layAt(NF.lb[s], NF.H, s * NCAP, fa - TI * T, fz - TJ * T) : null;
  }

  // Tests and tuning: what the ground drawn in the last flight frame costs a GPU, worked out on the CPU: the triangles of
  // the patch's ground and the near ground in view (clipped to the near plane, back faces dropped), the pixels they
  // cover and the 2 × 2 pixel quads they touch (a GPU shades all four pixels of every quad a triangle touches: a sliver a
  // pixel high wastes most of them), at the drawing buffer's size. { patch, near: { tris, px, frags }, frags, eff }
  function groundFill() {
    const W = renderer.domElement.width, H = renderer.domElement.height, PV = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), M = new THREE.Matrix4();
    const out = { frags: 0, px: 0 };
    for (const [name, m] of [['patch', patch.mesh], ['near', NF.mesh]]) {
      const st = (out[name] = { tris: 0, px: 0, frags: 0, cut: 0 }), uv = m.geometry.attributes.uv && m.geometry.attributes.uv.array, H2 = name === 'patch' && NF.shown ? terr.holeU2.value : null;
      let on = !!m;
      for (let o = m; o; o = o.parent) if (!o.visible) on = false;
      if (!on) continue;
      m.updateMatrixWorld(); M.multiplyMatrices(PV, m.matrixWorld);
      const e = M.elements, g = m.geometry, ix = g.index.array, pos = g.attributes.position.array, n1 = Math.min(ix.length, g.drawRange.start + g.drawRange.count);
      const clip = (k) => { const x = pos[k * 3], y = pos[k * 3 + 1], z = pos[k * 3 + 2]; return [e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14], e[3] * x + e[7] * y + e[11] * z + e[15]]; };
      for (let t = g.drawRange.start; t < n1; t += 3) {
        let P = [clip(ix[t]), clip(ix[t + 1]), clip(ix[t + 2])];
        let out1 = false;
        for (let c = 0; c < 2 && !out1; c++) for (const sg of [-1, 1]) if (P.every((q) => sg * q[c] > q[3])) out1 = true;
        if (out1) continue;
        const dd = (q) => q[2] + q[3];
        if (P.some((q) => dd(q) < 0)) { // (clipped to the near plane)
          if (P.every((q) => dd(q) < 0)) continue;
          const o = [];
          for (let i = 0; i < 3; i++) { const A = P[i], B = P[(i + 1) % 3], da = dd(A), db = dd(B); if (da >= 0) o.push(A); if ((da >= 0) !== (db >= 0)) { const f = da / (da - db); o.push(A.map((x, j) => x + (B[j] - x) * f)); } }
          P = o;
        }
        const X = P.map((q) => (q[0] / q[3] * 0.5 + 0.5) * W), Y = P.map((q) => (0.5 - q[1] / q[3] * 0.5) * H);
        let ar = 0;
        for (let i = 0; i < X.length; i++) { const j = (i + 1) % X.length; ar += X[i] * Y[j] - X[j] * Y[i]; }
        if (ar >= 0) continue; // (a back face)
        st.tris++;
        const px0 = st.px, cut = H2 && uv && [ix[t], ix[t + 1], ix[t + 2]].some((k) => uv[k * 2] > H2.x && uv[k * 2] < H2.z && uv[k * 2 + 1] > H2.y && uv[k * 2 + 1] < H2.w);
        // its pixels and quads, a pair of rows at a time (the span of each row at the pixels' centres)
        const y0 = Math.max(0, Math.floor(Math.min(...Y) - 0.5)) & ~1, y1 = Math.min(H - 1, Math.ceil(Math.max(...Y)));
        const span = (yc) => {
          let lo = Infinity, hi = -Infinity;
          for (let i = 0; i < X.length; i++) {
            const j = (i + 1) % X.length, ya = Y[i], yb = Y[j];
            if ((ya <= yc && yb >= yc) || (yb <= yc && ya >= yc)) { if (ya === yb) { lo = Math.min(lo, X[i], X[j]); hi = Math.max(hi, X[i], X[j]); } else { const x = X[i] + ((yc - ya) / (yb - ya)) * (X[j] - X[i]); lo = Math.min(lo, x); hi = Math.max(hi, x); } }
          }
          const p0 = Math.max(0, Math.ceil(lo - 0.5)), p1 = Math.min(W - 1, Math.floor(hi - 0.5));
          return p1 >= p0 ? [p0, p1] : null;
        };
        for (let y = y0; y <= y1; y += 2) {
          const a = span(y + 0.5), b = y + 1 < H ? span(y + 1.5) : null;
          if (a) st.px += a[1] - a[0] + 1;
          if (b) st.px += b[1] - b[0] + 1;
          const qa = a && [a[0] >> 1, a[1] >> 1], qb = b && [b[0] >> 1, b[1] >> 1];
          st.frags += 4 * (qa && qb ? (qa[1] < qb[0] || qb[1] < qa[0] ? qa[1] - qa[0] + qb[1] - qb[0] + 2 : Math.max(qa[1], qb[1]) - Math.min(qa[0], qb[0]) + 1) : qa ? qa[1] - qa[0] + 1 : qb ? qb[1] - qb[0] + 1 : 0);
        }
        if (cut) st.cut += st.px - px0; // (the patch's cells across the near ground's cut: drawn, the part inside thrown away)
      }
      out.frags += st.frags; out.px += st.px;
    }
    out.eff = out.frags ? +(out.px / out.frags).toFixed(3) : null;
    return out;
  }

  // Grid offsets within n cells, nearest first (cached per n).
  const spirals = new Map();
  function spiral(n) {
    let s = spirals.get(n);
    if (s) return s;
    s = [];
    for (let q = -n; q <= n; q++) for (let p = -n; p <= n; p++) if (p * p + q * q <= n * n) s.push([p, q]);
    s.sort((a, b) => a[0] * a[0] + a[1] * a[1] - b[0] * b[0] - b[1] * b[1]);
    spirals.set(n, s);
    return s;
  }
  // Trees and rocks within a few hundred metres to a few km, seated on the rendered terrain.
  // Fills a scenery set, yielding every couple of hundred plots (sceneryJob runs it a slice a frame).
  function* sceneryJob(set, b, a0, z0, rad) {
    const R = b.radius, c = cfgOf(b), hi = Settings.high, nearR = hi ? 380 : 260;
    // (with the near ground on show round the craft, what stands within its reach until the next rebuild sits on the
    // lower of the patch and the physics' ground: on the near ground's or sunk into the patch's, never floating over either)
    const nfR = NF.want && NF.b === b ? NF.NT * NEAR.T * GS * 0.75 + rad * 0.25 : 0, kl0 = latK(z0, R);
    const seat = (a, z, h) => (nfR > 0 && Math.hypot(wrapAngle(a - a0) * R * kl0, z - z0) < nfR ? Math.min(h, h3dAt(c, a, z)) : h);
    let nt = [0, 0], nf = [0, 0], nr = 0, work = 0;
    const place = (mesh, idx, a, z, h, sXZ, sY, yaw, color, sZ = sXZ) => {
      const d = (a - a0), cp = Math.cos(z / R), sp = Math.sin(z / R), r = R + h;
      V1.set(-r * cp * Math.sin(d), r * cp * Math.cos(d) - R, r * sp);
      V2.set(-cp * Math.sin(d), cp * Math.cos(d), sp);
      Q1.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, V2);
      M1.makeRotationY(yaw); M1.premultiply(M2.makeRotationFromQuaternion(Q1));
      M1.scale(V2.set(sXZ, sY, sZ)); M1.setPosition(V1);
      mesh.setMatrixAt(idx, M1);
      if (color) mesh.setColorAt(idx, color);
    };
    const tmpC = new THREE.Color(), rockC = C(b.colors.rock || b.colors.deep || '#666');
    // on the real Earth: is (a, z) on a road, a river, a lake or in town? (pad: extra metres of clearance)
    const offFeature = (a, z, pad, town) => {
      if (Terrain.lakeAt(a, z) > 0.2 || (!town && Terrain.urbanAt(a, z) > 0.35)) return true;
      const g = Terrain.toGeo(a, z / R), q = Terrain.lineQuery(g.lon * Terrain.DEG, g.lat * Terrain.DEG);
      return q.wd < q.ww / 2 + pad || q.rd < q.rw / 2 + pad;
    };
    // a point in the scenery frame (as place() puts things)
    const framePos = (a, z, h, o) => { const d = a - a0, cp = Math.cos(z / R), r = R + h; return o.set(-r * cp * Math.sin(d), r * cp * Math.cos(d) - R, r * Math.sin(z / R)); };
    if (b.trees) {
      const cell = hi ? 22 : 34, max = hi ? 7000 : 2400, n = Math.ceil(rad / cell);
      const ia = Math.floor((a0 * R) / cell), iq = Math.floor(z0 / cell), kl = latK(z0, R);
      for (let q = iq - n; q <= iq + n && nt[0] + nt[1] + nf[0] + nf[1] < max * 2; q++) for (let p = -n; p <= n; p++) {
        if ((++work & 255) === 0) yield;
        const ix = ia + p, h0 = hashI(ix, q, 41);
        if (h0 > 0.6) continue;
        const along = (ix + 0.2 + 0.6 * hashI(ix, q, 42)) * cell, z = (q + 0.2 + 0.6 * hashI(ix, q, 43)) * cell;
        const dd = Math.hypot((along - a0 * R) * kl, z - z0);
        if (dd > rad) continue;
        const a = along / R, veg = c.mapped ? vegOf(bioAt(a, z)) : 1, forest = vnoise2(along / 420, z / 420, 0, 44) * (0.35 + 0.75 * veg) - (c.mapped ? 0.25 * (1 - veg) : 0);
        if (h0 > forest * 0.9 - 0.05) continue;
        if (offTrack(b, a, z) < 8 || (builtAt(b, a, z) > 0.3 && clearZone(b, a))) continue;
        if (c.mapped && Terrain.treelessAt(a, z)) continue; // the Faroes and Shetland: grass, no trees
        if (b === EARTH && keepClear(-wrapAngle(a - EARTH.padAngle) * R, z)) continue; // nor on the airfields
        const h = meshHeight(b, a, z);
        if (h == null || h < 4 || h > (c.mapped ? 950 : 420)) continue;
        if (c.mapped && offFeature(a, z, 5)) continue;
        const kind = hashI(ix, q, 45) < 0.55 ? 0 : 1, far = dd > nearR, cnt = far ? nf : nt, i = cnt[kind];
        if (i >= max) continue;
        const hs = seat(a, z, h);
        const s = 0.7 + 0.7 * hashI(ix, q, 46), g = hashI(ix, q, 47);
        tmpC.setRGB(lin(lerp(58, 92, g)) * 1.15, lin(lerp(96, 130, g)), lin(lerp(52, 64, g)));
        place((far ? set.treesFar : set.trees)[kind], i, a, z, hs - 0.4, s, s * (0.85 + 0.3 * hashI(ix, q, 48)), hashI(ix, q, 49) * TAU, tmpC);
        cnt[kind]++;
      }
    }
    let nh = 0, nb = 0, nw = 0, nl = 0;
    const lp = set.cityLights.geometry.attributes.position.array, lc = set.cityLights.geometry.attributes.aCol.array, ls = set.cityLights.geometry.attributes.aSize.array;
    const light = (a, z, h, s, warm) => {
      if (nl >= ls.length) return;
      framePos(a, z, h, V1); lp[nl * 3] = V1.x; lp[nl * 3 + 1] = V1.y; lp[nl * 3 + 2] = V1.z;
      lc[nl * 3] = 1; lc[nl * 3 + 1] = warm ? 0.72 : 0.9; lc[nl * 3 + 2] = warm ? 0.4 : 0.75; ls[nl] = s; nl++;
    };
    if (b === EARTH && c.mapped) {
      // real cities (Natural Earth): plots on a grid over the city's footprint, dense and tall in the middle
      const DEG = Terrain.DEG, kl = latK(z0, R), cellB = 30, maxB = hi ? 5200 : 1800, g0 = Terrain.toGeo(a0, z0 / R), sim = {};
      const near = Terrain.citiesNear(g0.lon * DEG, g0.lat * DEG, (rad + 4300) / (R / DEG));
      const glass = ['#7f8c96', '#9aa3a8', '#5f6d78', '#b9bab4', '#a89a8a', '#c8c0b0'].map(col), walls = ['#ddd0b8', '#d2bf9c', '#c8b294', '#dacfbf', '#bdb4a7', '#b9a184', '#adaba6'].map(col), roofs = ['#9c4a35', '#7d6a5a', '#5d6268', '#a65a3c'].map(col); const zinc = col('#6a7076');
      for (const [city, dist] of near) {
        if (nw >= maxB) break;
        const rc = Terrain.cityRadius(city[2]);
        if (dist > rad + rc) continue;
        Terrain.toSim(city[3] / DEG, city[4] / DEG, sim);
        const ca = EARTH.padAngle + wrapAngle(sim.a - EARTH.padAngle), cz = sim.phi * R;
        const seed = Math.round(city[3] * 100) * 7 + Math.round(city[4] * 100), yaw0 = hashI(seed, 1, 101) * Math.PI / 2;
        const big = city[2] > 600000, mega = city[2] > 4e6, cy = Math.cos(yaw0), sy = Math.sin(yaw0);
        // the view's centre in the city's (turned) plot grid, and plots in order of distance from it
        const vx = wrapAngle(a0 - ca) * R * kl, vz = z0 - cz, vgx = vx * cy + vz * sy, vgz = -vx * sy + vz * cy;
        const pc = Math.round(vgx / cellB - 0.5), qc = Math.round(vgz / cellB - 0.5);
        for (const [dp, dq] of spiral(Math.ceil(Math.min(rad, rc * 2) / cellB))) {
          if (nw >= maxB) break;
          if ((++work & 255) === 0) yield;
          const p = pc + dp, q = qc + dq, H = (s) => hashI(p + seed, q, s);
          const gx = (p + 0.5) * cellB, gz = (q + 0.5) * cellB, X = gx * cy - gz * sy, Z = gx * sy + gz * cy, dc = Math.hypot(X, Z);
          if (dc > rc) continue;
          const dens = 1 - smoothstep(rc * 0.25, rc, dc);
          if (H(102) > 0.2 + 0.7 * dens) continue;
          const a = ca + X / (R * kl), z = cz + Z;
          if (Math.hypot(wrapAngle(a - a0) * R * kl, z - z0) > rad) continue;
          if (offTrack(b, a, z) < 60 || Terrain.apronW(-wrapAngle(a - EARTH.padAngle) * R, z) > 0 || keepClear(-wrapAngle(a - EARTH.padAngle) * R, z)) continue; // (Tórshavn is by the runway)
          const h0 = meshHeight(b, a, z);
          if (h0 == null || h0 < 1.5 || offFeature(a, z, 7, true)) continue;
          const h = seat(a, z, h0);
          const core = Math.pow(dens, 3), cbd = 1 - smoothstep(rc * 0.03, rc * 0.14, dc), tall = big && H(103) < (mega ? 0.22 : 0.12) * cbd; // towers only in a downtown
          const hb = tall ? 25 + (mega ? 110 : 50) * core * (0.3 + 0.7 * H(104)) : 4 + (big ? 13 : 8) * H(104) * (0.4 + dens);
          const w = tall ? 14 + 12 * H(105) : 9 + 14 * H(105), d = tall ? 14 + 12 * H(106) : 8 + 12 * H(106), yaw = yaw0 + (H(107) - 0.5) * 0.12;
          const pal = tall ? glass : walls;
          place(set.walls, nw, a, z, h - 0.5, w, hb + 0.5, yaw, pal[Math.floor(H(108) * pal.length)], d);
          nw++;
          if (!tall && nh < set.roofs.instanceMatrix.count) { // pitched roofs on houses, low grey mansards on blocks of flats
            if (hb < 12) place(set.roofs, nh, a, z, h + hb, w * 1.02, 2 + w * 0.12, yaw, roofs[Math.floor(H(109) * roofs.length)], d * 1.02);
            else place(set.roofs, nh, a, z, h + hb, w * 1.06, 3, yaw, zinc, d * 1.06);
            nh++;
          }
          if (H(110) < 0.65) light(a, z, h + hb + 1, tall ? 5 + 3 * H(111) : 3 + 2 * H(111), H(112) < 0.75);
        }
      }
    }
    if (b === EARTH) {
      // villages: a cluster of houses in some 1.4 km cells, on land the photo shows as land, off the roads
      const cellV = 1400, nV = Math.ceil(rad / cellV) + 1, iaV = Math.floor((a0 * R) / cellV), iqV = Math.floor(z0 / cellV), kl = latK(z0, R);
      const hMax = hi ? 1600 : 600, wallC = ['#efe6d2', '#f4f1ea', '#e3c79a', '#e8b8a6', '#cfdde6', '#d9d2c0'].map(col), roofC = ['#b5523b', '#8e4a33', '#5d6268', '#c2643f', '#9b3b2e'].map(col);
      for (let q = iqV - nV; q <= iqV + nV; q++) for (let p = -nV; p <= nV; p++) {
        if ((++work & 15) === 0) yield; // (each village is a few dozen houses)
        const ix = iaV + p;
        if (hashI(ix, q, 61) > 0.24) continue;
        const ca = (ix + 0.25 + 0.5 * hashI(ix, q, 62)) * cellV, cz = (q + 0.25 + 0.5 * hashI(ix, q, 63)) * cellV;
        if (Math.hypot((ca - a0 * R) * kl, cz - z0) > rad + 300) continue;
        const a = ca / R, e = -wrapAngle(a - EARTH.padAngle) * R;
        if (Math.hypot((e - Terrain.ISLE.e) / Terrain.ISLE.a, cz / Terrain.ISLE.b) < 1.3) continue; // the space centre
        if (e > EARTH.shore - 100 && e < EARTH.shore + 2100 && Math.abs(cz) < 900) continue; // the port town is there already
        const hc = meshHeight(b, a, cz);
        if (hc == null || hc < 3 || hc > 700) continue;
        if (c.mapped) { bioAt(a, cz); if (BIOW < 0.6) continue; }
        const n = 4 + Math.floor(hashI(ix, q, 64) * 16), spread = 60 + 14 * n, yaw0 = hashI(ix, q, 65) * TAU;
        for (let k = 0; k < n && nh < hMax; k++) {
          const H = (s) => hashI(ix * 31 + k, q, s);
          const r = spread * Math.sqrt(H(66)), t = H(67) * TAU, hz = cz + r * Math.sin(t), ha = a + (r * Math.cos(t)) / (R * kl);
          const h0 = meshHeight(b, ha, hz);
          if (h0 == null || h0 < 2.5 || offTrack(b, ha, hz) < 15 || keepClear(-wrapAngle(ha - EARTH.padAngle) * R, hz) || (c.mapped && offFeature(ha, hz, 6))) continue;
          const h = seat(ha, hz, h0);
          if (nw >= set.walls.instanceMatrix.count || nh >= set.roofs.instanceMatrix.count) break;
          const w = 6 + 5 * H(68), d = 5 + 3 * H(69), hh = H(70) < 0.18 ? 6.5 : 3.6, yaw = yaw0 + Math.round(H(71) * 3) * (Math.PI / 2) + (H(72) - 0.5) * 0.4;
          place(set.walls, nw, ha, hz, h - 0.3, w, hh + 0.3, yaw, wallC[Math.floor(H(73) * wallC.length)], d);
          place(set.roofs, nh, ha, hz, h + hh, w * 1.02, 2.2, yaw, roofC[Math.floor(H(74) * roofC.length)], d * 1.02);
          if (H(75) < 0.6) light(ha, hz, h + hh + 2.6, 3 + 2 * H(76), true);
          nw++; nh++;
        }
      }
      // boats: fishing boats and the odd freighter, on water deeper than a few metres
      const cellB = 1100, nB = Math.ceil(rad / cellB) + 1, iaB = Math.floor((a0 * R) / cellB), iqB = Math.floor(z0 / cellB), maxB = hi ? 200 : 80;
      for (let q = iqB - nB; q <= iqB + nB && nb < maxB; q++) for (let p = -nB; p <= nB && nb < maxB; p++) {
        const ix = iaB + p;
        if (hashI(ix, q, 81) > 0.13) continue;
        const ba = (ix + hashI(ix, q, 82)) * cellB, bz = (q + hashI(ix, q, 83)) * cellB;
        if (Math.hypot((ba - a0 * R) * kl, bz - z0) > rad + 500) continue;
        const a = ba / R, h = meshHeight(b, a, bz);
        if (h == null || h > -6 || keepClear(-wrapAngle(a - EARTH.padAngle) * R, bz, true)) continue; // (well away from the carriers)
        const big = hashI(ix, q, 84) < 0.15, s = big ? 3.6 : 0.9 + 0.3 * hashI(ix, q, 85);
        tmpC.setRGB(1, 1, 1);
        if (big) tmpC.setRGB(0.62, 0.2, 0.16); else if (hashI(ix, q, 86) < 0.3) tmpC.setRGB(0.95, 0.85, 0.5);
        place(set.boats, nb, a, bz, 0, s, s, hashI(ix, q, 87) * TAU, tmpC);
        nb++;
      }
    }
    if (b.rocks) {
      const cell = hi ? 9 : 14, max = hi ? 5000 : 1800, rr = Math.min(rad, hi ? 650 : 400), n = Math.ceil(rr / cell);
      const ia = Math.floor((a0 * R) / cell), iq = Math.floor(z0 / cell), kl = latK(z0, R);
      for (let q = iq - n; q <= iq + n && nr < max; q++) for (let p = -n; p <= n && nr < max; p++) {
        if ((++work & 255) === 0) yield;
        const ix = ia + p, h0 = hashI(ix, q, 51);
        if (h0 > 0.22) continue;
        const along = (ix + hashI(ix, q, 52)) * cell, z = (q + hashI(ix, q, 53)) * cell;
        if (Math.hypot((along - a0 * R) * kl, z - z0) > rr) continue;
        const a = along / R;
        if (offTrack(b, a, z) < 4 || (b === EARTH && keepClear(-wrapAngle(a - EARTH.padAngle) * R, z))) continue;
        const hm = meshHeight(b, a, z);
        if (hm == null || (b.ocean && hm < 2)) continue;
        const h = seat(a, z, hm), s = 0.4 + 3.6 * Math.pow(hashI(ix, q, 54), 4), g = 0.75 + 0.4 * hashI(ix, q, 55);
        tmpC.setRGB(lin(rockC[0]) * g, lin(rockC[1]) * g, lin(rockC[2]) * g);
        place(set.rocks, nr, a, z, h - s * 0.25, s, s * (0.6 + 0.5 * hashI(ix, q, 56)), hashI(ix, q, 57) * TAU, tmpC);
        nr++;
      }
    }
    set.trees[0].count = nt[0]; set.trees[1].count = nt[1]; set.treesFar[0].count = nf[0]; set.treesFar[1].count = nf[1]; set.rocks.count = nr;
    set.walls.count = nw; set.roofs.count = nh; set.boats.count = nb;
    const lgeo = set.cityLights.geometry;
    lgeo.setDrawRange(0, nl);
    for (const k of ['position', 'aCol', 'aSize']) lgeo.attributes[k].needsUpdate = true;
    for (const m of [set.trees[0], set.trees[1], set.treesFar[0], set.treesFar[1], set.rocks, set.walls, set.roofs, set.boats]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    Object.assign(set, { b, a0, z0, rad });
    set.ver++; // (its shadow stand-ins are chosen afresh: shadowProxies)
  }

  // The city's shadow stand-ins. The thousands of buildings and boats of a scenery set cast no shadow themselves; for
  // each of walls, roofs and boats a stand-in (the same geometry and material, so the same programs) holds copies of the
  // instances the Sun's shadow box can reach. It is in the scene with count 0, so the colour pass draws nothing of it
  // (three returns before any GL draw at count 0); the shadow pass sees its count only between onBeforeShadow and
  // onAfterShadow. (r159's shadow pass tests an object's layers against the view camera's, so a shadow-only layer can't
  // do this.) Every instance that could touch the shadow map is in, so the map, and the picture, are the same to the byte
  // as with the buildings casting whole (Render3D.shadowAll, graphics.mjs 2), for a fraction of the shadow pass' vertices.
  function shadowProxy(geo, mat, cap) {
    const m = new THREE.InstancedMesh(geo, mat, cap);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); // (never filled: the full mesh's program, not one more)
    m.castShadow = true; m.receiveShadow = false; m.frustumCulled = false; m.count = 0; m.visible = false;
    if (!geo.boundingBox) geo.computeBoundingBox();
    const bb = geo.boundingBox;
    m.box = [(bb.min.x + bb.max.x) / 2, (bb.min.y + bb.max.y) / 2, (bb.min.z + bb.max.z) / 2, (bb.max.x - bb.min.x) / 2, (bb.max.y - bb.min.y) / 2, (bb.max.z - bb.min.z) / 2];
    m.nSh = 0;
    m.onBeforeShadow = () => { m.count = m.nSh; };
    m.onAfterShadow = () => { m.count = 0; };
    return m;
  }
  // The Sun's shadow box this frame (renderFlight's shadow block fills it: c the point it looks at, x y z the shadow
  // camera's axes, z towards the Sun, half the half-width) and what the stand-ins were last chosen for (PX). PX.warm:
  // until three frames have been drawn with them on (and the shadow map drawn), the stand-ins stay on show even when
  // empty, so their depth programs compile then (as the buildings' own did when they cast whole), not when a building
  // first comes within the box mid-flight. (Three frames, as S.warm: the shadow pass runs before the frame's lights are
  // set up, so the very first frame's depth programs are built for no lights, and the next frames' are the ones used.)
  // renderFlight counts it down, a quality change sets it again
  const SB = { half: 25 }, PX = { set: null, ver: -1, half: 0, n: [0, 0, 0], warm: 3 };
  function shadowProxies(set) {
    const on = S.sun.castShadow && !api.shadowAll && set && set.frame.visible;
    if (!on) { // (shadowAll, a test switch: the buildings cast whole, as before the stand-ins)
      if (set) for (const [full, px] of set.casts) { full.castShadow = !!api.shadowAll && S.sun.castShadow; px.nSh = 0; px.visible = false; }
      PX.set = null;
      return;
    }
    // the box in the set frame's own axes (a rigid frame: lengths and angles as in the scene)
    set.frame.updateWorldMatrix(true, false);
    const inv = PX.inv.copy(set.frame.matrixWorld).invert(), half = SB.half, mg = 0.1 * half;
    const lc = PX.lc.copy(SB.c).applyMatrix4(inv), lx = PX.lx.copy(SB.x).transformDirection(inv), ly = PX.ly.copy(SB.y).transformDirection(inv), lz = PX.lz.copy(SB.z).transformDirection(inv);
    // chosen again only when the set or its contents changed, the box changed size, or it has moved so far since the
    // stand-ins were chosen that a point of it may have gone a tenth of its half-width (the margin every test below
    // allows): its centre's move, plus its turn (the Sun's, or the frame's as the ground turns under the view) at its
    // farthest point, 4.25 half-widths out (a turn moves a point at most √2 × the larger of two axes' moves × its reach)
    const capT = api.bench.proxyCap > 0 ? api.bench.proxyCap : 1e9; // (tests: a smaller cap, to see an overflow fall back)
    if (PX.set === set && PX.ver === set.ver && PX.half === half && PX.cap === capT &&
      PX.c.distanceTo(lc) + 6.1 * half * Math.max(PX.ax.distanceTo(lx), PX.az.distanceTo(lz)) <= mg) return;
    const X = half + mg, Z = 4 * half + mg; // (the shadow camera: ±half across, its near and far 4·half either side of c)
    if (set.sphVer !== set.ver) sphereUp(set);
    for (let k = 0; k < 3; k++) {
      const [full, px] = set.casts[k], e = full.instanceMatrix.array, sp = set.sph[k], o = px.instanceMatrix.array, cap = Math.min(px.instanceMatrix.count, capT), [bx, by, bz, hx, hy, hz] = px.box;
      let n = 0, over = false;
      for (let i = 0, N = full.count; i < N; i++) {
        // a bounding sphere first (most of a town is far off), then the instance's own box: its centre, and its half-
        // extent along each of the shadow camera's axes (exact for any affine matrix: the sum over its three edges of each
        // one's length along that axis). Kept if it reaches into the box (with the margin) on all three.
        const q4 = i * 4, ux = sp[q4] - lc.x, uy = sp[q4 + 1] - lc.y, uz = sp[q4 + 2] - lc.z, r = sp[q4 + 3];
        if (Math.abs(ux * lx.x + uy * lx.y + uz * lx.z) - r > X || Math.abs(ux * ly.x + uy * ly.y + uz * ly.z) - r > X || Math.abs(ux * lz.x + uy * lz.y + uz * lz.z) - r > Z) continue;
        const j = i * 16, ax = e[j], ay = e[j + 1], az = e[j + 2], bxx = e[j + 4], byy = e[j + 5], bzz = e[j + 6], cx = e[j + 8], cy = e[j + 9], cz = e[j + 10];
        const dx = e[j + 12] + bx * ax + by * bxx + bz * cx - lc.x, dy = e[j + 13] + bx * ay + by * byy + bz * cy - lc.y, dz = e[j + 14] + bx * az + by * bzz + bz * cz - lc.z;
        if (Math.abs(dx * lx.x + dy * lx.y + dz * lx.z) - hx * Math.abs(ax * lx.x + ay * lx.y + az * lx.z) - hy * Math.abs(bxx * lx.x + byy * lx.y + bzz * lx.z) - hz * Math.abs(cx * lx.x + cy * lx.y + cz * lx.z) > X) continue;
        if (Math.abs(dx * ly.x + dy * ly.y + dz * ly.z) - hx * Math.abs(ax * ly.x + ay * ly.y + az * ly.z) - hy * Math.abs(bxx * ly.x + byy * ly.y + bzz * ly.z) - hz * Math.abs(cx * ly.x + cy * ly.y + cz * ly.z) > X) continue;
        if (Math.abs(dx * lz.x + dy * lz.y + dz * lz.z) - hx * Math.abs(ax * lz.x + ay * lz.y + az * lz.z) - hy * Math.abs(bxx * lz.x + byy * lz.y + bzz * lz.z) - hz * Math.abs(cx * lz.x + cy * lz.y + cz * lz.z) > Z) continue;
        if (n >= cap) { over = true; break; } // (more than the stand-in holds: this mesh casts whole until the next choice)
        for (let q = 0; q < 16; q++) o[n * 16 + q] = e[j + q];
        n++;
      }
      if (over) n = 0;
      full.castShadow = over;
      px.nSh = n; px.visible = n > 0 || PX.warm > 0;
      if (n) { px.instanceMatrix.clearUpdateRanges(); px.instanceMatrix.addUpdateRange(0, n * 16); px.instanceMatrix.needsUpdate = true; }
      PX.n[k] = n;
    }
    PX.set = set; PX.ver = set.ver; PX.half = half; PX.cap = capT; PX.c.copy(lc); PX.ax.copy(lx); PX.az.copy(lz);
  }
  // each instance's bounding sphere (centre, radius: the sum of its box's half-edges, safe for any affine matrix), once
  // per filling of the set (~0.2 ms for a city)
  function sphereUp(set) {
    for (let k = 0; k < 3; k++) {
      const [full, px] = set.casts[k], e = full.instanceMatrix.array, N = full.count, [bx, by, bz, hx, hy, hz] = px.box;
      let sp = set.sph[k];
      if (!sp || sp.length < N * 4) sp = set.sph[k] = new Float32Array(full.instanceMatrix.count * 4);
      for (let i = 0; i < N; i++) {
        const j = i * 16, q4 = i * 4, ax = e[j], ay = e[j + 1], az = e[j + 2], bxx = e[j + 4], byy = e[j + 5], bzz = e[j + 6], cx = e[j + 8], cy = e[j + 9], cz = e[j + 10];
        sp[q4] = e[j + 12] + bx * ax + by * bxx + bz * cx; sp[q4 + 1] = e[j + 13] + bx * ay + by * byy + bz * cy; sp[q4 + 2] = e[j + 14] + bx * az + by * bzz + bz * cz;
        // (rounded up a little: the centre and radius are stored in 32 bits)
        sp[q4 + 3] = (hx * Math.sqrt(ax * ax + ay * ay + az * az) + hy * Math.sqrt(bxx * bxx + byy * byy + bzz * bzz) + hz * Math.sqrt(cx * cx + cy * cy + cz * cz)) * 1.001 + 0.01;
      }
    }
    set.sphVer = set.ver;
  }
  // The new scenery set goes on show; the old one becomes the next to fill.
  function swapScenery() {
    const [front, back] = S.scen;
    S.scen = [back, front];
    front.frame.visible = false;
  }
  function buildSceneryNow(b, a0, z0, rad) {
    S.scenery.job = null;
    const job = sceneryJob(S.scen[1], b, a0, z0, rad);
    while (!job.next().done);
    swapScenery();
  }

  // ------------------------------------------------------------------ props (props.js): the solid scenery of ground play
  // Houses, ruins, walls, hedges, trees, rocks and the tank yard's kit, built from Props' own list (one layout for every
  // player, whatever the quality: each prop is what shells, sight lines and vehicles meet), as InstancedMeshes of nine
  // shared pieces (a box, a gable roof, a cylinder, a spire, a conifer, a broadleaf tree, a bush, a rock, a lumpy wall),
  // one draw each. Two sets: Highland Ridge's, shown with the arena's own ground (built from the same heights the props
  // stand on) in ground play, and the space centre's (the Runway's and the island's), shown with the camera near it and
  // seated on the ground as drawn there. Each is filled a slice a frame (Props builds its layout a slice at a time too);
  // a crushed prop tips over where it stood (Props.fallen) over 0.7 s.
  const PR = { geo: null, mat: null, sets: new Map(), mats: null, castOff: false };
  const PIECES = 9, PCAST = [true, true, true, true, false, false, false, true, true]; // (casts a shadow; trees and bushes don't: every instance is drawn again in the shadow pass, for a shadow box 50 m across)
  function propGeos() {
    if (PR.geo) return PR.geo;
    const W = col('#ffffff'), trunk = col('#5a4130'), jit = (g, k, ky, seed) => { // (a lumpy, flat-shaded surface: shared corners move together)
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        V1.fromBufferAttribute(p, i);
        const h = hashI(Math.round(V1.x * 97), Math.round(V1.y * 89) + Math.round(V1.z * 83) * 131, seed) - 0.5;
        p.setXYZ(i, V1.x * (1 + k * h), V1.y * (1 + ky * h), V1.z * (1 + k * h));
      }
      return g;
    };
    const flat = (g) => { const n = g.index ? g.toNonIndexed() : g; n.computeVertexNormals(); return n; };
    const box = new Batch().add(new THREE.BoxGeometry(1, 1, 1), new THREE.Matrix4(), W).build();
    // a gable roof: the ridge along x at y 1 over z 0, its eaves at y 0, z ±0.5; two slopes and two gable ends
    const rg = new THREE.BufferGeometry(), x = 0.5;
    rg.setAttribute('position', new THREE.Float32BufferAttribute([-x, 0, 0.5, x, 0, 0.5, x, 1, 0, -x, 0, 0.5, x, 1, 0, -x, 1, 0, x, 0, -0.5, -x, 0, -0.5, -x, 1, 0, x, 0, -0.5, -x, 1, 0, x, 1, 0,
      x, 0, 0.5, x, 0, -0.5, x, 1, 0, -x, 0, -0.5, -x, 0, 0.5, -x, 1, 0, -x, 0, -0.5, x, 0, -0.5, x, 0, 0.5, -x, 0, -0.5, x, 0, 0.5, -x, 0, 0.5], 3));
    rg.computeVertexNormals();
    const roof = new Batch().add(rg, new THREE.Matrix4(), W).build();
    const cyl = new Batch().geo(new THREE.CylinderGeometry(0.5, 0.5, 1, 10), 0, 0, 0, W).build();
    const sp = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4); sp.rotateY(Math.PI / 4); sp.translate(0, 0.5, 0);
    const spire = new Batch().add(sp, new THREE.Matrix4(), W).build();
    // a conifer 10 m tall (crown 2.6 m round its foot), a broadleaf tree 10 m tall (crown 3.5 m): scaled to each prop
    // (low-poly: open trunks and cone skirts, crowns of plain icosahedra; 33 and 92 triangles)
    // (the foliage's green is in the shapes, so a trunk stays brown: a prop's colour only tints them a little)
    const needle = col('#5d8a55'), leaf = col('#7aa05a'), shrub = col('#6d8f4a');
    const con = new Batch().geo(new THREE.CylinderGeometry(0.16, 0.28, 2.6, 6, 1, true), 0, 1.3, 0, trunk);
    for (const [r, h, y] of [[2.6, 4.6, 3.9], [2.0, 4.0, 5.9], [1.35, 3.4, 8.3]]) con.geo(jit(new THREE.ConeGeometry(r, h, 7, 1, true), 0.1, 0.05, 3), 0, y, 0, needle);
    const brd = new Batch().geo(new THREE.CylinderGeometry(0.2, 0.34, 4.6, 6, 1, true), 0, 2.3, 0, trunk);
    brd.geo(jit(new THREE.IcosahedronGeometry(2.9, 0), 0.14, 0.1, 5), 0, 6.3, 0, leaf, 0, 0.3, 0, 1, 0.82, 1).geo(jit(new THREE.IcosahedronGeometry(2.2, 0), 0.12, 0.1, 6), 1.5, 7.6, 0.6, leaf)
      .geo(jit(new THREE.IcosahedronGeometry(2.0, 0), 0.12, 0.1, 7), -1.3, 7.3, -1.0, leaf).geo(jit(new THREE.IcosahedronGeometry(1.8, 0), 0.12, 0.1, 8), 0.2, 8.4, -0.3, leaf);
    const bush = new Batch().geo(jit(new THREE.IcosahedronGeometry(0.75, 0), 0.2, 0.15, 8), 0, 0.55, 0, shrub, 0, 0, 0, 1, 0.8, 1).geo(jit(new THREE.IcosahedronGeometry(0.55, 0), 0.15, 0.1, 9), 0.45, 0.72, 0.28, shrub)
      .geo(jit(new THREE.IcosahedronGeometry(0.5, 0), 0.15, 0.1, 10), -0.4, 0.5, -0.3, shrub).build();
    // a rock: 1 m across, its foot at y 0; a wall or hedge: a unit box, lumpy, centred
    const rk = jit(new THREE.IcosahedronGeometry(0.5, 0), 0.35, 0.25, 11); rk.translate(0, 0.42, 0);
    const rock = new Batch().add(rk, new THREE.Matrix4(), W).build();
    const hd = jit(new THREE.BoxGeometry(1, 1, 1, 6, 2, 1), 0.06, 0.16, 13);
    const hedge = new Batch().add(hd, new THREE.Matrix4(), W).build();
    void flat;
    // far shapes (past PROP_LOD's near radius): a conifer as one cone, a broadleaf tree as one crown on a three-sided trunk,
    // a bush as one lump, a wall or hedge as a plain box (6, 26, 20 and 12 triangles)
    const conF = new Batch().geo(new THREE.ConeGeometry(2.5, 8.8, 6, 1, true), 0, 5.6, 0, needle).build();
    const brdF = new Batch().geo(new THREE.CylinderGeometry(0.22, 0.32, 4.4, 3, 1, true), 0, 2.2, 0, trunk).geo(new THREE.IcosahedronGeometry(3.3, 0), 0, 6.9, 0, leaf, 0, 0.3, 0, 1, 0.85, 1).build();
    const bushF = new Batch().geo(new THREE.IcosahedronGeometry(0.85, 0), 0, 0.6, 0, shrub, 0, 0, 0, 1, 0.8, 1).build();
    PR.geo = [box, roof, cyl, spire, con.build(), brd.build(), bush, rock, hedge, conF, brdF, bushF, box];
    // baked darkening (aoBake): each piece once (the far wall is the near box itself)
    const G = PR.geo;
    for (const [i, f, t] of [[0, AO.box], [1, AO.roof], [2, AO.cyl], [3, AO.roof], [4, AO.con, trunk], [5, AO.brd, trunk], [6, AO.bush], [7, AO.rock], [8, AO.hedge], [9, AO.con, trunk], [10, AO.brd, trunk], [11, AO.bush]]) aoBake(G[i], f, t);
    PR.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, flatShading: true, envMapIntensity: 0.55 });
    PR.mat.onBeforeCompile = S.skyHook; // (the sky light, skyLight)
    return PR.geo;
  }
  // Level of detail (the coordinator's battery pass): trees, bushes, walls and hedges past `near` m from the camera's focus
  // are drawn as the far shapes; bushes, bales, fences, poles, tyres, crates and small rocks are not drawn past `cull` m (a
  // few pixels there). What they block and stop never changes with it: their colliders are Props'. Low quality is closer in.
  const PROP_LOD = { high: { near: 320, cull: 650 }, low: { near: 200, cull: 420 }, move: 30 };
  const FAR_OF = [-1, -1, -1, -1, 9, 10, 11, -1, 12]; // (each piece's far mesh, by its near one; -1: none)
  // a set of props' meshes (the nine pieces and four far shapes), its frame at a0 (the first map's middle), every
  // instance's matrix and colour worked out once (M, C: by slot, each prop's pieces in a row from first[j]), which mesh
  // and index each slot is drawn at now (where: mesh << 20 | index, -1 not drawn), and its fill job
  function propSet(key, ids) {
    let s = PR.sets.get(key);
    if (s) return s;
    s = { key, ids, frame: new THREE.Group(), meshes: [], props: null, jOf: null, first: null, pc: null, M: null, C: null, where: null, job: null, ver: -1, gen: -1,
      fallN: 0, anim: [], a0: 0, ready: false, hi: null, lodE: NaN, lodZ: NaN, drawn: 0 };
    s.frame.visible = false;
    localWorld.add(s.frame);
    PR.sets.set(key, s);
    return s;
  }
  const PM = { A: null, B: null, P: null, q: null, e: null, s: null, v: null };
  // prop j's slots (from Props.pieces) at base height h, tipped by ang (radians) toward its fall, into the set's M (and C,
  // with paint); then wherever those slots are drawn now
  function propPlace(s, j, h, ang, paint) {
    if (!PM.A) { PM.A = new THREE.Matrix4(); PM.B = new THREE.Matrix4(); PM.P = new THREE.Matrix4(); PM.q = new THREE.Quaternion(); PM.e = new THREE.Euler(0, 0, 0, 'YZX'); PM.s = tmpV(); PM.v = tmpV(); PM.c = new THREE.Color(); }
    const p = s.props[j], R = EARTH.radius, a = siteAngle(EARTH, p.e), d = a - s.a0, cp = Math.cos(p.z / R), sp = Math.sin(p.z / R), r = R + h, cd = Math.cos(d), sd = Math.sin(d);
    // the surface frame there in the set's frame: east, up, south (+z); then the prop's yaw about up
    PM.A.set(cd, -cp * sd, sp * sd, -r * cp * sd, sd, cp * cd, -sp * cd, r * cp * cd - R, 0, sp, cp, r * sp, 0, 0, 0, 1);
    PM.A.multiply(PM.B.makeRotationY(p.y));
    if (ang) { // (fallen: about the foot on its far side, toward where it fell)
      const u = p.fe * p.c + p.fz * p.s, w = -p.fe * p.s + p.fz * p.c, piv = p.k === Props.K.hedge || p.k === Props.K.fence ? (p.d || 0.3) / 2 : 0.3;
      PM.A.multiply(PM.B.makeTranslation(u * piv, 0, w * piv)).multiply(PM.B.makeRotationAxis(PM.v.set(w, 0, -u).normalize(), ang)).multiply(PM.B.makeTranslation(-u * piv, 0, -w * piv));
    }
    let k = s.first[j];
    Props.pieces(p, (pc, x, y, z, sx, sy, sz, ry, rz, c) => {
      PM.e.set(0, ry, rz);
      PM.P.compose(PM.v.set(x, y, z), PM.q.setFromEuler(PM.e), PM.s.set(sx, sy, sz)).premultiply(PM.A);
      PM.P.toArray(s.M, k * 16);
      if (paint) { PM.c.setHex(c); s.C[k * 3] = PM.c.r; s.C[k * 3 + 1] = PM.c.g; s.C[k * 3 + 2] = PM.c.b; }
      const wh = s.where ? s.where[k] : -1;
      if (wh >= 0) { const m = s.meshes[wh >> 20]; m.instanceMatrix.array.set(s.M.subarray(k * 16, k * 16 + 16), (wh & 0xfffff) * 16); m.instanceMatrix.needsUpdate = true; }
      k++;
    });
  }
  // The fill: every prop's slots counted, their matrices and colours worked out, a slice at a time; the meshes made to
  // hold every slot of their piece (and the far shapes theirs); then the first pick of what is drawn (propLod)
  function* propFill(s, hOf) {
    const L = [];
    for (const m of Props.areas()) if (s.ids.includes(m.id)) for (const p of m.props) L.push(p);
    const first = new Int32Array(L.length + 1), jOf = new Map();
    let n = 0;
    for (let j = 0; j < L.length; j++) { first[j] = n; jOf.set(L[j], j); Props.pieces(L[j], () => { n++; }); if ((j & 255) === 255 && spent()) yield; }
    first[L.length] = n;
    const pc = new Uint8Array(n), cnt = new Int32Array(PR.geo ? PR.geo.length : 13);
    for (let j = 0, k = 0; j < L.length; j++) { Props.pieces(L[j], (q) => { pc[k++] = q; cnt[q]++; if (FAR_OF[q] >= 0) cnt[FAR_OF[q]]++; }); if ((j & 255) === 255 && spent()) yield; }
    Object.assign(s, { props: L, jOf, first, pc, M: new Float32Array(n * 16), C: new Float32Array(n * 3), where: null });
    yield;
    for (let j = 0; j < L.length; j++) { const p = L[j]; propPlace(s, j, hOf(p), p.down ? fallAng(p, Infinity) : 0, true); if ((j & 31) === 31 && spent()) yield; }
    const geos = propGeos();
    for (const m of s.meshes) if (m) { s.frame.remove(m); m.dispose(); }
    s.meshes = geos.map((g, i) => {
      if (!cnt[i]) return null;
      const m = new THREE.InstancedMesh(g, PR.mat, cnt[i]);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cnt[i] * 3), 3);
      m.frustumCulled = false; m.receiveShadow = true; m.castShadow = !PR.castOff && i < PIECES && PCAST[i] === true; m.count = 0; m.visible = false;
      if (i < PIECES && PCAST[i]) { // (the shadow pass draws only the first nSh: those within reach of the Sun's shadow box, propLod)
        m.nSh = m.nAll = 0;
        m.onBeforeShadow = () => { m.count = m.nSh; };
        m.onAfterShadow = () => { m.count = m.nAll; };
      }
      s.frame.add(m);
      return m;
    });
    s.where = new Int32Array(n).fill(-1);
    s.lodE = NaN;
  }
  // What is drawn, and how, for the camera's focus at (e, z): each prop's slots copied (matrix and colour, worked out
  // already) into the mesh its distance picks, the meshes' counts set. A few thousand copies: once the focus has moved
  // PROP_LOD.move m, not every frame. On High, in each casting piece's mesh the instances within reach of the Sun's
  // shadow box (PROP_BOX m to spare: the box's own test, shadowProxies') come first, and the shadow pass draws only
  // those (nSh, swapped in by onBeforeShadow; the canvas draws all nAll): the rest would only be clipped from the shadow
  // map, three quarters of the shadow pass's vertices in Highland Ridge's village. Again when the box has moved
  // PROP_LOD.move m since in the set's frame (the view turning), grown or shrunk 5 %, or the Sun turned 0.5°
  // (propBoxMoved). Without shadows, or with Render3D.shadowAll (tests), every instance in the order of old
  const LODK = new Int32Array(16), LODIN = new Int32Array(16), LODAT = new Int32Array(16), LODOUT = new Int32Array(16), PROP_BOX = 60;
  const PB = { on: false, inv: null, lc: null, lx: null, ly: null, lz: null, bb: null };
  // the shadow box in the set frame's own axes (into PB); false: no box to sort by
  function propBox(s) {
    if (!S.sun || !S.sun.castShadow || api.shadowAll || !SB.c) return false;
    if (!PB.inv) { PB.inv = new THREE.Matrix4(); for (const k of ['lc', 'lx', 'ly', 'lz']) PB[k] = new THREE.Vector3(); }
    PB.inv.copy(s.frame.matrixWorld).invert();
    PB.lc.copy(SB.c).applyMatrix4(PB.inv); PB.lx.copy(SB.x).transformDirection(PB.inv); PB.ly.copy(SB.y).transformDirection(PB.inv); PB.lz.copy(SB.z).transformDirection(PB.inv);
    return true;
  }
  function propBoxMoved(s) {
    const box = !!(S.sun && S.sun.castShadow && !api.shadowAll);
    if (box !== s.lodBox) return true;
    if (!box || !PB.inv) return false;
    if (Math.abs(SB.half - s.lodHalf) > 0.05 * s.lodHalf || SB.z.dot(s.lodSun) < 0.99996) return true; // (0.5°)
    PB.inv.copy(s.frame.matrixWorld).invert();
    return PB.lc.copy(SB.c).applyMatrix4(PB.inv).distanceTo(s.lodC) > PROP_LOD.move;
  }
  // slot q's instance (piece mesh mi) within reach of the box (PB) with PROP_BOX m to spare: its geometry's box turned
  // by its matrix, measured along each of the box's axes (exact for any affine matrix, as shadowProxies' test)
  function propInBox(M, q, mi, X, Z) {
    const bb = PB.bb[mi], j = q * 16, ax = M[j], ay = M[j + 1], az = M[j + 2], bx = M[j + 4], by = M[j + 5], bz = M[j + 6], cx = M[j + 8], cy = M[j + 9], cz = M[j + 10];
    const dx = M[j + 12] + bb[0] * ax + bb[1] * bx + bb[2] * cx - PB.lc.x, dy = M[j + 13] + bb[0] * ay + bb[1] * by + bb[2] * cy - PB.lc.y, dz = M[j + 14] + bb[0] * az + bb[1] * bz + bb[2] * cz - PB.lc.z;
    for (let k = 0; k < 3; k++) {
      const l = k === 0 ? PB.lx : k === 1 ? PB.ly : PB.lz, lim = k === 2 ? Z : X;
      if (Math.abs(dx * l.x + dy * l.y + dz * l.z) - bb[3] * Math.abs(ax * l.x + ay * l.y + az * l.z) - bb[4] * Math.abs(bx * l.x + by * l.y + bz * l.z) - bb[5] * Math.abs(cx * l.x + cy * l.y + cz * l.z) > lim) return false;
    }
    return true;
  }
  function propLod(s, e, z) {
    const K = Props.K, Q = Settings.high ? PROP_LOD.high : PROP_LOD.low, n2 = Q.near * Q.near, c2 = Q.cull * Q.cull, L = s.props, ms = s.meshes, N = s.first[L.length];
    if (!PB.bb) PB.bb = PR.geo.map((g) => { if (!g.boundingBox) g.computeBoundingBox(); const b = g.boundingBox; return [(b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2, (b.max.x - b.min.x) / 2, (b.max.y - b.min.y) / 2, (b.max.z - b.min.z) / 2]; });
    if (!s.lodMi || s.lodMi.length < N) { s.lodMi = new Int8Array(N); s.lodIn = new Uint8Array(N); }
    const box = propBox(s), X = SB.half + PROP_BOX, Z = 4 * SB.half + PROP_BOX, MI = s.lodMi, IN = s.lodIn;
    LODK.fill(0); LODIN.fill(0);
    // where each slot goes, and whether it is within the box's reach (every slot is, without a box: the order of old)
    for (let j = 0; j < L.length; j++) {
      const p = L[j], de = p.e - e, dz = p.z - z, d2 = de * de + dz * dz, k = p.k;
      const small = k === K.bush || k === K.bale || k === K.fence || k === K.pole || k === K.tyres || k === K.crate || k === K.rock;
      const gone = small && d2 > c2, far = d2 > n2;
      for (let q = s.first[j], qe = s.first[j + 1]; q < qe; q++) {
        let mi = gone ? -1 : s.pc[q];
        if (mi >= 0 && far && FAR_OF[mi] >= 0) mi = FAR_OF[mi];
        if (mi < 0 || !ms[mi]) { MI[q] = -1; continue; }
        MI[q] = mi;
        const inb = !box || !(mi < PIECES && PCAST[mi]) || propInBox(s.M, q, mi, X, Z);
        IN[q] = inb ? 1 : 0;
        LODK[mi]++; if (inb) LODIN[mi]++;
      }
    }
    for (let i = 0; i < 16; i++) { LODAT[i] = 0; LODOUT[i] = LODIN[i]; }
    let drawn = 0;
    for (let q = 0; q < N; q++) {
      const mi = MI[q];
      if (mi < 0) { s.where[q] = -1; continue; }
      const m = ms[mi], i = IN[q] ? LODAT[mi]++ : LODOUT[mi]++;
      m.instanceMatrix.array.set(s.M.subarray(q * 16, q * 16 + 16), i * 16);
      m.instanceColor.array.set(s.C.subarray(q * 3, q * 3 + 3), i * 3);
      s.where[q] = (mi << 20) | i;
      drawn++;
    }
    for (let i = 0; i < ms.length; i++) {
      const m = ms[i]; if (!m) continue;
      m.count = LODK[i]; m.visible = LODK[i] > 0; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true;
      if (m.nAll != null) { m.nAll = LODK[i]; m.nSh = LODIN[i]; }
    }
    s.lodE = e; s.lodZ = z; s.drawn = drawn; s.lodBox = box;
    if (box) { s.lodHalf = SB.half; (s.lodSun || (s.lodSun = new THREE.Vector3())).copy(SB.z); (s.lodC || (s.lodC = new THREE.Vector3())).copy(PB.lc); }
  }
  // how far a fallen prop has tipped by now (it falls faster as it goes: 0.7 s), and how far it ends
  const FALL_T = 0.7;
  function fallAng(p, now) {
    const K = Props.K, end = p.k === K.bush ? 1.0 : p.k === K.hedge || p.k === K.fence ? 1.35 : p.k === K.bale ? 1.57 : 1.45, f = clamp((now - (p.t0 || 0)) / FALL_T, 0, 1);
    return end * f * f;
  }
  // Every flight frame: the props near the camera, built, seated and shown; the fallen ones tipping over
  function updateProps(F, b) {
    if (typeof Props === 'undefined' || b !== EARTH || !EARTH.arenas || api.propsOff) { for (const s of PR.sets.values()) s.frame.visible = false; return; }
    const L = focusSpot(F, EARTH), e = -wrapAngle(L.a - EARTH.padAngle) * EARTH.radius, z = L.z, budget = Settings.high ? 2.5 : 1.5, t0 = performance.now();
    // Highland Ridge: with its arena ground (in ground play, within 6 km), its set built while that one is
    const H = EARTH.mapped && EARTH.arenas.highland, B = H && H.box, hlNear = !!H && AR.A === H && Math.hypot(Math.max(B.e0 - e, 0, e - B.e1), Math.max(B.z0 - z, 0, z - B.z1)) < ARENA.near + 500;
    if (hlNear) propStep(propSet('hl', ['highland']), F, t0 + budget, propFlat, AR.on && !!AR.mesh && Props.play, e, z); // (play: in ground play, as old weapons and craft meet them: Combat.frame)
    else if (PR.sets.has('hl')) PR.sets.get('hl').frame.visible = false;
    // the space centre's (the Runway's, and on the map the island's): within 7 km and under 5 km up
    const camAlt = Math.hypot(F.camAbs.x - bodyPos(EARTH, F.time).x, F.camAbs.y - bodyPos(EARTH, F.time).y, F.camAbs.z || 0) - EARTH.radius;
    const scNear = Math.hypot(Math.max(0, Math.abs(e - 1500) - 2200), Math.max(0, Math.abs(z) - 800)) < 7000 && camAlt < 5000 && patch.active;
    if (scNear) propStep(propSet('sc', PROP_SC), F, t0 + budget, propSeat, true, e, z);
    else if (PR.sets.has('sc')) PR.sets.get('sc').frame.visible = false;
    // (the spawn points update) Shetland's and Scotland's spawn points (their outposts, launch pads and airfield aprons):
    // within 5 km of their maps and under 5 km up, seated on the drawn ground as the space centre's
    for (const S0 of PROP_FAR) {
      const near = EARTH.mapped && camAlt < 5000 && patch.active && Math.hypot(Math.max(0, S0.e0 - e, e - S0.e1), Math.max(0, S0.z0 - z, z - S0.z1)) < 5000;
      if (near) propStep(propSet(S0.key, S0.ids), F, t0 + budget, propSeat, true, e, z);
      else if (PR.sets.has(S0.key)) PR.sets.get(S0.key).frame.visible = false;
    }
    // (measuring only: Render3D.propsCastOff takes the props out of the shadow pass while it is on)
    if (PR.castOff !== !!api.propsCastOff) { PR.castOff = !!api.propsCastOff; for (const s of PR.sets.values()) s.meshes.forEach((m, i) => { if (m) m.castShadow = !PR.castOff && i < PIECES && PCAST[i] === true; }); }
  }
  // the space centre's set: the Runway's props, the island's and (the spawn points update) the Faroes' outposts; and the far
  // sets, each over the box its maps cover (Shetland's round e 17,600-19,300, z -2,500-1,300; Scotland's round e
  // 17,000-20,200, z 11,700-13,300)
  const PROP_SC = ['runway', 'isle', 'funningur', 'vidareidi', 'tvoroyri'];
  const PROP_FAR = [
    { key: 'sh', ids: ['northRoe', 'bixter', 'lunna', 'shAir'], e0: 17600, e1: 19300, z0: -2500, z1: 1300 },
    { key: 'gb', ids: ['watten', 'bettyhill', 'gbAir'], e0: 17000, e1: 20200, z0: 11700, z1: 13300 },
  ];
  const propFlat = () => 0; // (Highland Ridge's sit on the physics' ground: the arena's own mesh is drawn from it)
  // (the space centre's props sit on the ground as drawn: the patch's own there, which is metres off the physics' far out)
  function propSeat(p) {
    const a = siteAngle(EARTH, p.e), d = drawnAt(EARTH, a, p.z) - Terrain.surfaceAt(EARTH, a, p.z);
    return d === d ? clamp(d, -3, 3) : 0;
  }
  function propStep(s, F, until, seat, show, e, z) {
    const ids = s.ids;
    // its layout first (Props builds it a slice at a time), then the fill; again when the layout changes (a map in, the
    // Earth map loaded, everything stood up again), or (seated on the drawn ground) when the terrain patch is replaced
    if (!Props.tick(Math.max(0.2, until - performance.now()), ids)) { s.frame.visible = false; return; }
    const fresh = s.ver !== Props.ver || s.hi !== Settings.high || Props.fallen.length < s.fallN;
    if (fresh || (seat !== propFlat && s.gen !== patchGen && !s.job)) {
      if (fresh || !s.job) { s.a0 = siteAngle(EARTH, (Props.areas().find((m) => ids.includes(m.id)) || { ce: 0 }).ce); s.job = propFill(s, (p) => p.g + seat(p)); s.ver = Props.ver; s.hi = Settings.high; s.gen = patchGen; s.fallN = 0; s.anim.length = 0; s.seat = seat; }
    }
    if (s.job) {
      arenaUntil = until;
      let done = false;
      while (!done && performance.now() < until) done = s.job.next().done;
      if (done) { s.job = null; s.ready = true; s.fallN = Math.min(s.fallN, Props.fallen.length); }
      arenaUntil = Infinity;
    }
    if (!s.ready || !s.where) { s.frame.visible = false; return; }
    placeFrame(s.frame, EARTH, s.a0, F.time); s.frame.updateWorldMatrix(true, false); // (where it is now: propLod's shadow box is measured in its frame)
    // what is drawn, and how: again once the focus (or the Sun's shadow box) has moved on
    if (!(Math.abs(e - s.lodE) < PROP_LOD.move && Math.abs(z - s.lodZ) < PROP_LOD.move) || propBoxMoved(s)) propLod(s, e, z);
    // the newly fallen (ours, ghosts', the AI's), tipping over
    const FL = Props.fallen;
    for (; s.fallN < FL.length; s.fallN++) { const p = FL[s.fallN]; if (ids.includes(p.map) && s.jOf.has(p)) s.anim.push(p); }
    if (s.anim.length) {
      const now = F.time || 0;
      for (let i = s.anim.length - 1; i >= 0; i--) {
        const p = s.anim[i];
        propPlace(s, s.jOf.get(p), p.g + s.seat(p), fallAng(p, now));
        if (now - (p.t0 || 0) >= FALL_T || now < (p.t0 || 0)) s.anim.splice(i, 1);
      }
    }
    s.frame.visible = !!show;
  }

  // Cumulus on a hashed 750 m grid (cumulusCell, world.js: the row through the flight plane is the 2D view's clouds),
  // built a slice a frame into a list of puff rows (CLOUD_VS has their layout) that sortPuffs copies far to near. A
  // cloud is its core puffs (3-4 big billows low in it, cut flat at its base; a towering one's stacked up its column),
  // and, within det of the field's middle, its detail: turrets heaped on its upper side, more on a big cloud. Nothing
  // here depends on where the field's middle is but which clouds and detail are in it, and the shader fades out what
  // is near the edge of either, so a rebuild round the eye changes nothing on screen. Also each cloud's ellipsoid
  // (vols: to fly through, and the murk's light)
  function* cumulusJob(b, a0, z0, out = S.clouds) {
    const R = b.radius, step = CUMULUS_STEP, Q = CLOUD_Q[Settings.high ? 1 : 0], n = Math.ceil(Q.lay / step);
    const ia = Math.floor((a0 * R) / step), iq = Math.round(z0 / step), list = new Float32Array(CLOUD_MAX * 16), vols = [], c = {};
    let k = 0, work = 0;
    const at = (ang, z, h, o) => { const d = ang - a0, r = R + h, cz = Math.cos(z / R); o[0] = -r * cz * Math.sin(d); o[1] = r * cz * Math.cos(d) - R; o[2] = r * Math.sin(z / R); return o; };
    const C3 = [0, 0, 0], P3 = [0, 0, 0];
    for (let qq = -n; qq <= n; qq++) for (let p = -n; p <= n; p++) {
      if ((++work & 15) === 0) yield;
      const dc = Math.hypot(p, qq);
      if (dc > n) continue;
      const q = iq + qq, i = ia + p;
      if (!cumulusCell(i, q, c) || (c.extra && !Settings.high)) continue; // (Low: the old cells only)
      const wdt = c.wdt, ht = c.ht, rx = wdt * 0.62, ry = ht / 2, ang = (i * step) / R, zc = c.zc * step, kind = c.kind;
      at(ang, zc, c.base + ry, C3);
      const vol = [C3[0], C3[1], C3[2], rx * 0.92, ry * 1.05, rx, ry, k, k, kind, 0]; // (to fly through: the murk; its radii for the murk's light; its puffs' rows, from .. to: flameVis; its kind, and 1 once its puffs are laid out: graphics.mjs)
      vols.push(vol);
      const g = (j, s) => (q === 0 ? hash1(i * 7 + j, s) : hashI(i * 7 + j, q, s));
      // (what of it is laid out goes by how near the field's middle its nearest puff can be: its middle's distance less its
      // half width)
      const near = Math.hypot(wrapAngle(ang - a0) * R, zc - z0) - rx * 0.9;
      if (near > Q.lod[3] + CLOUD_IN) continue; // (none of it can be seen before the next rebuild)
      // (how many: half the candidates of old, whose random half was drawn (the look was tuned with that half: all of them made a
      // near overcast at twice the fill), each count rounded up or down by the cloud's own hash, so on average the same; every
      // one laid out is drawn, and spread evenly through the cloud, not a random half with holes. Q.nc, nd: the old counts;
      // Low lays out fewer, bigger core puffs: CLOUD_VS grows them by uMid.y)
      const half = (x, u) => Math.floor(x / 2 + u), inMid = near <= Q.mid + CLOUD_IN;
      const nc0 = kind === 1 ? Math.min(2 + Math.round(ht / (wdt * 0.55)), Q.nc + 1) : Math.min(3 + (wdt > 760 ? 1 : 0), Q.nc);
      const nc = kind === 1 ? Math.max(2, half(nc0, g(0, 54))) : Math.max(1, half(nc0, g(0, 54))); // (a tower at least its foot and crown)
      const nd = near <= Q.det ? half(Math.round(Q.nd * clamp((wdt * (ht + 150)) / 260000, 0.5, kind === 1 ? 2.2 : 1.5)), g(0, 55)) : 0;
      const ax = g(0, 40) * Math.PI, ca = Math.cos(ax), sa = Math.sin(ax);
      for (let j = 0; j < nc + nd && k < CLOUD_MAX; j++) {
        const det = j >= nc, m = det ? j - nc : j, stay = !det && (m === 0 || (kind === 1 && m === nc - 1)); // (the core puffs that stay at any distance: a cloud's first, a tower's foot and crown)
        if (!det && !stay && !inMid) continue;
        let along, across, hb, s, sq, cell;
        if (!det && kind === 1) { // a towering cloud's column, narrowing up
          const f = nc > 1 ? m / (nc - 1) : 0;
          along = (g(j, 41) - 0.5) * 0.3 * rx; across = (g(j, 42) - 0.5) * 0.3 * rx; hb = ht * (0.12 + 0.68 * f); s = wdt * (0.82 - 0.22 * f);
          sq = clamp((0.68 * ht * 1.15) / ((nc - 1) * wdt * 0.71), 0.9, 1.3); // (taller as fewer stand in its column: one column; on Low a tall one's foot and crown alone, its detail gone past 3 km, can leave a gap between them until the far growth closes it)
          cell = f > 0.7 ? Math.floor(g(j, 43) * 8) : 8 + Math.floor(g(j, 43) * 6);
        } else if (!det) { // the core: big billows along the cloud, low in it (its base cuts them flat)
          along = ((m + 0.5) / nc - 0.5) * (kind === 2 ? 1.5 : nc < 3 ? 1.6 : 1.25) * rx + (g(j, 41) - 0.5) * 0.25 * rx; across = (g(j, 42) - 0.5) * 0.55 * rx; // (spread along it: as much sky for as few pixels)
          hb = ht * 0.12 * g(j, 44); // (a dome on the base: the base cuts the billow at its widest)
          s = wdt * (kind === 2 ? 0.42 + 0.16 * g(j, 48) : 0.55 + 0.22 * g(j, 48)); sq = clamp((2 * (ht * (0.95 + 0.15 * g(j, 49)) - hb)) / s, 0.45, 1.3);
          cell = kind === 2 ? 8 + Math.floor(g(j, 43) * 8) : g(j, 52) < 0.5 ? Math.floor(g(j, 43) * 8) : 8 + Math.floor(g(j, 43) * 6); // (half cauliflower, half billows; stratocumulus's billows include the flat ones, 14-15)
        } else { // the detail: turrets on its upper side (a towering one's up its column, most at its crown)
          const th = ((m + 0.5 + (g(j, 46) - 0.5) * 0.7) / nd) * TAU + ax, el = kind === 1 ? 0 : (0.15 + 0.75 * Math.sqrt(g(j, 47))) * (Math.PI / 2), rr = kind === 1 ? 0.4 : 0.15 + 0.35 * Math.cos(el); // (spread over its top, on its body: lumpy from above too, never a speck beside it)
          along = rr * rx * Math.cos(th); across = rr * rx * Math.sin(th);
          hb = kind === 1 ? ht * (0.25 + 0.65 * Math.sqrt(g(j, 47))) : ht * (0.22 + 0.36 * Math.sin(el)); // (set into the body, not floating over it)
          sq = 0.85 + 0.15 * g(j, 50); s = Math.max(Math.min(wdt * (0.28 + 0.18 * g(j, 48)), kind === 1 ? wdt : (2 * (ht * 1.12 - hb)) / sq), wdt * 0.34); // (never a speck: at least a third of the cloud)
          cell = Math.floor(g(j, 43) * 8);
        }
        s *= CUMULUS_FIT[cell] * Q.kS[det ? 2 : stay ? 0 : 1]; // (the quad fitted to its heap: CUMULUS_FIT; a little smaller than the old half's puffs, kS: spread evenly, they overlap less, so the same cover)
        const ox = along * ca - across * sa, oz = (along * sa + across * ca) * 0.85;
        at(ang - ox / R, zc + oz, c.base + hb, P3);
        const o = k * 16;
        list[o] = P3[0]; list[o + 1] = P3[1]; list[o + 2] = P3[2]; list[o + 3] = s;
        list[o + 4] = (g(j, 29) - 0.5) * 0.4; list[o + 5] = (cell + 0.5) * (g(j, 53) < 0.5 ? -1 : 1); list[o + 6] = sq; list[o + 7] = det ? 0.86 + 0.12 * g(j, 33) : 0.94 + 0.06 * g(j, 33);
        list[o + 8] = (P3[0] - C3[0]) / rx; list[o + 9] = (P3[1] - C3[1]) / ry; list[o + 10] = (P3[2] - C3[2]) / rx; list[o + 11] = hb + (g(j, 51) - 0.5) * Math.min(8, ht * 0.03); // (each puff's base a little up or down: not a ruled line)
        list[o + 12] = ry / rx; list[o + 13] = det ? Q.lod[1] : stay ? 0 : Q.mid; list[o + 14] = rx; list[o + 15] = ht;
        k++;
      }
      vol[8] = k; vol[10] = 1;
    }
    Object.assign(out, { b, a0, z0, list, n: k, vols, sortAt: -9, sortP: null });
  }
  // The puffs are see-through, so they are drawn far to near: re-sorted a few times a second.
  // (the sort: each puff's distance² as float32 bits, which order as the floats do, times 2^13 plus its index, in one
  // Float64Array sorted natively, no comparator; the far end first. A third of the cost of the clouds on a phone was the
  // comparator's calls)
  const puffKey = new Float32Array(1), puffBits = new Uint32Array(puffKey.buffer), puffOrd = new Float64Array(CLOUD_MAX);
  function sortPuffs(cam) {
    const C0 = S.clouds, L = C0.list, n = C0.n, g = S.puffs.geometry;
    if (!L) { g.instanceCount = 0; return; }
    for (let k = 0; k < n; k++) {
      const o = k * 16, dx = L[o] - cam.x, dy = L[o + 1] - cam.y, dz = L[o + 2] - cam.z;
      puffKey[0] = dx * dx + dy * dy + dz * dz;
      puffOrd[k] = puffBits[0] * 8192 + k;
    }
    const ord = puffOrd.subarray(0, n).sort(), A = C0.u32 || (C0.u32 = new Uint32Array(S.puffBuf.array.buffer)), B = C0.l32 && C0.l32.buffer === L.buffer ? C0.l32 : (C0.l32 = new Uint32Array(L.buffer));
    for (let j = 0; j < n; j++) { // (the rows copied as their bits: 40 % quicker than as floats)
      const o = (ord[n - 1 - j] % 8192) * 16, w = j * 16;
      for (let e = 0; e < 16; e++) A[w + e] = B[o + e];
    }
    g.instanceCount = n;
    S.puffBuf.clearUpdateRanges(); S.puffBuf.addUpdateRange(0, Math.max(1, n * 16)); // (only the rows in use go up)
    S.puffBuf.needsUpdate = true;
  }

  // ------------------------------------------------------------------ space centre (Earth)
  // Surface frame at the pad: x metres east along the curved ground, y up, z depth (negative = away from
  // the default camera). surf() follows the planet's curvature, so the runway and its road stay on the ground.
  function surf(e, h, z, out) {
    const R = EARTH.radius, r = R + h, d = e / R, cp = Math.cos(z / R);
    return out.set(r * cp * Math.sin(d), r * cp * Math.cos(d) - (R + EARTH.padHeight), r * Math.sin(z / R));
  }
  function initSpaceCentre() {
    const g = S.sc = new THREE.Group();
    localWorld.add(g);
    const stdMat = (o) => {
      const m = new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.85, metalness: 0.05 }, o));
      if (m.roughness >= 0.7) { m.obSky = true; m.onBeforeCompile = S.skyHook; } // (the sky light on the rough ones: runways, roads, concrete, walls)
      return m;
    };
    const night = S.nightMats = [];
    const lit = (o) => { const m = stdMat(Object.assign({ emissive: 0xffffff, emissiveIntensity: 0 }, o)); night.push(m); return m; };
    const place = (obj, e, h, z) => { surf(e, h, z, obj.position); obj.rotation.z = -e / EARTH.radius; g.add(obj); obj.castShadow = obj.receiveShadow = true; return obj; };
    // painters in metres on a canvas: x right, y up from the ground
    const facade = (wm, hm, ppm, draw) => {
      const cw = Math.min(1024, Math.round(wm * ppm)), ch = Math.min(1024, Math.round(hm * ppm));
      const mk = (glow) => canvasTex(cw, ch, (cx) => {
        const s = cw / wm, sy = ch / hm;
        const R = (x, y, w, h, c) => { cx.fillStyle = c; cx.fillRect(x * s, ch - (y + h) * sy, w * s, h * sy); };
        if (glow) { cx.fillStyle = '#000'; cx.fillRect(0, 0, cw, ch); }
        draw(R, glow, cx, s, sy, ch);
      });
      return { map: mk(false), emissiveMap: mk(true) };
    };
    const winRows = (R, glow, x0, x1, dx, y0, y1, dy, w, h) => {
      for (let y = y0; y < y1; y += dy) for (let x = x0; x < x1; x += dx) {
        const on = hashI(Math.round(x * 3), Math.round(y * 3), 5) < 0.7;
        R(x, y, w, h, glow ? (on ? '#ffd98a' : '#000') : '#8fb4d0');
      }
    };
    const concrete = canvasTex(256, 256, (cx) => {
      cx.fillStyle = '#a3a6a9'; cx.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 1400; i++) { cx.fillStyle = `rgba(${hashI(i, 1, 2) > 0.5 ? '255,255,255' : '40,40,40'},0.05)`; cx.fillRect(hashI(i, 2, 2) * 256, hashI(i, 3, 2) * 256, 3, 3); }
      cx.strokeStyle = 'rgba(60,62,66,0.5)'; cx.lineWidth = 2; cx.strokeRect(1, 1, 254, 254);
    }, true, true);
    // ---- launch pad: deck with hazard stripes, flame trench through the base, a dark flame hole
    const pb = new Batch(), cDark = col('#3b4048'), cDeck = col('#6a717b'), cTrench = col('#1d2126');
    pb.box(-7.5, -1.75, 0, 9, 2.5, 24, cDark).box(7.5, -1.75, 0, 9, 2.5, 24, cDark).box(0, -2.9, 0, 6, 0.2, 24, cTrench);
    pb.box(0, -0.235, 0, 24, 0.53, 24, cDeck);
    for (let x = -11.5; x < 11.5; x += 2) { pb.box(x + 0.5, -0.39, 12.005, 1, 0.12, 0.02, col('#ffc93c')); pb.box(x + 0.5, -0.39, -12.005, 1, 0.12, 0.02, col('#ffc93c')); }
    for (const [x, z] of [[-3.2, 0], [3.2, 0], [0, -3.2], [0, 3.2]]) pb.box(x, 0.33, z, 0.7, 0.6, 0.7, col('#565d66'));
    pb.geo(new THREE.CylinderGeometry(2.3, 2.3, 0.02, 40), 0, 0.035, 0, col('#15181c'));
    for (let a = 0; a < 16; a++) pb.box(Math.cos(a * Math.PI / 8) * 11, 0.035, Math.sin(a * Math.PI / 8) * 11, 1.6, 0.02, 0.5, col(a % 2 ? '#1a1d22' : '#ffc93c'), 0, -a * Math.PI / 8);
    place(new THREE.Mesh(pb.build(), stdMat({ vertexColors: true, map: concrete })), 0, EARTH.padHeight, 0);
    // ---- launch tower: a real lattice with service arms
    const tb = new Batch(), cs = col('#8a929c'), cRed = col('#b3402e');
    const P3 = (x, y, z) => new THREE.Vector3(x, y, z);
    const tx0 = 8.5, tx1 = 10.9, th = 30, zz = 1.2;
    for (const [x, z] of [[tx0, -zz], [tx1, -zz], [tx0, zz], [tx1, zz]]) tb.beam(P3(x, 0, z), P3(x, th, z), 0.24, cs);
    for (let y = 0; y < th; y += 2.4) {
      const y1 = Math.min(th, y + 2.4);
      tb.beam(P3(tx0, y1, -zz), P3(tx1, y1, -zz), 0.12, cs).beam(P3(tx0, y1, zz), P3(tx1, y1, zz), 0.12, cs);
      tb.beam(P3(tx0, y1, -zz), P3(tx0, y1, zz), 0.12, cs).beam(P3(tx1, y1, -zz), P3(tx1, y1, zz), 0.12, cs);
      tb.beam(P3(tx0, y, zz), P3(tx1, y1, zz), 0.09, cs).beam(P3(tx1, y, zz), P3(tx0, y1, zz), 0.09, cs);
      tb.beam(P3(tx0, y, -zz), P3(tx1, y1, -zz), 0.09, cs).beam(P3(tx1, y, -zz), P3(tx0, y1, -zz), 0.09, cs);
      tb.beam(P3(tx1, y, -zz), P3(tx1, y1, zz), 0.09, cs).beam(P3(tx0, y, zz), P3(tx0, y1, -zz), 0.09, cs);
    }
    for (let y = 8; y < th; y += 8) { tb.box(tx0 - 1.5, y + 0.17, 0, 3, 0.35, 0.8, cs); tb.box(tx0 - 2.9, y + 0.17, 0, 0.25, 0.9, 1.4, cRed); }
    tb.box((tx0 + tx1) / 2, th + 0.1, 0, 3, 0.2, 3, cs);
    tb.beam(P3(9.7, th, 0), P3(9.7, th + 4, 0), 0.12, cs);
    place(new THREE.Mesh(tb.build(), stdMat({ vertexColors: true, metalness: 0.5, roughness: 0.5 })), 0, EARTH.padHeight, 0);
    // ---- vehicle assembly building: x -115..-67, 62 m tall, z -110..-50
    const vf = facade(48, 62, 8, (R, glow) => {
      if (!glow) {
        R(0, 0, 48, 62, '#c9ccd1'); R(0, 0, 48, 4, '#9aa0a8');
        for (let x = 0; x < 48; x += 4) R(x, 4, 0.12, 58, 'rgba(120,126,134,0.35)');
        R(4, 46, 12, 12, '#2f5f9a'); R(18, 46, 16, 12, '#d43c3c'); R(19, 0, 14, 40, '#5b636d');
        for (let y = 2; y < 40; y += 2.5) R(19, y, 14, 0.15, '#4b525b');
      }
      winRows(R, glow, 3, 15, 4, 8, 40, 6, 2, 2.4);
    });
    const vs = facade(60, 62, 6, (R, glow) => {
      if (!glow) { R(0, 0, 60, 62, '#c3c6cb'); R(0, 0, 60, 4, '#9aa0a8'); for (let x = 0; x < 60; x += 5) R(x, 4, 0.12, 58, 'rgba(120,126,134,0.35)'); }
      winRows(R, glow, 4, 56, 5, 10, 56, 7, 1.6, 2.2);
    });
    const roof = stdMat({ color: '#8d939b' });
    const vab = new THREE.Mesh(new THREE.BoxGeometry(48, 62, 60), [lit(vs), lit(vs), roof, roof, lit(vf), lit(vs)]);
    vab.geometry.translate(0, 31, 0);
    place(vab, -91, EARTH.padHeight - 0.2, -80);
    // ---- mission control: x -160..-126, 16 m, z -90..-55, with a dish
    const mf = facade(34, 16, 10, (R, glow) => {
      if (!glow) { R(0, 0, 34, 16, '#b8bcc3'); R(0, 0, 34, 1.5, '#8f959d'); R(0, 14.8, 34, 1.2, '#9aa0a8'); }
      winRows(R, glow, 3, 31, 4, 8, 11, 4, 2.4, 3);
      winRows(R, glow, 3, 31, 4, 3, 6, 4, 2.4, 2.2);
    });
    const ms = facade(35, 16, 8, (R, glow) => { if (!glow) R(0, 0, 35, 16, '#b2b6bd'); winRows(R, glow, 2, 33, 4, 8, 11, 4, 2.4, 3); });
    const mcc = new THREE.Mesh(new THREE.BoxGeometry(34, 16, 35), [lit(ms), lit(ms), roof, roof, lit(mf), lit(ms)]);
    mcc.geometry.translate(0, 8, 0);
    place(mcc, -143, EARTH.padHeight - 0.2, -72.5);
    const db = new Batch(), cw = col('#d6d9de');
    db.geo(new THREE.CylinderGeometry(0.2, 0.25, 10, 8), 0, 5, 0, col('#9aa0a8'));
    db.geo(new THREE.SphereGeometry(3, 24, 8, 0, TAU, 0, 0.75), 0, 11.6, 0, cw, Math.PI + 0.5, 0, 0.4);
    db.geo(new THREE.CylinderGeometry(0.06, 0.06, 2.2, 6), 0.5, 10.9, 0.3, cw, 0.5, 0, 0.4);
    const dish = new THREE.Mesh(db.build(), stdMat({ vertexColors: true, side: THREE.DoubleSide, metalness: 0.3, roughness: 0.4 }));
    place(dish, -143, EARTH.padHeight + 16, -72.5);
    // ---- water tower and flag
    const wb = new Batch(), cLeg = col('#8a929c');
    for (const [x, z] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) wb.beam(P3(x, 0, z), P3(x * 0.55, 18.5, z * 0.55), 0.35, cLeg);
    wb.beam(P3(-3, 7, -3), P3(3, 7, 3), 0.12, cLeg).beam(P3(3, 7, -3), P3(-3, 7, 3), 0.12, cLeg);
    wb.geo(new THREE.SphereGeometry(4, 32, 20), 0, 21, 0, col('#e8ebef'));
    wb.geo(new THREE.CylinderGeometry(4.03, 4.03, 1.2, 32, 1, true), 0, 20.6, 0, col('#ff7a1a'));
    place(new THREE.Mesh(wb.build(), stdMat({ vertexColors: true, roughness: 0.5, metalness: 0.2 })), 41.2, EARTH.padHeight, -30);
    const fb = new Batch();
    fb.geo(new THREE.CylinderGeometry(0.12, 0.15, 14, 8), 0, 7, 0, col('#9aa0a8'));
    place(new THREE.Mesh(fb.build(), stdMat({ vertexColors: true, metalness: 0.6, roughness: 0.4 })), -30, EARTH.padHeight, -25);
    const fg = new THREE.PlaneGeometry(5, 3.2, 10, 1), fp = fg.attributes.position;
    for (let i = 0; i < fp.count; i++) fp.setZ(i, Math.sin((fp.getX(i) + 2.5) * 1.3) * 0.25 * ((fp.getX(i) + 2.5) / 5));
    fg.computeVertexNormals();
    place(new THREE.Mesh(fg, stdMat({ color: '#ffb547', side: THREE.DoubleSide, roughness: 0.9 })), -27.35, EARTH.padHeight + 12.1, -25);
    // ---- concrete: the assembly lot, the crawlerway to the pad, the airport apron
    const slab = (e0, e1, z0, z1, rot = 0) => {
      const s = new THREE.Mesh(new THREE.BoxGeometry(e1 - e0, 0.6, z1 - z0), stdMat({ map: concrete.clone(), roughness: 0.9 }));
      s.material.map.repeat.set((e1 - e0) / 10, (z1 - z0) / 10); s.material.map.needsUpdate = true;
      s.geometry.translate(0, -0.27, 0);
      place(s, (e0 + e1) / 2, EARTH.padHeight, (z0 + z1) / 2).rotation.y = rot;
      s.castShadow = false;
      return s;
    };
    slab(-180, -50, -125, -38);
    slab(-80, -10, -36, -22).rotation.y = 0;
    slab(-28, 30, -45, -12);
    // ---- helipad at 160 m east: a disc with an H, ringed with lights
    const hp = canvasTex(256, 256, (cx) => {
      cx.fillStyle = '#4a4f57'; cx.beginPath(); cx.arc(128, 128, 128, 0, TAU); cx.fill();
      cx.strokeStyle = '#f2f2ee'; cx.lineWidth = 8; cx.beginPath(); cx.arc(128, 128, 112, 0, TAU); cx.stroke();
      cx.strokeStyle = '#ffc93c'; cx.lineWidth = 4; cx.beginPath(); cx.arc(128, 128, 96, 0, TAU); cx.stroke();
      cx.fillStyle = '#f2f2ee'; cx.fillRect(84, 66, 20, 124); cx.fillRect(152, 66, 20, 124); cx.fillRect(84, 118, 88, 20);
    });
    const heli = new THREE.Mesh(new THREE.CylinderGeometry(10, 10.4, 0.5, 48), [stdMat({ color: '#3d424a' }), stdMat({ map: hp, roughness: 0.8 }), stdMat({ color: '#3d424a' })]);
    heli.geometry.translate(0, -0.21, 0);
    place(heli, EARTH.sites.helipad.east, EARTH.padHeight, 0).castShadow = false;
    // ---- runway 12/30 (it heads 119°) and the road down the headland: strips that follow the curved ground
    const strip = (e0, e1, step, z0, z1, hAt, uScale, mat) => {
      const pos = [], uv = [], nor = [], idx = [], n = Math.ceil((e1 - e0) / step), p = tmpV(), q = tmpV();
      for (let i = 0; i <= n; i++) {
        const e = e0 + ((e1 - e0) * i) / n, h = hAt(e);
        for (const [z, v] of [[z0, 0], [z1, 1]]) {
          surf(e, h, z, p); pos.push(p.x, p.y, p.z); uv.push((e - e0) / uScale, v);
          surf(e, h + 1, z, q); q.sub(p); nor.push(q.x, q.y, q.z);
        }
        if (i < n) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } // wound to face up
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx);
      const m = new THREE.Mesh(geo, mat);
      m.receiveShadow = true;
      g.add(m);
      return m;
    };
    const asphalt = (cx, w, h) => {
      cx.fillStyle = '#3a3d42'; cx.fillRect(0, 0, w, h);
      for (let i = 0; i < 4000; i++) { cx.fillStyle = `rgba(${hashI(i, 4, 1) > 0.5 ? '255,255,255' : '0,0,0'},0.06)`; cx.fillRect(hashI(i, 5, 1) * w, hashI(i, 6, 1) * h, 2, 2); }
    };
    const rwTex = canvasTex(512, 256, (cx) => { // 60 m along x 45 m across
      asphalt(cx, 512, 256);
      cx.fillStyle = '#e9ebe6'; cx.fillRect(0, 8, 512, 5); cx.fillRect(0, 243, 512, 5); cx.fillRect(0, 125, 256, 6);
    }, true, true);
    const rh = (e) => EARTH.padHeight + 0.04 + (terrainHeight(EARTH, siteAngle(EARTH, e)) - EARTH.padHeight);
    const rw = EARTH.runway;
    // (pulled forward in depth as the airfields' paving is, depthBias: a strip a pixel or two high far off is drawn edge
    // pixels, whose depth the log depth buffer takes at their centre, off the strip, so the ground under it won there)
    strip(rw.from + 60, rw.to - 60, 20, -22.5, 22.5, rh, 60, depthBias(stdMat({ map: rwTex, roughness: 0.9 })));
    // (turn: the number's turn; the airfields pass -PI/2, which reads the right way up on the approach)
    const endTex = (num, flip, turn = Math.PI / 2) => canvasTex(512, 384, (cx) => { // 60 m long end section with piano keys and the number
      asphalt(cx, 512, 384);
      cx.save();
      if (flip) { cx.translate(512, 384); cx.rotate(Math.PI); }
      cx.fillStyle = '#e9ebe6'; cx.fillRect(0, 12, 512, 7); cx.fillRect(0, 365, 512, 7);
      for (let k = 0; k < 8; k++) { cx.fillRect(14, 40 + k * 18, 200, 10); cx.fillRect(14, 216 + k * 18, 200, 10); }
      cx.save(); cx.translate(330, 192); cx.rotate(turn); cx.font = 'bold 120px sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText(num, 0, 0); cx.restore();
      cx.fillRect(440, 186, 72, 12);
      cx.restore();
    });
    strip(rw.from, rw.from + 60, 10, -22.5, 22.5, rh, 60, depthBias(stdMat({ map: endTex('12', false), roughness: 0.9 })));
    strip(rw.to - 60, rw.to, 10, -22.5, 22.5, rh, 60, depthBias(stdMat({ map: endTex('30', true), roughness: 0.9 })));
    const rdTex = canvasTex(256, 128, (cx) => { // 24 m along, 12 m across
      asphalt(cx, 256, 128);
      cx.fillStyle = '#e9ebe6'; cx.fillRect(0, 6, 256, 4); cx.fillRect(0, 118, 256, 4);
      cx.fillStyle = '#ffc93c'; cx.fillRect(0, 62, 128, 4);
    }, true, true);
    const roadMat = depthBias(stdMat({ map: rdTex, roughness: 0.9 })), gh = (e) => terrainHeight(EARTH, siteAngle(EARTH, e)) + 0.05;
    strip(rw.to, EARTH.roadEnd, 20, -6, 6, gh, 24, roadMat); // (down the headland to the slipway, into the sea)
    strip(12, EARTH.sites.helipad.east - 11, 8, -4, 4, gh, 24, roadMat);
    strip(EARTH.sites.helipad.east + 11, rw.from, 10, -4, 4, gh, 24, roadMat);
    // ---- airport: an arched hangar and a control tower beside the runway
    const hf = facade(40, 15, 8, (R, glow) => {
      if (!glow) { R(0, 0, 40, 15, '#b9bec4'); R(4, 0, 32, 11, '#5f666f'); for (let x = 4; x < 36; x += 4) R(x, 0, 0.15, 11, '#4b525b'); R(0, 13, 40, 0.8, '#ff7a1a'); }
      winRows(R, glow, 1, 3, 3, 3, 9, 3, 1.2, 1.6); winRows(R, glow, 37, 39, 3, 3, 9, 3, 1.2, 1.6);
    });
    const corr = canvasTex(128, 128, (cx) => { cx.fillStyle = '#aab0b7'; cx.fillRect(0, 0, 128, 128); for (let x = 0; x < 128; x += 8) { cx.fillStyle = 'rgba(70,76,84,0.35)'; cx.fillRect(x, 0, 3, 128); } }, true, true);
    corr.repeat.set(6, 3);
    const arch = new THREE.CylinderGeometry(20, 20, 32, 40, 1, true, -Math.PI / 2, Math.PI);
    arch.rotateX(Math.PI / 2); arch.scale(1, 0.75, 1);
    const hangar = new THREE.Group();
    hangar.add(new THREE.Mesh(arch, stdMat({ map: corr, side: THREE.DoubleSide, metalness: 0.4, roughness: 0.5 })));
    const endWall = new THREE.Mesh(new THREE.CircleGeometry(20, 40, 0, Math.PI), lit(hf));
    endWall.scale.y = 0.75; endWall.position.z = 16;
    endWall.material.map.repeat.set(1, 1);
    const back = endWall.clone(); back.position.z = -16; back.rotation.y = Math.PI;
    hangar.add(endWall, back);
    hangar.traverse((o) => { o.castShadow = o.receiveShadow = true; });
    place(hangar, 900, EARTH.padHeight, -95);
    const twb = new Batch(), cT = col('#d4d7dc');
    twb.geo(new THREE.CylinderGeometry(2.2, 2.8, 22, 16), 0, 11, 0, cT);
    twb.geo(new THREE.CylinderGeometry(4.6, 3.6, 1.2, 12), 0, 22.6, 0, col('#9aa0a8'));
    twb.geo(new THREE.CylinderGeometry(4.4, 4.4, 4, 12), 0, 25.2, 0, col('#30495f'));
    twb.geo(new THREE.CylinderGeometry(5, 4.6, 0.8, 12), 0, 27.6, 0, col('#9aa0a8'));
    twb.geo(new THREE.CylinderGeometry(0.08, 0.08, 5, 6), 0, 30.4, 0, col('#9aa0a8'));
    const tower = new THREE.Mesh(twb.build(), stdMat({ vertexColors: true, roughness: 0.35, metalness: 0.3 }));
    place(tower, 1250, EARTH.padHeight, -72);
    // ---- lights: runway edges (white), thresholds (green), ends (red), helipad (yellow); blinking beacons
    const lp = [], lc = [], ls = [], add = (e, h, z, c, s) => { const p = surf(e, h, z, tmpV()); lp.push(p.x, p.y, p.z); lc.push(...c); ls.push(s); };
    for (let e = rw.from; e <= rw.to + 0.1; e += 60) for (const z of [-24, 24]) add(e, rh(e) + 0.4, z, [1, 0.9, 0.7], 0.9);
    for (let z = -20; z <= 20; z += 5) { add(rw.from - 3, rh(rw.from) + 0.4, z, [0.3, 1, 0.45], 1); add(rw.to + 3, rh(rw.to) + 0.4, z, [1, 0.25, 0.2], 1); }
    for (let a = 0; a < 12; a++) add(EARTH.sites.helipad.east + Math.cos(a * TAU / 12) * 10.6, EARTH.padHeight + 0.3, Math.sin(a * TAU / 12) * 10.6, [1, 0.8, 0.3], 0.7);
    for (let e = rw.to + 40; e < EARTH.roadEnd - 60; e += 80) for (const z of [-6.6, 6.6]) add(e, terrainHeight(EARTH, siteAngle(EARTH, e)) + 1.2, z, [1, 0.85, 0.6], 0.6);
    const glowPts = (p, c, s, U) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      geo.setAttribute('aCol', new THREE.Float32BufferAttribute(c, 3));
      geo.setAttribute('aSize', new THREE.Float32BufferAttribute(s, 1));
      const pts = new THREE.Points(geo, smat({ uniforms: U, vertexShader: GLOW_VS, fragmentShader: GLOW_FS, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      pts.frustumCulled = false;
      g.add(pts);
    };
    glowPts(lp, lc, ls, S.glowU);
    const bp = [], bc = [], bs = [];
    for (const [e, h, z] of [[9.7, EARTH.padHeight + 34.3, 0], [-91, EARTH.padHeight + 62.6, -51], [1250, EARTH.padHeight + 33, -72], [41.2, EARTH.padHeight + 25.3, -30]]) {
      const p = surf(e, h, z, tmpV()); bp.push(p.x, p.y, p.z); bc.push(1, 0.25, 0.2); bs.push(2.2);
    }
    glowPts(bp, bc, bs, S.blinkU);
    // the landmarks need the Earth map's ground: built once it has loaded (with what the airfields reuse)
    S.scKit = [g, place, stdMat, lit, glowPts, { rwTex, endTex, asphalt, concrete, facade, winRows, hangar, tower }];
    S.rotors = []; S.radars = [];
  }

  // Around the space centre: a lighthouse on the west coast, wind turbines on the hills, a tank farm by the
  // pad, a pier in the seaplane bay and a port town on the Shetland shore.
  function initLandmarks([g, place, stdMat, lit, glowPts, X]) {
    const ground = (e, z) => Terrain.heightAt(EARTH, siteAngle(EARTH, e), z);
    // the multiplayer airfields and carriers (a bad entry in EARTH.airfields / carriers mustn't cost the rest)
    try { initAirfields(g, stdMat, lit, glowPts, X); } catch (err) { console.error('airfields', err); }
    try { initCarriers(g, stdMat, lit, glowPts); } catch (err) { console.error('carriers', err); }
    const vcol = stdMat({ vertexColors: true });
    // ---- lighthouse: banded tower, gallery, lantern, and a beam that sweeps round at night
    let le = -300, lz = 220;
    for (let e = -1500; e < 600; e += 20) if (ground(e, lz) > 6) { le = e + 40; break; }
    const lb = new Batch(), white = col('#f2f2ee'), red = col('#c8372d'), dark = col('#2a2e33');
    for (let i = 0; i < 4; i++) { const r0 = 3.1 - i * 0.22, r1 = r0 - 0.22; lb.geo(new THREE.CylinderGeometry(r1, r0, 5.5, 20), 0, 2.75 + i * 5.5, 0, i % 2 ? red : white); }
    lb.geo(new THREE.CylinderGeometry(2.9, 2.9, 0.35, 20), 0, 22.2, 0, dark).geo(new THREE.CylinderGeometry(1.7, 1.7, 0.4, 16), 0, 25.6, 0, dark);
    lb.geo(new THREE.ConeGeometry(1.9, 1.8, 16), 0, 26.7, 0, red).box(0, 0.4, 0, 9, 0.8, 9, col('#c9c4b8'));
    const lh = new THREE.Group();
    lh.add(new THREE.Mesh(lb.build(), vcol));
    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 3, 16), lit({ color: 0xbfe6ff, emissive: 0xfff0b0, roughness: 0.2 }));
    lantern.position.y = 23.9; lh.add(lantern);
    const beamGeo = new THREE.ConeGeometry(9, 260, 20, 1, true);
    beamGeo.translate(0, -130, 0); beamGeo.rotateZ(Math.PI / 2); // apex at the lamp, pointing +x
    S.beamMat = new THREE.MeshBasicMaterial({ color: 0xfff1c4, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    S.beam = new THREE.Group();
    S.beam.position.y = 23.9;
    for (const s of [0, Math.PI]) { const m = new THREE.Mesh(beamGeo, S.beamMat); m.rotation.y = s; m.raycast = () => {}; S.beam.add(m); }
    lh.add(S.beam);
    place(lh, le, ground(le, lz), lz);
    const shade = (o) => o.traverse((m) => { if (m.isMesh) m.castShadow = m.receiveShadow = m.material !== S.beamMat; });
    shade(lh);
    // ---- wind turbines on the hills north of the runway (as on the real islands), rotors facing the sea breeze
    const tw = new Batch().geo(new THREE.CylinderGeometry(0.85, 1.6, 40, 12), 0, 20, 0, white).box(0.3, 40.6, 0, 4.4, 2.3, 2.3, white);
    const towerGeo = tw.build();
    const blade = new Batch();
    blade.geo(new THREE.SphereGeometry(0.9, 12, 8), 0, 0, 0, white);
    for (let k = 0; k < 3; k++) blade.geo(new THREE.BoxGeometry(0.25, 19, 1.3), 0, 9.8 * Math.cos(k * TAU / 3), 9.8 * Math.sin(k * TAU / 3), white, k * TAU / 3, 0, 0);
    const bladeGeo = blade.build();
    [[450, -900], [800, -1050], [1150, -850]].forEach(([e0, z0], i) => {
      let e = e0, z = z0, h = ground(e, z); // the highest ground nearby
      for (let k = 0; k < 24; k++) { const de = e0 + 60 * Math.cos(k * 2.4) * (1 + (k >> 3)), dz = z0 + 60 * Math.sin(k * 2.4) * (1 + (k >> 3)), g = ground(de, dz); if (g > h) { h = g; e = de; z = dz; } }
      if (h < 4) return;
      const t = new THREE.Group(), rotor = new THREE.Group();
      t.add(new THREE.Mesh(towerGeo, vcol));
      rotor.position.set(-2.4, 40.6, 0); rotor.add(new THREE.Mesh(bladeGeo, vcol)); rotor.userData.phase = i * 1.7;
      t.add(rotor); S.rotors.push(rotor);
      place(t, e, h - 0.5, z);
      shade(t);
    });
    // ---- tank farm beside the pad: three spheres on legs, a long tank and pipes
    const tk = new Batch(), steel = col('#d9dcdf'), pipe = col('#8d949c');
    for (const [x, z] of [[-74, 52], [-56, 52], [-38, 52]]) {
      tk.geo(new THREE.SphereGeometry(5.2, 22, 14), x, 8.2, z, steel);
      for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) tk.box(x + dx, 2.4, z + dz, 0.45, 4.8, 0.45, pipe);
    }
    tk.geo(new THREE.CylinderGeometry(2.6, 2.6, 26, 18), -56, 4.2, 70, steel, 0, 0, Math.PI / 2).box(-56, 1.2, 70, 22, 2.4, 1.6, pipe);
    tk.box(-56, 1.1, 60, 44, 0.6, 0.6, pipe).box(-18, 1.1, 30, 0.6, 0.6, 60, pipe);
    place(new THREE.Mesh(tk.build(), stdMat({ vertexColors: true, metalness: 0.35, roughness: 0.45 })), 0, EARTH.padHeight, 0);
    // ---- pier into the seaplane bay, with a boat tied up
    let se = -400;
    for (let e = 400; e > -2200; e -= 10) if (ground(e, -60) < 0.5) { se = e; break; }
    const pr = new Batch(), wood = col('#8a6a4a'), post = col('#5b4532');
    const pierLen = 150, deckH = 1.8;
    for (let x = 30; x > -pierLen; x -= 8) { pr.box(x - 4, deckH, 0, 8.2, 0.35, 4, wood); pr.box(x, deckH / 2 - 2, 1.8, 0.4, deckH + 4, 0.4, post).box(x, deckH / 2 - 2, -1.8, 0.4, deckH + 4, 0.4, post); }
    pr.box(-pierLen - 4, deckH, 5, 8, 0.35, 14, wood);
    const pierM = new THREE.Mesh(pr.build(), stdMat({ vertexColors: true }));
    place(pierM, se, 0, -60);
    const boat = new THREE.Mesh(boatGeo(), stdMat({ vertexColors: true }));
    boat.rotation.order = 'ZYX';
    place(boat, se - pierLen + 6, 0, -51);
    boat.rotation.y = 0.08;
    // ---- port town on the Shetland shore (where the old causeway came ashore); windows light up at night
    const town = new Batch(), lights = [], lc = [], ls = [];
    const walls = ['#efe6d2', '#f4f1ea', '#e3c79a', '#e8b8a6', '#cfdde6', '#d9d2c0'].map(col), roofs = ['#b5523b', '#8e4a33', '#5d6268', '#c2643f'].map(col);
    const m4 = new THREE.Matrix4(), mr = new THREE.Matrix4(), ms = new THREE.Matrix4(), pv = tmpV();
    let built = 0;
    for (let i = 0; i < 400 && built < 110; i++) {
      // packed along the old road's line, thinning out away from it
      const e = EARTH.shore + 100 + hashI(i, 1, 71) * 1300, side = hashI(i, 2, 71) < 0.5 ? -1 : 1, z = side * (24 + 520 * Math.pow(hashI(i, 12, 71), 1.6));
      const h = ground(e, z);
      if (h < 2.5 || h > 120 || keepClear(e, z)) continue; // (not on the Shetland airfield)
      const w = 6 + 5 * hashI(i, 3, 71), d = 5 + 3 * hashI(i, 4, 71), hh = hashI(i, 5, 71) < 0.2 ? 6.5 : 3.6, yaw = Math.round(hashI(i, 6, 71) * 4) * (Math.PI / 2) + (hashI(i, 7, 71) - 0.5) * 0.3;
      const put = (geo, y, sx, sy, sz, c) => {
        surf(e, h + y, z, pv);
        m4.makeRotationZ(-e / EARTH.radius).multiply(mr.makeRotationY(yaw)).multiply(ms.makeScale(sx, sy, sz)).setPosition(pv);
        town.add(geo, m4, c);
      };
      const box = new THREE.BoxGeometry(1, 1, 1); box.translate(0, 0.5, 0);
      const roof = new THREE.ConeGeometry(0.75, 1, 4); roof.rotateY(Math.PI / 4); roof.translate(0, 0.5, 0);
      put(box, -0.3, w, hh + 0.3, d, walls[Math.floor(hashI(i, 8, 71) * walls.length)]);
      put(roof, hh, w * 1.02, 2.2, d * 1.02, roofs[Math.floor(hashI(i, 9, 71) * roofs.length)]);
      // window light, just over the roof (inside, the walls would hide it)
      if (hashI(i, 10, 71) < 0.8) { surf(e, h + hh + 2.6, z, pv); lights.push(pv.x, pv.y, pv.z); lc.push(1, 0.72, 0.38); ls.push(4 + 3 * hashI(i, 11, 71)); }
      built++;
    }
    if (built) {
      const tm = new THREE.Mesh(town.build(), stdMat({ vertexColors: true }));
      tm.castShadow = tm.receiveShadow = true;
      g.add(tm);
      S.townU = { uScale: S.glowU.uScale, uMin: { value: 2 }, uAlpha: { value: 0 } };
      glowPts(lights, lc, ls, S.townU);
    }
  }
  // A small fishing boat, bow towards +x: hull, cabin, mast (vertex colours; also used at sea).
  let boatGeoCache = null;
  function boatGeo() {
    if (boatGeoCache) return boatGeoCache;
    const b = new Batch(), hull = col('#f4f4f0'), stripe = col('#2f6fb3'), cab = col('#e9e4d6'), dark = col('#3a3f45');
    const bow = new THREE.ConeGeometry(1.45, 2.6, 4, 1); bow.rotateY(Math.PI / 4); bow.rotateZ(-Math.PI / 2); bow.scale(1, 0.62, 1);
    b.box(0, 0.4, 0, 7, 1.6, 2.9, hull).geo(bow, 4.8, 0.55, 0, hull).box(0, -0.25, 0, 7.02, 0.3, 2.92, stripe);
    b.box(-1.2, 1.9, 0, 2.6, 1.6, 2.2, cab).box(-1.2, 2.35, 0, 2.62, 0.45, 2.22, dark).box(1.6, 3.2, 0, 0.14, 5, 0.14, dark);
    return (boatGeoCache = b.build());
  }

  // ------------------------------------------------------------------ airfields and aircraft carriers
  // EARTH.airfields and EARTH.carriers (multiplayer spawns) each have a frame of their own: u along its yaw (the way
  // a craft placed there points: (c, s) in e, z), v to its right, so e = E + u c - v s and z = Z + u s + v c.
  const siteE = (f, u, v) => f.e + u * f.c - v * f.s, siteZ = (f, u, v) => f.z + u * f.s + v * f.c;
  // The matrix that stands an object at (e, h, z) in the space centre's frame with its x along yaw, y up and z to
  // its right, anywhere on the curved ground (place() turns things for e alone, which is only right on the track).
  function siteMatrix(e, h, z, yaw, out) {
    const R = EARTH.radius, d = e / R, p = z / R, cd = Math.cos(d), sd = Math.sin(d), cp = Math.cos(p), sp = Math.sin(p);
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    // the ground's east (cd, -sd, 0), up (cp sd, cp cd, sp) and +z (-sp sd, -sp cd, cp) there, turned by yaw about up
    const xx = cy * cd + sy * sp * sd, xy = -cy * sd + sy * sp * cd, xz = -sy * cp;
    const zx = sy * cd - cy * sp * sd, zy = -sy * sd - cy * sp * cd, zz = cy * cp;
    const o = surf(e, h, z, tmpV());
    return out.set(xx, cp * sd, zx, o.x, xy, cp * cd, zy, o.y, xz, sp, zz, o.z, 0, 0, 0, 1);
  }
  function placeSite(g, obj, e, h, z, yaw) {
    siteMatrix(e, h, z, yaw, new THREE.Matrix4()).decompose(obj.position, obj.quaternion, obj.scale);
    g.add(obj);
    return obj;
  }
  // A surface over u0..u1 x v0..v1 of a site's frame (nu x nv cells) on the curved ground, at hAt(e, z). Its texture
  // repeats every uS metres along u and spans v0..v1 across (or repeats every vS metres); alongV: the texture's
  // length runs along v (repeating every vS metres) and spans u0..u1.
  function siteSurface(g, f, u0, u1, v0, v1, nu, nv, hAt, uS, vS, mat, alongV) {
    const pos = [], uv = [], idx = [], p = tmpV();
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
      const u = u0 + ((u1 - u0) * i) / nu, v = v0 + ((v1 - v0) * j) / nv, e = siteE(f, u, v), z = siteZ(f, u, v);
      surf(e, hAt(e, z), z, p); pos.push(p.x, p.y, p.z);
      if (alongV) uv.push((v - v0) / vS, i / nu); else uv.push((u - u0) / uS, vS ? (v - v0) / vS : j / nv);
    }
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const k = i * (nv + 1) + j; idx.push(k, k + 1, k + nv + 1, k + 1, k + nv + 2, k + nv + 1); } // wound to face up
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat);
    m.receiveShadow = true;
    g.add(m);
    return m;
  }
  // Pulls a surface towards the camera in depth only, by a fraction k of its distance (the logarithmic depth buffer
  // ignores polygon offset), so paving stays on top of the coarser terrain mesh under it when seen from afar.
  function depthBias(m, k = 3e-4) {
    const s = (1 - k).toFixed(7);
    const sky = !!m.obSky;
    m.onBeforeCompile = (sh) => {
      if (sky) S.skyHook(sh);
      sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>\ngl_Position = projectionMatrix * vec4(mvPosition.xyz * ${s}, 1.0);`);
    };
    m.customProgramCacheKey = () => 'bias' + s + (sky ? 'sky' : '');
    return m;
  }
  // Scenery keeps off the airfields (their strip and the levelled ground round it, apron and buildings included),
  // the Ground Battle arenas cleared for the fight (EARTH.arenas, clear: on the real map, a tree or a house there would
  // hide a tank from the eye but not from a shell) and, at sea (sea: true), the water round the carriers.
  const KQ = { w: 0, h: 0, f: null };
  function keepClear(e, z, sea) {
    if (Terrain.fieldAt && Terrain.fieldAt(e, z, KQ).w > 0.02) return true;
    if (EARTH.arenas && EARTH.mapped) for (const k in EARTH.arenas) { // (and as far out as the arena's own ground is drawn)
      const a = EARTH.arenas[k], B = a.box, m = ARENA.hole;
      if (a.clear && B && e > B.e0 - m && e < B.e1 + m && z > B.z0 - m && z < B.z1 + m) return true;
    }
    if (sea && EARTH.carriers) for (const k in EARTH.carriers) { const d = EARTH.carriers[k]; if (Math.hypot(e - d.e, z - d.z) < 600) return true; }
    // (without the map, the Runway arena: its own props stand there, solid, and nothing that only looks it: props.js)
    const RW = !EARTH.mapped && EARTH.arenas && EARTH.arenas.runway, RB = RW && RW.box;
    if (RB && e > RB.e0 - 60 && e < RB.e1 + 60 && z > RB.z0 - 60 && z < RB.z1 + 60) return true;
    return false;
  }
  // The top of a carrier at (a, z): its flight deck, sponsons and overhangs, or its island; -Infinity
  // off the ships (the follow camera stays out of them).
  function shipTop(a, z) {
    const C = EARTH.carriers;
    if (!C) return -Infinity;
    const e = -wrapAngle(a - EARTH.padAngle) * EARTH.radius;
    let top = -Infinity;
    for (const k in C) {
      const d = C[k], de = e - d.e, dz = z - d.z;
      if (Math.abs(de) > d.hl + 40 || Math.abs(dz) > d.hl + 40) continue;
      const u = de * d.c + dz * d.s, v = -de * d.s + dz * d.c, kx = d.hl / 130, kz = d.hw / 18;
      if (Math.abs(u) > d.hl + 4 || v < -28 * kz || v > 30 * kz) continue;
      const island = u > -56 * kx && u < -24 * kx && v > 20 * kz;
      top = Math.max(top, d.deck + (island ? 22 : 0)); // (the island's superstructure; the thin mast is let through)
    }
    return top;
  }

  // An airfield's layout off the runway, worked out once from the ground (so the terrain patch can keep under the
  // paving too): the apron goes on the flatter, drier side, sg (+1 or -1 along v), u uA0..uA1 and v' (metres out on
  // that side) vA0..vA1, with taxiways at u = taxis; pads: those as u0, u1, v0, v1 in the airfield's frame.
  const LAY = new WeakMap();
  function fieldLayout(f) {
    let L = LAY.get(f);
    if (L || Terrain.earthMap.state === 'loading') return L || null;
    const at = (u, v) => Terrain.heightAt(EARTH, siteAngle(EARTH, siteE(f, u, v)), siteZ(f, u, v));
    let sg = 1, best = Infinity;
    for (const s of [1, -1]) {
      let cost = 0;
      for (let u = -220; u <= 120; u += 40) for (let v = 60; v <= 200; v += 35) { const h = at(u, s * v); cost += Math.abs(h - f.h) + (h < 2 ? 60 : 0); }
      if (cost < best) { best = cost; sg = s; }
    }
    const uA0 = -215, uA1 = 95, vA0 = 70, vA1 = 150, taxis = [uA0 + 24, uA1 - 24], out = (a, b) => (sg > 0 ? [a, b] : [-b, -a]);
    const pads = [[uA0, uA1, ...out(vA0, vA1)], ...taxis.map((uc) => [uc - 10, uc + 10, ...out(22.5, vA0)])];
    LAY.set(f, (L = { sg, uA0, uA1, vA0, vA1, taxis, out, pads }));
    return L;
  }

  // Airfields: a 45 m runway numbered for its real heading down the levelled strip, edge and approach lights, and
  // on its flatter side an apron with taxiways, two hangars, an operations building, a tower, fuel tanks and a
  // couple of parked jets; a windsock across the runway. X: textures and buildings shared with the space centre.
  function initAirfields(g, stdMat, lit, glowPts, X) {
    const F = EARTH.airfields;
    if (!F || !X) return;
    const R = EARTH.radius, ground = (e, z) => Terrain.heightAt(EARTH, siteAngle(EARTH, e), z);
    const rwMat = depthBias(stdMat({ map: X.rwTex, roughness: 0.9 }));
    const apronMat = depthBias(stdMat({ map: X.concrete, color: '#d6d6d2', roughness: 0.92 }));
    const twTex = canvasTex(256, 256, (cx) => { // 24 m along a taxiway, 20 m across: yellow centre line, white edges
      X.asphalt(cx, 256, 256);
      cx.fillStyle = '#ffc93c'; cx.fillRect(0, 124, 256, 8);
      cx.fillStyle = '#d9dbd6'; cx.fillRect(0, 8, 256, 4); cx.fillRect(0, 244, 256, 4);
    }, true, true);
    const twMat = depthBias(stdMat({ map: twTex, roughness: 0.9 }));
    const vcol = stdMat({ vertexColors: true, roughness: 0.7, metalness: 0.15 });
    // operations building: two floors of windows, a blue band and a door facing the runway
    const of = X.facade(24, 8, 10, (Rr, glow) => {
      if (!glow) { Rr(0, 0, 24, 8, '#d8d5ce'); Rr(0, 6.9, 24, 1.1, '#2f5f9a'); Rr(10.5, 0, 3, 2.6, '#4b525b'); }
      X.winRows(Rr, glow, 1.5, 9, 2.5, 1.1, 6, 3, 1.6, 1.5); X.winRows(Rr, glow, 15, 23, 2.5, 1.1, 6, 3, 1.6, 1.5);
    });
    const os = X.facade(12, 8, 10, (Rr, glow) => { if (!glow) { Rr(0, 0, 12, 8, '#d0cdc6'); Rr(0, 6.9, 12, 1.1, '#2f5f9a'); } X.winRows(Rr, glow, 1.5, 11, 3, 1.1, 6, 3, 1.4, 1.5); });
    const opsGeo = new THREE.BoxGeometry(24, 8, 12); opsGeo.translate(0, 4, 0);
    const opsMats = [lit(os), lit(os), stdMat({ color: '#8d939b' }), stdMat({ color: '#8d939b' }), lit(of), lit(of)];
    const white = col('#e8ebef'), grey = col('#8a929c'), dark = col('#3b4048'), slab = col('#9a9c9c'), orange = col('#ff7a1a');
    const L = [[], [], []], B = [[], [], []];
    const put = (A, e, h, z, c, s) => { const p = surf(e, h, z, tmpV()); A[0].push(p.x, p.y, p.z); A[1].push(c[0], c[1], c[2]); A[2].push(s); };
    for (const key in F) {
      const f = F[key], hl = f.hl, E = (u, v) => siteE(f, u, v), Z = (u, v) => siteZ(f, u, v), at = (u, v) => ground(E(u, v), Z(u, v));
      const { sg, uA0, uA1, vA0, vA1, taxis, out } = fieldLayout(f);
      const flat = () => f.h + 0.05, drape = (e, z) => ground(e, z) + 0.12;
      // the runway, numbered at each end for the way it heads there (the real bearing, as at the space centre)
      const brg = Terrain.bearingAt ? Terrain.bearingAt(siteAngle(EARTH, f.e), f.z / R, f.c, -f.s) : 90 - (f.yaw * 180) / Math.PI;
      const n1 = Math.round(brg / 10) % 36 || 36, n2 = ((n1 + 17) % 36) + 1, num = (n) => String(n).padStart(2, '0');
      siteSurface(g, f, -hl + 60, hl - 60, -22.5, 22.5, Math.ceil((2 * hl - 120) / 20), 1, flat, 60, 0, rwMat);
      siteSurface(g, f, -hl, -hl + 60, -22.5, 22.5, 6, 1, flat, 60, 0, depthBias(stdMat({ map: X.endTex(num(n1), false, -Math.PI / 2), roughness: 0.9 })));
      siteSurface(g, f, hl - 60, hl, -22.5, 22.5, 6, 1, flat, 60, 0, depthBias(stdMat({ map: X.endTex(num(n2), true, -Math.PI / 2), roughness: 0.9 })));
      // apron and two taxiways out to it (v' metres out from the centre line on the apron's side)
      const [av0, av1] = out(vA0, vA1), [tv0, tv1] = out(22.5, vA0);
      siteSurface(g, f, uA0, uA1, av0, av1, 31, 8, drape, 10, 10, apronMat);
      for (const uc of taxis) siteSurface(g, f, uc - 10, uc + 10, tv0, tv1, 2, 6, drape, 20, 24, twMat, true);
      // buildings face the runway from behind the apron, each on a plinth over the ground's ups and downs
      const byaw = f.yaw + (sg > 0 ? Math.PI : 0), b = new THREE.Matrix4(), M = siteMatrix(f.e, f.h, f.z, f.yaw, new THREE.Matrix4()), Mi = M.clone().invert();
      const bat = new Batch(), loc = (u, h, v) => surf(E(u, v), h, Z(u, v), tmpV()).applyMatrix4(Mi);
      const footing = (u, v, hu, hv) => {
        let hi = -Infinity, lo = Infinity;
        for (const p of [-1, 0, 1]) for (const q of [-1, 0, 1]) { const h = at(u + p * hu, v + q * hv); hi = Math.max(hi, h); lo = Math.min(lo, h); }
        return [hi, lo];
      };
      const plinth = (u, v, w, d, hi, lo) => { const l = loc(u, (hi + lo) / 2 - 0.25, v); bat.box(l.x, l.y, l.z, w, hi - lo + 0.6, d, slab); };
      for (const u of [-172, -120]) {
        const v = sg * 167, [hi, lo] = footing(u, v, 21, 17);
        const hg = placeSite(g, X.hangar.clone(), E(u, v), hi, Z(u, v), byaw);
        hg.traverse((o) => { o.castShadow = o.receiveShadow = true; });
        plinth(u, v, 44, 35, hi, lo);
      }
      {
        const u = -55, v = sg * 163, [hi, lo] = footing(u, v, 13, 7);
        const m = placeSite(g, new THREE.Mesh(opsGeo, opsMats), E(u, v), hi, Z(u, v), byaw);
        m.castShadow = m.receiveShadow = true;
        plinth(u, v, 26, 14, hi, lo);
      }
      {
        const u = 10, v = sg * 168, [hi, lo] = footing(u, v, 6, 6);
        placeSite(g, X.tower.clone(), E(u, v), hi, Z(u, v), byaw).castShadow = true;
        plinth(u, v, 13, 13, hi, lo);
        put(B, E(u, v), hi + 33, Z(u, v), [1, 0.25, 0.2], 2.2);
      }
      for (const u of [52, 68]) { // fuel tanks
        const v = sg * 174, [hi, lo] = footing(u, v, 5, 5), l = loc(u, hi, v);
        plinth(u, v, 11, 11, hi, lo);
        bat.geo(new THREE.CylinderGeometry(4.2, 4.2, 6, 24), l.x, l.y + 3, l.z, white).geo(new THREE.CylinderGeometry(4.25, 4.25, 0.6, 24), l.x, l.y + 4.6, l.z, orange);
      }
      // floodlight masts at the apron's corners and a couple of jets parked nose to the runway
      for (const u of [uA0 + 4, uA1 - 4]) for (const v of [vA0 + 3, vA1 - 3]) {
        const h = at(u, sg * v), l = loc(u, h, sg * v);
        bat.geo(new THREE.CylinderGeometry(0.16, 0.24, 16, 8), l.x, l.y + 8, l.z, grey).box(l.x, l.y + 16.2, l.z, 1.6, 0.5, 1.6, dark);
        put(L, E(u, sg * v), h + 16.6, Z(u, sg * v), [1, 0.85, 0.6], 2.8);
      }
      for (const u of [-12, 24]) {
        const v = sg * 104, l = loc(u, at(u, v) + 0.1, v);
        addJet(bat, b.compose(l, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (sg * Math.PI) / 2), new THREE.Vector3(1, 1, 1)), false, col('#7f8a80'));
      }
      { // windsock across the runway (lit at night)
        const u = -hl + 170, v = -sg * 62, h = at(u, v), l = loc(u, h, v);
        bat.geo(new THREE.CylinderGeometry(0.07, 0.11, 6.2, 8), l.x, l.y + 3.1, l.z, grey);
        for (let s = 0; s < 4; s++) bat.geo(new THREE.CylinderGeometry(0.44 - s * 0.07, 0.37 - s * 0.07, 0.96, 12, 1, true), l.x + 0.5 + s * 0.97, l.y + 5.8, l.z, s % 2 ? white : orange, 0, 0, Math.PI / 2);
        put(L, E(u, v), h + 6.6, Z(u, v), [1, 0.9, 0.7], 0.8);
      }
      const bm = new THREE.Mesh(bat.build(), vcol);
      bm.castShadow = bm.receiveShadow = true;
      M.decompose(bm.position, bm.quaternion, bm.scale);
      g.add(bm);
      // lights: white edges every 60 m, green at the threshold, red at the far end, approach lights over land, blue
      // along the taxiways
      for (let u = -hl; u <= hl + 0.1; u += 60) for (const v of [-24, 24]) put(L, E(u, v), f.h + 0.4, Z(u, v), [1, 0.9, 0.7], 0.9);
      for (let v = -20; v <= 20; v += 5) { put(L, E(-hl - 3, v), f.h + 0.4, Z(-hl - 3, v), [0.3, 1, 0.45], 1); put(L, E(hl + 3, v), f.h + 0.4, Z(hl + 3, v), [1, 0.25, 0.2], 1); }
      for (const s of [-1, 1]) for (let i = 1; i <= 8; i++) {
        const u = s * (hl + 30 * i), h = at(u, 0);
        if (h > 1) for (const v of i % 2 ? [0] : [-4, 0, 4]) put(L, E(u, v), h + 1.2, Z(u, v), [1, 0.95, 0.85], 1.1);
      }
      for (const uc of taxis) for (let v = 30; v < vA0; v += 9) for (const du of [-10.5, 10.5]) put(L, E(uc + du, sg * v), at(uc + du, sg * v) + 0.4, Z(uc + du, sg * v), [0.3, 0.5, 1], 0.6);
    }
    glowPts(L[0], L[1], L[2], S.glowU);
    glowPts(B[0], B[1], B[2], S.blinkU);
  }

  // A parked fighter (nose +x, wheels at y = 0, ~17 m long), added part by part to a Batch under the matrix m;
  // folded: the outer wing panels stand up, as on a carrier.
  function addJet(b, m, folded, body = col('#8e979f')) {
    const dark = col('#262c33'), glass = col('#1d2833'), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    const part = (geo, x, y, z, c, rx = 0, ry = 0, rz = 0) => { M.compose(p.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), one); b.add(geo, M.premultiply(m), c); };
    const box = (w, h, d, x, y, z, c, rx, ry, rz) => part(new THREE.BoxGeometry(w, h, d), x, y, z, c, rx, ry, rz);
    box(11, 1.5, 1.7, 0, 2.1, 0, body);
    part(new THREE.ConeGeometry(0.82, 4.2, 10), 7.6, 2.1, 0, body, 0, 0, -Math.PI / 2);
    box(2.8, 0.7, 0.9, 3.9, 3.05, 0, glass);
    box(5.5, 0.9, 3.2, 1.2, 1.95, 0, body);
    for (const s of [-1, 1]) {
      if (folded) { box(4.4, 0.22, 2.6, -1.6, 2.05, s * 2.1, body, 0, -s * 0.3); box(3.4, 2.8, 0.2, -2, 3.4, s * 3.45, body); }
      else box(4.4, 0.22, 5.6, -1.7, 2.05, s * 3.4, body, 0, -s * 0.32);
      box(2.8, 3, 0.18, -4.6, 3.55, s * 1.15, body, s * 0.4);
      box(2.6, 0.16, 2.8, -5.7, 2.05, s * 2.2, body);
      part(new THREE.CylinderGeometry(0.45, 0.45, 0.9, 10), -5.9, 2.05, s * 0.48, dark, 0, 0, Math.PI / 2);
      box(0.2, 1.4, 0.2, -1.2, 0.7, s * 1.3, dark); box(0.7, 0.7, 0.35, -1.2, 0.35, s * 1.3, dark);
    }
    box(0.2, 1.4, 0.2, 4.8, 0.7, 0, dark); box(0.5, 0.5, 0.25, 4.8, 0.25, 0, dark);
  }

  // Aircraft carriers: a lofted hull (navy grey, black boot topping at the waterline, red below), the flight deck
  // with its markings, the island on a sponson to starboard (outside the physics deck, with lit windows and a
  // turning radar), parked jets beside it, deck lights and an optical landing aid. One set of geometry per size.
  function initCarriers(g, stdMat, lit, glowPts) {
    const C = EARTH.carriers;
    if (!C) return;
    const hullMat = stdMat({ vertexColors: true, roughness: 0.72, metalness: 0.2 });
    const winMat = lit({ color: '#1b2631', emissive: 0xffcf86, roughness: 0.25, metalness: 0.3 });
    const L = [[], [], []], B = [[], [], []], cache = new Map(), P3 = tmpV();
    let i = 0;
    for (const key in C) {
      const d = C[key], sk = `${d.hl},${d.hw},${d.deck},${d.cat}`;
      let G = cache.get(sk);
      if (!G) cache.set(sk, (G = carrierGeo(d, stdMat)));
      const ship = new THREE.Group();
      const hull = new THREE.Mesh(G.hull, hullMat), deck = new THREE.Mesh(G.deck, G.deckMat), win = new THREE.Mesh(G.win, winMat), radar = new THREE.Mesh(G.radar, hullMat);
      hull.castShadow = hull.receiveShadow = true; deck.receiveShadow = true; radar.castShadow = true;
      radar.position.copy(G.radarAt); radar.userData.phase = i * 2.1; S.radars.push(radar);
      const n = 70 + i, tag = new THREE.Mesh(G.tags, depthBias(stdMat({ map: numberTex(n), alphaTest: 0.5, roughness: 0.8 }), 2e-4));
      ship.add(hull, deck, win, radar, tag);
      placeSite(g, ship, d.e, d.deck, d.z, d.yaw);
      ship.updateMatrix();
      for (const [A, list] of [[L, G.lights], [B, G.beacons]]) for (const [x, y, z, c, s] of list) {
        P3.set(x, y, z).applyMatrix4(ship.matrix);
        A[0].push(P3.x, P3.y, P3.z); A[1].push(c[0], c[1], c[2]); A[2].push(s);
      }
      i++;
    }
    glowPts(L[0], L[1], L[2], S.glowU);
    glowPts(B[0], B[1], B[2], S.blinkU);
  }
  // White numbers with a dark edge on a clear ground (deck and island)
  function numberTex(n) {
    return canvasTex(256, 128, (cx) => {
      cx.clearRect(0, 0, 256, 128);
      cx.font = 'bold 116px sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
      cx.lineWidth = 7; cx.strokeStyle = 'rgba(28,32,36,0.9)'; cx.strokeText(String(n), 128, 70);
      cx.fillStyle = '#f1f2ee'; cx.fillText(String(n), 128, 70);
    });
  }
  // The ship in its own frame: x forward (bow at +hl), y up from the flight deck (y = 0, the physics deck's height),
  // z to starboard. Laid out for a 260 x 36 m physics deck and scaled to the one given (heights are not scaled).
  function carrierGeo(d, stdMat) {
    const kx = d.hl / 130, kz = d.hw / 18, wl = -d.deck, T = 1.6; // waterline; flight deck slab thickness
    const X = (x) => x * kx, Zs = (z) => z * kz, ID = new THREE.Matrix4();
    const grey = col('#59616a'), boot = col('#17191c'), red = col('#6e2c27'), side = col('#4c535b'), haze = col('#6b747d'), dk = col('#25292e'), white = col('#e6e9ec');
    const hb = new Batch(), wb = new Batch();
    const geoOf = (pos, idx) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      if (idx) geo.setIndex(idx);
      geo.computeVertexNormals();
      return geo;
    };
    // ---- hull: sections at six levels from under the deck to the keel, lofted from the transom to the raked stem
    const lv = [-T, wl + 9, wl + 1.2, wl - 1.2, wl - 6, wl - 8];
    const W = [17, 16.6, 15.6, 15.2, 13.5, 11].map(Zs), WS = [16.4, 15.8, 14.2, 13.2, 10.5, 7].map(Zs); // half beam amidships, at the transom
    const XB = [131, 129, 125, 123.5, 119, 115].map(X), XS = [62, 52, 36, 32, 24, 14].map(X), PW = [2.4, 2.1, 1.7, 1.7, 1.5, 1.5];
    const YT = [0, 0, 0, wl - 1.0, wl - 1.4, wl - 1.7], xT = X(-132), xA = X(-78);
    const pt = (k, x) => {
      const px = Math.min(x, XB[k]);
      let w = W[k], y = lv[k];
      if (px > XS[k]) w *= Math.pow(Math.max(0, 1 - Math.pow((px - XS[k]) / (XB[k] - XS[k]), PW[k])), 0.6);
      if (px < xA) { const t = smoothstep(xA, xT, px); w = lerp(w, WS[k], t); if (k >= 3) y = lerp(y, YT[k], t); }
      return [px, y, w];
    };
    const xs = [];
    for (let x = xT; x < XB[0]; x += 4 * kx) xs.push(x);
    for (let x = XS[2]; x <= XB[0]; x += 1.5 * kx) xs.push(x);
    xs.push(XB[0]);
    xs.sort((a, b) => a - b);
    const cols = [grey, grey, boot, red, red];
    for (let k = 0; k < 5; k++) for (const s of [1, -1]) {
      const pos = [], idx = [];
      xs.forEach((x, n) => {
        const a = pt(k, x), b = pt(k + 1, x);
        pos.push(a[0], a[1], s * a[2], b[0], b[1], s * b[2]);
        if (n) { const q = (n - 1) * 2; idx.push(...(s > 0 ? [q, q + 1, q + 2, q + 1, q + 3, q + 2] : [q, q + 2, q + 1, q + 1, q + 2, q + 3])); }
      });
      hb.add(geoOf(pos, idx), ID, cols[k]);
    }
    { // flat bottom and the transom
      const pos = [], idx = [];
      xs.forEach((x, n) => {
        const a = pt(5, x);
        pos.push(a[0], a[1], a[2], a[0], a[1], -a[2]);
        if (n) { const q = (n - 1) * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } // facing down
      });
      hb.add(geoOf(pos, idx), ID, red);
      const ring = [];
      for (let k = 0; k <= 5; k++) { const a = pt(k, xT); ring.push([a[1], a[2]]); }
      for (let k = 5; k >= 0; k--) { const a = pt(k, xT); ring.push([a[1], -a[2]]); }
      const tp = [], cy = ring.reduce((s, r) => s + r[0], 0) / ring.length;
      for (let n = 0; n < ring.length; n++) { const r0 = ring[n], r1 = ring[(n + 1) % ring.length]; tp.push(xT, cy, 0, xT, r1[0], r1[1], xT, r0[0], r0[1]); }
      hb.add(geoOf(tp), ID, grey);
    }
    // ---- flight deck: a slab over the hull, its outline squared at bow and stern, the angled deck's overhang to
    // port and the island's sponson to starboard; the physics deck (|x| <= hl, |z| <= hw) lies inside it
    const plan = [[-131, -18], [-50, -18], [-20, -22], [52, -27.5], [74, -18], [131, -18], [133.5, -15], [133.5, 15], [131, 18], [20, 18], [16, 29.5],
      [-82, 29.5], [-86, 18], [-131, 18], [-133, 15], [-133, -15]].map(([x, z]) => [X(x), Zs(z)]);
    let area = 0;
    for (let n = 0; n < plan.length; n++) { const [x0, z0] = plan[n], [x1, z1] = plan[(n + 1) % plan.length]; area += x0 * z1 - x1 * z0; }
    const tris = THREE.ShapeUtils.triangulateShape(plan.map(([x, z]) => new THREE.Vector2(x, z)), []);
    const top = [], uv = [], bot = [], sides = [], DX0 = -134, DX1 = 134, DZ0 = -28.5, DZ1 = 30.5;
    for (const t of tris) {
      const [a, b, c] = t.map((n) => plan[n]);
      const up = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) > 0; // (b - a) x (c - a) points up
      for (const p of up ? [a, b, c] : [a, c, b]) { top.push(p[0], 0, p[1]); uv.push((p[0] / kx - DX0) / (DX1 - DX0), (DZ1 - p[1] / kz) / (DZ1 - DZ0)); }
      for (const p of up ? [a, c, b] : [a, b, c]) bot.push(p[0], -T, p[1]);
    }
    for (let n = 0; n < plan.length; n++) {
      let [x0, z0] = plan[n], [x1, z1] = plan[(n + 1) % plan.length];
      if (area < 0) [x0, z0, x1, z1] = [x1, z1, x0, z0]; // walk it anticlockwise (x right, z up): the outside is on the right
      sides.push(x0, 0, z0, x1, -T, z1, x0, -T, z0, x0, 0, z0, x1, 0, z1, x1, -T, z1);
    }
    hb.add(geoOf(bot), ID, side).add(geoOf(sides), ID, side);
    const deck = geoOf(top);
    deck.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    // ---- under the deck: catwalks along the straight edges, struts under the overhangs, hangar openings, gun mounts
    for (const [x0, x1, z] of [[20, 131, 18.7], [-131, -86, 18.7], [-131, -50, -18.7], [74, 131, -18.7]]) hb.box(X((x0 + x1) / 2), -2.3, Zs(z), X(x1 - x0), 0.25, 1.4, dk);
    const strut = (x, z0, z1) => hb.beam(new THREE.Vector3(X(x), wl + 10, Zs(z0)), new THREE.Vector3(X(x), -T - 0.1, Zs(z1)), 0.6, grey);
    const portEdge = (x) => (x < -20 ? -18 - ((x + 50) / 30) * 4 : x < 52 ? -22 - ((x + 20) / 72) * 5.5 : -27.5 + ((x - 52) / 22) * 9.5);
    for (let x = -40; x <= 62; x += 17) strut(x, -16.2, portEdge(x) + 1.2);
    for (let x = -78; x <= 12; x += 15) strut(x, 16.2, 28.5);
    for (const x of [-71, 4]) hb.box(X(x), -5.2, Zs(16.75), X(15), 5.8, 0.5, dk);
    for (const [x, z] of [[-124, 17.6], [-124, -17.6], [104, 17.3], [104, -17.3]]) {
      hb.box(X(x), -4.4, Zs(z), 3.6, 0.4, 3.6, side);
      hb.geo(new THREE.CylinderGeometry(0.85, 0.95, 1.6, 12), X(x), -3.4, Zs(z), white).geo(new THREE.SphereGeometry(0.85, 12, 8, 0, TAU, 0, Math.PI / 2), X(x), -2.6, Zs(z), white);
    }
    // ---- the island: three decks of superstructure, the bridge and flight control with window bands, a mast with
    // a yard and radomes; the air-search radar turns on a platform behind the mast
    const IX = (x) => X(x), IZ = (z) => Zs(z);
    hb.box(IX(-40), 4.5, IZ(24.25), X(30), 9, 7.5, haze).box(IX(-41), 11, IZ(24.3), X(24), 4, 7.2, haze).box(IX(-38), 14.6, IZ(24.3), X(17), 3.2, 8.2, haze);
    hb.box(IX(-44.5), 17.8, IZ(24.3), X(8), 3.2, 7.4, haze).box(IX(-37), 16.6, IZ(24.3), X(11), 0.8, 6, haze);
    hb.geo(new THREE.CylinderGeometry(0.32, 0.7, 18, 8), IX(-35.5), 26, IZ(24.3), haze).box(IX(-35.5), 29, IZ(24.3), 0.35, 0.35, 8, haze);
    hb.box(IX(-39.5), 30.2, IZ(24.3), 3, 0.3, 3, haze).beam(new THREE.Vector3(IX(-35.5), 30.2, IZ(24.3)), new THREE.Vector3(IX(-39.5), 30.2, IZ(24.3)), 0.3, haze);
    hb.geo(new THREE.SphereGeometry(1.45, 16, 10), IX(-47.5), 20.9, IZ(24.3), white).geo(new THREE.SphereGeometry(0.95, 14, 8), IX(-30.5), 17.9, IZ(26.2), white);
    hb.geo(new THREE.CylinderGeometry(0.05, 0.05, 6, 5), IX(-33), 20, IZ(22), haze).geo(new THREE.CylinderGeometry(0.05, 0.05, 5, 5), IX(-42), 21.6, IZ(27), haze);
    wb.box(IX(-38), 15.1, IZ(24.3), X(17) + 0.1, 1.15, 8.3, white).box(IX(-44.5), 18.3, IZ(24.3), X(8) + 0.1, 1.2, 7.5, white);
    for (let x = -51.5; x < -30; x += 3) if (hashI(Math.round(x * 3), 2, 77) < 0.7) wb.box(IX(x), 11.6, IZ(20.68), 1.3, 0.9, 0.12, white);
    for (let x = -53; x < -26; x += 3.4) if (hashI(Math.round(x * 3), 3, 77) < 0.55) wb.box(IX(x), 6.6, IZ(20.48), 1.2, 0.85, 0.12, white);
    const rb = new Batch();
    rb.box(0.25, 0.5, 0, 0.35, 2.6, 5.6, col('#8b939b')).box(-0.35, -0.55, 0, 0.7, 0.35, 5, haze).geo(new THREE.CylinderGeometry(0.22, 0.3, 1.2, 8), 0, -0.9, 0, haze);
    // parked jets on the sponson, either side of the island, wings folded
    const jm = new THREE.Matrix4();
    for (const x of [-72, -13, 5.5]) addJet(hb, jm.makeTranslation(X(x), 0, Zs(24)), true);
    // ---- the deck's paint, on one canvas over x -134..134, z -28.5..30.5 (design metres)
    const ang = 0.105, ca = Math.cos(ang), sa = Math.sin(ang), A0 = [-131, 3], xc0 = (d.hl - d.cat) / kx, zc = (0.17 * 2 * d.hw) / kz;
    const ax = (s, o) => [A0[0] + s * ca + o * sa, A0[1] - s * sa + o * ca]; // along the angled deck's centre line, o to starboard
    const sEnd = (45 - A0[0]) / ca; // where the landing area ends (x = 45)
    const tex = canvasTex(2048, 512, (cx, w, h) => {
      cx.fillStyle = '#45484d'; cx.fillRect(0, 0, w, h);
      for (let n = 0; n < 12000; n++) { cx.fillStyle = `rgba(${hashI(n, 7, 3) > 0.5 ? '255,255,255' : '0,0,0'},0.05)`; cx.fillRect(hashI(n, 8, 3) * w, hashI(n, 9, 3) * h, 2 + 4 * hashI(n, 10, 3), 2); }
      const sx = w / (DX1 - DX0), sz = h / (DZ1 - DZ0);
      cx.setTransform(sx, 0, 0, sz, -DX0 * sx, -DZ0 * sz); // design metres: x along the canvas, z (starboard) down it
      const line = (pts, wd, c, dash, off) => {
        cx.beginPath(); cx.moveTo(pts[0][0], pts[0][1]);
        for (let n = 1; n < pts.length; n++) cx.lineTo(pts[n][0], pts[n][1]);
        cx.lineWidth = wd; cx.strokeStyle = c; cx.setLineDash(dash || []); cx.lineDashOffset = off || 0; cx.stroke();
      };
      const rect = (x0, z0, x1, z1, c) => { cx.fillStyle = c; cx.fillRect(x0, z0, x1 - x0, z1 - z0); };
      // rubber and exhaust stains: the touchdown zone and the catapults
      for (let n = 0; n < 60; n++) { const s = 25 + 95 * hashI(n, 1, 5), o = (hashI(n, 2, 5) - 0.5) * 7; line([ax(s, o), ax(s + 6 + 18 * hashI(n, 3, 5), o + (hashI(n, 4, 5) - 0.5))], 0.35 + 0.6 * hashI(n, 5, 5), 'rgba(15,15,17,0.16)'); }
      for (let n = 0; n < 40; n++) { const z = (n & 1 ? 1 : -1) * zc + (hashI(n, 6, 5) - 0.5) * 6, x = xc0 - 14 - 22 * hashI(n, 7, 5); line([[x, z], [x - 4 - 8 * hashI(n, 8, 5), z + (hashI(n, 9, 5) - 0.5)]], 0.5 + hashI(n, 10, 5), 'rgba(18,18,20,0.09)'); }
      // deck edge and the outline of the overhangs
      cx.save(); cx.beginPath(); plan.forEach(([x, z], n) => (n ? cx.lineTo(x / kx, z / kz) : cx.moveTo(x / kx, z / kz))); cx.closePath(); cx.clip();
      cx.lineWidth = 0.9; cx.strokeStyle = '#e9ebe6'; cx.setLineDash([]); cx.stroke(); cx.restore();
      // the physics deck's edge: white along the hull, a red and white foul line on the angled deck, yellow and black by the island
      line([[-131, -17.6], [-50, -17.6]], 0.45, '#e9ebe6'); line([[74, -17.6], [131, -17.6]], 0.45, '#e9ebe6');
      line([[-131, 17.6], [-86, 17.6]], 0.45, '#e9ebe6'); line([[20, 17.6], [131, 17.6]], 0.45, '#e9ebe6');
      line([[-50, -17.75], [74, -17.75]], 0.5, '#e9ebe6'); line([[-50, -17.75], [74, -17.75]], 0.5, '#c8372d', [3, 3]);
      line([[-86, 17.75], [20, 17.75]], 0.5, '#ffc93c'); line([[-86, 17.75], [20, 17.75]], 0.5, '#1a1d22', [2, 2]);
      // the angled deck: landing area edges, a white and yellow centre line, four arresting wires
      for (const o of [-10.5, 10.5]) line([ax(0, o), ax(sEnd, o)], 0.5, '#e9ebe6');
      line([ax(0, 0), ax(sEnd, 0)], 0.55, '#ffc93c', [4, 4]); line([ax(0, 0), ax(sEnd, 0)], 0.55, '#f2f2ee', [4, 4], 4);
      for (const s of [44, 56, 68, 80]) { line([ax(s, -10.2), ax(s, 10.2)], 0.28, '#b9bdc1'); for (const o of [-10.6, 10.6]) { const p = ax(s, o); rect(p[0] - 0.6, p[1] - 0.45, p[0] + 0.6, p[1] + 0.45, '#22262a'); } }
      line([[-131.6, -15], [-131.6, 15]], 0.4, '#e9ebe6', [2, 2]);
      // bow catapults: steel track and slot, yellow lane lines, the shuttle, and a jet blast deflector (lowered) behind
      for (const s of [-1, 1]) {
        const z = s * zc;
        line([[xc0, z], [131, z]], 0.9, '#6f7478'); line([[xc0, z], [131, z]], 0.16, '#101214');
        for (const o of [-2.6, 2.6]) line([[xc0 - 2, z + o], [131, z + o]], 0.22, '#ffc93c', [2, 2]);
        rect(xc0 + 0.5, z - 0.35, xc0 + 1.7, z + 0.35, '#1c1f23');
        const j0 = xc0 - 13, j1 = xc0 - 7, z0 = z - 5.4, z1 = z + 5.4;
        rect(j0, z0, j1, z1, '#55595e');
        for (let q = z0 + 1.35; q < z1; q += 1.35) line([[j0, q], [j1, q]], 0.12, '#33373b');
        line([[j0, z0], [j0, z1]], 0.45, '#ffc93c'); line([[j0, z0], [j0, z1]], 0.45, '#1a1d22', [0.9, 0.9]);
      }
      // taxi lines from the landing area to the catapults; elevators on the sponson; a helicopter spot aft
      for (const s of [-1, 1]) { cx.beginPath(); cx.moveTo(-30, -2); cx.quadraticCurveTo(xc0 - 30, s * zc * 0.4, xc0 - 15, s * zc); cx.lineWidth = 0.25; cx.strokeStyle = '#ffc93c'; cx.setLineDash([]); cx.stroke(); }
      for (const [x0, x1] of [[-80, -64], [-3, 13]]) { cx.lineWidth = 0.3; cx.strokeStyle = '#25292d'; cx.strokeRect(x0, 18.6, x1 - x0, 10.3); line([[x0, 18.6], [x1, 18.6]], 0.45, '#ffc93c'); line([[x0, 18.6], [x1, 18.6]], 0.45, '#1a1d22', [1, 1]); }
      cx.beginPath(); cx.arc(-112, 11, 4, 0, TAU); cx.lineWidth = 0.35; cx.strokeStyle = '#e9ebe6'; cx.setLineDash([]); cx.stroke();
      line([[-116.5, 11], [-107.5, 11]], 0.35, '#e9ebe6');
    });
    const deckMat = stdMat({ map: tex, roughness: 0.82, metalness: 0.05 });
    // ---- numbers: on the deck at the bow (read from aft) and on both sides of the island
    const tb = new Batch(), tm = new THREE.Matrix4(), tq = new THREE.Quaternion(), tE = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
    const plate = (w, h, x, y, z, rx, ry) => { tm.compose(new THREE.Vector3(x, y, z), tq.setFromEuler(tE.set(rx, ry, 0, 'YXZ')), one); tb.add(new THREE.PlaneGeometry(w, h), tm, white); };
    plate(22, 11, X(108), 0.06, 0, -Math.PI / 2, -Math.PI / 2);
    plate(6.4, 3.2, IX(-40), 4.6, IZ(28) + 0.05, 0, 0);
    plate(6.4, 3.2, IX(-40), 4.6, IZ(20.5) - 0.05, 0, Math.PI);
    // ---- lights (ship frame): landing area edges and centre line, the deck's edges, drop lights under the stern,
    // the optical landing aid (amber ball, green datum bars), side lights and the mast's; a red beacon on top
    const lights = [], beacons = [], lp = (p, y, c, s) => lights.push([X(p[0]), y, Zs(p[1]), c, s]);
    for (let s = 0; s <= sEnd + 0.1; s += sEnd / 14) { for (const o of [-10.8, 10.8]) lp(ax(s, o), 0.2, [1, 0.95, 0.85], 0.55); lp(ax(s, 0), 0.12, [1, 1, 0.95], 0.4); }
    for (let x = -126; x <= 128; x += 14) for (const z of [-18.2, 18.2]) if (!(z < 0 && x > -50 && x < 74) && !(z > 0 && x > -86 && x < 20)) lp([x, z], 0.15, [0.45, 0.65, 1], 0.5);
    for (let y = -1.6; y >= -9; y -= 1.5) lp([-133.3, 3], y, [1, 0.45, 0.15], 0.6);
    hb.box(IX(-28), 1.1, IZ(-20.4), 1.2, 2.2, 2.2, dk);
    lp([-28.8, -20.4], 1.9, [1, 0.62, 0.12], 1.1);
    for (const o of [1.6, 2.3, 3.0, 3.7]) for (const s of [-1, 1]) lp([-28.8, -20.4 + s * o], 1.9, [0.3, 1, 0.45], 0.55);
    lp([-40, 28.3], 10, [0.3, 1, 0.45], 0.9); lp([30, -26.6], 0.4, [1, 0.25, 0.2], 0.9); lp([-133.5, 0], -4, [1, 0.95, 0.85], 0.9);
    lp([-35.5, 30], 33.5, [1, 0.95, 0.85], 1); lp([-33, 20.5], 12.5, [1, 0.9, 0.7], 1.6); lp([-48, 20.5], 12.5, [1, 0.9, 0.7], 1.6);
    beacons.push([IX(-35.5), 35.3, IZ(24.3), [1, 0.25, 0.2], 2]);
    return { hull: hb.build(), deck, deckMat, win: wb.build(), radar: rb.build(), radarAt: new THREE.Vector3(IX(-39.5), 31.6, IZ(24.3)), tags: tb.build(), lights, beacons };
  }

  // ------------------------------------------------------------------ particles (FX.list)
  // One mesh for every particle drawn as a quad (S.fx: smoke, fire, flashes, rings, chaff, plasma), sorted back to front
  // and blended premultiplied, so lit smoke and additive fire mix in one draw; the debris chunks as 3D bits (S.debris,
  // the scenery trees' program); tracers, sparks and a drone's laser beams as glowing streaks (S.streak, updateStreaks).
  // While S.warm counts down (the first flight frames drawn, and after a quality change) the three stay on show with
  // nothing in them, so their programs are built while loading, not at the first explosion or burst of fire.
  // FX_N, DBR_N: the most quads and chunks drawn; the streaks hold TRC_N tracers, SPK_N sparks and BEAM_N beams (the
  // drones' lasers: Drone.beams). SMOKE_K: the Sun's and the sky's light on smoke (tuned so a grey puff at noon reads
  // about as the unlit one did). GLOW_MAX: a flash's glow never wider on screen than this share of the screen's
  // shorter side (radius), however near: a blast beside the camera doesn't white the view out
  const FX_N = 1100, DBR_N = 160, TRC_N = 700, SPK_N = 300, BEAM_N = 8, STREAK_N = TRC_N + SPK_N + BEAM_N;
  const SMOKE_K = 1.05, GLOW_MAX = 0.25;
  const PK = {}; // the particles' scratch rows, sort keys and index buffers; the chunks' and streaks' temporaries
  function initParticles() {
    S.fxCol = new Map(); S.pseed = 1;
    const at = (g, name, w, N) => g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(N * w), w).setUsage(THREE.DynamicDrawUsage));
    // the quads
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    at(geo, 'iPos', 4, FX_N); at(geo, 'iCol', 4, FX_N); at(geo, 'iMisc', 4, FX_N);
    geo.instanceCount = 0;
    S.partU = { uMap: { value: S.cloudU.uMap.value }, uSunV: { value: new THREE.Vector3(0, 1, 0) }, uUpV: { value: new THREE.Vector3(0, 1, 0) }, uSunC: { value: new THREE.Color() }, uAmb: { value: new THREE.Color() },
      uFloor: { value: 0.05 }, uScale: S.glowU.uScale, uGlowMax: { value: 200 } };
    S.fx = new THREE.Mesh(geo, smat({
      uniforms: Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.fog), S.partU), vertexShader: PART_VS, fragmentShader: PART_FS, defines: { OB_NOFOG: '' }, fog: true,
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    }));
    S.fx.frustumCulled = false; S.fx.renderOrder = 5; S.fx.visible = false;
    PK.pos = new Float32Array(FX_N * 4); PK.col = new Float32Array(FX_N * 4); PK.misc = new Float32Array(FX_N * 4); PK.dz = new Float32Array(FX_N);
    PK.key = new Uint16Array(FX_N); PK.a = new Uint16Array(FX_N); PK.b = new Uint16Array(FX_N); PK.cnt = new Uint32Array(256);
    PK.cam = { x: 0, y: 0, z: 0 }; PK.fw = { x: 0, y: 0, z: 0 }; PK.rt = { x: 0, y: 0, z: 0 }; PK.up = { x: 0, y: 0, z: 0 }; PK.v = new THREE.Vector3(); PK.loc = {};
    PK.spk = []; PK.dbr = [];
    // the chunks: a lumpy icosahedron (each corner pushed in or out by a hash of where it is, so the faces still meet)
    const dg = new THREE.IcosahedronGeometry(1, 0), dp = dg.attributes.position;
    for (let i = 0; i < dp.count; i++) {
      PK.v.fromBufferAttribute(dp, i);
      const k = 0.75 + 0.5 * hash1(Math.round(PK.v.x * 97) + 131 * Math.round(PK.v.y * 89) + 17161 * Math.round(PK.v.z * 83), 7);
      dp.setXYZ(i, PK.v.x * k, PK.v.y * k, PK.v.z * k);
    }
    dg.computeVertexNormals();
    dg.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(dp.count * 3).fill(1), 3));
    S.debris = new THREE.InstancedMesh(dg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, flatShading: true }), DBR_N);
    S.debris.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    S.debris.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(DBR_N * 3), 3).setUsage(THREE.DynamicDrawUsage);
    S.debris.count = 0; S.debris.frustumCulled = false; S.debris.castShadow = S.debris.receiveShadow = false; S.debris.visible = false;
    PK.m = new THREE.Matrix4(); PK.q = new THREE.Quaternion(); PK.ax = new THREE.Vector3(); PK.sc = new THREE.Vector3(); PK.at = new THREE.Vector3();
    // the streaks: x 0 at the head, 1 at the tail; y across
    const sg = new THREE.InstancedBufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
    sg.setIndex([0, 1, 2, 0, 2, 3]);
    at(sg, 'iA', 3, STREAK_N); at(sg, 'iB', 3, STREAK_N); at(sg, 'iC', 4, STREAK_N); at(sg, 'iF', 1, STREAK_N);
    sg.instanceCount = 0;
    S.streakU = { uScale: S.glowU.uScale, uRes: { value: new THREE.Vector2(1, 1) } };
    S.streak = new THREE.Mesh(sg, smat({ uniforms: S.streakU, vertexShader: STREAK_VS, fragmentShader: STREAK_FS, transparent: true, depthWrite: false, blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor }));
    S.streak.frustumCulled = false; S.streak.renderOrder = 7; S.streak.visible = false;
    localWorld.add(S.fx, S.debris, S.streak);
  }
  // Contact shadows and scorch marks: one mesh of flat quads on the ground as drawn (DECAL_VS/FS), drawn first among the
  // see-through things (after the ground, never on water), no shadows. Filled each frame from state by syncDecals: nothing
  // in the sim reads it. While S.warm counts down it stays on show, empty, so its program is built while loading. Its
  // quad is a unit plane (its attributes ride in the instance matrices; it shared the cumulus puffs' until they became
  // octagons)
  function initDecals() {
    S.decal = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), smat({
      vertexShader: DECAL_VS, fragmentShader: DECAL_FS, uniforms: Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.fog), { uMap: { value: S.cloudU.uMap.value } }),
      defines: { OB_NOFOG: '' }, fog: true, transparent: true, depthWrite: false,
    }), DECAL_N);
    S.decal.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    S.decal.count = 0; S.decal.frustumCulled = false; S.decal.renderOrder = -1; S.decal.visible = false;
    DK.seen = new WeakSet();
    localWorld.add(S.decal);
  }
  // a particle colour in linear rgb, and its sRGB blue (0..1: a pale flame burns white longer), cached
  function fxColor(hex) {
    let c = S.fxCol.get(hex);
    if (!c) { const r = C(hex); c = [lin(r[0]), lin(r[1]), lin(r[2]), r[2] / 255]; S.fxCol.set(hex, c); }
    return c;
  }
  // the sort: LSD radix on 16-bit keys (far first), one byte a pass, from src into dst (stable)
  function radix(src, dst, n, shift) {
    const cnt = PK.cnt, key = PK.key;
    cnt.fill(0);
    for (let i = 0; i < n; i++) cnt[(key[src[i]] >> shift) & 255]++;
    for (let i = 0, s = 0; i < 256; i++) { const c = cnt[i]; cnt[i] = s; s += c; }
    for (let i = 0; i < n; i++) { const j = src[i]; dst[cnt[(key[j] >> shift) & 255]++] = j; }
  }
  const usedRange = (at, n) => { at.clearUpdateRanges(); at.addUpdateRange(0, Math.max(1, n) * at.itemSize); at.needsUpdate = true; };
  const FLASH = [1, 0.92, 0.7];
  // Fills the particle mesh (and gathers the sparks and chunks for their own meshes) from FX.list; a big flash near the
  // camera lends its light to S.engine for the frame (the engine's glow keeps it unless the flash is by the craft)
  function updateParticles(F, env) {
    const list = FX.list, t = F.time, night = env.night, dim = 1 - night * 0.6, pr = renderer.getPixelRatio(), uPx = S.glowU.uScale.value;
    const U = S.partU, kl = SMOKE_K / Math.PI, cam = PK.cam, fw = PK.fw, rt = PK.rt, up = PK.up, pos = PK.pos, col = PK.col, misc = PK.misc, dzs = PK.dz;
    toSim(camera.position.x, camera.position.y, camera.position.z, cam);
    const e = camera.matrixWorld.elements; // (the camera's axes in the scene, then in the sim's: right, up, forward)
    toSim(e[0], e[1], e[2], rt); toSim(e[4], e[5], e[6], up); toSim(-e[8], -e[9], -e[10], fw);
    U.uSunV.value.copy(S.sunV).transformDirection(camera.matrixWorldInverse);
    const fv = F.viewVessel || F.active; // (the local vertical, in the view: puffs by the ground thin out towards it)
    if (fv) { const r = Math.hypot(fv.x, fv.y, fv.z) || 1; toView(fv.x / r, fv.y / r, fv.z / r, PK.v); U.uUpV.value.copy(PK.v).transformDirection(camera.matrixWorldInverse); }
    U.uSunC.value.copy(S.sun.color).multiplyScalar(S.sun.intensity * kl);
    U.uAmb.value.copy(S.hemi.color).multiplyScalar(S.hemi.intensity * kl);
    U.uGlowMax.value = GLOW_MAX * Math.min(W, H) * pr;
    const pin = api.bench.pin && !api.skipDraw, aspect = W / H, glowMax = U.uGlowMax.value;
    let fill = 0, n = 0, lb = null, lbx = 0, lby = 0, best = null, bs = 0, bI = 0, bR = 0, bx = 0, by = 0, bz = 0;
    const SPK = PK.spk, DBR = PK.dbr;
    SPK.length = 0; DBR.length = 0;
    for (let i = 0; i < list.length; i++) {
      const p = list[i], kd = p.kind;
      if (kd === 'emit') continue; // (the effects API's timers: nothing to draw)
      if (kd === 'spark') { if (SPK.length < SPK_N) SPK.push(p); continue; }
      if (kd === 'debris') { if (DBR.length < DBR_N) DBR.push(p); continue; }
      if (n >= FX_N) continue;
      if (p.jz === undefined) p.jz = (Math.random() - 0.5) * (p.size + p.grow) * 0.3;
      if (p.ce === undefined) { const h = S.pseed++; p.ro = hash1(h, 1) * TAU; p.sp = (hash1(h, 2) - 0.5) * 2 * (kd === 'fire' ? 0.7 : 0.25); p.ce = (hash1(h, 3) * 4) | 0; }
      if (p.b !== lb) { const bp = bodyPos(p.b, t); lb = p.b; lbx = bp.x; lby = bp.y; }
      const x = lbx + p.x - camAbs.x, y = lby + p.y - camAbs.y, z = (p.z || 0) + p.jz - camAbs.z;
      const k = p.life / p.max, s = p.size + p.grow * (p.ease ? 1 - (1 - k) * (1 - k) : k);
      let st = 0, c = null, a = 0, w = 0, r = 1, g = 1, bl = 1, gh = 1e5;
      if ((kd === 'smoke' || kd === 'fire') && p.size + p.grow >= 1) { // (soft puffs: how high over the ground as drawn, looked up once)
        if (p.gr === undefined) {
          p.gr = null;
          if (!p.b.star && (x - cam.x) * (x - cam.x) + (y - cam.y) * (y - cam.y) + (z - cam.z) * (z - cam.z) < 9e6) { const L = Terrain.locate(p.b, p.x, p.y, p.z, PK.loc); p.gr = p.b.radius + groundAt(p.b, L.a, L.z); }
        }
        if (p.gr != null) gh = Math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z) - p.gr;
      }
      switch (kd) {
        case 'smoke': { // lit and textured; soot greys as it thins; a burning column's base glows at first
          st = 2; c = (p.fc || (p.fc = fxColor(p.color)));
          const q = k < 0.2 ? 0 : (k - 0.2) / 0.8, sk = q * q * (3 - 2 * q), m = 1 + 0.3 * sk, o = 0.025 * sk; // (smoothstep(0.2, 1, k))
          r = c[0] * m + o; g = c[1] * m + o; bl = c[2] * m + o;
          if (p.heat) { const q = k > 0.2 ? 1 : k / 0.2; w = p.heat * (1 - q * q * (3 - 2 * q)); }
          a = p.alpha * Math.min(1, k / (p.fin || 0.06)) * Math.pow(1 - k, 1.2);
          break;
        }
        case 'fire': { // hot in the dense core, cooling into lit soot by `cool` of its life
          st = 3; c = (p.fc || (p.fc = fxColor(p.color)));
          if (p.h0 === undefined) p.h0 = p.heat != null ? p.heat : 1 + 0.5 * clamp((c[3] - 0.45) / 0.35, 0, 1);
          w = p.h0 * (1 - smoothstep(0, p.cool || 0.5, k));
          r = c[0]; g = c[1]; bl = c[2];
          a = p.alpha * Math.min(1, k / 0.04) * (1 - k);
          break;
        }
        case 'flash': {
          const big = p.size >= 1.6;
          st = big ? 4 : 5; w = (big ? clamp(2.5 + (2.5 * p.size) / 4, 3, 14) : 1.5) * pr;
          r = FLASH[0]; g = FLASH[1]; bl = FLASH[2]; a = 0.9 * (1 - k);
          if (p.size >= 1.5 && !p.nolight) { // a light candidate: the brightest for its distance (cd over d² + R²)
            const d2 = (x - cam.x) * (x - cam.x) + (y - cam.y) * (y - cam.y) + (z - cam.z) * (z - cam.z);
            if (d2 < 640000) {
              const P = Math.min(p.size / 4, 5), I = 60 * P * P * (1 - k) * (1 - k), R = clamp(12 * P, 15, 120), sc = I / (d2 + R * R);
              if (sc > bs) { best = p; bs = sc; bI = I; bR = R; bx = x; by = y; bz = z - p.jz; } // (the light at the flash itself, not its draw-order jitter)
            }
          }
          break;
        }
        case 'ring': st = 1; c = (p.fc || (p.fc = fxColor(p.color))); r = c[0]; g = c[1]; bl = c[2]; a = p.alpha * (1 - k); break;
        case 'glint': st = 6; c = (p.fc || (p.fc = fxColor(p.color))); r = c[0] * dim; g = c[1] * dim; bl = c[2] * dim; a = p.alpha * (1 - k) * FX.twinkle(p); break; // chaff's foil (as FX.draw: dimmer at night)
        case 'plasma': st = 0; w = 0; c = (p.fc || (p.fc = fxColor(p.color))); r = c[0]; g = c[1]; bl = c[2]; a = p.alpha * (1 - k); break; // (reentry's glow: added light, as before)
        default: st = 0; w = 1; c = (p.fc || (p.fc = fxColor(p.color))); r = c[0] * dim; g = c[1] * dim; bl = c[2] * dim; a = p.alpha * (1 - k);
      }
      const dz = (x - cam.x) * fw.x + (y - cam.y) * fw.y + (z - cam.z) * fw.z;
      const i4 = n * 4;
      pos[i4] = x; pos[i4 + 1] = y; pos[i4 + 2] = z; pos[i4 + 3] = gh;
      col[i4] = r; col[i4 + 1] = g; col[i4 + 2] = bl; col[i4 + 3] = a < 0 ? 0 : a > 1 ? 1 : a;
      misc[i4] = s; misc[i4 + 1] = st + 8 * p.ce; misc[i4 + 2] = p.ro + p.sp * p.life; misc[i4 + 3] = w;
      dzs[n] = dz;
      n++;
      if (pin && dz > 0.1) { // the fill (bench, tests): its quad's area on screen, thinned near the eye as the shader does
        const soft = st === 2 || st === 3, se = st === 4 || st === 5 ? Math.min(Math.max(s, (w * dz) / uPx), (Math.max(glowMax, w) * dz) / uPx) : s;
        const vx = (x - cam.x) * rt.x + (y - cam.y) * rt.y + (z - cam.z) * rt.z, vy = (x - cam.x) * up.x + (y - cam.y) * up.y + (z - cam.z) * up.z;
        if (Math.abs(vy) - se < dz * TANH && Math.abs(vx) - se < dz * TANH * aspect) { const q = (se * uPx) / dz; fill += Math.PI * q * q * (soft ? smoothstep(se * 0.25, se, dz) : st === 1 ? Math.min(1, (glowMax * dz) / (se * uPx)) : 1); }
      }
    }
    if (pin) api.bench.fill = fill / (W * H * pr * pr);
    // back to front: far first, then the rows copied into the mesh in that order
    let dmax = 1;
    for (let i = 0; i < n; i++) if (dzs[i] > dmax) dmax = dzs[i];
    const key = PK.key, ia = PK.a, ib = PK.b;
    for (let i = 0; i < n; i++) { const q = Math.round(65535 * (1 - dzs[i] / dmax)); key[i] = q < 0 ? 0 : q > 65535 ? 65535 : q; ia[i] = i; }
    radix(ia, ib, n, 0); radix(ib, ia, n, 8);
    const G = S.fx.geometry, A = G.attributes, ap = A.iPos.array, ac = A.iCol.array, am = A.iMisc.array;
    for (let j = 0; j < n; j++) {
      const i = ia[j], i4 = i * 4, j4 = j * 4;
      ap[j4] = pos[i4]; ap[j4 + 1] = pos[i4 + 1]; ap[j4 + 2] = pos[i4 + 2]; ap[j4 + 3] = pos[i4 + 3];
      ac[j4] = col[i4]; ac[j4 + 1] = col[i4 + 1]; ac[j4 + 2] = col[i4 + 2]; ac[j4 + 3] = col[i4 + 3];
      am[j4] = misc[i4]; am[j4 + 1] = misc[i4 + 1]; am[j4 + 2] = misc[i4 + 2]; am[j4 + 3] = misc[i4 + 3];
    }
    G.instanceCount = n;
    usedRange(A.iPos, n); usedRange(A.iCol, n); usedRange(A.iMisc, n);
    S.fx.visible = n > 0 || S.warm > 0;
    // the flash's light: when the engine isn't glowing this frame, or the flash is within 150 m of the craft
    if (best) {
      const v = F.active;
      let near = false;
      if (v && v.body) { const bp = bodyPos(v.body, t); near = Math.hypot(bp.x + v.x - camAbs.x - bx, bp.y + v.y - camAbs.y - by, v.z - camAbs.z - bz) < 150; }
      if (S.engine.intensity === 0 || near) { S.engine.position.set(bx, by, bz); S.engine.color.setRGB(1, 0.69, 0.4); S.engine.intensity = bI; S.engine.distance = bR; }
    }
    updateDebris(t);
  }
  // how tall a vessel stands as it lies now: its hull's and wheels' points along the local up (a wreck's, for its sink)
  function standH(v) {
    const r = Math.hypot(v.x, v.y, v.z) || 1, ux = v.x / r, uy = v.y / r, uz = v.z / r, cz = v.com.z || 0;
    let lo = Infinity, hi = -Infinity;
    for (const P of [v.hull || [], v.wheelPts || []]) for (const p of P) {
      const o = qrot(v.q, p.x - v.com.x, p.y - v.com.y, (p.z || 0) - cz), h = o.x * ux + o.y * uy + o.z * uz;
      lo = Math.min(lo, h - (p.r || 0)); hi = Math.max(hi, h + (p.r || 0));
    }
    return hi > lo ? hi - lo : v.bounds.maxY - v.bounds.minY;
  }
  // the chunks: tumbling about their own axis until they come to rest, shrinking away at the end of their life
  function updateDebris(t) {
    const D = S.debris, L = PK.dbr, M = PK.m, Q = PK.q, ax = PK.ax, sc = PK.sc, at = PK.at, ic = D.instanceColor;
    let nd = 0, lb = null, lbx = 0, lby = 0;
    for (let i = 0; i < L.length; i++) {
      const p = L[i];
      if (p.ax === undefined) {
        const h = S.pseed++, x = hash1(h, 4) - 0.5, y = hash1(h, 5) - 0.5, z = hash1(h, 6) - 0.5, l = Math.hypot(x, y, z) || 1;
        p.ax = [x / l, y / l, z / l]; p.ro = hash1(h, 1) * TAU; p.sp = (hash1(h, 9) < 0.5 ? -1 : 1) * (4 + 8 * hash1(h, 8));
      }
      if (p.b !== lb) { const bp = bodyPos(p.b, t); lb = p.b; lbx = bp.x; lby = bp.y; }
      const k = p.life / p.max, s = p.size * (1 - smoothstep(0.8, 1, k)), c = (p.fc || (p.fc = fxColor(p.color)));
      Q.setFromAxisAngle(ax.set(p.ax[0], p.ax[1], p.ax[2]), p.ro + p.sp * (p.restAt != null ? p.restAt : p.life));
      M.compose(at.set(lbx + p.x - camAbs.x, lby + p.y - camAbs.y, (p.z || 0) - camAbs.z), Q, sc.set(s, s, s));
      D.setMatrixAt(nd, M);
      ic.array[nd * 3] = c[0]; ic.array[nd * 3 + 1] = c[1]; ic.array[nd * 3 + 2] = c[2];
      nd++;
    }
    D.count = nd;
    usedRange(D.instanceMatrix, nd); usedRange(ic, nd);
    D.visible = nd > 0 || S.warm > 0;
  }
  // Tracers (Combat.shots with a tracer: a main gun's longer and whiter; s.col, s.tw, s.tk where a shot sets its own
  // colour, core width and length), sparks (their tail from their speed against the craft in view, so sparks off a craft
  // flying beside it don't smear) and a drone's laser beams (Drone.beams: {b, a, e, col, w}, as bright all along): one
  // glowing streak each, at least a pixel and a half wide however far (sparks 1.2)
  // one streak into row n of the streak mesh's attributes (head, tail, colour, core width, floor)
  function putStreak(A, n, hx, hy, hz, tx, ty, tz, r, g, b, w, fl) {
    const ia = A.iA.array, ib = A.iB.array, ic = A.iC.array, i3 = n * 3, i4 = n * 4;
    ia[i3] = hx; ia[i3 + 1] = hy; ia[i3 + 2] = hz; ib[i3] = tx; ib[i3 + 1] = ty; ib[i3 + 2] = tz;
    ic[i4] = r; ic[i4 + 1] = g; ic[i4 + 2] = b; ic[i4 + 3] = w; A.iF.array[n] = fl;
    return n + 1;
  }
  function updateStreaks(F) {
    const G = S.streak.geometry, A = G.attributes;
    renderer.getDrawingBufferSize(S.streakU.uRes.value);
    const pr = renderer.getPixelRatio(), t = F.time;
    let n = 0;
    const B = typeof Drone !== 'undefined' && Array.isArray(Drone.beams) ? Drone.beams : null; // (the drone package's lasers; none before it)
    if (B) for (let i = 0, m = Math.min(B.length, BEAM_N); i < m; i++) {
      const q = B[i], a = q && q.a, e = q && q.e;
      if (!q || !q.b || !a || !e) continue;
      const bp = bodyPos(q.b, t), ox = bp.x - camAbs.x, oy = bp.y - camAbs.y, cl = Array.isArray(q.col) ? q.col : [1, 0.25, 0.3], w = q.w > 0 ? q.w : 0.06;
      const v = [e.x + ox, e.y + oy, e.z - camAbs.z, a.x + ox, a.y + oy, a.z - camAbs.z, cl[0], cl[1], cl[2]];
      if (v.every(Number.isFinite)) n = putStreak(A, n, v[0], v[1], v[2], v[3], v[4], v[5], v[6], v[7], v[8], -w, 1.5 * pr);
    }
    const shots = typeof Combat !== 'undefined' ? Combat.shots : [];
    let lb = null, lbx = 0, lby = 0;
    for (let i = 0, nt = 0; i < shots.length && nt < TRC_N; i++) {
      const s = shots[i];
      if ((s.k !== 'bullet' && s.k !== 'shell') || !s.tracer) continue; // (the ground update's shells: tracers too, a main gun's longer and whiter)
      if (s.b !== lb) { const bp = bodyPos(s.b, t); lb = s.b; lbx = bp.x; lby = bp.y; }
      let x = lbx + s.x - camAbs.x, y = lby + s.y - camAbs.y, z = s.z - camAbs.z;
      if (s.ha) { x += s.vx * s.ha; y += s.vy * s.ha; z += s.vz * s.ha; } // (a cheap round holding a substep: where it is by now)
      const big = s.k === 'shell' && !s.cheap, k = s.tk != null ? s.tk : big ? 0.045 : 0.028, w = s.tw != null ? s.tw : big ? 0.3 : 0.15;
      const c = Array.isArray(s.col) ? s.col : s.enemy ? [1, 0.35, 0.2] : big ? [1, 0.95, 0.75] : s.blast ? [1, 0.75, 0.35] : [1, 0.85, 0.45];
      n = putStreak(A, n, x, y, z, x - s.vx * k, y - s.vy * k, z - s.vz * k, c[0], c[1], c[2], w, 1.5 * pr);
      nt++;
    }
    const L = PK.spk, cv = F.viewVessel || F.active;
    lb = null;
    for (let i = 0; i < L.length; i++) {
      const p = L[i];
      if (p.b !== lb) { const bp = bodyPos(p.b, t); lb = p.b; lbx = bp.x; lby = bp.y; }
      const x = lbx + p.x - camAbs.x, y = lby + p.y - camAbs.y, z = (p.z || 0) - camAbs.z, k = p.life / p.max, c = p.fc || (p.fc = fxColor(p.color)), f = 1 - k;
      let vx = p.vx, vy = p.vy, vz = p.vz || 0;
      if (cv && cv.body === p.b) { vx -= cv.vx; vy -= cv.vy; vz -= cv.vz; }
      let l = Math.sqrt(vx * vx + vy * vy + vz * vz) * 0.035;
      const m = l > 1e-6 ? Math.max(l, 0.15) / l : 0;
      if (!m) { vx = 0; vy = 0; vz = 1; l = 0.15; }
      const kk = m ? 0.035 * m : 0.15;
      n = putStreak(A, n, x, y, z, x - vx * kk, y - vy * kk, z - vz * kk, c[0] * f, c[1] * f, c[2] * f, 0.05, 1.2 * pr);
    }
    G.instanceCount = n;
    usedRange(A.iA, n); usedRange(A.iB, n); usedRange(A.iC, n); usedRange(A.iF, n);
    S.streak.visible = n > 0 || S.warm > 0;
  }

  // (tests: the first n streaks drawn last frame)
  function streakRows(n) {
    const A = S.streak.geometry.attributes, out = [];
    for (let i = 0; i < Math.min(n, S.streak.geometry.instanceCount); i++) out.push({ a: [...A.iA.array.slice(i * 3, i * 3 + 3)], b: [...A.iB.array.slice(i * 3, i * 3 + 3)], c: [...A.iC.array.slice(i * 4, i * 4 + 4)], f: A.iF.array[i] });
    return out;
  }

  // ------------------------------------------------------------------ hangar turntable
  function initStudio() {
    studio = new THREE.Scene();
    studio.background = canvasTex(4, 256, (cx) => { const gr = cx.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#0b1c33'); gr.addColorStop(1, '#071222'); cx.fillStyle = gr; cx.fillRect(0, 0, 4, 256); });
    studio.fog = new THREE.Fog(0x071222, 60, 160);
    studio.environment = envCube.texture;
    const grid = canvasTex(512, 512, (cx) => { // one tile = 5 m: 1 m lines and a brighter 5 m line
      cx.fillStyle = '#0d2443'; cx.fillRect(0, 0, 512, 512);
      cx.fillStyle = 'rgba(120,170,230,0.16)';
      for (let i = 1; i < 5; i++) { cx.fillRect(i * 102.4 - 1, 0, 2, 512); cx.fillRect(0, i * 102.4 - 1, 512, 2); }
      cx.fillStyle = 'rgba(120,170,230,0.42)'; cx.fillRect(0, 0, 512, 3); cx.fillRect(0, 0, 3, 512);
    }, true, true);
    grid.repeat.set(48, 48);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(120, 96), new THREE.MeshStandardMaterial({ map: grid, roughness: 0.75, metalness: 0.1 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    grid.offset.set(0.5, 0.5); // grid lines through the origin
    S.studioHemi = new THREE.HemisphereLight(0x9fc0ff, 0x1a2436, 1.2);
    S.key = new THREE.DirectionalLight(0xfff2e0, 2.6);
    S.key.castShadow = Settings.high;
    S.key.shadow.mapSize.set(2048, 2048);
    S.key.shadow.bias = -0.0004; S.key.shadow.normalBias = 0.02;
    S.rim = new THREE.DirectionalLight(0x8fb8ff, 1.6);
    S.design = new THREE.Group();
    studio.add(floor, S.studioHemi, S.key, S.key.target, S.rim, S.design);
    S.bd = { vm: null, parts: null, kind: '', key: [], att: [], anim: false };
    S.studioEnv = [new THREE.Color(0.32, 0.4, 0.55), new THREE.Color(0.08, 0.12, 0.2), new THREE.Color(0.02, 0.04, 0.08)]; // (its sky, for reflections)
  }

  // ------------------------------------------------------------------ per frame: flight
  const camAbs = { x: 0, y: 0, z: 0 };
  const viewQ = quat(); // sim -> view
  // the flight camera orbits the focus: `follow` tracks the craft's heading, yaw/pitch are the player's offset
  const fc = { yaw: 0.5, pitch: 0.16, ty: 0.5, tp: 0.16, follow: 0, vessel: null, kind: 'rocket' }, bc = { yaw: 0.5, pitch: 0.16, ty: 0.5, tp: 0.16, auto: true };
  const vessels = new Map();
  const envV = {}, envC = {};
  const zen = [0, 0, 0], hor = [0, 0, 0], ZEN0 = C('#03050b'), HOR0 = C('#04060d'), SUNSET = C('#ff8a4a');

  // Light and sky at a point (the 2D World.environment, with depth taken into account).
  function envAt(b, rx, ry, rz, ax, ay, out) {
    const r = Math.hypot(rx, ry, rz) || 1, sl = Math.hypot(ax, ay) || 1;
    out.b = b; out.ux = rx / r; out.uy = ry / r; out.uz = rz / r; out.sx = -ax / sl; out.sy = -ay / sl; out.r = r;
    const elev = out.ux * out.sx + out.uy * out.sy;
    out.elev = elev; out.alt = r - b.radius;
    out.atmo = b.atmoHeight ? clamp(1 - out.alt / b.atmoHeight, 0, 1) : 0;
    let night = 0;
    if (!b.star) {
      if (out.alt < b.radius * 0.3) night = 1 - smoothstep(-0.18, 0.06, elev);
      const along = rx * out.sx + ry * out.sy;
      if (along < 0) night = Math.max(night, 1 - smoothstep(b.radius * 0.97, b.radius * 1.05, Math.hypot(rx - along * out.sx, ry - along * out.sy, rz)));
    }
    out.night = night; out.day = 1 - night;
    out.sunset = out.atmo * clamp(1 - Math.abs(elev - 0.03) / 0.28, 0, 1);
    return out;
  }
  const fogCs = new Map(); // a hazy world's fog colour (sRGB 0..255)
  const fogOf = (b) => { let c = fogCs.get(b); if (!c) fogCs.set(b, (c = b.colors.fog.split(',').map((q) => +q))); return c; };
  function skyColors(e) {
    const b = e.b, a = e.atmo;
    mixC(ZEN0, C(b.colors.sky || '#03050b'), Math.pow(a, 0.7) * (0.1 + 0.9 * e.day), zen);
    mixC(HOR0, C(b.colors.horizon || '#03050b'), Math.pow(a, 0.45) * (0.14 + 0.86 * e.day), hor);
    if (e.sunset > 0) mixC(hor, SUNSET, e.sunset * 0.75, hor);
  }
  // turn between the sim's axes and the view's (local up = +Y)
  const toView = (x, y, z, out) => qrot(viewQ, x, y, z, out);
  const toSim = (x, y, z, out) => qunrot(viewQ, x, y, z, out);
  const T3 = v3(), LOC = {}, CAM_A = v3(), CAM_B = v3();
  // Default camera offsets: beside a rocket (as in the blueprint), behind anything that flies or drives.
  const CAM0 = { rocket: [0.5, 0.16], plane: [0, 0.2], heli: [0.25, 0.22], car: [0, 0.22], tank: [0, 0.18], drone: [0, 0.25] };
  // (the big update) The player's aircraft destroyed and falling (a hulk: the pilot knocked out, shot down): the follow
  // camera eases back to 1.4x its distance over the first second, the spiral and the trail in view, and holds there
  // until it hits. From the death's time (Flight.diedAt), else from the first frame it saw the fall.
  function deathEase(F, v) {
    if (!(F.destroyed && v === F.active && isAirKind(v.kind) && v.hulk != null && !v.dead)) { fc.died = null; return 1; }
    if (fc.died == null) fc.died = Number.isFinite(F.diedAt) && F.diedAt <= F.time ? F.diedAt : F.time;
    return 1 + 0.4 * clamp(F.time - fc.died, 0, 1);
  }
  function followCam(v, dt, snap) {
    if (!v || !v.parts.length || v.dead) return;
    if (fc.vessel !== v) {
      if (fc.kind !== v.kind || !fc.vessel) { const d = CAM0[v.kind] || CAM0.rocket; fc.ty = fc.yaw = d[0]; fc.tp = fc.pitch = d[1]; }
      fc.vessel = v; fc.kind = v.kind; snap = true;
    }
    // rockets: look from the side the blueprint faces (part +z); others: from behind the nose
    const P = v.pilot, a = v.kind === 'rocket' ? v.axis(0, 0, 1, T3) : v.axis(-P.F.x, -P.F.y, -P.F.z, T3);
    toView(a.x, a.y, a.z, a);
    const h = Math.hypot(a.x, a.z);
    if (h < 0.25) return;
    const want = Math.atan2(a.x, a.z);
    fc.follow += wrapAngle(want - fc.follow) * (snap ? 1 : (1 - Math.exp(-dt * 2.2)) * Math.min(1, (h - 0.25) * 4));
  }

  // What the aim camera turns about (sim, from the body's centre): 1.4 m over the top of the main gun's turret ring (its
  // outermost), else over the hull's top. Over and across it rides with the hull; up and down it doesn't pitch with it,
  // so the view stays steady as the hull rocks on its springs.
  const TANH50 = Math.tan((50 * Math.PI) / 360), PIV = v3(), RAYT = v3(), AWE = v3(), AW0 = { x: 0, y: 0, z: 0 };
  // The aim camera's eye (sim, from the body's centre), before it is kept out of the ground: the gunner's sight (sight),
  // else dist behind the pivot along D and 1 m up, so the third-person line of sight runs through 1 m over the pivot
  function aimEye(v, sight, D, dist, out) {
    if (sight) return Aim.sightPoint(v, out);
    const r0 = Math.hypot(v.x, v.y, v.z) || 1, ux = v.x / r0, uy = v.y / r0, uz = v.z / r0;
    aimPivot(v, out);
    out.x += -D.x * dist + ux; out.y += -D.y * dist + uy; out.z += -D.z * dist + uz;
    return out;
  }
  // (how far behind the pivot: the aim camera's zoom; [WP2] a ship's reaches back 1.2 of her length, up to 200 m, so
  // her own superstructure and the sea round her stay in view)
  const aimDist = (F, v) => { const z = (H / 2) / F.scale / TANH50; if (!v || !isSea(v.kind)) return clamp(z, 7, 30); return clamp(z, 7, typeof Ship !== 'undefined' ? Ship.aimFar(v) : 30); }; // ([WP12] Ship.aimFar: the same reach, Flight.zoomBy's too)
  // [WP12] a ship's bridge eye at (x, y, z): over the ground and the carriers as camFloor has it, and over the drawn sea
  // where it is (Ship.seaAt: the swell's own wave there, while the swell is drawn), SHIP.CAM.sea m
  const BE = v3();
  function bridgeFloor(F, b, x, y, z, r3) {
    const ca = Math.atan2(y, x), gz = Math.asin(clamp(z / r3, -1, 1)) * b.radius;
    BE.x = x; BE.y = y; BE.z = z;
    const sea = b === EARTH && SWL.on ? Ship.seaAt(b, BE, F) : 0;
    return b.radius + Math.max(groundAt(b, ca, gz), b === EARTH ? shipTop(ca, gz) : -Infinity, sea > -Infinity ? sea : 0) + SHIP.CAM.sea;
  }
  // [WP12] A ship's aim camera handing over to the follow camera (she is lost, or her guns gone) without a cut: the eye
  // swung round her from where the aim camera stood to where the follow camera stands (its bearing round her up turned
  // the shorter way, its height and distance eased) and the view from along the aim to her middle, over SHIP.CAM.ease s
  // of the flight's time, up to twice that for a swing half way round (paused, it waits); both framed from her size
  // (Ship.aimFar, Ship.chaseFar: farther on a phone in portrait), so neither jumps. Fed every frame with the camera's
  // place (sim, from the focus) and mode; returns { x, y, z, lx, ly, lz } (the eye and where it looks, from the focus)
  // while easing, else null. Ships only: any other craft returns null at the first test.
  const SE = { v: null, frame: -1, t: -1, t0: 0, T: 1, sg: 1, ax: 0, ay: 0, az: 0, dx: 0, dy: 0, dz: 0, out: { x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0 } };
  function shipEase(F, v, b, AC, other, D, fx, fy, fz, x, y, z) {
    if (!isSea(v.kind) || v !== F.active || typeof SHIP === 'undefined') { SE.v = null; return null; }
    if (AC) { SE.v = v; SE.frame = frameNo; SE.t = -1; SE.ax = x; SE.ay = y; SE.az = z; SE.dx = D.x; SE.dy = D.y; SE.dz = D.z; return null; }
    if (other || SE.v !== v) { SE.v = null; return null; }
    // (her up at the focus; each end's height over her and its level part, and the turn between them round her up)
    const fr = Math.hypot(fx, fy, fz) || 1, kx = fx / fr, ky = fy / fr, kz = fz / fr;
    const av = SE.ax * kx + SE.ay * ky + SE.az * kz, ahx = SE.ax - kx * av, ahy = SE.ay - ky * av, ahz = SE.az - kz * av, ah = Math.hypot(ahx, ahy, ahz);
    const bv = x * kx + y * ky + z * kz, bhx = x - kx * bv, bhy = y - ky * bv, bhz = z - kz * bv, bh = Math.hypot(bhx, bhy, bhz);
    if (ah < 1e-3 || bh < 1e-3) { SE.v = null; return null; } // (one end straight over her: nothing to swing round)
    let th = Math.atan2(kx * (ahy * bhz - ahz * bhy) + ky * (ahz * bhx - ahx * bhz) + kz * (ahx * bhy - ahy * bhx), ahx * bhx + ahy * bhy + ahz * bhz);
    if (SE.t >= 0 && th * SE.sg < -Math.PI / 2) th += 2 * Math.PI * SE.sg; // (the way it set out, should the far end drift past half way round)
    if (SE.t < 0) { // (the aim camera's last frame was the one before, and it gave way as she was lost or her guns went: the
      // player's own step out of the aim view stays a cut, the follow camera answering the drag at once)
      if (SE.frame !== frameNo - 1 || !(F.destroyed || v.fate || !(v.aimed && v.aimed.length))) { SE.v = null; return null; }
      SE.t0 = F.time; SE.T = SHIP.CAM.ease * (1 + Math.abs(th) / Math.PI); SE.sg = th < 0 ? -1 : 1;
    }
    SE.t = Math.max(0, F.time - SE.t0); SE.frame = frameNo;
    const T = SE.T;
    if (SE.t >= T) { SE.v = null; return null; }
    // (the aim's level way turned by e of the turn, at the eased level distance and height)
    const e = smoothstep(0, T, SE.t), c = Math.cos(th * e), sn = Math.sin(th * e), ux = ahx / ah, uy = ahy / ah, uz = ahz / ah;
    const rx = ux * c + (ky * uz - kz * uy) * sn, ry = uy * c + (kz * ux - kx * uz) * sn, rz = uz * c + (kx * uy - ky * ux) * sn, hl = lerp(ah, bh, e), vl = lerp(av, bv, e), O = SE.out;
    O.x = rx * hl + kx * vl; O.y = ry * hl + ky * vl; O.z = rz * hl + kz * vl;
    // (kept over the sea and the ground as both ends were)
    const r = Math.hypot(fx + O.x, fy + O.y, fz + O.z), need = camFloor(b, fx + O.x, fy + O.y, fz + O.z, r, 2);
    if (r < need) { const k = need / r; O.x = (fx + O.x) * k - fx; O.y = (fy + O.y) * k - fy; O.z = (fz + O.z) * k - fz; }
    // (where it looks: from a point along the aim as far out as the eye stood, to her middle)
    const da = Math.hypot(SE.ax, SE.ay, SE.az);
    O.lx = (SE.ax + SE.dx * da) * (1 - e); O.ly = (SE.ay + SE.dy * da) * (1 - e); O.lz = (SE.az + SE.dz * da) * (1 - e);
    return O;
  }
  // how far from the body's centre a camera at (x, y, z), r3 out, must stay: lift over the drawn ground and the carriers
  function camFloor(b, x, y, z, r3, lift) {
    const ca = Math.atan2(y, x), gz = Math.asin(clamp(z / r3, -1, 1)) * b.radius;
    return b.radius + (b === EARTH ? Math.max(groundAt(b, ca, gz), shipTop(ca, gz), SWL.on ? SWL.amax : 0) : groundAt(b, ca, gz)) + lift; // ([WP2] over the swell's highest crest while it is drawn)
  }
  // A drone's camera (the big update): the eye on its camera part's front face (+x, 2 cm out), from the body's centre, and
  // the way it looks (D) and its up (U), in the sim. FPV: tilted up by the camera's tilt and rolling with the drone (or, with
  // Settings → Drone view's level horizon, its up the local vertical); a bomb selected, it looks 70° down at the drop. A
  // gimbal: along the heading, level, then turned by Flight.gim (yaw ±170°, pitch −85..+20°); its up the local vertical.
  const FPE = v3(), FPD = v3(), FPU = v3(), FPT = v3();
  function fpvEye(F, v, E, Dv, U) {
    const cp = v.dr.cam, c = cp.def.drone.cam, R0 = partRect(cp), e = v.toWorld(R0.r + 0.02, (R0.b + R0.t) / 2, partZ(cp));
    E.x = e.x; E.y = e.y; E.z = e.z;
    const r = Math.hypot(v.x, v.y, v.z) || 1, ux = v.x / r, uy = v.y / r, uz = v.z / r;
    if (c.gimbal) {
      const f = v.axis(1, 0, 0, FPT), k = f.x * ux + f.y * uy + f.z * uz;
      let fx = f.x - ux * k, fy = f.y - uy * k, fz = f.z - uz * k;
      const l = Math.hypot(fx, fy, fz);
      if (l < 1e-6) { fx = -uy; fy = ux; fz = 0; } // (straight up or down: any level way)
      const L = Math.hypot(fx, fy, fz) || 1; fx /= L; fy /= L; fz /= L;
      const rx = fy * uz - fz * uy, ry = fz * ux - fx * uz, rz = fx * uy - fy * ux; // (the level right)
      const G = F.gim || { yaw: 0, pitch: 0 }, cy = Math.cos(G.yaw), sy = Math.sin(G.yaw), cpi = Math.cos(G.pitch), spi = Math.sin(G.pitch);
      const hx = fx * cy + rx * sy, hy = fy * cy + ry * sy, hz = fz * cy + rz * sy; // (yaw: + to the right)
      Dv.x = hx * cpi + ux * spi; Dv.y = hy * cpi + uy * spi; Dv.z = hz * cpi + uz * spi;
      U.x = ux; U.y = uy; U.z = uz;
      return;
    }
    const sys = typeof Combat !== 'undefined' ? Combat.systems(v)[v.wsel] : null, bomb = !!sys && sys.w.kind === 'bomb';
    const t = bomb ? -1.2217 : c.tilt || 0, ct = Math.cos(t), st = Math.sin(t);
    v.axis(ct, st, 0, Dv);
    if (Settings.get('droneView') === 'fpvLevel') { U.x = ux; U.y = uy; U.z = uz; } // (the horizon held level: the OSD draws the bank)
    else v.axis(-st, ct, 0, U);
  }
  // [WP3] (the ships update) a ship's bridge view: the eye 1.2 m over her control part (the wheelhouse), at its fore edge,
  // looking along the bow (+x) and rolling and pitching with her
  function bridgeEye(v, E, Dv, U) {
    const c = v.control, R0 = partRect(c), e = v.toWorld(R0.r, R0.t + 1.2, partZ(c));
    E.x = e.x; E.y = e.y; E.z = e.z;
    v.axis(1, 0, 0, Dv); v.axis(0, 1, 0, U);
  }
  function aimPivot(v, out) {
    let c = v._piv;
    if (!c || v._pivTg !== v.tg) {
      let best = null, g = null;
      for (const p of v.aimed) { const w = p.def.weapon, k = (w && w.cal) || 0; if (!best || k > (((best.def.weapon && best.def.weapon.cal) || 0))) best = p; }
      for (g = best && v.tgOf ? v.tgOf.get(best.id) : null; g && g.parent;) g = g.parent;
      // (P4 play-test) over a tall mast on the turret (an SPAA's radar dish sat on the crosshair): the camera goes up to
      // 0.8 m over the turret's highest part, never lower than 1.4 m over the ring as before
      let top = -Infinity;
      if (g) for (const q of g.members) top = Math.max(top, partRect(q).t);
      c = v._piv = g ? { x: g.c.x, y: g.c.y, z: g.c.z, lift: Math.max(1.4, top - g.c.y - 0.2) } : { x: v.com.x, y: v.bounds.maxY, z: v.com.z || 0, lift: 1.4 };
      v._pivTg = v.tg;
    }
    const r = Math.hypot(v.x, v.y, v.z) || 1, k = c.y - v.com.y + c.lift, w = qrot(v.q, c.x - v.com.x, 0, c.z - (v.com.z || 0), PIV);
    out.x = v.x + w.x + (v.x / r) * k; out.y = v.y + w.y + (v.y / r) * k; out.z = v.z + w.z + (v.z / r) * k;
    return out;
  }
  // calm: paused or under a dialog, drawn a few times a second (App.frame), which isn't a slow frame
  function renderFlight(F, dt, calm) {
    if (!api.ready || !shown || !F || !F.active) return;
    if (mode !== 'flight') { perf.skip = 30; perf.n = 0; } // (into flight: its first frames compile and build, not counted)
    mode = 'flight';
    dt = clamp(dt || 0, 0, 0.1);
    clock += dt; frameNo++;
    applyQuality();
    if (!calm) adaptResolution(dt);
    const v = F.viewVessel || F.active, b = v.body, t = F.time, bp = bodyPos(b, t), R = b.radius, hi = Settings.high; // (multiplayer: the player we watch)
    camAbs.x = F.camAbs.x; camAbs.y = F.camAbs.y; camAbs.z = F.camAbs.z || 0;
    const fq = F.viewQ || quat();
    viewQ.w = fq.w; viewQ.x = fq.x; viewQ.y = fq.y; viewQ.z = fq.z;
    spaceWorld.quaternion.set(viewQ.x, viewQ.y, viewQ.z, viewQ.w); localWorld.quaternion.copy(spaceWorld.quaternion);
    const vx = camAbs.x - bp.x, vy = camAbs.y - bp.y, vz = camAbs.z; // the focus, relative to the body

    // ---- camera: orbit around the craft, following its heading; never below the ground. Aiming a ground vehicle's guns
    // (F.aimCam): behind and over its turret looking along the aim, the crosshair in the middle (or at the gunner's sight)
    // (the big update's drones) The impact view first: a warhead gone off, the camera hanging behind where it hit for 1.5 s
    // (F.impactCam: at and look, from the body's centre), the player already back in the tank
    const IM = F.impactCam && F.time < F.impactCam.until ? F.impactCam : null;
    const AC = !IM && !!(F.aimCam && F.aimDir && v === F.active && v.aimed && v.aimed.length), D = F.aimDir;
    // (a plane in Aim, the mouse aim, PR #40: behind the craft and a little over it, looking a moment behind the circle
    // (flyCamDir, Flight.flyCamEase), the view's up the circle's, so a loop goes over the top; the zoom is the follow
    // camera's)
    const FA = !IM && !AC && !!(F.flyAim && F.flyCamDir && v === F.active), PD = F.flyCamDir, PU = F.flyCamUp;
    // (the big update) a drone's first-person view (F.fpv): from its camera part, looking along it (FPV: tilted up, rolling
    // with the drone, or with the horizon held level; a gimbal: along the heading, level, turned and zoomed by the player)
    const FP = !IM && !AC && !FA && (!!(F.fpv && v === F.active && v.kind === 'drone' && v.dr && v.dr.cam && !F.destroyed)
      || !!(F.bridge && v === F.active && v.sh && !F.destroyed && v.control)); // [WP3] (the ships update: a ship's bridge view, bridgeEye)
    if (FP ? FOV !== S.fpvFov && S.fpvFov > 0 : !S.sightOn && FOV !== 50) setFov(FP ? S.fpvFov : 50); // (the drone's camera's field of view, kept across the map's and the hangar's 50°)
    let dist, rx, ry, rz;
    if (IM) {
      dist = 0.3; rx = IM.at.x; ry = IM.at.y; rz = IM.at.z;
      fc.vessel = null;
    } else if (FP) {
      dist = 0.3;
      if (v.kind === 'drone') fpvEye(F, v, FPE, FPD, FPU); else bridgeEye(v, FPE, FPD, FPU); // [WP3]
      rx = FPE.x; ry = FPE.y; rz = FPE.z; S.fpvAt = frameNo;
      fc.vessel = null;
    } else if (AC) {
      dist = aimDist(F, v);
      aimEye(v, S.sightOn, D, dist, T3);
      rx = T3.x; ry = T3.y; rz = T3.z;
      fc.vessel = null; // (the follow camera starts afresh after aiming)
    } else if (FA) {
      dist = (H / 2) / F.scale / TANH;
      rx = vx - PD.x * dist + PU.x * dist * 0.2; ry = vy - PD.y * dist + PU.y * dist * 0.2; rz = vz - PD.z * dist + PU.z * dist * 0.2;
      fc.vessel = null;
    } else {
      followCam(v, dt, false);
      const s = 1 - Math.exp(-dt * 14);
      fc.yaw += (fc.ty - fc.yaw) * s; fc.pitch += (fc.tp - fc.pitch) * s;
      dist = ((H / 2) / F.scale / TANH) * deathEase(F, v);
      const cp = Math.cos(fc.pitch), yaw = fc.follow + fc.yaw;
      toSim(dist * Math.sin(yaw) * cp, dist * Math.sin(fc.pitch), dist * Math.cos(yaw) * cp, T3);
      rx = vx + T3.x; ry = vy + T3.y; rz = vz + T3.z;
    }
    let r3 = Math.hypot(rx, ry, rz), camAlt = r3 - R;
    // near the surface: a terrain patch around the craft
    const near = !b.star && camAlt < Math.max(60000, 0.35 * R);
    updatePatch(F, b, near, Math.max(camAlt, 1), dist);
    updateArena(F, b, v);
    updateNear(F, b, v); // (and then the patch waiting for its seams goes up: seamSync)
    if (!b.star) {
      const brg = FP && v.kind !== 'drone' && typeof Ship !== 'undefined'; // [WP12] (a ship's bridge view: over the wave at the eye, not the highest crest anywhere, and out of her own parts)
      const need = brg ? bridgeFloor(F, b, rx, ry, rz, r3) : camFloor(b, rx, ry, rz, r3, (AC && S.sightOn) || FP || IM ? 0.3 : 2); // (and out of the carriers; a gunner's sight, a drone's camera may sit low)
      if (r3 < need) { const k = need / r3; rx *= k; ry *= k; rz *= k; r3 = need; camAlt = r3 - R; }
      if (brg) {
        BE.x = rx; BE.y = ry; BE.z = rz;
        if (Ship.eyeOut(v, BE, BE)) { rx = BE.x; ry = BE.y; rz = BE.z; r3 = Math.hypot(rx, ry, rz); camAlt = r3 - R; }
        const E = S.fpE || (S.fpE = v3()); E.x = rx; E.y = ry; E.z = rz; // (where the eye ended up: the tests')
      }
    }
    const EZ = shipEase(F, v, b, AC, FP || FA || !!IM, D, vx, vy, vz, rx - vx, ry - vy, rz - vz); // [WP12] (a ship's aim camera eased into the follow camera; EZ: SB is the shadow box's)
    if (EZ) { rx = vx + EZ.x; ry = vy + EZ.y; rz = vz + EZ.z; r3 = Math.hypot(rx, ry, rz); camAlt = r3 - R; }
    toView(rx - vx, ry - vy, rz - vz, T3);
    camera.position.set(T3.x, T3.y, T3.z);
    camera.up.set(0, 1, 0);
    if (EZ) { toView(EZ.lx, EZ.ly, EZ.lz, T3); camera.lookAt(T3.x, T3.y, T3.z); }
    else if (IM) { toView(IM.look.x - rx, IM.look.y - ry, IM.look.z - rz, T3); camera.lookAt(camera.position.x + T3.x, camera.position.y + T3.y, camera.position.z + T3.z); }
    else if (FP) { toView(FPU.x, FPU.y, FPU.z, T3); camera.up.set(T3.x, T3.y, T3.z); toView(FPD.x, FPD.y, FPD.z, T3); camera.lookAt(camera.position.x + T3.x, camera.position.y + T3.y, camera.position.z + T3.z); }
    else if (AC) { toView(D.x, D.y, D.z, T3); camera.lookAt(camera.position.x + T3.x, camera.position.y + T3.y, camera.position.z + T3.z); }
    else if (FA) { toView(PU.x, PU.y, PU.z, T3); camera.up.set(T3.x, T3.y, T3.z); toView(PD.x, PD.y, PD.z, T3); camera.lookAt(camera.position.x + T3.x, camera.position.y + T3.y, camera.position.z + T3.z); }
    else camera.lookAt(0, 0, 0);
    const sh = flutterShake(F, v, clock); // (a fluttering wing shakes the view)
    if (sh) { camera.rotateX(sh.y * 0.012); camera.rotateY(sh.x * 0.012); }
    camera.updateMatrixWorld();
    const cax = camAbs.x + rx - vx, cay = camAbs.y + ry - vy;

    // ---- light and sky
    envAt(b, rx, ry, rz, cax, cay, envC);
    envAt(b, vx, vy, vz, camAbs.x, camAbs.y, envV);
    skyColors(envC);
    const U = S.skyU;
    setCol3(U.uZen.value, zen); setCol3(U.uHor.value, hor);
    toView(envC.ux, envC.uy, envC.uz, T3); U.uUp.value.set(T3.x, T3.y, T3.z).normalize();
    toView(envC.sx, envC.sy, 0, T3); U.uSun.value.set(T3.x, T3.y, T3.z);
    U.uDip.value = envC.alt > 0 && !b.star ? Math.acos(clamp(R / (R + envC.alt), -1, 1)) : 0;
    U.uSunsetK.value = envC.sunset * 0.8;
    U.uGlare.value = envC.day * (0.25 + 0.75 * envC.atmo) * (b.star ? 0 : 1);
    cirrus(F, b, U, envC);
    S.sky.position.copy(camera.position); S.haze.position.copy(camera.position);
    S.haze.material.uniforms.uAlpha.value = envC.atmo > 0 ? clamp(Math.pow(envC.atmo, 0.6) * (0.25 + 0.6 * envC.day), 0, 0.85) : 0;
    S.haze.visible = S.haze.material.uniforms.uAlpha.value > 0.003;
    const starA = clamp(1 - lum(zen) * 3.2, 0, 1);
    S.starU.uAlpha.value = starA; S.bandU.uAlpha.value = starA;
    S.starU.uPx.value = Math.min(DPR, 2) * (H > 1400 ? 1.4 : 1);
    S.stars.visible = S.band.visible = starA > 0.02;
    toSim(camera.position.x, camera.position.y, camera.position.z, T3);
    S.stars.position.set(T3.x, T3.y, T3.z); S.band.position.copy(S.stars.position);
    // the Sun as a light: leaning out of the ecliptic by TILT (see top)
    const sx = envV.sx, sy = envV.sy, cT = Math.cos(TILT), sT = Math.sin(TILT);
    toView(sx * cT, sy * cT, sT, T3);
    const sunDir = V2.set(T3.x, T3.y, T3.z);
    S.sunV.copy(sunDir); // (V2 is a shared temporary: syncCombat and the scenery's builder overwrite it before the shadows below. Read S.sunV)
    S.sunS.position.copy(S.sunV); S.sunS.target.position.set(0, 0, 0);
    S.ambS.intensity = 0.03 + 0.05 * envC.atmo;

    // ---- planets, Sun, far layer; the haze dome only where it can show: over stars or anything else out there (never
    // under the ground), or over just our planet's rim between the ground and the sky
    const far = updateBodies(F, b, envC, dist), cut = S.cut, hk = S.haze.material.uniforms.uKeep.value;
    if (S.stars.visible || far === 2) hk.set(-2, cut ? cut.cosC : 2);
    else if (far === 1) hk.set(cut ? cut.cosH : -2, cut ? cut.cosC : 2);
    else S.haze.visible = false;

    // ---- local light: sun, sky, engine glow, fog
    const day = envV.day, atm = envV.atmo, hz = b.haze ? smoothstep(0, 1, Math.sqrt(airDensity(b, Math.max(envV.alt, 0)) / b.rho0)) : 0;
    const warm = envV.sunset;
    terr.nightU.value = envV.night * 0.8; // city glow on the ground (the buildings carry their own lights)
    S.cityU.uAlpha.value = envV.night * 1.3;
    S.sun.intensity = 3.1 * day * (1 - 0.55 * hz) * (b.star ? 1.6 : 1);
    S.sun.color.setRGB(1, lerp(0.97, 0.72, warm), lerp(0.92, 0.5, warm));
    S.sun.position.copy(S.sunV).multiplyScalar(100); S.sun.target.position.set(0, 0, 0);
    const skyAvg = mixC(zen, hor, 0.5, T1), grd = C(b.colors.ground || '#333333');
    const amb = atm > 0 ? (0.35 + 1.1 * atm) * (0.18 + 0.82 * day) : 0.12 + 0.2 * day * smoothstep(R * 0.5, 0, envV.alt);
    setCol3(S.hemi.color, mixC(skyAvg, [200, 210, 225], atm > 0 ? 0.25 : 0.6, T2));
    setCol3(S.hemi.groundColor, grd, 0.25 + 0.75 * day);
    S.hemi.intensity = amb * 1.6;
    // the haze (patchFog): on Earth a height fog, its extinction 6e-5/m at the camera thinning by e every HAZE_H up (fogH),
    // elsewhere today's 50 % distances (×0.9407: the shaping's 1.5 for the old square) with no height falloff. Its colour
    // is the sky's at the horizon (SKY_FS at el = 0: the band over uHor), a hazy world's today's mix; the sunset side and
    // the aureole ride in FOGX (the sky's own Sun, so the two meet without a seam in any direction)
    const alt = Math.max(0, camAlt), rhoF = b.atmoHeight ? airDensity(b, alt * 0.5) : 0, rr = rhoF > 0 ? Math.sqrt(rhoF / b.rho0) : 0;
    localScene.fog.density = (!rr ? 0 : b === EARTH ? 6e-5 * Math.exp(-alt / HAZE_H) : (b.haze ? 3.01e-4 : b === MARS ? 5.64e-5 : 2.26e-5) * rr) * api.bench.fogK;
    FOGX.h[0] = b === EARTH ? 1 / HAZE_H : 0; FOGX.h[1] = b === EARTH ? 0.8 / (2 * R) : 0;
    const g = U.uGlare.value, fl = S.fogLin;
    if (b.haze) setCol3(fl, mixC(hor, fogOf(b), 0.6, T1));
    else { fl.copy(U.uHor.value).multiplyScalar(1 + 0.08 * g); fl.r += 0.01 * g; fl.g += 0.01 * g; fl.b += 0.01 * g; }
    // flying through a cloud: the murk is a veil over the whole view in the cloud's own light (updateClouds: S.murk), not a
    // thicker haze (which greyed out the ground for kilometres while the sky and the clouds round about stayed sharp)
    const ins = b.haze ? 0 : 1, sk = U.uSunsetK.value, sc0 = U.uSunset.value, gw = U.uGlow.value;
    V1.copy(U.uSun.value).transformDirection(camera.matrixWorldInverse);
    FOGX.sun[0] = V1.x; FOGX.sun[1] = V1.y; FOGX.sun[2] = V1.z; FOGX.sun[3] = sk * 0.98 * ins; // (0.98: SKY_FS's 1 − smoothstep(−0.05, 0.55, el) at el = 0)
    const fu = S.fogUp.set(0, 1, 0).transformDirection(camera.matrixWorldInverse);
    V1.addScaledVector(fu, -V1.dot(fu)); const hl = V1.length(); if (hl > 1e-4) V1.multiplyScalar(1 / hl); else V1.set(0, 0, 0); // (the Sun along the ground: none overhead, az 0.5 all round as the sky has it)
    FOGX.sunH[0] = V1.x; FOGX.sunH[1] = V1.y; FOGX.sunH[2] = V1.z;
    FOGX.sunset[0] = sc0.r; FOGX.sunset[1] = sc0.g; FOGX.sunset[2] = sc0.b;
    FOGX.glow[0] = (gw.r * g * 0.1 + sc0.r * sk * 0.35) * ins; FOGX.glow[1] = (gw.g * g * 0.1 + sc0.g * sk * 0.35) * ins; FOGX.glow[2] = (gw.b * g * 0.1 + sc0.b * sk * 0.35) * ins;
    FOGX.lin[0] = fl.r; FOGX.lin[1] = fl.g; FOGX.lin[2] = fl.b;
    localScene.fog.color.copy(fl); // (three's fogColor: unused by the haze, kept for readers)
    const eS = S.envS, eG = S.envG;
    setCol3(eS, zen); setCol3(eG, grd, 0.4 * day);
    updateEnv(U.uHor.value, S.envH.copy(U.uHor.value).lerp(eS, 0.5), eG, S.sunV, day * (1 - hz), null);
    envUni.uZen.value.copy(eS);

    // ---- surface things
    updateSpaceCentre(F, b, envV, dist);
    updateScenery(F, b, near, dist);
    updateProps(F, b);
    updateClouds(F, b, camAlt);
    updateSwell(F, b, rx, ry, rz, camAlt); // [WP2] (the swell and the wakes round a ship: nothing without one)

    // ---- vessels, engine glow, plasma, vapour cone, particles
    syncVessels(F, dt, dist);
    vaporCone(F, dt);
    updateParticles(F, envV);
    syncCombat(F);
    updateStreaks(F);
    updateRings(F);

    // ---- shadows: a box round what the camera looks at. Never smaller than the box fitted round the craft (2.5 of its
    // length, 25 m at least: a Jumbo's stays 175 m); grown with the camera's distance up to 60 m (50 m at least round a
    // ground vehicle, its turret's camera too), pushed into the view by what it grew, so the craft stays inside and the
    // shadows reach as far as the view does; the gunner's sight keeps the tight box. Its centre is snapped to whole shadow-map texels against a
    // point fixed to the ground (the terrain patch's), so shadow edges don't swim as the craft moves. The depth bias
    // keeps 8 cm whatever the box (today's at 25 m), the normal bias grows with the texel
    if (S.sun.castShadow) {
      const ext = v.parts.length ? Math.max(v.bounds.maxX - v.bounds.minX, v.bounds.maxY - v.bounds.minY) : 10;
      const tight = Math.max(25, ext * 2.5), want = AC && S.sightOn ? 0 : Math.max(dist * 1.1, isGround(v.kind) || FP ? 50 : 0); // (a drone's camera: as a ground vehicle's, the ground ahead)
      const half = Math.max(tight, Math.min(60, want)), sc = S.sun.shadow.camera, e = camera.matrixWorld.elements;
      SB.f.set(-e[8], 0, -e[10]); // (the view's line along the ground: the scene's y is up at the focus)
      if (SB.f.lengthSq() > 1e-6) SB.f.normalize();
      SB.c.copy(SB.f).multiplyScalar(0.5 * (half - tight));
      // the box's axes as the shadow camera will hold them (three's own lookAt, from the Sun to the target): the snap
      // below, and the city's shadow stand-ins, which hold what it can reach
      M1.lookAt(S.sunV, SB.o, sc.up).extractBasis(SB.x, SB.y, SB.z);
      if (patch.active) {
        const tx = (2 * half) / S.sun.shadow.mapSize.x;
        SB.a.copy(patch.frame.position).applyQuaternion(localWorld.quaternion);
        const dx = SB.c.dot(SB.x) - SB.a.dot(SB.x), dy = SB.c.dot(SB.y) - SB.a.dot(SB.y);
        SB.c.addScaledVector(SB.x, Math.round(dx / tx) * tx - dx).addScaledVector(SB.y, Math.round(dy / tx) * tx - dy);
      }
      if (sc.right !== half) {
        sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half; sc.near = 0.5; sc.far = half * 8; sc.updateProjectionMatrix();
        S.sun.shadow.bias = -0.01 / half;
        S.sun.shadow.normalBias = 0.03 * Math.max(1, half / 25);
      }
      S.sun.target.position.copy(SB.c); S.sun.position.copy(SB.c).addScaledVector(SB.z, half * 4);
      SB.half = half;
    }
    shadowProxies(S.scen[0]);
    S.glowU.uScale.value = (H * renderer.getPixelRatio()) / (2 * TANH);
    S.cityU.uScale.value = S.glowU.uScale.value;
    S.dotU.uScale.value = S.glowU.uScale.value;

    runJobs(hi ? 4 : 2.5);
    renderer.setRenderTarget(null);
    renderer.clear();
    if (!api.skipDraw) renderer.render(spaceScene, camera);
    renderer.clearDepth();
    // at night and in eclipse the Sun lights nothing, so its shadow map would be drawn for nothing: the last one stays
    renderer.shadowMap.autoUpdate = S.sun.intensity > 0 || !S.sun.shadow.map;
    // flight's shadow filter: three's PCF type, its branch patched to 4 taps and a faded edge (patchShadow)
    if (PATCHED.shadow) renderer.shadowMap.type = THREE.PCFShadowMap;
    nearCull(); // (the near ground's tiles in view)
    if (api.bench.ground === false || api.bench.water === false || api.bench.oldWater || api.bench.oldSea || S.wBench) benchWater(); // (measuring only)
    if (!api.skipDraw) renderer.render(localScene, camera);
    if (PX.warm > 0 && PX.set && renderer.shadowMap.autoUpdate && !api.skipDraw && --PX.warm === 0) { // (drawn with the stand-ins on show: their programs compiled, shadowProxies)
      for (const [, px] of PX.set.casts) px.visible = px.nSh > 0;
    }
    renderer.shadowMap.autoUpdate = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; // (the hangar's)
    if (S.warm > 0 && !api.skipDraw) S.warm--; // (a frame drawn: the warm-up's programs compiled in it, init)
    // the water's ripples drift (about 1 m/s) on real frame time: still while paused (and in the bench), never boiling
    // under time warp
    const wt = (S.waterT += F.paused ? 0 : dt);
    S.waterN.offset.set((wt * 0.02) % 1, (wt * 0.012) % 1);
    S.waveB.value.set((-wt * 0.035) % 1, (wt * 0.02) % 1);
  }

  // Returns what of the far layer besides the sky is in view (within a margin): 2 another body, a glow, an atmosphere,
  // a cloud deck or a dot; 1 only the planet we're at; 0 nothing. (Elsewhere the haze dome is drawn over sky of its own
  // colour, which leaves the picture as it was.) S.cut: what of our planet the ground hides (groundCut).
  function updateBodies(F, cur, env, dist) {
    camera.updateMatrixWorld();
    const t = F.time, pxPerRad = H / (2 * TANH), dots = S.dots.geometry.attributes, mpp = 8 / pxPerRad; // (an 8 px margin)
    const sunAbs = bodyPos(SUN, t), camSim = toSim(camera.position.x, camera.position.y, camera.position.z, CAM_B);
    FRU.setFromProjectionMatrix(PV.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let seen = 0;
    for (let k = 0; k < bodies.length; k++) {
      const e = bodies[k], b = e.b, p = bodyPos(b, t), x = p.x - camAbs.x, y = p.y - camAbs.y, z = -camAbs.z;
      const cx = x - camSim.x, cy = y - camSim.y, cz = z - camSim.z, d = Math.hypot(cx, cy, cz);
      const pr = (b.radius / Math.max(d, 1)) * pxPerRad;
      e.mesh.position.set(x, y, z);
      e.mesh.visible = pr > 0.6;
      if (b === cur) { // the planet under us: none of it is drawn where the ground is sure to cover it
        const cut = S.cut = e.mesh.visible ? groundCut(b, -cx, -cy, -cz, d, 3 / pxPerRad) : null;
        if (cut) {
          const c = V1.set(x, y, z).applyQuaternion(spaceWorld.quaternion), nd = S.skyU.uNadir.value.subVectors(c, camera.position).normalize();
          e.clip.normal.copy(nd); e.clip.constant = b.radius * cut.cosTh - nd.dot(c);
        }
        S.skyU.uKeep.value.set(-2, cut ? cut.cosC : 2);
        S.bandU.uCut.value = cut ? cut.cosC : 2;
        if (cut) { const n = S.skyU.uNadir.value; toSim(n.x, n.y, n.z, T3); S.bandU.uNadir.value.set(T3.x, T3.y, T3.z); }
      }
      if (e.clip && (b !== cur || !S.cut)) { e.clip.normal.set(0, 0, 1); e.clip.constant = 1e30; }
      if (!e.ready && !e.queued && pr > 2) { jobs.push(e.job); e.queued = true; } // its maps, once it is more than a dot
      if (!e.ready && e.job && b !== cur) e.job.lazy = pr < 40; // (a disc of a few pixels: no hurry)
      if (e.cloudJob && b === cur) e.cloudJob.lazy = d - b.radius < 3000; // (the deck: from 3 km up)
      if (e.sunV) e.sunV.copy(S.sunS.position).normalize().transformDirection(camera.matrixWorldInverse);
      if (e.glow) {
        e.glow.position.set(x, y, z);
        e.glow.scale.setScalar(Math.max(b.radius * 9, d * 0.09));
      }
      // big on the screen and not yet painted: a quick map at once (its full maps first in the queue, a slice a frame)
      // (the world we are on, within 30 km of its ground: the ground hides all but its rim, so a map an eighth as wide does
      // and its full maps can wait; seen from further off a quarter as wide, its full maps at full speed: from orbit it
      // sharpens over the next seconds instead of freezing the first frame)
      if (!b.star && !e.ready && pr > 40 && e.job) {
        const low = b === cur && d - b.radius < 30000;
        if (!e.lo) finishJob(e.quick || (e.quick = bodyJob(e, low ? 3 : 2)));
        e.job.lazy = low;
        if (!e.queued) { jobs.push(e.job); e.queued = true; }
      }
      // atmosphere glow seen from outside
      if (e.atm) {
        e.atm.position.set(x, y, z);
        e.atm.visible = pr > 2;
        const u = e.atmU;
        u.uCam.value.set(-cx / e.atmR, -cy / e.atmR, -cz / e.atmR);
        const sl = Math.hypot(p.x - sunAbs.x, p.y - sunAbs.y) || 1, cT = Math.cos(TILT);
        u.uSun.value.set(((sunAbs.x - p.x) / sl) * cT, ((sunAbs.y - p.y) / sl) * cT, Math.sin(TILT));
        u.uK.value = (b.haze ? 1.2 : 1) * smoothstep(b.atmoHeight * 0.4, b.atmoHeight * 1.4, d - b.radius);
      }
      if (e.deck) {
        e.deck.position.set(x, y, z);
        const alt = d - b.radius;
        if (b.clouds) {
          e.deck.rotation.z = t * 0.000002; // drifts like the 2D clouds
          e.deckMat.opacity = smoothstep(8000, 14000, alt);
        } else e.deckMat.opacity = smoothstep(e.deckAlt - 6000, e.deckAlt + 4000, alt);
        e.deck.visible = e.deckMat.opacity > 0.01 && pr > 1;
        // near its planet the deck must be drawn with the terrain (which is drawn after the far layer)
        const want = b === cur && patch.active ? localWorld : spaceWorld;
        if (e.deck.parent !== want) want.add(e.deck);
      }
      if (e.atm) {
        const want = b === cur && patch.active ? localWorld : spaceWorld;
        if (e.atm.parent !== want) want.add(e.atm);
      }
      // dot when smaller than a couple of pixels
      dots.position.array[k * 3] = x; dots.position.array[k * 3 + 1] = y; dots.position.array[k * 3 + 2] = z;
      const m = C(b.colors.map), vis = (1 - smoothstep(0.8, 2, pr)) * (b.star ? 3 : 0.9);
      dots.aCol.array[k * 3] = lin(m[0]) * vis; dots.aCol.array[k * 3 + 1] = lin(m[1]) * vis; dots.aCol.array[k * 3 + 2] = lin(m[2]) * vis;
      dots.aSize.array[k] = 0;
      const mg = d * mpp;
      if (b === cur && e.mesh.visible && seen < 1 && inView(x, y, z, b.radius + mg)) seen = 1;
      if (seen < 2 && ((b !== cur && e.mesh.visible && inView(x, y, z, b.radius + mg)) || (e.glow && inView(x, y, z, e.glow.scale.x * 0.71 + mg)) || (vis > 0 && inView(x, y, z, mg))
        || (e.atm && e.atm.visible && e.atm.parent === spaceWorld && inView(x, y, z, e.atmR + mg))
        || (e.deck && e.deck.visible && e.deck.parent === spaceWorld && inView(x, y, z, b.radius + e.deckAlt + mg)))) seen = 2;
    }
    S.dotU.uMin.value = 3 * Math.min(DPR, 2);
    dots.position.needsUpdate = dots.aCol.needsUpdate = dots.aSize.needsUpdate = true;
    const sun = bodies[0];
    // inside an atmosphere the Sun takes the sunset's colour
    sun.sunU.uK.value = 7 * (1 - 0.35 * env.sunset);
    sun.glow.material.color.setRGB(2.2, 1.9 - 0.6 * env.sunset, 1.5 - 0.8 * env.sunset);
    return seen;
  }
  function inView(x, y, z, r) { // a sphere in the far layer's frame, against the camera's frustum
    SPH.center.set(x, y, z).applyQuaternion(spaceWorld.quaternion); SPH.radius = r;
    return FRU.intersectsSphere(SPH);
  }

  // where the focus is over its body: angle around it and depth along the surface
  function focusSpot(F, b) { const bp = bodyPos(b, F.time); return Terrain.locate(b, camAbs.x - bp.x, camAbs.y - bp.y, camAbs.z, LOC); }
  const latK = (z, R) => Math.max(0.2, Math.cos(z / R)); // metres per radian of angle shrink away from the equator
  function updatePatch(F, b, near, camAlt, dist) {
    if (!near) { patch.active = false; patch.frame.visible = false; return; }
    const c = cfgOf(b), R = b.radius, L = focusSpot(F, b), a = L.a, z = L.z;
    const span = Math.min(R * 1.2, Math.sqrt(2 * R * camAlt + camAlt * camAlt) + Math.sqrt(2 * R * Math.max(c.hmax, 50)) + dist * 1.5);
    const moved = Math.hypot(wrapAngle(a - patch.a0) * R * latK(z, R), z - (patch.z0 || 0));
    const stale = patch.b !== b || moved > patch.span * 0.012 || span > patch.span * 1.6 || span < patch.span / 1.6;
    // nothing usable on show: another body, or the craft (rails warp, a teleport) far off the patch
    const lost = patch.b !== b || !patch.ready || moved > patch.span * 0.25 || span > patch.span * 3 || span < patch.span / 3;
    if (lost) {
      // rails warp can move the craft by thousands of km per frame: rebuild at most a few times a second
      if (clock - patch.at > 0.12 || patch.b !== b || !patch.ready) buildPatchNow(b, a, z, span, camAlt);
      else { patch.active = false; patch.frame.visible = false; return; }
    } else if (stale && !pjob && !bandWait) { pjob = patchJob(patchB, b, a, z, span, camAlt); pjobMs = 0; pjobSlice = 0; }
    if (pjob) {
      // a few milliseconds a frame; more as the craft nears the edge of what is on show
      const t0 = performance.now(), budget = (Settings.high ? 4 : 3) + 16 * smoothstep(0.05, 0.2, moved / patch.span);
      let done = false;
      while (!done && performance.now() - t0 < budget) done = pjob.next().done;
      const dt = performance.now() - t0;
      pjobMs += dt; pjobSlice = Math.max(pjobSlice, dt);
      if (done) {
        pjob = null;
        note('patch', pjobMs); note('patchSlice', pjobSlice);
        const wa = arenaWaits(patchB), wn = nearWaits(patchB); // (near an arena or with the near ground on show: up with their seams, a few frames on: seamSync)
        if (wa || wn) bandWait = true; else swapPatch();
      }
    }
    patch.active = true;
    patch.frame.visible = true;
    placeFrame(patch.frame, b, patch.a0, F.time);
  }
  // How much of the planet the terrain patch on show is sure to hide, seen from (x, y, z) relative to its centre (r
  // from it): a ray from the camera within bc of straight down gets deeper than the patch's ground goes anywhere (its
  // lowest point, sag of its flat cells included) while still over the patch, so it meets that ground. The patch must
  // reach 1.2x as far as such a ray can go before it gets that deep. Beyond bh a ray misses the planet. Returns the
  // cosines of bc and bh, and of the angle from the point under the camera to where the ray at bc meets sea level;
  // null when the patch doesn't reach that far every way. m: a margin (radians: a few pixels).
  const CUT = { cosC: 0, cosH: 0, cosTh: 0 };
  function groundCut(b, x, y, z, r, m) {
    if (!patch.active || !patch.ready || patch.b !== b) return null;
    const R = b.radius, Rd = R - Math.max(0, -patch.minH) - patch.sag - 5;
    if (!(r > R + 1) || !patchCovers(b, x, y, z, r, 1.2 * R * Math.acos(Rd / r))) return null;
    const bc = Math.asin(Rd / r) - m, sc = Math.sin(bc), cc = Math.cos(bc);
    const t = r * cc - Math.sqrt(Math.max(0, R * R - r * r * sc * sc));
    CUT.cosC = cc; CUT.cosH = Math.cos(Math.asin(R / r) + m); CUT.cosTh = (r - t * cc) / R;
    return CUT;
  }
  // Does the patch reach `reach` (m along the ground) from the point under (x, y, z) every way? (Checked at 16
  // bearings: its sides run along its frame's meridians and parallels.)
  function patchCovers(b, x, y, z, r, reach) {
    const R = b.radius, D = reach / R;
    if (D > 1.2) return false;
    const la0 = Math.asin(clamp(z / r, -1, 1)), lo0 = Math.atan2(y, x), sl = Math.sin(la0), cl = Math.cos(la0), cd = Math.cos(D), sd = Math.sin(D);
    for (let k = 0; k < 16; k++) {
      const th = (k / 16) * TAU, sla = clamp(sl * cd + cl * sd * Math.cos(th), -1, 1);
      const lo = lo0 + Math.atan2(Math.sin(th) * sd * cl, cd - sl * sla);
      if (Math.abs(wrapAngle(lo - patch.a0)) * R * patch.kl > patch.span || Math.abs(Math.asin(sla) * R - patch.z0) > patch.span) return false;
    }
    return true;
  }
  function placeFrame(obj, b, a0, t, h = 0) {
    const bp = bodyPos(b, t), r = b.radius + h;
    obj.position.set(bp.x + r * Math.cos(a0) - camAbs.x, bp.y + r * Math.sin(a0) - camAbs.y, -camAbs.z);
    obj.rotation.z = a0 - Math.PI / 2;
  }

  // Trees, rocks and buildings: rebuilt in the background as the craft moves (or the terrain under them is
  // replaced), all at once only when what is on show is unusable (another body, far from here).
  function updateScenery(F, b, near, dist) {
    const sc = S.scenery, cur = S.scen[0], fr = cur.frame;
    const on = near && patch.active && (b.trees || b.rocks) && dist < 9000;
    fr.visible = !!on;
    if (!on) { sc.job = null; return; }
    const R = b.radius, L = focusSpot(F, b), a = L.a, z = L.z;
    const rad = clamp(dist * 3 + 600, 800, 2400), moved = cur.b === b ? Math.hypot(wrapAngle(a - cur.a0) * R * latK(z, R), z - cur.z0) : Infinity;
    const stale = sc.dirty || moved > cur.rad * 0.25 || rad > cur.rad * 1.5 || rad < cur.rad / 1.5;
    if (cur.b !== b || moved > cur.rad * 0.8) {
      if (cur.b !== b || clock - (sc.at || 0) > 0.3) { buildSceneryNow(b, a, z, rad); sc.at = clock; sc.dirty = false; }
    } else if (stale && !sc.job) { sc.job = sceneryJob(S.scen[1], b, a, z, rad); sc.dirty = false; sc.ms = 0; sc.slice = 0; }
    if (sc.job) {
      const t0 = performance.now(), budget = (Settings.high ? 3 : 2) + 30 * smoothstep(0.35, 0.7, moved / cur.rad);
      let done = false;
      while (!done && performance.now() - t0 < budget) done = sc.job.next().done;
      const dt = performance.now() - t0;
      sc.ms += dt; sc.slice = Math.max(sc.slice, dt);
      if (done) { sc.job = null; note('scenery', sc.ms); note('scenerySlice', sc.slice); swapScenery(); sc.at = clock; }
    }
    const show = S.scen[0];
    show.frame.visible = true;
    placeFrame(show.frame, b, show.a0, F.time);
  }

  function updateClouds(F, b, camAlt) {
    const C0 = S.clouds, on = (C0.on = b === EARTH && camAlt < 12000 && patch.active);
    S.cloudFrame.visible = on;
    if (!on) { C0.job = null; C0.inside = 0; S.murk.visible = false; return; }
    if (C0.atlas) { // (the puffs' atlas, a slice a frame; then the clouds fade in)
      const t0 = performance.now();
      while (C0.atlas && performance.now() - t0 < (Settings.high ? 2 : 1.5)) if (C0.atlas.next().done) { C0.atlas = null; S.cloudU.uAtlas.value = CL.tex; S.skyU.uCi.value = S.cloudU.uCi.value = CL.ci; C0.at0 = clock; }
      if (C0.atlas) { S.cloudFrame.visible = false; return; }
    }
    if (Settings.high && (!CLH.tex || S.cloudU.uAtlas.value !== CLH.tex)) sharpAtlas();
    C0.fade = clamp((clock - C0.at0) / 1, 0, 1); S.cloudU.uK.value.w = C0.fade * (1 - smoothstep(10000, 12000, camAlt)); // (in over a second once baked; out as the eye climbs to 12 km, where the deck has come in)
    const R = b.radius, drift = F.time * 0.000002, L = focusSpot(F, b), a = L.a - drift, z = L.z;
    const moved = C0.b === b ? Math.hypot(wrapAngle(a - C0.a0) * R, z - C0.z0) : Infinity;
    if (moved > 6000) { // a new body or a jump: all at once
      C0.job = null;
      const j = cumulusJob(b, a, z), t0 = performance.now();
      while (!j.next().done);
      note('clouds', performance.now() - t0);
    } else if (moved > 1500 && !C0.job) C0.job = cumulusJob(b, a, z);
    if (C0.job) {
      const t0 = performance.now();
      let done = false;
      while (!done && performance.now() - t0 < (Settings.high ? 2 : 1.5)) done = C0.job.next().done;
      if (done) C0.job = null;
    }
    placeFrame(S.cloudFrame, b, C0.a0 + drift, F.time);
    S.cloudFrame.updateMatrixWorld();
    camera.getWorldPosition(V1);
    S.cloudFrame.worldToLocal(V1);
    // (re-sorted only once the camera has moved a metre among them: a new list has no sortP)
    if (clock - C0.sortAt > 0.2 && !(C0.sortP && V1.distanceToSquared(C0.sortP) < 1)) { C0.sortAt = clock; sortPuffs(V1); (C0.sortP || (C0.sortP = tmpV())).copy(V1); }
    S.puffs.visible = S.puffs.geometry.instanceCount > 0 && api.bench.puffs;
    // the light: the Sun's (its colour and strength on the ground, CLOUD_VS takes it through the cloud), the sky's (its
    // irradiance as the sky light has it, skyCoeffs: the env cube's own formula), the haze's
    const U = S.cloudU, Q = CLOUD_Q[Settings.high ? 1 : 0], sk = S.skyL && S.skyL.obUp.value;
    // the light: the Sun's, and at night the Moon's through the same path (cool and dim, as bright as the Moon is full and
    // high), along the two lights' weighted direction; so tops catch it and sides fall into shadow. Continuous through
    // dusk: the Sun's fades (day) as the Moon's comes in
    // (the Sun's strength by its height alone: envAt's day also takes the planet's shadow cylinder, which steps at sunset;
    // the clouds, high up, keep the light smoothly into the night. Clouds are Earth's only, which has no haze)
    const day = smoothstep(-0.15, 0.07, envV.elev), mo = cloudMoon(F, b), ws = 3.1 * day * CLOUD_SUN, wm = CLOUD_MOON * mo.k * (1 - day);
    S.cloudLV.copy(S.sunV).multiplyScalar(ws).addScaledVector(mo.v, wm);
    if (S.cloudLV.lengthSq() < 1e-12) S.cloudLV.copy(S.sunV); else S.cloudLV.normalize();
    U.uSunQ.value.copy(S.cloudLV).transformDirection(camera.matrixWorldInverse);
    U.uSunC.value.copy(S.sun.color).multiplyScalar(ws);
    U.uSunC.value.r += 0.62 * wm; U.uSunC.value.g += 0.7 * wm; U.uSunC.value.b += 0.9 * wm;
    U.uNight.value.set(0.0045, 0.0055, 0.0085).multiplyScalar(1 - day);
    // the puff's own normal in that light: all of it with the Sun up (its relief), 0.8 with the Sun under the horizon,
    // and a third by the Moon, where without the sky's light to fill it each puff would be shaded as a ball: the cloud's
    // light then comes from where the puff sits in it (vS.x)
    U.uNw.value = 0.35 + (0.45 + 0.2 * smoothstep(-0.02, 0.15, envV.elev)) * (ws / (ws + wm + 1e-6));
    for (let l = 0; l < 3; l++) if (sk) U.uAmb.value[l].copy(sk[l]).multiplyScalar(CLOUD_AMB);
    U.uLod.value.set(Q.lod[0], Q.lod[1], Q.lod[2], Q.lod[3]); U.uDet.value = Settings.high ? 1 : 0; U.uFar.value.set(Q.farG, Q.farS);
    const pm = S.puffs.material, lo = !Settings.high; // (Low: the cheaper pixels, OB_LO)
    if (('OB_LO' in pm.defines) !== lo) { if (lo) pm.defines.OB_LO = ''; else delete pm.defines.OB_LO; pm.needsUpdate = true; } U.uMid.value.set(Q.mid, Q.grow, Q.far2 || 1, Q.farW || 0);
    U.uFogC.value.copy(S.fogLin); U.uFogD.value = localScene.fog.density;
    // inside a cloud the world turns to murk (the fog, next frame) in the cloud's own light there: the Sun's through the
    // cloud to the eye (CLOUD_VS's law), less low in it, and the sky's
    let inside = 0, vin = null;
    for (let k = 0, vs = C0.vols, nv = vs.length; k < nv; k++) { // (indexed: no iterator, however the function is compiled)
      const v = vs[k], dx = (V1.x - v[0]) / v[3], dy = (V1.y - v[1]) / v[4], dz = (V1.z - v[2]) / v[3], d = dx * dx + dy * dy + dz * dz;
      if (d < 1 && 1 - d > inside) { inside = 1 - d; vin = v; }
    }
    C0.inside += (Math.min(1, inside * 2.5) - C0.inside) * 0.15;
    if (vin) S.cloudFogC.copy(cloudLight(vin, V1, U));
    const mk = S.murk, ma = C0.inside > 0.002 ? 0.93 * smoothstep(0, 1, C0.inside) : 0;
    mk.visible = ma > 0;
    if (ma > 0) { // (the sheet MURK_D ahead, square on, a little wider than the view)
      const hh = MURK_D * TANH * 1.3;
      mk.position.copy(camera.position).addScaledVector(V2.set(0, 0, -1).applyQuaternion(camera.quaternion), MURK_D);
      mk.quaternion.copy(camera.quaternion); mk.scale.set(hh * 2 * camera.aspect, hh * 2, 1);
      S.murkU.uC.value.copy(S.cloudFogC); S.murkU.uA.value = ma;
    }
  }
  // How much of a craft at (x, y, z) the clouds let the eye (cs: the camera, sim axes from camAbs) see, 0..1, as they
  // hide its body. Its engines' flames write no depth and are drawn after the clouds (parts3d PLUME_ORDER), so they
  // would shine through a cloud that hides the jet; VesselMesh.flameOrder takes this: under FLAME_HID the flames go
  // before the puffs and the murk, which then cover them as they cover the craft; above it they stay after them,
  // dimmed by as much as the body is (an additive flame: its light times this). Two things hide a craft:
  // - inside a cloud, the murk: a craft past it (MURK_D along the view) is seen through the sheet, by 1 - its alpha
  //   (as thin as 1 % at a cloud's edge and while it clears after one: then the flame stays bright, as the jet does);
  // - else the puffs as drawn, not the cloud's fly-through ellipsoid (vols), whose top is mostly clear sky over the
  //   puffs' domes and whose base and sides the puffs overrun: for each cloud whose box the sight line crosses and
  //   whose ellipsoid, FV_OUT wider, it passes through (not one the eye is in: the murk's), each of its puffs (vol[7] ..
  //   vol[8]: its rows in the list) whose quad lies between the eye and the craft, worked out as CLOUD_VS and CLOUD_FS
  //   draw it from this eye: its size, squash, height over its base and opacity by how steeply it is seen (looked down
  //   on, its core spreads and its base cut slides to its foot; looked up at, it flattens and sinks onto its base, its
  //   turrets gone), by how far along the ground (its reach, the far growth and spread, the field's edge) and by the
  //   clouds' fade (uK.w); its quad square on to the view, upright as seen and tilted and flipped as drawn; where the
  //   sight line pierces it, its heap's alpha read from the atlas itself (fuller far off, as the pixel has it), times
  //   its opacity, thinned out right by the eye and cut at its base. A mirrored puff (its cell's sign) is read mirrored,
  //   as it is drawn. Their covers multiply. Checked
  //   against the body's own pixels with the puffs drawn and not (sight lines level and 25-50 degrees up and down
  //   through clouds 450-1,800 m long, plumes.mjs's six steep lines, two of which a level model fails: handbook §1.3).
  // Only for a craft with a flame lit: a box check a cloud, a few puffs for the clouds by the line (microseconds)
  const MURK_D = 120, FLAME_HID = 0.6, FV_OUT = 2, FH = { p: null, f: null, vs: null, a: null, r: 0, w: { x: 0, y: 0, z: 0 } };
  function flameVis(x, y, z, cs) {
    let g = 1;
    const p = FH.p || (FH.p = tmpV()), fw = (FH.f || (FH.f = tmpV())).set(0, 0, -1).applyQuaternion(camera.quaternion); // (the view's axis)
    if (S.murk.visible) {
      p.set(x, y, z).applyQuaternion(localWorld.quaternion).sub(camera.position);
      if (p.dot(fw) > MURK_D) g = 1 - S.murkU.uA.value;
    }
    const vs = S.clouds.vols, L = S.clouds.list, U = S.cloudU, kw = U.uK.value.w;
    if (!S.cloudFrame.visible || !S.puffs.visible || !vs || !vs.length || !L || g < 0.01 || kw < 0.003) return g;
    if (FH.vs !== vs) { // (the field's clouds flat, with their inverse radii, once a rebuild: centre, 1/r, 1/h, its puffs' rows)
      const A = (FH.a = new Float64Array(vs.length * 8)); FH.vs = vs; FH.r = 0;
      for (let k = 0; k < vs.length; k++) {
        const v = vs[k], o = k * 8;
        A[o] = v[0]; A[o + 1] = v[1]; A[o + 2] = v[2]; A[o + 3] = 1 / v[3]; A[o + 4] = 1 / v[4]; A[o + 5] = v[7]; A[o + 6] = v[8];
        FH.r = Math.max(FH.r, v[3] * FV_OUT, v[4] * FV_OUT);
      }
    }
    const f = S.cloudFrame, th = f.rotation.z, c = Math.cos(th), s = Math.sin(th), fp = f.position, A = FH.a, R = FH.r;
    let dx = cs.x - fp.x, dy = cs.y - fp.y;
    const ax = c * dx + s * dy, ay = -s * dx + c * dy, az = cs.z - fp.z; // (the eye in the clouds' frame)
    dx = x - fp.x; dy = y - fp.y;
    const bx = c * dx + s * dy, by = -s * dx + c * dy, bz = z - fp.z, ux = bx - ax, uy = by - ay, uz = bz - az, u2 = ux * ux + uy * uy + uz * uz || 1e-12; // (the craft; the sight line)
    const W = toSim(fw.x, fw.y, fw.z, FH.w), fx = c * W.x + s * W.y, fy = -s * W.x + c * W.y, fz = W.z, uf = ux * fx + uy * fy + uz * fz; // (the view's axis in the clouds' frame; the craft's depth)
    if (uf <= 0) return g;
    // the quads' up as seen (the clouds' up square to the view: CLOUD_VS's ey before its tilt) and across (its tilt's other axis)
    let Ex = -fy * fx, Ey = 1 - fy * fy, Ez = -fy * fz, El = Math.hypot(Ex, Ey, Ez);
    if (El < 1e-4) { Ex = 1; Ey = 0; Ez = 0; El = 1; } // (straight up or down: any)
    Ex /= El; Ey /= El; Ez /= El;
    const Rx = Ey * fz - Ez * fy, Ry = Ez * fx - Ex * fz, Rz = Ex * fy - Ey * fx;
    const lod = U.uLod.value, mid = U.uMid.value, fG = U.uFar.value.x, fS = U.uFar.value.y, AT = U.uAtlas.value && U.uAtlas.value.image, AD = AT && AT.data;
    if (!AD) return g;
    const AW = AT.width, AN = AW / 4; // (the puffs' atlas as baked: 4 x 4 cells of AN texels)
    const x0 = Math.min(ax, bx) - R, x1 = Math.max(ax, bx) + R, y0 = Math.min(ay, by) - R, y1 = Math.max(ay, by) + R, z0 = Math.min(az, bz) - R, z1 = Math.max(az, bz) + R;
    for (let o = 0, n = A.length; o < n; o += 8) {
      const cx = A[o], cy = A[o + 1], cz = A[o + 2];
      if (cx < x0 || cx > x1 || cz < z0 || cz > z1 || cy < y0 || cy > y1 || A[o + 5] >= A[o + 6]) continue; // (nowhere near the sight line, or none of it laid out)
      const ia = A[o + 3], ib = A[o + 4], px = (ax - cx) * ia, py = (ay - cy) * ib, pz = (az - cz) * ia, p2 = px * px + py * py + pz * pz;
      if (p2 < 1) continue; // (the eye is in it: the murk's)
      const qx = ux * ia, qy = uy * ib, qz = uz * ia, q2 = qx * qx + qy * qy + qz * qz, pq = px * qx + py * qy + pz * qz, t = Math.max(0, Math.min(1, -pq / (q2 || 1e-12)));
      if (p2 + 2 * t * pq + t * t * q2 >= FV_OUT * FV_OUT) continue; // (the line misses the room its puffs take, its ellipsoid FV_OUT wider)
      for (let k = A[o + 5], k1 = A[o + 6]; k < k1; k++) {
        const r = k * 16;
        const ex = L[r] - ax, ey = L[r + 1] - ay, ez = L[r + 2] - az, sw = L[r + 3], h0 = L[r + 11], tq = (ex * ux + ey * uy + ez * uz) / u2;
        const mx = ex - ux * tq, my = ey - uy * tq, mz = ez - uz * tq, bnd = 2.4 * sw + 0.6 * h0 + fS * L[r + 14]; // (the most it can grow and move: the line misses it by more)
        if (mx * mx + my * my + mz * mz >= bnd * bnd) continue;
        // as CLOUD_VS has it from here (its names)
        const d = Math.sqrt(ex * ex + ey * ey + ez * ez) || 1e-6, el = ey / d, dh = Math.sqrt(ex * ex + ez * ez), aEy = L[r + 13], det = aEy > 0 && aEy <= lod.y + 1 ? 1 : 0;
        const lup = smoothstep(0.55, 0.95, el), ld = smoothstep(0.1, 0.5, -el), edge = smoothstep(lod.z, lod.w, dh), go = Math.max(aEy > 0 ? smoothstep(aEy * 0.75, aEy, dh) : 0, det * lup);
        const op = L[r + 7] * kw * (1 - smoothstep(0.1, 0.55, go)) * (1 - smoothstep(0.2, 0.75, edge));
        if (op < 0.003) continue; // (gone)
        const far = smoothstep(2500, 7000, dh) * (1 - det);
        const sz = sw * (aEy > 0 && aEy <= mid.x ? 1 - 0.6 * go : 1 + 0.2 * smoothstep(lod.x, lod.y, dh) + mid.y * smoothstep(mid.x * 0.75, mid.x, dh) + (aEy > 0 ? -0.6 * go : mid.w * smoothstep(mid.z * 0.75, mid.z, dh)))
          * (1 + 0.2 * lup * (1 - det) + ld * (0.45 - 0.15 * det) + fG * far) * (1 - 0.6 * edge), sq = L[r + 6] * (1 - 0.25 * lup), sp = L[r + 14] * fS * far;
        const cx2 = ex + L[r + 8] * sp, cy2 = ey - h0 * 0.6 * lup, cz2 = ez + L[r + 10] * sp, zc = cx2 * fx + cy2 * fy + cz2 * fz; // (its middle as drawn: down onto its base from below, apart far off; its depth)
        if (zc <= 0 || zc >= uf) continue; // (its quad behind the eye, or past the craft)
        const tt = zc / uf, wx = ux * tt - cx2, wy = uy * tt - cy2, wz = uz * tt - cz2; // (where the sight line pierces its quad, from its middle)
        const we = wx * Ex + wy * Ey + wz * Ez, wr = wx * Rx + wy * Ry + wz * Rz, ct = Math.cos(L[r + 4]), st = Math.sin(L[r + 4]), cl = L[r + 5];
        const qx = ((cl < 0 ? -1 : 1) * (st * we - ct * wr)) / sz, qy = (ct * we + st * wr) / (sz * sq); // (its quad's own coordinates there, -0.5 .. 0.5: across, as its tilt and flip have it, and up)
        if (qx <= -0.5 || qx >= 0.5 || qy <= -0.5 || qy >= 0.5) continue;
        const lk = smoothstep(0.35, 0.9, el), hv = uy * tt - ey + h0 + sz * sq * (0.25 * lk + 0.35 * smoothstep(0.15, 0.5, -el)); // (the pixel's height over its base, the cut slid under as seen from above or below)
        if (hv <= 0) continue;
        const cell = Math.floor(Math.abs(cl)), ta = AD[(((cell >> 2) * AN + Math.floor((qy + 0.5) * AN)) * AW + (cell & 3) * AN + Math.floor((qx + 0.5) * AN)) * 4 + 3] / 255; // (its heap's alpha in the atlas there)
        if (ta <= 0) continue;
        const a = (ta + (Math.sqrt(ta) - ta) * (0.5 + 0.5 * far)) * op * smoothstep(sz * 0.6, sz * 2, zc) * smoothstep(0, Math.max(12, sz * 0.08, d * 0.004) + sz * sq * 0.2 * lk, hv); // (as the pixel has it: fuller far off, thinned right by the eye, cut at its base)
        if (a < 0.006) continue;
        g *= 1 - a;
        if (g < 0.01) return 0;
      }
    }
    return g;
  }
  // High: the sharp atlas, 256 px a cell, baked behind as a job (lazy: 1 ms a frame) once the first is up, then swapped
  // in at once, the first let go (Low keeps the first). Its own function, so the swap's one-off path leaves updateClouds'
  // compiled code alone
  function sharpAtlas() {
    if (!CLH.tex) { if (!CLH.job) { CLH.job = cumulusAtlas(CLH, 256); CLH.job.lazy = true; jobs.push(CLH.job); } return; }
    const old = S.cloudU.uAtlas.value, t0 = performance.now();
    S.cloudU.uAtlas.value = CLH.tex; renderer.initTexture(CLH.tex); CLH.job = null;
    if (old && old !== CLH.tex) old.dispose();
    note('cloudAtlas256', performance.now() - t0); // (the upload: Render3D.info().t)
  }
  // Cirrus (the clouds update): Earth's thin layer CIRRUS_H up, on High only, while the eye is a kilometre or more under
  // it and its streaks are baked (with the puffs' atlas). Its plane's axes (east, north) and the eye's place on it (the
  // body's angle and depth, drifting with the clouds), its light: the Sun's while the Sun is up 9 km up (long after it
  // has set on the ground), warm with it, and the sky's
  function cirrus(F, b, U, env) {
    const h = CIRRUS_H - env.alt;
    U.uCiA.value = b === EARTH && Settings.high && S.clouds && !S.clouds.atlas && CL.ci ? 0.62 * smoothstep(1000, 3000, h) : 0;
    if (!U.uCiA.value) return;
    const R = b.radius, L = focusSpot(F, b), drift = F.time * 0.000002, ux = env.ux, uy = env.uy, uz = env.uz;
    toView(-ux * uz, -uy * uz, 1 - uz * uz, T3); U.uCiN.value.set(-T3.x, -T3.y, -T3.z).normalize(); // (north: −z along the ground)
    U.uCiE.value.crossVectors(U.uCiN.value, U.uUp.value).normalize();
    const e = (-(L.a - drift) * R * Math.max(0.2, Math.cos(L.z / R))) / CIRRUS_TILE, n = -L.z / CIRRUS_TILE, fr = (x) => x - Math.floor(x);
    U.uCiP.value.set(h, 1 / CIRRUS_TILE);
    U.uCiO.value.set(fr(e), fr(n), fr((0.8 * e - 0.6 * n) * 0.55), fr((0.6 * e + 0.8 * n) * 0.55));
    const dip = Math.sqrt((2 * CIRRUS_H) / R), lit = smoothstep(-dip - 0.04, -dip + 0.06, env.elev), k = Math.max(env.day, lit);
    const t = CL.t || (CL.t = new THREE.Color());
    U.uCiC.value.copy(S.sun.color).multiplyScalar(0.62 * k).add(t.copy(U.uZen.value).multiplyScalar(0.5));
    U.uCiC.value.lerp(t.copy(U.uSunset.value).multiplyScalar(0.9), clamp(lit - env.day, 0, 1) * 0.6); // (after sunset on the ground: lit from below, rosy)
  }
  // The light in a cloud at p (the cloud frame), as CLOUD_VS has it for a puff there: the Sun's through the cloud
  // (Beer's law in three octaves, an even phase) and the sky's (its mean, less low in the cloud). The murk's colour.
  const CL = { c: null, m: null, tex: null, ci: null, t: null }, CLH = { tex: null, job: null }; // (CLH: the sharp atlas, High)
  // The Moon from the eye: its direction (the view's world axes, as S.sunV) and how much light it gives (its lit share,
  // by the Sun-Moon-Earth angle, times how far over the horizon it is)
  const MN = { v: null, k: 0 };
  function cloudMoon(F, b) {
    const v = MN.v || (MN.v = new THREE.Vector3());
    if (b !== EARTH) { MN.k = 0; return MN; }
    const mp = bodyPos(MOON, F.time), mx = mp.x, my = mp.y, ep = bodyPos(EARTH, F.time), ex = ep.x, ey = ep.y;
    let dx = mx - camAbs.x, dy = my - camAbs.y, dz = -camAbs.z;
    const dl = Math.hypot(dx, dy, dz) || 1; dx /= dl; dy /= dl; dz /= dl;
    const el = dx * envV.ux + dy * envV.uy + dz * envV.uz; // (its height over the horizon, as a sine)
    const sl = Math.hypot(mx, my) || 1, el2 = Math.hypot(ex - mx, ey - my) || 1, cph = (-mx * (ex - mx) - my * (ey - my)) / (sl * el2);
    MN.k = 0.5 * (1 + cph) * smoothstep(-0.03, 0.1, el);
    toView(dx, dy, dz, T3); v.set(T3.x, T3.y, T3.z).normalize();
    return MN;
  }
  function cloudLight(v, p, U) {
    const c = CL.c || (CL.c = new THREE.Color()), m = CL.m || (CL.m = new THREE.Matrix4());
    const sf = V2.copy(S.cloudLV).transformDirection(m.copy(S.cloudFrame.matrixWorld).invert()), rx = v[5], ry = v[6];
    let ox = (p.x - v[0]) / rx, oy = (p.y - v[1]) / ry, oz = (p.z - v[2]) / rx, oo = ox * ox + oy * oy + oz * oz;
    if (oo > 0.81) { const k = 0.9 / Math.sqrt(oo); ox *= k; oy *= k; oz *= k; oo = 0.81; }
    const Lx = sf.x, Ly = sf.y / (ry / rx), Lz = sf.z, A = Lx * Lx + Ly * Ly + Lz * Lz, B = ox * Lx + oy * Ly + oz * Lz;
    const od = ((Math.sqrt(Math.max(B * B - A * (oo - 1), 0)) - B) / A) * rx * CLOUD_K[0], T = Math.max((Math.exp(-od) + 0.6 * Math.exp(-0.25 * od) + 0.4 * Math.exp(-0.06 * od)) * 0.5, 0.3);
    const lo = 0.55 + 0.45 * smoothstep(-1, 0.5, oy), a = U.uAmb.value[0];
    c.copy(U.uSunC.value).multiplyScalar(T * 0.6);
    c.r += a.x * lo; c.g += a.y * lo; c.b += a.z * lo;
    return c;
  }

  function updateSpaceCentre(F, b, env, dist) {
    const ep = bodyPos(EARTH, F.time);
    const pa = EARTH.padAngle, r = EARTH.radius + EARTH.padHeight;
    const ox = ep.x + r * Math.cos(pa) - camAbs.x, oy = ep.y + r * Math.sin(pa) - camAbs.y;
    const on = Math.hypot(ox, oy, camAbs.z) < 60000 + dist;
    S.sc.visible = on;
    if (!on) return;
    if (S.scKit && Terrain.earthMap.state !== 'loading') { const kit = S.scKit; S.scKit = null; initLandmarks(kit); } // (once, even if it fails)
    S.sc.position.set(ox, oy, -camAbs.z);
    S.sc.rotation.z = pa - Math.PI / 2;
    for (const m of S.nightMats) m.emissiveIntensity = env.night * 1.4;
    S.glowU.uAlpha.value = 0.08 + env.night * 1.2;
    S.blinkU.uAlpha.value = (Math.sin(clock * 5.2) > 0 ? 1 : 0.12) * (0.1 + env.night); // a glint by day, a beacon at night
    for (const r of S.rotors) r.rotation.x = clock * 1.15 + r.userData.phase;
    for (const r of S.radars) r.rotation.y = clock * 1.6 + r.userData.phase; // the carriers' air-search radars
    if (S.beam) {
      S.beam.rotation.y = clock * 0.9;
      S.beam.visible = env.night > 0.05;
      S.beamMat.opacity = 0.2 * env.night;
    }
    if (S.townU) S.townU.uAlpha.value = env.night * 1.4;
  }

  // ([WP16a a2] k, kd, pxk, cam: a ship layer's tier (Parts3D's region "ships: merge and LOD"): CSS px a metre at her
  // nearest point, the same in device pixels, device px a metre at 1 m, the camera in her group's frame)
  const SYNC_Q = { dt: 0, time: 0, rho: 0, quality: 'high', k: null, kd: null, pxk: 0, cam: { x: 0, y: 0, z: 0 } };
  // [WP16a a2] a kind-ship vessel's ship layer: her design's name (a peer's from their spawn, as MP keeps it) and her
  // number's salt (the owner's room id for a player's craft in a room, a computer's ship's order of first sight among the
  // flight's ships of her design, else 0), kept on v.shipSalt for World's 2D
  function shipOpts(F, v) {
    let salt = 0, name = v.name;
    if (v.remote != null) {
      salt = v.remote;
      const P = typeof MP !== 'undefined' && MP.peers ? MP.peers.get(v.remote) : null;
      name = (P && P.design && P.design.name) || '';
    } else if (v.ai) { const k = v.ai.key || v.name || ''; salt = (S.shipSeen.get(k) || 0) + 1; S.shipSeen.set(k, salt); }
    else if (F.mp && !F.mp.solo && typeof Net !== 'undefined' && Net.me) salt = Net.me;
    v.shipSalt = salt;
    return { ship: true, name: typeof name === 'string' ? name : '', salt };
  }
  // [WP16a a2] a new flight with a ship of the player's in it: the part models of her design and of every stock ship the
  // flight can bring (Ship's Naval Range: its Practice hulk and loops, its Hostile waves; read, never written) built while
  // it loads, so none is built at a ship's first sight (one that isn't: a far-only stub while its models build as a job)
  function shipFlight(F) {
    if (F.flags === S.shipFlags) return;
    S.shipFlags = F.flags; S.shipSeen = new Map();
    const me = F.active;
    if (!me || !me.parts || !me.parts.some((p) => p.def && p.def.ship)) return;
    const t0 = performance.now(), keys = new Set();
    try {
      Parts3D.shipWarm(me.parts, 0, me.name);
      const N = typeof EARTH !== 'undefined' && EARTH.navalRange, W = typeof SHIP !== 'undefined' && SHIP.NRANGE && SHIP.NRANGE.waves;
      if (N) { if (N.hulk) keys.add(N.hulk.key); for (const L of N.loops || []) keys.add(L.key); }
      if (Array.isArray(W)) for (const w of W) for (const k of w) keys.add(k);
      // ([WP16 final] those after her as a background job: their far stand-ins now, their models a part a step behind
      // every ship's own jobs, so the load builds only the ship in view)
      for (const k of keys) if (typeof TEMPLATES !== 'undefined' && hasOwn(TEMPLATES, k)) (Parts3D.shipWarmLater || Parts3D.shipWarm)(partsFromDesign(templateRows(TEMPLATES[k])), 0, TEMPLATES[k].name);
    } catch (err) { console.error('Render3D: the ships\' models could not be built ahead', err); }
    note('shipWarm', performance.now() - t0); S.shipWarmKeys = [...keys];
  }
  const SQC = { x: 0, y: 0, z: 0 };
  function syncVessels(F, dt, dist) {
    const have = typeof Parts3D !== 'undefined' && Parts3D.VesselMesh;
    const q = SYNC_Q;
    q.dt = dt; q.time = F.time; q.rho = 0; q.quality = Settings.high ? 'high' : 'low';
    let glowK = 0, baked1 = false;
    const camSim = toSim(camera.position.x, camera.position.y, camera.position.z, CAM_A);
    const shipL = have && !!Parts3D.shipTick, pxk = H / (2 * TANH), pr = renderer.getPixelRatio(); // [WP16a a2]
    if (shipL) { Parts3D.shipFrame(); shipFlight(F); }
    for (const v of F.vessels) {
      if (!have || !v.parts.length || v.dead) continue;
      let e = vessels.get(v);
      if (!e) {
        const so = shipL && v.kind === 'ship' ? shipOpts(F, v) : null; // [WP16a a2] (a ship: her ship layer)
        e = { vm: new Parts3D.VesselMesh(v.parts, so || { radial: v.kind === 'rocket' }), root: new THREE.Group() };
        e.root.add(e.vm.group);
        localWorld.add(e.root);
        vessels.set(v, e);
      }
      e.seen = frameNo;
      const bp = bodyPos(v.body, F.time), x = bp.x + v.x - camAbs.x, y = bp.y + v.y - camAbs.y, z = v.z - camAbs.z;
      const ext = Math.max(v.bounds.maxX - v.bounds.minX, v.bounds.maxY - v.bounds.minY, 1);
      const d = Math.hypot(x - camSim.x, y - camSim.y, z - camSim.z);
      const vis = (d < 50000 || (ext / d) * (H / (2 * TANH)) > 1) && !(S.sightOn && v === F.active) && !(F.fpv && v === F.active && v.kind === 'drone' && !F.destroyed); // (in the gunner's sight, or a drone's camera, we look out of it)
      e.root.visible = vis;
      if (!vis) continue;
      e.root.position.set(x, y, z);
      if (v.remote || v.ai || v.wreck) reseat(F, v, e, d, dt); // (a far ground vehicle sits on the ground as drawn)
      if (v.sink > 0) { // (a wreck or a cold piece going: lowered into the ground over its last 6 s, all of it under by the end)
        if (e.sinkH == null) { e.sinkH = isGround(v.kind) ? standH(v) : ext; e.wet = wetUnder(v); if (e.wet) e.topH = 0.5 * standH(v); } // (review P2-GND-1: how tall it stands as it lies, on its side or roof too)
        const r = Math.hypot(v.x, v.y, v.z) || 1, u = Math.min(1, v.sink), s = e.wet ? sinkDrop(e, u) : u * (e.sinkH + 1);
        e.root.position.x -= (v.x / r) * s; e.root.position.y -= (v.y / r) * s; e.root.position.z -= (v.z / r) * s;
        if (e.wet) sinkVeil(e, v, r, s, u, d, ext); // (in water: down through it, drawn through the water by its own depth)
      }
      // (the big update) a wreck drawn for BAKE_S (wall clock, from its first frame drawn as one) is baked to one mesh
      // (Parts3D's VesselMesh.bake: one draw for its 14-29, and one shadow draw), once the small copies of its textures it
      // asked for on that first frame have come back from the GPU (bakeReady: no frame waits on the GPU for them); one that
      // changes (no longer a wreck, parts lost or gained) is taken apart by its sync and baked afresh on a later frame. At
      // most one a frame (a TK-34 takes 3-20 ms): eight wrecks of one battle bake over eight frames
      if (!v.wreck) e.wreckAt = null;
      else if (!e.vm.baked && !e.bakeErr) {
        try {
          if (e.wreckAt == null) { e.wreckAt = performance.now(); e.vm.bakeReady(); }
          else if (!baked1 && performance.now() - e.wreckAt >= BAKE_S * 1000 && e.vm.bakeReady()) baked1 = e.vm.bake(); // (one a frame: a few ms each)
        } catch (err) { e.bakeErr = true; console.error('Render3D: a wreck could not be baked (drawn as it was)', err); } // (once: never retried)
      }
      e.root.quaternion.set(v.q.x, v.q.y, v.q.z, v.q.w);
      e.vm.group.position.set(-v.com.x, -v.com.y, -(v.com.z || 0));
      q.rho = airDensity(v.body, v.altitude());
      if (e.vm.sl) { // [WP16a a2] (her tier: px a metre at her nearest point; the camera in her group's frame)
        const k = pxk / Math.max(1, d - ext / 2), P = e.root.position, c = qunrot(v.q, camSim.x - P.x, camSim.y - P.y, camSim.z - P.z, SQC);
        q.k = k; q.kd = k * pr; q.pxk = pxk * pr;
        q.cam.x = c.x + v.com.x; q.cam.y = c.y + v.com.y; q.cam.z = c.z + (v.com.z || 0);
      } else if (e.vm.tmN) { const k = pxk / Math.max(1, d - ext / 2); q.k = k; q.kd = k * pr; } // [tank models] (a ground vehicle's tier: px a metre at its nearest point, as a ship's)
      else q.k = q.kd = null;
      q.hide = e.vm.sl && v.sh && v.sh.cv && typeof Carrier !== 'undefined' ? deckSync(F, v, e) : null; // [rest] (a carrier: her wires pulled out and her deck crew, near; the static wires' part hidden while drawn here)
      e.vm.sync(v, q);
      if (e.vm.lit && e.vm.lit.length) e.vm.flameOrder(api.bench.flameAll ? 1 : flameVis(x, y, z, camSim), FLAME_HID); // (a flame behind a cloud goes before it, or dims as its jet does)
      if (v === F.active) glowK = engineGlow(v, e.vm, x, y, z);
    }
    for (const [v, e] of vessels) {
      if (e.seen !== frameNo && sinkGhost(F, v, e, camSim)) continue; // (an aircraft that crashed into the water, drawn sinking)
      if (e.seen !== frameNo) { unveil(e); localWorld.remove(e.root); if (e.deck) { e.deck.mesh.geometry.dispose(); e.deck = null; } e.vm.dispose(); vessels.delete(v); } // ([rest] a carrier's deck life: its own buffers, its material the shared S.deckMat)
    }
    if (shipL) { const t = Parts3D.shipTick(); if (t > 0) note('shipJobs', t); } // [WP16a a2] (the ship layers' jobs: at most 3 ms of JS a frame, every ship's together)
    sinkSlots(F);
    if (S.warm > 0 || S.bakeW) warmBake(F);
    if (!glowK) S.engine.intensity = 0;
    sheath(F);
    syncDecals(F, dt);
  }
  // ------------------------------------------------------------------ a carrier's deck life (the carriers, the rest)
  // Her arresting cables pulled out into a V by a plane's hook and paid back in, and her deck crew (Carrier.deckLife: the
  // simulation's state, read only), as one mesh in her part space (a child of her group: it pitches and rolls with her) of
  // low boxes in vertex colours, in a material whose program the ship models already compile (shipVC's: no new program,
  // no texture). Only at her tiers T0 and T1 (her ship layer's: k ≥ 2 px a metre) and only while there is something to
  // draw; else hidden, built from nothing and costing nothing (an old ship never comes here: v.sh.cv). While a cable of
  // an Arresting Wires part is out (or paying back in, DECK.back s), that part's own triangles leave her layers and its rig
  // (the returned set: VesselMesh.sync's o.hide, parts3d slHide) and this mesh draws the whole part: its posts, its
  // cables at rest and the one pulled, so nothing is drawn twice. One draw and one shadow draw while shown.
  const DECK = { back: 2.5, boxes: 256, cable: 0.09, h: 1.78, man: 8 }; // (boxes: room for four catapult runs' crew, the rest of the deck's and a pulled wire's part; man: the most a figure takes)
  const DECK_C = {}, _dlo = { pulls: [], crew: [] };
  function deckCol(hex) { if (!DECK_C[hex]) { const c = new THREE.Color(hex); DECK_C[hex] = [c.r, c.g, c.b]; } return DECK_C[hex]; } // (three's Color takes sRGB hex to linear: as vertex colours are read)
  const JERSEY = { yellow: '#e8c21c', green: '#3c8a3a', brown: '#6b4a2b', white: '#e8ebee', blue: '#2f5fb8', purple: '#6b3d9a', red: '#c0352b' };
  function deckMesh(e) {
    if (e.deck) return e.deck;
    const N = DECK.boxes * 24, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(N * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const I = new Uint16Array(DECK.boxes * 36);
    for (let b = 0; b < DECK.boxes; b++) for (let f = 0; f < 6; f++) { const o = b * 36 + f * 6, v = b * 24 + f * 4; I.set([v, v + 1, v + 2, v, v + 2, v + 3], o); }
    g.setIndex(new THREE.BufferAttribute(I, 1));
    if (!S.deckMat) S.deckMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.18, envMapIntensity: 0.8, envMap: api.envMap }); // (parts3d's shipVC: its program, its finish)
    if (S.deckMat.envMap !== api.envMap) { S.deckMat.envMap = api.envMap; S.deckMat.needsUpdate = true; }
    const m = new THREE.Mesh(g, S.deckMat);
    m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; m.raycast = () => {}; m.visible = false;
    e.vm.group.add(m);
    return (e.deck = { mesh: m, n: 0, mem: new Map() });
  }
  // one box into the mesh: centre c, its three axes a, b, d (unit, right-handed) and half sizes, colour
  const _bq = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  function deckBox(D, c, a, b, d, ha, hb, hd, col) {
    if (D.n >= DECK.boxes) return;
    const A = D.mesh.geometry.attributes, P = A.position.array, Nn = A.normal.array, C = A.color.array, o = D.n * 24, X = [a, b, d], h = [ha, hb, hd];
    for (let f = 0; f < 6; f++) {
      const i = f >> 1, k = f & 1 ? -1 : 1, j = (i + 1) % 3, l = (i + 2) % 3, n = X[i];
      for (let q = 0; q < 4; q++) {
        const [u, w] = _bq[k > 0 ? q : 3 - q], at = (m) => c[m] + n[m] * k * h[i] + X[j][m] * u * h[j] + X[l][m] * w * h[l], z = (o + f * 4 + q) * 3;
        P[z] = at(0); P[z + 1] = at(1); P[z + 2] = at(2); Nn[z] = n[0] * k; Nn[z + 1] = n[1] * k; Nn[z + 2] = n[2] * k; C[z] = col[0]; C[z + 1] = col[1]; C[z + 2] = col[2];
      }
    }
    D.n++;
  }
  // a rod from p to q (a cable), square in section, w across
  const _rodU = [0, 1, 0];
  function deckRod(D, p, q, w, col) {
    const dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2], L = Math.hypot(dx, dy, dz);
    if (L < 1e-3) return;
    const a = [dx / L, dy / L, dz / L], up = Math.abs(a[1]) > 0.9 ? [1, 0, 0] : _rodU;
    let b = [up[1] * a[2] - up[2] * a[1], up[2] * a[0] - up[0] * a[2], up[0] * a[1] - up[1] * a[0]];
    const bl = Math.hypot(...b); b = b.map((x) => x / bl);
    const d = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    deckBox(D, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2], a, b, d, L / 2, w / 2, w / 2, col);
  }
  // a deck crewman standing at (x, y, z) facing (fx, fz), in pose (Carrier.deckLife's), his jersey col; t: the clock
  function deckMan(D, M, t, k) {
    const f = [M.fx, 0, M.fz], r = [-M.fz, 0, M.fx], u = [0, 1, 0], J = deckCol(JERSEY[M.col] || JERSEY.blue), pants = deckCol('#2a2d33'), skin = deckCol('#c79a7a');
    const crouch = M.pose === 'crouch' || M.pose === 'launch', s = DECK.h / 1.78, hip = (crouch ? 0.55 : 0.92) * s;
    const at = (fw, rt, up) => [M.x + f[0] * fw + r[0] * rt, M.y + up, M.z + f[2] * fw + r[2] * rt];
    for (const sd of [-1, 1]) { // legs (crouched: one knee down)
      if (crouch && sd > 0) { deckBox(D, at(-0.2, sd * 0.12, 0.13 * s), f, u, r, 0.28 * s, 0.13 * s, 0.08 * s, pants); deckBox(D, at(0.02, sd * 0.12, 0.38 * s), f, u, r, 0.08 * s, 0.2 * s, 0.08 * s, pants); }
      else deckBox(D, at(crouch ? 0.15 : 0, sd * 0.12, hip / 2), f, u, r, 0.09 * s, hip / 2, 0.08 * s, pants);
    }
    deckBox(D, at(0, 0, hip + 0.3 * s), f, u, r, 0.13 * s, 0.3 * s, 0.22 * s, J); // (the jersey)
    deckBox(D, at(0, 0, hip + 0.72 * s), f, u, r, 0.12 * s, 0.13 * s, 0.11 * s, J); // (the cranial helmet, in his colour)
    deckBox(D, at(0.1, 0, hip + 0.68 * s), f, u, r, 0.03 * s, 0.07 * s, 0.08 * s, skin);
    const sh = hip + 0.55 * s;
    for (const sd of [-1, 1]) { // arms: hanging, or (the right) the signal
      let a = [0, -1, 0], len = 0.6 * s;
      if (sd > 0 && M.pose === 'tension') { const w = t * 7 + k; a = [0.25 * Math.cos(w), 1, 0.25 * Math.sin(w)]; } // (run up: two fingers circling overhead)
      else if (sd > 0 && M.pose === 'launch') { a = [1, -0.05, 0]; len = 0.7 * s; } // (launch: pointing along the track)
      const al = Math.hypot(...a), wv = [(f[0] * a[0] + r[0] * a[2]) / al, a[1] / al, (f[2] * a[0] + r[2] * a[2]) / al];
      const p0 = at(0, sd * 0.29 * s, sh), p1 = [p0[0] + wv[0] * len, p0[1] + wv[1] * len, p0[2] + wv[2] * len];
      deckRod(D, p0, p1, 0.1 * s, J);
    }
  }
  // her deck life this frame (syncVessels, before her own sync): the parts hidden for it, or null
  function deckSync(F, v, e) {
    const sl = e.vm.sl, near = sl && sl.tier != null && sl.tier <= 1 && !e.vm.baked && !v.fate && !v.wreck;
    const L = near ? Carrier.deckLife(F, v, _dlo) : null, t = F.time || 0, D = e.deck;
    if (!near || (!L.pulls.length && !L.crew.length && !(D && D.mem.size))) { if (D) { D.mesh.visible = false; D.mem.clear(); } return null; }
    const G = deckMesh(e);
    G.n = 0;
    // the cables: each pulled one remembered (its hook), paid back in over DECK.back s once nothing holds it
    for (const P of L.pulls) G.mem.set(P.w.id + ':' + P.n, { w: P.w, n: P.n, H: [P.H.x, P.H.y, P.H.z], t: t, on: true });
    for (const [k, m] of G.mem) { if (!L.pulls.some((P) => P.w.id + ':' + P.n === k)) { if (m.on) { m.on = false; m.t = t; } if (t - m.t > DECK.back || !v.parts.includes(m.w) || m.w.broken) G.mem.delete(k); } }
    const hide = G.mem.size ? new Set() : null, steel = deckCol('#3a3f45'), post = deckCol('#e8ebee');
    for (const m of G.mem.values()) {
      const w = m.w;
      if (hide.has(w)) continue;
      hide.add(w);
      const d = w.def, Y = d.h / 2, Z = (d.depth || d.w) / 2, z0 = partZ(w), xs = cvWires(d);
      xs.forEach((u, i) => {
        const a = partPt(w, u, Y - 0.05), A = [a.x, a.y, z0 - Z + 0.6], B = [a.x, a.y, z0 + Z - 0.6];
        const b0 = partPt(w, u, -Y), b1 = partPt(w, u, Y - 0.14);
        for (const s2 of [-1, 1]) deckBox(G, [(b0.x + b1.x) / 2, (b0.y + b1.y) / 2, z0 + s2 * (Z - 0.6)], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.15, Math.abs(b1.y - b0.y) / 2, 0.15, post); // (its posts, as the model has them)
        let pull = null;
        for (const q of G.mem.values()) if (q.w === w && q.n === i + 1) pull = q;
        if (!pull) { deckRod(G, A, B, DECK.cable, steel); return; }
        const mid = [(A[0] + B[0]) / 2, A[1], (A[2] + B[2]) / 2], H = [pull.H[0], A[1] + 0.05, pull.H[2]];
        const k = pull.on ? 1 : 1 - Math.min(1, (t - pull.t) / DECK.back), e2 = k * k * (3 - 2 * k), Hk = [mid[0] + (H[0] - mid[0]) * e2, A[1] + 0.02, mid[2] + (H[2] - mid[2]) * e2];
        deckRod(G, A, Hk, DECK.cable, steel); deckRod(G, Hk, B, DECK.cable, steel);
      });
    }
    L.crew.forEach((M, k) => { if (G.n + DECK.man <= DECK.boxes) deckMan(G, M, t, k); }); // (whole figures only: past the buffer, a man is left out, never cut in half)
    const g = G.mesh.geometry, A2 = g.attributes;
    g.setDrawRange(0, G.n * 36);
    for (const a of [A2.position, A2.normal, A2.color]) { a.clearUpdateRanges ? a.clearUpdateRanges() : null; a.addUpdateRange ? a.addUpdateRange(0, G.n * 72) : null; a.needsUpdate = true; }
    G.mesh.visible = G.n > 0;
    return hide;
  }
  // Measuring the water (bench.ground false: the ground hidden, what is under the water seen; bench.water false: the water
  // hidden; bench.oldWater: the water drawn with its shader as it was before its depth, for the cost of it alone). A test
  // hook only: on the next frame after they are all cleared again, everything is as it was
  function benchWater() {
    const B = api.bench, ow = !!B.oldWater && S.deepW, os = !!B.oldSea && S.deepW && !ow;
    S.wBench = B.ground === false || B.water === false || ow || os;
    for (const m of [terr.mat, terr.nmat, terr.amat]) if (m) m.visible = B.ground !== false;
    if (ow && !S.oldWater) { const m = (S.oldWater = terr.oceanMat.clone()); m.onBeforeCompile = waterHook; m.defines = { ...terr.oceanMat.defines }; delete m.defines.OB_DEEP; }
    // ([WP15] oldSea: the water's depth without the sea's looks, kept once made, so turns of A and B compile nothing)
    if (os && !S.oldSea) { const m = (S.oldSea = terr.oceanMat.clone()); m.onBeforeCompile = waterHook; m.defines = { ...terr.oceanMat.defines }; delete m.defines.OB_SEA; }
    if (S.oldWater || S.oldSea) { const m = ow ? S.oldWater : os ? S.oldSea : terr.oceanMat; for (const P of [patch, patchB]) if (P.ocean) { P.ocean.material = m; P.inland.material = ow ? m : terr.lakeMat; } if (!ow && S.oldWater) { S.oldWater.dispose(); S.oldWater = null; } }
    terr.oceanMat.visible = terr.lakeMat.visible = B.water !== false;
    if (S.oldWater) S.oldWater.visible = B.water !== false;
    if (S.oldSea) { S.oldSea.visible = B.water !== false; S.oldSea.stencilWrite = terr.oceanMat.stencilWrite; }
    // (and the veils over sinking things: theirs without the sea's looks too, the water's veil as it was)
    const vs = 'OB_SEA' in terr.oceanMat.defines && !os;
    if (S.veils) for (const q of S.veils) { const m = q.material; if (('OB_SEA' in m.defines) !== vs) { if (vs) m.defines.OB_SEA = ''; else delete m.defines.OB_SEA; m.needsUpdate = true; } }
  }
  // ------------------------------------------------------------------ the sea's looks (the ships update) [WP15]
  // The ocean's uniforms a frame for OB_SEA (waterHook: SEA_VS, SEA_FS_A-D). The waves' anchor: the swell grid's middle
  // while it is drawn (so the grid's own metres, aSwell.xy, are the pixel's: the two agree to the bit at its edge), else
  // the camera's point on the sea; the patch's UVs as metres east and north of it (uSeaUV: u runs west at the patch's kl,
  // v south); the four waves now there (Ship.waveUniforms: the physics' sea, as the swell's heights); the drawn pixel's
  // angle (the waves' fade by footprint); the sea state's look (SEA_LOOK: the ripples' strength, the roughness near and
  // far, the whitecaps' threshold on the crests' sharpness and their even whitening far off, Rough's streaks, the light
  // through the crests); the anchor and the whitecaps' drift wrapped every SEA_LOOK.per m (the noises are periodic on it)
  // and their time in gate cells. Off the Earth, without ship.js or with no patch: uSeaS.w 0, every pixel the old water's.
  const SEA_LOOK = {
    calm: { rip: 0.3, rN: 0.035, rF: 0.12, wc: 9, br: 0, cov: 0, st: 0, sss: 0.6, sl: 0.35, grp: 1 },
    moderate: { rip: 1, rN: 0.08, rF: 0.22, wc: 0.65, br: 0.3, cov: 0.008, st: 0, sss: 1, sl: 1, grp: 0 },
    rough: { rip: 1.5, rN: 0.13, rF: 0.32, wc: 0.47, br: 0.6, cov: 0.05, st: 1, sss: 1.3, sl: 1, grp: 0 },
    gateT: 5, per: 32768, // (the whitecaps' cycles, s; the noises' period, m)
  };
  // (sl: the shaded slopes' scale; grp: the wave groups near the eye too (Calm: its gentle swell broken into groups, not
  // corduroy stripes; the others keep the physics' waves exact within 250 m, where a ship's swell patch is))
  function seaUniforms() {
    if (S.seaU) return S.seaU;
    const v4 = () => ({ value: new THREE.Vector4() });
    S.seaEnv = { obEnvZ: { value: new THREE.Color() }, obEnvH: { value: new THREE.Color() }, obEnvS: { value: new THREE.Vector3(0, 1, 0) }, obEnvK: { value: new THREE.Vector2() } }; // (the env cube as last drawn, skyCoeffs' snap: seaFrame)
    S.seaU = { uSeaUV: v4(), uSeaK: v4(), uSeaIK: v4(), uSeaA: v4(), uSeaDE: v4(), uSeaDN: v4(), uSeaPh: v4(), uSeaS: v4(), uSeaO: v4(), uSeaW: v4(), uSeaF: v4(), uSeaN: v4(), uSeaG: v4(), uSeaT: { value: 0 }, uSeaZ: { value: new THREE.Vector3(0, 0, 1) } };
    S.seaU.uSeaK.value.set(1, 1, 1, 1); S.seaU.uSeaIK.value.set(1, 1, 1, 1);
    return S.seaU;
  }
  const seaFade = () => { const F = typeof SHIP !== 'undefined' && SHIP.FADE ? SHIP.FADE : [3, 25]; return `\n#define OB_FADE vec2( ${(+F[0]).toFixed(3)}, ${(+F[1]).toFixed(3)} )`; };
  // The sea's noises at a vertex of its sheet (SEA_VS: the four waves' groups, obVN4 over 256 m cells, and the wind
  // patches, obVN over 2 and 1 km), worked out on the CPU once a patch (patchJob, into its attributes aSeaN and aSeaP)
  // instead of per vertex on the GPU every frame: from the very lattices SEA_VS_PARS's hashes give (obH24, obH21, in
  // float32 as a GPU has them, tabled at first use) and the same smooth mix, at the vertex's own game east and north
  // (m, wrapped every SEA_LOOK.per m, as the GPU's are); as SEA_VS had them, the groups only where the waves are (deeper
  // than SHIP.FADE[0]), the wind patches on the sea and its shore (to 40 m under the ground), 0.5 elsewhere. The swell
  // grid and the veils keep the GPU's (their vertices are few and the swell's move)
  function seaNoiseT() {
    if (S.seaNT) return S.seaNT;
    const f = Math.fround, fr = (x) => f(x - Math.floor(x)), K = f(33.33);
    const h21 = (x, y) => {
      let a = fr(f(x * f(0.1031))), b = fr(f(y * f(0.1031))), c = a;
      const d = f(f(f(a * f(b + K)) + f(b * f(c + K))) + f(c * f(a + K)));
      a = f(a + d); b = f(b + d); c = f(c + d);
      return fr(f(f(a + b) * c));
    };
    const g = new Float32Array(128 * 128 * 4), w1 = new Float32Array(16 * 16), w2 = new Float32Array(32 * 32);
    for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) {
      let a = fr(f(i * f(0.1031))), b = fr(f(j * f(0.103))), c = fr(f(i * f(0.0973))), d = fr(f(j * f(0.1099)));
      const t = f(f(f(f(a * f(d + K)) + f(b * f(c + K))) + f(c * f(a + K))) + f(d * f(b + K)));
      a = f(a + t); b = f(b + t); c = f(c + t); d = f(d + t);
      const k = (j * 128 + i) * 4;
      g[k] = fr(f(f(a + b) * c)); g[k + 1] = fr(f(f(a + c) * b)); g[k + 2] = fr(f(f(b + c) * d)); g[k + 3] = fr(f(f(c + d) * a));
    }
    for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) w1[j * 16 + i] = h21(i, j);
    for (let j = 0; j < 32; j++) for (let i = 0; i < 32; i++) w2[j * 32 + i] = h21(i, j);
    return (S.seaNT = { g, w1, w2, f0: typeof SHIP !== 'undefined' && SHIP.FADE ? +SHIP.FADE[0] : 3 });
  }
  // (the noises at game east e, north n (m) over a vertex depth dep (m: under 0 the ground stands over it), into
  // N4[4k..4k+3] and P1[k]: each a smooth mix of its lattice's four corners round it)
  function seaNoiseAt(e, n, dep, N4, P1, k) {
    const T = S.seaNT || seaNoiseT(), pe = SEA_LOOK.per;
    let E = e % pe, Nn = n % pe;
    if (E < 0) E += pe;
    if (Nn < 0) Nn += pe;
    const o = k * 4;
    if (dep > T.f0) {
      const x = E / 256, y = Nn / 256, ix = Math.floor(x), iy = Math.floor(y), u = x - ix, v = y - iy, su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
      const g = T.g, j0 = (iy & 127) << 7, j1 = ((iy + 1) & 127) << 7, i0 = ix & 127, i1 = (ix + 1) & 127;
      const a = (j0 + i0) << 2, b = (j0 + i1) << 2, c = (j1 + i0) << 2, d = (j1 + i1) << 2;
      for (let q = 0; q < 4; q++) { const p0 = g[a + q] + (g[b + q] - g[a + q]) * su, p1 = g[c + q] + (g[d + q] - g[c + q]) * su; N4[o + q] = p0 + (p1 - p0) * sv; }
    } else N4[o] = N4[o + 1] = N4[o + 2] = N4[o + 3] = 0.5;
    if (dep > -40) P1[k] = 0.62 * seaVN(T.w1, 16, E / 2048, Nn / 2048) + 0.38 * seaVN(T.w2, 32, E / 1024 + 17.3, Nn / 1024 + 17.3);
    else P1[k] = 0.5;
  }
  function seaVN(T, n, x, y) { // (one value noise on a table of side n, a power of two, at x, y in its cells)
    const ix = Math.floor(x), iy = Math.floor(y), u = x - ix, v = y - iy, su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v), m = n - 1;
    const i0 = ix & m, i1 = (ix + 1) & m, j0 = (iy & m) * n, j1 = ((iy + 1) & m) * n;
    const p0 = T[j0 + i0] + (T[j0 + i1] - T[j0 + i0]) * su, p1 = T[j1 + i0] + (T[j1 + i1] - T[j1 + i0]) * su;
    return p0 + (p1 - p0) * sv;
  }
  const SEAW = new Float32Array(24), SEALOC = {}, md = (x, m) => ((x % m) + m) % m;
  const set4 = (v, f) => v.set(f(0), f(1), f(2), f(3));
  // the lakes' program (terr.lakeMat: the old water's) compiled while a flight loads, as the effect meshes' are (S.warm),
  // not when the first loch comes into view: a speck with no area drawn with it, made for the warm-up (and a quality
  // change's) and let go after it, so a flight keeps no geometry of its own for it
  function seaWarm() {
    if (terr.lakeMat === terr.oceanMat) return;
    if (!(S.warm > 0)) {
      if (S.lakeWarm) { localWorld.remove(S.lakeWarm); S.lakeWarm.geometry.dispose(); S.lakeWarm = null; }
      return;
    }
    if (!S.lakeWarm) {
      const g = new THREE.BufferGeometry(), A = (n, k) => new THREE.BufferAttribute(new Float32Array(n * k), k);
      g.setAttribute('position', A(3, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
      g.setAttribute('color', A(3, 4)); g.setAttribute('uv', A(3, 2)); g.setAttribute('aWater', A(3, 3));
      S.lakeWarm = new THREE.Mesh(g, terr.lakeMat); S.lakeWarm.frustumCulled = false; S.lakeWarm.renderOrder = 1;
      localWorld.add(S.lakeWarm);
    }
  }
  // The drawn sea's clock (S.seaTD): the sea's own (Ship.seaT: the physics' waves, a room's host's), but under rails
  // time warp it runs on at the fastest physics warp's pace on real time (S.waterT, the ripples' clock), so the waves,
  // the whitecaps and the wakes' churn glide instead of jumping to a new pattern each frame; back on the sea's clock the
  // frame the warp ends. The swell grid's heights keep the sea's clock (a moored ship bobs on it)
  function seaClock(F) {
    const ts = typeof Ship !== 'undefined' ? Ship.seaT(F) : 0, wt = S.waterT || 0;
    const rails = typeof PHYS_WARP_MAX !== 'undefined' && typeof WARPS !== 'undefined' && F.warpIdx > PHYS_WARP_MAX;
    S.seaTD = rails && Number.isFinite(S.seaTD) ? S.seaTD + Math.max(0, wt - (S.seaWT || 0)) * WARPS[PHYS_WARP_MAX] : ts;
    S.seaWT = wt;
    return S.seaTD;
  }
  // Which program draws the sea's sheet this frame: the sea's looks (terr.oceanMat) while any of its sea could be on
  // screen, else the water as it was (terr.lakeMat: the lakes' own program, the old water's, built while the flight
  // loads), so a scene with no sea in view (Highland Ridge's battles looking inland, a flight inland) draws the old
  // picture at the old cost on any GPU. The sheet's blocks (seaCullBuild: SEAB × SEAB cells, a box round each one's
  // vertices) are tested each frame against the view's frustum and the camera's horizon, in the sheet's own frame: those
  // in view are drawn, and the sea's program is wanted while one with a sea vertex (its depth over 0) is among them. A
  // block of sea in view behind the hills keeps the sea's program, its vertices' work cheap (the noises worked out once a
  // patch: seaNoiseAt) and its fragments failing the depth test. With the swell on, while the flight loads, with
  // bench.seaAll or off the sea's looks: the sea's program, as before
  const SEAB = 8, SEAV = {}; // (the frustum, its matrices, a box and the camera: made at first use, three.js loading late)
  // The sea's sheet's index block by block (patchJob, in place of cullWater for it: the same triangles by the same rule,
  // in blocks of SEAB × SEAB cells): the whole of it in P.seaBk.ix, and per block its start and count there, the box round
  // its vertices (the sheet's own frame) and whether a sea vertex (its depth over 0) is one of them. Each frame seaSheet
  // draws the blocks in the view's frustum and short of the camera's horizon, alone (the others can't put a fragment on
  // screen, and the sheet, a convex surface seen from outside, never covers itself: the same picture in any order), so a
  // GPU runs the sheet's vertices in view, a twentieth of them or less (Low: 6-9 of its 141-144 blocks at Highland Ridge,
  // over the lowland and on the coast), not all of them every frame (SEA_VS's skip of a vertex out of view saved
  // SwiftShader, the bench's renderer, little); as the near ground's tiles are (nearCull). The index changes only on a
  // frame a block comes into view or leaves it (the visible blocks' few thousand indices sent again)
  function seaCullBuild(P, g) {
    const { nc, nr, hide } = P, pos = g.attributes.position.array, aw = g.attributes.aWater.array, NI = g.index.array.length;
    const ix = P.seaBk && P.seaBk.ix.length === NI ? P.seaBk.ix : new Uint16Array(NI), list = [];
    let n = 0;
    for (let j0 = 0; j0 < nr - 1; j0 += SEAB) for (let i0 = 0; i0 < nc - 1; i0 += SEAB) {
      const i1 = Math.min(nc - 1, i0 + SEAB), j1 = Math.min(nr - 1, j0 + SEAB), n0 = n;
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
        const p = j * nc + i, q = p + 1, r = p + nc, t = r + 1;
        if (!(hide[p] && hide[q] && hide[r])) { ix[n++] = p; ix[n++] = q; ix[n++] = r; }
        if (!(hide[q] && hide[t] && hide[r])) { ix[n++] = q; ix[n++] = t; ix[n++] = r; }
      }
      if (n === n0) continue;
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity, sea = 0;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const k = j * nc + i, x = pos[k * 3], y = pos[k * 3 + 1], z = pos[k * 3 + 2];
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
        if (aw[k * 3] > 0) sea = 1;
      }
      list.push(n0, n - n0, x0 - 1, y0 - 1, z0 - 1, x1 + 1, y1 + 1, z1 + 1, sea); // (and a metre)
    }
    P.seaBk = { ix, n, list: Float64Array.from(list), vis: new Uint8Array(list.length / 9), drawn: -1, seen: false };
    g.index.array.set(ix.subarray(0, n)); g.setDrawRange(0, n); // (all of it, until seaSheet's first frame with it)
    g.index.clearUpdateRanges(); g.index.addUpdateRange(0, Math.max(n, 1)); g.index.needsUpdate = true;
  }
  // (hc: the camera's height over the sea: a block wholly past its horizon is under it too, its triangles facing away)
  function seaSheet(P, on, hc) {
    let m = terr.oceanMat;
    const K = P.seaBk, pick = on && terr.lakeMat !== terr.oceanMat && !SWL.on && !(S.warm > 0) && !api.bench.seaAll;
    if (K && P.b) {
      const L = K.list, vis = K.vis, g = P.ocean.geometry, all = !!api.bench.seaAll, V = SEAV.f ? SEAV : Object.assign(SEAV, { f: new THREE.Frustum(), m: new THREE.Matrix4(), i: new THREE.Matrix4(), c: new THREE.Vector3(), e: new Float64Array(16) });
      const hz = Math.sqrt(2 * P.b.radius * Math.max(0, hc) + hc * hc) * 1.02 + 200;
      // (the frustum and the camera in the sheet's own frame: its blocks' boxes as they are)
      P.ocean.updateWorldMatrix(true, false);
      const me = V.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(P.ocean.matrixWorld).elements, E = V.e;
      // (the very view of the same blocks as the last frame, a still camera: what was in view still is, nothing to test)
      let same = V.K === K && K.drawn >= 0 && V.hz === hz && V.all === all;
      for (let i = 0; i < 16 && same; i++) same = E[i] === me[i];
      if (!same) {
        for (let i = 0; i < 16; i++) E[i] = me[i];
        V.K = K; V.hz = hz; V.all = all;
        V.f.setFromProjectionMatrix(V.m);
        V.c.copy(camera.position).applyMatrix4(V.i.copy(P.ocean.matrixWorld).invert());
        // (each block's box: within the horizon's reach of the camera (Box3.distanceToPoint) and not wholly outside a
        // plane of the frustum (Frustum.intersectsBox: the corner furthest along its normal), worked out as three does)
        const pl = V.f.planes, cx = V.c.x, cy = V.c.y, cz = V.c.z, h2 = hz * hz;
        let seen = false, changed = K.drawn < 0; // (another patch: its blocks are new)
        for (let o = 0, k = 0; o < L.length; o += 9, k++) {
          const x0 = L[o + 2], y0 = L[o + 3], z0 = L[o + 4], x1 = L[o + 5], y1 = L[o + 6], z1 = L[o + 7];
          let s = 1;
          if (!all) { // (bench.seaAll: every block, tests)
            const dx = Math.max(x0 - cx, 0, cx - x1), dy = Math.max(y0 - cy, 0, cy - y1), dz = Math.max(z0 - cz, 0, cz - z1);
            if (dx * dx + dy * dy + dz * dz >= h2) s = 0;
            else for (let q = 0; q < 6; q++) { const n = pl[q].normal; if (n.x * (n.x > 0 ? x1 : x0) + n.y * (n.y > 0 ? y1 : y0) + n.z * (n.z > 0 ? z1 : z0) + pl[q].constant < 0) { s = 0; break; } }
          }
          if (s && L[o + 8]) seen = true;
          if (s !== vis[k]) { vis[k] = s; changed = true; }
        }
        if (changed) { // (the blocks in view, alone)
          const a = g.index.array;
          let n = 0;
          for (let o = 0, k = 0; o < L.length; o += 9, k++) if (vis[k]) { a.set(K.ix.subarray(L[o], L[o] + L[o + 1]), n); n += L[o + 1]; }
          g.setDrawRange(0, n);
          g.index.clearUpdateRanges(); g.index.addUpdateRange(0, Math.max(n, 1)); g.index.needsUpdate = true;
          K.drawn = n;
        }
        K.seen = seen;
      }
      S.seaSeen = K.seen; // (a block of sea in view: seaInfo)
      if (pick && !K.seen) m = terr.lakeMat;
    }
    if (P.ocean.material !== m) P.ocean.material = m;
    S.seaSheet = m === terr.oceanMat;
  }
  function seaFrame(F, b, rx, ry, rz) {
    const U = seaUniforms(), P = patch;
    const on = !!(b && b === EARTH && b.ocean && swellOK() && P.ready && P.b === b && 'OB_SEA' in terr.oceanMat.defines);
    U.uSeaS.value.w = on ? 1 : 0;
    S.seaOn = on;
    seaWarm();
    const gn = !!api.bench.seaGPU, od = terr.oceanMat.defines; // (bench.seaGPU: the sheet's noises worked out on the GPU, as SEA_VS did: tests)
    if (gn !== ('OB_SEAGN' in od)) { if (gn) od.OB_SEAGN = ''; else delete od.OB_SEAGN; terr.oceanMat.needsUpdate = true; }
    if (P.ocean && P.ocean.geometry.attributes.aWater) seaSheet(P, on, b ? Math.hypot(rx, ry, rz) - b.radius : 0);
    const C0 = S.skyL && S.skyL.snap, E = S.seaEnv; // (the cube as drawn: renderFlight moves envUni's zenith on after it)
    if (C0) { E.obEnvZ.value.copy(C0.zen); E.obEnvH.value.copy(C0.hor); E.obEnvS.value.copy(C0.sun); E.obEnvK.value.set(C0.sunK, C0.fx); }
    U.uSeaZ.value.set(0, 0, 1).applyQuaternion(localWorld.quaternion).transformDirection(camera.matrixWorldInverse); // (the planet's axis in the view: the ripple map's frame)
    if (!on) { U.uSeaS.value.y = 1; U.uSeaF.value.set(0.08, 0.22, 0, 0); U.uSeaA.value.set(0, 0, 0, 0); return; } // (the water as it was: its ripples, its roughness near and far)
    const R = b.radius, st = SEA_LOOK[Ship.sea()] || SEA_LOOK.moderate, t = S.seaTD;
    let e0, n0;
    if (SWL.on) { e0 = SWL.eA; n0 = -SWL.zA; } // (the swell grid's middle: its aSwell.xy are metres from it)
    else { const L = Terrain.locate(b, rx, ry, rz, SEALOC); e0 = -wrapAngle(L.a - EARTH.padAngle) * R; n0 = -L.z; }
    U.uSeaUV.value.set(-TILE / P.kl, P.uo / P.kl - wrapAngle(P.a0 - EARTH.padAngle) * R - e0, -TILE, P.vo - P.z0 - n0);
    const W = Ship.waveUniforms(e0, n0, t, SEAW), n = Math.min(4, (W.length / 6) | 0), at = (i, k, d) => (i < n ? W[i * 6 + k] : d);
    set4(U.uSeaDE.value, (i) => at(i, 0, 1)); set4(U.uSeaDN.value, (i) => at(i, 1, 0)); set4(U.uSeaK.value, (i) => at(i, 2, 1) || 1);
    set4(U.uSeaIK.value, (i) => 1 / (at(i, 2, 1) || 1)); set4(U.uSeaA.value, (i) => at(i, 3, 0)); set4(U.uSeaPh.value, (i) => at(i, 5, 0));
    U.uSeaS.value.set((2 * TANH) / Math.max(1, H * renderer.getPixelRatio()), st.rip, api.bench.seaAll ? 1e9 : 0.03 * P.span + 300, 1); // (z: the sheet's cells' reach past the frustum, SEA_VS; bench.seaAll: every vertex's work, tests)
    let sk = 0; for (let i = 0; i < n; i++) sk += W[i * 6 + 3] * W[i * 6 + 2] * W[i * 6 + 2];
    U.uSeaW.value.set(st.wc, st.cov, sk > 0 ? 1 / sk : 0, md(t / SEA_LOOK.gateT, 16)); // (w: the whitecaps' cycles, folded to 16: a half float holds the fraction)
    // (waves 1 and 3: the whole periods at the anchor, so a crest keeps its number as the anchor moves: the folded phase's
    // own count, less a constant)
    const cnt = (i) => (i < n ? md(Math.floor((W[i * 6 + 2] * (W[i * 6] * e0 + W[i * 6 + 1] * n0) - W[i * 6 + 4] * t - W[i * 6 + 5]) / (2 * Math.PI) + 0.5), 1024) : 0);
    U.uSeaN.value.set(cnt(1), cnt(3), st.br, 0);
    let sa = 0; for (let i = 0; i < n; i++) sa += W[i * 6 + 3];
    // (z: 1 / the sea state's highest crest, for the heights' share; w: the light through the crests, the sea state's
    // while the Sun is up, gone as it sets)
    U.uSeaF.value.set(st.rN, st.rF, sa > 0 ? 1 / sa : 0, st.sss * smoothstep(0, 0.1, S.sunV.y));
    U.uSeaG.value.set(st.st, st.sl, st.grp, 0); // (Rough's foam lanes (a uniform's branch: no other program), the slopes' scale, the groups near)
    const pe = SEA_LOOK.per;
    U.uSeaO.value.set(md(e0, pe), md(n0, pe), 0, 0);
    U.uSeaT.value = t; // (seaInfo: the drawn clock)
  }

  // ------------------------------------------------------------------ the sea near a ship (the ships update) [WP2]
  // The physics' sea has swell (ship.js §waves: Ship.wave(e, n, t), four directional sines, faded in shallow water). The
  // drawn sea is the terrain patch's flat sheet everywhere but round a ship: while a hydro vessel (v.hydro) is within
  // SHIP.SWELL.near of the camera and the camera is under SHIP.SWELL.alt, a grid of N × N cells round the camera's point on
  // the sea (High 128 at 4 m, Low 64 at 6 m; its lattice fixed to whole cells of game east and z, recentred when the
  // camera strays an eighth of it: the new one filled behind the one on show, SWL_SLICE ms a frame, and swapped in
  // whole) is drawn instead, its vertices lifted in the vertex shader by the very same sines
  // (SWELL_FN, its uniforms Ship.waveUniforms packs: per component vec4(east, north, k, amplitude) and vec2(ω, phase at
  // the grid's origin now), folded on the CPU in double precision so no float32 phase blows up far from the pad), its
  // normals the sines' slopes. Each vertex's share of the swell (aSwell.z): the depth's fade (smoothstep over SHIP.FADE:
  // none in harbours and the shallows) times the edge's (1 − smoothstep(0.7, 0.95) of its half width: flat sea at its
  // border, where it meets the ocean exactly). Its colours, its water attribute (depth, surf, presence) and its UVs are
  // the patch's own ocean's at each vertex (bilinear on the patch's grid, worked out again when the patch is replaced),
  // so the water's depth, foam, Fresnel and ripples (waterHook) carry on across its edge. The ocean is cut away under it
  // (uSeaHole: a rectangle in the patch's UVs, in the ocean's own fragments only: a vertex at sea level; lakes and the
  // veils over sinking things keep theirs). With no ship near, the grid is hidden (never built in a flight without
  // one), the hole is (1, 1, 0, 0) and nothing is called: an old scene draws and costs as before.
  // Wakes: the nearest SHIP.WAKE.n hydro vessels within WAKE.near of the camera making way leave a ribbon of foam dropped
  // at the stern every WAKE.dt s (WAKE.pts points: its life), widening by WAKE.grow of the beam a second and fading, and
  // two thin Kelvin arms spreading at WAKE.kelvin° from the bow for WAKE.kelvinT s; their points are where the water was,
  // so the wake stays where it was laid. One mesh, one draw, lifted by the same sines and drawn over the water (WAKE_VS).
  const SWELL_FN = `
uniform vec4 uSwW[ 4 ];
uniform vec2 uSwP[ 4 ];
vec3 obSwell( vec2 p ) {
	vec3 o = vec3( 0.0 );
	for ( int i = 0; i < 4; i ++ ) {
		vec4 w = uSwW[ i ];
		float ph = w.z * dot( w.xy, p ) + uSwP[ i ].y;
		o.x += w.w * sin( ph );
		o.yz += ( w.w * w.z * cos( ph ) ) * w.xy;
	}
	return o;
}`;
  // (obSwell: the height (x) and its slopes east (y) and north (z) at p, metres east and north of the grid's origin, as
  // Ship.wave(e, n, t) has them there)
  const SWELL_NV = `#include <beginnormal_vertex>
	vec3 obUp = objectNormal, obE = normalize( vec3( obUp.y, - obUp.x, 0.0 ) ), obN = cross( obUp, obE );
	vec3 obW = obSwell( aSwell.xy ) * aSwell.z;
#ifndef OB_SEA
	objectNormal = normalize( obUp - obW.y * obE - obW.z * obN );
#endif`;
  // ([WP15] with the sea's looks the grid's normal stays the sphere's and the pixel tilts it by the same waves as the
  // ocean round it (SEA_FS_B): the two are shaded alike, so the grid's edge doesn't show)
  // (the grid's frame: x east, y up, z south; a vertex's up its normal attribute, east (up.y, −up.x, 0) and north up × east)
  const WAKE_VS = `${LOGV}#include <fog_pars_vertex>
${SWELL_FN}
attribute vec3 aSwell;
attribute vec4 aWk;
attribute float aWf;
varying vec4 vWk;
varying float vWf;
void main() {
	vec3 w = obSwell( aSwell.xy ) * aSwell.z;
	vec4 mvPosition = modelViewMatrix * vec4( position + normal * ( w.x + 0.06 ), 1.0 );
	float d = max( length( mvPosition.xyz ), 1e-3 );
	gl_Position = projectionMatrix * vec4( mvPosition.xyz * ( 1.0 - min( 0.2, ( 0.05 + 2e-4 * d ) / d ) ), 1.0 );
	vWk = aWk; vWf = aWf;
	#include <logdepthbuf_vertex>
	#include <fog_vertex>
}`;
  const WAKE_FS = `${LOGF}#include <fog_pars_fragment>
uniform vec3 uFoam;
uniform float uWkT;
varying vec4 vWk;
varying float vWf;
float obN2( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
	float a = fract( sin( dot( i, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ), b = fract( sin( dot( i + vec2( 1.0, 0.0 ), vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
	float c = fract( sin( dot( i + vec2( 0.0, 1.0 ), vec2( 127.1, 311.7 ) ) ) * 43758.5453 ), e = fract( sin( dot( i + vec2( 1.0 ), vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
	return mix( mix( a, b, f.x ), mix( c, e, f.x ), f.y ); }
void main() {
	#include <logdepthbuf_fragment>
	float x = abs( vWk.x ), core = 1.0 - x * x;
	vec2 bo = vec2( 1.3, - 0.9 ) * uWkT * vWf; // ([WP15] fresh water churns: the screws' wash, the bow wave, the collar)
	float n = 0.55 * obN2( ( vWk.zw + bo ) * 0.45 ) + 0.45 * obN2( ( vWk.zw - bo ) * 1.7 );
	float a = vWk.y * core * core * smoothstep( 0.25, 0.75, n + 0.45 * core + 0.2 * vWf );
#ifdef OB_FOG
#ifdef GL_FRAGMENT_PRECISION_HIGH
	a *= 1.0 - obFog( fogDensity, length( vFogPos ), dot( vFogPos, viewMatrix[ 1 ].xyz ) );
#else
	a *= 1.0 - obHaze();
#endif
#endif
	if ( a < 0.004 ) discard;
	gl_FragColor = vec4( uFoam * mix( vec3( 1.0 ), vec3( 0.62, 0.93, 0.9 ), 0.45 * vWf * ( 1.0 - n ) ), a );
	${OUT}
}`;
  // (vWk: x across the ribbon −1..1, y its opacity, zw where it is (m east and north, wrapped every 2 km) for the foam's
  // breaking up; lifted 6 cm and drawn a little nearer than it is, so it lies on the water it was laid on; [WP15] vWf how
  // fresh: churned, aerated water, green-white and boiling (uWkT, the sea's clock), in the screws' wash, the bow wave and
  // the collar, plain foam breaking up as it ages)
  const SWL = {
    on: false, wantWarm: false, frame: null, mesh: null, mat: null, N: 0, cell: 0, half: 0, hi: null, aA: 0, zA: 0, eA: 0, b: null, pgen: -1, pver: -1,
    bufs: [], cur: 0, job: null, jobBuf: null, jobA: null, due: Infinity, jobMs: 0, slices: 0, sliceLast: 0, slice: 0, sliceMax: 0, frames: 0,
    recentres: 0, rebuilds: 0, ms: 0, msMax: 0, U: null, amax: 0, wk: new Map(), wmesh: null, wmat: null, wn: 0, wverts: 0, near: null,
    cols: null, rows: null, // (the bilinear lookups into the patch's grid: per column [i0, t], per row [j0, t])
  };
  const SWLOC = {}, SWLOC2 = {};
  let SWF = null; // (Ship.waveUniforms' answer: 6 numbers a component)
  const swellOK = () => typeof Ship !== 'undefined' && typeof SHIP !== 'undefined';
  // The water's hook, then the swell: the grid's vertices lifted and their normals tilted (OB_SWELL)
  function swellHook(sh) {
    waterHook.call(this, sh);
    sh.uniforms.uSwW = S.swU.uSwW; sh.uniforms.uSwP = S.swU.uSwP; sh.uniforms.uSwUV = S.swU.uSwUV;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aSwell;\nuniform vec3 uSwUV;' + SWELL_FN)
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_NORMALMAP\n\tvNormalMapUv = ( normalMapTransform * vec3( uSwUV.xy + vec2( uv.x * uSwUV.z, uv.y ), 1 ) ).xy;\n#endif') // (its UVs: metres west and south of its middle; uSwUV, where that is in the patch's)
      .replace('#include <beginnormal_vertex>', SWELL_NV).replace('#include <begin_vertex>', '#include <begin_vertex>\n\ttransformed += obUp * obW.x;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n#ifdef OB_SEA\n\tgl_Position = projectionMatrix * vec4( mvPosition.xyz * 0.99995, 1.0 );\n#endif'); // ([WP15] its edge: swellMat)
  }
  // its material: the ocean's (a clone, its defines and stencil kept in step with it each frame) with OB_SWELL
  function swellMat() {
    if (!S.swU) S.swU = { uSwW: { value: new Float32Array(16) }, uSwP: { value: new Float32Array(8) }, uSwUV: { value: new THREE.Vector3(0, 0, 1) } };
    if (!SWL.mat) {
      const m = (SWL.mat = terr.oceanMat.clone());
      m.defines = { ...terr.oceanMat.defines, OB_SWELL: '' }; m.onBeforeCompile = swellHook;
    }
    const m = SWL.mat, o = terr.oceanMat;
    for (const k of ['OB_HI', 'OB_DEEP', 'OB_SEA']) if ((k in o.defines) !== (k in m.defines)) { if (k in o.defines) m.defines[k] = ''; else delete m.defines[k]; m.needsUpdate = true; }
    if (m.stencilWrite !== o.stencilWrite) Object.assign(m, { stencilWrite: o.stencilWrite, stencilWriteMask: o.stencilWriteMask, stencilFunc: o.stencilFunc, stencilRef: o.stencilRef, stencilFuncMask: o.stencilFuncMask });
    m.visible = o.visible;
    // ([WP15] with the sea's looks the grid is drawn before the ocean and a hair nearer (swellHook), so the ocean fails
    // the depth test wherever the grid is drawn: their edge neither doubles nor gaps, where a dotted line showed)
    if (SWL.mesh) SWL.mesh.renderOrder = 'OB_SEA' in m.defines ? 0.9 : 1;
    return m;
  }
  // The grid (N cells a side, cell m each), made once per quality, twice over: positions, normals (the sphere's up),
  // colours (rgba), the water attribute and aSwell filled by swellJob; UVs and the index fixed and shared
  function swellAlloc(hi) {
    const [N, cell] = hi ? SHIP.SWELL.high : SHIP.SWELL.low;
    if (SWL.mesh && SWL.N === N && SWL.cell === cell) return;
    if (SWL.mesh) { SWL.frame.remove(SWL.mesh); for (const B of SWL.bufs) B.g.dispose(); }
    const n1 = N + 1, V = n1 * n1, half = (N * cell) / 2, A = (k) => new THREE.BufferAttribute(new Float32Array(V * k), k).setUsage(THREE.DynamicDrawUsage);
    const idx = new (V > 65535 ? Uint32Array : Uint16Array)(N * N * 6), uv = new Float32Array(V * 2);
    let k = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * n1 + i, b = a + 1, c = a + n1, d = c + 1; idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d; } // (its columns run east, the patch's west: turned the other way round)
    for (let j = 0; j < n1; j++) for (let i = 0; i < n1; i++) { uv[(j * n1 + i) * 2] = -(i * cell - half) / TILE; uv[(j * n1 + i) * 2 + 1] = (j * cell - half) / TILE; } // (where it is in the patch's UVs: uSwUV, the swell's hook)
    const I = new THREE.BufferAttribute(idx, 1), UV = new THREE.BufferAttribute(uv, 2);
    // two grids: the one on show and the one being filled behind it (swellJob), swapped when it is done
    SWL.bufs = [0, 1].map(() => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', A(3)); g.setAttribute('normal', A(3)); g.setAttribute('color', A(4)); g.setAttribute('aWater', A(3)); g.setAttribute('uv', UV); g.setAttribute('aSwell', A(3));
      g.setIndex(I);
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), half * 1.5 + 10);
      return { g, anc: null, P: null, pgen: -1, pver: -1, cols: new Float64Array(n1 * 2), rows: new Float64Array(n1 * 2), cs: new Float64Array(n1 * 2) };
    });
    if (!SWL.frame) { SWL.frame = new THREE.Group(); SWL.frame.visible = false; localWorld.add(SWL.frame); }
    SWL.mesh = new THREE.Mesh(SWL.bufs[0].g, swellMat());
    SWL.mesh.renderOrder = 1; SWL.mesh.receiveShadow = false; SWL.mesh.frustumCulled = true;
    SWL.frame.add(SWL.mesh);
    Object.assign(SWL, { N, cell, half, cur: 0, job: null, jobBuf: null });
  }
  // where the patch's grid has a point s m along its columns (or rows): the cell's first index and how far into it
  function gridAt(sx, n, span, s, out, k) {
    const u = clamp(s / span, -1, 1), f = n + n * Math.sign(u) * Math.pow(Math.abs(u), 1 / PW);
    let i = clamp(Math.floor(f), 0, 2 * n - 1);
    if (sx[i] > s && i > 0) i--; else if (sx[i + 1] < s && i < 2 * n - 1) i++;
    out[k] = i; out[k + 1] = clamp((s - sx[i]) / Math.max(1e-9, sx[i + 1] - sx[i]), 0, 1);
  }
  // Fill grid B round (aA, zA) a row at a time, yielding once the frame's slice (SWL.due) is spent: positions on the
  // sphere (from the frame at aA, the mesh at the anchor's point), the ocean's colours and water read off the patch on
  // show (bilinear on its grid), each vertex's share of the swell. Its UVs are fixed (uSwUV places them in the patch's)
  const SWL_SLICE = 0.6; // ms a frame (a 4× slowed phone's too: its rows are 30-40 µs, so a frame overruns by one at most)
  function* swellJob(B, b, aA, zA, eA) {
    const P = patch, R = b.radius, N = SWL.N, n1 = N + 1, cell = SWL.cell, half = SWL.half, at = B.g.attributes, gen = patchGen, ver = P.ver;
    const pos = at.position.array, nor = at.normal.array, col = at.color.array, wat = at.aWater.array, sw = at.aSwell.array;
    const oc = P.ocean.geometry.attributes.color.array, ow = P.ocean.geometry.attributes.aWater.array, nc = P.nc, span = P.span, kl = P.kl;
    const phA = zA / R, ya = R * Math.cos(phA) - R, za = R * Math.sin(phA), F0 = SHIP.FADE[0], F1 = SHIP.FADE[1], E0 = SHIP.SWELL.edge[0] * half, E1 = SHIP.SWELL.edge[1] * half;
    const cols = B.cols, rows = B.rows, cs = B.cs, da = wrapAngle(aA - P.a0) * R * kl;
    for (let i = 0; i < n1; i++) { const le = i * cell - half; gridAt(P.sx, P.n, span, da - le * kl, cols, i * 2); cs[i * 2] = Math.sin(-le / R); cs[i * 2 + 1] = Math.cos(-le / R); } // (east is decreasing angle: the patch's columns run west)
    for (let j = 0; j < n1; j++) gridAt(P.sz, P.m, span, zA + j * cell - half - P.z0, rows, j * 2);
    const sm = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
    for (let j = 0; j < n1; j++) {
      if (performance.now() > SWL.due) yield;
      const z = zA + j * cell - half, ph = z / R, cp = Math.cos(ph), sp = Math.sin(ph), j0 = rows[j * 2], tz = rows[j * 2 + 1], ln = -(j * cell - half), R0 = R * sp - za;
      for (let i = 0; i < n1; i++) {
        const k = j * n1 + i, le = i * cell - half, ux = -cp * cs[i * 2], uy = cp * cs[i * 2 + 1], k3 = k * 3, k4 = k * 4;
        pos[k3] = R * ux; pos[k3 + 1] = R * uy - R - ya; pos[k3 + 2] = R0;
        nor[k3] = ux; nor[k3 + 1] = uy; nor[k3 + 2] = sp;
        const i0 = cols[i * 2], tx = cols[i * 2 + 1], a = j0 * nc + i0, c = a + nc, a4 = a * 4, c4 = c * 4, a3 = a * 3, c3 = c * 3;
        const w0 = (1 - tx) * (1 - tz), w1 = tx * (1 - tz), w2 = (1 - tx) * tz, w3 = tx * tz;
        col[k4] = oc[a4] * w0 + oc[a4 + 4] * w1 + oc[c4] * w2 + oc[c4 + 4] * w3;
        col[k4 + 1] = oc[a4 + 1] * w0 + oc[a4 + 5] * w1 + oc[c4 + 1] * w2 + oc[c4 + 5] * w3;
        col[k4 + 2] = oc[a4 + 2] * w0 + oc[a4 + 6] * w1 + oc[c4 + 2] * w2 + oc[c4 + 6] * w3;
        col[k4 + 3] = oc[a4 + 3] * w0 + oc[a4 + 7] * w1 + oc[c4 + 3] * w2 + oc[c4 + 7] * w3;
        const dep = (wat[k3] = ow[a3] * w0 + ow[a3 + 3] * w1 + ow[c3] * w2 + ow[c3 + 3] * w3);
        wat[k3 + 1] = ow[a3 + 1] * w0 + ow[a3 + 4] * w1 + ow[c3 + 1] * w2 + ow[c3 + 4] * w3;
        wat[k3 + 2] = ow[a3 + 2] * w0 + ow[a3 + 5] * w1 + ow[c3 + 2] * w2 + ow[c3 + 5] * w3;
        const r = Math.sqrt(le * le + ln * ln);
        sw[k3] = le; sw[k3 + 1] = ln; sw[k3 + 2] = sm((dep - F0) / (F1 - F0)) * (1 - sm((r - E0) / (E1 - E0)));
      }
    }
    for (const k of ['position', 'normal', 'color', 'aWater', 'aSwell']) at[k].needsUpdate = true;
    Object.assign(B, { anc: { aA, zA, eA, ya, za }, P, pgen: gen, pver: ver });
  }
  // Run the fill behind a slice at a time (all of it with due Infinity); done and still the patch's: swap it in
  function swellRun(due) {
    const t0 = performance.now();
    SWL.due = due;
    let r = SWL.job.next();
    const ms = performance.now() - t0;
    SWL.jobMs += ms; SWL.slices++; SWL.sliceMax = Math.max(SWL.sliceMax, ms); SWL.sliceLast = Math.max(SWL.sliceLast, ms);
    if (!r.done) return;
    const B = SWL.jobBuf;
    SWL.job = null; SWL.jobBuf = null;
    if (B.P !== patch || B.pver !== patch.ver) return; // (the patch was replaced meanwhile: filled again next frame)
    SWL.cur = SWL.bufs.indexOf(B); SWL.mesh.geometry = B.g;
    SWL.rebuilds++; SWL.ms = SWL.jobMs; SWL.msMax = Math.max(SWL.msMax, SWL.jobMs); SWL.slice = SWL.sliceLast; SWL.frames = SWL.slices;
    note('swell', SWL.jobMs); note('swellSlice', SWL.sliceLast);
  }
  function swellStart(b, aA, zA, eA) {
    const B = SWL.bufs[1 - SWL.cur];
    SWL.job = swellJob(B, b, aA, zA, eA); SWL.jobBuf = B; SWL.jobMs = 0; SWL.slices = 0; SWL.sliceLast = 0;
  }

  // the hole in the ocean: the grid less a quarter metre all round, in the patch's UVs ([WP15] with the sea's looks, the
  // grid less its flat outer band (past SHIP.SWELL.edge[1] of its half width): there the grid, drawn first and a hair
  // nearer, wins the depth test sample by sample, so its edge has no partly covered pixels with the ocean discarded
  // under them, the dotted line its far edge showed at a glance)
  function swellHole() {
    const P = patch, R = SWL.b.radius, h = 'OB_SEA' in terr.oceanMat.defines ? SWL.half * SHIP.SWELL.edge[1] : SWL.half - 0.25, da = wrapAngle(SWL.aA - P.a0) * R * P.kl, u = (s) => (s + P.uo) / TILE;
    S.seaHole.value.set(u(da - h * P.kl), (SWL.zA - h - P.z0 + P.vo) / TILE, u(da + h * P.kl), (SWL.zA + h - P.z0 + P.vo) / TILE);
  }
  // Each frame: is a ship near (the swell on), where the grid is, the waves' uniforms now, the wakes. cam: the camera's
  // place (body-relative sim), camAlt its height; F's vessels are only looked at for v.hydro
  // (each frame: the swell and the wakes, then the sea's looks, which take their anchor from the swell's grid: seaFrame)
  function updateSwell(F, b, rx, ry, rz, camAlt) {
    seaClock(F); // [WP15]
    swellFrame(F, b, rx, ry, rz, camAlt);
    seaFrame(F, b, rx, ry, rz); // [WP15]
  }
  function swellFrame(F, b, rx, ry, rz, camAlt) {
    let near = null, nd = Infinity;
    if (b && b.ocean && swellOK()) for (const v of F.vessels) {
      if (!v.hydro || v.body !== b || !v.parts.length) continue;
      const d = Math.hypot(v.x - rx, v.y - ry, v.z - rz);
      if (d < nd) { nd = d; near = v; }
    }
    SWL.near = near;
    // the ocean's hole is compiled in only while this flight has a ship (one program built as she comes; none without)
    const od = terr.oceanMat.defines, hole = !!near;
    if (hole !== ('OB_SEAHOLE' in od)) { if (hole) od.OB_SEAHOLE = ''; else delete od.OB_SEAHOLE; terr.oceanMat.needsUpdate = true; }
    const want = !!near && nd < SHIP.SWELL.near && camAlt < SHIP.SWELL.alt && patch.ready && patch.b === b && !!patch.ocean && patch.ocean.visible;
    const warm = !want && !!near && S.warm > 0 && patch.ready && patch.b === b; // (a ship in this flight: its program compiled while loading)
    if (!want && !warm) {
      if (SWL.on || (SWL.frame && SWL.frame.visible)) { SWL.frame.visible = false; S.seaHole.value.set(1, 1, 0, 0); if (SWL.mesh) SWL.mesh.visible = false; }
      SWL.on = false; SWL.job = null; SWL.jobBuf = null;
      if (near) updateWakes(F, b, rx, ry, rz, false); else if (SWL.wmesh) { SWL.wmesh.visible = false; SWL.wk.clear(); }
      return;
    }
    swellAlloc(Settings.high);
    swellMat();
    SWL.b = b;
    // the grid on show; a new one filled behind it (a slice a frame) when the camera strays an eighth of it from its
    // middle or the patch under it is replaced, swapped in when done; none on show yet: nothing drawn till the first is
    const L = Terrain.locate(b, rx, ry, rz, SWLOC), cell = SWL.cell, eC = -wrapAngle(L.a - EARTH.padAngle) * b.radius, lim = SWL.half * SHIP.SWELL.recentre;
    let A = SWL.bufs[SWL.cur].anc;
    const strayed = !A || Math.abs(eC - A.eA) > lim || Math.abs(L.z - A.zA) > lim;
    if (SWL.job && strayed && SWL.jobBuf && Math.abs(eC - SWL.jobA.eA) > 2 * lim) SWL.job = null; // (the camera ran off from the one being filled: start again)
    if (!SWL.job && (strayed || SWL.bufs[SWL.cur].pgen !== patchGen || SWL.bufs[SWL.cur].pver !== patch.ver)) {
      const eA = strayed ? Math.round(eC / cell) * cell : A.eA, zA = strayed ? Math.round(L.z / cell) * cell : A.zA;
      SWL.jobA = { eA }; swellStart(b, EARTH.padAngle - eA / b.radius, zA, eA);
      if (strayed) SWL.recentres++;
    }
    if (SWL.job) swellRun(A || !(S.warm > 0) ? performance.now() + SWL_SLICE : Infinity); // (all at once only while the flight loads)
    A = SWL.bufs[SWL.cur].anc;
    const on = want && !!A;
    if (A) { SWL.aA = A.aA; SWL.zA = A.zA; SWL.eA = A.eA; SWL.mesh.position.set(0, A.ya, A.za); }
    if (!A) { SWL.frame.visible = false; SWL.on = false; S.seaHole.value.set(1, 1, 0, 0); return; }
    placeFrame(SWL.frame, b, SWL.aA, F.time);
    SWL.frame.visible = true;
    SWL.on = on;
    SWL.mesh.visible = true;
    if (on) swellHole(); else S.seaHole.value.set(1, 1, 0, 0);
    // the grid's UVs in the patch's (as the ocean's own: its columns along the equator at the patch's kl, rows in z)
    const Pp = patch, R = b.radius;
    S.swU.uSwUV.value.set((wrapAngle(SWL.aA - Pp.a0) * R * Pp.kl + Pp.uo) / TILE, (SWL.zA - Pp.z0 + Pp.vo) / TILE, Pp.kl);
    // the waves now: Ship.waveUniforms packs [east, north, k, amplitude, ω, phase] per component for the grid's origin
    if (!SWF) SWF = new Float32Array(SHIP.WAVES.length * 6);
    const U = Ship.waveUniforms(SWL.eA, -SWL.zA, Ship.seaT(F), SWF), W4 = S.swU.uSwW.value, P2 = S.swU.uSwP.value, n = Math.min(4, (U.length / 6) | 0);
    for (let i = 0; i < 4; i++) {
      const o = i * 6, ok = i < n;
      W4[i * 4] = ok ? U[o] : 1; W4[i * 4 + 1] = ok ? U[o + 1] : 0; W4[i * 4 + 2] = ok ? U[o + 2] : 0; W4[i * 4 + 3] = ok && on && !api.bench.swellFlat ? U[o + 3] : 0; // ([WP15] swellFlat: tests, the grid's heights flat, its shading the sea's)
      P2[i * 2] = ok ? U[o + 4] : 0; P2[i * 2 + 1] = ok ? U[o + 5] : 0;
    }
    SWL.amax = Math.abs(W4[3]) + Math.abs(W4[7]) + Math.abs(W4[11]) + Math.abs(W4[15]); // (the highest a crest can stand: the camera keeps over it)
    const g = SWL.mesh.geometry; // (warming: on show with nothing drawn, so three builds its program; the wakes' too)
    if (!on) { g.setDrawRange(0, 0); SWL.mesh.frustumCulled = false; wakeAlloc(); SWL.wmesh.visible = true; SWL.wmesh.geometry.setDrawRange(0, 0); return; }
    for (const B of SWL.bufs) if (B.g.drawRange.count !== Infinity) B.g.setDrawRange(0, Infinity);
    SWL.mesh.frustumCulled = true;
    updateWakes(F, b, rx, ry, rz, on);
  }

  // ---- wakes
  function wakeMat() {
    if (SWL.wmat) return SWL.wmat;
    S.wakeU = Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.fog), { uSwW: S.swU.uSwW, uSwP: S.swU.uSwP, uFoam: { value: new THREE.Color(1, 1, 1) }, uWkT: { value: 0 } });
    SWL.wmat = smat({ uniforms: S.wakeU, vertexShader: WAKE_VS, fragmentShader: WAKE_FS, defines: { OB_NOFOG: '' }, fog: true, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    return SWL.wmat;
  }
  const WK_MAX = () => SHIP.WAKE.n * (SHIP.WAKE.pts + 1 + 2 * (Math.ceil(SHIP.WAKE.kelvinT / SHIP.WAKE.dt) + 1) + 2 * ((SHIP.WAKE.collar || 0) + 1)) * 2; // ([WP15] and the collar's two sides)
  function wakeAlloc() {
    if (SWL.wmesh) return;
    const V = WK_MAX(), g = new THREE.BufferGeometry(), A = (k) => new THREE.BufferAttribute(new Float32Array(V * k), k).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', A(3)); g.setAttribute('normal', A(3)); g.setAttribute('aSwell', A(3)); g.setAttribute('aWk', A(4)); g.setAttribute('aWf', A(1));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(V * 3), 1).setUsage(THREE.DynamicDrawUsage));
    if (!S.swU) swellMat();
    SWL.wmesh = new THREE.Mesh(g, wakeMat());
    SWL.wmesh.renderOrder = 1.5; SWL.wmesh.frustumCulled = false; SWL.wmesh.visible = false;
    if (!SWL.frame) { SWL.frame = new THREE.Group(); SWL.frame.visible = false; localWorld.add(SWL.frame); }
    SWL.frame.add(SWL.wmesh);
  }
  // A hydro vessel's wake geometry (cached per v.sh): its stern and bow along its forward axis, its beam
  function wakeShape(v) {
    const sh = v.sh;
    if (sh._wk) return sh._wk;
    const F0 = v.pilot && v.pilot.F ? v.pilot.F : { x: 1, y: 0, z: 0 };
    let lo = Infinity, hi = -Infinity, zl = Infinity, zh = -Infinity, sx = 0, sy = 0, bx = 0, by = 0;
    for (const r of sh.rings) for (let k = 0; k < r.P.length; k += 3) {
      const x = r.P[k], y = r.P[k + 1], z = r.P[k + 2], f = x * F0.x + y * F0.y;
      if (f < lo) { lo = f; sx = x; sy = y; }
      if (f > hi) { hi = f; bx = x; by = y; }
      zl = Math.min(zl, z); zh = Math.max(zh, z);
    }
    if (!(hi > lo)) { const B = v.bounds; sx = B.minX; bx = B.maxX; sy = by = v.com.y; zl = -1; zh = 1; }
    return (sh._wk = { sx, sy, bx, by, zc: (zl + zh) / 2, beam: Math.max(0.5, zh - zl) });
  }
  // where a part-space point lies on the sea: its (a, z) and the vessel's starboard there, m east and z per m
  function wakeSpot(v, x, y, z, o) {
    const p = v.toWorld(x, y, z), L = Terrain.locate(v.body, p.x, p.y, p.z, SWLOC2), R = v.body.radius;
    const s = v.axis(0, 0, 1), q = { x: p.x + s.x, y: p.y + s.y, z: p.z + s.z }, a = L.a, zz = L.z, M = Terrain.locate(v.body, q.x, q.y, q.z, SWLOC2);
    o.a = a; o.z = zz; o.la = -wrapAngle(M.a - a) * R; o.lz = M.z - zz;
    const l = Math.hypot(o.la, o.lz) || 1; o.la /= l; o.lz /= l;
    return o;
  }
  const WKP = { a: 0, z: 0, la: 0, lz: 0 }, WKB = { a: 0, z: 0, la: 0, lz: 0 };
  // [WP15] the hull's design waterline, bow to stern (cached per v.sh): each physics ring that has one (its keel under
  // the waterline), its two waterline points in part space (the ring's points SHULL_NK + 1 and K − SHULL_NK − 1) and how
  // far forward it is; the foam collar and the bow wave lie along it
  function wakeCollar(v) {
    const sh = v.sh;
    if (sh._wc) return sh._wc;
    const F0 = v.pilot && v.pilot.F ? v.pilot.F : { x: 1, y: 0, z: 0 }, L = [], i = SHULL_NK + 1;
    for (const r of sh.rings) {
      const R = r.R, S = r.p && r.p.def.shull, P = r.P, j = (R && R.K ? R.K : 0) - i;
      if (!R || !S || !(R.yk < S.wl) || j <= i || P.length < 3 * R.K) continue;
      L.push({ f: P[3 * i] * F0.x + P[3 * i + 1] * F0.y, p: [P[3 * i], P[3 * i + 1], P[3 * i + 2]], s: [P[3 * j], P[3 * j + 1], P[3 * j + 2]] });
    }
    L.sort((a, b) => b.f - a.f);
    const n = SHIP.WAKE.collar || 0;
    if (L.length > n) { const K = []; for (let k = 0; k < n; k++) K.push(L[Math.round((k * (L.length - 1)) / Math.max(1, n - 1))]); L.length = 0; L.push(...K); }
    return (sh._wc = L);
  }
  const WCL = { x: 0, y: 0, z: 0, a: 0 }, WCR = { x: 0, y: 0, z: 0, a: 0 }, SEA_SLAP = { calm: 0, moderate: 0.1, rough: 0.22 };
  function updateWakes(F, b, rx, ry, rz, swell) {
    // ([WP15] a ship's wake is recorded while she is within WAKE.keep m (the 2n nearest), drawn while within WAKE.near
    // (the n nearest): a minute-long wake is there whole when the camera comes back, or a plane comes in from afar)
    const WK = SHIP.WAKE, t = F.time, list = [], keep = Math.max(WK.near, WK.keep || 0);
    for (const v of F.vessels) {
      if (!v.hydro || v.body !== b || !v.parts.length || !v.sh || !v.sh.rings || !v.sh.rings.length) continue;
      const d = Math.hypot(v.x - rx, v.y - ry, v.z - rz);
      if (d < keep) list.push([d, v]);
    }
    list.sort((p, q) => p[0] - q[0]);
    if (list.length > 2 * WK.n) list.length = 2 * WK.n;
    for (const [v, w] of SWL.wk) if (!list.some((e) => e[1] === v) || t < w.t - 1) SWL.wk.delete(v); // (gone, out of reach, or the time went back)
    if (!list.length && !SWL.wk.size) { if (SWL.wmesh) SWL.wmesh.visible = false; return; }
    wakeAlloc();
    // drop points: the stern's middle and the bow every WAKE.dt s while she makes way
    const TH = WK.thin || [Infinity, Infinity];
    let shown = 0;
    for (const [d, v] of list) {
      let w = SWL.wk.get(v);
      if (!w) SWL.wk.set(v, (w = { pts: [], bow: [], t: -Infinity, n: 0, rows: [], cs: [[], []] }));
      w.d = d; w.show = d < WK.near && shown < WK.n; if (w.show) shown++;
      const V = v.speed();
      if (t - w.t >= WK.dt && V > WK.vmin && !v.dead) {
        w.t = t;
        const S0 = wakeShape(v), s = wakeSpot(v, S0.sx, S0.sy, S0.zc, WKP), c = wakeSpot(v, S0.bx, S0.by, S0.zc, WKB);
        const dep = Math.max(0, -Terrain.heightAt(b, s.a, s.z)); // (the water's depth there, once: the swell's share at its points, whenever it comes on)
        w.dep = dep;
        w.pts.push({ a: s.a, z: s.z, la: s.la, lz: s.lz, t, hw: S0.beam * 0.42, V, dep, n: w.n++ });
        w.bow.push({ a: c.a, z: c.z, la: c.la, lz: c.lz, t, V, dep });
        // ([WP15] the old wake thinned as a point is dropped: every 4th point kept past thin[0] s, every 8th past
        // thin[1] s (2 s apart); the newest and the oldest always, so the ribbon keeps its ends)
        if (w.pts.length > 2) { let k = 0; for (let i = 0; i < w.pts.length; i++) { const q = w.pts[i], age = t - q.t; if (i === 0 || i === w.pts.length - 1 || age < TH[0] || q.n % (age < TH[1] ? 4 : 8) === 0) w.pts[k++] = q; } w.pts.length = k; }
        if (w.pts.length > WK.pts) w.pts.splice(0, w.pts.length - WK.pts);
      }
      while (w.pts.length && t - w.pts[0].t > WK.life) w.pts.shift();
      while (w.bow.length && t - w.bow[0].t > WK.kelvinT) w.bow.shift();
      w.v = v;
    }
    // fill the mesh: positions on the sphere from the grid's frame (its anchor), the swell's share there
    const g = SWL.wmesh.geometry, at = g.attributes, P = at.position.array, Nn = at.normal.array, Sw = at.aSwell.array, Wk = at.aWk.array, Wf = at.aWf.array, I = g.index.array;
    const R = b.radius, aA = SWL.aA, zA = SWL.zA, phA = zA / R, ya = R * Math.cos(phA) - R, za = R * Math.sin(phA), half = SWL.half || 1, E = SHIP.SWELL.edge, TK = Math.tan((WK.kelvin * Math.PI) / 180);
    if (!SWL.frame.visible) { // (no swell: the wakes' frame on its own anchor, the camera's spot)
      const L = Terrain.locate(b, rx, ry, rz, SWLOC), cell = 4;
      SWL.eA = Math.round(-wrapAngle(L.a - EARTH.padAngle) * R / cell) * cell; SWL.zA = Math.round(L.z / cell) * cell; SWL.aA = EARTH.padAngle - SWL.eA / R;
      placeFrame(SWL.frame, b, SWL.aA, F.time); SWL.frame.visible = true; if (SWL.mesh) SWL.mesh.visible = false;
      return updateWakes(F, b, rx, ry, rz, swell);
    }
    let nv = 0, ni = 0;
    const cap = WK_MAX();
    // ([WP15] a vertex, cheaply: its angle from the anchor and its latitude from the anchor's are small (a few km over the
    // radius), so their sines and cosines by their series, exact to double precision there; no hypot, no fmod: % on a
    // float is a call)
    const cA = Math.cos(phA), sA = Math.sin(phA), E0 = -wrapAngle(aA - EARTH.padAngle) * R, F0 = SHIP.FADE[0], F1 = SHIP.FADE[1], H0 = E[0] * half, H1 = E[1] * half;
    const vert = (a, z, across, alpha, dep, fresh) => {
      const d0 = a - aA, d = d0 > -Math.PI && d0 < Math.PI ? d0 : wrapAngle(d0), le = -d * R, g = (z - zA) / R, g2 = g * g, d2 = d * d, k = nv * 3;
      const cg = 1 - g2 * (0.5 - g2 / 24), sg = g * (1 - g2 * (1 / 6 - g2 / 120)), cd = 1 - d2 * (0.5 - d2 / 24), sd = d * (1 - d2 * (1 / 6 - d2 / 120));
      const cp = cA * cg - sA * sg, ux = -cp * sd, uy = cp * cd, uz = sA * cg + cA * sg;
      P[k] = R * ux; P[k + 1] = R * uy - R - ya; P[k + 2] = R * uz - za; Nn[k] = ux; Nn[k + 1] = uy; Nn[k + 2] = uz;
      const ln = -(z - zA);
      let f = 0;
      if (swell) f = smoothstep(F0, F1, dep) * (1 - smoothstep(H0, H1, Math.sqrt(le * le + ln * ln)));
      Sw[k] = le; Sw[k + 1] = ln; Sw[k + 2] = f;
      const e = le + E0, q = nv * 4;
      Wk[q] = across; Wk[q + 1] = alpha; Wk[q + 2] = e - Math.floor(e / 2048) * 2048; Wk[q + 3] = -z - Math.floor(-z / 2048) * 2048; Wf[nv] = fresh || 0;
      return nv++;
    };
    const ribbon = (pts, n = pts.length) => { // pts: [a, z, la, lz, half width, alpha, depth, fresh] from the oldest; quads between neighbours
      let prev = -1;
      for (let j = 0; j < n; j++) {
        const p = pts[j];
        if (nv + 2 > cap) break;
        const L = p[4], i0 = vert(p[0] - (p[2] * L) / R, p[1] + p[3] * L, 1, p[5], p[6], p[7]), i1 = vert(p[0] + (p[2] * L) / R, p[1] - p[3] * L, -1, p[5], p[6], p[7]);
        if (prev >= 0) { I[ni++] = prev; I[ni++] = prev + 1; I[ni++] = i0; I[ni++] = prev + 1; I[ni++] = i1; I[ni++] = i0; }
        prev = i0;
      }
    };
    const row = (A, i, a, z, la, lz, hw, al, dep, fr) => { const r = A[i] || (A[i] = new Array(8)); r[0] = a; r[1] = z; r[2] = la; r[3] = lz; r[4] = hw; r[5] = al; r[6] = dep; r[7] = fr; return r; }; // (the rows kept per wake: nothing made a frame)
    // ([WP15] the foam lasts about a minute: bright and churning in the screws' wash (WAKE.wash s), then spreading as
    // the square root of its age and fading to a faint trail (an eighth of its first), which goes in its last fifth)
    const wa = WK.wash || 4, foam = (age, V) => 0.85 * (0.12 + 0.88 * Math.exp(-age / 12)) * (1 - smoothstep(0.8 * WK.life, WK.life, age)) * clamp(V / 8, 0.3, 1) * (1 + 0.25 * (1 - smoothstep(0, wa, age)));
    // (a point's lateral offset: east by la·L, an angle of −la·L/R, and z by lz·L)
    for (const [v, w] of SWL.wk) {
      if (!w.show) continue; // (recorded, not drawn: out of reach)
      if (!w.pts.length && !w.bow.length) continue;
      const S0 = v.sh && v.sh._wk, M = w.rows;
      let m = 0;
      for (const p of w.pts) { const age = t - p.t; row(M, m++, p.a, p.z, p.la, p.lz, p.hw * (1 + 0.45 * Math.sqrt(age) + 0.02 * age), foam(age, p.V), p.dep, 1 - smoothstep(0, wa, age)); }
      if (S0 && !v.dead && w.pts.length && v.speed() > WK.vmin) { const s = wakeSpot(v, S0.sx, S0.sy, S0.zc, WKP); row(M, m++, s.a, s.z, s.la, s.lz, S0.beam * 0.42, foam(0, v.speed()), w.dep || 0, 1); }
      ribbon(M, m);
      for (const sg of [-1, 1]) {
        const arm = w.bow.map((p) => { const age = t - p.t, off = sg * p.V * age * TK, k = 1 - age / WK.kelvinT; return [p.a - (p.la * off) / R, p.z + p.lz * off, p.la, p.lz, 0.4 + 0.02 * age * p.V, 0.32 * k * smoothstep(0, 0.6, age) * clamp((p.V - 2) / 6, 0, 1), p.dep, 0.3]; }); // (thin at the bow, spreading and fading as it runs out)
        ribbon(arm);
      }
      // ([WP15] the foam collar where the hull meets the water, both sides, bow to stern, as she lies now: the bow wave
      // a white wedge at the stem growing with her speed, a thin collar along her sides, a little more at the stern; in
      // a sea, the waves slapping her sides even when she lies still. Within WAKE.cnear m of the camera only (a metre
      // or two of foam: a pixel or less past it), and cheaply: each waterline point's spot from her centre's by
      // locate's own derivatives (within a few cm over a hull's length), the rows kept per ship)
      if (!v.dead && w.d < (WK.cnear || Infinity)) {
        const C = wakeCollar(v), V = v.speed(), slap = SEA_SLAP[Ship.sea()] || 0, n = C.length;
        if (n >= 2 && (V > 0.5 || slap > 0)) {
          const f0 = C[0].f, f1 = C[n - 1].f, sp = Math.max(1e-3, f0 - f1), mv = clamp(V / 5, 0, 1), dep = w.dep || 0, A0 = w.cs[0], A1 = w.cs[1];
          const x0 = v.x, y0 = v.y, z0 = v.z, rh2 = x0 * x0 + y0 * y0, rh = Math.sqrt(rh2) || 1, r2 = rh2 + z0 * z0 || 1, a0 = Math.atan2(y0, x0), zc = Math.asin(clamp(z0 / Math.sqrt(r2), -1, 1)) * R;
          const ka = 1 / (rh2 || 1), kz = R / (rh * r2), cx = v.com.x, cy = v.com.y, cz = v.com.z || 0;
          const spot = (p, o) => { const d = qrot(v.q, p[0] - cx, p[1] - cy, p[2] - cz, o); o.a = a0 + (x0 * d.y - y0 * d.x) * ka; o.z = zc + (rh2 * d.z - z0 * (x0 * d.x + y0 * d.y)) * kz; return o; };
          for (let k = 0; k < n; k++) {
            const c = C[k], u = (f0 - c.f) / sp, bow = 1 - smoothstep(0, 0.22, u), stern = smoothstep(0.85, 1, u);
            const L1 = spot(c.p, WCL), L2 = spot(c.s, WCR);
            let la = -(L1.a - L2.a) * R, lz = L1.z - L2.z; const l = Math.hypot(la, lz) || 1; la /= l; lz /= l; // (across her, port-ward)
            const hw = 0.45 + V * (0.04 + 0.16 * bow) + 0.3 * stern * mv, al = clamp(mv * (0.4 + 0.55 * bow + 0.25 * stern) + slap * (0.6 + 0.4 * bow), 0, 0.95), fr = 0.4 + 0.5 * bow, o = 0.7 * hw; // (most of it outside her side: o)
            row(A0, k + 1, L1.a - (la * o) / R, L1.z + lz * o, la, lz, hw, al, dep, fr); row(A1, k + 1, L2.a + (la * o) / R, L2.z - lz * o, -la, -lz, hw, al, dep, fr);
          }
          // (the stem: the two sides meet ahead of the first waterline ring, by its half-breadth, along her way there)
          const c0 = A0[1], d0 = A1[1], c1 = A0[2], d1 = A1[2], m0a = (c0[0] + d0[0]) / 2, m0z = (c0[1] + d0[1]) / 2;
          let fe = -wrapAngle(m0a - (c1[0] + d1[0]) / 2) * R, fz = m0z - (c1[1] + d1[1]) / 2; const fl = Math.hypot(fe, fz) || 1; fe /= fl; fz /= fl;
          const hb = Math.hypot(-wrapAngle(c0[0] - d0[0]) * R, c0[1] - d0[1]) / 2;
          for (const A of w.cs) { const q = A[1]; row(A, 0, m0a - (fe * hb) / R, m0z + fz * hb, q[2], q[3], q[4] * 0.7, q[5], q[6], q[7]); }
          ribbon(A0, n + 1); ribbon(A1, n + 1);
        }
      }
    }
    if (S.wakeU) S.wakeU.uWkT.value = md(S.seaTD || 0, 1000); // (the drawn sea's clock: seaClock)
    g.setDrawRange(0, ni);
    for (const k of ['position', 'normal', 'aSwell', 'aWk', 'aWf']) { const A = at[k]; A.clearUpdateRanges(); A.addUpdateRange(0, Math.max(1, nv) * A.itemSize); A.needsUpdate = true; }
    g.index.clearUpdateRanges(); g.index.addUpdateRange(0, Math.max(1, ni)); g.index.needsUpdate = true;
    SWL.wmesh.position.set(0, ya, za);
    SWL.wmesh.visible = ni > 0 && api.bench.wake !== false;
    SWL.wn = SWL.wk.size; SWL.wverts = nv;
    let wAge = 0, wPts = 0, wCol = 0, wA = 0, wGap = 0, wRec = 0;
    for (const [v, w] of SWL.wk) {
      wRec++;
      if (!w.show) continue;
      if (w.pts.length) wAge = Math.max(wAge, t - w.pts[0].t);
      for (const q of w.pts) if (Math.abs(t - q.t - 50) < 1.5) wA = Math.max(wA, foam(t - q.t, q.V)); // (the foam 50 s old)
      for (let i = 1; i < w.pts.length; i++) wGap = Math.max(wGap, w.pts[i].t - w.pts[i - 1].t);
      wPts += w.pts.length; if (v.sh && v.sh._wc) wCol = Math.max(wCol, v.sh._wc.length);
    }
    Object.assign(SWL, { wAge, wPts, wCol, wA, wGap, wRec }); // (tests: swellInfo)
    // the foam's light: the Sun's on it and the sky's, as the water's diffuse sees them
    const sunUp = Math.max(0, S.sunV.y), c = S.wakeU.uFoam.value;
    const ks = S.sun.intensity * sunUp * 0.22, kh = S.hemi.intensity * 0.3, sc = S.sun.color, hc = S.hemi.color;
    c.r = Math.min(sc.r * ks + hc.r * kh, 1.2) * 0.93; c.g = Math.min(sc.g * ks + hc.g * kh, 1.2) * 0.96; c.b = Math.min(sc.b * ks + hc.b * kh, 1.2);
  }

  // ------------------------------------------------------------------ things sinking away through the water
  // Render only: when they go is the sim's (death.js: junk, ground wrecks, the sea rule), and nothing here is read back.
  // A wreck or a cold piece sinking away (v.sink) over water goes down through it (sinkDrop: to the bottom, at most
  // SINK_MAX m, slowly at first), and a craft that crashed into the water (v.dead, death.js's crash and sea rule) is
  // drawn going down (sinkGhost: its mesh kept, as it was when it hit): one with v.sea (death.js's record of how it went
  // in) by Death.seaPose, ploughing on along its way, nosing down and sinking fast when it hit fast, floating a moment
  // and sinking over SEA.slow s when it didn't; an aircraft without one (no death.js) sinking for SINK_GHOST s of the
  // sim's time. Each is drawn through the water by its own depth, not the bottom's: its pixels are marked in the stencil
  // (its slot, 1..WATER.sinks, nearest first), the water isn't drawn there, and a veil of the same water (OB_VEIL) is
  // drawn there instead, over it, absorbing by the depth of its top (sinkVeil), wholly the water's colour by the end.
  // No sinking thing, no stencil: the water draws as without them. (Sea crash fix: SINK_MAX 16 -> 60, so what sinks goes
  // to the sea bed or out of sight instead of hanging 16 m down; v.sea's plunge; up to SINK_SEA of them at once.)
  const SINK_MAX = 60, SINK_GHOST = 8, SINK_SEA = 6, LOCW = {}, VP = v3(), sinkCand = [], SQ = { x: 0, y: 0, z: 0, w: 1 }, QO = { x: 0, y: 0, z: 0, w: 1 }, GQ = { dt: 0, time: 0, rho: 0, quality: 'high' };
  // the water at a vessel (its surface's level and the bottom's, m), or null over dry ground or a deck
  function wetUnder(v) {
    const b = v.body;
    if (!b || !b.radius) return null;
    const L = Terrain.locate(b, v.x, v.y, v.z, LOCW);
    if (!Terrain.waterAt(b, L.a, L.z)) return null;
    return { level: Terrain.surfaceAt(b, L.a, L.z), bed: Terrain.heightAt(b, L.a, L.z) };
  }
  // how far down (m) a thing sinking in water is drawn, u its sink 0..1: to the bottom (a little into it) or SINK_MAX m,
  // at least all of it under, slowly at first as it fills
  const sinkDrop = (e, u) => Math.max(e.sinkH + 1, Math.min(e.wet.level - e.wet.bed + 0.5 * e.sinkH, SINK_MAX)) * Math.pow(u, 1.5);
  // a sinking thing's veil this frame: how deep its top lies (m), how much of the water's colour at least, where it is
  // (its centre, from the focus, sim axes), how big and how far from the eye (d); sinkSlots picks the nearest
  function sinkVeil(e, v, r, s, u, d, ext) {
    const depth = e.wet.level - (r - v.body.radius - s);
    if (depth <= -(e.topH || 0)) return; // (still all over the water)
    const V = e.veil || (e.veil = { x: 0, y: 0, z: 0, ux: 0, uy: 0, uz: 0, dep: 0, min: 0, rad: 0, d: 0, lvl: 0, bed: 0, b: null });
    V.x = e.root.position.x; V.y = e.root.position.y; V.z = e.root.position.z; V.ux = v.x / r; V.uy = v.y / r; V.uz = v.z / r;
    V.dep = Math.max(0, depth - 0.8 * (e.topH || 0)); V.min = smoothstep(0.75, 1, u); V.rad = 0.6 * ext + 1.5; V.d = d; V.b = v.body;
    V.lvl = e.wet.level; V.bed = e.wet.bed;
    sinkCand.push(e);
  }
  // A craft that crashed into the water (dead, in one piece, drawn the frame before): one death.js sent under (v.sea: any
  // kind, a peer's too) is drawn by Death.seaPose for its time, at most SINK_SEA at once; else an aircraft (not a
  // rocket, a peer's or a wreck) with its centre within its own size of the surface, over water, sinks for SINK_GHOST s
  // of the sim's time, at most 3 at once. A new flight (Flight's flags object renewed) or the time going back ends it.
  // true: it is drawn this frame
  function sinkGhost(F, v, e, camSim) {
    if (!e.ghost) {
      const rec = v.sea && typeof Death !== 'undefined' && Death.seaPose ? v.sea : null;
      if (!(v.dead && v.parts.length && v.body && (rec || (isAirKind(v.kind) && v.kind !== 'rocket' && !v.remote)) && !v.wreck && !(v.sink > 0) && e.seen === frameNo - 1 && e.root.visible)) return false;
      let n = 0;
      for (const o of vessels.values()) if (o.ghost && !!o.ghost.rec === !!rec) n++;
      if (n >= (rec ? SINK_SEA : 3)) return false;
      const w = rec ? { level: rec.lvl, bed: rec.bed } : wetUnder(v);
      if (!w) return false;
      const ext = Math.max(v.bounds.maxX - v.bounds.minX, v.bounds.maxY - v.bounds.minY, 1), r = Math.hypot(v.x, v.y, v.z);
      if (!rec && r - v.body.radius - w.level > 0.5 * ext + 4) return false; // (it went up in the air, not in the water)
      e.ghost = { t0: rec ? rec.t : F.time, flags: F.flags, ext, rec }; e.wet = w; e.sinkH = ext; e.topH = 0.5 * standH(v);
      GQ.time = F.time; GQ.quality = Settings.high ? 'high' : 'low';
      try { e.vm.sync(v, GQ); } catch (err) { console.error('Render3D: a craft going under could not be drawn afresh', err); } // (once, as it went in: its engines out, so no plume is drawn on down through the water)
    }
    const G = e.ghost, R0 = G.rec;
    if (F.flags !== G.flags) return false;
    let u, s, a = 0, k = 0;
    if (R0) {
      const P = Death.seaPose(R0, F.time - G.t0);
      if (!P) return false;
      u = P.u; a = P.a; k = P.k;
      s = P.d == null ? sinkDrop(e, u) : Math.min(P.d, Math.max(e.sinkH + 1, Math.min(e.wet.level - e.wet.bed + 0.5 * e.sinkH, SINK_MAX))); // (fast: down at once, to the bed or out of sight)
    } else {
      u = (F.time - G.t0) / SINK_GHOST;
      if (!(u >= 0 && u < 1)) return false;
      s = sinkDrop(e, u);
    }
    e.seen = frameNo; e.seaA = a; e.seaS = s; // (waterInfo's: how far on and down it is drawn)
    const bp = bodyPos(v.body, F.time), r = Math.hypot(v.x, v.y, v.z) || 1, ux = v.x / r, uy = v.y / r, uz = v.z / r;
    const hx = R0 ? R0.hx * a : 0, hy = R0 ? R0.hy * a : 0, hz = R0 ? R0.hz * a : 0; // (on along its way)
    const x = bp.x + v.x - camAbs.x - ux * s + hx, y = bp.y + v.y - camAbs.y - uy * s + hy, z = v.z - camAbs.z - uz * s + hz;
    e.root.position.set(x, y, z);
    if (R0) { // (nosing down along its way: turned k about its way × down, from the pose it hit in)
      let q = v.q;
      if (k > 0) {
        const ax = uy * R0.hz - uz * R0.hy, ay = uz * R0.hx - ux * R0.hz, az = ux * R0.hy - uy * R0.hx; // (up × h = h × down)
        const L = Math.hypot(ax, ay, az);
        if (L > 1e-6) { const h = 0.5 * k, sn = Math.sin(h) / L; SQ.w = Math.cos(h); SQ.x = ax * sn; SQ.y = ay * sn; SQ.z = az * sn; q = qmul(SQ, v.q, QO); }
      }
      e.root.quaternion.set(q.x, q.y, q.z, q.w);
    }
    sinkVeil(e, v, r, s, u, Math.hypot(x - camSim.x, y - camSim.y, z - camSim.z), G.ext);
    return true;
  }
  // The stencil and the veils, after syncVessels' loop: the nearest WATER.sinks candidates take slots 1.. (their meshes
  // write it), the water skips every marked pixel while any slot is taken, and each slot's veil lies on the water over
  // its thing. With no deep water (S.deepW false: the old water) there are none: a sinking thing is hidden as before
  function sinkSlots(F) {
    const C = sinkCand, n = S.deepW ? Math.min(C.length, WATER.sinks) : 0;
    if (C.length > 1) C.sort((a, b) => a.veil.d - b.veil.d);
    for (const e of vessels.values()) if (e.slot) { const i = C.indexOf(e); if (!(i >= 0 && i < n)) unveil(e); }
    for (let i = 0; i < n; i++) veilOn(F, C[i], i + 1);
    if (S.veils) for (let i = n; i < S.veils.length; i++) S.veils[i].visible = false;
    if (S.warm > 0 && S.deepW && !n) { const q = veilMesh(1); q.geometry.attributes.position.array.fill(0); q.geometry.attributes.position.needsUpdate = true; q.visible = true; } // (its program built while loading: nothing drawn)
    const on = n > 0;
    for (const m of [terr.oceanMat, terr.lakeMat]) if (m.stencilWrite !== on) Object.assign(m, { stencilWrite: on, stencilWriteMask: 0, stencilFunc: THREE.EqualStencilFunc, stencilRef: 0, stencilFuncMask: 0xff }); // ([WP15] and the lakes' own)
    C.length = 0;
  }
  // a vessel's meshes write `ref` into the stencil where they are drawn (0: they stop); a baked wreck's mesh gets a
  // material of its own for it (the baked one is shared), given back when it stops
  function markStencil(e, ref) {
    e.root.traverse((o) => {
      if (!o.material || !(o.isMesh || o.isSprite || o.isLine || o.isPoints)) return;
      if (ref && o.userData.baked && !o.userData.veilOwn) { o.material = o.material.clone(); o.userData.veilOwn = true; }
      for (const q of Array.isArray(o.material) ? o.material : [o.material]) {
        q.stencilWrite = ref > 0; q.stencilRef = ref; q.stencilFunc = THREE.AlwaysStencilFunc; q.stencilZPass = THREE.ReplaceStencilOp; q.stencilWriteMask = 0xff;
      }
      if (!ref && o.userData.veilOwn) { o.material.dispose(); o.material = Parts3D.bakeMat(); o.userData.veilOwn = false; }
    });
  }
  function unveil(e) {
    if (!e.slot) return;
    markStencil(e, 0);
    e.slot = 0;
  }
  // slot k's veil (made on first use: the water's material with OB_VEIL and the slot's stencil test; drawn after the water)
  function veilMesh(k) {
    const L = S.veils || (S.veils = []);
    while (L.length < k) {
      const i = L.length + 1, g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(12), 3));
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(8), 2));
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(16), 4));
      g.setAttribute('aWater', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
      g.setIndex([0, 1, 2, 2, 1, 3]);
      const m = terr.oceanMat.clone();
      m.defines = { ...terr.oceanMat.defines, OB_VEIL: '' }; m.onBeforeCompile = waterHook; // (a clone has three's empty hook)
      m.userData = { veil: { value: new THREE.Vector4() } };
      Object.assign(m, { stencilWrite: true, stencilWriteMask: 0, stencilFunc: THREE.EqualStencilFunc, stencilRef: i, stencilFuncMask: 0xff, depthWrite: false });
      const q = new THREE.Mesh(g, m);
      q.renderOrder = 2.5; q.frustumCulled = false; q.visible = false;
      const mu = new THREE.Mesh(g, smat({ uniforms: { uD: { value: 0 }, uSig: { value: WATER.sig }, uTint: { value: new THREE.Vector3(...WATER.tint) } }, vertexShader: VEILM_VS, fragmentShader: VEILM_FS,
        transparent: true, depthWrite: false, blending: THREE.MultiplyBlending, stencilWrite: true, stencilWriteMask: 0, stencilFunc: THREE.EqualStencilFunc, stencilRef: i, stencilFuncMask: 0xff }));
      mu.renderOrder = 2; mu.frustumCulled = false;
      q.add(mu); q.userData.mul = mu; // (the first pass: the same quad, multiplied in, shown with it)
      localWorld.add(q);
      L.push(q);
    }
    return L[k - 1];
  }
  // a veil on the water over its thing: centred where the eye's line to the thing's centre meets the water, as wide as the
  // thing seen through the water there (the eye's height over the water, ch, and the centre's depth under it, D: the
  // thing seen at ch / (ch + D) of its size), with the patch's own UVs (the ripples run on across its edge) and the
  // water's own colour there
  function veilOn(F, e, k) {
    if (e.slot !== k) { if (e.slot) markStencil(e, 0); e.slot = k; }
    markStencil(e, k); // (every frame: a rig's materials can be made afresh)
    const V = e.veil, q = veilMesh(k), g = q.geometry, P = g.attributes.position.array, N = g.attributes.normal.array, U = g.attributes.uv.array, Cl = g.attributes.color.array;
    const c = camera.position, cs = toSim(c.x, c.y, c.z, VP), b = V.b, R = b.radius + V.lvl;
    const bp = bodyPos(b, F.time), ax = camAbs.x - bp.x, ay = camAbs.y - bp.y, az = camAbs.z;
    const ch = Math.hypot(ax + cs.x, ay + cs.y, az + cs.z) - R, D = Math.max(0, R - Math.hypot(ax + V.x, ay + V.y, az + V.z));
    const f = ch > 0 ? ch / (ch + D) : 1, qx = cs.x + (V.x - cs.x) * f, qy = cs.y + (V.y - cs.y) * f, qz = cs.z + (V.z - cs.z) * f;
    const rad = (V.rad + 1) * Math.max(f, 0.3) + 1.5, ux = V.ux, uy = V.uy, uz = V.uz;
    // a square on the water there, along east and north at the thing, its corners on the water's sphere
    const el = Math.hypot(ux, uy) || 1, ex = -uy / el, ey = ux / el, nx = -uz * ey, ny = uz * ex, nz = ux * ey - uy * ex;
    for (let i = 0; i < 4; i++) {
      const se = i & 1 ? rad : -rad, sn = i & 2 ? rad : -rad;
      const wx = qx + ex * se + nx * sn + ax, wy = qy + ey * se + ny * sn + ay, wz = qz + nz * sn + az, wr = Math.hypot(wx, wy, wz) || 1, k2 = R / wr;
      P[i * 3] = wx * k2 - ax; P[i * 3 + 1] = wy * k2 - ay; P[i * 3 + 2] = wz * k2 - az;
      N[i * 3] = wx / wr; N[i * 3 + 1] = wy / wr; N[i * 3 + 2] = wz / wr;
      if (patch.b === b) { const L = Terrain.locate(b, wx, wy, wz, LOCW); U[i * 2] = (wrapAngle(L.a - patch.a0) * b.radius * patch.kl + patch.uo) / TILE; U[i * 2 + 1] = (L.z - patch.z0 + patch.vo) / TILE; }
    }
    const dep = V.lvl - V.bed, sea = !!b.ocean && V.lvl === 0, col = sea ? seaBody(dep, 0, T1) : mixC(LAKE_D, LAKE_B, smoothstep(4, 30, dep) * 0.5, T1), Aw = g.attributes.aWater.array;
    for (let i = 0; i < 4; i++) { Cl[i * 4] = lin(col[0]); Cl[i * 4 + 1] = lin(col[1]); Cl[i * 4 + 2] = lin(col[2]); Cl[i * 4 + 3] = 1; Aw[i * 3] = dep; } // ([WP15] the water's depth there: the waves' share, SEA_VS)
    for (const a of ['position', 'normal', 'uv', 'color', 'aWater']) g.attributes[a].needsUpdate = true;
    q.material.userData.veil.value.set(V.dep, V.min, sea ? 1 : 0, 0); // ([WP15] z: the sea's water, so the veil carries its waves as the sea round it does)
    q.userData.mul.material.uniforms.uD.value = V.dep;
    q.visible = true;
  }
  // The baked wrecks' material (Parts3D.bakeMat) compiled while a flight with a ground vehicle in it loads (S.warm's first
  // frames), not 6 s after the first kill: a speck with no area drawn with it, as the effect meshes are (initParticles)
  const BAKE_S = 6;
  function warmBake(F) {
    const on = S.warm > 0 && typeof Parts3D !== 'undefined' && !!Parts3D.bakeMat && F.vessels.some((v) => isGround(v.kind));
    let m = S.bakeW;
    if (!m) {
      if (!on) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(9), 3));
      g.setIndex([0, 1, 2]);
      m = S.bakeW = new THREE.Mesh(g, Parts3D.bakeMat());
      m.frustumCulled = false; m.receiveShadow = true;
      localWorld.add(m);
    }
    m.visible = on;
  }
  // Other players' and the AI's ground vehicles, and wrecks (old cars' too), more than 150 m off: drawn raised or lowered
  // by how far the ground as drawn (drawnAt) is off the ground they stand on under their centre, eased over 0.3 s (a patch
  // swap doesn't pop them) and never more than 3 m (it's only the picture). Coarse far terrain cells would float or sink
  // them; on an arena's own ground mesh the two agree and nothing moves. The target is looked up 10 times a second.
  const RSL = {};
  function reseat(F, v, e, d, dt) {
    if (!isGround(v.kind) || !(v.gear.length || v.gv || v.wreck)) return; // (an old car's wreck too)
    if (d < 150) { e.rsW = 0; } else if ((e.rsT = (e.rsT || 0) - dt) <= 0) {
      e.rsT = 0.1;
      const L = Terrain.locate(v.body, v.x, v.y, v.z, RSL);
      e.rsW = clamp(drawnAt(v.body, L.a, L.z) - Terrain.surfaceAt(v.body, L.a, L.z), -3, 3) || 0;
    }
    e.rsO = (e.rsO || 0) + ((e.rsW || 0) - (e.rsO || 0)) * Math.min(1, dt / 0.3);
    if (Math.abs(e.rsO) < 1e-3) return;
    const r = Math.hypot(v.x, v.y, v.z) || 1;
    e.root.position.x += (v.x / r) * e.rsO; e.root.position.y += (v.y / r) * e.rsO; e.root.position.z += (v.z / r) * e.rsO;
  }

  // ---- contact shadows and scorch marks (S.decal, initDecals): a soft blob under every vehicle near the ground (AI tanks,
  // wrecks' bits, parked planes, a hovering helicopter's tightening as it lands), on Low and outside the Sun's shadow box
  // their only shadow; a scorch under every wreck (deeper after an ammunition detonation, going as it sinks: every screen,
  // a peer's wreck being a vessel too) and at every dry crash site (Death.S.pyres, copied here when it appears, so the
  // scorch outlives the pyre: SCORCH_LIFE s). Each lies on the ground as drawn (drawnAt: the arena's own mesh, the patch,
  // a carrier's deck), tilted to it by two more points 1.5 m east and north; the ground under a vehicle is looked up 10
  // times a second and met each frame along its up, so a fast one carries its blob along a slope. At most DECAL_N,
  // nearest first, one draw; never over water, nor on a cliff, nor in the gunner's sight (we look out of that one)
  const DECAL_N = 48, SCORCH_N = 12, SCORCH_LIFE = 300, BLOB_FAR = 600, SCORCH_FAR = 1500, BLOB_K = 0.7;
  const DK = { c: [], o: [], scorch: [], seen: null, cell: 0, L: {}, deck: false, E: new Float64Array(6), p: v3(), ax: v3(), ay: v3(), az: v3(), u: v3(), w: v3(), byD: (a, b) => a.d - b.d };
  // the ground as drawn at body-relative direction (ux, uy, uz) on body b: a carrier's deck, else drawnAt; NaN over water
  // (DK.deck: whether that was a deck)
  function decalH(b, x, y, z) {
    const L = Terrain.locate(b, x, y, z, DK.L), dk = Terrain.deckAt(b, L.a, L.z);
    DK.deck = dk === dk;
    if (DK.deck) return dk;
    if (Terrain.waterAt(b, L.a, L.z)) return NaN;
    const h = drawnAt(b, L.a, L.z);
    return b.ocean && h < 0 ? NaN : h;
  }
  // The ground plane under body-relative point (x, y, z) into G: a point on it (gx, gy, gz, body-relative) and its normal
  // (nx, ny, nz, up-facing); G.off over water
  function decalSeat(b, x, y, z, G) {
    const r = Math.hypot(x, y, z) || 1, ux = x / r, uy = y / r, uz = z / r, R = b.radius;
    const h0 = decalH(b, x, y, z);
    G.off = !(h0 === h0);
    if (G.off) return G;
    G.gx = ux * (R + h0); G.gy = uy * (R + h0); G.gz = uz * (R + h0);
    G.nx = ux; G.ny = uy; G.nz = uz;
    if (DK.deck) return G; // (a deck is flat)
    // east (up × world z) and north (east × up), 1.5 m each way, each dropped onto the ground as drawn there (off it, over
    // water: as high as the middle)
    const el = Math.hypot(uy, ux) || 1, ex = uy / el, ey = -ux / el, nx = ey * uz, ny = -ex * uz, nz = ex * uy - ey * ux, E = DK.E;
    const side = (k, ax, ay, az) => {
      const px = x + ax * 1.5, py = y + ay * 1.5, pz = z + az * 1.5, pr = Math.hypot(px, py, pz) || 1, h = decalH(b, px, py, pz), s = (R + (h === h ? h : h0)) / pr;
      E[k] = px * s - G.gx; E[k + 1] = py * s - G.gy; E[k + 2] = pz * s - G.gz;
    };
    side(0, ex, ey, 0); side(3, nx, ny, nz);
    const cx = E[1] * E[5] - E[2] * E[4], cy = E[2] * E[3] - E[0] * E[5], cz = E[0] * E[4] - E[1] * E[3];
    let cl = Math.hypot(cx, cy, cz);
    if (!(cl > 1e-9)) return G;
    if (cx * ux + cy * uy + cz * uz < 0) cl = -cl; // (east × north points down: turned up)
    G.nx = cx / cl; G.ny = cy / cl; G.nz = cz / cl;
    return G;
  }
  // one quad into the candidates: centre on the plane G met along unit up (ux, uy, uz) from the body's centre, axes u
  // (along, semi-axis A) and w (across, B) on the plane, opacity a, kind k (in the fourth row: DECAL_VS); d its distance
  // from the camera. (The quad's x along u, its y along −w, its face along the normal: u × −w = n, so it faces up)
  function decalPut(n, G, ux, uy, uz, bp, u, w, A, B, a, k, d) {
    const cu = Math.max(0.2, G.nx * ux + G.ny * uy + G.nz * uz), s = (G.nx * G.gx + G.ny * G.gy + G.nz * G.gz) / cu;
    const c = DK.c[n] || (DK.c[n] = { d: 0, m: new Float64Array(16) }), m = c.m;
    c.d = d;
    m[0] = u.x * 2 * A; m[1] = u.y * 2 * A; m[2] = u.z * 2 * A; m[3] = a;
    m[4] = -w.x * 2 * B; m[5] = -w.y * 2 * B; m[6] = -w.z * 2 * B; m[7] = k;
    m[8] = G.nx; m[9] = G.ny; m[10] = G.nz; m[11] = 0;
    m[12] = bp.x + ux * s - camAbs.x; m[13] = bp.y + uy * s - camAbs.y; m[14] = uz * s - camAbs.z; m[15] = 1;
    return n + 1;
  }
  // u: a laid on the plane G (a minus its part along the normal), unit; false if a stands nearly upright
  function onPlane(G, a, u) {
    const k = a.x * G.nx + a.y * G.ny + a.z * G.nz;
    u.x = a.x - G.nx * k; u.y = a.y - G.ny * k; u.z = a.z - G.nz * k;
    const l = Math.hypot(u.x, u.y, u.z);
    if (l < 0.3) return false;
    u.x /= l; u.y /= l; u.z /= l;
    return true;
  }
  // w = u × n: across u on the plane
  const across = (G, u, w) => { w.x = u.y * G.nz - u.z * G.ny; w.y = u.z * G.nx - u.x * G.nz; w.z = u.x * G.ny - u.y * G.nx; return w; };
  // (tests: the quads drawn last frame: kind, opacity, centre (sim axes from the focus), length and width)
  function decalRows() {
    const D = S.decal, out = [];
    if (!D) return out;
    const M = D.instanceMatrix.array;
    for (let i = 0; i < D.count; i++) {
      const j = i * 16;
      out.push({ k: M[j + 7], a: M[j + 3], x: M[j + 12], y: M[j + 13], z: M[j + 14], w: Math.hypot(M[j], M[j + 1], M[j + 2]), d: Math.hypot(M[j + 4], M[j + 5], M[j + 6]), n: [M[j + 8], M[j + 9], M[j + 10]] });
    }
    return out;
  }
  function syncDecals(F, dt) {
    const D = S.decal;
    if (!D) return;
    const v0 = F.viewVessel || F.active, b = v0.body, t = F.time, bp = bodyPos(b, t);
    let n = 0;
    if (!b.star && patch.active) {
      for (const v of F.vessels) {
        const e = vessels.get(v);
        if (!e || e.seen !== frameNo || !e.root.visible || v.dead || v.body !== b || v.kind === 'rocket' || !v.parts.length) continue;
        if (v.sh && typeof Ship !== 'undefined') n = holesOf(v, e, bp, n); // [WP12] (the holes in a ship's hull)
        n = blobOf(F, v, e, b, bp, dt, n);
      }
      n = scorchOf(F, b, bp, n);
    } else if (DK.scorch.length) scorchOf(F, b, bp, -1); // (only aged and dropped)
    let m = n;
    if (n > DECAL_N) { const o = DK.o; o.length = n; for (let i = 0; i < n; i++) o[i] = DK.c[i]; o.sort(DK.byD); m = DECAL_N; }
    const M = D.instanceMatrix.array;
    for (let i = 0; i < m; i++) { const c = n > DECAL_N ? DK.o[i] : DK.c[i]; for (let j = 0; j < 16; j++) M[i * 16 + j] = c.m[j]; }
    D.count = m; D.visible = m > 0 || S.warm > 0;
    if (m) usedRange(D.instanceMatrix, m);
  }
  // a vessel's blob, or a wreck's scorch
  function blobOf(F, v, e, b, bp, dt, n) {
    const B = v.bounds, Lx = B.maxX - B.minX, Ly = B.maxY - B.minY, Lz = B.maxZ - B.minZ || 0, wreck = !!v.wreck;
    // the middle of its box, under which it lies (from the centre of mass, sim axes)
    const o = qrot(v.q, (B.minX + B.maxX) / 2 - v.com.x, (B.minY + B.maxY) / 2 - v.com.y, (B.minZ + B.maxZ) / 2 - (v.com.z || 0) || 0, DK.p);
    const px = v.x + o.x, py = v.y + o.y, pz = v.z + o.z, pr = Math.hypot(px, py, pz) || 1, ux = px / pr, uy = py / pr, uz = pz / pr;
    const d = Math.hypot(bp.x + px - camAbs.x - CAM_A.x, bp.y + py - camAbs.y - CAM_A.y, pz - camAbs.z - CAM_A.z);
    if (d > (wreck ? SCORCH_FAR : BLOB_FAR)) return n;
    let G = e.dk;
    if (!G || (e.dkT = (e.dkT || 0) - dt) <= 0) {
      e.dkT = 0.1;
      G = decalSeat(b, px, py, pz, e.dk || (e.dk = {}));
      G.alt = v.landed ? 0 : v.groundAltitude(); G.r = Math.hypot(v.x, v.y, v.z) || 1;
      G.s = (G.nx * G.gx + G.ny * G.gy + G.nz * G.gz) / Math.max(0.2, G.nx * ux + G.ny * uy + G.nz * uz);
    }
    if (G.off) return n;
    const cu = G.nx * ux + G.ny * uy + G.nz * uz, fly = !isGround(v.kind), sink = Math.min(1, v.sink || 0);
    let a, k = 0;
    if (wreck) {
      if (e.wreckSeen == null || F.time < e.wreckSeen) e.wreckSeen = F.time;
      if (!e.scell) e.scell = 1 + (DK.cell++ & 3);
      a = (v.ko && v.ko.x ? 0.8 : 0.55) * (1 - sink) * Math.min(1, F.time - e.wreckSeen);
      k = e.scell;
    } else {
      // how high its lowest point is over the ground: as last looked up, moved by how far it has climbed since and by how
      // far the ground's plane has (along a slope)
      const s = (G.nx * G.gx + G.ny * G.gy + G.nz * G.gz) / Math.max(0.2, cu), alt = v.landed ? 0 : Math.max(0, G.alt + (Math.hypot(v.x, v.y, v.z) - G.r) - (s - G.s));
      // fainter where the Sun's own shadows fall (High, by day, within the shadow box)
      let box = false;
      if (Settings.high && S.sun.castShadow && S.sun.intensity > 0) {
        V1.set(bp.x + px - camAbs.x, bp.y + py - camAbs.y, pz - camAbs.z).applyQuaternion(localWorld.quaternion);
        box = Math.hypot(V1.x - SB.c.x, V1.z - SB.c.z) < 0.8 * SB.half;
      }
      a = (box ? 0.32 : 0.6) * (1 - smoothstep(0.05, fly ? Math.max(4, 1.5 * Math.max(Lx, Ly)) : 2.5, alt)) * smoothstep(0.75, 0.95, cu) * (1 - 0.4 * (envV.night || 0)) * (fly ? 0.6 : 1) * (1 - sink);
    }
    if (!(a > 0.004)) return n;
    // its footprint: the box's support along the longer of its own x and y laid on the ground (u), and across it (w)
    const ex = v.axis(1, 0, 0, DK.ax), ey = v.axis(0, 1, 0, DK.ay), ez = v.axis(0, 0, 1, DK.az), u = DK.u, w = DK.w;
    if (!onPlane(G, Lx >= Ly ? ex : ey, u) && !onPlane(G, Lx >= Ly ? ey : ex, u) && !onPlane(G, ez, u)) return n;
    across(G, u, w);
    const kk = BLOB_K * (fly ? 0.85 : 1) * (wreck ? 1.35 : 1);
    const A = kk * (Lx * Math.abs(ex.x * u.x + ex.y * u.y + ex.z * u.z) + Ly * Math.abs(ey.x * u.x + ey.y * u.y + ey.z * u.z) + Lz * Math.abs(ez.x * u.x + ez.y * u.y + ez.z * u.z));
    const Bw = kk * (Lx * Math.abs(ex.x * w.x + ex.y * w.y + ex.z * w.z) + Ly * Math.abs(ey.x * w.x + ey.y * w.y + ey.z * w.z) + Lz * Math.abs(ez.x * w.x + ez.y * w.y + ez.z * w.z));
    return decalPut(n, G, ux, uy, uz, bp, u, w, Math.max(A, 0.05), Math.max(Bw, 0.05), a, k, d);
  }
  // [WP12] The holes in a hull (Ship.holeMarks: each on her skin, in part space, with its outward normal; read only, the
  // sim never reads these): a scorch round each (a blotch of the atlas, 2.2 × the hole's radius and 0.35 m more) and the
  // hole itself dark in its middle (a soft blob, 1.1 × its radius), a patched one fainter, both held to her plating (s, c:
  // smaller and moved in where they would cross her deck edge, her keel or her ends); laid on her skin across its
  // normal, along her length. Within SCORCH_FAR of the camera, and never on a wreck or on one going down (the renderer
  // moves those), so a ship nothing has holed costs a look at her hull parts' hole lists.
  const HQ = { nx: 0, ny: 0, nz: 1 }, HP = v3(), HN = v3(), HA = v3();
  function holesOf(v, e, bp, n) {
    if (v.wreck || v.sink > 0 || v.sunk != null) return n;
    const L = Ship.holeMarks(v);
    if (!L.length) return n;
    const r0 = Math.hypot(v.x, v.y, v.z) || 1, rs = e.rsO || 0, ox = v.x + (v.x / r0) * rs, oy = v.y + (v.y / r0) * rs, oz = v.z + (v.z / r0) * rs, c = v.com, S = v.sh;
    if (Math.hypot(bp.x + ox - camAbs.x - CAM_A.x, bp.y + oy - camAbs.y - CAM_A.y, oz - camAbs.z - CAM_A.z) > SCORCH_FAR + (v.reach || 10)) return n;
    v.axis(S.ax.x, S.ax.y, S.ax.z || 0, HA);
    for (let i = 0; i < L.length; i++) {
      const h = L[i];
      qrot(v.q, h.x - c.x, h.y - c.y, h.z - (c.z || 0), HP);
      v.axis(h.nx, h.ny, h.nz, HN);
      HP.x += ox + HN.x * 0.03; HP.y += oy + HN.y * 0.03; HP.z += oz + HN.z * 0.03;
      HQ.nx = HN.x; HQ.ny = HN.y; HQ.nz = HN.z;
      if (!onPlane(HQ, HA, DK.u) && !onPlane(HQ, v.axis(0, 1, 0, DK.ay), DK.u)) continue;
      across(HQ, DK.u, DK.w);
      const d = Math.hypot(bp.x + HP.x - camAbs.x - CAM_A.x, bp.y + HP.y - camAbs.y - CAM_A.y, HP.z - camAbs.z - CAM_A.z);
      if (d > SCORCH_FAR) continue;
      const sc = h.s, core = h.c; // (held to her plating by Ship.holeMarks: never over her gunwale)
      n = decalOn(n, HQ, HP, bp, DK.u, DK.w, sc, h.fix ? 0.45 : 0.8, 1 + ((((h.p.id * 7 + i * 3) % 4) + 4) % 4), d);
      n = decalOn(n, HQ, HP, bp, DK.u, DK.w, core, h.fix ? 0.3 : 0.95, 0, d);
    }
    return n;
  }
  // one quad into the candidates as decalPut's, its centre at body-relative point P itself (on a hull's side: no ground plane
  // to meet), its face along G's normal
  function decalOn(n, G, P, bp, u, w, A, a, k, d) {
    const c = DK.c[n] || (DK.c[n] = { d: 0, m: new Float64Array(16) }), m = c.m;
    c.d = d;
    m[0] = u.x * 2 * A; m[1] = u.y * 2 * A; m[2] = u.z * 2 * A; m[3] = a;
    m[4] = -w.x * 2 * A; m[5] = -w.y * 2 * A; m[6] = -w.z * 2 * A; m[7] = k;
    m[8] = G.nx; m[9] = G.ny; m[10] = G.nz; m[11] = 0;
    m[12] = bp.x + P.x - camAbs.x; m[13] = bp.y + P.y - camAbs.y; m[14] = P.z - camAbs.z; m[15] = 1;
    return n + 1;
  }
  // the crash sites' scorches: each dry pyre copied once (n < 0: only age and drop them)
  function scorchOf(F, b, bp, n) {
    const P = typeof Death !== 'undefined' && Death.S ? Death.S.pyres : null, L = DK.scorch, t = F.time;
    if (P) for (const p of P) {
      if (p.wet || DK.seen.has(p)) continue;
      DK.seen.add(p);
      L.push({ src: p, b: p.b, x: p.x, y: p.y, z: p.z, t: p.t, r: 2.2 * (p.k || 1), cell: (hash1(p.t * 100, 9) * 4) | 0, ang: hash1(p.t * 100, 10) * TAU, G: null, at: -9 });
      if (L.length > SCORCH_N) L.shift();
    }
    // gone: 300 s on, a new flight (its clock back before it, or the crash sites wiped before their time: Death.reset),
    // or another body in view
    const end = typeof DEATH !== 'undefined' ? DEATH.pyreEnd : 75, most = typeof DEATH !== 'undefined' ? DEATH.pyres : 6;
    for (let i = L.length - 1; i >= 0; i--) {
      const s = L[i], age = t - s.t, wiped = age < end - 0.5 && (!P || (P.length < most && !P.includes(s.src)));
      if (t < s.t - 1 || age > SCORCH_LIFE || s.b !== b || wiped) L.splice(i, 1);
    }
    if (n < 0) return n;
    for (const s of L) {
      const age = t - s.t, a = 0.75 * (1 - smoothstep(SCORCH_LIFE - 20, SCORCH_LIFE, age)) * Math.min(1, age / 0.5);
      if (!(a > 0.004)) continue;
      const d = Math.hypot(bp.x + s.x - camAbs.x - CAM_A.x, bp.y + s.y - camAbs.y - CAM_A.y, s.z - camAbs.z - CAM_A.z);
      if (d > SCORCH_FAR + s.r) continue;
      if (!s.G || clock - s.at > 1) { s.at = clock; s.G = decalSeat(b, s.x, s.y, s.z, s.G || {}); } // (seated afresh now and then: the ground drawn finer as we near)
      if (s.G.off) continue;
      const r = Math.hypot(s.x, s.y, s.z) || 1, ux = s.x / r, uy = s.y / r, uz = s.z / r, el = Math.hypot(uy, ux) || 1, ex = uy / el, ey = -ux / el;
      const ca = Math.cos(s.ang), sa = Math.sin(s.ang), dir = DK.ax;
      dir.x = ex * ca + ey * uz * sa; dir.y = ey * ca - ex * uz * sa; dir.z = (ex * uy - ey * ux) * sa; // (east turned by ang towards north)
      if (!onPlane(s.G, dir, DK.u)) continue;
      across(s.G, DK.u, DK.w);
      n = decalPut(n, s.G, ux, uy, uz, bp, DK.u, DK.w, s.r, s.r, a, 1 + s.cell, d);
    }
    return n;
  }
  function engineGlow(v, vm, x, y, z) {
    S.engine.color.setHex(0xff9a4a); // (back from a flash's, updateParticles)
    let ex = 0, ey = 0, ez = 0, ek = 0, ea = 0, eg = 0;
    for (const e of vm.exhaust || []) { ex += e.x * e.k; ey += e.y * e.k; ez += (e.z || 0) * e.k; ek += e.k; ea += e.aft * e.k; eg += e.glow * e.k; }
    if (ek <= 0) return 0;
    // the light sits behind the nozzles: 2 m, or further for engines whose tails crowd round them (def.glowAft),
    // and some engines light their surroundings less (def.glowK)
    const o = qrot(v.q, ex / ek - v.com.x, ey / ek - v.com.y - ea / ek, ez / ek - (v.com.z || 0), T3);
    S.engine.position.set(x + o.x, y + o.y, z + o.z);
    S.engine.intensity = 1400 * Math.min(eg, 4) * (0.9 + Math.random() * 0.2);
    S.engine.distance = 70 + 25 * Math.sqrt(ek);
    return ek;
  }
  // Vapour cone: grows as the craft nears Mach 1 in thick air, flashes as it crosses, fades once supersonic.
  function vaporCone(F, dt) {
    const v = F.active, m = S.vapor;
    let want = 0;
    if (v && v.parts.length && !v.dead && effectMach(v) > 0.85) {
      const air = clamp(airDensity(v.body, v.altitude()) / 0.5, 0, 1), M = effectMach(v);
      want = air * (M < 1 ? smoothstep(0.9, 1, M) : 1 - smoothstep(1.02, 1.2, M));
    }
    S.vaporK += (want - S.vaporK) * (1 - Math.exp(-dt * (want > S.vaporK ? 9 : 3)));
    if (S.vaporK < 0.01 || !v || !v.parts.length) { m.visible = false; return; }
    const sp = v.speed() || 1, ux = v.vx / sp, uy = v.vy / sp, uz = v.vz / sp;
    const L = Math.max(v.bounds.maxY - v.bounds.minY, v.width, 2), r = Math.max(v.width * 0.6, v.depth * 0.5, 1.5) * 1.05;
    const len = L * 0.55, off = L * 0.3 - len / 2; // the nose of the bell just behind the craft's nose
    const bp = bodyPos(v.body, F.time), jitter = 1 + 0.03 * Math.sin(clock * 47);
    m.visible = true;
    m.position.set(bp.x + v.x + ux * off - camAbs.x, bp.y + v.y + uy * off - camAbs.y, v.z + uz * off - camAbs.z);
    m.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, V1.set(ux, uy, uz));
    m.scale.set(r * jitter, len, r * jitter);
    S.vaporU.uK.value = S.vaporK; S.vaporU.uT.value = clock;
  }
  // reentry plasma, like the 2D sheath: on the leading side, trailing behind
  function sheath(F) {
    const v = F.active, m = S.sheath;
    if (!v || !v.parts.length || !(v.heatFlux > 3e7)) { m.visible = false; return; }
    const k = clamp((v.heatFlux - 3e7) / 1.5e8, 0, 1), sp = v.speed() || 1, ux = v.vx / sp, uy = v.vy / sp, uz = v.vz / sp;
    const L = v.bounds.maxY - v.bounds.minY, w = Math.max(v.width, 2);
    const lv = qunrot(v.q, ux, uy, uz, T3);
    const wp = v.toWorld(v.com.x + lv.x * v.width * 0.55, v.com.y + lv.y * L * 0.5, lv.z * v.depth * 0.55), bp = bodyPos(v.body, F.time);
    m.visible = true;
    m.position.set(bp.x + wp.x - camAbs.x, bp.y + wp.y - camAbs.y, wp.z - camAbs.z);
    m.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, V1.set(-ux, -uy, -uz)); // trails behind
    m.scale.set(w * (0.75 + 0.5 * k), L * (1.2 + 1.6 * k), w * (0.75 + 0.5 * k));
    S.sheathU.uK.value = k; S.sheathU.uT.value = clock;
  }

  // ------------------------------------------------------------------ per frame: hangar
  // Building in 3D: the blueprint is the plane z = 0 of S.design (part space), seen in perspective. While
  // a part is being dragged the craft's place, the camera's target and its turn are held still (they
  // otherwise follow the craft's size), so the plane doesn't slide under the pointer.
  // It is drawn only while something moves (the turntable, the camera or the craft easing into place, a part
  // being dragged, a rotodome turning) or when asked to: otherwise no GL call at all, and the canvas keeps
  // the last picture. (drawn: that picture is on the canvas; moving: still easing after the last one.)
  const bv = { edit: false, frozen: null, last: null, pan: { x: 0, y: 0, z: 0 }, ghosts: [], tinted: new Map(), want: new Map(), tgt: null, drawn: false, moving: false,
    sv: { parts: null }, so: { dt: 0, time: 0, rho: 0, quality: 'high' } };
  const LAYOUT = { rot: 0, lift: 0, size: 0, tx: 0, ty: 0 }, LKEYS = ['lift', 'tx', 'ty', 'size'], NO_GHOSTS = [];
  const TINT_HOVER = [1, 0.72, 0.3, 0.18], TINT_SEL = [1, 0.62, 0.15, 0.42], TINT_HOST = [0.3, 0.85, 1, 0.3], TINT_BAD = [1, 0.12, 0.08, 1.1];
  function builderLayout(B, out) {
    const kind = (typeof VEHICLE_KINDS !== 'undefined' && VEHICLE_KINDS[B.kind || 'rocket']) || { launchRot: 0 };
    const rot = kind.launchRot || 0, c = Math.cos(rot), s = Math.sin(rot);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = 0, z1 = 0;
    for (const p of B.parts) {
      const r = partRect(p), hd = partDepth(p) / 2;
      for (let i = 0; i < 4; i++) { // the corners
        const px = i & 1 ? r.r : r.l, py = i & 2 ? r.t : r.b, X = c * px - s * py, Y = s * px + c * py;
        x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y);
      }
      const z = partZ(p); // across, both copies of a pair (the spin turns it into view)
      z0 = Math.min(z0, z - hd); z1 = Math.max(z1, z + hd);
      if (p.def.twinZ) { z0 = Math.min(z0, -z - hd); z1 = Math.max(z1, -z + hd); }
    }
    if (!B.parts.length) { x0 = -1; x1 = 1; y0 = 0; y1 = 4; }
    out.rot = rot; out.lift = -y0 + 0.01; out.size = Math.max(x1 - x0, y1 - y0, z1 - z0, 2); out.tx = (x0 + x1) / 2; out.ty = (y1 - y0) / 2;
    return out;
  }
  // The part being placed (and its mirror twin), in the paint it will take: see-through, blue where it
  // fits, red where it can't go. Its depth goes with the pointer (place()); a new paint is a new ghost.
  function syncGhosts(list, radial, parts) {
    // [WP16a] (a ship part's ghost in the context it will have once dropped: among the design's parts and its mirror twin)
    const gp = parts && list.some((w) => PARTS[w.type] && PARTS[w.type].ship) ? list.map((w) => ({ def: PARTS[w.type], type: w.type, x: w.x, y: w.y, z: w.z, rot: w.rot || 0, flip: !!w.flip })) : null;
    const others = (i) => (gp ? parts.concat(gp.filter((q, j) => j !== i)) : null);
    for (let i = 0; i < Math.max(list.length, bv.ghosts.length); i++) {
      const want = list[i], g = bv.ghosts[i];
      const key = want ? `${want.type},${want.rot || 0},${want.flip ? 1 : 0},${radial ? 1 : 0},${want.skin || ''}` + (gp && Parts3D.ghostKey ? ',' + Parts3D.ghostKey(gp[i], others(i)) : '') : ''; // ([WP16a] the ghost's context key)
      if (g && g.key !== key) { Parts3D.freeGhost(g.rig); bv.ghosts[i] = null; }
      if (!want) continue;
      let G = bv.ghosts[i];
      if (!G) {
        const p = { def: PARTS[want.type], type: want.type, x: want.x, y: want.y, z: want.z, att: null, skin: want.skin || null, rot: want.rot || 0, flip: !!want.flip, deployed: 0 };
        const rig = Parts3D.ghost(p, radial, others(i)); // ([WP16a] others: where it will stand)
        S.design.add(rig.root); if (rig.twin) S.design.add(rig.twin);
        G = bv.ghosts[i] = { key, rig };
      }
      const p = G.rig.part;
      p.x = want.x; p.y = want.y; p.z = want.z;
      Parts3D.place(G.rig);
      if (want.ok) Parts3D.tint(G.rig, 0.25, 0.6, 1, 0.45); else Parts3D.tint(G.rig, 1, 0.12, 0.08, 1.1);
    }
    bv.ghosts.length = list.length;
  }
  // force: draw even if nothing moves (something changed, or the player just did something). True if it drew.
  function renderBuilder(B, dt, force) {
    if (!api.ready || !shown || !B) return false;
    if (FOV !== 50) setFov(50); // (a gunner sight left open: the hangar is always 50°)
    const fresh = mode !== 'builder', bd = S.bd;
    mode = 'builder';
    if (!force && !fresh && bv.drawn && !bv.moving && !bc.auto && !bv.edit && !B.drag && !bd.anim && !B.turretTest) return false;    dt = clamp(dt || 0, 0, 0.1);
    clock += dt;
    applyQuality();
    const have = typeof Parts3D !== 'undefined' && Parts3D.VesselMesh, radial = (B.kind || 'rocket') === 'rocket', parts = B.parts, n = parts.length;
    // rebuild the meshes only when parts come, go, flip, change paint or kind; moving (in depth too) and
    // turning them is cheap (key: id, type, flip and paint of each part)
    let same = bd.parts === parts && bd.kind === (B.kind || '') && bd.key.length === n * 4;
    for (let i = 0; same && i < n; i++) {
      const p = parts[i], k = i * 4;
      same = bd.key[k] === p.id && bd.key[k + 1] === p.type && bd.key[k + 2] === !!p.flip && bd.key[k + 3] === (p.skin || '');
    }
    if (!same) {
      if (bd.vm) { S.design.remove(bd.vm.group); bd.vm.dispose(); bd.vm = null; }
      if (have && n) { bd.vm = new Parts3D.VesselMesh(parts, { builder: true, radial, ship: B.kind === 'ship', name: B.name }); S.design.add(bd.vm.group); } // ([WP16a a2] a ship's name: her label patches)
      bd.key.length = 0;
      for (const p of parts) bd.key.push(p.id, p.type, !!p.flip, p.skin || '');
      bd.kind = B.kind || ''; bd.parts = parts; bd.att.length = 0; bv.tinted.clear();
      bd.anim = false; // (a rotodome turns in flight only: the idle hangar draws nothing, for the battery)
    }
    if (bd.vm && bd.vm.setName && B.kind === 'ship') bd.vm.setName(B.name); // [WP16a a2] (renamed: her label patches again, nothing else)
    // loose parts (not joined to the craft) are see-through
    let att = bd.att.length === n;
    for (let i = 0; i < n; i++) { const a = B.attached && B.attached.has(parts[i].id) ? 1 : 0; if (bd.att[i] !== a) { bd.att[i] = a; att = false; } }
    if (!att) { bd.att.length = n; if (bd.vm) for (let i = 0; i < n; i++) bd.vm.setOpacity(parts[i], bd.att[i] ? 1 : 0.4); }
    // armour: X-ray (the plates see-through, the crew and stores inside shown) and Test turret (its ring turned)
    const tt = B.turretNow ? B.turretNow() : null, xr = !!(B.xrayShown && B.xrayShown());
    if (have) Parts3D.xray = xr;
    if (bd.vm) {
      const sv = bv.sv, so = bv.so;
      sv.parts = parts; sv.tgOf = tt ? tt.tgOf : null; so.dt = dt; so.time = clock; so.quality = Settings.high ? 'high' : 'low';
      if (bd.vm.setXray) bd.vm.setXray(xr);
      bd.vm.sync(sv, so);
    }
    // selection (amber), hover (faint), what a dragged part will attach to (cyan) and a dragged part, with
    // what goes with it, that can't go where it is (red)
    if (bd.vm) {
      const want = bv.want, d = B.drag, sel = B.selected;
      want.clear();
      if (B.hover3d) want.set(B.hover3d, TINT_HOVER);
      if (sel && B.multi) for (const p of B.sel) want.set(p, TINT_SEL);
      else if (sel) { want.set(sel, TINT_SEL); if (sel.mirror) want.set(sel.mirror, TINT_SEL); }
      if (d && d.host) want.set(d.host, TINT_HOST);
      if (d && d.part && d.ghost && !d.ghost.ok) for (const p of [d.part, d.part.mirror, ...(Array.isArray(d.group) ? d.group : [])]) if (p) want.set(p, TINT_BAD);
      if (tt && tt.hit) for (const p of tt.hit) want.set(p, TINT_BAD); // (what stops the turret, as it gets there)
      for (const p of bv.tinted.keys()) if (!want.has(p)) bd.vm.setTint(p, 0, 0, 0, 0);
      for (const [p, t] of want) bd.vm.setTint(p, t[0], t[1], t[2], t[3]);
      bv.want = bv.tinted; bv.tinted = want;
    }
    syncGhosts(have && B.ghosts && B.drag ? B.ghosts() : NO_GHOSTS, radial, B.parts); // ([WP16a] the design: a ship part's ghost in its context)
    // rotate by the kind's launch attitude and rest the lowest point on the floor
    const L = bv.frozen || (bv.last = builderLayout(B, LAYOUT));
    if (!bv.tgt) bv.tgt = { lift: L.lift, tx: L.tx, ty: L.ty, size: L.size };
    else if (bv.frozen) { bv.tgt.lift = L.lift; bv.tgt.tx = L.tx; bv.tgt.ty = L.ty; bv.tgt.size = L.size; }
    else { const k = 1 - Math.exp(-dt * 10); for (const q of LKEYS) bv.tgt[q] += (L[q] - bv.tgt[q]) * k; }
    const T = bv.tgt;
    S.design.rotation.z = L.rot;
    S.design.position.set(0, T.lift, 0);
    const size = T.size, tx = T.tx + bv.pan.x, ty = T.ty + bv.pan.y, tz = bv.pan.z;
    // turntable until the player grabs it; while a part is being placed, keep the blueprint facing the camera
    // within ~45° so the pointer can always find it
    if (bc.auto) bc.ty += 0.25 * dt;
    if (bv.edit) { const n = Math.round(bc.ty / Math.PI) * Math.PI; bc.ty = n + clamp(bc.ty - n, -0.8, 0.8); }
    const k = 1 - Math.exp(-dt * 14);
    bc.yaw += (bc.ty - bc.yaw) * k; bc.pitch += (bc.tp - bc.pitch) * k;
    const scale = B.cam && B.cam.scale ? B.cam.scale : 26, dist = (H / 2) / scale / TANH, cp = Math.cos(bc.pitch);
    bcam.position.set(tx + dist * Math.sin(bc.yaw) * cp, Math.max(0.3, ty + dist * Math.sin(bc.pitch)), tz + dist * Math.cos(bc.yaw) * cp);
    bcam.up.set(0, 1, 0);
    bcam.lookAt(tx, ty, tz);
    bcam.far = dist * 4 + 600; bcam.near = Math.max(0.02, dist / 2000);
    // keep the craft where the 2D blueprint shows it, clear of the side and bottom panels (easing when a
    // panel opens; held still while a part is dragged)
    let ox = 0, oy = 0;
    try { const a = B.viewArea(); ox = a.cx - W / 2; oy = a.cy - H / 2; } catch (err) { ox = oy = 0; }
    if (!bv.off) bv.off = { x: ox, y: oy };
    else if (!bv.frozen) { const kk = 1 - Math.exp(-dt * 10); bv.off.x += (ox - bv.off.x) * kk; bv.off.y += (oy - bv.off.y) * kk; }
    // still easing? (below these the picture moves by less than a hundredth of a pixel)
    bv.moving = Math.abs(bc.ty - bc.yaw) > 1e-5 || Math.abs(bc.tp - bc.pitch) > 1e-5 || Math.abs(ox - bv.off.x) + Math.abs(oy - bv.off.y) > 0.01 ||
      Math.abs(L.lift - T.lift) + Math.abs(L.tx - T.tx) + Math.abs(L.ty - T.ty) + Math.abs(L.size - T.size) > 1e-4;
    bcam.setViewOffset(W, H, -bv.off.x, -bv.off.y, W, H);
    bcam.updateProjectionMatrix();
    bcam.updateMatrixWorld();
    S.design.updateMatrixWorld();
    builderMarkers(B, dist);
    builderArcs(B);
    builderWater(B); // [WP4] (the ships update: a ship's waterline)
    // lights and shadow box sized to the craft
    S.key.position.set(tx + size * 1.2, ty + size * 2.2, size * 1.6);
    S.key.target.position.set(tx, ty * 0.5, 0);
    const sc = S.key.shadow.camera, half = Math.round(size * 0.9 + 2);
    if (sc.right !== half) { sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half; sc.near = 0.1; sc.far = size * 8 + 20; sc.updateProjectionMatrix(); }
    S.rim.position.set(tx - size, ty + size, -size * 2);
    studio.fog.near = dist * 1.4 + size; studio.fog.far = dist * 3.5 + size * 4 + 60;
    const E = S.studioEnv;
    updateEnv(E[0], E[1], E[2], V1.set(0.4, 0.8, 0.45).normalize(), 2.5, 'studio');
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(studio, bcam);
    bv.drawn = true;
    return true;
  }
  // Armour: the selected turret's traverse, a flat fan 3 m round on its ring's top, green where it turns freely and red
  // where it is stopped (B.arcs3d); made again only when the selection or its arc changes.
  function builderArcs(B) {
    const A = B.arcs3d ? B.arcs3d() : null, key = A ? `${A.c.x},${A.c.y},${A.c.z},${A.lim}` : '';
    if (key === S.arcKey) return;
    S.arcKey = key;
    if (S.arcs) { S.design.remove(S.arcs); for (const m of S.arcs.children) m.geometry.dispose(); S.arcs = null; }
    if (!A) return;
    if (!S.arcMat) S.arcMat = [0x4cd964, 0xff5d5d].map((color) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    const g = new THREE.Group(), lo = A.lim ? A.lim[0] : 0, hi = A.lim ? A.lim[1] : TAU;
    const fan = (a0, a1, mat) => { const geo = new THREE.RingGeometry(0.25, 3, Math.max(2, Math.ceil(((a1 - a0) / TAU) * 64)), 1, a0, a1 - a0); geo.rotateX(Math.PI / 2); g.add(new THREE.Mesh(geo, mat)); };
    if (hi - lo > 1e-3) fan(lo, hi, S.arcMat[0]);
    if (A.lim && TAU - (hi - lo) > 1e-3) fan(hi, lo + TAU, S.arcMat[1]);
    g.position.set(A.c.x, A.c.y + 0.03, A.c.z || 0);
    S.design.add(g);
    S.arcs = g;
  }
  // [WP4] (the ships update) building a ship: a pale blue sheet at the waterline she floats at (B.waterline3d: the sea plane
  // in part space, a little past her length and beam; red when she sinks); made again only when it moves
  function builderWater(B) {
    const W = B.waterline3d ? B.waterline3d() : null, key = W ? [W.x0, W.x1, W.z0, W.z1, W.a, W.bx, W.bz].map((v) => v.toFixed(3)).join() + W.bad : '';
    if (key === S.wlKey) return;
    S.wlKey = key;
    if (S.wl) { S.design.remove(S.wl); S.wl.geometry.dispose(); S.wl = null; }
    if (!W) return;
    if (!S.wlMat) S.wlMat = [0x4fb6ff, 0xff5d5d].map((color) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    const g = new THREE.BufferGeometry(), y = (x, z) => W.a + W.bx * x + W.bz * z;
    g.setAttribute('position', new THREE.Float32BufferAttribute([W.x0, y(W.x0, W.z0), W.z0, W.x1, y(W.x1, W.z0), W.z0, W.x1, y(W.x1, W.z1), W.z1, W.x0, y(W.x0, W.z1), W.z1], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    S.wl = new THREE.Mesh(g, S.wlMat[W.bad ? 1 : 0]);
    S.wl.renderOrder = 5;
    S.design.add(S.wl);
  }
  // Centre of mass (yellow and black) and, for planes, centre of lift (blue), drawn over the craft at a
  // fixed size on screen, as on the blueprint.
  function builderMarkers(B, dist) {
    if (!S.marks) {
      const mk = (col) => {
        const m = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), new THREE.MeshBasicMaterial({ color: col, depthTest: false, transparent: true, opacity: 0.95, fog: false }));
        m.renderOrder = 20; S.design.add(m); return m;
      };
      S.marks = { com: mk(0xffd23f), col: mk(0x4aa8ff) };
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.22, 8, 24), new THREE.MeshBasicMaterial({ color: 0x14181f, depthTest: false, fog: false }));
      ring.renderOrder = 21; S.marks.com.add(ring);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.36, 0.36), new THREE.MeshBasicMaterial({ color: 0x4aa8ff, depthTest: false, fog: false }));
      bar.renderOrder = 21; S.marks.col.add(bar);
    }
    const r = (7 * 2 * dist * TANH) / H; // ~7 px
    const put = (m, at, on) => {
      m.visible = !!(on && at);
      if (!m.visible) return;
      m.position.set(at.x, at.y, at.z || 0); m.scale.setScalar(r);
      m.quaternion.copy(bcam.quaternion).premultiply(Q1.copy(S.design.quaternion).invert()); // face the camera
    };
    const show = !!(B.markers3d && B.markers3d());
    put(S.marks.com, B.com, show);
    put(S.marks.col, B.col, show && B.kind === 'plane');
  }

  // ------------------------------------------------------------------ quality, sizing, API
  // Adaptive resolution: when frames run long, render fewer pixels (down to 55%) and win them back when
  // there is time to spare. The HUD is HTML, so it stays sharp either way. A change resizes the canvas (a hitch of its
  // own on a phone), so: one change in 1.5 s at most, the frames just after one not counted, and a step down kept only if
  // it made the frames faster (a phone slowed by its CPU, not its pixels, kept blurring all the way down to 55% for
  // nothing: the step is taken back and none is tried again for 20 s)
  const perf = { ema: 1 / 60, scale: 1, at: 0 };
  Object.assign(perf, { skip: 0, n: 0, probe: null, lock: 0 });
  function adaptResolution(dt) {
    if (api.bench.pin) { perf.probe = null; perf.lock = 0; if (perf.scale !== 1) { perf.scale = 1; resize(W, H, DPR); } return; } // (measuring: the pixel ratio held at basePixelRatio(), no probe pending)
    if (!(dt > 0)) return;
    if (perf.skip > 0) { perf.skip--; return; } // (the resize's own hitch; a flight's first frames)
    const now = performance.now();
    perf.ema += (Math.min(dt, 0.1) - perf.ema) * 0.08;
    if (++perf.n < 24 || now - perf.at < 1500) return; // (the average settled: 24 frames and 1.5 s since the last change)
    const P = perf.probe;
    if (P) { perf.probe = null; if (perf.ema > P.ema * 0.95) { scaleTo(P.scale, now); perf.lock = now + 20000; return; } } // (it didn't help: back)
    let k = perf.scale;
    if (perf.ema > 1 / 42) { if (now >= perf.lock) k = Math.max(0.55, +(k - 0.1).toFixed(2)); }
    else if (perf.ema < 1 / 57) k = Math.min(1, +(k + 0.05).toFixed(2));
    if (k === perf.scale) return;
    if (k < perf.scale) perf.probe = { ema: perf.ema, scale: perf.scale };
    scaleTo(k, now);
  }
  function scaleTo(k, now) {
    perf.scale = k; perf.at = now; perf.n = 0; perf.skip = 3;
    renderer.setPixelRatio(basePixelRatio() * k); renderer.setSize(W, H, true);
  }
  const basePixelRatio = () => (Settings.high ? Math.min(DPR, 1.75) : 1);
  function applyQuality() {
    const hi = Settings.high;
    if (hi === high) return;
    high = hi;
    S.sun.castShadow = hi; S.key.castShadow = hi;
    S.warm = 3; // (new defines, new programs: compiled over the next frames drawn, init)
    for (const m of new Set([terr.oceanMat, terr.lakeMat])) { if (hi) m.defines.OB_HI = ''; else delete m.defines.OB_HI; m.needsUpdate = true; } // (the water's second ripple set; [WP15] the sea's and the lakes')
    if (S.veils) for (const q of S.veils) { const m = q.material; if (hi) m.defines.OB_HI = ''; else delete m.defines.OB_HI; m.needsUpdate = true; } // (the veils over sinking things: the water's own)
    for (const m of [terr.mat, terr.amat, terr.nmat]) if (m) { if (hi) m.defines.OB_HI = ''; else delete m.defines.OB_HI; m.needsUpdate = true; } // (the ground's 48 m variation: the patch, the arena's ground and the near ground alike, one program)
    PX.warm = 3; // (and the shadow stand-ins', shadowProxies)
    allocPatch();
    patch.b = patchB.b = null; patch.ready = patchB.ready = false;
    S.scenery.dirty = true; S.clouds.b = null;
    resize(W, H, DPR);
  }
  function resize(w, h, dpr) {
    W = Math.max(1, w); H = Math.max(1, h); DPR = dpr || 1;
    bv.drawn = false; // (a new size wipes the canvas)
    if (!renderer) return;
    renderer.setPixelRatio(basePixelRatio() * perf.scale);
    renderer.setSize(W, H, true);
    camera.aspect = bcam.aspect = W / H;
    camera.updateProjectionMatrix(); bcam.updateProjectionMatrix();
  }
  // The flight camera's field of view (degrees): the gunner sight's zoom. Every reader of TANH follows it; the hangar and
  // the globe never see anything but 50° (the sight closes on the map, on stop and on destruction, and they check).
  function setFov(deg) {
    if (deg === FOV) return;
    FOV = deg; TANH = Math.tan((FOV * Math.PI) / 360);
    if (camera) { camera.fov = FOV; camera.updateProjectionMatrix(); }
  }
  function activeCam() { return mode === 'builder' ? bcam : camera; }
  function scenePoint(ax, ay, az, out) {
    if (mode === 'builder') return out.set(ax, ay, az || 0).applyMatrix4(S.design.matrixWorld);
    toView(ax - camAbs.x, ay - camAbs.y, (az || 0) - camAbs.z, T3);
    return out.set(T3.x, T3.y, T3.z);
  }

  buildPatchNow = timed('patchNow', buildPatchNow); buildSceneryNow = timed('sceneryNow', buildSceneryNow);
  initLandmarks = timed('landmarks', initLandmarks); // (once: the landmarks, airfields and carriers)
  // ------------------------------------------------------------------ capture rings (the ground update)
  // Each zone of the objective on show (GroundMode.obj: a room's or the Practice Battle's) as a ring of 48 segments a
  // little over the ground as drawn: our side's blue, the enemy's red, nobody's white, the share being taken in the taker's
  // colour. All of them one draw; rebuilt only when an owner or a share changes, or the ground under them is redrawn.
  const RG = { lines: null, frame: null, key: '', a0: 0 };
  function updateRings(F) {
    const O = typeof GroundMode !== 'undefined' && GroundMode.obj ? GroundMode.obj() : null, v = F.viewVessel || F.active;
    const Z = O && Array.isArray(O.zones) ? O.zones : null;
    if (!Z || !Z.length || !v || v.body !== EARTH || !patch.active) { if (RG.frame) RG.frame.visible = false; return; }
    const N = 48, MAXZ = 8;
    if (!RG.lines) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAXZ * N * 6), 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAXZ * N * 6), 3).setUsage(THREE.DynamicDrawUsage));
      RG.lines = new THREE.LineSegments(g, depthBias(new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, fog: true }), 8e-4));
      RG.lines.frustumCulled = false; RG.lines.renderOrder = 6;
      RG.frame = new THREE.Group(); RG.frame.add(RG.lines); localWorld.add(RG.frame);
    }
    const me = typeof GHUD !== 'undefined' && GHUD.team ? GHUD.team() : 0;
    // ([WP11] a sea arena's zones (the Sound) ride on the water, not on the bed far under it: a little over the highest
    // crest of the room's sea, wherever the drawn ground is lower)
    const AS = O.arena && EARTH.arenas && Object.prototype.hasOwnProperty.call(EARTH.arenas, O.arena) ? EARTH.arenas[O.arena] : null;
    const crest = AS && AS.sea && typeof SHIP !== 'undefined' && typeof Ship !== 'undefined' ? SHIP.WAVES.reduce((a, w) => a + w[0], 0) * (SHIP.SEA[Ship.sea()] || SHIP.SEA.moderate).a : null;
    let key = `${patchGen}|${AR.on}|${me}${crest != null ? '|' + crest : ''}`;
    for (const z of Z) key += `|${z.id},${z.e},${z.z},${z.r},${z.own},${Math.round((z.p || 0) * N)}`;
    if (key !== RG.key) {
      RG.key = key;
      const R = EARTH.radius, a0 = (RG.a0 = siteAngle(EARTH, Z[0].e)), pos = RG.lines.geometry.attributes.position.array, col = RG.lines.geometry.attributes.color.array;
      const tc = (t) => (t < 0 ? [0.85, 0.88, 0.92] : t === me ? [0.38, 0.82, 1] : [1, 0.36, 0.36]);
      let n = 0;
      for (const z of Z.slice(0, MAXZ)) {
        const p = z.p || 0, taker = p < 0 ? 0 : 1, share = Math.round(Math.abs(p) * N);
        const pt = (k, o) => {
          const t = (k / N) * TAU, e = z.e + Math.cos(t) * z.r, zz = z.z + Math.sin(t) * z.r, a = siteAngle(EARTH, e), ph = zz / R, gr = drawnAt(EARTH, a, zz), r = R + (crest != null ? Math.max(gr, crest) : gr) + 0.35, cp = Math.cos(ph);
          pos[o] = -r * cp * Math.sin(a - a0); pos[o + 1] = r * cp * Math.cos(a - a0) - R; pos[o + 2] = r * Math.sin(ph);
        };
        for (let k = 0; k < N; k++) {
          pt(k, n * 3); pt(k + 1, n * 3 + 3);
          const c = Math.abs(p) > 0.001 && Math.abs(p) < 0.999 && k < share ? tc(taker) : tc(z.own);
          col.set(c, n * 3); col.set(c, n * 3 + 3);
          n += 2;
        }
      }
      const g = RG.lines.geometry;
      g.setDrawRange(0, n); g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true;
    }
    RG.frame.visible = true;
    placeFrame(RG.frame, EARTH, RG.a0, F.time);
  }

  // ------------------------------------------------------------------ combat: missiles, bombs and targets (tracers: updateStreaks)
  const CB = { ready: false };
  function initCombat() {
    CB.ready = true; // (tracers are the streak mesh's: initParticles, updateStreaks)
    const m = (c, r = 0.5, me = 0.3) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: me });
    CB.mat = { olive: m('#56603f', 0.8, 0.1), dark: m('#2e3338', 0.5, 0.6), grey: m('#7d8790', 0.6, 0.3), concrete: m('#8c8a84', 0.95, 0), white: m('#e9ecef', 0.4, 0.1),
      navy: m('#5b6670', 0.6, 0.35), orange: m('#ff7a1a', 0.5, 0.1), wreck: m('#1d1b19', 0.95, 0), tyre: m('#1b1e22', 0.9, 0), sand: m('#b9a77c', 0.8, 0.05) };
    // stores in flight, pointing along +y
    const store = (r, l, mat, finR) => { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, 10), mat)); const nose = new THREE.Mesh(new THREE.ConeGeometry(r, r * 3, 10), mat); nose.position.y = l / 2 + r * 1.5; g.add(nose);
      for (let i = 0; i < 4; i++) { const f = new THREE.Mesh(new THREE.BoxGeometry(finR, l * 0.18, 0.02), CB.mat.dark); f.position.y = -l * 0.4; f.rotation.y = (i * Math.PI) / 2 + Math.PI / 4; f.translateX(finR / 2); g.add(f); } return g; };
    CB.kinds = { missile: () => store(0.1, 2.7, CB.mat.white, 0.35), rocket: () => store(0.05, 1.5, CB.mat.grey, 0.15), bomb: () => store(0.19, 1.8, CB.mat.olive, 0.4) };
    CB.pool = { missile: [], rocket: [], bomb: [] };
    CB.tg = new Map(); // target -> model
  }
  // Target models (x forward, y up, metres)
  function targetModel(kind) {
    const M = CB.mat, g = new THREE.Group(), B = (w, h, d, x, y, z, mat) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
    const C = (r, h, x, y, z, mat, rx = 0, rz = 0) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 12), mat); o.position.set(x, y, z); o.rotation.set(rx, 0, rz); o.castShadow = true; g.add(o); return o; };
    switch (kind) {
      case 'tank': B(6.6, 1.4, 3.4, 0, 0.9, 0, M.olive); B(6.8, 0.8, 0.6, 0, 0.5, 1.5, M.tyre); B(6.8, 0.8, 0.6, 0, 0.5, -1.5, M.tyre); B(3, 0.9, 2.4, -0.3, 2.05, 0, M.olive); C(0.13, 4, 2.9, 2.1, 0, M.dark, 0, Math.PI / 2); break;
      case 'truck': B(2, 2.1, 2.3, 2.6, 1.6, 0, M.olive); B(4.6, 2.5, 2.4, -0.9, 1.8, 0, M.sand); for (const x of [2.5, -0.5, -2.4]) for (const z of [-1.1, 1.1]) C(0.5, 0.35, x, 0.5, z, M.tyre, Math.PI / 2); break;
      case 'radar': B(3, 2, 3, 0, 1, 0, M.grey); C(0.25, 4, 0, 4, 0, M.dark); CB.dish = B(0.3, 2.6, 4.4, 0, 6.2, 0, M.white); g.userData.spin = CB.dish; break;
      case 'bunker': B(10, 3.4, 8, 0, 1.7, 0, M.concrete); B(10.2, 0.4, 0.6, 0, 2.4, 3.95, M.dark); break;
      case 'aa': C(1.7, 1, 0, 0.5, 0, M.olive); { const t = new THREE.Group(); t.position.y = 1.4; g.add(t); const b1 = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3.4, 8), M.dark), b2 = b1.clone(); b1.position.set(1.4, 0.9, 0.3); b2.position.set(1.4, 0.9, -0.3); b1.rotation.z = b2.rotation.z = -1; t.add(new THREE.Mesh(new THREE.BoxGeometry(1.4, 1, 1.4), M.olive), b1, b2); g.userData.turret = t; } break;
      case 'sam': B(4, 1.2, 2.6, 0, 0.6, 0, M.olive); { const t = new THREE.Group(); t.position.set(0, 1.6, 0); t.rotation.z = 0.6; g.add(t); for (const z of [-0.7, -0.25, 0.25, 0.7]) { const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 4, 10), M.grey); tube.rotation.z = Math.PI / 2; tube.position.set(0, 0, z); t.add(tube); } } break;
      case 'boat': B(14, 2.2, 4, 0, 0.6, 0, M.navy); B(4, 2, 3, -1, 2.6, 0, M.white); C(0.08, 3, -1, 4.8, 0, M.dark); break;
      case 'ship': B(42, 4, 9, 0, 1.5, 0, M.navy); B(14, 5, 7, -4, 6, 0, M.grey); B(4, 3, 4, 10, 4.6, 0, M.grey); C(0.3, 9, -4, 12, 0, M.dark); C(0.15, 5, 14, 5, 0, M.dark, 0, Math.PI / 2); break;
      case 'drone': C(0.35, 4.2, 0, 0, 0, M.orange, 0, Math.PI / 2); B(1, 0.1, 5, 0.2, 0, 0, M.orange); B(0.6, 0.9, 0.08, -1.9, 0.45, 0, M.orange); B(0.5, 0.08, 1.8, -1.9, 0, 0, M.orange); break;
    }
    return g;
  }
  const CF = { up: null, f: null, r: null, m: null };
  function syncCombat(F) {
    if (typeof Combat === 'undefined') return;
    if (!CB.ready) initCombat();
    const t = F.time;
    // stores in flight (tracers are updateStreaks')
    const shots = Combat.shots;
    const used = { missile: 0, rocket: 0, bomb: 0 };
    for (const s of shots) {
      if (s.k === 'bullet' || s.k === 'shell') continue;
      const bp = bodyPos(s.b, t), x = bp.x + s.x - camAbs.x, y = bp.y + s.y - camAbs.y, z = s.z - camAbs.z;
      const kk = s.k === 'torp' ? 'bomb' : s.k, pool = CB.pool[kk]; // a torpedo in the water looks like the bomb it was
      if (!pool) continue; // (a kind with no model draws nothing, rather than throw every frame)
      let o = pool[used[kk]];
      if (!o) { o = CB.kinds[kk](); pool.push(o); localWorld.add(o); }
      used[kk]++;
      o.visible = true;
      o.position.set(x, y, z);
      o.scale.setScalar(s.small ? 0.35 : s.big ? 1.5 : s.part && s.part.def.aim ? (s.saclos || s.top ? 0.45 : 0.8) : 1); // cluster bomblets; the frigate's big SAM; a ground launcher's anti-tank missile or SAM
      V1.set(s.dx || 0, s.dy || 1, s.dz || 0).normalize();
      o.quaternion.setFromUnitVectors(V2.set(0, 1, 0), V1);
    }
    for (const k in CB.pool) for (let i = used[k]; i < CB.pool[k].length; i++) CB.pool[k][i].visible = false;
    // targets: placed on the ground, sea or sky, facing the way they go; wrecks when destroyed
    const seen = new Set();
    for (const e of Combat.targets) {
      if (!e.pos) continue;
      const bp = bodyPos(EARTH, t), x = bp.x + e.pos.x - camAbs.x, y = bp.y + e.pos.y - camAbs.y, z = e.pos.z - camAbs.z;
      if (Math.hypot(x, y, z) > 30000) continue;
      let o = CB.tg.get(e);
      if (!o || o.userData.kind !== e.kind) { if (o) localWorld.remove(o); o = targetModel(e.kind); o.userData.kind = e.kind; CB.tg.set(e, o); localWorld.add(o); }
      seen.add(e);
      o.visible = e.alive || !e.def.air || !!e.fv; // (a drone shot down shows while it falls, nose along its way, and goes when it hits: Combat's fallTarget)
      o.position.set(x, y, z);
      const fr = surfaceFrame(e.pos.x, e.pos.y, e.pos.z), fv = !e.alive && e.fv, fl = fv ? Math.hypot(fv.x, fv.y, fv.z) : 0;
      let fx, fy, fz;
      if (e.vel && Math.hypot(e.vel.x, e.vel.y, e.vel.z) > 0.5) { fx = e.vel.x; fy = e.vel.y; fz = e.vel.z; }
      else if (fl > 0.5 && Math.abs(fv.x * fr.up.x + fv.y * fr.up.y + fv.z * fr.up.z) < 0.95 * fl) { fx = fv.x; fy = fv.y; fz = fv.z; } // (not straight down: no way to tell its right then)
      else { const c = Math.cos(e.heading || 0), s = Math.sin(e.heading || 0); fx = c * fr.east.x - s * fr.north.x; fy = c * fr.east.y - s * fr.north.y; fz = c * fr.east.z - s * fr.north.z; }
      const k = fx * fr.up.x + fy * fr.up.y + fz * fr.up.z, up = fr.up;
      if (!e.def.air) { fx -= up.x * k; fy -= up.y * k; fz -= up.z * k; }
      const f = V1.set(fx, fy, fz).normalize(), u = V2.set(up.x, up.y, up.z), r = new THREE.Vector3().crossVectors(f, u).normalize();
      u.crossVectors(r, f);
      M1.makeBasis(f, u, r); o.quaternion.setFromRotationMatrix(M1);
      if (!e.alive && !o.userData.dead) { o.userData.dead = true; o.traverse((m) => { if (m.isMesh) m.material = CB.mat.wreck; }); o.scale.set(1, 0.55, 1); }
      if (e.alive && o.userData.dead) { localWorld.remove(o); CB.tg.delete(e); } // a fresh one takes its place next frame
      if (e.alive && o.userData.spin) o.userData.spin.rotation.y = t * 1.4;
      if (e.alive && o.userData.turret && e.firing) o.userData.turret.rotation.y = Math.sin(t * 3) * 0.3;
    }
    for (const [e, o] of CB.tg) if (!seen.has(e)) { localWorld.remove(o); CB.tg.delete(e); }
  }

  // ------------------------------------------------------------------ the globe (map view)
  // The planet as a lit globe, seen from a camera GlobeView aims (body-relative sim coordinates, north up).
  // Its texture is the space view's; up close a sharper tile of the real map is painted for the region in view.
  const GL = { scene: null, cam: null, mesh: null, mat: null, light: null, tile: null, tileMat: null, job: null, want: null, bg: null };
  function initGlobe() {
    GL.scene = new THREE.Scene();
    GL.cam = new THREE.PerspectiveCamera(FOV, 1, 1, 1e9);
    GL.mat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
    GL.mesh = new THREE.Mesh(S.sphere, GL.mat);
    GL.light = new THREE.DirectionalLight(0xffffff, 1.7);
    GL.scene.add(GL.mesh, GL.light, GL.light.target, new THREE.HemisphereLight(0xdfe9ff, 0x404650, 1.25));
    GL.tileMat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    GL.tile = new THREE.Mesh(new THREE.BufferGeometry(), GL.tileMat);
    GL.tile.visible = false; GL.tile.renderOrder = 1;
    GL.scene.add(GL.tile);
    GL.bg = new THREE.Color('#05080f'); GL.oc = new THREE.Color();
  }
  // A square of the real map around (a, phi) (sim angle and latitude), half a side of s radians, painted at
  // n x n texels with hill shading; built a few rows per frame and swapped in when done.
  function* tileJob(b, a0, p0, s, n) {
    const c = cfgOf(b), R = c.R, sa = s / Math.max(Math.cos(p0), 0.05), N1 = n + 1, hs = new Float32Array(N1 * N1);
    const A = (i) => a0 + (i / n - 0.5) * 2 * sa, Ph = (j) => clamp(p0 + (j / n - 0.5) * 2 * s, -1.55, 1.55);
    const exact = s * R < 15000; // up close: the ground as the game shapes it (cliffs, the runway's island), not the raw map
    for (let j = 0; j <= n; j++) {
      const phi = Ph(j);
      for (let i = 0; i <= n; i++) hs[j * N1 + i] = exact ? h3dAt(c, A(i), phi * R) : contAt(c, A(i), phi);
      if ((j & 1) === 1) yield;
    }
    const data = new Uint8Array(n * n * 4), out = [0, 0, 0], cell = (2 * s * R) / n;
    for (let j = 0; j < n; j++) {
      const phi = Ph(j + 0.5), z = phi * R;
      for (let i = 0; i < n; i++) {
        const a = A(i + 0.5), k = j * N1 + i;
        const h = (hs[k] + hs[k + 1] + hs[k + N1] + hs[k + N1 + 1]) / 4;
        bioAt(a, z);
        if (h < -8) mixC(P.oceanD, P.oceanS, 0.55 * smoothstep(-700, -30, h) ** 2, out); // open sea: by depth alone (the photo's coastal tint makes a square)
        else paint(c, h, 0.5, h, 0, 0, phi, true, out);
        if (Terrain.lakeAt(a, z) > 0.3) mixC(out, LAKE_D, 0.85, out);
        if (h > 0) { // light from the north-west (map convention): east is decreasing angle, north is +j here
          const dE = (hs[k] + hs[k + N1] - hs[k + 1] - hs[k + N1 + 1]) / (2 * cell), dN = (hs[k + N1] + hs[k + N1 + 1] - hs[k] - hs[k + 1]) / (2 * cell);
          const sh = clamp(1 + (dE - dN) * 2.2, 0.62, 1.32);
          out[0] *= sh; out[1] *= sh; out[2] *= sh;
        }
        const o = (j * n + i) * 4, ex = Math.min(i, j, n - 1 - i, n - 1 - j) / n;
        data[o] = clamp(out[0], 0, 255); data[o + 1] = clamp(out[1], 0, 255); data[o + 2] = clamp(out[2], 0, 255);
        data[o + 3] = 255 * smoothstep(0, 0.12, ex); // fade into the globe's own texture at the edges
      }
      if ((j & 7) === 7) yield;
    }
    // the curved patch it lies on
    const M = 40, pos = [], uv = [], idx = [], lift = R * 1e-4;
    for (let j = 0; j <= M; j++) for (let i = 0; i <= M; i++) {
      const a = A((i / M) * n), phi = Ph((j / M) * n), r = R + lift, cp = Math.cos(phi);
      pos.push(r * cp * Math.cos(a), r * cp * Math.sin(a), r * Math.sin(phi)); uv.push(i / M, j / M);
    }
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) { const q = j * (M + 1) + i; idx.push(q, q + 1, q + M + 2, q, q + M + 2, q + M + 1); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx); geo.computeVertexNormals();
    const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
    tex.colorSpace = THREE.SRGBColorSpace; tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.anisotropy = maxAniso; tex.needsUpdate = true;
    if (GL.tileMat.map) GL.tileMat.map.dispose();
    GL.tile.geometry.dispose();
    GL.tile.geometry = geo; GL.tileMat.map = tex; GL.tileMat.needsUpdate = true;
    GL.have = { b, a0, p0, s };
  }
  // v: { body, cam: {x,y,z}, up: {x,y,z}, alt } (sim, body-relative). Returns false if it couldn't draw.
  function renderGlobe(v, dt) {
    if (!api.ready) return false;
    if (FOV !== 50) setFov(50);
    if (!GL.scene) initGlobe();
    mode = 'globe';
    clock += dt || 0;
    const b = v.body, R = b.radius, e = bodies.find((q) => q.b === b);
    if (e && !e.ready && e.job) { e.job.lazy = false; if (!e.queued) { jobs.unshift(e.job); e.queued = true; } } // (its maps first, at full speed)
    runJobs(Settings.high ? 4 : 2.5); // (the flight view, which usually runs them, isn't drawn while the map is open)
    if (e && e.mat && GL.mat.map !== e.mat.map) { GL.mat.map = e.mat.map; GL.mat.normalMap = e.mat.normalMap !== S.flatN ? e.mat.normalMap : null; GL.mat.needsUpdate = true; }
    if (e && !e.mat && e.sunU) { GL.mat.map = e.sunU.uMap.value; GL.mat.emissiveMap = GL.mat.map; GL.mat.emissive.setRGB(1, 1, 1); GL.mat.needsUpdate = true; }
    GL.mesh.scale.setScalar(R);
    const cam = GL.cam, d = Math.hypot(v.cam.x, v.cam.y, v.cam.z);
    cam.position.set(v.cam.x, v.cam.y, v.cam.z);
    cam.up.set(v.up.x, v.up.y, v.up.z);
    cam.lookAt(0, 0, 0);
    cam.near = Math.max(1, (d - R) * 0.2); cam.far = d + R * 1.2;
    cam.aspect = W / H; cam.updateProjectionMatrix();
    GL.light.position.copy(cam.position).add(V1.set(v.up.x, v.up.y, v.up.z).multiplyScalar(d * 0.6)); // from over the viewer's shoulder, a little north
    // the sharp tile: Earth with its map, close enough for the globe texture to blur
    const near = b === EARTH && cfgOf(b).mapped && v.alt < R * 0.45;
    if (near) {
      // s: half the width of the view (radians of arc), with a margin so small pans stay sharp
      const p0 = Math.asin(clamp(v.cam.z / d, -1, 1)), a0 = Math.atan2(v.cam.y, v.cam.x), s = clamp(((v.alt * TANH) / R) * Math.max(1, W / H) * 1.15, 0.003, 0.45);
      const h = GL.have, off = h && h.b === b ? Math.hypot(wrapAngle(a0 - h.a0) * Math.cos(p0), p0 - h.p0) / h.s : Infinity;
      const stale = !h || h.b !== b || off > 0.45 || s / h.s > 1.25 || s / h.s < 0.45;
      if (stale && !GL.job) GL.job = tileJob(b, a0, p0, s * 1.3, s * R < 12000 ? 256 : Settings.high ? 512 : 384);
    }
    if (GL.job) {
      const t0 = performance.now();
      while (performance.now() - t0 < 10) if (GL.job.next().done) { GL.job = null; break; }
    }
    GL.tile.visible = near && !!GL.have && GL.have.b === b;
    renderer.setRenderTarget(null);
    const oc = renderer.getClearColor(GL.oc), oa = renderer.getClearAlpha();
    renderer.setClearColor(GL.bg, 1);
    renderer.clear();
    if (!api.skipDraw) renderer.render(GL.scene, cam);
    renderer.setClearColor(oc, oa);
    return true;
  }

  // [WP16a a2] tests: Render3D.shipMerge false draws every ship by her rigs alone, not her merged layers (the same picture);
  // shipTint: each ship tinted by her tier (T0 red, T1 green, T2 blue, T3 yellow: the tiers' pictures). Accessors on api
  // (Object.assign would copy their values once)
  Object.defineProperty(api, 'shipMerge', { enumerable: true, get: () => typeof Parts3D === 'undefined' || Parts3D.shipMerge, set: (on) => { if (typeof Parts3D !== 'undefined') Parts3D.shipMerge = on; } });
  Object.defineProperty(api, 'shipTint', { enumerable: true, get: () => typeof Parts3D !== 'undefined' && !!Parts3D.shipTint, set: (on) => { if (typeof Parts3D !== 'undefined') Parts3D.shipTint = on; } });
  // [WP16a a2] every ship layer's vessel drawn: her name, tier, draws, shadow draws, triangles, layers built and bytes
  // (Parts3D's VesselMesh.shipInfo); null when none
  function shipInfo() {
    let out = null;
    const cast = !!(S.sun && S.sun.castShadow); // [WP16a a2] (no shadow map (Low): no shadow draws, whatever her meshes' flags)
    for (const [v, e] of vessels) { const I = e.vm.shipInfo && e.vm.shipInfo(); if (I) (out || (out = [])).push({ name: v.name, ai: !!v.ai, active: v === (typeof Flight !== 'undefined' && Flight.active), ...I, shadow: cast ? I.shadow : 0 }); }
    return out;
  }
  Object.assign(api, {
    // draw calls and triangles in the last frame (for tuning); scale: adaptive resolution's share of the pixel ratio (1:
    // all of it); programs: the shader programs alive; patched: which of three's chunks patchChunks edited; proxies: the
    // city buildings' shadow stand-ins on show (walls, roofs, boats: instances in the shadow pass)
    info() {
      if (!renderer) return null;
      const sc = S.scen && S.scen[0], px = (m) => (m && m.nSh) || 0;
      return { ...renderer.info.render, memory: { ...renderer.info.memory }, pixelRatio: renderer.getPixelRatio(), t: costs,
        scale: perf.scale, programs: renderer.info.programs ? renderer.info.programs.length : 0, patched: { fog: PATCHED.fog, shadow: PATCHED.shadow },
        proxies: sc ? [px(sc.wallsS), px(sc.roofsS), px(sc.boatsS)] : [0, 0, 0], ships: shipInfo() };
    },
    // Measuring (test/bench/render-bench.mjs, test/browser/graphics.mjs); never set in play. pin: adaptive resolution
    // off, the pixel ratio exactly basePixelRatio(); fill: the particles' fill of the last frame drawn, in screens (counted
    // only while pinned); day, sunset: the Sun's light (0..1) and the sunset's warmth where the craft is; busy: anything
    // still being built a slice a frame (terrain, scenery, clouds, the arena, props, the planets' maps); fogK: a
    // multiplier on the fog's density (tests: everything past a kilometre fogged); proxyCap: fewer instances than the
    // city's shadow stand-ins hold (tests: an overflow falls back to the whole mesh casting; 0: their own capacity)
    bench: {
      pin: false,
      fill: 0,
      day: () => (S.sun ? clamp(S.sun.intensity / 3.1, 0, 1) : 0),
      sunset: () => envV.sunset || 0,
      busy: () => !!(pjob || bandWait || NF.job || NF.ready || (S.scenery && S.scenery.job) || (S.clouds && (S.clouds.job || (S.clouds.on && (S.clouds.atlas || S.clouds.fade < 1)))) || jobs.length || AR.job || AR.bjob || [...PR.sets.values()].some((s) => s.job) || (typeof Parts3D !== 'undefined' && Parts3D.shipBusy && Parts3D.shipBusy())), // ([WP16a a2] and a ship layer's jobs)
      fogK: 1,
      proxyCap: 0,
      ground: true, water: true, oldWater: false, // (the water's depth: benchWater)
      wake: true, // [WP2] (false: the wakes not drawn, for their pixels)
      seaGPU: false, // [WP15] (the sea's sheet works its vertices' noises out on the GPU, as the swell grid does, not from its attributes (seaNoiseAt): tests, the same picture within a step of 255)
      seaAll: false, // [WP15] (every block of the sea's sheet drawn and every vertex of it worked out, even those no triangle brings on screen, on the sea's program: tests, the picture must be the same)
      oldSea: false, // [WP15] (the ocean and the veils drawn without the sea's looks, OB_SEA: their cost and picture in the same page; benchWater)
      swellFlat: false, // [WP15] (the swell's grid with its heights flat and its shading on: drawn as the ocean round it, edge and all)
      flameAll: false, // (every flame drawn as if its craft were in plain view, flameVis 1: plumes.mjs, the flame the clouds would have left alone)
      puffs: true, // (false: the cumulus puffs not drawn, flameVis then 1: plumes.mjs, a craft's body as the same view shows it without them)
    },
    shadowAll: false, // tests: the city buildings cast their own shadows whole (the shadow stand-ins' byte-identity check)
    propsCastOff: false, // measuring only: the props cast no shadow
    // tests only: a snapshot of the renderer's insides, made on call (never read by the game)
    gfx() {
      if (!renderer) return null;
      const e = S.engine, sc = S.sun.shadow.camera, st = S.sun.target.position, oc = patch.ocean, ms = patch.mesh, uv = (m) => m && m.geometry.attributes.uv;
      const defs = (m) => (m ? { ...(m.defines || {}) } : null);
      return {
        fxN: typeof FX !== 'undefined' ? FX.list.length : 0, // particles alive
        fxDraw: S.fx ? S.fx.geometry.instanceCount : 0, // particles drawn last frame (the quads)
        streakN: S.streak ? S.streak.geometry.instanceCount : 0, // tracers, sparks and beams drawn last frame
        debrisN: S.debris ? S.debris.count : 0, // chunks drawn last frame
        streaks: S.streak ? streakRows(8) : [], // (the first few streaks: head, tail, colour and core width, floor)
        fxShown: S.fx ? [S.fx.visible, S.debris.visible, S.streak.visible] : null, // (the three effect meshes on show)
        fxLight: S.partU ? { sun: S.partU.uSunC.value.toArray(), amb: S.partU.uAmb.value.toArray(), glowMax: S.partU.uGlowMax.value } : null, // (the light on smoke)
        decalN: S.decal ? S.decal.count : 0, decals: decalRows(), decalShown: S.decal ? S.decal.visible : false, scorches: DK.scorch.length, // contact shadows and scorch marks drawn last frame ({k, a, x, y, z, w, d}), the crash sites' scorches kept
        engine: { i: e.intensity, x: e.position.x, y: e.position.y, z: e.position.z }, // the borrowed point light
        waterUvShared: !!(uv(oc) && uv(oc) === uv(ms)),
        terrDefines: defs(terr.mat), amatDefines: defs(terr.amat), nmatDefines: defs(terr.nmat), oceanDefines: defs(terr.oceanMat),
        terrProgs: new Set([terr.mat, terr.amat, NF.shown ? terr.nmat : null].map((m) => m && renderer.properties.get(m).currentProgram).filter(Boolean)).size, // (the shader programs the patch, the arena's ground and the near ground on show were last drawn with: one)
        waterOffset: S.waterN ? { x: S.waterN.offset.x, y: S.waterN.offset.y, bx: S.waveB.value.x, by: S.waveB.value.y, t: S.waterT } : null, // the ripples' drift
        fogArrays: { sun: [...FOGX.sun], sunH: [...FOGX.sunH], sunset: [...FOGX.sunset], glow: [...FOGX.glow], lin: [...FOGX.lin], h: [...FOGX.h], density: localScene.fog.density }, // the haze's shared uniforms
        camAt: (toSim(camera.position.x, camera.position.y, camera.position.z, T3), { x: camAbs.x + T3.x, y: camAbs.y + T3.y, z: camAbs.z + T3.z }), // (the flight camera, in the sim's absolute axes, as project() takes points)
        sunV: S.sunV ? { x: S.sunV.x, y: S.sunV.y, z: S.sunV.z } : null, sunAt: { x: S.sun.position.x, y: S.sun.position.y, z: S.sun.position.z }, // (the Sun's direction this frame, the light's place)
        box: { half: sc.right, cx: st.x, cy: st.y, cz: st.z }, // the Sun's shadow box: its half width and centre (view axes)
        warm: S.warm || 0,
        scenery: S.scen ? { id: S.scen[0].frame.id, ver: S.scen[0].ver } : null, // (the scenery set on show, and its filling)
      };
    },
    _patchChunks: patchChunks, // (test/fx.test.js: run on Node's copy of three)
    // tests only (the performance update): the sky light at a world direction as the shaders work it out (skyLight), the
    // env cube's own colour in a direction (initEnv's shader, in JS), the job queue (lazy or not) and the worlds' maps
    // (quick, full), and one slice of the queue (its time, ms)
    _t: {
      sky(x, y, z) {
        const L = S.skyL, u = L.obUp.value, c = L.obSunC.value, d = L.obSunD.value, t = y, q = x * d.x + y * d.y + z * d.z, P = (v) => 1.5 * v * v - 0.5;
        return [0, 1, 2].map((i) => { const k = ['x', 'y', 'z'][i]; return Math.max(0, u[0][k] + u[1][k] * t + u[2][k] * P(t) + c[0][k] + c[1][k] * q + c[2][k] * P(q)); });
      },
      env(x, y, z) {
        const N = S.skyL.snap, zc = N.zen, h = N.hor, g = N.ground, s = N.sun, e = y, fx = N.fx, k = N.sunK;
        const w = e > 0 ? Math.pow(e, 0.6) : Math.pow(Math.min(-e * 3, 1), 0.6), o = e > 0 ? zc : g, dS = Math.max(x * s.x + y * s.y + z * s.z, 0), line = fx * 0.25 * Math.exp(-Math.abs(e) * 30);
        const sun = k * Math.pow(dS, 64) + fx * k * 0.06 * Math.pow(dS, 6), W = [1, 0.95, 0.85];
        return ['r', 'g', 'b'].map((c, i) => h[c] + (o[c] - h[c]) * w + h[c] * line + W[i] * sun);
      },
      jobs: () => ({ n: jobs.length, lazy: jobs.map((j) => !!j.lazy), worlds: bodies.filter((e) => !e.b.star).map((e) => ({ name: e.b.name, ready: !!e.ready, lo: !!e.lo, queued: !!e.queued })) }),
      runJobs(ms) { const t = performance.now(); runJobs(ms); return performance.now() - t; },
      perf: () => ({ ...perf }),
      // each cloud's ellipsoid in the field (vols: what the murk tests, and flameVis first) in the body's frame, as a
      // vessel's x, y, z (b: the body the clouds are on), with its radii; and how much of a craft there the clouds let
      // the eye see, as its flames take it (flameVis: plumes.mjs)
      cloudVols(b, t) {
        const f = S.cloudFrame, th = f.rotation.z, c = Math.cos(th), s = Math.sin(th), bp = bodyPos(b, t), ox = f.position.x + camAbs.x - bp.x, oy = f.position.y + camAbs.y - bp.y, oz = f.position.z + camAbs.z;
        return (S.clouds.vols || []).map((v) => ({ x: c * v[0] - s * v[1] + ox, y: s * v[0] + c * v[1] + oy, z: v[2] + oz, r: v[3], h: v[4] }));
      },
      flameVis: (v, t) => { const bp = bodyPos(v.body, t), cs = toSim(camera.position.x, camera.position.y, camera.position.z, CAM_B); return flameVis(bp.x + v.x - camAbs.x, bp.y + v.y - camAbs.y, v.z - camAbs.z, { x: cs.x, y: cs.y, z: cs.z }); },
      // (plumes.mjs, paused) what eases over many frames brought to where it is going at once, so the next frame draws
      // what a long wait would, the same every run: the view's up (Flight.viewQ), the follow camera's turn and orbit, the
      // murk's thickness at the eye as last drawn, and the cumulus field laid out afresh round the craft (its puffs sorted
      // for the next frame's eye). Called twice with a frame between: the second reads the murk from the settled eye.
      // Only ever called by a test: nothing per frame
      still() {
        const F = Flight, v = F.viewVessel || F.active, C0 = S.clouds;
        if (!v) return false;
        F.updateCamera(); const c = F.camRel, fq = (F.viewQ = F.viewFrame(c.x, c.y, c.z));
        viewQ.w = fq.w; viewQ.x = fq.x; viewQ.y = fq.y; viewQ.z = fq.z;
        fc.yaw = fc.ty; fc.pitch = fc.tp; followCam(v, 0, true);
        if (C0.vols && S.cloudFrame) {
          camera.getWorldPosition(V1); S.cloudFrame.worldToLocal(V1);
          let inside = 0;
          for (const w of C0.vols) { const dx = (V1.x - w[0]) / w[3], dy = (V1.y - w[1]) / w[4], dz = (V1.z - w[2]) / w[3], d = dx * dx + dy * dy + dz * dz; if (d < 1) inside = Math.max(inside, 1 - d); }
          C0.inside = Math.min(1, inside * 2.5);
        }
        C0.b = null; C0.job = null;
        return true;
      },
      // the clouds (the clouds update): the field, the atlas, the light they are drawn in this frame, the murk's colour
      clouds() {
        const C0 = S.clouds, U = S.cloudU, A = U.uAtlas.value, v3 = (v) => [v.x, v.y, v.z];
        return { on: C0.on, n: C0.n, drawn: S.puffs.visible ? S.puffs.geometry.instanceCount : 0, vols: C0.vols.length, job: !!C0.job, baking: !!C0.atlas,
          atlas: A && A.image ? { w: A.image.width, h: A.image.height, cells: 16 } : null, fade: C0.fade,
          sunQ: v3(U.uSunQ.value), sunC: U.uSunC.value.toArray(), amb: U.uAmb.value.map(v3), lod: U.uLod.value.toArray(), k: U.uK.value.toArray(),
          night: U.uNight.value.toArray(), nw: U.uNw.value, lightV: v3(S.cloudLV), moon: MN.v ? { v: v3(MN.v), k: MN.k } : null,
          sky: S.skyL ? S.skyL.obUp.value.map(v3) : null, sunV: S.sunV ? v3(S.sunV) : null, sunAlong: S.sunV ? V1.copy(U.uSunQ.value).transformDirection(camera.matrixWorld).dot(S.sunV) : null, // (the puffs' Sun, back in the world, against the Sun's direction: 1)
          sun: S.sun.color.toArray().map((c) => c * S.sun.intensity), inside: C0.inside, murk: S.cloudFogC.toArray(), veil: S.murk.visible ? { c: S.murkU.uC.value.toArray(), a: S.murkU.uA.value } : null, fogD: localScene.fog.density, verts: S.puffs.geometry.attributes.position.count };
      },
      // each cloud in the field whose puffs are laid out (graphics.mjs): its kind, its rows and how many of them stay at any
      // distance (the distance a row is gone by, 0)
      cloudRows() {
        const C0 = S.clouds, L = C0.list;
        return (C0.vols || []).filter((v) => v[10]).map((v) => { let st = 0; for (let k = v[7]; k < v[8]; k++) if (L[k * 16 + 13] === 0) st++; return { kind: v[9], rows: v[8] - v[7], stay: st }; });
      },
      // every puff in the field mirrored ('all'), none ('none') or as laid out (anything else), and re-sorted: a mirrored
      // puff is drawn as an unmirrored one is (graphics.mjs). Returns how many of the field's rows are mirrored as laid out
      puffMirror(m) {
        const C0 = S.clouds, L = C0.list;
        if (!L) return 0;
        if (!C0.signs || C0.signs.list !== L) C0.signs = { list: L, s: Int8Array.from({ length: C0.n }, (_, k) => (L[k * 16 + 5] < 0 ? -1 : 1)) };
        let neg = 0;
        for (let k = 0; k < C0.n; k++) { const o = k * 16 + 5, v = Math.abs(L[o]), sg = C0.signs.s[k]; if (sg < 0) neg++; L[o] = m === 'all' ? -v : m === 'none' ? v : v * sg; }
        C0.sortAt = -9; C0.sortP = null;
        return neg;
      },
      // the atlas's texels (RGBA, its rows bottom up) in cell c (0-15), as baked
      atlasCell(c) {
        const A = S.cloudU.uAtlas.value, N = A && A.image.width / 4, out = [];
        if (!A) return null;
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const o = (((c >> 2) * N + y) * A.image.width + (c & 3) * N + x) * 4; out.push(A.image.data[o], A.image.data[o + 1], A.image.data[o + 2], A.image.data[o + 3]); }
        return { n: N, px: out };
      },
      // the puffs a field laid out round a spot (da, dz) metres from the eye (as the next rebuild would be) would draw, as
      // seen from the eye now: each one's place (the body's frame, as drawn: drift and all, 0.1 m) and its alpha times how
      // far it has shrunk, by distance along the ground as CLOUD_VS has it (all but the thinning right up close and the
      // look up, the same for any field); and its clouds' ellipsoids. The
      // tests: a rebuild round the eye changes nothing on screen
      cloudField(da = 0, dz = 0) {
        const b = S.clouds.b, R = b.radius, F = {}, dr = Flight.time * 0.000002, L0 = focusSpot(Flight, b);
        const j = cumulusJob(b, L0.a - dr + da / R, L0.z + dz, F);
        while (!j.next().done);
        const bp = bodyPos(b, Flight.time), T = toSim(camera.position.x, camera.position.y, camera.position.z, {}), e = { x: camAbs.x + T.x - bp.x, y: camAbs.y + T.y - bp.y, z: camAbs.z + T.z - (bp.z || 0) };
        const lod = S.cloudU.uLod.value, ss = (a, c, x) => { const t = clamp((x - a) / (c - a), 0, 1); return t * t * (3 - 2 * t); }, out = new Map();
        const a0 = F.a0 + dr, c2 = Math.cos(a0 - Math.PI / 2), s2 = Math.sin(a0 - Math.PI / 2), at = (x, y, z) => ({ x: R * Math.cos(a0) + c2 * x - s2 * y, y: R * Math.sin(a0) + s2 * x + c2 * y, z });
        const el = Math.hypot(e.x, e.y, e.z), n = { x: e.x / el, y: e.y / el, z: e.z / el };
        for (let k = 0; k < F.n; k++) {
          const L = F.list, o = k * 16, p = at(L[o], L[o + 1], L[o + 2]), dx = p.x - e.x, dy = p.y - e.y, dz = p.z - e.z, u = dx * n.x + dy * n.y + dz * n.z;
          const dh = Math.sqrt(Math.max(dx * dx + dy * dy + dz * dz - u * u, 0)), g = L[o + 13], go = g > 0 ? ss(g * 0.75, g, dh) : 0, edge = ss(lod.z, lod.w, dh), a = L[o + 7] * (1 - ss(0.1, 0.55, go)) * (1 - ss(0.2, 0.75, edge));
          if (a > 0.002) out.set(`${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}`, +(a * (1 - 0.6 * go) * (1 - 0.6 * edge)).toFixed(4)); // (its opacity times its shrinking)
        }
        return { n: F.n, seen: [...out], eye: e, vols: F.vols.map((v) => ({ ...at(v[0], v[1], v[2]), rx: v[5], ry: v[6] })) };
      },
      skyOn: () => {
        const has = (m) => { const p = m && renderer.properties.get(m).currentProgram; return p ? !!p.getUniforms().map.obUp : null; }, sc = S.scen[0];
        let craft = null;
        for (const [, e] of vessels) { if (e && e.root) e.root.traverse((c) => { if (!craft && c.isMesh && c.visible && c.material && c.material.isMeshStandardMaterial && !c.material.userData.glass) craft = c.material; }); if (craft) break; }
        return { ground: has(terr.mat), trees: has(sc.trees[0].material), props: PR.mat ? has(PR.mat) : null, craft: has(craft) };
      },
    },
    // the props' sets (tests, measurements): shown, filled, instances per piece
    propsInfo() { const o = {}; for (const [k, s] of PR.sets) o[k] = { shown: s.frame.visible, ready: s.ready, job: !!s.job, n: s.meshes.map((m) => (m ? m.count : 0)), slots: s.first ? s.first[s.first.length - 1] : 0, drawn: s.drawn, props: s.props ? s.props.length : 0, anim: s.anim.length }; return o; },
    skipDraw: false, // tests: run every frame's work but draw nothing
    arenaOff: false, // tests and measurements: the plain terrain patch even near an arena
    nearOff: false, // tests and measurements: no near ground (the patch alone round the craft, as before it)
    get supported() {
      if (supported == null) {
        try {
          const c = document.createElement('canvas'), gl = c.getContext('webgl2') || c.getContext('webgl');
          supported = !!gl;
          const ext = gl && gl.getExtension('WEBGL_lose_context');
          if (ext) ext.loseContext();
        } catch (e) { supported = false; }
      }
      return supported;
    },
    load() {
      if (loading) return loading;
      loading = new Promise((resolve, reject) => {
        const go = () => {
          try { init(); resolve(); } catch (e) { api.failed = true; reject(e); }
        };
        if (window.THREE) { go(); return; }
        const s = document.createElement('script');
        s.src = 'js/vendor/three.min.js';
        s.onload = () => (window.THREE ? go() : (api.failed = true, reject(new Error('three.js did not load'))));
        s.onerror = () => { api.failed = true; reject(new Error('three.js could not be loaded')); };
        document.head.appendChild(s);
      });
      return loading;
    },
    setVisible(on) {
      if (on && !shown) bv.drawn = false;
      shown = !!on;
      if (canvas) canvas.style.display = shown ? 'block' : 'none';
    },
    resize,
    renderFlight,
    renderBuilder,
    renderGlobe,
    // The ground as the player sees it at (a, z) on body b: inside an arena's own ground mesh its height there (the same
    // triangles), else the terrain patch's with the arenas' berms (and off the patch, the ground itself).
    // The ground as drawn, for the aim, sight lines, zone badges and strikes: drawnAt, except inside a clear arena whose own
    // mesh isn't up yet (it builds over a few seconds after arriving; longer on a phone): the patch there is metres off the
    // physics' ground, so until the mesh shows, they use the ground shells actually meet
    drawnGround(b, a, z) {
      if (b === EARTH && !AR.on && EARTH.mapped && EARTH.arenas) {
        const e = -wrapAngle(a - EARTH.padAngle) * EARTH.radius, h = ARENA.hole;
        for (const k in EARTH.arenas) { const A = EARTH.arenas[k], B = A.box; if (A.clear && B && e > B.e0 - h && e < B.e1 + h && z > B.z0 - h && z < B.z1 + h) return Terrain.surfaceAt(b, a, z); }
      }
      return drawnAt(b, a, z);
    },
    // A ground vehicle's gunner sight (on, zoom: 3-8): the flight camera narrows to 50/zoom degrees and sits at the sight,
    // the vehicle's own model hidden; off, back to 50°.
    setSight(on, zoom) { S.sightOn = !!on; setFov(on ? 50 / clamp(+zoom || 3, 1, 12) : S.fpvFov || 50); },
    // (the big update) a drone's camera: its field of view (FPV, a gimbal's zoom), 50° again without it (and a gunner's
    // sight closing meanwhile goes back to it, not to 50°)
    setFpv(on, fov) { S.fpvFov = on ? clamp(+fov || 50, 4, 120) : 0; setFov(S.fpvFov || 50); },
    // the drone camera's way and up as last drawn (sim; shared: copy them), for the OSD's horizon; null when it wasn't
    fpvCam() { return S.fpvAt === frameNo ? { D: FPD, U: FPU, E: S.fpE || null } : null; }, // ([WP12] E: a ship's bridge eye where it ended up, body-relative)
    // how far a far ground vehicle is drawn raised (m, along the up; reseat) this frame: the aim ray meets it there
    reseatOf(v) { const e = vessels.get(v); return (e && e.rsO) || 0; },
    // tests only: a vessel's model in the flight view (Parts3D.VesselMesh: .baked once a wreck is baked), or null
    meshOf(v) { const e = vessels.get(v); return e ? e.vm : null; },
    // [WP2] the swell and the wakes near a ship (tests and the console): on, its grid (cells, size, the anchor's east and z),
    // the ocean's hole, how often it was recentred and filled (and the last and worst fill, ms), the waves' uniforms as
    // drawn, the wakes (vessels, vertices); swellGLSL: the shader's wave function (test/browser/water.mjs runs it on the GPU)
    swellInfo() {
      const U = S.swU;
      return { on: SWL.on, shown: !!(SWL.frame && SWL.frame.visible && SWL.mesh && SWL.mesh.visible), N: SWL.N, cell: SWL.cell, half: SWL.half, eA: SWL.eA, zA: SWL.zA, aA: SWL.aA,
        hole: S.seaHole ? S.seaHole.value.toArray() : null, recentres: SWL.recentres, rebuilds: SWL.rebuilds, ms: +SWL.ms.toFixed(2), msMax: +SWL.msMax.toFixed(2),
        slice: +SWL.slice.toFixed(3), sliceMax: +SWL.sliceMax.toFixed(3), frames: SWL.frames, filling: !!SWL.job,
        W: U ? [...U.uSwW.value] : null, P: U ? [...U.uSwP.value] : null, wakes: SWL.wn, wverts: SWL.wverts, near: SWL.near ? SWL.near.name : null,
        wakeAge: SWL.wAge || 0, wakePts: SWL.wPts || 0, collar: SWL.wCol || 0, // ([WP15] the oldest foam drawn (s), the wake's points, the collar's rings a side,
        wakeA50: SWL.wA || 0, wakeGap: SWL.wGap || 0, wakeRec: SWL.wRec || 0, // the foam's opacity 50 s old, the widest gap between points (s), the wakes recorded)
        mat: !!SWL.mat, wmat: !!SWL.wmat };
    },
    swellGLSL: SWELL_FN,
    // [WP15] the sea's looks (tests and the console): on (OB_SEA in the ocean's program and seaFrame's uniforms live this
    // frame), the sea state's look, the waves' anchor and their uniforms as drawn (k, a, directions, phases), the pixel's
    // angle, the drawn sea's clock (t: seaClock), the whitecaps' (w), the look's (f, g), the lakes' warm-up mesh
    seaInfo() {
      const U = S.seaU, a4 = (v) => (v ? v.value.toArray() : null);
      return { on: !!S.seaOn, define: !!(terr.oceanMat && 'OB_SEA' in terr.oceanMat.defines), sea: typeof Ship !== 'undefined' ? Ship.sea() : null,
        look: typeof Ship !== 'undefined' ? { ...(SEA_LOOK[Ship.sea()] || {}) } : null, uv: U && a4(U.uSeaUV), k: U && a4(U.uSeaK), a: U && a4(U.uSeaA), de: U && a4(U.uSeaDE), dn: U && a4(U.uSeaDN),
        ph: U && a4(U.uSeaPh), s: U && a4(U.uSeaS), o: U && a4(U.uSeaO), t: U ? U.uSeaT.value : null, w: U && a4(U.uSeaW), g: U && a4(U.uSeaG), f: U && a4(U.uSeaF), warmMesh: !!S.lakeWarm,
        ver: terr.oceanMat ? terr.oceanMat.version : null, swellVer: SWL.mat ? SWL.mat.version : null, // (the materials' versions: a rebuild bumps them)
        sheet: S.seaSheet === false ? 'old' : 'sea', // (the sea's sheet this frame: the sea's looks, or the old water's with no sea in view: seaSheet)
        cull: patch.seaBk ? { blocks: patch.seaBk.vis.reduce((a, v) => a + v, 0), of: patch.seaBk.vis.length, tris: Math.max(0, patch.seaBk.drawn) / 3, all: patch.seaBk.n / 3, sea: !!S.seaSeen } : null, // (the sheet's blocks drawn, of all, and their triangles: seaCullBuild)
        lake: terr.lakeMat ? { ...terr.lakeMat.defines } : null, lakeOwn: !!terr.lakeMat && terr.lakeMat !== terr.oceanMat, inland: !!(patch.inland && patch.inland.material === terr.lakeMat) };
    },
    // tests: fill the grid again now (as a recentre does), returning what it took (ms); null with no grid on show
    // (a whole fill: the job a frame does a slice of, run to its end at once, and swapped in; sliced: only started, the
    // frames drawn run it as a recentre's is run, swellInfo's slice its worst frame then)
    swellRefill(sliced) { if (!SWL.on || !SWL.b) return null; const A = SWL.bufs[SWL.cur].anc; swellStart(SWL.b, A.aA, A.zA, A.eA); if (sliced) return null; swellRun(Infinity); return SWL.ms; },
    // the water's depth (tests): on (OB_DEEP), the sea's stencil test on, the veils on show, and each vessel drawn sinking
    // through water: its slot, its top's depth and the least of the water's colour over it, how far it is drawn down, a ghost
    waterInfo() {
      const sinks = [];
      for (const [v, e] of vessels) if (e.wet && (v.sink > 0 || e.ghost)) sinks.push({ name: v.name, slot: e.slot || 0, dep: e.veil ? +e.veil.dep.toFixed(2) : null, min: e.veil ? +e.veil.min.toFixed(3) : null, ghost: !!e.ghost, sea: !!(e.ghost && e.ghost.rec), on: e.ghost && e.ghost.rec ? +(e.seaA || 0).toFixed(1) : null, down: e.ghost && e.ghost.rec ? +(e.seaS || 0).toFixed(1) : null, level: e.wet.level, bed: +e.wet.bed.toFixed(2) });
      return { deep: !!S.deepW, stencil: !!(terr.oceanMat && terr.oceanMat.stencilWrite), veils: S.veils ? S.veils.filter((q) => q.visible).length : 0, sinks };
    },
    // the arena's ground: { on, built, vertices, triangles, leaves, evals, ms } (for tests and tuning); arenaGeo(id, hi)
    // builds its quadtree at once (no GPU: test/tools/arena-probe.js) and arenaGeoAt reads it
    arenaInfo() { const G = AR.geo; return { on: AR.on, built: !!AR.mesh, building: !!AR.job, vertices: G ? G.n : 0, band: G ? G.nb : 0, triangles: AR.mesh ? AR.mesh.geometry.index.count / 3 : 0, leaves: G ? G.leaves : 0, evals: G ? G.evals : 0, ms: costs.arena || null, step: +(AR.step || 0).toFixed(1), stepAt: AR.stepAt || '' }; },
    // (onStep: called after each step, every slice spent at once: each step as little as a step can be)
    arenaGeo(id, hi = true, onStep) { const u = arenaUntil, job = arenaGeoJob(EARTH.arenas[id], hi); let r; arenaUntil = onStep ? -Infinity : Infinity; try { while (!(r = job.next()).done) if (onStep) onStep(); } finally { arenaUntil = u; } return r.value; },
    arenaGeoAt: geoAt,
    // the near ground: { want, shown, gs (the fade: 0 its own, NEAR.fade the patch's), window, tiles, evals, vertices and
    // triangles (the window's), drawn (triangles in view), cells (the window's tiles by the size of the cells they are
    // drawn with, m), commits, ms } (tests and tuning)
    // the ground's cost on a GPU in the last flight frame, worked out on the CPU (groundFill: shaded fragments by quads)
    groundFill() { return api.ready && mode === 'flight' && camera ? groundFill() : null; },
    nearInfo() {
      const C = NF.cur, cells = {};
      let nv = 0, ni = 0;
      if (C && NF.nv) for (let s = 0; s < NF.nv.length; s++) { nv += NF.nv[s]; ni += NF.ni[s]; const t = NF.lay[s]; if (t) cells[t.ds * GS] = (cells[t.ds * GS] || 0) + 1; }
      return { want: NF.want, shown: NF.shown, gs: C ? C.gs : null, fade: NEAR.fade, building: !!NF.job, waiting: NF.waits, window: C ? { ti0: C.ti0, tj0: C.tj0, fi0: C.fi0, fj0: C.fj0, NT: NF.NT, NF: NF.NF } : null,
        tiles: NF.tiles.size, evals: NF.evals, commits: NF.commits, stepAt: NF.stepAt, speed: +NF.sp.toFixed(1), vertices: nv, triangles: ni / 3, cells,
        drawn: NF.drawn, hole: NF.shown ? [...NF.hole] : null, ms: costs.near || null, slice: costs.nearSlice || null, commit: costs.nearCommit || null, commits32: [...NF.cms], frame: costs.nearFrame || null, step: +NF.step.toFixed(2) };
    },
    // The near ground for a window round (a, z) on body b with the focus there, built at once (no GPU, no patch: the Node
    // tools): its tiles' heights as the window works them out, each tile's cells chosen and its vertices put on its
    // coarser neighbours' edges as the page does, on the physics' own heights (no blend, no tuck: the patch's), read as its
    // triangles draw them (nearGeoAt: null outside the window). hi: the quality's window. Each tile: h (the nodes worked
    // out, NaN elsewhere), ds (its finest step), blk (its blocks of cells) and dh (its vertices' heights as drawn)
    nearGeo(b, a, z, hi = true) {
      const T = NEAR.T, [NT, NFn] = NEAR.q[hi ? 'hi' : 'lo'], c = cfgOf(b), n = Math.max(8, Math.round((Math.PI * 2 * b.radius) / GS)), tiles = new Map();
      let fa = ((a % (Math.PI * 2)) / (Math.PI * 2)) * n;
      if (fa < 0) fa += n;
      const ci = Math.floor(fa / T), cj = Math.floor(z / GS / T), ti0 = ci - (NT - 1) / 2, tj0 = cj - (NT - 1) / 2, fi0 = ci - (NFn - 1) / 2, fj0 = cj - (NFn - 1) / 2, tg = { ti0, tj0, qa: Math.round(fa / NEAR.qs) * NEAR.qs, qz: Math.round(z / GS / NEAR.qs) * NEAR.qs };
      const G = grid(T + 1, T + 1, c.k.length), ev = { n: 0, yield: false }, cls = new Map();
      for (let q = 0; q < NT; q++) for (let p = 0; p < NT; p++) {
        const TI = ti0 + p, TJ = tj0 + q, k = nearClass(tg, TI, TJ, NT, NFn, hi), t = { TI, TJ, h: new Float32Array(NCAP).fill(NaN), nk: 0, ds: 0, blk: null, bk: '', dh: new Float32Array(NCAP), di: new Uint16Array(NICAP), dni: 0, dnv: 0 };
        const job = tileHeights(t, nodesOf(k.ks, k.ia), nodesOf(k.ks, k.iz), c, n, G, ev);
        while (!job.next().done);
        tiles.set(nkey(TI, TJ), t); cls.set(t, k);
      }
      for (const t of tiles.values()) tileLayout(t, cls.get(t), t.h, null);
      for (const t of tiles.values()) tileDraw(t, [tiles.get(nkey(t.TI - 1, t.TJ)), tiles.get(nkey(t.TI + 1, t.TJ)), tiles.get(nkey(t.TI, t.TJ - 1)), tiles.get(nkey(t.TI, t.TJ + 1))], t.h, false);
      return { b, n, T, NT, NF: NFn, ti0, tj0, fi0, fj0, tiles, evals: ev.n, acc: NEAR.acc[hi ? 'hi' : 'lo'] };
    },
    nearGeoAt(g, a, z) {
      const T = g.T, n = g.n;
      let fa = ((a % (Math.PI * 2)) / (Math.PI * 2)) * n;
      if (fa < 0) fa += n;
      fa += n * Math.round(((g.ti0 + g.NT / 2) * T - fa) / n);
      const fz = z / GS, TI = Math.floor(fa / T), TJ = Math.floor(fz / T), t = g.tiles.get(nkey(TI, TJ));
      return t ? layAt(t.blk, t.dh, 0, fa - TI * T, fz - TJ * T) : null;
    },
    // Tests: the ground as drawn at (a, z) on body b, found as the eye finds it: a ray straight down through the ground
    // meshes on show (the near ground, the arena's, the terrain patch), each where its shader doesn't cut it away; null
    // where it meets none. (Its height over the sea-level sphere, m)
    rayGround(b, a, z) {
      if (!api.ready || mode !== 'flight') return null;
      const bp = bodyPos(b, NF.rT), R = b.radius, ph = z / R, ux = Math.cos(ph) * Math.cos(a), uy = Math.cos(ph) * Math.sin(a), uz = Math.sin(ph);
      localWorld.updateMatrixWorld(true);
      const o = new THREE.Vector3(bp.x + (R + 3000) * ux - camAbs.x, bp.y + (R + 3000) * uy - camAbs.y, (R + 3000) * uz - camAbs.z).applyMatrix4(localWorld.matrixWorld);
      const d = new THREE.Vector3(-ux, -uy, -uz).transformDirection(localWorld.matrixWorld);
      const ray = new THREE.Raycaster(o, d, 0, 6000), list = [], keep = [];
      if (NF.mesh) { // (every tile, in view or not)
        const g = NF.mesh.geometry, N = NF.ni.length, all = new g.index.array.constructor(N * NICAP);
        let k = 0;
        for (let s = 0; s < N; s++) { all.set(NF.idx.subarray(s * NICAP, s * NICAP + NF.ni[s]), k); k += NF.ni[s]; }
        keep.push([g, g.index, g.drawRange.count]); g.index = new THREE.BufferAttribute(all.subarray(0, k), 1); g.drawRange.count = Infinity;
      }
      try {
      for (const m of [NF.mesh, AR.mesh, patch.mesh]) if (m && m.parent && m.parent.visible) list.push(m);
      const inside = (uv, H) => uv && uv.x > H.x && uv.x < H.z && uv.y > H.y && uv.y < H.w;
      for (const hit of ray.intersectObjects(list, false)) {
        const m = hit.object;
        if (m === patch.mesh && (inside(hit.uv, terr.holeU.value) || inside(hit.uv, terr.holeU2.value))) continue;
        if (m === NF.mesh && inside(hit.uv, terr.holeU.value)) continue;
        const inv = new THREE.Matrix4().copy(localWorld.matrixWorld).invert(), p = hit.point.clone().applyMatrix4(inv);
        return Math.hypot(p.x + camAbs.x - bp.x, p.y + camAbs.y - bp.y, p.z + camAbs.z) - R;
      }
      return null;
      } finally { for (const [g, ix, c] of keep) { g.index = ix; g.drawRange.count = c; } }
    },
    // The camera's line of sight through the middle of the screen, from the last flight frame: out.o where it starts and
    // out.d its way (unit), body-relative sim coordinates. (null before a flight frame is drawn.)
    aimRay(out) {
      if (!api.ready || !camera || mode !== 'flight') return null;
      const o = out || { o: v3(), d: v3() }, F = typeof Flight !== 'undefined' ? Flight : null, b = F && F.viewVessel ? F.viewVessel.body : null;
      if (!b) return null;
      const bp = bodyPos(b, F.time);
      toSim(camera.position.x, camera.position.y, camera.position.z, RAYT);
      o.o.x = camAbs.x - bp.x + RAYT.x; o.o.y = camAbs.y - bp.y + RAYT.y; o.o.z = camAbs.z + RAYT.z;
      camera.getWorldDirection(V1);
      toSim(V1.x, V1.y, V1.z, o.d);
      return o;
    },
    // The way (unit, into out) the aim camera of v must look for the middle of the view to be on P (body-relative sim):
    // from the gunner's sight (sight), else from the third-person aim camera, each where renderFlight puts it, kept out
    // of the ground (where that leaves the third-person eye hangs on the way: a few rounds); eye, if given, gets where
    // it starts. For Flight.setSight, which keeps the crosshair's point. null without a flight frame, or P at the eye.
    aimWay(v, sight, P, out, eye) {
      if (!api.ready || !camera || mode !== 'flight' || !v || !v.aimed || !v.aimed.length) return null;
      const b = v.body, dist = aimDist(Flight, v), E = eye || AWE;
      aimEye(v, sight, AW0, 0, E); // (first along the line through the eye's pivot: 1 m over the turret's, or the sight)
      for (let i = 0; i < 6; i++) {
        const dx = P.x - E.x, dy = P.y - E.y, dz = P.z - E.z, L = Math.hypot(dx, dy, dz);
        if (!(L > 0.5)) return null;
        const nx = dx / L, ny = dy / L, nz = dz / L;
        if (i && Math.abs(nx - out.x) + Math.abs(ny - out.y) + Math.abs(nz - out.z) < 1e-9) break;
        out.x = nx; out.y = ny; out.z = nz;
        aimEye(v, sight, out, dist, E);
        if (!b.star) { const r3 = Math.hypot(E.x, E.y, E.z), need = camFloor(b, E.x, E.y, E.z, r3, sight ? 0.3 : 2); if (r3 < need) { const k = need / r3; E.x *= k; E.y *= k; E.z *= k; } }
      }
      return out;
    },
    project(ax, ay, az) {
      if (!api.ready) return { x: 0, y: 0, behind: true };
      const cam = activeCam(), p = scenePoint(ax, ay, az, V1);
      const behind = V2.copy(p).applyMatrix4(cam.matrixWorldInverse).z > 0;
      p.project(cam);
      return { x: (p.x + 1) * 0.5 * W, y: (1 - p.y) * 0.5 * H, behind };
    },
    // project() into out ({ x, y, behind }), for the HUD's every-frame markers (no garbage)
    projectTo(ax, ay, az, out) {
      if (!api.ready) { out.x = out.y = 0; out.behind = true; return out; }
      const cam = activeCam(), p = scenePoint(ax, ay, az, V1);
      out.behind = V2.copy(p).applyMatrix4(cam.matrixWorldInverse).z > 0;
      p.project(cam);
      out.x = (p.x + 1) * 0.5 * W; out.y = (1 - p.y) * 0.5 * H;
      return out;
    },
    metresPerPixelAt(ax, ay, az) {
      if (!api.ready) return 1;
      const cam = activeCam(), d = Math.max(0.01, -scenePoint(ax, ay, az, V1).applyMatrix4(cam.matrixWorldInverse).z);
      return (2 * d * TANH) / H;
    },
    pickPart(cx, cy) {
      if (!api.ready) return null;
      const r = canvas.getBoundingClientRect();
      NDC.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
      RAY.setFromCamera(NDC, activeCam());
      if (mode === 'builder') { const p = S.bd.vm && S.bd.vm.pick(RAY); return p ? { part: p } : null; }
      const F = typeof Flight !== 'undefined' ? Flight : null, list = [];
      if (F && F.active) list.push(F.active);
      for (const v of vessels.keys()) if (v !== (F && F.active)) list.push(v);
      for (const v of list) {
        const e = vessels.get(v);
        if (!e || !e.root.visible) continue;
        const p = e.vm.pick(RAY);
        if (p) return { vessel: v, part: p };
      }
      return null;
    },
    orbitBy(dx, dy) {
      const c = mode === 'builder' ? bc : fc;
      c.ty -= dx * 0.006;
      c.tp = clamp(c.tp + dy * 0.006, -1.25, 1.45);
      if (mode === 'builder') bc.auto = false;
    },
    // still: the hangar's turntable stays put (Fit), rather than spinning again
    resetCamera(still) {
      const c = mode === 'builder' ? bc : fc, d = mode === 'builder' ? [0.5, 0.16] : CAM0[fc.kind] || CAM0.rocket;
      const turns = Math.round((c.yaw - d[0]) / TAU) * TAU; // come back the short way
      c.ty = d[0] + turns; c.tp = d[1];
      if (mode === 'builder') { bc.auto = !still; bv.pan.x = bv.pan.y = bv.pan.z = 0; }
    },
    // ---- building in 3D
    // A point in part space (z: across the blueprint) on screen, in CSS pixels; null if behind the camera.
    designToScreen(x, y, z = 0) {
      if (!api.ready || mode !== 'builder') return null;
      V1.set(x, y, z); S.design.localToWorld(V1);
      V2.copy(V1).applyMatrix4(bcam.matrixWorldInverse);
      if (V2.z > 0) return null;
      V1.project(bcam);
      const r = canvas.getBoundingClientRect();
      return { x: r.left + (V1.x * 0.5 + 0.5) * r.width, y: r.top + (-V1.y * 0.5 + 0.5) * r.height };
    },
    // The point under the pointer on the blueprint, or on the plane parallel to it at depth z0, in part
    // space, and the metres per pixel there; null when it is seen edge-on (or behind the camera). (S.design
    // only turns about z and lifts, so its z is the world's.)
    designPoint(cx, cy, z0 = 0) {
      if (!api.ready || mode !== 'builder') return null;
      const r = canvas.getBoundingClientRect();
      NDC.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
      RAY.setFromCamera(NDC, bcam);
      const o = RAY.ray.origin, d = RAY.ray.direction;
      if (Math.abs(d.z) < 0.1) return null;
      const t = ((z0 || 0) - o.z) / d.z;
      if (!(t > 0)) return null;
      V1.copy(d).multiplyScalar(t).add(o);
      const fwd = V2.set(0, 0, -1).transformDirection(bcam.matrixWorld).dot(d) * t; // depth along the view
      S.design.worldToLocal(V1);
      return { x: V1.x, y: V1.y, z: z0 || 0, mpp: (2 * fwd * TANH) / H };
    },
    // The part surface under the pointer, to attach to (skip: a Set of the parts being moved, which the ray
    // passes through), in part space: the point, the outward normal, metres per pixel there and which of a
    // pair was hit (side ±1, else 0); null over empty space.
    surfaceHit(cx, cy, skip) {
      if (!api.ready || mode !== 'builder' || !S.bd || !S.bd.vm) return null;
      const r = canvas.getBoundingClientRect();
      NDC.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
      RAY.setFromCamera(NDC, bcam);
      const h = S.bd.vm.pickHit(RAY, skip instanceof Set ? skip : skip ? new Set(skip) : null);
      if (!h) return null;
      const P = h.point, N = h.normal, fwd = h.distance * V2.set(0, 0, -1).transformDirection(bcam.matrixWorld).dot(RAY.ray.direction);
      return { part: h.part, x: P.x, y: P.y, z: P.z, nx: N.x, ny: N.y, nz: N.z, mpp: (2 * fwd * TANH) / H, side: h.side };
    },
    // While a part is dragged: hold the craft and camera still and keep the blueprint facing the camera.
    editView(on) {
      bv.edit = !!on;
      bv.frozen = on && bv.last ? { ...bv.last } : null;
      if (on) bc.auto = false;
    },
    // Slide the 3D view's target across the screen (two fingers, or the right mouse button).
    panBy(dx, dy) {
      if (!api.ready || !bv.tgt) return;
      const dist = Math.max(0.5, bcam.position.distanceTo(V1.set(bv.tgt.tx + bv.pan.x, bv.tgt.ty + bv.pan.y, bv.pan.z)));
      const mpp = (2 * dist * TANH) / H, e = bcam.matrixWorld.elements, lim = bv.tgt.size + 10;
      bv.pan.x = clamp(bv.pan.x - (e[0] * dx - e[4] * dy) * mpp, -lim, lim);
      bv.pan.y = clamp(bv.pan.y - (e[1] * dx - e[5] * dy) * mpp, -lim, lim);
      bv.pan.z = clamp(bv.pan.z - (e[2] * dx - e[6] * dy) * mpp, -lim, lim);
      bc.auto = false;
    },
  });
  Object.defineProperty(api, 'sightOn', { enumerable: true, get: () => !!S.sightOn }); // (whether the sight is up: a live getter, which Object.assign would have read once)
  Object.defineProperty(api, 'frameNo', { enumerable: true, get: () => frameNo }); // (flight frames drawn: GHUD's held eye)
  return api;
})();
