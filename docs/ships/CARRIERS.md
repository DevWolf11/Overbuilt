# Aircraft carriers: implementation plan (docs/ships/CARRIERS.md)

> The owner asked: "add aircraft carriers, the ability to launch ai planes, or your own plane, to control the carrier, its weapons, etc."
> This plan is a "relatively small update", but complete and polished. It reuses what the ships update and the drone bays already built. Line numbers are from `main` at 3b0ec4e.

---

## 0. What exists today (checked in the code)

| Piece | Where | What it means for carriers |
|---|---|---|
| **Static carriers** | `EARTH.carriers` space.js:96-103. `Terrain.deckAt`/`inDeckPlan` terrain.js:608-633. Drawn procedurally in render3d.js:4936-5130. MP spawns `carrierPlacement` mp.js:2345-2355. Limits `MP_CARRIER` mp.js:15 | These are not Vessels. Each is a fixed slab of terrain 18 m above the sea, met by vessel.js `ground()` through `Terrain.deckAt` (vessel.js:1616, 1637). They cannot move, sink, fight or carry aircraft. **The update leaves them alone** (MP airfields and spawns depend on them). |
| **Catapult and wires (static only)** | `Flight.armCatapult`/`launchCatapult`/`catapultStep` flight.js:1786-1810. `arrestStep` flight.js:1812-1822. Key `catapult` (L) controls.js:44. `#btn-catapult` index.html:330. Hint text flight.js:2516-2518 | The catapult is a world-fixed track (`C.dir` in world axes), so it **cannot work on a moving ship as written**. The wires need `Terrain.deckAt` and `throttle ≤ 0.35`, with **no hook**. Both are reused as patterns and as the HUD (the LAUNCH button and the L key). |
| **Moving decks** | `Ship.D` / `decksOf` / `deckTop` / `deckContacts` / `deckRel` / `lashCheck` / `lashStep` ship.js:1422-1533. Vessel side: vessel.js:1617, 1645, 1653, 1708-1719. Per-frame `Ship.frame` ship.js:4699-4709. Lashed craft stepped in `physicsTick` flight.js:1652-1662 | Fixed-wing wheels **do** meet a moving deck: `deckContacts` probes `v.wheelPts` (ship.js:1488). But every deck contact is pushed with **`wheel: false`** (ship.js:1484), a chocked skid at μ 0.9 (vessel.js:1727). A plane touching down would skid to a stop on its tyres and nose over, and could never roll to a take-off. Decks are only `def.deck` parts. Today the only one is the 16×14 m `helipad` (parts.js:1511). |
| **Helicopter Hangar** | parts.js:1514-1516; builder text ship.js:2446, 2481 | Its description says "repaired and rearmed in a minute", but **nothing implements it** (a loose end). The carrier's stow and turnaround code can finish it (optional, §3.9). |
| **Drone bays** (closest pattern) | drone.js:891-1130 (`key`, `take`, `launch`, `back`, `home`, `dock`, `lost`, `lastFlight`); `v.carrier`/`v.bay`/`C.drone`; `Flight.switchTo` flight.js:618-646; MP extras mp.js:1250-1294, 1424, 1444-1460 | We reuse `v.carrier` (see §3.1). The parked carrier is stepped at any distance (`stepsNear` flight.js:1294). Its crew mends and its radars look while you fly (combat.js:1541-1542). Credit goes through `Combat.byMe` (combat.js:38). |
| **Computer aircraft** | `flyFighter` combat.js:1388-1439 (chases `F.active` only). `isFighter` combat.js:39. AI guns combat.js:723 (always `enemy: true`). Strike aircraft `spawnStriker`/`flyStriker` ship.js:6794-6896 (exported :7829) | **No friendly AI aircraft exist.** `flyStriker` already picks "the nearest ship that is `foe(v, o)`" (ship.js:6832-6833). With `ai.ally: true`, `teamOf` (ship.js:3706-3717) makes it fight for us as it stands. `isFighter` would wrongly class an ally as a bandit, and combat.js:1531-1535 would fly it with `flyFighter` and kill it out of range. Both need a line each (§3.5). |
| **Sides** | `ai.ally` (aim.js:100, combat.js:423, radar.js:226 "friend", ghud.js:29-31, globe.js:293) | Allied AI aircraft come out blue on the map and as "friend" on radar for free. |

---

## 1. Gameplay design

### 1.1 What the player does
1. **Builds or picks a carrier** (Ship kind). Two stock carriers come with the update. A new sixth Ship tab, **Flight deck**, holds the deck slabs, catapults, wires, ski-jump, lift and the **Hangar Deck** (the air wing). A selected Hangar Deck shows "Carries: 6 × FS-35C ▸". The picker offers stock planes, stock helicopters and the player's own saved plane or helicopter designs that fit (span, length, mass), the same picker as `pickDrone`.
2. **Sails and fights her** exactly as any ship: telegraph, rudder, HOLD, CIWS, DC, guns, VLS SAMs, anti-ship missiles (everything in handbook §11 works unchanged).
3. **Flies an aircraft off her** (`U`, the existing `drone` action): the next ready aircraft of the selected squadron appears **on a catapult** with its engines started and gear down. "Full throttle (Z), then LAUNCH (L)" is the existing flow and button. On a ski-jump carrier the plane is held by its restraint and runs up the ramp under its own power. A helicopter is spotted aft and lashed, and simply lifts off.
4. **While you fly, the carrier holds course and speed.** She keeps her telegraph, and HOLD is forced on at her current heading (your setting comes back when you return). Her DC party, crew repairs, radars and CIWS (per its `6` toggle) keep working. Guns and missiles are silent (manual weapons). If the sea bed ahead within 1.5 km is shallower than her draught + 5 m, she rings STOP and you get a toast: "Nimits: shoal water ahead, all stop". (It only warns and stops her; you keep the stick.)
5. **Back to the carrier** (`U` from the plane):
   - In the air, the plane flies a **marshal orbit** on its own autopilot (1,500 m up, 5 km round her). `U` on the carrier takes it again, as `Drone.take`.
   - Stopped on her deck, it is **struck below**: back in its hangar, ready again after a turnaround (45 s: repaired, refuelled, rearmed).
   - Still on the catapult, the launch is cancelled with no turnaround.
6. **Landing on**: fly the angled deck with the gear down. The **wires catch automatically**, the same rule as the static carriers today (throttle ≤ 0.35). A plane with the new **Tailhook** part is caught at any throttle (full power on touchdown, as real pilots land, so a miss is a go-round) and stops in a shorter run.
   - Missing the wires gives "BOLTER: full power, go round".
   - Caught: "WIRE 3", a stop in about 90 m, then the plane is held and lashed (existing `lashCheck`). Then `U` strikes it below.
