'use strict';
// 3D part models for the 3D view (three.js): hulls revolved or extruded from the 2D outlines and painted
// with the 2D artwork, dedicated models for aircraft and ground parts, engine plumes and parachute canopies.
// Loaded before three.js (which is lazy-loaded), so nothing here touches THREE until init().

const Parts3D = (() => {
  let THREE = null, aniso = 1, shared = null;
  const models = new Map(), textures = new Map();
  const PX_PER_M = 64;
  const CREASE = 0.45; // radians: sharper turns in a revolved outline get a hard edge
  // Canopy glass gives back more of the sky the flatter it is seen: see-through face on, towards a mirror at the edge (a
  // Fresnel term on its opacity, relative to it, so X-ray's faint glass stays faint). Every glass material shares the
  // one program (spec-graphics §10.2)
  const glassHook = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>',
      'diffuseColor.a = min( 1.0, diffuseColor.a * ( 1.0 + 0.6 * pow( 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) ), 4.0 ) ) );\n#include <opaque_fragment>');
  };
  const glassKey = () => 'obGlass';

  // Material kinds. Every part instance gets its own materials, so heat glow and transparency are per part.
  const KINDS = {
    hull: { map: true, roughness: 0.5, metalness: 0.25 },
    metal: { map: true, roughness: 0.38, metalness: 0.62 },
    gold: { map: true, roughness: 0.3, metalness: 0.8 },
    shield: { map: true, roughness: 0.85, metalness: 0.05 },
    sep: { map: true, roughness: 0.55, metalness: 0.3 },
    vc: { vertexColors: true, roughness: 0.42, metalness: 0.2 },
    vcCamo: { vertexColors: true, roughness: 0.42, metalness: 0.2, camo: true }, // (a wing in camouflage: its colours times the pattern)
    steel: { color: PAL.steel, roughness: 0.4, metalness: 0.7 },
    gunmetal: { color: '#2e3338', roughness: 0.45, metalness: 0.75 },
    mil: { color: '#7d8790', roughness: 0.6, metalness: 0.3 },
    olive: { color: '#5f6b52', roughness: 0.75, metalness: 0.1 },
    missile: { color: '#eef1f4', roughness: 0.42, metalness: 0.15 },
    sand: { color: '#c9c2a6', roughness: 0.6, metalness: 0.1 },
    hazard: { color: PAL.hazard, roughness: 0.5, metalness: 0.1 },
    steelLight: { color: PAL.steelLight, roughness: 0.32, metalness: 0.7 },
    skidTube: { color: PAL.steelLight, roughness: 0.32, metalness: 0.7 }, // (a skid's tube takes paint; struts don't)
    steelDark: { color: PAL.steelDark, roughness: 0.5, metalness: 0.55 },
    ink: { color: PAL.ink, roughness: 0.7, metalness: 0.2 },
    orange: { color: PAL.orange, roughness: 0.45, metalness: 0.1 },
    white: { color: '#eef1f4', roughness: 0.4, metalness: 0.1 },
    helmet: { color: '#eef1f4', roughness: 0.4, metalness: 0.1 }, // pilots stay in white, whatever the paint
    band: { color: '#5f6b52', roughness: 0.75, metalness: 0.1 }, // an attack missile's band
    tyre: { color: '#1b1e22', roughness: 0.92, metalness: 0, env: 0.3 },
    nozzle: { color: '#15181c', roughness: 0.6, metalness: 0.5, double: true },
    intake: { color: '#15181c', roughness: 0.6, metalness: 0.5, double: true },
    dish: { color: PAL.steelLight, roughness: 0.3, metalness: 0.6, double: true },
    glass: { color: '#1d3a5c', roughness: 0.05, metalness: 0.2, opacity: 0.75, env: 1.3 },
    goldglass: { color: '#a5803a', roughness: 0.06, metalness: 0.75, opacity: 0.88, env: 1.2 },
    darkgrey: { color: '#3f464e', roughness: 0.55, metalness: 0.4 },
    cluster: { color: '#8d949c', roughness: 0.55, metalness: 0.3 },
    guided: { color: '#9aa38c', roughness: 0.6, metalness: 0.2 },
    electric: { color: '#3b7dd8', roughness: 0.35, metalness: 0.3 },
    us4frame: { color: '#b9c1c9', roughness: 0.55, metalness: 0.25 }, // canopy bows and splitter plates on the US look-alikes (takes the paint)
    lamp: { basic: '#fff4d6' },
    tail: { basic: '#ff3b2f' },
    skin: { skin: true, roughness: 0.5, metalness: 0.25 }, // a body panel in its paint, camouflage laid on in metres (5th-gen parts)
    store: { color: '#e4e7ea', roughness: 0.42, metalness: 0.15 }, // missiles inside a bay (never painted)
    tile: { color: '#6f6a64', roughness: 0.62, metalness: 0.4 }, // a stealth nozzle's heat tiles
    gearDoor: { color: '#737a82', roughness: 0.6, metalness: 0.25 }, // (gear takes no paint: a grey that suits any fighter)
    // the ground update's: a track's belt (its links' texture, cloned per part to run round), its road wheels (one face
    // texture for them all, cloned per part to turn), armour plate and fittings
    track: { tex: 'belt', roughness: 0.72, metalness: 0.55 },
    rwheel: { tex: 'wheel', roughness: 0.62, metalness: 0.3 },
    plate: { map: true, roughness: 0.78, metalness: 0.14, env: 0.55, own: true }, // armour plate: its 2D art, matt (own: its finish, not the hull's)
    plate2: { map: true, roughness: 0.78, metalness: 0.14, env: 0.55, own: true, double: true }, // (an open-topped one, seen inside too)
    armour: { color: GV_BASE, roughness: 0.78, metalness: 0.14, env: 0.55 }, // fittings in the armour's paint
    // the big update's drones: carbon legs and guards, a status LED, rubber feet, a laser's lens (a dark red mirror)
    carbon: { color: '#2b2f34', roughness: 0.5, metalness: 0.35 },
    vcMetal: { vertexColors: true, roughness: 0.35, metalness: 0.65 }, // (a motor: its bell, ring, shaft and nut in their colours, one mesh)
    led: { basic: '#7dffb0' },
    red: { color: '#c23b2c', roughness: 0.8, metalness: 0.05 },
    lens: { color: '#3a0d14', roughness: 0.06, metalness: 0.55, env: 1.5 },
    // the ships update's: a hull's loft in its colours (paint, boot-top, antifouling, deck), or a camouflage over them; a
    // rudder's antifouling red
    shipHull: { vertexColors: true, roughness: 0.62, metalness: 0.18 },
    shipHullCamo: { vertexColors: true, roughness: 0.62, metalness: 0.18, camo: true },
    antifoul: { color: '#7a2a22', roughness: 0.8, metalness: 0.05 },
    shipGrey: { color: SH_HAZE, roughness: 0.7, metalness: 0.2 }, // [WP5] (masts and struts in haze grey, or their paint)
    ribTube: { color: '#3b4046', roughness: 0.85, metalness: 0.02 }, // [WP5] (a RIB's hypalon tubes)
    // [WP16a] the ships' detailed models (the models' contract): every colour in the vertices (shipVC: the shipHull kind's
    // program), or on a camouflage skin a painted surface's colours times the pattern in metres (shipCamo: shipHullCamo's)
    shipVC: { vertexColors: true, roughness: 0.62, metalness: 0.18 },
    shipCamo: { vertexColors: true, roughness: 0.62, metalness: 0.18, camo: true },
    // the tanks' detailed models (tankmodels.js): a plated part's armour in its bare texture (plates, seams, rivets and
    // grime, no painted fittings: PartPaint.bare), and the fittings built in 3D in their colours (the shipVC and shipCamo
    // programs: only the finish differs, matt, taking the paint's own where it has one)
    plateB: { map: true, bare: true, roughness: 0.78, metalness: 0.14, env: 0.55, own: true },
    plate2B: { map: true, bare: true, roughness: 0.78, metalness: 0.14, env: 0.55, own: true, double: true },
    tankVC: { vertexColors: true, roughness: 0.74, metalness: 0.2, env: 0.6, tank: true },
    tankCamo: { vertexColors: true, roughness: 0.74, metalness: 0.2, env: 0.6, tank: true, camo: true },
  };
  const LATHE = LATHE_SHAPES; // (parts.js: the clash test shapes parts the way these recipes build them)
  const LATHE_KIND = { probe: 'gold', probeL: 'gold', engine: 'metal', spike: 'metal', ion: 'metal', shield: 'shield', sep: 'sep', tcast: 'plate', tring: 'plate', radarset: 'metal' };
  const RECIPE = PART_RECIPE;
  // Paint (SKINS): the solid kinds that are a part's body colour (the textured kinds get the skin painted
  // in); fittings, glass, tyres, nozzles and hazard stripes keep theirs. Wings bake their colours into the
  // geometry, so theirs is made per skin.
  const BODY_KINDS = new Set(['white', 'missile', 'sand', 'mil', 'olive', 'cluster', 'guided', 'darkgrey', 'electric', 'skidTube', 'us4frame', 'armour', 'shipGrey']);
  const SKIN_GEO = new Set(['wing', 'biplane', 'shipHull']); // (a ship's hull: its paint in its vertex colours, by its bands)
  // Models that aren't the same both sides (a tail rotor's stub, a drone's aerial, the bubble's pilot, a
  // prop's twist, a wheel's hub cap): on the left (-z) a single one is the mirror image, so a prop there
  // turns the other way, as in the physics.
  const ZMIRROR = new Set(['tailRotor', 'drone', 'prop', 'wheel', 'gear', 'us5', 'awheel', 'droneMotor']); // (a drone's motors on the left turn the other way, as real ones do)
  const FLAT_DEPTH = PART_FLAT_DEPTH;
  // The flames' place in the transparent pass (makePlume): PLUME_ORDER where the craft shows, after the world's see-through
  // sheets (dimmed as its body is, where a thin murk or a cloud's thin edge veils it); PLUME_HID where a cloud hides it,
  // before the puffs and the murk, which then cover the flame as they cover its body (render3d flameVis says how much of
  // the craft shows, per vessel a frame: VesselMesh.flameOrder)
  const PLUME_ORDER = 4.5, PLUME_HID = 2.9;
  const PLUMES = {
    kero: [[255, 214, 140], [255, 140, 40], [255, 70, 20]],
    solid: [[255, 240, 190], [255, 180, 70], [255, 110, 40]],
    hydro: [[235, 245, 255], [150, 190, 255], [90, 120, 255]],
    nuclear: [[230, 255, 250], [140, 230, 255], [80, 160, 255]],
    ion: [[200, 225, 255], [90, 150, 255], [60, 90, 255]],
    spike: [[255, 220, 150], [255, 150, 60], [255, 90, 30]],
    jet: [[255, 228, 196], [255, 160, 96], [150, 120, 255]],
  };

  // Symmetric airfoil (NACA 4-digit form), half thickness normalised to 1 at its maximum, 30% chord back.
  const foil = (f) => (0.2969 * Math.sqrt(f) - 0.126 * f - 0.3516 * f * f + 0.2843 * f ** 3 - 0.1036 * f ** 4) / 0.1;
  // Section samples [chord fraction from the leading edge, signed thickness]: an airfoil from the trailing
  // edge over the top to the leading edge and back underneath, and a closed ellipse for blades.
  const FOIL = [], ELLIPSE = [];
  for (let i = 12; i >= 0; i--) { const f = (1 - Math.cos((Math.PI * i) / 12)) / 2; FOIL.push([f, foil(f)]); }
  for (let i = 1; i <= 12; i++) { const f = (1 - Math.cos((Math.PI * i) / 12)) / 2; FOIL.push([f, -foil(f)]); }
  for (let k = 0; k < 10; k++) { const a = (k / 10) * TAU; ELLIPSE.push([(1 - Math.cos(a)) / 2, Math.sin(a)]); }

  const noop = () => {};
  const pow2 = (v) => Math.min(512, Math.max(16, 2 ** Math.ceil(Math.log2(Math.max(1, v)))));
  const texSize = (d) => { const k = d.drone ? 8 : 1; return [pow2(d.w * PX_PER_M * k), pow2(d.h * PX_PER_M * k)]; }; // (a drone's parts are small: 8 times the pixels a metre)
  const dummy = (d, flip, skin) => ({ def: d, type: d.type, x: 0, y: 0, flip: !!flip, skin: skin || null, deployed: 0, used: false, firing: 0, temp: AMBIENT_T, spin: 0, deflect: 0 });
  const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
  // A skin by id for this part (null: its own look, also for an id we don't know); its tip stripes as the 2D
  // accent() paints them (kept, hidden in the body colour, or a tone of it).
  const skinFor = (id, d) => { const s = cleanSkin(id, d) || (d.look && hasOwn(SKINS, d.look) ? d.look : null); return s ? SKINS[s] : null; }; // (look: a part that comes in a camouflage of its own)
  const skinTip = (S) => (S.accent === 'keep' ? PAL.orange : S.accent === null ? S.base : S.accent || shade(S.base, skinLum(S.base) < 0.35 ? 0.22 : -0.25));
  const dist = (a, c) => Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
  const rectPoly = (w, h) => [-w / 2, -h / 2, w / 2, -h / 2, w / 2, h / 2, -w / 2, h / 2];
  const v2 = (x, y) => new THREE.Vector2(x, y);

  function need() {
    if (!THREE) THREE = window.THREE || null;
    if (!THREE) throw new Error('Parts3D: three.js is not loaded');
  }

  // ------------------------------------------------------------------ outlines
  const recorder = pathRecorder, outline = partOutline, span = outlineSpan; // (parts.js, where the builder's clash test uses them too)

  // ------------------------------------------------------------------ geometry helpers
  function geo(pos, nor, uv, idx, col) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (nor) g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (col) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    if (!nor) g.computeVertexNormals();
    return g;
  }

  // Surface of revolution about the part's vertical axis. At each height the outline's horizontal extent
  // [l, r] becomes a ring of centre (l + r) / 2 and radius (r - l) / 2, so asymmetric outlines (tail cone)
  // revolve into upswept shapes. Between outline vertices the extent is linear, so rings go at vertex heights.
  // UVs project the 2D drawing from the front: seen head-on, the part shows exactly its 2D artwork.
  function latheGeo(polys, d, o) {
    const w = d.w, h = d.h, seg = o.seg || (w >= 1.5 ? 44 : 32), ys = [];
    let lo = Infinity, hi = -Infinity;
    for (const P of polys) for (let i = 1; i < P.length; i += 2) { ys.push(P[i]); lo = Math.min(lo, P[i]); hi = Math.max(hi, P[i]); }
    if (o.y0 != null) lo = Math.max(lo, o.y0);
    if (o.y1 != null) hi = Math.min(hi, o.y1);
    ys.push(lo, hi);
    ys.sort((a, b) => a - b);
    const H = [];
    for (const y of ys) if (y >= lo && y <= hi && (!H.length || y - H[H.length - 1] > 1e-5)) H.push(y);
    // runs of smoothly connected rings; a new run starts at a crease, a step or after a gap
    const runs = [];
    let run = null;
    for (let i = 0; i + 1 < H.length; i++) {
      const ya = H[i], yb = H[i + 1], e = (yb - ya) * 1e-3, A = span(polys, ya + e), B = span(polys, yb - e);
      if (!A || !B) { run = null; continue; }
      const sl = (B[0] - A[0]) / (yb - ya), sr = (B[1] - A[1]) / (yb - ya), top = run && run[run.length - 1];
      if (top && Math.abs(top.l - A[0]) + Math.abs(top.r - A[1]) < 1e-4 &&
        Math.abs(Math.atan(top.sl) - Math.atan(sl)) < CREASE && Math.abs(Math.atan(top.sr) - Math.atan(sr)) < CREASE) {
        top.sl = (top.sl + sl) / 2; top.sr = (top.sr + sr) / 2;
      } else {
        const joined = !!run;
        run = [{ y: ya, l: A[0], r: A[1], sl, sr }];
        run.joined = joined;
        runs.push(run);
      }
      run.push({ y: yb, l: B[0], r: B[1], sl, sr });
    }
    const pos = [], nor = [], uv = [], idx = [], [tw, th] = texSize(d), iu = (2.5 * w) / tw, iv = (2.5 * h) / th;
    // fy: flat normal (+1/-1, caps and steps); otherwise the normal of the ring surface, which for centre
    // c(y) and radius r(y) is (cos a, -(r' + c' cos a), sin a). The texture is sampled a few texels inside
    // the silhouette, or the 2D outline stroke would be smeared around the sides.
    const ring = (n, fy) => {
      const C = (n.l + n.r) / 2, R = Math.max(0, (n.r - n.l) / 2), dR = (n.sr - n.sl) / 2, dC = (n.sr + n.sl) / 2, s0 = pos.length / 3;
      const Ru = Math.max(0, R - iu), vy = (n.y - (fy || 0) * iv) / h + 0.5;
      for (let k = 0; k < seg; k++) {
        const a = (k / seg) * TAU, co = Math.cos(a), si = Math.sin(a);
        let nx = co, ny = -(dR + dC * co), nz = si;
        if (fy) { nx = 0; ny = fy; nz = 0; }
        const L = Math.hypot(nx, ny, nz) || 1;
        pos.push(C + R * co, n.y, R * si); nor.push(nx / L, ny / L, nz / L); uv.push((C + Ru * co) / w + 0.5, vy);
      }
      return s0;
    };
    // quads between rings a and b; outward for a below b, facing +y for an outer ring a around an inner b
    const strip = (a, b, rev) => {
      for (let k = 0; k < seg; k++) {
        const k1 = (k + 1) % seg;
        if (rev) idx.push(a + k, a + k1, b + k1, a + k, b + k1, b + k);
        else idx.push(a + k, b + k1, a + k1, a + k, b + k, b + k1);
      }
    };
    const cap = (n, fy, hole) => {
      if (hole >= 1 || n.r - n.l < 2e-4) return;
      const o2 = ring(n, fy), C = (n.l + n.r) / 2;
      if (hole > 0) { const R = ((n.r - n.l) / 2) * hole; strip(o2, ring({ y: n.y, l: C - R, r: C + R, sl: 0, sr: 0 }, fy), fy < 0); return; }
      const c0 = pos.length / 3;
      pos.push(C, n.y, 0); nor.push(0, fy, 0); uv.push(C / w + 0.5, (n.y - fy * iv) / h + 0.5);
      for (let k = 0; k < seg; k++) { const k1 = (k + 1) % seg; if (fy > 0) idx.push(o2 + k, c0, o2 + k1); else idx.push(o2 + k, o2 + k1, c0); }
    };
    runs.forEach((R, j) => {
      let prev = -1;
      for (const n of R) { const s = ring(n, 0); if (prev >= 0) strip(prev, s); prev = s; }
      if (R.joined) {
        const below = runs[j - 1][runs[j - 1].length - 1], first = R[0];
        if (Math.abs(below.l - first.l) + Math.abs(below.r - first.r) > 1e-4) { // a step: the wider side shows a flat ring
          const up = below.r - below.l > first.r - first.l, fy = up ? 1 : -1;
          strip(ring(up ? below : first, fy), ring(up ? first : below, fy), !up);
        }
      } else cap(R[0], -1, j === 0 ? o.holeBot || 0 : 0);
      if (!(runs[j + 1] && runs[j + 1].joined)) cap(R[R.length - 1], 1, j === runs.length - 1 ? o.holeTop || 0 : 0);
    });
    return geo(pos, nor, uv, idx);
  }

  // Front projection of the 2D drawing (u from x, v from y). With inset, faces that don't look along z
  // (extrusion walls) sample the paint just inside the outline instead of the outline stroke itself.
  function projUV(g, d, inset) {
    const P = g.attributes.position, N = g.attributes.normal, [tw, th] = texSize(d), uv = new Float32Array(P.count * 2);
    const ku = 1 - 10 / tw, kv = 1 - 10 / th;
    for (let i = 0; i < P.count; i++) {
      const side = inset && Math.abs(N.getZ(i)) < 0.7;
      uv[i * 2] = (P.getX(i) * (side ? ku : 1)) / d.w + 0.5;
      uv[i * 2 + 1] = (P.getY(i) * (side ? kv : 1)) / d.h + 0.5;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return g;
  }

  // Outline extruded along z, centred on z = 0, with a bevel that keeps the footprint.
  function extrudeGeo(polys, depth, bevel) {
    const shapes = [];
    for (const P of polys) {
      const q = [];
      for (let i = 0; i < P.length; i += 2) {
        const n = q.length;
        if (!n || Math.abs(q[n - 2] - P[i]) + Math.abs(q[n - 1] - P[i + 1]) > 1e-6) q.push(P[i], P[i + 1]);
      }
      if (q.length > 4 && Math.abs(q[0] - q[q.length - 2]) + Math.abs(q[1] - q[q.length - 1]) < 1e-6) q.length -= 2;
      if (q.length < 6) continue;
      const s = new THREE.Shape();
      s.moveTo(q[0], q[1]);
      for (let i = 2; i < q.length; i += 2) s.lineTo(q[i], q[i + 1]);
      shapes.push(s);
    }
    const g = new THREE.ExtrudeGeometry(shapes, { depth: Math.max(1e-3, depth - bevel * 2), bevelEnabled: bevel > 0, bevelThickness: bevel,
      bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 1, steps: 1 });
    return g.translate(0, 0, bevel - depth / 2);
  }

  // Merges geometries that share a material into one indexed geometry.
  function merge(gs) {
    if (gs.length === 1) return gs[0];
    let n = 0, m = 0;
    for (const g of gs) { n += g.attributes.position.count; m += g.index ? g.index.count : g.attributes.position.count; }
    const hasCol = gs.some((g) => g.attributes.color);
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), col = hasCol ? new Float32Array(n * 3).fill(1) : null;
    const idx = new (n > 65535 ? Uint32Array : Uint16Array)(m);
    let o = 0, k = 0;
    for (const g of gs) {
      const a = g.attributes, c = a.position.count;
      pos.set(a.position.array, o * 3); nor.set(a.normal.array, o * 3);
      if (a.uv) uv.set(a.uv.array, o * 2);
      if (col && a.color) col.set(a.color.array, o * 3);
      if (g.index) for (let i = 0; i < g.index.count; i++) idx[k++] = g.index.array[i] + o;
      else for (let i = 0; i < c; i++) idx[k++] = o + i;
      o += c;
      g.dispose();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (col) g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    return g;
  }

  // Stretches a +y aligned geometry centred on the origin from a to c.
  function orient(g, a, c) {
    const d = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]).normalize();
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d));
    return g.translate((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2);
  }
  const rod = (a, c, r, seg) => orient(new THREE.CylinderGeometry(r, r, dist(a, c), seg || 10), a, c);
  const beam = (a, c, t) => orient(new THREE.BoxGeometry(t, dist(a, c), t), a, c);
  const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  const cone = (a, n, r0, r1, len) => orient(new THREE.CylinderGeometry(r1, r0, len, 12), a, [a[0] + n[0] * len, a[1] + n[1] * len, a[2] + n[2] * len]);

  // Flat quad on the outline edge (x0, y0)-(x1, y1) of a counter-clockwise outline, across z = ±zh,
  // pushed `off` outwards and shortened by `trim` (fraction) at both ends.
  function quad(x0, y0, x1, y1, zh, off, trim) {
    const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy), nx = dy / L, ny = -dx / L;
    const ax = x0 + dx * trim + nx * off, ay = y0 + dy * trim + ny * off, bx = x1 - dx * trim + nx * off, by = y1 - dy * trim + ny * off;
    return geo([ax, ay, zh, bx, by, zh, bx, by, -zh, ax, ay, -zh], [nx, ny, 0, nx, ny, 0, nx, ny, 0, nx, ny, 0], [0, 0, 1, 0, 1, 1, 0, 1], [0, 2, 1, 0, 3, 2]);
  }

  // Lofts sections through stations { o: leading edge point, A: chord direction, B: thickness direction,
  // c: chord, t: half thickness, col, lead: leading edge colour }, with flat caps at both ends.
  function sweep(st, shape, prof) {
    const S = prof || (shape === 'foil' ? FOIL : ELLIPSE), closed = S === ELLIPSE, M = S.length, pos = [], col = [], idx = [];
    const P = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
    const nrm = (a, b, c) => {
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    };
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    for (const s of st) for (const [f, q, dk] of S) {
      const a = f * s.c, b = q * s.t, c = f < 0.07 && s.lead ? s.lead : s.col, k = (1 - (dk || 0)) * (1 - (s.dk || 0)); // (dk: a panel line's darkening, AFW)
      pos.push(s.o[0] + s.A[0] * a + s.B[0] * b, s.o[1] + s.A[1] * a + s.B[1] * b, s.o[2] + s.A[2] * a + s.B[2] * b);
      col.push(c[0] * k, c[1] * k, c[2] * k);
    }
    for (let j = 0; j + 1 < st.length; j++) for (let i = 0; i < (closed ? M : M - 1); i++) {
      const a = j * M + i, b = j * M + ((i + 1) % M);
      idx.push(a, b, b + M, a, b + M, a + M);
    }
    // samples 3 and 4 lie on the +B side for both section shapes; make that side face +B
    if (dot(nrm(P(3), P(4), P(4 + M)), st[0].B) < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
    for (const [j, k] of [[0, 1], [st.length - 1, st.length - 2]]) {
      const s = st[j], out = [s.o[0] - st[k].o[0], s.o[1] - st[k].o[1], s.o[2] - st[k].o[2]], c0 = pos.length / 3;
      pos.push(s.o[0] + s.A[0] * s.c * 0.4, s.o[1] + s.A[1] * s.c * 0.4, s.o[2] + s.A[2] * s.c * 0.4);
      col.push(s.col[0], s.col[1], s.col[2]);
      for (let i = 0; i < M; i++) { pos.push(pos[(j * M + i) * 3], pos[(j * M + i) * 3 + 1], pos[(j * M + i) * 3 + 2]); col.push(col[(j * M + i) * 3], col[(j * M + i) * 3 + 1], col[(j * M + i) * 3 + 2]); }
      for (let i = 0; i < (closed ? M : M - 1); i++) {
        const a = c0 + 1 + i, b = c0 + 1 + ((i + 1) % M);
        if (dot(nrm(P(c0), P(a), P(b)), out) >= 0) idx.push(c0, a, b); else idx.push(c0, b, a);
      }
    }
    return geo(pos, null, null, idx, col);
  }

  // Wing: the airfoil cross-section extruded over the whole span (z), tapering and sweeping towards the
  // tips, white with a darker leading edge and orange tip bands.
  // o: thick (section thickness, else the part's width), sweep (instead of the wing's), half (+1 or -1: that
  // half only, for a swing wing), skin (painted: its colour, a darker leading edge, its tips). An explicit
  // dihedral tilts the halves up (-x); an elliptical planform curves the chord to the tips; winglets turn
  // up at the tips.
  function wingGeo(d, o = {}) {
    // (camouflage: the colours stay white, a darker leading edge, and the pattern comes from the material's texture, vcCamo)
    const S = o.skin ? SKINS[o.skin] : (d.look && SKINS[d.look]) || null, camo = !!(S && S.camo);
    const white = camo ? [1, 1, 1] : lin(S ? S.base : '#eef1f4'), lead = camo ? [0.62, 0.62, 0.62] : lin(S ? shade(S.base, -0.25) : '#9aa3ad'), tip = camo || d.plainTip ? white : lin(S ? skinTip(S) : PAL.orange); // (plainTip: the real planes' wings, no coloured tips)
    const w = d.w, h = d.h, wd = d.wing || {}, half = (wd.span || 5) / 2;
    const sw = o.sweep != null ? o.sweep : wd.sweep, th = o.thick || w;
    const taper = wd.taper != null ? wd.taper : 0.45, back = sw ? Math.tan(sw) * half : 0.08 * half;
    const dih = wd.dihedral != null && Math.abs(wd.dihedral) > 0.03 ? wd.dihedral : 0, cd = Math.cos(dih), sd = Math.sin(dih);
    if (wd.plan) return camoUV(planGeo(wd.plan, half, th, cd, sd, white, lead, tip, afWing(d)), camo);
    const chord = (s) => wd.planform === 'ellipse' ? h * Math.max(0.2, Math.sqrt(1 - s * s * 0.96)) : h * (1 - taper * s);
    const ck = wd.crank; // a cranked wing: outer panels from span fraction ck.at at their own dihedral, with a dog-tooth (see wingAt)
    const A = [[-1, tip], [-0.86, tip], [-0.86, white], [-0.4, white], [0, white], [0.4, white], [0.86, white], [0.86, tip], [1, tip]];
    if (ck) { // the crank: each side gets the inner panel's last section and the outer panel's first, in the same place
      const i = A.findIndex((q) => q[0] >= -ck.at);
      A.splice(i, 0, [-ck.at, white, 1], [-ck.at, white]);
      const j = A.findIndex((q) => q[0] > ck.at);
      A.splice(j, 0, [ck.at, white], [ck.at, white, 1]);
    }
    // root: a tailplane on booms beside the engines shows only outboard of them, each half its own loft
    const s0 = wd.root ? Math.min(0.8, wd.root / half) : 0, halves = s0 ? [-1, 1] : [o.half || 0];
    const parts = halves.map((hs) => {
      const st = [], put = (a, col, out) => {
        const s = Math.abs(a), c = chord(s), qc = h / 4 - back * s, sg = Math.sign(a);
        if (!ck) { st.push({ o: [-s * half * sd, qc + c / 4, a * half * cd], A: [0, -1, 0], B: [cd, 0, sg * sd], c, t: (th / 2) * (1 - 0.4 * s), col, lead }); return; }
        const P = crankAt(wd, half, s, out || s > ck.at), e = P.ext * c;
        st.push({ o: [P.x, qc + c / 4 + e, sg * P.z], A: [0, -1, 0], B: [Math.cos(P.d), 0, sg * Math.sin(P.d)], c: c + e, t: (th / 2) * (1 - 0.4 * s), col, lead, s });
      };
      if (s0 && hs > 0) put(s0, white); // (the right half starts at its root)
      for (const [a, col, out] of A) {
        if (hs && a * hs < 0) continue;
        if (s0 && Math.abs(a) <= s0) continue;
        put(a, col, out);
      }
      if (s0 && hs < 0) put(-s0, white); // (the left half ends at its root)
      return st;
    });
    // a cranked wing: each panel its own loft with its own ends, so the dog-tooth's step is a flat face
    const runs = ck ? parts.flatMap((st) => st.reduce((R, q, i) => { if (i && q.s === ck.at && st[i - 1].s === ck.at) R.push([]); R[R.length - 1].push(q); return R; }, [[]])) : parts;
    const aw = afWing(d), sw1 = (st) => (aw ? sweep(afRibs(st, aw, half * cd), 'foil', aw.prof) : sweep(st, 'foil')); // [planes] (its panel lines)
    const g = runs.length > 1 ? merge(runs.map(sw1)) : sw1(runs[0]);
    if (!wd.winglets) return camoUV(g, camo);
    const fins = [g];
    for (const a of o.half ? [o.half] : [-1, 1]) { // an upturned fin at each tip, swept back
      const c = chord(1), qc = h / 4 - back, x0 = -half * sd, z = a * half * cd, hw = h * 0.55;
      fins.push(sweep([{ o: [x0, qc + c / 4, z], A: [0, -1, 0], B: [0, 0, 1], c, t: th * 0.15, col: white, lead },
        { o: [x0 - hw, qc + c / 4 - hw * 0.6, z], A: [0, -1, 0], B: [0, 0, 1], c: c * 0.45, t: th * 0.08, col: tip, lead: tip }], 'foil'));
    }
    return camoUV(merge(fins), camo);
  }
  // A plan's leading and trailing edges at s (straight between its stations), and whether s is in its open middle.
  function planAt(P, s) {
    if (s < P[0][0]) return [P[0][1], P[0][2], true];
    for (let i = 1; i < P.length; i++) if (P[i][0] >= s) { const a = P[i - 1], b = P[i], k = (s - a[0]) / (b[0] - a[0] || 1); return [lerp(a[1], b[1], k), lerp(a[2], b[2], k), false]; }
    const e = P[P.length - 1];
    return [e[1], e[2], false];
  }
  // A wing drawn to its planform (def.wing.plan, the Russian look-alike jets): a station at each corner of the plan,
  // tip bands from 86% of the half-span, tip to tip in one piece, or each half on its own when the plan leaves the
  // middle open (tailerons beside the engines).
  function planGeo(P, half, th, cd, sd, white, lead, tip, aw) {
    const ss = [];
    for (const r of P) if (r[0] < 0.86) ss.push([r[0], white]);
    ss.push([0.86, white], [0.86, tip]);
    for (const r of P) if (r[0] > 0.86) ss.push([r[0], tip]);
    const half1 = (sg) => ss.map(([s, col]) => {
      const [le, te] = planAt(P, s);
      return { o: [-s * half * sd, le, sg * s * half * cd], A: [0, -1, 0], B: [cd, 0, sg * sd], c: Math.max(0.02, le - te), t: (th / 2) * (1 - 0.4 * s), col, lead };
    });
    const sw1 = (st) => (aw ? sweep(afRibs(st, aw, half * cd), 'foil', aw.prof) : sweep(st, 'foil')); // [planes] (its panel lines)
    if (P[0][0] > 0.001) return merge([sw1(half1(-1)), sw1(half1(1))]);
    return sw1(half1(-1).reverse().concat(half1(1).slice(1)));
  }
  // [planes] A wing's panel lines (AFW), in its vertex colours: its ribs (stations a little either side of each, the
  // middle one darker: afRibs) and its spars and the hinge line of its flaps and ailerons (samples of the section either
  // side of each, the middle one darker: the profile afProf gives sweep). null: a wing that wears none (old parts).
  function afWing(d) {
    const K = afKind(d), W = K && K.wing;
    if (!W) return null;
    const P = FOIL.slice(0, 13), Q = FOIL.slice(13), cuts = [...W.spars, W.hinge].sort((a, b) => a - b), e = 0.015;
    const side = (S, sg, up) => { // one surface's samples with the lines' put in, in the surface's own order
      const out = S.map((q) => [q[0], q[1]]);
      for (const f of cuts) for (const [ff, dk] of [[f - e, 0], [f, W.la], [f + e, 0]]) {
        const q = [ff, sg * foil(ff), dk];
        const i = out.findIndex((r) => (up ? r[0] < ff : r[0] > ff)); // (the first surface runs from the trailing edge forwards, the second back)
        out.splice(i < 0 ? out.length : i, 0, q);
      }
      return out;
    };
    return { W, prof: [...side(P, 1, true), ...side(Q, -1, false)] };
  }
  function afRibs(st, aw, half) {
    if (!aw || !aw.W.rib || st.length < 2) return st;
    const W = aw.W, R = [], e = 0.04, dk = W.ribLit ? -W.la * 0.5 : W.la, out = [st[0]];
    for (let z = W.rib; z < half - 0.1; z += W.rib) R.push(z, -z);
    const at = (a, b, t, k) => {
      const L = (u, v) => u + (v - u) * t, B = [L(a.B[0], b.B[0]), L(a.B[1], b.B[1]), L(a.B[2], b.B[2])], n = Math.hypot(...B) || 1;
      return Object.assign({}, t < 0.5 ? a : b, { o: [L(a.o[0], b.o[0]), L(a.o[1], b.o[1]), L(a.o[2], b.o[2])], B: B.map((v) => v / n), c: L(a.c, b.c), t: L(a.t, b.t), s: a.s != null && b.s != null ? L(a.s, b.s) : a.s, dk: k });
    };
    for (let i = 1; i < st.length; i++) {
      const a = st[i - 1], b = st[i], za = a.o[2], zb = b.o[2];
      if (Math.abs(zb - za) > 1e-4) {
        const hit = R.filter((r) => (r - za) * (r - zb) < 0 && Math.abs(r - za) > 2 * e && Math.abs(r - zb) > 2 * e).sort((u, v) => (u - v) * Math.sign(zb - za));
        for (const r of hit) for (const [dz, k] of [[-e, 0], [0, dk], [e, 0]]) { const zz = r + dz * Math.sign(zb - za); out.push(at(a, b, (zz - za) / (zb - za), k)); }
      }
      out.push(b);
    }
    return out;
  }
  // A camouflaged wing takes the pattern as seen from above: u and v from where a point is across and along it.
  function camoUV(g, on) {
    if (!on) return g;
    const P = g.attributes.position, uv = new Float32Array(P.count * 2), T = CAMO_M;
    for (let i = 0; i < P.count; i++) { uv[i * 2] = P.getZ(i) / T; uv[i * 2 + 1] = P.getY(i) / T; }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return g;
  }
  // A loft's surface (parts.js ruSample: the Russian look-alike jets): a ring of the section's outline at each
  // station, quads between them and a flat face at each end of a run (so a step shows its ring); with a chine, the
  // upper and lower halves keep their own edge. UVs project the 2D art from the side, a little inside the outline
  // as latheGeo's do.
  function loftGeo(lf, d, withUV) {
    const K = 14, zc = lf.z || 0, [tw] = texSize(d), iu = (2.5 * d.w) / tw, out = [], ang = [];
    if (lf.chine) for (const a0 of [0, Math.PI]) for (let i = 0; i <= K; i++) ang.push(a0 + (i / K) * Math.PI);
    else for (let i = 0; i < 2 * K; i++) ang.push((i / (2 * K)) * TAU);
    const M = ang.length, strips = lf.chine ? [[0, K, false], [K + 1, 2 * K + 1, false]] : [[0, M - 1, true]];
    const uvOf = (s, x) => { const c = (s.top + s.bot) / 2, hh = Math.max(1e-6, (s.bot - s.top) / 2), k = Math.max(0, hh - iu) / hh; return [(c + (x - c) * k) / d.w + 0.5, s.y / d.h + 0.5]; };
    const runs = [];
    let run = [];
    for (const s of lf.st) { if (s.step && run.length) { runs.push(run); run = []; } run.push(s); }
    runs.push(run);
    for (const R of runs) {
      const pos = [], uv = [], idx = [];
      for (const s of R) for (const a of ang) { const [x, z] = ruPt(s, a, zc); pos.push(x, s.y, z); if (withUV) uv.push(...uvOf(s, x)); }
      for (let j = 0; j + 1 < R.length; j++) for (const [a0, a1, wrap] of strips) for (let i = a0; i < (wrap ? a1 + 1 : a1); i++) {
        const i1 = wrap && i === a1 ? a0 : i + 1, A = j * M + i, B = j * M + i1, C = (j + 1) * M + i1, D = (j + 1) * M + i;
        idx.push(A, C, B, A, D, C);
      }
      if (R.length > 1) out.push(geo(pos, null, withUV ? uv : null, idx));
      for (const [s, fy] of [[R[0], -1], [R[R.length - 1], 1]]) { // its flat ends
        if (lf.open || s.hw < 1e-3 || s.bot - s.top < 1e-3) continue;
        const cx = (s.top + s.bot) / 2, cp = [cx, s.y, zc], cn = [0, fy, 0], cu = withUV ? uvOf(s, cx) : [], ci = [];
        for (const a of ang) { const [x, z] = ruPt(s, a, zc); cp.push(x, s.y, z); cn.push(0, fy, 0); if (withUV) cu.push(...uvOf(s, x)); }
        for (let i = 1; i <= M; i++) { const i1 = i === M ? 1 : i + 1; if (fy > 0) ci.push(0, i1, i); else ci.push(0, i, i1); }
        out.push(geo(cp, cn, withUV ? cu : null, ci));
      }
    }
    return out.length > 1 ? merge(out) : out[0];
  }
  // A raked intake's dark mouth: a sheet just outside the hull's top face (or its underside: 'bot') between
  // def.ruIntake's two heights.
  function ruIntake(d, list) {
    const [y0, y1, side] = d.ruIntake, bot = side === 'bot', n = 10, m = 8, pos = [], idx = [];
    for (let i = 0; i <= n; i++) {
      const y = lerp(y0, y1, i / n), s = ruAt(d, y), e = bot ? s.nb : s.nt;
      for (let j = 0; j <= m; j++) {
        const z = ((j / m) * 2 - 1) * s.hw * 0.86, k = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(z) / Math.max(s.hw, 1e-6), e)), 1 / e);
        pos.push(bot ? s.mid + (s.bot - s.mid) * k + 0.02 : s.mid - (s.mid - s.top) * k - 0.02, y - d.h / 2, z);
      }
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i * (m + 1) + j; idx.push(a, a + 1, a + m + 2, a, a + m + 2, a + m + 1); }
    list.push([geo(pos, null, null, idx), 'intake']);
  }
  // The Russian look-alike jets' own fittings, by def.ru: list.push([geometry, material kind]).
  const RU3D = {
    // a nozzle's dark throat inside its exit ring (dy: where the part's tail end is, from the model's origin)
    exit(d, list, dy = 0) {
      const r = d.ruJet.exit, y = -d.h / 2 + dy;
      list.push([new THREE.LatheGeometry([v2(r, y), v2(r * 0.86, y + 0.25), v2(r * 0.5, y + 0.6), v2(0.001, y + 0.72)], 28), 'nozzle']);
    },
    jet(d, flip, list) { if (!d.loft.some((L) => L.vec != null)) RU3D.exit(d, list); },
    nacelle: (d, flip, list) => ruIntake(d, list),
    nose21(d, flip, list) { // the dark intake round the shock cone, and the pitot boom over the lip
      const lip = d.ruLip - d.h / 2, r = ruAt(d, d.ruLip - 0.02), cone = ruAt(d, d.ruLip - 0.05, 1), c = (r.top + r.bot) / 2;
      list.push([new THREE.RingGeometry((cone.bot - cone.top) / 2, (r.bot - r.top) / 2 - 0.01, 32).rotateX(Math.PI / 2).translate(c, lip - 0.06, 0), 'intake'],
        [rod([r.top + 0.12, lip - 0.3, 0], [r.top + 0.12, d.h / 2 + 1.1, 0], 0.025, 8), 'steelDark']);
    },
    irst(d, flip, list) { const B = d.ruBall; list.push([new THREE.SphereGeometry(B[2], 24, 16).translate(B[0], B[1] - d.h / 2, 0), 'goldglass']); },
    // the real planes (the planes update): their fittings, at stations given from the tail's end (plY) and the thrust line (plX)
    mstCowl(d, flip, list) { // six exhaust stubs a side along the cowling, the carburettor's intake under the chin
      const X = (x) => x - d.plX, Y = (y) => y - d.plY, st = [];
      for (let i = 0; i < 6; i++) {
        const y = 7.35 + i * 0.22, s = ruAt(d, y - (d.plY - d.h / 2)), x = s.mid - (s.mid - s.top) * 0.45;
        for (const z of [-1, 1]) st.push(box(0.09, 0.13, 0.16, x, Y(y), z * s.hw * 0.93).rotateZ(0));
      }
      list.push([merge(st), 'nozzle'], [new THREE.CylinderGeometry(0.1, 0.13, 0.9, 16).rotateZ(0).translate(X(0.47), Y(8.55), 0), 'hull'],
        [new THREE.CircleGeometry(0.09, 16).rotateX(-Math.PI / 2).translate(X(0.47), Y(9.0), 0), 'intake']);
    },
    mstPit(d, flip, list) { // the mouth of the radiator scoop, dark inside
      const s = ruAt(d, 5.28 - (d.plY - d.h / 2), 1);
      list.push([new THREE.CircleGeometry(1, 24).scale(1, 1, 1).rotateX(-Math.PI / 2).scale((s.bot - s.top) / 2 * 0.86, 1, s.hw * 0.86).translate((s.top + s.bot) / 2, 5.27 - d.plY, 0), 'intake']);
    },
    jbBody(d, flip, list) { // an airliner cabin's windows, a row each side (a gap where a door is)
      const x0 = -d.plX - 0.5, R = d.depth / 2, z = Math.sqrt(Math.max(0, R * R - 0.25)) + 0.005, w = [], door = d.type === 'jbFwd' ? 1.2 : -2.1;
      for (let y = -d.h / 2 + 0.4; y < d.h / 2 - 0.25; y += 0.52) if (Math.abs(y - door) > 0.6) for (const s of [-1, 1]) w.push(box(0.26, 0.19, 0.02, x0, y, s * z));
      list.push([merge(w), 'ink']);
    },
    bsPit(d, flip, list) { // a bare radial on the nose: its crankcase and a ring of finned cylinders
      const [ya, R, n] = d.radial, y = ya - d.plY, x0 = -d.plX, cyl = [], fin = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
        cyl.push(rod([x0 - 0.18 * s, y, 0.18 * c], [x0 - R * s, y, R * c], 0.085, 10));
        fin.push(rod([x0 - (R - 0.08) * s, y, (R - 0.08) * c], [x0 - (R + 0.02) * s, y, (R + 0.02) * c], 0.11, 10)); // (the head)
      }
      list.push([merge(cyl), 'steelDark'], [merge(fin), 'steel'], [new THREE.CylinderGeometry(0.26, 0.3, 0.42, 20).translate(x0, y, 0), 'steelDark']);
    },
    camCowl(d, flip, list) { // the rotary engine inside: its crankcase and nine cylinders, behind the cowling's open face
      const y = 6.4 - d.plY, cyl = [];
      for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU; cyl.push(rod([0.16 * Math.cos(a), y, 0.16 * Math.sin(a)], [0.42 * Math.cos(a), y, 0.42 * Math.sin(a)], 0.07, 8)); }
      list.push([new THREE.CircleGeometry(0.5, 32).rotateX(-Math.PI / 2).translate(0, y - 0.12, 0), 'intake'], [merge(cyl), 'steelDark'],
        [new THREE.CylinderGeometry(0.17, 0.17, 0.2, 18).translate(0, y, 0), 'steel']);
    },
  };
  // A wing's section za out along the span, as wingGeo builds it, in the wing's unturned frame: leading and
  // trailing edge (y), the chord line's height (x: a dihedral lifts it towards -x), half thickness, and
  // where the tip is (s > 1: past it).
  function wingAt(d, za) {
    const h = d.h, wd = d.wing || {}, half = (wd.span || 5) / 2, back = wd.sweep ? Math.tan(wd.sweep) * half : 0.08 * half;
    const taper = wd.taper != null ? wd.taper : 0.45, dih = wd.dihedral != null && Math.abs(wd.dihedral) > 0.03 ? wd.dihedral : 0, tip = half * Math.cos(dih);
    if (wd.crank) { // a cranked wing: inner panel to span fraction at, outer panel at its own dihedral, its chord reaching further forward
      const ck = wd.crank, d0 = ck.d0 || 0, z0 = ck.at * half * Math.cos(d0), az = Math.abs(za), T = z0 + (1 - ck.at) * half * Math.cos(ck.d1 || 0);
      const s = az <= z0 ? az / (half * Math.cos(d0)) : ck.at + (az - z0) / (half * Math.cos(ck.d1 || 0)), k = Math.min(1, s), P = crankAt(wd, half, k, k > ck.at);
      const c0 = h * (1 - taper * k), c = c0 * (1 + P.ext), le = h / 4 - back * k + c0 / 4 + P.ext * c0;
      return { s, le, te: le - c, c, x: P.x, t: (d.w / 2) * (1 - 0.4 * k), tip: T };
    }
    const s = Math.abs(za) / tip, k = Math.min(1, s);
    if (wd.plan) { const [le, te, open] = planAt(wd.plan, k); return { s: open ? 9 : s, le, te, c: open ? 0 : le - te, x: -k * half * Math.sin(dih), t: (d.w / 2) * (1 - 0.4 * k), tip }; } // (open: no wing there)
    const c = wd.planform === 'ellipse' ? h * Math.max(0.2, Math.sqrt(1 - k * k * 0.96)) : h * (1 - taper * k);
    const le = h / 4 - back * k + c / 4;
    return { s, le, te: le - c, c, x: -k * half * Math.sin(dih), t: (d.w / 2) * (1 - 0.4 * k), tip };
  }
  // A wing's tip on side sg (+1: the +z half, a plane's right wing), in part space: the middle of its tip chord on the chord
  // line, as wingGeo builds it (swept, tapered, cranked, drawn to a plan, its dihedral; a swing wing's half turned back by
  // the part's own sweep about its root; winglets: the winglet's top; a biplane: the top wing's), turned with the part. The
  // flight's wingtip vapour trails come off it (until the owner's report after PR #50 they came off the part's middle
  // along the fuselage, at 97% of the half span: ahead of a swept wing's tip, behind a forward-swept one's). Plain maths,
  // no three.js, so it works before init.
  function wingTip(p, sg) {
    const d = p.def, wd = d.wing || {}, h = d.h, half = (wd.span || 5) / 2;
    const dih = wd.dihedral != null && Math.abs(wd.dihedral) > 0.03 ? wd.dihedral : 0, cd = Math.cos(dih), sd = Math.sin(dih);
    let x, y, z;
    if (wd.swing) { // (built at its first sweep, each half pivoting at (0, h/4) by the sweep it has now: Parts3D's swingP/swingN)
      const s0 = wd.swing[0], c = h * (1 - (wd.taper != null ? wd.taper : 0.45)), y0 = h / 4 - Math.tan(s0) * half + c / 4 - c / 2 - h / 4;
      const a = sg * ((p.sweep != null ? p.sweep : s0) - s0), z0 = sg * half * cd;
      x = -half * sd; y = h / 4 + y0 * Math.cos(a) - z0 * Math.sin(a); z = y0 * Math.sin(a) + z0 * Math.cos(a);
    } else if (wd.winglets && !wd.plan && !wd.crank) { // (the winglet's top, as wingGeo's fins)
      const back = wd.sweep ? Math.tan(wd.sweep) * half : 0.08 * half, c = wd.planform === 'ellipse' ? h * 0.2 : h * (1 - (wd.taper != null ? wd.taper : 0.45)), hw = h * 0.55;
      x = -half * sd - hw; y = h / 4 - back + c / 4 - hw * 0.6 - c * 0.225; z = sg * half * cd;
    } else {
      const W = wingAt(d, sg * 1e6); // (past the tip: its last section)
      x = W.x; y = (W.le + W.te) / 2; z = sg * W.tip;
    }
    if (d.shape === 'biplane' && wd.gap) x -= wd.gap / 2; // (the top wing: up is -x)
    const q = partPt(p, x, y);
    return { x: q.x, y: q.y, z: partZ(p) + z };
  }
  // A cranked wing's chord line at span fraction s (along the panels): its height x (up is -x), how far across z, the
  // panel's dihedral d and how much longer the chord is there (ext, a fraction: the outer panel's dog-tooth).
  function crankAt(wd, half, s, outer) {
    const ck = wd.crank, d0 = ck.d0 || 0, d1 = ck.d1 || 0, s0 = Math.min(s, ck.at), s1 = Math.max(0, s - ck.at);
    return { x: -(s0 * Math.sin(d0) + s1 * Math.sin(d1)) * half, z: (s0 * Math.cos(d0) + s1 * Math.cos(d1)) * half, d: outer ? d1 : d0, ext: outer ? ck.tooth || 0 : 0 };
  }

  // ------------------------------------------------------------------ lofted bodies (the US look-alikes, parts.js us4Rows)
  // A small mesh under construction: add() vertices, tri() triangles turned to face `want`.
  function mesh0() {
    const m = { pos: [], nor: [], uv: [], idx: [] };
    m.add = (P, N, U) => {
      const L = Math.hypot(N[0], N[1], N[2]) || 1;
      m.pos.push(P[0], P[1], P[2]); m.nor.push(N[0] / L, N[1] / L, N[2] / L); m.uv.push(U ? U[0] : 0, U ? U[1] : 0);
      return m.pos.length / 3 - 1;
    };
    m.tri = (a, b, c, want) => {
      const p = m.pos, ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
      const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (nx * nx + ny * ny + nz * nz < 1e-14) return; // (a sliver where a tube comes to a point)
      if (nx * want[0] + ny * want[1] + nz * want[2] < 0) m.idx.push(a, c, b); else m.idx.push(a, b, c);
    };
    m.geo = () => (m.idx.length ? geo(m.pos, m.nor, m.uv, m.idx) : null);
    return m;
  }
  // One tube of a lofted body, copy at z0, into H (its paint) and I (a dark intake mouth). Each section is four arcs (a
  // side, the top, the other side, the bottom), so the sides take the 2D art projected from the side and the top and
  // bottom the paint seen from above (the right half of the texture: paint()); a step between two stretches gets a flat
  // ring, and the ends a cap, an open end or a mouth.
  function loftTube(T, d, z0, H, I) {
    const R = us4Rows(T), n = R.length, yf = R[n - 1].y, w = d.w, h = d.h, D = d.depth || w, K = 8, Q = Math.PI / 4;
    const ARCS = [[-Q, Q, 0], [Q, Math.PI - Q, 1], [Math.PI - Q, Math.PI + Q, 0], [Math.PI + Q, TAU - Q, 1]];
    const raw = (r, a) => { const q = us4Pt(r, a); return [q.x, r.y, z0 + q.z]; };
    const cut = (r, P) => { if (T.rake) P[1] = Math.min(P[1], us4Lip(T, yf, clamp((P[0] - r.xt) / Math.max(1e-6, r.xb - r.xt), 0, 1))); return P; };
    const uvOf = (P, top) => [top ? clamp(0.75 + (0.5 * P[2]) / D, 0.51, 0.99) : clamp(0.25 + (0.5 * P[0]) / w, 0.01, 0.49), clamp(P[1] / h + 0.5, 0.004, 0.996)];
    const sub = (A, B) => [A[0] - B[0], A[1] - B[1], A[2] - B[2]];
    const unit = (v) => { const L = Math.hypot(v[0], v[1], v[2]); return L > 1e-9 ? [v[0] / L, v[1] / L, v[2] / L] : null; };
    const normal = (i, a) => { // across the section, and along the tube within its stretch
      const r = R[i], i0 = i > 0 && R[i - 1].run === r.run ? i - 1 : i, i1 = i < n - 1 && R[i + 1].run === r.run ? i + 1 : i;
      const Ta = sub(raw(r, a + 1e-3), raw(r, a - 1e-3)), Ty = i0 === i1 ? [0, 1, 0] : sub(raw(R[i1], a), raw(R[i0], a));
      let N = unit([Ty[1] * Ta[2] - Ty[2] * Ta[1], Ty[2] * Ta[0] - Ty[0] * Ta[2], Ty[0] * Ta[1] - Ty[1] * Ta[0]]);
      const P = raw(r, a), out = [P[0] - r.xw, 0, P[2] - z0];
      if (!N) N = unit(out) || [0, i === n - 1 ? 1 : -1, 0];
      else if (N[0] * out[0] + N[2] * out[2] < 0) N = [-N[0], -N[1], -N[2]];
      return N;
    };
    const ring = (i) => { const pts = []; for (const [a0, a1] of ARCS) for (let k = 0; k < K; k++) pts.push(cut(R[i], raw(R[i], a0 + ((a1 - a0) * k) / K))); return pts; };
    for (const [a0, a1, top] of ARCS) { // the skin, arc by arc, stretch by stretch
      let prev = null;
      for (let i = 0; i < n; i++) {
        const row = [];
        for (let k = 0; k <= K; k++) { const a = a0 + ((a1 - a0) * k) / K, P = cut(R[i], raw(R[i], a)); row.push([H.add(P, normal(i, a), uvOf(P, top)), normal(i, a)]); }
        if (prev && R[i - 1].run === R[i].run) for (let k = 0; k < K; k++) {
          const want = row[k][1];
          H.tri(prev[k][0], prev[k + 1][0], row[k + 1][0], want); H.tri(prev[k][0], row[k + 1][0], row[k][0], want);
        }
        prev = row;
      }
    }
    const flat = (pts, Nf) => pts.map((P) => H.add(P, Nf, uvOf(P, false)));
    const fan = (pts, Nf, M = H) => { // a flat end: a fan round the section's middle
      const c = [0, 0, 0];
      for (const P of pts) { c[0] += P[0] / pts.length; c[1] += P[1] / pts.length; c[2] += P[2] / pts.length; }
      const ci = M.add(c, Nf, uvOf(c, false)), ix = pts.map((P) => M.add(P, Nf, uvOf(P, false)));
      for (let k = 0; k < ix.length; k++) M.tri(ci, ix[k], ix[(k + 1) % ix.length], Nf);
    };
    for (let i = 0; i + 1 < n; i++) if (R[i].run !== R[i + 1].run) { // a step: the wider stretch shows a flat ring
      const A = ring(i), B = ring(i + 1), big = R[i].xb - R[i].xt + 2 * R[i].hw > R[i + 1].xb - R[i + 1].xt + 2 * R[i + 1].hw, Nf = [0, big ? 1 : -1, 0];
      const a = flat(A, Nf), b = flat(B, Nf);
      for (let k = 0; k < a.length; k++) { const k1 = (k + 1) % a.length; H.tri(a[k], a[k1], b[k1], Nf); H.tri(a[k], b[k1], b[k], Nf); }
    }
    const size = (r) => r.hw > 1e-3 && r.xb - r.xt > 1e-3;
    if ((T.back || 'cap') === 'cap' && size(R[0])) fan(ring(0), [0, -1, 0]);
    const front = T.front || 'cap', F = ring(n - 1);
    if (front !== 'open' && size(R[n - 1])) {
      // the front face's own normal (it leans back when the mouth is raked)
      const up = sub(F[2 * K], F[0]), across = sub(F[K], F[3 * K]), Nf = unit([across[1] * up[2] - across[2] * up[1], across[2] * up[0] - across[0] * up[2], across[0] * up[1] - across[1] * up[0]]) || [0, 1, 0];
      if (Nf[1] < 0) { Nf[0] = -Nf[0]; Nf[1] = -Nf[1]; Nf[2] = -Nf[2]; }
      if (front === 'cap') fan(F, Nf);
      else { // a mouth: a thin lip, then a dark duct going in, closed off out of sight
        let c = [0, 0, 0];
        for (const P of F) { c[0] += P[0] / F.length; c[1] += P[1] / F.length; c[2] += P[2] / F.length; }
        const inn = F.map((P) => [c[0] + (P[0] - c[0]) * 0.86, P[1] - 0.02, c[2] + (P[2] - c[2]) * 0.86]), deep = inn.map((P) => [P[0], P[1] - 1.2, P[2]]);
        const a = flat(F, Nf), b = flat(inn, Nf);
        for (let k = 0; k < a.length; k++) { const k1 = (k + 1) % a.length; H.tri(a[k], a[k1], b[k1], Nf); H.tri(a[k], b[k1], b[k], Nf); }
        const ia = inn.map((P) => I.add(P, [c[0] - P[0], 0, c[2] - P[2]])), ib = deep.map((P) => I.add(P, [c[0] - P[0], 0, c[2] - P[2]]));
        for (let k = 0; k < ia.length; k++) { const k1 = (k + 1) % ia.length, m = [c[0] - inn[k][0], 0, c[2] - inn[k][2]]; I.tri(ia[k], ia[k1], ib[k1], m); I.tri(ia[k], ib[k1], ib[k], m); }
        fan(deep, [0, 1, 0], I);
      }
    }
  }
  // An interpolated section of a tube at y (for canopy bows).
  function tubeRowAt(T, y) {
    const R = us4Rows(T);
    let i = 0;
    while (i < R.length - 2 && R[i + 1].y < y) i++;
    const a = R[i], b = R[i + 1] || a, k = b.y > a.y ? clamp((y - a.y) / (b.y - a.y), 0, 1) : 0, o = { y, run: a.run };
    for (const f of ['xt', 'xw', 'xb', 'hw', 'nt', 'nb']) o[f] = lerp(a[f], b[f], k);
    return o;
  }

  // Propeller or rotor blade along +x from r0 to r1, twisted from pitch p0 to p1, in the rotor plane
  // 'xz' (axis y) or 'xy' (axis z); the outer `band` metres carry the tip colour.
  function bladeGeo(r0, r1, c0, c1, th, p0, p1, plane, col, tip, band) {
    const st = [];
    for (const [r, cc] of [[r0, col], [r1 - band, col], [r1 - band, tip], [r1, tip]]) {
      const k = (r - r0) / (r1 - r0), c = lerp(c0, c1, k), p = lerp(p0, p1, k), co = Math.cos(p), si = Math.sin(p);
      const A = plane === 'xz' ? [0, -si, co] : [0, -co, si], B = plane === 'xz' ? [0, co, si] : [0, si, co];
      st.push({ o: [r, -A[1] * c * 0.3, -A[2] * c * 0.3], A, B, c, t: th * (1 - 0.4 * k), col: cc });
    }
    return sweep(st, 'ellipse');
  }

  function nozzleGeo(r, y, depth) {
    return new THREE.LatheGeometry([[1, 0.002], [0.8, 0.3], [0.52, 0.7], [0.3, 0.95], [0, 1]].map(([a, b]) => v2(r * a, y + depth * b)), 32);
  }

  // Tyre (with staggered tread blocks), rim, spokes and hub cap around the z axis, outer face towards +z.
  function wheelNode(r, W) {
    const key = 'wheel|' + r + '|' + W;
    if (models.has(key)) return models.get(key);
    const prof = [[0.6, -0.5], [0.84, -0.5], [0.95, -0.4], [0.97, -0.26], [0.97, 0.26], [0.95, 0.4], [0.84, 0.5], [0.6, 0.5]];
    const list = [[new THREE.LatheGeometry(prof.map(([a, b]) => v2(r * a, W * b)), 40).rotateX(Math.PI / 2), 'tyre'],
      [new THREE.CylinderGeometry(r * 0.62, r * 0.62, W * 0.84, 28).rotateX(Math.PI / 2), 'steelLight'],
      [new THREE.CylinderGeometry(r * 0.17, r * 0.17, 0.05, 16).rotateX(Math.PI / 2).translate(0, 0, W * 0.42 + 0.02), 'orange']];
    for (let i = 0; i < 18; i++) list.push([box(r * 0.06, r * 0.16, W * 0.56, r * 0.965, 0, (i % 2 ? 0.14 : -0.14) * W).rotateZ((i / 18) * TAU), 'tyre']);
    for (let i = 0; i < 5; i++) list.push([box(r * 0.56, r * 0.1, 0.03, r * 0.3, 0, W * 0.42 + 0.015).rotateZ((i / 5) * TAU), 'steelDark']);
    const n = node(list);
    models.set(key, n);
    return n;
  }
  // One wheel, or a pair at z = ±tr (2D physics has one wheel; the second is cosmetic), spinning about z.
  function wheelPair(x, y, tr, r, W) {
    const wn = wheelNode(r, W);
    return (tr > 0 ? [1, -1] : [1]).map((s) => ({ pos: [x, y, s * tr], pieces: [], subs: [
      { role: 'spin', axis: 'z', pieces: [], subs: [s > 0 ? wn : { rot: [0, Math.PI, 0], pieces: wn.pieces, subs: [] }] }] }));
  }

  // A model node: pieces [geometry, material kind] (merged per kind) and offset or animated sub-nodes.
  // [WP16a] A ship piece carries a third and a fourth element, its class and flags ([geo, kind, cls, flags]: the models'
  // contract, shipNode): then each kind's pieces are merged in class order with their runs. Without them: as ever.
  function node(list, subs, extra) {
    if (list.some((e) => e[2] != null || e[3] != null)) return Object.assign(shipNode(list, { pieces: [], subs: subs || [] }), extra);
    const by = new Map(), n = { pieces: [], subs: subs || [] };
    for (const [g, k] of list) { if (!by.has(k)) by.set(k, []); by.get(k).push(g); }
    for (const [k, gs] of by) n.pieces.push([merge(gs), k]);
    return Object.assign(n, extra);
  }

  // The manned turret: a ring on the mount; turning on it, an armoured collar and a glazed dome (framed) with the
  // gunner inside; out of the dome's front, twin heavy machine guns with cooling jackets, elevating about a trunnion.
  function mannedTurret(d) {
    const w = d.w, h = d.h, xr = w * 0.3, xc = w * 0.086, R = w * 0.47, D = w * 0.53, L = h / 2 - 0.15, guns = []; // (L: the guns' reach from their trunnion)
    for (const z of [-0.2, 0.2]) {
      guns.push([box(0.15, 0.5, 0.13, 0, 0.08, z), 'gunmetal'], [rod([0, 0.3, z], [0, L - 0.03, z], 0.03, 10), 'gunmetal'],
        [rod([0, L * 0.38, z], [0, L * 0.66, z], 0.055, 12), 'steelDark'], [rod([0, L - 0.07, z], [0, L, z], 0.045, 10), 'ink']);
    }
    const frame = [], arc = (f) => { for (let k = 0; k < 10; k++) frame.push([rod(f((k / 10) * Math.PI), f(((k + 1) / 10) * Math.PI), 0.022, 6), 'steelDark']); };
    arc((a) => [xc - D * Math.sin(a), R * Math.cos(a), 0]); arc((a) => [xc - D * Math.sin(a), 0, R * Math.cos(a)]);
    const yaw = node([[new THREE.CylinderGeometry(R, R * 1.03, xr - xc, 32).rotateZ(Math.PI / 2).translate((xr + xc) / 2, 0, 0), 'mil'],
      [new THREE.TorusGeometry(R, 0.03, 8, 48).rotateY(Math.PI / 2).translate(xc, 0, 0), 'steelDark'], ...frame,
      [new THREE.SphereGeometry(1, 32, 16, 0, TAU, 0, Math.PI / 2).rotateZ(Math.PI / 2).scale(D, R, R).translate(xc, 0, 0), 'glass'],
      [new THREE.SphereGeometry(0.14, 16, 12).translate(-0.3, 0.02, 0), 'helmet'], [box(0.36, 0.28, 0.42, -0.02, -0.06, 0), 'ink']],
    [node(guns, null, { role: 'pitch', pos: [-0.04, 0.15, 0] })], { role: 'yaw' });
    // (and a skirt below the ring, into whatever it stands on, so on a round hull its flanks don't stand off the curve)
    return node([[new THREE.CylinderGeometry(R * 1.08, R * 1.1, w / 2 - xr, 32).rotateZ(Math.PI / 2).translate((w / 2 + xr) / 2, 0, 0), 'steelDark'],
      [new THREE.CylinderGeometry(R * 1.04, R * 1.04, 0.2, 32, 1, true).rotateZ(Math.PI / 2).translate(w / 2 + 0.1, 0, 0), 'steelDark']], [yaw]);
  }


  // ------------------------------------------------------------------ the ground update's plated parts
  // A hull, plate turret or box of kit (parts.js gvPlanned): its outline (def.outline, else its box) through its depth,
  // hard-edged and with no bevel, so the model is exactly its hit and clash prism. Each face takes its own view of the
  // part's texture (paint(): the side view top left, the plan top right, the front bottom left, the back bottom right):
  // the sides the side view, faces looking up the plan, forward or back the ends, a belly the grime at the side's foot.
  // An open plate (def.armour.open: an open-topped turret) is left out.
  // o (the big update's kit and bays): { pts, zh, open }, part of it only: a convex outline of its own (part space), half
  // as deep as zh, the edges open; mapped onto the part's views as the whole part is.
  function plated(d, o) {
    const w = d.w, h = d.h, D = d.depth || Math.min(w, 1), zh = (o && o.zh) || D / 2, P = (o && o.pts) || (d.outline || BOX_OUTLINE).map(([fx, fy]) => [fx * w, fy * h]);
    const open = (o && o.open) || (d.armour && d.armour.open) || [], pos = [], nor = [], uv = [], idx = [], e = 0.006;
    const q4 = (u, lo) => lo + 0.5 * clamp(u + 0.5, e, 1 - e); // (a share across a view -> its quarter of the texture)
    const V = {
      side: (x, y) => [q4(x / w, 0), q4(y / h, 0.5)], plan: (x, y, z) => [q4(x / w, 0.5), q4(z / D, 0.5)],
      front: (x, y, z) => [q4(-z / D, 0), q4(y / h, 0)], back: (x, y, z) => [q4(z / D, 0.5), q4(y / h, 0)], belly: (x) => [q4(x / w, 0), q4(-0.5 + 0.02, 0.5)],
    };
    for (const s of [1, -1]) { // the sides (a fan: the outlines are convex)
      const i0 = pos.length / 3;
      for (const [x, y] of P) { pos.push(x, y, s * zh); nor.push(0, 0, s); uv.push(...V.side(x, y)); }
      for (let k = 1; k + 1 < P.length; k++) { if (s > 0) idx.push(i0, i0 + k, i0 + k + 1); else idx.push(i0, i0 + k + 1, i0 + k); }
    }
    for (let k = 0; k < P.length; k++) { // the walls, edge by edge
      if (open.includes(k)) continue;
      const [x0, y0] = P[k], [x1, y1] = P[(k + 1) % P.length], L = Math.hypot(x1 - x0, y1 - y0);
      if (L < 1e-6) continue;
      const nx = (y1 - y0) / L, ny = -(x1 - x0) / L, f = V[ny >= 0.5 ? 'plan' : nx >= 0.3 ? 'front' : nx <= -0.3 ? 'back' : 'belly'], i0 = pos.length / 3;
      for (const [x, y, z] of [[x0, y0, zh], [x1, y1, zh], [x1, y1, -zh], [x0, y0, -zh]]) { pos.push(x, y, z); nor.push(nx, ny, 0); uv.push(...f(x, y, z)); }
      idx.push(i0, i0 + 2, i0 + 1, i0, i0 + 3, i0 + 2);
    }
    return geo(pos, nor, uv, idx);
  }
  // What stands on a turret's roof (parts.js GV_ROOF, as gvRoof draws it): cupolas, hatches, vents, periscopes and sights
  function roofFit(d, list) {
    const F = (GV_ROOF[d.type] || (d.real && d.real.roof));
    if (!F) return;
    const D = d.depth || d.w, t = d.h / 2 + 0.002, out = [];
    for (const [k, fx, fz, s, hg] of F) {
      const x = fx * d.w, z = fz * D;
      if (k === 'cupola') {
        out.push(new THREE.CylinderGeometry(s, s * 1.04, hg * 0.78, 20).translate(x, t + hg * 0.39, z), new THREE.CylinderGeometry(s * 0.86, s * 0.86, hg * 0.22, 20).translate(x, t + hg * 0.89, z));
        for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; out.push(box(0.07, hg * 0.22, 0.05, x + Math.cos(a) * s, t + hg * 0.42, z + Math.sin(a) * s)); } // its vision blocks
      } else if (k === 'hatch') out.push(new THREE.CylinderGeometry(s, s, hg, 18).translate(x, t + hg / 2, z), box(0.08, hg * 0.8, s * 0.5, x - s, t + hg * 0.4, z));
      else if (k === 'vent') out.push(new THREE.SphereGeometry(s, 12, 6, 0, TAU, 0, Math.PI / 2).scale(1, hg / s, 1).translate(x, t, z));
      else out.push(box(s * 2, hg, s * 1.6, x, t + hg / 2, z));
    }
    list.push([merge(out), 'armour']);
  }
  // A hull's exhausts, behind its back plate
  function exhaust(d, list) {
    const D = d.depth || d.w, x = -d.w / 2 - 0.11, y = d.h / 2 - d.h * 0.32, out = [];
    for (const s of [-1, 1]) out.push(new THREE.CylinderGeometry(0.1, 0.1, 0.4, 14).rotateX(Math.PI / 2).translate(x, y, s * D * 0.3), box(0.12, 0.06, 0.06, x + 0.05, y, s * D * 0.3 - 0.12), box(0.12, 0.06, 0.06, x + 0.05, y, s * D * 0.3 + 0.12));
    list.push([merge(out), 'steelDark']);
  }
  // A track's belt and road-wheel faces: one texture per style (the wheels' also per paint), cloned for each part so its
  // own can run round (offset) or turn (rotation); the clones share the picture, so it uploads once (freeRig lets them go).
  const gvTexs = new Map();
  function gvTex(k, d, S) {
    const st = d.style || 'medium', key = k + '|' + st + '|' + (k === 'wheel' && S ? S.name : '');
    let t = gvTexs.get(key);
    if (!t) {
      const cv = document.createElement('canvas'), c = cv.getContext('2d');
      if (k === 'belt') { cv.width = 64; cv.height = 128; drawBeltTex(c, st, 64, 128); }
      else {
        cv.width = cv.height = 128;
        const prev = PartPaint.skin, fl = PartPaint.flat;
        PartPaint.skin = S; PartPaint.flat = true;
        try { c.setTransform(61.44, 0, 0, -61.44, 64, 64); c.fillStyle = '#2b2f34'; c.fillRect(-1.1, -1.1, 2.2, 2.2); gvWheelFace(c, 0, 0, 1, 0, st, 'road'); } finally { PartPaint.skin = prev; PartPaint.flat = fl; }
      }
      t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(8, aniso);
      if (k === 'belt') t.wrapS = THREE.RepeatWrapping; else t.center.set(0.5, 0.5);
      gvTexs.set(key, t);
    }
    return t;
  }

  // ==== ships: models' contract (WP16a) ====
  // The rules every ship part's model keeps and the tools WP16b (hulls), WP16c (superstructure, drive, kit) and WP16d (naval
  // weapons and sensors) build with (docs/ships/WP16.md §3.1a, §5, §6.2, §7, §8's "Interfaces fixed by a1").
  //
  // Pieces. A ship recipe's node entries are [geo, kind, cls, flags]:
  //   kind   'shipVC' (every colour in its vertices: paint, wear, markings; the shipHull kind's program), 'shipCamo' (a
  //          painted surface on a camouflage skin: its vertex colours times the pattern, laid on in metres; shipHullCamo's
  //          program) or 'glass'. SG picks shipVC or shipCamo by itself (paint goes through SC.paint(S)).
  //   cls    'midOnly' (drawn at T2 only, swapped at T1 for its 'near' twin over the very same planes: a hull's plain loft,
  //          the helideck's plain top; it casts the shadow), 'mid' (the main shapes: T2 up, casts), 'near' (details of 0.2 m
  //          and more: T1 up) or 'fine' (rails, rungs, wires: T0). A ship piece given no class is 'mid'.
  //   flags  { tall, noPick }: tall marks a thin rod (Ø ≤ 6 cm, ≤ 6 m long, a head ≤ 0.4 m: whips, staffs, a RIB's arch)
  //          allowed outside its part's box and above the deck: never picked or hit (tall implies noPick), never casting.
  // Camouflage: on a camouflage skin a node's painted surfaces are shipCamo and everything else (fittings in their own
  // colours, a white number or black boot-top cut into a camouflaged hull: camoSplit) shipVC, so a node (a moving one
  // too) draws one mesh per kind it uses: shipVC, plus shipCamo on a camouflage skin, plus glass where it has windows
  // (on navy grey, patrol white or navy dark: shipVC and glass only).
  // node() merges a node's pieces per kind and flags into one indexed geometry whose index runs [midOnly | mid | near |
  // fine]: geo.userData.runs = { midOnly, mid, near, fine, tail: [start, count] in index entries, own: true }. tail: a hull
  // near loft's label-region triangles (a piece marks them with geo.userData.tail, the index entries at the end of its
  // index), gathered at the end of the near run so a drawRange can stop before them; a kind whose near run has a tail gets
  // its fine pieces in a geometry of their own, so every tier is a single range. model() gives every other piece of a ship
  // part runs too (all of it mid, own: false), so every ship mesh has them.
  //
  // Drawing. A ship mesh draws userData.range ([mid | near | fine]: the hangar's; WP16a's tiers change it in flight) and
  // its shadow pass userData.shRange ([midOnly | mid]), put on its (shared, cached) geometry just before each draw
  // (onBeforeRender, onBeforeShadow: render3d's city stand-ins' pattern) and back to the whole after it, so a raycast sees
  // every triangle; only a mesh with own runs has these hooks. A mesh with no midOnly or mid run, or a tall one, never
  // casts (instance, fade). X-ray draws [mid] only and hides glass and tall pieces (shipXray). A node hidden only for its
  // tier carries userData.tierHidden, which the bake ignores (it walks the rigs whatever the tier), and the bake takes a
  // ship mesh's [mid | near | fine], never a midOnly twin under its near one.
  //
  // Rules (test/ship-models.test.js checks them on every part whose row in its package's caps block isn't marked old):
  // every piece classed and of an allowed kind; every midOnly with a near twin over the same planes; nothing proud or
  // recessed by less than 3 cm; fine rods ≥ 4 cm across (stanchions 6 cm); no two triangles of one drawn set coplanar and
  // overlapping; cut-in strips of strong contrast (ΔL* > 15) ≥ 0.8 m wide in mid, ≥ 0.3 m in near, weak ones ≥ 0.3 m,
  // seams as tone steps; only tall rods outside the box; a building's roof at its box top and each side and top face
  // ≥ 85 % covered by mid surface within 0.5 m (coverage), recesses ≤ 2.4 m; deterministic (no Math.random); no
  // DoubleSide, flatShading, alphaTest, InstancedMesh, texture or custom shader; every recipe gated on d.ship.
  //
  // Context. model(d, flip, skin, ctx) caches a ship part's model per its paint (when its colours are in its vertices:
  // modelSteps) and per the context fields its style lists in CTX_USE, and calls its recipe as BUILD[r](d, false, skin,
  // ctx), ctx holding only those fields (frozen; {} when it lists none; a part drawn on its own gets the context of a ship
  // of that one part; the builder's ghost the context it will have where it is being dropped). A recipe may be a
  // generator that yields between steps (Slicing, by modelSteps).
  // A package adds its rows in its own region: Object.assign(CTX_USE, { <type | style | shape>: [fields] or (d) => fields })
  // (looked up by the part's type, then its style, then its shape), fields from stealth, aegis, nb, bay, egg (never no or
  // name: text is drawn by per-vessel label patches). VesselMesh works out every ship part's context once (parts.js
  // shipCtxKeep, shipCtxOf: a table per ship, its fields worked out when first asked for) and keeps it per part object, so
  // a split's halves build nothing new and keep her number; World's 2D reads the same tables.
  //
  // Far. far(d, skin, ctx): a part's T3 silhouette (shipVC, no model built): FAR's row for it (by type, style, shape: a
  // package's, (d, S, ctx) => a BufferGeometry, { top: { h, rgb } } or null for nothing seen far) else the box in the
  // skin's paint, its top band h deep in rgb when the row gives one.
  //
  // Dressing. shipDress(vm, parts) (WP16b's region) and superDress(vm, parts) (WP16c's) are called by VesselMesh whenever
  // its layout signature changes (as pylons() is), the old dressing dropped first; they hang pieces on a rig with
  // dressRig(vm, rig, pieces), in the vessel group's frame; vm.ctxOf(p) gives a part's context (stealth, nb ...). Either
  // may be a generator that yields between steps (Slicing: vm.dressSteps).
  //
  // Slicing (WP16 §6.2, §6.5: at most 3 ms of JS a frame in flight): a recipe or a dressing hook that takes more than a
  // millisecond or so is written as a generator function that yields between steps (cutColourSteps is one: yield* it);
  // model()/the hangar run them to the end, a2's jobs one step at a time while jobLate() allows. See isSteps/drain below.
  const SHIP_CLS = ['midOnly', 'mid', 'near', 'fine'];
  const SHIP_KINDS = new Set(['shipVC', 'shipCamo', 'glass']); // (what a ship piece may be made of: the test checks)
  const CTX_USE = {};
  const CTX_FIELDS = { stealth: (v) => !!v, aegis: (v) => !!v, nb: (v) => (Number.isFinite(v) ? v & 15 : 0), bay: (v) => (v ? 1 : 0), egg: (v) => (v ? 1 : 0) };
  const CTX_NONE = Object.freeze({});
  const DRESS = { calls: 0, test: null }; // (how often VesselMesh has called the dressing hooks, and a hook of the tests' own: for the tests)
  // (tests and the ship-model pictures only: fields laid over every ship part's context, null in play)
  const CTX_FORCE = { on: null };
  const ALONE = new Map();
  const lookUp = (T, d) => (hasOwn(T, d.type) ? T[d.type] : d.style && hasOwn(T, d.style) ? T[d.style] : hasOwn(T, d.shape) ? T[d.shape] : null);
  // the context fields a ship part's model depends on (sorted; null: none)
  function ctxUse(d) {
    if (!d || !d.ship) return null;
    const u = lookUp(CTX_USE, d), f = typeof u === 'function' ? u(d) : u;
    if (!Array.isArray(f)) return null;
    const out = [...new Set(f.filter((k) => hasOwn(CTX_FIELDS, k)))].sort();
    return out.length ? out : null;
  }
  // a part on its own: the context of a ship of that one part, at the origin (the tray, a ghost, a lone buildPart)
  function ctxAlone(d) {
    let c = ALONE.get(d);
    if (!c) { const q = { def: d, type: d.type, x: 0, y: 0, z: 0, rot: 0, flip: false }, V = shipCtx([q]); c = Object.freeze({ ...V, ...shipPartCtx(q, [q], V) }); ALONE.set(d, c); }
    return c;
  }
  // the fields a model uses, cleaned (ctx: the part's context, or its context alone), and the key they make
  function ctxPick(d, ctx) {
    const F = ctxUse(d);
    if (!F) return { ctx: CTX_NONE, key: '' };
    const c = CTX_FORCE.on ? { ...(ctx || ctxAlone(d)), ...CTX_FORCE.on } : ctx || ctxAlone(d), o = {}, key = [];
    for (const k of F) { const v = CTX_FIELDS[k](c[k]); o[k] = v; key.push(k + '=' + +v); }
    return { ctx: Object.freeze(o), key: key.join(',') };
  }
  // a ship part's paint for its model: its skin, else the look it comes in (null: its own colours)
  const shipSkin = (skin, d) => cleanSkin(skin, d) || (d.look && hasOwn(SKINS, d.look) ? d.look : null);
  // Slicing. A recipe (BUILD[r]) and a dressing hook (shipDress, superDress) may be generator functions (function*) that
  // yield between steps of their work (a row of a loft, a batch of a cut: at least every ~0.5 ms of work; cutColourSteps
  // and modelSteps are such steps, taken with yield*), returning what they would have returned. Whoever runs one decides
  // whether to go on: model(), the hangar and a1's VesselMesh.dress run them to the end (drain); WP16a's a2 runs them as
  // background jobs in flight (modelSteps, vm.dressSteps), checking jobLate() between steps, so a build never holds a frame
  // past its slice. A plain function is a single step.
  const isSteps = (x) => !!x && typeof x.next === 'function' && typeof x[Symbol.iterator] === 'function';
  function drain(x) { if (!isSteps(x)) return x; let r; do r = x.next(); while (!r.done); return r.value; }
  // A ship part's model as steps (see Slicing): its recipe run as BUILD[r](d, false, skin, ctx), its runs given, cached.
  // Cached per type and the context its CTX_USE row keys, and per paint when its paint is in its geometry (a recipe of the
  // contract's kinds, shipVC or shipCamo, or a SKIN_GEO one: a hull's loft); one built otherwise (today's other ship parts,
  // painted by their materials) serves every paint, as before the contract.
  function* modelSteps(d, skin, ctx) {
    const r = recipe(d), s = shipSkin(skin, d), C = ctxPick(d, ctx), k0 = d.type + (C.key ? '|c:' + C.key : ''), key = k0 + (s ? '|s:' + s : '');
    let m = models.get(k0);
    if (m && PAINT_FREE.has(m)) return m;
    m = models.get(key);
    if (m) return m;
    m = BUILD[r](d, false, s, C.ctx);
    if (isSteps(m)) m = yield* m;
    m.anim = m.anim || {};
    shipRuns(m);
    if (!SKIN_GEO.has(r) && !paintIn(m)) { PAINT_FREE.add(m); models.set(k0, m); } else models.set(key, m);
    return m;
  }
  // a ship part's model at once (modelSteps run to the end): what model() and the hangar use
  function shipModel(d, skin, ctx) { return drain(modelSteps(d, skin, ctx)); }
  const PAINT_FREE = new WeakSet(); // (the ship models that serve every paint)
  // whether a model holds paint in its vertices: a piece of the contract's shipVC or shipCamo kind anywhere in it
  function paintIn(n) { return n.pieces.some((pc) => pc[1] === 'shipVC' || pc[1] === 'shipCamo') || n.subs.some(paintIn); }
  // every piece of a ship model gets its runs: one built before the contract (no class) is all mid (own: false, in index
  // entries, or in vertices where it has no index: none is added, so its memory and its draw are as before)
  function defaultRuns(g) {
    const n = g.index ? g.index.count : g.attributes.position.count;
    g.userData.runs = { midOnly: [0, 0], mid: [0, n], near: [n, 0], fine: [n, 0], tail: [n, 0], own: false };
  }
  function shipRuns(n) {
    for (const pc of n.pieces) if (!pc[0].userData.runs) defaultRuns(pc[0]);
    for (const s of n.subs) shipRuns(s);
  }
  // runs R's classes a..b as one range [start, count] (they lie in that order); noTail: b's near run without its tail
  function runSpan(R, a, b, noTail) {
    const s = R[a][0], e = noTail && b === 'near' ? R.tail[0] : R[b][0] + R[b][1];
    return [s, Math.max(0, e - s)];
  }
  // node()'s ship branch: per kind and flags, the pieces' triangles in class order (mergeRuns)
  function shipNode(list, n) {
    const by = new Map();
    for (const e of list) {
      const g = e[0], k = e[1], c = e[2] || 'mid', f = e[3] || null;
      if (!SHIP_CLS.includes(c)) throw new Error(`Parts3D: a ship piece's class must be one of ${SHIP_CLS.join(', ')} (got ${c})`);
      const fl = f && f.tall ? { tall: true, noPick: true } : f && f.noPick ? { noPick: true } : null, fk = k + (fl ? (fl.tall ? '|tall' : '|noPick') : '');
      if (!by.has(fk)) by.set(fk, { k, fl, E: [] });
      by.get(fk).E.push({ g, cls: c });
    }
    for (const { k, fl, E } of by.values()) {
      const fine = E.filter((e) => e.cls === 'fine');
      if (fine.length && E.some((e) => e.cls === 'near' && e.g.userData.tail > 0)) { n.pieces.push([mergeRuns(E.filter((e) => e.cls !== 'fine')), k, fl]); n.pieces.push([mergeRuns(fine), k, fl]); }
      else n.pieces.push([mergeRuns(E), k, fl]);
    }
    return n;
  }
  // pieces [{ g, cls }] of one kind into one indexed geometry, the triangles in class order, a near piece's tail (its last
  // g.userData.tail index entries) moved to the end of the near run; the pieces are disposed (as merge's are)
  function mergeRuns(E) {
    let nv = 0, ni = 0;
    for (const e of E) { if (!e.g.attributes.normal) e.g.computeVertexNormals(); nv += e.g.attributes.position.count; ni += e.g.index ? e.g.index.count : e.g.attributes.position.count; }
    const hasCol = E.some((e) => e.g.attributes.color), pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), col = hasCol ? new Float32Array(nv * 3).fill(1) : null;
    const idx = new (nv > 65535 ? Uint32Array : Uint16Array)(ni), base = [];
    let o = 0;
    for (const e of E) {
      const a = e.g.attributes;
      pos.set(a.position.array, o * 3); nor.set(a.normal.array, o * 3);
      if (a.uv) uv.set(a.uv.array, o * 2);
      if (col && a.color) col.set(a.color.array, o * 3);
      base.push(o);
      o += a.position.count;
    }
    let k = 0;
    const put = (e, i, from, to) => { const I = e.g.index, b = base[i]; for (let j = from; j < to; j++) idx[k++] = (I ? I.array[j] : j) + b; };
    const cnt = (e) => (e.g.index ? e.g.index.count : e.g.attributes.position.count), tailOf = (e) => (e.cls === 'near' ? Math.min(cnt(e), Math.max(0, (e.g.userData.tail | 0) - ((e.g.userData.tail | 0) % 3))) : 0);
    const runs = { own: true };
    let t0 = 0;
    for (const c of SHIP_CLS) {
      const s0 = k;
      E.forEach((e, i) => { if (e.cls === c) put(e, i, 0, cnt(e) - tailOf(e)); });
      t0 = k;
      if (c === 'near') E.forEach((e, i) => { if (e.cls === c) put(e, i, cnt(e) - tailOf(e), cnt(e)); });
      runs[c] = [s0, k - s0];
      if (c === 'near') runs.tail = [t0, k - t0];
    }
    for (const e of E) e.g.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (col) g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.userData.runs = runs;
    return g;
  }
  // a ship mesh's ranges and flags (instance, dressRig); its draws' ranges set on its geometry just around each draw
  function shipMesh(mesh, R, fl) {
    const U = mesh.userData;
    U.runs = R; U.range = runSpan(R, 'mid', 'fine'); U.shRange = runSpan(R, 'midOnly', 'mid');
    if (fl && (fl.tall || fl.noPick)) { U.noPick = true; mesh.raycast = noop; }
    if (fl && fl.tall) U.tall = true;
    if (!shipCasts(mesh)) mesh.castShadow = false;
    if (R.own) { mesh.onBeforeRender = rangeOn; mesh.onAfterRender = rangeOff; mesh.onBeforeShadow = shadowOn; mesh.onAfterShadow = rangeOff; }
  }
  // whether a mesh may cast (any non-ship mesh may: fade's rule as ever)
  function shipCasts(mesh) { const U = mesh.userData; return !U.runs || (U.shRange[1] > 0 && !U.tall); }
  function rangeOn() { const R = this.userData.range, D = this.geometry.drawRange; D.start = R[0]; D.count = R[1]; }
  function shadowOn() { const R = this.userData.shRange, D = this.geometry.drawRange; D.start = R[0]; D.count = R[1]; }
  function rangeOff() { const D = this.geometry.drawRange; D.start = 0; D.count = Infinity; }
  // X-ray on a ship part (xrayRig): its classed meshes draw their mid run only, its glass and tall rods go
  function shipXray(rig, on) {
    for (const L of [rig.meshes, rig.dressMeshes]) if (L) for (const mesh of L) {
      const U = mesh.userData, R = U.runs;
      if (!R || !R.own) continue;
      U.range = on ? runSpan(R, 'mid', 'mid') : runSpan(R, 'mid', 'fine');
      if (U.tall || (mesh.material && mesh.material.userData.glass)) mesh.visible = !on;
    }
  }

  // ---- colours (§3.4), linear rgb from sRGB as three's Color has them. A colour made from SC.paint(S) stays paint
  // (SC.k, SC.mix, SC.foot and wear keep the mark): on a camouflage skin SG puts it in shipCamo, where it multiplies the
  // pattern. The paint of a part with no skin and no look of its own is haze grey (as a hull's loft and shipGrey are).
  const s2l = (c) => (c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4));
  const hexLin = (hex) => { const n = Math.floor(parseInt(String(hex).slice(1), 16)); return [s2l(((n >> 16) & 255) / 255), s2l(((n >> 8) & 255) / 255), s2l((n & 255) / 255)]; };
  const paintTag = (c, from) => { if (from && from.paint) c.paint = true; return c; };
  const SC = {
    WEAR: 0.5, // (the one wear factor: rust and soot at full strength × it)
    lin: hexLin,
    paint: (S) => paintTag(S && S.camo ? [1, 1, 1] : hexLin(S ? S.base : SH_HAZE), { paint: true }),
    k: (c, f) => paintTag([c[0] * f, c[1] * f, c[2] * f], c), // (a tone of it)
    mix: (a, b, t) => paintTag([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], a),
    foot: (c, up) => SC.k(c, 1 - 0.06 * clamp(1 - up / 0.4, 0, 1)), // (a wall's foot 6 % darker, fading out over 0.4 m: up, the height above it)
    haze: hexLin(SH_HAZE), deck: hexLin(SH_DECK).map((c) => c * 0.8), boot: hexLin(SH_BOOT), red: hexLin(SH_RED),
    winBack: hexLin('#1c2529'), steelDark: hexLin(PAL.steelDark), rubber: hexLin('#26282b'), white: hexLin('#e6e8e6'), orange: hexLin('#d8642a'),
    yellow: hexLin('#d9b82c'), navRed: hexLin('#c0302a'), navGreen: hexLin('#2f9b4a'), lamp: hexLin('#f3efe0'), bronze: hexLin('#b08d57'),
    rust: hexLin('#7b4a2e'), soot: hexLin('#2b2b2d'), salt: hexLin('#c9cdcf'), numWhite: hexLin('#f0ecee'), numShadow: hexLin('#1e1e20'),
    lowVis: hexLin('#3a3f44'), enamel: hexLin('#c4c8c2'),
  };
  SC.nonSkid = SC.deck.map((c) => c * 0.86); SC.waterway = SC.deck.map((c) => c * 1.08);
  // a hash of a point to the centimetre, in [0, 1): deterministic variety (no Math.random anywhere in a model)
  function hash3(x, y, z) {
    let h = Math.imul(Math.round(x * 100) | 0, 73856093) ^ Math.imul(Math.round(y * 100) | 0, 19349663) ^ Math.imul(Math.round(z * 100) | 0, 83492791);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  // a plate's own tone (touched-up paint): rgb within ±3 % (× k), by a hash of the point given (pass the plate's middle, so
  // every piece of one plate takes the same tone); keeps the paint mark
  function wear(rgb, x, y, z, k = 1) { return SC.k(rgb, 1 + 0.03 * k * (2 * hash3(x, y, z) - 1)); }

  // ---- SG(S): an indexed, vertex-coloured geometry builder for ship pieces (S: the part's SKINS entry, or null).
  // Colours: linear rgb arrays (SC), or a function (x, y, z, nx, ny, nz) => rgb of a vertex's place and normal in part
  // space (gradients: a wall's foot, soot up a funnel). Paint (SC.paint(S) and what is made from it) on a camouflage skin
  // goes to a shipCamo geometry, everything else to shipVC (a triangle goes where its first vertex does).
  // Frame: local (u, v, w) -> O + u U + v V + w W (orthonormal, right-handed): frame(O, U, V, W); place(O, yaw) for a deck
  // fitting (x along its yaw about +y, y up); wall(O, n) for a wall fitting (x along the wall, y up, z out along its outward
  // horizontal normal n); frame() back to part space. Each primitive is a region of its own (its vertices are shared only
  // inside it: a smooth surface shares, a faceted one doesn't):
  //   box(x0, x1, y0, y1, z0, z1, rgb, skip)  axis-aligned in the frame; skip: the faces left out, e.g. '-y+z'
  //   prism(pts, y0, y1, rgb, o)    a convex outline [[x, z], ...] from y0 up to y1: flat walls, caps (o.caps [bottom, top])
  //   slab(pts, z0, z1, rgb, o)     a convex outline [[x, y], ...] (a side view) from z0 to z1: flat walls (o.open: edges
  //                                 left out, edge k from point k to k+1), its sides (o.sides [back, front])
  //   cyl(a, c, r0, r1, rgb, o)     a frustum from point a (radius r0) to c (r1): o.seg (8), o.smooth (seg >= 8), o.caps
  //                                 [at a, at c] (both), o.phase (radians: where the first edge is)
  //   rod(a, c, r, rgb, seg)        one radius, capped, seg (6) sides (faceted below 8)
  //   lathe(prof, rgb, o)           a profile [[r, y], ...] (upwards) turned about the frame's y axis: o.seg (16), o.crease
  //                                 (0.6 rad: a sharper turn is a hard edge), o.caps (an end with r > 0 closed: default)
  //   quad(a, b, c, d, rgb), tri(a, b, c, rgb)   flat, counter-clockwise seen from the front
  //   add(geo, rgb)                 a three BufferGeometry in the frame (its own colours when rgb is null and it has them)
  // Low level: region() starts one; v(p, n, rgb) adds a vertex (local) and returns its index; t(a, b, c) a triangle of the
  // current region's vertices as wound.
  // Out: pieces(cls, flags, kind) -> [[geo, 'shipVC' | 'shipCamo', cls, flags], ...] (empty ones left out; kind: every
  // triangle in one geometry of that kind, glass for instance), and the builder emptied, so one SG makes a part's pieces
  // class by class; take() -> { vc, camo } (BufferGeometry or null; camo's userData.camo is true) and emptied; tris() the
  // triangles so far. A geometry has position, normal, color (linear), uv (metres / CAMO_M along the face's main axis: the
  // camouflage's) and an index. A piece to be cut (cutColour) is taken first, cut, then classed: camoSplit(cut, S, cls).
  function SG(S) {
    const camo = !!(S && S.camo);
    let P, N, C, Tg, I, r0, F = null;
    const reset = () => { P = []; N = []; C = []; Tg = []; I = []; r0 = 0; };
    reset();
    const g = {};
    const xp = (p) => (F ? [F[0] + p[0] * F[3] + p[1] * F[6] + p[2] * F[9], F[1] + p[0] * F[4] + p[1] * F[7] + p[2] * F[10], F[2] + p[0] * F[5] + p[1] * F[8] + p[2] * F[11]] : [p[0], p[1], p[2]]);
    const xn = (n) => (F ? [n[0] * F[3] + n[1] * F[6] + n[2] * F[9], n[0] * F[4] + n[1] * F[7] + n[2] * F[10], n[0] * F[5] + n[1] * F[8] + n[2] * F[11]] : [n[0], n[1], n[2]]);
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const unit = (a) => { const L = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / L, a[1] / L, a[2] / L]; };
    g.frame = (O, U, V, W) => { F = O ? [O[0], O[1], O[2], U[0], U[1], U[2], V[0], V[1], V[2], W[0], W[1], W[2]] : null; return g; };
    g.place = (O, yaw = 0) => { const c = Math.cos(yaw), s = Math.sin(yaw); return g.frame(O, [c, 0, -s], [0, 1, 0], [s, 0, c]); };
    g.wall = (O, n) => { const w = unit([n[0], 0, n[2]]); return g.frame(O, [w[2], 0, -w[0]], [0, 1, 0], w); };
    g.region = () => { r0 = P.length / 3; return g; };
    g.v = (p, n, rgb) => g.v3(p[0], p[1], p[2], n[0], n[1], n[2], rgb);
    g.v3 = (px, py, pz, n0, n1, n2, rgb) => { // ([WP16 final] xp, xn and unit worked inline, the same sums in the same order: no arrays made a vertex)
      let qx, qy, qz, nx, ny, nz;
      if (F) {
        qx = F[0] + px * F[3] + py * F[6] + pz * F[9]; qy = F[1] + px * F[4] + py * F[7] + pz * F[10]; qz = F[2] + px * F[5] + py * F[8] + pz * F[11];
        nx = n0 * F[3] + n1 * F[6] + n2 * F[9]; ny = n0 * F[4] + n1 * F[7] + n2 * F[10]; nz = n0 * F[5] + n1 * F[8] + n2 * F[11];
      } else { qx = px; qy = py; qz = pz; nx = n0; ny = n1; nz = n2; }
      const L = Math.hypot(nx, ny, nz) || 1, mx = nx / L, my = ny / L, mz = nz / L, c = typeof rgb === 'function' ? rgb(qx, qy, qz, mx, my, mz) : rgb || SC.white;
      P.push(qx, qy, qz); N.push(mx, my, mz); C.push(c[0], c[1], c[2]); Tg.push(camo && c.paint ? 1 : 0);
      return P.length / 3 - 1;
    };
    g.t = (a, b, c) => {
      if (a < r0 || b < r0 || c < r0) throw new Error('SG: a triangle reaches into an earlier region');
      I.push(a, b, c);
      return g;
    };
    // a triangle turned to face `want` (a direction in the frame)
    const tw = (a, b, c, want) => { // ([WP16 final] sub, cross and xn inline: the same sums, no arrays)
      const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2], ux = P[b * 3] - ax, uy = P[b * 3 + 1] - ay, uz = P[b * 3 + 2] - az, vx = P[c * 3] - ax, vy = P[c * 3 + 1] - ay, vz = P[c * 3 + 2] - az;
      const n0 = uy * vz - uz * vy, n1 = uz * vx - ux * vz, n2 = ux * vy - uy * vx;
      if (n0 * n0 + n1 * n1 + n2 * n2 < 1e-18) return;
      let w0 = want[0], w1 = want[1], w2 = want[2];
      if (F) { w0 = want[0] * F[3] + want[1] * F[6] + want[2] * F[9]; w1 = want[0] * F[4] + want[1] * F[7] + want[2] * F[10]; w2 = want[0] * F[5] + want[1] * F[8] + want[2] * F[11]; }
      if (n0 * w0 + n1 * w1 + n2 * w2 < 0) I.push(a, c, b); else I.push(a, b, c);
    };
    // a flat convex polygon (local points) facing n
    const flat = (pts, n, rgb) => {
      g.region();
      const ix = pts.map((p) => g.v(p, n, rgb));
      for (let k = 1; k + 1 < ix.length; k++) tw(ix[0], ix[k], ix[k + 1], n);
    };
    g.tri = (a, b, c, rgb) => { flat([a, b, c], cross(sub(b, a), sub(c, a)), rgb); return g; };
    g.quad = (a, b, c, d, rgb) => { flat([a, b, c, d], cross(sub(b, a), sub(d, a)), rgb); return g; };
    g.tw = (a, b, c, want) => { if (a < r0 || b < r0 || c < r0) throw new Error('SG: a triangle reaches into an earlier region'); tw(a, b, c, want); return g; };
    g.box = (x0, x1, y0, y1, z0, z1, rgb, skip = '') => {
      if (x0 > x1) [x0, x1] = [x1, x0];
      if (y0 > y1) [y0, y1] = [y1, y0];
      if (z0 > z1) [z0, z1] = [z1, z0];
      if (!skip.includes('+x')) flat([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], [1, 0, 0], rgb);
      if (!skip.includes('-x')) flat([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], rgb);
      if (!skip.includes('+y')) flat([[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]], [0, 1, 0], rgb);
      if (!skip.includes('-y')) flat([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], rgb);
      if (!skip.includes('+z')) flat([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], rgb);
      if (!skip.includes('-z')) flat([[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]], [0, 0, -1], rgb);
      return g;
    };
    // an outline's walls between two levels along an axis, each facing out from the outline's middle
    const walls = (pts, at, a0, a1, rgb, open) => {
      const m = pts.length;
      let cx = 0, cy = 0;
      for (const p of pts) { cx += p[0] / m; cy += p[1] / m; }
      for (let k = 0; k < m; k++) {
        if (open && open.includes(k)) continue;
        const [x0, y0] = pts[k], [x1, y1] = pts[(k + 1) % m], L = Math.hypot(x1 - x0, y1 - y0);
        if (L < 1e-7) continue;
        let nx = (y1 - y0) / L, ny = -(x1 - x0) / L;
        if (nx * ((x0 + x1) / 2 - cx) + ny * ((y0 + y1) / 2 - cy) < 0) { nx = -nx; ny = -ny; }
        flat([at(x0, y0, a0), at(x1, y1, a0), at(x1, y1, a1), at(x0, y0, a1)], at(nx, ny, 0, true), rgb);
      }
    };
    g.prism = (pts, y0, y1, rgb, o = {}) => { // (x, z) outline, y up
      const at = (x, z, y, dir) => (dir ? [x, 0, z] : [x, y, z]), caps = o.caps || [true, true];
      walls(pts, at, y0, y1, rgb);
      if (caps[0]) flat(pts.map(([x, z]) => [x, y0, z]), [0, -1, 0], rgb);
      if (caps[1]) flat(pts.map(([x, z]) => [x, y1, z]), [0, 1, 0], rgb);
      return g;
    };
    g.slab = (pts, z0, z1, rgb, o = {}) => { // (x, y) outline, z across
      const at = (x, y, z, dir) => (dir ? [x, y, 0] : [x, y, z]), sides = o.sides || [true, true];
      walls(pts, at, z0, z1, rgb, o.open);
      if (sides[0]) flat(pts.map(([x, y]) => [x, y, z0]), [0, 0, -1], rgb);
      if (sides[1]) flat(pts.map(([x, y]) => [x, y, z1]), [0, 0, 1], rgb);
      return g;
    };
    g.cyl = (a, c, r0c, r1c, rgb, o = {}) => {
      const d = sub(c, a), L = Math.hypot(d[0], d[1], d[2]);
      if (L < 1e-7) return g;
      const ax = [d[0] / L, d[1] / L, d[2] / L], seg = Math.max(3, o.seg || 8), smooth = o.smooth != null ? o.smooth : seg >= 8, caps = o.caps || [true, true], ph = o.phase || 0;
      const e1 = unit(Math.abs(ax[1]) < 0.9 ? cross(ax, [0, 1, 0]) : cross(ax, [1, 0, 0])), e2 = cross(ax, e1), sl = (r0c - r1c) / L;
      const ring = (p, r, t) => [p[0] + r * (Math.cos(t) * e1[0] + Math.sin(t) * e2[0]), p[1] + r * (Math.cos(t) * e1[1] + Math.sin(t) * e2[1]), p[2] + r * (Math.cos(t) * e1[2] + Math.sin(t) * e2[2])];
      const rad = (t) => [Math.cos(t) * e1[0] + Math.sin(t) * e2[0] + sl * ax[0], Math.cos(t) * e1[1] + Math.sin(t) * e2[1] + sl * ax[1], Math.cos(t) * e1[2] + Math.sin(t) * e2[2] + sl * ax[2]];
      const th = (k) => ph + (k / seg) * TAU;
      if (smooth) {
        g.region();
        const A = [], B = [];
        for (let k = 0; k < seg; k++) { A.push(g.v(ring(a, r0c, th(k)), rad(th(k)), rgb)); B.push(g.v(ring(c, r1c, th(k)), rad(th(k)), rgb)); }
        for (let k = 0; k < seg; k++) { const k1 = (k + 1) % seg, w = rad(th(k + 0.5)); tw(A[k], A[k1], B[k1], w); tw(A[k], B[k1], B[k], w); }
      } else for (let k = 0; k < seg; k++) flat([ring(a, r0c, th(k)), ring(a, r0c, th(k + 1)), ring(c, r1c, th(k + 1)), ring(c, r1c, th(k))], rad(th(k + 0.5)), rgb);
      if (caps[0] && r0c > 1e-6) flat(Array.from({ length: seg }, (_, k) => ring(a, r0c, th(k))), [-ax[0], -ax[1], -ax[2]], rgb);
      if (caps[1] && r1c > 1e-6) flat(Array.from({ length: seg }, (_, k) => ring(c, r1c, th(k))), ax, rgb);
      return g;
    };
    g.rod = (a, c, r, rgb, seg = 6) => g.cyl(a, c, r, r, rgb, { seg, smooth: seg >= 8 });
    const unit2 = (a, b) => { const x = a[0] + b[0], y = a[1] + b[1], L = Math.hypot(x, y) || 1; return [x / L, y / L]; };
    g.lathe = (prof, rgb, o = {}) => {
      const seg = Math.max(3, o.seg || 16), crease = o.crease != null ? o.crease : 0.6, caps = o.caps || [true, true], m = prof.length;
      if (m < 2) return g;
      const sn = []; // each segment's outward normal in (r, y)
      for (let i = 0; i + 1 < m; i++) { const dr = prof[i + 1][0] - prof[i][0], dy = prof[i + 1][1] - prof[i][1], L = Math.hypot(dr, dy) || 1; sn.push([dy / L, -dr / L]); }
      const ang = (a, b) => Math.acos(clamp(a[0] * b[0] + a[1] * b[1], -1, 1));
      g.region();
      let prev = null;
      for (let i = 0; i + 1 < m; i++) { // a band per segment, its rings shared with the next where the turn is smooth
        const ringAt = (j, nrm) => { const out = []; for (let k = 0; k < seg; k++) { const t = (k / seg) * TAU, c = Math.cos(t), s = Math.sin(t); out.push(g.v([prof[j][0] * c, prof[j][1], prof[j][0] * s], [nrm[0] * c, nrm[1], nrm[0] * s], rgb)); } return out; };
        const nA = i > 0 && ang(sn[i - 1], sn[i]) < crease ? unit2(sn[i - 1], sn[i]) : sn[i], nB = i + 2 < m && ang(sn[i], sn[i + 1]) < crease ? unit2(sn[i], sn[i + 1]) : sn[i];
        const A = prev && i > 0 && ang(sn[i - 1], sn[i]) < crease ? prev : ringAt(i, nA), B = ringAt(i + 1, nB);
        for (let k = 0; k < seg; k++) {
          const k1 = (k + 1) % seg, t = ((k + 0.5) / seg) * TAU, w = [sn[i][0] * Math.cos(t), sn[i][1], sn[i][0] * Math.sin(t)];
          tw(A[k], A[k1], B[k1], w); tw(A[k], B[k1], B[k], w);
        }
        prev = B;
      }
      const ring = (j) => Array.from({ length: seg }, (_, k) => { const t = (k / seg) * TAU; return [prof[j][0] * Math.cos(t), prof[j][1], prof[j][0] * Math.sin(t)]; });
      if (caps[0] && prof[0][0] > 1e-6) flat(ring(0), [0, prof[1][1] >= prof[0][1] ? -1 : 1, 0], rgb);
      if (caps[1] && prof[m - 1][0] > 1e-6) flat(ring(m - 1), [0, prof[m - 1][1] >= prof[m - 2][1] ? 1 : -1, 0], rgb);
      return g;
    };
    g.add = (geo, rgb) => {
      const A = geo.attributes.position, Cc = geo.attributes.color, Ix = geo.index;
      if (!geo.attributes.normal) geo.computeVertexNormals();
      const NN = geo.attributes.normal;
      g.region();
      const b = P.length / 3, i0 = I.length;
      for (let i = 0; i < A.count; i++) g.v([A.getX(i), A.getY(i), A.getZ(i)], [NN.getX(i), NN.getY(i), NN.getZ(i)], rgb || (Cc ? [Cc.getX(i), Cc.getY(i), Cc.getZ(i)] : SC.white));
      if (Ix) for (let j = 0; j + 2 < Ix.count; j += 3) I.push(b + Ix.getX(j), b + Ix.getX(j + 1), b + Ix.getX(j + 2));
      else for (let j = 0; j + 2 < A.count; j += 3) I.push(b + j, b + j + 1, b + j + 2);
      const det = F ? F[3] * (F[7] * F[11] - F[8] * F[10]) - F[4] * (F[6] * F[11] - F[8] * F[9]) + F[5] * (F[6] * F[10] - F[7] * F[9]) : 1;
      if (det < 0) for (let j = i0; j < I.length; j += 3) { const q = I[j + 1]; I[j + 1] = I[j + 2]; I[j + 2] = q; } // (a mirroring frame: turned back)
      return g;
    };
    g.tris = () => I.length / 3;
    // the triangles of one target (0 vc, 1 camo; all: every one) as a geometry, or null
    // ([WP16 final] straight into float32 arrays, as Float32BufferAttribute would round them: the same bytes, a third of the time)
    const build = (which, all) => {
      const nv = P.length / 3, map = new Int32Array(nv).fill(-1), pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx = new Uint32Array(I.length);
      let n = 0, ni = 0;
      for (let j = 0; j < I.length; j += 3) {
        if (!all && Tg[I[j]] !== which) continue;
        for (let q = 0; q < 3; q++) {
          const i = I[j + q];
          if (map[i] < 0) {
            map[i] = n;
            const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2], ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz), o = n * 3, u = n * 2;
            pos[o] = x; pos[o + 1] = y; pos[o + 2] = z; nor[o] = nx; nor[o + 1] = ny; nor[o + 2] = nz; col[o] = C[i * 3]; col[o + 1] = C[i * 3 + 1]; col[o + 2] = C[i * 3 + 2];
            if (az >= ax && az >= ay) { uv[u] = x / CAMO_M; uv[u + 1] = y / CAMO_M; } else if (ay >= ax) { uv[u] = x / CAMO_M; uv[u + 1] = z / CAMO_M; } else { uv[u] = z / CAMO_M; uv[u + 1] = y / CAMO_M; }
            n++;
          }
          idx[ni++] = map[i];
        }
      }
      if (!ni) return null;
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.Float32BufferAttribute(pos.subarray(0, n * 3), 3));
      out.setAttribute('normal', new THREE.Float32BufferAttribute(nor.subarray(0, n * 3), 3));
      out.setAttribute('color', new THREE.Float32BufferAttribute(col.subarray(0, n * 3), 3));
      out.setAttribute('uv', new THREE.Float32BufferAttribute(uv.subarray(0, n * 2), 2));
      out.setIndex(new THREE.BufferAttribute(n > 65535 ? idx.slice(0, ni) : Uint16Array.from(idx.subarray(0, ni)), 1));
      return out;
    };
    g.take = (all) => { const o = all ? { vc: build(0, true), camo: null } : { vc: build(0), camo: build(1) }; if (o.camo) o.camo.userData.camo = true; reset(); return o; };
    g.pieces = (cls = 'mid', flags = null, kind = null) => {
      if (!SHIP_CLS.includes(cls)) throw new Error('SG: a class must be one of ' + SHIP_CLS.join(', '));
      const T = g.take(!!kind), out = [];
      if (kind) { if (T.vc) out.push([T.vc, kind, cls, flags]); return out; }
      if (T.vc) out.push([T.vc, 'shipVC', cls, flags]);
      if (T.camo) out.push([T.camo, 'shipCamo', cls, flags]);
      return out;
    };
    return g;
  }

  // ---- cutColour(geo, polys, rgb, proj, sel): a piece's own triangles cut along polygons and coloured inside them
  // (Sutherland-Hodgman, as the boot-top's bands are cut), so a marking lies in the surface itself: never an overlay. Each
  // polygon is a list of [u, v] in the projection proj gives the triangles it may cut: 'side+' and 'side-' (facing +z or
  // -z: u = x, v = y; a glyph on the port side reads from outside only if the caller mirrors it), 'plan' (facing up: u = x,
  // v = z), 'plan-' (facing down), 'end' (facing fore or aft: u = z, v = y), 'end+', 'end-'; sel(n, c), when given, picks
  // the triangles instead (n the unit normal of an input triangle, c its middle; u, v then x, y unless proj says).
  // Polygons: any simple outline, either way round (a concave one, a glyph's or an L of non-skid, is split into convex
  // pieces; one that crosses itself throws), applied in order, each over what the ones before made (rgb's old colour).
  // rgb: the colour inside (an array), a function (p, n, old) => rgb, or null to cut the inside away (a hole for a recess).
  // What it keeps: every piece stays in its triangle's plane (the surface is unchanged: for a hull, still shullTris'); a
  // piece inside a polygon has vertices of its own (the colour's edge is sharp), shared with the rest of that polygon's
  // inside; no T-junction (every cut point is put into the edges of every triangle that has it on an edge, a neighbour
  // untouched by any polygon or across a crease included, so nothing cracks); the order of the input triangles (so a near
  // loft's label-region tail, geo.userData.tail, is kept, as the index entries its triangles became). On a camouflage piece
  // (geo.userData.camo: SG's shipCamo geometry) or with a paint colour cut in, userData.paintTri marks each triangle that is
  // paint (1) or not (0): camoSplit puts them in shipCamo and shipVC. Returns a new indexed geometry (geo is left).
  // Cost: linear in the triangles a polygon's box touches, and within one triangle in the pieces near each polygon (an X
  // bow's loft cut into its §3.1 plates and streaks, a side: 11 ms of CPU; a 14 x 5 m wall of one quad cut into 280 tone
  // cells: 13 ms). As steps (see Slicing): cutColourSteps yields after about a millisecond's work (CUT_WORK: up to 192
  // input triangles cut, 384 mended, fewer where they are busy), so its longest step is a couple of milliseconds; one big
  // triangle cut by hundreds of polygons is a step of its own (that wall's: 4 ms), so build a wide face from a few quads.
  function cutColour(geo, polys, rgb, proj, sel) { return drain(cutColourSteps(geo, polys, rgb, proj, sel)); }
  // a polygon's convex pieces ([[u, v], ...] anticlockwise; none for a degenerate one): itself when convex, else its ear
  // clipping merged back into convex pieces (Hertel-Mehlhorn); throws for one that crosses itself
  function convexParts(poly0) {
    const P = [];
    for (const q of poly0) if (q && Number.isFinite(q[0]) && Number.isFinite(q[1]) && !(P.length && Math.abs(P[P.length - 1][0] - q[0]) < 1e-12 && Math.abs(P[P.length - 1][1] - q[1]) < 1e-12)) P.push([q[0], q[1]]);
    while (P.length > 1 && Math.abs(P[0][0] - P[P.length - 1][0]) < 1e-12 && Math.abs(P[0][1] - P[P.length - 1][1]) < 1e-12) P.pop();
    const n = P.length;
    if (n < 3) return [];
    const cr = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    // a simple outline only: no two edges that aren't neighbours cross
    const hit = (a, b, c, d) => { const d1 = cr(c, d, a), d2 = cr(c, d, b), d3 = cr(a, b, c), d4 = cr(a, b, d); return ((d1 > 1e-12 && d2 < -1e-12) || (d1 < -1e-12 && d2 > 1e-12)) && ((d3 > 1e-12 && d4 < -1e-12) || (d3 < -1e-12 && d4 > 1e-12)); };
    for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) if (!(i === 0 && j === n - 1) && hit(P[i], P[(i + 1) % n], P[j], P[(j + 1) % n])) throw new Error('cutColour: a polygon must not cross itself');
    let ar = 0;
    for (let k = 0; k < n; k++) { const a = P[k], b = P[(k + 1) % n]; ar += a[0] * b[1] - b[0] * a[1]; }
    if (Math.abs(ar) < 1e-14) return [];
    if (ar < 0) P.reverse();
    let convex = true;
    for (let k = 0; k < n && convex; k++) if (cr(P[(k + n - 1) % n], P[k], P[(k + 1) % n]) < -1e-12) convex = false;
    if (convex) return [P];
    // ear clipping (indices into P)
    const V = P.map((_, i) => i), tris = [];
    const inTri = (p, a, b, c) => cr(a, b, p) >= -1e-12 && cr(b, c, p) >= -1e-12 && cr(c, a, p) >= -1e-12;
    let guard = 0;
    while (V.length > 3 && guard++ < 4 * n * n) {
      let cut = -1;
      for (let k = 0; k < V.length && cut < 0; k++) {
        const a = P[V[(k + V.length - 1) % V.length]], b = P[V[k]], c = P[V[(k + 1) % V.length]];
        if (cr(a, b, c) <= 1e-12) continue;
        let ok = true;
        for (const m of V) { if (m === V[k] || m === V[(k + V.length - 1) % V.length] || m === V[(k + 1) % V.length]) continue; if (inTri(P[m], a, b, c)) { ok = false; break; } }
        if (ok) cut = k;
      }
      if (cut < 0) throw new Error('cutColour: a polygon must not cross itself');
      tris.push([V[(cut + V.length - 1) % V.length], V[cut], V[(cut + 1) % V.length]]);
      V.splice(cut, 1);
    }
    if (V.length === 3 && cr(P[V[0]], P[V[1]], P[V[2]]) > 1e-12) tris.push([...V]);
    // merge neighbours across a diagonal while the union stays convex
    const parts = tris.map((t) => t.slice());
    const isConvex = (L) => L.every((_, k) => cr(P[L[(k + L.length - 1) % L.length]], P[L[k]], P[L[(k + 1) % L.length]]) >= -1e-12);
    for (let again = true; again;) {
      again = false;
      for (let i = 0; i < parts.length && !again; i++) for (let j = i + 1; j < parts.length && !again; j++) {
        const A = parts[i], B = parts[j];
        for (let a = 0; a < A.length && !again; a++) {
          const u = A[a], w = A[(a + 1) % A.length], b = B.indexOf(w);
          if (b < 0 || B[(b + 1) % B.length] !== u) continue;
          const M = [];
          for (let k = 0; k < A.length; k++) M.push(A[(a + 1 + k) % A.length]); // (w ... u)
          for (let k = 2; k < B.length; k++) M.push(B[(b + k) % B.length]); // (B's others, from after u to before w)
          if (isConvex(M)) { parts[i] = M; parts.splice(j, 1); again = true; }
        }
      }
    }
    return parts.map((L) => L.map((i) => P[i]));
  }
  // cutColour as steps (a generator: see Slicing), the same result as its return value; yield* it from a recipe that
  // cuts, so a2's jobs can stop between steps when jobLate() says so
  function* cutColourSteps(geo, polys, rgb, proj, sel) {
    const st = cutBegin(geo, polys, rgb, proj, sel);
    while (st.t < st.nt) { cutRun(st, 192); yield; }
    cutEdges(st);
    while (st.r < st.nt) { yield; cutMend(st, 384); }
    yield;
    return cutEnd(st);
  }
  // how much of cutColour's work a step takes at most, past the triangle it is on (pieces met by a polygon, places mended):
  // about a millisecond on a desktop, whatever the triangles are (many small ones on a loft, a few big ones on a wall)
  const CUT_WORK = 1500;
  // two of a piece's corners closer than this (squared metres: a micrometre) are one place to cutEars. The copies a cut
  // makes of one point (one per line through it, lerped from different ends) differ by rounding alone: ~1e-14 m when the
  // polygon's numbers and the mesh's agree exactly, but a recipe's meshes are float32 (SG, the lofts) and its markings
  // float64, so a corner on a mesh edge, vertex or diagonal sits 1e-8..1e-7 m off it and its copies differ by as much.
  // A nanometre kept those apart and cutEars lost the piece (up to 7.6e-3 m² of a 4 m wall over the review's fuzz); a
  // micrometre takes them as one and leaves no piece worth keeping out (a side under 1 µm has no area to speak of)
  const CUT_SAME = 1e-12;
  // (cutColour's state: the vertices as growable arrays, the input triangles, the polygons' convex pieces)
  function cutBegin(geo, polys, rgb, proj, sel) {
    const A = geo.attributes, np = A.position.count, I0 = geo.index ? geo.index.array : null, n0 = geo.index ? geo.index.count : np;
    const take = (name, k) => {
      const a = A[name], out = [];
      if (!a) return null;
      if (!a.isInterleavedBufferAttribute && a.itemSize === k && a.array.length >= np * k) { const r = a.array; for (let i = 0, n = np * k; i < n; i++) out.push(r[i]); } else for (let i = 0; i < np; i++) for (let q = 0; q < k; q++) out.push(a.getComponent(i, q));
      return out;
    };
    const PJ = { 'side+': [0, 1], 'side-': [0, 1], plan: [0, 2], 'plan-': [0, 2], end: [2, 1], 'end+': [2, 1], 'end-': [2, 1] }[proj];
    if (!PJ && !sel) throw new Error('cutColour: proj is one of side+, side-, plan, plan-, end, end+, end-');
    const PP = [];
    for (const poly0 of polys) {
      if (!poly0 || poly0.length < 3) continue;
      for (const pts of convexParts(poly0)) {
        let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
        for (const [u, v] of pts) { u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
        PP.push({ pts, u0, u1, v0, v1, cuts: pts.map(() => new Map()), copies: new Map(), cpaint: new Map() });
      }
    }
    // the pieces in a grid of cells about their own size, so a triangle meets only those near it (in their order)
    let cs = 0;
    for (const Q of PP) cs += Math.max(Q.u1 - Q.u0, Q.v1 - Q.v0) / PP.length;
    cs = Math.max(0.25, cs);
    const grid = new Map(), cell = (x) => Math.floor(x / cs);
    for (let pid = 0; pid < PP.length; pid++) {
      const Q = PP[pid];
      if ((cell(Q.u1) - cell(Q.u0) + 1) * (cell(Q.v1) - cell(Q.v0) + 1) > 4096) { (grid.get('big') || grid.set('big', []).get('big')).push(pid); continue; } // (a huge one: met by every triangle)
      for (let iu = cell(Q.u0); iu <= cell(Q.u1); iu++) for (let iv = cell(Q.v0); iv <= cell(Q.v1); iv++) { const k = iu * 1048576 + iv; let L = grid.get(k); if (!L) grid.set(k, (L = [])); L.push(pid); }
    }
    const pos = take('position', 3), nt = Math.floor(n0 / 3);
    return { geo, rgb, proj, sel, PU: (PJ || [0, 1])[0], PV: (PJ || [0, 1])[1], I0, nt, PP, grid, cs, stamp: new Int32Array(PP.length).fill(-1), near: [], pos, nor: take('normal', 3), col: take('color', 3) || new Array(np * 3).fill(1), uv: take('uv', 2),
      src: [], hq: new Array(np), np, inPaint: geo.userData.camo ? 1 : 0, tailN: geo.userData.tail | 0, pieces: new Array(nt).fill(null), N: new Float64Array(nt * 3), t: 0, r: 0, edgePts: null, outT: [] };
  }
  // a vertex between vertices a and b at t (its colour, normal, uv lerped), or at a given place (at); src: what it copies
  function cutMk(st, a, b, t, at, copy) {
    const { pos, col, uv, nor } = st, i = pos.length / 3;
    if (at) pos.push(at[0], at[1], at[2]); else pos.push(pos[a * 3] + (pos[b * 3] - pos[a * 3]) * t, pos[a * 3 + 1] + (pos[b * 3 + 1] - pos[a * 3 + 1]) * t, pos[a * 3 + 2] + (pos[b * 3 + 2] - pos[a * 3 + 2]) * t);
    col.push(col[a * 3] + (col[b * 3] - col[a * 3]) * t, col[a * 3 + 1] + (col[b * 3 + 1] - col[a * 3 + 1]) * t, col[a * 3 + 2] + (col[b * 3 + 2] - col[a * 3 + 2]) * t);
    if (uv) uv.push(uv[a * 2] + (uv[b * 2] - uv[a * 2]) * t, uv[a * 2 + 1] + (uv[b * 2 + 1] - uv[a * 2 + 1]) * t);
    if (nor) { const x = nor[a * 3] + (nor[b * 3] - nor[a * 3]) * t, y = nor[a * 3 + 1] + (nor[b * 3 + 1] - nor[a * 3 + 1]) * t, z = nor[a * 3 + 2] + (nor[b * 3 + 2] - nor[a * 3 + 2]) * t, l = Math.hypot(x, y, z) || 1; nor.push(x / l, y / l, z / l); }
    st.src[i - st.np] = copy ? cutSrc(st, a) : i;
    return i;
  }
  const cutSrc = (st, i) => (i < st.np ? i : st.src[i - st.np]); // (a copy's source: the vertex at its place)
  // a piece's box in the cut's projection (u0, u1, v0, v1 on the piece object), worked out once
  function cutBox(st, pc) {
    const pos = st.pos, PU = st.PU, PV = st.PV;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const i of pc.v) { const u = pos[i * 3 + PU], v = pos[i * 3 + PV]; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; }
    pc.u0 = u0; pc.u1 = u1; pc.v0 = v0; pc.v1 = v1;
  }
  // a polygon's 3D area along n: its size, for telling a piece from a sliver
  function cutArea(pos, L, nx, ny, nz) {
    let s = 0;
    for (let k = 1; k + 1 < L.length; k++) {
      const a = L[0] * 3, b = L[k] * 3, c = L[k + 1] * 3, ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], wx = pos[c] - pos[a], wy = pos[c + 1] - pos[a + 1], wz = pos[c + 2] - pos[a + 2];
      s += (uy * wz - uz * wy) * nx + (uz * wx - ux * wz) * ny + (ux * wy - uy * wx) * nz;
    }
    return s / 2;
  }
  // the polygons over up to `count` more input triangles: each picked triangle's pieces ({ v, paint, gone })
  function cutRun(st, count) {
    const { pos, col, nor, I0, PP, PU, PV, rgb, sel, proj, N, pieces } = st, end = Math.min(st.nt, st.t + count);
    let t = st.t, work = 0;
    for (; t < end; t++) {
      if (work > CUT_WORK) break; // (a step's share of work done: the rest next step)
      const j = t * 3, a = I0 ? I0[j] : j, b = I0 ? I0[j + 1] : j + 1, c = I0 ? I0[j + 2] : j + 2;
      const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2], wx = pos[c * 3] - pos[a * 3], wy = pos[c * 3 + 1] - pos[a * 3 + 1], wz = pos[c * 3 + 2] - pos[a * 3 + 2];
      let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      const nl = Math.hypot(nx, ny, nz);
      if (nl < 1e-14) continue;
      nx /= nl; ny /= nl; nz /= nl;
      N[t * 3] = nx; N[t * 3 + 1] = ny; N[t * 3 + 2] = nz;
      if (!PP.length) continue;
      const pk = sel ? sel([nx, ny, nz], [(pos[a * 3] + pos[b * 3] + pos[c * 3]) / 3, (pos[a * 3 + 1] + pos[b * 3 + 1] + pos[c * 3 + 1]) / 3, (pos[a * 3 + 2] + pos[b * 3 + 2] + pos[c * 3 + 2]) / 3])
        : proj === 'side+' ? nz > 1e-4 : proj === 'side-' ? nz < -1e-4 : proj === 'plan' ? ny > 1e-4 : proj === 'plan-' ? ny < -1e-4
          : Math.abs(nx) >= Math.abs(ny) && Math.abs(nx) >= Math.abs(nz) && (proj === 'end' || (proj === 'end+' ? nx > 0 : nx < 0));
      if (!pk) continue;
      const au = pos[a * 3 + PU], bu = pos[b * 3 + PU], cu = pos[c * 3 + PU], av = pos[a * 3 + PV], bv = pos[b * 3 + PV], cv = pos[c * 3 + PV];
      const tu0 = Math.min(au, bu, cu), tu1 = Math.max(au, bu, cu), tv0 = Math.min(av, bv, cv), tv1 = Math.max(av, bv, cv);
      // the polygon pieces near it, in their order
      const near = st.near, cs = st.cs, big = st.grid.get('big');
      near.length = 0;
      if (big) for (const pid of big) near.push(pid);
      for (let iu = Math.floor(tu0 / cs), iu1 = Math.floor(tu1 / cs); iu <= iu1; iu++) for (let iv = Math.floor(tv0 / cs), iv1 = Math.floor(tv1 / cs); iv <= iv1; iv++) {
        const G = st.grid.get(iu * 1048576 + iv);
        if (G) for (const pid of G) if (st.stamp[pid] !== t) { st.stamp[pid] = t; near.push(pid); }
      }
      if (!near.length) continue;
      if (near.length > 1) near.sort((x, y) => x - y);
      let L = null;
      for (const pid of near) {
        const Q = PP[pid];
        if (Q.u1 < tu0 || Q.u0 > tu1 || Q.v1 < tv0 || Q.v0 > tv1) continue;
        if (!L) L = [{ v: [a, b, c], paint: st.inPaint, gone: false }];
        const out = [];
        work += L.length;
        for (const pc of L) {
          if (pc.gone) { out.push(pc); continue; }
          // (a piece wholly outside the polygon's box comes out as it was, with nothing cut: so a big flat wall cut into
          // many cells meets each cell with the few pieces near it, not every piece the cells before it made)
          if (pc.u0 === undefined) cutBox(st, pc);
          if (pc.u1 < Q.u0 || pc.u0 > Q.u1 || pc.v1 < Q.v0 || pc.v0 > Q.v1) { out.push(pc); continue; }
          let rest = pc.v, outside = null;
          for (let k = 0; k < Q.pts.length && rest.length >= 3; k++) {
            const P0 = Q.pts[k], P1 = Q.pts[(k + 1) % Q.pts.length], ex = P1[0] - P0[0], ey = P1[1] - P0[1], cuts = Q.cuts[k], m = rest.length;
            let allIn = true, allOut = true;
            const S = new Array(m);
            for (let q = 0; q < m; q++) { const i = rest[q], s = ex * (pos[i * 3 + PV] - P0[1]) - ey * (pos[i * 3 + PU] - P0[0]); S[q] = s; if (s >= 0) allOut = false; else allIn = false; } // (>= 0: inside, the polygon wound anticlockwise)
            if (allIn) continue;
            if (allOut) { rest = []; break; }
            const inn = [], ou = [];
            for (let q = 0; q < m; q++) {
              const i = rest[q], q2 = q + 1 < m ? q + 1 : 0, i2 = rest[q2], s1 = S[q], s2 = S[q2];
              if (s1 >= 0) inn.push(i); else ou.push(i);
              if ((s1 >= 0) !== (s2 >= 0)) { // (a cut point, one per edge and line, worked out from its lower end: the same in both triangles that share the edge)
                const lo = i < i2 ? i : i2, hi = i < i2 ? i2 : i, key = lo * 2097152 + hi;
                let x = cuts.get(key);
                if (x === undefined) { const sl = lo === i ? s1 : s2, sh = lo === i ? s2 : s1; x = cutMk(st, lo, hi, sl / (sl - sh)); cuts.set(key, x); }
                inn.push(x); ou.push(x);
              }
            }
            if (ou.length >= 3 && Math.abs(cutArea(pos, ou, nx, ny, nz)) > 1e-12) (outside || (outside = [])).push(ou);
            rest = inn;
          }
          if (rest.length < 3 || Math.abs(cutArea(pos, rest, nx, ny, nz)) <= 1e-12) { out.push(pc); continue; } // (all of it outside: as it was)
          if (outside) for (const ou of outside) out.push({ v: ou, paint: pc.paint, gone: false });
          if (rgb === null) { out.push({ v: rest, paint: 0, gone: true }); continue; }
          // the piece inside, on vertices of its own (shared with the rest of this polygon's inside), coloured
          const cv2 = new Array(rest.length);
          for (let q = 0; q < rest.length; q++) {
            const i = rest[q];
            let x = Q.copies.get(i);
            if (x === undefined) {
              x = cutMk(st, i, i, 0, null, true);
              const c0 = typeof rgb === 'function' ? rgb([pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], nor ? [nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]] : null, [col[i * 3], col[i * 3 + 1], col[i * 3 + 2]]) : rgb;
              col[x * 3] = c0[0]; col[x * 3 + 1] = c0[1]; col[x * 3 + 2] = c0[2];
              Q.copies.set(i, x); Q.cpaint.set(x, c0 && c0.paint ? 1 : 0);
            }
            cv2[q] = x;
          }
          out.push({ v: cv2, paint: Q.cpaint.get(cv2[0]), gone: false });
        }
        L = out;
      }
      pieces[t] = L;
    }
    st.t = t;
  }
  // a place's key (to 10 µm) and an input edge's (its ends' places, either way round): so a neighbour across a crease,
  // its own vertices at the same places, finds the points cut on its edge
  function cutHash(st, i) {
    let h = st.hq[i];
    if (h === undefined) {
      const pos = st.pos;
      h = Math.imul(Math.round(pos[i * 3] * 1e5) | 0, 73856093) ^ Math.imul(Math.round(pos[i * 3 + 1] * 1e5) | 0, 19349663) ^ Math.imul(Math.round(pos[i * 3 + 2] * 1e5) | 0, 83492791);
      st.hq[i] = h = (h >>> 6) & 0x3ffffff;
    }
    return h;
  }
  const cutEdgeKey = (st, i, k) => { const x = cutHash(st, i), y = cutHash(st, k); return x < y ? x * 67108864 + y : y * 67108864 + x; };
  // where place (px, py, pz) lies strictly inside segment a-b (vertices), within a micrometre of it and of neither end: its
  // parameter, else -1
  function cutOn(pos, px, py, pz, a, b) {
    const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2], dx = pos[b * 3] - ax, dy = pos[b * 3 + 1] - ay, dz = pos[b * 3 + 2] - az, L2 = dx * dx + dy * dy + dz * dz;
    const qx = px - ax, qy = py - ay, qz = pz - az, dot = qx * dx + qy * dy + qz * dz;
    if (dot <= 0 || dot >= L2 || L2 < 1e-18) return -1;
    const t = dot / L2, L = Math.sqrt(L2);
    if (t * L < 1e-6 || (1 - t) * L < 1e-6) return -1;
    const cx = qy * dz - qz * dy, cy = qz * dx - qx * dz, cz = qx * dy - qy * dx;
    return cx * cx + cy * cy + cz * cz < 1e-12 * L2 ? t : -1;
  }
  const cutTri = (st, t) => (st.I0 ? [st.I0[t * 3], st.I0[t * 3 + 1], st.I0[t * 3 + 2]] : [t * 3, t * 3 + 1, t * 3 + 2]);
  // the points every cut put on an input triangle's edge, by the edge's key
  function cutEdges(st) {
    const { pos, pieces } = st, E = (st.edgePts = new Map());
    for (let t = 0; t < st.nt; t++) {
      const L = pieces[t];
      if (!L) continue;
      const [a, b, c] = cutTri(st, t), seen = new Set(), E3 = [[a, b], [b, c], [c, a]];
      for (const pc of L) for (const i0 of pc.v) {
        const i = cutSrc(st, i0);
        if (i === a || i === b || i === c || seen.has(i)) continue;
        seen.add(i);
        const px = pos[i * 3], py = pos[i * 3 + 1], pz = pos[i * 3 + 2];
        for (const [e0, e1] of E3) if (cutOn(pos, px, py, pz, e0, e1) >= 0) { const k = cutEdgeKey(st, e0, e1); let A2 = E.get(k); if (!A2) E.set(k, (A2 = [])); A2.push(px, py, pz); break; }
      }
    }
  }
  // up to `count` more input triangles' pieces with every point on their sides put in, cut into triangles (ear clipping
  // a convex piece with points along its sides: no sliver, no point left on another triangle's edge)
  function cutMend(st, count) {
    const { pos, pieces, N, outT, edgePts } = st, end = Math.min(st.nt, st.r + count), cand = [];
    let t = st.r, work = 0;
    for (; t < end; t++) {
      if (work > CUT_WORK) break; // (a step's share of work done: the rest next step)
      const [a, b, c] = cutTri(st, t), tail = t >= st.nt - st.tailN / 3 ? 1 : 0;
      let L = pieces[t];
      let e0 = null, e1 = null, e2 = null;
      if (edgePts.size) { e0 = edgePts.get(cutEdgeKey(st, a, b)) || null; e1 = edgePts.get(cutEdgeKey(st, b, c)) || null; e2 = edgePts.get(cutEdgeKey(st, c, a)) || null; }
      if (!L && !e0 && !e1 && !e2) { outT.push(a, b, c, tail, st.inPaint); continue; }
      if (!L) L = [{ v: [a, b, c], paint: st.inPaint, gone: false }];
      const nx = N[t * 3], ny = N[t * 3 + 1], nz = N[t * 3 + 2];
      if (!nx && !ny && !nz) { for (const pc of L) if (!pc.gone) for (let m = 1; m + 1 < pc.v.length; m++) outT.push(pc.v[0], pc.v[m], pc.v[m + 1], tail, pc.paint); continue; }
      // the places a side may have to take: the points on the triangle's edges and the pieces' own vertices (by place)
      cand.length = 0;
      for (const A2 of [e0, e1, e2]) if (A2) for (let k = 0; k < A2.length; k++) cand.push(A2[k]);
      const seen = new Set();
      for (const pc of L) for (const i0 of pc.v) { const i = cutSrc(st, i0); if (i === a || i === b || i === c || seen.has(i)) continue; seen.add(i); cand.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); }
      // (many places, as a big flat wall cut into many cells has: in a grid over the triangle's plane, so a side meets only
      // the places near it; a few are met one by one)
      const G = cand.length > 72 ? cutGrid(cand, nx, ny, nz) : null;
      work += L.length + cand.length / 3;
      for (const pc of L) {
        if (pc.gone) continue;
        let W = pc.v;
        if (cand.length) {
          W = [];
          for (let m = 0; m < pc.v.length; m++) {
            const p = pc.v[m], q = pc.v[(m + 1) % pc.v.length];
            W.push(p);
            let ins = null;
            if (G) ins = cutNear(G, pos, cand, p, q);
            else for (let k = 0; k < cand.length; k += 3) { const s = cutOn(pos, cand[k], cand[k + 1], cand[k + 2], p, q); if (s >= 0) (ins || (ins = [])).push(s, k); }
            if (!ins) continue;
            const order = [];
            for (let k = 0; k < ins.length; k += 2) order.push(k);
            order.sort((x, y) => ins[x] - ins[y] || ins[x + 1] - ins[y + 1]); // (along the side, then in the places' order)
            let last = -1;
            for (const k of order) { const s = ins[k], ci = ins[k + 1]; if (s - last < 1e-9) continue; last = s; W.push(cutMk(st, p, q, s, [cand[ci], cand[ci + 1], cand[ci + 2]])); }
          }
        }
        if (W.length === 3) { outT.push(W[0], W[1], W[2], tail, pc.paint); continue; }
        cutEars(st, W, nx, ny, nz, tail, pc.paint);
      }
    }
    st.r = t;
  }
  // cutMend's places (cand: x, y, z flat) in a grid of about one place a cell over the plane a triangle's normal (nx, ny,
  // nz) faces most (its largest axis dropped): { a1, a2, x0, y0, cw, gx, gy, head, next } (head: a cell's first place's
  // index, next: the place after it in its cell, -1 ending)
  function cutGrid(cand, nx, ny, nz) {
    const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz), d = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2, a1 = (d + 1) % 3, a2 = (d + 2) % 3, n = cand.length / 3;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let k = 0; k < cand.length; k += 3) { const x = cand[k + a1], y = cand[k + a2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const side = Math.ceil(Math.sqrt(n)), cw = Math.max(x1 - x0, y1 - y0) / side || 1, gx = Math.floor((x1 - x0) / cw) + 1, gy = Math.floor((y1 - y0) / cw) + 1;
    const head = new Int32Array(gx * gy).fill(-1), next = new Int32Array(n);
    for (let j = n - 1; j >= 0; j--) { const c = Math.min(gx - 1, Math.floor((cand[j * 3 + a1] - x0) / cw)) * gy + Math.min(gy - 1, Math.floor((cand[j * 3 + a2] - y0) / cw)); next[j] = head[c]; head[c] = j; }
    return { a1, a2, x0, y0, cw, gx, gy, head, next };
  }
  // the places of grid G strictly inside side p-q (cutOn's: within a micrometre of it): [s, k, ...] (s along the side, k
  // the place's offset in cand) or null. A place cutOn takes lies within 1e-6 m of the side, so within the side's box in
  // the grid's plane widened by that: only the cells under that box are looked at.
  function cutNear(G, pos, cand, p, q) {
    const { a1, a2, x0, y0, cw, gx, gy, head, next } = G, e = 2e-6;
    const px = pos[p * 3 + a1], py = pos[p * 3 + a2], qx = pos[q * 3 + a1], qy = pos[q * 3 + a2];
    const i0 = Math.max(0, Math.floor((Math.min(px, qx) - e - x0) / cw)), i1 = Math.min(gx - 1, Math.floor((Math.max(px, qx) + e - x0) / cw));
    const j0 = Math.max(0, Math.floor((Math.min(py, qy) - e - y0) / cw)), j1 = Math.min(gy - 1, Math.floor((Math.max(py, qy) + e - y0) / cw));
    let ins = null;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (let h = head[i * gy + j]; h >= 0; h = next[h]) { const k = h * 3, s = cutOn(pos, cand[k], cand[k + 1], cand[k + 2], p, q); if (s >= 0) (ins || (ins = [])).push(s, k); }
    return ins;
  }
  // a convex piece (corners W, some maybe along a side) into triangles: each time the corner with the largest ear whose
  // new edge has no other corner on it. A corner may come in twice at one place (CUT_SAME: a polygon's corner on a
  // triangle's edge or vertex, or two polygons' shared edge through one, is cut once per line through it, each cut a
  // vertex of its own): it is taken once, else neither copy makes an ear (its neighbour is at its own place) and the one
  // real ear left can be barred by a point on its new edge, losing the whole piece (a hole: a quarter of a square metre
  // of a 4 m quad, for two polygons sharing an edge with corners on its diagonal). With each place taken once, what is
  // left when no ear is free is a sliver of no area (at most 4e-17 m² over the review's fuzz of shared edges, snapped
  // glyphs and a hull loft), dropped as cutEnd drops slivers.
  function cutEars(st, W0, nx, ny, nz, tail, paint) {
    const pos = st.pos, W = [];
    const same = (i, j) => { const dx = pos[i * 3] - pos[j * 3], dy = pos[i * 3 + 1] - pos[j * 3 + 1], dz = pos[i * 3 + 2] - pos[j * 3 + 2]; return dx * dx + dy * dy + dz * dz < CUT_SAME; };
    for (const i of W0) if (!W.length || !same(W[W.length - 1], i)) W.push(i);
    while (W.length > 1 && same(W[W.length - 1], W[0])) W.pop();
    const ar = (i, j, k) => { const A3 = i * 3, B3 = j * 3, C3 = k * 3, ux = pos[B3] - pos[A3], uy = pos[B3 + 1] - pos[A3 + 1], uz = pos[B3 + 2] - pos[A3 + 2], wx = pos[C3] - pos[A3], wy = pos[C3 + 1] - pos[A3 + 1], wz = pos[C3 + 2] - pos[A3 + 2]; return (uy * wz - uz * wy) * nx + (uz * wx - ux * wz) * ny + (ux * wy - uy * wx) * nz; };
    const okEar = (m) => {
      const pv = W[(m + W.length - 1) % W.length], nv = W[(m + 1) % W.length];
      for (const x of W) if (x !== pv && x !== nv && x !== W[m] && cutOn(pos, pos[x * 3], pos[x * 3 + 1], pos[x * 3 + 2], pv, nv) >= 0) return false;
      return true;
    };
    const area = [];
    while (W.length > 3) {
      area.length = W.length;
      for (let m = 0; m < W.length; m++) area[m] = ar(W[(m + W.length - 1) % W.length], W[m], W[(m + 1) % W.length]);
      let k = -1;
      for (;;) {
        let best = 1e-13;
        k = -1;
        for (let m = 0; m < W.length; m++) if (area[m] > best) { best = area[m]; k = m; }
        if (k < 0 || okEar(k)) break;
        area[k] = 0;
      }
      if (k < 0) return;
      st.outT.push(W[(k + W.length - 1) % W.length], W[k], W[(k + 1) % W.length], tail, paint);
      W.splice(k, 1);
    }
    if (W.length === 3 && ar(W[0], W[1], W[2]) > 1e-13) st.outT.push(W[0], W[1], W[2], tail, paint);
  }
  // the triangles kept (slivers dropped), with the vertices they use (in their order), as a geometry
  function cutEnd(st) {
    const { pos, nor, col, uv, outT, geo } = st, nv = pos.length / 3, map = new Int32Array(nv).fill(-1), nT = outT.length / 5;
    const P2 = new Float32Array(nv * 3), N2 = nor ? new Float32Array(nv * 3) : null, C2 = new Float32Array(nv * 3), U2 = uv ? new Float32Array(nv * 2) : null, idx = new Uint32Array(nT * 3), PT = new Uint8Array(nT);
    let n = 0, ni = 0, tailOut = 0, anyPaint = st.inPaint;
    for (let k = 0; k < outT.length; k += 5) {
      const a3 = outT[k] * 3, b3 = outT[k + 1] * 3, c3 = outT[k + 2] * 3, ux = pos[b3] - pos[a3], uy = pos[b3 + 1] - pos[a3 + 1], uz = pos[b3 + 2] - pos[a3 + 2], vx = pos[c3] - pos[a3], vy = pos[c3 + 1] - pos[a3 + 1], vz = pos[c3 + 2] - pos[a3 + 2];
      const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
      if (cx * cx + cy * cy + cz * cz < 1e-24) continue; // (a sliver: dropped, as ever)
      for (let q = 0; q < 3; q++) {
        const i = outT[k + q];
        if (map[i] < 0) {
          map[i] = n;
          P2[n * 3] = pos[i * 3]; P2[n * 3 + 1] = pos[i * 3 + 1]; P2[n * 3 + 2] = pos[i * 3 + 2];
          C2[n * 3] = col[i * 3]; C2[n * 3 + 1] = col[i * 3 + 1]; C2[n * 3 + 2] = col[i * 3 + 2];
          if (N2) { N2[n * 3] = nor[i * 3]; N2[n * 3 + 1] = nor[i * 3 + 1]; N2[n * 3 + 2] = nor[i * 3 + 2]; }
          if (U2) { U2[n * 2] = uv[i * 2]; U2[n * 2 + 1] = uv[i * 2 + 1]; }
          n++;
        }
        idx[ni++] = map[i];
      }
      if (outT[k + 3]) tailOut += 3;
      if ((PT[ni / 3 - 1] = outT[k + 4])) anyPaint = 1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P2.slice(0, n * 3), 3));
    if (N2) g.setAttribute('normal', new THREE.BufferAttribute(N2.slice(0, n * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(C2.slice(0, n * 3), 3));
    if (U2) g.setAttribute('uv', new THREE.BufferAttribute(U2.slice(0, n * 2), 2));
    g.setIndex(new THREE.BufferAttribute(n > 65535 ? idx.slice(0, ni) : Uint16Array.from(idx.subarray(0, ni)), 1));
    if (!N2) g.computeVertexNormals();
    if (geo.userData.tail) g.userData.tail = tailOut;
    if (st.inPaint) g.userData.camo = true;
    if (anyPaint) g.userData.paintTri = PT.slice(0, ni / 3);
    return g;
  }
  // camoSplit(geo, S, cls, flags): a cut piece as pieces [geo, kind, cls, flags] for skin S: on a camouflage skin its paint
  // triangles (userData.paintTri, else all of a camo piece's) in a shipCamo geometry and the rest (a white number, a black
  // boot-top cut into a camouflaged hull) in a shipVC one, each keeping the triangles' order and its share of the tail; on
  // any other skin the whole of it, shipVC
  function camoSplit(geo, S, cls = 'mid', flags = null) {
    const PT = geo.userData.paintTri, all = geo.userData.camo ? 1 : 0;
    if (!(S && S.camo)) return [[geo, 'shipVC', cls, flags]];
    if (!PT) return [[geo, all ? 'shipCamo' : 'shipVC', cls, flags]];
    const I = geo.index, nt = I.count / 3, tail = (geo.userData.tail | 0) / 3, out = [];
    for (const want of [1, 0]) {
      let has = false;
      for (let t = 0; t < nt && !has; t++) if (PT[t] === want) has = true;
      if (!has) continue;
      const A = geo.attributes, map = new Int32Array(A.position.count).fill(-1), keep = {}, idx = [];
      for (const k of Object.keys(A)) keep[k] = [];
      let tl = 0;
      for (let t = 0; t < nt; t++) {
        if (PT[t] !== want) continue;
        for (let q = 0; q < 3; q++) {
          const i = I.getX(t * 3 + q);
          if (map[i] < 0) { map[i] = keep.position.length / 3; for (const k of Object.keys(A)) for (let c = 0; c < A[k].itemSize; c++) keep[k].push(A[k].getComponent(i, c)); }
          idx.push(map[i]);
        }
        if (t >= nt - tail) tl += 3;
      }
      const g = new THREE.BufferGeometry(), n = keep.position.length / 3;
      for (const k of Object.keys(A)) g.setAttribute(k, new THREE.Float32BufferAttribute(keep[k], A[k].itemSize));
      g.setIndex(new THREE.BufferAttribute(new (n > 65535 ? Uint32Array : Uint16Array)(idx), 1));
      if (geo.userData.tail) g.userData.tail = tl;
      if (want) g.userData.camo = true;
      out.push([g, want ? 'shipCamo' : 'shipVC', cls, flags]);
    }
    return out;
  }

  // ---- far(d, skin, ctx): a part's T3 silhouette, in its own frame (a shipVC geometry, flat paint: no camouflage that
  // far; null for a part never seen there: inside a hull, or a FAR row's null). FAR rows are the packages' (by type, style,
  // shape): (d, S, ctx) => a BufferGeometry, { top: { h, rgb } } (the default box with its top h metres in rgb: a funnel's
  // black cap), or null. A row's geometry: indexed, with position, normal and linear vertex colours, in the part's frame,
  // drawn as shipVC (build it with SG(null) and take().vc, colours from SC; no camouflage); far() fills in what one lacks
  // (an index, normals, the skin's paint as its colour, a zero uv, runs: all of it mid), so every far geometry has the
  // same attributes and runs for a2's far merge. Cached per type, paint and context.
  const FAR = {}, fars = new Map();
  function farFix(g, S) {
    const n = g.attributes.position.count;
    if (!g.index) { const I = new (n > 65535 ? Uint32Array : Uint16Array)(n); for (let i = 0; i < n; i++) I[i] = i; g.setIndex(new THREE.BufferAttribute(I, 1)); }
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.color) { const c = S ? hexLin(S.base) : hexLin(SH_HAZE), a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set(c, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); }
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    if (!g.userData.runs) { const k = g.index.count; g.userData.runs = { midOnly: [0, 0], mid: [0, k], near: [k, 0], fine: [k, 0], tail: [k, 0], own: true }; }
    return g;
  }
  function far(d, skin, ctx) {
    if (!d || d.inner) return null;
    const s = d.ship ? shipSkin(skin, d) : cleanSkin(skin, d), C = ctxPick(d, ctx), key = d.type + '|' + (s || '') + '|' + C.key;
    if (fars.has(key)) return fars.get(key);
    const S = skinFor(s, d), f = d.ship ? lookUp(FAR, d) : null, r = typeof f === 'function' ? f(d, S, C.ctx) : undefined;
    let out = null;
    if (r && r.isBufferGeometry) out = farFix(r, S);
    else if (r !== null) {
      const g = SG(null), w = d.w / 2, h = d.h / 2, D = (d.depth || d.w) / 2, base = S ? hexLin(S.base) : hexLin(SH_HAZE), top = r && r.top && r.top.h > 0 ? Math.min(r.top.h, d.h) : 0;
      if (top) { g.box(-w, w, -h, h - top, -D, D, base, '+y'); g.box(-w, w, h - top, h, -D, D, r.top.rgb, '-y'); } else g.box(-w, w, -h, h, -D, D, base);
      out = g.take().vc;
      out.userData.runs = { midOnly: [0, 0], mid: [0, out.index.count], near: [out.index.count, 0], fine: [out.index.count, 0], tail: [out.index.count, 0], own: true };
    }
    fars.set(key, out);
    return out;
  }

  // ---- FIT: the fittings' library (§3.1, §3.2; thicknesses §3.1a). Each returns classed pieces [geo, kind, cls, flags] in
  // the caller's frame (part space, or the vessel's for dressing), built with SG. Common options: o.S (the SKINS entry:
  // painted fittings take its paint), o.at ([x, y, z]: where it stands: a deck fitting's foot, a wall fitting's foot or
  // middle on the wall's surface), o.yaw (a deck fitting's turn about +y: its local x), o.n (a wall fitting's outward
  // horizontal normal [nx, 0, nz]). A recessed fitting (porthole, windowBand) also returns pieces.hole = [{ proj, poly }]:
  // the opening, for the caller to cut out of its wall with cutColour(geo, [poly], null, proj).
  const FIT = {
    // a deck-edge rail: pts the foot line ([[x, y, z], ...] along the deck edge); o.h (1.0 m), o.n lifelines (3), o.step
    // (1.5 m between stanchions); stanchions 4-sided 6 cm, lifelines Ø 4 cm (fine)
    railRun(pts, o = {}) {
      const g = SG(o.S), h = o.h || 1.0, n = o.n || 3, step = o.step || 1.5, paint = SC.paint(o.S || null), st = [];
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[2] - a[2]), k = Math.max(1, Math.round(L / step));
        for (let j = i ? 1 : 0; j <= k; j++) st.push([a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k, a[2] + ((b[2] - a[2]) * j) / k, Math.atan2(-(b[2] - a[2]), b[0] - a[0])]);
      }
      for (const [x, y, z, yaw] of st) g.place([x, y, z], yaw).box(-0.03, 0.03, 0, h, -0.03, 0.03, paint, '-y').frame();
      for (let i = 0; i + 1 < pts.length; i++) for (let k = 1; k <= n; k++) { const a = pts[i], b = pts[i + 1], y = (h * k) / n - (k === n ? 0.05 : 0); g.cyl([a[0], a[1] + y, a[2]], [b[0], b[1] + y, b[2]], 0.02, 0.02, paint, { seg: 6, smooth: false, caps: [false, false] }); }
      return g.pieces(o.cls || 'fine');
    },
    // a hatch on a deck or roof (o.at its middle on the surface, o.yaw): its coaming 8 cm tall and lid (near), dogs (fine)
    hatch(w, d, o = {}) {
      const g = SG(o.S), paint = SC.paint(o.S || null), x = w / 2, z = d / 2;
      g.place(o.at || [0, 0, 0], o.yaw || 0).box(-x, x, 0, 0.08, -z, z, paint, '-y').box(-x + 0.03, x - 0.03, 0.08, 0.12, -z + 0.03, z - 0.03, SC.k(paint, 0.93), '-y');
      const out = g.pieces('near');
      g.place(o.at || [0, 0, 0], o.yaw || 0);
      for (const [u, s] of [[-x * 0.5, 1], [x * 0.5, 1], [-x * 0.5, -1], [x * 0.5, -1]]) g.box(u - 0.03, u + 0.03, 0.02, 0.08, s * z, s * (z + 0.04), SC.steelDark, s > 0 ? '-z' : '+z'); // (their tops flush with the coaming's: no step under 3 cm)
      return out.concat(g.pieces('fine'));
    },
    // a watertight door on a wall (o.at the middle of its foot on the wall's surface, o.n): its frame 6 cm proud and its
    // panel 3 cm (near), six dogs and a handle (fine)
    door(w, h, o = {}) {
      const g = SG(o.S), paint = SC.paint(o.S || null), x = w / 2, f = 0.07;
      g.wall(o.at || [0, 0, 0], o.n || [0, 0, 1]);
      g.box(-x, x, h - f, h, 0, 0.06, paint, '-z').box(-x, x, 0, f, 0, 0.06, paint, '-z').box(-x, -x + f, f, h - f, 0, 0.06, paint, '-z+y-y').box(x - f, x, f, h - f, 0, 0.06, paint, '-z+y-y');
      g.box(-x + f, x - f, f, h - f, 0, 0.03, SC.k(paint, 0.95), '-z+y-y+x-x');
      const out = g.pieces('near');
      g.wall(o.at || [0, 0, 0], o.n || [0, 0, 1]);
      for (const [u, v] of [[-x + f + 0.04, h * 0.2], [-x + f + 0.04, h * 0.5], [-x + f + 0.04, h * 0.8], [x - f - 0.04, h * 0.2], [x - f - 0.04, h * 0.5], [x - f - 0.04, h * 0.8]]) g.box(u - 0.02, u + 0.02, v - 0.04, v + 0.04, 0.03, 0.07, SC.steelDark, '-z');
      g.box(x - f - 0.22, x - f - 0.09, h * 0.5 - 0.02, h * 0.5 + 0.02, 0.03, 0.07, SC.steelDark, '-z'); // (its handle)
      return out.concat(g.pieces('fine'));
    },
    // a porthole Ø 2r (0.4 m) recessed 3 cm into a wall (o.at its middle on the wall's surface, o.n): the recess's sides
    // and its dark back (near); .hole: the opening to cut from the wall
    porthole(r = 0.2, o = {}) {
      const g = SG(o.S), at = o.at || [0, 0, 0], n = o.n || [0, 0, 1], seg = 12, side = SC.k(SC.paint(o.S || null), 0.9);
      g.wall(at, n);
      g.region();
      const A = [], B = [];
      for (let k = 0; k < seg; k++) { const t = (k / seg) * TAU, c = Math.cos(t), s = Math.sin(t); A.push(g.v([r * c, r * s, 0], [-c, -s, 0], side)); B.push(g.v([r * c, r * s, -0.03], [-c, -s, 0], side)); }
      for (let k = 0; k < seg; k++) { const k1 = (k + 1) % seg, t = ((k + 0.5) / seg) * TAU, c = -Math.cos(t), s = -Math.sin(t); g.tw(A[k], B[k], B[k1], [c, s, 0]); g.tw(A[k], B[k1], A[k1], [c, s, 0]); }
      g.region();
      const C = []; for (let k = 0; k < seg; k++) { const t = (k / seg) * TAU; C.push(g.v([r * Math.cos(t), r * Math.sin(t), -0.03], [0, 0, 1], SC.winBack)); }
      for (let k = 1; k + 1 < seg; k++) g.tw(C[0], C[k], C[k + 1], [0, 0, 1]);
      const out = g.pieces('near');
      out.hole = [fitHole(at, n, Array.from({ length: seg }, (_, k) => { const t = (k / seg) * TAU; return [r * Math.cos(t), r * Math.sin(t)]; }))];
      return out;
    },
    // a band of windows in a wall: pts [[u0, v0], [u1, v1]] its corners in the wall's frame (o.at the frame's origin on the
    // wall's surface, o.n), o.depth (5 cm) its recess, o.panes (4); the recess's sides and dark back (mid: it reads at every
    // tier), glass 3 cm in front of the back (near, glass), mullions between the panes (near); o.visor (m, default 0): a
    // sun visor above it, as far out (mid; keep it inside the part's box). .hole: the band, to cut from the wall
    windowBand(pts, o = {}) {
      const g = SG(o.S), at = o.at || [0, 0, 0], n = o.n || [0, 0, 1], dp = Math.max(0.05, o.depth || 0.05), np = Math.max(1, o.panes || 4), paint = SC.paint(o.S || null);
      const [u0, v0] = pts[0], [u1, v1] = pts[1];
      g.wall(at, n);
      g.quad([u0, v0, 0], [u0, v0, -dp], [u0, v1, -dp], [u0, v1, 0], SC.k(paint, 0.85)).quad([u1, v0, 0], [u1, v1, 0], [u1, v1, -dp], [u1, v0, -dp], SC.k(paint, 0.85));
      g.quad([u0, v0, 0], [u1, v0, 0], [u1, v0, -dp], [u0, v0, -dp], SC.k(paint, 0.8)).quad([u0, v1, 0], [u0, v1, -dp], [u1, v1, -dp], [u1, v1, 0], SC.k(paint, 0.7));
      g.quad([u0, v0, -dp], [u1, v0, -dp], [u1, v1, -dp], [u0, v1, -dp], SC.winBack);
      if (o.visor > 0) g.box(u0 - 0.1, u1 + 0.1, v1 + 0.04, v1 + 0.1, 0, o.visor, paint, '-z');
      const out = g.pieces('mid');
      g.wall(at, n);
      const W = (u1 - u0) / np, m = 0.03;
      for (let k = 1; k < np; k++) g.box(u0 + k * W - m, u0 + k * W + m, v0, v1, -dp, 0, SC.k(paint, 0.8), '-z'); // (flush with the wall's face: no step under 3 cm)
      out.push(...g.pieces('near'));
      g.wall(at, n);
      for (let k = 0; k < np; k++) g.quad([u0 + k * W + (k ? m : 0), v0, 0.03 - dp], [u0 + (k + 1) * W - (k + 1 < np ? m : 0), v0, 0.03 - dp], [u0 + (k + 1) * W - (k + 1 < np ? m : 0), v1, 0.03 - dp], [u0 + k * W + (k ? m : 0), v1, 0.03 - dp], SC.white);
      out.push(...g.pieces('near', null, 'glass'));
      out.hole = [fitHole(at, n, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]])];
      return out;
    },
    // a ladder h tall (o.at its foot, on the deck at the wall's foot; o.n the wall's outward normal: it stands 0.15 m off
    // it; o.to: its top, for an inclined one between levels, h then unused; o.w its width, 0.45 m): two stringers Ø 5 cm and
    // rungs Ø 4 cm every 0.3 m (fine)
    ladder(h, o = {}) {
      const g = SG(o.S), paint = SC.paint(o.S || null), at = o.at || [0, 0, 0], n = unit3(o.n || [0, 0, 1]), w = (o.w || 0.45) / 2, off = o.to ? 0 : 0.15;
      const side = [n[2], 0, -n[0]], a = [at[0] + n[0] * off, at[1], at[2] + n[2] * off], c = o.to ? o.to : [a[0], a[1] + h, a[2]], L = Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]), k = Math.max(1, Math.floor(L / 0.3));
      for (const s of [-1, 1]) g.rod([a[0] + side[0] * w * s, a[1], a[2] + side[2] * w * s], [c[0] + side[0] * w * s, c[1], c[2] + side[2] * w * s], 0.025, paint, 6);
      for (let i = 1; i <= k; i++) { const t = (i * 0.3) / L; if (i * 0.3 > L - 0.12) break; // (the top rung under the stringers' tops)
        const p = [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t, a[2] + (c[2] - a[2]) * t]; g.cyl([p[0] - side[0] * w, p[1], p[2] - side[2] * w], [p[0] + side[0] * w, p[1], p[2] + side[2] * w], 0.02, 0.02, paint, { seg: 6, smooth: false, caps: [false, false] }); } // (a rung's ends inside the stringers: no caps)
      return g.pieces('fine');
    },
    // a vent (near): 'mushroom' (on a deck: a stalk and its cap), 'gooseneck' (a pipe turned down), 'louvre' (a box on a
    // wall, o.w × o.h (0.8 × 0.6 m), its slats 4 cm proud; o.n)
    vent(kind, o = {}) {
      const g = SG(o.S), paint = SC.paint(o.S || null), at = o.at || [0, 0, 0];
      if (kind === 'louvre') {
        const w = (o.w || 0.8) / 2, h = o.h || 0.6;
        g.wall(at, o.n || [0, 0, 1]).box(-w, w, 0, h, 0, 0.12, SC.k(paint, 0.95), '-z');
        for (let y = 0.08; y < h - 0.05; y += 0.12) g.box(-w + 0.05, w - 0.05, y, y + 0.04, 0.12, 0.16, SC.k(paint, 0.85), '-z');
      } else if (kind === 'gooseneck') { // (an inverted J of square pipe 0.16 m: up, across and down, every hidden face left out)
        g.place(at, o.yaw || 0).box(-0.08, 0.08, 0, 0.6, -0.08, 0.08, paint, '-y+y').box(-0.08, 0.36, 0.6, 0.76, -0.08, 0.08, paint, '').box(0.2, 0.36, 0.4, 0.6, -0.08, 0.08, paint, '+y');
      } else g.place(at, o.yaw || 0).cyl([0, 0, 0], [0, 0.45, 0], 0.12, 0.12, paint, { seg: 10, caps: [false, false] }).lathe([[0.27, 0.45], [0.27, 0.55], [0.18, 0.64], [0.001, 0.68]], paint, { seg: 14 });
      return g.pieces('near');
    },
    // a navigation light (fine): colour 'red', 'green', 'white' (or an rgb); a dark housing and its lens on its +x face
    navLight(colour, o = {}) {
      const g = SG(null), c = Array.isArray(colour) ? colour : colour === 'red' ? SC.navRed : colour === 'green' ? SC.navGreen : SC.lamp;
      g.place(o.at || [0, 0, 0], o.yaw || 0).box(-0.08, 0.06, 0, 0.18, -0.07, 0.07, SC.steelDark, '-y').box(0.06, 0.1, 0.03, 0.15, -0.07, 0.07, c, '-x'); // (the lens flush with the housing's sides, 3 cm under its top)
      return g.pieces('fine');
    },
    // a whip antenna (fine, tall: never picked or hit, never casting, allowed above a box): len (4-6 m, at most 6), Ø 5 cm
    // at its foot to 3 cm at its tip, six-sided
    whip(len, o = {}) {
      const g = SG(null), at = o.at || [0, 0, 0], L = Math.min(6, len || 5);
      g.cyl(at, [at[0], at[1] + L, at[2]], 0.025, 0.015, o.rgb || SC.white, { seg: 6, smooth: false });
      return g.pieces('fine', { tall: true });
    },
    // a searchlight (near): r its drum's radius (0.25 m); a pedestal, a yoke and the drum, its lens on the drum's +x end
    searchlight(r = 0.25, o = {}) {
      const g = SG(o.S), paint = SC.paint(o.S || null), yc = 0.62 + r, yoke = SC.k(paint, 0.9);
      g.place(o.at || [0, 0, 0], o.yaw || 0).cyl([0, 0, 0], [0, 0.55, 0], 0.06, 0.06, paint, { seg: 8, caps: [false, false] }).box(-0.06, 0.06, 0.55, 0.6, -r - 0.07, r + 0.07, yoke, '-y');
      for (const s of [-1, 1]) g.box(-0.06, 0.06, 0.6, yc + 0.06, s * (r + 0.01), s * (r + 0.07), yoke, '-y'); // (its arms flush with the yoke's foot)
      g.cyl([0, yc, -r - 0.01], [0, yc, r + 0.01], 0.03, 0.03, SC.steelDark, { seg: 8, caps: [false, false] }); // (its trunnions)
      g.cyl([-r * 0.8, yc, 0], [r * 0.6, yc, 0], r, r, paint, { seg: 12 }).cyl([r * 0.6, yc, 0], [r * 0.6 + 0.04, yc, 0], r * 0.82, r * 0.82, SC.lamp, { seg: 12, caps: [false, true] });
      return g.pieces('near');
    },
    // a life-raft canister in its cradle (mid; its straps fine): o.at its middle, o.yaw its axis; white, an orange band
    raft(o = {}) {
      const g = SG(null), at = o.at || [0, 0, 0], r = 0.3, L = 0.75;
      g.place(at, o.yaw || 0);
      g.cyl([-L, 0, 0], [-0.12, 0, 0], r, r, SC.white, { seg: 12, caps: [true, false] }).cyl([-0.12, 0, 0], [0.12, 0, 0], r, r, SC.orange, { seg: 12, caps: [false, false] }).cyl([0.12, 0, 0], [L, 0, 0], r, r, SC.white, { seg: 12, caps: [false, true] });
      for (const x of [-0.45, 0.45]) g.box(x - 0.05, x + 0.05, -r - 0.08, -r * 0.55, -r * 0.75, r * 0.75, SC.steelDark);
      const out = g.pieces('mid');
      g.place(at, o.yaw || 0);
      for (const x of [-0.3, 0.3]) g.cyl([x - 0.025, 0, 0], [x + 0.025, 0, 0], r + 0.035, r + 0.035, SC.steelDark, { seg: 12 }); // (3.4 cm proud: relief of 3 cm at least)
      return out.concat(g.pieces('fine'));
    },
    // double bitts (near): a base plate and two posts Ø 0.28 m, 0.45 m tall, 0.6 m apart along its yaw, capped
    bitts(o = {}) {
      const g = SG(null);
      g.place(o.at || [0, 0, 0], o.yaw || 0).box(-0.55, 0.55, 0, 0.06, -0.22, 0.22, SC.steelDark, '-y');
      for (const x of [-0.3, 0.3]) g.cyl([x, 0.06, 0], [x, 0.45, 0], 0.14, 0.14, SC.steelDark, { seg: 12, caps: [false, false] }).cyl([x, 0.45, 0], [x, 0.5, 0], 0.18, 0.18, SC.steelDark, { seg: 12 });
      return g.pieces('near');
    },
    // a closed fairlead (near): a frame round an opening, on the deck edge (o.yaw: its opening along the local x)
    chock(o = {}) {
      const g = SG(null);
      g.place(o.at || [0, 0, 0], o.yaw || 0).box(-0.1, 0.1, 0, 0.3, -0.3, -0.18, SC.steelDark, '-y').box(-0.1, 0.1, 0, 0.3, 0.18, 0.3, SC.steelDark, '-y').box(-0.1, 0.1, 0.24, 0.3, -0.18, 0.18, SC.steelDark, '+z-z').box(-0.1, 0.1, 0, 0.06, -0.18, 0.18, SC.steelDark, '-y+z-z');
      return g.pieces('near');
    },
    // a cleat (fine): a base and a horn bar 0.35 m long
    cleat(o = {}) {
      const g = SG(null);
      g.place(o.at || [0, 0, 0], o.yaw || 0).box(-0.08, 0.08, 0, 0.06, -0.04, 0.04, SC.steelDark, '-y').box(-0.175, 0.175, 0.06, 0.11, -0.04, 0.04, SC.steelDark); // (the horn as wide as its base: no step under 3 cm)
      return g.pieces('fine');
    },
  };
  // an opening in a wall (wall frame at O, outward normal n; pts [[u, v]] in it) as cutColour wants it
  function fitHole(O, n, pts) {
    const w = unit3([n[0], 0, n[2]]), U = [w[2], 0, -w[0]], side = Math.abs(w[2]) >= Math.abs(w[0]);
    const poly = pts.map(([u, v]) => { const x = O[0] + u * U[0], y = O[1] + v, z = O[2] + u * U[2]; return side ? [x, y] : [z, y]; });
    return { proj: side ? (w[2] > 0 ? 'side+' : 'side-') : w[0] > 0 ? 'end+' : 'end-', poly };
  }

  // ---- walkModel(m, fn): every piece of a model at rest, fn(geo, kind, flags, M) with M (THREE.Matrix4) its node's place
  // in the part's frame (subs at their pos and rot, as instance() puts them). coverage(d, ctx, skin): a building's box
  // faces covered by its drawn surface (§3.1a "Hits"): for its walls and roof (fore +x, aft -x, port -z, stbd +z, top +y:
  // the part's own frame), on a 0.25 m raster, the share of cells whose nearest surface inward of the T2 set (the midOnly
  // and mid runs; tall rods left out) lies within 0.5 m of the face (cover), the deepest a cell's surface lies past that
  // where that surface faces the face (recess, m: the back of a pocket, a boat bay's 2.2 m; 0 when none), the share of
  // cells that meet nothing or only a surface seen edge-on, a wall leaning in or a funnel's taper (open: within the 15 %
  // the cover leaves, never a recess), and the top of that surface (roof, m, against the box top d.h / 2).
  function walkModel(m, fn, M0) {
    const M = M0 || new THREE.Matrix4();
    for (const [g, k, fl] of m.pieces) fn(g, k, fl || null, M);
    for (const s of m.subs) {
      const L = new THREE.Matrix4().compose(new THREE.Vector3(...(s.pos || [0, 0, 0])), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(s.rot || [0, 0, 0]))), new THREE.Vector3(1, 1, 1));
      walkModel(s, fn, new THREE.Matrix4().multiplyMatrices(M, L));
    }
  }
  function coverage(d, ctx, skin) {
    const m = model(d, false, skin, ctx), T = [], v = new THREE.Vector3();
    let roof = -Infinity;
    walkModel(m, (g, k, fl, M) => {
      if (fl && fl.tall) return;
      const R = g.userData.runs || { midOnly: [0, 0], mid: [0, g.index ? g.index.count : g.attributes.position.count] }, [s, c] = runSpan(R, 'midOnly', 'mid'), P = g.attributes.position, I = g.index;
      for (let j = s; j + 2 < s + c; j += 3) {
        const t = [];
        for (let q = 0; q < 3; q++) { v.fromBufferAttribute(P, I ? I.getX(j + q) : j + q).applyMatrix4(M); t.push(v.x, v.y, v.z); roof = Math.max(roof, v.y); }
        T.push(t);
      }
    });
    const D = d.depth || d.w, B = [[-d.w / 2, d.w / 2], [-d.h / 2, d.h / 2], [-D / 2, D / 2]], out = { roof, top0: d.h / 2 };
    for (const [name, ax, s] of [['fore', 0, 1], ['aft', 0, -1], ['port', 2, -1], ['stbd', 2, 1], ['top', 1, 1]]) {
      const [a, b] = [0, 1, 2].filter((k) => k !== ax), F = B[ax][s > 0 ? 1 : 0], st = 0.25;
      const nu = Math.max(1, Math.round((B[a][1] - B[a][0]) / st)), nv = Math.max(1, Math.round((B[b][1] - B[b][0]) / st)), du = (B[a][1] - B[a][0]) / nu, dv = (B[b][1] - B[b][0]) / nv;
      const best = new Float64Array(nu * nv).fill(Infinity), facing = new Uint8Array(nu * nv);
      for (const t of T) {
        const u = [t[a], t[3 + a], t[6 + a]], w = [t[b], t[3 + b], t[6 + b]], z = [t[ax], t[3 + ax], t[6 + ax]];
        const den = (w[1] - w[2]) * (u[0] - u[2]) + (u[2] - u[1]) * (w[0] - w[2]);
        if (Math.abs(den) < 1e-12) continue; // (edge on to the face: seen as nothing from it)
        // (whether it faces the face: its normal within 60° of the face's axis; a steeper one is a wall seen edge-on)
        const e1 = [t[3] - t[0], t[4] - t[1], t[5] - t[2]], e2 = [t[6] - t[0], t[7] - t[1], t[8] - t[2]], nn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], faces = Math.abs(nn[ax]) >= 0.5 * Math.hypot(nn[0], nn[1], nn[2]) ? 1 : 0;
        const i0 = Math.max(0, Math.floor((Math.min(...u) - B[a][0]) / du - 0.5)), i1 = Math.min(nu - 1, Math.ceil((Math.max(...u) - B[a][0]) / du - 0.5));
        const j0 = Math.max(0, Math.floor((Math.min(...w) - B[b][0]) / dv - 0.5)), j1 = Math.min(nv - 1, Math.ceil((Math.max(...w) - B[b][0]) / dv - 0.5));
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
          const pu = B[a][0] + (i + 0.5) * du, pw = B[b][0] + (j + 0.5) * dv;
          const l0 = ((w[1] - w[2]) * (pu - u[2]) + (u[2] - u[1]) * (pw - w[2])) / den, l1 = ((w[2] - w[0]) * (pu - u[2]) + (u[0] - u[2]) * (pw - w[2])) / den, l2 = 1 - l0 - l1;
          if (l0 < -1e-9 || l1 < -1e-9 || l2 < -1e-9) continue;
          const depth = Math.max(0, s > 0 ? F - (l0 * z[0] + l1 * z[1] + l2 * z[2]) : l0 * z[0] + l1 * z[1] + l2 * z[2] - F);
          if (depth < best[i * nv + j]) { best[i * nv + j] = depth; facing[i * nv + j] = faces; }
        }
      }
      let cov = 0, rec = 0, open = 0;
      for (let k = 0; k < best.length; k++) { const x = best[k]; if (x <= 0.5) cov++; else if (x < Infinity && facing[k]) rec = Math.max(rec, x); else open++; }
      out[name] = { cover: cov / best.length, recess: rec, open: open / best.length };
    }
    return out;
  }

  // ---- dressing: what shipDress and superDress hang on a rig. dressRig(vm, rig, pieces): pieces [geo, kind, cls, flags]
  // in the vessel group's frame (part space), merged per kind and flags with their runs (as a model's are), in rig.dress (a
  // Group in vm.group, as rig.pylons is) under the rig's own materials, so paint, char, tint, see-through and glow reach it
  // (a camouflage laid on in the vessel's frame, not shifted by the part's place). The geometries are the dressing's own:
  // dropDress frees them, and so do freeRig, prune, bake and dispose with the rig. Never picked; the bake walks it.
  function dressRig(vm, rig, pieces) {
    if (!pieces || !pieces.length) return null;
    const n = shipNode(pieces.map((e) => [e[0], e[1], e[2] || 'mid', e[3] || null]), { pieces: [], subs: [] });
    let G = rig.dress;
    if (!G) { G = rig.dress = new THREE.Group(); G.userData.part = rig.part; G.userData.dress = true; vm.group.add(G); rig.dressMeshes = []; }
    const m0 = rig.matList.find((q) => q.isMeshStandardMaterial);
    for (const [g, kind, fl] of n.pieces) {
      const key = kind === 'shipCamo' ? 'shipCamo@vessel' : kind;
      let m = rig.mats[key];
      if (!m) {
        m = rig.mats[key] = makeMat(kind, rig.part.def, rig.part.flip, rig.part.skin, kind === 'shipCamo' ? null : rig.part);
        if (m0 && m.isMeshStandardMaterial) { m.emissive.copy(m0.emissive); m.emissiveIntensity = m0.emissiveIntensity; }
        if (rig.charred && m.isMeshStandardMaterial) { m.userData.env0 = m.envMapIntensity; m.userData.c0.multiplyScalar(0.35); m.color.copy(m.userData.c0); m.envMapIntensity = 0.2; }
        rig.matList.push(m);
      }
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = !rig.small; mesh.receiveShadow = true; mesh.raycast = noop;
      mesh.userData.part = rig.part; mesh.userData.dress = true; mesh.userData.kind = kind;
      shipMesh(mesh, g.userData.runs, fl);
      rig.dressMeshes.push(mesh);
      G.add(mesh);
    }
    fade(rig);
    if (rig.xray) shipXray(rig, true);
    return G;
  }
  function dropDress(rig) {
    if (!rig.dress) return;
    rig.dress.removeFromParent();
    rig.dress.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    rig.dress = null; rig.dressMeshes = null;
  }

  // ------------------------------------------------------------------ the ships update's hulls and kit [WP2]
  // A hull segment's loft (parts.js shullOf: the very rings that are its 2D outline, its clash shape, where it is hit and
  // what floats): two triangles per ring edge between neighbouring rings, the deck the ring's top edge, each end closed by
  // a fan (a transom or the stem's last section; a joint's end too, so the hull is a closed solid and the flat water
  // never shows inside it). Normals smooth round the bilge and along the hull, hard at a chine, the keel of a V and the
  // deck edge (a ring corner turning more than 40°: parts.js's SHULL_CREASE). Coloured by height against the design
  // waterline, the triangles cut at the boot-top's edges so its bands are sharp: the paint above, the boot-top black round
  // the waterline, antifouling red under it, the deck in deck grey.
  // [WP16b] rust that runs: a colour that fades from mix m (of SC.rust) at height y0 to none len below it, worked out a
  // vertex at a time by the hull's paintRec (its piece's own colour stays col: camouflage and shading as before); the
  // runs under a hawse pipe as fractions of its rust's half-width (RUST_X, edges) and [run, length × 1.6k] (RUST_RUNS:
  // the strips between them that rust, the others clean plate)
  const rustFade = (col, m, y0, len) => { const c = SC.k(col, 1); c.fade = [m, y0, Math.max(0.05, len)]; return c; };
  const RUST_X = [-0.85, -0.5, -0.25, 0.2, 0.45, 0.9], RUST_RUNS = [[0, 0.55], [2, 1], [4, 0.7]];
  // [WP16b] Two lofts over these very triangles (WP16 §4), never drawn together (the contract's midOnly and near): the
  // plain one (midOnly: T2's, the shadow's: the bands, a paint's stripe) and the near one (T1 up), each triangle cut by
  // single lines into its plates (tone steps, no seam geometry): strakes along the sheer (1.6 m apart on an X, 1.2 on an
  // L, 1.1 on an M) and frames (4 m; 2 on an M and smaller), the knuckle on an X bow and a flared M's, streaks under the
  // scuppers, rust fans under the hawse pipes, a salt bloom over the boot-top at the bow, the deck's non-skid fields and
  // its lighter waterway, an M's stern gate; a stealth hull's panels instead (straight lines, no rust, crisp facets). Each
  // plate its own tone (±3 %); a flared hull's topsides' normals bent from upright at the waterline to their tilt at the
  // deck edge (light falls on a flare as on a ship's, not as on a roof); a joint's end in the colours and normals of the
  // side behind it. The near loft's label regions (the triangles under her number, a bow's sides, and under her name, a
  // transom) last in its index (geo.userData.tail: labelPatch cuts the glyphs into copies of them). Every vertex lies on
  // shullTris' own triangles; a line meets a shared edge at the same point from both sides (worked out from the edge's
  // own ends), and a point one side has is put into the other's edge (no T-junction, no crack).
  // shipHullGeo(d, S[, { near, stealth }]): the loft as steps (drain it, or yield* it), a geometry with an index, colours,
  // uv (the camouflage's, in metres), userData.paintTri (camoSplit's) and, near, userData.tail.
  function shipHullGeo(d, S) {
    const TR = shullTris(d), o = arguments[2] || {}; // ([WP8] the hit triangles: what is drawn is what is hit)
    return hullLoftSteps(d, S, TR, !!o.near, !!o.stealth, !!o.tail);
  }
  // [WP16b] The cut (every triangle's pieces, mended and ear-clipped, their normals and uv) depends on the hull, the loft,
  // the stealth style and whether a stripe's lines cut it, never on the paint: kept per key (HL_GEO, the newest 32), so a
  // second paint of a hull, and every label patch of it, only colours its pieces again. The work runs in plain functions
  // (hullLoftCtx's), a batch of triangles a step: the same code as a generator's body ran about three times slower.
  const HL_EPS = 1e-9, HL_CANON = new WeakMap(), HL_GEO = new Map(), HL_B = 96, HL_C = 16, HL_P = 300; // (HL_C: the triangles cut between looks at the clock; HL_P: the pieces painted a step)
  const hlKey = (d, S, near, stealth) => d.type + '|' + (near ? 'n' : 'f') + (stealth ? 's' : '') + (!(S && S.camo) && S && S.band ? 'b' : '');
  // shipHullGeo's steps: the cut (or the kept one), coloured for S; o.tail: the near loft's label tail alone (its own
  // vertices; labelPatch's)
  function* hullLoftSteps(d, S, TR, near, stealth, tail) {
    const K = hlKey(d, S, near, stealth), X = hullLoftCtx(d, S, TR, near, stealth);
    let rec = HL_GEO.get(K);
    if (!rec || rec.TR !== TR) {
      // (a few triangles at a time, a step ending when the job's slice clock says (a2's slDue) or HL_B triangles are done:
      // a fixed count ran 4-7 ms a step on a cold page)
      const nt = TR.code.length;
      let w = 0;
      yield; X.prep(); yield;
      for (let f = 0; f < nt; f += HL_C) { X.cut(f, Math.min(nt, f + HL_C)); if ((w += HL_C) >= HL_B || slDue()) { w = 0; yield; } }
      yield; X.mend(); yield;
      for (const pass of near ? [0, 1] : [0]) for (let f = 0; f < nt; f += HL_C) { X.out(pass, f, Math.min(nt, f + HL_C)); if ((w += HL_C) >= HL_B || slDue()) { w = 0; yield; } }
      rec = X.rec();
    }
    else yield; // (the context worked out a step, its paint the next)
    HL_GEO.delete(K); HL_GEO.set(K, rec);
    while (HL_GEO.size > 32) HL_GEO.delete(HL_GEO.keys().next().value);
    return yield* X.geo(rec, tail);
  }
  function hullLoftCtx(d, S, TR, near, stealth) {
    const H = shullOf(d), R = H.rings, nr = R.length, D = shHullDress(d), bt = shullBand(d), lo = H.wl - bt / 2, hi = H.wl + bt / 2, camo = !!(S && S.camo);
    const pos = TR.pos, nt = TR.code.length, xs = TR.xs, C = D.cut, cls = d.shull.cls === 'C' ? 'X' : d.shull.cls; // ([C1] a carrier's hull dressed as a destroyer's, bigger)
    const paint = SC.paint(S), SP = !camo && S && S.band ? shStripe(d) : null, bandC = SP ? S.band.map((c) => hexLin(c)) : null;
    // a landing craft's ramp read on her fore end plate (its frame, its panels between four stiffeners), and a flying boat's step (its face
    // between the two rings that make it, and the side over it to the boot-top, dark as the 2D art's)
    const RP = near && d.shull.ends && d.shull.ends.fore === 'ramp' ? (() => { const q = shRampLay(d); q.ribs = [1, 2, 3, 4].map((i) => q.y + (q.h * i) / 5); return q; })() : null;
    const STEP = near && cls === 'one' && d.shull.step != null ? (() => { let a = -Infinity, b = Infinity; for (let i = 0; i + 1 < R.length; i++) if (R[i].x <= d.shull.step && R[i + 1].x >= d.shull.step) { a = R[i].x; b = R[i + 1].x; } return b - a < 0.5 ? [a, b] : null; })() : null;
    let ytop = -Infinity, ybot = Infinity;
    for (const r of R) { ytop = Math.max(ytop, r.yd); ybot = Math.min(ybot, r.yk); }
    // the triangles' groups: 0 deck, 1 side, 2 bottom, 3 the aft end's plate, 4 the fore end's, 5 a joint's end; slabs
    const grp = new Int8Array(nt), slabOf = new Int32Array(nt);
    for (let i = 0; i + 1 < nr; i++) for (let f = TR.slab[2 * i]; f < TR.slab[2 * i + 1]; f++) { slabOf[f] = i; grp[f] = TR.code[f] === -6 ? 0 : TR.code[f] === -8 ? 2 : 1; }
    TR.cap.forEach(([a, b], e) => { for (let f = a; f < b; f++) { slabOf[f] = e ? nr - 2 : 0; grp[f] = TR.code[f] === -9 ? 5 : e ? 4 : 3; } });
    // along a slab: the deck edge's height and half-breadth (exact at its rings: a line meets a ring's edge where the slab
    // on either side has it)
    const lerpS = (i, x, a, b) => { const t = (x - xs[i]) / (xs[i + 1] - xs[i]); return t <= 0 ? a : t >= 1 ? b : a + (b - a) * t; };
    const ydAt = (x, i) => lerpS(i, x, R[i].yd, R[i + 1].yd), bdAt = (x, i) => lerpS(i, x, R[i].bd, R[i + 1].bd);
    // the lines: { t: 'x' | 'y' | 'z' | 'g' (depth under the sheer) | 'm' (s·z − the deck edge's half-breadth) | 'l'
    // (a x + b y), c }; each group's, and the local ones a triangle takes when its box meets theirs
    const LT = { x: 0, y: 1, z: 2, g: 3, m: 4, l: 5 };
    const ev = (L, p, i) => { const t = L.n; return t < 3 ? p[t] : t === 3 ? ydAt(p[0], i) - p[1] : t === 4 ? L.s * p[2] - bdAt(p[0], i) : L.a * p[0] + L.b * p[1]; };
    const lines = [[], [], [], [], [], []], local = [];
    for (const c of [lo, hi]) for (const g of [1, 2, 3, 4, 5]) lines[g].push({ t: 'y', c });
    const bands = SP ? (near ? SP.bands : SP.bands.slice(0, 1)) : null; // (the thin band only near: the far loft within 1.4 k)
    // (a stripe's edges only over the boot-top, where it is painted: a triangle wholly under it is never cut by them)
    if (SP) for (const [c0, c1] of bands) for (const c of [c0, c1]) for (const g of [1, 3, 4, 5]) local.push({ g, L: { t: 'l', a: 1, b: -SP.k, c }, box: [c + SP.k * hi - 0.05, c + SP.k * ytop + 0.05, hi - 0.05, ytop + 0.05] });
    const frames = [], fsp = stealth ? 3 : C.frame, x0 = H.x0, KX0 = d.shull.ends && d.shull.ends.aft === 'joint' && xs.length > 2 ? xs[1] : -Infinity; // (KX0: where a bow's knuckle starts, the first ring forward of her joint)
    if (near) {
      for (let x = Math.ceil((x0 + 0.3) / fsp) * fsp; x < H.x1 - 0.3; x += fsp) frames.push(x);
      for (const x of frames) lines[1].push({ t: 'x', c: x, plate: true });
      if (stealth) { for (let y = hi + 1.4; y < ytop - 0.3; y += 1.4) for (const g of [1, 3, 4]) lines[g].push({ t: 'y', c: y }); }
      else {
        // (a strake deeper than her joint's freeboard over the boot-top allows (a bow whose deck rises forward) only clear of
        // the slab at a joint: the segment joined there stops a strake short, and a point on the joint's edge that she lacks
        // opened a crack along it)
        const JE = d.shull.ends || {}, JF = Math.min(JE.aft === 'joint' ? R[0].yd - hi : Infinity, JE.fore === 'joint' ? R[nr - 1].yd - hi : Infinity), KX1 = JE.fore === 'joint' && xs.length > 2 ? xs[xs.length - 2] : Infinity;
        if (C.strake) for (let k = 1; k < 12; k++) { const c = k * C.strake; if (ytop - c < hi + 0.3) break; if (c > JF - 0.3 - 1e-6) local.push({ g: 1, L: { t: 'g', c, plate: true }, box: [KX0, KX1, -Infinity, Infinity] }); else lines[1].push({ t: 'g', c, plate: true }); }
        if (C.knuckle && !SP) local.push({ g: 1, L: { t: 'g', c: C.knuckle }, box: [KX0, Infinity, -Infinity, Infinity] }); // (not under a patrol's stripes: their bands cut her bow instead, and her knuckle's 3.5 % lift is lost on near-white paint; a patrol boat's bow within its 2.2 k. Never in the slab at a joint: a point on her joint's edge that the hull joined to her lacks opened a crack along it)
        for (const xs0 of C.scuppers) { const B = [xs0 - 0.15, xs0 + 0.15]; for (const c of B) local.push({ g: 1, L: { t: 'x', c }, box: [B[0], B[1], -Infinity, Infinity] }); local.push({ g: 1, L: { t: 'g', c: C.streak }, box: [B[0], B[1], -Infinity, Infinity] }); }
        // (the rust under a hawse pipe: narrow runs of their own lengths, each fading down its length, with clean plate
        // between: RUST_RUNS; their edges, tops and each run's foot cut, the pipe's own lip over their tops)
        for (const r of C.rust) { const h = 1.6 * D.k, w = r.r, xs = RUST_X.map((f) => r.x + f * w); for (const c of xs) local.push({ g: 1, L: { t: 'x', c }, box: [c - 0.05, c + 0.05, r.y - h - 0.05, r.y + 0.05] }); local.push({ g: 1, L: { t: 'y', c: r.y }, box: [xs[0] - 0.05, xs[xs.length - 1] + 0.05, r.y - 0.05, r.y + 0.05] }); for (const [i0, f] of RUST_RUNS) local.push({ g: 1, L: { t: 'y', c: r.y - f * h }, box: [xs[i0] - 0.05, xs[i0 + 1] + 0.05, r.y - f * h - 0.05, r.y - f * h + 0.05] }); }
        if (d.shull.ends && d.shull.ends.fore === 'closed' && (cls === 'X' || cls === 'L')) local.push({ g: 1, L: { t: 'y', c: hi + 0.3 }, box: [(x0 + H.x1) / 2, Infinity, -Infinity, Infinity] });
      }
      const m = cls === 'X' ? 0.7 : cls === 'L' ? 0.6 : 0.5;
      if (cls !== 'one') for (const s of [-1, 1]) lines[0].push({ t: 'm', s, c: -m }); // (a landing craft's well deck has no waterway: its edge lies under her walkway, and her ramp's frame and stiffeners keep her within 1.5 k)
      if (cls !== 'one') for (const x of frames) for (const c of [x - 0.3, x + 0.3]) lines[0].push({ t: 'x', c }); // (a small craft's deck: no frame bands, within 1.5 k)
      const T = D.transom;
      if (T && T.gate && !stealth) { for (const c of [-T.gate.z, T.gate.z]) lines[3].push({ t: 'z', c }); for (const c of [T.gate.y0, T.gate.y1]) lines[3].push({ t: 'y', c }); }
      if (RP) { for (const c of [-RP.z + 0.12, RP.z - 0.12]) lines[4].push({ t: 'z', c }); lines[4].push({ t: 'y', c: RP.y + RP.h - 0.12 }); for (const c of RP.ribs) lines[4].push({ t: 'y', c }); }
    }
    for (const L of lines.flat().concat(local.map((l) => l.L))) L.n = LT[L.t];
    const tailLines = lines.map((Ls) => Ls.filter((L) => !L.plate));
    // a piece's colour (at its middle) and its vertices' shade; { rgb, paint }
    const plateTone = (x, g, s) => (stealth ? 1 + 0.03 * (2 * hash3(Math.floor((x - x0) / fsp), Math.floor(g / 1.4), s) - 1) : 1 + 0.03 * (2 * hash3(Math.floor((x - x0) / fsp) * 0.37, Math.floor(g / (C.strake || 9)) * 0.53, s) - 1));
    const colourOf = (c, f, i) => {
      const g = grp[f], y = c[1];
      if (g === 0) {
        if (!near) return SC.deck;
        const m = cls === 'X' ? 0.7 : cls === 'L' ? 0.6 : 0.5, edge = Math.abs(c[2]) > bdAt(c[0], i) - m && cls !== 'one';
        if (edge) return SC.waterway;
        if (cls !== 'one') for (const x of frames) if (Math.abs(c[0] - x) < 0.3) return SC.deck;
        return wear(SC.nonSkid, Math.floor((c[0] - x0) / fsp), 0, 0, 0.7);
      }
      if (STEP && g !== 0 && c[0] > STEP[0] && c[0] < STEP[1] && y < hi) return SC.k(y < lo ? SC.red : SC.boot, 0.5);
      if (y < lo) return SC.red;
      if (y < hi) return SC.boot;
      if (SP) for (const [c0, c1, ci] of bands) { const v = c[0] - SP.k * c[1]; if (v > c0 && v < c1) return bandC[ci]; }
      if (!near) return paint;
      let col = SC.k(paint, plateTone(c[0], g === 1 ? ydAt(c[0], i) - y : 0, g === 1 ? Math.sign(c[2]) : g));
      if (RP && g === 4) return Math.abs(c[2]) > RP.z - 0.12 || y > RP.y + RP.h - 0.12 ? SC.k(col, 0.84) : SC.k(col, RP.ribs.filter((r) => y > r).length % 2 ? 0.89 : 0.96); // (its panels between the stiffeners in two tones)
      if (g === 3) { col = SC.k(col, 0.95); const T = D.transom; if (T && T.gate && !stealth && Math.abs(c[2]) < T.gate.z && y > T.gate.y0 && y < T.gate.y1) col = SC.k(col, 0.93); return col; }
      if (g !== 1 || stealth) return col;
      const gd = ydAt(c[0], i) - y;
      if (C.knuckle && !SP && gd < C.knuckle && c[0] > KX0) col = SC.k(col, 1.035);
      for (const xs0 of C.scuppers) if (Math.abs(c[0] - xs0) < 0.15 && gd < C.streak) return rustFade(col, 0.22, ydAt(c[0], i), C.streak);
      for (const r of C.rust) {
        const h = 1.6 * D.k, u = (c[0] - r.x) / r.r;
        if (Math.sign(c[2]) !== r.s || y > r.y || y < r.y - h || u < RUST_X[0] || u > RUST_X[RUST_X.length - 1]) continue;
        for (const [i0, f] of RUST_RUNS) if (u > RUST_X[i0] && u < RUST_X[i0 + 1]) return y > r.y - f * h ? rustFade(col, 0.34, r.y, f * h) : col;
        return col;
      }
      if (d.shull.ends && d.shull.ends.fore === 'closed' && (cls === 'X' || cls === 'L') && y < hi + 0.3 && c[0] > (x0 + H.x1) / 2) col = SC.mix(col, SC.salt, 0.22);
      return col;
    };
    const shadeAt = (rgb, y, g) => (g === 0 ? 1 : rgb === SC.red || (y < lo && rgb !== SC.boot) ? 0.82 + 0.18 * clamp((y - ybot) / Math.max(0.1, lo - ybot), 0, 1) : rgb.paint || bandC ? (y > hi ? 0.9 + 0.14 * clamp((y - hi) / Math.max(0.1, ytop - hi), 0, 1) : 1) : 1);
    // the colours of pieces p0..p1 of a cut (rec) into Cc (from vertex v0) and PT (from triangle t0)
    const paintRec = (rec, p0, p1, Cc, PT, v0, t0) => {
      const cen = [0, 0, 0];
      for (let q = p0; q < p1; q++) {
        const f = rec.pf[q], g = grp[f];
        cen[0] = rec.pc[q * 3]; cen[1] = rec.pc[q * 3 + 1]; cen[2] = rec.pc[q * 3 + 2];
        const rgb = colourOf(cen, f, slabOf[f]), isPaint = camo && !!rgb.paint ? 1 : 0;
        const F = rgb.fade; // (a rust run: its mix fades down its length, a vertex at a time)
        for (let v = rec.pv[q]; v < rec.pv[q + 1]; v++) { const sh = shadeAt(rgb, rec.Y[v], g), o = (v - v0) * 3, t = F ? F[0] * clamp(1 - (F[1] - rec.Y[v]) / F[2], 0, 1) : 0; Cc[o] = (rgb[0] + (SC.rust[0] - rgb[0]) * t) * sh; Cc[o + 1] = (rgb[1] + (SC.rust[1] - rgb[1]) * t) * sh; Cc[o + 2] = (rgb[2] + (SC.rust[2] - rgb[2]) * t) * sh; }
        for (let t = rec.pt[q]; t < rec.pt[q + 1]; t++) PT[t - t0] = isPaint;
      }
    };
    // the cut's geometry coloured for this paint: the whole loft, or (tail) its label tail alone
    const geo = function* (rec, tail) { // (as steps: the paint laid on HL_P pieces a step)
      const geo = new THREE.BufferGeometry();
      let p0 = 0, p1 = rec.np, v0 = 0, v1 = rec.nv, t0 = 0, t1 = rec.ni / 3;
      if (tail) { if (!rec.tailN) return null; p0 = rec.tp; v0 = rec.pv[p0]; t0 = rec.pt[p0]; }
      const nv = v1 - v0, Cc = new Float32Array(nv * 3), PT = new Uint8Array(t1 - t0);
      for (let q = p0; q < p1; q += HL_P) { paintRec(rec, q, Math.min(p1, q + HL_P), Cc, PT, v0, t0); if (q + HL_P < p1) yield; }
      geo.setAttribute('position', new THREE.BufferAttribute(rec.P.slice(v0 * 3, v1 * 3), 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(rec.N.slice(v0 * 3, v1 * 3), 3));
      geo.setAttribute('color', new THREE.BufferAttribute(Cc, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(rec.U.slice(v0 * 2, v1 * 2), 2));
      const I = new (nv > 65535 ? Uint32Array : Uint16Array)((t1 - t0) * 3);
      for (let k = 0; k < I.length; k++) I[k] = rec.I[t0 * 3 + k] - v0;
      geo.setIndex(new THREE.BufferAttribute(I, 1));
      geo.userData.paintTri = PT;
      if (!tail && rec.tailN) geo.userData.tail = rec.tailN;
      return geo;
    };
    // the label regions: the side triangles under her number, the transom's under her name
    const NB = D.num, NM = D.name, tailTri = new Uint8Array(nt);
    const tails = () => { if (near) for (let f = 0; f < nt; f++) {
      const a = TR.tri[3 * f], b = TR.tri[3 * f + 1], c = TR.tri[3 * f + 2], P3 = [a, b, c].map((v) => [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]]);
      const mn = (k) => Math.min(P3[0][k], P3[1][k], P3[2][k]), mx = (k) => Math.max(P3[0][k], P3[1][k], P3[2][k]);
      if (NB && grp[f] === 1 && mn(0) < NB.x1 + 0.05 && mx(0) > NB.x0 - 0.05 && mn(1) < NB.y1 + 0.05 && mx(1) > NB.y0 - 0.05 && Math.abs(TR.un[3 * f + 2]) > 0.2) tailTri[f] = 1;
      if (NM && grp[f] === 3 && mn(2) < NM.z1 + 0.05 && mx(2) > NM.z0 - 0.05 && mn(1) < NM.y1 + 0.05 && mx(1) > NM.y0 - 0.05) tailTri[f] = 1;
    } };
    // what follows is the cut alone (paint-free): not worked out for a kept one
    let CN = null, EM = null, EP = null, cid = null, pieces = null, acc = null;
    const Pp = [], Nn = [], Uu = [], Yy = [], I = [], pf = [], pc = [], pv = [], pt = [];
    let tailN = 0, tp = -1;
    let KM = 0; // (an edge's key: its corners' keys, small integers (V8's fast Map keys))
    const ekey = (ka, kb) => (ka < kb ? ka * KM + kb : kb * KM + ka);
    const common = (a, b) => {
      if (a.o && b.o) return ekey(a.o, b.o);
      if (a.o && b.e) { const E = EM.get(b.e); return E.k0 === a.o || E.k1 === a.o ? b.e : 0; }
      if (a.e && b.o) { const E = EM.get(a.e); return E.k0 === b.o || E.k1 === b.o ? a.e : 0; }
      return a.e && b.e && a.e === b.e ? a.e : 0;
    };
    const tOn = (v, E) => (v.e === E ? v.t : EM.get(E).k0 === v.o ? 0 : 1);
    // corner normals: smooth (summed raw normals, by vertex) or a stealth hull's crisp facets; a joint's end the side's
    const cornerN = (f, q) => {
      const v = TR.tri[3 * f + q];
      if (grp[f] === 5) { const y = pos[v * 3 + 1], z = pos[v * 3 + 2], r = R[f >= TR.cap[1][0] ? nr - 1 : 0], dy = y - r.cy, L = Math.hypot(dy, z); return L > 1e-6 ? [0, dy / L, z / L] : [0, 1, 0]; }
      if (stealth && grp[f] !== 0) return [TR.un[3 * f], TR.un[3 * f + 1], TR.un[3 * f + 2]];
      const x = acc[v * 3], y = acc[v * 3 + 1], z = acc[v * 3 + 2], L = Math.sqrt(x * x + y * y + z * z) || 1;
      return [x / L, y / L, z / L];
    };
    // a flared hull's topsides (half-breadth at the deck edge 5 % over the waterline's): normals bent upright at the
    // waterline, to their own tilt at the deck edge
    const flare = (x, i) => !stealth && bdAt(x, i) > lerpS(i, x, R[i].bw, R[i + 1].bw) * 1.05;
    const bend = (p, n, f, i) => { // (n: bent in place)
      if (grp[f] !== 1 || p[1] <= H.wl || !flare(p[0], i)) return;
      const t = clamp((p[1] - H.wl) / Math.max(0.2, ydAt(p[0], i) - H.wl), 0, 1), hz = Math.sqrt(n[0] * n[0] + n[2] * n[2]);
      if (hz < 1e-6) return;
      const ax = n[0] / hz, az = n[2] / hz, bx = ax + (n[0] - ax) * t, by = n[1] * t, bz = az + (n[2] - az) * t, L = Math.sqrt(bx * bx + by * by + bz * bz) || 1;
      n[0] = bx / L; n[1] = by / L; n[2] = bz / L;
    };
    const setup = () => {
      tails();
      acc = new Float64Array(pos.length);
      for (let f = 0; f < nt; f++) for (let q = 0; q < 3; q++) { const v = TR.tri[3 * f + q]; acc[v * 3] += TR.nrm[3 * f]; acc[v * 3 + 1] += TR.nrm[3 * f + 1]; acc[v * 3 + 2] += TR.nrm[3 * f + 2]; }
      // (corners by place: a crease's two vertices, a cap's and a ring's, one corner; edges keyed by their corners, worked
      // out once per hull: HL_CANON)
      CN = HL_CANON.get(TR);
      if (!CN) {
        const byPlace = new Map(), cid0 = new Int32Array(pos.length / 3);
        for (let v = 0; v < cid0.length; v++) { const k = pos[v * 3] + ',' + pos[v * 3 + 1] + ',' + pos[v * 3 + 2]; let c = byPlace.get(k); if (!c) byPlace.set(k, (c = byPlace.size + 1)); cid0[v] = c; }
        const EM0 = new Map(), KM0 = byPlace.size + 1;
        for (let f = 0; f < nt; f++) for (let q = 0; q < 3; q++) {
          const A = TR.tri[3 * f + q], B = TR.tri[3 * f + (q + 1) % 3], ka = cid0[A], kb = cid0[B], E = ka < kb ? ka * KM0 + kb : kb * KM0 + ka;
          if (EM0.has(E)) continue;
          const v0 = ka < kb ? A : B, v1 = ka < kb ? B : A;
          EM0.set(E, { k0: Math.min(ka, kb), k1: Math.max(ka, kb), P0: [pos[v0 * 3], pos[v0 * 3 + 1], pos[v0 * 3 + 2]], P1: [pos[v1 * 3], pos[v1 * 3 + 1], pos[v1 * 3 + 2]] });
        }
        HL_CANON.set(TR, (CN = { cid: cid0, EM: EM0, KM: KM0 }));
      }
      EM = CN.EM; KM = CN.KM; EP = new Map(); cid = CN.cid; pieces = new Array(nt);
    };
    // the cut: each triangle's pieces (convex, wound as it is), a vertex { p, o: its corner's key } or { p, e: an edge's
    // key, t } (on one of the triangle's own edges) or { p } (inside it)
    const cut = (fa, fb) => {
      if (!EM) setup();
      for (let f = fa; f < fb; f++) {
        const vi = [TR.tri[3 * f], TR.tri[3 * f + 1], TR.tri[3 * f + 2]], ks = [cid[vi[0]], cid[vi[1]], cid[vi[2]]], i = slabOf[f], g = grp[f];
        let P = [vi.map((v, q) => ({ p: [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]], o: ks[q] }))];
        let Ls = tailTri[f] ? tailLines[g] : lines[g]; // ([WP16b] a label region's triangles: no plate seams through her number or name: the glyphs' cut within its 0.8 k)
        if (local.length) {
          Ls = Ls.slice();
          const bx = [Math.min(P[0][0].p[0], P[0][1].p[0], P[0][2].p[0]), Math.max(P[0][0].p[0], P[0][1].p[0], P[0][2].p[0]), Math.min(P[0][0].p[1], P[0][1].p[1], P[0][2].p[1]), Math.max(P[0][0].p[1], P[0][1].p[1], P[0][2].p[1])];
          for (const l of local) if (l.g === g && !(tailTri[f] && l.L.plate) && bx[0] < l.box[1] && bx[1] > l.box[0] && bx[2] < l.box[3] && bx[3] > l.box[2]) Ls.push(l.L);
        }
        const T0 = P[0];
        for (const L of Ls) {
          // (a line that misses the triangle, every corner on one side of it or on it, leaves it as it is)
          const s0 = ev(L, T0[0].p, i) - L.c, s1 = ev(L, T0[1].p, i) - L.c, s2 = ev(L, T0[2].p, i) - L.c;
          if (!((s0 < -HL_EPS || s1 < -HL_EPS || s2 < -HL_EPS) && (s0 > HL_EPS || s1 > HL_EPS || s2 > HL_EPS))) continue;
          const out = [];
          for (const poly of P) {
            const sv = poly.map((v) => ev(L, v.p, i) - L.c);
            let neg = false, pz = false;
            for (const s of sv) { if (s < -HL_EPS) neg = true; else if (s > HL_EPS) pz = true; }
            if (!neg || !pz) { out.push(poly); continue; }
            const A = [], B = [], n = poly.length;
            for (let k = 0; k < n; k++) {
              const a = poly[k], b = poly[(k + 1) % n], sa = sv[k], sb = sv[(k + 1) % n];
              if (sa <= HL_EPS) A.push(a);
              if (sa >= -HL_EPS) B.push(a);
              if ((sa < -HL_EPS && sb > HL_EPS) || (sa > HL_EPS && sb < -HL_EPS)) {
                const E = common(a, b);
                let q;
                if (E) { const M = EM.get(E), f0 = ev(L, M.P0, i), f1 = ev(L, M.P1, i), t = (L.c - f0) / (f1 - f0); q = { p: [M.P0[0] + (M.P1[0] - M.P0[0]) * t, M.P0[1] + (M.P1[1] - M.P0[1]) * t, M.P0[2] + (M.P1[2] - M.P0[2]) * t], e: E, t }; let Lp = EP.get(E); if (!Lp) EP.set(E, (Lp = [])); Lp.push(q); }
                else { const lt = a.p[0] < b.p[0] || (a.p[0] === b.p[0] && (a.p[1] < b.p[1] || (a.p[1] === b.p[1] && a.p[2] < b.p[2]))), u = lt ? a : b, w = lt ? b : a, fu = ev(L, u.p, i), fw = ev(L, w.p, i), t = (L.c - fu) / (fw - fu); q = { p: [u.p[0] + (w.p[0] - u.p[0]) * t, u.p[1] + (w.p[1] - u.p[1]) * t, u.p[2] + (w.p[2] - u.p[2]) * t] }; }
                A.push(q); B.push(q);
              }
            }
            if (A.length >= 3) out.push(A);
            if (B.length >= 3) out.push(B);
          }
          P = out;
        }
        pieces[f] = P;
      }
    };
    const mend = () => { for (const L of EP.values()) L.sort((a, b) => a.t - b.t); };
    // out: every piece mended (the points its neighbours put into a shared edge put into its own), ear-clipped, its
    // vertices normalled; the label regions' triangles last
    const out = (pass, fa, fb) => {
      for (let f = fa; f < fb; f++) {
        if (tailTri[f] !== pass) continue;
        const vi = [TR.tri[3 * f], TR.tri[3 * f + 1], TR.tri[3 * f + 2]], A0 = [pos[vi[0] * 3], pos[vi[0] * 3 + 1], pos[vi[0] * 3 + 2]], nA = cornerN(f, 0), nB = cornerN(f, 1), nC = cornerN(f, 2), i = slabOf[f];
        const v0 = [pos[vi[1] * 3] - A0[0], pos[vi[1] * 3 + 1] - A0[1], pos[vi[1] * 3 + 2] - A0[2]], v1 = [pos[vi[2] * 3] - A0[0], pos[vi[2] * 3 + 1] - A0[1], pos[vi[2] * 3 + 2] - A0[2]];
        const d00 = v0[0] * v0[0] + v0[1] * v0[1] + v0[2] * v0[2], d01 = v0[0] * v1[0] + v0[1] * v1[1] + v0[2] * v1[2], d11 = v1[0] * v1[0] + v1[1] * v1[1] + v1[2] * v1[2], den = d00 * d11 - d01 * d01 || 1;
        const nf = [TR.un[3 * f], TR.un[3 * f + 1], TR.un[3 * f + 2]];
        if (pass && tp < 0) tp = pf.length;
        for (const poly0 of pieces[f]) {
          const poly = [];
          for (let k = 0; k < poly0.length; k++) {
            const a = poly0[k], b = poly0[(k + 1) % poly0.length];
            poly.push(a);
            const E = common(a, b), L = E && EP.get(E);
            if (!L) continue;
            const ta = tOn(a, E), tb = tOn(b, E), lo2 = Math.min(ta, tb), hi2 = Math.max(ta, tb), ins = [];
            for (const q of L) if (q.t > lo2 && q.t < hi2 && q.t !== ta && q.t !== tb && (!ins.length || ins[ins.length - 1].t !== q.t)) ins.push(q);
            if (ta > tb) ins.reverse();
            poly.push(...ins);
          }
          let cx = 0, cy = 0, cz = 0;
          for (const v of poly0) { cx += v.p[0]; cy += v.p[1]; cz += v.p[2]; }
          pf.push(f); pc.push(cx / poly0.length, cy / poly0.length, cz / poly0.length); pv.push(Pp.length / 3); pt.push(I.length / 3);
          const base = Pp.length / 3, ix = [], n = [0, 0, 0];
          for (const v of poly) {
            const p = v.p, wx = p[0] - A0[0], wy = p[1] - A0[1], wz = p[2] - A0[2], d20 = wx * v0[0] + wy * v0[1] + wz * v0[2], d21 = wx * v1[0] + wy * v1[1] + wz * v1[2];
            const l1 = (d11 * d20 - d01 * d21) / den, l2 = (d00 * d21 - d01 * d20) / den, l0 = 1 - l1 - l2;
            const nx = nA[0] * l0 + nB[0] * l1 + nC[0] * l2, ny = nA[1] * l0 + nB[1] * l1 + nC[1] * l2, nz = nA[2] * l0 + nB[2] * l1 + nC[2] * l2, Ln = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
            n[0] = nx / Ln; n[1] = ny / Ln; n[2] = nz / Ln;
            bend(p, n, f, i);
            Pp.push(p[0], p[1], p[2]); Nn.push(n[0], n[1], n[2]); Yy.push(p[1]); Uu.push(p[0] / CAMO_M, (p[1] + Math.abs(p[2])) / CAMO_M);
            ix.push(base + ix.length);
          }
          // ear clipping: a convex outline with points along its edges (its corners' ears first, the largest first)
          const area = (a, b, c) => { const p = poly[a].p, q = poly[b].p, r = poly[c].p, ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], wx = r[0] - p[0], wy = r[1] - p[1], wz = r[2] - p[2]; return (uy * wz - uz * wy) * nf[0] + (uz * wx - ux * wz) * nf[1] + (ux * wy - uy * wx) * nf[2]; };
          // (each ear's area kept, and only the two beside a clipped ear worked out again: the same ears in the same order)
          const V = poly.map((_, k) => k), ear = (k, m) => area(V[(k + m - 1) % m], V[k], V[(k + 1) % m]), AR = V.map((k) => ear(k, V.length));
          // ([WP16b] never an ear whose clipping leaves the rest in a line: its points along that line would be left out of
          // every triangle, a T-junction where the cut's own points stand on a neighbour's edge; the largest ear that
          // doesn't, clipped)
          while (V.length >= 3) {
            let best = -1, bA = 1e-12;
            for (let k = 0; k < V.length; k++) if (AR[k] > bA) { bA = AR[k]; best = k; }
            const m1 = V.length - 1, flatW = (k0) => { // (the rest, without k0, in a line)
              if (m1 < 3) return false;
              // (an ear away from k0 keeps its corners, and so its area, once k0 is clipped: one with any area, and the rest
              // isn't a line; the rest measured afresh only when none has)
              for (let k = 0; k < V.length; k++) if (AR[k] > 1e-12 && k !== k0 && k !== (k0 + 1) % V.length && k !== (k0 + V.length - 1) % V.length) return false;
              const W2 = V.slice(0, k0).concat(V.slice(k0 + 1));
              for (let k = 0; k < m1; k++) if (area(W2[(k + m1 - 1) % m1], W2[k], W2[(k + 1) % m1]) > 1e-12) return false;
              return true;
            };
            if (best >= 0 && m1 >= 3 && flatW(best)) { // (the largest leaves a line: the next largest that doesn't)
              const cand = [];
              for (let k = 0; k < V.length; k++) if (AR[k] > 1e-12 && k !== best) cand.push(k);
              cand.sort((a, b) => AR[b] - AR[a] || a - b);
              for (const k0 of cand) if (!flatW(k0)) { best = k0; break; }
            }
            if (best < 0) break;
            I.push(ix[V[(best + V.length - 1) % V.length]], ix[V[best]], ix[V[(best + 1) % V.length]]);
            if (pass) tailN += 3;
            V.splice(best, 1); AR.splice(best, 1);
            const m = V.length;
            if (m >= 3) { const a = (best + m - 1) % m, b = best % m; AR[a] = ear(a, m); AR[b] = ear(b, m); }
          }
        }
      }
    };
    const rec = () => {
      pv.push(Pp.length / 3); pt.push(I.length / 3);
      return { TR, np: pf.length, nv: Pp.length / 3, ni: I.length, P: Float32Array.from(Pp), N: Float32Array.from(Nn), U: Float32Array.from(Uu), Y: Float64Array.from(Yy), I: Uint32Array.from(I), pf: Int32Array.from(pf), pc: Float64Array.from(pc), pv: Int32Array.from(pv), pt: Int32Array.from(pt), tailN, tp: tailN ? tp : pf.length };
    };
    return { prep: () => { if (!EM) setup(); }, cut, mend, out, rec, geo };
  }
  // A prism of a convex outline in the x-z plane (pts [[x, z], ...]) from y0 to y1, closed at both ends
  function prismY(pts, y0, y1) {
    const pos = [], nor = [], idx = [], m = pts.length;
    let cx = 0, cz = 0;
    for (const [x, z] of pts) { cx += x / m; cz += z / m; }
    for (let k = 0; k < m; k++) { // the walls, each edge its own quad (flat)
      const [x0, z0] = pts[k], [x1, z1] = pts[(k + 1) % m], L = Math.hypot(x1 - x0, z1 - z0) || 1;
      let nx = (z1 - z0) / L, nz = -(x1 - x0) / L;
      if (nx * ((x0 + x1) / 2 - cx) + nz * ((z0 + z1) / 2 - cz) < 0) { nx = -nx; nz = -nz; }
      const i0 = pos.length / 3;
      pos.push(x0, y0, z0, x1, y0, z1, x1, y1, z1, x0, y1, z0);
      for (let q = 0; q < 4; q++) nor.push(nx, 0, nz);
      idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
    }
    for (const [y, s] of [[y0, -1], [y1, 1]]) {
      const i0 = pos.length / 3;
      for (const [x, z] of pts) { pos.push(x, y, z); nor.push(0, s, 0); }
      for (let k = 1; k + 1 < m; k++) idx.push(i0, i0 + k, i0 + k + 1);
    }
    const g = geo(pos, nor, null, idx);
    // (each triangle turned to face its normal)
    const I = g.index.array, A = g.attributes.position.array, Nn = g.attributes.normal.array;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t], b = I[t + 1], c = I[t + 2];
      const ux = A[b * 3] - A[a * 3], uy = A[b * 3 + 1] - A[a * 3 + 1], uz = A[b * 3 + 2] - A[a * 3 + 2], vx = A[c * 3] - A[a * 3], vy = A[c * 3 + 1] - A[a * 3 + 1], vz = A[c * 3 + 2] - A[a * 3 + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (nx * Nn[a * 3] + ny * Nn[a * 3 + 1] + nz * Nn[a * 3 + 2] < 0) { I[t + 1] = c; I[t + 2] = b; }
    }
    return g;
  }
  // [WP16c] the ships' superstructure, drive and kit (BUILD.kit by style, parts.js SH_KIT, and the ship engines): built to
  // the contract by the recipes in WP16c's region below (SHK3), from the layouts their 2D art is drawn from (shKitLay,
  // shRudderLay, shOutboardLay, shJetLay, shFoilLay); a style it doesn't know a plated box
  function shipKit(d, skin, ctx) {
    const f = d.ship && hasOwn(SHK3, d.style) ? SHK3[d.style] : null;
    return f ? f(d, skinFor(skin, d), ctx || {}) : node([[plated(d), 'plate']]);
  }
  // [WP9] the naval weapons' models (parts.js NV_KIT, from the layouts their 2D art is drawn from: nvCiwsLay, nvAsmLay,
  // nvVlsLay, nvTorpLay, nvDecoyLay), built to the contract by WP16d's recipes below (NVK, by style): the close-in gun's
  // mount turning on its pedestal (rig.nvYaw: p.aimYaw, ship.js's) under its white radome, its six barrels elevating
  // (rig.nvPitch: p.aimEl) and spinning while it fires (rig.nvSpin); canisters whose covers go as their missiles do and
  // launch cells whose hatches do (rig.nvCap0.., by p.ammo); torpedo tubes on their pedestal; a decoy launcher's tubes
  function navalKit(d, skin, ctx) {
    const f = d.ship && hasOwn(NVK, d.style) ? NVK[d.style] : null;
    return f ? f(d, skin, ctx || {}) : node([[plated(d), 'plate']]);
  }
  // their motion: the close-in gun trained and elevated where ship.js has it, its barrels spinning while it fires; a
  // launcher's covers and lids as its missiles are (p.ammo)
  function navalAnim(rig, p, dt) {
    if (rig.nvYaw) rig.nvYaw.rotation.y = -(p.aimYaw || 0);
    if (rig.nvPitch) rig.nvPitch.rotation.z = p.aimEl || 0;
    if (rig.nvSpin && p.gunOn) rig.nvSpin.rotation.x = (rig.nvSpin.rotation.x + 45 * dt) % TAU;
    if (p.ammo !== rig.nvShown && rig.nvCap0) { rig.nvShown = p.ammo; const n = p.ammo == null ? Infinity : p.ammo; for (let k = 0; rig['nvCap' + k]; k++) rig['nvCap' + k].visible = k < n; }
  }
  // the ship kit's motion: a propeller turning with its shaft (p.rpm, rev/min; the port one the other way), a rudder over
  // to its angle (p.rud, °: the trailing edge to starboard, +z, for a positive angle). Either may be missing (still).
  function shipAnim(rig, p, dt) {
    if (rig.shScrew) { const rpm = Number.isFinite(p.rpm) ? p.rpm : 0; if (rpm) rig.shScrew.rotation.x = (rig.shScrew.rotation.x + (partZ(p) < 0 ? -1 : 1) * (rpm / 60) * TAU * dt) % TAU; }
    if (rig.shRud) { const a = Number.isFinite(p.rud) ? clamp(p.rud, -60, 60) : 0; rig.shRud.rotation.y = (a * Math.PI) / 180; }
    if (rig.shRamp) { const a = p.ramp ? Math.min(1, (rig.rampA || 0) + dt / 2) : Math.max(0, (rig.rampA || 0) - dt / 2); if (a !== rig.rampA) { rig.rampA = a; rig.shRamp.rotation.z = -a * 1.2; } } // [WP5] (p.ramp: Ship's beached flag)
    for (const g of [rig.shOut, rig.shJet]) if (g) { const a = Number.isFinite(p.rud) ? clamp(p.rud, -60, 60) : 0; g.rotation.y = (a * Math.PI) / 180; } // [WP5] (an outboard and a waterjet's nozzle swing with the helm)
  }

  // ==== ships: hull dressing (WP16b) ====
  // WP16b's region: the hulls' dressing placed per vessel (shipDress), the shafts and A-brackets to the screws, the label
  // patches' cut, the far hull (its FAR row) and its CTX_USE rows (Object.assign(CTX_USE, { ... }) here, not in a1's region).
  // shipDress(vm, parts): VesselMesh calls it whenever its layout signature changes (parts added, lost, moved or turned:
  // as pylons() is), every rig's old dressing dropped first; it hangs each hull part's dressing on its rig with
  // dressRig(vm, rig, pieces), in the vessel group's frame (vm.items: part -> rig; vm.ctxOf(p): a part's context). It may
  // be a generator function that yields between steps (the contract's Slicing).
  // [WP16b] A hull's model reads stealth (a stealth ship's panels, no rust, crisp facets). The far hull stays a2's
  // farHull (every third ring, banded), which is what §4's far hull asks for.
  Object.assign(CTX_USE, { shull: (d) => (d.shull && d.shull.cls !== 'one' ? ['stealth'] : null) }); // (a one-piece hull is the same aboard any ship)
  // a tube swept along a polyline (pts [[x, y, z]], at least two; frames carried along it, so no ring twists), its
  // rings shared (one smooth surface), seg sides; col(k, j, s) the colour of ring k's vertex j (s: its distance along);
  // caps [start, end] closed flat; r a number or a function of the ring
  // (its rings' frames along a line: tangents and two normals carried along it; a sweep in pieces takes its slice of the
  // whole line's, so the rings where two pieces meet are one ring's place)
  function sweepFrames(pts) {
    const n = pts.length, T = [];
    for (let k = 0; k < n; k++) { const a = pts[Math.max(0, k - 1)], b = pts[Math.min(n - 1, k + 1)]; T.push(unit3([b[0] - a[0], b[1] - a[1], b[2] - a[2]])); }
    let e1 = Math.abs(T[0][1]) < 0.9 ? unit3([T[0][2], 0, -T[0][0]]) : [1, 0, 0];
    const E1 = [], E2 = [];
    for (let k = 0; k < n; k++) {
      const t = T[k], dt = e1[0] * t[0] + e1[1] * t[1] + e1[2] * t[2];
      e1 = unit3([e1[0] - dt * t[0], e1[1] - dt * t[1], e1[2] - dt * t[2]]);
      E1.push(e1); E2.push([t[1] * e1[2] - t[2] * e1[1], t[2] * e1[0] - t[0] * e1[2], t[0] * e1[1] - t[1] * e1[0]]);
    }
    return { T, E1, E2 };
  }
  function hullSweep(g, pts, r, seg, col, caps, fr) {
    const n = pts.length, rad = typeof r === 'function' ? r : () => r, { T, E1, E2 } = fr || sweepFrames(pts);
    g.region();
    const ring = [];
    let s = 0;
    for (let k = 0; k < n; k++) {
      if (k) s += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1], pts[k][2] - pts[k - 1][2]);
      const R0 = rad(k), row = [];
      for (let j = 0; j < seg; j++) { const th = (j / seg) * TAU, c = Math.cos(th), si = Math.sin(th), nn = [c * E1[k][0] + si * E2[k][0], c * E1[k][1] + si * E2[k][1], c * E1[k][2] + si * E2[k][2]]; row.push(g.v3(pts[k][0] + nn[0] * R0, pts[k][1] + nn[1] * R0, pts[k][2] + nn[2] * R0, nn[0], nn[1], nn[2], col(k, j, s, nn))); }
      ring.push(row);
    }
    for (let k = 0; k + 1 < n; k++) for (let j = 0; j < seg; j++) {
      const j1 = (j + 1) % seg, th = ((j + 0.5) / seg) * TAU, w = [Math.cos(th) * E1[k][0] + Math.sin(th) * E2[k][0], Math.cos(th) * E1[k][1] + Math.sin(th) * E2[k][1], Math.cos(th) * E1[k][2] + Math.sin(th) * E2[k][2]];
      g.tw(ring[k][j], ring[k][j1], ring[k + 1][j1], w); g.tw(ring[k][j], ring[k + 1][j1], ring[k + 1][j], w);
    }
    for (const [k, on, sg] of [[0, caps && caps[0], -1], [n - 1, caps && caps[1], 1]]) {
      if (!on || !(rad(k) > 1e-6)) continue;
      const w = [T[k][0] * sg, T[k][1] * sg, T[k][2] * sg];
      g.region();
      const ix = [];
      for (let j = 0; j < seg; j++) { const th = (j / seg) * TAU, c = Math.cos(th), si = Math.sin(th); ix.push(g.v([pts[k][0] + (c * E1[k][0] + si * E2[k][0]) * rad(k), pts[k][1] + (c * E1[k][1] + si * E2[k][1]) * rad(k), pts[k][2] + (c * E1[k][2] + si * E2[k][2]) * rad(k)], w, col(k, j, s, w))); }
      for (let j = 1; j + 1 < seg; j++) g.tw(ix[0], ix[j], ix[j + 1], w);
    }
    return g;
  }
  // a polyline resampled every `step` metres or less (its corners kept)
  function hullResample(pts, step) {
    const out = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), k = Math.max(1, Math.ceil(L / step - 1e-9));
      for (let j = 1; j <= k; j++) out.push([a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k, a[2] + ((b[2] - a[2]) * j) / k]);
    }
    return out;
  }
  // [WP16b] a RIB's buoyancy collar where its tubes were (parts.js shTubeLay, the 2D art's: its top on the deck line, out
  // past her side where her box leaves room): one hypalon tube a side, meeting round the bow, coned to the transom; its seams every 1.2 m as tone
  // steps (each 1.2 m its own band of rings), a darker rubbing band round its outboard side (mid), and the grab line along
  // its top on pads (fine)
  function* ribCollar(d) { // (as steps: a band a step)
    const T = shTubeLay(d), H = shullOf(d), r = T.r, g = SG(null), grey = SC.lin('#3b4046'), rub = SC.k(grey, 0.62), out = [];
    for (const s of [-1, 1]) {
      const P = hullResample(T.pts.map(([x, y, z]) => [x, y, s * z]), 0.3), cl = Math.min(0.45, P[0][0] - H.x0 - 0.02);
      const P2 = [[P[0][0] - cl, P[0][1] + r * 0.25, P[0][2]], ...P], FR = sweepFrames(P2);
      // the bands: 1.2 m each, its rings its own (a seam is a step of tone, never a ring of geometry)
      let s0 = 0, k0 = 0;
      const S = [0];
      for (let k = 1; k < P2.length; k++) S.push((s0 += Math.hypot(P2[k][0] - P2[k - 1][0], P2[k][1] - P2[k - 1][1], P2[k][2] - P2[k - 1][2])));
      while (k0 < P2.length - 1) {
        let k1 = k0 + 1;
        while (k1 < P2.length - 1 && Math.floor(S[k1] / 1.2) === Math.floor(S[k0] / 1.2)) k1++;
        const band = P2.slice(k0, k1 + 1), tone = 1 + 0.045 * (Math.floor(S[k0] / 1.2) % 2 ? 1 : -1);
        hullSweep(g, band, (k) => (k0 + k === 0 ? r * 0.38 : r), 12, (k, j, ss, nn) => (nn[2] * s > 0.62 && Math.abs(nn[1]) < 0.55 ? rub : SC.k(grey, tone)), [k0 === 0, k1 === P2.length - 1], { T: FR.T.slice(k0, k1 + 1), E1: FR.E1.slice(k0, k1 + 1), E2: FR.E2.slice(k0, k1 + 1) });
        k0 = k1;
        yield;
      }
    }
    out.push(...g.pieces('mid'));
    // the grab line (Ø 4 cm) lying along the tube's outboard shoulder, 30° up from its widest, where the tube stands out
    // past her side: its top 9 cm under the deck line (the hull's clash outline) and its inside over 3 cm out from her
    // side, a run a stretch (it hung a centimetre over the deck on pads, then 60° up, a centimetre under the deck once the
    // tube's top came down to it, then a centimetre inside her side: reliefs the tiers would flicker)
    for (const s of [-1, 1]) {
      const P = hullResample(T.pts.map(([x, y, z]) => [x, y, s * z]), 0.6).filter((q, i, A) => i > 0 && i < A.length - 1), up = r + 0.02;
      const L = P.map(([x, y, z]) => [x, y + up * 0.5, z + s * up * 0.866]), ok = L.map(([x, y, z]) => Math.abs(z) - 0.02 - shHalfBeam(d, x, y) >= 0.03);
      for (let i = 0; i < L.length; ) {
        if (!ok[i]) { i++; continue; }
        let j = i;
        while (j + 1 < L.length && ok[j + 1]) j++;
        if (j > i) hullSweep(g, L.slice(i, j + 1), 0.02, 6, () => SC.k(grey, 0.5), [true, true]);
        i = j + 1;
      }
      yield;
    }
    return out.concat(g.pieces('fine'));
  }

  // ---- [WP16b] labelPatch(d, where, text, style): a hull part's label region (its near loft's tail: the triangles under
  // her number on a bow's sides, 'fore', or under her name on a transom, 'aft') with the glyphs cut into it (SH_FONT, as
  // the 2D art draws them): her number in white (no drop shadow: its strips cost 40-60 % more triangles), black on patrol
  // white, low-visibility grey on a stealth ship or navy dark, white on a camouflage; her name likewise (shNameFit's text). Port glyphs mirrored so
  // they read from outside. Pieces in the part's frame (camoSplit's kinds), each geometry's userData.stroke its stroke.
  // a label's strokes as disjoint convex pieces, each stroke less the ones before it, so no hidden edge (where strokes
  // overlap at a joint) cuts the plating under a glyph again: a patch's triangles stay within its budget. Quads
  // [[u, v] x 4] anticlockwise; slivers under 1 cm2 dropped.
  const lpArea = (P) => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
  const lpClip = (P, a, b, left) => {
    const out = [], side = (p) => ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) * (left ? 1 : -1);
    for (let i = 0; i < P.length; i++) {
      const p = P[i], q = P[(i + 1) % P.length], sp = side(p), sq = side(q);
      if (sp >= 0) out.push(p);
      if ((sp > 0 && sq < 0) || (sp < 0 && sq > 0)) { const t = sp / (sp - sq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    }
    return out.length >= 3 ? out : null;
  };
  const lpBox = (P) => { let a = Infinity, b = -Infinity, c = Infinity, e = -Infinity; for (const p of P) { a = Math.min(a, p[0]); b = Math.max(b, p[0]); c = Math.min(c, p[1]); e = Math.max(e, p[1]); } return [a, b, c, e]; };
  const lpMinus = (list, Q) => {
    const B = lpBox(Q), out = [];
    for (const P0 of list) {
      const A = lpBox(P0);
      if (A[0] >= B[1] || A[1] <= B[0] || A[2] >= B[3] || A[3] <= B[2]) { out.push(P0); continue; }
      let cur = P0;
      for (let i = 0; i < Q.length && cur; i++) { const a = Q[i], b = Q[(i + 1) % Q.length], o = lpClip(cur, a, b, false); if (o && Math.abs(lpArea(o)) > 1e-4) out.push(o); cur = lpClip(cur, a, b, true); }
    }
    return out;
  };
  function* lpStrokes(Q) { // (as steps: a few strokes a step)
    const ink = [];
    for (let i = 0; i < Q.length; i++) { let L = [Q[i]]; for (let j = 0; j < i; j++) L = lpMinus(L, Q[j]); ink.push(...L.filter((P) => Math.abs(lpArea(P)) > 1e-4)); if (i % 8 === 7) yield; }
    return { ink };
  }
  // As steps (a generator: a2's label job yields between them; the hangar drains it): the near loft's tail alone, from the
  // kept cut (hullLoftSteps: only its pieces coloured; the whole cut first, a batch a step, if it isn't kept), then the
  // glyphs cut in by cutColourSteps.
  function* labelPatch(d, where, text, style) {
    const D = d && d.shull ? shHullDress(d) : null, L = D && (where === 'fore' ? D.num : D.name), s = String(text || '').toUpperCase().replace(/[^A-Z0-9 -]/g, '');
    if (!L || !s) return null;
    const S = (style && style.S) || null, stealth = !!(style && style.stealth), g0 = yield* hullLoftSteps(d, S, shullTris(d), true, stealth, true), tail = g0 ? g0.index.count : 0;
    if (!tail) { if (g0) g0.dispose(); return null; }
    const skin = (style && style.skin) || '', camo = !!(S && S.camo);
    // (white; black on a banded paint (patrol white); low-vis dark grey on a stealth ship or navy dark. No drop shadow: its
    // strips cost 40-60 % more triangles, past a patch's 0.8 k)
    const ink = stealth || skin === 'navyDark' ? SC.lowVis : camo ? SC.numWhite : S && S.band ? SC.numShadow : SC.numWhite;
    // the strokes (disjoint pieces; a long name shortened by shNameFit)
    yield;
    const F = where === 'fore' ? null : shNameFit(L, s), K = yield* lpStrokes(where === 'fore' ? shTextQuads(s, L.h, L.sw).quads : shTextQuads(F.text, F.h, F.sw).quads);
    const stroke = where === 'fore' ? L.sw : F.sw;
    // the tail's triangles, split by paint (cutColour reads a piece's paint whole: its camo flag); on any other paint the
    // tail as it is
    // (a number's tail split by side as well, each half cut with its own side's glyphs alone: half the work a cut's step does)
    const I = g0.index.array, nt = I.length / 3, PT = g0.userData.paintTri, A = g0.attributes, P0 = A.position.array, parts = [], fore = where === 'fore';
    const sideOf = (t) => { const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3; return (P0[b] - P0[a]) * (P0[c + 1] - P0[a + 1]) - (P0[b + 1] - P0[a + 1]) * (P0[c] - P0[a]) < 0 ? -1 : 1; };
    if (!camo && !fore) parts.push({ g: g0, side: 0 });
    else {
      for (const want of camo ? [1, 0] : [0]) for (const side of fore ? [1, -1] : [0]) {
        const map = new Map(), keep = { position: [], normal: [], color: [], uv: [] }, idx = [];
        for (let t = 0; t < nt; t++) {
          if ((camo && (PT ? PT[t] : 0) !== want) || (fore && sideOf(t) !== side)) continue;
          for (let q = 0; q < 3; q++) { const i = I[t * 3 + q]; if (!map.has(i)) { map.set(i, keep.position.length / 3); for (const k in keep) { const a = A[k].array, n = A[k].itemSize; for (let c = 0; c < n; c++) keep[k].push(a[i * n + c]); } } idx.push(map.get(i)); }
        }
        if (!idx.length) continue;
        const g = new THREE.BufferGeometry();
        for (const k in keep) g.setAttribute(k, new THREE.Float32BufferAttribute(keep[k], A[k].itemSize));
        g.setIndex(idx);
        g.userData.camo = camo && !!want;
        parts.push({ g, side });
        if (idx.length > 3000) yield;
      }
      g0.dispose();
    }
    const out = [];
    for (let { g, side } of parts) {
      yield;
      if (fore) g = yield* cutColourSteps(g, K.ink.map((P) => P.map(([u, v]) => (side > 0 ? [L.x0 + u, L.y0 + v] : [L.x1 - u, L.y0 + v]))), ink, side > 0 ? 'side+' : 'side-');
      else g = yield* cutColourSteps(g, K.ink.map((P) => P.map(([u, v]) => [F.u0 + u, F.y0 + v])), ink, 'end-');
      for (const pc of camoSplit(g, S, 'near')) { pc[0].userData.stroke = stroke; out.push(pc); }
    }
    // (lifted LP_LIFT off the plating along its normals: the patch takes the place of the loft's tail, but a part whose face
    // lies flush in the same plating (the Arley's aft VLS on her transom) drew over the name in streaks, its triangles and
    // the glyphs' never giving the same depth; 3 mm wins against such a face to some 3 km on the log depth buffer, under a
    // tenth of a pixel of step at 30 m)
    for (const pc of out) { const P = pc[0].attributes.position, N = pc[0].attributes.normal; if (!N) continue; for (let i = 0; i < P.count; i++) P.setXYZ(i, P.getX(i) + LP_LIFT * N.getX(i), P.getY(i) + LP_LIFT * N.getY(i), P.getZ(i) + LP_LIFT * N.getZ(i)); P.needsUpdate = true; }
    out.stroke = stroke;
    return out;
  }
  const LP_LIFT = 0.003;

  // ---- [WP16b] shipDress: each hull part's dressing (parts.js shHullDress: the same numbers its 2D art draws from), in
  // the vessel's frame, culled by every other part's box (0.2 m round it): rails split where parts stand (end stanchions,
  // stubs under 1.5 m dropped) and joined across joints (one run of stanchions along the ship, each piece hung on the
  // segment it stands on), a bow's bulwark, bitts, fairleads and cleats, hatches and vents, anchors in their hawse pipes
  // and their chains to the windlass, bilge keels in the ship's middle 40 %, the transom's ensign staff, stern light and
  // an X's stern flap; the shafts and A-brackets to each screw (hung on the screw's rig); a RIB's jockey seats and arch, a
  // landing craft's well walls and winch, a float's hatch and water rudder, a flying boat's mooring hatch and towing eye.
  // A stealth ship has none of the rails, bitts or anchors (flush covers in the near loft's tones instead).
  const DRESS_TALL = new Set(); // ([WP16b] the tests: what was hung as tall rods, by kind)
  // (a deck fitting built once a shape, turn and paint, at the origin, and copied to each place it stands: the Arley's
  // bitts alone were a quarter of her dressing's build. A camouflage piece's uv worked out again where it stands, as SG's
  // build does: shipVC draws by its vertices' colours alone)
  const FIT_AT = new Map();
  // (a geometry moved without turning: its positions alone, exactly as applyMatrix4 by a translation gives them, its
  // normals as they were, not normalised again)
  function shiftGeo(g, dx, dy, dz) {
    const A = g.attributes.position, P = A.array;
    for (let i = 0, n = A.count * 3; i < n; i += 3) { P[i] += dx; P[i + 1] += dy; P[i + 2] += dz; }
    A.needsUpdate = true;
    g.boundingBox = null; g.boundingSphere = null;
    return g;
  }
  function fitAt(key, make, at) {
    let L = FIT_AT.get(key);
    if (!L) { if (FIT_AT.size > 512) FIT_AT.clear(); L = make(); FIT_AT.set(key, L); }
    return L.map((pc) => {
      const g = pc[0].clone();
      g.userData = Object.assign({}, pc[0].userData);
      shiftGeo(g, at[0], at[1], at[2]);
      const P = g.attributes.position.array, N = g.attributes.normal.array, U = pc[1] === 'shipCamo' && g.attributes.uv && g.attributes.uv.array;
      if (U) for (let i = 0, n = P.length / 3; i < n; i++) { const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], ax = Math.abs(N[i * 3]), ay = Math.abs(N[i * 3 + 1]), az = Math.abs(N[i * 3 + 2]); if (az >= ax && az >= ay) { U[i * 2] = x / CAMO_M; U[i * 2 + 1] = y / CAMO_M; } else if (ay >= ax) { U[i * 2] = x / CAMO_M; U[i * 2 + 1] = z / CAMO_M; } else { U[i * 2] = z / CAMO_M; U[i * 2 + 1] = y / CAMO_M; } }
      return [g, ...pc.slice(1)];
    });
  }
  let DRESS_OFF = false; // (the tests of a1's dressing mechanism: a hook that hangs nothing)
  const HD_CACHE = new WeakMap(); // (the hangar's dressing by part: see shipDress)
  let HD_OWN = false; // (the tests: each hangar VesselMesh its own cache, as a fresh build)
  function* shipDress(vm, parts) {
    if (DRESS_OFF) return;
    const ps = parts.filter((p) => p && p.def && vm.items.get(p));
    const hulls = ps.filter((p) => p.def.shull);
    if (!hulls.length) return;
    const others = shDressBoxes(ps), blocked = (b) => shBlocked(others, b);
    yield; // (every part's box a step, the rail runs the next)
    // the ship's hulls along x (unturned ones: a turned hull, a flying boat's on a plane, is dressed on its own)
    let hx0 = Infinity, hx1 = -Infinity;
    for (const p of hulls) { const R = partRect(p); hx0 = Math.min(hx0, R.l); hx1 = Math.max(hx1, R.r); }
    const mid0 = hx0 + 0.3 * (hx1 - hx0), mid1 = hx1 - 0.3 * (hx1 - hx0);
    const M4 = (p) => new THREE.Matrix4().makeRotationZ(((p.rot || 0) & 3) * (Math.PI / 2)).setPosition(p.x, p.y, partZ(p));
    // (the hangar: each part's rails and each hull's own fittings kept from their last build, placed, with every box test they
    // made, and used again while the part's place, paint and runs are the same and every test still comes out as it did: a
    // drag on a big ship builds again only the dressing round the part moved. Copies go out, so the dressing dropped later
    // frees its own; geometry that was never drawn holds no GPU memory. Kept by part across the hangar's VesselMeshes (it
    // builds a new one when a part comes or goes, a paint changes: the parts that stayed keep theirs); a test's own vm.hdCache,
    // or one of its own for each while HD_OWN, in place of the shared one)
    const HC = vm.builder ? (vm.hdCache || (HD_OWN ? (vm.hdCache = new Map()) : HD_CACHE)) : null, kept = new Set();
    const cp = (pc) => { const g2 = pc[0].clone(); g2.userData = JSON.parse(JSON.stringify(pc[0].userData)); return [g2, ...pc.slice(1)]; };
    const cl = (list) => list.map((pc) => { const c = cp(pc); c.placed = true; return c; }); // (from the cache: placed already)
    const keep = (p, field, key, probes, list) => { const E = { field, key, probes, list: [] }; for (const pc of list) pc.E = E; kept.add(p); return E; };
    const hang = (p, list) => {
      const rig = vm.items.get(p); if (!rig || !list.length) return;
      const M = M4(p), done = new Set(), turned = (p.rot || 0) & 3, z0 = partZ(p);
      for (const pc of list) if (!pc.placed) { if (turned) pc[0].applyMatrix4(M); else shiftGeo(pc[0], p.x, p.y, z0); if (pc.E) { pc.E.list.push(cp(pc)); done.add(pc.E); } }
      for (const E of done) { const R = HC.get(p) || {}; R[E.field] = E; HC.set(p, R); }
      dressRig(vm, rig, list);
    };
    const placeKey = (p) => [p.def.type, p.skin || '', (p.rot || 0) & 3, p.flip ? 1 : 0, p.x, p.y, partZ(p)].join('|');
    // rails (parts.js shRailRuns: the runs joined across joints and cut where parts stand, as the 2D art draws them): each
    // part's stanchions as boxes and its lifelines as one tube along them, in the part's frame
    const pieceFor = new Map(); // part -> [pieces]
    const add = (p, list) => { if (!list || !list.length) return; let L = pieceFor.get(p); if (!L) pieceFor.set(p, (L = [])); L.push(...list); };
    const railG = new Map(); // part -> { g: its stanchions' SG, paint, Mi: its frame undone }
    const railOf = (p) => { let r = railG.get(p); if (!r) railG.set(p, (r = { g: SG(null), paint: SC.paint(skinFor(shipSkin(p.skin, p.def), p.def)), Mi: M4(p).invert() })); return r; };
    const RR = shRailRuns(ps, (p) => !!((ctxUse(p.def) && vm.ctxOf(p)) || {}).stealth, others); // (no context worked out where no CTX_USE row asks)
    yield;
    for (const [p, list] of RR) {
      const rk = HC && placeKey(p) + '|' + JSON.stringify(list);
      if (HC) { const E = HC.get(p) && HC.get(p).rails; if (E && E.key === rk) { add(p, cl(E.list)); kept.add(p); yield; continue; } }
      const { g, paint, Mi: M } = railOf(p), loc = (q) => { const v = new THREE.Vector3(q[0], q[1], q[2]).applyMatrix4(M); return [v.x, v.y, v.z]; };
      for (const { st, pts, n, h } of list) {
        yield; // (a run a slice)
        for (const q of st) if (q[3]) { const l = loc(q); g.box(l[0] - 0.03, l[0] + 0.03, l[1], l[1] + h, l[2] - 0.03, l[2] + 0.03, paint, '-y'); }
        const P = pts.map(loc);
        if (P.length > 1) for (let m = 1; m <= n; m++) { const yy = (h * m) / n - (m === n ? 0.05 : 0); hullSweep(g, P.map((q) => [q[0], q[1] + yy, q[2]]), 0.02, 4, () => paint, null); } // (a 2 cm wire: four sides, a fraction of a pixel wherever the fine runs draw)
      }
      const RL = railG.get(p).g.pieces('fine');
      if (HC) keep(p, 'rails', rk, null, RL);
      add(p, RL);
      yield; // (a part's rails a slice)
    }
    // each hull part's own fittings, in its frame (hung through its place)
    for (const p of hulls) {
      const d = p.def, D = shHullDress(d), c = (ctxUse(d) && vm.ctxOf(p)) || {}, stealth = !!c.stealth, S = skinFor(shipSkin(p.skin, d), d), paint = SC.paint(S), M = M4(p), H = shullOf(d), list = [];
      let rec = null; // (the box tests made, kept with what they gave: the hangar's cache)
      const inBox = (f) => { const a = new THREE.Vector3(f[0], f[4], f[2]).applyMatrix4(M), b = new THREE.Vector3(f[1], f[5], f[3]).applyMatrix4(M), q = [Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.y, b.y), Math.max(a.y, b.y), Math.min(a.z, b.z), Math.max(a.z, b.z)], r = blocked(q); if (rec) rec.push([q, r]); return r; };
      const fk = HC && [placeKey(p), stealth ? 1 : 0, mid0, mid1].join('|');
      if (HC) {
        const E = HC.get(p) && HC.get(p).fit;
        if (E && E.key === fk && E.probes.every((t) => blocked(t[0]) === t[1])) { add(p, cl(E.list)); kept.add(p); yield; continue; }
        rec = [];
      }
      // a bow's bulwark (near): a plate on the deck edge, flush with the topsides under it, 8 cm thick, capped
      if (D.bulwark && !stealth) {
        // (every ring forward of its start whose plate fits inside the deck edge, 8 cm, the stem's own too: the sides meet at
        // the stem in a stem plate across, as a forecastle's do, where a ring with less than 0.2 m left the bow open)
        const B = D.bulwark, R = H.rings.filter((r) => r.x >= B.x0 - 1e-6 && r.bd > 0.1), g = SG(S);
        if (R.length >= 2) {
          // (culled a ring bay at a time, each side its own: a gun on the foredeck takes the bays beside it alone)
          const OK = new Map();
          for (const s of [-1, 1]) { const ok = []; for (let i = 0; i + 1 < R.length; i++) { const a = R[i], b = R[i + 1], z0 = Math.min(a.bd, b.bd) - 0.08, z1 = Math.max(a.bd, b.bd); ok.push(!inBox([a.x, b.x, s > 0 ? z0 : -z1, s > 0 ? z1 : -z0, Math.min(a.yd, b.yd), Math.max(a.yd, b.yd) + B.h])); } OK.set(s, ok); }
          const nb = R.length - 1, st = R[nb], close = OK.get(-1)[nb - 1] && OK.get(1)[nb - 1] && st.x >= B.x1 - 0.6 && !inBox([st.x - 0.08, st.x, -st.bd, st.bd, st.yd, st.yd + B.h]);
          for (const s of [-1, 1]) {
            const ok = OK.get(s);
            for (let i = 0; i + 1 < R.length; i++) {
              if (!ok[i]) continue;
              const a = R[i], b = R[i + 1], ao = [a.x, a.yd, s * a.bd], bo = [b.x, b.yd, s * b.bd], ai = [a.x, a.yd, s * (a.bd - 0.08)], bi = [b.x, b.yd, s * (b.bd - 0.08)], up = (q) => [q[0], q[1] + B.h, q[2]], col = SC.k(paint, 1.02);
              g.region(); { const n = [0, 0, s]; const ix = [ao, bo, up(bo), up(ao)].map((q) => g.v(q, n, col)); g.tw(ix[0], ix[1], ix[2], n).tw(ix[0], ix[2], ix[3], n); }
              g.region(); { const n = [0, 0, -s]; const ix = [ai, bi, up(bi), up(ai)].map((q) => g.v(q, n, SC.k(paint, 0.92))); g.tw(ix[0], ix[1], ix[2], n).tw(ix[0], ix[2], ix[3], n); }
              g.region(); { const n = [0, 1, 0]; const ix = [up(ao), up(bo), up(bi), up(ai)].map((q) => g.v(q, n, col)); g.tw(ix[0], ix[1], ix[2], n).tw(ix[0], ix[2], ix[3], n); }
              for (const [r, sg, end] of [[a, -1, i === 0 || !ok[i - 1]], [b, 1, (i + 2 === R.length && !close) || (i + 2 < R.length && !ok[i + 1])]]) if (end) { const n = [sg, 0, 0]; g.region(); const ix = [[r.x, r.yd, s * r.bd], [r.x, r.yd, s * (r.bd - 0.08)], [r.x, r.yd + B.h, s * (r.bd - 0.08)], [r.x, r.yd + B.h, s * r.bd]].map((q) => g.v(q, n, paint)); g.tw(ix[0], ix[1], ix[2], n).tw(ix[0], ix[2], ix[3], n); }
            }
          }
          if (close) { // the stem plate: its face flush with the stem's end of the side plates, 8 cm deep, capped
            // (its back and its top only between the side plates' inner faces, which run on to the stem: no face over theirs)
            const pr = R[nb - 1], f = 0.08 / Math.max(0.08, st.x - pr.x), x1 = st.x, x0 = st.x - 0.08, z = st.bd, col = SC.k(paint, 1.02);
            const yA = st.yd + (pr.yd - st.yd) * f, zA = Math.max(0, st.bd + (pr.bd - st.bd) * f - 0.08), zi = Math.max(0, z - 0.08), y1 = st.yd + B.h;
            const quad = (q, n, c) => { g.region(); const ix = q.map((v) => g.v(v, n, c)); g.tw(ix[0], ix[1], ix[2], n).tw(ix[0], ix[2], ix[3], n); };
            quad([[x1, st.yd, z], [x1, st.yd, -z], [x1, y1, -z], [x1, y1, z]], [1, 0, 0], paint);
            quad([[x0, yA, -zA], [x0, yA, zA], [x0, yA + B.h, zA], [x0, yA + B.h, -zA]], [-1, 0, 0], SC.k(paint, 0.92));
            quad([[x0, yA + B.h, -zA], [x0, yA + B.h, zA], [x1, y1, zi], [x1, y1, -zi]], [0, 1, 0], col);
          }
          list.push(...g.pieces('near'));
        }
        yield; // (the bulwark a slice)
      }
      // the deck's fittings
      const sid = shipSkin(p.skin, d) || '';
      for (const it of D.items) {
        if (slDue()) yield; // (a step ends when the job's slice clock says so)
        if (stealth && it.k !== 'hatch') continue; // (a stealth deck: nothing standing proud but her hatches)
        if (inBox(it.foot)) continue;
        const o = { at: [0, 0, 0], yaw: it.rot, S }, at = [it.x, it.y, it.z], key = [it.k, it.rot, it.w, it.kw || D.k, sid].join('|');
        if (it.k === 'bitts') list.push(...fitAt(key, () => FIT.bitts(o), at));
        else if (it.k === 'chock') list.push(...fitAt(key, () => FIT.chock(o), at));
        else if (it.k === 'cleat') list.push(...fitAt(key, () => FIT.cleat(o), at));
        else if (it.k === 'hatch') list.push(...fitAt(key, () => FIT.hatch(it.w, it.w, o), at));
        else if (it.k === 'vent') list.push(...fitAt(key, () => FIT.vent('mushroom', o), at));
        else if (it.k === 'windlass') list.push(...fitAt(key, () => { const g = SG(null), k = it.kw || D.k; g.box(-0.6 * k, 0.6 * k, 0, 0.12 * k, -0.8 * k, 0.8 * k, SC.steelDark, '-y').cyl([0, 0.5 * k, -0.75 * k], [0, 0.5 * k, 0.75 * k], 0.28 * k, 0.28 * k, SC.steelDark, { seg: 12 }); for (const z of [-0.55, 0.55]) g.box(-0.4 * k, 0.4 * k, 0.12 * k, 0.5 * k, z * k - 0.06 * k, z * k + 0.06 * k, SC.steelDark); return g.pieces('near'); }, at));
      }
      // the anchors in their hawse pipes (a dark lip 8 cm proud of the side, the anchor stowed under it) and their chains
      if (!stealth) for (let i = 0; i < D.anchors.length; i++) {
        const A = D.anchors[i];
        yield; // (an anchor a slice: the dressing's steps kept within the frame's 3 ms)
        // (seated on the bow's own side: the plane through the hawse point that the side makes over the anchor's span, its
        // rake fore and aft and its flare, not a fore-and-aft wall, which buried the crown's after end and floated its fore end
        // half a metre off a fine bow; each piece's back reaches 0.2 m into the side, so what curvature is left never floats it)
        const g = SG(null), k = D.k, s = A.side, hb = (x, y) => shHalfBeam(d, x, y), ex = 0.36 * k;
        const hx = (hb(A.x + ex, A.y) - hb(A.x - ex, A.y)) / (2 * ex), hy = (hb(A.x, A.y + 0.28 * k) - hb(A.x, A.y - 0.95 * k)) / (1.23 * k);
        const nl = Math.hypot(hx, hy, 1), W = [-hx / nl, -hy / nl, s / nl], ty = [0, 1, s * hy], td = ty[0] * W[0] + ty[1] * W[1] + ty[2] * W[2];
        let V = [ty[0] - td * W[0], ty[1] - td * W[1], ty[2] - td * W[2]]; const vl = Math.hypot(V[0], V[1], V[2]) || 1; V = [V[0] / vl, V[1] / vl, V[2] / vl];
        const U = [V[1] * W[2] - V[2] * W[1], V[2] * W[0] - V[0] * W[2], V[0] * W[1] - V[1] * W[0]];
        g.frame([A.x, A.y, A.z], U, V, W).cyl([0, 0, -0.2], [0, 0, 0.08], 0.28 * k, 0.28 * k, SC.soot, { seg: 12, caps: [false, true] });
        g.box(-0.07 * k, 0.07 * k, -0.75 * k, -0.18 * k, -0.2, 0.04 + 0.12 * k, SC.steelDark, '-z').box(-0.36 * k, 0.36 * k, -0.95 * k, -0.75 * k, -0.2, 0.04 + 0.16 * k, SC.steelDark, '-z'); // (their backs in the plating: none drawn)
        g.frame();
        list.push(...g.pieces('near'));
        const C = D.chain[i];
        if (C && !inBox([Math.min(C[0][0], C[1][0]), Math.max(C[0][0], C[1][0]), Math.min(C[0][2], C[1][2]), Math.max(C[0][2], C[1][2]), C[0][1], C[0][1] + 0.2])) { const g2 = SG(null); g2.rod([C[0][0], C[0][1] + 0.05, C[0][2]], [C[1][0], C[1][1] + 0.05, C[1][2]], 0.045 * k, SC.steelDark, 6); list.push(...g2.pieces('fine')); }
      }
      // bilge keels (near): fins along the turn of the bilge, in the ship's middle 40 %
      yield;
      if (D.bilge && !(p.rot & 3)) {
        const a = Math.max(H.x0, mid0 - p.x), b = Math.min(H.x1, mid1 - p.x);
        if (b - a > 1) {
          const g = SG(null), R = H.rings.filter((r) => r.x >= a - 1e-6 && r.x <= b + 1e-6), K = SHULL_K;
          const bilge = (r) => { let best = 9, bj = 9; const D0 = Math.max(0.3, H.wl - r.yk); for (let j = 9; j <= 13; j++) { const y = r.P[2 * j], z = r.P[2 * j + 1], v = Math.hypot(z / Math.max(0.3, r.bw) - 0.7071, (H.wl - y) / D0 - 0.7071); if (v < best) { best = v; bj = j; } } const y = r.P[2 * bj], z = r.P[2 * bj + 1], ny = -(H.wl - y) / D0, nz = z / Math.max(0.3, r.bw), L = Math.hypot(ny, nz) || 1; return { y, z, n: [0, ny / L, nz / L] }; };
          void K;
          if (R.length >= 2) for (const s of [-1, 1]) {
            const Bs = R.map((r) => { const q = bilge(r); return { x: r.x, y: q.y, z: s * q.z, n: [0, q.n[1], s * q.n[2]] }; }), h = D.bilge.h, th = 0.02;
            for (let i = 0; i + 1 < Bs.length; i++) {
              const u = Bs[i], w = Bs[i + 1], cor = (q, f, side) => { const t = [-q.n[0], q.n[2] * side, -q.n[1] * side]; void t; const pz = [0, -q.n[2], q.n[1]]; return [q.x, q.y + q.n[1] * f + pz[1] * th * side, q.z + q.n[2] * f + pz[2] * th * side]; };
              for (const sd of [-1, 1]) { const ix = [cor(u, -0.02, sd), cor(w, -0.02, sd), cor(w, h, sd), cor(u, h, sd)], nn = [0, -u.n[2] * sd, u.n[1] * sd]; g.region(); const vv = ix.map((q) => g.v(q, nn, SC.red)); g.tw(vv[0], vv[1], vv[2], nn).tw(vv[0], vv[2], vv[3], nn); }
              { const ix = [cor(u, h, -1), cor(w, h, -1), cor(w, h, 1), cor(u, h, 1)], nn = u.n; g.region(); const vv = ix.map((q) => g.v(q, nn, SC.red)); g.tw(vv[0], vv[1], vv[2], nn).tw(vv[0], vv[2], vv[3], nn); }
            }
            for (const [q, sg] of [[Bs[0], -1], [Bs[Bs.length - 1], 1]]) { const ix = [[q.x, q.y + q.n[1] * -0.02 - q.n[2] * th, q.z + q.n[2] * -0.02 + q.n[1] * th], [q.x, q.y + q.n[1] * -0.02 + q.n[2] * th, q.z + q.n[2] * -0.02 - q.n[1] * th], [q.x, q.y + q.n[1] * h + q.n[2] * th, q.z + q.n[2] * h - q.n[1] * th], [q.x, q.y + q.n[1] * h - q.n[2] * th, q.z + q.n[2] * h + q.n[1] * th]], nn = [sg, 0, 0]; g.region(); const vv = ix.map((qq) => g.v(qq, nn, SC.red)); g.tw(vv[0], vv[1], vv[2], nn).tw(vv[0], vv[2], vv[3], nn); }
          }
          list.push(...g.pieces('near'));
        }
      }
      // the transom: the ensign staff (tall), the stern light, an X's stern flap
      yield;
      const T = D.transom;
      if (T && !stealth) {
        if (!inBox([T.staff[0] - 0.1, T.staff[0] + 0.1, -0.1, 0.1, T.staff[1], T.staff[1] + 2.4])) { const g = SG(null); g.cyl(T.staff, [T.staff[0], T.staff[1] + 2.4, T.staff[2]], 0.025, 0.018, SC.white, { seg: 6, smooth: false }); list.push(...g.pieces('fine', { tall: true })); DRESS_TALL.add('staff'); }
        if (!inBox([T.light[0] - 0.1, T.light[0] + 0.1, T.light[2] - 0.1, T.light[2] + 0.1, T.light[1], T.light[1] + 0.2])) list.push(...fitAt('sternLight', () => FIT.navLight('white', { yaw: Math.PI }), T.light));
      }
      if (T && T.flap) { const g = SG(null); g.box(T.x - 0.38, T.x, T.flap.y, T.flap.y + 0.12, -T.flap.z, T.flap.z, SC.red, '+x'); list.push(...g.pieces('near')); }
      // the one-piece hulls' own
      const one = d.shull.cls === 'one', Rn = H.rings;
      if (one && d.shull.tubes) { // a RIB: two jockey seats amidships, an A-frame arch over the transom (tall tubes) with its light and radome
        const g = SG(null), y = Rn[Rn.length >> 1].yd;
        for (const x of [0.2, -0.7]) if (!inBox([x - 0.3, x + 0.3, -0.3, 0.3, y, y + 0.95])) g.box(x - 0.25, x + 0.25, y, y + 0.55, -0.22, 0.22, SC.enamel, '-y').box(x - 0.25, x + 0.25, y + 0.55, y + 0.9, -0.24, 0.24, SC.rubber); // (a white moulded pedestal, its dark cushion on top: two black boxes read as nothing at 30 m)
        list.push(...g.pieces('near'));
        const xa = H.x0 + 0.55, [ya, ba] = shHullDress(d).edge(xa), zb = Math.max(0.3, ba - shTubeLay(d).r - 0.15), top = ya + 1.9;
        if (!inBox([xa - 0.1, xa + 0.1, -zb, zb, ya, top])) {
          const g2 = SG(null);
          for (const s of [-1, 1]) g2.cyl([xa, ya, s * zb], [xa, top, s * zb], 0.03, 0.03, SC.white, { seg: 6, smooth: false }); // (Ø 6 cm: a tall rod's most, §3.1a)
          g2.cyl([xa, top - 0.03, -zb], [xa, top - 0.03, zb], 0.03, 0.03, SC.white, { seg: 6, smooth: false, caps: [false, false] });
          g2.cyl([xa, top, 0], [xa, top + 0.12, 0], 0.17, 0.17, SC.white, { seg: 10 }).cyl([xa, top + 0.12, 0.3], [xa, top + 0.32, 0.3], 0.025, 0.025, SC.lamp, { seg: 6, smooth: false });
          list.push(...g2.pieces('fine', { tall: true })); DRESS_TALL.add('arch');
        }
      }
      if (one && d.shull.ends && d.shull.ends.fore === 'ramp') { // a landing craft: her well walls (0.9 m) with a walkway inside them, a winch aft and its cable to the ramp
        const g = SG(S), y = Rn[0].yd, bd = Rn[Rn.length >> 1].bd, xa = H.x0 + 0.1, xb = H.x1 - 0.6;
        if (!inBox([xa, xb, -bd, bd, y, y + 0.9])) {
          for (const s of [-1, 1]) g.box(xa, xb, y, y + 0.9, s * (bd - 0.1), s * (bd - 0.02), SC.k(paint, 0.97), '-y').box(xa + 0.1, xb, y + 0.45, y + 0.5, s * (bd - 0.45), s * (bd - 0.1), SC.k(paint, 0.88), '-y' + (s > 0 ? '+z' : '-z'));
          g.box(xa, xa + 0.08, y, y + 0.9, -(bd - 0.1), bd - 0.1, SC.k(paint, 0.97), '-y+z-z');
          list.push(...g.pieces('near'));
          const g2 = SG(null);
          // (the winch over the well walls' top, its cheeks yellow and its drum dark, as a landing craft's kedge winch: under them
          // it was hidden from the side)
          g2.place([xa + 0.6, y, 0], 0).box(-0.3, 0.3, 0, 0.12, -0.45, 0.45, SC.steelDark, '-y').cyl([0, 0.78, -0.36], [0, 0.78, 0.36], 0.26, 0.26, SC.steelDark, { seg: 10 });
          for (const z of [-0.42, 0.42]) g2.slab([[-0.34, 0.12], [0.34, 0.12], [0.22, 1.1], [-0.22, 1.1]], z - 0.05, z + 0.05, SC.yellow);
          g2.frame();
          list.push(...g2.pieces('near'));
          const g3 = SG(null);
          for (const s of [-1, 1]) g3.rod([xa + 0.6, y + 0.78, s * 0.3], [xa + 1.8, y + 0.62, s * 0.3], 0.025, SC.steelDark, 6);
          list.push(...g3.pieces('fine'));
        }
      }
      if (one && d.shull.step != null && !d.shull.tubes) { // a float (its hatch and water rudder) or a flying boat (her mooring hatch and towing eye)
        const fly = d.w > 10, xh = fly ? H.x1 - 2.2 : 0.8, [yh] = D.edge(xh);
        if (!inBox([xh - 0.3, xh + 0.3, -0.3, 0.3, yh, yh + 0.13])) list.push(...FIT.hatch(fly ? 0.5 : 0.36, fly ? 0.5 : 0.3, { at: [xh, yh, 0], S }));
        const g = SG(null);
        if (fly) { const r = Rn[Rn.length - 1], y = Math.max(r.yk + 0.1, H.wl + 0.15), x = shullStem(Rn, y); if (x != null) g.cyl([x - 0.16, y, 0], [x - 0.035, y, 0], 0.04, 0.04, SC.steelDark, { seg: 8 }).cyl([x - 0.035, y - 0.06, 0], [x - 0.035, y + 0.06, 0], 0.03, 0.03, SC.steelDark, { seg: 6, smooth: false }); /* (the eye on the stem, within it: its front 5 mm inside) */ list.push(...g.pieces('fine')); }
        else { const r = Rn[0]; g.box(r.x - 0.32, r.x - 0.02, r.yk + 0.02, r.yk + 0.3, -0.03, 0.03, SC.steelDark).box(r.x - 0.06, r.x + 0.05, r.yk + 0.3, r.yd - 0.05, -0.025, 0.025, SC.steelDark); list.push(...g.pieces('near')); }
      }
      if (HC) { keep(p, 'fit', fk, rec, list); rec = null; }
      add(p, list);
      yield;
    }
    if (HC && HC !== HD_CACHE) for (const p of [...HC.keys()]) if (!kept.has(p)) HC.delete(p); // (a part gone, or with nothing hung: let go; the shared one lets a part go with the part)
    // the shafts and A-brackets to each screw, hung on the screw's rig: the shaft forward from its boss into the hull,
    // two struts from just ahead of the propeller up to the hull's bottom (red: under the waterline; no boss round the shaft:
    // its faces a few cm off the shaft's read as a relief under 3 cm)
    for (const q of ps) {
      const d = q.def;
      if (d.style !== 'screw' || (q.rot || 0) & 3) continue;
      const hz = partZ(q), x0 = q.x + d.w * 0.5, y = q.y, hb = Math.min(0.2, d.w * 0.32) * 0.45;
      const hull = (x) => { let best = null, bz = Infinity; for (const h of hulls) { if (h.rot & 3) continue; const R = partRect(h), dz = Math.abs(hz - partZ(h)); if (x >= R.l && x <= R.r && dz < bz) { best = h; bz = dz; } } return best; }; // (the hull over it: of those along it, the nearest in z (a catamaran's own))
      const bottom = (x) => { const h = hull(x); if (!h) return null; const P = shullRing(h.def.shull, x - h.x).P, K = SHULL_K, z = Math.abs(hz - partZ(h)); let yb = null; for (let j = K - 1; j >= (K + 1) / 2; j--) { const a = j === K - 1 ? 0 : j + 1, ya = P[2 * a], za = Math.abs(P[2 * a + 1]), y2 = P[2 * j], zb = Math.abs(P[2 * j + 1]); if ((za - z) * (zb - z) <= 0 && za !== zb) { yb = h.y + ya + ((y2 - ya) * (z - za)) / (zb - za); break; } } return yb; };
      // (the shaft rises forward at up to 1 in 5 to where it meets her bottom: a screw hung under the keel too)
      let xe = null, sl = 0;
      for (let x = x0 + 0.25; x < x0 + 16; x += 0.25) { const yb = bottom(x); if (yb == null) continue; const need = (yb - y - hb) / (x - x0); if (need <= 0.2) { xe = x + 0.3; sl = Math.max(0, need); break; } }
      if (xe == null) continue;
      const g = SG(null), xs = x0 + 0.55, ys = y + sl * (xs - x0), yb = bottom(xs);
      g.cyl([x0 - 0.02, y, hz], [xe, y + sl * (xe - x0), hz], hb, hb, SC.steelDark, { seg: 10, caps: [true, false] });
      list0: {
        if (yb == null || yb - ys < 0.25) break list0;
        for (const s of [-1, 1]) g.cyl([xs, ys + hb, hz], [xs + 0.3, yb + 0.25, hz + s * Math.min(0.9, (yb - ys) * 0.7)], 0.06, 0.06, SC.red, { seg: 6, smooth: false });
      }
      const rig = vm.items.get(q);
      if (rig) dressRig(vm, rig, g.pieces('near'));
      yield; // (a screw's shaft a slice)
    }
    for (const [p, list] of pieceFor) { hang(p, list); yield; } // (a part's dressing hung a slice)
  }

  // ==== ships: superstructure, drive, kit (WP16c) ====
  // WP16c's region: superDress and its helpers, the FAR rows of its parts (the funnel's and the masts' black tops) and its
  // CTX_USE rows (Object.assign(CTX_USE, { ... })). superDress(vm, parts): called right after shipDress, as it is: roof-edge
  // rails, inclined ladders between levels, roof whips, culled by every other part's box, hung with dressRig on the rigs
  // they belong to. It may be a generator function that yields between steps (the contract's Slicing). a1: a stub.
  Object.assign(CTX_USE, { bridgeL: ['aegis', 'stealth', 'nb'], house: ['aegis', 'stealth', 'nb', 'bay'], hangar: ['aegis', 'stealth', 'nb'], bridge: ['nb'], lattice: ['aegis'] });
  // A building's faces (shKitLay's f): outward normal, the wall frame's U (wall(O, n)'s: x along the face seen from
  // outside) and the projection cutColour cuts that face's openings in. shU: a face coordinate (x on a side, z on an end)
  // as u along U.
  const SHF = { fore: [[1, 0, 0], [0, 0, -1], 'end+'], aft: [[-1, 0, 0], [0, 0, 1], 'end-'], port: [[0, 0, -1], [-1, 0, 0], 'side-'], stbd: [[0, 0, 1], [1, 0, 0], 'side+'] };
  const shU = (f, a) => (f === 'stbd' || f === 'aft' ? a : -a), O3 = [0, 0, 0], N3 = [0, 0, 1];
  function shWallPt(L, f, a, y) { const i = shKitInset(L, f, y), X = L.w / 2, Z = L.D / 2; return f === 'fore' ? [X - i, y, a] : f === 'aft' ? [-X + i, y, a] : f === 'stbd' ? [a, y, Z - i] : [a, y, -Z + i]; }
  // the frame of a wall fitting at face coordinate a and height y on face f (as FIT's wall(O, n) with n = +z: x along the
  // face, y up the wall's own slope (a leaning wall's), z out of it), as a matrix: a fitting built at the origin facing +z
  // is put on the wall by it (shXf), its opening's outline too (shHole)
  function shWallM(L, f, a, y) {
    const V0 = L.levels, n = V0.length;
    let y0 = V0[n - 2][0], y1 = V0[n - 1][0];
    for (let i = 1; i < n; i++) if (y < V0[i][0] - 1e-6) { y0 = V0[i - 1][0]; y1 = V0[i][0]; break; }
    const p0 = shWallPt(L, f, a, y0), p1 = shWallPt(L, f, a, y1), O = shWallPt(L, f, a, y);
    const V = new THREE.Vector3(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]).normalize(), U = new THREE.Vector3(...SHF[f][1]), W = new THREE.Vector3().crossVectors(U, V);
    return new THREE.Matrix4().makeBasis(U, V, W).setPosition(O[0], O[1], O[2]);
  }
  const shXf = (ps, M) => { for (const p of ps) p[0].applyMatrix4(M); return ps; };
  function shHole(M, f, pts) { const v = new THREE.Vector3(), side = f === 'port' || f === 'stbd'; return pts.map(([u, w]) => { v.set(u, w, 0).applyMatrix4(M); return side ? [v.x, v.y] : [v.z, v.y]; }); }
  // a building's plan outline at height y ([[x, z], ...], anticlockwise from its aft port corner): its walls' insets there,
  // its plan corners chamfered (L.ch), the notches open at that height cut from its corners (o.ny: the height that decides
  // which are; y by default); o.roof: the roof's own inset instead; o.ex: further in all round (a roof's walkway)
  function shOutline(L, y, o = {}) {
    const X = L.w / 2, Z = L.D / 2, ex = o.ex || 0, ny = o.ny != null ? o.ny : y, ch = L.ch || 0;
    const I = (f) => (o.roof ? L.roof.e : shKitInset(L, f, y)) + ex;
    const C = [[-X + I('aft'), -Z + I('port')], [X - I('fore'), -Z + I('port')], [X - I('fore'), Z - I('stbd')], [-X + I('aft'), Z - I('stbd')]], out = [];
    for (let k = 0; k < 4; k++) {
      const [cx, cz] = C[k], aftC = k === 0 || k === 3, portC = k <= 1;
      const q = L.notches.find((n) => !(o.roof && n.cover) && ny >= n.y0 - 1e-6 && (aftC ? n.x0 <= -X + 1e-6 : n.x1 >= X - 1e-6) && (portC ? n.z0 <= -Z + 1e-6 : n.z1 >= Z - 1e-6));
      if (q) { const ix = aftC ? q.x1 + ex : q.x0 - ex, iz = portC ? q.z1 + ex : q.z0 - ex; if (k % 2 === 0) out.push([cx, iz], [ix, iz], [ix, cz]); else out.push([ix, cz], [ix, iz], [cx, iz]); }
      else if (ch > 0) { const P = C[(k + 3) % 4], N = C[(k + 1) % 4], up = (A) => { const dx = A[0] - cx, dz = A[1] - cz, l = Math.hypot(dx, dz) || 1; return [cx + (dx / l) * ch, cz + (dz / l) * ch]; }; out.push(up(P), up(N)); }
      else out.push([cx, cz]);
    }
    return out;
  }
  // a building's walls from ya (outline A) up to yb (outline B, the same corners), each edge cut into panels about
  // L.panel wide, each of its own tone (wear: touched-up paint), the foot of the lowest darker up to yFoot
  function shWallsSeg(g, L, A, B, ya, yb, base, yFoot) {
    const m = A.length, Y0 = -L.h / 2, rows = [ya];
    if (ya < yFoot - 1e-6 && yb > yFoot + 1e-6) rows.push(yFoot);
    rows.push(yb);
    for (let k = 0; k < m; k++) {
      const a0 = A[k], a1 = A[(k + 1) % m], b0 = B[k], b1 = B[(k + 1) % m], len = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]);
      if (len < 1e-6) continue;
      const at = (s, y) => { const t = (y - ya) / (yb - ya), px = a0[0] + (a1[0] - a0[0]) * s, pz = a0[1] + (a1[1] - a0[1]) * s, qx = b0[0] + (b1[0] - b0[0]) * s, qz = b0[1] + (b1[1] - b0[1]) * s; return [px + (qx - px) * t, y, pz + (qz - pz) * t]; };
      const P00 = at(0, ya), P10 = at(1, ya), P01 = at(0, yb), e1 = [P10[0] - P00[0], 0, P10[2] - P00[2]], e2 = [P01[0] - P00[0], P01[1] - P00[1], P01[2] - P00[2]];
      let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      if (n[0] * (a1[1] - a0[1]) - n[2] * (a1[0] - a0[0]) < 0) n = n.map((v) => -v); // (outward: the outline runs anticlockwise)
      const np = Math.max(1, Math.round(len / L.panel));
      for (let i = 0; i < np; i++) {
        const s0 = i / np, s1 = (i + 1) / np, c = at((s0 + s1) / 2, (ya + yb) / 2), tone = wear(base, c[0], c[1], c[2]);
        for (let j = 0; j + 1 < rows.length; j++) {
          g.region();
          const q = [[s0, rows[j]], [s1, rows[j]], [s1, rows[j + 1]], [s0, rows[j + 1]]].map(([s, y]) => g.v(at(s, y), n, SC.foot(tone, y - Y0)));
          g.tw(q[0], q[1], q[2], n).tw(q[0], q[2], q[3], n);
        }
      }
    }
  }
  // a flat outline (any simple one, [[x, z], ...]) at height y facing up (s 1) or down (-1)
  function shCap(g, pts, y, s, rgb) {
    const tri = THREE.ShapeUtils.triangulateShape(pts.map(([x, z]) => new THREE.Vector2(x, z)), []);
    g.region();
    const ix = pts.map(([x, z]) => g.v([x, y, z], [0, s, 0], rgb));
    for (const [a, b, c] of tri) g.tw(ix[a], ix[b], ix[c], [0, s, 0]);
  }
  // pieces of a geometry cut (its openings, then its colours), split by paint for a camouflage skin
  // (as steps: [WP16 final] a building's cuts are most of its cost, sliced so a ship built in flight keeps the frame)
  function* shCutAll(geo, Sk, cls, holes, cuts) {
    if (!geo) return [];
    let g2 = geo;
    for (const f of Object.keys(SHF)) if (holes[f].length) g2 = yield* cutColourSteps(g2, holes[f], null, SHF[f][2]);
    for (const [f, poly, rgb] of cuts) g2 = yield* cutColourSteps(g2, [poly], rgb, SHF[f][2]);
    return camoSplit(g2, Sk, cls);
  }
  const SH_ARRAY = hexLin('#59616a'), SH_ROLL = hexLin('#7d858c');
  // a sidelight (fine): its dark housing on the wall and the lens 4 cm proud of it, red to port, green to starboard
  function shSidelight(colour) {
    const g = SG(null), c = colour === 'red' ? SC.navRed : colour === 'green' ? SC.navGreen : SC.lamp;
    g.box(-0.12, 0.12, 0, 0.22, 0, 0.09, SC.steelDark, '-z').box(-0.07, 0.07, 0.04, 0.18, 0.09, 0.13, c, '-z');
    return g.pieces('fine');
  }
  // a compact searchlight (near) for a notch: pedestal, yoke and drum along +x (local), its lens forward
  function shLamp(at, r) {
    const g = SG(null), [x, y, z] = at, yc = y + 0.12 + r;
    g.cyl([x, y, z], [x, y + 0.12, z], 0.05, 0.05, SC.steelDark, { seg: 8, caps: [false, true] }).cyl([x - r * 1.1, yc, z], [x + r * 0.9, yc, z], r, r, SC.white, { seg: 12 }).cyl([x + r * 0.9, yc, z], [x + r * 0.9 + 0.04, yc, z], r * 0.8, r * 0.8, SC.lamp, { seg: 12, caps: [false, true], phase: Math.PI / 12 }); // (the lens's facets between the drum's: never a step under 3 cm beside them)
    for (const s of [-1, 1]) g.box(x - 0.03, x + 0.03, y + 0.1, yc, z + s * (r + 0.005), z + s * (r + 0.04), SC.steelDark, '-y');
    return g.pieces('near');
  }
  // a life-raft canister in its cradle as FIT.raft draws one, lighter for an alcove of eight (seen from the front: 10 sides,
  // the cradles' backs and bottoms left out, the straps open bands 3.5 cm proud): mid 92, fine 40
  function shRaft(at) {
    const g = SG(null), r = 0.3, L = 0.75, o = { seg: 10, phase: Math.PI / 10 };
    g.place(at, 0);
    g.cyl([-L, 0, 0], [-0.12, 0, 0], r, r, SC.white, { ...o, caps: [true, false] }).cyl([-0.12, 0, 0], [0.12, 0, 0], r, r, SC.orange, { ...o, caps: [false, false] }).cyl([0.12, 0, 0], [L, 0, 0], r, r, SC.white, { ...o, caps: [false, true] });
    for (const x of [-0.45, 0.45]) g.box(x - 0.05, x + 0.05, -r - 0.08, -r * 0.55, -r * 0.75, r * 0.75, SC.steelDark, '-y-z');
    const out = g.pieces('mid');
    g.place(at, 0);
    for (const x of [-0.3, 0.3]) g.cyl([x - 0.025, 0, 0], [x + 0.025, 0, 0], r + 0.035, r + 0.035, SC.steelDark, { ...o, caps: [false, false] });
    return out.concat(g.pieces('fine'));
  }
  // an alcove of life-raft canisters in a wall (in the wall frame: u0..u1 across, 0..rows × 0.75 up, dr deep): its sides,
  // back, floor, shelves and canisters in their cradles (FIT.raft), n along each row
  function shRafts(Sk, u0, u1, rows, n, dr) {
    const g = SG(Sk), paint = SC.paint(Sk), hA = rows * 0.75 + 0.05, side = SC.k(paint, 0.86), out = [];
    g.quad([u0, 0, -dr], [u1, 0, -dr], [u1, hA, -dr], [u0, hA, -dr], SC.k(paint, 0.8)).quad([u0, 0, 0], [u0, 0, -dr], [u0, hA, -dr], [u0, hA, 0], side).quad([u1, 0, -dr], [u1, 0, 0], [u1, hA, 0], [u1, hA, -dr], side);
    g.quad([u0, hA, 0], [u0, hA, -dr], [u1, hA, -dr], [u1, hA, 0], SC.k(paint, 0.7)).quad([u0, 0, 0], [u1, 0, 0], [u1, 0, -dr], [u0, 0, -dr], SC.k(paint, 0.9));
    for (let r = 1; r < rows; r++) g.box(u0, u1, r * 0.75 - 0.04, r * 0.75, -dr, 0, SC.k(paint, 0.9));
    out.push(...g.pieces('mid'));
    for (let r = 0; r < rows; r++) for (let i = 0; i < n; i++) out.push(...shRaft([u0 + ((i + 0.5) * (u1 - u0)) / n, r * 0.75 + 0.37, -dr + 0.36]));
    out.hole = [[u0, 0], [u1, 0], [u1, hA], [u0, hA]];
    return out;
  }
  // The buildings (§3.3): the Wheelhouse, the Bridge, the Deckhouse, the Hangar and the Stealth Superstructure, from
  // shKitLay's layout: walls in panels (leaning, raked or faceted as it says), openings cut into them, fittings on them
  // in each wall's own frame, notches, the boat bays, the roof a slab at the box top (its top plain at T2 and with its
  // walkway at T1). As steps ([WP16 final]: a part model built in flight, a far-only stub's, keeps within the frame's slice)
  function* shBuilding(d, Sk, ctx) {
    const L = shKitLay(d, ctx), X = d.w / 2, Y = d.h / 2, Z = (d.depth || d.w) / 2, paint = SC.paint(Sk), list = [], g = SG(Sk);
    const holes = { fore: [], aft: [], port: [], stbd: [] }, cuts = [], th = L.roof ? L.roof.th : 0, yt = Y - th, stealth = d.style === 'shStealth';
    const ys = [...new Set([...L.levels.map((l) => l[0]), ...L.notches.map((n) => n.y0), yt])].filter((y) => y > -Y - 1e-6 && y < yt + 1e-6).sort((a, b) => a - b);
    for (let i = 0; i + 1 < ys.length; i++) { const ya = ys[i], yb = ys[i + 1], ny = (ya + yb) / 2; shWallsSeg(g, L, shOutline(L, ya, { ny }), shOutline(L, yb, { ny }), ya, yb, paint, -Y + 0.4); yield; }
    for (const n of L.notches) { // the notch's floor and, on a wing, its bulwark
      const A = shOutline(L, n.y0, { ny: n.y0 - 0.01 }), xs = A.map((p) => p[0]), zs = A.map((p) => p[1]);
      const x0 = Math.max(n.x0, Math.min(...xs)), x1 = Math.min(n.x1, Math.max(...xs)), z0 = Math.max(n.z0, Math.min(...zs)), z1 = Math.min(n.z1, Math.max(...zs));
      g.quad([x0, n.y0, z0], [x0, n.y0, z1], [x1, n.y0, z1], [x1, n.y0, z0], SC.deck);
      if (n.bulwark) {
        const zo = n.z1 >= Z - 1e-6 ? z1 : z0, zi = zo - Math.sign(zo) * 0.08, zA = zo === z1 ? z0 : z1, xo = n.x0 <= -X + 1e-6 ? x0 : x1, xi = xo - Math.sign(xo) * 0.08, yb = n.y0 + n.bulwark;
        g.box(x0, x1, n.y0, yb, Math.min(zo, zi), Math.max(zo, zi), paint, '-y').box(Math.min(xo, xi), Math.max(xo, xi), n.y0, yb, Math.min(zA, zi), Math.max(zA, zi), paint, '-y');
      }
    }
    const R = th > 0 ? shOutline(L, Y, { roof: true }) : shOutline(L, Y);
    if (th > 0) { shWallsSeg(g, L, R, R, yt, Y, paint, -1e9); shCap(g, R, yt, -1, SC.k(paint, 0.82)); }
    // the fittings on the walls
    yield;
    for (const it of L.items) {
      const f = it.f;
      if (slDue()) yield;
      if (it.k === 'win') {
        const M = shWallM(L, f, 0, it.b0), vl = (it.b1 - it.b0) / M.elements[5], ua = shU(f, it.a0), ub = shU(f, it.a1), u0 = Math.min(ua, ub), u1 = Math.max(ua, ub);
        list.push(...shXf(FIT.windowBand([[u0, 0], [u1, vl]], { at: O3, n: N3, panes: it.panes, S: Sk, depth: 0.06 }), M));
        holes[f].push(shHole(M, f, [[u0, 0], [u1, 0], [u1, vl], [u0, vl]]));
      } else if (it.k === 'port') {
        const M = shWallM(L, f, it.a, it.b), ps = FIT.porthole(it.r, { at: O3, n: N3, S: Sk }), pg = SG(Sk), C = [];
        list.push(...shXf(ps, M)); holes[f].push(shHole(M, f, ps.hole[0].poly));
        // (the hole closed at T2 too: a dark disc 8 cm in, behind the porthole's own glass)
        for (let k = 0; k < 12; k++) C.push(pg.v([it.r * Math.cos((k / 12) * TAU), it.r * Math.sin((k / 12) * TAU), -0.08], [0, 0, 1], SC.winBack));
        for (let k = 1; k + 1 < 12; k++) pg.tw(C[0], C[k], C[k + 1], [0, 0, 1]);
        list.push(...shXf(pg.pieces('mid'), M));
      } else if (it.k === 'door') list.push(...shXf(FIT.door(it.w, it.h, { at: O3, n: N3, S: Sk }), shWallM(L, f, it.a, -Y)));
      else if (it.k === 'louvre') list.push(...shXf(FIT.vent('louvre', { at: O3, n: N3, w: it.w, h: it.h, S: Sk }), shWallM(L, f, it.a, it.b)));
      else if (it.k === 'ladder') list.push(...shXf(FIT.ladder(it.h, { at: O3, n: N3, S: Sk }), shWallM(L, f, it.a, -Y)));
      else if (it.k === 'light') list.push(...shXf(shSidelight(it.rgb), shWallM(L, f, it.a, it.b)));
      else if (it.k === 'rafts') {
        const M = shWallM(L, f, 0, it.b0), ua = shU(f, it.a0), ub = shU(f, it.a1), ps = shRafts(Sk, Math.min(ua, ub), Math.max(ua, ub), it.rows, it.n, 0.72);
        list.push(...shXf(ps, M)); holes[f].push(shHole(M, f, ps.hole));
      } else if (it.k === 'array') { // (a darker octagon in the wall, a frame 4 cm proud round it)
        const M = shWallM(L, f, it.a, it.b), oct = (r) => Array.from({ length: 8 }, (_, k) => [r * Math.cos(((k + 0.5) * TAU) / 8), r * Math.sin(((k + 0.5) * TAU) / 8)]);
        cuts.push([f, shHole(M, f, oct(it.r)), SH_ARRAY]);
        const fr = SG(Sk), A = oct(it.r + 0.02), B = oct(it.r - 0.1), fc = SC.k(paint, 0.92);
        for (let k = 0; k < 8; k++) {
          const k1 = (k + 1) % 8, a0 = A[k], a1 = A[k1], b0 = B[k], b1 = B[k1], mx = (a0[0] + a1[0]) / 2, my = (a0[1] + a1[1]) / 2, l = Math.hypot(mx, my);
          fr.quad([a0[0], a0[1], 0.04], [a1[0], a1[1], 0.04], [b1[0], b1[1], 0.04], [b0[0], b0[1], 0.04], fc);
          fr.region(); { const q = [fr.v([a0[0], a0[1], 0], [mx / l, my / l, 0], fc), fr.v([a1[0], a1[1], 0], [mx / l, my / l, 0], fc), fr.v([a1[0], a1[1], 0.04], [mx / l, my / l, 0], fc), fr.v([a0[0], a0[1], 0.04], [mx / l, my / l, 0], fc)]; fr.tw(q[0], q[1], q[2], [mx, my, 0]).tw(q[0], q[2], q[3], [mx, my, 0]); }
          fr.region(); { const q = [fr.v([b0[0], b0[1], 0], [-mx / l, -my / l, 0], fc), fr.v([b1[0], b1[1], 0], [-mx / l, -my / l, 0], fc), fr.v([b1[0], b1[1], 0.04], [-mx / l, -my / l, 0], fc), fr.v([b0[0], b0[1], 0.04], [-mx / l, -my / l, 0], fc)]; fr.tw(q[0], q[1], q[2], [-mx, -my, 0]).tw(q[0], q[2], q[3], [-mx, -my, 0]); }
        }
        list.push(...shXf(fr.pieces('near'), M));
      } else if (it.k === 'roller') { // (the hangar's roller door 10 cm into its aft wall, its slats in bands of tone)
        const M = shWallM(L, f, 0, -Y), ua = shU(f, it.a0), ub = shU(f, it.a1), u0 = Math.min(ua, ub), u1 = Math.max(ua, ub), hb = it.b1 + Y, rg = SG(Sk), dp = 0.1;
        for (let v = 0, i = 0; v < hb - 1e-6; v += 0.3, i++) { const v1 = Math.min(hb, v + 0.3), c = SC.k(SH_ROLL, i % 2 ? 0.93 : 1); rg.quad([u0, v, -dp], [u1, v, -dp], [u1, v1, -dp], [u0, v1, -dp], c); }
        rg.quad([u0, 0, 0], [u0, 0, -dp], [u0, hb, -dp], [u0, hb, 0], SC.k(paint, 0.85)).quad([u1, 0, -dp], [u1, 0, 0], [u1, hb, 0], [u1, hb, -dp], SC.k(paint, 0.85)).quad([u0, hb, 0], [u0, hb, -dp], [u1, hb, -dp], [u1, hb, 0], SC.k(paint, 0.7));
        list.push(...shXf(rg.pieces('mid'), M)); holes[f].push(shHole(M, f, [[u0, 0], [u1, 0], [u1, hb], [u0, hb]]));
      } else if (it.k === 'flushDoor') { // (a stealth door: its panel 5 cm in, the recess's sides and its back mid)
        const M = shWallM(L, f, it.a, -Y), u0 = -it.w / 2, u1 = it.w / 2, v1 = it.h, dp = 0.05, rg = SG(Sk), sc = SC.k(paint, 0.85);
        rg.quad([u0, 0, 0], [u0, 0, -dp], [u0, v1, -dp], [u0, v1, 0], sc).quad([u1, 0, 0], [u1, v1, 0], [u1, v1, -dp], [u1, 0, -dp], sc);
        rg.quad([u0, 0, 0], [u1, 0, 0], [u1, 0, -dp], [u0, 0, -dp], SC.k(paint, 0.8)).quad([u0, v1, 0], [u0, v1, -dp], [u1, v1, -dp], [u1, v1, 0], SC.k(paint, 0.7));
        rg.quad([u0, 0, -dp], [u1, 0, -dp], [u1, v1, -dp], [u0, v1, -dp], SC.k(paint, 0.9));
        list.push(...shXf(rg.pieces('mid'), M)); holes[f].push(shHole(M, f, [[u0, 0], [u1, 0], [u1, v1], [u0, v1]]));
      }
    }
    if (L.band) for (const f of ['fore', 'stbd', 'port']) { // (the stealth front's flush window band, round the front of each side: its glass in a 5 cm recess)
      const a0 = f === 'fore' ? -Z + 0.8 : X - 6, a1 = f === 'fore' ? Z - 0.8 : X - 1.2, M = shWallM(L, f, 0, L.band.y0), vl = (L.band.y1 - L.band.y0) / M.elements[5], ua = shU(f, a0), ub = shU(f, a1), u0 = Math.min(ua, ub), u1 = Math.max(ua, ub);
      list.push(...shXf(FIT.windowBand([[u0, 0], [u1, vl]], { at: [0, 0, 0], n: [0, 0, 1], panes: Math.max(2, Math.round((u1 - u0) / 1.6)), S: Sk, depth: 0.05 }), M));
      holes[f].push(shHole(M, f, [[u0, 0], [u1, 0], [u1, vl], [u0, vl]]));
    }
    for (const n of L.notches) { // what stands in a notch
      const bw = n.bulwark ? 0.08 : 0, zc = n.z1 >= Z - 1e-6 ? (n.z0 + Math.min(n.z1, Z - L.e) - bw) / 2 : (Math.max(n.z0, -Z + L.e) + bw + n.z1) / 2, aftN = n.x0 <= -X + 1e-6; // (between the wall and the bulwark)
      if (n.kit.includes('searchlight')) list.push(...shLamp([aftN ? n.x0 + 1.0 : n.x0 + 0.22, n.y0, zc], 0.1));
      if (n.kit.includes('horn')) { const hg = SG(null), x = n.x0 + 0.08, y = n.y0 + (n.cover ? 0.28 : 0.45) /* (under a roof run on over the notch: below its slab) */; hg.cyl([x, n.y0, zc], [x, y, zc], 0.025, 0.025, SC.steelDark, { seg: 6, caps: [false, false] }).cyl([x - 0.06, y, zc], [x + 0.2, y, zc], 0.03, 0.08, SC.k(paint, 0.95), { seg: 10 }); list.push(...hg.pieces('fine')); }
      if (n.kit.includes('pelorus')) { const pg = SG(null), x = n.x0 + 1.6; pg.cyl([x, n.y0, zc], [x, n.y0 + 1.0, zc], 0.05, 0.05, SC.steelDark, { seg: 8, caps: [false, false] }).cyl([x, n.y0 + 1.0, zc], [x, n.y0 + 1.1, zc], 0.13, 0.13, SC.bronze, { seg: 12 }); list.push(...pg.pieces('fine')); }
    }
    if (L.bay) { // the boat bays: each side's recess, its boat filling the lower half to the face, the davit over it
      const B = L.bay, hb = B.y1 + Y;
      for (const f of ['stbd', 'port']) {
        const M = shWallM(L, f, 0, -Y), s = f === 'stbd' ? 1 : -1, ua = shU(f, B.x0), ub = shU(f, B.x1), u0 = Math.min(ua, ub), u1 = Math.max(ua, ub), rg = SG(Sk), dz = B.dz;
        rg.quad([u0, 0, -dz], [u1, 0, -dz], [u1, hb, -dz], [u0, hb, -dz], SC.k(paint, 0.78)).quad([u0, 0, 0], [u0, 0, -dz], [u0, hb, -dz], [u0, hb, 0], SC.k(paint, 0.84)).quad([u1, 0, -dz], [u1, 0, 0], [u1, hb, 0], [u1, hb, -dz], SC.k(paint, 0.84)).quad([u0, hb, 0], [u0, hb, -dz], [u1, hb, -dz], [u1, hb, 0], SC.k(paint, 0.66));
        list.push(...shXf(rg.pieces('mid'), M)); holes[f].push(shHole(M, f, [[u0, 0], [u1, 0], [u1, hb], [u0, hb]]));
        const zF = s * (Z - L.e - 0.05), zB = s * (Z - L.e - dz + 0.1), bt = SG(null), yb = -Y + 0.05, hull = SC.k(SC.lowVis, 1.1), tube = SC.k(SC.orange, 0.85);
        bt.slab([[-2.8, yb + 0.18], [-2.75, yb], [1.7, yb], [2.8, yb + 0.55], [2.8, yb + 0.75], [-2.8, yb + 0.75]], Math.min(zF, zB), Math.max(zF, zB), hull);
        bt.slab([[-2.8, yb + 0.75], [2.8, yb + 0.75], [2.55, yb + 1.2], [-2.8, yb + 1.2]], Math.min(zF, zB), Math.max(zF, zB), tube);
        const zc = (zF + zB) / 2;
        bt.box(-0.9, -0.1, yb + 1.2, yb + 1.75, zc - 0.4, zc + 0.4, SC.white, '-y');
        list.push(...bt.pieces('mid'));
        const dv = SG(null);
        for (const x of [-2.2, 2.2]) dv.rod([x, B.y1 - 0.06, zB - s * 0.02], [x, B.y1 - 0.06, zF - s * 0.25], 0.06, SC.steelDark, 6).rod([x, B.y1 - 0.12, zc], [x, yb + 1.24, zc], 0.025, SC.steelDark, 6);
        list.push(...dv.pieces('fine'));
      }
    }
    yield;
    const T = g.take();
    yield;
    list.push(...(yield* shCutAll(T.vc, Sk, 'mid', holes, cuts)));
    list.push(...(yield* shCutAll(T.camo, Sk, 'mid', holes, cuts)));
    // the roof's top: plain at T2 (midOnly), its walkway darker inside a margin at T1 (near), the same planes
    const gt = SG(null);
    shCap(gt, R, Y, 1, SC.deck);
    const top = gt.take().vc, inner = th > 0 ? shOutline(L, Y, { roof: true, ex: 0.4 }) : shOutline(L, Y, { ex: 0.4 });
    let topN = yield* cutColourSteps(top, [inner], SC.nonSkid, 'plan');
    if (stealth) { // (its roof's flush hatches as tone steps: a recess would sink under whatever stands on the roof)
      const sq = (x, z, a) => [[x - a, z - a], [x + a, z - a], [x + a, z + a], [x - a, z + a]];
      topN = yield* cutColourSteps(topN, [sq(-X + 2.2, 0, 0.5), sq(X - 7.5, -Z + 2, 0.4)], SC.k(SC.nonSkid, 0.8), 'plan');
    }
    list.push([top, 'shipVC', 'midOnly'], [topN, 'shipVC', 'near']);
    return node(list);
  }
  // The Funnel (§3.3): a casing (aft face 0.2 m in, for its ladder) tapering 6 % to the foot of its black cap, the cap
  // flaring back out to the box at a top raked 0.44 m down aft, two uptakes standing out of it to the box top with rims and
  // their dark mouths, louvred intake grilles let into each side, a whistle, the ladder up its aft face
  function* shFunnel(d, Sk) { // (as steps: [WP16 final])
    const X = d.w / 2, Y = d.h / 2, Z = (d.depth || d.w) / 2, paint = SC.paint(Sk), list = [], L = shKitLay(d), F = L.funnel, rc = 0.45, rk = F.rake;
    const xb0 = -X + 0.2, xb1 = X - 0.02, zb = Z - 0.02, cx = (xb0 + xb1) / 2, xt0 = -X + 0.03, xt1 = X - 0.03, zt = Z - 0.03;
    const rr = (x0, x1, z, r) => { const out = [], C = [[x1 - r, z - r, 0], [x0 + r, z - r, Math.PI / 2], [x0 + r, -z + r, Math.PI], [x1 - r, -z + r, 1.5 * Math.PI]]; for (const [ax, az, a0] of C) for (let k = 0; k <= 3; k++) { const a = a0 + (k / 3) * (Math.PI / 2); out.push([ax + r * Math.cos(a), az + r * Math.sin(a), Math.cos(a), Math.sin(a)]); } return out; }; // ([x, z, nx, nz]: anticlockwise from the fore starboard corner)
    const B0 = rr(xb0, xb1, zb, rc), T0 = rr(xt0, xt1, zt, rc), m = B0.length, yTop = (x) => Y - 0.04 - (rk * (xt1 - x)) / (xt1 - xt0);
    const sAt = (y) => 1 - (F.tp * (y + Y)) / d.h, P = (k, y) => { const s = sAt(y); return [cx + (B0[k][0] - cx) * s, y, B0[k][1] * s]; };
    // (the cap's foot on a plane raked as its top, at each point's own place on the tapered casing: its facets flat)
    const yc = B0.map(([x0]) => { let y = yTop(x0) - F.cap; for (let i = 0; i < 6; i++) y = yTop(cx + (x0 - cx) * sAt(y)) - F.cap; return y; });
    const g = SG(Sk);
    // the casing, in columns (one per outline point, its normal the outline's): the foot band, then up to the cap
    for (let k = 0; k < m; k++) {
      const k1 = (k + 1) % m, rows = [-Y, -Y + 0.4, null];
      for (let j = 0; j < 2; j++) {
        g.region();
        const ya = (kk) => (j ? -Y + 0.4 : -Y), yb = (kk) => (j ? yc[kk] : -Y + 0.4), tone = wear(paint, (B0[k][0] + B0[k1][0]) / 2, 0, (B0[k][1] + B0[k1][1]) / 2);
        const col = (y) => SC.foot(tone, y + Y), n0 = [B0[k][2], 0.03, B0[k][3]], n1 = [B0[k1][2], 0.03, B0[k1][3]];
        const q = [g.v(P(k, ya(k)), n0, col(ya(k))), g.v(P(k1, ya(k1)), n1, col(ya(k1))), g.v(P(k1, yb(k1)), n1, col(yb(k1))), g.v(P(k, yb(k)), n0, col(yb(k)))];
        const w = [(B0[k][2] + B0[k1][2]) / 2, 0, (B0[k][3] + B0[k1][3]) / 2];
        g.tw(q[0], q[1], q[2], w).tw(q[0], q[2], q[3], w);
        void rows;
      }
    }
    // the grilles' openings and recesses (in the flat of each side, between its corners)
    const gx0 = 0.3 - 0.8, gx1 = 0.3 + 0.8, gy0 = -Y + 1.6, gy1 = -Y + 3.0, holes = [], grill = SG(Sk), dark = SC.k(paint, 0.55);
    for (const s of [1, -1]) {
      const zw = (y) => s * zb * sAt(y), zbk = zw(gy1) - s * 0.12;
      const quad = (a, b, c, e, rgb) => grill.quad(a, b, c, e, rgb);
      if (s > 0) quad([gx0, gy0, zbk], [gx1, gy0, zbk], [gx1, gy1, zbk], [gx0, gy1, zbk], dark);
      else quad([gx1, gy0, zbk], [gx0, gy0, zbk], [gx0, gy1, zbk], [gx1, gy1, zbk], dark);
      holes.push([s > 0 ? 'side+' : 'side-', [[gx0, gy0], [gx1, gy0], [gx1, gy1], [gx0, gy1]]]);
      const sideC = SC.k(paint, 0.8);
      g.region(); // (the recess's sides, from the wall's face back to it)
      const R = (x, y, z) => grill.v([x, y, z], [0, 0, s], sideC);
      grill.region();
      for (const [a, b, n] of [[[gx0, gy1], [gx1, gy1], [0, -1, 0]], [[gx1, gy0], [gx0, gy0], [0, 1, 0]], [[gx0, gy0], [gx0, gy1], [1, 0, 0]], [[gx1, gy1], [gx1, gy0], [-1, 0, 0]]]) {
        grill.region();
        const q = [grill.v([a[0], a[1], zw(a[1])], n, sideC), grill.v([b[0], b[1], zw(b[1])], n, sideC), grill.v([b[0], b[1], zbk], n, sideC), grill.v([a[0], a[1], zbk], n, sideC)];
        grill.tw(q[0], q[1], q[2], n).tw(q[0], q[2], q[3], n);
      }
      void R;
      for (let y = gy0 + 0.05; y + 0.05 <= gy1 - 0.05 + 1e-6; y += 0.15) grill.box(gx0, gx1, y, y + 0.05, Math.min(zbk, zbk + s * 0.06), Math.max(zbk, zbk + s * 0.06), SC.k(paint, 0.88));
    }
    yield;
    // the cap: from the casing's top outline flaring out to the box, black; its top a plane raked aft
    // The cap: its top ring, and its foot ring that ring scaled down about one point (so each facet is flat) to sit 3.5 cm
    // inside the casing's top all round, on the casing's raked top plane; a ledge in that plane between them
    const gc = SG(null), soot = SC.soot, bk = rk / (xt1 - xt0), ak = Y - 0.04 - bk * xt1, sMin = Math.min(...yc.map(sAt));
    const nu = Math.min((((xb1 - xb0) / 2) * sMin - 0.035) / ((xt1 - xt0) / 2), (zb * sMin - 0.035) / zt), cxt = (xt0 + xt1) / 2;
    const a2x = (cx - nu * cxt) / (1 - nu), a2y = ak + bk * a2x - F.cap / (1 - nu);
    const Q = T0.map(([x, z]) => [a2x + nu * (x - a2x), a2y + nu * (yTop(x) - a2y), nu * z]);
    gc.region();
    { const ln = [-bk, 1, 0], lc = SC.k(soot, 0.8); for (let k = 0; k < m; k++) { const k1 = (k + 1) % m, q = [gc.v(P(k, yc[k]), ln, lc), gc.v(P(k1, yc[k1]), ln, lc), gc.v(Q[k1], ln, lc), gc.v(Q[k], ln, lc)]; gc.tw(q[0], q[1], q[2], ln).tw(q[0], q[2], q[3], ln); } }
    for (let k = 0; k < m; k++) {
      const k1 = (k + 1) % m;
      gc.region();
      const n0 = [T0[k][2], -0.25, T0[k][3]], n1 = [T0[k1][2], -0.25, T0[k1][3]];
      const q = [gc.v(Q[k], n0, soot), gc.v(Q[k1], n1, soot), gc.v([T0[k1][0], yTop(T0[k1][0]), T0[k1][1]], n1, soot), gc.v([T0[k][0], yTop(T0[k][0]), T0[k][1]], n0, soot)];
      const w = [(T0[k][2] + T0[k1][2]) / 2, 0, (T0[k][3] + T0[k1][3]) / 2];
      gc.tw(q[0], q[1], q[2], w).tw(q[0], q[2], q[3], w);
    }
    const tn = [-rk / (xt1 - xt0), 1, 0], topC = SC.k(soot, 0.75);
    gc.region();
    { const c0 = gc.v([cx, yTop(cx), 0], tn, topC), ring = T0.map(([x, z]) => gc.v([x, yTop(x), z], tn, topC)); for (let k = 0; k < m; k++) gc.tw(c0, ring[k], ring[(k + 1) % m], tn); }
    // the uptakes: out of the cap's top to the box top, a rim round each and its mouth 4 cm down inside it
    for (const [ux, , ur] of F.ups) {
      const x = cx + ux, y0 = yTop(x + ur) - 0.08;
      gc.cyl([x, y0, 0], [x, Y - 0.12, 0], ur, ur, SC.k(soot, 1.15), { seg: 16, caps: [false, false] });
      gc.place([x, 0, 0]).lathe([[ur + 0.05, Y - 0.12], [ur + 0.05, Y], [ur, Y], [ur, Y - 0.05], [0.001, Y - 0.05]], (px, py) => (py > Y - 0.01 ? soot : SC.k(soot, 0.35)), { seg: 16, crease: 0.3 }).frame();
    }
    // the openings cut from the casing, which is then classed; the rest
    const T = g.take();
    for (const geo of [T.vc, T.camo]) { if (!geo) continue; let c = geo; for (const [proj, poly] of holes) c = yield* cutColourSteps(c, [poly], null, proj); list.push(...camoSplit(c, Sk, 'mid')); }
    list.push(...grill.pieces('mid'), ...gc.pieces('mid'));
    // the whistle on the cap's top between the uptakes, the ladder up the aft face (fine)
    const fn = SG(null), wx = cx, wy = yTop(cx);
    fn.cyl([wx, wy - 0.02, 1.0], [wx, wy + 0.12, 1.0], 0.03, 0.03, SC.steelDark, { seg: 6, caps: [false, true] }).cyl([wx - 0.02, wy + 0.17, 1.0], [wx + 0.22, wy + 0.17, 1.0], 0.04, 0.07, SC.bronze, { seg: 8 });
    list.push(...fn.pieces('fine'));
    const za = L.items.find((it) => it.k === 'ladder').a, ytl = yTop(xt0) - F.cap - 0.3, xa1 = cx + (xb0 - cx) * sAt(ytl);
    list.push(...FIT.ladder(0, { at: [xb0 - 0.15, -Y, za], to: [xa1 - 0.15, ytl, za], n: [-1, 0, 0], S: Sk }));
    return node(list);
  }
  // A mast: the Lattice Mast's truss raked aft (a raked tripod on an area-defence ship), its bays braced, a platform with
  // its rail and two ESM domes, the yard with its lights, the top block at the box top a radar stands on, sooty above
  // 1.5 m from its top; the Pole Mast's tapered pole, yard, lights and block, its top black
  function* shMast(d, Sk, ctx) { // (as steps: [WP16 final])
    const X = d.w / 2, Y = d.h / 2, Z = (d.depth || d.w) / 2, L = shKitLay(d, ctx), M = L.mast, paint = SC.paint(Sk), soot = SC.soot, ys = Y - M.soot, list = [];
    const mid = SG(Sk), near = SG(Sk), fine = SG(null), col = (y) => (y > ys ? soot : paint);
    if (M.pole) {
      const B = M.block;
      mid.lathe([[M.r0, M.y0], [M.r0 + (M.r1 - M.r0) * ((ys - M.y0) / (M.y1 - M.y0)), ys]], paint, { seg: 10, caps: [false, false] }).lathe([[M.r0 + (M.r1 - M.r0) * ((ys - M.y0) / (M.y1 - M.y0)), ys], [M.r1, M.y1]], soot, { seg: 10, caps: [false, false] });
      mid.box(-B.hx, B.hx, B.y0, B.y1, -B.hz, B.hz, soot);
      mid.cyl([0, M.yard.y, -M.yard.half], [0, M.yard.y, M.yard.half], 0.03, 0.03, paint, { seg: 6 });
      near.cyl([0, -Y, 0], [0, -Y + 0.08, 0], M.r0 + 0.06, M.r0 + 0.06, SC.k(paint, 0.9), { seg: 12 });
      for (const s of [-1, 1]) fine.box(-0.04, 0.04, M.yard.y - 0.16, M.yard.y - 0.03, s * (M.yard.half - 0.1), s * (M.yard.half - 0.02), s > 0 ? SC.navGreen : SC.navRed);
      fine.box(M.r1 + 0.0, M.r1 + 0.12, B.y0 - 0.3, B.y0 - 0.12, -0.05, 0.05, SC.lamp, '-x'); // (the masthead light on its front)
    } else {
      const top = (k) => k, yt = M.y1, legs = [];
      if (M.tripod) legs.push([[X - 0.2, -Y, 0], [0.35 - M.rake, yt, 0]], [[-X + 0.2, -Y, Z - 0.2], [-0.4 - M.rake, yt, 0.4]], [[-X + 0.2, -Y, -Z + 0.2], [-0.4 - M.rake, yt, -0.4]]);
      else for (const [sx, sz] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) legs.push([[sx * M.foot[0], -Y, sz * M.foot[1]], [sx * M.top[0] - M.rake, yt, sz * M.top[1]]]);
      const at = (l, y) => { const [a, b] = legs[l], t = (y - a[1]) / (b[1] - a[1]); return [a[0] + (b[0] - a[0]) * t, y, a[2] + (b[2] - a[2]) * t]; };
      for (let l = 0; l < legs.length; l++) mid.rod(legs[l][0], at(l, ys), M.r, paint, 6).rod(at(l, ys), legs[l][1], M.r, soot, 6);
      const nb = 5, n = legs.length;
      for (let i = 1; i <= nb; i++) {
        const ya = -Y + ((yt + Y) * (i - 1)) / nb + (i === 1 ? 0.12 : 0), yb = -Y + ((yt + Y) * i) / nb - (i === nb ? 0.12 : 0);
        for (let l = 0; l < n; l++) {
          const l1 = (l + 1) % n;
          // (each face's hexagons turned its own way: two braces meeting at a leg never share a plane)
          if (i < nb) mid.cyl(at(l, yb), at(l1, yb), M.r * 0.55, M.r * 0.55, col(yb), { seg: 6, smooth: false, phase: Math.PI / 18 + (l * Math.PI) / (6 * n) });
          near.cyl(at(l, ya), at(l1, yb), M.r * 0.5, M.r * 0.5, col((ya + yb) / 2), { seg: 6, smooth: false, phase: Math.PI / 12 + (l * Math.PI) / (6 * n) });
        }
      }
      yield;
      const cxAt = (y) => legs.reduce((s, _, l) => s + at(l, y)[0], 0) / legs.length, P = M.plat[0], ox = cxAt(P.y), pr = Math.min(P.r, X - 0.02 - Math.abs(ox)), pz = Math.min(pr, Z - 0.42);
      mid.box(ox - pr, ox + pr, P.y - 0.08, P.y, -pz, pz, SC.k(paint, 0.92));
      for (const dm of M.domes) { const z = Math.sign(dm.z) * (pz + 0.2), r = Math.min(dm.r, 0.2); mid.box(ox - 0.15, ox + 0.15, P.y - 0.08, P.y, Math.min(Math.sign(dm.z) * pz, z + 0.08 * Math.sign(dm.z)), Math.max(Math.sign(dm.z) * pz, z + 0.08 * Math.sign(dm.z)), SC.k(paint, 0.92), dm.z > 0 ? '-z' : '+z'); mid.cyl([ox, P.y, z], [ox, P.y + 0.1, z], 0.05, 0.05, SC.steelDark, { seg: 6, caps: [false, false] }).place([ox, 0, z]).lathe([[r, P.y + 0.1], [r, P.y + 0.1 + r * 0.6], [r * 0.7, P.y + 0.1 + r * 1.3], [0.001, P.y + 0.1 + r * 1.55]].map(([q, y]) => [q, y]), SC.white, { seg: 12 }).frame(); }
      mid.frame();
      fine.frame();
      const ri = 0.07, rp = [[ox - pr + ri, P.y, -pz + ri], [ox + pr - ri, P.y, -pz + ri], [ox + pr - ri, P.y, pz - ri], [ox - pr + ri, P.y, pz - ri], [ox - pr + ri, P.y, -pz + ri + 0.9]]; // (open at the aft port corner: the way up)
      list.push(...FIT.railRun(rp, { h: 0.9, n: 2, step: 1.0, S: Sk }));
      const Yd = M.yard, yx = cxAt(Yd.y);
      mid.cyl([yx, Yd.y, -Yd.half], [yx, Yd.y, Yd.half], 0.05, 0.05, paint, { seg: 6 });
      for (const s of [-1, 1]) fine.box(yx - 0.06, yx + 0.06, Yd.y - 0.22, Yd.y - 0.05, s * (Yd.half - 0.14), s * (Yd.half - 0.02), s > 0 ? SC.navGreen : SC.navRed, '+y');
      fine.box(yx + 0.4, yx + 0.43, Yd.y - 0.9, Yd.y - 0.05, Yd.half - 0.5, Yd.half - 0.3, SC.navRed); // (a pennant hung from the yard's starboard arm)
      const B = M.block;
      mid.box(-B.hx, B.hx, B.y0, B.y1, -B.hz, B.hz, soot);
      void top;
    }
    yield;
    list.push(...mid.pieces('mid'));
    yield;
    list.push(...near.pieces('near'), ...fine.pieces('fine'));
    return node(list);
  }
  // The Helicopter Deck: its slab to the box top (plain at T2; marked at T1: the deck-edge line, the line-up line, the
  // landing circle, tie-down spots), the haul-down groove let into it, the beams under it, edge lights and the safety nets
  // dropping from its edges
  function* shHelipad(d, Sk) { // (as steps: [WP16 final] its markings' cuts sliced)
    const X = d.w / 2, Y = d.h / 2, Z = (d.depth || d.w) / 2, L = shKitLay(d), P = L.pad, hw = P.hw, paint = SC.paint(Sk), list = [], yt = Y - 0.12, G = P.groove;
    const g = SG(Sk);
    g.box(-X, X, yt, Y, -hw, hw, paint, '+y');
    for (const x of [-X + 0.6, -X + 4.4, -0.2, X - 4.4, X - 0.6]) g.box(x - 0.12, x + 0.12, -Y, yt, -hw + 0.3, hw - 0.3, SC.k(paint, 0.85), '+y');
    for (const s of [-1, 1]) g.box(-X + 0.3, X - 0.3, -Y + 0.06, yt, s * (hw - 0.6) - 0.1, s * (hw - 0.6) + 0.1, SC.k(paint, 0.8), '+y+x-x');
    // (the groove's sides and bottom, 6 cm down)
    const Q = (p, n, rgb) => { g.region(); const q = p.map((v) => g.v(v, n, rgb)); g.tw(q[0], q[1], q[2], n).tw(q[0], q[2], q[3], n); }, yg = Y - G.d, gw = G.w / 2;
    Q([[G.x0, yg, -gw], [G.x1, yg, -gw], [G.x1, yg, gw], [G.x0, yg, gw]], [0, 1, 0], SC.k(SC.steelDark, 0.9));
    Q([[G.x0, yg, gw], [G.x1, yg, gw], [G.x1, Y, gw], [G.x0, Y, gw]], [0, 0, -1], SC.steelDark); Q([[G.x0, yg, -gw], [G.x1, yg, -gw], [G.x1, Y, -gw], [G.x0, Y, -gw]], [0, 0, 1], SC.steelDark);
    Q([[G.x0, yg, -gw], [G.x0, yg, gw], [G.x0, Y, gw], [G.x0, Y, -gw]], [1, 0, 0], SC.steelDark); Q([[G.x1, yg, -gw], [G.x1, yg, gw], [G.x1, Y, gw], [G.x1, Y, -gw]], [-1, 0, 0], SC.steelDark);
    list.push(...g.pieces('mid'));
    const gt = SG(null), slot = [[G.x0, -G.w / 2], [G.x1, -G.w / 2], [G.x1, G.w / 2], [G.x0, G.w / 2]];
    gt.quad([-X, Y, -hw], [-X, Y, hw], [X, Y, hw], [X, Y, -hw], SC.nonSkid);
    const plain = gt.take().vc, top = yield* cutColourSteps(plain, [slot], null, 'plan');
    const rect = (x0, x1, z0, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], disc = (r, n = 28) => Array.from({ length: n }, (_, k) => [P.circle.x + r * Math.cos((k / n) * TAU), r * Math.sin((k / n) * TAU)]);
    const E = P.edge, R = P.circle.r, t = P.circle.t;
    // (cut in the order that leaves the fewest triangles: the edge line, the circle, the line-up line, the tie-down spots,
    // the groove's slot last, as the plain top has it)
    let marked = yield* cutColourSteps(plain, [rect(-X + E.inset, X - E.inset, -hw + E.inset, hw - E.inset)], SC.white, 'plan');
    marked = yield* cutColourSteps(marked, [rect(-X + E.inset + E.t, X - E.inset - E.t, -hw + E.inset + E.t, hw - E.inset - E.t)], SC.nonSkid, 'plan');
    marked = yield* cutColourSteps(marked, [disc(R + t / 2)], SC.yellow, 'plan');
    marked = yield* cutColourSteps(marked, [disc(R - t / 2)], SC.nonSkid, 'plan');
    marked = yield* cutColourSteps(marked, [rect(-X + E.inset + E.t + 0.6, X - E.inset - E.t - 0.6, -P.lineUp.t / 2, P.lineUp.t / 2)], SC.white, 'plan');
    const spots = [];
    for (const [x, z] of [[-R * 0.55, -R * 0.55], [R * 0.55, -R * 0.55], [-R * 0.55, R * 0.55], [R * 0.55, R * 0.55], [0, -R * 0.75], [0, R * 0.75]]) spots.push(rect(x - 0.15, x + 0.15, z - 0.15, z + 0.15));
    marked = yield* cutColourSteps(marked, spots, SC.k(SC.nonSkid, 0.7), 'plan');
    marked = yield* cutColourSteps(marked, [slot], null, 'plan');
    list.push([top, 'shipVC', 'midOnly'], [marked, 'shipVC', 'near']);
    // edge lights on the deck's sides, the nets: a frame along the outer edge, struts out to it, strands between (fine)
    const fn = SG(null);
    for (let i = 0; i < P.lights; i++) { const x = -X + 0.5 + ((2 * X - 1) * i) / (P.lights - 1); for (const s of [-1, 1]) fn.box(x - 0.08, x + 0.08, yt, Y, s * hw, s * (hw + 0.06), i % 2 ? SC.navGreen : SC.lamp, s > 0 ? '-z' : '+z'); }
    const zo = Z - 0.04, yo = Y - 0.06 - P.net.drop;
    for (const s of [-1, 1]) {
      fn.cyl([-X + 0.1, yo, s * zo], [X - 0.1, yo, s * zo], 0.03, 0.03, SC.steelDark, { seg: 6 });
      for (let x = -X + 0.3; x <= X - 0.3 + 1e-6; x += (2 * X - 0.6) / 8) fn.rod([x, Y - 0.08, s * (hw + 0.07)], [x, yo, s * zo], 0.03, SC.steelDark, 5);
      for (let x = -X + 0.4; x < X - 0.2; x += 0.5) fn.rod([x, Y - 0.1, s * (hw + 0.08)], [x, yo + 0.04, s * (zo - 0.05)], 0.02, SC.k(SC.steelDark, 1.3), 4);
    }
    list.push(...fn.pieces('fine'));
    return node(list);
  }
  // The Helm Console: its body, a raked windscreen and side screens (glass, framed), the dash, the wheel, the binnacle, a
  // grab rail, the leaning post and its bolster aft, and the pintle post up to a plate at the box top a gun stands on
  function shConsole(d, Sk) {
    const X = d.w / 2, Y = d.h / 2, Z = (d.depth || d.w) / 2, L = shKitLay(d), C = L.con, paint = SC.paint(Sk), list = [], g = SG(Sk), [bx0, bx1, by0, by1] = C.body, zb = Z - 0.02;
    g.box(bx0, bx1, by0, by1, -zb, zb, paint, '-y');
    g.box(-X + 0.02, -X + 0.22, by1, Y - 0.1, -zb, zb, SC.k(SC.rubber, 1.4)); // (the bolster)
    g.box(-0.1, 0.1, Y - 0.04, Y, -0.3, 0.3, SC.steelDark).cyl([0, by1, 0], [0, Y - 0.04, 0], C.post.r, C.post.r, SC.steelDark, { seg: 8, caps: [false, false] }); // (the pintle post and its plate)
    list.push(...g.pieces('mid'));
    // the screens: a raked front from the dash's front edge, side screens back from it (glass, both faces)
    const S0 = C.screen, xs0 = S0.x, xs1 = S0.x - S0.rake, ya = S0.y0, yb = S0.y1, za = Z - 0.08, xs = -X + 0.22, gl = SG(null); // (8 cm in: its frame's flats 3.5 cm inside the body's sides)
    const glass = (a, b, c, e) => { gl.quad(a, b, c, e, SC.white); gl.quad(e, c, b, a, SC.white); };
    glass([xs0, ya, za], [xs0, ya, -za], [xs1, yb, -za], [xs1, yb, za]);
    for (const s of [-1, 1]) glass([xs, ya, s * za], [xs0, ya, s * za], [xs1, yb, s * za], [xs, yb, s * za]);
    list.push(...gl.pieces('mid', null, 'glass'));
    const fr = SG(null), fc = SC.k(SC.white, 0.85);
    // (the top frame across, turned so its flats are never in the side frames' planes, its ends past the side screens; the
    // side frames open-ended, their ends inside it, the body and the bolster)
    fr.cyl([xs1, yb, -za - 0.03], [xs1, yb, za + 0.03], 0.025, 0.025, fc, { seg: 6, smooth: false, phase: Math.PI / 6 });
    for (const s of [-1, 1]) fr.cyl([xs0, ya, s * za], [xs1, yb, s * za], 0.025, 0.025, fc, { seg: 6, smooth: false, caps: [false, false], phase: Math.PI / 12 }).cyl([xs1, yb, s * za], [xs, yb, s * za], 0.025, 0.025, fc, { seg: 6, smooth: false, caps: [false, false] });
    fr.rod([xs1 - 0.12, yb - 0.1, -0.3], [xs1 - 0.12, yb - 0.1, 0.3], 0.02, SC.steelDark, 6); // (the grab rail inside the screen)
    list.push(...fr.pieces('fine'));
    const nr = SG(null), wx = bx1 - 0.3, wy = by1 + 0.18;
    nr.cyl([wx + 0.06, by1, 0.15], [wx - 0.02, wy, 0.15], 0.025, 0.025, SC.steelDark, { seg: 6, caps: [false, false] });
    for (let k = 0; k < 10; k++) { const a0 = (k / 10) * TAU, a1 = ((k + 1) / 10) * TAU, p = (a) => [wx - 0.02 - 0.05 * Math.sin(a) * 0.3, wy + 0.16 * Math.sin(a), 0.15 + 0.16 * Math.cos(a)]; nr.rod(p(a0), p(a1), 0.02, SC.rubber, 5); }
    nr.cyl([bx1 - 0.15, by1, -0.2], [bx1 - 0.15, by1 + 0.1, -0.2], 0.08, 0.08, SC.steelDark, { seg: 10, caps: [false, false] }).lathe([[0.08, by1 + 0.1], [0.07, by1 + 0.16], [0.001, by1 + 0.19]], SC.k(SC.white, 0.9), { seg: 10 });
    list.push(...nr.pieces('near'));
    return node(list);
  }
  // The drive: a propeller (3, 4 or 5 skewed bronze blades round a fat hub, turning about x: rig.shScrew) with its shaft
  // and rope guard; a rudder (its blade tapering to the foot in antifouling, its palm, an anode, the stock: rig.shRud); an
  // outboard (cowl, leg, plate, gearcase, propeller and bracket, all swinging: rig.shOut); a waterjet (duct, flange and
  // intake grille fixed; nozzle, bucket and its arms swinging: rig.shJet); hydrofoils (struts, the foil and its flap,
  // pods and fairings, by height grey, boot-top and antifouling)
  // The corners of a closed 2D section kept where it turns by deg° or more (the smallest turn dropped first, again and
  // again): a foil's facets near its trailing edge, nearly flat, stood as steps under 3 cm between neighbours
  function shThin(pts, deg) {
    const keep = pts.map((_, i) => i), lim = (deg * Math.PI) / 180;
    const turn = (j) => { const n = keep.length, a = pts[keep[(j + n - 1) % n]], b = pts[keep[j]], c = pts[keep[(j + 1) % n]]; return Math.abs(Math.atan2((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]))); };
    while (keep.length > 4) { let w = -1, wt = lim; for (let j = 0; j < keep.length; j++) { const t = turn(j); if (t < wt) { wt = t; w = j; } } if (w < 0) break; keep.splice(w, 1); }
    return keep;
  }
  // a screw's blade: a lens section at the root and the tip, untwisted, its thickness scaled with its chord, so every
  // facet is a flat trapezoid and each turns from its neighbour by 15° or more (bladeGeo's ellipse and its 1 cm tip band
  // stood steps under 3 cm on the blade's flat faces)
  const SH_LENS = [[0, 0], [0.22, 0.75], [0.62, 0.75], [1, 0], [0.62, -0.75], [0.22, -0.75]];
  function shBlade(r0, r1, c0, c1, th, p, col) {
    const co = Math.cos(p), si = Math.sin(p), A = [0, -si, co], B = [0, co, si], pos = [];
    const ring = (r, c) => SH_LENS.map(([f, q]) => { const a = (f - 0.3) * c, b = q * th * (c / c0); return [r + A[0] * a + B[0] * b, A[1] * a + B[1] * b, A[2] * a + B[2] * b]; });
    const R0 = ring(r0, c0), R1 = ring(r1, c1), m = SH_LENS.length, tri = (a, b, c) => pos.push(...a, ...b, ...c);
    for (let k = 0; k < m; k++) { const k1 = (k + 1) % m; tri(R0[k], R0[k1], R1[k1]); tri(R0[k], R1[k1], R1[k]); }
    for (let k = 1; k + 1 < m; k++) { tri(R0[0], R0[k + 1], R0[k]); tri(R1[0], R1[k], R1[k + 1]); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    // (the winding out: the first side face's normal away from the blade's axis line)
    const P = geo.attributes.position.array, u = [P[3] - P[0], P[4] - P[1], P[5] - P[2]], v = [P[6] - P[0], P[7] - P[1], P[8] - P[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const mid = [(R0[0][0] + R0[1][0] + R1[1][0]) / 3, (R0[0][1] + R0[1][1] + R1[1][1]) / 3, (R0[0][2] + R0[1][2] + R1[1][2]) / 3], ax = [mid[0], A[1] * 0.2 * c0, A[2] * 0.2 * c0];
    if (n[0] * (mid[0] - ax[0]) + n[1] * (mid[1] - ax[1]) + n[2] * (mid[2] - ax[2]) < 0) { for (let i = 0; i < P.length; i += 9) for (let q = 0; q < 3; q++) { const t = P[i + 3 + q]; P[i + 3 + q] = P[i + 6 + q]; P[i + 6 + q] = t; } geo.computeVertexNormals(); }
    void col;
    return geo;
  }
  function shDrive(d, Sk) {
    const w = d.w, h = d.h, D = d.depth || w, st = d.style, paint = SC.paint(Sk);
    if (st === 'screw') {
      const L = shKitLay(d), R = h / 2 - 0.01, hb = Math.min(0.2, w * 0.32), rot = SG(null), fix = SG(null);
      for (let i = 0; i < L.screw.n; i++) rot.add(shBlade(hb * 0.8, R, Math.min(0.62, R * 0.62) * (4 / L.screw.n) ** 0.5, Math.min(0.5, R * 0.48) * (4 / L.screw.n) ** 0.5, Math.min(0.05, w * 0.08), 0.45, SC.bronze).rotateZ(-L.screw.skew * 0.25).rotateY((i * TAU) / L.screw.n).rotateZ(-Math.PI / 2), SC.bronze);
      rot.frame([0, 0, 0], [0, 0, 1], [1, 0, 0], [0, 1, 0]).lathe([[0.001, -w * 0.5], [hb * 0.6, -w * 0.42], [hb * 1.05, -w * 0.2], [hb * 1.05, w * 0.12], [hb * 0.8, w * 0.2]], SC.bronze, { seg: 18, crease: 0.5 });
      fix.cyl([w * 0.2, 0, 0], [w * 0.5, 0, 0], hb * 0.45, hb * 0.45, SC.steelDark, { seg: 12, caps: [false, true] });
      const fixN = SG(null);
      fixN.cyl([w * 0.24, 0, 0], [w * 0.36, 0, 0], hb * 0.85, hb * 0.85, SC.k(SC.steelDark, 1.2), { seg: 14 });
      return node([...fix.pieces('mid'), ...fixN.pieces('near')], [node(rot.pieces('mid'), [], { role: 'shScrew', pos: [0, 0, 0] })]);
    }
    if (st === 'rudder') {
      const L = shRudderLay(d), c = L.le - L.te, g = SG(null), sec = (sc) => FOIL.map(([f, t]) => [L.le - f * c * sc - L.xs, ((t * L.t) / 2) * 0.98 * sc]);
      const ki = shThin(sec(1), 2.5), A = ki.map((i) => sec(0.82)[i]), B = ki.map((i) => sec(1)[i]), m = A.length;
      for (let k = 0; k < m; k++) {
        const k1 = (k + 1) % m, n = [B[k1][1] - B[k][1], 0, -(B[k1][0] - B[k][0])], cx = B.reduce((s, p) => s + p[0], 0) / m;
        if (n[0] * ((B[k][0] + B[k1][0]) / 2 - cx) + n[2] * ((B[k][1] + B[k1][1]) / 2) < 0) { n[0] = -n[0]; n[2] = -n[2]; }
        g.region();
        const q = [g.v([A[k][0], L.bot, A[k][1]], n, SC.red), g.v([A[k1][0], L.bot, A[k1][1]], n, SC.red), g.v([B[k1][0], L.top, B[k1][1]], n, SC.red), g.v([B[k][0], L.top, B[k][1]], n, SC.red)];
        g.tw(q[0], q[1], q[2], n).tw(q[0], q[2], q[3], n);
      }
      g.region(); { const ia = A.map(([x, z]) => g.v([x, L.bot, z], [0, -1, 0], SC.red)); for (let k = 1; k + 1 < m; k++) g.tw(ia[0], ia[k], ia[k + 1], [0, -1, 0]); }
      g.region(); { const ib = B.map(([x, z]) => g.v([x, L.top, z], [0, 1, 0], SC.k(SC.red, 0.9))); for (let k = 1; k + 1 < m; k++) g.tw(ib[0], ib[k], ib[k + 1], [0, 1, 0]); }
      g.cyl([0, L.top, 0], [0, h / 2, 0], L.rs, L.rs, SC.steelDark, { seg: 12, caps: [false, true] });
      const n2 = SG(null), px = Math.min(c * 0.18, 0.5), hp = Math.min(0.12, (h / 2 - L.top) * 0.4);
      // (the palm: a plate wider than the blade where the box has room; else a round boss, its facets never parallel the blade's)
      if (D / 2 - 0.005 >= L.t * 0.49 + 0.035) n2.box(-px, px, L.top, L.top + hp, -Math.min(D / 2 - 0.005, L.t * 0.5 + 0.05), Math.min(D / 2 - 0.005, L.t * 0.5 + 0.05), SC.steelDark, '-y');
      else n2.cyl([0, L.top, 0], [0, L.top + hp, 0], Math.min(D / 2 - 0.005, px), Math.min(D / 2 - 0.005, px), SC.steelDark, { seg: 8, smooth: false, caps: [false, true] });
      const u = 0.7, ht = shFoilT(u, L.t) * 0.98, ax = L.le - u * c - L.xs, ay = L.bot + (L.top - L.bot) * 0.3;
      if (ht + 0.04 <= D / 2 - 0.002) for (const s of [-1, 1]) n2.box(ax - 0.12, ax + 0.12, ay - 0.06, ay + 0.06, s > 0 ? ht - 0.01 : -ht - 0.035, s > 0 ? ht + 0.035 : -ht + 0.01, SC.salt); // (zinc anodes)
      return node([], [node([...g.pieces('mid'), ...n2.pieces('near')], [], { role: 'shRud', pos: [L.xs, 0, 0] })]);
    }
    if (st === 'outboard') {
      const L = shOutboardLay(d), Cw = L.cowl, G = L.leg, Hb = L.hub, cl = L.cl, zc = Math.min(D / 2, 0.28), rc = Math.min(zc, (Cw.y1 - Cw.y0) / 2), sw = SG(null), fix = SG(null), cowlC = SC.k(SC.lowVis, 0.8);
      sw.add(new THREE.CapsuleGeometry(rc, Math.max(0.01, Cw.x1 - Cw.x0 - 2 * rc), 6, 14).rotateZ(Math.PI / 2).scale(1, (Cw.y1 - Cw.y0) / 2 / rc, 1).translate((Cw.x0 + Cw.x1) / 2 - cl, (Cw.y0 + Cw.y1) / 2, 0), (x, y) => (y > Cw.y0 + (Cw.y1 - Cw.y0) * 0.35 ? cowlC : SC.white));
      sw.box(G.x0 - cl, G.x1 - cl, G.y0 + 0.04, Cw.y0 + 0.02, -0.05, 0.05, SC.k(SC.lowVis, 0.9));
      sw.box(L.plate.x0 - cl, L.plate.x1 - cl, L.plate.y, L.plate.y + 0.04, -Math.min(D * 0.4, 0.2), Math.min(D * 0.4, 0.2), SC.k(SC.lowVis, 0.9));
      sw.add(new THREE.CapsuleGeometry(Hb.r, (G.x1 - G.x0) * 1.2, 4, 10).rotateZ(Math.PI / 2).translate((G.x0 + G.x1) / 2 - cl, Hb.y, 0), SC.k(SC.lowVis, 0.9));
      for (let i = 0; i < 3; i++) sw.add(new THREE.BoxGeometry(0.03, Hb.R - Hb.r, 0.12).translate(0, Hb.r + (Hb.R - Hb.r) / 2, 0).rotateY(0.4).rotateX((i * TAU) / 3).translate(Hb.x - cl, Hb.y, 0), SC.k(SC.steelDark, 1.3));
      sw.box(0.0, 0.04, G.y1 - 0.32, G.y1 - 0.02, -0.09, 0.09, SC.steelDark); // (the swivel bracket on its stock)
      fix.box(cl + 0.04, w / 2, G.y1 - 0.4, G.y1 - 0.06, -0.12, 0.12, SC.steelDark);
      return node(fix.pieces('mid'), [node(sw.pieces('mid'), [], { role: 'shOut', pos: [cl, 0, 0] })]);
    }
    if (st === 'waterjet') {
      const L = shJetLay(d), U = L.duct, N = L.noz, fix = SG(null), sw = SG(null), dk = SC.steelDark;
      fix.cyl([U.x0, 0, 0], [U.x1, 0, 0], U.r, U.r, dk, { seg: 20 });
      const fn = SG(null);
      for (let k = -2; k <= 2; k++) fn.rod([U.x1 - 0.5, -U.r - 0.03, k * U.r * 0.22], [U.x1 - 0.05, -U.r - 0.03, k * U.r * 0.22], 0.025, SC.k(dk, 1.3), 5); // (the intake grille's bars)
      sw.cyl([N.x0 - L.xn, 0, 0], [0, 0, 0], N.r0, N.r1, SC.k(dk, 1.2), { seg: 18, caps: [true, false] });
      sw.cyl([N.x0 - L.xn + 0.04, 0, 0], [N.x0 - L.xn + 0.16, 0, 0], U.r * 0.9, U.r * 0.9, dk, { seg: 16, caps: [true, true] }); // (the reversing bucket)
      for (const s of [-1, 1]) sw.rod([N.x0 - L.xn + 0.1, 0, s * U.r * 0.88], [-0.05, 0, s * Math.min(U.r * 0.95, D / 2 - 0.04)], 0.035, dk, 6); // (its arms)
      return node([...fix.pieces('mid'), ...fn.pieces('fine')], [node(sw.pieces('mid'), [], { role: 'shJet', pos: [L.xn, 0, 0] })]);
    }
    // the hydrofoils
    const L = shFoilLay(d), sec = (c, th) => { const P = FOIL.map(([f, k]) => [c / 2 - f * c, ((k * th) / 2) * 0.98]); return shThin(P, 2.5).map((i) => P[i]); }, g = SG(null), yA = L.top - (L.top - L.yf) * 0.3, yB = yA - 0.25;
    for (const z of L.zs) for (const [y0, y1, rgb] of [[yA, L.top, paint], [yB, yA, SC.boot], [L.yf, yB, SC.red]]) g.add(prismY(sec(L.sc, L.st), y0, y1).translate(0, 0, z), rgb);
    const cm = L.c * 0.72, cf = L.c * 0.24;
    g.add(prismY(sec(cm, L.t), -L.span, L.span).rotateX(Math.PI / 2).translate(L.c / 2 - cm / 2, L.yf, 0), SC.red);
    const n2 = SG(null);
    n2.add(prismY(sec(cf, L.t * 0.6), -L.span * 0.92, L.span * 0.92).rotateX(Math.PI / 2).translate(-L.c / 2 + cf / 2, L.yf, 0), SC.k(SC.red, 0.85)); // (its flap, a hinge gap ahead of it)
    if (L.pod) for (const z of L.zs) g.add(new THREE.CapsuleGeometry(L.pod.r, L.pod.x1 - L.pod.x0 - 2 * L.pod.r, 4, 12).rotateZ(Math.PI / 2).translate((L.pod.x0 + L.pod.x1) / 2, L.yf, z), SC.k(SC.red, 0.8));
    else for (const z of L.zs) n2.add(new THREE.CapsuleGeometry(L.st * 0.9, L.sc * 0.6, 3, 10).rotateZ(Math.PI / 2).translate(0, L.yf + L.t * 0.4, z), SC.k(SC.red, 0.9)); // (the fairings where strut meets foil)
    return node([...g.pieces('mid'), ...n2.pieces('near')]);
  }
  // What goes inside (X-ray, §3.3: tidy, light): engines, a gas turbine, the bulkhead, pump, ballast tank, damage-control
  // locker and magazine, in light enamel with a little detail each; and the Torpedo Decoy on the stern: its winch, sheave
  // and the towed body in its cradle
  function shInner(d, Sk) {
    const X = d.w / 2, Y = d.h / 2, Z = (d.depth || d.w) / 2, st = d.style, en = SC.enamel, e2 = SC.k(SC.enamel, 0.9), e3 = SC.k(SC.enamel, 1.08), g = SG(null);
    if (st === 'engine' && (d.type === 'turbine' || d.type === 'steamPlant')) { // (a carrier's steam plant: turbines too) [C1]
      g.box(-X, X, -Y, -Y + 0.2, -Z + 0.1, Z - 0.1, e2, '');
      g.frame([0, 0, 0], [0, 0, 1], [1, 0, 0], [0, 1, 0]).lathe([[Y * 0.55, -X + 1.4], [Y * 0.7, -X + 2.2], [Y * 0.72, X - 2.2], [Y * 0.5, X - 0.9]], en, { seg: 18, crease: 0.4 }).frame();
      g.box(X - 1.4, X, -Y + 0.2, Y, -Z + 0.05, Z - 0.05, e3); // (the intake plenum forward)
      g.box(-X, -X + 1.4, -Y + 0.2, Y, -Z * 0.7, Z * 0.7, e2); // (the exhaust collector aft, its uptake rising from it)
    } else if (st === 'engine') {
      const hb = Y * 2 * 0.55, n = d.w > 2 ? 8 : 4;
      g.box(-X, X, -Y, -Y + 0.12, -Z, -Z + 0.18, e2).box(-X, X, -Y, -Y + 0.12, Z - 0.18, Z, e2); // (the bearers)
      g.box(-X + 0.35, X - 0.1, -Y + 0.12, -Y + 0.12 + hb, -Z * 0.62, Z * 0.62, en);
      for (let i = 0; i < n; i++) { const x0 = -X + 0.4 + ((2 * X - 0.55) * i) / n, x1 = x0 + (2 * X - 0.55) / n - 0.04; g.box(x0, x1, -Y + 0.12 + hb, Y - 0.08, -Z * 0.45, Z * 0.45, e3, '-y'); } // (heads and rocker covers)
      g.cyl([-X + 0.4, Y - 0.32, Z * 0.72], [X - 0.2, Y - 0.32, Z * 0.72], Z * 0.14, Z * 0.14, e2, { seg: 10 }); // (the exhaust manifold)
      g.cyl([-X, -Y + 0.12 + hb * 0.5, 0], [-X + 0.35, -Y + 0.12 + hb * 0.5, 0], Z * 0.62, Z * 0.62, e2, { seg: 16 }); // (the flywheel housing aft)
      g.cyl([X - 0.04 - Z * 0.2, -Y + 0.12 + hb * 0.7, -Z * 0.75], [X - 0.04 - Z * 0.2, Y - 0.12, -Z * 0.75], Z * 0.2, Z * 0.2, e3, { seg: 12 }); // (the turbocharger)
    } else if (st === 'bulkhead') {
      g.box(-0.05, 0.05, -Y, Y, -Z, Z, en);
      for (let z = -Z + 0.35; z < Z - 0.2; z += 0.55) g.box(0.05, Math.min(X, 0.14), -Y, Y, z - 0.04, z + 0.04, e2, '-x');
    } else if (st === 'pump') {
      g.box(-X, X, -Y, -Y + 0.08, -Z, Z, e2);
      g.cyl([-X + 0.05, -Y + 0.45, 0], [0.1, -Y + 0.45, 0], 0.32, 0.32, en, { seg: 16 }); // (the motor)
      g.cyl([0.2, -Y + 0.45, -Z + 0.1], [0.2, -Y + 0.45, Z - 0.1], 0.38, 0.38, e3, { seg: 16 }).cyl([0.2, -Y + 0.83, 0], [0.2, Y - 0.02, 0], 0.1, 0.1, e2, { seg: 10 }); // (the casing and its outlet)
    } else if (st === 'ballast') {
      g.box(-X, X, -Y, Y - 0.15, -Z, Z, en, '-y').cyl([X - 0.7, Y - 0.15, 0], [X - 0.7, Y, 0], 0.3, 0.3, e2, { seg: 14, caps: [false, true] }).cyl([-X + 0.4, Y - 0.15, -Z + 0.5], [-X + 0.4, Y, -Z + 0.5], 0.1, 0.1, e2, { seg: 8, caps: [false, true] });
    } else if (st === 'locker') {
      g.box(-X + 0.06, X, -Y, Y, -Z, Z, en, '-y');
      const n2 = SG(null);
      for (const s of [-1, 1]) n2.box(-X + 0.03, -X + 0.06, -Y + 0.15, Y - 0.15, s > 0 ? 0.03 : -Z + 0.12, s > 0 ? Z - 0.12 : -0.03, SC.k(SC.enamel, 0.94), '+x').box(-X, -X + 0.03, 0, 0.3, s * 0.12 - 0.03, s * 0.12 + 0.03, SC.k(SC.enamel, 0.86), '+x');
      return node([...g.pieces('mid'), ...n2.pieces('near')]);
    } else if (st === 'magazine') {
      g.box(-X, X, -Y, -Y + 0.1, -Z, Z, e2, '').box(-X, X, Y - 0.1, Y, -Z, Z, e2, '');
      for (const s of [-1, 1]) g.box(-X, X, -Y + 0.1, Y - 0.1, s > 0 ? Z - 0.08 : -Z, s > 0 ? Z : -Z + 0.08, en, '+y-y');
      for (const y of [-Y + 0.9, -Y + 1.7]) g.box(-X + 0.1, X - 0.1, y - 0.05, y, -Z + 0.08, Z - 0.08, e2, '');
      for (const y of [-Y + 0.1, -Y + 0.9, -Y + 1.7]) for (let i = 0; i < 6; i++) { const x = -X + 0.45 + ((2 * X - 0.9) * i) / 5; g.cyl([x, y + 0.17, -Z + 0.3], [x, y + 0.17, Z - 0.3], 0.16, 0.16, SC.salt, { seg: 8 }); }
    } else if (st === 'tdecoy') {
      const L = shKitLay(d).tdec, paint = SC.paint(Sk), gp = SG(Sk), dr = L.drum, b = L.body;
      gp.box(-X, -X + 0.62, -Y, -Y + 0.05, -Z + 0.02, Z - 0.02, paint, '');
      for (const s of [-1, 1]) gp.box(-X + 0.05, -X + 0.55, -Y + 0.05, Y - 0.04, s > 0 ? Z - 0.06 : -Z + 0.02, s > 0 ? Z - 0.02 : -Z + 0.06, paint, '-y');
      gp.cyl([dr.x, 0.04, -dr.half + 0.06], [dr.x, 0.04, dr.half - 0.06], dr.r, dr.r, SC.k(paint, 0.85), { seg: 16 });
      for (const s of [-1, 1]) gp.cyl([dr.x, 0.04, s * (dr.half - 0.06)], [dr.x, 0.04, s * (dr.half - 0.02)], dr.r + 0.04, dr.r + 0.04, SC.k(paint, 0.95), { seg: 16 });
      gp.box(b.x0, X - 0.08, -Y, -Y + 0.05, -0.2, 0.2, paint, '').box(b.x0 + 0.08, b.x0 + 0.16, -Y + 0.05, -Y + 0.12, -0.16, 0.16, SC.steelDark, '-y').box(X - 0.3, X - 0.22, -Y + 0.05, -Y + 0.12, -0.16, 0.16, SC.steelDark, '-y');
      const by = -Y + 0.12 + b.r;
      gp.frame([0, by, 0], [0, 0, 1], [1, 0, 0], [0, 1, 0]).lathe([[0.001, b.x0 + 0.02], [b.r * 0.8, b.x0 + 0.06], [b.r, b.x0 + 0.16], [b.r, X - 0.3], [b.r * 0.6, X - 0.12], [0.001, X - 0.08]].map(([r, x]) => [r, x]), (px, py) => SC.orange, { seg: 14 }).frame();
      const pcs = gp.pieces('mid');
      for (const p of pcs) void p;
      const fn = SG(null);
      fn.rod([dr.x, 0.04 + dr.r, 0], [X - 0.12, by + 0.02, 0], 0.02, SC.steelDark, 5).cyl([X - 0.12, by + 0.1, -0.06], [X - 0.12, by + 0.1, 0.06], 0.09, 0.09, SC.steelDark, { seg: 10 });
      void by;
      return node([...pcs, ...fn.pieces('fine')]);
    }
    return node(g.pieces('mid'));
  }
  // [C1] a carrier's flight deck (parts.js CV_KIT, from the numbers its 2D art is drawn from: cvRampPts, cvWires), in
  // vertex colours (no texture, no new program): slabs and sponsons a plated edge under a non-skid top with their white
  // lines, a lift its yellow edge, a catapult's dark slot and shuttle, the wires on their posts, the ski jump in slices
  // under its curved top, the Hangar Deck (inside her) a dim box
  function cvDeck(d, S) {
    const g = SG(S), X = d.w / 2, Y = d.h / 2 - 0.03, Z = (d.depth || d.w) / 2, paint = SC.paint(S), top = Math.min(0.25, d.h * 0.3), lift = d.style === 'acLift';
    g.box(-X, X, -d.h / 2, Y - top, -Z, Z, paint, '+y').box(-X, X, Y - top, Y, -Z, Z, SC.nonSkid, '-y');
    const ln = (x0, x1, z0, z1, c) => g.box(x0, x1, Y, Y + 0.03, z0, z1, c, '-y'); // (the lines 3 cm proud, the slab's top 3 cm under its box)
    if (lift) { ln(-X, X, -Z, -Z + 0.4, SC.yellow); ln(-X, X, Z - 0.4, Z, SC.yellow); ln(-X, -X + 0.4, -Z + 0.4, Z - 0.4, SC.yellow); ln(X - 0.4, X, -Z + 0.4, Z - 0.4, SC.yellow); }
    else {
      if (Z * 2 >= 30) for (let u = -X + 2; u < X - 3; u += 8) ln(u, u + 3, -0.25, 0.25, SC.white);
      ln(-X, X, -Z + 0.4, -Z + 0.7, SC.white); ln(-X, X, Z - 0.7, Z - 0.4, SC.white);
    }
    return node(g.pieces('mid'));
  }
  function cvCat(d) {
    const g = SG(null), X = d.w / 2, Y = d.h / 2, Z = (d.depth || d.w) / 2;
    g.box(-X, X, -Y, Y - 0.03, -Z, Z, SC.steelDark, '-y').box(-X + 3.5, X, Y - 0.03, Y, -0.1, 0.1, SC.soot, '-y'); // (the slot and, lowered flush, the blast deflector)
    g.box(-X + 2, -X + 3.2, Y - 0.03, Y, -0.6, 0.6, SC.yellow, '-y');
    return node(g.pieces('mid'));
  }
  function cvWire(d) {
    const g = SG(null), Y = d.h / 2, Z = (d.depth || d.w) / 2;
    for (const u of cvWires(d)) {
      g.rod([u, Y - 0.05, -Z + 0.6], [u, Y - 0.05, Z - 0.6], 0.05, SC.steelDark, 6);
      for (const s of [-1, 1]) g.box(u - 0.15, u + 0.15, -Y, Y - 0.14, s * (Z - 0.6) - 0.15, s * (Z - 0.6) + 0.15, SC.white, '-y'); // (its posts, under the wire with a gap)
    }
    return node(g.pieces('mid'));
  }
  function cvRamp(d, S) {
    const g = SG(S), Y = d.h / 2, Z = (d.depth || d.w) / 2, paint = SC.paint(S), P = cvRampPts(d);
    for (let k = 0; k + 1 < P.length; k++) {
      const [x0, y0] = P[k], [x1, y1] = P[k + 1];
      g.slab([[x0, -Y], [x1, -Y], [x1, y1 - 0.2], [x0, y0 - 0.2]], -Z, Z, paint);
      for (const [z0, z1, c] of [[-Z, -0.2, SC.nonSkid], [-0.2, 0.2, SC.yellow], [0.2, Z, SC.nonSkid]]) g.quad([x0, y0, z0], [x0, y0, z1], [x1, y1, z1], [x1, y1, z0], c); // (the running surface, its yellow centre line)
      g.quad([x0, y0 - 0.2, -Z], [x1, y1 - 0.2, -Z], [x1, y1, -Z], [x0, y0, -Z], paint).quad([x0, y0 - 0.2, Z], [x0, y0, Z], [x1, y1, Z], [x1, y1 - 0.2, Z], paint);
    }
    return node(g.pieces('mid'));
  }
  function cvHangar(d) {
    const g = SG(null), X = d.w / 2, Y = d.h / 2, Z = (d.depth || d.w) / 2;
    g.box(-X, X, -Y, -Y + 0.3, -Z, Z, SC.k(SC.enamel, 0.6)).box(-X, X, Y - 0.4, Y, -Z, Z, SC.k(SC.enamel, 0.7));
    return node(g.pieces('mid'));
  }
  // the recipes by style (shipKit: BUILD.kit's ship branch, and the ship engines' [WP16c] line there)
  const SHK3 = { bridge: shBuilding, bridgeL: shBuilding, house: shBuilding, hangar: shBuilding, shStealth: shBuilding, funnel: shFunnel, lattice: shMast, pole: shMast, helipad: shHelipad, console: shConsole,
    screw: shDrive, rudder: shDrive, outboard: shDrive, waterjet: shDrive, foil: shDrive, foilAft: shDrive, engine: shInner, bulkhead: shInner, pump: shInner, ballast: shInner, locker: shInner, magazine: shInner, tdecoy: shInner,
    fdeck: cvDeck, acLift: cvDeck, catapult: cvCat, arrest: cvWire, skiJump: cvRamp, hangarDeck: cvHangar }; // [C1]
  // The far silhouettes (T3): a wheelhouse and the bridge their box with the window band dark across it; the funnel
  // tapering to its black top; the masts a slim frustum, sooty above; the helicopter deck its slab; nothing far for what is
  // under the water or small at the stern
  function farBand(d, S, y0, y1) {
    const g = SG(null), w = d.w / 2, h = d.h / 2, D = (d.depth || d.w) / 2, base = S ? hexLin(S.base) : SC.haze;
    g.box(-w, w, -h, y0, -D, D, base, '+y').box(-w, w, y0, y1, -D, D, SC.winBack, '-y+y').box(-w, w, y1, h, -D, D, base, '-y');
    return g.take().vc;
  }
  Object.assign(FAR, {
    bridge: (d, S, c) => { const L = shKitLay(d, c); return farBand(d, S, L.far.band[0], L.far.band[1]); },
    bridgeL: (d, S, c) => { const L = shKitLay(d, c); return farBand(d, S, L.far.band[0], L.far.band[1]); },
    funnel: (d, S) => {
      const g = SG(null), w = d.w / 2, h = d.h / 2, D = (d.depth || d.w) / 2, base = S ? hexLin(S.base) : SC.haze, c = 0.5, oct = (k) => [[-w * k, -D * k + c], [-w * k + c, -D * k], [w * k - c, -D * k], [w * k, -D * k + c], [w * k, D * k - c], [w * k - c, D * k], [-w * k + c, D * k], [-w * k, D * k - c]];
      const A = oct(1), B = oct(0.94), yc = h - 0.8;
      for (let k = 0; k < 8; k++) { const k1 = (k + 1) % 8; g.quad([A[k][0], -h, A[k][1]], [A[k1][0], -h, A[k1][1]], [B[k1][0], yc, B[k1][1]], [B[k][0], yc, B[k][1]], base).quad([B[k][0], yc, B[k][1]], [B[k1][0], yc, B[k1][1]], [A[k1][0], h, A[k1][1]], [A[k][0], h, A[k][1]], SC.soot); }
      g.prism(A, h - 0.001, h, SC.soot, { caps: [false, true] });
      return g.take().vc;
    },
    lattice: (d, S) => { const g = SG(null), h = d.h / 2, base = S ? hexLin(S.base) : SC.haze; g.lathe([[d.w * 0.4, -h], [d.w * 0.2, h - 1.5]], base, { seg: 4 }).lathe([[d.w * 0.2, h - 1.5], [d.w * 0.15, h - 0.45]], SC.soot, { seg: 4, caps: [false, true] }).box(-1.2, 1.2, h - 0.45, h, -0.6, 0.6, SC.soot); return g.take().vc; },
    pole: (d, S) => { const g = SG(null), h = d.h / 2, base = S ? hexLin(S.base) : SC.haze; g.lathe([[d.w * 0.24, -h], [d.w * 0.15, h - 0.6]], base, { seg: 6 }).lathe([[d.w * 0.15, h - 0.6], [d.w * 0.11, h]], SC.soot, { seg: 6, caps: [false, true] }); return g.take().vc; },
    helipad: (d, S) => { const g = SG(null), w = d.w / 2, h = d.h / 2, hw = (d.deck ? d.deck.hw : (d.depth || d.w) / 2), base = S ? hexLin(S.base) : SC.haze; g.box(-w, w, h - 0.12, h, -hw, hw, SC.nonSkid, '-y').box(-w + 0.3, w - 0.3, -h, h - 0.12, -hw + 0.3, hw - 0.3, base, '+y'); return g.take().vc; },
    screw: () => null, rudder: () => null, outboard: () => null, waterjet: () => null, foil: () => null, foilAft: () => null, tdecoy: () => null,
    fdeck: () => ({ top: { h: 0.25, rgb: SC.nonSkid } }), acLift: () => ({ top: { h: 0.25, rgb: SC.nonSkid } }), skiJump: () => ({ top: { h: 0.4, rgb: SC.nonSkid } }), catapult: () => null, arrest: () => null, // [C1]
  });
  // a roof's rail as FIT.railRun draws it (stanchions 6 cm square 1 m tall every 1.5 m or so along each edge, three
  // lifelines Ø 4 cm, six-sided), written straight into typed arrays: the library's builder places each stanchion on its
  // own (most of a millisecond a roof), too slow for a drag in the hangar on a ship of many buildings. Its paint and kind
  // are the library's (one short run built once a paint)
  const SH_RAILK = new Map(), SH_CS = Array.from({ length: 7 }, (_, m) => [Math.cos((m * TAU) / 6), Math.sin((m * TAU) / 6), Math.cos(((m + 0.5) * TAU) / 6), Math.sin(((m + 0.5) * TAU) / 6)]);
  function shRail(pts, Sk, cls = 'fine') {
    let T = SH_RAILK.get(Sk || null);
    if (!T) { const pc = FIT.railRun([[0, 0, 0], [1, 0, 0]], { S: Sk }), c = pc[0][0].attributes.color.array; T = { kind: pc[0][1], c: [c[0], c[1], c[2]] }; SH_RAILK.set(Sk || null, T); }
    const H = 1.0, n = 3, r = 0.02, s = 0.03, st = [];
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[2] - a[2]), k = Math.max(1, Math.round(L / 1.5)), ux = (b[0] - a[0]) / (L || 1), uz = (b[2] - a[2]) / (L || 1);
      for (let j = i ? 1 : 0; j <= k; j++) st.push(a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k, a[2] + ((b[2] - a[2]) * j) / k, ux, uz);
    }
    const nq = (st.length / 5) * 5 + Math.max(0, pts.length - 1) * n * 6, nv = nq * 4, cm = 1 / CAMO_M;
    if (!nq) return [];
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx = new (nv > 65535 ? Uint32Array : Uint16Array)(nq * 6);
    let v = 0, ii = 0;
    // (a quad a b c d, wound so that its normal (nx, ny, nz) faces out)
    const quad = (ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, nx, ny, nz) => {
      const ux = bx - ax, uy = by - ay, uz = bz - az, wx = dx - ax, wy = dy - ay, wz = dz - az, flip = (uy * wz - uz * wy) * nx + (uz * wx - ux * wz) * ny + (ux * wy - uy * wx) * nz < 0, i = v;
      pos[v * 3] = ax; pos[v * 3 + 1] = ay; pos[v * 3 + 2] = az; pos[v * 3 + 3] = bx; pos[v * 3 + 4] = by; pos[v * 3 + 5] = bz;
      pos[v * 3 + 6] = cx; pos[v * 3 + 7] = cy; pos[v * 3 + 8] = cz; pos[v * 3 + 9] = dx; pos[v * 3 + 10] = dy; pos[v * 3 + 11] = dz;
      for (let q = 0; q < 4; q++, v++) { nor[v * 3] = nx; nor[v * 3 + 1] = ny; nor[v * 3 + 2] = nz; }
      if (flip) { idx[ii++] = i; idx[ii++] = i + 2; idx[ii++] = i + 1; idx[ii++] = i; idx[ii++] = i + 3; idx[ii++] = i + 2; } else { idx[ii++] = i; idx[ii++] = i + 1; idx[ii++] = i + 2; idx[ii++] = i; idx[ii++] = i + 2; idx[ii++] = i + 3; }
    };
    for (let k = 0; k < st.length; k += 5) {
      const x = st[k], y = st[k + 1], z = st[k + 2], ux = st[k + 3] * s, uz = st[k + 4] * s, X = (e, t) => x + e * ux - t * uz, Z = (e, t) => z + e * uz + t * ux, yt = y + H;
      quad(X(1, -1), y, Z(1, -1), X(1, 1), y, Z(1, 1), X(1, 1), yt, Z(1, 1), X(1, -1), yt, Z(1, -1), ux / s, 0, uz / s);
      quad(X(-1, 1), y, Z(-1, 1), X(-1, -1), y, Z(-1, -1), X(-1, -1), yt, Z(-1, -1), X(-1, 1), yt, Z(-1, 1), -ux / s, 0, -uz / s);
      quad(X(1, 1), y, Z(1, 1), X(-1, 1), y, Z(-1, 1), X(-1, 1), yt, Z(-1, 1), X(1, 1), yt, Z(1, 1), -uz / s, 0, ux / s);
      quad(X(-1, -1), y, Z(-1, -1), X(1, -1), y, Z(1, -1), X(1, -1), yt, Z(1, -1), X(-1, -1), yt, Z(-1, -1), uz / s, 0, -ux / s);
      quad(X(-1, -1), yt, Z(-1, -1), X(1, -1), yt, Z(1, -1), X(1, 1), yt, Z(1, 1), X(-1, 1), yt, Z(-1, 1), 0, 1, 0);
    }
    // (a lifeline's facets are exact parallelograms in float32: its ends on a 1/1024 m grid and the facets' offsets on a
    // 1/4096 m one, so a long thin facet along a chamfer is drawn flat, its two triangles in one plane)
    const g1 = (u) => Math.round(u * 1024) / 1024, g4 = (u) => Math.round(u * 4096) / 4096;
    for (let i = 0; i + 1 < pts.length; i++) {
      const A = pts[i].map(g1), B = pts[i + 1].map(g1), dx = B[0] - A[0], dz = B[2] - A[2], l = Math.hypot(dx, dz) || 1, ex = -dz / l, ez = dx / l;
      for (let k = 1; k <= n; k++) {
        const yk = g4((H * k) / n - (k === n ? 0.05 : 0)), ya = A[1] + yk, yb = B[1] + yk;
        for (let m = 0; m < 6; m++) {
          const [c0, s0, cm, sm] = SH_CS[m], [c1, s1] = SH_CS[m + 1], x0 = g4(r * c0 * ex), y0 = g4(r * s0), z0 = g4(r * c0 * ez), x1 = g4(r * c1 * ex), y1 = g4(r * s1), z1 = g4(r * c1 * ez);
          quad(A[0] + x0, ya + y0, A[2] + z0, B[0] + x0, yb + y0, B[2] + z0, B[0] + x1, yb + y1, B[2] + z1, A[0] + x1, ya + y1, A[2] + z1, cm * ex, sm, cm * ez);
        }
      }
    }
    for (let i = 0; i < nv; i++) {
      col[i * 3] = T.c[0]; col[i * 3 + 1] = T.c[1]; col[i * 3 + 2] = T.c[2];
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], nx = nor[i * 3], ny = nor[i * 3 + 1], nz = nor[i * 3 + 2], ax = nx < 0 ? -nx : nx, ay = ny < 0 ? -ny : ny, az = nz < 0 ? -nz : nz;
      if (az >= ax && az >= ay) { uv[i * 2] = x * cm; uv[i * 2 + 1] = y * cm; } else if (ay >= ax) { uv[i * 2] = x * cm; uv[i * 2 + 1] = z * cm; } else { uv[i * 2] = z * cm; uv[i * 2 + 1] = y * cm; }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    if (T.kind === 'shipCamo') g.userData.camo = true;
    return [[g, T.kind, cls, null]];
  }
  // a library fitting built once at the origin (per kind, paint and shape) and copied to where it goes: its positions
  // moved, its camouflage coordinates worked out again from them (SG's rule: metres along the face's main axis)
  const SH_AT = new WeakMap(), SH_NOSK = {};
  function shAt(key, Sk, at, make) {
    let M = SH_AT.get(Sk || SH_NOSK), T;
    if (!M) SH_AT.set(Sk || SH_NOSK, (M = new Map()));
    if (!(T = M.get(key))) M.set(key, (T = make()));
    const cm = 1 / CAMO_M;
    return T.map(([g0, kind, cls, fl]) => {
      const g = g0.clone(), P = g.attributes.position.array, Nn = g.attributes.normal.array, U = g.attributes.uv && g.attributes.uv.array;
      for (let i = 0; i < P.length; i += 3) {
        const x = (P[i] += at[0]), y = (P[i + 1] += at[1]), z = (P[i + 2] += at[2]);
        if (!U) continue;
        const nx = Nn[i], ny = Nn[i + 1], nz = Nn[i + 2], ax = nx < 0 ? -nx : nx, ay = ny < 0 ? -ny : ny, az = nz < 0 ? -nz : nz, j = (i / 3) * 2;
        if (az >= ax && az >= ay) { U[j] = x * cm; U[j + 1] = y * cm; } else if (ay >= ax) { U[j] = x * cm; U[j + 1] = z * cm; } else { U[j] = z * cm; U[j + 1] = y * cm; }
      }
      g.userData = { ...g0.userData };
      return [g, kind, cls, fl];
    });
  }
  // a roof whip as FIT.whip draws it (a 5 m six-sided white rod, Ø 5 cm tapering to 3), in eight lengths: one long
  // sliver of a triangle moved metres out in single precision leans out of its own plane by a millimetre over 5 m
  // a whip (5 m, Ø 5 cm at its foot to 3 cm): its top ring turned half a side from its foot's, so no two of its triangles
  // share a plane (a straight rod's long slivers, metres out in single precision, lean out of their own facet's plane by
  // a millimetre and stood as steps under 3 cm)
  const shWhip = () => {
    const g = SG(null), L = 5, m = 6, B = [], T = [], c = SC.white;
    for (let k = 0; k < m; k++) { const a = (k * TAU) / m, b = a + Math.PI / m, na = [Math.cos(a), 0, Math.sin(a)], nb = [Math.cos(b), 0, Math.sin(b)]; B.push(g.v([0.025 * na[0], 0, 0.025 * na[2]], na, c)); T.push(g.v([0.015 * nb[0], L, 0.015 * nb[2]], nb, c)); }
    for (let k = 0; k < m; k++) { const k1 = (k + 1) % m, a = ((k + 0.5) * TAU) / m, n = [Math.cos(a), 0, Math.sin(a)]; g.tw(B[k], T[k], B[k1], n).tw(B[k1], T[k], T[k1], n); }
    const ct = g.v([0, L, 0], [0, 1, 0], c);
    for (let k = 0; k < m; k++) g.tw(ct, T[(k + 1) % m], T[k], [0, 1, 0]);
    return g.pieces('fine', { tall: true });
  };
  // superDress (§3.3): what a ship's superstructure wears where its parts meet, hung on each building's rig in the
  // vessel's frame: rails round its roof's edge (a gap at the aft middle: the way up), inclined ladders up from a lower
  // roof to a higher one butted to it, whips inside its roof's aft corners (the highest's two, the rest one), a hatch and
  // vents on its roof, every one kept clear of other parts' boxes (0.3 m round them) and of each other; a stealth ship's
  // clean roofs only whips. Only buildings drawn by shipKit's recipe (the rails follow its roof).
  // Kept per vessel (SD_KEEP): each part's box and paint as a hash, and each building's pieces. A call works out again
  // only the buildings within 3 m of a part that moved, came, went or was painted (and any whose own context changed): a
  // drag in the hangar re-dresses what is round the part dragged, and every other building takes back what it had.
  const SUPER = new Set(['bridge', 'bridgeL', 'house', 'hangar', 'shStealth']), SD_KEEP = new WeakMap(), SD_TH = new WeakMap(), SD_PAD = 3;
  const sdTypeHash = (d) => { let a = SD_TH.get(d); if (a == null) { a = 0x811c9dc5 | 0; for (let j = 0; j < d.type.length; j++) a = Math.imul(a ^ d.type.charCodeAt(j), 0x01000193); SD_TH.set(d, a); } return a; };
  function superDress(vm, parts) {
    if (DRESS.test) return; // (a test's own hook stands in for the dressing: it alone hangs, as when superDress was a stub)
    const { round, imul, abs, min, max } = Math; // (once: a global's lookup is dear in the tests' sandbox)
    const ps = parts.filter((p) => p.def && p.def.ship && !p.def.inner), N = ps.length, bx = ps.map(shipBox);
    const st = SD_KEEP.get(vm) || { hash: new Map(), box: new Map(), ent: new Map() }, hash = new Map(), boxOf = new Map();
    // (each part's box (to 0.1 mm), type, paint and turn hashed: those that differ from the last call's, and the boxes
    // they had, are what moved)
    const dirty = [];
    for (let i = 0; i < N; i++) {
      const q = ps[i], o = bx[i];
      let a = sdTypeHash(q.def) ^ imul(q.rot | 0, 0x9e3779b1) ^ (q.flip ? 0x55aa : 0), b = a ^ 0x5bd1e995;
      for (let k = 0; k < 6; k++) { const c = round(o[k] * 1e4) | 0; a = imul(a ^ c, 0x01000193); b = imul(b ^ c, 0x5bd1e995) ^ (b >>> 13); }
      const sk = q.skin || '';
      for (let k = 0; k < sk.length; k++) a = imul(a ^ sk.charCodeAt(k), 0x01000193);
      const h = a + ':' + b;
      hash.set(q, h); boxOf.set(q, o);
      if (st.hash.get(q) !== h) { dirty.push(o); const was = st.box.get(q); if (was) dirty.push(was); }
    }
    for (const [q, o] of st.box) if (!hash.has(q)) dirty.push(o);
    const blds = ps.filter((p) => SUPER.has(p.def.style) && !p.def.body3d && !((p.rot | 0) % 4) && vm.items.get(p));
    let tallest = null;
    for (const p of blds) if (!tallest || boxOf.get(p)[3] > boxOf.get(tallest)[3]) tallest = p;
    const near = (B, o, pad, y0, y1) => o[1] > B[0] - pad && o[0] < B[1] + pad && o[5] > B[4] - pad && o[4] < B[5] + pad && o[3] > y0 && o[2] < y1;
    const ent = new Map(), redo = [];
    for (const p of blds) {
      const d = p.def, B = boxOf.get(p), { ctx: c, key: ck } = ctxPick(d, ctxUse(d) ? vm.ctxOf(p) : null), own = hash.get(p) + '|' + ck + '|' + (p === tallest ? 1 : 0), old = st.ent.get(p);
      if (old && old.own === own && !dirty.some((o) => near(B, o, SD_PAD, B[2] - 0.5, B[3] + 7))) { ent.set(p, old); continue; }
      const e = { own, c, list: [], lad: [] };
      ent.set(p, e); redo.push(p);
    }
    // the ones worked out again: their neighbours (every part within 3 m), the ladders up from them, the keep boxes
    const nbOf = new Map();
    for (const p of redo) { const B = boxOf.get(p), L = []; for (let i = 0; i < N; i++) if (ps[i] !== p && near(B, bx[i], SD_PAD, B[2] - 0.5, B[3] + 7)) L.push(i); nbOf.set(p, L); }
    const hitIn = (L, x, z, y0, y1, pad) => { for (const i of L) { const o = bx[i]; if (x > o[0] - pad && x < o[1] + pad && z > o[4] - pad && z < o[5] + pad && o[3] > y0 + 1e-3 && o[2] < y1 - 1e-3) return true; } return false; };
    const inK = (K, x, z, y0, y1) => K.some((o) => x > o[0] && x < o[1] && z > o[4] && z < o[5] && o[3] > y0 && o[2] < y1);
    const ovK = (K, x0, x1, z0, z1, y0, y1) => K.some((o) => x1 > o[0] && x0 < o[1] && z1 > o[4] && z0 < o[5] && o[3] > y0 && o[2] < y1);
    // (the ladders: up from each building worked out again to a higher one butted to it, fore or aft, by 0.8-3.6 m; their
    // keep boxes go to both roofs: a building kept as it was has its own ladders' boxes)
    for (const p of redo) {
      if (p.def.style === 'shStealth') continue;
      const A = boxOf.get(p), e = ent.get(p);
      for (const i of nbOf.get(p)) {
        const q = ps[i];
        if (!ent.has(q)) continue;
        const B = bx[i], dy = B[3] - A[3];
        if (!(dy > 0.8 && dy < 3.6) || B[4] > A[5] - 1 || B[5] < A[4] + 1) continue;
        const fwd = abs(B[0] - A[1]) < 0.35 ? 1 : abs(A[0] - B[1]) < 0.35 ? -1 : 0;
        if (!fwd) continue;
        const xf = fwd > 0 ? A[1] : A[0], run = min(2.2, dy * 0.8), z = (max(A[4], B[4]) + min(A[5], B[5])) / 2 - 1.2, x0 = xf - fwd * (run + 0.1), x1 = xf - fwd * 0.05;
        if (hitIn(nbOf.get(p), x0, z, A[3], A[3] + 1, 0.2)) continue;
        e.lad.push({ at: [x0, A[3], z, x1, B[3]], K: [min(x0, xf + fwd * 0.6) - 0.3, max(x0, xf + fwd * 0.6) + 0.3, A[3] - 0.1, B[3] + 1.2, z - 0.6, z + 0.6], to: q });
      }
    }
    const Kof = new Map(redo.map((p) => [p, []]));
    for (const [p, e] of ent) for (const l of e.lad) { if (Kof.has(p)) Kof.get(p).push(l.K); if (Kof.has(l.to)) Kof.get(l.to).push(l.K); }
    for (const p of redo) {
      const d = p.def, B = boxOf.get(p), yT = B[3], e = ent.get(p), L = shKitLay(d, e.c), Sk = skinFor(p.skin, d), list = e.list, stealth = d.style === 'shStealth', K = Kof.get(p), nb = nbOf.get(p);
      const cx = (B[0] + B[1]) / 2, cz = (B[4] + B[5]) / 2, hit = (x, z, y0, y1, pad = 0.3) => hitIn(nb, x, z, y0, y1, pad) || inK(K, x, z, y0, y1);
      for (const { at: [x0, y0, z, x1, y1] } of e.lad) list.push(...shAt('ladder' + [x1 - x0, y1 - y0].map((v) => round(v * 1e4)).join(), Sk, [x0, y0, z], () => FIT.ladder(0, { at: [0, 0, 0], to: [x1 - x0, y1 - y0, 0], n: [1, 0, 0], w: 0.6, S: Sk })));
      const R = (L.roof && L.roof.th > 0 ? shOutline(L, d.h / 2, { roof: true }) : shOutline(L, d.h / 2)).map(([x, z]) => [cx + x, cz + z]);
      // whips inside the roof's aft corners, 1 m in from its edge (tall rods)
      const ax = min(...R.map((q) => q[0])) + 1, zs = [min(...R.map((q) => q[1])) + 1, max(...R.map((q) => q[1])) - 1];
      for (const z of zs.slice(0, p === tallest ? 2 : 1)) if (!hit(ax, z, yT, yT + 6)) { list.push(...shAt('whip', null, [ax, yT, z], shWhip)); K.push([ax - 0.25, ax + 0.25, yT - 0.1, yT + 6, z - 0.25, z + 0.25]); }
      if (stealth) continue;
      // the rail 0.15 m in from the roof's edge, in runs between whatever stands on or over it, open at the aft middle
      const Rr = (L.roof && L.roof.th > 0 ? shOutline(L, d.h / 2, { roof: true, ex: 0.15 }) : shOutline(L, d.h / 2, { ex: 0.15 })).map(([x, z]) => [cx + x, cz + z]), pts = [];
      for (let k = 0; k < Rr.length; k++) {
        const a = Rr[k], b = Rr[(k + 1) % Rr.length], n = max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 1.5));
        for (let i = 0; i < n; i++) { const x = a[0] + ((b[0] - a[0]) * i) / n, z = a[1] + ((b[1] - a[1]) * i) / n; pts.push([x, z, !hit(x, z, yT, yT + 1.0)]); }
      }
      // (the way up: the point on the aft edge nearest its middle left open)
      const xa = min(...Rr.map((q) => q[0]));
      let gap = -1, gd = Infinity;
      pts.forEach((q, i) => { const dd = abs(q[0] - xa) < 1e-6 ? abs(q[1] - cz) : Infinity; if (dd < gd) { gd = dd; gap = i; } });
      if (gap >= 0) pts[gap][2] = false;
      const start = pts.findIndex((q) => !q[2]), runs = [];
      for (let i = 1, cur = []; start >= 0 && i <= pts.length; i++) { const q = pts[(start + i) % pts.length]; if (q[2]) cur.push(q); else { if (cur.length >= 2) runs.push(cur); cur = []; } }
      // (each run by its corners and ends: one lifeline a straight edge, its stanchions every 1.5 m along it)
      const bends = (r) => r.filter((q, i) => !i || i === r.length - 1 || abs((q[0] - r[i - 1][0]) * (r[i + 1][1] - q[1]) - (q[1] - r[i - 1][1]) * (r[i + 1][0] - q[0])) > 1e-6);
      for (const r of runs) list.push(...shRail(bends(r).map(([x, z]) => [x, yT, z]), Sk));
      // a hatch and two vents where the roof is free
      const hx = (B[1] - B[0]) / 2 - 1.2, hz = (B[5] - B[4]) / 2 - 1.2, spots = [[-0.55, 0.45], [0.2, -0.5], [-0.15, -0.5], [0.5, 0.5], [-0.6, -0.45], [0.05, 0.55]];
      let placed = 0;
      for (const [fx, fz] of spots) {
        if (placed >= 3 || hx < 0.6 || hz < 0.6) break;
        const x = cx + fx * hx * 2, z = cz + fz * hz * 2, r = placed ? 0.35 : 0.6;
        if (hit(x, z, yT, yT + 1, 0.3 + r) || abs(x - cx) + r > (B[1] - B[0]) / 2 - 0.6 || abs(z - cz) + r > (B[5] - B[4]) / 2 - 0.6 || ovK(K, x - r, x + r, z - r, z + r, yT, yT + 1)) continue;
        list.push(...(placed ? shAt('vent', Sk, [x, yT, z], () => FIT.vent('mushroom', { S: Sk })) : shAt('hatch', Sk, [x, yT, z], () => FIT.hatch(0.9, 0.7, { S: Sk }))));
        K.push([x - r, x + r, yT - 0.1, yT + 1, z - r, z + r]);
        placed++;
      }
    }
    SD_KEEP.set(vm, { hash, box: boxOf, ent });
    // (the hangar: a building kept as it was, with the rig it had, takes back the very group it had, dropped a moment ago
    // by dressSteps, its geometries uploaded again as a fresh one's would be; in flight, its pieces merged afresh)
    for (const [p, e] of ent) {
      const rig = vm.items.get(p);
      if (!e.list.length || rig.dress) continue;
      if (vm.builder && e.G && e.rig === rig) { rig.dress = e.G; rig.dressMeshes = e.meshes; vm.group.add(e.G); fade(rig); if (rig.xray) shipXray(rig, true); continue; }
      dressRig(vm, rig, e.list);
      e.rig = rig; e.G = rig.dress; e.meshes = rig.dressMeshes;
    }
  }

  // ==== ships: naval weapons (WP16d) ====
  // The naval weapons' and sensors' models to the contract (SG pieces, classed), from the layouts their 2D art is drawn from
  // (parts.js nvGunLay, nvHouseLay, nvRadarLay, nvCiwsLay, nvAsmLay, nvVlsLay, nvTorpLay, nvDecoyLay): called from the
  // d.ship branches at the top of BUILD.tankGun (the guns), radarAnt (the radars), extrude (the Gun House) and lathe (the
  // ring), and from navalKit (NV_KIT, by style: NVK); their FAR rows and CTX_USE rows. The roles and pivots are today's
  // (yaw, pitch, recoil at a gun's trunnion; yaw, pitch at a dish's; antenna at a search radar's layout height; nvYaw,
  // nvPitch, nvSpin; nvCap<k> over each cell and canister mouth), each moving node one mesh a kind. Relief is 3.5 cm or
  // more; a lathe next to a cylinder shares its sides (a cylinder along its frame's y matches a lathe of its side count
  // when that count is a multiple of four, or with phase π/seg when it is two more than one).
  Object.assign(CTX_USE, { nvAsm: ['stealth'], nvTorp: ['stealth'], nvDecoy: ['stealth'], nRadarAir: ['stealth'], nRadarSea: ['stealth'], nRadarFC: ['stealth', 'egg'] });
  const nvCross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const nvAdd = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
  // a frame whose y runs along dir from O (a lathe's or a cylinder's axis), right-handed
  function nvAxis(g, O, dir) {
    const V = unit3(dir), U = unit3(nvCross(V, Math.abs(V[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), W = nvCross(U, V);
    return g.frame(O, U, V, W);
  }
  // a flat convex polygon facing n
  function nvPoly(g, pts, n, rgb) {
    g.region();
    const ix = pts.map((p) => g.v(p, n, rgb));
    for (let k = 1; k + 1 < ix.length; k++) g.tw(ix[0], ix[k], ix[k + 1], n);
  }
  // a flat polygon (3D points on one plane, any simple outline) with holes (loops on that plane), facing n
  function nvFace(g, pts, holes, n, rgb) {
    const N = unit3(n), U = unit3(nvCross(Math.abs(N[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], N)), V = nvCross(N, U);
    const to2 = (p) => new THREE.Vector2(p[0] * U[0] + p[1] * U[1] + p[2] * U[2], p[0] * V[0] + p[1] * V[1] + p[2] * V[2]);
    const tri = THREE.ShapeUtils.triangulateShape(pts.map(to2), holes.map((h) => h.map(to2))), all = pts.concat(...holes);
    g.region();
    const ix = all.map((p) => g.v(p, N, rgb));
    for (const [a, b, c] of tri) g.tw(ix[a], ix[b], ix[c], N);
  }
  // a recess behind a convex hole (loop, on a face whose outward normal is n), dep deep: its walls facing in, its back out
  function nvRecess(g, loop, n, dep, wall, back) {
    const m = loop.length, c = loop.reduce((a, p) => nvAdd(a, p, 1 / m), [0, 0, 0]), q = loop.map((p) => nvAdd(p, n, -dep));
    for (let k = 0; k < m; k++) {
      const a = loop[k], b = loop[(k + 1) % m], mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], to = nvAdd(c, mid, -1), dn = to[0] * n[0] + to[1] * n[1] + to[2] * n[2];
      nvPoly(g, [a, b, q[(k + 1) % m], q[k]], nvAdd(to, n, -dn), wall);
    }
    if (back) nvPoly(g, q, n, back);
  }
  // a convex frustum between two outlines ([[x, z], ...], as many points) at y0 and y1: its walls, its caps [bottom, top];
  // doors: { wall index: [x0, x1, y0, y1, rgb] }, a flush panel of another tone in that (upright, z-facing) wall
  function nvFrustum(g, A, B, y0, y1, rgb, caps = [true, true], doors = {}) {
    const m = A.length, cx = A.reduce((s, p) => s + p[0] / m, 0), cz = A.reduce((s, p) => s + p[1] / m, 0);
    for (let k = 0; k < m; k++) {
      const a = A[k], b = A[(k + 1) % m], c = B[(k + 1) % m], d = B[k], P = [[a[0], y0, a[1]], [b[0], y0, b[1]], [c[0], y1, c[1]], [d[0], y1, d[1]]];
      let n = unit3(nvCross(nvAdd(P[1], P[0], -1), nvAdd(P[3], P[0], -1)));
      if (n[0] * ((a[0] + b[0]) / 2 - cx) + n[2] * ((a[1] + b[1]) / 2 - cz) < 0) n = n.map((v) => -v);
      const Dr = doors[k];
      if (Dr) {
        const z = a[1], hole = [[Dr[0], Dr[2], z], [Dr[1], Dr[2], z], [Dr[1], Dr[3], z], [Dr[0], Dr[3], z]];
        nvFace(g, P, [hole], n, rgb);
        nvPoly(g, hole, n, Dr[4]);
      } else nvPoly(g, P, n, rgb);
    }
    if (caps[0]) nvPoly(g, A.map(([x, z]) => [x, y0, z]), [0, -1, 0], rgb);
    if (caps[1]) nvPoly(g, B.map(([x, z]) => [x, y1, z]), [0, 1, 0], rgb);
  }
  const nvOct = (hx, hz, c) => [[-hx, -hz + c], [-hx + c, -hz], [hx - c, -hz], [hx, -hz + c], [hx, hz - c], [hx - c, hz], [-hx + c, hz], [-hx, hz - c]];
  // paint grimed toward a point (a muzzle, a port): mixed to soot within R of it, at most k
  const nvSoot = (base, P, R, k) => (x, y, z) => SC.mix(base, SC.soot, k * clamp(1 - Math.hypot(x - P[0], y - P[1], z - P[2]) / R, 0, 1));

  // ---- the ring: gvRingPath's outline turned (inside its chamfered top), the weather seal's groove (rubber) under the
  // chamfer, its lower wall in facets with four drain slots (3.5 cm recesses)
  function nvRing(d, skin) {
    const S = skinFor(skin, d), g = SG(S), paint = SC.paint(S), R = d.w / 2, h = d.h / 2, seg = 20, yS = h - 0.13, ys0 = -h + 0.04, ys1 = -h + 0.09, dr = 0.035, cs = Math.cos(Math.PI / seg);
    const at = (k, r, y) => { const t = (k / seg) * TAU; return [r * Math.cos(t), y, r * Math.sin(t)]; };
    for (let k = 0; k < seg; k++) {
      const tm = ((k + 0.5) / seg) * TAU, n = [Math.cos(tm), 0, Math.sin(tm)], tone = wear(paint, n[0] * R, 0, n[2] * R), col = (x, y) => SC.foot(tone, y + h);
      if (k % 5 === 2) { // a drain: the band from ys0 to ys1 set back
        nvPoly(g, [at(k, R, -h), at(k + 1, R, -h), at(k + 1, R, ys0), at(k, R, ys0)], n, col);
        nvPoly(g, [at(k, R, ys1), at(k + 1, R, ys1), at(k + 1, R, yS), at(k, R, yS)], n, col);
        nvRecess(g, [at(k, R, ys0), at(k + 1, R, ys0), at(k + 1, R, ys1), at(k, R, ys1)], n, dr, SC.k(tone, 0.7), SC.k(SC.steelDark, 0.8));
      } else nvPoly(g, [at(k, R, -h), at(k + 1, R, -h), at(k + 1, R, yS), at(k, R, yS)], n, col);
    }
    const Rg = R - dr / cs, seal = (x, y, z) => (y > yS - 0.001 && y < yS + 0.061 && Math.hypot(x, z) < R - 0.01 ? SC.rubber : paint);
    g.lathe([[R, yS], [Rg, yS], [Rg, yS + 0.06], [R, yS + 0.06], [R - 0.04, h]], seal, { seg, crease: 0.3, caps: [false, true] });
    return node(g.pieces('mid'));
  }

  // ---- the Gun House: its outline's prism (the hit prism) in the paint, each facet its own plate tone, grimed at its
  // foot and sooted round the gun port; the side doors and the roof hatch recessed 5 cm, the port's slot and the sight
  // window cut into the raked front
  function nvHouse(d, skin) {
    const S = skinFor(skin, d), g = SG(S), paint = SC.paint(S), L = nvHouseLay(d), P = L.P, h = d.h / 2, zh = (d.depth || d.w) / 2, m = P.length, dep = 0.05;
    const A = L.rake[0], B = L.rake[1], onRake = (v, z) => [A[0] + (B[0] - A[0]) * v, A[1] + (B[1] - A[1]) * v, z], port = onRake((L.port.v0 + L.port.v1) / 2, 0);
    const toneAt = (c) => { const s = nvSoot(wear(paint, c[0], c[1], c[2], 1.4), port, 1.6, 0.4); return (x, y, z) => SC.foot(s(x, y, z), y + h); };
    const D0 = L.door;
    for (const s of [1, -1]) { // the sides, each with its door
      const z = s * zh, hole = [[D0.x0, D0.y0, z], [D0.x1, D0.y0, z], [D0.x1, D0.y1, z], [D0.x0, D0.y1, z]];
      nvFace(g, P.map(([x, y]) => [x, y, z]), [hole], [0, 0, s], toneAt([0, 0, z]));
      nvRecess(g, hole, [0, 0, s], dep, SC.k(paint, 0.8), SC.k(paint, 0.9));
    }
    for (let k = 0; k < m; k++) { // the facets round the outline: the raked front with its port and window, the roof's hatch
      const a = P[k], b = P[(k + 1) % m], ex = b[0] - a[0], ey = b[1] - a[1], l = Math.hypot(ex, ey), n = [ey / l, -ex / l, 0], c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0];
      const quad = [[a[0], a[1], -zh], [b[0], b[1], -zh], [b[0], b[1], zh], [a[0], a[1], zh]], holes = [], backs = [];
      if (a === A && b === B) {
        const Pt = L.port, St = L.sight;
        holes.push([onRake(Pt.v0, -Pt.hz), onRake(Pt.v1, -Pt.hz), onRake(Pt.v1, Pt.hz), onRake(Pt.v0, Pt.hz)], [onRake(St.v0, St.z0), onRake(St.v1, St.z0), onRake(St.v1, St.z1), onRake(St.v0, St.z1)]);
        backs.push(SC.k(SC.soot, 0.8), SC.winBack);
      } else if (Math.abs(a[1] - h) < 1e-6 && Math.abs(b[1] - h) < 1e-6) {
        const H = L.hatch, q = H.s / 2;
        holes.push([[H.x - q, h, H.z - q], [H.x + q, h, H.z - q], [H.x + q, h, H.z + q], [H.x - q, h, H.z + q]]);
        backs.push(SC.k(paint, 0.9));
      }
      nvFace(g, quad, holes, n, toneAt(c));
      holes.forEach((hl, i) => nvRecess(g, hl, n, dep, SC.k(paint, 0.75), backs[i]));
    }
    return node(g.pieces('mid'));
  }

  // ---- a naval gun (nvGunLay): an empty yaw node at the trunnion (the house turns it), on its pitch node the rubber blast
  // bag, on the recoil node the barrel turned from its profile (the paint, sooted toward the muzzle, the bore dark) and the
  // breech behind it; the 57's jacket ribs near
  function nvGun(d, skin) {
    const S = skinFor(skin, d), G = nvGunLay(d), ty = G.ty, paint = SC.paint(S), y1 = G.y1 - ty, seg = G.kind === 'brake' ? 12 : 14, g = SG(S);
    const col = (x, y, z) => (Math.hypot(x, z) < G.bore + 0.005 && y < y1 - 0.005 ? SC.k(SC.soot, 0.6) : SC.mix(paint, SC.soot, 0.55 * clamp((y - (y1 - 0.9)) / 0.9, 0, 1)));
    g.lathe(G.prof.map(([r, y]) => [r, y - ty]).concat([[0.001, G.y1 - 0.15 - ty]]), col, { seg, crease: 0.5, caps: [true, false] });
    g.box(-G.breech.hx, G.breech.hx, G.breech.y0 - ty, G.breech.y1 - ty, -G.breech.hz, G.breech.hz, SC.steelDark);
    const bar = g.pieces('mid');
    for (const R of G.ribs) g.lathe([[R.r0, R.y0 - ty], [R.r1, R.y0 - ty], [R.r1, R.y1 - ty], [R.r0, R.y1 - ty]], paint, { seg, crease: 0.3, caps: [false, false] });
    bar.push(...g.pieces('near'));
    const Bg = G.bag, bp = []; // (the bag: a bellows from inside the house out along the barrel)
    for (let i = 0; i <= Bg.folds * 2; i++) { const t = i / (Bg.folds * 2); bp.push([Bg.r0 + (Bg.r1 - Bg.r0) * t - (i % 2 ? 0.04 : 0), Bg.y0 + (Bg.y1 - Bg.y0) * t - ty]); }
    g.lathe(bp, SC.rubber, { seg: 10, crease: 0.3, caps: [false, true] });
    const bag = g.pieces('mid');
    return node([], [node([], [node(bag, [node(bar, null, { role: 'recoil' })], { role: 'pitch' })], { role: 'yaw', pos: [0, ty, 0] })]);
  }

  // ---- the radars (nvRadarLay): the air search radar's open-mesh reflector on its turntable, the surface radar's slotted
  // bar on its gearbox, the fire-control radar's dish on its fork and pedestal (or the white egg); with stealth each under
  // a faceted housing (its moving node kept, empty)
  function nvRadar(d, skin, ctx) {
    const S = skinFor(skin, d), R = nvRadarLay(d, ctx || {}), g = SG(S), paint = SC.paint(S), w = d.w / 2, h = d.h / 2, D = (d.depth || d.w) / 2;
    if (R.track) {
      const ty = R.ty, yaw = [], pitch = [];
      const rig = (st) => node(st, [node(yaw, [node(pitch, null, { role: 'pitch' })], { role: 'yaw', pos: [0, ty, 0] })]);
      if (R.stealth) { // a faceted director head (along the yaw axis, so it reads the same however it turns) on its base
        g.cyl([0, -h, 0], [0, -h + 0.1, 0], 0.32, 0.28, paint, { seg: 8, smooth: false, caps: [false, true] });
        const st = g.pieces('mid');
        nvAxis(g, [-0.42, 0, 0], [1, 0, 0]).cyl([0, 0, 0], [0, 0.84, 0], 0.3, 0.3, (x, y, z, nx, ny, nz) => (nx > 0.9 ? SC.winBack : wear(paint, nx, ny, nz, 1.5)), { seg: 8, smooth: false, phase: Math.PI / 8 }).frame();
        yaw.push(...g.pieces('mid'));
        return rig(st);
      }
      if (R.egg) { // the white egg about the yaw axis, on a short pedestal
        g.cyl([0, -h, 0], [0, ty - R.eggR.r * 0.5, 0], 0.22, 0.2, paint, { seg: 12, caps: [false, false] });
        const st = g.pieces('mid'), E = R.eggR, prof = [];
        for (let i = 0; i <= 10; i++) { const t = -1 + i / 5; prof.push([i === 0 || i === 10 ? 0.001 : E.r * Math.sqrt(1 - t * t) * (1 + 0.06 * t), t * E.rx]); }
        nvAxis(g, [0, 0, 0], [1, 0, 0]).lathe(prof, SC.white, { seg: 20, caps: [false, false] }).frame();
        yaw.push(...g.pieces('mid'));
        return rig(st);
      }
      // the pedestal (a cable box on its back) and the yaw bearing (static); the fork (yaw); the dish, its feed on three
      // struts, the housing behind it and its trunnion pins (pitch), the housing's cable boot (near)
      const Pd = R.ped, F = R.fork, Sd = R.dish, zi = F.z - 0.06;
      g.box(Pd.x0, Pd.x1, -h, ty + 0.12, -Pd.hz, Pd.hz, (x, y) => SC.foot(wear(paint, 0.4, 0, 0), y + h), '-y');
      g.box(Pd.x0 - 0.035, Pd.x0, -h, -h + 0.25, -Pd.hz * 0.6, Pd.hz * 0.6, SC.k(paint, 0.9), '-y+x');
      nvAxis(g, [F.x1, ty, 0], [1, 0, 0]).cyl([0, 0, 0], [0, Pd.x0 - F.x1, 0], 0.1, 0.1, SC.steelDark, { seg: 12, caps: [false, false] }).frame();
      const st = g.pieces('mid');
      g.box(F.x0, F.x1, -0.06, 0.06, -zi, zi, paint).box(-0.07, F.x1, -0.06, 0.06, zi, F.z, paint).box(-0.07, F.x1, -0.06, 0.06, -F.z, -zi, paint);
      yaw.push(...g.pieces('mid'));
      const yv = Sd.y - ty, y0 = yv - Sd.deep * 0.45, top = [], light = SC.lin('#c4cbd3');
      for (let i = 0; i <= 4; i++) { const k = i / 4; top.push([Math.max(0.001, Sd.r * k), y0 + Sd.deep * 1.45 * k * k]); }
      g.lathe(top.map(([r, y]) => [r, y - 0.035]).concat(top.slice().reverse()), light, { seg: 16, crease: 0.5, caps: [false, false] }); // (its back, the rim, its face)
      g.box(-0.14, 0.14, -0.1, y0 - 0.025, -0.16, 0.16, SC.k(paint, 0.85));
      for (const s of [-1, 1]) g.cyl([0, 0, s * 0.16], [0, 0, s * zi], 0.04, 0.04, SC.steelDark, { seg: 8, caps: [false, false] });
      const fy = R.feed - ty, kr = 0.82;
      for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU + 0.5; g.rod([Sd.r * kr * Math.cos(a), y0 + Sd.deep * 1.45 * kr * kr, Sd.r * kr * Math.sin(a)], [0, fy - 0.05, 0], 0.022, SC.steelDark, 4); }
      g.box(-0.06, 0.06, fy - 0.06, fy + 0.06, -0.06, 0.06, SC.steelDark);
      pitch.push(...g.pieces('mid'));
      g.box(-0.1, 0.1, -0.15, -0.1, -0.09, 0.09, SC.rubber, '+y');
      pitch.push(...g.pieces('near'));
      return rig(st);
    }
    const A = R.ant;
    if (R.stealth) { // a low faceted housing round it
      if (R.kind === 'air') { const hx = w - 0.05, hz = D - 0.05; nvFrustum(g, nvOct(hx, hz, 0.3), nvOct(hx - 0.4, hz - 0.3, 0.2), -h, h - 0.2, paint, [true, false]); nvFrustum(g, nvOct(hx - 0.4, hz - 0.3, 0.2), nvOct(hx - 0.8, hz - 0.45, 0.1), h - 0.2, h, SC.k(paint, 1.04), [false, true]); }
      else { const hx = w * 0.4, hz = D - 0.04; nvFrustum(g, nvOct(hx, hz, 0.12), nvOct(hx - 0.15, hz - 0.1, 0.08), -h, h - 0.1, paint, [true, false]); nvFrustum(g, nvOct(hx - 0.15, hz - 0.1, 0.08), nvOct(hx - 0.3, hz - 0.18, 0.05), h - 0.1, h, SC.k(paint, 1.04), [false, true]); }
      return node(g.pieces('mid'), [node([], null, { role: 'antenna', pos: [0, A.y, 0] })]);
    }
    if (R.kind === 'air') {
      const T = R.table;
      g.cyl([0, T.y0, 0], [0, T.y1, 0], T.r, T.r * 0.85, SC.k(paint, 0.85), { seg: 16, caps: [false, true] });
      const st = g.pieces('mid'), nx = 16, cz = 0.12, th = 0.04, zf = (u) => cz - A.deep * u * u, hh = A.hh, ant = [], mesh = SC.k(SC.steelDark, 0.6), grid = [];
      for (let i = 0; i <= nx; i++) { const u = -1 + (2 * i) / nx; grid.push([u * A.hw, zf(u)]); }
      for (let i = 0; i < nx; i++) { // the reflector: a curved board 4 cm thick, its mesh dark
        const [xa, za] = grid[i], [xb, zb] = grid[i + 1], n = unit3([-(zb - za), 0, xb - xa]);
        nvPoly(g, [[xa, -hh, za], [xb, -hh, zb], [xb, hh, zb], [xa, hh, za]], n, mesh);
        nvPoly(g, [[xa, -hh, za - th], [xb, -hh, zb - th], [xb, hh, zb - th], [xa, hh, za - th]], n.map((v) => -v), mesh);
        for (const s of [-1, 1]) nvPoly(g, [[xa, s * hh, za], [xb, s * hh, zb], [xb, s * hh, zb - th], [xa, s * hh, za - th]], [0, s, 0], mesh);
      }
      for (const s of [-1, 1]) { const [x, z] = grid[s < 0 ? 0 : nx]; nvPoly(g, [[x, -hh, z], [x, hh, z], [x, hh, z - th], [x, -hh, z - th]], [s, 0, 0], mesh); }
      const fz = R.feed.z; // (the feed: a boom from the board's foot out to the horn at its focus, looking back at it)
      g.rod([0, -hh + 0.05, zf(0) - 0.02], [0, -hh + 0.2, fz - 0.12], 0.04, paint, 6);
      nvAxis(g, [0, -hh + 0.24, fz], [0, 0, -1]).cyl([0, 0, 0], [0, 0.16, 0], 0.06, 0.13, SC.k(paint, 0.9), { seg: 4, smooth: false, phase: Math.PI / 4 }).frame();
      ant.push(...g.pieces('mid'));
      // its bars: the frame and ribs (near) and the finer bars (fine), 6 cm in front of the board, diamond rods
      const bar = (a, c, r) => g.cyl(a, c, r, r, paint, { seg: 4, smooth: false, caps: [false, false] });
      const along = (y, r) => { for (let i = 0; i < nx; i += 2) bar([grid[i][0], y, grid[i][1] + 0.06], [grid[i + 2][0], y, grid[i + 2][1] + 0.06], r); };
      for (const y of [-hh + 0.03, -hh / 3, hh / 3, hh - 0.03]) along(y, 0.03);
      for (const i of [0, 4, 8, 12, 16]) bar([grid[i][0], -hh, grid[i][1] + 0.06], [grid[i][0], hh, grid[i][1] + 0.06], 0.03);
      ant.push(...g.pieces('near'));
      for (let i = 1; i < nx; i++) if (i % 4) bar([grid[i][0], -hh + 0.03, grid[i][1] + 0.06], [grid[i][0], hh - 0.03, grid[i][1] + 0.06], 0.02);
      for (const y of [-hh * 0.67, 0, hh * 0.67]) along(y, 0.02);
      ant.push(...g.pieces('fine'));
      return node(st, [node(ant, null, { role: 'antenna', pos: [0, A.y, 0] })]);
    }
    // the surface radar: the gearbox (static); the bar with its slot row's groove, the feed horn behind it, its collar
    const Gb = R.gear, hh = A.hh, s2 = A.slot / 2, zf = 0.1, zb = -0.05, ins = 0.06, x1 = A.hw, yc = Gb.y1 - A.y, ant = [];
    g.box(-Gb.hx, Gb.hx, Gb.y0, Gb.y1, -Gb.hz, Gb.hz, (x, y) => SC.foot(wear(paint, 0, 0, 0), y - Gb.y0), '-y');
    const st = g.pieces('mid');
    g.box(-x1, x1, -hh, hh, zb, zf, paint, '+z');
    g.quad([-x1, s2, zf], [x1, s2, zf], [x1, hh, zf], [-x1, hh, zf], paint).quad([-x1, -hh, zf], [x1, -hh, zf], [x1, -s2, zf], [-x1, -s2, zf], paint);
    g.quad([-x1, -s2, zf], [-x1 + ins, -s2, zf], [-x1 + ins, s2, zf], [-x1, s2, zf], paint).quad([x1 - ins, -s2, zf], [x1, -s2, zf], [x1, s2, zf], [x1 - ins, s2, zf], paint);
    nvRecess(g, [[-x1 + ins, -s2, zf], [x1 - ins, -s2, zf], [x1 - ins, s2, zf], [-x1 + ins, s2, zf]], [0, 0, 1], 0.035, SC.k(paint, 0.7), SC.k(SC.steelDark, 0.7));
    g.box(-R.horn.hx, R.horn.hx, -hh + 0.03, hh - 0.03, R.horn.z0, zb, SC.k(paint, 0.92), '+z');
    g.cyl([0, yc, 0], [0, -hh, 0], 0.11, 0.11, SC.k(SC.steelDark, 0.75), { seg: 12, caps: [false, false] });
    ant.push(...g.pieces('mid'));
    return node(st, [node(ant, null, { role: 'antenna', pos: [0, A.y, 0] })]);
  }

  // ---- the close-in gun (nvCiwsLay): the pedestal (static; its access door near); on nvYaw the turntable, the carriage's
  // arms, the platform and the white radome (a barrel with its tracking face flat, the search dome above), the FLIR box
  // (near); on nvPitch the cradle and the ammunition drum; on nvSpin six barrels, their rotor and two clamps
  function nvCiws(d, skin) {
    const S = skinFor(skin, d), L = nvCiwsLay(d), B = L.base, M = L.mount, Dm = L.dome, Gn = L.gun, yb = L.yb, g = SG(S), paint = SC.paint(S), white = SC.white, rp = B.r * 0.72;
    g.lathe([[B.r, B.y0], [B.r, B.y0 + 0.1], [rp, B.y0 + 0.1], [rp, B.y1]], (x, y) => SC.foot(paint, y - B.y0), { seg: 20, crease: 0.4, caps: [false, true] });
    const st = g.pieces('mid');
    g.box(rp - 0.01, rp + 0.04, B.y0 + 0.2, B.y0 + 0.75, -0.2, 0.2, SC.k(paint, 0.9), '-x');
    st.push(...g.pieces('near'));
    const yr = Dm.y0 - yb, arm1 = Math.min(M.z, d.w / 2 - 0.25), yaw = []; // (nvYaw's frame: at yb)
    g.cyl([0, 0, 0], [0, 0.12, 0], rp + 0.045, rp + 0.045, SC.k(paint, 0.85), { seg: 20, caps: [false, true] });
    for (const s of [-1, 1]) g.box(M.x0 + 0.5, M.x1 - 0.05, 0.12, yr - 0.08, s * 0.5, s * arm1, wear(paint, 0, 0, s), '-y');
    g.box(M.x0, M.x1, yr - 0.08, yr, -arm1, arm1, SC.k(paint, 0.95));
    { // the radome: rows round its axis, its lower barrel's front cut flat at xf (the tracking antenna's face)
      const prof = [[Dm.r * 0.9, Dm.y0], [Dm.r * 0.98, Dm.y0 + 0.3], [Dm.r, Dm.y0 + 0.65], [Dm.r * 0.97, Dm.y0 + 1.0], [Dm.r * 0.86, Dm.y0 + 1.16], [Dm.r * 0.88, Dm.y0 + 1.32]];
      const yt = Dm.y1, yc = Dm.y0 + 1.32, rc = Dm.r * 0.88, seg = 24, xf = Dm.r * 0.78, rows = [];
      for (let i = 1; i <= 5; i++) { const a = (i / 5) * (Math.PI / 2); prof.push([Math.max(0.001, rc * Math.cos(a)), yc + (yt - yc) * Math.sin(a)]); }
      g.region();
      for (let j = 0; j < prof.length; j++) {
        const [r, y] = prof[j], p0 = prof[Math.max(0, j - 1)], p1 = prof[Math.min(prof.length - 1, j + 1)], l = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || 1, nr = (p1[1] - p0[1]) / l, ny = -(p1[0] - p0[0]) / l, row = [];
        for (let k = 0; k < seg; k++) { const t = (k / seg) * TAU, c = Math.cos(t), s = Math.sin(t), flat = j < 5 && r * c > xf - 0.012; row.push(g.v([Dm.x + (flat ? xf : r * c), y - yb, r * s], flat ? [1, 0, 0] : [nr * c, ny, nr * s], white)); }
        rows.push(row);
      }
      for (let j = 0; j + 1 < rows.length; j++) for (let k = 0; k < seg; k++) { const k1 = (k + 1) % seg, t = ((k + 0.5) / seg) * TAU, w0 = [Math.cos(t), 0.2, Math.sin(t)]; g.tw(rows[j][k], rows[j][k1], rows[j + 1][k1], w0).tw(rows[j][k], rows[j + 1][k1], rows[j + 1][k], w0); }
    }
    yaw.push(...g.pieces('mid'));
    g.box(0.05, 0.4, Gn.y - yb + 0.25, Gn.y - yb + 0.6, -arm1 - 0.2, -arm1, (x, y, z, nx) => (nx > 0.9 ? SC.winBack : SC.k(paint, 0.9)), '+z');
    yaw.push(...g.pieces('near'));
    const pitch = []; // (nvPitch's frame: the trunnion)
    g.box(-0.18, 0.12, -0.17, 0.17, -0.2, 0.2, SC.k(paint, 0.9));
    nvAxis(g, [-0.2, -0.04, 0], [-1, 0, 0]).cyl([0, 0, 0], [0, 0.6, 0], 0.3, 0.3, (x, y, z, nx) => (Math.abs(nx) > 0.9 ? SC.k(paint, 0.85) : paint), { seg: 16 }).frame();
    pitch.push(...g.pieces('mid'));
    const spin = [], Rb = Gn.r * 0.62, Lb = Gn.L; // (nvSpin: along +x from the trunnion)
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; g.cyl([0.1, Rb * Math.cos(a), Rb * Math.sin(a)], [Lb, Rb * Math.cos(a), Rb * Math.sin(a)], 0.026, 0.026, SC.steelDark, { seg: 6, smooth: false, caps: [false, true] }); }
    nvAxis(g, [0.12, 0, 0], [1, 0, 0]).cyl([0, 0, 0], [0, 0.1, 0], Gn.r, Gn.r * 0.9, SC.steelDark, { seg: 14 }).frame();
    for (const f of [0.45, 0.86]) nvAxis(g, [Lb * f - 0.03, 0, 0], [1, 0, 0]).cyl([0, 0, 0], [0, 0.05, 0], Rb + 0.065, Rb + 0.065, SC.steelDark, { seg: 12 }).frame();
    spin.push(...g.pieces('mid'));
    return node(st, [node(yaw, [node(pitch, [node(spin, null, { role: 'nvSpin' })], { role: 'nvPitch', pos: [Gn.x, Gn.y - yb, 0] })], { role: 'nvYaw', pos: [0, yb, 0] })]);
  }

  // ---- anti-ship canisters (nvAsmLay): round canisters along the layout's rows on a welded tube frame (rails, legs, cross
  // tubes), their white covers on nvCap<k> at their mouths; stiffening rings, the base plate and braces (near), cable runs
  // (fine). With stealth: a leaning faceted deck box whose front face (through the mouths) has a flush hatch per canister
  // (nvCap<k>, 2 cm in all round), dark behind
  function nvAsm(d, skin, ctx) {
    const S = skinFor(skin, d), L = nvAsmLay(d), g = SG(S), paint = SC.paint(S), w = d.w / 2, h = d.h / 2, D = (d.depth || d.w) / 2, n = d.weapon.ammo, ax = [L.c, L.s, 0], up = [-L.s, L.c, 0];
    const rc = L.rows > 1 ? 0.19 : 0.215, subs = [], seg = 14, ph = Math.PI / seg;
    if (ctx && ctx.stealth) {
      const M0 = L.mouth(0), Mt = L.mouth(L.rows - 1), on = (y) => [M0.x - L.s * ((y - M0.y) / L.c), y], yT = Math.min(h - 0.02, Mt.y + L.c * (L.ch / 2 + 0.12)), xb = -w + 0.15;
      const side = [[xb, -h], on(-h), on(yT), [xb + 0.5, yT], [xb, yT - 0.4]], m = side.length, lean = 0.15 / (2 * h), zh = (y) => D - 0.05 - lean * (y + h);
      const P3 = (k, s) => [side[k][0], side[k][1], s * zh(side[k][1])];
      for (const s of [1, -1]) nvPoly(g, side.map((_, k) => P3(k, s)), [0, lean, s], wear(paint, 0, 0, s));
      const hole = (k, a, b) => { const Mo = L.mouth(k), c = [Mo.x, Mo.y, Mo.z]; return [[-a, -b], [-a, b], [a, b], [a, -b]].map(([i, j]) => nvAdd(nvAdd(c, up, i), [0, 0, j])); };
      for (let k = 0; k < m; k++) {
        const k1 = (k + 1) % m, a = side[k], b = side[k1], ex = b[0] - a[0], ey = b[1] - a[1], q = [P3(k, -1), P3(k1, -1), P3(k1, 1), P3(k, 1)];
        let nn = unit3(nvCross(nvAdd(q[1], q[0], -1), nvAdd(q[3], q[0], -1)));
        if (nn[0] * ey - nn[1] * ex < 0) nn = nn.map((v) => -v);
        const holes = k === 1 ? Array.from({ length: n }, (_, i) => hole(i, L.ch * 0.42, L.cw * 0.4)) : [];
        nvFace(g, q, holes, nn, wear(paint, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0));
        for (const hl of holes) nvRecess(g, hl, nn, 0.12, SC.k(paint, 0.7), SC.k(SC.steelDark, 0.6));
      }
      const st = g.pieces('mid');
      for (let k = 0; k < n; k++) { // the hatch: a panel in its opening, flush with the face, 4 cm thick
        const f = hole(k, L.ch * 0.42 - 0.02, L.cw * 0.4 - 0.02), r = f.map((p) => nvAdd(p, ax, -0.04)), Mo = L.mouth(k), tone = wear(paint, Mo.x, Mo.y, Mo.z, 1.5);
        nvPoly(g, f, ax, tone);
        for (let e = 0; e < 4; e++) { const e1 = (e + 1) % 4, mid = nvAdd(f[e], f[e1]); nvPoly(g, [f[e], f[e1], r[e1], r[e]], nvAdd(mid, [Mo.x, Mo.y, Mo.z], -2), SC.k(tone, 0.85)); }
        subs.push(node(g.pieces('mid'), null, { role: 'nvCap' + k }));
      }
      return node(st, subs);
    }
    const back = (k) => { const Mo = L.mouth(k); return nvAdd([Mo.x, Mo.y, Mo.z], ax, -L.len); };
    for (let k = 0; k < n; k++) { const base = wear(paint, 0, k, 0, 1.5); nvAxis(g, back(k), ax).cyl([0, 0, 0], [0, L.len, 0], rc, rc, (x, y, z, nx, ny) => (nx * ax[0] + ny * ax[1] > 0.9 ? SC.k(SC.steelDark, 0.7) : base), { seg, phase: ph }).frame(); }
    const fr = SC.k(paint, 0.8), cols = [...new Set(L.zs)], stations = [0.16, 0.74], b0 = (z) => back(L.zs.indexOf(z) * L.rows), under = (z, f) => nvAdd(nvAdd(b0(z), ax, L.len * f), up, -(rc + 0.03));
    for (const z of cols) { // a rail under each column, its legs to the deck, posts between stacked rows
      g.rod(under(z, 0.06), under(z, 0.94), 0.045, fr, 6);
      for (const f of stations) { const p = under(z, f); g.rod([p[0], -h, p[2]], p, 0.05, fr, 6); }
      if (L.rows > 1) for (const f of stations) { const p = nvAdd(nvAdd(b0(z), ax, L.len * f), up, rc); g.rod(p, nvAdd(p, up, L.ch - 2 * rc), 0.04, fr, 6); }
    }
    if (cols.length > 1) for (const f of stations) { const p = under(cols[0], f); g.rod(p, [p[0], p[1], cols[cols.length - 1]], 0.045, fr, 6); }
    const st = g.pieces('mid');
    for (let k = 0; k < n; k++) for (const f of L.rows > 1 ? [0.1, 0.86] : [0.08, 0.5, 0.88]) nvAxis(g, nvAdd(back(k), ax, L.len * f), ax).lathe([[rc, 0], [rc + 0.04, 0], [rc + 0.04, 0.07], [rc, 0.07]], SC.k(paint, 0.95), { seg, crease: 0.3, caps: [false, false] }).frame();
    {
      const p0 = under(cols[0], stations[0]), p1 = under(cols[0], stations[1]), zz = Math.max(...cols.map(Math.abs)) + 0.2;
      g.box(p0[0] - 0.2, p1[0] + 0.2, -h, -h + 0.04, -zz, zz, SC.k(SC.steelDark, 0.9), '-y');
      for (const z of cols) { const q0 = under(z, stations[0]), q1 = under(z, stations[1]); g.rod([q0[0] + 0.1, -h + 0.04, z], [q1[0], q1[1] - 0.06, z], 0.035, fr, 6); }
    }
    st.push(...g.pieces('near'));
    for (const z of cols) { const p = b0(z), dz = Math.sign(z || 1) * 0.12; g.rod([p[0] - 0.05, -h + 0.04, z + dz], [p[0] - 0.05, p[1], z + dz], 0.025, SC.steelDark, 4); }
    st.push(...g.pieces('fine'));
    for (let k = 0; k < n; k++) { // the cover on its mouth: white, 4 cm proud of it
      const Mo = L.mouth(k);
      nvAxis(g, [Mo.x, Mo.y, Mo.z], ax).cyl([0, 0, 0], [0, 0.04, 0], rc, rc, SC.white, { seg, phase: ph, caps: [false, true] }).frame();
      subs.push(node(g.pieces('mid'), null, { role: 'nvCap' + k }));
    }
    return node(st, subs);
  }

  // ---- the launch cells (nvVlsLay): a shallow module at the deck (its top at the box top, the rim 4 cm over the hatch
  // plate), the plate between the cells in tones (the uptake strip down the middle darker), each cell a dark pit under its
  // hatch (nvCap<k>, 2 cm in all round), two hinges on each hatch (near)
  function nvVls(d, skin) {
    const S = skinFor(skin, d), L = nvVlsLay(d), g = SG(S), paint = SC.paint(S), w = d.w / 2, D = (d.depth || d.w) / 2, t = d.h / 2, t0 = t - 0.04, yb = t - 0.45, rim = 0.08, deck = SC.k(paint, 0.92), subs = [];
    const x0 = -w + rim, x1 = w - rim, z0 = -D + rim, z1 = D - rim, C = L.cells, hx = L.cx / 2, hz = L.cz / 2;
    g.box(-w, w, yb, t, -D, D, (x, y) => SC.foot(SC.k(paint, 0.9), y - yb), '+y');
    const rimTop = [[[-w, -D], [w, -D], [x1, z0], [x0, z0]], [[w, D], [-w, D], [x0, z1], [x1, z1]], [[-w, D], [-w, -D], [x0, z0], [x0, z1]], [[w, -D], [w, D], [x1, z1], [x1, z0]]];
    for (const q of rimTop) nvPoly(g, q.map(([x, z]) => [x, t, z]), [0, 1, 0], deck);
    nvRecess(g, [[x0, t, z0], [x1, t, z0], [x1, t, z1], [x0, t, z1]], [0, 1, 0], t - t0, SC.k(paint, 0.8), null);
    const xs = [...new Set(C.map((c) => +c.x.toFixed(6)))].sort((a, b) => a - b), zs = [...new Set(C.map((c) => +c.z.toFixed(6)))].sort((a, b) => a - b);
    const zE = [z0, ...zs.flatMap((z) => [z - hz, z + hz]), z1], xE = [x0, ...xs.flatMap((x) => [x - hx, x + hx]), x1];
    for (let j = 0; j + 1 < zE.length; j += 2) if (zE[j + 1] - zE[j] > 1e-6) nvPoly(g, [[x0, t0, zE[j]], [x1, t0, zE[j]], [x1, t0, zE[j + 1]], [x0, t0, zE[j + 1]]], [0, 1, 0], j && j + 2 < zE.length ? SC.k(paint, 0.62) : wear(deck, 0, t0, zE[j]));
    for (const z of zs) for (let i = 0; i + 1 < xE.length; i += 2) if (xE[i + 1] - xE[i] > 1e-6) nvPoly(g, [[xE[i], t0, z - hz], [xE[i + 1], t0, z - hz], [xE[i + 1], t0, z + hz], [xE[i], t0, z + hz]], [0, 1, 0], wear(deck, xE[i], t0, z, 1.5));
    for (const c of C) nvRecess(g, [[c.x - hx, t0, c.z - hz], [c.x + hx, t0, c.z - hz], [c.x + hx, t0, c.z + hz], [c.x - hx, t0, c.z + hz]], [0, 1, 0], 0.3, SC.k(SC.steelDark, 0.55), SC.k(SC.steelDark, 0.4));
    const st = g.pieces('mid');
    C.forEach((c, i) => { // the hatch, 2 cm in from its cell, its top at the plate's; two hinges on its inboard edge
      const e = 0.02, zi = c.z < 0 ? c.z + hz - e : c.z - hz + e, zo = zi - Math.sign(zi - c.z) * 0.1;
      g.box(c.x - hx + e, c.x + hx - e, t0 - 0.06, t0, c.z - hz + e, c.z + hz - e, wear(paint, c.x, t0, c.z, 1.5), '-y');
      const lid = g.pieces('mid');
      for (const f of [-0.5, 0.5]) g.box(c.x + f * hx - 0.06, c.x + f * hx + 0.06, t0, t, Math.min(zi, zo), Math.max(zi, zo), SC.k(SC.steelDark, 0.9), '-y');
      subs.push(node(lid.concat(g.pieces('near')), null, { role: 'nvCap' + i }));
    });
    return node(st, subs);
  }

  // ---- torpedo tubes (nvTorpLay's tri): three tubes in a triangle in two end frames on a cradle, its pedestal on a deck
  // plate; their doors dark (near: the breech and muzzle rings, the training ring). With stealth: a faceted housing round
  // them, a flush door panel in each long face
  function nvTorp(d, skin, ctx) {
    const S = skinFor(skin, d), L = nvTorpLay(d), T = L.tri, g = SG(S), paint = SC.paint(S), w = d.w / 2, h = d.h / 2, D = (d.depth || d.w) / 2;
    if (ctx && ctx.stealth) {
      const bot = nvOct(w - 0.02, D - 0.02, 0.12), top = nvOct(w - 0.22, D - 0.14, 0.1), mid = h - 0.25, door = SC.k(paint, 0.9), dr = [-w * 0.5, w * 0.5, -h + 0.12, mid - 0.1];
      nvFrustum(g, bot, bot, -h, mid, paint, [true, false], { 1: [...dr, door], 5: [...dr, door] });
      nvFrustum(g, bot, top, mid, h, SC.k(paint, 1.03), [false, true]);
      return node(g.pieces('mid'));
    }
    const P = L.plate, grp = SC.lin('#b9bfc2'), cap = (x, y, z, nx) => (Math.abs(nx) > 0.9 ? SC.k(SC.steelDark, 0.8) : grp);
    for (const [y, z] of T.cs) g.cyl([T.x0, y, z], [T.x1, y, z], T.r, T.r, cap, { seg: 14 });
    g.box(-P.hx, P.hx, -h, -h + 0.03, -P.hz, P.hz, SC.steelDark, '-y');
    g.cyl([0, -h + 0.03, 0], [0, T.cy0, 0], T.post, T.post, SC.steelDark, { seg: 12, caps: [false, false] });
    g.box(-w * 0.32, w * 0.32, T.cy0, T.cy1, -T.cz, T.cz, SC.k(paint, 0.85));
    for (const f of [-0.66, 0.66]) g.box(f * w - 0.08, f * w + 0.08, T.cy0, T.fy, -T.cz, T.cz, SC.k(paint, 0.8));
    const st = g.pieces('mid');
    for (const [y, z] of T.cs) for (const x of [T.x0 + 0.04, T.x1 - 0.12]) g.cyl([x, y, z], [x + 0.08, y, z], T.R, T.R, SC.k(SC.steelDark, 0.9), { seg: 12 });
    g.cyl([0, -h + 0.03, 0], [0, -h + 0.07, 0], T.post + 0.06, T.post + 0.06, SC.steelDark, { seg: 12, caps: [false, true] });
    return node(st.concat(g.pieces('near')));
  }

  // ---- a decoy launcher (nvDecoyLay): six tubes, the front row at 45°, the back row at 60°, on a base block and deck
  // plate, their mouths dark (near: a lip round each). With stealth: under a faceted box with two flush hatches in its top
  function nvDecoy(d, skin, ctx) {
    const S = skinFor(skin, d), L = nvDecoyLay(d), g = SG(S), paint = SC.paint(S), w = d.w / 2, h = d.h / 2, D = (d.depth || d.w) / 2, B = L.base, tr = L.tr;
    if (ctx && ctx.stealth) {
      const bot = nvOct(w - 0.02, D - 0.02, 0.1), top = nvOct(w - 0.16, D - 0.14, 0.08);
      nvFrustum(g, bot, top, -h, h, paint, [true, false]);
      const holes = [-0.18, 0.18].map((zc) => [[-w * 0.6, h, zc - 0.12], [w * 0.6, h, zc - 0.12], [w * 0.6, h, zc + 0.12], [-w * 0.6, h, zc + 0.12]]);
      nvFace(g, top.map(([x, z]) => [x, h, z]), holes, [0, 1, 0], paint);
      for (const hl of holes) nvPoly(g, hl, [0, 1, 0], SC.k(paint, 0.88));
      return node(g.pieces('mid'));
    }
    g.box(-B.hx, B.hx, B.y0, B.y0 + 0.04, -D + 0.08, D - 0.08, SC.steelDark, '-y');
    g.box(-B.hx + 0.04, B.hx - 0.04, B.y0 + 0.04, B.y1, -D + 0.14, D - 0.14, (x, y) => SC.foot(paint, y - B.y0), '-y');
    const dirOf = (T) => [Math.cos(T.a), Math.sin(T.a), 0];
    for (const T of L.tubes) { const dir = dirOf(T), tone = wear(paint, T.x, 0, T.z); nvAxis(g, [T.x, T.y, T.z], dir).cyl([0, 0, 0], [0, T.L, 0], tr, tr, (x, y, z, nx, ny) => (nx * dir[0] + ny * dir[1] > 0.9 ? SC.k(SC.steelDark, 0.6) : tone), { seg: 12, caps: [false, true] }).frame(); }
    const st = g.pieces('mid');
    for (const T of L.tubes) nvAxis(g, [T.x, T.y, T.z], dirOf(T)).lathe([[tr + 0.04, T.L - 0.06], [tr + 0.04, T.L], [tr, T.L]], SC.steelDark, { seg: 12, crease: 0.3, caps: [false, false] }).frame();
    return node(st.concat(g.pieces('near')));
  }
  const NVK = { nvCiws, nvAsm, nvVls, nvTorp, nvDecoy };

  // ---- far (T3): the ring's turned outline, the house's prism, the close-in gun's pedestal and dome, the canister block
  // or the stealth box, the cells' module, the tube block, a radar's board, bar, dish or egg; nothing for the guns
  {
    const base = (S) => (S ? hexLin(S.base) : SC.haze);
    const blk = (x0, x1, y0, y1, z0, z1, rgb) => { const g = SG(null); g.box(x0, x1, y0, y1, z0, z1, rgb); return g.take().vc; };
    Object.assign(FAR, {
      nRingM: (d, S) => { const g = SG(null), R = d.w / 2, h = d.h / 2; g.lathe([[R, -h], [R, h - 0.04], [R - 0.04, h]], base(S), { seg: 10, caps: [false, true] }); return g.take().vc; },
      nHouse127: (d, S) => { const g = SG(null), D = (d.depth || d.w) / 2; g.slab(nvHouseLay(d).P, -D, D, base(S)); return g.take().vc; },
      nGun57: () => null, nGun76: () => null, nGun127: () => null, nGun152: () => null,
      nvCiws: (d, S) => { const L = nvCiwsLay(d), g = SG(null); g.cyl([0, L.base.y0, 0], [0, L.dome.y0, 0], L.base.r * 0.72, L.base.r * 0.72, base(S), { seg: 8, smooth: false, caps: [false, false] }).cyl([L.dome.x, L.dome.y0, 0], [L.dome.x, L.dome.y1, 0], L.dome.r, L.dome.r * 0.6, SC.white, { seg: 8, smooth: false }); return g.take().vc; },
      nvAsm: (d, S, c) => { const L = nvAsmLay(d), B0 = L.box(0), Bt = L.box(L.rows - 1), D = (d.depth || d.w) / 2; if (c && c.stealth) return blk(B0[0][0], B0[1][0], -d.h / 2, Bt[2][1] - 0.1, -D + 0.1, D - 0.1, base(S)); const g = SG(null); g.slab([B0[0], B0[1], Bt[2], Bt[3]], -D + 0.15, D - 0.15, base(S)); return g.take().vc; },
      nvVls: (d, S) => blk(-d.w / 2, d.w / 2, d.h / 2 - 0.3, d.h / 2, -(d.depth || d.w) / 2, (d.depth || d.w) / 2, SC.k(base(S), 0.85)),
      nvTorp: (d, S, c) => { const T = nvTorpLay(d).tri; return c && c.stealth ? blk(-d.w / 2 + 0.02, d.w / 2 - 0.02, -d.h / 2, d.h / 2, -(d.depth || d.w) / 2 + 0.02, (d.depth || d.w) / 2 - 0.02, base(S)) : blk(T.x0, T.x1, T.cy0, T.yu + T.r, -T.cz, T.cz, SC.lin('#b9bfc2')); },
      nvDecoy: (d, S) => blk(-d.w * 0.4, d.w * 0.4, -d.h / 2, d.h * 0.3, -(d.depth || d.w) * 0.4, (d.depth || d.w) * 0.4, base(S)),
      nRadarAir: (d, S, c) => { const R = nvRadarLay(d, c); return R.stealth ? blk(-d.w / 2 + 0.1, d.w / 2 - 0.1, -d.h / 2, d.h / 2 - 0.1, -0.5, 0.5, base(S)) : blk(-R.ant.hw, R.ant.hw, R.ant.y - R.ant.hh, R.ant.y + R.ant.hh, -0.1, 0.1, SC.k(SC.steelDark, 0.8)); },
      nRadarSea: (d, S, c) => { const R = nvRadarLay(d, c); return R.stealth ? blk(-d.w * 0.35, d.w * 0.35, -d.h / 2, d.h / 2 - 0.05, -0.25, 0.25, base(S)) : blk(-R.ant.hw, R.ant.hw, R.ant.y - R.ant.hh, R.ant.y + R.ant.hh, -0.05, 0.1, base(S)); },
      nRadarFC: (d, S, c) => { const R = nvRadarLay(d, c), g = SG(null); if (R.egg) g.cyl([0, -d.h / 2, 0], [0, R.ty, 0], 0.2, R.eggR.r, SC.white, { seg: 8, smooth: false }).cyl([0, R.ty, 0], [0, R.ty + R.eggR.r * 0.9, 0], R.eggR.r, 0.1, SC.white, { seg: 8, smooth: false, caps: [false, true] }); else g.cyl([0, -d.h / 2, 0], [0, R.ty + 0.3, 0], 0.4, 0.3, base(S), { seg: 8, smooth: false }); return g.take().vc; },
    });
  }


  // ------------------------------------------------------------------ models by recipe
  const y0 = (h, f) => -h / 2 + h * f; // a height up a part, as a fraction
  const BUILD = {
    // a gun along the part's axis: receiver box, barrel, muzzle
    gun(d) {
      const w = d.w, h = d.h, b = -h / 2, t = h / 2, big = (d.calibre || 0) > 20, r = w * (big ? 0.17 : 0.14);
      if (d.barrels > 1) { // drum and motor, and a ring of barrels that spins (sub-node) as it fires
        const bt = b + h * 0.36, R = w * 0.18, n = d.barrels, bl = [];
        for (let i = 0; i < n; i++) { const a = (i / n) * TAU; bl.push(rod([R * Math.cos(a), bt, R * Math.sin(a)], [R * Math.cos(a), t, R * Math.sin(a)], w * 0.045, 8)); }
        for (const y of [bt + (t - bt) * 0.35, t - h * 0.04]) bl.push(new THREE.CylinderGeometry(R + w * 0.07, R + w * 0.07, h * 0.04, 20).translate(0, y, 0));
        return node([[new THREE.CylinderGeometry(w * 0.42, w * 0.42, h * 0.36, 24).translate(0, b + h * 0.18, 0), 'mil'], [box(w * 0.3, h * 0.2, w * 0.3, w * 0.4, b + h * 0.12, 0), 'gunmetal']],
          [{ role: 'spin', axis: 'y', pieces: [[merge(bl), 'gunmetal']], subs: [] }]);
      }
      return node([[box(w, h * 0.42, w * 0.9, 0, b + h * 0.21, 0), 'mil'], [rod([0, b + h * 0.42, 0], [0, t - h * 0.06, 0], r, 12), 'gunmetal'],
        [rod([0, t - h * 0.08, 0], [0, t, 0], r * 1.6, 12), 'gunmetal']]);
    },
    // a pylon and what hangs from it: a gun or rocket pod, or missiles and bombs (sub-nodes, so they can go)
    store(d) {
      const w = d.w, h = d.h, b = -h / 2, t = h / 2, sh = d.shape, cx = w * 0.12;
      const list = [[box(cx + w / 2, h * 0.36, 0.1, (cx - w / 2) / 2, 0, 0), 'steelDark']];
      const lathe = (rw, pts) => new THREE.LatheGeometry(pts.map(([r, y]) => v2(r * rw / 2, y)), 20).translate(cx, 0, 0);
      if (sh === 'gunpod' || sh === 'rocketpod') {
        const rw = w * 0.66, top = sh === 'gunpod' ? t - h * 0.12 : t;
        list.push([lathe(rw, [[0.2, b], [0.85, b + h * 0.05], [1, b + h * 0.2], [1, top - h * 0.12], [0.75, top - h * 0.02], [0, top]]), 'mil']);
        if (sh === 'gunpod') list.push([rod([cx, top - h * 0.05, 0], [cx, t, 0], rw * 0.09, 10), 'gunmetal']);
        else for (let i = 0; i < 7; i++) { const a = (i / 6) * TAU, rr = i === 6 ? 0 : rw * 0.28; list.push([new THREE.CylinderGeometry(rw * 0.09, rw * 0.09, 0.02, 10).translate(cx + rr * Math.cos(a), top + 0.005, rr * Math.sin(a)), 'gunmetal']); }
        return node(list);
      }
      const subs = [], n = d.twinZ ? Math.max(1, Math.round(d.weapon.ammo / 2)) : d.weapon.ammo;
      for (let k = 0; k < n; k++) { // several per pylon sit side by side
        const z = (k - (n - 1) / 2) * w * 0.9, s = [];
        if (sh === 'missile') {
          const rw = w * 0.42, body = d.agm ? 'sand' : 'missile';
          if (d.style === 'cruise') { // a fat missile with folding wings and a little jet intake underneath
            s.push([lathe(rw, [[0.6, b + h * 0.02], [1, b + h * 0.1], [1, t - h * 0.18], [0.65, t - h * 0.06], [0, t]]), 'sand'],
              [box(0.04, h * 0.1, w * 2.4, cx, b + h * 0.48, 0), 'sand'], [box(rw * 0.5, h * 0.1, rw * 0.5, cx + rw * 0.5, b + h * 0.12, 0), 'gunmetal']);
            for (let f = 0; f < 4; f++) s.push([box(rw * 1.3, h * 0.1, 0.02, cx, b + h * 0.08, 0).translate(-cx, 0, 0).rotateY((f * Math.PI) / 2 + Math.PI / 4).translate(cx, 0, 0), 'steelDark']);
            subs.push(node(s, null, { role: 'store', pos: [0, 0, z] }));
            continue;
          }
          s.push([lathe(rw, [[0, b + h * 0.02], [1, b + h * 0.04], [1, t - h * 0.18], [0.7, t - h * 0.07], [0, t]]), body]);
          for (let f = 0; f < 4; f++) s.push([box(rw * 1.5, h * 0.16, 0.02, cx, b + h * 0.12, 0).translate(-cx, 0, 0).rotateY((f * Math.PI) / 2 + Math.PI / 4).translate(cx, 0, 0), 'steelDark']);
          for (let f = 0; f < 4; f++) s.push([box(rw * 0.9, h * 0.07, 0.015, cx, t - h * 0.28, 0).translate(-cx, 0, 0).rotateY((f * Math.PI) / 2 + Math.PI / 4).translate(cx, 0, 0), 'steelDark']);
          s.push([new THREE.CylinderGeometry(rw * 0.5, rw * 0.5, h * 0.04, 16).translate(cx, 0, 0), d.agm ? 'band' : d.style === 'harm' ? 'tail' : 'hazard']);
        } else if (d.style === 'torpedo') { // long and slim, with a ring of fins and a propeller at the tail
          const rw = w * 0.5;
          s.push([lathe(rw, [[0.2, b + h * 0.04], [0.8, b + h * 0.12], [1, b + h * 0.25], [1, t - h * 0.1], [0.6, t - h * 0.02], [0, t]]), 'darkgrey']);
          for (let f = 0; f < 4; f++) s.push([box(rw * 1.1, h * 0.06, 0.02, cx, b + h * 0.08, 0).translate(-cx, 0, 0).rotateY((f * Math.PI) / 2).translate(cx, 0, 0), 'steel']);
          s.push([new THREE.CylinderGeometry(rw * 0.5, rw * 0.5, h * 0.025, 16).translate(cx, t - h * 0.2, 0), 'orange']);
        } else { // bomb
          const rw = w * 0.62, kind = { cluster: 'cluster', guided: 'guided' }[d.style] || 'olive';
          s.push([lathe(rw, [[0.3, b + h * 0.12], [0.8, b + h * 0.3], [1, y0(h, 0.55)], [0.85, t - h * 0.12], [0, t]]), kind]);
          const fin = d.style === 'guided' ? 1.7 : 1.2;
          for (let f = 0; f < 4; f++) s.push([box(rw * fin, h * 0.14, 0.02, cx, b + h * 0.07, 0).translate(-cx, 0, 0).rotateY((f * Math.PI) / 2).translate(cx, 0, 0), kind]);
          if (d.style === 'guided') for (let f = 0; f < 4; f++) s.push([box(rw * 1.1, h * 0.05, 0.02, cx, t - h * 0.3, 0).translate(-cx, 0, 0).rotateY((f * Math.PI) / 2 + Math.PI / 4).translate(cx, 0, 0), 'steelDark']);
          for (const f of d.style === 'cluster' ? [0.35, 0.55, 0.75] : [0.8]) s.push([new THREE.CylinderGeometry(rw * 0.43, rw * 0.43, h * 0.04, 16).translate(cx, b + h * f, 0), 'hazard']);
        }
        subs.push(node(s, null, { role: 'store', pos: [0, 0, z] }));
      }
      return node(list, subs);
    },
    lathe(d, flip, skin) {
      if (d.ship && d.shape === 'tring') return nvRing(d, skin); // [WP16d]
      const sh = d.shape, w = d.w, h = d.h, b = -h / 2, t = h / 2, nz = sh === 'engine' || sh === 'srb' || sh === 'jet';
      // glazed parts: the hull below the cut, glass above it
      const glassCut = sh === 'glassnose' ? b + h * 0.6 : sh === 'bubble' ? b + h * 0.26 : null;
      let hull = latheGeo(outline(d, flip), d, { holeBot: nz ? 0.9 : 0, holeTop: sh === 'jet' ? 0.84 : 0, seg: d.facets, y1: glassCut != null ? glassCut : undefined });
      if (d.facets) { hull = hull.toNonIndexed().rotateY(Math.PI / d.facets); hull.computeVertexNormals(); } // flat faces, a chine down each side
      const list = [[hull, LATHE_KIND[sh] || 'hull']];
      if (glassCut != null) list.push([latheGeo(outline(d, flip), d, { y0: glassCut }), 'glass']);
      if (sh === 'engine' || sh === 'srb') {
        const depth = sh === 'srb' ? Math.min(0.7, h * 0.12) * 1.6 : h * (1 - d.mount) * 0.7;
        list.push([nozzleGeo(nozzleOf(d).half * 0.9, b, depth), 'nozzle']);
        if (d.style === 'nuclear') { // radiator fins around the reactor
          const mh = h * d.mount;
          for (let i = 0; i < 4; i++) list.push([box(0.12 * w, 0.6 * mh, 0.04, 0.44 * w, t - 0.55 * mh, 0).rotateY((i * Math.PI) / 2), 'steelDark']);
        }
      } else if (sh === 'probe') {
        const ax = w * 0.2;
        list.push([rod([ax, b + h * 0.7, 0], [ax, t - 0.06, 0], 0.018, 8), 'steelDark'], [new THREE.SphereGeometry(0.06, 12, 8).translate(ax, t - 0.06, 0), 'orange']);
      } else if (sh === 'probeL') { // the dish from the 2D drawing
        const R = w * 0.14, y0 = b + h * 0.75, x0 = w / 2 - w * 0.2, pts = [];
        for (let i = 0; i <= 8; i++) { const k = i / 8; pts.push(v2(R * k, y0 + 0.03 + h * 0.11 * k * k)); }
        list.push([new THREE.LatheGeometry(pts, 24).translate(x0, 0, 0), 'dish'], [rod([x0, y0, 0], [x0, y0 + h * 0.22, 0], 0.014, 6), 'steelDark']);
      } else if (sh === 'jetnose') { // long bubble canopy and the pilot (or two, one behind the other)
        const cp = d.canopy || {}, at = cp.at || 0.3, cl = cp.len || 0.2, n = cp.seats || 1;
        list.push([new THREE.SphereGeometry(1, 32, 16).scale(0.21 * w, (0.24 / 0.2) * cl * h, 0.24 * w).translate(-0.4 * w, b + at * h, 0), cp.gold ? 'goldglass' : 'glass']);
        for (let i = 0; i < n; i++) list.push([new THREE.SphereGeometry(0.08 * w, 16, 12).translate(-0.46 * w, b + (at - 0.02 + (n > 1 ? (i - 0.5) * cl : 0)) * h, 0), 'helmet']);
      } else if (sh === 'cabin') { // a bubble canopy over the cylinder, and the pilot
        list.push([new THREE.SphereGeometry(1, 32, 16).scale(0.22 * w, 0.34 * h, 0.27 * w).translate(-0.42 * w, 0.05 * h, 0), 'glass'],
          [new THREE.SphereGeometry(0.075 * w, 16, 12).translate(-0.48 * w, 0.02 * h, 0), 'helmet']);
      } else if (sh === 'bubble') { // seats and the pilot inside the glass
        list.push([box(w * 0.3, h * 0.22, w * 0.6, w * 0.05, b + h * 0.36, 0), 'ink'], [new THREE.SphereGeometry(0.11 * w, 16, 12).translate(-0.08 * w, b + h * 0.52, 0.18 * w), 'helmet']);
      } else if (sh === 'fuselage' && d.style === 'intake') { // an intake on each cheek, open at the front
        for (const z of [-1, 1]) {
          list.push([box(w * 0.5, h * 0.72, w * 0.26, -w * 0.02, b + h * 0.36, z * w * 0.5), 'steelDark'],
            [box(w * 0.44, 0.03, w * 0.2, -w * 0.02, b + h * 0.72 + 0.005, z * w * 0.52), 'intake']);
        }
      } else if (sh === 'airnose') { // flight-deck windows wrapping round the top of the nose
        for (const z of [-1, 1]) list.push([box(0.04, h * 0.12, w * 0.3, -0.32 * w, b + h * 0.66, z * w * 0.17).rotateY(z * 0.5), 'glass']);
        list.push([box(0.04, h * 0.12, w * 0.22, -0.4 * w, b + h * 0.64, 0), 'glass']);
      } else if (sh === 'float') { // struts up to the hull
        for (const yy of [0.18 * h, -0.22 * h]) list.push([rod([-w / 2, yy, 0], [-w * 0.05, yy, 0], 0.05, 8), 'steelDark']);
      } else if (sh === 'droptank') {
        list.push([box(w * 0.5, h * 0.3, 0.08, -w * 0.25, 0, 0), 'steelDark']);
      } else if (sh === 'cockpit') {
        list.push([new THREE.SphereGeometry(1, 32, 16).scale(0.22 * w, 0.3 * h, 0.27 * w).translate(-0.42 * w, b + 0.42 * h, 0), 'glass'],
          [new THREE.SphereGeometry(0.075 * w, 16, 12).translate(-0.47 * w, b + 0.4 * h, 0), 'helmet']); // the pilot's helmet
      } else if (sh === 'tcast') roofFit(d, list); // (a cast turret's cupola, hatches and periscopes)
      else if (sh === 'jet') {
        const ri = w * 0.36, y = t - 0.42;
        list.push([new THREE.CylinderGeometry(ri, ri, t - y, 32, 1, true).translate(0, (t + y) / 2, 0), 'intake'],
          [new THREE.CylinderGeometry(ri, ri, 0.03, 32).translate(0, y, 0), 'steelDark'],
          [new THREE.LatheGeometry([v2(w * 0.13, y), v2(w * 0.11, y + 0.14), v2(w * 0.06, y + 0.27), v2(0, y + 0.33)], 20), 'steelLight'],
          [nozzleGeo(w * 0.3 * 0.9, b, h * 0.25), 'nozzle']);
        for (let i = 0; i < 16; i++) list.push([box(ri - w * 0.12, 0.02, 0.08, (ri + w * 0.12) / 2, 0, 0).rotateX(0.55).translate(0, y + 0.04, 0).rotateY((i / 16) * TAU), 'steel']);
      }
      return node(list);
    },

    chute(d, flip) { // canister, plus a lid that pops off when the canopy opens
      const polys = outline(d, flip), y = -d.h / 2 + d.h * 0.4;
      return node([[latheGeo(polys, d, { y1: y }), 'hull']], [node([[latheGeo(polys, d, { y0: y }), 'hull']], null, { role: 'lid' })]);
    },

    extrude(d, flip, skin) {
      if (d.ship && d.shape === 'tturret') return nvHouse(d, skin); // [WP16d]
      if (d.outline) { // a hull or plate turret (the ground update's): its outline's prism, its roof's fittings, a hull's exhausts
        const list = [[plated(d), d.armour && d.armour.open ? 'plate2' : 'plate']];
        roofFit(d, list);
        if (d.shape === 'thull' && d.style !== 'composite') exhaust(d, list);
        return node(list);
      }
      const depth = d.depth || FLAT_DEPTH[d.shape] || Math.min(d.w, 1);
      return node([[projUV(extrudeGeo(outline(d, flip), depth, Math.min(0.03, depth * 0.2)), d, true), 'hull']]);
    },

    box(d) { // side separator
      return node([[projUV(extrudeGeo([rectPoly(d.w, d.h)], d.depth || 0.6, 0.03), d, true), d.shape === 'sep' ? 'sep' : 'hull']]);
    },

    leg(d, flip) {
      const w = d.w, h = d.h, s = flip ? -1 : 1, i = -s * w / 2, o = s * w / 2, t = h / 2, b = -h / 2;
      const top = [i + s * 0.09, t - 0.15, 0], foot = [o - s * 0.2, b + 0.13, 0], knee = [lerp(top[0], foot[0], 0.55), lerp(top[1], foot[1], 0.55), 0];
      const brace = [o - s * 0.16, b + 0.5, 0];
      return node([[box(0.18, 0.9, 0.3, i + s * 0.09, t - 0.45, 0), 'steelDark'], [rod(top, knee, 0.085, 12), 'steel'], [rod(knee, foot, 0.055, 12), 'steelLight'],
        [rod([i + s * 0.09, t - 0.85, 0.11], brace, 0.035, 8), 'steel'], [rod([i + s * 0.09, t - 0.85, -0.11], brace, 0.035, 8), 'steel'],
        [new THREE.SphereGeometry(0.07, 10, 8).translate(foot[0], foot[1], 0), 'steelDark'],
        [new THREE.CylinderGeometry(0.2, 0.22, 0.1, 20).translate(o - s * 0.22, b + 0.05, 0), 'ink']]);
    },

    rcs(d, flip) {
      const w = d.w, h = d.h, s = flip ? -1 : 1, list = [[projUV(extrudeGeo([rectPoly(w, h * 0.6)], 0.5, 0.04), d, true), 'hull']];
      for (const [p, n] of [[[0, h * 0.3, 0], [0, 1, 0]], [[0, -h * 0.3, 0], [0, -1, 0]], [[s * w / 2, 0, 0], [s, 0, 0]], [[0, 0, 0.25], [0, 0, 1]], [[0, 0, -0.25], [0, 0, -1]]])
        list.push([cone(p, n, 0.05, 0.075, 0.12), 'steelDark']);
      return node(list);
    },

    girder(d) { // a real lattice: four longerons, ties and diagonals every half metre, end plates
      const w = d.w, h = d.h, b = -h / 2 + 0.1, t = h / 2 - 0.1, x = w * 0.35, z = 0.175, list = [];
      const bar = (a, c) => list.push([beam(a, c, 0.04), 'steel']);
      for (const sx of [-x, x]) for (const sz of [-z, z]) bar([sx, b, sz], [sx, t, sz]);
      const n = Math.max(1, Math.round((t - b) / 0.5));
      for (let k = 0; k <= n; k++) {
        const y = b + ((t - b) * k) / n, y2 = b + ((t - b) * (k + 1)) / n;
        for (const sz of [-z, z]) bar([-x, y, sz], [x, y, sz]);
        for (const sx of [-x, x]) bar([sx, y, -z], [sx, y, z]);
        if (k === n) continue;
        for (const sz of [-z, z]) bar([-x, y, sz], [x, y2, sz]);
        for (const sx of [-x, x]) bar([sx, y, k % 2 ? -z : z], [sx, y2, k % 2 ? z : -z]);
      }
      list.push([box(w, 0.1, 0.5, 0, -h / 2 + 0.05, 0), 'steelDark'], [box(w, 0.1, 0.5, 0, h / 2 - 0.05, 0), 'steelDark']);
      return node(list);
    },

    airbrake(d) { // a panel hinged at its back edge; the pivot lifts its front edge into the wind
      const w = d.w, h = d.h, g = projUV(extrudeGeo([rectPoly(w, h)], 1.1, 0.02), d, true).translate(0, h / 2, 0);
      return node([[box(w * 0.6, 0.1, 0.9, 0, -h / 2, 0), 'steelDark']], [{ role: 'pivot', pos: [0, -h / 2, 0], pieces: [[g, 'hull']], subs: [] }]);
    },

    chassis(d) {
      return node([[projUV(extrudeGeo([rectPoly(d.w, d.h)], d.depth || 2.2, 0.05), d, true), 'hull']]);
    },

    cab(d) { // windows on the sides come from the 2D artwork; glass windshield and rear window, lamps
      const w = d.w, h = d.h, depth = d.depth || 2, l = -w / 2, r = w / 2, b = -h / 2, t = h / 2, zh = depth / 2 - 0.12, list = [];
      list.push([projUV(extrudeGeo(outline(d), depth, 0.06), d, true), 'hull'],
        [quad(r - w * 0.3, b + h * 0.56, r - w * 0.46, t, zh, 0.012, 0.06), 'glass'], [quad(l, t - h * 0.12, l, b + h * 0.6, zh, 0.012, 0.04), 'glass']);
      for (const z of [depth / 2 - 0.32, -depth / 2 + 0.32]) {
        list.push([box(0.04, 0.12, 0.24, r + 0.012, b + h * 0.34, z), 'lamp'], [box(0.04, 0.1, 0.18, l - 0.012, b + h * 0.34, z), 'tail']);
      }
      return node(list);
    },

    wing(d, flip, skin) { // elevators turn about their quarter chord
      const sk = skinFor(skin, d), vc = sk && sk.camo ? 'vcCamo' : 'vc'; // (look: a part that comes in a camouflage of its own)
      if (d.wing && d.wing.swing) { // a swing wing: each half pivots at its root (built spread, turned back as it sweeps)
        const s0 = d.wing.swing[0], half = (sg) => ({ role: sg > 0 ? 'swingP' : 'swingN', pos: [0, d.h / 4, 0], pieces: [[wingGeo(d, { sweep: s0, half: sg, skin }).translate(0, -d.h / 4, 0), vc]], subs: [] });
        return node([[box(d.w * 1.6, d.h * 0.5, 0.9, 0, d.h * 0.2, 0), 'steelDark']], [half(1), half(-1)]);
      }
      const g = wingGeo(d, { skin });
      if (!(d.wing && d.wing.control)) return node([[g, vc]]);
      return node([], [{ role: 'pivot', pos: [0, d.h / 4, 0], pieces: [[g.translate(0, -d.h / 4, 0), vc]], subs: [] }]);
    },

    biplane(d, flip, skin) { // two wings, interplane struts out on the span, cabane struts by the fuselage and bracing wires
      const wd = d.wing, g = wd.gap / 2, half = wd.span / 2, sd = Math.sin(wd.dihedral || 0), list = [], sg = (wd.stagger || 0) / 2; // (stagger: the top wing ahead, the Camel's)
      list.push([merge([wingGeo(d, { thick: wd.thick, skin }).translate(-g, sg, 0), wingGeo(d, { thick: wd.thick, skin }).translate(g, -sg, 0)]), skin && SKINS[skin] && SKINS[skin].camo ? 'vcCamo' : 'vc']);
      const st = [];
      for (const z of [-0.62 * half, 0.62 * half, -0.5, 0.5]) {
        const lift = -Math.abs(z) * sd;
        for (const yy of [d.h * 0.12, -d.h * 0.22]) st.push(beam([-g + lift, yy + sg, z], [g + lift, yy - sg, z], 0.06));
      }
      const wires = [];
      for (const z of [-0.62 * half, 0.62 * half]) {
        const lift = -Math.abs(z) * sd;
        wires.push(rod([-g + lift, d.h * 0.12 + sg, z], [g, d.h * 0.12 - sg, Math.sign(z) * 0.6], 0.012, 4), rod([g + lift, d.h * 0.12 - sg, z], [-g, d.h * 0.12 + sg, Math.sign(z) * 0.6], 0.012, 4));
      }
      list.push([merge(st), 'steelDark'], [merge(wires), 'steel']);
      return node(list);
    },

    plBrace(d) { // (the real planes) a strut each side from the wing above (-x, out at brace[0]) to the body below (+x, at brace[1])
      const w = d.w, [zo, zi] = d.brace, l = [];
      for (const s of [-1, 1]) l.push(beam([-w / 2, 0, s * zo], [w / 2, 0, s * zi], 0.06));
      return node([[merge(l), 'steelLight']]);
    },
    plStrut(d) { // (the real planes) a frame of two streamlined struts and a brace, from the wing above (-x) to a float below (+x)
      const w = d.w, h = d.h, t = -w / 2, b = w / 2, ys = [h * 0.38, -h * 0.38];
      return node([[merge([beam([t, ys[0], 0], [b, ys[0] * 0.6, 0], 0.07), beam([t, ys[1], 0], [b, ys[1] * 0.6, 0], 0.07), beam([t + w * 0.15, ys[1], 0], [b - w * 0.2, ys[0] * 0.6, 0], 0.045)]), 'hull']]);
    },

    rotodome(d) { // pylon from the mounting (+x) edge, and the disc spinning about the plane's vertical
      const w = d.w, h = d.h, dw = w * 0.32, xd = -w / 2 + dw / 2, R = h / 2;
      const disc = [[new THREE.CylinderGeometry(R, R, dw, 48).rotateZ(Math.PI / 2), 'white'], [new THREE.CylinderGeometry(R * 0.2, R * 0.2, dw * 1.04, 20).rotateZ(Math.PI / 2), 'orange']];
      for (const y of [-R * 0.55, R * 0.55]) disc.push([box(dw * 1.02, R * 0.55, R * 1.2, 0, y, 0), 'ink']);
      return node([[box(w * 0.7, 1.2, 0.35, -w / 2 + w * 0.3 + w * 0.35, 0, 0), 'steelDark']],
        [node(disc, null, { role: 'spin', axis: 'x', pos: [xd, 0, 0] })], { anim: { rate: 1.3, always: true } });
    },

    skid(d) { // one skid (the twin holder makes the pair): a tube with an upturned toe, and two struts
      const w = d.w, h = d.h, b = -h / 2, t = h / 2, x = w / 2 - 0.12, list = [];
      list.push([rod([x, b + 0.1, 0], [x, t - 0.4, 0], 0.08, 12), 'skidTube'], [rod([x, t - 0.4, 0], [x - 0.3, t - 0.12, 0], 0.08, 12), 'skidTube']);
      for (const y of [h * 0.25, -h * 0.25]) list.push([rod([x, y, 0], [-w / 2, y, 0], 0.06, 10), 'steelDark']);
      return node(list);
    },

    ecm(d) { // a capsule on a pylon with antenna blades and emitter windows
      const w = d.w, h = d.h, b = -h / 2, t = h / 2, cx = w * 0.12, rw = w * 0.66;
      const prof = [[0, b + h * 0.04], [0.7, b + h * 0.1], [1, b + h * 0.2], [1, t - h * 0.2], [0.7, t - h * 0.1], [0, t - h * 0.04]].map(([r, y]) => v2((r * rw) / 2, y));
      if (d.style === 'radar') { // a radar pod: the same capsule, its front fifth a white radome, no emitters or blades
        const lathe = (pts) => new THREE.LatheGeometry(pts, 20).translate(cx, 0, 0);
        return node([[box(cx + w / 2, h * 0.36, 0.1, (cx - w / 2) / 2, 0, 0), 'steelDark'], [lathe(prof.slice(0, 4)), 'mil'], [lathe(prof.slice(3)), 'white']]);
      }
      const pod = new THREE.LatheGeometry(prof, 20).translate(cx, 0, 0);
      const list = [[box(cx + w / 2, h * 0.36, 0.1, (cx - w / 2) / 2, 0, 0), 'steelDark'], [pod, 'mil'],
        [new THREE.CylinderGeometry(rw * 0.505, rw * 0.505, h * 0.08, 20).translate(cx, t - h * 0.24, 0), 'ink'], [new THREE.CylinderGeometry(rw * 0.505, rw * 0.505, h * 0.08, 20).translate(cx, b + h * 0.24, 0), 'ink']];
      for (const y of [-h * 0.15, h * 0.1]) list.push([box(0.2, 0.16, 0.03, cx + rw / 2 + 0.09, y, 0), 'steelDark']);
      return node(list);
    },

    turret(d) { // base on the mounting (+x) side; the dome turns (yaw, about x) and the guns elevate (pitch)
      if (d.style === 'manned') return mannedTurret(d);
      const w = d.w, h = d.h, b = -h / 2, xc = -w * 0.04, R = Math.min(w * 0.36, h * 0.34);
      const guns = [];
      for (const z of [-0.06, 0.06]) guns.push(rod([0, 0, z], [0, h / 2 + 0.1, z], 0.035, 8));
      const pitch = { role: 'pitch', pieces: [[merge(guns), 'gunmetal']], subs: [] };
      const yaw = node([[new THREE.SphereGeometry(R, 24, 14, 0, TAU, 0, Math.PI / 2).rotateZ(Math.PI / 2), 'mil'],
        [new THREE.SphereGeometry(R * 0.45, 16, 10).translate(-R * 0.55, R * 0.35, 0), 'glass']], [pitch], { role: 'yaw', pos: [xc, 0, 0] });
      return node([[new THREE.CylinderGeometry(R * 1.05, R * 1.15, w * 0.4, 24).rotateZ(Math.PI / 2).translate(w * 0.3, 0, 0), 'steelDark'],
        [box(w * 0.4, h * 0.7, R * 1.6, w * 0.3, b + h * 0.5, 0), 'steelDark']], [yaw]);
    },

    // the US look-alikes' bodies, lofted through their stations (parts.js), with nozzles, plates, canopy bows and pilots
    us4body(d) {
      const B = d.body, list = [], H = mesh0(), I = mesh0(), G = mesh0();
      for (const T of B.tubes) for (const z of T.z || [0]) loftTube(T, d, z, T.kind === 'glass' ? G : H, I);
      for (const [M, kind] of [[H, 'hull'], [G, 'glass'], [I, 'intake']]) { const g = M.geo(); if (g) list.push([g, kind]); }
      for (const N of B.noz || []) for (const z of N.z || [0]) { // petals round the outside, a dark throat inside (it glows when lit)
        const x = N.x || 0, L = N.y0 - N.y1;
        list.push([new THREE.LatheGeometry([v2(N.r1, N.y1), v2(N.r0, N.y0)], 32).translate(x, 0, z), 'steel'],
          [new THREE.LatheGeometry([v2(N.r0 * 0.96, N.y0), v2(N.r1 * 0.96, N.y1)], 32).translate(x, 0, z), 'nozzle'],
          [nozzleGeo(N.r1 * 0.95, N.y1 + L * 0.6, Math.min(1, L)).translate(x, 0, z), 'nozzle']);
        for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU, c = Math.cos(a), s = Math.sin(a); list.push([rod([x + c * N.r1 * 1.01, N.y1 + 0.01, z + s * N.r1 * 1.01], [x + c * N.r0 * 1.01, N.y0, z + s * N.r0 * 1.01], 0.018, 4), 'steelDark']); }
      }
      for (const [x0, x1, y0, y1, z, t] of B.plates || []) list.push([box(x1 - x0, y1 - y0, t, (x0 + x1) / 2, (y0 + y1) / 2, z), 'us4frame']);
      const glass = B.tubes.find((T) => T.kind === 'glass');
      if (glass) for (const y of B.frames || []) { // a bow over the canopy: its section a little proud of the glass
        const r = tubeRowAt(glass, y), F = mesh0(), rows = [];
        for (const dy of [-0.035, 0.035]) {
          const row = [];
          for (let k = 0; k <= 16; k++) { const a = (k / 16) * Math.PI, q = us4Pt(r, a), P = [r.xw + (q.x - r.xw) * 1.03, y + dy, q.z * 1.04]; row.push(F.add(P, [P[0] - r.xw, 0, P[2]])); }
          rows.push(row);
        }
        for (let k = 0; k < 16; k++) { const m = [-Math.sin(((k + 0.5) / 16) * Math.PI), 0, Math.cos(((k + 0.5) / 16) * Math.PI)]; F.tri(rows[0][k], rows[0][k + 1], rows[1][k + 1], m); F.tri(rows[0][k], rows[1][k + 1], rows[1][k], m); }
        const g = F.geo(); if (g) list.push([g, 'us4frame']);
      }
      for (const [x, y] of B.seats || []) list.push([new THREE.SphereGeometry(0.13, 16, 12).translate(x, y, 0), 'helmet'], [box(0.5, 0.12, 0.42, x + 0.12, y - 0.24, 0), 'ink']);
      if (B.probe) { const [x, y0, y1, r] = B.probe; list.push([rod([x, y0 - 0.05, 0], [x, y1, 0], r, 8), 'steel']); }
      return node(list);
    },

    drone(d) { // a box with the 2D artwork on its sides, the satellite dome and a whip aerial
      const w = d.w, h = d.h, bh = h * 0.78, b = -h / 2, depth = d.depth || 1.2;
      return node([[projUV(extrudeGeo([rectPoly(w, bh)], depth, 0.04), d, true).translate(0, -(h - bh) / 2, 0), 'hull'],
        [new THREE.SphereGeometry(w * 0.34, 24, 12, 0, TAU, 0, Math.PI / 2).scale(1, (h - bh) / (w * 0.34), 1).translate(0, b + bh, 0), 'white'],
        [rod([-w * 0.3, b + bh, depth * 0.3], [-w * 0.3, b + h + 0.5, depth * 0.3], 0.015, 6), 'ink']]);
    },

    vtail(d, flip) { // swept fin with an airfoil section: root chord on the inner edge, short tip chord at the rear
      const w = d.w, h = d.h, s = flip ? -1 : 1, th = (d.depth || 0.15) / 2, white = lin('#eef1f4'), st = [], v = d.vtail;
      if (!v) for (const k of [0, 1]) st.push({ o: [-s * w / 2 + s * w * k, h / 2 - 0.6 * h * k, 0], A: [0, -1, 0], B: [0, 0, 1], c: h * (1 - 0.6 * k), t: th * (1 - 0.4 * k), col: white });
      else for (const k of [0, 1]) { // def.vtail: the root's trailing edge and the tip's edges as fractions up the chord (as partPath0 draws it)
        const le = k ? -h / 2 + h * (v.tle != null ? v.tle : 0.4) : h / 2, te = -h / 2 + h * (k ? v.tte || 0 : v.rte || 0);
        st.push({ o: [-s * w / 2 + s * w * k, le, 0], A: [0, -1, 0], B: [0, 0, 1], c: le - te, t: th * (1 - 0.4 * k), col: white });
      }
      const g = projUV(sweep(st, 'foil'), d, true);
      if (v && v.cant) g.translate(s * w / 2, 0, 0).rotateY(-s * v.cant).translate(-s * w / 2, 0, 0); // leaning out from its root (a pair's left one is the mirror image)
      return node([[g, 'hull']]);
    },

    prop(d) { // contra: a second row of blades ahead, turning the other way; duct: a ring round the fan
      const w = d.w, h = d.h, b = -h / 2, t = h / 2, R = propRadius(d), y = b + h * (d.contra ? 0.38 : 0.42), y2 = b + h * 0.56, nose = [], nb = d.blades || 3, ch = R > 1.5 ? 0.34 : 0.26;
      const sk = d.spinR ? d.spinR / 0.36 : 1; // (spinR: a real plane's spinner, as wide as its cowling's front)
      for (let i = 0; i <= 10; i++) { const k = i / 10; nose.push(v2(0.3 * sk * Math.pow(1 - k ** 1.7, 0.6), lerp(b + h * 0.3, t, k))); }
      const row = (mirror) => {
        const bl = [];
        for (let i = 0; i < nb; i++) bl.push(bladeGeo(0.22, R, ch, ch * 0.5, 0.03, mirror ? -0.8 : 0.8, mirror ? -0.22 : 0.22, 'xz', lin('#2b3036'), lin(PAL.hazard), 0.14).rotateY((i * TAU) / nb));
        return merge(bl);
      };
      const extra = [], subs = [{ role: 'spin', axis: 'y', pos: [0, y, 0], pieces: [[row(false), 'vc']], subs: [] }];
      if (d.twinZ) extra.push([new THREE.LatheGeometry([v2(0.12, b - 2.4), v2(0.38, b - 1.6), v2(0.46, b - 0.6), v2(0.4, b)], 24), 'white']); // nacelle back over the wing
      if (d.nacelle) { // (the real planes: a radial's round cowling, its dark face round the hub, and the nacelle back over the wing)
        const [L, Rc] = d.nacelle;
        extra.push([projUV(new THREE.LatheGeometry([v2(0.05, b - L), v2(Rc * 0.45, b - L * 0.82), v2(Rc * 0.82, b - L * 0.5), v2(Rc * 0.98, b - 0.9), v2(Rc, b - 0.3), v2(Rc * 0.93, b + 0.02), v2(Rc * 0.86, b - 0.02)], 28), d), 'hull'],
          [new THREE.CircleGeometry(Rc * 0.87, 28).rotateX(-Math.PI / 2).translate(0, b - 0.1, 0), 'intake']);
      }
      if (d.contra) { subs.push({ role: 'spinRev', pos: [0, y2, 0], pieces: [[row(true), 'vc']], subs: [] }); extra.push([new THREE.CircleGeometry(R, 48).rotateX(-Math.PI / 2).translate(0, y2, 0), 'disc']); }
      if (d.duct) {
        const ring = [[R + 0.04, y - 0.4], [R + 0.16, y - 0.3], [R + 0.2, y + 0.05], [R + 0.13, y + 0.38], [R + 0.03, y + 0.42], [R + 0.02, y]];
        extra.push([new THREE.LatheGeometry([...ring, ring[0]].map(([r, yy]) => v2(r, yy)), 48), 'white']);
        for (let i = 0; i < 4; i++) extra.push([box(R + 0.05, 0.06, 0.05, (R + 0.05) / 2, y - 0.3, 0).rotateY((i * Math.PI) / 2 + Math.PI / 4), 'steelDark']);
      }
      return node([[projUV(new THREE.LatheGeometry([v2(0, b), v2(0.33 * sk, b), v2(0.36 * sk, b + 0.04), v2(0.36 * sk, b + h * 0.26), v2(0.3 * sk, b + h * 0.3)], 28), d), 'hull'],
        [projUV(new THREE.LatheGeometry(nose, 28), d), d.style === 'electric' ? 'electric' : 'hull'], [new THREE.CircleGeometry(R, 48).rotateX(-Math.PI / 2).translate(0, y, 0), 'disc'], ...extra],
      subs, { anim: { rate: 45, disc: [12, 35, 0.22] } });
    },

    rotor(d) { // mast from the bottom of the part, hub near the top, four drooping blades
      const w = d.w, h = d.h, b = -h / 2, t = h / 2, R = w / 2, y = t - 0.28;
      const blade = bladeGeo(0.24, R, 0.36, 0.3, 0.035, 0.12, 0.03, 'xz', lin('#30353c'), lin(PAL.hazard), 0.3), subs = [], hub = [];
      for (let i = 0; i < 4; i++) {
        subs.push({ rot: [0, (i * TAU) / 4, 0], pieces: [], subs: [{ role: 'droop', pieces: [[blade, 'vc']], subs: [] }] });
        hub.push(box(0.3, 0.08, 0.12, 0.32, 0, 0).rotateY((i * TAU) / 4));
      }
      hub.push(new THREE.CylinderGeometry(0.26, 0.26, 0.16, 24));
      return node([[rod([0, b, 0], [0, y, 0], 0.09, 12), 'steel'],
        [new THREE.LatheGeometry([v2(0.42, b), v2(0.38, b + 0.1), v2(0.18, b + 0.3), v2(0.11, b + 0.36)], 24), 'steelDark'],
        [new THREE.CylinderGeometry(0.28, 0.28, 0.05, 24).translate(0, b + h * 0.48, 0), 'steelDark'],
        [new THREE.RingGeometry(0.34, R, 64, 1).rotateX(-Math.PI / 2).translate(0, y, 0), 'disc']],
      [node([[merge(hub), 'steelDark'], [new THREE.SphereGeometry(0.13, 16, 8, 0, TAU, 0, Math.PI / 2).translate(0, 0.08, 0), 'orange']], subs, { role: 'spin', axis: 'y', pos: [0, y, 0] })],
      { anim: { rate: 28, disc: [6, 22, 0.16] } });
    },

    tailRotor(d) { // two blades in the x-y plane on a stub shaft towards +z
      const R = Math.min(d.w, d.h) * 0.47, zo = 0.3, blade = bladeGeo(0.08, R, 0.16, 0.12, 0.022, 0.18, 0.08, 'xy', lin('#30353c'), lin(PAL.orange), 0.1);
      return node([[box(0.24, 0.24, 0.16, 0, 0, 0.06), 'steelDark'], [rod([0, 0, 0], [0, 0, zo], 0.04, 10), 'steel'],
        [new THREE.CircleGeometry(R, 40).translate(0, 0, zo), 'disc']],
      [node([[merge([blade, blade.clone().rotateZ(Math.PI)]), 'vc'], [new THREE.CylinderGeometry(0.07, 0.07, 0.1, 14).rotateX(Math.PI / 2), 'steelDark']], null,
        { role: 'spin', axis: 'z', pos: [0, 0, zo] })], { anim: { rate: 120, disc: [15, 60, 0.18], tail: true } });
    },

    wheel(d) { // strut from the axle up to the top of the part, as in 2D
      const g = wheelGeom(dummy(d)), r = g.r, W = clamp(r * 0.62, 0.2, 0.4), tr = ((d.wheel && d.wheel.track) || 0) / 2, t = d.h / 2;
      const list = [[box(d.w * 0.16, t - g.y, d.w * 0.16, 0, (t + g.y) / 2, 0), 'steelDark']];
      if (tr > 0) list.push([rod([0, g.y, -tr], [0, g.y, tr], r * 0.12, 10), 'steel']);
      return node(list, wheelPair(0, g.y, tr, r, W));
    },

    gear(d, flip) { // sideways strut from the inner edge, splaying to a pair of wheels at the outer end
      const s = flip ? -1 : 1, g = wheelGeom(dummy(d, flip)), r = g.r, W = d.wheel.fat ? r * 0.9 : clamp(r * 0.6, 0.18, 0.35), tr = ((d.wheel && d.wheel.track) || 0) / 2;
      if (d.wheel.bogie) { // a beam along the strut's foot with two axles of wheels
        const i = -s * d.w / 2, by = r * 1.06, list = [[box(0.1, 0.42, 0.42, i + s * 0.05, g.y, 0), 'steelDark'], [rod([i + s * 0.1, g.y, 0], [g.x, g.y, 0], 0.09, 12), 'steel'],
          [rod([g.x, g.y - by, 0], [g.x, g.y + by, 0], 0.08, 10), 'steelLight']];
        for (const yy of [g.y - by, g.y + by]) list.push([rod([g.x, yy, -tr], [g.x, yy, tr], r * 0.12, 10), 'steel']);
        return node(list, [...wheelPair(g.x, g.y - by, tr, r, W), ...wheelPair(g.x, g.y + by, tr, r, W)]);
      }
      const i = -s * d.w / 2, knee = [lerp(i, g.x, 0.5), g.y, 0], hz = Math.max(0, tr - W * 0.5 - 0.05);
      const pants = d.pant ? [[merge((tr > 0 ? [tr, -tr] : [0]).map((z) => new THREE.SphereGeometry(1, 20, 12).scale(r * 0.92, r * 2.1, W * 0.95).translate(g.x - r * 0.1, g.y - r * 0.15, z))), 'hull']] : []; // (the real planes' wheel fairings)
      const list = [[box(0.1, 0.42, 0.42, i + s * 0.05, g.y, 0), 'steelDark'], [rod([i + s * 0.1, g.y, 0], knee, 0.075, 12), 'steel'],
        [new THREE.SphereGeometry(0.09, 12, 8).translate(knee[0], knee[1], 0), 'steelDark']];
      if (tr > 0) for (const z of [hz, -hz]) list.push([rod(knee, [g.x, g.y, z], 0.045, 10), 'steelLight'], [rod([g.x, g.y, z], [g.x, g.y, Math.sign(z) * tr], 0.035, 8), 'steel']);
      else list.push([rod(knee, [g.x, g.y, 0], 0.05, 10), 'steelLight']);
      return node([...list, ...pants], wheelPair(g.x, g.y, tr, r, W));
    },

    // the 5th-generation look-alikes (FS-22, FS-35): bodies lofted from parts.js's us5Lofts, and their fittings
    us5(d, flip) {
      const list = [], subs = [];
      for (const L of us5Lofts(d)) list.push(...us5LoftGeo(L, d));
      if (US5_FIT[d.us5]) US5_FIT[d.us5](d, flip, list, subs);
      us5SkinUV(list); us5SkinUV(subs);
      return node(list, subs);
    },
    // ---- the Russian look-alike jets (MyG and Sugoi)
    // A lofted hull: each loft of the part in its material (the hull ones painted with the 2D art, seen from the side
    // as on a lathe part), its canopies in glass and the part's own fittings (RU3D). A loft with `vec` is a vectoring
    // nozzle: it swings about its throat with the stick (role ruMove).
    ruLoft(d, flip) {
      const L = ruLofts(d), list = [], subs = [];
      for (const lf of L.hull) {
        if (lf.vec == null) { list.push([loftGeo(lf, d, true), lf.mat || 'hull']); continue; }
        const piv = lf.vec - d.h / 2, g = loftGeo(lf, d, true).translate(0, -piv, 0), fit = [];
        RU3D.exit(d, fit, -piv);
        subs.push(node([[g, lf.mat || 'hull'], ...fit], null, { role: 'ruMove', move: 'vec', pos: [lf.x || 0, piv, lf.z || 0] }));
      }
      for (const lf of L.glass) list.push([loftGeo(lf, d, false), lf.gold ? 'goldglass' : 'glass']);
      if (L.glass.length) { // the pilot, under the highest point of the canopy
        const st = L.glass[0].st, s = st.reduce((m, q) => (q.top < m.top ? q : m), st[0]);
        list.push([new THREE.SphereGeometry(0.13, 16, 12).translate(s.top + 0.3, s.y - 0.12, L.glass[0].z || 0), 'helmet']);
      }
      if (RU3D[d.ru]) RU3D[d.ru](d, flip, list);
      return node(list, subs);
    },
    // A fin (shape vtail): an airfoil from the root chord on its inner edge to the tip chord on its outer edge,
    // leaning out across by its cant (the left one of a pair is its mirror image). An all-moving fin turns about a
    // hinge along its span (role ruMove), with the rudder's deflection.
    ruFin(d, flip) {
      const F = d.ruFin, w = d.w, h = d.h, s = flip ? -1 : 1, b = -h / 2, th = (d.depth || 0.15) / 2, white = lin('#eef1f4');
      const inn = (-s * w) / 2, out = (s * w) / 2, zt = w * Math.tan(F.cant || 0), cr = h * (1 - F.rte), ct = h * (F.tle - F.tte);
      const g = projUV(sweep([{ o: [inn, b + h, 0], A: [0, -1, 0], B: [0, 0, 1], c: cr, t: th, col: white },
        { o: [out, b + h * F.tle, zt], A: [0, -1, 0], B: [0, 0, 1], c: ct, t: th * 0.55, col: white }], 'foil'), d, true);
      if (!F.all) return node([[g, 'hull']]);
      const r0 = [inn, b + h - cr * 0.5, 0], r1 = [out, b + h * F.tle - ct * 0.5, zt], ax = [r1[0] - r0[0], r1[1] - r0[1], r1[2] - r0[2]], n = Math.hypot(...ax);
      return node([[box(0.3, 0.5, 0.3, inn + s * 0.1, r0[1], 0), 'steelDark']],
        [{ role: 'ruMove', move: 'rudder', axis: ax.map((v) => v / n), pos: r0, pieces: [[g.translate(-r0[0], -r0[1], 0), 'hull']], subs: [] }]);
    },

    // ---- the ground update's armour, from the layouts parts.js draws them by (gvDraw, trackLayout, gunLayout, ...)
    // A track: the fender in the hull's paint over a sprung group (role susp: the suspension lifts it) holding the belt
    // (its texture runs round as the belt moves), every road wheel, idler and roller in one mesh (their faces share one
    // texture, turned as they roll) and the sprocket (role sprocket, turning).
    trackUnit(d) {
      const L = trackLayout(d), w = d.w, h = d.h, D = d.depth || 0.5, W = D - 0.02, hz = W / 2, P = L.pts, n = P.length, bt = L.bt, U = L.reps / L.len;
      const pos = [], nor = [], uv = [], idx = [];
      const strip = (off, nk, v0, v1) => { // along the loop, off out from its middle (in, negative), across the belt
        const s0 = pos.length / 3;
        for (let i = 0; i <= n; i++) {
          const q = P[i % n], s = i < n ? q[4] : L.len, x = q[0] + q[2] * off, y = q[1] + q[3] * off;
          pos.push(x, y, hz, x, y, -hz); nor.push(q[2] * nk, q[3] * nk, 0, q[2] * nk, q[3] * nk, 0); uv.push(s * U, v0, s * U, v1);
        }
        for (let i = 0; i < n; i++) { const a = s0 + i * 2; if (nk > 0) idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); else idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      };
      const edge = (z, sg, v) => { // the belt's edge at z, facing out
        const s0 = pos.length / 3;
        for (let i = 0; i <= n; i++) { const q = P[i % n], s = i < n ? q[4] : L.len; for (const o of [bt / 2, -bt / 2]) { pos.push(q[0] + q[2] * o, q[1] + q[3] * o, z); nor.push(0, 0, sg); uv.push(s * U, v); } }
        for (let i = 0; i < n; i++) { const a = s0 + i * 2; if (sg > 0) idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); else idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      };
      strip(bt / 2, 1, 0.02, 0.48); strip(-bt / 2, -1, 0.52, 0.98); edge(hz, 1, 0.01); edge(-hz, -1, 0.49);
      // the wheels: each road wheel a pair either side of the guide horns (an interleaved run alternates inner and outer
      // pairs), rollers single; tread bands and arms take the face texture's dark middle
      const M = mesh0(), K = 20, mid = [0.5, 0.5];
      const face = (cx, cy, z, r, nz) => {
        const c = M.add([cx, cy, z], [0, 0, nz], mid), ring = [];
        for (let k = 0; k < K; k++) { const a = (k / K) * TAU; ring.push(M.add([cx + r * Math.cos(a), cy + r * Math.sin(a), z], [0, 0, nz], [0.5 + 0.48 * Math.cos(a), 0.5 + 0.48 * Math.sin(a)])); }
        for (let k = 0; k < K; k++) M.tri(c, ring[k], ring[(k + 1) % K], [0, 0, nz]);
      };
      const band = (cx, cy, z0, z1, r) => {
        const A = [], B = [];
        for (let k = 0; k < K; k++) { const a = (k / K) * TAU, c = Math.cos(a), s = Math.sin(a); A.push(M.add([cx + r * c, cy + r * s, z0], [c, s, 0], mid)); B.push(M.add([cx + r * c, cy + r * s, z1], [c, s, 0], mid)); }
        for (let k = 0; k < K; k++) { const k1 = (k + 1) % K, a = ((k + 0.5) / K) * TAU, want = [Math.cos(a), Math.sin(a), 0]; M.tri(A[k], A[k1], B[k1], want); M.tri(A[k], B[k1], B[k], want); }
      };
      const wheel = (q, z, ww) => { band(q.x, q.y, z - ww / 2, z + ww / 2, q.r); face(q.x, q.y, z + ww / 2, q.r, 1); face(q.x, q.y, z - ww / 2, q.r, -1); };
      const inter = !!L.k.inter, arms = [];
      for (const q of L.wheels) {
        if (q.k === 'sprocket') continue;
        if (q.k === 'roller') { wheel(q, 0, W * 0.3); continue; }
        const zp = q.in ? W * 0.14 : inter ? W * 0.33 : W * 0.26, ww = inter ? W * 0.18 : W * 0.34;
        for (const s of [-1, 1]) wheel(q, s * zp, ww);
        arms.push(new THREE.CylinderGeometry(q.r * 0.2, q.r * 0.2, zp * 2, 10).rotateX(Math.PI / 2).translate(q.x, q.y, 0)); // (its axle)
        if (d.style === 'light' || d.style === 'modern') arms.push(beam([q.x, q.y, 0], [q.x - L.front * q.r * 1.1, q.y + q.r * 0.75, 0], q.r * 0.3));
      }
      for (const g of arms) { const a = g.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, 0.5, 0.5); }
      const wheels = merge([M.geo(), ...arms]);
      // the sprocket: two toothed rings either side of the horns, on a hub
      const sp = L.wheels.find((q) => q.k === 'sprocket'), nt = Math.max(10, Math.round(sp.r * 36)), sh = new THREE.Shape();
      for (let i = 0; i < nt * 2; i++) { const a = (i / (nt * 2)) * TAU, rr = i % 2 ? sp.r * 0.84 : sp.r; if (i) sh.lineTo(rr * Math.cos(a), rr * Math.sin(a)); else sh.moveTo(rr * Math.cos(a), rr * Math.sin(a)); }
      const teeth = [new THREE.CylinderGeometry(sp.r * 0.3, sp.r * 0.3, W * 0.7, 16).rotateX(Math.PI / 2)];
      for (const s of [-1, 1]) teeth.push(new THREE.ExtrudeGeometry(sh, { depth: 0.06, bevelEnabled: false, curveSegments: 1 }).translate(0, 0, s * W * 0.2 - 0.03), new THREE.CylinderGeometry(sp.r * 0.8, sp.r * 0.8, W * 0.12, 20).rotateX(Math.PI / 2).translate(0, 0, s * W * 0.33));
      // the fender, turned down at both ends
      const fb = L.fender, ft = h / 2, dn = Math.min(0.22, h * 0.2), fen = [box(w - 0.16, ft - fb, D, 0, (fb + ft) / 2, 0)];
      for (const s of [-1, 1]) fen.push(beam([s * (w / 2 - 0.08), (fb + ft) / 2, 0], [s * (w / 2 - 0.02), fb - dn * 0.6, 0], ft - fb).scale(1, 1, D / (ft - fb)));
      return node([[merge(fen), 'armour']], [node([[geo(pos, nor, uv, idx), 'track'], [wheels, 'rwheel']], [node([[merge(teeth), 'armour']], null, { role: 'sprocket', pos: [sp.x, sp.y, 0] })], { role: 'susp' })]);
    },

    // An armoured wheel on its spring (role susp), turning about z (spin): a chunky tyre, and its hub in the paint, bolted on
    // the outside (the left side's is the mirror image).
    awheel(d) {
      const R = gvWheelR(d), W = (d.depth || 0.45) * 0.94, prof = [[0.6, -0.5], [0.86, -0.5], [0.97, -0.4], [1, -0.24], [1, 0.24], [0.97, 0.4], [0.86, 0.5], [0.6, 0.5]];
      const tyre = [new THREE.LatheGeometry(prof.map(([a, b]) => v2(R * a, W * b)), 36).rotateX(Math.PI / 2)];
      for (let i = 0; i < 22; i++) tyre.push(box(R * 0.07, R * 0.17, W * 0.66, R * 0.995, 0, (i % 2 ? 0.13 : -0.13) * W).rotateZ((i / 22) * TAU));
      const hub = [new THREE.CylinderGeometry(R * 0.6, R * 0.6, W * 0.82, 28).rotateX(Math.PI / 2), new THREE.CylinderGeometry(R * 0.44, R * 0.52, 0.05, 24).rotateX(Math.PI / 2).translate(0, 0, W * 0.43),
        new THREE.CylinderGeometry(R * 0.16, R * 0.16, 0.1, 16).rotateX(Math.PI / 2).translate(0, 0, W * 0.46)];
      for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; hub.push(new THREE.CylinderGeometry(R * 0.035, R * 0.035, 0.07, 8).rotateX(Math.PI / 2).translate(R * 0.34 * Math.cos(a), R * 0.34 * Math.sin(a), W * 0.45)); }
      return node([], [node([], [node([[merge(tyre), 'tyre'], [merge(hub), 'armour']], null, { role: 'spin', axis: 'z' })], { role: 'susp' })]);
    },

    // A gun: its own traverse (role yaw, about x: up when it goes on at rot 3) at the trunnion, the elevation (pitch, about z)
    // there too; on the pitch node the mantlet or housing in the paint, and on a recoil node the barrel and breech.
    tankGun(d, flip, skin) {
      if (d.ship) return nvGun(d, skin); // [WP16d]
      const G = gunLayout(d), ty = G.ty, bar = [], pit = [], root = [];
      const barrel = (bx, bz) => { // a lathe up the barrel, its bands, brake or evacuator, the bore at the muzzle
        const P = [[0.001, G.y0], [G.rb, G.y0]], feats = [];
        if (G.evac) { const E = G.evac; feats.push([E.y0, [[gunR(G, E.y0), E.y0], [E.r, E.y0 + 0.06], [E.r, E.y1 - 0.06], [gunR(G, E.y1) * 0.97, E.y1]]]); }
        for (const yy of G.sleeves || []) { const r = gunR(G, yy); feats.push([yy - 0.03, [[r, yy - 0.03], [r * 1.12, yy - 0.03], [r * 1.12, yy + 0.03], [r, yy + 0.03]]]); }
        if (G.jacket) feats.push([G.jacket.y0, [[G.jacket.r, G.jacket.y0 + 0.001], [G.jacket.r, G.jacket.y1], [gunR(G, G.jacket.y1), G.jacket.y1]]]);
        const E = G.brake || G.hider || G.muzzle;
        feats.sort((a, c) => a[0] - c[0]);
        for (const [, q] of feats) P.push(...q);
        let rEnd = G.rm;
        if (E) {
          const r0 = gunR(G, E.y0), Lb = G.y1 - E.y0;
          P.push([r0, E.y0]);
          if (G.brake) { for (const [a, c, open] of [[0, 0.2, 0], [0.2, 0.42, 1], [0.42, 0.58, 0], [0.58, 0.8, 1], [0.8, 1, 0]]) { const r = open ? G.rm * 0.92 : E.r; P.push([r, E.y0 + Lb * a + 0.001], [r, E.y0 + Lb * c]); } rEnd = E.r; }
          else if (G.hider) { for (const [a, c, open] of [[0, 0.3, 0], [0.3, 0.46, 1], [0.46, 0.62, 0], [0.62, 0.78, 1], [0.78, 1, 0]]) { const r = open ? G.rm : E.r; P.push([r, E.y0 + Lb * a + 0.001], [r, E.y0 + Lb * c]); } rEnd = E.r; }
          else { P.push([E.r, E.y0 + 0.001], [E.r, G.y1]); rEnd = E.r; }
        } else P.push([G.rm, G.y1]);
        P.push([G.rm * 0.55, G.y1], [G.rm * 0.55, G.y1 - 0.2], [0.001, G.y1 - 0.2]);
        return new THREE.LatheGeometry(P.map(([r, y]) => v2(Math.max(0.001, r), y - ty)), 18).translate(bx, 0, bz);
      };
      for (const [bx, bz] of G.barrels) bar.push(barrel(bx, bz));
      const bx = (B, k = 0) => box(B.hx * 2, B.y1 - B.y0, B.hz * 2, k, (B.y0 + B.y1) / 2 - ty, 0);
      if (G.breech) bar.push(bx(G.breech));
      if (G.mant) { // the mantlet: its 2D outline (rounded, or a chamfered plate) through its depth
        const M = G.mant, c = M.round ? M.hx * 0.55 : M.hx * 0.25, s = new THREE.Shape(), y0 = M.y0 - ty, y1 = M.y1 - ty;
        s.moveTo(-M.hx, y0); s.lineTo(M.hx, y0); s.lineTo(M.hx, y1 - c);
        if (M.round) s.quadraticCurveTo(M.hx, y1, M.hx - c, y1); else s.lineTo(M.hx - c, y1);
        s.lineTo(-M.hx + c, y1);
        if (M.round) s.quadraticCurveTo(-M.hx, y1, -M.hx, y1 - c); else s.lineTo(-M.hx, y1 - c);
        pit.push(new THREE.ExtrudeGeometry(s, { depth: M.hz * 2, bevelEnabled: false, curveSegments: 6 }).translate(0, 0, -M.hz));
      }
      if (G.box) (G.st === 'mg' || G.post ? bar : pit).push(bx(G.box));
      if (G.can) bar.push(box(G.can.x1 - G.can.x0, G.can.y1 - G.can.y0, 0.1, (G.can.x0 + G.can.x1) / 2, (G.can.y0 + G.can.y1) / 2 - ty, G.can.z));
      if (G.grip != null) for (const gx of [-0.07, 0.07]) bar.push(box(0.03, 0.09, 0.03, gx, G.grip + 0.04 - ty, 0)); // (its spade grips)
      if (G.post) root.push([box(G.post.x1, G.post.r * 2, G.post.r * 2, G.post.x1 / 2, ty, 0), 'steelDark'], [box(0.04, 0.24, 0.24, G.post.x1 - 0.02, ty, 0), 'steelDark']);
      const recoil = node(bar.map((g) => [g, 'gunmetal']), null, { role: 'recoil' });
      return node(root, [node([], [node(pit.map((g) => [g, 'armour']), [recoil], { role: 'pitch' })], { role: 'yaw', pos: [0, ty, 0] })]);
    },

    // A launcher: its post (down to the base, +x), and at the trunnion its traverse and elevation (yaw, pitch) carrying the
    // frame in the paint and the rounds, each a store (per: rounds to a store) that goes as they are fired.
    launcher(d) {
      const L = launchLayout(d), ty = L.ty, sam = d.style === 'sam', frame = [], mouths = [], subs = [];
      for (const F of L.frame || []) frame.push(box(F.x1 - F.x0, F.y1 - F.y0, F.hz * 2, (F.x0 + F.x1) / 2, (F.y0 + F.y1) / 2 - ty, F.z || 0));
      if (L.tubes) for (const xx of L.tubes.xs) for (const zz of L.tubes.zs) frame.push(new THREE.CylinderGeometry(L.tubes.r, L.tubes.r, L.tubes.y1 - L.tubes.y0, 12, 1, true).translate(xx, (L.tubes.y0 + L.tubes.y1) / 2 - ty, zz));
      for (const q of L.rounds) {
        const s = [], y0 = q.y0 - ty, y1 = q.y1 - ty;
        if (q.k === 'msl') { // body and nose, cruciform fins at the tail
          s.push(new THREE.LatheGeometry([[0.001, y0], [q.r, y0], [q.r, y1 - q.r * 3], [q.r * 0.6, y1 - q.r * 0.8], [0.001, y1]].map(([r, y]) => v2(r, y)), 14).translate(q.x, 0, q.z));
          for (let f = 0; f < 2; f++) s.push(box(q.r * 2 + q.fin * 2, q.fin * 1.4, 0.015, 0, y0 + q.fin * 0.7, 0).rotateY((f * Math.PI) / 2 + Math.PI / 4).translate(q.x, 0, q.z));
        } else if (q.k === 'can') s.push(new THREE.CylinderGeometry(q.r, q.r, y1 - y0, 16).translate(q.x, (y0 + y1) / 2, q.z), new THREE.CylinderGeometry(q.r * 1.08, q.r * 1.08, 0.06, 16).translate(q.x, y1 - 0.08, q.z), new THREE.CylinderGeometry(q.r * 1.08, q.r * 1.08, 0.06, 16).translate(q.x, y0 + 0.08, q.z));
        else if (q.k === 'box') s.push(box(q.hx * 2, y1 - y0, q.hz * 2, q.x, (y0 + y1) / 2, q.z));
        else if (q.k === 'cap') { s.push(box(q.r * 2, y1 - y0, q.r * 2, q.x, (y0 + y1) / 2 + 0.01, q.z)); mouths.push(new THREE.CylinderGeometry(q.r * 0.85, q.r * 0.85, 0.02, 16).translate(q.x, y0 + 0.005, q.z)); }
        else if (q.k === 'tube') for (const zz of q.zs) s.push(new THREE.LatheGeometry([[0.001, y0], [q.r, y0], [q.r, y1 - q.r * 2.2], [0.001, y1]].map(([r, y]) => v2(r, y)), 10).translate(q.x, 0, zz));
        subs.push(node(s.map((g) => [g, q.k === 'msl' ? (sam ? 'missile' : 'olive') : q.k === 'tube' ? 'olive' : 'armour']), null, { role: 'store', per: L.per }));
      }
      const list = frame.length ? [[merge(frame), 'armour']] : [];
      if (mouths.length) list.push([merge(mouths), 'gunmetal']);
      return node([[box(L.post.x1, L.post.r * 2, L.post.r * 2, L.post.x1 / 2, ty, 0), 'steelDark']], [node([], [node(list, subs, { role: 'pitch' })], { role: 'yaw', pos: [0, ty, 0] })]);
    },

    // A radar: a tracking dish aiming on its pedestal (yaw, pitch at its trunnion), or a search antenna turning on its mast
    // (role antenna: in flight only, so the hangar stays still).
    radarAnt(d, flip, skin, ctx) {
      if (d.ship) return nvRadar(d, skin, ctx); // [WP16d]
      const R = radarLayout(d);
      if (R.track) {
        const ty = R.ty, S = R.dish, pts = [];
        for (let i = 0; i <= 10; i++) { const k = i / 10; pts.push(v2(Math.max(0.001, S.r * k), S.y - ty - S.deep * 0.45 + S.deep * 1.45 * k * k)); }
        const feed = [rod([0, S.y - ty - S.deep * 0.4, 0], [0, R.feed - ty, 0], 0.012, 6), box(0.1, 0.1, 0.1, 0, R.feed - ty, 0), box(0.24, 0.16, 0.3, 0, 0, 0)];
        for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU + 0.5; feed.push(rod([S.r * 0.85 * Math.cos(a), S.y - ty + S.deep * 0.85, S.r * 0.85 * Math.sin(a)], [0, R.feed - ty, 0], 0.01, 5)); }
        return node([[merge([box(R.post.x1, R.post.r * 2, R.post.r * 2, R.post.x1 / 2, ty, 0), box(0.05, 0.36, 0.36, R.post.x1 - 0.025, ty, 0)]), 'steelDark']],
          [node([], [node([[new THREE.LatheGeometry(pts, 28), 'dish'], [merge(feed), 'dish']], null, { role: 'pitch' })], { role: 'yaw', pos: [0, ty, 0] })]);
      }
      const M = R.mast, A = R.ant, m = mesh0(), nx = 16, ny = 4;
      for (const side of [1, -1]) { // the antenna: a curved panel, both faces (its back flat-shaded the same)
        const at = (i, j) => { const u = -1 + (2 * i) / nx, v = -1 + (2 * j) / ny; return [u * A.hw, v * A.hh, -A.deep * u * u + (side > 0 ? 0 : -0.03)]; }, ix = [];
        for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) { const q = at(i, j), u = -1 + (2 * i) / nx; ix.push(m.add(q, [2 * A.deep * u * side, 0, side])); }
        for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const a = i * (ny + 1) + j, want = [0, 0, side]; m.tri(ix[a], ix[a + ny + 1], ix[a + ny + 2], want); m.tri(ix[a], ix[a + ny + 2], ix[a + 1], want); }
      }
      const ant = [m.geo(), rod([0, 0, -0.02], [0, 0, A.hw * 0.55], 0.02, 6), box(0.08, 0.08, 0.1, 0, 0, A.hw * 0.55)];
      return node([[merge([rod([0, M.y0, 0], [0, M.y1, 0], M.r, 12), new THREE.CylinderGeometry(M.r * 2.4, M.r * 2.4, 0.08, 16).translate(0, M.y0 + 0.04, 0),
        new THREE.CylinderGeometry(M.r * 1.6, M.r * 1.6, Math.max(0.02, A.y - A.hh - M.y1 + 0.08), 14).translate(0, (M.y1 + A.y - A.hh) / 2, 0)]), 'steelDark']],
      [node([[merge(ant), 'dish']], null, { role: 'antenna', pos: [0, A.y, 0] })]);
    },

    // Kit: smoke dischargers and slat cages are built; the rest (engines, seats, racks, sights, bricks, skirts, plates)
    // are plated boxes painted with their views.
    kit(d, flip, skin, ctx) { // ([WP16a] skin and ctx: a ship part's, model()'s, passed on to its recipe)
      const w = d.w, h = d.h, D = d.depth || w, st = d.style, b = -h / 2;
      if (st === 'smoke') {
        const list = [box(w, h * 0.3, D, 0, b + h * 0.15, 0)];
        for (const s of [-1, 0, 1]) list.push(new THREE.CylinderGeometry(w * 0.1, w * 0.1, h * 0.68, 12).translate(0, h * 0.34, 0).rotateZ(-0.45).translate(s * w * 0.28, b + h * 0.25, 0));
        return node([[merge(list), 'armour']]);
      }
      if (st === 'slat') {
        const list = [];
        for (let i = 0; i <= 7; i++) list.push(box(w, 0.035, D * 0.5, 0, b + 0.03 + ((h - 0.06) * i) / 7, 0));
        for (let i = 0; i <= 4; i++) list.push(box(0.06, h, D, -w / 2 + 0.03 + ((w - 0.06) * i) / 4, 0, 0));
        return node([[merge(list), 'armour']]);
      }
      if (st === 'jam' || st === 'jamL' || st === 'det') { // (the big update's jammers and drone detector: a plated case, antennas or a mast and its dome)
        const L = drLayout(d), C = L.cs, list = [[plated(d, { pts: [[C.x0, C.y0], [C.x1, C.y0], [C.x1, C.y1], [C.x0, C.y1]], zh: C.hz }), 'plate']], dark = [];
        if (L.ants) for (const A of L.ants) dark.push(new THREE.CylinderGeometry(A.base, A.base, 0.06, 14).translate(A.x, A.y0 + 0.03, A.z), rod([A.x, A.y0 + 0.06, A.z], [A.x, A.y1 - A.r, A.z], A.r, 10), new THREE.SphereGeometry(A.r * 1.15, 12, 8).translate(A.x, A.y1 - A.r, A.z));
        if (L.mast) {
          const M = L.dome;
          dark.push(rod([0, L.mast.y0, 0], [0, M.y, 0], L.mast.r, 10));
          list.push([new THREE.SphereGeometry(1, 28, 14).scale(M.rx, M.ry, M.rx).translate(0, M.y, 0), 'white'], [new THREE.CylinderGeometry(M.rx * 1.01, M.rx * 1.01, M.band, 28).translate(0, M.y, 0), 'ink']);
        }
        list.push([merge(dark), 'steelDark']);
        return node(list);
      }
      if (SH_KIT.has(st) || CV_KIT.has(st)) return shipKit(d, skin, ctx); // [WP2] (the ships update's wheelhouse, propeller and rudder; [C1] a carrier's flight deck)
      if (d.ship && st === 'engine') return shipKit(d, skin, ctx); // [WP16c] (a ship's engines and gas turbine, in light enamel)
      if (NV_KIT.has(st)) return navalKit(d, skin, ctx); // [WP9] (its naval weapons)
      return node([[plated(d), 'plate']]);
    },
    // [WP2] a ship's hull segment, lofted from its rings (shipHullGeo); a skin is baked into its colours (SKIN_GEO)
    // [WP16b] to the contract: its two lofts (midOnly, near: shipHullGeo's), a RIB's collar (ribCollar) and a landing
    // craft's ramp on its hinge (rig.shRamp, at its foot as before); the rest of a hull's dressing is hung per vessel
    // (shipDress), where the other parts' boxes cull it
    *shipHull(d, flip, skin, ctx) {
      const S = skinFor(skin, d), H = d.shull, st = !!(ctx && ctx.stealth) && H.cls !== 'one', list = [], subs = [];
      list.push(...camoSplit(yield* shipHullGeo(d, S, { stealth: st }), S, 'midOnly'));
      yield; // (each loft a step of its own: a2's jobs keep within the frame's slice)
      list.push(...camoSplit(yield* shipHullGeo(d, S, { near: true, stealth: st }), S, 'near'));
      if (H.tubes) { yield; list.push(...(yield* ribCollar(d))); }
      if (H.ends && H.ends.fore === 'ramp') { // [WP5] a landing craft's ramp, hinged at its foot (rig.shRamp: it drops when she is beached)
        const Rp = shRampLay(d), g = SG(S), paint = SC.paint(S), t = Rp.t; // (inside the hull 3.5 cm off its end plate, deck and bottom: the plate is the ramp's face, tinted, until it drops)
        g.box(-t - 0.035, -0.035, 0.035, Rp.h - 0.035, -Rp.z, Rp.z, SC.k(paint, 0.9));
        const out = g.pieces('mid');
        for (let i = 1; i < 5; i++) g.box(-t - 0.035 - 0.07, -t - 0.035, (Rp.h * i) / 5 - 0.04, (Rp.h * i) / 5 + 0.04, -Rp.z + 0.05, Rp.z - 0.05, SC.k(paint, 0.8), '+x');
        g.cyl([-0.2, 0.12, -Rp.z + 0.02], [-0.2, 0.12, Rp.z - 0.02], 0.09, 0.09, SC.steelDark, { seg: 6 }); // (6 sides: the craft within 1.5 k)
        subs.push(node(out.concat(g.pieces('near')), [], { role: 'shRamp', pos: [Rp.x, Rp.y, 0] }));
      }
      return node(list, subs);
    },
    // ---- the big update's drones and counter-drone kit, built from parts.js drLayout (the numbers the 2D art is drawn
    // from), each inside its part's box
    // A frame: its plates, standoffs, arms and pads in one mesh, the 2D art laid on from the side (carbon, or its paint).
    droneFrame(d) {
      const L = drLayout(d), A = L.arm, P = L.plate, T = L.top, ym = (A.y0 + A.y1) / 2, ha = A.y1 - A.y0, gs = [];
      gs.push(box(P.x1 - P.x0, P.y1 - P.y0, P.hz * 2, 0, (P.y0 + P.y1) / 2, 0), box(T.x1 - T.x0, T.y1 - T.y0, T.hz * 2, 0, (T.y0 + T.y1) / 2, 0));
      for (const [x, z] of L.posts) gs.push(new THREE.CylinderGeometry(L.pr, L.pr, T.y0 - P.y1, 8).translate(x, (P.y1 + T.y0) / 2, z));
      for (const [x, z] of L.tips) { const len = Math.hypot(x, z); gs.push(new THREE.BoxGeometry(len, ha, A.wa).translate(len / 2, ym, 0).rotateY(-Math.atan2(z, x))); }
      for (const q of L.pads) gs.push(new THREE.CylinderGeometry(q.r, q.r, ha, 20).translate(q.x, ym, q.z));
      const g = projUV(merge(gs), d), N = g.attributes.normal, U = g.attributes.uv, vm = ym / d.h + 0.5;
      for (let i = 0; i < N.count; i++) if (Math.abs(N.getY(i)) > 0.7) U.setY(i, vm); // (faces looking up or down take the carbon of the arms' band, not the side view's edge)
      return node([[g, 'hull']]);
    },
    // A motor: its bell, shaft and nut, the prop on a spinning node (DR_SPIN times the physics' spin) with its blur disc;
    // a ducted fan's ring and stator struts round it; a pusher's prop at its -y end, behind the body it mounts on.
    droneMotor(d) {
      const L = drLayout(d), B = L.bell, P = L.prop, N = L.nut, w = d.w, h = d.h, up = P.y > B.y1, metal = [], list = [];
      const lathe = (pts, seg = 24) => new THREE.LatheGeometry(pts.map(([r, y]) => v2(Math.max(0.0004, r), y)), seg);
      const tone = (g, hex) => { const c = lin(hex), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set(c, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
      const r = B.r, y0 = B.y0, y1 = B.y1, hb = y1 - y0;
      metal.push(tone(up ? lathe([[0, y0], [r * 0.92, y0], [r, y0 + hb * 0.08], [r, y1 - hb * 0.18], [r * 0.82, y1], [0, y1]]) : lathe([[0, y0], [r * 0.82, y0], [r, y0 + hb * 0.18], [r, y1 - hb * 0.08], [r * 0.92, y1], [0, y1]]), '#4b535c'));
      metal.push(tone(new THREE.CylinderGeometry(r * 1.01, r * 1.01, hb * 0.12, 24, 1, true).translate(0, up ? y1 - hb * 0.25 : y0 + hb * 0.25, 0), PAL.orange)); // its ring by the prop (as the 2D art's)
      const ys = up ? y1 : y0;
      metal.push(tone(new THREE.CylinderGeometry(L.shaft, L.shaft, Math.abs(P.y - ys), 10).translate(0, (P.y + ys) / 2, 0), '#9aa3ad'));
      metal.push(tone(N.y1 > N.y0 ? lathe([[N.r, N.y0], [0, N.y1]], 16) : lathe([[0, N.y1], [N.r, N.y0]], 16), '#b9c1c9')); // the nut (a pusher's spinner)
      if (L.duct) { // the ring (open through the middle) and the struts holding the motor in it
        const U = L.duct, k = h * 0.12;
        list.push([lathe([[U.ri, U.y0], [U.ro * 0.97, U.y0], [U.ro, U.y0 + k], [U.ro, U.y1 - k], [U.ro * 0.97, U.y1], [U.ri * 0.98, U.y1], [U.ri, U.y1 - k * 0.6], [U.ri, U.y0]], 40), 'darkgrey']);
        for (let i = 0; i < L.struts; i++) metal.push(tone(box(U.ri - r * 0.9, h * 0.05, w * 0.025, (U.ri + r * 0.9) / 2, y0 + hb * 0.4, 0).rotateY((i * TAU) / L.struts + 0.3), '#2b2f34'));
      }
      list.push([merge(metal), 'vcMetal'], [new THREE.CircleGeometry(P.r, 40).rotateX(-Math.PI / 2).translate(0, P.y, 0), 'disc']);
      const blades = [];
      for (let i = 0; i < P.n; i++) blades.push(bladeGeo(0.05 * w, P.r, P.c, P.c * 0.55, 0.012 * w, 0.5, 0.2, 'xz', lin('#23272c'), lin(PAL.hazard), 0.14 * P.r).rotateY((i * TAU) / P.n));
      return node(list, [{ role: 'spin', axis: 'y', pos: [0, P.y, 0], pieces: [[merge(blades), 'vc']], subs: [] }], { anim: { rate: 200, mul: DR_SPIN, disc: [10, 40, 0.25] } });
    },
    // A box: its case (the 2D art laid on), and what stands on it or hangs under it: whips, a GPS puck, a strap, cooling
    // fins and an exhaust, a blade antenna, a satellite dome, a lens; a gimbal's fork (aim: it turns) and ball (aimTilt:
    // it tilts); a dropper's grenades and a rack's bombs (stores: hidden as they go)
    droneBox(d) {
      const L = drLayout(d), C = L.cs, list = [], subs = [], ink = [];
      const lathe = (pts, x = 0, z = 0, seg = 16) => new THREE.LatheGeometry(pts.map(([r, y]) => v2(Math.max(0.0004, r), y)), seg).translate(x, 0, z);
      const bv = Math.min(0.004, (C.x1 - C.x0) * 0.1, (C.y1 - C.y0) * 0.1, C.hz * 0.2);
      list.push([projUV(extrudeGeo([[C.x0, C.y0, C.x1, C.y0, C.x1, C.y1, C.x0, C.y1]], C.hz * 2, bv), d, true), 'hull']);
      if (L.whips) for (const [a, c] of L.whips) ink.push(rod(a, c, L.wr, 6));
      if (L.led) list.push([box(L.led.s, L.led.s * 0.5, L.led.s, L.led.x, L.led.y + L.led.s * 0.25, L.led.z), 'led']);
      if (L.puck) { const K = L.puck; ink.push(rod([K.x, K.m, 0], [K.x, K.y0, 0], L.wr * 1.4, 6)); list.push([new THREE.CylinderGeometry(K.r, K.r, K.y1 - K.y0, 20).translate(K.x, (K.y0 + K.y1) / 2, 0), 'white']); }
      if (L.strap) { const S = L.strap; ink.push(box(S.x1 - S.x0, S.y1 - S.y0, S.hz * 2, (S.x0 + S.x1) / 2, (S.y0 + S.y1) / 2, 0)); }
      if (L.fins) list.push([merge(L.fins.map((F) => box(F.x1 - F.x0, F.y1 - F.y0, F.hz * 2, (F.x0 + F.x1) / 2, (F.y0 + F.y1) / 2, 0))), 'steelLight']);
      if (L.pipe) { const E = L.pipe; list.push([new THREE.CylinderGeometry(E.r, E.r, E.x1 - E.x0, 12).rotateZ(Math.PI / 2).translate((E.x0 + E.x1) / 2, E.y, E.z), 'nozzle']); }
      if (L.blade) ink.push(extrudeGeo([L.blade.pts.flat()], L.blade.hz * 2, 0));
      if (L.dome) { const M = L.dome; list.push([new THREE.SphereGeometry(M.r, 24, 10, 0, TAU, 0, Math.PI / 2).scale(1, M.hgt / M.r, 1).translate(0, M.y, 0), 'white']); }
      if (L.lens) {
        const K = L.lens;
        ink.push(new THREE.CylinderGeometry(K.r, K.r, K.x1 - K.x0, 18).rotateZ(Math.PI / 2).translate((K.x0 + K.x1) / 2, 0, 0));
        list.push([new THREE.CylinderGeometry(K.gr, K.gr, K.g1 - K.g0, 18).rotateZ(Math.PI / 2).translate((K.g0 + K.g1) / 2, 0, 0), 'glass']);
      }
      if (L.gim) { // the fork turns about the mount's middle (aim), the ball tilts in it (aimTilt)
        const G = L.gim, K = G.lens, yo = G.y;
        const fork = [new THREE.CylinderGeometry(G.post, G.post, G.y - G.bar, 10).translate(0, (G.y + G.bar) / 2 - yo, 0), box(G.R, G.bt * 2, (G.arm + G.at / 2) * 2, 0, G.bar - yo, 0)];
        for (const s of [-1, 1]) fork.push(box(G.R * 0.7, G.bar - G.yc + G.R * 0.2, G.at, 0, (G.bar + G.yc - G.R * 0.2) / 2 - yo, s * G.arm));
        const ball = node([[new THREE.SphereGeometry(G.R, 20, 14), 'darkgrey'], [new THREE.CylinderGeometry(K.r, K.r, K.x1 - K.x0, 14).rotateZ(Math.PI / 2).translate((K.x0 + K.x1) / 2, 0, 0), 'ink'],
          [new THREE.CylinderGeometry(K.gr, K.gr, K.g1 - K.x1, 14).rotateZ(Math.PI / 2).translate((K.x1 + K.g1) / 2, 0, 0), 'glass']], null, { role: 'aimTilt', pos: [0, G.yc - yo, 0] });
        subs.push(node([[merge(fork), 'ink']], [ball], { role: 'aim', pos: [0, yo, 0] }));
      }
      if (L.stores) for (const S of L.stores) { // nose down
        const H = S.y1 - S.y0, R = S.r, y0 = S.y0, y1 = S.y1, s = [];
        s.push([lathe(S.bomb ? [[0, y0], [0.55 * R, y0 + 0.05 * H], [0.85 * R, y0 + 0.15 * H], [R, y0 + 0.35 * H], [R, y0 + 0.55 * H], [0.45 * R, y0 + 0.8 * H], [0.4 * R, y1], [0, y1]]
          : [[0, y0], [0.6 * R, y0], [R, y0 + 0.3 * H], [R, y0 + 0.75 * H], [0.45 * R, y0 + 0.9 * H], [0.45 * R, y1], [0, y1]], S.x), 'olive'],
        [new THREE.CylinderGeometry(R * 1.02, R * 1.02, H * 0.05, 16).translate(S.x, y0 + H * (S.bomb ? 0.245 : 0.475), 0), 'hazard']);
        if (S.bomb) s.push([merge([0, 1].map((k) => box(R * 3, H * 0.2, 0.004, 0, y0 + H * 0.85, 0).rotateY(Math.PI / 4 + (k * Math.PI) / 2).translate(S.x, 0, 0))), 'steelDark']);
        subs.push(node(s, null, { role: 'store' }));
      }
      if (ink.length) list.push([merge(ink), 'ink']);
      return node(list, subs);
    },
    // Legs: a plate, four struts splaying down to two skids, rubber feet (thin boxes, carbon)
    droneLegs(d) {
      const L = drLayout(d), P = L.plate, w = d.w, gs = [box(P.x1 - P.x0, P.y1 - P.y0, P.hz * 2, 0, (P.y0 + P.y1) / 2, 0)], feet = [];
      for (const [a, c] of L.struts) gs.push(beam(a, c, L.st));
      for (const S of L.skids) {
        gs.push(box(S.x1 - S.x0, S.y1 - S.y0, S.hz * 2, (S.x0 + S.x1) / 2, (S.y0 + S.y1) / 2, S.z));
        for (const sx of [-1, 1]) feet.push(box(0.04 * w, (S.y1 - S.y0) * 1.04, S.hz * 2.1, sx * 0.4 * w, (S.y0 + S.y1) / 2, S.z));
      }
      return node([[merge(gs), 'carbon'], [merge(feet), 'red']]);
    },
    // A prop guard: a hoop and three struts (carbon)
    droneGuard(d) {
      const L = drLayout(d), R = L.ring, gs = [new THREE.LatheGeometry([[R.r0, R.y0], [R.r1, R.y0], [R.r1, R.y1], [R.r0, R.y1], [R.r0, R.y0]].map(([r, y]) => v2(r, y)), 40)];
      for (const [a, c] of L.struts) gs.push(beam(a, c, L.st));
      return node([[merge(gs), 'carbon']]);
    },
    // Mini missiles: the rail and its hangers, and two missiles (stores) with their tail fins and canards
    droneMissile(d) {
      const L = drLayout(d), Rl = L.rail, M = L.msl, h = d.h, hang = [], subs = [];
      for (const z of M.zs) for (const yh of L.hang) hang.push(box(M.x - M.r * 0.6 - Rl.x1, 0.06 * h, 0.4 * M.r, (Rl.x1 + M.x - M.r * 0.6) / 2, yh, z));
      for (const z of M.zs) {
        const y0 = M.y0, y1 = M.y1, H = y1 - y0, r = M.r, cy = y1 - 0.27 * h + 0.025 * h;
        const body = new THREE.LatheGeometry([[0, y0], [r * 0.85, y0], [r, y0 + 0.03 * H], [r, y1 - 3 * r], [r * 0.6, y1 - 0.8 * r], [0, y1]].map(([a, b]) => v2(Math.max(0.0004, a), b)), 16);
        const fins = [];
        for (const k of [0, 1]) fins.push(box(2 * (r + M.fin), M.fl, 0.004, 0, y0 + M.fl / 2, 0).rotateY(Math.PI / 4 + (k * Math.PI) / 2), box(2 * (r + M.can), 0.05 * h, 0.003, 0, cy, 0).rotateY(Math.PI / 4 + (k * Math.PI) / 2));
        fins.push(new THREE.CylinderGeometry(r * 1.02, r * 1.02, 0.025 * h, 16).translate(0, y1 - 0.3 * h + 0.0125 * h, 0));
        subs.push(node([[body.translate(M.x, 0, z), 'olive'], [merge(fins).translate(M.x, 0, z), 'steelDark']], null, { role: 'store' }));
      }
      return node([[box(Rl.x1 - Rl.x0, Rl.y1 - Rl.y0, Rl.hz * 2, (Rl.x0 + Rl.x1) / 2, (Rl.y0 + Rl.y1) / 2, 0), 'mil'], [merge(hang), 'steelDark']], subs);
    },

    // A drone bay: a rack (a plated tray, corner posts, its folded quads and a mesh lid hinged at the back), a hangar (an
    // open plated box, its drone inside and two doors hinged along its sides) or launch tubes (a cradle and two canisters,
    // each with a cap hinged at its top). The lid, doors and caps open with p.deployed (the launch); the drones aboard show
    // while they are (p.docked).
    dock(d) {
      const L = drLayout(d), st = d.style, w = d.w, list = [], subs = [];
      const bxg = (Q) => box(Q.x1 - Q.x0, Q.y1 - Q.y0, Q.hz * 2, (Q.x0 + Q.x1) / 2, (Q.y0 + Q.y1) / 2, Q.z || 0);
      const pbox = (Q, open) => plated(d, { pts: [[Q.x0, Q.y0], [Q.x1, Q.y0], [Q.x1, Q.y1], [Q.x0, Q.y1]], zh: Q.hz, open });
      const quad = (q, spread) => { // a small drone: its body, arms (folded along it on a rack, spread in a hangar), motors
        const L2 = q.len / 2, H = q.hgt, dark = [], mot = [];
        if (spread) {
          dark.push(box(L2 * 0.5, H * 0.35, q.hz * 0.5, q.x, q.y + H * 0.42, 0));
          for (const sx of [-1, 1]) for (const sz of [-1, 1]) { dark.push(beam([q.x, q.y + H * 0.45, 0], [q.x + sx * L2 * 0.82, q.y + H * 0.45, sz * q.hz * 0.82], H * 0.08)); mot.push(new THREE.CylinderGeometry(L2 * 0.1, L2 * 0.1, H * 0.2, 14).translate(q.x + sx * L2 * 0.82, q.y + H * 0.55, sz * q.hz * 0.82)); }
          for (const sz of [-1, 1]) dark.push(box(L2 * 1.2, H * 0.05, H * 0.05, q.x, q.y + H * 0.025, sz * q.hz * 0.4), beam([q.x, q.y + H * 0.25, sz * q.hz * 0.12], [q.x, q.y + H * 0.05, sz * q.hz * 0.4], H * 0.04));
        } else {
          dark.push(box(L2 * 0.84, H * 0.85, q.hz * 0.7, q.x, q.y + H * 0.425, 0));
          for (const sx of [-1, 1]) for (const sz of [-1, 1]) { dark.push(box(L2 * 0.95, H * 0.25, q.hz * 0.12, q.x + sx * L2 * 0.5, q.y + H * 0.325, sz * q.hz * 0.55)); mot.push(new THREE.CylinderGeometry(L2 * 0.14, L2 * 0.14, H * 0.25, 14).translate(q.x + sx * L2 * 0.8, q.y + H * 0.575, sz * q.hz * 0.55)); }
        }
        return node([[merge(dark), 'darkgrey'], [merge(mot), 'gunmetal']], null, { role: 'dock' });
      };
      if (st === 'dockT') {
        const T = L.tubes, len = T.x1 - T.x0, can = [], bands = [], fr = [bxg(L.cradle)];
        for (const sx of L.saddles) fr.push(box(0.08, T.y - L.cradle.y1, L.cradle.hz * 2, sx, (T.y + L.cradle.y1) / 2, 0));
        for (const z of T.zs) {
          can.push(new THREE.CylinderGeometry(T.r, T.r, len, 28).rotateZ(Math.PI / 2).translate((T.x0 + T.x1) / 2, T.y, z));
          for (const bx0 of T.bands) bands.push(new THREE.CylinderGeometry(T.r + 0.006, T.r + 0.006, 0.03, 28).rotateZ(Math.PI / 2).translate(bx0, T.y, z));
          subs.push(node([[new THREE.CylinderGeometry(T.r * 0.98, T.r * 0.98, T.cap, 28).rotateZ(Math.PI / 2).translate(T.cap / 2, -T.r, 0), 'darkgrey']], null, { role: 'hinge', axis: 'z', open: T.open, pos: [T.x1, T.y + T.r, z] }));
        }
        list.push([merge(fr), 'armour'], [merge(can), 'olive'], [merge(bands), 'steelDark']);
        return node(list, subs);
      }
      if (st === 'dockH') {
        const Dr = L.doors;
        list.push([pbox(L.walls, [2]), 'plate2']);
        for (const q of L.quads) subs.push(quad(q, true));
        for (const s of [1, -1]) subs.push(node([[box(Dr.len, Dr.th, Dr.half, 0, 0, -s * Dr.half / 2), 'armour'], [new THREE.CylinderGeometry(Dr.th * 0.4, Dr.th * 0.4, Dr.len, 12).rotateZ(Math.PI / 2), 'steelDark']], null,
          { role: 'hinge', axis: 'x', open: s * Dr.open, pos: [0, Dr.y, s * (Dr.half + 0.01)] }));
        return node(list, subs);
      }
      const Ld = L.lid, frame = [], mesh = [];
      list.push([pbox(L.tray), 'plate'], [merge(L.posts.map(bxg)), 'armour']);
      for (const q of L.quads) subs.push(quad(q, false));
      frame.push(box(Ld.len, Ld.th, 0.03, Ld.len / 2, 0, Ld.hz - 0.015), box(Ld.len, Ld.th, 0.03, Ld.len / 2, 0, -Ld.hz + 0.015), box(0.03, Ld.th, Ld.hz * 2, 0.015, 0, 0), box(0.03, Ld.th, Ld.hz * 2, Ld.len - 0.015, 0, 0));
      for (let x = 0.08; x < Ld.len - 0.04; x += 0.08) mesh.push(box(0.008, Ld.th * 0.4, Ld.hz * 2 - 0.04, x, 0, 0));
      for (let z = -Ld.hz + 0.08; z < Ld.hz - 0.04; z += 0.08) mesh.push(box(Ld.len - 0.04, Ld.th * 0.4, 0.008, Ld.len / 2, 0, z));
      subs.push(node([[merge(frame), 'armour'], [merge(mesh), 'steelDark']], null, { role: 'hinge', axis: 'z', open: Ld.open, pos: [Ld.x, Ld.y, 0] }));
      return node(list, subs);
    },
    // The anti-drone gun (a remote weapon station) and the anti-drone laser: a base, a yaw node and a pitch node posed by
    // the generic rig update (yaw about x, pitch about z, as on a gun at rot 3). They sit upright (rot 0), so the nodes
    // ride in a frame turned as a rot-3 part is (its +y forward, its -x up): their p.aimYaw turns the gun about the part's
    // +y from its +x towards +z, p.aimEl lifts it, and the barrel points along (cos el cos yaw, sin el, cos el sin yaw).
    // Pieces are made in part space round their node's origin and turned into that frame (inA).
    rws(d) {
      const R = drLayout(d).rws, inA = (g) => g.rotateZ(Math.PI / 2), bq = (Q) => box(Q.x1 - Q.x0, Q.y1 - Q.y0, Q.hz * 2, (Q.x0 + Q.x1) / 2, (Q.y0 + Q.y1) / 2, Q.z || 0), Bz = R.barrel, S = R.sight;
      const gun = [bq(R.gun), new THREE.CylinderGeometry(Bz.r, Bz.r, Bz.x1 - Bz.x0, 14).rotateZ(Math.PI / 2).translate((Bz.x0 + Bz.x1) / 2, 0, 0),
        new THREE.CylinderGeometry(Bz.r * 1.5, Bz.r * 1.5, R.brake, 14).rotateZ(Math.PI / 2).translate(Bz.x1 - R.brake / 2, 0, 0)];
      const pitch = node([[inA(merge(gun)), 'gunmetal'], [inA(bq(S)), 'ink'], [inA(box(0.012, (S.y1 - S.y0) * 0.5, S.hz * 1.2, S.x1 - 0.004, (S.y0 + S.y1) / 2, S.z)), 'glass']], null, { role: 'pitch', pos: [-R.T, 0, 0] });
      const yaw = node([[inA(merge([bq(R.house), ...R.plates.map(bq), bq(R.mag)])), 'armour']], [pitch], { role: 'yaw' });
      return node([[new THREE.CylinderGeometry(R.ring, R.ring * 1.06, R.yb + d.h / 2, 32).translate(R.xc, (R.yb - d.h / 2) / 2, 0), 'steelDark']], [node([], [yaw], { rot: [0, 0, -Math.PI / 2], pos: [R.xc, R.yb, 0] })]);
    },
    laserT(d) {
      const R = drLayout(d).las, inA = (g) => g.rotateZ(Math.PI / 2), Dm = R.drum, Ls = R.lens, A = R.arm, len = Ls.x1 - Dm.x1;
      const steel = R.fins.map((fx) => new THREE.CylinderGeometry(Dm.r * 1.08, Dm.r * 1.08, 0.024, 32).rotateZ(Math.PI / 2).translate(fx, 0, 0));
      steel.push(new THREE.LatheGeometry([[Ls.r, 0], [Ls.r * 1.12, 0], [Ls.r * 1.12, len], [Ls.r, len]].map(([r, y]) => v2(r, y)), 32).rotateZ(-Math.PI / 2).translate(Dm.x1, 0, 0)); // the lens's rim
      steel.push(new THREE.CylinderGeometry(0.05, 0.05, (A.z - A.hz) * 2, 16).rotateX(Math.PI / 2)); // the trunnions, out to the arms
      const pitch = node([[inA(new THREE.CylinderGeometry(Dm.r, Dm.r, Dm.x1 - Dm.x0, 32).rotateZ(Math.PI / 2).translate((Dm.x0 + Dm.x1) / 2, 0, 0)), 'armour'], [inA(merge(steel)), 'steelDark'],
        [inA(new THREE.CylinderGeometry(Ls.r, Ls.r, 0.02, 32).rotateZ(Math.PI / 2).translate(Ls.x1 - 0.012, 0, 0)), 'lens']], null, { role: 'pitch', pos: [-R.T, 0, 0] });
      const yaw = node([[inA(merge([new THREE.CylinderGeometry(R.ring * 0.8, R.ring * 0.8, d.h * 0.06, 32).translate(0, d.h * 0.03, 0),
        ...[1, -1].map((s) => box(A.x1 - A.x0, A.y1 - A.y0, A.hz * 2, 0, (A.y0 + A.y1) / 2, s * A.z))])), 'armour']], [pitch], { role: 'yaw' });
      return node([[new THREE.CylinderGeometry(R.ring, R.ring * 1.06, R.yb + d.h / 2, 32).translate(0, (R.yb - d.h / 2) / 2, 0), 'steelDark']], [node([], [yaw], { rot: [0, 0, -Math.PI / 2], pos: [0, R.yb, 0] })]);
    },
    // The roof cage: four corner posts on feet, a frame round the top and slats across it (one mesh, in the armour's paint)
    cage(d) {
      const L = drLayout(d), w = d.w, h = d.h, D = d.depth || w, s = L.s, t = h / 2, gs = [];
      for (const [x, z] of L.posts) gs.push(box(s, h, s, x, 0, z), box(s * 1.5, s * 0.4, s * 1.5, Math.sign(x) * (w / 2 - s * 0.75), -t + s * 0.2, Math.sign(z) * (D / 2 - s * 0.75)));
      for (const sz of [-1, 1]) gs.push(box(w, s * 0.65, s, 0, t - s * 0.325, sz * (D / 2 - s / 2)));
      for (const sx of [-1, 1]) gs.push(box(s, s * 0.65, D - 2 * s, sx * (w / 2 - s / 2), t - s * 0.325, 0));
      for (let i = 0; i <= L.slats; i++) gs.push(box(s * 0.6, s * 0.7, D - 2 * s, -w / 2 + s + ((w - 3 * s) * i) / L.slats + s * 0.3, t - s * 0.55, 0));
      return node([[merge(gs), 'armour']]);
    },
  };

  // ------------------------------------------------------------------ 5th-generation look-alikes
  // A loft (us5Lofts) as pieces [geometry, kind]: quads between its rings, faceted across (each face keeps its own
  // normal, so the chines stay crisp) and smooth along; a smooth loft is rounded across too. Body faces that look
  // sideways take the 2D art (hull, projected from the side as the lathe's are), the others the paint (skin: its
  // camouflage laid on in metres); caps close its ends (a duct's front is its dark inlet, a little inside the lip).
  const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], crs3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit3 = (n) => { const l = Math.hypot(n[0], n[1], n[2]) || 1; return [n[0] / l, n[1] / l, n[2] / l]; };
  function us5LoftGeo(L, d) {
    const R = L.rings, nR = R.length, M = R[0].length, E = L.open ? M - 1 : M, body = L.kind === 'body', T = US5_CAMO_TILE;
    const skip = new Set((L.skip || []).map(([i, k]) => i * 1000 + k)), [tw, th] = texSize(d), ku = 1 - 10 / tw, kv = 1 - 10 / th;
    const mid = (r) => { const c = [0, 0, 0]; for (const q of r) { c[0] += q[0] / M; c[1] += q[1] / M; c[2] += q[2] / M; } return c; };
    const cen = R.map(mid);
    const FN = []; // each quad's outward normal (from its diagonals, so a quad closing to a point has one too)
    for (let i = 0; i + 1 < nR; i++) {
      const row = [];
      for (let k = 0; k < E; k++) {
        const k1 = (k + 1) % M, A = R[i][k], B = R[i][k1], C = R[i + 1][k1], D = R[i + 1][k];
        let n = unit3(crs3(sub3(C, A), sub3(D, B)));
        const ox = (A[0] + B[0] + C[0] + D[0]) / 4 - (cen[i][0] + cen[i + 1][0]) / 2, oz = (A[2] + B[2] + C[2] + D[2]) / 4 - (cen[i][2] + cen[i + 1][2]) / 2;
        if (n[0] * ox + n[2] * oz < 0) n = [-n[0], -n[1], -n[2]];
        row.push(n);
      }
      FN.push(row);
    }
    const fn = (i, k) => (i < 0 || i >= nR - 1 || (L.open && (k < 0 || k >= E)) ? null : FN[i][((k % M) + M) % M]);
    const vn = (i, kq, kp) => { // the normal at ring i, point kp, for the quad on edge kq
      const s = [0, 0, 0], add = (n) => { if (n) { s[0] += n[0]; s[1] += n[1]; s[2] += n[2]; } };
      if (L.smooth) { for (const ii of [i - 1, i]) for (const kk of [kp - 1, kp]) add(fn(ii, kk)); } else { add(fn(i - 1, kq)); add(fn(i, kq)); }
      return unit3(s);
    };
    const G = { hull: [[], [], [], []], skin: [[], [], [], []], other: [[], [], [], []] }; // positions, normals, uvs, indices
    const put = (g, P, N, side) => {
      g[0].push(P[0], P[1], P[2]); g[1].push(N[0], N[1], N[2]);
      if (side) { const ins = Math.abs(N[2]) < 0.7; g[2].push((P[0] * (ins ? ku : 1)) / d.w + 0.5, (P[1] * (ins ? kv : 1)) / d.h + 0.5); } else g[2].push(P[2] / T, P[1] / T);
      return g[0].length / 3 - 1;
    };
    const same = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 1e-6;
    const tri = (g, n, a, b, c) => { // wound to face along n
      const P = g[0], pa = [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]], w = crs3(sub3([P[b * 3], P[b * 3 + 1], P[b * 3 + 2]], pa), sub3([P[c * 3], P[c * 3 + 1], P[c * 3 + 2]], pa));
      if (w[0] * n[0] + w[1] * n[1] + w[2] * n[2] >= 0) g[3].push(a, b, c); else g[3].push(a, c, b);
    };
    for (let i = 0; i + 1 < nR; i++) for (let k = 0; k < E; k++) {
      if (skip.has(i * 1000 + k)) continue;
      const k1 = (k + 1) % M, n = FN[i][k], side = body && Math.abs(n[2]) >= 0.45, g = body ? (side ? G.hull : G.skin) : G.other;
      const V = [[i, k], [i, k1], [i + 1, k1], [i + 1, k]].map(([ii, kp]) => put(g, R[ii][kp], vn(ii, k, kp), side));
      if (!same(R[i][k], R[i][k1])) tri(g, n, V[0], V[1], V[2]);
      if (!same(R[i + 1][k], R[i + 1][k1])) tri(g, n, V[0], V[2], V[3]);
    }
    const out = [];
    for (const [key, kind] of [['hull', 'hull'], ['skin', 'skin'], ['other', L.kind]]) if (G[key][3].length) out.push([geo(...G[key]), kind]);
    // caps: a fan from the middle of the end ring, facing away from the loft
    const caps = L.caps === 'both' ? [0, nR - 1] : L.caps === 'front' ? [nR - 1] : L.caps === 'back' ? [0] : [];
    for (const i of caps) {
      const r = R[i], C = cen[i], nb = cen[i === 0 ? 1 : nR - 2], dir = unit3(sub3(C, nb)), kind = L.capKind || (body ? 'skin' : L.kind), ins = L.inset || 0;
      if (r.every((q) => same(q, r[0]))) continue; // (it ends in a point)
      const g = [[], [], [], []], at = (q) => [q[0] - dir[0] * ins, q[1] - dir[1] * ins, q[2] - dir[2] * ins];
      const c0 = put(g, at(C), dir, false), ids = r.map((q) => put(g, at(q), dir, false));
      for (let k = 0; k < M; k++) tri(g, dir, c0, ids[k], ids[(k + 1) % M]);
      out.push([geo(...g), kind]);
    }
    return out;
  }
  // Painted fittings (skin pieces that aren't lofts: doors, nozzle sidewalls) get their camouflage in metres, each face
  // mapped on the two axes it lies along (the lofts' skin faces already are). Walks plain sub-nodes too.
  function us5SkinUV(items) {
    for (const it of items) {
      if (Array.isArray(it)) {
        const [g, kind] = it;
        if (kind !== 'skin' || g.userData.us5uv) continue;
        g.userData.us5uv = true;
        const P = g.attributes.position, N = g.attributes.normal, uv = new Float32Array(P.count * 2), T = US5_CAMO_TILE;
        for (let i = 0; i < P.count; i++) {
          const ax = Math.abs(N.getX(i)), ay = Math.abs(N.getY(i)), az = Math.abs(N.getZ(i));
          const [u, v] = az >= ax && az >= ay ? [P.getX(i), P.getY(i)] : ax >= ay ? [P.getZ(i), P.getY(i)] : [P.getX(i), P.getZ(i)];
          uv[i * 2] = u / T; uv[i * 2 + 1] = v / T;
        }
        g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      } else if (it && it.pieces) { us5SkinUV(it.pieces); us5SkinUV(it.subs || []); }
    }
  }
  // A thin plate (a door) from edge a to edge b (points [x, z]) over y0..y1, its middle at the origin's offset (in the
  // frame of whatever holds it).
  function us5Slab(a, b, y0, y1, t = 0.03) {
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 0.01;
    return new THREE.BoxGeometry(L, Math.abs(y0 - y1), t).rotateY(Math.atan2(-dz, dx)).translate((a[0] + b[0]) / 2, (y0 + y1) / 2, (a[1] + b[1]) / 2);
  }
  // A box with one face left open (faces: +x, -x, +y, -y, +z, -z), the inside of a bay.
  function us5OpenBox(x0, x1, y0, y1, z0, z1, open) {
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), idx = g.index.array, keep = [];
    for (let f = 0; f < 6; f++) if (f !== open) for (let i = f * 6; i < f * 6 + 6; i++) keep.push(idx[i]);
    g.setIndex(keep); g.clearGroups();
    return g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  }
  // A missile along y, centred on 0: a white body, its seeker and two sets of fins (aim9: slim, canards at the front).
  function us5Missile(kind, len) {
    const r = kind === 'aim9' ? 0.065 : 0.09, b = -len / 2, t = len / 2, list = [];
    list.push([new THREE.LatheGeometry([v2(0, b), v2(r * 0.9, b + 0.01), v2(r, b + 0.05), v2(r, t - r * 3.4), v2(r * 0.6, t - r * 1.2), v2(0, t)], 14), 'store'],
      [new THREE.SphereGeometry(r * 0.62, 10, 8).translate(0, t - r * 1.15, 0), kind === 'aim9' ? 'gunmetal' : 'steelLight']);
    const fins = (y, span, ch) => { for (let f = 0; f < 2; f++) list.push([box(2 * (r + span), ch, 0.014, 0, y, 0).rotateY((f * Math.PI) / 2 + Math.PI / 4), 'steelDark']); };
    fins(b + 0.13, kind === 'aim9' ? 0.15 : 0.16, 0.24);
    fins(kind === 'aim9' ? t - len * 0.2 : 0.05, kind === 'aim9' ? 0.08 : 0.13, kind === 'aim9' ? 0.13 : 0.3);
    return list;
  }
  // The fittings that aren't lofts: canopy and pilot, the bays' doors and stores, the nozzles, the fins, the gear, the gun.
  const US5_FIT = {
    nose22(d, flip, list) { list.push([new THREE.SphereGeometry(0.13, 16, 12).translate(-0.98, -1.35, 0), 'helmet'], [box(0.2, 0.12, 0.42, -0.86, -1.72, 0), 'ink']); },
    nose35(d, flip, list) {
      list.push([new THREE.SphereGeometry(0.13, 16, 12).translate(-1.06, -1.25, 0), 'helmet'], [box(0.2, 0.12, 0.42, -0.93, -1.62, 0), 'ink']);
      // the canopy's frame: a dark bow across it towards the back, just proud of the glass
      const C = us5Lofts(d).find((q) => q.canopy).rings, R = C.reduce((m, r) => (Math.abs(r[0][1] + 2.3) < Math.abs(m[0][1] + 2.3) ? r : m), C[0]);
      const bow = (y) => R.map((q) => [q[0] + (q[0] - R[0][0]) * 0.05, y, q[2] * 1.05]);
      for (const [g, kind] of us5LoftGeo({ rings: [bow(-2.42), bow(-2.28)], kind: 'ink', open: true, smooth: true }, d)) list.push([g, kind]);
      // the targeting camera's faceted window under the chin
      const bot = (y) => us5Lerp(US5_N35, y)[1], dia = (y, k) => [[bot(y) - 0.02, y, 0], [bot(y) + 0.06 * k, y, 0.13 * k], [bot(y) + 0.13 * k, y, 0], [bot(y) + 0.06 * k, y, -0.13 * k]];
      for (const [g, kind] of us5LoftGeo({ rings: [dia(0.05, 0), dia(0.2, 1), dia(0.62, 1), dia(0.85, 0)], kind: 'glass' }, d)) list.push([g, kind]);
    },
    intake22(d, flip, list, subs) { // a side bay in each duct: the door swings out and up, the missile out on its arm
      const B = US5_BAYS.intake22, D = B.doors[0], duct = us5Lofts(d).find((q) => q.duct), R1 = duct.rings[1], R2 = duct.rings[2];
      const avg = (i) => [(R1[i][0] + R2[i][0]) / 2, (R1[i][2] + R2[i][2]) / 2], hi = avg(D[0]), fo = avg(D[1]), yc = (B.y0 + B.y1) / 2;
      for (const s of [-1, 1]) { // left, then right: the stores' order (combat fires the last one first)
        // the bay: a dark pocket behind the door's hole in the duct wall (open towards the hole)
        const ring = (y, R) => [R[D[0]], [R[D[0]][0] + 0.04, y, R[D[0]][2] - 0.42], [R[D[1]][0] - 0.03, y, R[D[1]][2] - 0.3], R[D[1]]].map((q) => [q[0], y, s * q[2]]);
        for (const [g, kind] of us5LoftGeo({ rings: [ring(B.y1, R2), ring(B.y0, R1)], kind: 'intake', open: true, caps: 'both' }, d)) list.push([g, kind]);
        subs.push({ role: 'hinge', axis: 'y', open: s * D[2], pos: [hi[0], 0, s * hi[1]],
          pieces: [[us5Slab([0, 0], [fo[0] - hi[0], s * (fo[1] - hi[1])], B.y0, B.y1), 'skin']],
          subs: [node(us5Missile('aim9', 2.7), null, { role: 'store', pos: [B.at[0] - hi[0], yc, s * (B.at[1] - hi[1])] })] });
      }
    },
    bay22(d, flip, list, subs) { us5BellyBay(d, list, subs, US5_BAYS.bay22, [[-0.95, 0.95]]); },
    bay35(d, flip, list, subs) { us5BellyBay(d, list, subs, US5_BAYS.bay35, [[0.12, 0.9], [-0.9, -0.12]]); },
    eng22(d, flip, list, subs) { // fixed sidewalls; the flaps and the exit swivel (pivot) about the throat with the stick
      const N = US5_NOZ22, sh = new THREE.Shape();
      N.side.forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y)));
      for (const z of [-N.hw - 0.04, N.hw]) list.push([new THREE.ExtrudeGeometry(sh, { depth: 0.04, bevelEnabled: false }).translate(0, 0, z), 'skin']);
      const fl = (s) => orient(new THREE.BoxGeometry(0.05, Math.hypot(N.x0 - N.x1, N.len), 2 * N.hw), [s * N.x0, 0, 0], [s * N.x1, -N.len, 0]);
      subs.push({ role: 'pivot', pos: [0, N.hinge, 0], pieces: [[merge([fl(-1), fl(1)]), 'steelDark'],
        [new THREE.PlaneGeometry(2 * N.x1 - 0.06, 2 * N.hw - 0.02).rotateX(Math.PI / 2).translate(0, -N.len + 0.08, 0), 'nozzle'],
        [new THREE.PlaneGeometry(2 * N.x0 - 0.06, 2 * N.hw - 0.02).rotateX(Math.PI / 2).translate(0, -0.06, 0), 'nozzle']], subs: [] });
    },
    eng35(d, flip, list) { // a long round nozzle, its trailing edge cut in teeth, glowing inside
      const N = US5_NOZ35, n = N.teeth, P = [], I = [];
      list.push([new THREE.LatheGeometry([v2(N.r0, N.y0), v2((N.r0 + N.r1) / 2 + 0.02, (N.y0 + N.y1) / 2), v2(N.r1, N.y1)], 32), 'tile'],
        [new THREE.LatheGeometry([v2(N.r1 - 0.04, N.y1), v2(N.r0 - 0.08, N.y0 + 0.1)], 32), 'nozzle'],
        [new THREE.CircleGeometry(N.r1 * 0.8, 24).rotateX(Math.PI / 2).translate(0, N.y0 - 0.25, 0), 'nozzle']);
      for (let i = 0; i < n; i++) { // the teeth, each a thin triangle (both faces: its own corners for each)
        const a0 = (i / n) * TAU, a1 = ((i + 1) / n) * TAU, am = (a0 + a1) / 2, o = P.length / 3;
        const tri = [N.r1 * Math.cos(a0), N.y1, N.r1 * Math.sin(a0), N.r1 * Math.cos(a1), N.y1, N.r1 * Math.sin(a1), (N.r1 - 0.025) * Math.cos(am), N.y1 - 0.15, (N.r1 - 0.025) * Math.sin(am)];
        P.push(...tri, ...tri);
        I.push(o, o + 1, o + 2, o + 3, o + 5, o + 4);
      }
      list.push([geo(P, null, null, I), 'tile']);
    },
    fin(d, flip, list) { // the fin flat in its own plane, then leaned out by its cant about its root; painted with its 2D art
      const s = flip ? -1 : 1, xi = -s * d.w / 2, Ls = d.w / Math.cos(d.cant), t = d.h / 2, white = lin('#eef1f4');
      const g = sweep([{ o: [xi, t, 0], A: [0, -1, 0], B: [0, 0, 1], c: d.h, t: 0.075, col: white }, { o: [xi + s * Ls, t - d.tipLE, 0], A: [0, -1, 0], B: [0, 0, 1], c: d.tipC, t: 0.035, col: white }], 'foil');
      g.translate(-xi, 0, 0).rotateY(-s * d.cant).translate(xi, 0, 0);
      g.computeVertexNormals();
      list.push([projUV(g, d, true), 'hull']);
    },
    gun(d, flip, list, subs) { // a low fairing (blending in towards the body, -z) with the port at the front; the door opens to fire
      const b = flip ? 1 : -1, w = d.w, t = d.h / 2, base = b * w / 2;
      const arch = (y, hg, z0, z1) => { const R = []; for (let i = 0; i <= 10; i++) { const a = Math.PI * (1 - i / 10); R.push([base - b * hg * Math.pow(Math.sin(a), 0.5), y, (z0 + z1) / 2 + ((z1 - z0) / 2) * Math.cos(a)]); } return R; };
      const H = w * 0.55; // (a low hump, most of the part's height is down in the wing root)
      for (const [g, kind] of us5LoftGeo({ rings: [arch(-t, 0.01, -0.5, 0.0), arch(-t + 0.6, H * 0.85, -0.6, 0.2), arch(t - 0.4, H, -0.6, 0.22), arch(t, H * 0.6, -0.45, 0.14)], kind: 'body', open: true, smooth: true }, d)) list.push([g, kind]);
      list.push([box(H * 0.55, 0.05, 0.2, base - b * H * 0.42, t - 0.02, -0.02), 'intake']); // the port
      for (const o of [-0.06, 0.02]) list.push([rod([base - b * H * 0.42, t - 0.6, o], [base - b * H * 0.42, t - 0.06, o], 0.025, 8), 'gunmetal']);
      subs.push({ role: 'hinge', axis: 'z', open: b * 1.0, pos: [base - b * (H + 0.012), t - 0.42, -0.08], pieces: [[box(0.025, 0.42, 0.28, 0, 0.21, 0), 'skin']], subs: [] }); // (a door on top, ahead of the port's hump, lifts as it fires)
    },
    gear(d, flip, list, subs) { // a tall leg (its top inside the body) to one wheel beside it, and the gear door
      const g = wheelGeom(dummy(d, flip)), s = flip ? -1 : 1, r = g.r, W = clamp(r * 0.62, 0.18, 0.3), top = -s * (d.w / 2 + 0.35), zl = -(W / 2 + 0.07);
      list.push([rod([top, 0, zl], [g.x - s * r * 0.55, 0, zl], 0.075, 12), 'steelLight'], [rod([g.x - s * r * 0.6, 0, zl], [g.x, g.y, zl], 0.055, 10), 'steel'],
        [rod([g.x, g.y, zl], [g.x, g.y, 0], 0.045, 8), 'steel'], [box(0.06, 0.3, 0.05, (top + g.x) / 2, 0.12, zl), 'steelDark']);
      for (const z of d.twinZ ? [0.3] : [0.22, -0.22]) list.push([box(0.42, d.h, 0.025, top + s * 0.26, 0, z), 'gearDoor']); // the gear doors, hanging open beside the leg
      subs.push(...wheelPair(g.x, g.y, 0, r, W));
    },
  };
  // A belly bay: the cavity (open below), the doors on hinges, the missiles inside in the order they go.
  function us5BellyBay(d, list, subs, B, spans) {
    const R1 = us5Lofts(d)[0].rings[1], R2 = us5Lofts(d)[0].rings[2], half = (f) => { const a = us5At(R1, f), b = us5At(R2, f); return [(a[0] + b[0]) / 2, (a[2] + b[2]) / 2]; };
    const floor = Math.min(...B.doors.map((D) => half(D[0])[0])); // (the bay's floor is flat: its doors' plane)
    for (const [z0, z1] of spans) list.push([us5OpenBox(B.roof, floor, B.y1, B.y0, z0 + 0.01, z1 - 0.01, 0), 'intake']);
    for (const D of B.doors) {
      const h = half(D[0]), f = half(D[1]);
      subs.push({ role: 'hinge', axis: 'y', open: D[2], pos: [h[0], 0, h[1]], pieces: [[us5Slab([0, 0], [f[0] - h[0], f[1] - h[1]], B.y0, B.y1), 'skin']], subs: [] });
    }
    for (const q of d.bayRack) subs.push(node(us5Missile(B.msl, Math.min(3.4, B.y0 - B.y1 - 0.15)), null, { role: 'store', pos: [B.mx, q[1], q[2]] }));
  }

  function recipe(d) {
    if (d.body3d && BUILD[d.body3d]) return d.body3d;
    if (d.shape === 'sep' && d.side) return 'box';
    return RECIPE[d.shape] || (LATHE.has(d.shape) ? 'lathe' : 'extrude');
  }

  // skin: only wings take it into their geometry; everything else is painted by its materials.
  // [WP16a] A ship part's model is the models' contract's (shipModel: per paint and context, its pieces' runs); ctx: its
  // context (VesselMesh's; none: the context of a ship of that one part).
  function model(d, flip, skin, ctx) {
    if (d.gv) flip = false; // (the ground update's shapes are the same either way round)
    if (d.ship) return shipModel(d, skin, ctx);
    if (d.gv && tankOn(d)) return tankModel(d, skin, ctx); // [tank models]
    const r = recipe(d), s = SKIN_GEO.has(r) ? cleanSkin(skin, d) : null, key = d.type + (flip ? '|f' : '') + (s ? '|s:' + s : '');
    let m = models.get(key);
    if (!m) { m = BUILD[r](d, flip, s); m.anim = m.anim || {}; models.set(key, m); }
    return m;
  }

  // [tank models] A ground part's detailed model (tankmodels.js, TankModels.build): its armour as before (a hull's or plate
  // turret's prism, a cast turret's lathe, a track's belt loop: the hit and clash shapes) in its bare texture, and its
  // fittings built to the ships' models' contract (classed pieces, tankVC and tankCamo: the paint in the vertices). Cached
  // per type, its context's key (TankModels.key: the vehicle's look, the part's side, the fittings other parts leave out)
  // and paint. TM.off (Parts3D.tankModels = false): the recipes from before, for every ground part.
  const TM = { off: false };
  const tankOn = (d) => !TM.off && !d.ship && typeof TankModels !== 'undefined' && TankModels.has(d);
  function tankModel(d, skin, ctx) {
    const s = cleanSkin(skin, d), k = TankModels.key(d, ctx), key = d.type + '|tm:' + k + (s ? '|s:' + s : '');
    let m = models.get(key);
    if (!m) { m = TankModels.build(d, s ? SKINS[s] : null, ctx || null); m.anim = m.anim || {}; m.tm = true; shipRuns(m); models.set(key, m); }
    return m;
  }
  // the parts' attachments (shipLayout leaves them out): a sum that moves when a part is put on another
  function tmAttSig(parts) { let s = 0; for (let i = 0; i < parts.length; i++) { const a = parts[i].att; if (a != null) s += (i + 1) * 0.618 + (a % 9973) * 1.37; } return s; }
  // its context in a vessel (VesselMesh.tmCtxOf: worked out for all its parts at once, kept per part object, so a split or
  // a lost part builds nothing new; the hangar's afresh on every change of layout)
  const TM_CTX = new WeakMap();
  // what a tank rig draws at its vessel's tier (t: 0 near, 1, 2 far; VesselMesh.tmTier): its classed meshes' ranges as a
  // ship's ([mid | near | fine], [mid | near], [midOnly | mid]); its phased meshes (a track's links, its wheels' bolts)
  // drawn only at 0 and 1, gvAnim picking the phase
  // (t null: the hangar's, everything; xray: X-ray's, the far model: plain wheels, no fittings but the big ones)
  function tmApply(rig, t, xray) {
    if (!xray) rig.tmT = t;
    for (const mesh of rig.meshes) {
      const U = mesh.userData, R = U.runs;
      if (!R || !R.own) continue;
      if (U.ph) { U.phOn = !xray && (t == null || t <= 1); tmPhase(rig, mesh); continue; }
      U.range = xray || t >= 2 ? runSpan(R, 'midOnly', 'mid') : t === 1 ? runSpan(R, 'mid', 'near') : runSpan(R, 'mid', 'fine');
    }
  }
  // a phased mesh's range: the phase of the belt's run (a link's pitch) or its wheels' turn (a bolt circle's) it is at
  function tmPhase(rig, mesh) {
    const U = mesh.userData, F = U.ph, R = U.runs;
    if (!U.phOn) { U.range = [R.near[0], 0]; return; }
    const v = F.by === 'belt' ? rig.bd || 0 : -(rig.bd || 0) / F.r, q = ((v % F.period) + F.period) % F.period, k = Math.min(F.n - 1, Math.floor((q / F.period) * F.n));
    U.range = [R.near[0] + k * F.each, F.each];
  }

  // ------------------------------------------------------------------ airframe skins (the planes' detail pass)
  // The stock planes' own parts (PLANE_PARTS) and the look-alike jets' (ru*, us4*, us5*) wear a skin in 3D: panel lines
  // that run round the body at its frames and along it at its seams, rivet rows, access panels with their screws,
  // fabric's stringers, rib tapes and lacing, a canopy's sill in shadow, grime under the belly, rain streaks and exhaust
  // soot running aft. All of it is painted into the part's own texture (paint), after its 2D art, over the art alone
  // (source-atop: the outline is the art's), so the 2D view, the geometry, the draw calls and the shaders stay as they
  // were. A wing's lines are in its vertex colours (wingGeo: AFW). AF.off (Parts3D.planeSkin = false): the plain paint.
  const AF = { off: false };
  // the kind of skin each family wears: frame (m between the lines round the body, 0 none), seams (fractions of the
  // body's height down from its top), rivet (m between rivets, 0 none), la (a line's darkness), panels (a metre),
  // grime (under the belly), streak (a metre), fabric (stringers and rib tapes instead of plates), tail (soot over that
  // many metres at the tail end)
  const AF_KIND = {
    metal: { frame: 0.8, seams: [0.3, 0.68], rivet: 0.07, ra: 0.2, la: 0.34, panels: 0.45, grime: 0.2, streak: 0.5, wing: { rib: 0.7, spars: [0.22, 0.6], hinge: 0.74, la: 0.15 } },
    heavy: { frame: 0.9, seams: [0.24, 0.5, 0.76], rivet: 0.06, ra: 0.28, la: 0.36, panels: 0.3, grime: 0.24, streak: 0.7, wing: { rib: 0.8, spars: [0.22, 0.6], hinge: 0.74, la: 0.17 } },
    liner: { frame: 1.6, seams: [0.22, 0.47, 0.8], rivet: 0.09, ra: 0.16, la: 0.28, panels: 0.22, grime: 0.12, streak: 0.35, wing: { rib: 1.4, spars: [0.18, 0.62], hinge: 0.76, la: 0.11 } },
    jet: { frame: 1.05, seams: [0.32, 0.64], rivet: 0.06, ra: 0.1, la: 0.3, panels: 0.8, screws: true, grime: 0.15, streak: 0.4, wing: { rib: 0.9, spars: [0.25, 0.6], hinge: 0.76, la: 0.13 } },
    stealth: { frame: 2.2, seams: [0.5], rivet: 0, la: 0.15, panels: 0.22, grime: 0.08, streak: 0.18, wing: { rib: 0, spars: [], hinge: 0.8, la: 0.08 } },
    fabric: { fabric: true, frame: 0.42, seams: [0.14, 0.28, 0.42, 0.56, 0.7, 0.84], lace: 0.94, la: 0.16, grime: 0.22, streak: 0.4, wing: { rib: 0.32, spars: [], hinge: 0.78, la: 0.1 } },
    cowl: { frame: 0.5, seams: [0.45], rivet: 0.11, ra: 0.3, fast: true, la: 0.36, panels: 0, grime: 0.28, streak: 0.6, wing: null },
    comp: { frame: 0, seams: [], la: 0.22, panels: 0.08, grime: 0.05, streak: 0.12, wing: { rib: 0, spars: [], hinge: 0.8, la: 0.09 } },
  };
  const AF_FAMILY = { Mustang: 'metal', Skylark: 'metal', Catalyna: 'heavy', Hornet: 'jet', Viper: 'jet', Kestrel: 'jet', Jumbo: 'liner', Stratobomber: 'liner',
    Spectre: 'stealth', Albatross: 'comp', Camel: 'fabric', Barnstormer: 'fabric', Bushhopper: 'fabric' };
  const AF_PART = { camCowl: 'cowl', bhCowl: 'cowl', mstCowl: 'cowl', skCowl: 'cowl', cnPylon: 'metal' };
  // soot: [family, from (the plane's station, m), to, where (fraction down the body, or x from the thrust line with abs), width (m), darkness]
  const AF_SOOT = [['Mustang', 8.45, 4.4, 'stacks', 0.3, 0.8], ['Skylark', null, 1.6, 0.86, 0.14, 0.32], ['Bushhopper', null, 1.6, 0.84, 0.13, 0.32],
    ['Camel', null, 2.4, 0.72, 0.32, 0.3], ['Barnstormer', null, 2.2, 0.62, 0.22, 0.28]];
  const AF_TAIL = { hnAft: 1.0, vpAft: 1.0, ksAft: 1.1, jbAft: 0.5, bmAft: 0.5, spBody: 0.6, us5Aft22: 0.9, us5Aft35: 0.9 };
  // whether a part wears a skin, and which
  function afKind(d) {
    if (AF.off || !d || !d.type) return null;
    const own = typeof PLANE_PARTS !== 'undefined' && hasOwn(PLANE_PARTS, d.type), jet = /^(ru|us4|us5)/.test(d.type);
    if (!own && !jet) return null;
    const k = AF_PART[d.type] || (own ? AF_FAMILY[d.family] : d.stealth || /^us5/.test(d.type) ? 'stealth' : 'jet');
    return k ? AF_KIND[k] : null;
  }
  function afRand(s) { // a stream of numbers in [0, 1) from the part's key (mulberry32): the same skin every time
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  // The skin over one view of the art (x0..x0+W columns): each row's extent read from the art's own pixels (its bleed of
  // 3 px taken off), then the details drawn row by row in pixels. plan: the top view (no belly, no sill).
  function afView(ctx, d, K, W, H, x0, plan, S) {
    const id = ctx.getImageData ? ctx.getImageData(x0, 0, W, H) : null, img = id && id.data, a = new Int16Array(H).fill(-1), b = new Int16Array(H).fill(-1);
    if (!img || typeof img.length !== 'number' || img.length < W * H * 4) return; // (no pixels to read: a stand-in canvas, the Node tests')
    for (let j = 0; j < H; j++) {
      let l = -1, r = -1;
      for (let i = 0; i < W; i++) if (img[(j * W + i) * 4 + 3] > 200) { if (l < 0) l = i; r = i; }
      if (l >= 0 && r - l > 8) { a[j] = l + 3; b[j] = r - 3; }
    }
    const ky = H / d.h, kx = plan ? W / (d.depth || d.w) : W / d.w, rnd = afRand(d.type + (plan ? '|p' : '')), dark = S && skinLum(S.base) < 0.25;
    const ink = (al) => `rgba(14,16,20,${al})`, lit = (al) => `rgba(255,255,255,${dark ? al * 1.6 : al})`;
    const rows = []; for (let j = 0; j < H; j++) if (a[j] >= 0) rows.push(j);
    if (!rows.length) return;
    const top = rows[0], bot = rows[rows.length - 1], at = (j, k) => x0 + Math.round(a[j] + (b[j] - a[j]) * k);
    const sta = (j) => (H / 2 - j - 0.5) / ky + (d.plY != null ? d.plY : d.h / 2); // (the plane's station at row j, m)
    ctx.save(); ctx.globalCompositeOperation = 'source-atop';
    // grime: the lower third of the body darker towards the belly (the art's paler belly under it), then a faint dusting all over
    if (!plan && K.grime) for (const j of rows) {
      const g0 = at(j, 0.58), g1 = x0 + b[j] + 3;
      if (g1 - g0 < 2) continue;
      const gr = ctx.createLinearGradient(g0, 0, g1, 0);
      gr.addColorStop(0, 'rgba(46,38,28,0)'); gr.addColorStop(1, `rgba(46,38,28,${K.grime})`);
      ctx.fillStyle = gr; ctx.fillRect(g0, j, g1 - g0, 1);
    }
    // soot from the engine's exhaust, running aft (down the rows) and fading
    const sootOf = AF_SOOT.filter((q) => q[0] === d.family);
    for (const [, s0, s1, where, wd, dk] of sootOf) {
      const fam = Object.keys(PLANE_PARTS).filter((k) => PLANE_PARTS[k].family === d.family && PLANE_PARTS[k].shape === 'ruLoft');
      const cw = fam.filter((k) => /Cowl/.test(k)), front = s0 != null ? s0 : Math.max(...fam.map((k) => PARTS[k].plY + PARTS[k].h / 2)) - 0.05;
      const end = s0 != null ? s1 : (cw.length ? Math.max(...cw.map((k) => PARTS[k].plY - PARTS[k].h / 2)) : front) - s1;
      let xAbs = null;
      if (where === 'stacks') { const c = PARTS.mstCowl, s = ruAt(c, 7.9 - (c.plY - c.h / 2)); xAbs = s.mid - (s.mid - s.top) * 0.45 + c.plX; }
      for (const j of rows) {
        const st = sta(j);
        if (st > front || st < end || plan) continue;
        const f = (front - st) / Math.max(0.1, front - end), al = dk * Math.pow(1 - f, 1.4);
        const cx = xAbs != null ? x0 + W / 2 + (xAbs - d.plX) * kx : at(j, where), hw = (wd * (0.6 + f * 0.8) * kx) / 2;
        const gr = ctx.createLinearGradient(cx - hw, 0, cx + hw, 0);
        gr.addColorStop(0, 'rgba(18,15,12,0)'); gr.addColorStop(0.45, `rgba(18,15,12,${al})`); gr.addColorStop(0.6, `rgba(18,15,12,${al})`); gr.addColorStop(1, 'rgba(18,15,12,0)');
        ctx.fillStyle = gr; ctx.fillRect(cx - hw, j, hw * 2, 1);
      }
    }
    const tail = AF_TAIL[d.type] || ((d.ru === 'jet' || /Eng/.test(d.type)) && d.air ? 0.9 : 0); // (heat and soot at a jet's tail end)
    if (tail && !plan) for (const j of rows) { const f = 1 - (bot - j) / (tail * ky); if (f > 0) { ctx.fillStyle = `rgba(30,26,22,${0.34 * f * f})`; ctx.fillRect(x0 + a[j] - 3, j, b[j] - a[j] + 6, 1); } }
    // rain streaks from the panels' edges, aft
    const nS = Math.round(K.streak * d.h * (plan ? 1 : 1.6));
    for (let i = 0; i < nS; i++) {
      const j0 = top + Math.floor(rnd() * (bot - top)), k = 0.08 + rnd() * 0.86, len = (0.3 + rnd() * 1.2) * ky, w = 1 + Math.floor(rnd() * 3), al = 0.04 + rnd() * 0.06;
      if (a[j0] < 0) continue;
      const x = at(j0, k), gr = ctx.createLinearGradient(0, j0, 0, j0 + len);
      gr.addColorStop(0, `rgba(40,34,28,${al})`); gr.addColorStop(1, 'rgba(40,34,28,0)');
      ctx.fillStyle = gr; ctx.fillRect(x, j0, w, len);
    }
    const line = (x, j, n, al) => { ctx.fillStyle = ink(al); ctx.fillRect(x, j, n, 1); ctx.fillStyle = lit(al * 0.4); ctx.fillRect(x, j + 1, n, 1); };
    const seam = (k, al, light) => { // a line along the body, k of the way down
      for (let j = top; j <= bot; j++) { if (a[j] < 0) continue; const x = at(j, k); ctx.fillStyle = light ? lit(al) : ink(al); ctx.fillRect(x, j, 1, 1); ctx.fillStyle = light ? ink(al) : lit(al * 0.4); ctx.fillRect(x + 1, j, 1, 1); }
    };
    // frames round the body (and a joint line at each end of the part), with their rivets
    const fr = [top + 1, bot - 1];
    if (K.frame) { let last = sta(top); for (let j = top + 1; j < bot; j++) { const s = sta(j); if (Math.floor(s / K.frame) !== Math.floor(last / K.frame) && j - top > 3 && bot - j > 3) fr.push(j); last = s; } }
    for (const j of fr) {
      if (a[j] < 0) continue;
      if (K.fabric) { ctx.fillStyle = lit(0.045); ctx.fillRect(x0 + a[j], j - 1, b[j] - a[j], 3); ctx.fillStyle = ink(0.1); for (let x = a[j]; x < b[j]; x += 3) ctx.fillRect(x0 + x, j, 1, 1); continue; }
      line(x0 + a[j], j, b[j] - a[j] + 1, K.la);
      if (K.rivet) { const p = Math.max(2, Math.round(K.rivet * kx)); ctx.fillStyle = ink(K.ra); for (let x = a[j] + 1; x < b[j]; x += p) ctx.fillRect(x0 + x, j - 2, K.fast ? 2 : 1, K.fast ? 2 : 1); }
    }
    // seams along it (fabric: its stringers as ridges), with rivets; a fabric body's lacing under it
    for (const k of K.seams) {
      seam(k, K.fabric ? 0.05 : K.la, K.fabric);
      if (K.rivet) { const p = Math.max(2, Math.round(K.rivet * ky)); ctx.fillStyle = ink(K.ra); for (let j = top + 2; j < bot - 1; j += p) if (a[j] >= 0) ctx.fillRect(at(j, k) - 2, j, K.fast ? 2 : 1, K.fast ? 2 : 1); }
    }
    if (K.lace && !plan) { ctx.fillStyle = ink(0.3); for (let j = top + 2; j < bot - 1; j += 4) if (a[j] >= 0) ctx.fillRect(at(j, K.lace) - 1, j, 3, 2); }
    // access panels: rounded plates with their screws, kept off the ends
    const nP = Math.round((K.panels || 0) * d.h * (plan ? 0.6 : 1));
    for (let i = 0; i < nP; i++) {
      const pw = (0.18 + rnd() * 0.32) * ky, ph = (0.12 + rnd() * 0.24) * kx, j = top + 4 + Math.floor(rnd() * Math.max(1, bot - top - pw - 8)), k = 0.15 + rnd() * 0.6;
      if (a[j] < 0 || a[Math.min(bot, Math.round(j + pw))] < 0) continue;
      const x = at(j, k), hh = Math.min(ph, (b[j] - a[j]) * 0.3);
      if (hh < 3 || pw < 3) continue;
      ctx.strokeStyle = ink(K.la * 0.9); ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(x + 0.5, j + 0.5, hh, pw, 2); ctx.stroke();
      ctx.strokeStyle = lit(K.la * 0.35); ctx.beginPath(); ctx.roundRect(x + 1.5, j + 1.5, hh, pw, 2); ctx.stroke();
      if (K.screws) { ctx.fillStyle = ink(0.35); for (const [u, v] of [[2, 2], [hh - 3, 2], [2, pw - 3], [hh - 3, pw - 3]]) ctx.fillRect(Math.round(x + u), Math.round(j + v), 1, 1); }
    }
    // a canopy's sill: its frame dark, a soft shadow on the body under it
    if (!plan && d.shape === 'ruLoft') for (const L of ruLofts(d).glass) {
      for (let i = 0; i + 1 < L.st.length; i++) {
        const s = L.st[i], e = L.st[i + 1], j0 = Math.round(H / 2 - e.y * ky), j1 = Math.round(H / 2 - s.y * ky);
        for (let j = Math.min(j0, j1); j <= Math.max(j0, j1); j++) {
          const t = j1 === j0 ? 0 : (j - j1) / (j0 - j1), m = s.mid + (e.mid - s.mid) * t, x = Math.round(x0 + W / 2 + m * kx);
          ctx.fillStyle = ink(0.55); ctx.fillRect(x - 1, j, 2, 1);
          const gr = ctx.createLinearGradient(x + 1, 0, x + 7, 0); gr.addColorStop(0, ink(0.22)); gr.addColorStop(1, ink(0));
          ctx.fillStyle = gr; ctx.fillRect(x + 1, j, 6, 1);
        }
      }
    }
    ctx.restore();
  }
  // a part's skin over its texture's views (the side, and a us4 body's plan beside it)
  function afSkin(ctx, d, S, W, H, top) {
    const K = afKind(d);
    if (!K) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    afView(ctx, d, K, W, H, 0, false, S);
    if (top) afView(ctx, d, K, W, H, W, true, S);
  }

  // ------------------------------------------------------------------ textures and materials
  // The 2D drawing in flat paint (real lighting does the shading), in the part's skin (drawPart puts it on).
  // Offset copies drawn underneath bleed the edge colours outwards so texture filtering at the silhouette
  // never reaches empty texels.
  function paint(d, flip, skin, at, bare) {
    const [W, H] = texSize(d), cv = document.createElement('canvas'), S = skinFor(skin, d), top = d.shape === 'us4body'; // (a lofted body's texture also has its plan view, on the right)
    const plan = gvPlanned(d); // (a plated part's: its plan and end views below and beside its side view, see plated())
    cv.width = top || plan ? W * 2 : W; cv.height = plan ? H * 2 : H;
    const ctx = cv.getContext('2d'), kx = W / d.w, ky = H / d.h, p = dummy(d, flip, S ? skin : null), flat = PartPaint.flat, ca = PartPaint.camoAt, xr = PartPaint.xray, av = PartPaint.armour, sh = PartPaint.ship, ba = PartPaint.bare;
    PartPaint.flat = true; PartPaint.camoAt = at || null; PartPaint.xray = null; PartPaint.armour = false; PartPaint.ship = null; PartPaint.bare = !!bare; // ([WP16a] a texture is the part's own: never a vessel's context; [tank models] bare: its fittings left out)
    try {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        ctx.setTransform(kx, 0, 0, -ky, W / 2 + Math.cos(a) * 3, H / 2 + Math.sin(a) * 3);
        drawPart(ctx, p, 1e-4);
      }
      ctx.setTransform(kx, 0, 0, -ky, W / 2, H / 2);
      drawPart(ctx, p, 0.9 / Math.min(kx, ky));
      if (top) { ctx.setTransform(W / (d.depth || d.w), 0, 0, -ky, W * 1.5, H / 2); drawPartTop(ctx, p); }
      if (plan) { ctx.setTransform(1, 0, 0, 1, 0, 0); drawPartViews(ctx, p, W, H); }
      afSkin(ctx, d, S, W, H, top); // (the planes' skins: their panel lines, rivets and weathering)
    } finally { PartPaint.flat = flat; PartPaint.camoAt = ca; PartPaint.xray = xr; PartPaint.armour = av; PartPaint.ship = sh; PartPaint.bare = ba; }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = S ? S.base : '#a7b0ba'; ctx.fillRect(0, 0, cv.width, H);
    return cv;
  }

  function canvasTex(w, h, draw, srgb) {
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    draw(cv.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(cv);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  // A camouflage's 16 m tile as a repeating texture, one per skin, never disposed (uv: metres / 16, as camoUV and
  // us5SkinUV lay it on): a two-tone one (camo a colour) from parts.js us5CamoTile, a patterned one from camoCanvas.
  const camoTex = new Map();
  function camoTexture(S) {
    let t = camoTex.get(S);
    if (!t) {
      t = new THREE.CanvasTexture(typeof S.camo === 'string' ? us5CamoTile(S) : camoCanvas(S, 32));
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(8, aniso);
      camoTex.set(S, t);
      CAMO_OF.set(t, { t, v: 0 }); // [WP16a] (the ship layer's merge: a camouflage's pattern and its shift)
    }
    return t;
  }

  // at: where a camouflaged part is (camoAt), so its pattern runs on from its neighbours'. Those textures go by
  // place too; the oldest of them are let go past 64 (one still in use is simply uploaded again).
  const placed = [];
  function textureFor(def, flip, skin, at, bare) {
    need();
    if (def.gv) flip = false;
    const s = cleanSkin(skin, def), key = def.type + (flip ? '|f' : '') + (s ? '|s:' + s : '') + (at ? '|@' + at[0] + ',' + at[1] : '') + (bare ? '|bare' : '');
    let t = textures.get(key);
    if (!t) {
      t = new THREE.CanvasTexture(paint(def, flip, s, at, bare));
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = Math.min(8, aniso);
      textures.set(key, t);
      if (at && placed.push(key) > 64) { const old = placed.shift(), o = textures.get(old); if (o) { o.dispose(); textures.delete(old); } }
    }
    return t;
  }
  // Where a camouflaged part's pattern starts: its place to the quarter metre, within the 16 m the pattern repeats
  // over. null without camouflage, or for a part turned a quarter (its pattern turns with it from its centre, as in 2D).
  const camoAt = (p, S) => (S && S.camo && p && !((p.rot || 0) & 3) && Number.isFinite(p.x) && Number.isFinite(p.y) ? [p.x, p.y].map((v) => (((Math.round(v * 4) / 4) % 16) + 16) % 16) : null);
  // A camouflage laid on in metres (UVs: across, along the part), moved along by where the part is.
  const camoMaps = new Map(), CAMO_OF = new WeakMap(); // ([WP16a] CAMO_OF: a camouflage texture -> { t: its pattern, v: its shift })
  function camoMap(S, at) {
    const t = camoTexture(S);
    if (!at || !at[1]) return t;
    let m = camoMaps.get(S);
    if (!m) camoMaps.set(S, (m = new Map()));
    let c = m.get(at[1]);
    if (!c) { c = t.clone(); c.offset.set(0, at[1] / 16); m.set(at[1], c); CAMO_OF.set(c, { t, v: at[1] / 16 }); } // ([WP16a] its shift, for the ship layer's merge)
    return c;
  }

  // skin: the body kinds take its colour and the painted textures its finish (a painted engine is no longer
  // polished metal), before c0 is kept for the heat glow to come back to.
  function makeMat(kind, d, flip, skin, at) { // at: the part, for where its camouflage starts
    if (kind === 'disc') return new THREE.MeshBasicMaterial({ map: shared.disc, color: 0xdfe5ec, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, visible: false });
    const k = KINDS[kind] || KINDS.hull, S = skinFor(skin, d);
    if (k.basic) return new THREE.MeshBasicMaterial({ color: k.basic });
    const m = new THREE.MeshStandardMaterial({ color: k.color || 0xffffff, roughness: k.roughness, metalness: k.metalness, envMapIntensity: k.env || 0.8 });
    if (k.map) m.map = textureFor(d, flip, S ? skin : null, camoAt(at, S), k.bare);
    if (k.tex) { m.map = gvTex(k.tex, d, S).clone(); m.userData.own = true; } // (its own copy, to run or turn: freeRig lets it go)
    if (k.skin) { if (S && S.camo) m.map = camoMap(S, camoAt(at, S)); else m.color.set(S ? S.base : '#a7b0ba'); } // (a panel in its paint, its camouflage laid on in metres)
    if (S && (k.map || k.skin || BODY_KINDS.has(kind))) {
      if (!k.map && !k.skin) m.color.set(S.base);
      const own = k.map && !k.own ? KINDS.hull : k;
      m.roughness = S.rough != null ? S.rough : own.roughness;
      m.metalness = S.metal != null ? S.metal : own.metalness;
    }
    if (k.camo && S && S.camo) { m.map = camoMap(S, camoAt(at, S)); m.roughness = S.rough != null ? S.rough : k.roughness; m.metalness = S.metal != null ? S.metal : k.metalness; }
    else if (k.tank && S) { m.roughness = S.rough != null ? Math.min(S.rough, 0.8) : k.roughness; m.metalness = S.metal != null ? Math.max(S.metal, 0.12) : k.metalness; } // [tank models] (the paint's finish; the bare steel's shine kept a little)
    if (k.vertexColors) m.vertexColors = true;
    if (k.double) m.side = THREE.DoubleSide;
    if (k.opacity) { m.transparent = true; m.opacity = k.opacity; m.userData.glass = true; m.onBeforeCompile = glassHook; m.customProgramCacheKey = glassKey; }
    if (api.envMap) m.envMap = api.envMap;
    m.userData.op = m.opacity;
    m.userData.c0 = m.color.clone();
    return m;
  }

  // ------------------------------------------------------------------ shared plume and canopy resources
  const PLUME_VS = `
uniform vec2 uP0, uP1, uP2;
varying float vT;
varying vec3 vN, vV;
#include <common>
#include <logdepthbuf_pars_vertex>
void main() {
  float t = uv.y, a = uv.x * 6.28318530718, s = 1.0 - t;
  vec2 q = s * s * uP0 + 2.0 * s * t * uP1 + t * t * uP2;
  vec2 dq = 2.0 * s * (uP1 - uP0) + 2.0 * t * (uP2 - uP1);
  vec3 dir = vec3(cos(a), 0.0, sin(a));
  vec4 mv = modelViewMatrix * vec4(dir.x * q.x, q.y, dir.z * q.x, 1.0);
  vT = t;
  vN = normalMatrix * vec3(-dq.y * dir.x, dq.x, -dq.y * dir.z);
  vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;
  // Colour and alpha stops of World.drawFlame along the plume; soft edges where the surface turns away.
  const PLUME_FS = `
uniform vec3 uC0, uC1, uC2;
uniform float uK, uTime, uCore;
varying float vT;
varying vec3 vN, vV;
#include <common>
#include <logdepthbuf_pars_fragment>
void main() {
  #include <logdepthbuf_fragment>
  vec3 col;
  float a;
  if (uCore > 0.5) { col = mix(vec3(1.0, 1.0, 0.92), uC0, vT); a = 0.95 * (1.0 - vT); }
  else if (vT < 0.3) { col = mix(uC0, uC1, vT / 0.3); a = mix(0.95, 0.7, vT / 0.3); }
  else { float k = (vT - 0.3) / 0.7; col = mix(uC1, uC2, k); a = 0.7 * (1.0 - k); }
  float f = abs(dot(normalize(vN), normalize(vV)));
  a *= smoothstep(0.02, 0.6, f) * uK * (0.9 + 0.1 * sin(vT * 38.0 - uTime * 47.0)) * 0.62;
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}`;

  function ensureShared() {
    if (shared) return;
    const A = 28, L = 24, uv = [], idx = [];
    for (let j = 0; j <= L; j++) for (let i = 0; i <= A; i++) uv.push(i / A, j / L);
    for (let j = 0; j < L; j++) for (let i = 0; i < A; i++) { const a = j * (A + 1) + i, c = a + A + 1; idx.push(a, c, a + 1, a + 1, c, c + 1); }
    const plume = new THREE.BufferGeometry();
    plume.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((uv.length / 2) * 3), 3));
    plume.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    plume.setIndex(idx);
    // canopy suspension lines run from the canister (0, -0.88) to the rim, in units of the canopy size
    const lp = [];
    for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; lp.push(0, -0.88, 0, Math.cos(a), 0, Math.sin(a)); }
    const lines = new THREE.BufferGeometry();
    lines.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
    const gores = canvasTex(64, 16, (ctx, w, h) => {
      ctx.fillStyle = PAL.chuteA; ctx.fillRect(0, 0, w / 2, h);
      ctx.fillStyle = PAL.chuteB; ctx.fillRect(w / 2, 0, w / 2, h);
      ctx.fillStyle = 'rgba(20,20,20,0.35)'; ctx.fillRect(0, h - 2, w, 2);
    }, true);
    gores.wrapS = THREE.RepeatWrapping; gores.repeat.set(6, 1);
    shared = {
      plume, lines,
      diamond: new THREE.LatheGeometry([v2(0, -1), v2(0.7, 0), v2(0, 1)], 12),
      dome: new THREE.SphereGeometry(1, 36, 10, 0, TAU, 0, Math.PI / 2),
      glow: canvasTex(64, 64, (ctx, w) => {
        const g = ctx.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
        g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, w, w);
      }),
      disc: canvasTex(128, 128, (ctx, w) => { // a blurred blade disc: clear hub, faint sweep, brighter tips
        const g = ctx.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
        g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.12, 'rgba(255,255,255,0)'); g.addColorStop(0.3, 'rgba(255,255,255,0.55)');
        g.addColorStop(0.86, 'rgba(255,255,255,0.4)'); g.addColorStop(0.95, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, w, w);
      }),
      canopy: new THREE.MeshStandardMaterial({ map: gores, side: THREE.DoubleSide, roughness: 0.85, metalness: 0 }),
      lineMat: new THREE.LineBasicMaterial({ color: 0xe6e6e6, transparent: true, opacity: 0.7 }),
      color: new THREE.Color(),
    };
  }

  function makePlume(p, root, z = 0) {
    const d = p.def, type = PLUMES[d.plume] ? d.plume : 'kero', rgb = PLUMES[type], nz = nozzleOf(d);
    const C = rgb.map((c) => new THREE.Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace));
    const shader = (core) => new THREE.ShaderMaterial({
      uniforms: { uP0: { value: new THREE.Vector2() }, uP1: { value: new THREE.Vector2() }, uP2: { value: new THREE.Vector2() },
        uC0: { value: C[0] }, uC1: { value: C[1] }, uC2: { value: C[2] }, uK: { value: 0 }, uTime: { value: 0 }, uCore: { value: core } },
      vertexShader: PLUME_VS, fragmentShader: PLUME_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
    });
    const g = new THREE.Group(), outer = new THREE.Mesh(shared.plume, shader(0)), core = new THREE.Mesh(shared.plume, shader(1));
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: shared.glow, color: C[0], blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false }));
    outer.frustumCulled = core.frustumCulled = false; // shaped in the vertex shader
    outer.raycast = core.raycast = glow.raycast = noop;
    g.add(outer, core, glow);
    const dia = [];
    if (type === 'kero' || type === 'solid' || type === 'spike' || (d.air && d.air.ab)) for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(shared.diamond, new THREE.MeshBasicMaterial({ color: 0xfff6dc, transparent: true, opacity: 0.55 - 0.11 * i,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      m.raycast = noop;
      dia.push(m); g.add(m);
    }
    g.position.y = nz.y;
    if (nz.x) g.position.x = nz.x; // (a nozzle off the part's centre line, or one of a pair)
    if (z) g.position.z = z;
    // Drawn after the world's see-through sheets (render3d: water 1-1.5, the clouds' puffs 3, the murk inside a cloud
    // 3.5, the vapour cone 4) and before the particles (5). The flame writes no depth, so a sheet drawn after it, though
    // farther off, painted over it: a cloud or the sea behind a jet hid its afterburner (or a murk 120 m ahead, inside
    // a cloud), seen from the side or from above. Within this order the flame's pieces still sort by distance. Where a
    // cloud is between the eye and the craft (or the murk, inside a cloud), its flame goes before them (PLUME_HID:
    // flameOrder), or it would shine through the cloud that hides the jet.
    const objs = [outer, core, glow, ...dia];
    for (const o of objs) o.renderOrder = PLUME_ORDER;
    g.visible = false;
    root.add(g);
    return { g, type, nz, glow, dia, objs, ord: PLUME_ORDER, outer: outer.material.uniforms, core: core.material.uniforms,
      mats: [outer.material, core.material, glow.material, ...dia.map((m) => m.material)], hex: (rgb[1][0] << 16) | (rgb[1][1] << 8) | rgb[1][2], seed: ((p.id || 0) * 2.39) % TAU };
  }

  function makeCanopy(p, root) {
    const g = new THREE.Group(), dome = new THREE.Mesh(shared.dome, shared.canopy), lines = new THREE.LineSegments(shared.lines, shared.lineMat);
    dome.scale.y = 0.42;
    dome.castShadow = dome.receiveShadow = true;
    dome.userData.part = p;
    lines.raycast = noop;
    g.add(dome, lines);
    g.visible = false;
    root.add(g);
    return { g, dome };
  }

  // ------------------------------------------------------------------ part instances
  function instance(n, obj, rig) {
    for (const [g, kind, fl] of n.pieces) {
      let m = rig.mats[kind];
      if (!m) { m = rig.mats[kind] = makeMat(kind, rig.part.def, rig.part.flip, rig.part.skin, rig.part); if (kind === 'disc') rig.disc = m; else rig.matList.push(m); }
      const mesh = new THREE.Mesh(g, m);
      if (kind === 'disc') mesh.raycast = noop;
      else { mesh.castShadow = !rig.small; mesh.receiveShadow = true; mesh.userData.part = rig.part; rig.meshes.push(mesh); } // (small fittings cast none)
      if (g.userData.runs) shipMesh(mesh, g.userData.runs, fl); // [WP16a] (a ship piece: what it draws, its shadow's range, its flags)
      obj.add(mesh);
    }
    for (const s of n.subs) {
      const g = new THREE.Group();
      if (s.pos) g.position.fromArray(s.pos);
      if (s.rot) g.rotation.set(s.rot[0], s.rot[1], s.rot[2]);
      if (s.role === 'spin') { rig.spins.push(g); rig.axis = s.axis; } else if (s.role === 'spinRev') (rig.revs = rig.revs || []).push(g); else if (s.role === 'droop') rig.droops.push(g);
      else if (s.role === 'store') { (rig.stores = rig.stores || []).push(g); if (s.per) rig.per = s.per; } // missiles and bombs, hidden as they're fired (per: rounds to a store)
      else if (s.role === 'hinge') { (rig.hinges = rig.hinges || []).push(g); g.userData.hinge = [s.axis || 'y', s.open || 0]; } // a door: opens with p.deployed
      else if (s.role === 'dock') (rig.docks = rig.docks || []).push(g); // (a drone bay's drones, shown while aboard: p.docked)
      else if (s.role === 'ruMove') { g.userData.move = s.move; g.userData.side = obj.userData.side || 0; if (s.axis) g.userData.axis = new THREE.Vector3(...s.axis); (rig.ruMove = rig.ruMove || []).push(g); }
      else if (s.role) rig[s.role] = g;
      obj.add(g);
      instance(s, g, rig);
    }
  }

  // Object3D for one part, origin at the part centre. Its materials belong to it (VesselMesh disposes them).
  // A twin part is a pair: the model twice, in holders at either side (userData.side -1, then +1). place()
  // puts it where it is now, so moving it, in depth too, needs no rebuild.
  // radial: a rocket's legs and fins stand in fours around the stack, so each gets a twin turned 90° about
  // the stack's axis (the physics adds the same copies to the hull).
  // ctx [WP16a]: a ship part's model context (VesselMesh's; none: the part's own, as a ship of that one part)
  function buildPart(p, builder, radial, ctx) {
    need(); ensureShared();
    const d = p.def, m = model(d, !!p.flip, p.skin, ctx), root = new THREE.Group();
    const rig = { part: p, root, anim: m.anim, mats: {}, matList: [], meshes: [], spins: [], droops: [], axis: 'y', disc: null, pivot: null, lid: null,
      nozzle: null, plume: null, plumes: [], canopy: null, heat: 0, fire: 0, rate: 0, last: null, fspin: 0, seen: 0, opacity: 1, tint: '',
      holders: null, zm: ZMIRROR.has(recipe(d)) || d.shape === 'bubble' };
    if (d.gv) gvRig(rig, builder); // (the ground update's: what moves, and how)
    if (d.ship) { rig.ship = true; rig.ctxKey = ctxPick(d, ctx).key; rig.dress = null; rig.dressMeshes = null; } // [WP16a] (its model's context key; its dressing, dressRig's)
    const holders = rig.holders = d.twinZ ? [-1, 1].map((s) => {
      const g = new THREE.Group();
      g.userData.side = s;
      if (s < 0 && d.twinMirror) g.scale.z = -1; // (a lopsided pair, as a canted fin or a gear leg: the left one is the mirror image)
      root.add(g);
      return g;
    }) : [root];
    if (!(d.inner && !builder)) for (const h of holders) instance(m, h, rig); // (inside a hull or turret: never seen in flight, so never built)
    if (m.tm) { rig.tm = true; rig.bd = 0; for (const mesh of rig.meshes) { const F = mesh.geometry.userData.ph; if (F) { mesh.userData.ph = F; mesh.userData.phOn = true; tmPhase(rig, mesh); } } } // [tank models]
    rig.nozzle = rig.mats.nozzle || null;
    if (!builder && d.thrust && d.plume !== 'none') rig.plumes = holders.flatMap((h) => (d.body && d.body.noz ? d.body.noz[0].z || [0] : [0]).map((z) => makePlume(p, h, z))); // (twin nozzles: a flame each)
    rig.plume = rig.plumes[0] || null;
    if (!builder && d.chute) { rig.canopy = makeCanopy(p, root); rig.meshes.push(rig.canopy.dome); }
    root.userData.part = p;
    root.userData.rig = rig;
    if (radial && (d.leg || d.fin)) {
      const tw = rig.twin = new THREE.Group();
      instance(m, tw, rig);
      tw.userData.part = p;
      tw.userData.radial = true;
      tw.traverse((o) => { if (o.isMesh) o.userData.radial = true; }); // for show: nothing attaches to them
    }
    place(rig);
    return root;
  }

  // Heat glow on every lit material, deep orange to white hot. The paint darkens as it chars so the glow
  // reads in daylight, as the 2D additive glow does. A firing engine's nozzle glows too.
  function emissive(rig) {
    const h = rig.heat, k = Math.min(1, h), I = h > 0 ? Math.min(1.4, h ** 1.2 * 1.2) : 0, c = shared.color.setRGB(1, 0.22 + 0.33 * k * k, 0.04 + 0.12 * k ** 3);
    const dim = 1 - 0.88 * Math.min(1, h * 1.6);
    for (const m of rig.matList) if (m.isMeshStandardMaterial) {
      m.emissive.copy(c); m.emissiveIntensity = I;
      m.color.copy(m.userData.c0).multiplyScalar(dim);
    }
    if (rig.nozzle && rig.fire > 0) { rig.nozzle.emissive.setRGB(1, 0.42, 0.1); rig.nozzle.emissiveIntensity = Math.max(I, 2.2 * rig.fire); }
  }

  // Pods hang off a wing. Without one under them (or a wing too short to reach), each pod gets a
  // streamlined pylon to the nearest hull part, so nothing floats. Built in the vessel's frame.
  function dropPylons(rig) {
    if (!rig.pylons) return;
    rig.pylons.removeFromParent();
    rig.pylons.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    rig.pylons = null;
  }
  const over2D = (a, b, m) => { const A = partRect(a), B = partRect(b); return spanOverlap(A.l, A.r, B.l, B.r) > m && spanOverlap(A.b, A.t, B.b, B.t) > m; };
  // How far apart two boxes [l, r, b, t, near, far] are (0: touching, or one into the other).
  const boxGap = (A, B) => Math.hypot(Math.max(0, -spanOverlap(A[0], A[1], B[0], B[1])), Math.max(0, -spanOverlap(A[2], A[3], B[2], B[3])), Math.max(0, -spanOverlap(A[4], A[5], B[4], B[5])));
  // Twin pods placed before parts had a depth (no att) go by the side view, as the physics joins them. A
  // wing holds them if, out at their station, its chord (tapered and swept as wingGeo draws it) runs under
  // them; else each one gets a strut to the nearest hull part (one on the far side counts as further).
  // Struts: [x, y, z from, x, y, z to].
  function oldStruts(p, parts) {
    const d = p.def, pr = partRect(p), tz = partZ(p), out = [];
    const holds = (q) => {
      const wd = q.def.wing;
      if (!wd || q.def.twinZ || !(isSurface(d) ? over2D(p, q, 0.02) : partsMounted2D(p, q))) return false;
      const half = (wd.span || 5) / 2, s = tz / half;
      if (s > 1.08) return false;
      if ((q.rot || 0) & 1) return true; // a wing turned on its side: trust the side view
      if (wd.plan) { const W = wingAt(q.def, tz); return W.c > 0 && Math.min(q.y + W.le, pr.t) - Math.max(q.y + W.te, pr.b) > 0.15 * Math.min(W.c, pr.t - pr.b); }
      const h = q.def.h, taper = wd.taper != null ? wd.taper : 0.45, back = wd.sweep ? Math.tan(wd.sweep) * half : 0.08 * half;
      const c = h * (1 - taper * Math.min(s, 1)), le = q.y + h / 4 - back * Math.min(s, 1) + c / 4, te = le - c;
      return Math.min(le, pr.t) - Math.max(te, pr.b) > 0.15 * Math.min(c, pr.t - pr.b);
    };
    if (parts.some((q) => q !== p && holds(q))) return out;
    for (const z of [-tz, tz]) {
      let best = null, bd = Infinity;
      for (const q of parts) {
        if (q === p || q.def.twinZ || isSurface(q.def) || q.def.wheel) continue;
        const r = partRect(q), zq = partZc(q), dd = Math.hypot(clamp(p.x, r.l, r.r) - p.x, clamp(p.y, r.b, r.t) - p.y) + Math.max(0, Math.abs(z - zq) - Math.abs(z));
        if (dd < bd) { bd = dd; best = { r, zq }; }
      }
      if (!best || bd > 4) continue;
      const { r, zq } = best, ins = 0.3; // end a little inside the hull
      out.push([p.x, p.y, z, clamp(p.x, r.l + (r.r - r.l) * ins, r.r - (r.r - r.l) * ins), clamp(p.y, r.b + (r.t - r.b) * ins, r.t - (r.t - r.b) * ins), zq]);
    }
    return out;
  }
  const clampIn = (v, a, b) => clamp(v, a + (b - a) * 0.3, b - (b - a) * 0.3); // a little inside a part
  // A part attached to another (att), or a single pod: for each copy, a strut to the host (the att host, else
  // the nearest part in 3D) unless it already touches it, or a wing holds it there.
  function attStruts(p, parts, on) {
    const pr = partRect(p), hd = partDepth(p) / 2, host = on || (p.att != null ? parts.find((q) => q.id === p.att && q !== p) : null), out = [];
    for (const z of partZs(p)) {
      const box = [pr.l, pr.r, pr.b, pr.t, z - hd, z + hd];
      let q = null, B = null, gap = Infinity;
      for (const o of host ? [host] : parts) {
        if (!host && (o === p || o.def.wheel || surfaceKind(o.def) === 'fin')) continue;
        for (const b of partBoxes(o)) { const g = boxGap(box, b); if (g < gap) { gap = g; B = b; q = o; } }
      }
      if (!q || gap > 4) continue;
      const to = q.def.wing ? wingStrut(p, q, z) : gap < 0.05 ? null : [clampIn(p.x, B[0], B[1]), clampIn(p.y, B[2], B[3]), clampIn(z, B[4], B[5])];
      if (to) out.push([p.x, p.y, z, ...to]);
    }
    return out;
  }
  // From a pod at depth z to a wing: none if it hangs there (the chord runs over it, its edge at the skin),
  // else to the chord line out at its station (the tip, past it).
  function wingStrut(p, q, z) {
    if ((q.rot || 0) & 1) return null; // a wing turned on its side: trust the side view
    const pr = partRect(p), s = q.rot & 2 ? -1 : 1, at = (W) => ({ x: q.x + s * W.x, y0: s > 0 ? q.y + W.te : q.y - W.le });
    let W = wingAt(q.def, z), A = at(W);
    if (W.s <= 1.08 && spanOverlap(pr.b, pr.t, A.y0, A.y0 + W.c) > 0.15 * Math.min(W.c, pr.t - pr.b) && spanOverlap(pr.l, pr.r, A.x - W.t, A.x + W.t) > -0.15) return null;
    const zt = Math.sign(z) * Math.min(Math.abs(z), W.tip * 0.97);
    W = wingAt(q.def, zt); A = at(W);
    return [A.x, clampIn(p.y, A.y0, A.y0 + W.c), zt];
  }
  // The pylons' paint: the pod's skin, else the colour the old ones borrowed from the pod. Kept with its
  // materials, so glow, see-through and heat reach it.
  function pylonMat(rig) {
    if (rig.mats.pylon) return rig.mats.pylon;
    const p = rig.part, m0 = rig.matList[0];
    if (!skinFor(p.skin, p.def) && (rig.mats.white || m0)) return (rig.mats.pylon = rig.mats.white || m0); // unpainted: as it always was
    const k0 = m0 && !m0.map && Object.keys(rig.mats).find((k) => rig.mats[k] === m0);
    const m = rig.mats.pylon = makeMat(rig.mats.white || !k0 || skinFor(p.skin, p.def) ? 'white' : k0, p.def, p.flip, p.skin, p);
    if (m0 && m0.isMeshStandardMaterial) { m.emissive.copy(m0.emissive); m.emissiveIntensity = m0.emissiveIntensity; }
    if (rig.opacity < 1) { m.transparent = true; m.opacity = (m.userData.op || 1) * rig.opacity; m.depthWrite = false; }
    rig.matList.push(m);
    return m;
  }
  function pylonsFor(rig, parts, group) {
    dropPylons(rig);
    const p = rig.part, d = p.def;
    // floats and skids carry their own struts (armour sits on what it is joined to); [ships] a hull hung under a wing (a
    // flying boat's wingtip float) is strutted to it as a pod is: it floats clear of the wing
    const onWing = d.shull && p.att != null && parts.some((q) => q.id === p.att && q.def.wing);
    if (d.float || d.shape === 'skid' || (d.gv && !onWing) || (onWing && parts.some((q) => q.def.floatStruts)) || // (a float on a wing with strut frames aboard: the Catalyna's)
        !(d.twinZ || d.pod || recipe(d) === 'ecm' || p.att != null)) return;
    // (an old pair moved in or out along a wing it is mounted on in the side view hangs on that wing)
    const old = d.twinZ && p.att == null, area = (q) => { const A = partRect(p), B = partRect(q); return spanOverlap(A.l, A.r, B.l, B.r) * spanOverlap(A.b, A.t, B.b, B.t); };
    const wing = old && Math.abs(partZ(p) - d.twinZ) > 5e-4 && parts.filter((q) => q.def.wing && !q.def.twinZ && partsMounted2D(p, q)).sort((a, b) => area(b) - area(a))[0];
    const struts = old && !wing ? oldStruts(p, parts) : attStruts(p, parts, wing);
    if (!struts.length) return;
    const pr = partRect(p), chord = clamp((pr.t - pr.b) * 0.45, 0.4, 1.8), thick = 0.16, mat = pylonMat(rig);
    const g = new THREE.Group(), _pa = new THREE.Vector3(), _pb = new THREE.Vector3(), _px = new THREE.Vector3(), _py = new THREE.Vector3(), _pz = new THREE.Vector3(), _pm = new THREE.Matrix4();
    for (const [ax, ay, az, bx, by, bz] of struts) {
      _pa.set(ax, ay, az); _pb.set(bx, by, bz);
      const len = _pa.distanceTo(_pb);
      if (len < 0.3) continue;
      // long axis along the strut, the chord fore and aft (+y), the thin side across
      _px.subVectors(_pb, _pa).normalize();
      _py.set(0, 1, 0).addScaledVector(_px, -_px.y);
      if (_py.lengthSq() < 1e-4) _py.set(1, 0, 0).addScaledVector(_px, -_px.x);
      _py.normalize(); _pz.crossVectors(_px, _py);
      _pm.makeBasis(_px, _py, _pz).setPosition(_pa.add(_pb).multiplyScalar(0.5));
      const m = new THREE.Mesh(new THREE.BoxGeometry(len, chord, thick), mat);
      m.applyMatrix4(_pm);
      m.castShadow = m.receiveShadow = true;
      m.userData.part = p;
      g.add(m);
    }
    rig.pylons = g;
    group.add(g);
  }

  function freeRig(rig) {
    rig.root.removeFromParent();
    dropPylons(rig);
    dropDress(rig); // [WP16a] (a ship part's dressing goes with it)
    if (rig.cutGeos) for (const g of rig.cutGeos) g.dispose(); // (a cut wing's own halves, cutRig)
    if (rig.twin) rig.twin.removeFromParent();
    for (const m of rig.matList) { if (m.userData.own && m.map) m.map.dispose(); m.dispose(); } // (a belt's or wheels' own copy of their texture)
    if (rig.modsMat) rig.modsMat.dispose();
    if (rig.disc) rig.disc.dispose();
    for (const P of rig.plumes) for (const m of P.mats) m.dispose();
  }

  // (the big update's damage model) Half a wing shot off (p.cut: 1, its +z half gone; -1, its -z half): every mesh of
  // the rig shows the half that is left, a copy of its geometry keeping the triangles whose middle, in the part's own
  // frame, lies on that side. The copies are the rig's (freeRig disposes them); the shared model is untouched. Works for
  // every wing recipe (extruded foils, lofted plans, a swing wing's halves). The 2D flight view is a side view: as ever.
  let _cutInv = null, _cutM = null;
  function halfGeo(g, M, cut) {
    const P = g.attributes.position, I = g.index, n = I ? I.count : P.count, e = M.elements, keep = [];
    const zOf = (i) => e[2] * P.getX(i) + e[6] * P.getY(i) + e[10] * P.getZ(i) + e[14];
    for (let t = 0; t + 2 < n; t += 3) {
      const a = I ? I.getX(t) : t, b = I ? I.getX(t + 1) : t + 1, c = I ? I.getX(t + 2) : t + 2;
      if ((zOf(a) + zOf(b) + zOf(c)) * cut < 0) keep.push(t);
    }
    const out = new THREE.BufferGeometry(), get = ['getX', 'getY', 'getZ', 'getW'];
    for (const k of Object.keys(g.attributes)) { // (own copies, de-indexed: disposing them never touches the shared model's buffers)
      const A = g.attributes[k], sz = A.itemSize, arr = new Float32Array(keep.length * 3 * sz);
      let o = 0;
      for (const t of keep) for (let j = 0; j < 3; j++) { const i = I ? I.getX(t + j) : t + j; for (let c = 0; c < sz; c++) arr[o++] = A[get[c]](i); }
      out.setAttribute(k, new THREE.BufferAttribute(arr, sz)); // (getX gives the value itself, a normalised one too)
    }
    if (g.groups && g.groups.length) { // (one material per group, the runs kept in order)
      let cur = null;
      keep.forEach((t, i) => {
        const gr = g.groups.find((q) => t >= q.start && t < q.start + q.count), mi = gr ? gr.materialIndex : 0;
        if (cur && cur.mi === mi) cur.count += 3; else { if (cur) out.addGroup(cur.start, cur.count, cur.mi); cur = { start: i * 3, count: 3, mi }; }
      });
      if (cur) out.addGroup(cur.start, cur.count, cur.mi);
    }
    out.computeBoundingSphere();
    return out;
  }
  function cutRig(rig, cut) {
    if (!_cutInv) { _cutInv = new THREE.Matrix4(); _cutM = new THREE.Matrix4(); }
    rig.cut = cut || 0;
    const old = rig.cutGeos || [];
    rig.cutGeos = [];
    rig.root.updateMatrixWorld(true);
    _cutInv.copy(rig.root.matrixWorld).invert();
    rig.root.traverse((m) => {
      if (!m.isMesh || m.isInstancedMesh || !m.geometry || !m.geometry.attributes || !m.geometry.attributes.position) return;
      const g0 = m.userData.geo0 || m.geometry;
      if (!rig.cut) { m.geometry = g0; delete m.userData.geo0; return; }
      _cutM.multiplyMatrices(_cutInv, m.matrixWorld);
      m.userData.geo0 = g0;
      m.geometry = halfGeo(g0, _cutM, rig.cut);
      rig.cutGeos.push(m.geometry);
    });
    for (const g of old) g.dispose();
  }

  // A part's place, depth and quarter turn (they change as it is dragged around): a single part at its
  // depth (the mirror image on the left, for the lopsided ones), a pair's copies either side of the centre.
  function place(rig) {
    const p = rig.part, z = partZ(p), H = rig.holders;
    rig.root.position.set(p.x, p.y, H.length > 1 ? 0 : z);
    rig.root.rotation.set(0, 0, (((p.rot || 0) + (p.def.pusher ? 2 : 0)) & 3) * Math.PI / 2); // a pusher prop faces backwards (x and y too: a turret ring's turn, turnRig, goes on top afresh each frame)
    rig.root.scale.z = rig.zm && H.length === 1 && z < -0.01 ? -1 : 1;
    if (H.length > 1) for (const h of H) h.position.z = h.userData.side * z;
    if (rig.twin) { rig.twin.position.set(z, p.y, -p.x); rig.twin.rotation.set(0, Math.PI / 2, rig.root.rotation.z); }
  }
  function tint(rig, r, g, b, k) {
    const key = k > 0 ? `${r},${g},${b},${k}` : '';
    if (rig.tint === key) return;
    rig.tint = key;
    for (const m of rig.matList) if (m.isMeshStandardMaterial) { m.emissive.setRGB(r, g, b); m.emissiveIntensity = k; }
  }
  // The builder's see-through part following the pointer before it is dropped (radial: with its twin). others [WP16a]:
  // the parts it will stand among once dropped (the design's, and a mirror twin dropped with it): a ship part's ghost
  // takes the context it will have there (ghostCtx), so what is dropped looks as its ghost did; render3d builds the ghost
  // again when that context's key changes as it moves (ghostKey).
  function ghost(p, radial, others) {
    const root = buildPart(p, true, radial, ghostCtx(p, others)), rig = root.userData.rig;
    for (const m of rig.matList) { m.transparent = true; m.opacity = (m.userData.op || 1) * 0.6; m.depthWrite = false; }
    for (const mesh of rig.meshes) mesh.castShadow = false;
    return rig;
  }

  // [WP16a] a ship part's context where it stands among others (a design it is being dropped on: shipPartCtx with it
  // added; salt 0 and no name, as the hangar's), undefined when its model keys none (or there is no design)
  function ghostCtx(p, others) {
    const d = p && p.def;
    if (!d || !d.ship || !ctxUse(d) || !Array.isArray(others)) return undefined;
    const ps = others.filter((q) => q && q.def && q !== p);
    ps.push(p);
    const V = shipCtx(ps, 0, null);
    return Object.freeze({ ...V, ...shipPartCtx(p, ps, V) });
  }
  // the key of that context's model ('' for a part whose model keys none)
  function ghostKey(p, others) { return p && p.def && p.def.ship && ctxUse(p.def) ? ctxPick(p.def, ghostCtx(p, others)).key : ''; }

  function shown(o) {
    for (; o; o = o.parent) if (!o.visible) return false;
    return true;
  }


  // ------------------------------------------------------------------ the ground update's parts in motion
  // A rig's ground-update fields: castShadow off for small fittings, a gun's kick (m), and where its belt, wheels,
  // sprocket and antenna have got to.
  function gvRig(rig, builder) {
    const d = rig.part.def, wp = d.weapon;
    rig.gv = true;
    rig.small = d.w * d.h * (d.depth || d.w) < 0.45 && !d.ring;
    rig.kick = !wp || !(wp.kind === 'tgun' || wp.kind === 'agun') ? 0 : wp.kind === 'tgun' ? 0.25 + 0.15 * clamp(((wp.cal || 75) - 37) / 115, 0, 1) : clamp((wp.cal || 20) * 0.0022, 0.012, 0.08);
    rig.bu = 0; rig.wa = 0; rig.sa = 0; rig.gs = 0; rig.rx = 0; rig.belt0 = null;
    if (!builder && d.inner) rig.root.visible = false;
  }
  // A part riding on turret rings (v.tgOf: its innermost group), turned with each, innermost first:
  // position c + Ry(ψ)(pos - c), and the turn about +y (aim.js: Ry turns +x towards +z, which is -ψ about y here).
  let _tq = null, _ty = null;
  function turnRig(rig, g0) {
    if (!_tq) { _tq = new THREE.Quaternion(); _ty = new THREE.Vector3(0, 1, 0); }
    const P = rig.root.position;
    for (let g = g0; g; g = g.parent) {
      const a = g.ring.aimYaw || 0;
      if (!a) continue;
      const c = g.c, cs = Math.cos(a), sn = Math.sin(a), x = P.x - c.x, z = P.z - c.z;
      P.x = c.x + x * cs - z * sn; P.z = c.z + x * sn + z * cs;
      rig.root.quaternion.premultiply(_tq.setFromAxisAngle(_ty, -a));
    }
  }
  // What a vessel tells its ground-update parts: its turret groups (the hangar's: Parts3D.tgOf), its suspension, and (a
  // ghost or an AI vehicle, which no physics steps) its speed along the hull and its turn, for the belts and wheels.
  const _gv = { x: 0, y: 0, z: 0 };
  function gvState(vm, v, tgOf) {
    vm.tgOf = v.tgOf || tgOf || null;
    vm.susp = v.susp || null;
    vm.cz = (v.com && v.com.z) || 0;
    vm.ghost = !!(v.gv && (v.remote || v.kin) && !v.wreck && v.q && v.av);
    if (vm.ghost) { qunrot(v.q, v.vx || 0, v.vy || 0, v.vz || 0, _gv); vm.gvF = _gv.x; qunrot(v.q, v.av.x, v.av.y, v.av.z, _gv); vm.gwy = _gv.y; }
    const w = !!v.wreck;
    if (w !== !!vm.wreck) { vm.wreck = w; for (const r of vm.list) char(r, w); } // (every part of a wreck, old ones too: no old vessel was ever a wreck)
  }
  // a wreck's paint: charred (its colours a third as bright, hardly any shine), or back
  function char(rig, on) {
    if (!!rig.charred === on) return;
    rig.charred = on;
    for (const m of rig.matList) if (m.isMeshStandardMaterial) {
      if (m.userData.env0 == null) m.userData.env0 = m.envMapIntensity;
      m.userData.c0.multiplyScalar(on ? 0.35 : 1 / 0.35); m.color.copy(m.userData.c0);
      m.envMapIntensity = on ? 0.2 : m.userData.env0;
    }
  }
  // a gun's barrel back and home after a shot: back over 0.08 s, home over 0.6 s (k from 0 to 1)
  const recoilK = (t) => (t < 0 ? 0 : t < 0.08 ? t / 0.08 : t < 0.68 ? 1 - smoothstep(0, 1, (t - 0.08) / 0.6) : 0);
  // The moving bits: the belt run round (its texture), the road wheels and sprocket turned by it, a track or wheel
  // lifted by its side's suspension (v.susp: the compression past the sag at rest; none in the hangar), a ghost's wheels
  // from its speed, a barrel's recoil (p.shotAt), a search antenna turning (in flight only).
  function gvAnim(vm, rig, dt, time) {
    const p = rig.part, d = p.def;
    if (rig.susp) { const S = vm.susp, tr = d.track || d.awheel; rig.susp.position.y = S && tr ? S[partZ(p) > vm.cz ? 1 : 0] - 0.4 * (tr.travel || 0) : 0; }
    if (d.track) {
      let db;
      if (vm.ghost) db = (vm.gvF + vm.gwy * (partZ(p) - vm.cz)) * dt;
      else { const b = p.belt || 0; db = rig.belt0 == null ? 0 : b - rig.belt0; rig.belt0 = b; if (db > 30) db -= 60; else if (db < -30) db += 60; } // (gear.js wraps p.belt at 60 m)
      if (db) {
        const L = trackLayout(d), B = rig.mats.track, W = rig.mats.rwheel;
        rig.bu = (rig.bu - (db * L.reps) / L.len) % 1; rig.wa = (rig.wa - db / L.rw) % TAU; rig.sa = (rig.sa - db / L.rs) % TAU;
        if (rig.tm) { rig.bd = (rig.bd + db) % 3600; if (!rig.xray) for (const mesh of rig.meshes) if (mesh.userData.ph) tmPhase(rig, mesh); } // [tank models] (its links and wheels' bolts: the phase they are at)
        if (B && B.map) B.map.offset.x = rig.bu;
        if (W && W.map) W.map.rotation = rig.wa; // (three turns a texture's picture by +rotation: the faces turn with the sprocket)
        if (rig.sprocket) rig.sprocket.rotation.z = rig.sa;
      }
    } else if (d.awheel && vm.ghost) {
      rig.gs = (rig.gs - ((vm.gvF + vm.gwy * (partZ(p) - vm.cz)) / d.awheel.r) * dt) % TAU;
      for (const g of rig.spins) g.rotation.z = rig.gs;
    }
    if (rig.recoil) { const x = rig.kick * recoilK(p.shotAt != null ? time - p.shotAt : -1); if (x !== rig.rx) { rig.rx = x; rig.recoil.position.y = -x; } }
    if (rig.shScrew || rig.shRud || rig.shOut || rig.shJet || rig.shRamp) shipAnim(rig, p, dt); // [WP2] (the ships update's propellers and rudders; [WP5] outboards and waterjets)
    if (rig.nvYaw || rig.nvCap0) navalAnim(rig, p, dt); // [WP9] (a close-in gun at work; launchers' covers and lids)
    if (rig.antenna && !vm.builder && !p.broken) rig.antenna.rotation.y = (rig.antenna.rotation.y + ((((d.searchRadar && d.searchRadar.rpm) || 60) * TAU) / 60) * dt) % TAU;
  }
  // A rig's see-through: the builder's (loose parts) times X-ray's (armour at 0.3)
  function fade(rig) {
    const a = rig.opacity * (rig.xray && !rig.part.def.inner ? 0.3 : 1);
    for (const m of rig.matList) {
      const t = a < 1 || !!m.userData.glass;
      if (m.transparent !== t) { m.transparent = t; m.needsUpdate = true; }
      m.opacity = (m.userData.op || 1) * a;
      m.depthWrite = a >= 1;
    }
    for (const mesh of rig.meshes) mesh.castShadow = a >= 1 && !rig.small && shipCasts(mesh); // ([WP16a] a ship mesh casts only with a midOnly or mid run, never a tall rod: shipCasts; any other as ever)
    if (rig.dressMeshes) for (const mesh of rig.dressMeshes) mesh.castShadow = a >= 1 && !rig.small && shipCasts(mesh); // [WP16a] (its dressing too)
  }
  // (the big update: an aircraft's radar set takes X-ray's cyan, and the body holding one, rig.rhost, goes see-through;
  // every other part from before as it was)
  function xrayRig(rig, on, parts) {
    const d = rig.part.def, set = innerRadar(d);
    if (!d.gv && !set && !rig.rhost && !rig.xray) return;
    on = on && (!!d.gv || set || !!rig.rhost);
    if (!!rig.xray === on) return;
    rig.xray = on;
    if (d.inner) { const c = shared.color.set(d.gv ? GV_MOD[gvModKind(d)] : '#4fd2ff'); for (const m of rig.matList) if (m.isMeshStandardMaterial) m.color.copy(on ? c : m.userData.c0); }
    fade(rig);
    if (rig.ship) shipXray(rig, on); // [WP16a] (a ship part's classed meshes: their mid run only, no glass, no tall rods)
    if (rig.tm) tmApply(rig, rig.tmT, on); // [tank models] (X-ray: its far model; then its tier back)
    if (on && d.mods && parts) modsMesh(rig, parts);
    if (rig.modsMesh) rig.modsMesh.visible = on;
  }
  // A hull's or turret's built-in crew, stores, fuel and troops, as balls in their colours (dim: replaced by placed parts,
  // a seat or a rack attached to it), one mesh; its geometry cached by type and which are replaced.
  function modsMesh(rig, parts) {
    const p = rig.part, d = p.def;
    let crew = true, ammo = true;
    for (const q of parts) if (q.att === p.id && q.def) { if (q.def.seat) crew = false; if (q.def.rack || q.def.autoload) ammo = false; }
    const mask = (crew ? 1 : 0) | (ammo ? 2 : 0);
    if (rig.modsMesh && rig.modsMask === mask) return;
    rig.modsMask = mask;
    const key = 'mods|' + d.type + '|' + mask;
    let g = models.get(key);
    if (!g) {
      const gs = [];
      for (const m of d.mods) {
        const on = m.k === 'crew' ? crew : m.k === 'ammo' ? ammo : true, c = new THREE.Color(GV_MOD[m.k] || GV_MOD.crew).multiplyScalar(on ? 1 : 0.22);
        const s = new THREE.SphereGeometry(m.r * 0.8, 14, 10).translate(m.at[0] * d.w, m.at[1] * d.h, (m.at[2] || 0) * (d.depth || d.w)), n = s.attributes.position.count, col = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
        s.setAttribute('color', new THREE.BufferAttribute(col, 3));
        gs.push(s);
      }
      g = merge(gs);
      models.set(key, g);
    }
    if (!rig.modsMesh) {
      rig.modsMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1, emissive: 0x222222 });
      rig.modsMesh = new THREE.Mesh(g, rig.modsMat);
      rig.modsMesh.raycast = noop;
      rig.root.add(rig.modsMesh);
    } else rig.modsMesh.geometry = g;
  }

  // ------------------------------------------------------------------ the bake (the big update: a wreck in one draw)
  // A wreck that has stood for 6 s (render3d's syncVessels) is drawn as one mesh: every visible mesh of its rigs with a
  // standard material (their twin holders, radial copies and pylons too) merged in the vessel's group's frame, under one
  // shared matt material, each vertex coloured with its material's colour (charred already) times its own vertex colour
  // times its texture as it lies round it: the mean of the picture over the triangles that meet at the vertex (read from
  // a 64 px mip level of the texture), so a hull keeps its paint, an engine deck its tone and a cab its colour, and only
  // the fine pattern goes (it is charred). Sprites, plumes, lines, lamps (basic materials) and shader materials are
  // dropped. The merge keeps the meshes' indices (each vertex shaded once, as before: a tank's 5-12 thousand triangles
  // cost the GPU what they did) and turns their 14-29 draws, and as many shadow draws, into one each. A mirrored mesh has
  // its triangles turned back; a two-sided one is put in twice, once each way round. BAKE: the shared material, the
  // pictures read (by image), the renderer, scratch.
  const BAKE = { mat: null, pics: new WeakMap(), wait: [], cv: null, lin: null, N: null, T: null, s: new Float32Array(3), R: null, fb: null,
    B: [1 / 3, 1 / 3, 1 / 3, 2 / 3, 1 / 6, 1 / 6, 1 / 6, 2 / 3, 1 / 6, 1 / 6, 1 / 6, 2 / 3] }; // (B: the four points a triangle is sampled at)
  function bakeMat() {
    let m = BAKE.mat;
    if (!m) m = BAKE.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0.05, envMap: api.envMap, envMapIntensity: 0.2 });
    if (m.envMap !== api.envMap) { m.envMap = api.envMap; m.needsUpdate = true; }
    return m;
  }
  // A texture's picture for the bake, read once per image, at most 64 px a side: its own mip level of that size (filtered
  // down when it was uploaded) read back from the GPU, else its canvas drawn down. bakeAsk starts the GPU read without
  // waiting (into a pixel buffer, behind a fence, collected by bakePoll on a later frame), so no frame stalls on the GPU;
  // bakePic then has it (the picture; null: none to read; undefined: not read yet). bakeNow reads at once (waiting on the
  // GPU if it must), for a bake asked for before its pictures came in.
  function bakePic(t) {
    const img = t && t.image;
    if (!img || !(img.width > 0) || !(img.height > 0)) return null;
    return BAKE.pics.get(img);
  }
  // the WebGL2 context and the texture's GL object and mip level to read (l, w x h), or null
  function bakeSrc(t) {
    const R = BAKE.R, p = R && R.properties && R.properties.get(t), tex = p && p.__webglTexture, gl = R && R.getContext && R.getContext();
    if (!tex || !gl || typeof WebGL2RenderingContext === 'undefined' || !(gl instanceof WebGL2RenderingContext)) return null;
    const W = t.image.width, H = t.image.height, mips = t.generateMipmaps && t.minFilter !== THREE.LinearFilter && t.minFilter !== THREE.NearestFilter;
    const l = Math.max(0, Math.ceil(Math.log2(Math.max(W, H) / 64)));
    return l > 0 && !mips ? null : { gl, tex, l, w: Math.max(1, W >> l), h: Math.max(1, H >> l) };
  }
  // the level read into px (a Uint8Array: now, checked) or, with buf, into that pixel buffer (queued: no call here waits
  // on the GPU, so nothing is checked; bakePoll throws away a read that came back empty); false if it couldn't be read
  function bakeRead(S, px, buf) {
    const gl = S.gl, dr = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), rd = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING), fb = BAKE.fb || (BAKE.fb = gl.createFramebuffer());
    let ok = false;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    try {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, S.tex, S.l);
      if (buf) { gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf); gl.readPixels(0, 0, S.w, S.h, gl.RGBA, gl.UNSIGNED_BYTE, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); ok = true; }
      else if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) { gl.readPixels(0, 0, S.w, S.h, gl.RGBA, gl.UNSIGNED_BYTE, px); ok = gl.getError() === gl.NO_ERROR; }
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
    } finally { gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dr); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, rd); } // (as three left them: its state cache stays true)
    return ok;
  }
  // Start reading t's picture (a texture never drawn yet is uploaded first); where it can't be read without waiting, it is
  // read now
  function bakeAsk(t) {
    const img = t && t.image;
    if (bakePic(t) !== undefined || BAKE.wait.some((q) => q.img === img)) return;
    let S = bakeSrc(t);
    if (!S && BAKE.R && BAKE.R.initTexture && !(BAKE.R.properties.get(t) || {}).__webglTexture) { BAKE.R.initTexture(t); S = bakeSrc(t); } // (never drawn yet: uploaded now)
    if (!S) { bakeNow(t); return; } // (no WebGL2 or no mip level to read: the canvas, now)
    const gl = S.gl, buf = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf); gl.bufferData(gl.PIXEL_PACK_BUFFER, S.w * S.h * 4, gl.STREAM_READ); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    if (!bakeRead(S, null, buf)) { gl.deleteBuffer(buf); bakeNow(t); return; }
    BAKE.wait.push({ img, t, S, buf, sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) });
    gl.flush();
  }
  // collect the reads the GPU has finished
  function bakePoll() {
    for (let i = BAKE.wait.length - 1; i >= 0; i--) {
      const q = BAKE.wait[i], gl = q.S.gl, st = gl.clientWaitSync(q.sync, 0, 0);
      if (st !== gl.ALREADY_SIGNALED && st !== gl.CONDITION_SATISFIED && st !== gl.WAIT_FAILED) continue;
      const px = new Uint8Array(q.S.w * q.S.h * 4);
      if (st !== gl.WAIT_FAILED) { gl.bindBuffer(gl.PIXEL_PACK_BUFFER, q.buf); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, px); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); }
      gl.deleteSync(q.sync); gl.deleteBuffer(q.buf);
      BAKE.wait.splice(i, 1);
      let seen = false;
      for (let k = 3; k < px.length && !seen; k += 4) seen = px[k] > 0; // (nothing came back: the level couldn't be read)
      if (st === gl.WAIT_FAILED || !seen) bakeNow(q.t); else BAKE.pics.set(q.img, bakeLevels(q.t, px, q.S.w, q.S.h, true));
    }
  }
  // t's picture read now: from the GPU (waiting for it), else its canvas drawn down
  function bakeNow(t) {
    const img = t && t.image;
    let P = bakePic(t);
    if (P !== undefined) return P;
    P = null;
    if (BAKE.R && BAKE.R.initTexture && !(BAKE.R.properties.get(t) || {}).__webglTexture) try { BAKE.R.initTexture(t); } catch (e) { /* (the canvas, below) */ }
    try { const S = bakeSrc(t), px = S && new Uint8Array(S.w * S.h * 4); if (S && bakeRead(S, px)) P = bakeLevels(t, px, S.w, S.h, true); } catch (e) { P = null; }
    if (!P) {
      try {
        const w = Math.min(64, img.width), h = Math.min(64, img.height), cv = BAKE.cv || (BAKE.cv = document.createElement('canvas'));
        if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
        const c = cv.getContext('2d', { willReadFrequently: true });
        c.clearRect(0, 0, w, h); c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
        c.drawImage(img, 0, 0, w, h);
        P = bakeLevels(t, c.getImageData(0, 0, w, h).data, w, h, !t.flipY); // (a canvas' rows run down; flipY puts its top row at v = 1)
      } catch (e) { P = null; } // (a picture that can't be read: the material's colour alone)
    }
    BAKE.pics.set(img, P);
    return P;
  }
  // A picture from its pixels (RGBA bytes, rows from v = 0 up if up): linear RGB as drawn, with its smaller levels (2x2
  // means, down to 1 px) for wide footprints, and the mean over its opaque pixels
  function bakeLevels(t, px, w, h, up) {
    if (!BAKE.lin) { BAKE.lin = new Float32Array(256); for (let i = 0; i < 256; i++) { const c = i / 255; BAKE.lin[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); } }
    const L = BAKE.lin, srgb = t.colorSpace === THREE.SRGBColorSpace, d = new Float32Array(w * h * 3), mean = [0, 0, 0];
    let a = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = ((up ? y : h - 1 - y) * w + x) * 4, j = (y * w + x) * 3, al = px[i + 3] / 255;
      for (let k = 0; k < 3; k++) { const c = srgb ? L[px[i + k]] : px[i + k] / 255; d[j + k] = c; mean[k] += c * al; }
      a += al;
    }
    const lv = [{ w, h, d }];
    for (let q = lv[0]; q.w > 1 || q.h > 1; q = lv[lv.length - 1]) {
      const W2 = Math.max(1, q.w >> 1), H2 = Math.max(1, q.h >> 1), d2 = new Float32Array(W2 * H2 * 3);
      for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) for (let k = 0; k < 3; k++) {
        const x0 = Math.min(q.w - 1, 2 * x), x1 = Math.min(q.w - 1, 2 * x + 1), y0 = Math.min(q.h - 1, 2 * y), y1 = Math.min(q.h - 1, 2 * y + 1);
        d2[(y * W2 + x) * 3 + k] = (q.d[(y0 * q.w + x0) * 3 + k] + q.d[(y0 * q.w + x1) * 3 + k] + q.d[(y1 * q.w + x0) * 3 + k] + q.d[(y1 * q.w + x1) * 3 + k]) / 4;
      }
      lv.push({ w: W2, h: H2, d: d2 });
    }
    const top = lv[lv.length - 1].d;
    return { lv, mean: a > 0 ? mean.map((x) => x / a) : [top[0], top[1], top[2]] };
  }
  // The picture's colour at uv (u, v) into BAKE.s, from level l: through the texture's transform (BAKE.T) and wrapping,
  // bilinear
  const bakeWrap = (x, mode) => (mode === THREE.RepeatWrapping ? x - Math.floor(x) : mode === THREE.MirroredRepeatWrapping ? 1 - Math.abs(1 - (x - 2 * Math.floor(x / 2))) : x < 0 ? 0 : x > 1 ? 1 : x);
  const bakeCell = (i, n, rep) => (rep ? ((i % n) + n) % n : i < 0 ? 0 : i >= n ? n - 1 : i);
  function bakeAt(P, l, t, u, v) {
    const q = P.lv[Math.min(l, P.lv.length - 1)], m = BAKE.T, W = q.w, H = q.h, d = q.d, s = BAKE.s, rs = t.wrapS === THREE.RepeatWrapping, rt = t.wrapT === THREE.RepeatWrapping;
    const x = bakeWrap(m[0] * u + m[3] * v + m[6], t.wrapS) * W - 0.5, y = bakeWrap(m[1] * u + m[4] * v + m[7], t.wrapT) * H - 0.5;
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const xa = bakeCell(x0, W, rs), xb = bakeCell(x0 + 1, W, rs), ya = bakeCell(y0, H, rt) * W, yb = bakeCell(y0 + 1, H, rt) * W;
    const a = (ya + xa) * 3, b = (ya + xb) * 3, c = (yb + xa) * 3, e = (yb + xb) * 3;
    for (let k = 0; k < 3; k++) s[k] = (d[a + k] * (1 - fx) + d[b + k] * fx) * (1 - fy) + (d[c + k] * (1 - fx) + d[e + k] * fx) * fy;
    return s;
  }
  const bakeStd = (m) => !!m && m.isMeshStandardMaterial && m.visible !== false && !(m.opacity <= 0);
  // A material's colour in the bake (null: not baked) and its picture: the colour times the picture's mean, unless pic
  function bakeColour(m, pic) {
    if (!bakeStd(m)) return null;
    const c = [m.color.r, m.color.g, m.color.b], P = !pic && m.map ? bakeNow(m.map) : null;
    if (P) { c[0] *= P.mean[0]; c[1] *= P.mean[1]; c[2] *= P.mean[2]; }
    return c;
  }
  // An attribute's numbers as one array with a stride (the attribute's own when it is plain, else a copy)
  function bakeArr(A, n) {
    if (!A) return null;
    if (!A.isInterleavedBufferAttribute && !A.normalized && A.array) return { a: A.array, s: A.itemSize };
    const a = new Float32Array(A.count * n), get = ['getX', 'getY', 'getZ', 'getW'];
    for (let i = 0; i < A.count; i++) for (let k = 0; k < n; k++) a[i * n + k] = k < A.itemSize ? A[get[k]](i) : 1;
    return { a, s: n };
  }
  // The meshes a bake takes from a rig, with their transforms into the vessel's group: the product of their own matrices
  // from the rig's root down (its root, radial copy and pylons hang straight off the group), so the group's place in the
  // world never enters. Hidden ones (a retracted wheel, a fired store, an inner part, a plume) are left out.
  function bakeList(rig, out) {
    const walk = (o, M, radial, side) => {
      if (!o.visible && !o.userData.tierHidden) return; // ([WP16a] a node hidden only for its tier is baked all the same: the bake walks the rigs whatever the tier)
      if (o.matrixAutoUpdate) o.updateMatrix();
      const W = new THREE.Matrix4().multiplyMatrices(M, o.matrix), s = o.userData.side || side;
      if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && o.geometry && o.geometry.attributes && o.geometry.attributes.position) {
        const m = o.material;
        if (Array.isArray(m) ? m.some(bakeStd) : bakeStd(m)) out.push({ o, M: W, part: rig.part, radial, side: s });
      }
      for (const c of o.children) walk(c, W, radial, s);
    };
    const I = new THREE.Matrix4();
    walk(rig.root, I, false, 0);
    if (rig.twin) walk(rig.twin, I, true, 0);
    if (rig.pylons) walk(rig.pylons, I, false, 0);
    if (rig.dress) walk(rig.dress, I, false, 0); // [WP16a] (a ship part's dressing, in the vessel's frame as pylons are)
  }
  // A textured mesh's picture at each of its vertices (rgb, flat): the mean over the triangles that meet there (each the
  // mean of its own patch of the picture: four samples from the level whose texels are about a quarter of the patch wide,
  // weighted by its area); null if it has no picture to read or no uv
  function bakeTex(J) {
    const m = J.it.o.material, t = m.map, g = J.it.o.geometry, P = t && bakeNow(t), UV = g.attributes.uv;
    if (!P || !UV) return null;
    if (t.matrixAutoUpdate) t.updateMatrix();
    const M = (BAKE.T = t.matrix.elements), sc = Math.abs(M[0] * M[4] - M[1] * M[3]) * P.lv[0].w * P.lv[0].h; // (texels of level 0 a unit of uv area)
    const n = g.attributes.position.count, out = new Float32Array(n * 3), wt = new Float32Array(n), I = g.index, ua = bakeArr(UV, 2), pa = bakeArr(g.attributes.position, 3);
    const U = ua.a, us = ua.s, X = pa.a, ps = pa.s, B = BAKE.B;
    for (let t3 = J.r0; t3 < J.r0 + J.cnt; t3 += 3) {
      const a = I ? I.getX(t3) : t3, b = I ? I.getX(t3 + 1) : t3 + 1, c = I ? I.getX(t3 + 2) : t3 + 2;
      const ux = X[b * ps] - X[a * ps], uy = X[b * ps + 1] - X[a * ps + 1], uz = X[b * ps + 2] - X[a * ps + 2], wx = X[c * ps] - X[a * ps], wy = X[c * ps + 1] - X[a * ps + 1], wz = X[c * ps + 2] - X[a * ps + 2];
      const ar = Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) + 1e-9;
      const ua0 = U[a * us], va0 = U[a * us + 1], ub = U[b * us], vb = U[b * us + 1], uc = U[c * us], vc = U[c * us + 1];
      const tex = Math.abs((ub - ua0) * (vc - va0) - (uc - ua0) * (vb - va0)) * 0.5 * sc, l = tex > 4 ? Math.floor(Math.log2(Math.sqrt(tex) / 2)) : 0;
      let r = 0, gg = 0, bb = 0;
      for (let q = 0; q < 12; q += 3) {
        const s = bakeAt(P, l, t, B[q] * ua0 + B[q + 1] * ub + B[q + 2] * uc, B[q] * va0 + B[q + 1] * vb + B[q + 2] * vc);
        r += s[0]; gg += s[1]; bb += s[2];
      }
      r *= ar / 4; gg *= ar / 4; bb *= ar / 4;
      out[a * 3] += r; out[a * 3 + 1] += gg; out[a * 3 + 2] += bb; wt[a] += ar;
      out[b * 3] += r; out[b * 3 + 1] += gg; out[b * 3 + 2] += bb; wt[b] += ar;
      out[c * 3] += r; out[c * 3 + 1] += gg; out[c * 3 + 2] += bb; wt[c] += ar;
    }
    for (let v = 0; v < n; v++) {
      if (wt[v] > 0) { out[v * 3] /= wt[v]; out[v * 3 + 1] /= wt[v]; out[v * 3 + 2] /= wt[v]; } else { out[v * 3] = P.mean[0]; out[v * 3 + 1] = P.mean[1]; out[v * 3 + 2] = P.mean[2]; }
    }
    return out;
  }
  // The merged geometry of bakeList's meshes and, per run of triangles, the part, side and radial flag they came from (for
  // picking). A mesh with several materials is taken triangle by triangle (no vertex shared across two colours).
  function bakeGeometry(list) {
    if (!BAKE.N) BAKE.N = new THREE.Matrix3();
    const jobs = [];
    let nv = 0, ni = 0;
    for (const it of list) {
      const g = it.o.geometry, P = g.attributes.position, I = g.index, mats = it.o.material;
      const SR = it.o.userData.runs && it.o.userData.runs.own ? runSpan(it.o.userData.runs, 'mid', 'fine') : null; // [WP16a] (a classed ship mesh: its hangar range, never a midOnly twin under its near one)
      const n0 = I ? I.count : P.count, r0 = SR ? SR[0] : Math.max(0, g.drawRange.start || 0), r1 = SR ? SR[0] + SR[1] : Math.min(n0, r0 + (isFinite(g.drawRange.count) ? g.drawRange.count : n0));
      if (Array.isArray(mats)) { // (per group: its own material)
        const tris = [];
        for (const gr of g.groups.length ? g.groups : [{ start: 0, count: n0, materialIndex: 0 }]) {
          const m = mats[gr.materialIndex], col = bakeColour(m);
          if (!col) continue;
          const a = Math.max(r0, gr.start), b = Math.min(r1, gr.start + gr.count);
          for (let t = a; t + 2 < b; t += 3) tris.push(t, col, !!m.vertexColors);
        }
        if (!tris.length) continue;
        const two = mats.some((m) => bakeStd(m) && m.side === THREE.DoubleSide) ? 2 : 1;
        jobs.push({ it, flat: true, tris, two });
        nv += tris.length * two; ni += tris.length * two; // (three entries a triangle: three vertices, three indices)
      } else {
        const cnt = Math.max(0, r1 - r0 - ((r1 - r0) % 3)), two = mats.side === THREE.DoubleSide ? 2 : 1;
        if (!cnt) continue;
        const J = { it, r0, cnt, two, back: mats.side === THREE.BackSide, vc: !!mats.vertexColors };
        J.tex = mats.map ? bakeTex(J) : null;
        J.col = bakeColour(mats, !!J.tex);
        jobs.push(J);
        nv += (I ? P.count : cnt) * two; ni += cnt * two;
      }
    }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni), at = [];
    let v = 0, k = 0;
    for (const J of jobs) {
      const it = J.it, g = it.o.geometry, I = g.index, pa = bakeArr(g.attributes.position, 3), na = bakeArr(g.attributes.normal, 3), ca = J.flat || J.vc ? bakeArr(g.attributes.color, 3) : null;
      const X = pa.a, ps = pa.s, Nn = na && na.a, ns = na && na.s, C = ca && ca.a, cs = ca && ca.s, TX = J.tex;
      const e = it.M.elements, n = BAKE.N.getNormalMatrix(it.M).elements, mirror = it.M.determinant() < 0, k0 = k;
      // vertex i of the source at v: its place, normal (reversed for a back copy) and colour (c: its material's, vc: times
      // its own vertex colour; times the picture round it, TX)
      const put = (i, rev, c, vc) => {
        const x = X[i * ps], y = X[i * ps + 1], z = X[i * ps + 2], o = v * 3;
        pos[o] = e[0] * x + e[4] * y + e[8] * z + e[12]; pos[o + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; pos[o + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
        if (Nn) {
          const a = Nn[i * ns], b = Nn[i * ns + 1], d = Nn[i * ns + 2], nx = n[0] * a + n[3] * b + n[6] * d, ny = n[1] * a + n[4] * b + n[7] * d, nz = n[2] * a + n[5] * b + n[8] * d;
          const s = (rev ? -1 : 1) / (Math.hypot(nx, ny, nz) || 1);
          nor[o] = nx * s; nor[o + 1] = ny * s; nor[o + 2] = nz * s;
        }
        let r = c[0], gg = c[1], b = c[2];
        if (vc && C) { r *= C[i * cs]; gg *= C[i * cs + 1]; b *= C[i * cs + 2]; }
        if (TX) { r *= TX[i * 3]; gg *= TX[i * 3 + 1]; b *= TX[i * 3 + 2]; }
        col[o] = r; col[o + 1] = gg; col[o + 2] = b;
        return v++;
      };
      for (let w = 0; w < J.two; w++) {
        // back: this copy faces the other way (a two-sided mesh's second, or a back-sided one): reversed, as its normals;
        // a mirrored transform reverses the triangles once more
        const back = J.flat ? w === 1 : J.back !== (w === 1), turn = mirror !== back, v0 = v, j0 = k;
        if (J.flat) {
          for (let q = 0; q < J.tris.length; q += 3) {
            const t = J.tris[q], c = J.tris[q + 1], vc = J.tris[q + 2];
            const a = put(I ? I.getX(t) : t, back, c, vc), b = put(I ? I.getX(t + 1) : t + 1, back, c, vc), d = put(I ? I.getX(t + 2) : t + 2, back, c, vc);
            idx[k++] = a; idx[k++] = turn ? d : b; idx[k++] = turn ? b : d;
          }
        } else if (I) {
          const cntV = g.attributes.position.count;
          for (let i = 0; i < cntV; i++) put(i, back, J.col, J.vc);
          for (let t = J.r0; t < J.r0 + J.cnt; t += 3) {
            const a = I.getX(t), b = I.getX(t + 1), d = I.getX(t + 2);
            idx[k++] = v0 + a; idx[k++] = v0 + (turn ? d : b); idx[k++] = v0 + (turn ? b : d);
          }
        } else {
          for (let t = J.r0; t < J.r0 + J.cnt; t += 3) {
            const a = put(t, back, J.col, J.vc), b = put(t + 1, back, J.col, J.vc), d = put(t + 2, back, J.col, J.vc);
            idx[k++] = a; idx[k++] = turn ? d : b; idx[k++] = turn ? b : d;
          }
        }
        if (!Nn) bakeNormals(pos, nor, idx, v0, v, j0, k); // (wound as drawn, so a reversed copy's come out reversed)
      }
      at.push({ from: k0 / 3, end: k / 3, part: it.part, side: it.side, radial: it.radial });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeBoundingSphere();
    return { geo, at };
  }
  // a run's normals from its triangles as wound (vertices v0..v1, indices j0..j1), where its geometry has none (as three's
  // computeVertexNormals)
  function bakeNormals(pos, nor, idx, v0, v1, j0, j1) {
    for (let j = j0; j < j1; j += 3) {
      const a = idx[j] * 3, b = idx[j + 1] * 3, c = idx[j + 2] * 3;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], wx = pos[c] - pos[a], wy = pos[c + 1] - pos[a + 1], wz = pos[c + 2] - pos[a + 2];
      const fx = uy * wz - uz * wy, fy = uz * wx - ux * wz, fz = ux * wy - uy * wx;
      for (const q of [a, b, c]) { nor[q] += fx; nor[q + 1] += fy; nor[q + 2] += fz; }
    }
    for (let q = v0 * 3; q < v1 * 3; q += 3) { const l = Math.hypot(nor[q], nor[q + 1], nor[q + 2]) || 1; nor[q] /= l; nor[q + 1] /= l; nor[q + 2] /= l; }
  }

  // ==== ships: merge and LOD (WP16a) ====
  // The ship layer (WP16 §6.1, §6.2): a kind-ship vessel in flight (VesselMesh(parts, { ship: true, name, salt }), render3d's
  // syncVessels) draws her static pieces merged per material, in tiers by how many pixels a metre of her covers; every
  // other vessel (and the hangar) draws its rigs exactly as before. The rigs are always built: the layer is an
  // optimisation over them, and until a layer is built its parts' own meshes draw in its place, the same picture.
  //
  // Tiers (§6.1). k: CSS pixels a metre at her nearest point ((H / 2 tan(fov/2)) / max(1, distance − size / 2): the
  // gunner's sight's zoom raises it), kd: k × the renderer's pixel ratio; render3d puts both on SYNC_Q with the camera in
  // her group's frame (q.cam). TIERS: T0 (kd ≥ 20 on, < 17 off; per fine chunk by its own nearest distance; never on Low),
  // T1 (k ≥ 2 / < 1.7; Low 3 / 2.5), T2 (k ≥ 0.7 / < 0.6; Low 1.1 / 0.9), T3 below. What each draws:
  //   T0  T1 + the fine chunks on by their own kd, every rig's [mid | near | fine]
  //   T1  the layers' [mid | near] (a label region's tail left out where its patch shows), glass, label patches, lids, rigs'
  //       [mid | near]
  //   T2  the layers' [midOnly | mid], glass's [midOnly | mid], lids, rigs above water [midOnly | mid]
  //   T3  the far mesh alone (no rig, no shadow)
  // Layers, children of vm.group in part space (water.mjs's vm.group.visible hides them all), each built as a background
  // job (shipTick: ≤ 3 ms of JS a frame across all ships, most visible first) and revealed at most one a frame (its first
  // draw uploads it):
  //   far     at first sight: every part's far() (old parts as boxes, a hull with no FAR row of its own decimated from
  //           its rings), one shipVC mesh
  //   body    at first T2: every static ship piece (a ship part's mesh under no moving node, on no turret ring; rig.dress,
  //           superDress) merged per material, its triangles [midOnly not casting | midOnly | mid | mid not casting |
  //           near | label tails], so a tier and the shadow pass are each one range of one draw; at first T1 again with
  //           the near runs (and whenever the dressing lands); without them after SL.freeS s at T2 or lower
  //   glass   with the body, as the body (its midOnly and mid, its near runs too when the body has them; its fine in the
  //           fine chunks), no tails
  //   caps    at first T2: every launcher's nvCap<k> lids, one mesh per material for all her launchers, its drawn index
  //           written from its lids' classes whenever her tier or a launcher's missiles change: the classes her tier wants
  //           of each launcher's first p.ammo lids (navalAnim's rule: lid k shown while k < ammo; none of a launcher lost)
  //   wet     at first T1: the static pieces of her parts under water (slUnder: a screw's shaft and boss, their dressing;
  //           drawn whole at T1 and T0 only), merged per material [midOnly casting | mid casting | mid | near and tail |
  //           fine]: the shadow pass, T1 and T0 one range each; again whenever the dressing lands. Let go before a bake
  //   fine    at first T0: the fine runs (glass's too) in chunks of 40 m of her length, a triangle in the chunk of its
  //           middle, each on by its own kd (a rig's mesh draws its fine runs while any of its chunks is on)
  //   labels  at first T1: a hull part whose near loft has a label-region tail (runs.tail) gets a patch from WP16b's
  //           labelPatch(d, where, text, style) ('fore': her number on a closed bow, 'aft': her name on a closed stern;
  //           style { stealth, skin, S }) or SL.labelFn (tests): a BufferGeometry (or pieces) in the part's frame, its stroke
  //           (m) in userData.stroke (0.3 number, 0.15 name when not given); on while kd × stroke ≥ 1 (off 15 % below),
  //           only where the near loft draws; patches shared in an LRU of 16, never in a model's key
  //   dress   at first T1: VesselMesh.dressSteps (shipDress, superDress) as a job, never at first sight; then the body
  //           again with it. A part lost later collapses its own dressing with it; the rest isn't dressed again
  // A source mesh draws what its tier wants less what the layers holding it cover (a contiguous range, or hidden:
  // userData.merged); a rig all of whose meshes are covered skips update(). Shadows: the body's [midOnly | mid] as
  // fade's rule has it for each piece (a small part's pieces outside the shadow range), and a moving rig mesh only with a
  // bounding radius ≥ 1 m (T1, T0) or ≥ 2 m (T2) and not under water; near, fine, glass, lids, labels and far never.
  // A part lost (prune): its triangles in every layer collapsed (their indices made degenerate, a partial update; a
  // launcher's lids simply no longer written into the drawn index), no rebuild. Picking: merged and tier-hidden meshes stay pickable (shownPick); noPick pieces never. The bake folds the
  // rigs only (bakeList walks tier-hidden ones, never merged ones), keeping the layers (charred with her). Compact
  // attributes (positions Float32, normals Int16 and colours Uint16 normalised (SL.bits 8: Int8, Uint8), Uint16 indices
  // where they fit), the bounding sphere worked out and the vertex arrays let go once uploaded (the index kept for
  // collapses). A ship whose models aren't all cached draws a far-only stub (vm.farOnly) while they build as a job (a part
  // a step), her rigs added in it, hidden, until all are there.
  const SL = {
    on: true, // (Render3D.shipMerge: false draws every ship by her rigs alone: the same picture, for the tests)
    q: [], // the jobs: { vm, kind, it, pri }
    due: Infinity, // the current slice's end (performance.now())
    reveal: 0, // layers revealed this frame (at most one: its first draw uploads it)
    freeS: 30, // s at T2 or lower before the near runs, the labels and the fine chunks are let go
    chunk: 40, // m of her length a fine chunk
    bits: 16, // compact attributes: 16 (normals Int16, colours Uint16) or 8 (Int8, Uint8)
    ms: 3, // ms of JS a frame for the jobs, every ship's together
    step: 0.75, // ms a step runs at most (as near as a look at the clock every SL_CHK units of work allows): a slice overruns by one at most
    t0: -Infinity, // (the current step's start: shipTick's; outside it every look at the clock ends a step)
    lru: new Map(), // label patches by key: { geos: [{ geo, kind }], stroke, n (meshes using it) }, 16 at most
    labelFn: null, // (tests) in place of WP16b's labelPatch
    tint: false, // (tests, pictures: each ship tinted by her tier, Render3D.shipTint)
    all: new Set(), // every live ship layer's VesselMesh (Render3D.info().ships)
    stats: { ms: 0, worst: 0, steps: 0, reveals: 0, frames: 0, built: 0, merges: 0 }, // (merges: layers' merges begun, for the tests)
  };
  const SL_DEF = { type: 'shipLayer' }; // (the layers' own materials: no paint of a part's)
  const TIERS = { high: { on: [20, 2, 0.7], off: [17, 1.7, 0.6] }, low: { on: [Infinity, 3, 1.1], off: [Infinity, 2.5, 0.9] } };
  const TANK_TIERS = { high: { on: [36, 10, 0], off: [30, 8.5, -Infinity] }, low: { on: [60, 16, 0], off: [50, 13.5, -Infinity] } }; // [tank models] (VesselMesh.tmTier)
  const TIER_WANT = [['mid', 'near', 'tail', 'fine'], ['mid', 'near', 'tail'], ['midOnly', 'mid'], []];
  const slLate = () => performance.now() > SL.due;
  // whether the current step has run its SL.step ms (or the slice is spent): the merge's loops look every SL_CHK units
  const slDue = () => { const t = performance.now(); return t - SL.t0 > SL.step || t > SL.due; };
  const SL_CHK = 256;
  // a vessel's tier after this frame's k and kd, from tier t (hysteresis: up past a tier's on, down below its off)
  function slTierOf(t, k, kd, T) {
    for (let n = 0; n < 8; n++) {
      if (t > 0 && (t === 1 ? kd : k) >= T.on[t - 1]) { t--; continue; }
      if (t < 3 && (t === 0 ? kd : k) < T.off[t]) { t++; continue; }
      break;
    }
    return t;
  }
  // where a part's model sits in her group's frame, as place() puts it (one matrix, two for a twin pair)
  function partMats(p) {
    const d = p.def, z = partZ(p), rz = ((((p.rot || 0) + (d.pusher ? 2 : 0)) & 3) * Math.PI) / 2;
    const Rm = new THREE.Matrix4().makeRotationZ(rz);
    if (d.twinZ) return [-1, 1].map((s) => new THREE.Matrix4().makeTranslation(p.x, p.y, 0).multiply(Rm).multiply(new THREE.Matrix4().makeTranslation(0, 0, s * z)).multiply(new THREE.Matrix4().makeScale(1, 1, s < 0 && d.twinMirror ? -1 : 1)));
    const zm = (ZMIRROR.has(recipe(d)) || d.shape === 'bubble') && z < -0.01;
    return [new THREE.Matrix4().makeTranslation(p.x, p.y, z).multiply(Rm).multiply(new THREE.Matrix4().makeScale(1, 1, zm ? -1 : 1))];
  }
  // a part's model, if it is built already (null: building it would take time)
  function modelCached(d, flip, skin, ctx) {
    if (d.ship) {
      const s = shipSkin(skin, d), C = ctxPick(d, ctx), k0 = d.type + (C.key ? '|c:' + C.key : ''), m0 = models.get(k0);
      return m0 && PAINT_FREE.has(m0) ? m0 : models.get(k0 + (s ? '|s:' + s : '')) || null;
    }
    const r = recipe(d), s = SKIN_GEO.has(r) ? cleanSkin(skin, d) : null, f = d.gv ? false : flip;
    return models.get(d.type + (f ? '|f' : '') + (s ? '|s:' + s : '')) || null;
  }
  // whether every part a flight draws has its model cached (inner parts are never built in flight)
  function slCached(vm, parts) {
    for (const p of parts) if (!p.def.inner && !modelCached(p.def, !!p.flip, p.skin, p.def.ship && ctxUse(p.def) ? vm.ctxOf(p) : undefined)) return false;
    return true;
  }
  // Every part model a ship can show, built now (the flight's load: the player's ship; shipWarmLater the ships the
  // flight can bring after her): parts as Flight or Ship make them, worked out in a context of their own (a throwaway table on copies of the
  // parts, the same keys: the live parts' own context, with her real salt and name, is her VesselMesh's to make); its far
  // stand-ins too. The time it took (ms).
  function shipWarm(parts0, salt, name) {
    need(); ensureShared();
    const parts = parts0.map((p) => (p && p.def ? { ...p } : p)); // (copies: a context kept on a live part would hold this salt over her own)
    const t0 = performance.now(), T = shipCtxKeep(parts, salt || 0, name || '', true);
    for (const p of parts) {
      const d = p.def;
      if (!d || d.inner) continue;
      if (d.ship) shipModel(d, p.skin, ctxUse(d) && T ? shipCtxOf(p) : undefined); else model(d, !!p.flip, p.skin);
      slFarOf(p, d.ship && ctxUse(d) && T ? shipCtxOf(p) : undefined);
    }
    return performance.now() - t0;
  }
  // [WP16 final] The same for a design the flight may bring later (the Range's and its waves' stock ships, not the
  // player's own): her far stand-ins now (cheap: first sight draws them), her part models as a background job behind every
  // ship's own (a part a step, a recipe's steps inside it), so the load builds only the ship in view. One that comes in
  // sight before it is done is a far-only stub as ever, her own stub job building what is still missing.
  const SL_WARM = { sl: { k: -1, jobs: {}, what: '' } }; // (the job's stand-in owner: last in shipTick's order)
  function shipWarmLater(parts0, salt, name) {
    need(); ensureShared();
    const parts = parts0.map((p) => (p && p.def ? { ...p } : p)), T = shipCtxKeep(parts, salt || 0, name || '', true), todo = [];
    for (const p of parts) {
      const d = p.def;
      if (!d || d.inner) continue;
      const C = d.ship && ctxUse(d) && T ? shipCtxOf(p) : undefined;
      slFarOf(p, C);
      todo.push([p, C]);
    }
    (SL_WARM.list || (SL_WARM.list = [])).push(...todo);
    if (!SL_WARM.sl.jobs.warm) slQueue(SL_WARM, 'warm', slWarmJob());
  }
  function* slWarmJob() {
    const L = SL_WARM.list;
    while (L.length) {
      const [p, C] = L.shift(), d = p.def;
      if (modelCached(d, !!p.flip, p.skin, C)) continue;
      SL_WARM.sl.what = 'warm ' + d.type;
      if (d.ship) yield* modelSteps(d, p.skin, C); else model(d, !!p.flip, p.skin);
      yield;
    }
  }

  // ---- a hull's far stand-in when WP16b's FAR row isn't there: its rings decimated (every third, and the last), keel, the
  // bilge's middle, the boot-top's edges and the deck edge each side, banded (antifouling, boot-top, paint, deck), the
  // closed ends capped
  const farHulls = new Map();
  function farHull(d, skin) {
    const key = d.type + '|' + (skin || '');
    if (farHulls.has(key)) return farHulls.get(key);
    const H = shullOf(d), R = H.rings, wl = H.wl, band = shullBand(d) / 2, S = skinFor(skin, d);
    const paint = hexLin(S ? S.base : SH_HAZE), deck = SC.deck, boot = SC.boot, red = SC.red;
    const pick = [];
    for (let i = 0; i < R.length; i++) if (i % 3 === 0 || i === R.length - 1) pick.push(R[i]);
    // a ring's corners up one side (s: -1 port, +1 starboard): [y, z] keel, bilge, boot-top low, high, deck edge
    const side = (r, s) => {
      const P = r.P, at = (i) => [P[2 * i], P[2 * i + 1]], K = r.K, idx = (i) => (s < 0 ? i : (K - i) % K);
      const pts = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => at(idx(i))), out = [pts[0], pts[3]];
      const cross = (y) => { for (let i = 0; i < 7; i++) { const a = pts[i], b = pts[i + 1]; if ((a[0] - y) * (b[0] - y) <= 0 && a[0] !== b[0]) { const t = (y - a[0]) / (b[0] - a[0]); return [y, a[1] + (b[1] - a[1]) * t]; } } return null; };
      const lo = cross(wl - band), hi = cross(wl + band);
      if (lo && lo[0] > pts[3][0]) out.push(lo); else out.push(pts[3]);
      out.push(hi || pts[6]);
      out.push(pts[7]);
      return out;
    };
    const pos = [], col = [], idx = [];
    const quad = (a, b, c, e, rgb, ox, oy, oz) => { // (a b c e round a quad; turned to face out along (ox, oy, oz))
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = e[0] - a[0], wy = e[1] - a[1], wz = e[2] - a[2];
      const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      if (Math.hypot(nx, ny, nz) < 1e-9) return;
      const v0 = pos.length / 3, flip = nx * ox + ny * oy + nz * oz < 0;
      for (const p of flip ? [a, e, c, b] : [a, b, c, e]) { pos.push(p[0], p[1], p[2]); col.push(rgb[0], rgb[1], rgb[2]); }
      idx.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
    };
    const colOf = [red, red, boot, paint];
    for (let i = 1; i < pick.length; i++) {
      const a = pick[i - 1], b = pick[i];
      for (const s of [-1, 1]) {
        const A = side(a, s), B = side(b, s);
        for (let j = 0; j < 4; j++) {
          const p0 = [a.x, A[j][0], A[j][1]], p1 = [b.x, B[j][0], B[j][1]], p2 = [b.x, B[j + 1][0], B[j + 1][1]], p3 = [a.x, A[j + 1][0], A[j + 1][1]];
          quad(p0, p1, p2, p3, colOf[j], 0, (A[j][0] + A[j + 1][0]) / 2 - (a.yd + a.yk) / 2, s);
        }
      }
      const da = side(a, -1)[4], db = side(b, -1)[4], ea = side(a, 1)[4], eb = side(b, 1)[4];
      quad([a.x, da[0], da[1]], [b.x, db[0], db[1]], [b.x, eb[0], eb[1]], [a.x, ea[0], ea[1]], deck, 0, 1, 0);
    }
    const E = d.shull.ends || {};
    for (const [r, s, e] of [[pick[0], -1, E.aft], [pick[pick.length - 1], 1, E.fore]]) {
      if (e === 'joint' || !r) continue;
      const ring = [...side(r, -1), ...side(r, 1).reverse()], c = [r.x, (r.yd + r.yk) / 2, 0];
      for (let j = 0; j < ring.length; j++) { const p = ring[j], q = ring[(j + 1) % ring.length]; quad(c, [r.x, p[0], p[1]], [r.x, q[0], q[1]], c, paint, s, 0, 0); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const out = farFix(g, S);
    farHulls.set(key, out);
    return out;
  }
  // a part's far stand-in (far(), or the decimated hull when its FAR row isn't there)
  function slFarOf(p, ctx) {
    const d = p.def;
    if (d.inner) return null;
    if (d.shull && !(d.ship && (hasOwn(FAR, d.type) || (d.style && hasOwn(FAR, d.style)) || hasOwn(FAR, d.shape)))) return farHull(d, d.ship ? shipSkin(p.skin, d) : cleanSkin(p.skin, d));
    return far(d, p.skin, ctx);
  }

  // ---- merging: pieces { g, M (Matrix4 into the group's frame), take: [[from, count] in index entries, ...] per bucket,
  // uvOff } into one compact geometry whose buckets lie in the order given; the runs come back as each bucket's
  // [start, count] and each part's ranges (for collapsing); a generator (yields every few thousand triangles)
  const _nm = { m: null };
  const SL_STEP = 4000; // (vertices or triangles a step: well under a millisecond; the loops plain functions, so they're compiled as such)
  const SL_VSTEP = 2000; // (vertices a step where each is moved, turned and packed: the dearest loop)
  // whether a colour attribute holds a value outside 0..1 (then kept as Float32), worked out once for each array and
  // version: the models' geometry is shared by every ship and every rebuild of her layers
  const SL_WIDE = new WeakMap();
  function slWide(C) {
    const k = C.array || C, w = SL_WIDE.get(k);
    if (w && w.v === C.version) return w.wide;
    const a = bakeArr(C, 3).a;
    let wide = false;
    for (let i = 0; i < a.length; i++) if (a[i] > 1 || a[i] < 0) { wide = true; break; }
    SL_WIDE.set(k, { v: C.version, wide });
    return wide;
  }
  // a piece's vertices it takes, numbered in its map (from its first index entry a: the next to look at)
  function slMap(pc, L, a, c, n) {
    const IA = pc.g.index ? pc.g.index.array : null, map = pc.map, e = a + c - (c % 3);
    for (let j = a; j < e; j++) { const v = IA ? IA[j] : j; if (map[v] < 0) map[v] = n++; }
    return n;
  }
  // a piece's vertices v..e into the compact arrays (W: the merge's state); returns the bounds kept in W
  function slVerts(pc, W, v, e) {
    const P = pc.P, ps = pc.ps, N = pc.N, ns = pc.ns, C = pc.C, cs = pc.cs, U = pc.U, us = pc.us, du = pc.du, dv = pc.dv, M = pc.e, n = pc.n, map = pc.map;
    const pos = W.pos, nor = W.nor, col = W.col, uv = W.uv, NK = W.NK, CK = W.CK, v0 = pc.v0, B = W.B;
    for (; v < e; v++) {
      const o = map[v];
      if (o < 0) continue;
      const w = (v0 + o) * 3, x = P[v * ps], y = P[v * ps + 1], z = P[v * ps + 2];
      const X = M[0] * x + M[4] * y + M[8] * z + M[12], Y = M[1] * x + M[5] * y + M[9] * z + M[13], Z = M[2] * x + M[6] * y + M[10] * z + M[14];
      pos[w] = X; pos[w + 1] = Y; pos[w + 2] = Z;
      if (X < B[0]) B[0] = X; if (X > B[3]) B[3] = X; if (Y < B[1]) B[1] = Y; if (Y > B[4]) B[4] = Y; if (Z < B[2]) B[2] = Z; if (Z > B[5]) B[5] = Z;
      if (N) {
        const a = N[v * ns], b = N[v * ns + 1], c = N[v * ns + 2], nx = n[0] * a + n[3] * b + n[6] * c, ny = n[1] * a + n[4] * b + n[7] * c, nz = n[2] * a + n[5] * b + n[8] * c, l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        nor[w] = Math.round((nx / l) * NK); nor[w + 1] = Math.round((ny / l) * NK); nor[w + 2] = Math.round((nz / l) * NK);
      }
      if (C) { if (CK) { const r = C[v * cs], g = C[v * cs + 1], b = C[v * cs + 2]; col[w] = Math.round(r * CK); col[w + 1] = Math.round(g * CK); col[w + 2] = Math.round(b * CK); } else { col[w] = C[v * cs]; col[w + 1] = C[v * cs + 1]; col[w + 2] = C[v * cs + 2]; } }
      if (U) { const u2 = (v0 + o) * 2; uv[u2] = U[v * us] + du; uv[u2 + 1] = U[v * us + 1] + dv; }
    }
  }
  // a piece's triangles of index entries a..a+c into idx from k (a mirrored piece's turned back over); returns k
  function slTris(pc, idx, k, a, c) {
    const IA = pc.g.index ? pc.g.index.array : null, map = pc.map, b0 = pc.v0, flip = pc.flip, e = a + c - (c % 3);
    for (let j = a; j < e; j += 3) {
      const i0 = IA ? IA[j] : j, i1 = IA ? IA[j + 1] : j + 1, i2 = IA ? IA[j + 2] : j + 2;
      idx[k++] = b0 + map[i0]; idx[k++] = b0 + map[flip ? i2 : i1]; idx[k++] = b0 + map[flip ? i1 : i2];
    }
    return k;
  }
  function* slMerge(pieces, nb, opts) {
    SL.stats.merges++;
    // vertex count: every source vertex a piece takes (remapped)
    let nv = 0, ni = 0, work = 0;
    for (const pc of pieces) {
      pc.map = new Int32Array(pc.g.attributes.position.count).fill(-1);
      let n = 0;
      for (const L of pc.take) for (const [a, c] of L) { ni += c - (c % 3); n = slMap(pc, L, a, c, n); work += c; }
      pc.nv = n; nv += n;
      if (work > SL_STEP * 4 || slDue()) { work = 0; yield; }
    }
    // (colours as Uint16 (Uint8) fractions, unless one is outside 0..1: a hull's topsides brighten to 1.04 of its paint
    // towards the deck edge, which a fraction can't hold: then as they are, Float32)
    let wide = false;
    if (opts.color) for (const pc of pieces) { const C = pc.g.attributes.color; if (C && !wide) { wide = slWide(C); work += C.count; if (work > SL_STEP || slDue()) { work = 0; yield; } } }
    if (slDue()) { work = 0; yield; } // (the arrays allocated in a step of their own)
    const vc = !!opts.color, uvOn = !!opts.uv, b8 = SL.bits === 8;
    const W = { pos: new Float32Array(nv * 3), nor: b8 ? new Int8Array(nv * 3) : new Int16Array(nv * 3), NK: b8 ? 127 : 32767, col: vc ? (wide ? new Float32Array(nv * 3) : b8 ? new Uint8Array(nv * 3) : new Uint16Array(nv * 3)) : null, CK: wide ? 0 : b8 ? 255 : 65535,
      uv: uvOn ? new Float32Array(nv * 2) : null, B: [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity] };
    const idx = new (nv > 65535 ? Uint32Array : Uint16Array)(ni);
    if (!_nm.m) _nm.m = new THREE.Matrix3();
    if (slDue()) { work = 0; yield; }
    let v0 = 0;
    for (const pc of pieces) {
      const A = pc.g.attributes, Pa = bakeArr(A.position, 3), Na = bakeArr(A.normal, 3), Ca = W.col && A.color ? bakeArr(A.color, 3) : null, Ua = W.uv && A.uv ? bakeArr(A.uv, 2) : null;
      pc.P = Pa.a; pc.ps = Pa.s; pc.N = Na && Na.a; pc.ns = Na && Na.s; pc.C = Ca && Ca.a; pc.cs = Ca && Ca.s; pc.U = Ua && Ua.a; pc.us = Ua && Ua.s;
      pc.du = pc.uvOff ? pc.uvOff[0] : 0; pc.dv = pc.uvOff ? pc.uvOff[1] : 0; pc.e = pc.M.elements; pc.n = _nm.m.getNormalMatrix(pc.M).elements.slice(); pc.flip = pc.M.determinant() < 0;
      pc.v0 = v0;
      const nAll = pc.map.length;
      for (let v = 0; v < nAll; v += SL_CHK) { slVerts(pc, W, v, Math.min(nAll, v + SL_CHK)); work += Math.min(SL_CHK, nAll - v); if (work > SL_VSTEP || slDue()) { work = 0; yield; } }
      v0 += pc.nv;
    }
    // the indices, bucket by bucket, each piece's in the order given
    const runs = [], parts = new Map();
    let k = 0;
    for (let b = 0; b < nb; b++) {
      const s0 = k;
      for (const pc of pieces) {
        const L = pc.take[b];
        if (!L || !L.length) continue;
        const r0 = k;
        for (const [a, c] of L) for (let j = a; j < a + c; j += SL_CHK * 6) { const cc = Math.min(SL_CHK * 6, a + c - j); k = slTris(pc, idx, k, j, cc); work += cc / 3; if (work > SL_STEP || slDue()) { work = 0; yield; } }
        if (pc.part && k > r0) { let L2 = parts.get(pc.part); if (!L2) parts.set(pc.part, (L2 = [])); L2.push([r0, k - r0]); }
        if (pc.tail && k > r0) pc.tailAt = [r0, k - r0];
        if (pc.rec) (pc.at || (pc.at = []))[b] = [r0, k - r0]; // (each bucket's range of this piece: the lids')
      }
      runs.push([s0, k - s0]);
    }
    for (const pc of pieces) { pc.map = pc.P = pc.N = pc.C = pc.U = null; }
    const geo = new THREE.BufferGeometry(), { pos, nor, col, uv, B } = W;
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3, true));
    if (col) geo.setAttribute('color', new THREE.BufferAttribute(col, 3, !wide));
    if (uv) geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    // (its bounds from the loop: the box, and a sphere round it, a little large but never too small for the culling)
    if (nv) { geo.boundingBox = new THREE.Box3(new THREE.Vector3(B[0], B[1], B[2]), new THREE.Vector3(B[3], B[4], B[5])); geo.boundingSphere = new THREE.Sphere(new THREE.Vector3((B[0] + B[3]) / 2, (B[1] + B[4]) / 2, (B[2] + B[5]) / 2), Math.hypot(B[3] - B[0], B[4] - B[1], B[5] - B[2]) / 2); }
    else { geo.boundingBox = new THREE.Box3(); geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0); }
    const bytes = pos.byteLength + nor.byteLength + (col ? col.byteLength : 0) + (uv ? uv.byteLength : 0) + idx.byteLength;
    geo.userData.slBytes = bytes;
    // (the vertex arrays let go once on the GPU: nothing reads them again; the index stays, for a lost part's collapse)
    for (const k2 of ['position', 'normal', 'color', 'uv']) { const a = geo.attributes[k2]; if (a) a.onUpload(slRelease); }
    return { geo, runs, parts, bytes };
  }
  function slRelease() { this.array = null; }
  // a material for a layer, as its sources' (their kind's program; their paint before any charring; a camouflage's
  // pattern unshifted: each source's shift is in its uvs)
  function slMat(m0, rig) {
    const m = new THREE.MeshStandardMaterial(), U = m0.userData, ch = rig && rig.charred;
    m.color.copy(U.c0 || m0.color); if (ch) m.color.multiplyScalar(1 / 0.35);
    m.roughness = m0.roughness; m.metalness = m0.metalness; m.envMapIntensity = ch && U.env0 != null ? U.env0 : m0.envMapIntensity;
    m.envMap = m0.envMap; m.vertexColors = m0.vertexColors; m.side = m0.side;
    const cm = m0.map && CAMO_OF.get(m0.map);
    m.map = cm ? cm.t : m0.map || null;
    if (U.glass) { m.transparent = true; m.opacity = U.op != null ? U.op : m0.opacity; m.userData.glass = true; m.onBeforeCompile = glassHook; m.customProgramCacheKey = glassKey; }
    m.userData.op = m.opacity; m.userData.c0 = m.color.clone(); m.userData.layer = true;
    return m;
  }
  // what makes two sources' materials draw the same (the layer they can share)
  function slKey(m) {
    const U = m.userData, c = U.c0 || m.color, map = m.map, cm = map && CAMO_OF.get(map);
    return [m.vertexColors ? 1 : 0, U.glass ? 1 : 0, m.side, c.r.toFixed(5), c.g.toFixed(5), c.b.toFixed(5), m.roughness, m.metalness, U.env0 != null ? U.env0 : m.envMapIntensity, cm ? cm.t.uuid : map ? map.uuid : ''].join('|');
  }

  // ---- what of her is static: every ship part's mesh under no moving node (its rig's role groups: yaw, pitch, recoil,
  // antenna, a screw, a rudder ...), the part on no turret ring; a launcher's lids (nvCap<k> groups) apart; and every
  // rig's dressing. Entries { mesh, rig, M, key, kind: 'body' | 'glass' | 'cap', cap (lid k), cast, R (its runs) }
  // (instance() lands a sub's role on rig[role], a Group; these roles gather in lists; what else a rig holds isn't a role)
  const SL_NOT = new Set(['root', 'twin', 'dress', 'pylons', 'modsMesh']), SL_LISTS = ['spins', 'revs', 'droops', 'stores', 'hinges', 'docks', 'ruMove'];
  function slRoles(rig) {
    const mv = new Set(), caps = new Map();
    for (const k of Object.keys(rig)) {
      if (SL_NOT.has(k)) continue;
      const v = rig[k];
      if (!v || !v.isGroup || v === rig.root || (rig.holders && rig.holders.includes(v))) continue;
      const cap = /^nvCap(\d+)$/.exec(k);
      if (cap) caps.set(v, +cap[1]); else mv.add(v);
    }
    for (const k of SL_LISTS) if (Array.isArray(rig[k])) for (const g of rig[k]) if (g && g.isObject3D) mv.add(g);
    if (rig.pivot && rig.pivot.isObject3D) mv.add(rig.pivot);
    return { mv, caps };
  }
  // (as steps: a yield every few rigs; kept on her state while her rigs, her losses and her dressing are as they were, so
  // the body's, the lids' and the fine chunks' jobs walk her once)
  function* slEntriesSteps(vm) {
    const S = vm.sl, key = S ? (S.gen || 0) + '|' + S.dressV : null, C = S && S.ents;
    if (C && C.key === key && C.list.length === vm.list.length && C.list.every((r, i) => r === vm.list[i])) return C.out;
    const out = [], tg = vm.tgOf || null, under = slUnder(vm), list = vm.list.slice();
    let n = 0;
    for (const rig of list) {
      if (S && (++n % 6 === 0 || slDue())) { S.what = 'entries'; yield; }
      const p = rig.part;
      if (!rig.ship || p.def.inner) continue;
      const wet = under.has(p); // (a part under water: drawn whole at T1 and T0 only, so its static pieces go in the wet layer, not the body)
      const ring = !!(tg && tg.get(p.id));
      if (!ring) {
        const { mv, caps } = slRoles(rig);
        const walk = (o, M, cap) => {
          if (o !== rig.root && mv.has(o)) return;
          if (o.matrixAutoUpdate) o.updateMatrix();
          const W = new THREE.Matrix4().multiplyMatrices(M, o.matrix), c = caps.has(o) ? caps.get(o) : cap;
          if (o.isMesh && o.userData.part === p && o.material && o.material.isMeshStandardMaterial && o.geometry && o.geometry.attributes.position && !(wet && c != null)) {
            const m = o.material, glass = !!m.userData.glass;
            out.push({ mesh: o, rig, M: W, key: slKey(m), kind: wet ? 'wet' : c != null ? 'cap' : glass ? 'glass' : 'body', cap: c, cast: !rig.small && shipCasts(o), R: o.userData.runs || null, mat: m });
          }
          for (const ch of o.children) walk(ch, W, c);
        };
        walk(rig.root, new THREE.Matrix4(), null);
      }
      if (rig.dressMeshes) for (const o of rig.dressMeshes) { // (the dressing, in the group's own frame)
        const m = o.material;
        if (!m || !m.isMeshStandardMaterial) continue;
        out.push({ mesh: o, rig, M: new THREE.Matrix4(), key: slKey(m), kind: wet ? 'wet' : m.userData.glass ? 'glass' : 'body', cap: null, cast: !rig.small && shipCasts(o), R: o.userData.runs || null, mat: m, dress: true });
      }
    }
    if (S) { S.ents = { key, list, out }; S.what = 'entries'; }
    return out;
  }
  const slEntries = (vm) => drain(slEntriesSteps(vm));
  // a source's ranges per class (index entries): runs as model() gives them, all of it mid without
  function slRuns(e) {
    const g = e.mesh.geometry, n = g.index ? g.index.count : g.attributes.position.count, R = e.R && e.R.own ? e.R : null;
    if (!R) return { midOnly: [0, 0], mid: [0, n], near: [n, 0], tail: [n, 0], fine: [n, 0] };
    return { midOnly: R.midOnly, mid: R.mid, near: [R.near[0], R.tail ? R.tail[0] - R.near[0] : R.near[1]], tail: R.tail || [R.near[0] + R.near[1], 0], fine: R.fine };
  }
  const SL_TAIL_ORDER = { aft: 0, fore: 1 }; // (the name's tail before the number's: the name's patch comes on nearer, so the patches shown are always the last tails)
  // the camouflage's shift a source's uvs take (camoMap's, by where its part is)
  function slUvOff(e) {
    const cm = e.mat.map && CAMO_OF.get(e.mat.map);
    return cm && cm.v ? [0, cm.v] : null;
  }

  // ---- the jobs
  function slQueue(vm, kind, it) {
    const S = vm.sl;
    if (S.jobs[kind]) return;
    const J = { vm, kind, it, done: false };
    S.jobs[kind] = J;
    SL.q.push(J);
  }
  function slDrop(vm) {
    const S = vm.sl;
    for (const k of Object.keys(S.jobs)) { const J = S.jobs[k]; if (J) { J.done = true; const i = SL.q.indexOf(J); if (i >= 0) SL.q.splice(i, 1); } }
    S.jobs = {};
  }
  // once a frame, before any ship is synced: a new frame's reveal
  function shipFrame() { SL.reveal = 0; SL.stats.frames++; }
  // once a frame, after every ship is synced: the jobs, most visible ship first, until ms is spent (a step at a time)
  function shipTick(ms) {
    if (!SL.q.length) return 0;
    const t0 = performance.now();
    SL.due = t0 + (ms == null ? SL.ms : ms);
    SL.q.sort((a, b) => (b.kind === 'far') - (a.kind === 'far') || (b.vm.sl.k || 0) - (a.vm.sl.k || 0)); // (a far mesh first: a stub draws nothing else)
    const L = (SL.stats.last = []); // (this tick's steps: [kind, ms, what], for the tests)
    while (SL.q.length && !slLate()) {
      const J = SL.q[0], s0 = performance.now();
      SL.t0 = s0;
      let r;
      J.vm.sl.what = '';
      try { r = J.it.next(); } catch (err) {
        r = { done: true, value: null };
        if (J.kind === 'dress') { console.error('Parts3D: a ship\'s dressing failed (she goes without the rest of it)', err); const S2 = J.vm.sl; S2.dress = 2; S2.dressV++; S2.dirty = true; } // (what was hung kept; her merge goes on)
        else { console.error('Parts3D: a ship layer job failed (her rigs drawn instead)', err); J.vm.sl.broken = true; }
      }
      SL.stats.steps++;
      L.push([J.kind, performance.now() - s0, J.vm.sl.what || '']);
      if (r.done) { SL.q.shift(); J.done = true; if (J.vm.sl.jobs[J.kind] === J) J.vm.sl.jobs[J.kind] = null; }
    }
    SL.due = Infinity; SL.t0 = -Infinity;
    const t = performance.now() - t0;
    SL.stats.ms += t; SL.stats.worst = Math.max(SL.stats.worst, t);
    return t;
  }
  // every job run to the end (the tests, a ship's pictures)
  function shipFinish() { const due = SL.due; SL.due = Infinity; let n = 0; while (SL.q.length && n++ < 1e6) { const J = SL.q[0], r = J.it.next(); if (r.done) { SL.q.shift(); J.done = true; if (J.vm.sl.jobs[J.kind] === J) J.vm.sl.jobs[J.kind] = null; } } SL.due = due; }

  // ---- her layer's state
  function slNew(vm) {
    const S = { vm, tier: 3, k: 0, kd: 0, cam: null, high: true, jobs: {}, far: null, body: null, glass: null, caps: null, fine: null, wet: null, labels: null, pend: [],
      dress: 0, dressV: 0, lowSince: null, dirty: true, sig: '', wreck: false, broken: false, under: null, fineOn: new Set(), ents: null, what: '' };
    SL.all.add(vm);
    return S;
  }
  // a built layer: { kind, meshes: [{ mesh, runs (bucket ranges), parts }], src (Set of source meshes), cls (what it covers),
  // near, dressV, bytes }
  function slLayerFree(L) {
    if (!L) return;
    for (const it of L.meshes) { it.mesh.removeFromParent(); it.mesh.geometry.dispose(); if (it.own) it.mesh.material.dispose(); }
    L.meshes.length = 0;
  }
  function slMatOf(vm, e) { // (a layer's material per key, shared by her layers)
    const S = vm.sl, K = S.mats || (S.mats = new Map());
    let m = K.get(e.key);
    if (!m) { m = slMat(e.mat, e.rig); if (S.wreck) slChar(m, true); K.set(e.key, m); }
    return m;
  }
  function slChar(m, on) {
    if (!!m.userData.charred === on) return;
    m.userData.charred = on;
    if (m.userData.env0 == null) m.userData.env0 = m.envMapIntensity;
    m.userData.c0.multiplyScalar(on ? 0.35 : 1 / 0.35); m.color.copy(m.userData.c0);
    m.envMapIntensity = on ? 0.2 : m.userData.env0;
  }
  function slMesh(geo, mat, tag) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.matrixAutoUpdate = false; mesh.castShadow = false; mesh.receiveShadow = true; mesh.raycast = noop;
    mesh.userData.layer = tag; mesh.visible = false;
    return mesh;
  }

  // the body (and glass) layer: every static source's classes merged per material
  function* slBodyJob(vm, near) {
    const S = vm.sl, dressV = S.dressV, gen = S.gen || 0, E = yield* slEntriesSteps(vm), by = new Map();
    for (const e of E) if (e.kind === 'body' || e.kind === 'glass') { const k = e.kind + '#' + e.key; let L = by.get(k); if (!L) by.set(k, (L = [])); L.push(e); }
    const out = { kind: 'body', meshes: [], src: new Set(), near, dressV, bytes: 0, tails: [] }, glass = { kind: 'glass', meshes: [], src: new Set(), near, dressV, bytes: 0 };
    for (const [k, L] of by) {
      const isGlass = k.startsWith('glass#'), m = slMatOf(vm, L[0]);
      // buckets: midOnly not casting, midOnly, mid, mid not casting, near, tails (aft, then fore)
      const pieces = [];
      for (const e of L) {
        const R = slRuns(e), cast = e.cast, rg = (r) => (r[1] > 0 ? [r] : []), tw = rg(R.tail);
        const tk = !near ? [] : isGlass ? [...rg(R.near), ...tw] : rg(R.near); // (glass as the body: its near runs at first T1, its fine in the fine chunks)
        const take = [cast ? [] : rg(R.midOnly), cast ? rg(R.midOnly) : [], cast ? rg(R.mid) : [], cast ? [] : rg(R.mid), tk, []];
        const tails = [[], []];
        if (!isGlass && near && tw.length) { const w = e.rig.part.def.shull && e.rig.part.def.shull.ends && e.rig.part.def.shull.ends.aft === 'closed' && !(e.rig.part.def.shull.ends.fore === 'closed') ? 'aft' : 'fore'; tails[SL_TAIL_ORDER[w]] = tw; }
        pieces.push({ g: e.mesh.geometry, M: e.M, take: [...take.slice(0, 5), tails[0], tails[1]], part: e.rig.part, uvOff: slUvOff(e), src: e.mesh, tail: near && !isGlass && tw.length > 0 });
      }
      if (!pieces.some((pc) => pc.take.some((T) => T.some((x) => x[1] >= 3)))) continue; // (nothing of this material at this build: its near glass at T2, say)
      const r = yield* slMerge(pieces, 7, { color: !!m.vertexColors, uv: !!m.map });
      if (gen !== (S.gen || 0) || S.vm.disposed) { slLayerFree(out); slLayerFree(glass); r.geo.dispose(); return; } // (a part lost or the ship gone meanwhile: built again, what it made let go)
      const mesh = slMesh(r.geo, m, isGlass ? 'glass' : 'body'), U = mesh.userData, R6 = r.runs;
      const st = (b) => R6[b][0], en = (b) => R6[b][0] + R6[b][1];
      U.slRuns = { midOnly: [st(0), en(1) - st(0)], mid: [st(2), en(3) - st(2)], shadow: [st(1), en(2) - st(1)], near: [st(4), R6[4][1]], tails: [[st(5), R6[5][1]], [st(6), R6[6][1]]], end: en(6) };
      U.range = [0, 0]; U.shRange = U.slRuns.shadow;
      mesh.onBeforeRender = rangeOn; mesh.onAfterRender = rangeOff; mesh.onBeforeShadow = shadowOn; mesh.onAfterShadow = rangeOff;
      mesh.castShadow = U.slRuns.shadow[1] > 0;
      const T = isGlass ? glass : out;
      T.meshes.push({ mesh, parts: r.parts, tails: pieces.filter((pc) => pc.tailAt).map((pc) => ({ part: pc.part, at: pc.tailAt })) });
      T.bytes += r.bytes;
      for (const pc of pieces) T.src.add(pc.src);
      yield;
    }
    out.cls = near ? ['midOnly', 'mid', 'near', 'tail'] : ['midOnly', 'mid'];
    glass.cls = out.cls;
    S.pend.push(out, glass);
  }
  // the wet layer: the static pieces of her parts under water (a screw's shaft and boss, their dressing), which draw only
  // at T1 and T0 and then whole, merged per material: buckets [midOnly casting (the shadow pass's alone) | mid casting |
  // mid not casting | near and tail | fine], so the shadow pass, T1 and T0 are each one range of one draw
  function* slWetJob(vm) {
    const S = vm.sl, dressV = S.dressV, gen = S.gen || 0, E = (yield* slEntriesSteps(vm)).filter((e) => e.kind === 'wet'), by = new Map();
    for (const e of E) { let L = by.get(e.key); if (!L) by.set(e.key, (L = [])); L.push(e); }
    const out = { kind: 'wet', meshes: [], src: new Set(), dressV, bytes: 0, cls: ['midOnly', 'mid', 'near', 'tail', 'fine'], under: slUnder(vm) };
    for (const L of by.values()) {
      const m = slMatOf(vm, L[0]), rg = (r) => (r[1] > 0 ? [r] : []);
      const pieces = L.map((e) => { const R = slRuns(e), c = e.cast; return { g: e.mesh.geometry, M: e.M, take: [c ? rg(R.midOnly) : [], c ? rg(R.mid) : [], c ? [] : rg(R.mid), [...rg(R.near), ...rg(R.tail)], rg(R.fine)], part: e.rig.part, uvOff: slUvOff(e), src: e.mesh }; });
      if (!pieces.some((pc) => pc.take.some((T) => T.some((x) => x[1] >= 3)))) continue;
      const r = yield* slMerge(pieces, 5, { color: !!m.vertexColors, uv: !!m.map });
      if (gen !== (S.gen || 0) || S.vm.disposed) { slLayerFree(out); r.geo.dispose(); return; }
      const mesh = slMesh(r.geo, m, 'wet'), U = mesh.userData, R5 = r.runs, st = (b) => R5[b][0], en = (b) => R5[b][0] + R5[b][1];
      U.slRuns = { shadow: [st(0), en(1) - st(0)], t1: [st(1), en(3) - st(1)], t0: [st(1), en(4) - st(1)] };
      U.range = [0, 0]; U.shRange = U.slRuns.shadow;
      mesh.onBeforeRender = rangeOn; mesh.onAfterRender = rangeOff; mesh.onBeforeShadow = shadowOn; mesh.onAfterShadow = rangeOff;
      out.meshes.push({ mesh, parts: r.parts });
      out.bytes += r.bytes;
      for (const pc of pieces) out.src.add(pc.src);
      yield;
    }
    S.pend.push(out);
  }
  // the lids: every launcher's of one material in one mesh (her launchers' lids share a draw), their triangles by class
  // ([midOnly | mid | near and tail | fine], launcher by launcher, each lid's in order), the drawn index written afresh
  // from them whenever her tier or a launcher's missiles change (slCapsDraw): the lids shown (lid k while k < its
  // launcher's ammo, navalAnim's rule; none of a launcher lost) with the classes her tier wants, as their rigs draw them
  function* slCapsJob(vm) {
    const S = vm.sl, gen = S.gen || 0, E = (yield* slEntriesSteps(vm)).filter((e) => e.kind === 'cap'), by = new Map(), ord = new Map();
    for (const e of E) { if (!ord.has(e.rig.part)) ord.set(e.rig.part, ord.size); let L = by.get(e.key); if (!L) by.set(e.key, (L = [])); L.push(e); }
    const out = { kind: 'caps', meshes: [], src: new Set(), bytes: 0 };
    for (const L of by.values()) {
      L.sort((a, b) => ord.get(a.rig.part) - ord.get(b.rig.part) || a.cap - b.cap);
      const m = slMatOf(vm, L[0]), pieces = L.map((e) => { const R = slRuns(e), rg = (r) => (r[1] > 0 ? [r] : []); return { g: e.mesh.geometry, M: e.M, take: [rg(R.midOnly), rg(R.mid), [...rg(R.near), ...rg(R.tail)], rg(R.fine)], part: e.rig.part, src: e.mesh, cap: e.cap, uvOff: slUvOff(e), rec: true }; });
      const r = yield* slMerge(pieces, 4, { color: !!m.vertexColors, uv: !!m.map });
      if (gen !== (S.gen || 0) || S.vm.disposed) { slLayerFree(out); r.geo.dispose(); return; }
      // its launchers ({ part, lidN, gone }), each lid's launcher (li) and ranges per class (index entries in the merged
      // order), and that order kept to write the drawn index from
      const ls = [], li = new Map();
      for (const pc of pieces) { let i = li.get(pc.part); if (i == null) { li.set(pc.part, (i = ls.length)); ls.push({ part: pc.part, lidN: 0, gone: false }); } ls[i].lidN = Math.max(ls[i].lidN, pc.cap + 1); }
      const lids = pieces.map((pc) => ({ cap: pc.cap, li: li.get(pc.part), at: [0, 1, 2, 3].map((b) => (pc.at && pc.at[b]) || [0, 0]) }));
      const mesh = slMesh(r.geo, m, 'caps'), U = mesh.userData;
      U.lids = lids; U.ls = ls; U.lidN = ls.length ? Math.max(...ls.map((x) => x.lidN)) : 0; U.src = r.geo.index.array.slice(); U.st = -1; U.sn = new Float64Array(ls.length).fill(-1);
      U.part = null;
      out.meshes.push({ mesh, parts: r.parts });
      out.bytes += r.bytes;
      for (const pc of pieces) out.src.add(pc.src);
      yield;
    }
    out.cls = SHIP_CLS.concat('tail');
    S.pend.push(out);
  }
  // the lids' drawn index: each launcher's lids shown (k < its ammo; none once it is lost) with the classes tier t wants,
  // written from the merged order (only when they change: a missile fired, a launcher lost, a tier crossed; the check
  // allocates nothing); the count drawn
  const SL_CAP_WANT = [[1, 2, 3], [1, 2], [0, 1], []];
  function slCapsDraw(mesh, t) {
    const U = mesh.userData, ls = U.ls, sn = U.sn;
    let same = U.st === t;
    for (let i = 0; i < ls.length; i++) { const L = ls[i], a = L.part.ammo, n = L.gone ? 0 : Math.min(a == null ? Infinity : a, L.lidN); if (sn[i] !== n) { sn[i] = n; same = false; } }
    if (same) return mesh.geometry.drawRange.count;
    U.st = t;
    const I = mesh.geometry.index, A = I.array, src = U.src;
    let w = 0;
    for (const b of SL_CAP_WANT[t]) for (const L of U.lids) if (L.cap < sn[L.li]) { const [s0, c] = L.at[b]; for (let j = s0; j < s0 + c; j++) A[w++] = src[j]; }
    mesh.geometry.drawRange.count = w;
    if (w) { I.addUpdateRange(0, w); I.needsUpdate = true; }
    return w;
  }
  // the fine runs in chunks of SL.chunk m along her length, per material: each triangle in the chunk of its middle, so a
  // long mesh (a part's rails, a dressing hook's run across joints) is cut along her length as its own pieces are
  function* slFineJob(vm) {
    const S = vm.sl, dressV = S.dressV, gen = S.gen || 0, E = (yield* slEntriesSteps(vm)).filter((e) => e.kind === 'body' || e.kind === 'glass'), by = new Map(), src = [];
    let x0 = Infinity, work = 0;
    for (const e of E) { // (each source's fine triangles' middles along her length)
      const R = slRuns(e).fine;
      if (!(R[1] > 0)) continue;
      const g = e.mesh.geometry, IA = g.index ? g.index.array : null, Pa = bakeArr(g.attributes.position, 3), P = Pa.a, ps = Pa.s, M = e.M.elements, n = Math.floor(R[1] / 3), xs = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        let x = 0;
        for (let q = 0; q < 3; q++) { const j = R[0] + i * 3 + q, v = IA ? IA[j] : j; x += M[0] * P[v * ps] + M[4] * P[v * ps + 1] + M[8] * P[v * ps + 2]; }
        xs[i] = x / 3 + M[12];
        if (xs[i] < x0) x0 = xs[i];
      }
      src.push({ e, R, xs });
      work += n;
      if (work > SL_STEP || slDue()) { work = 0; S.what = 'fine cut'; yield; }
    }
    for (const { e, R, xs } of src) { // (runs of neighbouring triangles in one chunk, per chunk and material)
      let c0 = -1, a = 0;
      const put = (c, from, to) => { if (to <= from) return; const k = c + '#' + e.key; let L = by.get(k); if (!L) by.set(k, (L = new Map())); let T = L.get(e); if (!T) L.set(e, (T = [])); T.push([R[0] + from * 3, (to - from) * 3]); };
      for (let i = 0; i < xs.length; i++) { const c = Math.floor((xs[i] - x0) / SL.chunk); if (c !== c0) { put(c0, a, i); c0 = c; a = i; } }
      put(c0, a, xs.length);
    }
    const out = { kind: 'fine', meshes: [], src: new Set(), dressV, bytes: 0 };
    for (const L of by.values()) {
      const es = [...L.keys()], m = slMatOf(vm, es[0]), pieces = es.map((e) => ({ g: e.mesh.geometry, M: e.M, take: [L.get(e)], part: e.rig.part, src: e.mesh, uvOff: slUvOff(e) }));
      const r = yield* slMerge(pieces, 1, { color: !!m.vertexColors, uv: !!m.map });
      if (gen !== (S.gen || 0) || S.vm.disposed) { slLayerFree(out); r.geo.dispose(); return; }
      const mesh = slMesh(r.geo, m, 'fine');
      out.meshes.push({ mesh, parts: r.parts, box: r.geo.boundingBox.clone(), on: false, srcs: pieces.map((pc) => pc.src) });
      out.bytes += r.bytes;
      for (const pc of pieces) out.src.add(pc.src);
      yield;
    }
    out.cls = ['fine'];
    S.pend.push(out);
  }
  // the label patches: a hull part with a label-region tail, its number (a closed bow) or name (a closed stern)
  function* slLabelJob(vm) {
    const S = vm.sl, gen = S.gen || 0, fn = SL.labelFn || (typeof labelPatch === 'function' ? labelPatch : null), out = { kind: 'labels', meshes: [], src: new Set(), bytes: 0 };
    if (fn) for (const rig of vm.list) {
      const p = rig.part, d = p.def, E = d.shull && d.shull.ends;
      if (!rig.ship || !E) continue;
      const tailed = rig.meshes.some((m) => m.userData.runs && m.userData.runs.own && m.userData.runs.tail && m.userData.runs.tail[1] > 0);
      if (!tailed) continue;
      const c = vm.ctxOf(p) || {}, S2 = skinFor(shipSkin(p.skin, d), d), style = { stealth: !!c.stealth, skin: p.skin || d.look || null, S: S2 };
      for (const where of ['fore', 'aft']) {
        if (E[where] !== 'closed') continue;
        const text = where === 'fore' ? (c.no != null ? String(c.no) : '') : c.name || '';
        if (!text) continue;
        const key = d.type + '|' + where + '|' + text + '|' + (style.skin || '') + '|' + (style.stealth ? 1 : 0);
        let it = SL.lru.get(key);
        if (!it) {
          let g = fn(d, where, text, style);
          if (isSteps(g)) g = yield* g;
          // (a geometry (shipVC), or pieces [geo, kind, ...]: on a camouflage skin the region's paint shipCamo, its glyphs
          // shipVC; kept per kind, each drawn with the hull part's own material of that kind)
          const list = Array.isArray(g) ? g.filter((pc) => pc && pc[0] && pc[0].isBufferGeometry).map((pc) => ({ geo: pc[0], kind: SHIP_KINDS.has(pc[1]) ? pc[1] : 'shipVC' })) : g && g.isBufferGeometry ? [{ geo: g, kind: 'shipVC' }] : [];
          const by = new Map();
          for (const e of list) { let L = by.get(e.kind); if (!L) by.set(e.kind, (L = [])); L.push(e.geo); }
          const geos = [];
          let stroke = Array.isArray(g) && g.stroke > 0 ? g.stroke : 0;
          for (const [kind, L] of by) {
            for (const g2 of L) if (g2.userData.stroke > stroke) stroke = g2.userData.stroke;
            const geo = L.length > 1 ? merge(L) : L[0];
            if (!geo.index) { const n = geo.attributes.position.count, I = new (n > 65535 ? Uint32Array : Uint16Array)(n); for (let i = 0; i < n; i++) I[i] = i; geo.setIndex(new THREE.BufferAttribute(I, 1)); }
            if (!geo.attributes.normal) geo.computeVertexNormals();
            geos.push({ geo, kind });
          }
          if (!geos.length) continue;
          it = { geos, stroke, n: 0 };
          SL.lru.set(key, it);
          slLruTrim();
        } else { SL.lru.delete(key); SL.lru.set(key, it); }
        if (gen !== (S.gen || 0) || S.vm.disposed) { slLabelsFree(out); return; }
        const K = S.mats || (S.mats = new Map()), Ms = partMats(p), stroke = it.stroke > 0 ? it.stroke : where === 'fore' ? 0.3 : 0.15;
        for (const { geo, kind } of it.geos) {
          const mk = 'label|' + p.id + '|' + kind; // (the part's own material of its kind: a camouflage shifted by its place, as its hull's)
          let m = K.get(mk);
          if (!m) { m = makeMat(kind, d, p.flip, p.skin, p); m.userData.layer = true; if (m.isMeshStandardMaterial) m.envMap = api.envMap; K.set(mk, m); if (S.wreck) slChar(m, true); }
          for (let mi = 0; mi < Ms.length; mi++) {
            const mesh = new THREE.Mesh(geo, m);
            mesh.matrixAutoUpdate = false; mesh.matrix.copy(Ms[mi]); mesh.castShadow = false; mesh.receiveShadow = true; mesh.raycast = noop; mesh.visible = false;
            mesh.userData.layer = 'label';
            out.meshes.push({ mesh, part: p, where, mi, stroke, lru: key, on: false });
          }
        }
      }
      yield;
    }
    S.pend.push(out);
  }
  function slLruTrim() {
    for (const [k, it] of SL.lru) { if (SL.lru.size <= 16) break; if (it.n > 0) continue; for (const e of it.geos) e.geo.dispose(); SL.lru.delete(k); }
  }
  function slLabelsFree(L) {
    if (!L) return;
    for (const it of L.meshes) { if (it.mesh.parent) { const e = SL.lru.get(it.lru); if (e) e.n = Math.max(0, e.n - 1); } it.mesh.removeFromParent(); }
    L.meshes.length = 0;
    slLruTrim();
  }
  // the far mesh: every part's stand-in, one shipVC mesh; a job (first in the queue) like every layer, so nothing is merged
  // at her first sight (a stub shows nothing for the frame or two it takes)
  function* slFarJob(vm) {
    const S = vm.sl, gen = S.gen || 0, parts = vm.sparts, pieces = [];
    let n = 0;
    for (const p of parts) {
      if (!p.def || p.def.inner) continue;
      if (++n % 8 === 0 || slDue()) { S.what = 'far parts'; yield; }
      const g = slFarOf(p, p.def.ship && ctxUse(p.def) ? vm.ctxOf(p) : undefined);
      if (!g) continue;
      for (const M of partMats(p)) pieces.push({ g, M, take: [[[0, g.index.count]]], part: p });
    }
    S.what = 'far merge';
    const r = yield* slMerge(pieces, 1, { color: true });
    if (gen !== (S.gen || 0) || S.vm.disposed) { r.geo.dispose(); return; } // (a part lost meanwhile: built again)
    const m = makeMat('shipVC', SL_DEF, false, null, null);
    m.userData.layer = true; m.envMap = api.envMap;
    const mesh = slMesh(r.geo, m, 'far');
    S.pend.unshift({ kind: 'far', meshes: [{ mesh, parts: r.parts, own: true }], src: new Set(), bytes: r.bytes, mat: m }); // (shown before any other layer of hers)
  }
  // a far-only stub's job: the models a step a part, then her rigs (hidden) a few a step; ready when all are there
  function* slStubJob(vm) {
    for (const p of vm.sparts) {
      const d = p.def;
      if (d.inner) continue;
      const ctx = d.ship && ctxUse(d) ? vm.ctxOf(p) : undefined;
      if (modelCached(d, !!p.flip, p.skin, ctx)) continue;
      vm.sl.what = 'model ' + d.type;
      if (d.ship) yield* modelSteps(d, p.skin, ctx); else model(d, !!p.flip, p.skin);
      vm.sl.what = 'model ' + d.type;
      yield;
    }
    for (const p of vm.sparts) { // (a rig a step: a part's materials may paint its textures)
      if (vm.items.has(p) || !vm.sparts.includes(p)) continue; // (one lost meanwhile: none)
      const rig = vm.add(p);
      rig.root.visible = false;
      vm.sl.what = 'rig ' + p.def.type;
      yield;
    }
    vm.pylons(vm.sparts);
    vm.farOnly = false; // (her next sync draws her rigs and starts her layers)
    vm.sl.dirty = true;
  }

  // ---- a frame: her tier, the jobs she wants, a layer revealed, what each mesh draws
  function slSync(vm, v, o) {
    const S = vm.sl;
    if (o.k != null && Number.isFinite(o.k)) {
      const T = o.quality === 'low' ? TIERS.low : TIERS.high, t = slTierOf(S.tier, o.k, o.kd, T);
      S.k = o.k; S.kd = o.kd; S.cam = o.cam || null; S.high = T === TIERS.high; S.pxk = o.pxk || 0;
      if (t !== S.tier) { S.tier = t; S.dirty = true; }
    }
    if (vm.sparts !== S.pArr) { // (her parts changed: one lost with no rig yet, while a far-only stub, collapsed here; a rig's goes by prune)
      const now = new Set(vm.sparts);
      if (S.pSet) for (const p of S.pSet) if (!now.has(p) && !vm.items.has(p)) slLose(vm, p);
      S.pSet = now; S.pArr = vm.sparts;
    }
    const w = !!v.wreck;
    if (w !== S.wreck) { S.wreck = w; if (S.mats) for (const m of S.mats.values()) slChar(m, w); if (S.far) slChar(S.far.mat, w); }
    if (S.env !== api.envMap) { S.env = api.envMap; for (const m of S.mats ? S.mats.values() : []) m.envMap = S.env; if (S.far) S.far.mat.envMap = S.env; } // (the sky's light, as every rig's)
    if (!S.far && !S.jobs.far && !S.pend.some((L) => L.kind === 'far') && vm.sparts) slQueue(vm, 'far', slFarJob(vm));
    if (vm.farOnly) { slReveal(vm); if (S.far) for (const it of S.far.meshes) it.mesh.visible = true; return; }
    if (S.broken) return;
    // the jobs her tier wants
    const t = S.tier, now = performance.now();
    if (t >= 2) { if (S.lowSince == null) S.lowSince = now; } else S.lowSince = null;
    const freeNear = t >= 2 && S.lowSince != null && now - S.lowSince >= SL.freeS * 1000;
    if (!vm.baked) {
      const has = (k) => { for (let i = S.pend.length - 1; i >= 0; i--) if (S.pend[i].kind === k) return S.pend[i]; return S[k]; }; // (the newest: built and waiting, or shown)
      const B = has('body'), F = has('fine'), wantNear = t <= 1 || (!!B && B.near && !freeNear);
      if (t <= 2 && !S.jobs.body && (!B || B.near !== wantNear || B.dressV !== S.dressV)) slQueue(vm, 'body', slBodyJob(vm, wantNear));
      if (t <= 2 && !S.jobs.caps && !has('caps')) slQueue(vm, 'caps', slCapsJob(vm));
      if (t <= 1 && !S.dress) { S.dress = 1; slQueue(vm, 'dress', (function* () { yield* vm.dressSteps(vm.sparts); S.dress = 2; S.dressV++; S.dirty = true; })()); }
      if (t <= 1 && !S.jobs.labels && !has('labels')) slQueue(vm, 'labels', slLabelJob(vm));
      if (t <= 1 && S.dress === 2 && !S.jobs.wet) { const W = has('wet'); if (!W || W.dressV !== S.dressV) slQueue(vm, 'wet', slWetJob(vm)); } // (once her dressing has landed: built once)
      if (t === 0 && S.high && !S.jobs.fine && (!F || F.dressV !== S.dressV)) slQueue(vm, 'fine', slFineJob(vm));
      if (freeNear) { // (30 s at T2 or lower: the labels and fine chunks let go, the body built again without its near runs)
        if (S.labels) { slLabelsFree(S.labels); S.labels = null; S.dirty = true; }
        if (S.fine) { slLayerFree(S.fine); S.fine = null; S.fineOf = null; S.dirty = true; }
      }
    }
    slReveal(vm);
  }
  // a built layer revealed (one a frame across every ship: its first draw uploads it)
  function slReveal(vm) {
    const S = vm.sl;
    if (!S.pend.length || SL.reveal !== 0) return;
    const L = S.pend.shift();
    SL.reveal++; SL.stats.reveals++;
    const old = S[L.kind];
    if (L.kind === 'labels') slLabelsFree(old); else slLayerFree(old);
    for (const it of L.meshes) { vm.group.add(it.mesh); if (L.kind === 'labels') { const e = SL.lru.get(it.lru); if (e) e.n++; } } // (a job's meshes join her group only now: a job dropped half way leaves nothing behind)
    S[L.kind] = L;
    if (L.kind === 'fine') S.fineOf = null;
    if (L.kind === 'far') { slChar(L.mat, S.wreck); L.mat.envMap = S.env !== undefined ? S.env : api.envMap; if (S.tinted != null) { S.tinted = undefined; } }
    S.dirty = true;
  }
  // what every mesh of hers draws this frame
  // [rest] parts hidden for now (VesselMesh.sync's o.hide: a carrier's Arresting Wires while render3d draws them pulled
  // out): their triangles in every layer made degenerate as a lost part's are (slCollapse), but kept (it.hid: the
  // index's own values) and put back once the part is no longer hidden; a layer built afresh meanwhile is hidden in its
  // turn. Nothing hidden: nothing looked at, every picture as it was
  function slHide(vm) {
    const S = vm.sl, H = vm.hid;
    let n = 0;
    for (const k of ['body', 'glass', 'fine', 'wet']) {
      const L = S[k];
      if (L) for (const it of L.meshes) {
        const I = it.mesh.geometry.index;
        if (!I || !it.parts) continue;
        if (it.hid) for (const [part, keep] of [...it.hid]) {
          if (H && H.has(part)) continue;
          it.hid.delete(part);
          const rs = it.parts.get(part);
          if (!rs) continue; // (lost meanwhile: collapsed for good)
          let j = 0;
          for (const [s, c] of rs) { I.array.set(keep.subarray(j, j + c), s); j += c; I.addUpdateRange(s, c); }
          I.needsUpdate = true;
        }
        if (H) for (const part of H) {
          if (it.hid && it.hid.has(part)) continue;
          const rs = it.parts.get(part);
          if (!rs) continue;
          const keep = new I.array.constructor(rs.reduce((a, r) => a + r[1], 0));
          let j = 0;
          for (const [s, c] of rs) { keep.set(I.array.subarray(s, s + c), j); j += c; for (let q = s; q < s + c; q += 3) { const v0 = I.array[q]; I.array[q + 1] = v0; I.array[q + 2] = v0; } I.addUpdateRange(s, c); }
          I.needsUpdate = true;
          (it.hid || (it.hid = new Map())).set(part, keep);
        }
        if (it.hid) n += it.hid.size;
      }
    }
    S.hidN = n;
  }
  function slApply(vm, v) {
    const S = vm.sl, t = S.tier, on = SL.on && !S.broken, farOn = t === 3 && !!S.far;
    // the label patches: on by their stroke, only where the near loft draws
    const showTail = new Set();
    if (S.labels) for (const it of S.labels.meshes) {
      const want = !S.broken && t <= 1 && (it.on ? S.kd * it.stroke >= 0.85 : S.kd * it.stroke >= 1); // [WP16b] (whatever SL.on is: her rigs alone leave their tails out for them, as her layers do)
      if (want !== it.on) { it.on = want; S.dirty = true; }
      it.mesh.visible = it.on;
      if (it.on) showTail.add(it.part);
    }
    // the fine chunks by their own nearest distance
    if (S.fine && S.cam) for (const it of S.fine.meshes) {
      const B = it.box, c = S.cam, dx = Math.max(B.min.x - c.x, 0, c.x - B.max.x), dy = Math.max(B.min.y - c.y, 0, c.y - B.max.y), dz = Math.max(B.min.z - c.z, 0, c.z - B.max.z);
      const kd = S.pxk / Math.max(1, Math.hypot(dx, dy, dz)), want = t === 0 && S.high && (it.on ? kd >= 17 : kd >= 20); // (merged or not: her rigs' fine runs follow their chunk too)
      if (want !== it.on) { it.on = want; S.dirty = true; }
    }
    // the lids, as far as each launcher's missiles go
    if (S.caps) for (const it of S.caps.meshes) {
      if (it.gone) continue;
      const c = t <= 2 ? slCapsDraw(it.mesh, t) : 0;
      it.mesh.visible = on && c > 0;
    }
    if (SL.tint || S.tinted != null) slTint(vm, SL.tint ? t : -1);
    if (vm.hid || S.hidN) slHide(vm); // [rest] (a carrier's wires drawn pulled out by render3d: their own triangles out of her layers meanwhile)
    const sig = t + '|' + on + '|' + [...showTail].map((p) => p.id).join(',') + '|' + (S.fine ? S.fine.meshes.map((it) => +it.on).join('') : '') + '|' + (vm.baked ? 1 : 0) + (vm.hid && vm.hid.size ? '|h' + [...vm.hid].map((p) => p.id).join(',') : '');
    if (!S.dirty && sig === S.sig) return;
    S.dirty = false; S.sig = sig;
    for (const it of S.far ? S.far.meshes : []) it.mesh.visible = farOn;
    if (vm.baked) vm.baked.visible = !farOn;
    // the layers' ranges
    const want = TIER_WANT[t];
    for (const L of [S.body, S.glass]) if (L) for (const it of L.meshes) {
      const U = it.mesh.userData, R = U.slRuns;
      let s, e;
      if (!on || farOn || t === 3) { it.mesh.visible = false; continue; }
      if (t === 2) { s = R.midOnly[0]; e = R.mid[0] + R.mid[1]; }
      else {
        s = R.mid[0]; e = L.near ? R.end : R.mid[0] + R.mid[1];
        if (L.near && L.kind === 'body') for (const T2 of it.tails) if (showTail.has(T2.part)) e = Math.min(e, T2.at[0]); // (the earliest tail whose patch shows: the tails after it go too, their patches on with it)
      }
      U.range = [s, Math.max(0, e - s)];
      it.mesh.visible = U.range[1] > 0;
      it.mesh.castShadow = t <= 2 && U.shRange[1] > 0; // (glass too, while it has a mid run: as its rigs did; b, c and d's glass is near)
    }
    if (S.wet) for (const it of S.wet.meshes) { // (drawn whole at T1 and T0, as her parts under water are)
      const U = it.mesh.userData, show = on && !farOn && t <= 1;
      U.range = show ? (t === 0 ? U.slRuns.t0 : U.slRuns.t1) : [0, 0];
      it.mesh.visible = show && U.range[1] > 0;
      it.mesh.castShadow = show && U.shRange[1] > 0;
    }
    if (S.fine) for (const it of S.fine.meshes) it.mesh.visible = on && it.on;
    let fineOf = null; // (a source mesh -> its fine chunks: its fine runs drawn by its rig while any is on, a mesh can't draw part of a run)
    if (S.fine && !(fineOf = S.fineOf)) { fineOf = S.fineOf = new Map(); for (const it of S.fine.meshes) for (const m of it.srcs) { let L = fineOf.get(m); if (!L) fineOf.set(m, (L = [])); L.push(it); } }
    // every rig: what its tier wants less what a layer holds (hidden: merged); tier-hidden roots at T3 and under water at T2
    const cover = new Map(), under = slUnder(vm);
    if (S.wet && S.wet.under !== under) { // (her parts under water worked out again, a part lost: the wet layer kept while every part in it is still under water)
      let keep = true;
      for (const it of S.wet.meshes) for (const p of it.parts.keys()) if (!under.has(p)) keep = false;
      if (keep) S.wet.under = under; else { slLayerFree(S.wet); S.wet = null; }
    }
    if (on) for (const L of [S.body, S.glass, S.caps, S.fine, S.wet]) if (L) for (const m of L.src) { let c = cover.get(m); if (!c) cover.set(m, (c = new Set())); for (const k of L.cls) c.add(k); }
    const thr = t <= 1 ? 1 : 2, wantM = TIER_WANT[Math.min(t, 2)]; // (at T3 a rig keeps its T2 state, hidden by its root: the bake walks it so)
    for (const rig of vm.list) {
      const ship = !!rig.ship, hideRoot = farOn || (t === 2 && ship && under.has(rig.part));
      rig.root.visible = !hideRoot && !(vm.hid && vm.hid.has(rig.part)); // ([rest] a part render3d draws in its place for now)
      rig.root.userData.tierHidden = hideRoot;
      if (rig.dress) { rig.dress.visible = !hideRoot; rig.dress.userData.tierHidden = hideRoot; }
      if (rig.twin) rig.twin.visible = !hideRoot;
      let all = true;
      for (const L2 of [rig.meshes, rig.dressMeshes]) if (L2) for (const mesh of L2) {
        const U = mesh.userData, R = U.runs, c = cover.get(mesh);
        if (!ship) { if (!mesh.isMesh) continue; all = false; continue; } // (an old part aboard: as it draws today)
        let d = wantM;
        if (c) d = wantM.filter((k) => !c.has(k));
        if (showTail.has(rig.part)) d = d.filter((k) => k !== 'tail');
        if (fineOf && t === 0) { const ch = fineOf.get(mesh); if (ch && !ch.some((it) => it.on)) d = d.filter((k) => k !== 'fine'); } // (T0 a chunk at a time)
        const merged = !!c && d.length < wantM.length;
        U.merged = merged;
        if (R && R.own) {
          const has = (k) => d.includes(k), cls = ['midOnly', 'mid', 'near', 'fine'].filter((k) => has(k) || (k === 'near' && has('tail')));
          while (cls.length > 1 && cls[cls.length - 1] !== 'near' && !(R[cls[cls.length - 1]][1] > 0)) cls.pop(); // [WP16b] (an empty class last left out: a span to an empty fine run took in the tail before it, under its patch)
          let rg = [0, 0];
          if (cls.length) { rg = runSpan(R, cls[0], cls[cls.length - 1], cls[cls.length - 1] === 'near' && !has('tail')); if (cls[0] === 'near' && !has('near') && has('tail')) rg = [R.tail[0], R.tail[1]]; }
          U.range = rg;
          mesh.visible = rg[1] > 0;
        } else mesh.visible = d.includes('mid') || d.includes('midOnly');
        if (mesh.visible) all = false;
        // shadows: a static source as fade's rule has it while the body doesn't hold its mid; a launcher's lid never (its
        // layer never does); a moving one by its size, never under water
        const kind = U.dress ? 'static' : slKindOf(vm, rig, mesh);
        let cast = kind !== 'cap' && !rig.small && shipCasts(mesh) && mesh.visible && !(c && c.has('mid'));
        if (kind === 'moving' && cast) { const g = mesh.geometry; if (!g.boundingSphere) g.computeBoundingSphere(); cast = g.boundingSphere.radius >= thr && !under.has(rig.part); }
        mesh.castShadow = cast;
      }
      rig.slAll = ship && all && on;
    }
  }
  // (pictures) every material of hers glowing in her tier's colour (T0 red, T1 green, T2 blue, T3 yellow), or back (-1)
  const SL_TINT = [[1, 0, 0], [0, 1, 0], [0, 0.4, 1], [1, 0.9, 0]];
  function slTint(vm, t) {
    const S = vm.sl;
    if (S.tinted === t || (t < 0 && S.tinted == null)) return;
    S.tinted = t < 0 ? null : t;
    const ms = [...(S.mats ? S.mats.values() : []), ...(S.far ? [S.far.mat] : [])];
    for (const r of vm.list) ms.push(...r.matList);
    for (const m of ms) if (m.isMeshStandardMaterial) { if (t < 0) { m.emissive.setRGB(0, 0, 0); m.emissiveIntensity = 1; } else { m.emissive.setRGB(...SL_TINT[t]); m.emissiveIntensity = 0.6; } }
  }
  // what a rig's mesh is to the layer: 'static' (under no moving node, its part on no turret ring: slEntries'), 'cap' (a
  // launcher's lid) or 'moving'; worked out once a rig
  function slKindOf(vm, rig, mesh) {
    if (!rig.slK) {
      const K = (rig.slK = new Map()), ring = !!(vm.tgOf && vm.tgOf.get(rig.part.id)), { mv, caps } = slRoles(rig);
      const walk = (o, st) => { const s2 = st === 'moving' || (o !== rig.root && mv.has(o)) ? 'moving' : caps.has(o) ? 'cap' : st; if (o.isMesh) K.set(o, s2); for (const ch of o.children) walk(ch, s2); };
      walk(rig.root, ring ? 'moving' : 'static');
    }
    return rig.slK.get(mesh) || 'moving';
  }
  // her parts under water (their box's top below her hulls' design waterline): hidden below T1. Never on a hydrofoil (one
  // with a foil of kind 'foil' aboard): foilborne her ride control lifts her keel clear, and her struts, foils and rudders stand
  // out of the water her design waterline puts them under
  function slUnder(vm) {
    const S = vm.sl;
    if (S.under && S.underN === vm.list.length) return S.under;
    const out = new Set();
    let wl = Infinity;
    for (const r of vm.list) { const d = r.part.def; if (d.shull && !((r.part.rot || 0) & 3)) wl = Math.min(wl, r.part.y + d.shull.wl); if (d.foil && d.foil.kind === 'foil') { wl = -Infinity; break; } }
    if (Number.isFinite(wl)) for (const r of vm.list) if (r.ship && !r.part.def.shull && partRect(r.part).t < wl - 0.05) out.add(r.part);
    S.under = out; S.underN = vm.list.length;
    return out;
  }
  // a part lost: its triangles in a layer made degenerate (each a single corner), the index updated in place
  function slCollapse(L, part) {
    if (!L) return;
    if (L.kind === 'labels') { for (const it of L.meshes) if (it.part === part) { it.mesh.removeFromParent(); const e = SL.lru.get(it.lru); if (e) e.n = Math.max(0, e.n - 1); it.gone = true; } L.meshes = L.meshes.filter((it) => !it.gone); return; }
    for (const it of L.meshes) {
      if (L.kind === 'caps') { // (a launcher lost: none of its lids drawn again (its index is rewritten from the merged order, never collapsed); the mesh gone with the last)
        const ls = it.mesh.userData.ls, x = ls && ls.find((y) => y.part === part);
        if (x) { x.gone = true; it.mesh.userData.st = -1; if (ls.every((y) => y.gone)) { it.mesh.visible = false; it.gone = true; } }
        continue;
      }
      const rs = it.parts && it.parts.get(part);
      if (!rs) continue;
      const I = it.mesh.geometry.index, A = I.array;
      for (const [s, c] of rs) { for (let j = s; j < s + c; j += 3) { const v = A[j]; A[j + 1] = v; A[j + 2] = v; } I.addUpdateRange(s, c); }
      I.needsUpdate = true;
      it.parts.delete(part);
      it.lost = (it.lost || 0) + rs.reduce((a, r) => a + r[1], 0);
    }
  }
  // a part lost (its rig's, or one a far-only stub had no rig for yet): its triangles collapsed in every layer; a job
  // building meanwhile is started again (the stub's goes on), and so is the dressing's when it hasn't landed: its hooks
  // walked the parts as they were, and one may hold the lost part's rig between its steps
  function slLose(vm, part) {
    const S = vm.sl;
    S.gen = (S.gen || 0) + 1;
    for (const k of Object.keys(S.jobs)) { const J = S.jobs[k]; if (J && k !== 'stub') { J.done = true; const i = SL.q.indexOf(J); if (i >= 0) SL.q.splice(i, 1); S.jobs[k] = null; } }
    if (S.dress === 1) S.dress = 0; // (dressed again from her parts as they are now, at her next sync at T1 or nearer: dressSteps drops what it had hung)
    S.pend.length = 0;
    for (const k of ['far', 'body', 'glass', 'caps', 'fine', 'wet', 'labels']) slCollapse(S[k], part);
    S.under = null; S.dirty = true;
  }
  // Before a bake (her rigs folded into one mesh and freed: no layer is built from them again): whether her layers already
  // draw, at every tier, every class her static pieces have; when they don't (her body built at T2 without its near runs,
  // her fine chunks not built, a source drawn in part beside a layer), her static meshes are baked whole as her rigs would
  // be (marked tierHidden, so bakeList walks them) and her body, glass, fine chunks and labels let go after it: a wreck
  // looks the same whatever her tier was when she was baked. Her lids (redrawn from their own classes) and far mesh stay;
  // every job but the far mesh's dropped either way (one landing now would be drawn over the bake). Returns whole.
  function slBakePrep(vm) {
    const S = vm.sl;
    // (her wet layer let go first: her parts under water are baked from their rigs, as ever, and the bake draws them at every tier)
    if (S.wet) { slLayerFree(S.wet); S.wet = null; S.dirty = true; slApply(vm); }
    let whole = !SL.on || S.broken;
    if (!whole) {
      const E = slEntries(vm);
      let near = false, fine = false;
      for (const e of E) { if (e.kind === 'cap' || e.kind === 'wet') continue; const R = slRuns(e); if (R.near[1] > 0 || R.tail[1] > 0) near = true; if (R.fine[1] > 0) fine = true; }
      // [WP16b] (a layer she lacks, as for a ship sunk at range without the camera ever within T0 (her fine chunks, now that
      // her hulls' rails are fine pieces) or T1 (her body's near runs): built here at once and installed as slReveal installs
      // it, so her layers are always kept and a wreck draws the same whatever her tier was; they were let go and her rigs
      // baked whole)
      const build = (kinds, job) => {
        for (const k of kinds) { const J = S.jobs[k]; if (J) { J.done = true; const i = SL.q.indexOf(J); if (i >= 0) SL.q.splice(i, 1); S.jobs[k] = null; } }
        S.pend = S.pend.filter((L) => !kinds.includes(L.kind));
        drain(job);
        for (const L of S.pend) if (kinds.includes(L.kind)) { slLayerFree(S[L.kind]); for (const it of L.meshes) vm.group.add(it.mesh); S[L.kind] = L; if (L.kind === 'fine') S.fineOf = null; }
        S.pend = S.pend.filter((L) => !kinds.includes(L.kind));
        S.dirty = true;
      };
      let built = false;
      if (!S.body || (near && !S.body.near)) { build(['body', 'glass'], slBodyJob(vm, true)); built = true; }
      if (fine && !(S.fine && S.fine.dressV === S.dressV)) { build(['fine'], slFineJob(vm)); built = true; }
      if (built) slApply(vm); // (her rigs' merged meshes hidden for the layers now there, as a frame would)
      whole = (near && !(S.body && S.body.near)) || (fine && !(S.fine && S.fine.dressV === S.dressV));
      if (!whole) for (const rig of vm.list) for (const L of [rig.meshes, rig.dressMeshes]) if (L) for (const m of L) if (m.userData.merged && m.visible) whole = true;
    }
    if (whole) {
      const caps = S.caps ? S.caps.src : null;
      for (const rig of vm.list) if (rig.ship) for (const L of [rig.meshes, rig.dressMeshes]) if (L) for (const m of L) if (!(caps && caps.has(m))) m.userData.tierHidden = true;
    }
    S.gen = (S.gen || 0) + 1;
    for (const k of Object.keys(S.jobs)) { const J = S.jobs[k]; if (J && k !== 'far') { J.done = true; const i = SL.q.indexOf(J); if (i >= 0) SL.q.splice(i, 1); S.jobs[k] = null; } }
    S.pend = S.pend.filter((L) => L.kind === 'far');
    return whole;
  }
  function slBakeDone(vm, whole) {
    const S = vm.sl;
    if (whole) { for (const k of ['body', 'glass', 'fine']) { slLayerFree(S[k]); S[k] = null; } slLabelsFree(S.labels); S.labels = null; S.fineOf = null; }
    S.dirty = true;
    slApply(vm);
  }
  function slFree(vm) {
    const S = vm.sl;
    if (!S) return;
    slDrop(vm);
    for (const k of ['far', 'body', 'glass', 'caps', 'fine', 'wet']) { slLayerFree(S[k]); S[k] = null; }
    slLabelsFree(S.labels); S.labels = null;
    for (const L of S.pend) if (L.kind === 'labels') slLabelsFree(L); else slLayerFree(L);
    S.pend.length = 0;
    if (S.mats) for (const m of S.mats.values()) m.dispose();
    S.mats = null; S.ents = null;
    S.dress = 0; S.dirty = true;
  }
  // what she costs (Render3D.info().ships): her tier, her draws and shadow draws, triangles and bytes of what is drawn
  function slInfo(vm) {
    const S = vm.sl;
    if (!S) return null;
    let draws = 0, shadow = 0, tris = 0, bytes = 0;
    const seen = (o) => { for (let q = o; q && q !== vm.group; q = q.parent) if (!q.visible) return false; return vm.group.visible; };
    vm.group.traverse((o) => {
      if (!o.isMesh || !seen(o)) return;
      const g = o.geometry, U = o.userData, n = g.index ? g.index.count : g.attributes.position.count;
      let c = n;
      if (U.range && (U.runs ? U.runs.own : U.slRuns)) c = U.range[1];
      else if (Number.isFinite(g.drawRange.count)) c = Math.min(n, g.drawRange.count);
      if (!(c > 0)) return;
      draws++; tris += c / 3;
      if (o.castShadow) shadow++;
    });
    const built = {};
    for (const k of ['far', 'body', 'glass', 'caps', 'fine', 'wet', 'labels']) if (S[k]) { built[k] = S[k].meshes.length; bytes += S[k].bytes || 0; }
    if (S.body) built.near = !!S.body.near;
    built.dress = S.dress;
    return { tier: 'T' + S.tier, k: +S.k.toFixed(2), kd: +S.kd.toFixed(2), draws, shadow, tris: Math.round(tris), layers: built, bytes, farOnly: !!vm.farOnly, jobs: Object.keys(S.jobs).filter((k) => S.jobs[k]).length, pend: S.pend.length, merged: SL.on };
  }
  // picking on a ship layer's vessel: a mesh merged into a layer, or hidden for its tier, still counts as shown
  function shownPick(o) {
    for (; o; o = o.parent) if (!o.visible && !o.userData.merged && !o.userData.tierHidden) return false;
    return true;
  }

  class VesselMesh {
    constructor(parts, opts) {
      need(); ensureShared();
      this.builder = !!(opts && opts.builder);
      this.radial = !!(opts && opts.radial);
      this.group = new THREE.Group();
      this.items = new Map();
      this.list = [];
      this.pickables = [];
      this.exhaust = [];
      this.lit = []; // (the flames drawn this frame: flameOrder)
      this.pool = [];
      this.stamp = 0;
      this.env = api.envMap;
      // [WP16a] a ship's: opts.ship (WP16a's ship layer, in flight), her design's name and her number's salt (shipCtx)
      this.ship = !!(opts && opts.ship);
      this.sname = (opts && opts.name) || null;
      this.salt = (opts && opts.salt) || 0;
      this.sparts = parts;
      this.shipN = 0;
      for (const p of parts) if (p.def && p.def.ship) this.shipN++;
      if (this.shipN) shipCtxKeep(parts, this.salt, this.sname, this.builder);
      // [WP16a a2] a kind-ship vessel in flight: her ship layer (its region); a ship whose models aren't all built yet is a
      // far-only stub while they build as a job (nothing built at first sight); her dressing a job at her first T1
      this.sl = this.ship && !this.builder && this.shipN ? slNew(this) : null;
      if (this.sl && !slCached(this, parts)) { this.farOnly = true; slQueue(this, 'stub', slStubJob(this)); return; }
      for (const p of parts) this.add(p);
      this.pylons(parts);
      if (!this.sl) this.dress(parts); // [WP16a]
      if (this.builder && this.ship) this.hangarLabels(); // [WP16a a2] (the hangar: her number and name, when WP16b's patches are in)
    }
    // [WP16a a2] the hangar's label patches (her number on a closed bow, her name on a closed stern: WP16b's labelPatch),
    // built at once; hangarLabelSync shows them with their hull parts (each sync)
    hangarLabels() {
      if (this.hl) slLabelsFree(this.hl);
      this.hl = null;
      if (!(SL.labelFn || typeof labelPatch === 'function')) { this.hangarLabelSync(); return; }
      const S = (this.sl0 = this.sl0 || { vm: this, jobs: {}, pend: [], gen: 0 }), keep = this.sl;
      this.sl = S;
      try { drain(slLabelJob(this)); } finally { this.sl = keep; }
      const L = S.pend.pop();
      if (L) {
        this.hl = L;
        for (const it of L.meshes) { this.group.add(it.mesh); const e = SL.lru.get(it.lru); if (e) e.n++; }
      }
      this.hangarLabelSync();
    }
    // [WP16a a2] the hangar's patches where their hull parts are now (a part moved or turned is a sync, not a rebuild),
    // shown while the part is solid and out of X-ray (see-through or X-ray: the hull's own region drawn instead); a hull
    // part's label tail left out exactly while its patch shows ([mid | near | fine] else, X-ray's [mid])
    hangarLabelSync() {
      const on = new Set();
      if (this.hl) for (const it of this.hl.meshes) {
        const rig = this.items.get(it.part), show = !!rig && rig.root.visible && !rig.xray && !(rig.opacity < 1);
        it.mesh.visible = show;
        if (!show) continue;
        on.add(it.part);
        const Ms = partMats(it.part);
        it.mesh.matrix.copy(Ms[it.mi] || Ms[0]); it.mesh.matrixWorldNeedsUpdate = true;
      }
      for (const rig of this.list) if (rig.ship) for (const m of rig.meshes) {
        const R = m.userData.runs;
        if (R && R.own && R.tail && R.tail[1] > 0) m.userData.range = rig.xray ? runSpan(R, 'mid', 'mid') : on.has(rig.part) ? runSpan(R, 'mid', 'near', true) : runSpan(R, 'mid', 'fine');
      }
    }
    // [WP16a a2] what her ship layer draws and costs (Render3D.info().ships); null for any other vessel
    shipInfo() { return slInfo(this); }
    // [WP16a a2] the hangar: her design renamed: the label patches again, nothing else
    setName(name) {
      const n = typeof name === 'string' ? name : '';
      if (n === (this.sname || '')) return false;
      this.sname = n;
      if (this.shipN) shipCtxKeep(this.list.map((r) => r.part), this.salt, n, true);
      if (this.builder && this.ship) this.hangarLabels();
      return true;
    }

    // [WP16a] A ship part's model context (parts.js shipCtxKeep and shipCtxOf: her vessel's fields and its own), kept per
    // part object: a vessel made by a split, whose parts are the same objects, builds nothing new and keeps her number; 2D
    // (World's PartPaint.ship) reads the same. The hangar (builder: fresh) works it out afresh on every edit and every layout
    // change. Asked for only by a part whose style has a CTX_USE row (and by the dressing hooks): with none, a ship costs
    // nothing more here than a jet. A part first seen in sync takes the table of the parts it came with.
    ctxOf(p) {
      if (!SHIP_CTX.has(p)) { const ps = this.sparts || []; shipCtxKeep(ps.includes(p) ? ps : [...ps, p], this.salt, this.sname, false); }
      return shipCtxOf(p);
    }
    // [WP16a] The dressing hooks (WP16b's shipDress, WP16c's superDress) whenever the layout changes, as pylons() is: parts
    // added, lost, moved, turned or painted (every rig's old dressing dropped first). In the hangar a move can change a
    // part's context (a wall butted, the boats' deckhouse, the egg): it is worked out afresh there, and a part whose model's
    // key changed is built again. Nothing for a vessel with no ship part. The layout is compared exactly (shipLayout), not
    // by a sum as pylons() does: a mirrored pair spread apart in depth (one +z, the other -z) leaves a sum where it was.
    // a1 runs the hooks to the end here (drain); WP16a's a2 runs dressSteps as a background job in flight instead (§4.3: as
    // a job when she first reaches T1, never at first sight), the hangar keeping this.
    dress(parts) {
      if (!this.shipN || this.baked) return;
      const again = this.dressSnap != null;
      if (!shipLayout(this, 'dressSnap', parts)) return;
      if (this.builder && again && this.reCtx(parts)) { this.pylonSig = null; this.pylons(parts); }
      drain(this.dressSteps(parts));
    }
    // the dressing as steps (see Slicing): every rig's dressing dropped, then shipDress and superDress (either may yield)
    *dressSteps(parts) {
      for (const rig of this.list) dropDress(rig);
      DRESS.calls++;
      const a = shipDress(this, parts);
      if (isSteps(a)) yield* a;
      const b = superDress(this, parts);
      if (isSteps(b)) yield* b;
      if (DRESS.test) { const c = DRESS.test(this, parts); if (isSteps(c)) yield* c; } // (the tests' own hook, after both)
    }
    // (the hangar) contexts afresh; a rig whose model's key moved (only a part whose style has a CTX_USE row can) is built
    // again in its place. True if any was.
    reCtx(parts) {
      shipCtxKeep(parts, this.salt, this.sname, true);
      let n = 0;
      for (const rig of [...this.list]) if (rig.ship && ctxUse(rig.part.def) && ctxPick(rig.part.def, this.ctxOf(rig.part)).key !== rig.ctxKey) { this.reRig(rig); n++; }
      return n > 0;
    }
    reRig(rig) {
      const p = rig.part, i = this.list.indexOf(rig), op = rig.opacity, seen = rig.seen;
      freeRig(rig);
      this.items.delete(p);
      this.list.splice(i, 1);
      const r = this.add(p);
      this.list.splice(this.list.indexOf(r), 1);
      this.list.splice(i, 0, r);
      r.seen = seen;
      if (op !== 1) { r.opacity = op; fade(r); }
      this.pickables = this.list.flatMap((q) => q.meshes);
      return r;
    }

    // (Re)build pylons when the layout changes: parts added, lost, moved (in depth too), attached elsewhere
    // or painted.
    pylons(parts) {
      let sig = parts.length;
      for (const p of parts) {
        sig += p.x * 7.13 + p.y * 3.31 + (p.rot || 0) * 1.7 + (p.flip ? 0.5 : 0) + partZ(p) * 5.17;
        if (p.att != null) sig += 0.29 + (p.att % 9973) * 0.0137;
        if (p.skin) sig += 0.61 + SKIN_IDS.indexOf(p.skin) * 0.037;
      }
      if (sig === this.pylonSig) return;
      this.pylonSig = sig;
      for (const rig of this.list) pylonsFor(rig, parts, this.group);
    }

    // [tank models] A ground part's model context (TankModels.ctxs: the vehicle's look, the part's side, the fittings the
    // other parts' boxes leave out), worked out for all the vessel's parts at once and kept per part object (TM_CTX). The
    // hangar works it out afresh whenever the layout changes (tmLayout), building again any part whose key moved.
    tmCtxOf(p) {
      if (!TM_CTX.has(p)) { const ps = this.sparts || []; for (const [q, c] of TankModels.ctxs(ps.includes(p) ? ps : [...ps, p])) TM_CTX.set(q, c); }
      return TM_CTX.get(p);
    }
    tmLayout(parts) {
      if (!this.tmN || typeof TankModels === 'undefined') return; // (no tank model in this vessel, or no tankmodels.js: nothing to re-key)
      if (!shipLayout(this, 'tmSnap', parts) && this.tmAtt === tmAttSig(parts)) return;
      this.tmAtt = tmAttSig(parts);
      for (const [q, c] of TankModels.ctxs(parts)) TM_CTX.set(q, c);
      for (const rig of [...this.list]) if (rig.tm && TankModels.key(rig.part.def, TM_CTX.get(rig.part)) !== rig.tmKey) this.reRig(rig);
    }
    // [tank models] the vessel's tier for its tank parts, from render3d's px a metre at its nearest point (as a ship's, with
    // hysteresis; TANK_TIERS: a tank is small, so its details go sooner): on a desktop's High, 0 (all of it) within about
    // 12 m (the player's own, from the chase camera), 1 (no bolts, beads or rails) to about 50 m, 2 (plain wheels, no
    // links, hatches or tools) beyond; a gunner's zoom brings them nearer. The hangar draws everything.
    tmTier(o) {
      if (this.builder || !(o.k != null && Number.isFinite(o.k))) return;
      const T = o.quality === 'low' ? TANK_TIERS.low : TANK_TIERS.high, t = Math.min(2, slTierOf(this.tmT == null ? 1 : this.tmT, o.k, o.kd, T));
      if (t === this.tmT) return;
      this.tmT = t;
      for (const rig of this.list) if (rig.tm) tmApply(rig, t);
    }

    add(p) {
      const tk = !!(p.def && p.def.gv && tankOn(p.def)); // [tank models]
      const obj = buildPart(p, this.builder, this.radial, p.def && p.def.ship && ctxUse(p.def) ? this.ctxOf(p) : tk ? this.tmCtxOf(p) : undefined), rig = obj.userData.rig; // ([WP16a] a ship part with its context, when its model keys one; [tank models] a tank part with its)
      if (rig.tm) { rig.tmKey = TankModels.key(p.def, TM_CTX.get(p)); this.tmN = (this.tmN || 0) + 1; if (this.tmT != null) tmApply(rig, this.tmT); }
      if (this.xray) xrayRig(rig, true, null);
      if (this.wreck) char(rig, true);
      if (rig.ship && !this.shipN) this.shipN = 1; // [WP16a] (a ship part come later opens the dressing's gate)
      this.items.set(p, rig);
      this.list.push(rig);
      this.group.add(obj);
      if (rig.twin) this.group.add(rig.twin);
      for (const m of rig.meshes) this.pickables.push(m);
      return rig;
    }

    // Drops parts that are gone (separation, explosions) and disposes their materials.
    prune(stamp) {
      if (this.baked) return; // (baked: no rigs left)
      for (let i = this.list.length - 1; i >= 0; i--) {
        const rig = this.list[i];
        if (rig.seen === stamp) continue;
        if (this.sl) slLose(this, rig.part); // [WP16a a2] (its triangles in her layers collapsed, nothing rebuilt)
        freeRig(rig);
        this.items.delete(rig.part);
        this.list.splice(i, 1);
      }
      this.pickables = this.list.flatMap((r) => r.meshes);
    }

    // (the big update) Whether a bake could go ahead without waiting on the GPU: the pictures of its textured meshes read
    // (bakeAsk starts the reads it still needs; they come in on later frames). render3d asks when a wreck is first drawn
    // and again from 6 s, and bakes once it says yes.
    bakeReady() {
      if (this.baked || this.builder || this.xray || this.farOnly) return false; // ([WP16a a2] a far-only stub: nothing to bake yet)
      bakePoll();
      const list = [];
      for (const rig of this.list) bakeList(rig, list);
      let ok = true;
      for (const it of list) for (const m of [].concat(it.o.material)) {
        if (!bakeStd(m) || !m.map || bakePic(m.map) !== undefined) continue;
        bakeAsk(m.map);
        if (bakePic(m.map) === undefined) ok = false;
      }
      return ok;
    }
    // (the big update) A wreck as one mesh (see bakeGeometry): its rigs merged, then freed. render3d calls it once a
    // wreck has stood for 6 s; never in the hangar or X-ray. False: refused (not a wreck as last synced, or baked).
    bake() {
      if (this.baked || this.builder || this.xray || !this.wreck || this.farOnly) return false;
      const whole = this.sl ? slBakePrep(this) : false; // [WP16a a2] (her layers short of a class a nearer tier wants: her static meshes baked whole)
      const list = [];
      for (const rig of this.list) bakeList(rig, list);
      const { geo, at } = bakeGeometry(list), mesh = new THREE.Mesh(geo, bakeMat());
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData.baked = true;
      this.bakeN = this.list.length;
      for (const rig of this.list) freeRig(rig);
      this.list.length = 0;
      this.items.clear();
      this.pickables.length = 0;
      this.exhaust.length = 0; this.lit.length = 0;
      this.pylonSig = null; // (pylons built afresh if it is ever taken apart again)
      this.dressSnap = null; // [WP16a] (and a ship's dressing)
      this.baked = mesh;
      this.bakeAt = at;
      this.group.add(mesh);
      if (this.sl) slBakeDone(this, whole); // [WP16a a2] (the layers kept, charred, unless baked whole; the baked mesh by her tier)
      return true;
    }
    // Back to rigs (sync builds them again): a baked vessel that is no longer a wreck, or has lost or gained parts
    unbake() {
      const m = this.baked;
      if (!m) return;
      if (this.sl) slFree(this); // [WP16a a2] (her layers built again from the rigs sync builds)
      m.removeFromParent();
      m.geometry.dispose();
      this.baked = null;
      this.bakeAt = null;
    }

    // Where this frame's flames go in the transparent pass, by how much of the craft the clouds let the eye see (vis,
    // render3d flameVis): under hid, before the clouds' puffs and the murk, which cover them as they cover the craft;
    // else after the world's sheets, their light times vis (an additive flame dims as the body behind a thin murk or a
    // cloud's thin edge does). Called after sync, which sets the cones' and the glow's strength afresh each frame; the
    // shock diamonds' (fixed) only when it changes. At vis 1 nothing is touched but the order, and that only on a change
    flameOrder(vis, hid) {
      const o = vis < hid ? PLUME_HID : PLUME_ORDER, k = vis < hid ? 1 : vis;
      for (let i = 0; i < this.lit.length; i++) {
        const P = this.lit[i];
        if (P.ord !== o) { P.ord = o; for (const m of P.objs) m.renderOrder = o; }
        if (k < 1) { P.outer.uK.value *= k; P.core.uK.value *= k; P.glow.material.opacity *= k; }
        if ((P.dk || 1) !== k) { P.dk = k; for (let j = 0; j < P.dia.length; j++) P.dia[j].material.opacity = (0.55 - 0.11 * j) * k; }
      }
    }

    sync(v, o) {
      this.hid = (o && o.hide) || null; // [rest] (parts render3d draws in their place for now: slHide)
      if (this.sl) { this.sparts = v.parts; slSync(this, v, o || {}); if (this.farOnly) return; } // [WP16a a2] (her tier, her layers' jobs; a far-only stub draws nothing else)
      if (this.baked) { // (while baked nothing is drawn afresh: the mesh is the wreck as it stood)
        if (v.wreck && v.parts.length === this.bakeN) { bakeMat(); if (this.sl) slApply(this); return; }
        this.unbake();
      }
      o = o || {};
      const parts = v.parts, dt = o.dt > 0 ? Math.min(o.dt, 0.25) : 0, time = o.time || 0, rho = o.rho > 0 ? o.rho : 0, high = o.quality !== 'low' && o.quality !== false;
      const stamp = ++this.stamp;
      this.sparts = parts; // [WP16a] (a ship part first seen here takes its context from these)
      this.cmd = v.cmd || null; // (the controls, for vectoring nozzles: none in the builder)
      this.gearUp = !!v.gearUp; // ([C5] a tailhook stows with the gear: update)
      gvState(this, v, this.builder ? api.tgOf : null);
      if (this.builder && (this.tmN || parts.some((p) => p.def && p.def.gv))) this.tmLayout(parts); // [tank models] (the hangar: contexts afresh on a change)
      let rotor = 0;
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i], rig = this.items.get(p) || this.add(p);
        rig.seen = stamp;
        if ((p.cut || 0) !== (rig.cut || 0)) cutRig(rig, p.cut); // (half a wing shot off: death.js)
        if (p.def.air && p.def.air.kind === 'rotor' && p.firing > rotor) rotor = p.firing;
      }
      if (this.list.length > parts.length) this.prune(stamp);
      if (this.tmN) this.tmTier(o); // [tank models] (its tier: what its tank parts draw)
      this.pylons(parts);
      if (!this.sl) this.dress(parts); // [WP16a] (a ship's dressing: nothing without a ship part; [WP16a a2] in flight her layer's job)
      if (this.builder) this.setXray(api.xray); // (returns at once when nothing changed; a set's host found once its rig is built)
      if (this.builder && this.ship) this.hangarLabelSync(); // [WP16a a2] (her label patches with their hull parts)
      if (this.xray) for (const r of this.list) if (r.part.def.mods) modsMesh(r, parts);
      if (api.envMap !== this.env) {
        this.env = api.envMap;
        for (const r of this.list) for (const m of r.matList) if (m.isMeshStandardMaterial) m.envMap = this.env;
      }
      this.exhaust.length = 0; this.lit.length = 0;
      const sk = !!this.sl && SL.on; // [WP16a a2] (a rig all merged doesn't move: no update)
      for (let i = 0; i < this.list.length; i++) if (!(sk && this.list[i].slAll)) this.update(this.list[i], dt, time, rho, high, rotor);
      if (this.sl) slApply(this); // [WP16a a2] (what each of her meshes draws at her tier)
    }

    update(rig, dt, time, rho, high, rotor) {
      const p = rig.part, d = p.def, A = rig.anim;
      place(rig);
      if (this.tgOf) { const g = this.tgOf.get(p.id); if (g) turnRig(rig, g); } // (riding on turret rings)
      const hot = p.temp > 900 ? (p.temp - 900) / (d.maxTemp - 900) : 0, fire = rig.nozzle && p.firing > 0 ? Math.min(1, p.firing) : 0;
      if (Math.abs(hot - rig.heat) > 0.003 || (hot > 0) !== (rig.heat > 0) || fire !== rig.fire) { rig.heat = hot; rig.fire = fire; emissive(rig); }
      if (rig.spins.length) {
        let s = p.spin;
        if (typeof s !== 'number' || !isFinite(s)) { // no spin bookkeeping: turn props and rotors with the throttle
          rig.fspin += (A.always && !this.builder ? 1 : A.tail ? rotor : p.firing > 0 ? p.firing : 0) * (A.rate || 0) * dt;
          s = rig.fspin;
        } else if (A.mul) { // (a drone's motor: its prop turns A.mul times as fast as the physics' spin, which wraps at a full turn)
          let k = rig.s0 == null ? 0 : s - rig.s0;
          if (k > Math.PI) k -= TAU; else if (k < -Math.PI) k += TAU;
          rig.s0 = s; rig.fspin = (rig.fspin + k * A.mul) % (TAU * 4096); s = rig.fspin;
        }
        const ds = rig.last == null ? 0 : Math.abs(s - rig.last);
        rig.last = s;
        if (dt > 0) rig.rate += ((ds < 40 ? ds : 0) / dt - rig.rate) * Math.min(1, dt * 5);
        for (let i = 0; i < rig.spins.length; i++) rig.spins[i].rotation[rig.axis] = s;
        if (rig.revs) for (const g of rig.revs) g.rotation[rig.axis] = -s;
        if (rig.disc) { rig.disc.opacity = A.disc ? smoothstep(A.disc[0], A.disc[1], rig.rate) * A.disc[2] : 0; rig.disc.visible = rig.disc.opacity > 0; } // (not drawn while clear)
        if (rig.droops.length) { const k = -lerp(0.06, -0.025, smoothstep(3, 20, rig.rate)); for (const g of rig.droops) g.rotation.z = k; }
      }
      if (rig.pivot) rig.pivot.rotation.z = p.deflect || 0;
      if (rig.ruMove) for (const g of rig.ruMove) { // an all-moving fin turns with its rudder; a vectoring nozzle swings with the stick
        if (g.userData.move === 'rudder') g.quaternion.setFromAxisAngle(g.userData.axis, (p.deflect || 0) * (d.twinMirror && g.userData.side < 0 ? -1 : 1)); // (a mirrored copy turns back the same way)
        else { const c = this.cmd, k = d.gimbal || 0; g.rotation.set(c ? -c.x * k : 0, 0, c ? -(c.z + 0.6 * g.userData.side * c.y) * k : 0); } // (exits swing up for nose up; apart to roll; as far as the engine's gimbal)
      }
      if (rig.swingP) { const k = (p.sweep != null ? p.sweep : d.wing.swing[0]) - d.wing.swing[0]; rig.swingP.rotation.x = k; rig.swingN.rotation.x = -k; }
      if (rig.yaw) { rig.yaw.rotation.x = p.aimYaw || 0; if (rig.pitch) rig.pitch.rotation.z = p.aimEl || 0; }
      if (rig.stores && p.ammo !== rig.shown) { // fired stores leave the pylon: right and left in turn, as combat lets them go
        rig.shown = p.ammo;
        const twin = rig.holders.length, k = rig.stores.length / twin, n = p.ammo == null ? Infinity : p.ammo;
        rig.stores.forEach((g, i) => { g.visible = ((i % k) * twin + Math.floor(i / k)) * (rig.per || 1) < n; });
      }
      if (rig.lid) rig.lid.visible = !(p.deployed > 0 || p.used);
      if (rig.hinges) { const k = clamp(p.deployed || 0, 0, 1); for (const g of rig.hinges) g.rotation[g.userData.hinge[0]] = g.userData.hinge[1] * k; }
      if (rig.docks && p.docked !== rig.shownDk) { rig.shownDk = p.docked; const n = p.docked == null ? Infinity : p.docked; rig.docks.forEach((g, i) => { g.visible = i < n; }); } // (a bay's drones still aboard)
      if (rig.aim) { rig.aim.rotation.y = -(p.aimYaw || 0); if (rig.aimTilt) rig.aimTilt.rotation.z = p.aimEl || 0; } // (a gimbal camera: yaw about +y from +x towards +z, then up)
      if (rig.canopy) {
        const k = p.deployed || 0, c = rig.canopy.g;
        c.visible = k > 0 && !p.used;
        if (c.visible) {
          const big = d.chuteArea > 1 ? 1.5 : 1, cw = (2.5 + 6.5 * k) * big, ch = (3 + 6 * k) * big, br = 1 + 0.015 * Math.sin(time * 2.6 + (p.id || 0));
          c.position.set(0, d.h / 2 + 0.88 * ch, 0);
          c.scale.set((cw / 2) * br, ch, (cw / 2) * br);
        }
      }
      if (d.wheel && d.wheel.retract) rig.root.visible = !p.retracted;
      if (d.hook) rig.root.visible = this.builder || !this.gearUp; // ([C5] a tailhook: down with the gear for her wires, stowed in the fuselage with it up)
      if (rig.gv) gvAnim(this, rig, dt, time);
      for (let n = 0; n < rig.plumes.length; n++) {
        const P = rig.plumes[n], k = p.firing > 0 ? Math.min(1, p.firing) : 0, ab = p.ab || 0;
        P.g.visible = k > 0;
        if (k <= 0) continue;
        this.lit.push(P);
        if (d.vec2d && rig.pivot) { const a = p.deflect || 0, hy = rig.pivot.position.y, L = hy - P.nz.y; P.g.position.set(L * Math.sin(a), hy - L * Math.cos(a), 0); P.g.rotation.z = a; } // (a flat nozzle swivels the flame)
        if (P.vec === undefined) { P.vec = (rig.ruMove || []).find((g) => g.userData.move === 'vec' && g.parent === P.g.parent) || null; if (P.vec) P.rest = P.g.position.clone(); }
        if (P.vec) { const g = P.vec; P.g.position.copy(P.rest).sub(g.position).applyQuaternion(g.quaternion).add(g.position); P.g.quaternion.copy(g.quaternion); } // (a swivelling nozzle takes its flame with it, about its throat)
        // length and spread as in World.drawFlame, with a smooth flicker instead of a random one; an
        // afterburner stretches the flame and lights shock diamonds in it
        const type = P.type, vac = 1 - clamp(rho / 0.4, 0, 1), bw = P.nz.half;
        const lenK = type === 'ion' ? 3.5 : type === 'solid' ? 4.2 : type === 'hydro' ? 3.4 : 3.2;
        const flick = 1 + 0.12 * (0.6 * Math.sin(time * 37.3 + P.seed) + 0.4 * Math.sin(time * 71.9 + P.seed * 2.1));
        const len = Math.max(d.w, 1) * (1.4 + lenK * k) * (1 + (type === 'spike' ? 0 : vac * 0.9)) * (1 + 1.3 * ab) * flick;
        const spread = bw * (type === 'spike' ? 1 : 1 + vac * (type === 'ion' ? 0.4 : 1.8)), tw = time % 600;
        P.outer.uP0.value.set(bw * 0.92, 0); P.outer.uP1.value.set(spread, -len * 0.35); P.outer.uP2.value.set(0, -len);
        P.core.uP0.value.set(bw * 0.55, 0); P.core.uP1.value.set(bw * 0.5, -len * 0.2); P.core.uP2.value.set(0, -len * 0.5);
        P.outer.uK.value = P.core.uK.value = Math.min(1.6, 0.3 + k + 0.6 * ab);
        P.outer.uTime.value = P.core.uTime.value = tw;
        P.glow.material.opacity = 0.55 * k + 0.4 * ab;
        P.glow.scale.setScalar(bw * (4.8 + 3 * ab));
        const shock = (rho > 0.25 || ab > 0.3) && high && (type !== 'jet' || ab > 0.3);
        for (let i = 0; i < P.dia.length; i++) {
          const m = P.dia[i];
          m.visible = shock;
          if (shock) { m.position.y = -len * (0.14 + 0.13 * i); m.scale.setScalar(bw * (0.42 - 0.07 * i)); }
        }
        if (n) continue;
        const e = this.pool[this.exhaust.length] || (this.pool[this.exhaust.length] = { x: 0, y: 0, z: 0, k: 0, color: 0 });
        const np = partPt(p, 0, P.nz.y);
        e.x = np.x; e.y = np.y; e.z = rig.holders.length > 1 ? 0 : partZ(p); e.k = k * rig.plumes.length; e.color = P.hex; e.aft = d.glowAft || 2; e.glow = d.glowK || 1; // (a pair: between the two)
        this.exhaust.push(e);
      }
    }

    // The first part under a ray that isn't in skip (a Set: the parts being moved), with the point hit and
    // the surface's normal there, facing the ray, both in part space (this group's frame), and which of a
    // pair it was (side ±1, else 0). A rocket's radial copies of its legs and fins are only for show, so
    // they don't count unless `radial`.
    pickHit(raycaster, skip, radial) {
      const hits = raycaster.intersectObjects(this.baked ? [this.baked] : this.pickables, false), dir = raycaster.ray.direction;
      for (const h of hits) {
        const o = h.object, B = o === this.baked ? this.bakedRun(h.faceIndex) : null, part = B ? B.part : o.userData.part; // (baked: the part a triangle came from)
        if (!part || (skip && skip.has(part)) || (!radial && (B ? B.radial : o.userData.radial)) || !(this.sl ? shownPick(o) : shown(o))) continue; // ([WP16a a2] a merged or tier-hidden mesh is still there to tap)
        let side = B ? B.side : 0;
        if (!B) for (let a = o; a && a !== this.group; a = a.parent) if (a.userData.side) { side = a.userData.side; break; }
        const inv = new THREE.Matrix4().copy(this.group.matrixWorld).invert();
        const n = h.face ? h.face.normal.clone().applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(o.matrixWorld)) : dir.clone().negate();
        if (n.dot(dir) > 0) n.negate(); // (the inside of an open or two-sided shape)
        return { part, point: h.point.clone().applyMatrix4(inv), normal: n.transformDirection(inv), side, distance: h.distance };
      }
      return null;
    }
    pick(raycaster, skip) {
      if (this.xray && !this.baked) { // (X-ray: a radar set seen through its nose is what a tap there means)
        for (const h of raycaster.intersectObjects(this.pickables, false)) {
          const part = h.object.userData.part;
          if (part && innerRadar(part.def) && !(skip && skip.has(part)) && shown(h.object)) return part;
        }
      }
      const h = this.pickHit(raycaster, skip, true);
      return h ? h.part : null;
    }
    // the baked run a triangle of the baked mesh belongs to ({part, side, radial}), or null
    bakedRun(t) {
      const A = this.bakeAt;
      if (!A || !(t >= 0)) return null;
      let lo = 0, hi = A.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (A[m].end <= t) lo = m + 1; else hi = m; }
      return A[lo] && t >= A[lo].from && t < A[lo].end ? A[lo] : null;
    }

    // Builder: a glow over a part's paint (selection, hover, a spot it can't go), or none (k = 0).
    setTint(part, r, g, b, k) {
      const rig = this.items.get(part);
      if (rig) tint(rig, r, g, b, k);
    }

    // Builder: parts not attached to the control part are drawn see-through.
    setOpacity(part, a) {
      const rig = this.items.get(part);
      if (!rig || rig.opacity === a) return;
      rig.opacity = a;
      fade(rig);
      if (this.hl) this.hangarLabelSync(); // [WP16a a2] (see-through: its hull's own region drawn, not its patch)
    }

    // Builder: X-ray. The ground update's armour goes see-through, what is inside it (inner parts, in their kind's colour;
    // built-in crew, stores, fuel and troops, as balls) shows; other parts are as they were. Builder meshes follow
    // Parts3D.xray by themselves (sync).
    // With radar sets aboard, the bodies holding them (their att) go see-through too: worked out again when they change.
    setXray(on) {
      on = !!on;
      let hosts = null;
      for (const r of this.list) if (innerRadar(r.part.def)) (hosts || (hosts = new Set())).add(r.part.att);
      const sig = hosts ? [...hosts].join(',') : '';
      if (this.xray === on && sig === (this.rsig || '')) return; // (no sets: as before)
      this.xray = on; this.rsig = sig;
      const parts = this.list.map((r) => r.part);
      for (const r of this.list) { if (hosts || r.rhost) r.rhost = !!hosts && hosts.has(r.part.id); xrayRig(r, on, parts); }
    }

    dispose() {
      if (this.sl) { slFree(this); SL.all.delete(this); this.disposed = true; } // [WP16a a2]
      if (this.hl) { slLabelsFree(this.hl); this.hl = null; }
      if (this.sl0 && this.sl0.mats) { for (const m of this.sl0.mats.values()) m.dispose(); this.sl0.mats = null; }
      this.unbake(); // (the baked mesh's own geometry; its material is shared)
      for (const rig of this.list) freeRig(rig);
      this.list.length = 0;
      this.items.clear();
      this.pickables.length = 0;
      this.exhaust.length = 0; this.lit.length = 0;
      this.group.removeFromParent();
    }
  }

  const api = {
    envMap: null,
    xray: false, // (the builder's X-ray, for its hangar meshes: see VesselMesh.setXray)
    tgOf: null, // (the builder's turret groups while it turns one to test it: part id -> group, as Vessel.tgOf)
    init(three, renderer) {
      THREE = three || window.THREE || null;
      if (renderer && renderer.capabilities) aniso = renderer.capabilities.getMaxAnisotropy();
      BAKE.R = renderer || null; // (the bake reads its textures' small mip levels back)
    },
    textureFor,
    wingAt,
    wingTip,
    buildPart: (p) => buildPart(p, false),
    VesselMesh,
    bakeMat: () => bakeMat(), // (the baked wrecks' one material: render3d compiles its program while a flight loads)
    ghost,
    ghostKey, // [WP16a] (render3d's syncGhosts: a ghost built again when its context's key changes)
    // [WP16a a2] the ship layer (its region): render3d's syncVessels calls shipFrame before its vessels and shipTick(ms)
    // after them (the layers' jobs); shipWarm(parts, salt, name) builds a design's part models (a flight's load);
    // shipMerge false draws every ship by her rigs alone (tests: the same picture)
    shipFrame,
    shipTick,
    shipWarm,
    shipWarmLater, // [WP16 final] (the ships the flight may bring later: far stand-ins now, models as a background job)
    shipFinish,
    shipBusy: () => SL.q.length > 0 || [...SL.all].some((vm) => vm.sl && vm.sl.pend.length > 0),
    get shipMerge() { return SL.on; },
    set shipMerge(on) { on = !!on; if (on === SL.on) return; SL.on = on; for (const vm of SL.all) if (vm.sl) vm.sl.dirty = true; },
    get shipTint() { return SL.tint; },
    set shipTint(on) { on = !!on; if (on === SL.tint) return; SL.tint = on; for (const vm of SL.all) if (vm.sl) { vm.sl.dirty = true; if (!on) slTint(vm, -1); } },
    place,
    tint,
    freeGhost: freeRig,
    // [tank models] false: every ground part from the recipes from before (tests; set it before the meshes are built)
    // (planes) false: the stock planes' and the jets' bodies and wings in their plain paint (set it before the meshes are built)
    get planeSkin() { return !AF.off; },
    _afPaint: (type, skin) => { need(); return paint(PARTS[type], false, skin || null); }, // (the tests: a part's 3D texture as a canvas)
    _afGeo: (type, skin) => { // (the tests: a part's model built afresh, summed: its vertices, colours and positions)
      need(); ensureShared();
      const d = PARTS[type], out = { v: 0, c: 0, p: 0 }, walk = (n) => {
        for (const [g] of n.pieces || []) { const P = g.attributes.position, C = g.attributes.color; out.v += P.count; for (let i = 0; i < P.array.length; i++) out.p += P.array[i] * ((i % 7) + 1); if (C) for (let i = 0; i < C.array.length; i++) out.c += C.array[i]; }
        for (const sn of n.subs || []) walk(sn);
      };
      walk(BUILD[recipe(d)](d, false, skin ? cleanSkin(skin, d) : null));
      return out;
    },
    set planeSkin(on) { AF.off = !on; },
    get tankModels() { return !TM.off; },
    set tankModels(on) { TM.off = !on; },
    // [tank models] the tools tankmodels.js builds with (the ships' models' contract's, and the plated and lathe armour)
    _tm: { SG, SC, node, hash3, wear, cutColour, camoSplit, plated, latheGeo, outline, merge, geo, THREE: () => { need(); return THREE; }, models, TIERS, runs: runSpan, ctxOf: (p) => TM_CTX.get(p) },
    // [WP16a] the models' contract's internals, for the tests (test/ship-models.test.js, browser/ship-models.mjs) only
    // (and for a2, which builds in background jobs: modelSteps, drain, isSteps, far, ctxOf, shipCasts, runs)
    _ship: { model, modelSteps, drain, isSteps, recipe, node, BUILD, ctxUse, ctxPick, ctxAlone, ctxOf: (p) => shipCtxOf(p), CTX_FORCE, runs: runSpan, coverage, walk: walkModel, SG, SC, FIT,
      paintFree: (m) => PAINT_FREE.has(m), cutColour, cutColourSteps, camoSplit, convexParts, wear, far, CTX_USE, FAR, CLS: SHIP_CLS, KINDS: SHIP_KINDS, models, dressRig, dropDress, bakeList, shipCasts, ghostCtx,
      hull: { geo: (d, S, o) => drain(shipHullGeo(d, S, o)), labelPatch: (...a) => drain(labelPatch(...a)), lpSteps: labelPatch, lift: LP_LIFT, clear: () => HL_GEO.clear(), tall: DRESS_TALL, dressOff: (on) => { DRESS_OFF = !!on; }, ownCache: (on) => { HD_OWN = !!on; } }, // [WP16b] (the hulls' lofts, label patches and tall dressing: for the tests)
      shipDress: (vm, parts) => shipDress(vm, parts), superDress: (vm, parts) => superDress(vm, parts), dressCalls: () => DRESS.calls, dressTest: (f) => { DRESS.test = f || null; },
      // [WP16a a2] the ship layer's insides (tests: test/ship-models.test.js section 7, browser/ship-models.mjs)
      SL, TIERS, tierOf: slTierOf, entries: slEntries, farHull, farOf: slFarOf, partMats, modelCached, slInfo, shownPick, slApply: (vm) => slApply(vm),
      // a model built afresh, never cached (the tests: two builds the same; a paint-free model the same in every paint)
      fresh: (d, skin, ctx) => { const C = ctxPick(d, ctx), m = drain(BUILD[recipe(d)](d, false, shipSkin(skin, d), C.ctx)); m.anim = m.anim || {}; shipRuns(m); return m; } },
  };
  return api;
})();
