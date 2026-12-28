'use strict';
// The updates log (the Updates sheet, App.showUpdates): every merge the game has had, newest first. The newest is the
// home's news line and a phone's NEW tag, so a new update is one entry at the top of UPDATES. Each entry: pr (its pull
// request), date (the day it went live), tag (one word for a phone's NEW sticker; else the title), title, short (one
// line, shown shut) and full (paragraphs, shown open; a paragraph may open with a **bold lead**). era: which game it was, by pr (UPDATE_ERAS). Plain text only: drawn with
// textContent, never as HTML.

const UPDATE_ERAS = [
  { id: 'overbuilt', label: 'Overbuilt', from: 30, c: 'var(--yellow)', icon: 'wrench',
    intro: 'Build any machine from parts, then take it anywhere: the game since it outgrew rockets.' },
  { id: 'rss', label: 'Rocket Science Simulator', short: 'Rockets era', from: 11, c: 'var(--space-a)', icon: 'rocket',
    intro: 'Where it began: a 2D rocket game that grew a 3D world, planes, weapons and multiplayer.' },
  { id: 'cam', label: 'Cam-Strike', from: 1, c: 'var(--paper-3)', icon: 'users',
    intro: 'Before any of this, the repository held a different game: Cam-Strike, a 5v5 bomb-defusal shooter. It was retired when the rocket game moved in; these are its updates, kept for the record.' },
];
const updateEra = (u) => UPDATE_ERAS.find((e) => u.pr >= e.from) || UPDATE_ERAS[UPDATE_ERAS.length - 1];