7. **AI air operations** (solo only):
   - **CAP** (`8`): keeps two fighters up over her. They intercept hostile aircraft (bandits, the Naval Range's strike aircraft) with guns and missiles. Out of fuel or ammo they come home and are relieved.
   - **Strike** (`9`): launches a pair at the nearest hostile ship that she or any of our aircraft can see. They bomb or rocket it with `flyStriker`'s attack and come home.
   - **Recall** (`0`): everything comes home.
   - AI planes land back by a scripted final approach (§3.6).
8. **Losing aircraft**: your own plane shot down or crashed puts you back on the carrier in the same frame, with no end screen ("Aircraft lost: back on the Nimits"). The airframe is gone from its hangar.
   - If **the carrier is doomed** while you fly, it is the drones' LAST FLIGHT ("Your carrier is going down: 60 s, land anywhere"). In a room the main craft's death is told at once.

### 1.2 Scope decisions

| Question | Decision | Why |
|---|---|---|
| Own plane in MP | **Yes**, as a second craft (`c`), exactly like a bay drone. One at a time. It books no death, kill or ticket. Sandbox rooms and naval battles | The protocol already exists (mp.js:1250-1294). |
| AI planes in MP | **No.** CAP and STRIKE are hidden or refused ("No AI aircraft in a room") | CLAUDE.md invariant: AI is off in any room. Same `mpLive()` test as ship.js:6543. |
| Where AI planes work | **Sandbox** (solo: CAP meets Settings → Targets Hostile bandits, strike meets any hostile ship), **Naval Range** (CAP meets the strike waves, strike sinks wave ships and Practice targets), **Naval Practice** (if the player brings a carrier) | These already have hostile air and sea. |
| Enemy AI carriers | ~~Not in this update~~ **Built in C4** (the stage list moved them in): a carrier group on the Naval Range from wave 4, and any computer's carrier flies her wing on her own side (HANDBOOK ch. 12 §9) | The Naval Range's Hostile waves already send strike aircraft; C3's per-carrier wing code ran a hostile carrier with a side flag. |
| AI helicopters | No (no helicopter AI exists). The player can fly a helicopter from the wing | |
| Ski-jump | Yes, one of the two stock carriers uses it | Gives the two carriers different launch styles (and different air wings). |
| Tailhook | **Optional plane part**. Without one, the old static-carrier rule applies (throttle back) | "Control first": no old plane is locked out. It gives the stock navy planes a reason to differ. |
| Wing folding | Not modelled. The Hangar Deck's limits (span ≤ 20 m, length ≤ 22 m, ≤ 36 t) stand in for it | |
| Auto-SAM while parked | Not in scope. The CIWS toggle already covers point defence | Keeps "AI off in rooms" clean. |
| Money in battles | The wing's aircraft cost counts in the design's cost. MP naval battles get an optional **$300k "Fleet"** money tier with carriers in `NAVAL_STOCK` | Today's tiers top out at $120k (gmode.js:33-38), below any carrier. |

---

## 2. New parts (15 → 456 parts) and templates (4 → 71)

All ship parts are `gv: true, ship: true` (handbook §11.0), `family: 'Carriers'`, with a `place`, `hp`, `tier`, `cost` and a player-worded `desc`. **New def fields** (all names checked: none in use): `deck.fly`, `deck.ramp`, `airGroup`, `catapult`, `arrest`, `skiJump`, `acLift`, `hook`.

**Do not use `def.wing`, `def.air` or `def.cat` for these.** They already mean plane wings (combat.js:41), rotors and props (vessel.js:1659) and the tab.

### 2.1 New category
`{ id: 'shAir', name: 'Flight deck' }`, inserted after `shKit` and before `radar` (parts.js:39-41). `VEHICLE_KINDS.ship.cats` (parts.js:56) gains it. The ground tabs stay `slice(13,21)` and the drone tabs `slice(21,25)`, and Radar stays last. Two test assertions change wording and counts: ground.test.js:185-187 (31 → 32, ship slice 25-31) and ground.test.js:192.

### 2.2 Parts

| Key | Tab | Name | Size w×h×depth (m) | Fields and notes |
|---|---|---|---|---|
| `hbBowC` | shHull | Carrier Bow | 60 × 30 × 40 | `shull { cls: 'C', … ends: { aft: 'joint', fore: 'closed' }, k, pump, bk }`. Joint section deck +17, keel −11, waterline beam 40, flared to 42 at the deck, bulbous forefoot as a station. Steel 20 mm |
| `hbMidC` | shHull | Carrier Midsection | 40 × 28 × 40 | Joint both ends. ~10–11 kt per segment with fuel and stores (tuned so the Nimits floats at 11 m) |
| `hbSternC` | shHull | Carrier Stern | 40 × 28 × 40 | Closed transom, a flat run aft for four XL screws |
| `flightDeck` | shAir | Flight Deck | 40 × 1.2 × 40 | `deck: { hl: 20, hw: 20, fly: true }`, place `fdeck` (flush on the hull's deck top). Non-skid, edge lines and centreline dashes in its own triangles |
| `deckSponson` | shAir | Deck Sponson | 40 × 1.2 × 16 | `deck: { hl: 20, hw: 8, fly: true }`, place `fdeck`. Hangs over the side at any `z` (angled deck to port, island side to starboard). Struts under it |
| `catapult` | shAir | Steam Catapult | 90 × 0.2 × 1.5 | `catapult: { len: 85, v: 72, cycle: 30 }`, flush on a flight deck. Track, shuttle (moving rig), jet blast deflector at its aft end. Release speed is deck speed + `v` |
| `arrestGear` | shAir | Arresting Wires | 40 × 0.2 × 30 | `arrest: { n: 4, run: 95, amax: 3.8 (g), ang: -9 (°: the angled lane, toward port), catch: 12 (m/s closing) }`, flush. Four fine-class wires; the lane's lines drawn over its own length |
| `skiJump` | shAir | Ski Jump | 36 × 6 × 30 | `deck: { hl: 18, hw: 15, fly: true, ramp: { ang: 14, len: 36 } }`, `skiJump: { ang: 14, run: 180, cycle: 40 }`, place `bow`. The contact top follows the ramp curve (§3.3) |
| `acLift` | shAir | Aircraft Lift | 20 × 1.2 × 16 | `deck: { hl: 10, hw: 8, fly: true }`, `acLift: true`. Deck-edge platform. Cosmetic rig: stowed aircraft ride it down (2 s) and launched ones ride it up |
| `hangarDeck` | shAir | Hangar Deck | 40 × 8 × 30 | `airGroup: { n: 6, span: 20, len: 22, kg: 36000, kinds: ['plane', 'heli'], turn: 45, stock: 'fs35c' }`, `inner`, `flush`, place `inside`. Stores, fuel (a module: a fire risk if hit) |
| `carrierIsland` | shSuper | Carrier Island | 30 × 20 × 12 | `control` with bridge crew mods (as `bridgeL` parts.js:1490), place `super`, radar mounts on top. Steel 10 mm |
| `steamPlant` | shDrive | Carrier Steam Plant | 14 × 8 × 10 | `engine: { kw: 52000, fuel: 'turbine', spool: 25 }`, inside, `module: 'engine'`. Four of these give 30 knots |
| `screwXL` | shDrive | Carrier Propeller | 1.6 × 6.4 × 6.4 | `screw: { D: 6.4, eta: 0.7 }` |
| `rudderXL` | shDrive | Carrier Rudder | 6 × 7 × 0.7 | `foil: { kind: 'rudder', area: 40, ar: 1.6, max: 35, load: … }` |
| `tailhook` | airGear (plane) | Tailhook | 0.3 × 2.2 × 0.3 | `hook: { k: 1.3 }`, **not gv**. Lowers with the gear (3D hinge posed from `v.gearUp`). It is caught at any throttle, stops the plane in 0.8 × the run, and gives the wheels 1.3 × their `breakSpeed` on a flight deck only |

**Placement** (`Ship.spotOf`, ship.js builder section ~:1915-2140):
- `fdeck`: on the hull's top, abutting the last deck slab. Sponsons go at the hull's edge, port first.
- Catapult: the bow, along the centreline (a second one 12 m to starboard).
- Wires: aft, on the port sponson's lane.
- Ski-jump: the bow end of the deck.
- Island: starboard, amidships.
- Hangar: inside, amidships.

**Warnings**:
- "No catapult or ski jump: only helicopters can take off from her"
- "No arresting wires: planes can't land back"
- "The island stands in the catapult's lane"
- "A Hangar Deck with no flight deck over it"
- "Drone bays and a Hangar Deck: U launches aircraft; drones from the AIR pad"

`shipClass` (ships-builder.test.js:311 pins it) gains **carrier** for any ship with a `hangarDeck` and a flight deck.

**Art**: hull rings come from `shullOf` (2D = 3D = clash = hit = buoyancy, invariant 3). The rest are `tkit` styles with a 2D drawing in parts.js's ship-kit drawing (`SH_KIT2` parts.js:7131, the `helipad` branches at 7343/7448/7529 are the pattern). 3D recipes follow WP16 in parts3d.js (`SHK3` parts3d.js:3478, `helipad` recipe :3500): vertex colours, the classes `midOnly/mid/near/fine`, no new shader or texture. Moving rigs: shuttle, JBD, lift platform, hook.

### 2.3 Templates (builder.js `TEMPLATES`, after `catalyna`)

| Key | Name | Kind | Contents | Targets |
|---|---|---|---|---|
| `nimits` | **Nimits Supercarrier** (after Nimitz) | ship, `group` carrier | Stern + 5 mid + bow (300 m). Seven flight-deck slabs, a port sponson lane with wires, two bow catapults, two lifts, island, four steam plants, four XL screws, two XL rudders, two Hangar Decks (6 × FS-35C fighters, 6 × Striker strike), three CIWS, two `vls8`, air/sea/FC radars, DC lockers, decoys | ~95 kt, 30 kn Calm, draught 11 m ±0.3, turning circle ≤ 2 km at 30 kn, GM > 2 m |
| `kusnetsoff` | **Admiral Kusnetsoff** (after Admiral Kuznetsov) | ship | Same hull with 4 mid (260 m + ski-jump). Ski-jump, angled lane with wires, one Hangar Deck (8 × Sugoi-33, via `n` override… see note), three `asm4`, four `vls8`, four CIWS, island | ~58 kt, 29 kn. "The one with teeth": heavy missiles, a smaller air wing |
| `sugoi33` | **Sugoi-33** (after Su-33) | plane | Sugoi-27's parts + canards + `tailhook` + navy paint. AAMs and bombs (multi-role) | Leaves the ski-jump at full afterburner and climbs. Passes `planes.test.js` rolls |
| `fs35c` | **FS-35C** (after F-35C) | plane | FS-35's parts + `tailhook`, sea grey | Catapult and wires |

Note: the per-hangar count is the part's `n`. For Kusnetsoff's 8, either fit two Hangar Decks (6 + 2 used) or add a `hangarDeckL` variant later. **Keep one part type and fit two.**

The existing **FS-4, Striker, Falcon, Hornet** and every other plane that fits can fly off any carrier. No existing plane has a hook or folding wings. None needs one.

---

## 3. Code plan per file

### 3.1 The link: reuse `v.carrier`, dispatch by kind
An aircraft from a carrier is `v.carrier = ship`, `v.bay = its hangarDeck part`, and the ship's `C.air` is the one flown. We reuse `v.carrier`, not a new field, because about 40 "me" idioms already do the right thing for it:
- `byMe` combat.js:38, `foe` ship.js:3712
- `F.active.carrier || F.active` in ship.js:6544-6980 and groundai.js
- save `keep`/`a` flight.js:253-254, `stepsNear` flight.js:1294
- `MP.main` mp.js:1241, `ourCm` mp.js:2056
- repairs and radar steps on the parked carrier, combat.js:1541-1542

**`C.drone` is not reused**, because drone code reads it (flight.js:630, 972, groundai.js:311). The sites that assume "carrier ⇒ drone" get a kind dispatch. The adversarial review must re-grep all 68 `.carrier` uses outside drone.js.

| Site | Change |
|---|---|
| flight.js:623 `switchTo` | `this.active.carrier === v` → `active.kind === 'drone' ? Drone.back : Carrier.back` |
| flight.js:625-631 | `bay` also when `was.air`. `was.air === v` parks the ship (`Carrier.park`: HOLD forced, `_holdWas` kept). A plane left behind → `Carrier.leave(was)` (marshal) |
| flight.js:749 `onDestroyed` | Drone.lost only for kind drone; otherwise `Carrier.lost` |
| flight.js:972 recover | add `&& !(v.air && !v.air.dead)` |
| flight.js:2049 (U), 2274, 2347 `cycleVessel` | `Carrier.owns(this) ? Carrier.key(this) : Drone.key(this)`. `owns` = `active.carrier && active.kind !== 'drone'`, or `active.sh && active.sh.cv` |
| flight.js:2660 alert | Drone.alertText for drones; `Carrier.alertText` otherwise |
| combat.js:65 | `Drone.alarm` only for a drone carrier; `Carrier.alarm` otherwise |
| combat.js:1539 | `v.carrier` → `(v.carrier && v.kind === 'drone')` (GroundAI isn't a carrier plane's) |
| controls.js:531, 705 | already kind-gated (drone block): no change |

### 3.2 `js/carrier.js` (new; globals `CARRIER`, `Carrier`)
Loads after ship.js and before builder.js (index.html:437; `SHELL` after `js/ship.js` in sw.js:8; README Project layout line). It has no top-level DOM or THREE, so it loads headless. `G.load({ carrier: false })` leaves it out (test/lib/game.js:33-34 pattern). Sections:
- **core**: `CARRIER` tuning:
  - `CAT`: hold, shot, cycle
  - `JUMP`
  - `TRAP`: `catch` 12 m/s, `amax` 3.8 g, `hold`, `bolter`
  - `TURN` 45 s
  - `MARSHAL`: alt 1500, R 5000
  - `LAST` 60 s
  - `MAX_PARTS` 150
  - `AI`: CAP alt 3000, R 8 km, engage 15 km, bingo 0.25, missile gap 6 s, final 400 m at 3.5°
- **`groups(v)`**, called from `Ship.groups` (ship.js:265-342) only when a part has `catapult|arrest|skiJump|airGroup|acLift|deck.fly`. It builds `v.sh.cv = { decks, cats, wires, jumps, bays, lifts, island }` or null. Old ships get `cv: null`.
- **Builder numbers**: `fits(design, airGroup, free)` (span/length/mass measured as `MP.measure` does; kind plane or heli; ≤ `MAX_PARTS`; has a control part), `role(design)` (fighter/strike/multi from weapons), `cleanAir(a)` (a design's `air`: `[{key}|{name, parts}]` per Hangar Deck in part order; untrusted, as `Drone.cleanChoice`), `build(rows, name)` (as `Drone.build`, drone.js:449).
- **Deck ops**: `key`, `launch`, `take`, `back`, `park`, `leave`/`marshal`, `stow`, `lost`, `lastFlight`, `forSave`. The catapult or ski-jump run is `catStep(F, C, h)` (§3.3). The trap is `trapStep(v, h, F)` (§3.4). Turnaround clocks run per hangar part (`p.acN` aircraft left, `p.acT` [clocks]).
- **AI** (§3.6): `aiFrame(F, dt)`, `flyWing(v, F, dt)`, the queue (`C.cv.q`), `final(v, h)`.
- **HUD**: helm-panel AIR line, plane alert and flight-data rows, landing aid, `#btn-air` pad, `beams` for the wire.
- **MP**: empty (mp.js carries the messages).

**Gate**: `Combat.S.cv`, set in combat.js `frame` beside `S.sea` (combat.js:1483):

```js
S.cv = S.sea && F.vessels.some((o) => (o.sh && o.sh.cv) || (o.carrier && o.carrier.sh));
if (S.cv) Carrier.frame(F, dt);
```

It costs nothing extra for old flights (`S.sea` is false). In `physicsTick` (flight.js:1662-1666):

```js
if (Combat.S.cv) Carrier.step(h, this); // traps and AI catapult runs, after the lashed craft
```

**Invariant (new, CLAUDE.md):** the carrier code is shut for old designs. Every hook opens only on `v.sh.cv`, `def.airGroup/catapult/arrest/skiJump/acLift/hook/deck.fly`, `Combat.S.cv`, `ai.wing`, or a plane extra's `c` with kind plane/heli. `ground.test.js` adds `'Carrier'` to `SYSTEMS` (ground.test.js:17) and checks `S.cv` never opens for `OLD` (which will include the two new navy planes: no gv parts, ground.test.js:63, so their flights must make zero calls too).

### 3.3 Catapult and ski-jump on a moving deck (riskiest #2)
- **Arm** (`Carrier.launch`): unlash. `F.catapult = { ship: C, part, X0 (part space, the track's aft end), ax (part-space unit along +x), qRel (the plane's attitude in her part axes), len, v, a: v²/2len, s: 0, u: 0, state: 'hold', jump }`. Plane: engines on (stage the engines as `Drone.build` does), gear down, `planeStart` sas, `v.carrier`/`v.bay`/`C.air`.
- **flight.js `catapultStep`** (flight.js:1800) gets one first line: `if (C.ship) return Carrier.catStep(this, C, h);`. The old static path stays byte-identical. `launchCatapult` (flight.js:1792), the LAUNCH button (flight.js:2742), the L key (flight.js:2074), the hint (flight.js:2516) and the `grounded` weapons rule (combat.js:512) all read `F.catapult` and so work unchanged. Only the hint's wording changes for `jump` ("Ski jump: full afterburner, then LAUNCH").
- **`catStep`** runs every substep after the ship has moved (physicsTick's order guarantees it):
  1. `P = worldOf(ship, X0 + ax·s)`, `v.q = ship.q × qRel`.
  2. `v.vel = deckVel(P) + rot(ship.q, ax)·u`, `v.av = ship.av`.
  3. Catapult: `u += a·h` up to `v`.
  4. Ski-jump: `u += (v.thrust/v.mass − 0.02·g)·h` (the plane's own engines). Over the last `ramp.len` the track bends up to `ang` and `qRel` pitches with it.
  5. Release at `s ≥ len`: free, `landed = false`, "Off the catapult: climb!" (or "Off the ramp").
- A too-weak plane on the ski-jump still goes. The **builder and launch warn** "Thrust 0.55 of its weight: it may not climb off the ramp (needs 0.7)". Warn, don't refuse (control first).
- Each catapult cycles `cycle` s. The player's own launch takes a free one, otherwise "Catapults busy: 12 s".

### 3.4 Landing on a moving deck (riskiest #1)
- **ship.js `decksOf`** (ship.js:1434-1435): D objects carry `fly: !!d.fly, ramp: d.ramp || null`.
- **`deckContacts`** (ship.js:1473-1488):
  - On a `D.fly` deck a wheel probe is pushed with `wheel: true` (it rolls: `deckRel` already makes the solver's friction relative, vessel.js:1708-1719). The helipad stays `wheel: false`, so old decks don't change.
  - On `D.ramp`, `D.top` at `lx` is `top + rampH(lx)` (a circular arc to `ang`).
  - It sets `v._flyDeck = D`.
- **vessel.js is not touched.** `landed`/`restTime` stay absolute (vessel.js:1762-1766). Only `lashCheck` (ship.js:1498-1510, relative already) brings a plane to rest on a moving deck. Its rule (relative < 0.3 m/s, lift + thrust < 0.3 W) suits a trapped plane at idle.
- **`trapStep`** (carrier.js, from `Carrier.step` each substep) applies when the plane has wheels down and `v._flyDeck` is ours or any carrier's, with the contact inside a wire part's rectangle (lane rotated by `ang`) and closing faster than `TRAP.catch` relative, and the hook rule passes (`v._hook` found lazily, or throttle ≤ 0.35):
  - Catch: `v.trap = { s, p, t, x0 }`, toast "WIRE n" (n from where along the part it caught), `Sound.trap`, haptic.
  - Each substep: the relative velocity's component along her lane is reduced at `min(amax·g·hookK, vr²/(2·remaining))` (relative only, never the absolute). The run ends at 0 relative. The wire then holds (`rel` damped to 0) until lashed, or releases after 4 s at full throttle ("Wire let go").
  - A missed lane with the wheels down faster than 25 m/s gives "BOLTER". Nothing else happens: physics carries on.
- **Sink-rate tolerance**: a plane on a fly deck with a hook gets `breakSpeed × hook.k` for its wheels' crash check. This is gated where vessel.js computes `lim` (vessel.js:1654) by `k.deck && k.deck.fly && this._hook`. It is the one vessel.js edit, behind new fields only.
- Ghost decks (a teammate's carrier in a room) are physically landable (ship.js:1471 only stops ships riding ghosts). Stowing only works on your own carrier.

### 3.5 combat.js
- `isFighter` (combat.js:39) adds `&& !o.ai.ally` (no allied air AI exists today: zero change).
- `frame` loop (combat.js:1532) skips `o.ai.wing` (carrier.js flies them; never `flyFighter`, never killed by the out-of-range rule at :1535).
- AI guns (combat.js:723): `fireGun(o, p, h, !o.ai.ally, F)` (allied rounds don't count as the enemy's).
- `S.cv` gate and `Carrier.frame` (§3.2). Line 1539 is narrowed (§3.1).
- `Combat.aiDown` (combat.js:1210) for an ally: no "Bandit down". carrier.js toasts "‹carrier›'s FS-35C lost".

### 3.6 AI air ops (carrier.js AI section; solo only, `mpLive()` off)
- **Spawn**: `Carrier.build` from the squadron's design. `v.ai = { wing: true, ally: true, role, ph: 'cat', skill: 0.7, t }`, `v.carrier = C`, `v.bay`. Launched by a kinematic run (`catStep` on an AI run list `C.cv.runs`, the same maths), `sas 'off'`, old aerodynamics (vessel.js:1344: `v.ai`).
- **CAP**:
  - Climb to `AI.cap` and orbit `R` round the carrier.
  - Engage the nearest hostile aircraft in 15 km: `isFighter && !ally`, plus `ai.strike` strikers. In Sandbox these are Settings → Targets Hostile bandits.
  - The stick law is a copy of `flyFighter`'s (combat.js:1416-1432), as `flyStriker` copied it (ship.js:6882-6893): bank the lift on, then pull.
  - Guns via `aiFire` within 1.1 km and 0.05 rad. An AAM or radar missile via `Combat.launchMissile(v, p, {ref: o}, F)` (combat.js:412; it sets `enemy: !ally` at :423) once every 6 s in range.
  - Flares via `Combat.countermeasures`.
  - Bingo (fuel < 25 %, no ammo, hp < 50 %) → RTB, and the queue relaunches a relief.
- **Strike**:
  - The target is the nearest hostile ship (`foe`) that the carrier's surface radar or eyes (`Ship` `surface`/`seaSeen`, ship.js:4499, 5635) or any of our aircraft can see, within 60 km.
  - With a target, fly `Ship.flyStriker(v, F, dt)` (exported, ship.js:7829). Its target choice already respects `ally` (ship.js:6832-6833).
  - No target, or bombs and rockets spent → RTB. "No target in sight: strike holds over her" is a toast.
- **Recovery** (riskiest #3, so kept kinematic):
  - RTB flies to a point 6 km astern at 500 m. The final is **on rails** from 400 m astern: the plane is moved along a 3.5° glide in her frame onto the wires at her speed + 65 m/s, decelerated by the trap law, then struck below with a puff and the lift rig if fitted.
  - A hostile shot that kills it on the final still kills it (it stays a real Vessel; only its pose is scripted).
- **Queue**: one launch per free catapult or ski-jump; CAP keeps 2 up while ordered; Strike 2. Keys `8`/`9` toggle (a second press recalls that group), `0` recalls all.
- **Naval Range / Practice hooks** (ship.js ai section):
  - The time warp is held at 1× while our AI aircraft are up (`warp` ship.js:6956).
  - `aiReset` (ship.js:6773) and `battleReset` (ship.js:7464) remove our wing's AI.
  - Strikers shot down by our CAP are credited to us through `byMe` (`v.carrier === F.active`), and so count in the range's tally.

### 3.7 flight.js
The dispatch sites (§3.1), the `catapultStep` first line, the `physicsTick` call, and:
- `start` (flight.js:113) and restore (flight.js:279): `v.airChoice = Carrier.cleanAir(design.air)` for a ship with a Hangar Deck.
- `serialize`: plane up → back in its hangar (`forSave`); `p.acN`/`p.acT` go into `GV_SAVE` (vessel.js:162; saved only when set, so old saves stay byte for byte).
- `shipKey` (flight.js:465): `sCap`/`sStrike`/`sRecall`.
- `shipHelp` (flight.js:1146-1151), the plane block of `controlsHelp` ("U: back to the carrier; stopped on her deck, strike it below", and the `catapult` line from flight.js:1080 also when `active.carrier`), and `bayLine`-style lines (flight.js:1168).
- `updateHUD`: alert line from `Carrier.alertText` ("WIRE 3", "BOLTER", "Your carrier is going down: 42 s", "NIMITS HIT · U: back"); flight-data rows "Carrier 4.2 km 040°".
- The hint (flight.js:2516) for the ski-jump.

### 3.8 Keys, HUD, touch, sound
- **controls.js `KEY_ACTIONS`**:
  - Relabel `drone` → "Drones and aircraft: launch from a bay or her flight deck · switch between it and its carrier" (key unchanged).
  - New rows in the Ships group, ctx `ship`: `sCap` Digit8 "Carriers: CAP up (again: recall it)", `sStrike` Digit9 "Carriers: launch a strike (again: recall it)", `sRecall` Digit0 "Carriers: recall every aircraft".
  - Add the three to `LATE` (controls.js:124).
  - Digits 8-0 are free in `ship` and `ground` (1-4 shells, 5-7 ship).
- **keyHints** (controls.js:498-509): ship block "U Fly · 8 CAP · 9 Strike · 0 Recall" when `sh.cv`. Plane from a carrier: "U Carrier · L Launch (on the catapult)".
- **Three help lists**, all written from the bindings: README Ships block and controls table, `App.showHelp` (main.js) Ships item gaining a Carriers section, `Flight.shipHelp`/`controlsHelp`.
- **Touch**:
  - `#btn-air` "AIR ×10" in `#ship-btns` (index.html:346-350) opens `#air-pad`: FLY (with a squadron chip that cycles the hangars: "FS-35C ×6 ▸"), CAP, STRIKE, RECALL. CAP/STRIKE are greyed in a room.
  - On a carrier's plane, a round `#btn-ship` "SHIP" (`data-k="drone"`) beside LAUNCH.
  - Both are in `Controls.CTL` (controls.js:223), so they go into the layout editor and `Controls.fit`.
- **Helm panel** (ship.js hud `hud` ~:4832): one AIR line, "AIR 10/12 · CAP 2 · STK — · CAT ⟳12 s".
- **Landing aid** (carrier.js `drawAid`, from main.js after `Drone.drawOSD`; ≤ 30 canvas calls): within 4 km astern with the gear down, a "ball" (amber above or below the green datum bars at ±0.5° of 3.5°), a lineup caret on the angled lane, and the closing speed.
- **Wire streak**: `Carrier.beams` drawn by render3d's streak mesh (as `Drone.beams`, render3d `updateStreaks`): no new mesh or program.
- **audio.js**: `Sound.cat` (a thump, then a 2.5 s rising hiss), `Sound.trap` (a thud and a falling cable whine). Both are heard only within `HUD.hear`, as ship sounds.

### 3.9 Optional polish (WP4 if time)
- The Helicopter Hangar's promised repair and rearm (parts.js:1516) through the stow and turnaround code: a helicopter lashed within 20 m of its door for 60 s.
- Lift and JBD rig animations.

### 3.10 builder.js
- The tab, the tray group 'Carriers', and `KIND_TAB` unchanged.
- `quickAdd` → `Ship.spotOf` places (§2.2).
- `#pi-air` "Carries: 6 × FS-35C ▸" with a picker cloned from `pickDrone` (builder.js:2808-2860): stock planes and helicopters, then hangar designs, with a tick or the reason ("20.5 m across: the hangar takes 20 m").
- `serialize` (builder.js:817) adds `air` only with a Hangar Deck aboard (byte-identical otherwise). `load` (builder.js:823) uses `Carrier.cleanAir`. Codes carry `a`.
- The stats line: "air wing: 6 × FS-35C, 6 × Striker". The cost includes the wing when `Budget.on`.
- The hangar's Ships group gets a Carriers sub-group (`shipClass`).

### 3.11 Multiplayer (mp.js, net.js, mpui.js, gmode.js)
- `sendExtra(v)` (mp.js:1250): `kind: v.kind` (the drone path is byte-identical, since `kind` was already `'drone'`). `msg.hg` = its Hangar Deck key.
- `onExtraSpawn` (mp.js:1444): a new branch for `m.kind` plane or heli. `mpSpawnRows(m.parts, CARRIER.MAX_PARTS)` is accepted only when the peer's main design (or `m.hg`, a real `airGroup` part) has a Hangar Deck that `Carrier.fits` (free in a sandbox room). One extra at a time. Ghost name "‹name›'s aircraft" (text only).
- Every `c` message (`s`, `pv`, `parts`, `hp`, `down`, `shot`/`msl`/`cm`) already carries planes. `down.fall` already covers an aircraft falling.
- `launch` refuses "One aircraft at a time in a room" (shared with drones' `MP.extra`).
- A carrier doomed under the flown plane calls `MP.announceDown` at once (as the drones' LAST FLIGHT, mp.js:1310).
- **`NET_VERSION` 15** (net.js:11), with a comment naming the carriers' parts (an older peer drops them), plane extras (an older peer ignores them: `m.kind !== 'drone'`), and the Fleet tier.
- Optional: the naval money tier `300000` "Fleet" (mpui.js:294-302; the settings' allowed values in mp.js), `NAVAL_STOCK[300000] = ['nimits', 'kusnetsoff', 'arley']` (gmode.js:33). Sandbox rooms need nothing new (ships at sea spots).

---

## 4. Tests

### Node: new `test/carrier.test.js` (added to run.mjs `NODE`)
1. **Catalogue**: 15 parts and their fields. The 14 ship ones are gv+ship, family Carriers, in their tabs; the Tailhook is not gv. Fly decks have `deck.fly`. Rings: 2D = 3D = clash = hit for the C class (`shullTris`).
2. **Hydrostatics and trials** (Calm): both carriers float within 0.3 m of their marks, GM > 2 m, speed ≥ their targets, turning circle, heel in a turn < 8°, a Rough sea's pitch < 2°.
3. **Deck contact**:
   - An FS-35C set on the Nimits at 20 kn with brakes on drifts < 1 m in 10 s.
   - Brakes off at idle, it rolls (wheels, not skids).
   - The Arley's helipad still chocks a helicopter exactly as before (the existing ships tests keep passing).
4. **Catapult**: own launch at 0, 15 and 30 kn. Release speed relative to the deck is within 1 m/s of `v`. Altitude > deck + 15 m at 6 s. Nothing broken. The run is continuous (no velocity jump over 0.5 m/s at release). The ski-jump with the Sugoi-33 at full afterburner stays > 8 m over the sea at its lowest; a Jumbo (T/W too low) gets the warning.
5. **Trap**: a seeded approach sweep (sea Calm/Moderate/Rough × ship 0/15/30 kn × closing 60/70/80 m/s × glide 3/3.5/4.5°).
   - Caught on the lane, stopped within `run`, no part broken, lashed within 4 s of the stop.
   - Hook at full throttle: caught. No hook at full throttle: bolter, and climbs away.
   - Wheels-up or missing the lane: never caught.
6. **Ops and saves**:
   - U stows a lashed plane; the count comes back after `TURN`; a lost plane is gone.
   - A save with the plane up saves it back in its hangar.
   - `cleanAir` refuses forged picks (unknown keys, over `MAX_PARTS`, no control part, a rocket, too wide), as drones.test does for `cleanChoice`.
7. **AI**:
   - CAP pair over the Nimits in a seeded Naval Range Hostile wave shoots a striker down within N s.
   - Strike sinks or hits a Practice target ship.
   - Recall: every AI plane recovers within T s.
   - With `MP.live` stubbed true, nothing launches and CAP/STRIKE refuse.
   - `isFighter` is false for an ally; `combat.test.js`'s bandit chases are unchanged (its baseline).
8. **Gates**: `Combat.S.cv` never opens for `OLD`. Old traces are the same with and without carrier.js (`G.load({ carrier: false })`, as ships.test's gates).

### Existing suites
- **ground.test.js**: `SYSTEMS` += `'Carrier'`; category assertions 31 → 32 and the ship cats join (:185-192).
- **catalogue.test.js**: :28 (441 → 456), :317/:360 (59 → 73 ship parts; their art).
- **ships-builder.test.js**: `shipClass` carrier, `spotOf` taps rebuild the Nimits' deck within 1 cm, warnings.
- **ship-models.test.js 7b**: budget rows for both carriers (WP16 §6.3 scaled by length).
- **planes.test.js**: the two new planes' rolls (automatic).
- **mp.test.js / net.test.js**: plane extra accepted only with a fitting hangar; forged ones refused; one-craft messages byte for byte.

### Baselines
**No old key moves** (`node test/tools/keydiff.mjs <base>`: moved 0). Added keys only:
- `fingerprint`, `traces`, `mp-measure` (+4 templates)
- `handling`/`driving`/`groundcombat` (+2 planes, wherever plane templates are enumerated)
- `ship-models.json` (new parts' triangles, `--update`)

`ship-models-fixed.json` is never rewritten. `mp-air.json` and `mp-naval.json` stay identical.

### Browser
- **New `test/browser/carrier.mjs`**:
  - Build the Nimits (tab, taps, air picker, redraw).
  - Launch her. Own plane: LAUNCH button, airborne, back with SHIP/U, marshal, take again, land with a scripted stick or the trap helper, strike below.
  - AIR pad CAP.
  - Screenshots at 360×640 portrait and 1920×1080 (desktop key hints).
  - The landing aid; no console errors (`App.frame` swallows them).
- **Extend**:
  - `controls.mjs`: AIR, pad and SHIP fit at 50-150 %, plus layout-editor entries.
  - `ship-models.mjs`: carrier tiers and budgets; old jets' and tanks' meshes hash the same.
  - `naval-range.mjs`: CAP vs strikers on screen.
  - `naval-battle.mjs` or `mp-two-tabs.mjs`: the second tab sees "‹name›'s aircraft".
  - `spawns.mjs`: a carrier from every sea spawn ends afloat (`Ship.launch` steps out).
  - `redraw.mjs`: the air picker.
- **Bench**: render-bench `carrier` (chase, T1) and `deckops` (four AI planes and a trap). Phone Low within today's `shipbig` ±10 %.

---

## 5. Work packages (sequential; file ownership avoids conflicts)

| WP | Owns | Delivers | Done when |
|---|---|---|---|
| **C1 Catalogue, hull and builder** | parts.js (defs, category, 2D art, `shullOf` class C), builder.js (tab, picker, serialize/codes, stats, templates incl. 2 planes), ship.js **builder section only** (`spotOf`, warnings, `shipClass`), test/catalogue, ships-builder, ground.test (category asserts) | 15 parts, 4 templates that float and steam to target, air picker. `design.air` stored (cleaned by a stub `Carrier.cleanAir` in carrier.js core, created here: core section only) | carrier.test §1-2 and node suites green; added baseline keys only |
| **C2 Deck ops and your own aircraft** (riskiest) | js/carrier.js core and deck ops, ship.js **core** (`decksOf`/`deckContacts` fly and ramp, `Ship.groups` → `Carrier.groups`), vessel.js (the hook crash-limit line, `GV_SAVE` names), flight.js (all dispatch sites, `catapultStep` line, `physicsTick`, start/serialize, hints, help), combat.js (`S.cv` gate, :1539 narrowing, :65 alarm dispatch), controls.js (relabel `drone`, plane keyHints), index.html (script, `#btn-ship`), sw.js (SHELL, CACHE v51), main.js help | Launch, catapult, ski-jump, trap, bolter, marshal, stow, lost, last flight, saves, shoal stop | carrier.test §3-6, §8; ground.test zero calls with `'Carrier'`; traces identical with and without carrier.js |
| **C3 AI air ops** | carrier.js AI section, combat.js (`isFighter` ally, :1532 skip, :723 flag), ship.js **ai section** (warp hold, resets, surface helpers exported), controls.js (8/9/0 rows, `LATE`, `CTL` `#btn-air`, pad), index.html and style.css (AIR button and pad), flight.js `shipKey`/`shipHelp`, README controls | CAP, Strike, Recall, kinematic recovery, queue; refused in rooms | carrier.test §7; navalai/navalpractice/combat baselines unchanged |
| **C4 Models, HUD and sound** | parts3d.js (WP16 recipes, rigs), render3d.js (rig poses, `Carrier.beams` in `updateStreaks`, hook pose), carrier.js HUD section (helm AIR line, landing aid, alerts), audio.js, ship-models tests and json, browser carrier.mjs / controls.mjs / ship-models.mjs, bench scenes | Real geometry, no new shader or texture, budgets; phone and desktop HUD; sounds | Screenshots reviewed; ship-models 7b rows; old meshes hash the same |
| **C5 Multiplayer, docs, review** | mp.js, net.js (15), mpui.js / gmode.js (Fleet tier, optional), mp/net tests, naval-battle/mp-two-tabs browser, README (counts 456 parts / 71 templates, Ships and Carriers, layout line), HANDBOOK new ch. 12 (gates, calls table, invariants), CLAUDE.md (architecture row, invariant bullet, History row, Useful handles: `Carrier`, `CARRIER`, `v.sh.cv`, `C.air`, `Combat.S.cv`), ROADMAP (enemy AI carriers, AI helicopters), final `CACHE` bump | Plane extras; the adversarial review (grep every `.carrier`, every `deck` contact path, MP forged spawns); `node test/run.mjs --browser` | Every suite green; keydiff moved 0 |

### Riskiest parts, and how each is contained
1. **Landing on a moving deck**:
   - Wheel contacts change **only** on `deck.fly` decks; the helipad keeps chocks.
   - The arrest acts only on the relative velocity, clamped, after the physics step.
   - Lashing (already relative) is the only rest state; vessel.js's absolute `landed`/rest rule is untouched.
   - Hook strength is gated on new fields.
   - Swept by carrier.test §5 across sea states and speeds.
2. **Catapult physics**:
   - Kinematic in her part frame, recomputed each substep after she moves.
   - The old world-fixed path is behind a one-line branch on `C.ship`.
   - Continuity at release is tested.
3. **Camera and control switching**:
   - `switchTo`'s bay logic (scales, `parked`, `Controls.relayout`, `body.ship`/plane HUD swap, `planeStart` sas).
   - "carrier ⇒ drone" assumptions at the 9 dispatch sites listed in §3.1.
   - Browser carrier.mjs flips U five times on phone and desktop and checks the HUD each time.
4. **AI aircraft** fly old aerodynamics, so take-off and landing are kinematic. Only their air combat is flown.
5. **Performance**: a 300 m hull (ring LOD), ~10 deck rectangles in `deckTop`'s loop for nearby craft, T0 models. Measured in C4's bench.

### Assumptions made for this plan
- "Control the carrier, its weapons" means the existing ship controls are enough. No new carrier-specific weapon was added.
- AI planes are allies only, solo only.
- The static `EARTH.carriers` stay as they are.
- The stock names are Nimits Supercarrier, Admiral Kusnetsoff, Sugoi-33 and FS-35C.

### Critical files for implementation
- /home/user/Overbuilt/js/ship.js (decks ship.js:1422-1533, groups :265-342, builder `spotOf`, ai `flyStriker` :6823, `foe` :3711)
- /home/user/Overbuilt/js/flight.js (catapult and arrest :1786-1822, `physicsTick` :1652-1669, `switchTo` :618-646, U key :2049, `onDestroyed` :749)
- /home/user/Overbuilt/js/drone.js (bay pattern :891-1130; `build` :449)
- /home/user/Overbuilt/js/combat.js (`byMe`/`isFighter` :38-39, AI guns :723, `flyFighter` :1388, `frame` gates :1475-1542)
- /home/user/Overbuilt/js/mp.js (extras :1250-1294, :1424, :1444-1460) and /home/user/Overbuilt/js/parts.js (categories :5-41, ship fields :1367-1390, helipad and hangar :1511-1516)
- New: /home/user/Overbuilt/js/carrier.js and /home/user/Overbuilt/test/carrier.test.js

---

## 6. Change by the owner: AI aircraft work online too

The owner asked: "I want the ai to also work online". This overrides the scope decisions in §1.2 and §3.6 ("AI planes in MP: no") for carrier aircraft only. Every other AI (bandits, range targets, auto-flares, AI ships, the ground AI) stays off in rooms, as CLAUDE.md says.

### 6.1 Who simulates them
- **The carrier's owner runs its AI aircraft**, on their own machine, with the same carrier.js AI code as solo.
- Each AI plane is sent to the room as one of the owner's **extra craft**, on the same path as a bay drone and the player's own carrier plane: the spawn, then `s`/`pv`/`parts`/`hp`/`down`/`shot`/`msl`/`cm` messages carrying a craft index.
- Peers draw them as ghosts. They never simulate them.

### 6.2 Several extras per player
- The extras protocol (mp.js:1250-1294, 1424, 1444-1460) allows one extra per player today. Generalise `c` to a small craft index: `c: 1` is the player's own extra (drone or carrier plane, unchanged), and `c: 2..5` are AI aircraft.
- Peers keep a map per player from index to ghost. A one-craft message stays byte for byte (no `c`), and a drone's stays as today.
- Sanitise on receipt:
  - at most `CARRIER.MP_AI` (4) AI extras alive per player at once;
  - only from a player whose main craft has a Hangar Deck;
  - each spawn passes `mpSpawnRows(parts, CARRIER.MAX_PARTS)` and `Carrier.fits`;
  - only while the room's `aiAir` setting is on.
- Anything else is dropped.

### 6.3 Damage, kills and tickets
- Hits on another player's AI plane go through `MP.sendHit(s)` to its owner, as for any remote craft (`Combat.damage` is a no-op on `v.remote`). The owner applies them and sends `down` when it dies.
- A kill by an AI plane counts to its owner through `Combat.byMe` (`v.carrier` resolves to the owner's carrier). It books kills and score as the owner's.
- An AI plane's loss books **no death and no ticket**, as with drones. The `down` message carries the extra index, so nothing counts it as the player's death.
- Missiles and guns fired by AI planes go out as the owner's `shot`/`msl` with the extra index, so peers see them and are hit by them through the normal paths.

### 6.4 Room setting
- A host setting **AI aircraft** (`aiAir`), with a lobby toggle in mpui.js.
  - Sandbox rooms: on by default.
  - Air, ground and naval battles: off by default, but the host can turn it on in the lobby.
- Sent with the room's settings. A client never launches AI planes while it is off: the CAP and STRIKE buttons read "AI aircraft are off in this room".
- When the host turns it off mid-sandbox, each owner recalls their AI aircraft (they are struck below, or removed if they are far away).

### 6.5 Bandwidth and cost
- AI ghosts send at the same rate as other extras.
- With 4 AI planes per player that is at most 5 extras per player. Measure the host relay's message rate in a 4-player sandbox, with each player's CAP and strike up (`test/browser/mp-two-tabs.mjs` or a node fake-net test). If it is over budget, halve the AI ghosts' `s` rate (AI planes far from every peer's view send at 1/4 rate).

### 6.6 What else changes
- `NET_VERSION` → 15, already planned. The comment names the multi-extra index and `aiAir`.
- The invariant in CLAUDE.md gains one exception: "carrier AI aircraft, run by their owner, when the room's AI aircraft setting is on".
- Work package **C5** owns this (mp.js, net.js, mpui.js), with C3's AI code made room-safe:
  - no global AI state;
  - everything keyed by the carrier;
  - `Combat.S.cv` opening in a room only for our own carrier or a peer's carrier ghosts.
- Tests:
  - mp.test.js: forged AI extras refused (too many, no hangar, `aiAir` off, oversized parts), the byte-for-byte check on one-craft and drone messages, and kills and tickets booked as in §6.3;
  - browser mp-two-tabs or naval-battle: the second tab sees the first's CAP pair as ghosts and can shoot one down, with the hit applied by its owner.