const UPDATES = [
  { pr: 63, date: '2026-12-28', tag: 'Skins', title: 'Planes with real skins', short: 'Panel lines, rivets, fabric, grime and exhaust soot on every stock plane and jet.',
    full: [
      `**Every plane, a real skin.** The stock planes and the look-alike jets aren't smooth toys any more. Their bodies have panel joints running round them and seams running down their sides, rows of rivets, access hatches with their screws, and the canopy sits on a shadowed sill. Their wings have their ribs, their spars and the hinge line of the flaps and ailerons.`,
      `**Built the way each one was.** The Mustang and the Skylark are riveted metal; the Catalyna is riveted heavier still; the airliner and the bomber have long smooth panels; the jets have flush rivets and a lot of hatches. The Camel, the Barnstormer and the Bushhopper are fabric over a frame, so you see the stringers under the cloth, the rib tapes and the lacing along the belly. The sailplane is smooth composite with hardly a line on it, and the stealth jets are kept almost clean.`,
      `**They look used.** Grime gathers under the belly, rain streaks run back from the panels, the Mustang's exhaust stacks leave long soot trails down its sides, the light planes' exhaust stains their bellies, the Camel's rotary engine spatters castor oil back along its body, and the jets' tails are darkened by the heat.`,
      `**Free for your battery.** All of it is painted into the paint the planes already wear, or into their wings' own colours: no new textures, no extra draw calls, and only a few more points in each wing. Nothing else changes: your own designs, other parts and how every plane flies are exactly as before.`,
    ] },
  { pr: 62, date: '2026-12-25', tag: 'Models', title: 'Real tanks, real planes', short: 'Every stock tank and every stock plane rebuilt: real hulls and turrets, real airframes.',
    full: [
      `**Planes, rebuilt.** Every stock plane has a new airframe. The three that come from history are built after the real ones: the Mustang has its slim fuselage, its long cowling with the exhaust stacks down each side, the scoop under its belly, its bubble canopy and its laminar wing; the Camel its short, slab-sided body, the hump over its guns, the rotary engine's cylinders in its open cowling and its staggered wings; the Catalyna her boat hull with the round top, the glazed bow turret, the cockpit with windows all round, and her wing on a pylon high over it, with struts down from it to the floats under its tips.`,
      `**The rest, real kinds of plane.** The others aren't copies of anything, but each is now the real kind of plane it always was. The Skylark is a four-seat high-wing trainer with windows all round, wing struts and spatted wheels, and the Seagull is the same plane on floats; the Bushhopper a yellow two-seat bush plane on balloon tyres; the Barnstormer a biplane trainer with two open cockpits, a bare radial on its nose and real interplane struts; the Albatross a sailplane with a slim pod, a long canopy, a T-tail and a 19 m wing. The Hornet and the Striker are a swept-wing day fighter with the intake in its nose and a bubble canopy; the Viper and the Falcon a canard delta with a chin intake and two leaning fins; the Kestrel a swing-wing two-seater with a wide, flat body and a long canopy; the Spectre a faceted stealth striker, all flat faces and hard edges; the Stratobomber a slim swept jet bomber with a bubble canopy and a glazed nose; the Jumbo a proper wide-body airliner with its rows of windows.`,
      `**They fly as they did.** Every new body weighs what the old one did, carries the same fuel and engines and the same wings, balances in the same place and pushes through the air with the same drag, and the weight sits where it did, so each plane climbs, turns, rolls, stalls and lands as before (the flight tests hold them within a few metres and a few km/h). The Mustang still runs straight on its take-off roll, and the Spectre is as hard to see on radar as ever. Ninety-five new parts join the tray in each plane's own group, so you can build your own Mustangs and airliners, and every older part, design and save is as it was.`,
      `**Built to the real ones.** Every stock vehicle now has its own hull and turret, drawn from the real machine's drawings and photographs: the TK-34's long glacis laid back at 60° with its sponsons leaning over the tracks and its long cast turret hanging out over the engine deck; the Shermin's tall hull over its rounded nose and its round turret; the Tygr's box superstructure over the tracks with its upright front plates and the horseshoe turret; the StuQ's low casemate on its panniers; the Hellion's low, leaning hull and open turret; the Leapard's wedge nose and pointed turret; the TK-72's low dome; the Abrahm's long flat glacis and faceted turret; the Shilko's and the Gepardo's box turrets; the BMK-2's sharp nose; the Pumo's, the Gadfly's and the Hive's boat hulls on their wheels; and the Grod's truck with its cab, bonnet and bed.`,
      `**What you see is what you hit.** The new shapes are the armour too. A shell meets the plate it hits at that plate's real angle, so the TK-34's glacis bounces what it bounced in the war, a Tygr's upright front takes hits square, a sponson's overhang is armour, and an open turret has no roof. Each plate keeps its old thickness, so the balance between tanks stays as it was; only the angles and shapes are new. The TK-72 and the Abrahm lay their glacis almost flat, as the real ones do, so their thickest armour moved to the lower front plate. A drone diving from ahead now meets the Abrahm's glacis instead of its gun, so it takes about three hits there to kill, not four. A grenade on its turret roof still wounds the crew, and the roof cage still stops it.`,
      `**Your designs are safe.** The new hulls, turrets and flush turret rings (38 parts) join the Hulls and Turrets tabs for you to build with. Every part from before stays as it was, so your own tanks and old saves load, drive and take hits exactly as before.`,
      `**Rebuilt from scratch.** Every hull and turret is now sculpted, not a block. A tracked tank's upper hull reaches out over its tracks as the real ones do: the TK-34, the Leapard and the Hellion on sloped sponsons, the Shermin, the Tygr and the Abrahm on upright ones, the StuQ on its panniers with the casemate set in above. Plate edges are bevelled, corners rounded where the real one was cast (the Shermin's round nose), welded seams run along the joints, and the Tygr's and StuQ's plates interlock at the corners.`,
      `**Turrets with their real shapes.** Cast turrets keep the outline you build with but take their real plan from above: the TK-34's long one with its flat-sided bustle, the Shermin's round one with its overhang, the Leapard's long pointed one, the TK-72's low dome, all with the rough skin of a casting. Plate turrets lean their walls in, the Tygr's curves round to the back like a horseshoe, the Abrahm's cheeks are faceted, and the Hellion's is open-topped with real walls you can see into.`,
      `**Weathered and shaded.** Paint is mottled and faded, rain and oil streak down the walls, dust settles on the decks and mud cakes the lower hull. Every model has its shading baked in, so crevices, the undersides of sponsons and the feet of fittings go dark the way they do in daylight.`,
      `**All the kit, new.** Machine guns with their receivers, feed covers, ammunition boxes, spade grips and finned barrels, and the heavy ones stand on their pintles. Autocannons have ribbed cradles and slotted brakes; the quad mount has four jacketed barrels. Smoke dischargers come with their grenades, reactive armour is in bolted bricks, skirts hang as spaced plates or bolted panels, sights have open armoured doors, and armoured cars ride on chevron-treaded tyres with their inflation hubs. Missiles have fins and bands, rocket packs have open tubes, and radars have dishes with feed horns or slatted reflectors.`,
      `**Still everything from before.** Christie wheels, bogies and interleaved road wheels, track links running round as you drive, and turning wheel bolts and sprockets. Hatches, cupolas, periscopes, tools, cables, grilles, bins and baskets where the real ones have them. Your own designs get their era's look.`,
      `**Fair and light.** The shapes you see and the armour shells hit agree to a few centimetres, a rounded corner or a weld bead, and a test holds them there. Up close you see everything; farther off the small things drop away and then the bodies simplify, so a tank across the valley costs little.`,
    ] },
  { pr: 61, date: '2026-12-17', tag: 'Secret', title: 'Something buried', short: 'Something old is hidden in the game. Have a look around.',
    full: [
      `**A secret.** Before Overbuilt, before the rockets even, this place held a different game. It never really left: it's tucked away somewhere in the menus, waiting for someone to knock enough times.`,
      `**It costs nothing.** Nothing of it loads until you find it and choose to play, so Overbuilt is exactly as fast, small and offline-ready as before.`,
    ] },
  { pr: 60, date: '2026-12-16', tag: 'Updates', title: 'The updates log', short: 'Every update the game has had, in one place, opened from the home screen.',
    full: [
      `**Updates.** A new Updates button on the home screen opens a log of every update the game has ever had, newest first: sixty of them, back to the day it was a rocket game, and before that a different game altogether.`,
      `**Short, then full.** Each update shows its date and a one-line summary; tap it to open the whole story of what changed. A rail down the side (chips along the top on a phone) jumps between eras: Overbuilt, Rocket Science Simulator and Cam-Strike.`,
      `**What's new, always.** The New line at the top of the home screen (and the NEW tag on a phone) now always names the latest update, and opens the log on it.`,
    ] },
  { pr: 59, date: '2026-12-16', tag: 'Sounds', title: 'Sounds follow-up', short: 'A real stall warning, real beeps, every gun heard, quieter jets.',
    full: [
      `**Stall.** A stalling plane now hears a real cockpit voice calling "STALL" every second or so, in place of the old synthesised tone.`,
      `**Every beep is recorded.** Lock tones, radar chirps, g and overspeed pips, the warning receiver and the drone's beeps are all a real warning beeper's note, pitched to where the old tones were. A ship's torpedo alarm is a klaxon, and the anti-drone laser hums like a transformer.`,
      `**Things that were silent.** Flares, chaff, rocket pods, smoke grenades and a ship's decoys pop; a naval shell landing throws up a splash you hear; a craft ditching splashes.`,
      `**Every gun heard.** Guns used to sound only one round in six, so the smallest boat's machine gun vanished under her outboards. Now every round is heard; a rotary gun is one held roar.`,
      `**Quieter jets.** A jet at full power is 2.5 dB quieter and the afterburner 3.6 dB.`,
    ] },
  { pr: 58, date: '2026-12-16', title: 'The sounds update', short: 'Real recordings for engines, guns, explosions, wind and the sea.',
    full: [
      `**Real sounds.** 45 real recordings (free-to-use, many from military footage) replace the synthesised noise: an engine for every kind of craft (a jet's idle whine rising into its roar with the afterburner over it, propellers, rotors, rockets, cars, tanks, drone motors), the wind, the sea, guns, autocannons, tank guns, howitzers, near and far explosions, missile launches, the sonic boom, the ship's bell, the catapult and the wires.`,
      `**Old cars too.** Cars, which were silent before, now have engines.`,
      `**Light on data.** The sounds load in the background after your first tap (1.7 MB), loop without a gap, and match the loudness of what they replace. Offline or if they fail, every sound falls back to its old voice.`,
    ] },
  { pr: 57, date: '2026-12-16', title: 'The HUD in the Field look', short: 'The in-flight controls and panels now match the menus.',
    full: [
      `**One look.** Every piece of the HUD, for every kind of craft, now wears the menus' military Field style: olive panels with khaki brackets, condensed labels and clear numbers, sand for what's selected, yellow kept for what matters. Ground and sea, air and space, the room's bar, kill feed, scoreboard and chat all match.`,
      `**The drawn parts too.** Gun sights, air markers, the radar and warning scopes, the minimap and tactical map, the crew diagram, hit banners, the landing aid and the hull diagram share one palette. A lamp green kept apart from the yellow helps colour-blind eyes.`,
      `**Readable over the sky.** Labels drawn over the view (LOCK, target tags, distances, a team-mate's name) sit on a dark rim, so they read over a pale sky. The solar-system map and the globe got the same palette.`,
      `**The stage box, each vehicle's own.** A rocket keeps a compact STAGE box. Every other craft gets one plate saying what it does (START ENGINE, START ROTOR, DROP TANKS, RELEASE, BOOSTERS, CHUTE) and then becomes an ENGINE switch, also on the / key. A buggy has none.`,
      `**Nothing moved.** Every control keeps its exact place and size, so saved touch layouts land where they were, and it costs no frame rate.`,
    ] },
  { pr: 56, date: '2026-12-14', title: 'Runways, free placement, afterburners and the sky', short: 'Runways no longer sink into the grass; a Centre toggle; afterburners that stay lit.',
    full: [
      `**Runways.** Seen from a plane a few kilometres off, the grass beside the space centre's runway could be drawn up to 20 m over it, hiding half the strip. The ground is now cut to the paving, so every runway and airfield shows whole from any distance, without dragging hills or coastline along.`,
      `**Centre toggle.** A Centre switch in the builder lets Armour and ships place parts freely off the centre line.`,
      `**Afterburners.** A jet's flame used to vanish from some angles, behind a cloud or the sea. It now shows wherever it should, and still hides properly inside a cloud.`,
      `**The black line.** The thin black line up the sky toward Shetland on some phones is gone.`,
      `**Clouds whole.** Half of each cloud's mirrored puffs were never drawn; every cloud is now complete, retuned so the sky has the same amount of cloud as before.`,
    ] },
  { pr: 55, date: '2026-12-12', title: 'Deck life and the Field menus', short: 'Wires that pay out, a deck crew, and the menus rebuilt in a military look.',
    full: [
      `**Wires that pay out.** The wire you catch pulls into a V to your hook, pays out down the deck and runs back in once you stop; her own jets' traps too.`,
      `**A deck crew.** While she works aircraft the crew turns out: the yellow shooter's launch signals, green hook-up men, brown plane captains, blue chock men, white landing officers by the wires and handlers by the island.`,
      `**Saved planes stay yours online.** Land safely elsewhere on your carrier's LAST FLIGHT and the plane becomes your main craft for everyone in the room, without spending a respawn.`,
      `**The menus rebuilt.** A military "Field" look: matte chamfered plates over a faint topographic map, stencil titles, signal yellow and red. The home screen by kind of craft (Air, Ground, Sea and Space tiles with the stock craft's art), Build and Play online up front, solo practice and stock craft below. Play online and the battle lobby got a room-code plate, phase steps and team panels; Settings and How to fly open as sheets. An idle menu now draws nothing, which saves battery.`,
    ] },
  { pr: 54, date: '2026-12-11', title: 'The carriers update', short: 'Build carriers, launch and trap jets, command her air wing, fight enemy carriers.',
    full: [
      `**Build one.** A Flight deck tab of 15 parts: a carrier hull, deck slabs and sponsons, a steam catapult, arresting wires, a 15° ski jump, a lift, the island, a Hangar Deck holding six aircraft, and a plane's Tailhook. Four new stock craft: the Nimits Supercarrier, the Admiral Kusnetsoff, and their jets, the Sugoi-33 and the FS-35C. Pick her air wing in the builder.`,
      `**Fly from her deck.** U (FLY) puts her next plane on a catapult, which throws it off at 72 m/s, or at the ski jump. Come back down the landing aid's glide with the hook down and a wire catches you; miss them all and it's a bolter, go round. Land and she strikes your plane below, ready again in 45 s. If she sinks, your plane in the air flies its LAST FLIGHT.`,
      `**Her air wing.** 8 puts two fighters up on patrol over her, 9 sends a pair to strike the nearest enemy ship, 0 recalls everything to land on her wires.`,
      `**Enemy carriers.** The computer's carriers turn into the wind and fly their wings against you; an enemy carrier group leads the Naval Range's fourth wave.`,
      `**Online.** Fly from your carrier in rooms, with up to four of her AI jets flying with you (on in sandbox, off in battles unless the host allows it). A Fleet money tier brings carriers into naval battles.`,
    ] },
  { pr: 53, date: '2026-12-10', title: 'The ships update', short: 'A seventh kind of craft that floats, floods, fights and sinks.',
    full: [
      `**Build ships.** A Ship kind with 59 parts in five tabs: hull segments end to end, a wheelhouse, engines, screws, waterjets, rudders and guns. The builder shows her draught, freeboard, stability and speed. Any craft with a hull floats: a tank with a boat hull swims, seaplanes run up on the step and helicopters land on moving decks.`,
      `**Real floating.** Every ring of the hull floats on the swell (Settings → Sea: Calm, Moderate, Rough). An engine telegraph, rudder and heading hold; speed in knots. Ships collide and run aground.`,
      `**Damage that floods.** Hits tear holes in the hull, compartments flood by physics, she lists, trims and sloshes. Bulkheads, pumps and damage-control parties fight back; fires spread; a magazine can break her in two. She is lost by sinking, capsizing, a magazine explosion or being put out of action.`,
      `**Weapons.** Naval guns from 57 to 152 mm out to 20 km, a close-in gun that shoots down missiles, aircraft and drones, sea-skimming anti-ship missiles, vertical-launch SAMs, homing torpedoes, decoys and naval radars. Every kind of craft can now fight every other kind.`,
      `**Play.** Nine stock ships and the Catalyna flying boat; computer-driven ships; the Naval Range with hostile waves; a Naval Practice battle; online naval battles in the Shetland Sound over three sea zones. Career mode was folded into Sandbox's milestones.`,
    ] },
  { pr: 52, date: '2026-11-19', title: 'Clouds, water and the ground', short: 'Real-looking cumulus, water with depth, and cheaper ground up close.',
    full: [
      `**Clouds.** Fair-weather cumulus on flat bases with cauliflower tops, lit through like real cloud, with a silver lining against the Sun; now and then a towering one, patches of stratocumulus, and cirrus on High. Sharp billows up close, the Moon lighting them at night, no popping in the distance, and flying through one greys the view in its own light.`,
      `**Water with depth.** Turquoise shallows over the seabed's colour, foam along the shore, the sky mirrored at a glance. Wrecks and crashed aircraft sink through the water instead of vanishing in the splash.`,
      `**Cheaper ground.** The exact ground drawn round a craft now costs almost nothing extra.`,
      `**HUD fixes.** The fire warning no longer hides a locked bandit's tags, edge tags stay on screen, and your own burning engine trails dark smoke.`,
    ] },
  { pr: 51, date: '2026-11-13', title: 'Drone lock-on, planes and the ground', short: 'Drones fly the attack themselves; the ground you see is the ground you touch.',
    full: [
      `**Drone lock-on.** Put a vehicle in the middle of the picture and press 5 (or Lock): red brackets mark it and the drone flies the attack itself, in and down onto its roof. Any stick takes it back.`,
      `**Drone balance.** The anti-drone gun is no surer of a slow drone; a drone's charge wears the plate it hits, so a second hit through it kills; drones flying themselves hit a little weaker.`,
      `**Planes.** Aim flies straight onto a circle on the ground, nose within a degree. Wingtip trails come off each wing's real tip.`,
      `**The ground.** Round a craft on or near the ground, the terrain is drawn from the very heights the physics uses: tanks and landed planes no longer sink into hills (2.5-5 m off on slopes before, under 6 cm after).`,
    ] },
  { pr: 50, date: '2026-11-13', title: 'Spawn points and drone balance', short: 'Pick where you start in Sandbox; drones that actually hurt tanks.',
    full: [
      `**Start anywhere.** A Start button beside Launch picks where each kind of craft starts in Sandbox and sandbox rooms: tanks on the Faroes, Shetland and in Scotland, planes and helicopters at airfields, rockets at the Lunna and Bettyhill pads. Eight levelled pads and ten new layouts of scenery go with them.`,
      `**The causeway is gone.** The road across the sea to Shetland is gone; the island now ends in a headland and a slipway.`,
      `**Drones that work.** A drone's charge now does what a real one does behind the plate: a small quad knocks out a medium tank about half the time and nearly always disables it. Every payload goes off when a drone dies.`,
      `**Counter-drone cut back.** The anti-drone gun and laser stop about half the drones each; a jammed drone holds its last input for 2.5 s. Mini Missiles lock through the drone's camera.`,
    ] },
  { pr: 49, date: '2026-11-12', title: 'Performance', short: 'No first-flight freeze, steadier frames, less GPU work, a 30 fps battery saver.',
    full: [
      `**No freeze.** The first flight used to freeze while it painted the whole Earth (12.8 s on a slow phone). Now a quick map shows at once and the full one paints in the background: under 3 s.`,
      `**Steadier frames.** Background work keeps to its time slice, and maps nobody can see yet wait their turn. Adaptive resolution no longer resizes the screen every half second.`,
      `**Less GPU work.** The ground, trees, rocks and buildings light themselves from a cheaper sky formula: 12-20% less GPU time for the same picture.`,
      `**Battery saver.** Settings → Frame rate has a 30 fps option.`,
    ] },
  { pr: 48, date: '2026-11-12', title: 'Site fix', short: 'The live site publishes the game exactly as it is.',
    full: [
      `**Behind the scenes.** After the big update, the website was still serving the old game. The site now publishes straight from the game's files, byte for byte, and updates about a minute after each change.`,
    ] },
  { pr: 47, date: '2026-11-12', title: 'The big update', short: 'Aircraft shot apart, wrecks that stay, radar as parts, drones, and better graphics.',
    full: [
      `**Damage.** Aircraft are shot apart, not blown up: parts torn off, half a wing at a time with a roll into a spiral, engines dead, the pilot knocked out, engine and tank fires with black trails (throttle back or dive to put them out), and now and then a mid-air explosion. The hulk falls and goes up in one fireball, leaving a crash site. Every ground vehicle knocked out stays as a burning, then smoking, wreck for five minutes. Hit ticks and banners (HIT, ENGINE OUT, ON FIRE, WING OFF, PILOT KO, SHOT DOWN) say what each hit did.`,
      `**Radar as parts.** No more magic radar: without a radar part, radar missiles can't lock and you see other aircraft only by eye (about 6 km). Nine radar parts (sets inside a nose, cockpit or fuselage, a tail warning set, a pod, a mast and the rotodome), a scope with locks, active missiles, and radar off to go silent. The stock jets carry one; the builder offers to fit one.`,
      `**Drones.** A sixth kind of craft from 35 parts: quads and winged drones, flown in first person with an on-screen display. Level, Acro and winged modes, a battery, a radio link that jammers cut, kamikaze charges, droppers and cameras. Tanks carry drone bays and launch them; counter-drone kit (jammers, a detector, a drone radar, an anti-drone gun, a laser and a roof cage) fights back. The computer flies drones too.`,
      `**Graphics.** Staged explosions with flashes, lit smoke and fire, debris that comes to rest, tracers, scorch marks, softer shadows, height haze, and a better sky, water, glass and terrain.`,
    ] },
  { pr: 46, date: '2026-11-04', title: 'Relay server moved', short: 'Online play through school networks works again.',
    full: [
      `**Behind the scenes.** The relay that carries games through networks that block direct links (schools, strict mobile data) moved to a bigger free plan with a new address. The game now asks the right one, so those players can join again.`,
    ] },
  { pr: 45, date: '2026-11-04', title: 'Aim: the pull-out is a setting', short: 'Aim no longer pulls out of dives on its own unless you ask it to.',
    full: [
      `**Your choice.** Aim's last-moment pull-out from dives became a setting, off by default: hold the circle on the ground and the plane flies into it, as a real pilot would. Landing keeps its own approach.`,
    ] },
  { pr: 44, date: '2026-11-03', title: 'Part limit switch and brisker Aim', short: 'Hosts can lift the 600-part limit; Aim dives at ground targets.',
    full: [
      `**No part limit.** The 600-part limit on a craft in multiplayer is now a room setting the host can turn off: then a craft of up to about 5,000 parts can fly.`,
      `**A quieter server notice.** When the matchmaking server drops, the host is told once, and once when it's back (it used to repeat every two seconds, forever). A live room is never restarted under a new code.`,
      `**Planes.** Aim dives at a circle on the ground, pushes to -3 g, rolls over to a circle well below when that's quicker, and uses a little rudder for fine aim. The stick's pitch and rudder were retuned.`,
    ] },
  { pr: 43, date: '2026-11-03', title: 'Faster rolls', short: 'Planes roll faster, most of all the ones that felt stiff.',
    full: [
      `**Rolls.** The stick's full roll asks more of the ailerons, and a high angle of attack cuts it less. Slow and light planes roll about twice as fast (the Camel reaches 90° of bank in 1.5 s, was 2.6), airliners and bombers 41 → 55°/s, fighters at speed much as before.`,
    ] },
  { pr: 42, date: '2026-11-03', title: 'Autopilot start and UI size', short: 'Planes start on the autopilot again; a UI size for the whole HUD that never overlaps.',
    full: [
      `**Pick how flights start.** New plane flights start on hold again; Settings → Planes start in picks hold, level, heading, Off or Aim.`,
      `**Snappier Aim.** The nose goes onto the circle wherever the plane flies above 300 m, and the camera is a little lazier.`,
      `**UI size.** Scale the whole HUD from 50 to 150%, also in the layout editor, held to what fits: no control ever covers another on a phone.`,
    ] },
  { pr: 41, date: '2026-11-03', title: 'Aim, after the play-test', short: 'One cross where the nose points and the guns hit; a camera that eases after the circle.',
    full: [
      `**One cross.** The HUD in Aim is now just the circle and one cross, where the nose points and where the guns hit.`,
      `**A smoother camera.** The camera eases after the circle instead of snapping to it, never letting the circle past half way to the screen's edge.`,
    ] },
  { pr: 40, date: '2026-11-02', title: 'Mouse aim and new controls', short: 'Aim: fly with the mouse or a finger. A floating stick, touch layout editor and rebindable keys.',
    full: [
      `**Aim.** Move a circle with the mouse or a finger and an instructor flies the nose to it as a pilot would: it banks into turns, follows a target within a degree, holds a low pass, lands on a circle on the runway and steers the take-off roll.`,
      `**Off, as a pilot's law.** The stick asks for g, the plane stays trimmed hands-off and stops rolling when you let go, but it can stall and over-g. Hold pulls its g properly; a g-limiter at 0.9 of the rating. The planes were retuned: 24-29°/s turns, 170-230°/s rolls on the fighters.`,
      `**A floating stick.** On touch the stick comes to your thumb, with a dead zone and a curve. Drag the view to look round; double-tap to centre.`,
      `**Your layout.** A layout editor moves, sizes and fades every touch control, per orientation. On a desktop, key hints replace the touch controls. Every key can be rebound in Settings → Keys.`,
    ] },
  { pr: 39, date: '2026-11-02', title: 'Battlefields', short: 'Villages, woods, walls and rocks that stop everything, the same for everyone.',
    full: [
      `**Solid scenery.** Highland Ridge gets a village, farms, woods, stone walls, boulders and roads, laid out the same for every player. Houses, walls, boulders and containers stop tank shells and every other weapon; buildings, walls and trees block sight.`,
      `**Everything meets them.** Tanks, cars, taxiing planes and helicopters are stopped by buildings and walls; fly a plane into the church and it breaks up.`,
      `**Flattened.** Trees, hedges, fences, bushes, hay bales and poles get knocked over by anything that drives into them, and what falls is shared in a room, even with a late joiner. A tank yard in the sandbox, too.`,
    ] },
  { pr: 38, date: '2026-10-29', title: 'The ground update', short: 'Build your own tanks, SPAA and missile carriers, and fight in Ground Battles.',
    full: [
      `**Armour.** A fifth kind of craft from 71 parts in seven tabs: hulls, turrets, drive, guns, launchers, crew and ammunition, and kit, from WWII to modern. Dial each plate's armour in 5 mm steps; place the crew and ammunition racks yourself. X-ray and armour views show what a shell will meet.`,
      `**Driving.** Tracks skid-steer and turn on the spot; engines rated in kW; soft suspension that squats under power and rocks back when the gun fires; wheels steer like a car's; hulls wade and some swim. Broken tracks drag, tanks roll over and get helped back up, and vehicles ram each other.`,
      `**Aiming and shooting.** Aim where you look and the turret follows at its own pace; a gunner's sight. 37 kinds of round that bounce, overmatch or go through; crews and modules that break, catch fire, cook off and get mended. SPAA, radar and heat-seeking SAMs, wire-guided and top-attack missiles, rocket artillery and smoke.`,
      `**Play.** Highland Ridge in North Scotland, the Tank Range, a Practice Battle against computer tanks, and online Ground Battles over capture zones with tickets, respawns and spotting. Fifteen stock vehicles and the Desert Technical. And a new logo.`,
    ] },
  { pr: 37, date: '2026-10-23', title: 'Missile warnings as parts', short: 'Basic and advanced warning receivers; red markers on missiles in sight.',
    full: [
      `**Warning receivers.** A missile warning now comes from a part: a Basic RWR tells you a missile is coming; an Advanced RWR shows a threat scope with the missile's kind, time to impact and what to do. Without one there's no warning and no automatic flares.`,
      `**Missiles in sight.** Every hostile missile within 4 km in view gets a red MSL marker, RWR or not.`,
      `**Turrets.** Turrets hold their fire at targets on the ground or water. A manned Gun Turret joins the tray.`,
    ] },
  { pr: 36, date: '2026-10-23', title: 'The real-jet update', short: 'Ten look-alike fighters across four generations, and a builder by vehicle and by 3D shape.',
    full: [
      `**Ten jets.** The MyG-21, FS-4, FS-16, MyG-29, FS-15, Sugoi-27, Sugoi-35, FS-22, FS-35 and Sugoi-57, shaped and flying like the real ones under altered names. 96 parts with smoothly lofted bodies, internal missile bays with doors, flat and swivelling thrust-vectoring nozzles, an infrared search ball, and 13 new paints (11 camouflage). All fit a $120k battle.`,
      `**A better builder.** Part tabs by the kind of craft you're building (More for the rest), each jet's parts grouped together, and clashes worked out on the real 3D shapes, with parts sliding in to sit snugly on curved hulls.`,
    ] },
  { pr: 35, date: '2026-10-22', title: 'Battery and chaff', short: 'The same picture with far less work; a Chaff Dispenser and a radar SAM.',
    full: [
      `**Battery.** The game only redraws what changes: still screens, menus and pause cost almost nothing, a 60 fps cap on phones, and the same 3D picture with far less hidden work (an idle 3D hangar does 97% less GPU work). Sound and screen sleep when paused.`,
      `**Chaff.** A Chaff Dispenser part to fool radar missiles, and a radar SAM aboard the frigate.`,
    ] },
  { pr: 34, date: '2026-10-21', title: 'Online through school networks', short: 'A relay for networks that block direct links, and a Test this network button.',
    full: [
      `**Relay.** Networks that block the direct links online play needs (most schools) can now get through a relay server, the same way ordinary websites do.`,
      `**Test this network.** A button on the multiplayer screen checks the matchmaking server, direct links and the relay in about ten seconds, and says in plain words whether online play can work where you are.`,
    ] },
  { pr: 33, date: '2026-10-21', title: 'Joining that works', short: 'Joining survives a host looking away; errors say what went wrong; big craft no longer drop players.',
    full: [
      `**Patient joining.** If the host's phone switches to a chat app to send the code, a joiner waits up to a minute and says what's happening instead of giving up after 15 s.`,
      `**Errors that help.** Each failure says which step failed: a wrong code, a host not answering, or devices that can't reach each other.`,
      `**Big craft.** Craft of about 450 parts or more used to drop the player; big messages now travel in pieces.`,
    ] },
  { pr: 32, date: '2026-10-21', title: 'Wings flutter apart', short: 'Every wing has its own speed limit again, after a warning.',
    full: [
      `**Breaking speeds.** Every wing has its own speed limit, much higher than the old rule: a biplane's around 560 km/h, a swept wing's Mach 1.7, a delta's Mach 2 and up. The warning comes at 90% of it; past the limit the wing flutters and tears off within seconds (at once past 1.3 times). The view shakes, and AI fighters throttle back.`,
    ] },
  { pr: 31, date: '2026-10-21', title: 'A new icon', short: 'A hex nut overbuilt into a craft.',
    full: [
      `**The icon.** A hex nut, the most basic part there is, overbuilt into a craft: swept wings bolted on, engine pods, three main thrusters and an antenna with a red beacon. The nut's bore is the cockpit window.`,
    ] },
  { pr: 30, date: '2026-10-21', title: 'Overbuilt', short: 'The game gets its new name, because it had outgrown rockets.',
    full: [
      `**A new name.** With planes, helicopters, cars, combat and multiplayer, and tanks and ships to come, "Rocket Science Simulator" boxed the game in. "Overbuilt" is what players do with any vehicle: bolt far too much onto it and see what happens.`,
      `**Saves kept.** Every saved design, setting and shared design code carries over.`,
      `**Behind the scenes.** A test suite that proves old designs still fly exactly as before, and a handbook of how everything works.`,
    ] },
  { pr: 29, date: '2026-10-21', title: 'Attach system, part 2', short: 'Attaching, depth and paint in 3D, and in multiplayer.',
    full: [
      `**In 3D.** Attach a part anywhere on a wing or body in the 3D builder; the part it will hang on glows. Pods dropped on a wing hang under it. Pylons reach the part they hang on, and paint reaches every surface.`,
      `**Everywhere.** Depth, attachments and paint fly in the flight view and travel to other players in multiplayer.`,
    ] },
  { pr: 28, date: '2026-10-21', title: 'Attach system', short: 'Part depth, parts that hang on parts, paint, and an optional 2D grid.',
    full: [
      `**Depth.** Every part can sit at its own depth across the craft.`,
      `**Hang anything on anything.** Parts attach to wings, fuselages and other parts: several engines on one wing, extra rockets anywhere.`,
      `**Paint.** Paint any part, or match it to what it hangs on (a stealth fuselage, for one).`,
      `**The grid.** The old 2D grid became an optional mode. Old designs load exactly as before.`,
    ] },
  { pr: 27, date: '2026-10-21', title: 'Plane handling', short: 'Coordinated turns, no fishtailing, no stall-outs in climbs.',
    full: [
      `**Turns that work.** Planes turn coordinated, without the drift and fishtailing that made them hard to point, and no longer stall out in climbs.`,
    ] },
  { pr: 26, date: '2026-10-20', title: 'Multiplayer', short: 'A shared sandbox and battles: 1v1, 2v2, 3v3 and free-for-all.',
    full: [
      `**No server needed.** One player's browser hosts a room and everyone connects directly, with a five-letter room code.`,
      `**Sandbox** for up to five: the normal world, every part, no rules. Fly into a shared sky, shoot each other, respawn.`,
      `**Battles** (1v1, 2v2, 3v3, free-for-all up to six): a timed build on a budget, spawns at airfields or on carriers, an optional test flight, then one life each. Missiles can be beaten with energy, flares, chaff and notching, and a warning receiver tells you one is coming. Spectate once you're down.`,
    ] },
  { pr: 25, date: '2026-10-20', title: 'Aircraft parts update', short: '46 new aircraft parts and five new designs.',
    full: [
      `**46 parts.** A Cockpits tab (tandem trainer, stealth nose, glazed bomber nose, warbird section, helicopter bubble, drone core), a cargo hull, armoured tub, stealth body and radar rotodome; a swing wing whose sweep follows the Mach number, forward-swept, elliptical and biplane wings, a V-tail and more, each with its own behaviour.`,
      `**Five new designs** to fly.`,
    ] },
  { pr: 24, date: '2026-10-20', title: 'The military update', short: 'Weapons, AI targets, damage, and multi-select building.',
    full: [
      `**Weapons.** Guns, cannons and gun pods, rocket pods, heat-seeking and radar missiles, guided air-to-ground missiles, bombs, flares and a smoke generator, plus an afterburning fighter turbofan.`,
      `**Targets.** AI targets and fighters to fight, and damage that breaks parts.`,
      `**Building.** Select several parts (Shift or Ctrl click, a selection box, or the Select button on a phone), move, turn and delete them together; copy and paste between designs. A Military hangar group with the Falcon, Striker and Bomber.`,
    ] },
  { pr: 23, date: '2026-10-20', title: 'Overspeed is a warning only', short: 'Flying too fast warns you but breaks nothing.',
    full: [
      `**Warnings, not breakage.** Past a design's never-exceed speed the HUD still warns, but the wings no longer flutter off. Over-g still breaks them.`,
    ] },
  { pr: 22, date: '2026-10-20', title: 'The old pitch controls back', short: 'The g-limiter that fought the stick is gone.',
    full: [
      `**Control first.** The g-limiter added the day before made planes sluggish and easy to lose. The old pitch controls are back; the warnings and the structure model stay.`,
    ] },
  { pr: 21, date: '2026-10-20', title: 'The flight update', short: 'Wing limits with warnings, smooth streaming, lit clouds, hangar saves, the Faroes and a 3D globe.',
    full: [
      `**Structure.** Every wing has a load limit and a never-exceed speed, with warnings before anything gives.`,
      `**Smooth.** Terrain, scenery and clouds are built a slice per frame, so fast flight no longer stutters.`,
      `**The world.** Lit cumulus clouds, the space centre moved to the Faroe Islands, and a 3D globe map.`,
      `**The hangar.** Save designs to a hangar.`,
    ] },
  { pr: 20, date: '2026-10-20', title: 'Build in 3D', short: 'Build in 3D on phones and desktops; builder fixes and a phone layout.',
    full: [
      `**3D building.** The hangar's 3D view became a full builder, by touch or mouse: swipe a part up from the tray, a ghost shows where it snaps (blue fits, red doesn't), and phones give a little buzz as it snaps on. Drag a part back to the tray to remove it.`,
      `**Phones.** The build screen works on small and landscape phones.`,
    ] },
  { pr: 19, date: '2026-10-20', title: 'A sharper real Earth', short: 'Rivers, lakes, roads, cities and night lights.',
    full: [
      `**The map.** Earth at about 5 km of real ground a sample (was 20 km), with real rivers, lakes, roads, cities, farmland and night lights from space, and a HUD line saying where you are. A bug that made the ground vanish far from the equator is fixed.`,
    ] },
  { pr: 18, date: '2026-10-20', title: 'The real Earth, and silly settings', short: 'The real Earth map, pylons, faster rendering and a secret menu.',
    full: [
      `**The real Earth.** Real heights, coastlines and colours at 1/20 scale: craft land on real continents.`,
      `**Pylons.** Fuselage pods hang on pylons.`,
      `**Secret silly settings.** Tap the Options title seven times for a menu of joke options, including the old crash camera people found funny.`,
    ] },
  { pr: 17, date: '2026-10-19', title: 'The plane overhaul', short: 'Wings through the fuselage, 54 aircraft parts, a new flight model and autopilot.',
    full: [
      `**Building.** Wings and tails mount through the fuselage; pods snap onto wings. 54 aircraft parts in four tabs: cockpits and fuselages, wings, aero engines (props to afterburning jets and ramjets) and gear. The builder shows the centre of lift, stall and lift-off speeds, and warns of tail-heavy designs.`,
      `**Flying.** A new flight model and an autopilot for planes.`,
    ] },
  { pr: 16, date: '2026-10-19', title: 'Full 3D flight', short: 'Depth, banking, part rotation and the sound barrier.',
    full: [
      `**3D.** Craft move and turn in all three dimensions: wings in two halves for ailerons, a tail fin for yaw, front wheels that steer, orbits in any plane. Parts rotate; fast craft break the sound barrier.`,
    ] },
  { pr: 15, date: '2026-10-19', title: 'Updates show at once', short: 'New versions appear on the next load.',
    full: [
      `**No more stale copies.** Returning players saw the old game for several reloads after an update. Now a new version loads at once (mid-flight it just tells you).`,
    ] },
  { pr: 14, date: '2026-10-19', title: '3D, planes, cars and helicopters', short: 'A 3D view with a 2D/3D toggle, and the first planes, cars and helicopters.',
    full: [
      `**3D view.** Switch between the 2D side view and a full 3D world (V): sky and stars, sunsets, planets from space, terrain with ocean, beaches, trees and clouds, the space centre with its runway, shadows, plumes and reentry plasma. Every part got a 3D model.`,
      `**New craft.** Planes, cars and helicopters.`,
    ] },
  { pr: 13, date: '2026-10-16', title: 'The solar system', short: 'The solar system, career mode, 40 parts and reentry heating.',
    full: [
      `**Places to go.** The Sun, Mercury, Venus, Earth and the Moon, Mars and Phobos, Jupiter and Europa, each with its own gravity, terrain and atmosphere. Earth orbits the Sun, so the pad has day and night.`,
      `**40 parts** (was 16): boosters, an aerospike, nuclear and ion engines, heat shields, fins, RCS, rover wheels and more; seven example rockets including a Moon lander and a Mars lander.`,
      `**Career mode** with money, research tiers and 33 missions. Reentry heats the leading part, so lead with a heat shield.`,
    ] },
  { pr: 12, date: '2026-10-16', title: 'Rocket Science Simulator', short: 'The rocket game gets its first name.',
    full: [
      `**Renamed.** Orbit Forge became Rocket Science Simulator. Saved rockets and settings carried over.`,
    ] },
  { pr: 11, date: '2026-10-16', title: 'Orbit Forge', short: 'The rocket game arrives: build on a blueprint, fly to orbit and the Moon.',
    full: [
      `**Where it all began.** A blueprint builder with 16 parts, symmetry, automatic staging and live mass, thrust and Δv; four template rockets.`,
      `**Flight.** Engine gimbal, reaction wheels, drag, parachutes and part breakage; the Earth and the Moon with patched conics, time warp and a map view.`,
      `**Anywhere.** Touch and keyboard controls, installable and playable offline.`,
    ] },
  { pr: 10, date: '2026-10-02', title: 'bot AI overhaul', short: 'Bots that read the map, fight properly, work as a team and buy smart.',
    full: [`Bots analysed each map, saw and heard like players, fought proper gunfights, used team tactics and managed their money.`] },
  { pr: 9, date: '2026-09-27', title: 'map update', short: 'Sirocco, Medina, Stockpile and Reactor, with real textures, props and skies.',
    full: [`Four maps rebuilt with real textures, props and skies.`] },
  { pr: 8, date: '2026-09-26', title: 'better grips', short: 'First-person hands fitted to the real weapon models; a slower knife.',
    full: [`Hands solved against the real weapon meshes, and a slower knife with a new idle.`] },
  { pr: 7, date: '2026-09-26', title: 'real sounds and grenades', short: 'Grip-fitted hands, real knife and molotov models, real sounds, new grenade effects.',
    full: [`Hands that grip each weapon, real knife and molotov models, real recorded sounds and new grenade effects.`] },
  { pr: 6, date: '2026-09-26', title: 'arm fixes', short: 'First-person arm and knife fixes, slower running, teammate name tags.',
    full: [`First-person arms no longer pinched, the knife grip fixed, running slowed, and name tags over teammates.`] },
  { pr: 5, date: '2026-09-26', title: 'weapons and animation', short: 'Real weapon models, first-person arms, motion-captured animation, crouching.',
    full: [`Real weapon models, first-person arms, motion-captured animation, crouching and turning in place.`] },
  { pr: 4, date: '2026-09-25', title: 'character models', short: 'Skinned characters, realistic weapons, ragdoll physics, a grenade buff.',
    full: [`Real skinned character models, realistic weapons, ragdolls that collide with the world, and stronger grenades.`] },
  { pr: 3, date: '2026-09-24', title: 'graphics overhaul', short: 'Lighting, textures, effects and animation.',
    full: [`New lighting, textures, effects and animation throughout.`] },
  { pr: 2, date: '2026-09-24', title: 'online multiplayer', short: 'Play with friends by room code or invite link.',
    full: [`Online play with friends through a room code or an invite link.`] },
  { pr: 1, date: '2026-09-24', title: 'the first update', short: 'Four maps, knife, grenades, skins, friendly fire, custom mode, ragdolls, touch controls.',
    full: [`Four detailed maps, the knife and grenades, skins, friendly fire, a custom mode, ragdolls and touch controls that adapt to the screen.`] },
];

// '2026-12-16' → '16 Dec 2026' (no Date: the day as written, whatever the time zone)
function updateDate(d) {
  const [y, m, day] = String(d).split('-').map(Number);
  return `${day} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`;
}
