'use strict';
// Build screen: drag parts from the tray onto the craft. They attach to whatever they're dropped on (a wing,
// the fuselage, another part), at any depth across it; in 2D a grid can be switched on to snap to.

const TEMPLATES = {
  hopper: {
    name: 'Hopper', kind: 'rocket', tier: 0, blurb: 'A suborbital hop. Fly up, separate, open the parachute.',
    parts: [['hawk', 0, 1], ['tankM', 0, 3], ['separator', 0, 4.25], ['pod', 0, 5.5], ['chute', 0, 6.75]],
  },
  pathfinder: {
    name: 'Pathfinder', kind: 'rocket', tier: 0, blurb: 'Two Hawk stages and basic parts. Enough to reach Earth orbit.',
    parts: [['hawk', 0, 1], ['tankL', 0, 4], ['tankL', 0, 8], ['separator', 0, 10.25], ['hawk', 0, 11.5], ['tankM', 0, 13.5],
      ['pod', 0, 15.5], ['chute', 0, 16.75], ['fin', 1.375, 2.75], ['fin', -1.375, 2.75]],
  },
  orbiter: {
    name: 'Orbiter', kind: 'rocket', tier: 1, blurb: 'Efficient vacuum upper stage. Orbit with fuel to spare.',
    parts: [['hawk', 0, 1], ['tankL', 0, 4], ['tankL', 0, 8], ['separator', 0, 10.25], ['valiant', 0, 11.25],
      ['tankM', 0, 13], ['pod', 0, 15], ['chute', 0, 16.25], ['fin', 1.375, 2.75], ['fin', -1.375, 2.75]],
  },
  probe: {
    name: 'Moon Probe', kind: 'rocket', tier: 1, blurb: 'A light probe on a two-stage booster. Land it gently on the Moon.',
    parts: [['hawk', 0, 1], ['tankL', 0, 4], ['tankM', 0, 7], ['separator', 0, 8.25], ['valiant', 0, 9.25],
      ['tankM', 0, 11], ['separator', 0, 12.25], ['kolibri', 0, 13], ['tankThin', 0, 14.5], ['probe', 0, 16],
      ['leg', 0.75, 14], ['leg', -0.75, 14]],
  },
  lunar: {
    name: 'Lunar Lander', kind: 'rocket', tier: 1, blurb: 'Boosters, a transfer stage, a lander and a shielded capsule. Moon and back.',
    parts: [['hawk', 0, 1], ['tankL', 0, 4], ['tankL', 0, 8], ['separator', 0, 10.25], ['valiant', 0, 11.25],
      ['tankL', 0, 14], ['separator', 0, 16.25], ['valiant', 0, 17.25], ['tankM', 0, 19], ['separator', 0, 20.25],
      ['heatShield', 0, 20.75], ['pod', 0, 22], ['chute', 0, 23.25],
      ['leg', 1.25, 17.5], ['leg', -1.25, 17.5],
      ['sideSep', 1.25, 5], ['tankL', 2.5, 4], ['hawk', 2.5, 1], ['nose', 2.5, 6.75],
      ['sideSep', -1.25, 5], ['tankL', -2.5, 4], ['hawk', -2.5, 1], ['nose', -2.5, 6.75]],
  },
  rover: {
    name: 'Lunar Rover', kind: 'rocket', tier: 3, blurb: 'A rover that flies itself to the Moon, lands on its wheels and drives.',
    parts: [['titan', 0, 1.5], ['tankWideL', 0, 6], ['tankWideL', 0, 12], ['separatorL', 0, 15.25], ['valiant', 0, 16.25], ['tankL', 0, 19],
      ['separatorL', 0, 21.25], ['kolibri', 0.5, 22], ['kolibri', -0.5, 22], ['wheel', 1.75, 22], ['wheel', -1.75, 22],
      ['tankWide', 0, 24], ['probeL', 0, 25.875]],
  },
  ares: {
    name: 'Ares Mars Lander', kind: 'rocket', tier: 3, blurb: 'Titan and Thunder boosters, a nuclear transfer stage and a shielded Mars lander.',
    parts: [['titan', 0, 1.5], ['tankWideL', 0, 6], ['tankWideL', 0, 12], ['adapterL', 0, 15.5], ['separator', 0, 16.25],
      ['prometheus', 0, 18], ['tankXL', 0, 22.5], ['separator', 0, 25.75], ['heatShield', 0, 26.25], ['separator', 0, 26.75],
      ['spire', 0, 27.75], ['tankM', 0, 29.5], ['probeL', 0, 30.875], ['chuteL', 0, 31.5],
      ['leg', 1.25, 28.5], ['leg', -1.25, 28.5],
      ['sideSep', 1.75, 5], ['thunder', 2.75, 4], ['noseS', 2.75, 8.5],
      ['sideSep', -1.75, 5], ['thunder', -2.75, 4], ['noseS', -2.75, 8.5]],
  },
  // Planes are built nose-right: the stack runs along +y and the landing gear sits on the +x side.
  // Wings and tail surfaces go through the fuselage; pods and drop tanks hang from a wing. A part may
  // carry [type, x, y, rot, {z, skin, att}] (att: the index of the part it is attached to); paint gives
  // parts of a type a skin.
  skylark: {
    name: 'Skylark', kind: 'plane', tier: 0, blurb: 'A forgiving high-wing trainer. Full throttle, then pull back gently at about 130 km/h.',
    parts: [['skAft', -0.28, 1.8], ['skCab', -0.25, 4.925, 0, { att: 0 }], ['skCowl', -0.05, 6.775, 0, { att: 1 }], ['skProp', 0, 7.675, 0, { att: 2 }],
      ['skWing', -1.3, 4.35, 0, { att: 1 }], ['skTail', -0.42, 0.6, 0, { att: 0 }], ['skFin', -1.28, 1.05, 0, { att: 0 }], ['skMain', 1.175, 4.2, 0, { att: 1 }], ['skNose', 1.12, 6.6, 0, { att: 2 }],
      ['skStrut', -0.375, 4.3, 0, { att: 4 }]],
    paint: { skAft: 'white', skCab: 'white', skCowl: 'white', skWing: 'white', skTail: 'white', skFin: 'blue', skProp: 'white' },
  },
  bushhopper: {
    name: 'Bushhopper', kind: 'plane', tier: 0, blurb: 'A light taildragger: slow, gentle and short on the runway. Raise the tail, then lift off.',
    parts: [['bhAft', -0.175, 2.75], ['bhCab', -0.19, 6.45, 0, { att: 0 }], ['bhCowl', -0.035, 7.9, 0, { att: 1 }], ['bhProp', 0, 8.75, 0, { att: 2 }],
      ['bhWing', -1.15, 5.69, 0, { att: 1 }], ['bhTail', -0.2, 0.55, 0, { att: 0 }], ['bhFin', -0.9, 0.65, 0, { att: 0 }], ['bhGear', 1.0, 6.9, 0, { att: 1 }], ['tailWheel', 0.25, 0.3, 0, { att: 0 }],
      ['bhStrut', -0.4, 5.6, 0, { att: 4 }]],
    paint: { bhAft: 'yellow', bhCab: 'yellow', bhCowl: 'yellow', bhWing: 'yellow', bhTail: 'yellow', bhFin: 'yellow', bhProp: 'yellow' },
  },
  barnstormer: {
    name: 'Barnstormer', kind: 'plane', tier: 1, blurb: 'A biplane with a big radial engine. Torquey, draggy and loads of fun to throw around.',
    parts: [['bsAft', -0.175, 2.0], ['bsPit', -0.15, 5.175, 0, { att: 0 }], ['bsProp', 0, 7.3, 0, { att: 1 }],
      ['bsWingTop', -1.2, 4.25, 0, { att: 9 }], ['bsWingLow', 0.95, 3.75, 0, { att: 1 }], ['bsTail', -0.25, 0.6, 0, { att: 0 }], ['bsFin', -1.1, 0.75, 0, { att: 0 }],
      ['bsGear', 1.3, 5.6, 0, { att: 1 }], ['mstTailWheel', 0.38, 0.35, 0, { att: 0 }], ['bsCabane', -0.815, 4.47, 0, { att: 1 }], ['bsStruts', 0.125, 4.02, 0, { att: 4 }]],
    paint: { bsAft: 'blue', bsPit: 'blue', bsWingTop: 'yellow', bsWingLow: 'yellow', bsTail: 'yellow', bsFin: 'blue', bsStruts: 'yellow' },
  },
  hornet: {
    name: 'Hornet', kind: 'plane', tier: 2, blurb: 'A turbojet fighter with swept wings. Fast enough to break the sound barrier.',
    parts: [['jet', 0, 1.5], ['hnAft', -0.11, 5.2, 0, { att: 0 }], ['hnNose', -0.256, 9.3, 0, { att: 1 }], ['hnWing', 0.2, 5.3, 0, { att: 1 }], ['hnTail', 0.25, 1.2, 0, { att: 0 }],
      ['hnFin', -1.45, 1.6, 0, { att: 0 }], ['gearR', 1.7, 4.4, 0, { att: 1 }], ['gearR', 1.5, 8.6, 0, { att: 2 }], ['airbrake', -1.185, 5.6, 0, { att: 1 }]],
    paint: { jet: 'metal', hnAft: 'metal', hnNose: 'metal', hnWing: 'metal', hnTail: 'metal', hnFin: 'metal' },
  },
  viper: {
    name: 'Viper', kind: 'plane', tier: 3, blurb: 'Delta-wing interceptor with an afterburner (full throttle) and canards. Mach 2, if you dare.',
    parts: [['jetAB', 0, 2], ['vpAft', 0.163, 6, 0, { att: 0 }], ['vpMid', 0.19, 9, 0, { att: 1 }], ['vpNose', -0.33, 12.1, 0, { att: 2 }], ['vpWing', 0.4, 5.8, 0, { att: 1 }],
      ['vpCanard', 0, 10.4, 0, { att: 3 }], ['vpFin', -1.55, 2.2, 0, { att: 0 }], ['gearR', 1.7, 5.2, 0, { att: 1 }], ['gearR', 1.5, 11.3, 0, { att: 3 }]],
    paint: { jetAB: 'grey', vpAft: 'grey', vpMid: 'grey', vpNose: 'grey', vpWing: 'grey', vpCanard: 'grey', vpFin: 'grey' },
  },
  falcon: {
    name: 'Falcon', kind: 'plane', tier: 3, military: true, blurb: 'Air-superiority fighter: cannon, heat seekers and radar missiles, a fighter turbofan with afterburner. Hold V to fire, Tab to change weapon.',
    parts: [['jetF', 0, 2.2], ['vpAft', 0.163, 6, 0, { att: 0 }], ['vpMid', 0.19, 9, 0, { att: 1 }], ['vpNose', -0.33, 12.1, 0, { att: 2 }], ['vpWing', 0.4, 5.8, 0, { att: 1 }],
      ['vpCanard', 0, 10.4, 0, { att: 3 }], ['vpFin', -1.55, 2.2, 0, { att: 0 }], ['gearR', 1.7, 5.2, 0, { att: 1 }], ['gearR', 1.5, 11.3, 0, { att: 3 }],
      ['cannon', -1.045, 8.6, 0, { att: 2 }], ['aam', 0.75, 4.6], ['radarMissiles', 0.75, 8.1], ['flares', -0.99, 4.3, 0, { att: 1 }], ['chaff', -1.01, 5.3, 0, { att: 1 }], ['rwr', -1.12, 6.5, 0, { att: 1 }], ['radarPD', -0.034, 12.985, 0, { att: 3 }]],
    paint: { jetF: 'grey', vpAft: 'grey', vpMid: 'grey', vpNose: 'grey', vpWing: 'grey', vpCanard: 'grey', vpFin: 'grey' },
  },
  striker: {
    name: 'Striker', kind: 'plane', tier: 2, military: true, blurb: 'Ground-attack jet with a cannon, rocket pods and bombs. The bombsight shows where the bombs will fall.',
    parts: [['jet', 0, 1.5], ['hnAft', -0.11, 5.2, 0, { att: 0 }], ['hnNose', -0.256, 9.3, 0, { att: 1 }], ['hnWing', 0.2, 5.3, 0, { att: 1 }], ['hnTail', 0.25, 1.2, 0, { att: 0 }],
      ['hnFin', -1.45, 1.6, 0, { att: 0 }], ['gearR', 1.7, 4.4, 0, { att: 1 }], ['gearR', 1.5, 8.6, 0, { att: 2 }], ['airbrake', -1.185, 5.6, 0, { att: 1 }],
      ['cannon', 1.09, 6.94, 0, { att: 1 }], ['rocketPods', 0.75, 4.3], ['bombs', 0.75, 6.6], ['chaff', -1.125, 3.55, 0, { att: 1 }], ['rwr', -1.12, 4.45, 0, { att: 1 }]],
    paint: { jet: 'olive', hnAft: 'olive', hnNose: 'olive', hnWing: 'olive', hnTail: 'olive', hnFin: 'olive' },
  },
  bomber: {
    name: 'Stratobomber', kind: 'plane', tier: 3, military: true, blurb: 'A heavy jet bomber: a 1-tonne bomb under the belly, a pair of 250 kg bombs under the wings, and a turret on top that guards it by itself.',
    parts: [['bmAft', 0, 2.25], ['bmBody', 0, 7.5, 0, { att: 0 }], ['bmFwd', 0, 13.5, 0, { att: 1 }], ['bmNose', -0.293, 18.2, 0, { att: 2 }],
      ['bmWing', 0.9, 11.6, 0, { att: 2 }], ['fanPods', 1.8, 12.4, 0, { att: 4 }], ['jbTail', -0.9, 1.6, 0, { att: 0 }], ['jbFin', -2.4, 1.9, 0, { att: 0 }],
      ['gearL', 2.5, 9.6, 0, { att: 1 }], ['gear', 2.2, 17.2, 0, { att: 2 }], ['bombL', 1.83, 6, 0, { att: 1 }], ['bombs', 1.4, 9.2], ['turretL', -1.98, 13.5, 0, { att: 2 }], ['rwr', -1.4, 9.0, 0, { att: 1 }]],
    paint: { bmAft: 'light', bmBody: 'light', bmFwd: 'light', bmNose: 'light', bmWing: 'light', fanPods: 'light', jbTail: 'light', jbFin: 'light' },
  },
  mustang: {
    name: 'Mustang', kind: 'plane', tier: 1, military: true, blurb: 'A WWII-style fighter: a V12 behind a pointed spinner, an elliptical wing, a gun on the cowling and pods on the wings. A taildragger: raise the tail, then lift off.',
    parts: [['mstAft', 0.273, 2.2], ['mstPit', -0.035, 5.7, 0, { att: 0 }], ['mstCowl', 0.095, 8.1, 0, { att: 1 }], ['mstProp', 0, 9.7, 0, { att: 2 }],
      ['mstWing', 0.6, 5.74, 0, { att: 1 }], ['mstTail', -0.15, 0.65, 0, { att: 0 }], ['mstFin', -1.165, 1.25, 0, { att: 0 }], ['mstGear', 1.6, 7.0, 0, { att: 4 }],
      ['mstTailWheel', 0.85, 0.35, 0, { att: 0 }], ['mstGuns', 0.6, 5.97, 0, { att: 4 }]],
    paint: { mstAft: 'metal', mstPit: 'metal', mstCowl: 'metal', mstWing: 'metal', mstTail: 'metal', mstFin: 'metal', mstProp: 'metal' },
  },
  camel: {
    name: 'Camel', kind: 'plane', tier: 0, military: true, blurb: 'A WWI-style biplane with a gun firing through the propeller. Slow, light and astonishingly nimble: it loops in its own length.',
    parts: [['camAft', -0.008, 1.7], ['camPit', -0.12, 4.5, 0, { att: 0 }], ['camCowl', 0.005, 6.075, 0, { att: 1 }], ['camProp', 0, 6.9, 0, { att: 2 }],
      ['camWing', -0.3, 4.71, 0, { att: 1 }], ['camTail', -0.12, 0.6, 0, { att: 0 }], ['camFin', -0.9, 0.75, 0, { att: 0 }], ['camGear', 1.0, 5.3, 0, { att: 1 }], ['tailWheel', 0.395, 0.35, 0, { att: 0 }],
      ['gun', -1.01, 5.3, 0, { att: 1 }]],
    paint: { camAft: 'olive', camPit: 'olive', camCowl: 'metal', camWing: 'olive', camTail: 'olive', camFin: 'olive' },
  },
  kestrel: {
    name: 'Kestrel', kind: 'plane', tier: 3, military: true, blurb: 'A swing-wing interceptor: the wings spread for take-off and landing and fold back by themselves as it speeds up. Tandem cockpit, cannon and radar missiles.',
    parts: [['jetF', 0, 2.2], ['ksAft', 0.05, 5.75, 0, { att: 0 }], ['ksMid', 0.03, 9.5, 0, { att: 1 }], ['ksNose', -0.27, 14.1, 0, { att: 2 }], ['ksWing', 0.2, 7.5, 0, { att: 2 }],
      ['ksTail', 0.25, 1.2, 0, { att: 0 }], ['ksFin', -1.55, 2.2, 0, { att: 0 }], ['gearR', 1.7, 6.2, 0, { att: 1 }], ['gearR', 1.55, 12.8, 0, { att: 3 }],
      ['cannon', -0.94, 9.5, 0, { att: 2 }], ['radarMissiles', 0.45, 7.6], ['flares', -0.85, 5.3, 0, { att: 1 }], ['chaff', -0.86, 6.3, 0, { att: 1 }], ['rwr', -0.92, 2.65, 0, { att: 0 }], ['radarPulse', -0.02, 15.51, 0, { att: 3 }]],
    paint: { jetF: 'light', ksAft: 'light', ksMid: 'light', ksNose: 'light', ksWing: 'light', ksTail: 'light', ksFin: 'light' },
  },
  spectre: {
    name: 'Spectre', kind: 'plane', tier: 4, military: true, blurb: 'A stealth striker: faceted nose and body, a V-tail and four bombs in an internal bay. Hostile radars and fighters spot it far later (watch ◈ on the weapon box). No radar: it stays silent.',
    parts: [['jetF', 0, 2.2], ['spBay', -0.09, 6, 0, { att: 0 }], ['spBody', -0.115, 10.5, 0, { att: 1 }], ['spNose', -0.25, 15.3, 0, { att: 2 }], ['spWing', 0.4, 9.6, 0, { att: 2 }],
      ['vtailV', -0.3, 1.5, 0, { att: 0 }], ['gearR', 1.7, 6.4, 0, { att: 1 }], ['gearR', 1.7, 13.6, 0, { att: 3 }], ['chaff', 1.0, 3.0, 0, { att: 0 }], ['rwr', -0.92, 2.9, 0, { att: 0, skin: 'stealth' }]],
    paint: { spWing: 'stealth', vtailV: 'stealth', jetF: 'stealth', spBay: 'stealth', spBody: 'stealth', spNose: 'stealth' },
  },
  jumbo: {
    name: 'Jumbo', kind: 'plane', tier: 2, blurb: 'A wide-body airliner on two turbofans. Long take-off roll: use half flaps (F) and rotate gently.',
    parts: [['jbAft', -0.05, 2.25], ['jbBody', 0, 7.5, 0, { att: 0 }], ['jbFwd', 0, 13.5, 0, { att: 1 }], ['jbNose', 0, 18.2, 0, { att: 2 }],
      ['jbWing', 0.9, 11.6, 0, { att: 2 }], ['fanPods', 1.8, 12.4, 0, { att: 4 }], ['jbTail', -0.9, 1.6, 0, { att: 0 }], ['jbFin', -2.4, 1.9, 0, { att: 0 }],
      ['gearL', 2.5, 9.6, 0, { att: 1 }], ['gear', 2.2, 17.2, 0, { att: 2 }]],
    paint: { jbFin: 'blue' },
  },
  albatross: {
    name: 'Albatross', kind: 'plane', tier: 0, blurb: 'A glider with a JATO rocket to get it up. Once the rocket burns out, ride the long slow glide home.',
    parts: [['alAft', -0.03, 2.3], ['alPod', -0.115, 6.6, 0, { att: 0 }], ['alWing', -0.6, 4.4, 0, { att: 1 }],
      ['alTail', -1.48, 0.9, 0, { att: 4 }], ['alFin', -0.865, 0.7, 0, { att: 0 }], ['jato', 0.735, 4.9, 0, { att: 1 }], ['alGear', 0.7, 6.3, 0, { att: 1 }], ['tailWheel', 0.295, 0.4, 0, { att: 0 }]],
    paint: { alAft: 'white', alPod: 'white', alWing: 'white', alTail: 'white', alFin: 'white' },
  },
  seagull: {
    name: 'Seagull', kind: 'plane', tier: 1, blurb: 'A floatplane. It starts on the water in the bay west of the island: full throttle and lift off the waves.',
    parts: [['skAft', -0.28, 1.8], ['skCab', -0.25, 4.925, 0, { att: 0 }], ['skCowl', -0.05, 6.775, 0, { att: 1 }], ['skProp', 0, 7.675, 0, { att: 2 }],
      ['skWing', -1.3, 4.35, 0, { att: 1 }], ['skTail', -0.42, 0.6, 0, { att: 0 }], ['skFin', -1.28, 1.05, 0, { att: 0 }], ['floats', 1.5, 4.3, 0, { att: 1 }],
      ['skStrut', -0.375, 4.3, 0, { att: 4 }]],
    paint: { skAft: 'white', skCab: 'white', skCowl: 'white', skWing: 'white', skTail: 'white', skFin: 'red', skProp: 'white', floats: 'red' },
  },
  buggy: {
    name: 'Dune Buggy', kind: 'car', tier: 0, blurb: 'Drive with W/S, steer with A/D. Down the runway, along the headland road, or off across the islands.',
    parts: [['chassis', 0, 1.25], ['cab', -0.4, 2.25], ['carWheel', 1.4, 0.4], ['carWheel', -1.4, 0.4]],
  },
  dragonfly: {
    name: 'Dragonfly', kind: 'heli', tier: 1, blurb: 'A light helicopter. Raise the throttle until it lifts, then tilt to fly.',
    parts: [['cab', 0, 1.75], ['tankS', 0, 3], ['rotor', -0.7, 4.1], ['chassis', -3.2, 2.05], ['tailRotor', -4.6, 1],
      ['carWheel', 0.9, 0.4], ['carWheel', -0.9, 0.4]],
  },
  hummingbird: {
    name: 'Hummingbird', kind: 'heli', tier: 1, blurb: 'A bubble-canopy helicopter on skids, with a slim tail boom. Lift gently: skids slide rather than roll.',
    parts: [['cockpitHeli', 0, 1.7], ['tankS', 0, 3.4], ['rotor', -0.4, 4.5], ['tailBoom', -3.7, 1.2, 1], ['tailRotor', -5.6, 2.35], ['skids', 0, -0.1, 3]],
  },
  // The look-alike jets, by generation, at the real aircraft's size and weight (lightly loaded). They use the attach
  // system: [type, x, y, rot, {z, att}], att the index of the part it hangs on, counted from 0 down the list (a stack
  // along the centre line needs none).
  myg21: {
    name: 'MyG-21', kind: 'plane', tier: 2, military: true,
    blurb: '3rd-gen interceptor: a tailed delta with a shock cone in its nose, one thirsty afterburning turbojet, a cannon and two heat seekers. Mach 2 up high; half flaps (F) for take-off.',
    parts: [['ruNose21', -0.165, 11.95], ['ruBody21', -0.165, 6.3], ['ruR25', 0, 1.6], ['ruWing21', 0.12, 6.45, 0, { att: 1 }], ['ruTail21', 0.18, 1.6, 0, { att: 2 }],
      ['ruFin21', -1.65, 2.95, 0, { att: 1 }], ['ruVentral21', 0.7, 2.15, 0, { att: 2 }], ['ruGearNose', 1.01, 11.3, 0, { att: 0 }], ['ruGearMain', 0.8, 6.15, 0, { z: 1.35, att: 3 }],
      ['cannon', 0.87, 7.6, 0, { att: 1 }], ['ruAAM21', 0.39, 4.9, 0, { att: 3 }], ['rwr', -1.01, 7.2, 0, { att: 1, skin: 'ruFrontline' }], ['radarRanging', 0, 13.985, 0, { att: 0 }]],
    paint: { ruNose21: 'ruFrontline', ruBody21: 'ruFrontline', ruR25: 'ruFrontline', ruWing21: 'ruFrontline', ruTail21: 'ruFrontline', ruFin21: 'ruFrontline', ruVentral21: 'ruFrontline' },
  },
  fs4: {
    name: 'FS-4', kind: 'plane', tier: 3, military: true, blurb: '3rd-generation heavy fighter: two big turbojets, a tandem cockpit, splitter-plate intakes, dog-tooth wings with upturned tips and a drooping tailplane. Radar missiles, heat seekers, a pair of bombs, a chin gun. Mach 2 up high.',
    parts: [
      ['us4f4Engines', 0, 2.75],
      ['us4f4Body', -0.11, 8.05],
      ['us4f4Nose', -0.27, 14.9],
      ['us4f4Intakes', 0, 9.4, 0, { z: 1.15, att: 1 }],
      ['us4f4Wing', 0.35, 8.95],
      ['us4f4Fin', -1.665, 3.075],
      ['us4f4Stab', -0.42, 1.87],
      ['us4LegL', 1.555, 14.3, 0, { att: 2 }],
      ['us4LegL', 1.385, 7.3, 0, { z: -2.73, att: 4 }],
      ['us4LegL', 1.385, 7.3, 0, { z: 2.73, att: 4 }],
      ['us4f4Gun', 0.6, 16.475, 0, { att: 2 }],
      ['radarMissiles', 1.15, 10.6, 0, { z: 0.95, att: 1 }],
      ['radarMissiles', 1.15, 5.9, 0, { z: 0.95, att: 1 }],
      ['aam', 0.745, 9.4, 0, { z: 2.2, att: 4 }],
      ['aam', 0.735, 9.4, 0, { z: 2.7, att: 4 }],
      ['bombs', 0.745, 6, 0, { z: 4.3, att: 4 }],
      ['flares', 1.1, 6, 0, { att: 1 }],
      ['chaff', 1.1, 7, 0, { att: 1 }], ['rwr', -1.13, 8.0, 0, { att: 1, skin: 'us4sea' }], ['radarPulse', -0.019, 17.95, 0, { att: 2 }]],
    paint: { us4f4Engines: 'us4sea', us4f4Body: 'us4sea', us4f4Nose: 'us4sea', us4f4Intakes: 'us4sea', us4f4Wing: 'us4sea', us4f4Stab: 'us4sea', us4f4Fin: 'us4sea', us4f4Gun: 'us4sea' },
  },
  fs16: {
    name: 'FS-16', kind: 'plane', tier: 3, military: true, blurb: '4th-generation multirole fighter: blended body, chin intake, bubble canopy, one big afterburning turbofan. A 20 mm cannon, heat seekers on the wingtips, radar missiles, flares and chaff. Mach 2 up high.',
    parts: [
      ['us4f16Engine', -0.07, 1.7],
      ['us4f16Body', -0.215, 6.2],
      ['us4f16Nose', -0.43, 12.25],
      ['us4f16Intake', 0.92, 8.5, 0, { att: 1 }],
      ['us4f16Wing', 0.05, 6.16],
      ['us4f16Lerx', 0.05, 11.48],
      ['us4f16Fin', -1.9, 3.35],
      ['us4f16Stab', 0.04, 1.72],
      ['us4f16Ventral', 0.8, 2.2, 0, { att: 0 }],
      ['us4LegS', 1.615, 9.6, 0, { att: 3 }],
      ['gearR', 1.3, 5.3, 0, { att: 1 }],
      ['us4Vulcan', -0.25, 9.8, 0, { z: -0.42, att: 2 }],
      ['aam', 0, 4.6, 0, { z: 4.85, att: 4 }],
      ['radarMissiles', 0.38, 4.9, 0, { z: 3.55, att: 4 }],
      ['flares', 0.82, 3, 0, { att: 1 }],
      ['chaff', 0.82, 4.1, 0, { att: 1 }], ['rwrPlus', -1.065, 6.55, 0, { att: 1, skin: 'us4viper' }], ['radarPD', -0.076, 13.345, 0, { att: 2 }]],
    paint: { us4f16Engine: 'us4viper', us4f16Body: 'us4viper', us4f16Nose: 'us4viper', us4f16Intake: 'us4viper', us4f16Wing: 'us4viper', us4f16Lerx: 'us4viper', us4f16Fin: 'us4viper', us4f16Stab: 'us4viper', us4f16Ventral: 'us4viper' },
  },
  myg29: {
    name: 'MyG-29', kind: 'plane', tier: 3, military: true,
    blurb: '4th-gen light fighter: twin engines far apart with a lifting tunnel between them, an IRST ball, cannon, heat seekers and radar missiles. Nimble, and Mach 2 up high.',
    parts: [['ruNose29', -0.1, 13.65], ['ruIRST', -1.03, 13.6, 0, { z: 0.22, att: 0 }], ['ruBody29', -0.275, 6.7], ['ruNacelle29', 0.875, 6.4, 0, { att: 2 }],
      ['ruRD33', 0.875, 1.7, 0, { att: 3 }], ['ruBeaver29', 0.27, 1.5], ['ruBoom29', 0.45, 3.05, 0, { att: 3 }], ['ruFins29', -0.89, 2.9, 0, { att: 6 }],
      ['ruWing29', 0.15, 8.075, 0, { att: 2 }], ['ruTail29', 0.45, 2.2, 0, { att: 6 }], ['ruGearNose2', 1.65, 13.0, 0, { att: 0 }], ['ruGearMain', 2.05, 6.45, 0, { z: 1.45, att: 3 }],
      ['cannon', 0.05, 10.2, 0, { z: -1.35, att: 2 }], ['radarMissiles', 0.546, 5.8, 0, { z: 2.7, att: 8 }], ['aam', 0.508, 5.4, 0, { z: 3.7, att: 8 }],
      ['aam', 0.495, 5.0, 0, { z: 4.6, att: 8 }], ['flares', 0.62, 1.95, 0, { att: 5 }], ['chaff', 0.62, 1.0, 0, { att: 5 }], ['rwrPlus', -0.925, 7.4, 0, { att: 2, skin: 'ruFulcrum' }], ['radarPD', -0.012, 15.305, 0, { att: 0 }]],
    paint: { ruNose29: 'ruFulcrum', ruIRST: 'ruFulcrum', ruBody29: 'ruFulcrum', ruNacelle29: 'ruFulcrum', ruBeaver29: 'ruFulcrum', ruBoom29: 'ruFulcrum', ruFins29: 'ruFulcrum',
      ruWing29: 'ruFulcrum', ruTail29: 'ruFulcrum' },
  },
  fs15: {
    name: 'FS-15', kind: 'plane', tier: 4, military: true, blurb: '4th-generation air-superiority fighter: a wide twin-engine body with box intakes, a big wing, twin tails. A 20 mm cannon, four radar missiles, four heat seekers, flares and chaff. Mach 2.3 up high, and it climbs hard.',
    parts: [
      ['us4f15Engines', -0.035, 2],
      ['us4f15Body', -0.135, 7.8],
      ['us4f15Nose', -0.35, 15.5],
      ['us4f15Intakes', -0.02, 8.9, 0, { att: 1 }],
      ['us4f15Wing', -0.72, 7.95],
      ['us4f15Tails', -2.17, 3.55, 0, { att: 0 }],
      ['us4f15Stab', -0.4, 3.09],
      ['us4LegL', 1.305, 15.3, 0, { att: 2 }],
      ['us4LegM', 1.53, 7, 0, { z: -1.1, att: 3 }],
      ['us4LegM', 1.53, 7, 0, { z: 1.1, att: 3 }],
      ['us4Vulcan', -0.55, 9.4, 0, { z: 1.15, att: 3 }],
      ['radarMissiles', 1.13, 11.4, 0, { z: 1.55, att: 3 }],
      ['radarMissiles', 1.13, 6.6, 0, { z: 1.55, att: 3 }],
      ['aam', -0.34, 6.9, 0, { z: 3, att: 4 }],
      ['aam', -0.34, 6.75, 0, { z: 3.55, att: 4 }],
      ['flares', 1.07, 4.6, 0, { att: 1 }],
      ['chaff', 1.07, 5.6, 0, { att: 1 }], ['rwrPlus', -1.07, 6.15, 0, { att: 1, skin: 'us4eagle' }], ['radarPD', -0.051, 17.985, 0, { att: 2 }]],
    paint: { us4f15Engines: 'us4eagle', us4f15Body: 'us4eagle', us4f15Nose: 'us4eagle', us4f15Intakes: 'us4eagle', us4f15Wing: 'us4eagle', us4f15Tails: 'us4eagle', us4f15Stab: 'us4eagle' },
  },
  sugoi27: {
    name: 'Sugoi-27', kind: 'plane', tier: 3, military: true,
    blurb: '4th-gen heavy air-superiority fighter: a huge curved LERX, twin engines with a tunnel between them, a tail stinger and eight missiles. Mach 2 up high.',
    parts: [['ruNose27', -0.1, 17.75], ['ruIRST', -1.13, 17.7, 0, { z: 0.25, att: 0 }], ['ruBody27', -0.3, 8.6], ['ruNacelle27', 1.025, 8.6, 0, { att: 2 }],
      ['ruAL31', 0.95, 2.45, 0, { att: 3 }], ['ruStinger27', 0.525, 1.8], ['ruBoom27', 0.505, 3.9, 0, { att: 3 }], ['ruFins27', -1.185, 3.6, 0, { att: 6 }],
      ['ruVentral27', 1.05, 4.0, 0, { att: 6 }], ['ruWing27', 0.2, 11.025, 0, { att: 2 }], ['ruTail27', 0.505, 2.5, 0, { att: 6 }],
      ['ruGearNoseL', 2.025, 15.0, 0, { att: 0 }], ['ruGearMainL', 2.5, 9.0, 0, { att: 3 }],
      ['cannon', 0.1, 13.0, 0, { z: 1.55, att: 2 }], ['radarMissiles', 1.95, 8.6, 0, { z: 1.3, att: 3 }], ['radarMissiles', 0.63, 7.8, 0, { z: 4.0, att: 9 }],
      ['aam', 0.58, 6.9, 0, { z: 5.6, att: 9 }], ['aam', 0.565, 6.2, 0, { z: 6.95, att: 9 }], ['flares', 1.1, 1.95, 0, { att: 5 }], ['chaff', 1.1, 1.0, 0, { att: 5 }], ['rwrPlus', -1.045, 8.5, 0, { att: 2, skin: 'ruFlanker' }], ['radarPD', -0.038, 20.345, 0, { att: 0 }]],
    paint: { ruNose27: 'ruFlanker', ruIRST: 'ruFlanker', ruBody27: 'ruFlanker', ruNacelle27: 'ruFlanker', ruStinger27: 'ruFlanker', ruBoom27: 'ruFlanker', ruFins27: 'ruFlanker',
      ruVentral27: 'ruFlanker', ruWing27: 'ruFlanker', ruTail27: 'ruFlanker' },
  },
  sugoi35: {
    name: 'Sugoi-35', kind: 'plane', tier: 4, military: true,
    blurb: '4.5-gen super-manoeuvrable fighter: the Sugoi-27’s airframe, a PESA radar and engines whose nozzles swivel with the stick, so it turns even when the wings have stalled. A longer-ranged radar and eight missiles.',
    parts: [['ruNose35', -0.1, 17.75], ['ruIRST', -1.13, 17.7, 0, { z: 0.3, att: 0 }], ['ruBody27', -0.3, 8.6], ['ruNacelle27', 1.025, 8.6, 0, { att: 2 }],
      ['ruAL41', 0.95, 2.35, 0, { att: 3 }], ['ruStinger35', 0.53, 1.8], ['ruBoom27', 0.505, 3.9, 0, { att: 3 }], ['ruFins27', -1.185, 3.6, 0, { att: 6 }],
      ['ruVentral27', 1.05, 4.0, 0, { att: 6 }], ['ruWing27', 0.2, 11.025, 0, { att: 2 }], ['ruTail27', 0.505, 2.5, 0, { att: 6 }],
      ['ruGearNoseL', 2.025, 15.0, 0, { att: 0 }], ['ruGearMainL', 2.5, 9.0, 0, { att: 3 }],
      ['cannon', 0.1, 13.0, 0, { z: 1.55, att: 2 }], ['radarMissiles', 1.95, 8.6, 0, { z: 1.3, att: 3 }], 
      ['radarMissiles', 0.617, 7.25, 0, { z: 4.7, att: 9 }], ['aam', 0.58, 6.6, 0, { z: 5.9, att: 9 }], ['aam', 0.565, 6.2, 0, { z: 6.95, att: 9 }],
      ['flares', 1.13, 1.95, 0, { att: 5 }], ['chaff', 1.13, 1.0, 0, { att: 5 }], ['rwrPlus', -1.045, 8.5, 0, { att: 2, skin: 'ruSplinter' }], ['radarPESA', -0.048, 20.125, 0, { att: 0 }]],
    paint: { ruNose35: 'ruSplinter', ruIRST: 'ruSplinter', ruBody27: 'ruSplinter', ruNacelle27: 'ruSplinter', ruStinger35: 'ruSplinter', ruBoom27: 'ruSplinter', ruFins27: 'ruSplinter',
      ruVentral27: 'ruSplinter', ruWing27: 'ruSplinter', ruTail27: 'ruSplinter' },
  },
  fs22: {
    name: 'FS-22', kind: 'plane', tier: 4, military: true,
    blurb: '5th-generation air-superiority fighter: stealthy, it cruises past Mach 1.5 without the afterburner and pitches on flat vectoring nozzles. Six radar missiles and two heat seekers hide in its bays; the doors open only to fire.',
    parts: [['us5Nose22', 0, 16.1], ['us5Intake22', 0, 11.1], ['us5Bay22', 0, 7.0], ['us5Aft22', 0, 4.1],
      ['us5Eng22', 0, 1.55, 0, { z: 0.86, att: 3 }], ['us5Eng22', 0, 1.55, 0, { z: -0.86, att: 3 }],
      ['us5Wing22', -0.05, 7.68], ['us5Tail22', 0.35, 2.66], ['us5Fins22', -1.42, 4.3, 0, { att: 3 }],
      ['us5GearN', 1.55, 13.7, 0, { att: 0 }], ['us5GearM', 1.55, 7.4, 0, { att: 2 }], ['us5Gun', -0.25, 9.6, 0, { z: 2.555, att: 1 }],
      ['flares', -1.059, 4.6, 0, { att: 3 }], ['chaff', -0.995, 3.6, 0, { att: 3 }], ['rwrPlus', -1.025, 10.5, 0, { att: 1, skin: 'raptor' }], ['radarAESA', 0.056, 16.955, 0, { att: 0 }]],
  },
  fs35: {
    name: 'FS-35', kind: 'plane', tier: 4, military: true,
    blurb: '5th-generation stealth multirole fighter: one huge engine, bump intakes and a bulged canopy, four radar missiles in its belly bays and a hidden cannon. Mach 1.6, and very hard to see coming.',
    parts: [['us5Nose35', 0, 13.45], ['us5Intake35', 0, 9.9], ['us5Bay35', 0, 6.7], ['us5Aft35', 0, 3.6], ['us5Eng35', 0, 1.2, 0, { att: 3 }],
      ['us5Wing35', -0.02, 6.77], ['us5Tail35', 0.35, 2.45], ['us5Fins35', -1.17, 3.5, 0, { att: 3 }],
      ['us5GearN', 1.65, 11.0, 0, { att: 1 }], ['us5GearM', 1.65, 5.9, 0, { att: 2 }], ['us5Gun', -0.25, 9.0, 0, { z: -2.175, att: 1 }],
      ['flares', -1.306, 6.3, 0, { att: 2 }], ['chaff', -1.282, 5.3, 0, { att: 2 }], ['rwrPlus', -1.296, 9.6, 0, { att: 1, skin: 'lightning' }], ['radarAESA', 0.085, 14.355, 0, { att: 0 }]],
    paint: { us5Gun: 'lightning' },
  },
  sugoi57: {
    name: 'Sugoi-57', kind: 'plane', tier: 4, military: true,
    blurb: '5th-gen stealth fighter: a flat chined body, engines far apart with the missiles inside between them, LEVCONs, canted all-moving fins and vectoring nozzles. Radars find it late (watch ◈).',
    parts: [['ruNose57', -0.09, 16.35], ['ruIRST', -0.96, 17.0, 0, { z: 0.22, att: 0 }], ['ruBody57', -0.265, 8.05], ['ruNacelle57', 0.85, 8.35, 0, { att: 2 }],
      ['ruAL41F1', 0.85, 2.15, 0, { att: 3 }], ['ruBay57', 0.475, 8.0, 0, { att: 2 }], ['ruStinger57', 0.25, 1.75], ['ruBoom57', 0.4, 3.05, 0, { att: 3 }],
      ['ruFins57', -0.76, 2.8, 0, { att: 7 }], ['ruWing57', 0.2, 7.5, 0, { att: 2 }], ['ruLevcon57', 0.18, 13.15, 0, { att: 2 }], ['ruTail57', 0.4, 2.2, 0, { att: 7 }],
      ['ruGearNose2L', 1.825, 16.0, 0, { att: 0 }], ['ruGearMainL', 2.25, 7.6, 0, { z: 1.9, att: 3 }], ['cannon', 0.5, 13.2, 0, { z: 2.6, att: 3 }],
      ['ruBayS57', 0.43, 10.5, 0, { att: 3 }], ['flares', 0.7, 2.2, 0, { att: 6 }], ['chaff', 0.7, 1.25, 0, { att: 6 }], ['rwrPlus', -0.9, 8.4, 0, { att: 2, skin: 'ruPixel' }], ['radarAESA', -0.075, 17.935, 0, { att: 0 }]],
    paint: { ruNose57: 'ruPixel', ruIRST: 'ruPixel', ruBody57: 'ruPixel', ruNacelle57: 'ruPixel', ruAL41F1: 'ruPixel', ruBay57: 'ruPixel', ruStinger57: 'ruPixel', ruBoom57: 'ruPixel',
      ruFins57: 'ruPixel', ruWing57: 'ruPixel', ruLevcon57: 'ruPixel', ruTail57: 'ruPixel', ruBayS57: 'ruPixel' },
  },
  // Drones (the big update): four multicopters (a frame with its motors on the arms, the controller and battery on the frame,
  // a charge or a dropper under it) and a winged loitering munition (a body at rot 3 with the wing on its back, a pusher at
  // the tail). Rows as the jets': [type, x, y, rot, {z, att}], att counted from 0.
  bumble: { // (a racing FPV quad with an RPG-style shaped charge)
    name: 'Bumble FPV', kind: 'drone', tier: 1,
    blurb: 'A racing quad with a shaped charge under its nose. Climb, find a tank and dive onto its roof: roofs are thin. Level (1) flies it for you; Acro (2) is how the aces fly.',
    parts: [['drFrameS', 0, 0], ['drFC', 0, 0.0375, 0, { att: 0 }], ['drCam', 0.155, 0.0425, 0, { att: 0 }], ['drLink', -0.1, 0.0325, 0, { att: 0 }],
      ['drMotorS', 0.15, 0.0475, 0, { z: 0.15, att: 0 }], ['drMotorS', 0.15, 0.0475, 0, { z: -0.15, att: 0 }], ['drMotorS', -0.15, 0.0475, 0, { z: 0.15, att: 0 }], ['drMotorS', -0.15, 0.0475, 0, { z: -0.15, att: 0 }],
      ['drBattS', -0.03, -0.0425, 0, { att: 0 }], ['drCharge', 0.06, -0.1125, 3, { att: 8 }]],
    paint: { drFrameS: 'red' },
  },
  bumbleF: { // (the same quad flown down a fibre-optic line)
    name: 'Bumble Fibre', kind: 'drone', tier: 2,
    blurb: 'A Bumble that flies down a fibre-optic line: no jammer can touch it and no detector hears it, but the line runs out at 5 km.',
    parts: [['drFrameS', 0, 0], ['drFC', 0, 0.0375, 0, { att: 0 }], ['drCam', 0.155, 0.0425, 0, { att: 0 }], ['drSpool', 0, 0.1275, 0, { att: 1 }],
      ['drMotorS', 0.15, 0.0475, 0, { z: 0.15, att: 0 }], ['drMotorS', 0.15, 0.0475, 0, { z: -0.15, att: 0 }], ['drMotorS', -0.15, 0.0475, 0, { z: 0.15, att: 0 }], ['drMotorS', -0.15, 0.0475, 0, { z: -0.15, att: 0 }],
      ['drBattM', -0.03, -0.0475, 0, { att: 0 }], ['drCharge', 0.06, -0.1225, 3, { att: 8 }]],
    paint: { drFrameS: 'olive', drSpool: 'olive' },
  },
  mavik: { // (a folding consumer quad with a zoom and thermal gimbal)
    name: 'Mavik Scout', kind: 'drone', tier: 2,
    blurb: 'A quiet scout: it stops when you let go, comes home if it loses you, and zooms 12× with a thermal camera. Fly it from a Drone Hangar to spot for your tank.',
    parts: [['drFrameM', 0, 0], ['drFCgps', 0, 0.05, 0, { att: 0 }], ['drGimbal', 0.2, -0.075, 0, { att: 0 }], ['drLinkL', -0.12, 0.075, 0, { att: 0 }],
      ['drMotorM', 0.2, 0.06, 0, { z: 0.2, att: 0 }], ['drMotorM', 0.2, 0.06, 0, { z: -0.2, att: 0 }], ['drMotorM', -0.2, 0.06, 0, { z: 0.2, att: 0 }], ['drMotorM', -0.2, 0.06, 0, { z: -0.2, att: 0 }],
      ['drBattM', -0.04, -0.055, 0, { att: 0 }], ['drLegs', 0, -0.085, 0, { att: 0 }]],
    paint: { drFrameM: 'light', drBattM: 'light' },
  },
  babaYara: { // (a heavy hexacopter night bomber)
    name: 'Baba Yara', kind: 'drone', tier: 2,
    blurb: 'Six heavy motors, two 3 kg bombs, half an hour in the air. Hover over a tank, look down (the camera tilts with the bombs) and drop.',
    parts: [['drFrameH', 0, 0], ['drFCgps', 0, 0.065, 0, { att: 0 }], ['drCam', 0.3, 0.065, 0, { att: 0 }], ['drLink', -0.3, 0.055, 0, { att: 0 }],
      ['drMotorL', 0.6, 0.1, 0, { att: 0 }], ['drMotorL', 0.3, 0.1, 0, { z: 0.52, att: 0 }], ['drMotorL', 0.3, 0.1, 0, { z: -0.52, att: 0 }],
      ['drMotorL', -0.3, 0.1, 0, { z: 0.52, att: 0 }], ['drMotorL', -0.3, 0.1, 0, { z: -0.52, att: 0 }], ['drMotorL', -0.6, 0.1, 0, { att: 0 }],
      ['drBattL', 0, -0.1, 0, { z: 0.11, att: 0 }], ['drBattL', 0, -0.1, 0, { z: -0.11, att: 0 }], ['drBombs', 0, -0.26, 0, { att: 10 }], ['drLegsL', 0, -0.215, 0, { att: 0 }]],
    paint: { drFrameH: 'black', drBattL: 'black' },
  },
  lancett: { // (the Lancet loitering munition)
    name: 'Lancett', kind: 'drone', tier: 2,
    blurb: 'A winged loitering munition: it can\'t hover, so circle high, pick a target and push the stick forward to dive. Its tandem charge beats cages and reactive bricks.',
    parts: [['drBody', 0, 0, 3], ['drFC', 0.1, 0, 0, { att: 0 }], ['drBattM', -0.12, 0, 0, { att: 0 }], ['drChargeT', 0.75, 0, 3, { att: 0 }], ['drCam', 0.4, 0.105, 0, { att: 0 }],
      ['drLinkL', -0.25, 0.13, 0, { att: 0 }], ['drWing', 0.3, 0.095, 3, { att: 0 }], ['drTail', -0.48, 0.09, 3, { att: 0 }], ['drFin', -0.48, 0.17, 3, { att: 0 }], ['drPusher', -0.6, 0, 3, { att: 0 }]],
    paint: { drBody: 'light', drWing: 'light', drTail: 'light', drFin: 'light' },
  },
  // Armour (the ground update), by era and then by job. Built like the car, nose toward +x: the hull on its tracks or
  // wheels (one per side, z), the engine inside, a ring on the roof with the turret on it and the main gun at rot 3 in
  // the turret's front, its trunnion at the face. Rows as the jets': [type, x, y, rot, {z, att}], att counted from 0.
  tk34: { // (the T-34-85)
    name: 'TK-34', kind: 'tank', tier: 1,
    blurb: 'Sloped armour: its 55 mm glacis lies back so far that shells twice as thick bounce off it. Keep your nose toward the enemy, and its 85 mm shell bursts inside whatever it gets through.',
    parts: [['hullTK34', 0, 1.04], ['trackMed', 0, 0.5, 0, { z: -1.25, att: 0 }], ['trackMed', 0, 0.5, 0, { z: 1.25, att: 0 }], ['engDiesel', -1.75, 0.95, 0, { att: 0 }],
      ['ringTK34', 0.6, 1.72, 0, { att: 0 }], ['turretTK34', 0.335, 2.12, 0, { att: 4 }], ['gun85', 3.052, 2.1, 3, { att: 5 }], ['mgCoax', 1.55, 2.1, 3, { z: 0.6, att: 5 }],
      ['mgCoax', 2.18, 1.3, 3, { z: 0.55, att: 0 }]],
    paint: { hullTK34: 'steppe', trackMed: 'steppe', ringTK34: 'steppe', turretTK34: 'steppe', gun85: 'steppe' },
  },
  ms4: { // (the M4 Sherman)
    name: 'MS-4 Shermin', kind: 'tank', tier: 1,
    blurb: 'Its 75 mm is stabilised, so it hits on the move, but it bounces off sloped fronts. Flank them: a medium tank\'s sides are only 40 mm.',
    parts: [['hullMS4', 0, 1.165], ['trackMed', 0, 0.5, 0, { z: -1.06, att: 0 }], ['trackMed', 0, 0.5, 0, { z: 1.06, att: 0 }], ['engPetrol', -1.82, 1.25, 0, { att: 0 }],
      ['ringMS4', 0.33, 1.94, 0, { att: 0 }], ['turretMS4', 0.16, 2.39, 0, { att: 4 }], ['gun75', 2.214, 2.36, 3, { att: 5 }], ['mgCoax', 1.13, 2.36, 3, { z: 0.55, att: 5 }],
      ['mgHeavy', 0.08, 3.22, 3, { z: -0.52, att: 5 }]],
    paint: { hullMS4: 'olive', trackMed: 'olive', ringMS4: 'olive', turretMS4: 'olive', gun75: 'olive' },
  },
  tygr: { // (the Tiger I)
    name: 'Tygr I', kind: 'tank', tier: 2,
    blurb: 'Slow and thick-skinned: angle its hull and few guns will hurt it. Flank it.',
    parts: [['hullTygr', 0, 1.225], ['trackHeavy', 0, 0.55, 0, { z: -1.42, att: 0 }], ['trackHeavy', 0, 0.55, 0, { z: 1.42, att: 0 }], ['engDiesel', -1.985, 1.25, 0, { att: 0 }],
      ['ringTygr', 0.265, 2.02, 0, { att: 0 }], ['turretTygr', 0.04, 2.48, 0, { att: 4 }], ['gun88', 2.849, 2.48, 3, { att: 5 }], ['mgCoax', 1.115, 2.48, 3, { z: 0.65, att: 5 }],
      ['smokeL', 0.815, 2.62, 0, { z: -1.42, att: 5 }], ['smokeL', 0.815, 2.62, 0, { z: 1.42, att: 5 }]],
    paint: { hullTygr: 'ambush', trackHeavy: 'ambush', ringTygr: 'ambush', turretTygr: 'ambush', gun88: 'ambush', smokeL: 'ambush' },
  },
  pumo: { // (the Sd.Kfz. 234/2 Puma)
    name: 'Pumo 8×8', kind: 'tank', tier: 1,
    blurb: 'A scout on eight wheels, twice as fast as a tank on the flat: get to the zones first and spot for your team. One man in the turret aims and loads, so pick your shots.',
    parts: [['hullPumo', 0, 1.1], ['wheelArmS', -2.25, 0.5, 0, { z: -1, att: 0 }], ['wheelArmS', -2.25, 0.5, 0, { z: 1, att: 0 }], ['wheelArmS', -0.75, 0.5, 0, { z: -1, att: 0 }],
      ['wheelArmS', -0.75, 0.5, 0, { z: 1, att: 0 }], ['wheelArmS', 0.75, 0.5, 0, { z: -1, att: 0 }], ['wheelArmS', 0.75, 0.5, 0, { z: 1, att: 0 }],
      ['wheelArmS', 2.25, 0.5, 0, { z: -1, att: 0 }], ['wheelArmS', 2.25, 0.5, 0, { z: 1, att: 0 }], ['engPetrol', -2.4, 1.15, 0, { att: 0 }], ['ringPumo', 0, 1.79, 0, { att: 0 }],
      ['turretPumo', -0.065, 2.105, 0, { att: 10 }], ['gun50', 1.708, 2.1, 3, { att: 11 }], ['mgCoax', 0.65, 2.1, 3, { z: 0.4, att: 11 }]],
    paint: { hullPumo: 'ambush', wheelArmS: 'ambush', ringPumo: 'ambush', turretPumo: 'ambush', gun50: 'ambush' },
  },
  stuq3: { // (the StuG III)
    name: 'StuQ III', kind: 'tank', tier: 2,
    blurb: 'No turret: the hull turns to aim, and the gun swings only 12° either way. Ambush from cover, low and thick in front.',
    parts: [['hullStuQ', 0, 1.19], ['trackMed', 0, 0.5, 0, { z: -1.25, att: 0 }], ['trackMed', 0, 0.5, 0, { z: 1.25, att: 0 }], ['engPetrol', -1.7, 1, 0, { att: 0 }],
      ['gun76L', 3.464, 1.58, 3, { att: 0 }], ['skirts', 0.3, 0.85, 0, { z: -1.52, att: 1 }], ['skirts', 0.3, 0.85, 0, { z: 1.52, att: 2 }]],
    paint: { hullStuQ: 'ambush', trackMed: 'ambush', gun76L: 'ambush', skirts: 'ambush' },
  },
  ms18: { // (the M18 Hellcat)
    name: 'MS-18 Hellion', kind: 'tank', tier: 1,
    blurb: 'Light, quick and open-topped: a long 76 mm on a hull that spins on the spot, but shells bursting above the crew get in. Hit and run.',
    parts: [['hullMS18', 0, 0.955], ['trackLight', 0, 0.45, 0, { z: -1.1, att: 0 }], ['trackLight', 0, 0.45, 0, { z: 1.1, att: 0 }], ['engPetrol', -1.72, 0.95, 0, { att: 0 }],
      ['ringMS18', 0.03, 1.59, 0, { att: 0 }], ['turretMS18', -0.29, 1.99, 0, { att: 4 }], ['gun76L', 2.234, 1.98, 3, { att: 5 }], ['mgHeavy', -0.52, 2.65, 3, { z: 0.8, att: 5 }]],
    paint: { hullMS18: 'olive', trackLight: 'olive', ringMS18: 'olive', turretMS18: 'olive', gun76L: 'olive' },
  },
  leapard1: { // (the Leopard 1)
    name: 'Leapard 1', kind: 'tank', tier: 3,
    blurb: 'Speed over armour, and a 105 mm with a round for every target: APDS for tanks, HEAT at long range, HESH for thin plates. Pick the next one before you fire.',
    parts: [['hullLeapard', 0, 1.03], ['trackMBT', 0, 0.55, 0, { z: -1.35, att: 0 }], ['trackMBT', 0, 0.55, 0, { z: 1.35, att: 0 }], ['engDieselL', -2.345, 1.05, 0, { att: 0 }],
      ['ringLeapard', 0.505, 1.66, 0, { att: 0 }], ['turretLeapard', 0.225, 2.1, 0, { att: 4 }], ['gun105', 3.445, 2.08, 3, { att: 5 }], ['mgCoax', 1.505, 2.08, 3, { z: 0.65, att: 5 }],
      ['smokeL', 0.605, 2.05, 0, { z: -1.42, att: 5 }], ['smokeL', 0.605, 2.05, 0, { z: 1.42, att: 5 }]],
    paint: { hullLeapard: 'woodland', trackMBT: 'woodland', ringLeapard: 'woodland', turretLeapard: 'woodland', gun105: 'woodland', smokeL: 'woodland' },
  },
  tk72: { // (the T-72B)
    name: 'TK-72', kind: 'tank', tier: 3,
    blurb: 'An autoloader: a steady 7 s reload with no loader, but a hit in the carousel under the turret sets off every round. Its reactive bricks blow apart the first shot that hits them.',
    parts: [['hullTK72', 0, 1.025], ['trackMBT', 0, 0.55, 0, { z: -1.43, att: 0 }], ['trackMBT', 0, 0.55, 0, { z: 1.43, att: 0 }], ['engDieselL', -2.48, 1, 0, { att: 0 }],
      ['ringTK72', 0.32, 1.62, 0, { att: 0 }], ['turretTK72', 0.37, 2.02, 0, { att: 4 }], ['gun125', 3.324, 1.98, 3, { att: 5 }], ['mgCoax', 1.32, 1.98, 3, { z: 0.7, att: 5 }],
      ['mgHeavy', 0.17, 2.83, 3, { z: -0.42, att: 5 }], ['smokeL', 0.47, 2, 0, { z: -1.4, att: 5 }], ['smokeL', 0.47, 2, 0, { z: 1.4, att: 5 }],
      ['era', 1.79, 2.06, 1, { z: -1.05, att: 5 }], ['era', 1.79, 2.06, 1, { z: 1.05, att: 5 }], ['era', 0.82, 2.58, 0, { z: 0.12, att: 5 }]],
    paint: { hullTK72: 'whitewash', trackMBT: 'whitewash', ringTK72: 'whitewash', turretTK72: 'whitewash', gun125: 'whitewash', smokeL: 'whitewash', era: 'whitewash' },
  },
  ma1: { // (the M1A1 Abrams)
    name: 'MA-1 Abrahm', kind: 'tank', tier: 3,
    blurb: 'A turbine, a stabilised 120 mm and a composite front few shells get through. Most of its rounds sit in the bustle behind blow-out panels: hit there, the blast vents up and the crew lives.',
    parts: [['hullMA1', 0, 1.015], ['trackMBT', 0, 0.55, 0, { z: -1.5, att: 0 }], ['trackMBT', 0, 0.55, 0, { z: 1.5, att: 0 }], ['engTurbine', -2.86, 1, 0, { att: 0 }],
      ['ringMA1', 0.24, 1.59, 0, { att: 0 }], ['turretMA1', -0.235, 1.99, 0, { att: 4 }], ['gun120', 3.638, 2, 3, { att: 5 }], ['mgCoax', 1.59, 2, 3, { z: 0.75, att: 5 }],
      ['mgHeavy', -0.36, 2.8, 3, { z: 0.65, att: 5 }], ['smokeL', 0.99, 2.05, 0, { z: -1.86, att: 5 }], ['smokeL', 0.99, 2.05, 0, { z: 1.86, att: 5 }],
      ['thermal', 0.49, 2.55, 0, { z: -0.75, att: 5 }], ['lrf', 0.74, 2.5, 0, { z: -0.3, att: 5 }], ['skirts', 0.49, 0.85, 0, { z: -1.85, att: 1 }],
      ['skirts', 0.49, 0.85, 0, { z: 1.85, att: 2 }]],
    paint: { hullMA1: 'woodland', trackMBT: 'woodland', ringMA1: 'woodland', turretMA1: 'woodland', gun120: 'woodland', smokeL: 'woodland', skirts: 'woodland' },
  },
  zsy23: { // (the ZSU-23-4 Shilka)
    name: 'ZSY-23 Shilko', kind: 'tank', tier: 2,
    blurb: 'Four 23 mm barrels and a tracking radar: lock an aircraft (LOCK, or L) and the guns lead it for you. Shreds helicopters; keep it away from tanks.',
    parts: [['hullShilko', 0, 0.91], ['trackLight', 0, 0.45, 0, { z: -1.27, att: 0 }], ['trackLight', 0, 0.45, 0, { z: 1.27, att: 0 }], ['engPetrol', -2.27, 0.9, 0, { att: 0 }],
      ['ringShilko', -0.17, 1.46, 0, { att: 0 }], ['turretShilko', -0.44, 1.875, 0, { att: 4 }], ['aa23q', 1.32, 1.98, 3, { att: 5 }], ['radarTrack', -1.27, 2.7, 0, { att: 5 }]],
    paint: { hullShilko: 'steppe', trackLight: 'steppe', ringShilko: 'steppe', turretShilko: 'steppe', aa23q: 'steppe' },
  },
  gepardo: { // (the Gepard)
    name: 'Gepardo', kind: 'tank', tier: 3,
    blurb: 'Its search radar sees aircraft 10 km out. Lock one (LOCK, or L) and the twin 35 mm guns throw shells that burst as they pass it: no direct hit needed.',
    parts: [['hullLeapard', 0, 1.03], ['trackMBT', 0, 0.55, 0, { z: -1.35, att: 0 }], ['trackMBT', 0, 0.55, 0, { z: 1.35, att: 0 }], ['engDieselL', -2.345, 1.05, 0, { att: 0 }],
      ['ringLeapard', 0.155, 1.66, 0, { att: 0 }], ['turretGepardo', -0.055, 2.175, 0, { att: 4 }], ['ac35', 1.379, 2.22, 3, { z: -1.5, att: 5 }],
      ['ac35', 1.379, 2.22, 3, { z: 1.5, att: 5 }], ['radarSearch', -0.945, 3.25, 0, { att: 5 }], ['radarTrack', 0.705, 3.1, 0, { att: 5 }],
      ['smokeL', -0.445, 2.3, 0, { z: -1.42, att: 5 }], ['smokeL', -0.445, 2.3, 0, { z: 1.42, att: 5 }]],
    paint: { hullLeapard: 'woodland', trackMBT: 'woodland', ringLeapard: 'woodland', turretGepardo: 'woodland', ac35: 'woodland', smokeL: 'woodland' },
  },
  bmk2: { // (the BMP-2)
    name: 'BMK-2', kind: 'tank', tier: 2,
    blurb: 'Six troops in the back capture zones half as fast again. Don\'t let it take a hit: a 30 mm and an anti-tank missile are its teeth, thin plate its skin.',
    parts: [['hullBMK2', 0, 1.05], ['trackMed', 0, 0.5, 0, { z: -1.37, att: 0 }], ['trackMed', 0, 0.5, 0, { z: 1.37, att: 0 }], ['engDiesel', 1.34, 0.95, 0, { z: 0.4, att: 0 }],
      ['ringBMK2', 0.24, 1.72, 0, { att: 0 }], ['turretBMK2', 0.225, 2.05, 0, { att: 4 }], ['ac30', 1.692, 2.04, 3, { att: 5 }], ['mgCoax', 0.74, 2.04, 3, { z: 0.32, att: 5 }],
      ['atgmTube', 0.24, 2.82, 3, { z: -0.35, att: 5 }], ['smokeL', 0.44, 2.06, 0, { z: -1.15, att: 5 }], ['smokeL', 0.44, 2.06, 0, { z: 1.15, att: 5 }]],
    paint: { hullBMK2: 'steppe', trackMed: 'steppe', ringBMK2: 'steppe', turretBMK2: 'steppe', ac30: 'steppe', atgmTube: 'steppe', smokeL: 'steppe' },
  },
  brdk2: { // (the BRDM-2 with anti-tank missiles)
    name: 'BRDK-2 Gadfly', kind: 'tank', tier: 1,
    blurb: 'Wire-guided missiles: fire, then keep the crosshair on the target until they hit. Slow to fly, but 400 mm goes through almost anything you can see.',
    parts: [['hullBRDK2', 0, 1.19], ['wheelArm', -1.575, 0.65, 0, { z: -0.95, att: 0 }], ['wheelArm', -1.575, 0.65, 0, { z: 0.95, att: 0 }],
      ['wheelArm', 1.525, 0.65, 0, { z: -0.95, att: 0 }], ['wheelArm', 1.525, 0.65, 0, { z: 0.95, att: 0 }], ['engPetrol', -1.975, 1.3, 0, { att: 0 }],
      ['ringS', -0.275, 2.05, 0, { att: 0 }], ['atgmWire', -0.035, 2.35, 3, { z: -0.42, att: 6 }], ['atgmWire', -0.035, 2.35, 3, { att: 6 }],
      ['atgmWire', -0.035, 2.35, 3, { z: 0.42, att: 6 }]],
    paint: { hullBRDK2: 'tan', wheelArm: 'tan', ringS: 'tan', atgmWire: 'tan' },
  },
  bk21: { // (the BM-21 Grad)
    name: 'BK-21 Grod', kind: 'tank', tier: 1,
    blurb: 'Rocket artillery: raise the rails and ripple sixteen rockets at a spot kilometres away. Reloading takes 45 s, so make every salvo count.',
    parts: [['hullBK21', 0, 1.69], ['wheelArm', -2.375, 0.65, 0, { z: -1, att: 0 }], ['wheelArm', -2.375, 0.65, 0, { z: 1, att: 0 }], ['wheelArm', -0.975, 0.65, 0, { z: -1, att: 0 }],
      ['wheelArm', -0.975, 0.65, 0, { z: 1, att: 0 }], ['wheelArm', 2.675, 0.65, 0, { z: -1, att: 0 }], ['wheelArm', 2.675, 0.65, 0, { z: 1, att: 0 }],
      ['engPetrol', 1.625, 1.65, 0, { att: 0 }], ['ringBK21', -2.225, 1.46, 0, { att: 0 }], ['mlrsLight', -1.425, 2.05, 3, { att: 8 }]],
    paint: { hullBK21: 'steppe', wheelArm: 'steppe', ringBK21: 'steppe', mlrsLight: 'steppe' },
  },
  ok8: { // (the 9K33 Osa)
    name: 'OK-8 Hive', kind: 'tank', tier: 3,
    blurb: 'Radar-guided missiles: lock an aircraft with the tracking radar (LOCK, or L), fire, and hold the lock until they hit. Chaff and a dive to the treetops can break it.',
    parts: [['hullOK8', 0, 1.1], ['wheelArm', -2.97, 0.65, 0, { z: -1.1, att: 0 }], ['wheelArm', -2.97, 0.65, 0, { z: 1.1, att: 0 }], ['wheelArm', 0.03, 0.65, 0, { z: -1.1, att: 0 }],
      ['wheelArm', 0.03, 0.65, 0, { z: 1.1, att: 0 }], ['wheelArm', 3.03, 0.65, 0, { z: -1.1, att: 0 }], ['wheelArm', 3.03, 0.65, 0, { z: 1.1, att: 0 }],
      ['engDiesel', -3.57, 1.2, 0, { att: 0 }], ['ringOK8', -0.17, 1.84, 0, { att: 0 }], ['turretOK8', -0.22, 2.33, 0, { att: 8 }], ['samCmd', 0.41, 2.33, 3, { z: -1.85, att: 9 }],
      ['samCmd', 0.41, 2.33, 3, { z: 1.85, att: 9 }], ['radarSearch', -1.17, 3.38, 0, { att: 9 }], ['radarTrack', 0.23, 3.23, 0, { att: 9 }]],
    paint: { hullOK8: 'steppe', wheelArm: 'steppe', ringOK8: 'steppe', turretOK8: 'steppe', samCmd: 'steppe' },
  },
  technical: { // (a pickup truck with a heavy machine gun)
    name: 'Desert Technical', kind: 'car', tier: 0,
    blurb: 'A pickup with a heavy machine gun on the cab. It drives like the buggy, and the gun swings all the way round on its own: aim with the view and hold FIRE.',
    parts: [['chassis', 0, 1.25], ['cab', 0.6, 2.25], ['carWheel', 1.4, 0.4], ['carWheel', -1.4, 0.4], ['mgHeavy', 0.75, 3.25, 3, { att: 1 }]],
    paint: { chassis: 'tan', cab: 'tan' },
  },
  bmk2d: { // (a BMP-2 carrying FPV drones)
    name: 'BMK-2D Nest', kind: 'tank', tier: 2, dw: true,
    blurb: 'A BMK-2 with a rack of three FPV drones. Stop, press DRONE (U) and fly one onto a tank\'s roof; U brings you back.',
    parts: [['hullBMK2', 0, 1.05], ['trackMed', 0, 0.5, 0, { z: -1.37, att: 0 }], ['trackMed', 0, 0.5, 0, { z: 1.37, att: 0 }], ['engDiesel', 1.34, 0.95, 0, { z: 0.4, att: 0 }],
      ['ringS', 0.24, 1.78, 0, { att: 0 }], ['turretBMK2', 0.225, 2.17, 0, { att: 4 }], ['ac30', 1.692, 2.21, 3, { att: 5 }], ['mgCoax', 0.74, 2.21, 3, { z: 0.32, att: 5 }],
      ['atgmTube', 0.24, 2.94, 3, { z: -0.35, att: 5 }], ['smokeL', 0.44, 2.18, 0, { z: -1.15, att: 5 }], ['smokeL', 0.44, 2.18, 0, { z: 1.15, att: 5 }],
      ['dockRack', -1.91, 1.86, 0, { att: 0 }]],
    paint: { hullBMK2: 'steppe', trackMed: 'steppe', ringS: 'steppe', turretBMK2: 'steppe', ac30: 'steppe', atgmTube: 'steppe', smokeL: 'steppe', dockRack: 'steppe' },
  },
  ma1c: { // (an M1A1 with counter-drone kit. The kit rides the turret, the gun on the cage's roof: anything standing on the
    // engine deck would stop the bustle and the 120 mm turning past it. Its turret is 20 mm thinner (480) to carry the kit
    // within its ring's 20 t, so it turns as fast as the MA-1's)
    name: 'MA-1C Abrahm', kind: 'tank', tier: 3, dw: true,
    blurb: 'An MA-1 built for a sky full of drones: a roof cage, a jammer, a detector and a gun that shoots them down by itself.',
    parts: [['hullMA1', 0, 1.015], ['trackMBT', 0, 0.55, 0, { z: -1.5, att: 0 }], ['trackMBT', 0, 0.55, 0, { z: 1.5, att: 0 }], ['engTurbine', -2.86, 1, 0, { att: 0 }],
      ['ringMA1', 0.24, 1.59, 0, { att: 0 }], ['turretMA1', -0.235, 1.99, 0, { att: 4, mm: 480 }], ['gun120', 3.638, 2, 3, { att: 5 }], ['mgCoax', 1.59, 2, 3, { z: 0.75, att: 5 }],
      ['smokeL', 0.99, 2.05, 0, { z: -1.86, att: 5 }], ['smokeL', 0.99, 2.05, 0, { z: 1.86, att: 5 }], ['thermal', 0.49, 2.55, 0, { z: -0.75, att: 5 }],
      ['lrf', 0.74, 2.5, 0, { z: -0.3, att: 5 }], ['skirts', 0.49, 0.85, 0, { z: -1.85, att: 1 }], ['skirts', 0.49, 0.85, 0, { z: 1.85, att: 2 }], ['cdCage', 0.24, 2.765, 0, { att: 5 }],
      ['cdGun', -0.76, 3.44, 0, { att: 14 }], ['cdJam', -1.06, 2.02, 0, { z: -1.9, att: 5 }], ['cdDetect', -1.06, 2.02, 0, { z: 1.85, att: 5 }]],
    paint: { hullMA1: 'woodland', trackMBT: 'woodland', ringMA1: 'woodland', turretMA1: 'woodland', gun120: 'woodland', smokeL: 'woodland', skirts: 'woodland',
      cdCage: 'woodland', cdGun: 'woodland', cdJam: 'woodland', cdDetect: 'woodland' },
  },
  // ---- the ships update's ships (kind 'ship', after the ground block): built bow-right as Armour is, hull segments end to
  // end along x (their bottoms level), the superstructure on the deck, engines inside, screws and rudders under the stern
  cyclon: { // (a Cyclone-class patrol ship: hull, wheelhouse, two diesels, two screws and two rudders; [WP5] finished with the
    // existing guns (her 25 mm Bushmaster the 30 mm autocannon in a small turret on the foredeck, a heavy MG each side aft),
    // a pole mast on the wheelhouse, a damage-control party, 10 t of fuel and ballast aft and a gunner's seat for the after
    // MGs: 125 t, at her marks)
    name: 'Cyclon Patrol Boat', kind: 'ship', tier: 2,
    blurb: 'A 32 m aluminium patrol boat with two big diesels: quick, handy and cheap. A 30 mm autocannon forward and two heavy machine guns aft. Ring the telegraph up to Flank and she runs at over 30 knots.',
    parts: [['hbSternM', -13, 0], ['hbMidM', -6, 0], ['hbMidM', 2, 0], ['hbBowM', 11, 0.3], ['bridgeM', 3, 3.5, 0, { att: 2 }],
      ['dieselM', -6, -0.209, 0, { z: -0.91, att: 1 }], ['dieselM', -6, -0.209, 0, { z: 0.91, att: 1 }], // (inside the V bottom, as a tap puts them: Ship.spotOf)
      ['screwM', -14.5, -2.9, 0, { z: -1.4, att: 0 }], ['screwM', -14.5, -2.9, 0, { z: 1.4, att: 0 }],
      ['rudderM', -15.55, -2.67, 0, { z: -1.4, att: 0 }], ['rudderM', -15.55, -2.67, 0, { z: 1.4, att: 0 }],
      ['ringS', 7.5, 2.21, 0, { att: 3 }], ['turretSmall', 7.5, 2.685, 0, { att: 11 }], ['ac30', 9.032, 2.685, 3, { att: 12 }],
      ['mgHeavy', -13.6, 2.25, 3, { z: -2.6, att: 0 }], ['mgHeavy', -13.6, 2.25, 3, { z: 2.6, att: 0 }],
      ['mastPole', 2, 8, 0, { att: 4 }], ['dcLocker', 2, -0.709, 0, { att: 2 }], ['ballast', -14, -1.131, 0, { att: 0 }],
      ['seatGunner', -12, -1.351, 0, { att: 0 }]], // (a gunner for the after MGs: her three weapon stations, three gunners)
    paint: { hbSternM: 'patrolWhite', hbMidM: 'patrolWhite', hbBowM: 'patrolWhite', bridgeM: 'patrolWhite', mastPole: 'patrolWhite', ringS: 'patrolWhite', turretSmall: 'patrolWhite', ac30: 'navyGrey', mgHeavy: 'navyGrey' }, // ([WP16e] her guns naval grey, not tank olive)
  },
  zodiak: { // (a 9 m rigid inflatable: two outboards, a console, a heavy MG) [WP5]
    name: 'Zodiak RIB', kind: 'ship', tier: 1,
    blurb: 'A fast 9 m inflatable on two big outboards: up on the plane in seconds and over 35 knots. A heavy machine gun on the console, and nothing between her crew and the bullets.',
    parts: [['ribHull', 0, 0], ['consoleS', -1.4, 1.353, 0, { att: 0 }], ['outboard', -4.9, -0.2, 0, { z: -0.5, att: 0 }],
      ['outboard', -4.9, -0.2, 0, { z: 0.5, att: 0 }], ['mgHeavy', -1.4, 2.303, 3, { att: 1 }], ['seatGunner', -2.6, -0.028, 0, { att: 0 }]], // (her gunner, behind the console)
    paint: { ribHull: 'navyDark', consoleS: 'navyDark', mgHeavy: 'navyGrey' }, // ([WP16e] her MG naval grey, not tank olive)
  },
  higgens: { // (the LCVP: a plywood-and-steel box with a bow ramp, a small diesel, two MGs at the stern) [WP5]
    name: 'Higgens Landing Craft', kind: 'ship', tier: 1,
    blurb: 'A 12 m landing craft: twelve troops in the well and a ramp for a bow. Slow (her blunt front pushes a wall of water), but she runs right up a beach. Troops aboard take zones fast.',
    parts: [['lcHull', 0, 0], ['consoleS', -1.4, 2.1, 0, { att: 0 }], ['dieselS', -2.8, -0.866, 0, { att: 0 }], ['screwS', -5.44, -1.752, 0, { att: 0 }],
      ['rudderM', -6.34, -2.182, 0, { att: 0 }], ['troopBay', 1.2, -0.814, 0, { att: 0 }], ['troopBay', 3.4, -0.814, 0, { att: 0 }],
      ['mgHeavy', -1.4, 3.05, 3, { z: -0.25, att: 1 }], ['mgHeavy', -1.4, 3.05, 3, { z: 0.25, att: 1 }],
      ['seatGunner', -0.6, -0.917, 0, { z: -0.4, att: 0 }], ['seatGunner', -0.6, -0.917, 0, { z: 0.4, att: 0 }]], // (the troops forward in the well and two gunners for the MGs: trimmed 0.8° by the stern, as a loaded LCVP)
    paint: { lcHull: 'navyGrey', consoleS: 'navyGrey', mgHeavy: 'navyGrey' }, // ([WP16e] her MGs naval grey, not tank olive)
  },
  pegazus: { // (the Pegasus-class hydrofoil: an M hull, a bow and a main foil, a gas turbine for the waterjet and two diesels) [WP5]
    // ([WP9] armed: a 76 mm in a gun house on the bow, two twin anti-ship launchers aft at the stern, a surface and a
    // fire-control radar, decoys; the spec's quads and shell magazine would sink her onto her foils (212 t: her hull leaves
    // the water at 43 kn and flies 0.2 m over a Moderate sea), so twins, and the gun's 80 ready rounds: 192 t, as WP5 tuned)
    name: 'Pegazus Hydrofoil', kind: 'ship', tier: 3,
    blurb: 'A 40 m hydrofoil: hullborne on her diesels she potters at 12 knots; open up the gas turbine and past 30 she rises onto her foils and flies over the waves. A 76 mm gun forward and four anti-ship missiles aft.',
    parts: [['hbSternM', -13, 0], ['hbMidM', -6, 0], ['hbMidM', 2, 0], ['hbMidM', 10, 0], ['hbBowM', 19, 0.3], ['bridgeM', 9, 3.5, 0, { att: 3 }],
      ['foilBow', 18.6, -3.75, 0, { att: 4 }], ['foilAft', -5, -3.8, 0, { att: 1 }], ['turbine', -6, -0.05, 0, { att: 1 }],
      ['dieselS', 2, -1.234, 0, { z: 0.46, att: 2 }], ['dieselS', 2, -1.234, 0, { z: -0.46, att: 2 }], ['dieselS', 0.3, -1.37, 0, { att: 2 }],
      ['waterjet', -15.16, -1.35, 0, { att: 0 }], ['rudderM', -15.55, -2.67, 0, { z: -1.4, att: 0 }], ['rudderM', -15.55, -2.67, 0, { z: 1.4, att: 0 }],
      ['mastPole', 8.5, 8, 0, { att: 5 }], ['ballast', -11.53, -1.193, 0, { att: 0 }],
      ['nRingM', 17.75, 2.422, 0, { att: 4 }], ['nHouse127', 17.75, 4.072, 0, { att: 17 }], ['nGun76', 21.604, 4.072, 3, { att: 18 }], // ([WP16e] aft until the house's fore corners are inside her deck, and a step more: at 18-18.5 the house touches her bow segment and the turret jams)
      ['asm2', -13, 2.9, 0, { att: 0 }], ['asm2', -6.5, 2.9, 0, { att: 1 }], ['nRadarSea', 8.5, 11.3, 0, { att: 15 }],
      ['nRadarFC', 9.5, 5.6, 0, { att: 5 }], ['decoy', 5.9, 2.5, 0, { z: 3, att: 2 }], ['decoy', 5.9, 2.5, 0, { z: -3, att: 2 }],
      ['seatGunner', 4, -1.442, 0, { att: 2 }]],
    paint: { hbSternM: 'navyGrey', hbMidM: 'navyGrey', hbBowM: 'navyGrey', bridgeM: 'navyGrey', mastPole: 'navyGrey' },
  },
  osca: { // (an Osa-class missile boat: an M hull, three diesels and three screws) [WP5] ([WP9] armed: two twin anti-ship launchers
    // amidships, angled over the bow, a 30 mm in a small turret ring at each end, a surface radar on her mast and a fire-control
    // radar on her wheelhouse, decoys, three gunners' seats)
    name: 'Osca Missile Boat', kind: 'ship', tier: 2,
    blurb: 'A 40 m missile boat on three big diesels: fast and low, built to dash in, fire four anti-ship missiles and run. A 30 mm gun at each end and a surface radar on her mast.',
    parts: [['hbSternM', -13, 0], ['hbMidM', -6, 0], ['hbMidM', 2, 0], ['hbMidM', 10, 0], ['hbBowM', 19, 0.3], ['bridgeM', 9, 3.5, 0, { att: 3 }],
      ['dieselM', -6, -0.333, 0, { z: 0.91, att: 1 }], ['dieselM', -6, -0.333, 0, { z: -0.91, att: 1 }], ['dieselM', 2, -0.63, 0, { att: 2 }],
      ['screwM', -14.46, -2.902, 0, { z: 1.4, att: 0 }], ['screwM', -14.46, -2.902, 0, { z: -1.4, att: 0 }], ['screwM', -12.4, -3.025, 0, { att: 0 }],
      ['rudderM', -15.51, -2.669, 0, { z: 1.4, att: 0 }], ['rudderM', -15.51, -2.669, 0, { z: -1.4, att: 0 }], ['mastPole', 8.5, 8, 0, { att: 5 }],
      ['magazine', 11.97, -0.111, 0, { att: 3 }], ['dcLocker', 4.97, -0.709, 0, { att: 2 }], ['ballast', -11.53, -1.193, 0, { att: 0 }],
      ['ringS', 23.05, 2.675, 0, { att: 4 }], ['ringS', -10.5, 2.1, 0, { att: 0 }], ['ac30', -9.668, 2.35, 3, { att: 19 }],
      ['ac30', 23.882, 2.925, 3, { att: 18 }], ['asm2', 3.5, 2.9, 0, { z: 2.2, att: 2 }], ['asm2', 3.5, 2.9, 0, { z: -2.2, att: 2 }],
      ['nRadarSea', 8.5, 11.3, 0, { att: 14 }], ['nRadarFC', 9.5, 5.6, 0, { att: 5 }], ['decoy', -0.1, 2.5, 0, { z: 3, att: 2 }],
      ['decoy', -0.1, 2.5, 0, { z: -3, att: 2 }], ['seatGunner', -0.25, -1.442, 0, { att: 2 }], ['seatGunner', -1.25, -1.442, 0, { att: 2 }],
      ['seatGunner', 4, -1.017, 0, { z: 1.36, att: 2 }]],
    paint: { hbSternM: 'navySplinter', hbMidM: 'navySplinter', hbBowM: 'navySplinter', bridgeM: 'navySplinter', mastPole: 'navySplinter', ringS: 'navyGrey', ac30: 'navyGrey' }, // ([WP16e] her guns naval grey, not tank olive)
  },
  vizby: { // (a Visby-class corvette: an L hull under a faceted superstructure, a turbine and two diesels on two waterjets, a
    // helicopter deck aft) [WP5] ([WP9] armed: a 57 mm in a gun house on the bow, two twin anti-ship launchers (two, not the
    // spec's quads: her money tier), torpedo tubes either side, her three radars flat on the superstructure's roof, decoys)
    name: 'Vizby Stealth Corvette', kind: 'ship', tier: 3,
    blurb: 'A 72 m stealth corvette: flat slanted walls that radars barely see, waterjets that turn her on a coin, a helicopter deck aft. A 57 mm gun, four anti-ship missiles and torpedo tubes either side.',
    parts: [['hbSternL', -25, 0], ['hbMidL', -8, 0], ['hbMidL', 8, 0], ['hbBowL', 27, 0.6], ['stealthHouse', 3, 6.057, 0, { att: 2 }],
      ['turbine', -8, -1.299, 0, { att: 1 }], ['dieselM', 2, -1.645, 0, { z: 0.91, att: 2 }], ['dieselM', 2, -1.645, 0, { z: -0.91, att: 2 }],
      ['waterjet', -32.84, -2.15, 0, { z: -1.6, att: 0 }], ['waterjet', -32.84, -2.15, 0, { z: 1.6, att: 0 }], ['helipad', -24, 3.2, 0, { att: 0 }],
      ['magazine', 13.97, -1.462, 0, { att: 2 }], ['dcLocker', 8, -1.886, 0, { att: 2 }],
      ['nRingM', 31.5, 3.824, 0, { att: 3 }], ['nHouse127', 31.5, 5.474, 0, { att: 13 }], ['nGun57', 35.162, 5.474, 3, { att: 14 }], // ([WP16e] 6.5 m back from her stem, was 2.7: its house no longer over it)
      ['asm2', 21, 4.136, 0, { z: 3.857, att: 3 }], ['asm2', 21, 4.136, 0, { z: -3.857, att: 3 }], ['torpTube', -13.7, 3.4, 0, { z: 5, att: 1 }],
      ['torpTube', -13.7, 3.4, 0, { z: -5, att: 1 }], ['nRadarAir', 3, 9.657, 0, { att: 4 }], ['nRadarSea', 6.25, 9.357, 0, { att: 4 }],
      ['nRadarFC', 0.25, 9.657, 0, { att: 4 }], ['decoy', -32.6, 3.5, 0, { z: 4.733, att: 0 }], ['decoy', -32.6, 3.5, 0, { z: -4.733, att: 0 }],
      ['seatGunner', -12.5, -2.491, 0, { att: 1 }], ['seatGunner', -13.5, -2.491, 0, { att: 1 }], ['seatGunner', -14.5, -2.491, 0, { att: 1 }]], // (her gunners aft by the tubes)
    paint: { hbSternL: 'navyDark', hbMidL: 'navyDark', hbBowL: 'navyDark', stealthHouse: 'navyDark' },
  },
  olivar: { // (an Oliver Hazard Perry frigate: an X hull, two turbines on one big screw, a hangar and a helicopter deck) [WP5]
    // ([WP9] armed: a 76 mm on the bow (her real one stands on the deckhouse, where the funnel leaves no room for its barrel),
    // two eight-cell launchers forward for her single-arm one, a quad anti-ship launcher aft, a close-in gun on the hangar,
    // torpedo tubes either side, air and surface radars on her masts, two fire-control radars on the bridge, decoys)
    name: 'Olivar Perri Frigate', kind: 'ship', tier: 3,
    blurb: 'A 108 m frigate on two gas turbines and a single big propeller, with a hangar and a deck for a helicopter. A 76 mm gun, sixteen SAM cells, four anti-ship missiles, torpedoes and a close-in gun on the hangar.',
    parts: [['hbSternX', -37, 0], ['hbMidX', -12, 0], ['hbMidX', 12, 0], ['hbBowX', 41, 0.5], ['bridgeL', 26, 9.191, 0, { att: 3 }],
      ['deckhouseL', 14, 8, 0, { att: 2 }], ['deckhouseL', 0, 8, 0, { att: 1 }], ['mastLattice', 24, 19.691, 0, { att: 4 }],
      ['mastLattice', -3, 17.5, 0, { att: 6 }], ['funnel', 12, 13.5, 0, { att: 5 }], ['hangar', -19, 8.5, 0, { att: 1 }],
      ['helipad', -39, 5.7, 0, { att: 0 }], ['turbine', -10, -3.711, 0, { z: 1.51, att: 1 }], ['turbine', -10, -3.711, 0, { z: -1.51, att: 1 }],
      ['screwL', -46.85, -6.052, 0, { att: 0 }], ['rudderL', -49.5, -6.038, 0, { att: 0 }], ['magazine', 30, -4.074, 0, { att: 3 }],
      ['dcLocker', 10, -4.355, 0, { z: 1.01, att: 2 }], ['dcLocker', 10, -4.355, 0, { z: -1.01, att: 2 }], ['pump', -5, -4.94, 0, { att: 1 }],
      ['bulkhead', -0.18, -4.412, 0, { att: 1 }], ['bulkhead', 23.82, -4.412, 0, { att: 2 }],
      ['nRingM', 52.6, 6.928, 0, { att: 3 }], ['nHouse127', 52.6, 8.578, 0, { att: 22 }], ['nGun76', 56.454, 8.578, 3, { att: 23 }], // ([WP16e] its house off the stem, clear of the launchers at 48.4)
      ['ciws', -19, 13.6, 0, { att: 10 }], ['vls8', 45, 5.055, 0, { att: 3 }], ['vls8', 48.4, 5.237, 0, { att: 3 }], ['asm4', -28, 6.7, 0, { att: 0 }],
      ['torpTube', -26.7, 5.9, 0, { z: 7.474, att: 0 }], ['torpTube', -26.7, 5.9, 0, { z: -7.474, att: 0 }], ['nRadarAir', 24, 27.291, 0, { att: 7 }],
      ['nRadarSea', -3, 24.8, 0, { att: 8 }], ['nRadarFC', 26.25, 13.291, 0, { att: 4 }], ['nRadarFC', 27.5, 13.291, 0, { att: 4 }],
      ['decoy', -29.1, 6, 0, { z: 7.466, att: 0 }], ['decoy', -29.1, 6, 0, { z: -7.466, att: 0 }], ['seatGunner', 4, -4.999, 0, { att: 2 }],
      ['seatGunner', 5, -4.999, 0, { att: 2 }]],
    paint: { hbSternX: 'navyGrey', hbMidX: 'navyGrey', hbBowX: 'navyGrey', bridgeL: 'navyGrey', deckhouseL: 'navyGrey', mastLattice: 'navyGrey', funnel: 'navyGrey', hangar: 'navyGrey' },
  },
  arley: { // (an Arleigh Burke destroyer: an X hull, four turbines on two screws, a helicopter deck aft) [WP5] ([WP9] armed: a
    // 127 mm in a gun house on the bow, eight-cell launchers fore and aft, a quad anti-ship launcher amidships, a close-in gun
    // on the after deckhouse, a torpedo tube, an air radar on the mast, a surface and a fire-control radar on the bridge (one,
    // not the spec's two: her money tier, with one pump fewer), decoys)
    name: 'Arley Berk Destroyer', kind: 'ship', tier: 3,
    blurb: 'A 156 m destroyer, 8,000 tonnes, four gas turbines on two propellers: the biggest thing afloat in a battle. A 127 mm gun, sixteen SAM cells, four anti-ship missiles, a close-in gun and torpedoes.',
    parts: [['hbSternX', -61, 0], ['hbMidX', -36, 0], ['hbMidX', -12, 0], ['hbMidX', 12, 0], ['hbMidX', 36, 0], ['hbBowX', 65, 0.5],
      ['bridgeL', 42, 9, 0, { att: 4 }], ['deckhouseL', 30, 8, 0, { att: 4 }], ['deckhouseL', -12, 8, 0, { att: 2 }], // ([WP16e] the forward deckhouse on the bridge's aft face: one block, as hers is)
      ['mastLattice', 39, 19.5, 0, { att: 6 }], ['funnel', 26, 13.5, 0, { att: 7 }], ['funnel', -10, 13.5, 0, { att: 8 }],
      ['helipad', -63, 5.7, 0, { att: 0 }], ['turbine', -28.03, -3.711, 0, { z: 1.51, att: 1 }], ['turbine', -28.03, -3.711, 0, { z: -1.51, att: 1 }],
      ['turbine', -36.25, -3.711, 0, { z: 1.51, att: 1 }], ['turbine', -36.25, -3.711, 0, { z: -1.51, att: 1 }],
      ['screwL', -70.85, -6.052, 0, { z: 3.2, att: 0 }], ['screwL', -70.85, -6.052, 0, { z: -3.2, att: 0 }],
      ['rudderL', -73.5, -6.038, 0, { z: 3.2, att: 0 }], ['rudderL', -73.5, -6.038, 0, { z: -3.2, att: 0 }], ['magazine', 52, -4.083, 0, { att: 5 }],
      ['magazine', -45.97, -4.106, 0, { att: 1 }], ['dcLocker', -1.03, -4.412, 0, { att: 2 }], ['pump', -12, -4.911, 0, { att: 2 }],
      ['bulkhead', -40.43, -4.412, 0, { att: 1 }], ['bulkhead', -2.18, -4.412, 0, { att: 2 }], ['bulkhead', 23.82, -4.412, 0, { att: 3 }],
      ['bulkhead', 47.82, -4.412, 0, { att: 4 }], ['nRingM', 70, 6.547, 0, { att: 5 }], ['nHouse127', 70, 8.197, 0, { att: 29 }], // ([WP16e] the gun 12 m back from her stem, not 2.7: its house over the bow's breadth)
      ['nGun127', 74.494, 8.197, 3, { att: 30 }], ['vls8', 62, 4.736, 0, { att: 5 }], ['vls8', -72.4, 4.3, 0, { att: 0 }], // ([WP16e] her aft cells stay on the transom: ahead of the flight deck they stand over her aft magazine and go up with it, blowing her stern off)
      ['asm4', -22, 6.7, 0, { att: 2 }], ['ciws', -13.75, 12.6, 0, { att: 8 }], ['torpTube', -20.7, 5.9, 0, { z: 7.5, att: 2 }],
      ['nRadarAir', 39, 27.1, 0, { att: 9 }], ['nRadarSea', 42, 12.8, 0, { att: 6 }], ['nRadarFC', 44, 13.1, 0, { att: 6 }],
      ['decoy', -23.1, 6, 0, { z: 7.5, att: 2 }], ['decoy', -23.1, 6, 0, { z: -7.5, att: 2 }], ['seatGunner', 4, -4.999, 0, { att: 3 }]],
    paint: { hbSternX: 'navyGrey', hbMidX: 'navyGrey', hbBowX: 'navyGrey', bridgeL: 'navyGrey', deckhouseL: 'navyGrey', mastLattice: 'navyGrey', funnel: 'navyGrey' },
  },
  catalyna: { // (a PBY Catalina: a plane built on a flying-boat hull, wingtip floats, two radial engines, a torpedo and two MGs;
    // kind plane, filed under Ships in the hangar: group) [WP5]
    name: 'Catalyna Flying Boat', kind: 'plane', tier: 2, group: 'ship',
    blurb: 'A flying boat: she starts on the water, floats on her hull and wingtip floats, runs up onto the step at full throttle and lifts off. A torpedo under her wing and two guns in the bow.',
    parts: [['cnHull', 0, 0, 1], ['cnBow', -1.22, 6.325, 0, { att: 0 }], ['cnWing', -2.8, 1, 0, { att: 13 }],
      ['cnEngine', -2.8, 3.4, 0, { z: -3.2, att: 2 }], ['cnEngine', -2.8, 3.4, 0, { z: 3.2, att: 2 }], ['pontoon', 0.18, 1, 1, { z: -12.6, att: 2 }],
      ['pontoon', 0.18, 1, 1, { z: 12.6, att: 2 }], ['cnFin', -3.2, -7.3, 0, { att: 14 }], ['cnTail', -3.6, -7.6, 0, { att: 7 }],
      ['torpedo', -2.15, 0.8, 0, { z: 2.6, att: 2 }], ['gun', -1.765, 8.1, 0, { z: -0.25, att: 1 }], ['gun', -1.765, 8.1, 0, { z: 0.25, att: 1 }],
      ['cnStrut', -1.4, 1.0, 0, { att: 2 }], ['cnPylon', -2.325, 1.7, 0, { att: 14 }], ['cnAft', -1.055, -2.7, 0, { att: 0 }]],
    paint: { cnHull: 'navyGrey', cnBow: 'navyGrey', cnAft: 'navyGrey', cnWing: 'navyGrey', pontoon: 'navyGrey', cnFin: 'navyGrey', cnTail: 'navyGrey', cnEngine: 'navyGrey', cnStrut: 'navyGrey', cnPylon: 'navyGrey' },
  },
  // [C1] the carriers (CARRIERS.md §2.4): hulls of class C from the stern forward, the flight deck's slabs over them and
  // sponsons over the side, the island on the starboard edge (on its own sponson's footing), catapults or a ski jump, the
  // wires aft on the angled port lane, Hangar Decks inside her; her guns and launchers on the sponsons, off the deck
  nimits: { // (a Nimitz-class supercarrier: four plants on three screws, four catapults, three lifts to starboard, two hangars
    // of six; two eight-cell launchers, four close-in guns and three radars on the island)
    name: 'Nimits Supercarrier', kind: 'ship', tier: 4,
    blurb: 'A 300 m supercarrier, 100,000 tonnes at 30 knots: four catapults throw her jets off the bow and the angled deck, four wires catch them coming home, and two hangars below hold twelve of them.',
    parts: [['hbMidC', -90, 0, 0], ['hbMidC', -50, 0, 0, { att: 0 }], ['hbMidC', -10, 0, 0, { att: 1 }], ['hbMidC', 30, 0, 0, { att: 2 }],
      ['hbMidC', 70, 0, 0, { att: 3 }], ['hbBowC', 120, 0, 0, { att: 4 }], ['hbSternC', -130, 0, 0, { att: 0 }],
      ['steamPlant', 0, -9.782, 0, { z: 5.01, att: 2 }], ['steamPlant', 0, -9.782, 0, { z: -5.01, att: 2 }],
      ['steamPlant', -14, -9.782, 0, { z: 5.01, att: 2 }], ['steamPlant', -14, -9.782, 0, { z: -5.01, att: 2 }],
      ['flightDeck', -130, 14.6, 0, { att: 6 }], ['flightDeck', -90, 14.6, 0, { att: 0 }], ['flightDeck', -50, 14.6, 0, { att: 1 }],
      ['flightDeck', -10, 14.6, 0, { att: 2 }], ['flightDeck', 30, 14.6, 0, { att: 3 }], ['flightDeck', 70, 14.6, 0, { att: 4 }],
      ['flightDeck', 110, 14.6, 0, { att: 5 }], ['deckSponson', -121.25, 14.6, 0, { z: -28, att: 11 }],
      ['deckSponson', -81.25, 14.6, 0, { z: -28, att: 12 }], ['deckSponson', -41.25, 14.6, 0, { z: -28, att: 13 }],
      ['deckSponson', -1.25, 14.6, 0, { z: -28, att: 14 }], ['deckSponson', 38.75, 14.6, 0, { z: -28, att: 15 }],
      ['deckSponson', 78.75, 14.6, 0, { z: -28, att: 16 }], ['catapult', 85, 15.3, 0, { att: 16 }], ['catapult', 85, 15.3, 0, { z: 12, att: 16 }],
      ['arrestGear', -121.25, 15.3, 0, { z: -21, att: 18 }], ['hangarDeck', 0, 9.5, 0, { att: 2 }], ['hangarDeck', 40, 9.5, 0, { att: 3 }],
      ['carrierIsland', -30, 25.2, 0, { z: 24, att: 13 }], ['screwXL', -145.52, -12.784, 0, { z: 8, att: 6 }],
      ['screwXL', -145.52, -12.784, 0, { z: -8, att: 6 }], ['screwXL', -145.52, -12.784, 0, { att: 6 }],
      ['rudderXL', -149.37, -12.436, 0, { z: 8, att: 6 }], ['rudderXL', -149.37, -12.436, 0, { z: -8, att: 6 }],
      ['deckSponson', -121.25, 14.6, 0, { z: 28, att: 11 }], ['deckSponson', 50, 14.6, 0, { z: 28, att: 15 }],
      ['deckSponson', -30, 14.6, 0, { z: 28, att: 13 }], ['catapult', -5, 15.3, 0, { z: -16, att: 14 }],
      ['catapult', -5, 15.3, 0, { z: -26, att: 21 }], ['acLift', 0, 14.6, 0, { z: 28, att: 14 }], ['acLift', 20, 14.6, 0, { z: 28, att: 15 }],
      ['acLift', -70, 14.6, 0, { z: 28, att: 12 }], ['pump', -80, -13, 0, { z: 0.51, att: 0 }], ['pump', -40, -13, 0, { z: 0.51, att: 1 }],
      ['pump', 40, -13, 0, { z: 0.51, att: 3 }], ['pump', 80, -13, 0, { z: 0.51, att: 4 }], ['dcLocker', 0, -12.493, 0, { z: 11.01, att: 2 }],
      ['dcLocker', 0, -12.493, 0, { z: -11.01, att: 2 }], ['dcLocker', 8, -12.932, 0, { z: 1.01, att: 2 }],
      ['dcLocker', 8, -12.932, 0, { z: -1.01, att: 2 }], ['nRadarAir', -30, 35.8, 0, { z: 24, att: 29 }],
      ['nRadarSea', -24, 35.5, 0, { z: 24, att: 29 }], ['nRadarFC', -36, 35.8, 0, { z: 24, att: 29 }],
      ['ciws', -139, 17.3, 0, { z: -37.2, att: 18 }], ['ciws', -137, 17.3, 0, { z: 33, att: 35 }], ['ciws', 90, 17.3, 0, { z: -33, att: 23 }],
      ['ciws', 50, 17.3, 0, { z: 33, att: 36 }], ['vls8', -130, 16.4, 0, { z: 33, att: 35 }], ['vls8', 82, 16.4, 0, { z: -33, att: 23 }],
      ['decoy', 30, 15.7, 0, { z: -35.5, att: 22 }], ['decoy', 45, 15.7, 0, { z: 35.5, att: 36 }], ['torpDecoy', -149, 15.5, 0, { z: 15, att: 11 }]],
    paint: { hbSternC: 'navyGrey', hbMidC: 'navyGrey', hbBowC: 'navyGrey', flightDeck: 'navyGrey', deckSponson: 'navyGrey', carrierIsland: 'navyGrey' },
    air: [null, { key: 'striker' }], // ([C3] her first hangar its stock FS-35Cs, the second Strikers: her strikes' bombers)
  },
  kusnetsoff: { // (the Kuznetsov: a carrier-cruiser with a ski jump and no catapults; anti-ship missiles and launchers along
    // her port side, one hangar)
    name: 'Admiral Kusnetsoff', kind: 'ship', tier: 4,
    blurb: 'A 260 m heavy carrier, 84,000 tonnes at 30 knots: no catapults, her jets run up a ski jump at the bow. A cruiser\'s sting too: twelve anti-ship missiles, sixteen SAM cells and four close-in guns.',
    parts: [['hbMidC', -70, 0, 0], ['hbMidC', -30, 0, 0, { att: 0 }], ['hbMidC', 10, 0, 0, { att: 1 }], ['hbMidC', 50, 0, 0, { att: 2 }],
      ['hbBowC', 100, 0, 0, { att: 3 }], ['hbSternC', -110, 0, 0, { att: 0 }], ['steamPlant', 0, -9.782, 0, { z: 5.01, att: 2 }],
      ['steamPlant', 0, -9.782, 0, { z: -5.01, att: 2 }], ['steamPlant', 14, -9.782, 0, { z: 5.01, att: 2 }],
      ['steamPlant', 14, -9.782, 0, { z: -5.01, att: 2 }], ['flightDeck', -110, 14.6, 0, { att: 5 }], ['flightDeck', -70, 14.6, 0, { att: 0 }],
      ['flightDeck', -30, 14.6, 0, { att: 1 }], ['flightDeck', 10, 14.6, 0, { att: 2 }], ['flightDeck', 50, 14.6, 0, { att: 3 }],
      ['skiJump', 88, 17, 0, { att: 4 }], ['deckSponson', -101.25, 14.6, 0, { z: -28, att: 10 }],
      ['deckSponson', -61.25, 14.6, 0, { z: -28, att: 11 }], ['deckSponson', -21.25, 14.6, 0, { z: -28, att: 12 }],
      ['deckSponson', 18.75, 14.6, 0, { z: -28, att: 13 }], ['arrestGear', -101.25, 15.3, 0, { z: -21, att: 16 }],
      ['hangarDeck', 0, 9.5, 0, { att: 2 }], ['carrierIsland', -26, 25.2, 0, { z: 22.5, att: 12 }],
      ['screwXL', -125.52, -12.784, 0, { z: 8, att: 5 }], ['screwXL', -125.52, -12.784, 0, { z: -8, att: 5 }],
      ['screwXL', -125.52, -12.784, 0, { att: 5 }], ['rudderXL', -129.37, -12.436, 0, { z: 8, att: 5 }],
      ['rudderXL', -129.37, -12.436, 0, { z: -8, att: 5 }], ['deckSponson', -30, 14.6, 0, { z: 28, att: 12 }],
      ['acLift', 10, 14.6, 0, { z: 28, att: 13 }], ['acLift', 30, 14.6, 0, { z: 28, att: 13 }], ['pump', -60, -13, 0, { z: 0.51, att: 0 }],
      ['pump', -40, -13, 0, { z: 0.51, att: 0 }], ['pump', 40, -13, 0, { z: 0.51, att: 3 }], ['pump', 60, -13, 0, { z: 0.51, att: 3 }],
      ['dcLocker', -50, -12.932, 0, { z: 1.01, att: 0 }], ['dcLocker', 50, -12.932, 0, { z: -1.01, att: 3 }],
      ['nRadarAir', -26, 35.8, 0, { z: 22.5, att: 22 }], ['nRadarSea', -20, 35.5, 0, { z: 22.5, att: 22 }],
      ['nRadarFC', -32, 35.8, 0, { z: 22.5, att: 22 }], ['ciws', -119, 17.3, 0, { z: -37.2, att: 16 }], ['ciws', 35, 17.3, 0, { z: -33, att: 19 }],
      ['ciws', -15, 17.3, 0, { z: 33, att: 28 }], ['ciws', -125, 17.3, 0, { z: 15, att: 10 }], ['vls8', -44, 16.4, 0, { z: 32, att: 28 }],
      ['vls8', -34, 16.4, 0, { z: 32, att: 28 }], ['asm4', 10, 16.4, 0, { z: -33, att: 19 }], ['asm4', 22, 16.4, 0, { z: -33, att: 19 }],
      ['asm4', -50, 16.4, 0, { z: -33, att: 17 }], ['decoy', -10, 15.7, 0, { z: -35.5, att: 18 }], ['decoy', -45, 15.7, 0, { z: 35.5, att: 28 }],
      ['torpDecoy', -129, 15.5, 0, { z: 8, att: 10 }]],
    paint: { hbSternC: 'navyDark', hbMidC: 'navyDark', hbBowC: 'navyDark', flightDeck: 'navyDark', deckSponson: 'navyDark', carrierIsland: 'navyDark' },
    air: [{ key: 'sugoi33' }], // (her Hangar Deck's Sugoi-33s, not its stock FS-35Cs)
  },
  // [C1] the carriers' own jets (kind plane, after the ships): each the jet it is built from with a tailhook
  sugoi33: { // (a carrier Flanker, the Su-33: the Sugoi-27's airframe with canards and a tailhook; bombs on the inner wing pylons
    // for a strike, where the Sugoi-27 carries radar missiles) [C1]
    name: 'Sugoi-33', kind: 'plane', tier: 3, military: true,
    blurb: 'The Sugoi-27 made for a carrier: canards for slow, nose-high approaches, a tailhook to catch the wires and a ski jump to fly off. Radar missiles, heat seekers and bombs.',
    parts: [['ruNose27', -0.1, 17.75], ['ruIRST', -1.13, 17.7, 0, { z: 0.25, att: 0 }], ['ruBody27', -0.3, 8.6], ['ruNacelle27', 1.025, 8.6, 0, { att: 2 }],
      ['ruAL31', 0.95, 2.45, 0, { att: 3 }], ['ruStinger27', 0.525, 1.8], ['ruBoom27', 0.505, 3.9, 0, { att: 3 }], ['ruFins27', -1.185, 3.6, 0, { att: 6 }],
      ['ruVentral27', 1.05, 4.0, 0, { att: 6 }], ['ruWing27', 0.2, 11.025, 0, { att: 2 }], ['ruTail27', 0.505, 2.5, 0, { att: 6 }],
      ['ruGearNoseL', 2.025, 15.0, 0, { att: 0 }], ['ruGearMainL', 2.5, 9.0, 0, { att: 3 }],
      ['cannon', 0.1, 13.0, 0, { z: 1.55, att: 2 }], ['radarMissiles', 1.95, 8.6, 0, { z: 1.3, att: 3 }], ['bombs', 0.63, 7.8, 0, { z: 4.0, att: 9 }],
      ['aam', 0.58, 6.9, 0, { z: 5.6, att: 9 }], ['aam', 0.565, 6.2, 0, { z: 6.95, att: 9 }], ['flares', 1.1, 1.95, 0, { att: 5 }], ['chaff', 1.1, 1.0, 0, { att: 5 }], ['rwrPlus', -1.045, 8.5, 0, { att: 2, skin: 'ruFlanker' }], ['radarPD', -0.038, 20.345, 0, { att: 0 }],
      ['canard', -0.6, 15.4, 0, { att: 2 }], ['tailhook', 1.05, 4.2, 0, { att: 6 }]],
    paint: { ruNose27: 'ruFlanker', ruIRST: 'ruFlanker', ruBody27: 'ruFlanker', ruNacelle27: 'ruFlanker', ruStinger27: 'ruFlanker', ruBoom27: 'ruFlanker', ruFins27: 'ruFlanker',
      ruVentral27: 'ruFlanker', ruWing27: 'ruFlanker', ruTail27: 'ruFlanker', canard: 'ruFlanker', tailhook: 'ruFlanker' },
  },
  fs35c: { // (the F-35C: the FS-35 with a tailhook for the wires) [C1]
    name: 'FS-35C', kind: 'plane', tier: 4, military: true,
    blurb: 'The FS-35 for carriers, with a tailhook to catch the wires and fly off a catapult. Stealthy, four radar missiles in its belly bays and a hidden cannon: the supercarrier\'s own fighter.',
    parts: [['us5Nose35', 0, 13.45], ['us5Intake35', 0, 9.9], ['us5Bay35', 0, 6.7], ['us5Aft35', 0, 3.6], ['us5Eng35', 0, 1.2, 0, { att: 3 }],
      ['us5Wing35', -0.02, 6.77], ['us5Tail35', 0.35, 2.45], ['us5Fins35', -1.17, 3.5, 0, { att: 3 }],
      ['us5GearN', 1.65, 11.0, 0, { att: 1 }], ['us5GearM', 1.65, 5.9, 0, { att: 2 }], ['us5Gun', -0.25, 9.0, 0, { z: -2.175, att: 1 }],
      ['flares', -1.306, 6.3, 0, { att: 2 }], ['chaff', -1.282, 5.3, 0, { att: 2 }], ['rwrPlus', -1.296, 9.6, 0, { att: 1, skin: 'lightning' }], ['radarAESA', 0.085, 14.355, 0, { att: 0 }],
      ['tailhook', 1.4, 2.8, 0, { att: 3 }]],
    paint: { us5Gun: 'lightning', tailhook: 'lightning' },
  },
};

// A template's parts as design rows (extras: z, att, skin, mm).
// What kind of ground vehicle a stock one is, for its hangar card (from its parts): a tank, a tank destroyer (a gun with no
// turret), an armoured car, an SPAA, a SAM launcher, rocket artillery, an infantry vehicle, an ATGM carrier, a technical
function groundClass(t) {
  const P = t.parts.map((r) => PARTS[r[0]]).filter(Boolean), has = (f) => P.some(f), w = (d) => d.weapon || {};
  if (t.kind === 'car') return 'Technical';
  if (has((d) => w(d).kind === 'missile' && (w(d).seek === 'air' || w(d).seek === 'clos'))) return 'SAM launcher';
  if (has((d) => w(d).kind === 'rocket' && d.aim)) return 'Rocket artillery';
  if (has((d) => w(d).kind === 'agun' && (w(d).cal || 0) >= 20) && has((d) => d.trackRadar || d.searchRadar)) return 'SPAA';
  const gun = has((d) => w(d).kind === 'tgun' && (w(d).cal || 0) >= 37);
  if (has((d) => d.troops || (d.mods && d.mods.some((m) => m.k === 'troops')))) return 'Infantry vehicle';
  if (!gun && has((d) => w(d).kind === 'missile')) return 'ATGM carrier';
  if (gun && (!has((d) => d.ring) || has((d) => d.style === 'open'))) return 'Tank destroyer'; // (a casemate gun, or a big gun in an open-topped turret)
  return gun && has((d) => d.awheel) ? 'Armoured car' : 'Tank';
}
// What class of ship a stock one is, for the hangar (§7, from its hull parts): a boat (under 25 m), a patrol boat (25-60
// m), an escort (60-120 m and under 3,000 t), a destroyer (the rest); a craft of another kind on a hull (the flying boat)
// after them; [C1] a carrier (a flight deck to fly from and a Hangar Deck) after the destroyers. { name, rank (the
// hangar's order), len (m), t (tonnes), cost }
const SHIP_CLASSES = ['Boat', 'Patrol boat', 'Escort', 'Destroyer', 'Carrier', 'Flying boat'];
function shipClass(t) {
  const ps = partsFromDesign(templateRows(t));
  let x0 = Infinity, x1 = -Infinity, kg = 0, fly = false, air = false;
  for (const p of ps) { kg += partKg(p); if (p.def.deck && p.def.deck.fly) fly = true; if (p.def.airGroup) air = true; if (p.def.shull) { const R = partRect(p); x0 = Math.min(x0, R.l); x1 = Math.max(x1, R.r); } }
  const len = x1 > x0 ? x1 - x0 : 0, tn = kg / 1000, rank = t.kind !== 'ship' ? 5 : fly && air ? 4 : len < 25 ? 0 : len < 60 ? 1 : len < 120 && tn < 3000 ? 2 : 3;
  return { name: SHIP_CLASSES[rank], rank, len, t: tn, cost: designCost(ps) };
}
function templateRows(t) {
  return t.parts.map(([type, x, y, rot, o = {}]) => {
    const q = { type, x, y, flip: x < 0, rot: rot || 0 }, skin = o.skin || (t.paint && t.paint[type]);
    if (o.z != null) q.z = o.z;
    if (o.att != null) q.att = o.att;
    if (skin) q.skin = skin;
    if (o.mm != null) q.mm = o.mm;
    return q;
  });
}
// The tab each kind of craft opens on.
const KIND_TAB = { rocket: 'command', plane: 'cabins', car: 'ground', heli: 'airEng', tank: 'hulls', drone: 'drFrame', ship: 'shHull' };

// The tray's order: the stock parts as they come, then each look-alike jet's parts together, the jets by
// generation as TEMPLATES lists them. A part belongs to the jet its name gives (FS-22 Wing), else to the first
// jet that carries it (the IRST ball to the MyG-29). A retired part (def.retired: the small turret) is left out: old
// designs keep it, but the tray no longer offers it. The armour parts go by their era (def.family), oldest first.
// Worked out once.
const PART_ERAS = ['WWII', 'Cold War', 'Modern', 'AA', 'Drones', 'Boats', 'Escorts', 'Destroyers', 'Naval', 'Carriers']; // (Drones: the bays and counter-drone kit, last in Launchers and Kit; then the ships update's, by size; [C1] the carriers' last)
// (the groups parts name for themselves, def.tray, in this order: the radar's, then the Drone kind's four tabs')
const TRAY_ORDER = ['Inside a nose', 'Outside', 'Controllers', 'Multirotor', 'Fixed wing', 'Motors', 'Batteries', 'Links', 'Cameras', 'Warheads', 'Drops', 'Missiles'];
let PART_FAMILIES = null;
function partFamilies() {
  if (PART_FAMILIES) return PART_FAMILIES;
  const of = new Map(), jets = Object.values(TEMPLATES).filter((t) => t.parts.some((r) => /^(ru[A-Z0-9]|us4|us5)/.test(r[0])));
  for (const t of jets) for (const [type] of t.parts) if (/^(ru[A-Z0-9]|us4|us5)/.test(type) && !of.has(type)) of.set(type, t.name); // [WP5] (ru then a capital: the look-alike jets' parts, not the ships' rudders)
  for (const type in PARTS) { const m = /^(FS|MyG|Sugoi)-\d+/.exec(PARTS[type].name); if (m && jets.some((t) => t.name === m[0])) of.set(type, m[0]); }
  const rank = new Map(jets.map((t, i) => [t.name, i + 1])), keys = Object.keys(PARTS).filter((k) => !PARTS[k].retired);
  // (PR #62: a family not in PART_ERAS, the stock planes' own, after them in the order it first comes, each kept together)
  const late = [];
  for (const k of keys) { const f = PARTS[k].family; if (f && !of.has(k)) { of.set(k, f); const e = PART_ERAS.indexOf(f); if (e < 0 && !late.includes(f)) late.push(f);
    rank.set(f, jets.length + 1 + (e >= 0 ? e : PART_ERAS.length + late.indexOf(f))); } }
  // a part's own tray group (def.tray: the radar sets "Inside a nose", the radars "Outside"), between the ungrouped stock
  // parts (rank 0) and the jets (1…n), in TRAY_ORDER's order
  for (const k of keys) { const g = PARTS[k].tray; if (g && !of.has(k)) { of.set(k, g); if (!rank.has(g)) rank.set(g, 0.01 * (1 + TRAY_ORDER.indexOf(g) + (TRAY_ORDER.includes(g) ? 0 : 50))); } }
  const order = keys.map((k, i) => [k, i]).sort((a, b) => (rank.get(of.get(a[0])) || 0) - (rank.get(of.get(b[0])) || 0) || a[1] - b[1]).map((e) => e[0]);
  return (PART_FAMILIES = { of, order });
}

// The Drone kind's quick-add (the big update, spec-drones §10.3): where a part tapped in the tray goes on a drone, from
// the blueprint's parts alone (no DOM: drones.test.js runs it headless). F is the frame, B the Munition Body. A pose
// { x, y, z, rot, host, att } (att: the part it hangs on; symmetry then adds a motor's mirror twin), { why } (no room of
// that kind: a toast), or null (today's rules place it). Every pose is checked clear of every part (partsClash).
// at: the middle of the view (a prop guard goes over the motor nearest it).
function droneSpotOf(type, parts, at) {
  const def = PARTS[type], r = def.drone || {}, rot = r.rot != null ? r.rot : 0, { w, h } = partDims({ def, rot }), dep = partDepth({ def });
  const role = (k) => (p) => !!(p.def.drone && p.def.drone[k]), F = parts.find(role('frame')) || null, B = parts.find(role('body')) || null;
  const pose = (x, y, z, host) => ({ def, type, x: +x.toFixed(3), y: +y.toFixed(3), z: cleanZ(+z.toFixed(3), def), rot, host, att: host });
  const free = (q) => !!q && !parts.some((o) => partsClash(q, o)), ok = (q) => (free(q) ? q : null);
  const lift = (p) => !!(p.def.thrust && p.def.air && p.def.air.kind === 'rotor' && !p.def.wing);
  // the parts under or over a footprint w × dep at (x, z) (shells, legs, guards and wings are passed through: a battery
  // goes under the frame, between the legs), and the pose stacked on the highest of them, or hung under the lowest
  const over = (x, z, all) => parts.filter((o) => {
    if (!all && (o.def.flush || isSurface(o.def))) return false;
    const R = partRect(o), oz = partZ(o), od = partDepth(o) / 2;
    return R.r > x - w / 2 + 1e-4 && R.l < x + w / 2 - 1e-4 && oz + od > z - dep / 2 + 1e-4 && oz - od < z + dep / 2 - 1e-4;
  });
  const onTop = (x, z, all) => { let H = null; for (const o of over(x, z, all)) if (!H || partRect(o).t > partRect(H).t) H = o; return H ? pose(x, partRect(H).t + h / 2, z, H) : null; };
  const under = (x, z) => { let H = null; for (const o of over(x, z)) if (!H || partRect(o).b < partRect(H).b) H = o; return H ? pose(x, partRect(H).b - h / 2, z, H) : null; };
  // first clear of the stations from x0 going back 1 cm at a time to x1
  const back = (x0, x1, mk) => { for (let x = x0; x >= x1 - 1e-9; x -= 0.01) { const q = mk(x); if (free(q)) return q; } return null; };
  if (r.frame) return F || B ? { why: 'One frame per drone' } : ok(pose(0, 0, 0, null));
  if (r.body) return F ? { why: 'A winged drone needs its own design' } : B ? { why: 'One body per drone' } : ok(pose(0, 0, 0, null));
  const H = F || B;
  if (!H) return null;
  const hz = partZ(H), R = partRect(H);
  // B along its own axis (its nose is its +y: forward at rot 3), and how far the new part reaches along it
  const ax = B && (() => { const a = partPt(B, 0, 0), b = partPt(B, 0, 1); return { x: b.x - a.x, y: b.y - a.y }; })();
  const along = ax ? Math.abs(ax.x) * w + Math.abs(ax.y) * h : 0, nose = B && partPt(B, 0, B.def.h / 2), tail = B && partPt(B, 0, -B.def.h / 2);
  const onB = (s) => partPt(B, 0, s); // (s metres from B's middle along its axis)
  if (r.fc) return F ? ok(onTop(F.x, hz)) : ok(pose(onB(0.1).x, onB(0.1).y, hz, B)); // (on top of the frame's middle; inside the body, 10 cm ahead)
  if (r.motor && lift({ def })) { // the frame's next motor station without one, front first (right before left)
    if (!F) return null;
    const tips = F.def.drone.frame.tips.map(([x, z]) => [F.x + x, hz + z]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
    const has = (x, z) => parts.some((o) => lift(o) && Math.abs(o.x - x) < 0.01 && Math.abs(partZ(o) - z) < 0.01);
    for (const [x, z] of tips) if (!has(x, z)) { const q = pose(x, R.t + h / 2, z, F); if (free(q)) return q; }
    return { why: 'Every arm has its motors: pick a bigger frame' };
  }
  if (r.motor) return B ? ok(pose(tail.x - ax.x * along / 2, tail.y - ax.y * along / 2, hz, B)) : null; // (a pusher on the body's tail)
  if (r.cell) { // under the frame 3 cm behind its middle, a second one under the first; inside the body, behind the controller
    if (F) return ok(under(F.x - 0.03, hz));
    return back(-0.12, -B.def.h / 2 + along / 2, (s) => pose(onB(s).x, onB(s).y, hz, B));
  }
  if (r.link) { // on top of the frame behind the controller (that taken: on top of the controller); on the body's back
    if (!F) return ok(pose(onB(-0.25).x, R.t + h / 2, hz, B));
    const fc = parts.find(role('fc'));
    let x = F.type === 'drFrameS' ? F.x - 0.1 : F.x - Math.round(F.def.w * 25) / 100;
    if (fc) x = Math.min(x, partRect(fc).l - w / 2 - 0.005);
    const a = pose(x, R.t + h / 2, hz, F);
    return free(a) ? a : fc ? ok(onTop(fc.x, partZ(fc))) : null;
  }
  if (r.cam) { // an FPV camera on top at the front edge (or the body's nose); a gimbal under the front edge
    if (r.cam.gimbal) return F ? back(R.r - w / 2, F.x, (x) => pose(x, R.b - h / 2, hz, F)) : ok(pose(onB(B.def.h / 2 - 0.15).x, R.b - h / 2, hz, B));
    return F ? back(R.r - w / 2, F.x, (x) => pose(x, R.t + h / 2, hz, F)) : ok(pose(onB(B.def.h / 2 - 0.15).x, R.t + h / 2, hz, B));
  }
  if (r.warhead) { // under the lowest part in the middle, its tip 2 cm past the frame's front edge; on the body's nose
    if (B) return ok(pose(nose.x + ax.x * along / 2, nose.y + ax.y * along / 2, hz, B));
    return ok(under(R.r + 0.02 - w / 2, hz));
  }
  if (def.weapon && (def.weapon.kind === 'bomb' || def.weapon.kind === 'missile')) return F ? ok(under(F.x, hz)) : ok(pose(B.x, R.b - h / 2, hz, B)); // (droppers, bombs, missiles: underneath)
  if (r.legs) return F ? ok(pose(F.x, R.b - h / 2, hz, F)) : null; // (flush: their top against the frame's underside)
  if (r.guard) { // over the motor nearest the middle of the view that has none
    const guarded = (m) => parts.some((g) => g.def.drone && g.def.drone.guard && !lift(g) && (() => { const G = partRect(g), gz = partZ(g), gd = partDepth(g) / 2; return m.x >= G.l && m.x <= G.r && m.y >= G.b && m.y <= G.t && partZ(m) >= gz - gd && partZ(m) <= gz + gd; })());
    const c = at || { x: H.x, y: H.y }, ms = parts.filter((m) => lift(m) && !(m.def.drone && m.def.drone.guard) && !guarded(m)).sort((a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y));
    for (const m of ms) { const q = pose(m.x, m.y, partZ(m), m); if (free(q)) return q; }
    return ms.length ? null : { why: 'Every motor has its guard' };
  }
  if (!B) return null;
  if (def.wing && !def.wing.control) { // a main wing on top of the body (as the Lancett's), its middle 8 cm behind the centre of mass
    let kg = 0, mx = 0;
    for (const p of parts) { const m = partKg(p); kg += m; mx += m * p.x; }
    const x = clamp((kg ? mx / kg : B.x) - 0.08, Math.min(nose.x, tail.x) + w / 2, Math.max(nose.x, tail.x) - w / 2);
    return ok(pose(x, R.t + h / 2, hz, B));
  }
  if (def.wing) return ok(pose(tail.x + ax.x * along / 2, R.t + h / 2, hz, B)); // (a tailplane on top of the body's tail)
  if (def.shape === 'vtail') { const x = tail.x + ax.x * along / 2, q = onTop(x, hz, true); return ok(q && pose(x, q.y, hz, q.host)); } // (a fin on top: on the tailplane)
  return null;
}

const Builder = {
  // The selection: `selected` is the part the panel describes; `sel` holds every selected part (several when
  // shift-clicking, box-selecting or pasting). Setting `selected` selects just that part.
  get selected() { return this._primary || null; },
  set selected(p) { this._primary = p || null; this.sel = new Set(p ? [p] : []); this.dirty = true; },
  get multi() { return this.sel.size > 1; },
  init(canvas) {
    this.canvas = canvas;
    this.parts = [];
    this.selected = null;
    this.clip = store.get('rss.clip', null); // copied parts, kept between designs
    this.cam = { x: 0, y: 8, scale: 26 };
    this.pointers = new Map();
    this.symmetry = store.get('rss.symmetry', true);
    this.grid = store.get('rss.grid', false); // 2D only: snap to a quarter-metre grid
    this.snapC = store.get('rss.snapCentre', true) !== false; // Armour and ships: a part put on top of another goes to its middle (Centre); off, where it is put
    this.xray = store.get('rss.xray', true); // armour see-through (X), while there is something inside to see
    this.xrayAir = store.get('rss.xrayAir', false) === true; // an aircraft's noses see-through, where they hold a radar set
    this.armourView = false; // the plates coloured by thickness (2D)
    this.category = 'command';
    this.name = 'Rocket';
    this.savedAs = null; // which hangar design the blueprint is, if any
    this.kind = 'rocket';
    this.history = [];
    this.future = [];
    this.bindDom();
    // the panels round the view: when one changes size, so does the part of the screen the craft shows in (the 3D view
    // keeps the craft in it; the 2D blueprint under the panels doesn't change, so it isn't drawn again for that)
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => {
        const a = this.area;
        this.area = null;
        if (!this.in3D()) return;
        const b = this.viewArea();
        if (!a || a.w !== b.w || a.h !== b.h || a.cx !== b.cx || a.cy !== b.cy) this.redraw();
      });
      for (const sel of ['#build-top', '#stats', '#palette', '#part-info']) ro.observe($(sel));
      this.keepArea = true;
    }
    const saved = store.get('rss.design', null);
    if (saved && saved.parts && saved.parts.length) {
      this.loadDesign(saved);
      const entry = saved.savedAs && this.designs().find((x) => x.name === saved.savedAs);
      if (entry) this.markSaved(entry);
    } else this.loadTemplate('hopper');
    this.buildPalette();
  },

  // ---------------------------------------------------------------- design io
  // (the big update) a design with drone bays carries the drone they hold when one was picked (#pi-dock): { key } for a
  // stock drone, { name, parts } for a saved one. Never without a bay aboard, so every other design is byte-identical.
  // [C1] likewise a design with a Hangar Deck aboard carries its air wing when one was picked (#pi-air): air, one pick per
  // Hangar Deck in part order ({ key } a stock aircraft, { name, kind, parts } a saved one, null its own stock aircraft)
  serialize() {
    const d = { name: this.name, kind: this.kind, parts: designRows(this.parts) };
    if (this.droneChoice && this.parts.some((p) => p.def.dock)) d.drone = this.droneChoice;
    if (this.airChoice && this.parts.some((p) => p.def.airGroup)) d.air = this.airChoice;
    return d;
  },
  // the bays' drone a design names, cleaned (Drone.cleanChoice), when it has a bay aboard; else null
  choiceIn(d, ps) { return d && d.drone && typeof Drone !== 'undefined' && (ps || partsFromDesign(d.parts)).some((p) => p.def.dock) ? Drone.cleanChoice(d.drone) : null; },
  // [C1] the air wing a design names, cleaned (Carrier.cleanAir), when it has a Hangar Deck aboard; else null
  airIn(d, ps) { return d && d.air && typeof Carrier !== 'undefined' && (ps = ps || partsFromDesign(d.parts)).some((p) => p.def.airGroup) ? Carrier.cleanAir(d.air, ps) : null; },
  save() { if (typeof MP !== 'undefined' && MP.borrowed) return; store.set('rss.design', { ...this.serialize(), savedAs: this.savedAs || null }); }, // (not while a match borrows the builder)
  loadDesign(d, keepHistory) {
    this.parts = partsFromDesign(d.parts);
    this.droneChoice = d.drone && typeof Drone !== 'undefined' ? Drone.cleanChoice(d.drone) : null;
    this.airChoice = this.airIn(d, this.parts);
    if (d.name) this.name = String(d.name).slice(0, 40);
    const kind = hasOwn(VEHICLE_KINDS, d.kind) ? d.kind : 'rocket';
    this.kindSymmetry(kind);
    const turned = kind !== this.kind;
    this.kind = kind;
    if (turned) this.category = KIND_TAB[kind] || this.category;
    this.renderKind();
    if (turned && typeof App !== 'undefined' && App.hint3D) App.hint3D(); // (the 3D hint's words are the kind's, a hangar design's too)
    this.linkMirrors();
    this.selected = null;
    if (!keepHistory) { this.history = []; this.future = []; }
    this.changed(!!keepHistory);
    if (!keepHistory) this.baseSnap = this.snapOf(this.serialize());
    this.renderInfo();
    if (turned && $('#palette-tabs').childElementCount) this.buildPalette(); // (once it has been built: a tab may hold no parts yet)
    if (!keepHistory || turned) this.fitView();
  },
  loadTemplate(key) {
    const t = TEMPLATES[key];
    this.savedAs = null;
    this.loadDesign({ name: t.name, kind: t.kind, parts: templateRows(t), ...(t.air ? { air: t.air } : {}) });
  },
  // Symmetry. Planes, armour, drones and ships mirror left and right (across the blueprint), rockets turn half round the stack,
  // cars and helicopters mirror front and back. The pose of the mirror copy of a part, or null when it sits on
  // the mirror line (or is a pair or a wing already).
  mirrorOf(q) {
    const def = PARTS[q.type], rot = q.rot || 0, z = partZ({ def, z: q.z });
    if (this.kind === 'plane' || this.kind === 'tank' || this.kind === 'drone' || this.kind === 'ship') return def.twinZ || zLocked(def) || Math.abs(z) < 0.01 ? null : { x: q.x, y: q.y, z: -z, rot };
    const zz = this.kind === 'rocket' && !def.twinZ ? -z : z;
    if (Math.abs(q.x) < 0.01 && Math.abs(zz - z) < 0.01) return null;
    return { x: -q.x, y: q.y, z: zz, rot: mirrorRot(rot) };
  },
  linkMirrors() {
    for (const p of this.parts) p.mirror = null;
    for (const p of this.parts) {
      const m = !p.mirror && this.mirrorOf(p);
      if (!m) continue;
      const q = this.parts.find((o) => o !== p && !o.mirror && o.type === p.type && Math.abs(o.x - m.x) < 0.01 && Math.abs(o.y - m.y) < 0.01 && Math.abs(partZ(o) - m.z) < 0.01 && (o.rot || 0) === m.rot);
      if (q) { p.mirror = q; q.mirror = p; }
    }
  },
  // A part moved or turned to a pose (and the side it is drawn facing).
  setPose(p, s) {
    p.x = +s.x.toFixed(3); p.y = +s.y.toFixed(3);
    if (s.z != null) p.z = cleanZ(+s.z.toFixed(3), p.def);
    if (s.rot != null) p.rot = s.rot & 3;
    p.flip = p.x < 0;
  },
  pose(p) { return { x: p.x, y: p.y, z: p.z, rot: p.rot || 0 }; },

  // The blueprint (2D or 3D) is drawn only when something changed: App.frame draws it on the next frame.
  // Every edit, pick, pan and zoom asks for it (input of any kind does too).
  redraw() { this.dirty = true; },
  changed(fromHistory) {
    this.redraw();
    if (!fromHistory) this.zGesture = null; // (a slider drag ends with the edit it makes)
    cleanAtt(this.parts); // (nothing attached to a part that has gone)
    this.adj = buildAdjacency(this.parts);
    this.ctrl = findControlPart(this.parts);
    this.attached = this.ctrl ? componentOf(this.ctrl.id, this.adj) : new Set();
    const ps = this.parts.filter((p) => this.attached.has(p.id));
    const adj = new Map();
    for (const p of ps) adj.set(p.id, new Set([...this.adj.get(p.id)].filter((id) => this.attached.has(id))));
    this.stages = this.ctrl ? computeStages(ps, adj, this.ctrl.id) : [];
    this.stageOf = new Map();
    this.stages.forEach((st, i) => st.forEach((id) => this.stageOf.set(id, i + 1)));
    const dv = this.ctrl ? estimateDeltaV(ps, adj, this.ctrl.id, this.stages, false) : { total: 0, perStage: [], twr: [] };
    let mass = 0, thrust = 0, tx = 0, ty = 0, tz = 0, cx = 0, cy = 0, cz = 0;
    for (const p of ps) { const m = partKg(p); mass += m; cx += m * p.x; cy += m * p.y; cz += m * partZc(p); }
    const first = new Set(this.stages[0] || []);
    for (const p of ps) if (first.has(p.id) && p.def.thrust) { const n = partPt(p, 0, -p.def.h / 2); thrust += p.def.thrust * 1000; tx += p.def.thrust * n.x; ty += p.def.thrust * n.y; tz += p.def.thrust * partZc(p); }
    this.com = mass ? { x: cx / mass, y: cy / mass, z: cz / mass } : null;
    this.cot = thrust ? { x: (tx * 1000) / thrust, y: (ty * 1000) / thrust, z: (tz * 1000) / thrust } : null;
    // planes: centre of lift (every horizontal surface, weighted by how much lift it makes per degree)
    // and the speed the wings stall at, clean and with full flaps, at sea level
    let la = 0, lx = 0, ly = 0, clS = 0, clF = 0, wingArea = 0;
    for (const p of ps) if (p.def.wing) {
      const W = wingAero(p.def, this.kind === 'plane'), wd = p.def.wing, k = wd.area * W.slope, c = partPt(p, 0, p.def.h / 4 - W.back);
      la += k; lx += k * c.x; ly += k * c.y;
      if (!wd.control) { const cm = this.kind === 'plane' && W.vortex ? wd.area * W.clMax : k * W.stall; clS += cm; clF += wd.flaps ? cm - k * 0.03 + 0.8 * wd.area : cm; wingArea += wd.area; } // (a plane's look-alike wing: its vortex lift too)
    }
    this.col = la ? { x: lx / la, y: ly / la } : null;
    const vStall = (cl) => (cl > 0 ? Math.sqrt((2 * mass * G0) / (1.225 * cl)) : 0);
    this.statsData = {
      mass, thrust, twr: thrust / (mass * EARTH.surfaceG || 1), dv: dv.total, perStage: dv.perStage, stageTwr: dv.twr,
      loose: this.parts.length - ps.length, cost: designCost(ps), fuel: ps.reduce((f, p) => f + p.fuel, 0),
      air: { stall: vStall(clS), stallFlaps: vStall(clF), wingArea, length: this.length(ps), ...(() => { const w = wingStrength(ps); return { g: mass ? w.S / (mass * G0) : 0, vne: w.vne, mmax: w.mmax }; })() },
    };
    this.statsData.radar = radarSummary(ps); // (the radar row and the Fit button)
    this.statsData.drone = this.kind === 'drone' && typeof Drone !== 'undefined' ? Drone.stats(ps) : null; // (the big update: a drone's numbers)
    // (the ships update) a ship's float, speed and stability: the parts joined to the bridge, or with no bridge yet, all of
    // them (the hull's waterline shows as soon as a segment is down)
    this.statsData.ship = this.kind === 'ship' && typeof Ship !== 'undefined' ? Ship.stats(this.ctrl ? ps : this.parts) : null;
    this.groundStats(ps, adj);
    this.renderTools();
    this.renderStats();
    if (!fromHistory) {
      const snap = JSON.stringify(this.serialize());
      if (this.history[this.history.length - 1] !== snap) {
        this.history.push(snap);
        if (this.history.length > 60) this.history.shift();
        this.future = [];
      }
      this.save();
    }
    this.renderSaveState();
    this.syncUndo();
  },
  undo() {
    if (this.drag) this.cancelDrag(); // the drag holds parts that are about to be replaced
    if (this.history.length < 2) return;
    this.future.push(this.history.pop());
    this.loadDesign(JSON.parse(this.history[this.history.length - 1]), true);
    this.save();
  },
  redo() {
    if (this.drag) this.cancelDrag();
    if (!this.future.length) return;
    const s = this.future.pop();
    this.history.push(s);
    this.loadDesign(JSON.parse(s), true);
    this.save();
  },
  syncUndo() {
    $('#btn-undo').disabled = this.history.length < 2;
    $('#btn-redo').disabled = !this.future.length;
  },

  // ---------------------------------------------------------------- geometry
  // The blueprint shows a design the way it will sit at launch (planes nose-right), so the camera works
  // in display space and parts in part space: display = R(viewRot) · part.
  get viewRot() { return VEHICLE_KINDS[this.kind].launchRot; },
  toDisp(x, y) { const c = Math.cos(this.viewRot), s = Math.sin(this.viewRot); return { x: c * x - s * y, y: s * x + c * y }; },
  toPart(x, y) { const c = Math.cos(this.viewRot), s = Math.sin(this.viewRot); return { x: c * x + s * y, y: -s * x + c * y }; },
  screenToDisp(sx, sy) {
    const r = this.canvas.getBoundingClientRect();
    return { x: this.cam.x + (sx - r.left - r.width / 2) / this.cam.scale, y: this.cam.y - (sy - r.top - r.height / 2) / this.cam.scale };
  },
  screenToWorld(sx, sy) { const d = this.screenToDisp(sx, sy); return this.toPart(d.x, d.y); },
  in3D() { return App.preview3D(); },
  // The blueprint point under the pointer (part space) and the metres per pixel there, in either view; in
  // 3D on the plane across the blueprint at depth z0. Null when the 3D view sees that plane edge-on.
  pointerToPart(sx, sy, z0 = 0) {
    if (this.in3D()) return Render3D.designPoint(sx, sy, z0);
    const w = this.screenToWorld(sx, sy);
    return { x: w.x, y: w.y, mpp: 1 / this.cam.scale };
  },
  gridOn() { return !!this.grid && !this.in3D(); },
  // The blueprint's unit of size: 1 m, and 0.1 m for a drone (the big update: a motor is 20 cm), so its zoom, grid, snap
  // reach and nudges are a tenth of a craft's. Every other kind is unchanged.
  unit() { return this.kind === 'drone' ? 0.1 : 1; },
  // The fit's closest zoom out (px a metre): 5, and 1.2 for a ship (the ships update: a 152 m destroyer fits a 360 px phone)
  zoomMin() { return this.kind === 'ship' ? 1.2 : 5; },
  // The parts under a blueprint point, the one drawn on top first (the near side, then pods, wings and
  // tail surfaces, the hull, then legs, fins and wheels), so a wing through the fuselage can be picked where
  // they cross; parts at different depths behind one another follow.
  hitParts(w) {
    const pad = isTouch ? 0.2 : 0.05;
    return sideOrder(this.parts).reverse().filter((p) => { const r = partRect(p); return w.x >= r.l - pad && w.x <= r.r + pad && w.y >= r.b - pad && w.y <= r.t + pad; });
  },
  hitPart(w) { return this.hitParts(w)[0] || null; },
  fitView() {
    this.redraw();
    if (this.in3D()) Render3D.resetCamera(true);
    if (!this.parts.length && this.kind === 'drone') { // (an empty Drone blueprint: drone-sized, its middle where the frame will go)
      const a = this.viewArea(), k = 300;
      this.cam = { x: -(a.cx - innerWidth / 2) / k, y: (a.cy - innerHeight / 2) / k, scale: k };
      return;
    }
    if (!this.parts.length) { this.cam = { x: 0, y: 6, scale: 26 }; return; }
    let l = Infinity, r = -Infinity, b = Infinity, t = -Infinity;
    for (const p of this.parts) {
      const R = partRect(p);
      for (const [x, y] of [[R.l, R.b], [R.r, R.b], [R.l, R.t], [R.r, R.t]]) {
        const d = this.toDisp(x, y);
        l = Math.min(l, d.x); r = Math.max(r, d.x); b = Math.min(b, d.y); t = Math.max(t, d.y);
      }
    }
    const area = this.viewArea(), u = this.unit(); // (a drone is a tenth the size: a tenth of the margin, ten times the zoom)
    const scale = Math.min(area.w / (r - l + 6 * u), area.h / (t - b + 4 * u));
    this.cam.scale = clamp(scale, this.zoomMin(), 60 / u);
    this.cam.x = (l + r) / 2 - (area.cx - innerWidth / 2) / this.cam.scale;
    this.cam.y = (b + t) / 2 + (area.cy - innerHeight / 2) / this.cam.scale;
  },
  // (kept until a panel or the window changes size, or the part panel comes or goes: the 3D view asks every frame)
  viewArea() {
    if (this.area) return this.area;
    const top = $('#build-top').getBoundingClientRect().bottom + (innerWidth <= 760 ? $('#stats').getBoundingClientRect().height + 8 : 0);
    let bottom = $('#palette').getBoundingClientRect().top;
    const info = $('#part-info');
    if (innerWidth <= 760 && !info.hidden) bottom = Math.min(bottom, info.getBoundingClientRect().top); // phones: above the part panel
    bottom = Math.max(bottom, top + 80);
    let left = 0;
    if (innerWidth > 760) left = $('#stats').getBoundingClientRect().right;
    let right = innerWidth;
    if (this.kind === 'tank' || this.kind === 'drone' || this.kind === 'ship') { // (P4 play-test) Armour (and drones, ships): clear of the Select/Grid/Fit column on the right (a tank's long gun went under it)
      const f = $('.fit-col').getBoundingClientRect();
      if (f.width > 0 && f.top < bottom && f.bottom > top && f.left > left + 120) {
        // (the ships update) a ship is long and low: above the column, the whole width, while that leaves her room enough
        if (this.kind === 'ship' && f.top - 6 - top >= 0.45 * (bottom - top)) bottom = f.top - 6;
        else right = f.left - 6;
      }
    }
    const a = { w: right - left, h: bottom - top, cx: (left + right) / 2, cy: (top + bottom) / 2 };
    if (this.keepArea && !$('#build-ui').hidden) this.area = a;
    return a;
  },

  // ---------------------------------------------------------------- what hangs on what
  // A part's host is what it is attached to (att). One placed before parts were attached (no att) hangs on
  // what the side view joins it to: a pod or twin part on the wing (or body) it's mounted on, a wing or tail
  // through the body, a part fixed to the side of one nearer the centre line. A part stacked on another's
  // end hangs on nothing: the stack holds it.
  hosts() {
    const byId = new Map(this.parts.map((p) => [p.id, p])), m = new Map(), eps = 0.02;
    for (const p of this.parts) { const h = p.att != null ? byId.get(p.att) : this.guessHost(p, byId); if (h && h !== p) m.set(p, h); }
    // and a part stacked on the end of an off-centre part that hangs on something (a radial booster's
    // engine and nose cone) hangs on that part
    const off = this.parts.filter((p) => !m.has(p) && p.att == null && !this.onLine(p));
    for (let more = off.length > 0; more;) {
      more = false;
      for (const p of off) {
        if (m.has(p)) continue;
        const R = partRect(p), h = this.near(p, byId).find((q) => m.has(q) && !this.onLine(q) && partsTouch(p, q) && (() => { const S = partRect(q); return Math.abs(R.t - S.b) < eps || Math.abs(S.t - R.b) < eps; })());
        if (h) { m.set(p, h); more = true; }
      }
    }
    return m;
  },
  // The parts joined to p (all of them, if the joints haven't been worked out for these parts yet).
  near(p, byId) {
    const n = this.adj && this.adj.get(p.id);
    return n ? [...n].map((id) => byId.get(id)).filter(Boolean) : this.parts.filter((q) => q !== p);
  },
  // On the craft's centre line (a pair never is: one copy each side).
  onLine(q) { return !q.def.twinZ && Math.abs(q.x) < 0.01 && Math.abs(partZc(q)) < 0.01; },
  // Does h still hold q: touching it, mounted through it, or for a wing, hanging on (or sitting on) its real
  // section out at q's depth, swept back, tapered and lifted as the 3D wing is.
  holds(h, q) { return partsTouch(q, h) || partsMounted(q, h) || (!!h.def.wing && this.wingHolds(h, q)) || (!partsMix(q, h) && partsOverlap(q, h, 0, 0) && shapesClash(q, h, -0.12)) || this.rests(h, q); }, // (or within 12 cm of its shape: set against a curved hull, then nudged along it)
  // Does q sit against h's own shape (not just its box): moved 3 cm towards it, up, down, fore, aft or across, it would
  // cut into it. (shapesClash measures a cut across the part's axis, so a ring resting on a gently rising sheer deck,
  // 2 mm above it, is metres away by that measure: only a nudge finds it.)
  rests(h, q, d = 0.03) {
    if (partsMix(q, h)) return false;
    q = this.boxAcross(q, h);
    for (const a of ['y', 'x', 'z']) for (const s of [-1, 1]) {
      const t = a === 'z' ? { ...q, z: partZ(q) + s * d } : { ...q, [a]: q[a] + s * d };
      if (partsOverlap(t, h, 0.002, 0.002) && shapesClash(t, h, 0.002)) return true;
    }
    return false;
  },
  // A part turned across h (a gun lying along a deck, h standing up) meets h's shape as its own box turned as h is:
  // the shape tests leave parts lying across each other to their boxes, which would hold it up at h's box's top.
  boxAcross(q, h) {
    const k = (q.rot || 0) & 1, kh = (h.rot || 0) & 1;
    if (k === kh || q.def.twinZ) return q;
    const { w, h: ht } = partDims(q), dp = partDepth(q), key = `box|${kh}|${w}|${ht}|${dp}`, B = this._boxDefs || (this._boxDefs = new Map());
    if (!B.has(key)) B.set(key, { type: key, body3d: 'box', w: kh ? ht : w, h: kh ? w : ht, depth: dp });
    return { def: B.get(key), type: key, x: q.x, y: q.y, z: partZ(q), rot: kh };
  },
  // Centre off: a part put on top of (dir -1) or under (dir 1) a host at its box's face slides down (up) onto the shapes
  // below it, and hangs on the part it comes to rest on, the host if it can; null when it rests on nothing (never a
  // part floating over a sheer deck at its box's top).
  // It keeps the host while it still touches or sits on it there. It never hangs on a part that turns (a gun, a turret's
  // part, a ring's top) unless the drop was aimed at that part or the host turns with it: hung on a gun barrel and
  // joined to the hull it sits beside, it would jam the turret. Resting only on such a part, or where it would jam a
  // turret anyway (against a turret's overhang and the hull), the drop is refused.
  settle(pr, host, dir, others) {
    const R = partRect(host), P = partRect(pr), col = others.filter((o) => { const S = partRect(o); return spanOverlap(S.l, S.r, P.l, P.r) > 0 && (dir < 0 ? S.b < P.t : S.t > P.b); }); // (only what lies under it)
    const bx = this.boxAcross(pr, host), sb = this.snug(bx, 'y', dir, R.t - R.b, col), sq = sb ? { ...pr, y: sb.y } : pr; // (a part lying across the deck goes down as its box)
    const under = col.filter((o) => o !== host && this.rests(o, sq));
    if (!under.length && !this.rests(host, sq)) return null; // (it came to rest on nothing)
    const turn = this.turnOf(host), on = this.holds(host, sq) ? host : under.find((o) => this.turnOf(o) === turn || !this.turns(o));
    return on && !this.jams(sq, on, others) ? { pr: sq, host: on } : null;
  },
  // Would q, hung on att, jam a turret: join one of its parts to something that doesn't turn with it (a ring beside a
  // turret, against its overhang and the hull; a ring under a carrier's flight deck)? The groups as Aim works them out,
  // with q joined where it touches.
  jams(q, att, others) {
    if (!this.adj || !(this.kind === 'tank' || this.kind === 'ship')) return false;
    const own = !!q.def.ring && !(q.rot & 3), tgOf = this.tgOf || new Map();
    if (!own && !tgOf.size) return false;
    const near = others.filter((o) => partsTouch(q, o) || partsMounted(q, o) || pylonLink(q, o));
    if (att && !near.includes(att)) near.push(att);
    if (!own && !near.some((o) => o.def.ring || tgOf.has(o.id))) return false; // (nothing that turns, nor a ring itself: it can't)
    const adj = this.adj, P = { ...q, id: '\u0000q', att: att ? att.id : null }, ids = new Set(near.map((o) => o.id));
    const A = { get: (id) => (id === P.id ? ids : ids.has(id) ? new Set([...(adj.get(id) || []), P.id]) : adj.get(id)) };
    const n = (ps, a) => Aim.groupsOfParts(ps, a).filter((g) => g.jam).length;
    return n(others.concat([P]), A) > n(others, adj);
  },
  // What a part hung on o turns with: o's turret (the innermost group it is in; a ring: the group on its top), else null
  // (the hull); an aimed part with no turret is its own (it lifts and dips).
  turnOf(o) {
    if (o.def.ring && this.tg) { const g = this.tg.find((g) => g.ring === o); if (g) return g; }
    const g = this.tgOf && this.tgOf.get(o.id);
    return g || (o.def.aim ? o : null);
  },
  turns(o) { return this.turnOf(o) != null; },
  wingHolds(w, q) {
    const A = typeof Parts3D !== 'undefined' && Parts3D.wingAt;
    if (!A || (w.rot || 0) !== 0 || w.def.shape === 'biplane') return partsMounted2D(q, w);
    const R = partRect(q), sec = A(w.def, partZ(q)), wx = w.x + sec.x, t = sec.t + 0.07;
    return sec.s <= 1.05 && spanOverlap(R.b, R.t, w.y + sec.te, w.y + sec.le) > 0.04 && R.l <= wx + t && R.r >= wx - t;
  },
  // Where the underside of a wing is, out at depth z (a biplane: its lower wing).
  underside(w, z) {
    const d = w.def, wd = d.wing || {}, A = typeof Parts3D !== 'undefined' && Parts3D.wingAt;
    if (d.shape === 'biplane') return w.x + (wd.gap || 0) / 2 + (wd.thick || 0.2) / 2 - Math.abs(z) * Math.sin(wd.dihedral || 0);
    if (A && d.wing && (w.rot || 0) === 0) { const sec = A(d, z); return w.x + sec.x + sec.t; }
    return partRect(w).r;
  },
  // How far a part goes across when the parts it hangs on (roots) move across by dz: one hanging on the
  // left copy of a pair, or a pair hanging under a part on the left, goes the other way, so it stays put
  // on what it hangs on.
  zStep(q, dz, roots, H) {
    if (!dz) return 0;
    let r = null;
    for (let h = q, n = 0; h && !r && n < 999; h = H.get(h), n++) if (roots.includes(h)) r = h;
    if (!r || r === q) return dz;
    if (r.def.twinZ && !q.def.twinZ) return partZ(q) < 0 ? -dz : dz;
    if (!r.def.twinZ && q.def.twinZ) return partZ(r) < 0 ? -dz : dz;
    return dz;
  },
  guessHost(p, byId = new Map(this.parts.map((q) => [q.id, q]))) {
    const d = p.def, R = partRect(p), others = this.near(p, byId), off = (q) => Math.abs(q.x) + Math.abs(partZc(q));
    const area = (q) => { const S = partRect(q); return Math.max(0, spanOverlap(R.l, R.r, S.l, S.r)) * Math.max(0, spanOverlap(R.b, R.t, S.b, S.t)); };
    const most = (list) => list.sort((a, b) => area(b) - area(a))[0] || null;
    if (d.pod || d.twinZ) return most(others.filter((q) => isSurface(q.def) && !q.def.twinZ && partsMounted2D(p, q))) || most(others.filter((q) => !q.def.twinZ && (partsTouch2D(p, q) || partsMounted2D(p, q))));
    if (isSurface(d)) return most(others.filter((q) => !isSurface(q.def) && !q.def.pod && partsMounted(p, q)));
    const eps = 0.02, side = others.filter((q) => {
      const S = partRect(q);
      return off(q) < off(p) - 0.01 && partsTouch(p, q) && !(Math.abs(R.t - S.b) < eps || Math.abs(S.t - R.b) < eps);
    });
    return side.sort((a, b) => off(a) - off(b))[0] || null;
  },
  // Everything hanging on these parts, and on what hangs on them, and so on (not the parts themselves).
  kidsOf(roots, H = this.hosts()) {
    const kids = new Map();
    for (const [p, h] of H) { if (!kids.has(h)) kids.set(h, []); kids.get(h).push(p); }
    const seen = new Set(roots), out = [], stack = [...roots];
    while (stack.length) for (const k of kids.get(stack.pop()) || []) if (!seen.has(k)) { seen.add(k); out.push(k); stack.push(k); }
    return out;
  },

  // ---------------------------------------------------------------- placing parts
  // Where a part can go: {x, y, z, host, att, attached, ok}. host is the part it is put against and att the
  // one it hangs on (none when it just stacks on the craft's centre line). 2D: snap() near a blueprint
  // point, against the edges of the parts there, or hanging where it was dropped when it mounts on
  // something (a wing through the fuselage, an engine or a pod on a wing); in grid mode on a quarter-metre
  // grid. 3D: attach() onto the surface under the pointer, wherever it is.

  // The depth a part can go at (x, y): `want` if that's free, else, for a pair or anything hanging on a
  // wing, the nearest free spot along the wing; null when there's none.
  zFit(type, x, y, rot, want, others) {
    const def = PARTS[type], free = (z) => { const pr = { def, type, x, y, z, rot }; return !others.some((o) => partsClash(pr, o)); };
    if (zLocked(def)) return free(0) ? 0 : null;
    const z0 = +cleanZ(want, def).toFixed(3), pr = { def, type, x, y, z: z0, rot };
    const wing = others.find((o) => o.def.wing && (partsMounted2D(pr, o) || this.wingHolds(o, pr)));
    const lim = wing ? wing.def.wing.span / 2 : Math.max(8, Math.abs(z0)); // (along a wing: no further than its tip)
    if (Math.abs(z0) <= lim && free(z0)) return z0;
    if (!wing && !def.twinZ) return null;
    const step = this.unit() < 1 ? (this.gridOn() ? 0.025 : 0.01) : this.gridOn() ? 0.25 : 0.05, lo = def.twinZ ? twinMinZ(def) : -lim;
    for (let k = 1; k * step <= 2 * lim; k++) for (const s of [1, -1]) {
      const z = +(z0 + s * k * step).toFixed(3);
      if (z >= lo && Math.abs(z) <= lim && free(z)) return z;
    }
    return null;
  },
  // What a part put against host hangs on: the host, unless it just stacks on the centre line.
  attFor(host, stack) { return host && !(stack && this.onLine(host)) ? host : null; },
  // Centre (Armour and ships): on, a part put on top of another goes to its middle, as ever; off, it goes where it is put
  // (several guns side by side on one hull segment, kit off the centre line), hanging on what it is put on. A tap on
  // the tray still puts a part where it belongs.
  freePlace() { return !this.snapC && (this.kind === 'tank' || this.kind === 'ship'); },
  setSnapCentre(on) {
    this.snapC = !!on;
    store.set('rss.snapCentre', this.snapC);
    this.renderSnapC();
    this.renderDepth();
    this.redraw();
    if (typeof App !== 'undefined' && App.hint3D) App.hint3D(); // (the 3D hint says which)
    UI.toast(this.snapC ? 'Centre on: a part put on top of another goes to its middle' : 'Centre off: parts go where you put them on a hull, deck or turret (still to the middle when put near it)');
  },
  renderSnapC() {
    const b = $('#btn-snapc');
    if (!b) return;
    b.hidden = !(this.kind === 'tank' || this.kind === 'ship');
    b.setAttribute('aria-pressed', String(this.snapC));
  },

  // A part put against the box of what it goes by (pr, free there) slides in towards it along x or z (dir ±1)
  // until it meets a shape, so on a round or tapering hull it sits on the surface rather than out at the corner
  // of the hull's box: 5 cm steps, so it never jumps through something into a gap beyond, then halving to the
  // centimetre. At most max metres; null when it can't go in at all.
  snug(pr, axis, dir, max, others) {
    // (stricter than partsClash: no allowance for old pairs or flush parts, nor the 2 cm it lets parts overlap, so a
    // part stops where it meets any shape, flush against a straight hull)
    const at = (s) => ({ ...pr, [axis]: +(pr[axis] + dir * s).toFixed(3) }), free = (q) => !others.some((o) => !partsMix(q, o) && partsOverlap(q, o, 0.002, 0.002) && shapesClash(q, o, 0.002));
    let ok = 0, s = 0.05;
    for (; s <= max + 1e-9 && free(at(s)); s += 0.05) ok = s;
    if (s <= max + 1e-9) { let lo = ok, hi = s; for (let i = 0; i < 5; i++) { const m = (lo + hi) / 2; if (free(at(m))) lo = m; else hi = m; } ok = lo; }
    const q = at(Math.floor(ok * 100) / 100);
    return free(q) ? q : ok ? at(Math.floor(ok * 20) / 20) : null;
  },

  // 2D: a good spot for a part of `type` turned by `rot` near want {x, y, z?} (z: the depth it would
  // like; default its own). radius: how far an attachment may be (default ~26 px, at least 1.4 m).
  snap(type, want, ignore, rot = 0, radius) {
    const def = PARTS[type], { w, h } = partDims({ def, rot }), others = this.parts.filter((p) => !ignore.includes(p));
    const z0 = want.z != null ? want.z : partDefaultZ(def);
    const u = this.unit(), k = this.gridOn() ? 4 / u : u < 1 ? 200 : 100; // (a drone: a 2.5 cm grid, else 5 mm)
    const g = (v) => Math.round(v * k) / k;
    if (radius == null) radius = Math.max(1.4 * u, 26 * (this.mpp || 1 / this.cam.scale));
    // against o it goes at o's depth (the near one of a pair); a pair keeps its own spread
    // (Centre off: it keeps its own depth while that is over o, else it goes to o's: a gun from the tray onto a ring off the centre line)
    const free = this.freePlace(), over = (o) => partZs(o).some((oz) => Math.abs(cleanZ(z0, def) - oz) <= partDepth(o) / 2 - 0.05);
    let own = false; // (a second look keeps its own depth on whatever lies under it there)
    const zAt = (o) => (zLocked(def) ? 0 : def.twinZ ? (o.def.twinZ ? partZ(o) : z0) : free && (own || over(o)) ? cleanZ(z0, def) : partZ(o));
    let best = null, bestD = radius;
    const consider = (x, y, o, stack) => {
      const d = Math.hypot(x - want.x, y - want.y);
      if (d >= bestD) return;
      const pr = { def, type, x, y, z: zAt(o), rot };
      if (others.some((q) => partsClash(pr, q))) return;
      if (def.twinZ && !o.def.twinZ && !partsTouch(pr, o) && !partsMounted(pr, o)) return; // (a pair out to the sides doesn't hang on what it only meets in the side view)
      best = { x, y, z: pr.z, host: o, stack }; bestD = d;
    };
    // beside a part (not stacked on its end) it then slides in until it meets its shape
    const snugged = (b) => {
      if (b.stack || isSurface(b.host.def) || isSurface(def) || this.gridOn()) return b;
      const R = partRect(b.host), dir = b.x > R.r - 1e-6 ? -1 : b.x < R.l + 1e-6 ? 1 : 0;
      if (!dir) return b;
      const q = this.snug({ def, type, x: b.x, y: b.y, z: b.z, rot }, 'x', dir, (w + R.r - R.l) / 2 - 0.05, others);
      return q ? { ...b, x: q.x } : b;
    };
    const gx = g(want.x), gy = g(want.y), flat = { def, type, x: gx, y: gy, z: z0, rot };
    // a radar set goes inside the body drawn on top under the pointer, at the station nearest it with room (else nowhere:
    // red, and the drop does nothing); never against an outside face
    if (innerRadar(def)) {
      const host = sideOrder(others).reverse().find((o) => { if (!radarHost(o.def)) return false; const R = partRect(o); return want.x >= R.l && want.x <= R.r && want.y >= R.b && want.y <= R.t; });
      const s = host && insideSpot(type, rot, host, want, others, this.radarFwd(def.radarSet.warn));
      return s ? { x: s.x, y: s.y, z: s.z, host, att: host, attached: true, ok: true } : { x: gx, y: gy, z: 0, host: null, att: null, attached: false, ok: false };
    }
    // wings and tail surfaces sit right where they are dropped, through the part they mount on; pods,
    // engines and anything else dropped on a wing hang off it there, at the first free spot along it
    const onWing = !isSurface(def) && !def.control && !def.separator && others.some((o) => o.def.wing && (partsMounted2D(flat, o) || this.wingHolds(o, flat)));
    if (isSurface(def) || def.pod || onWing) {
      const z = this.zFit(type, gx, gy, rot, z0, others), pr = { ...flat, z };
      const host = z != null && others.find((o) => (o.def.wing && !isSurface(def) ? this.wingHolds(o, pr) : partsMounted(pr, o)) && (!def.pod || isSurface(o.def)));
      if (host) return { x: gx, y: gy, z, host, att: host, attached: true, ok: true };
    }
    const around = (o) => {
      const R = partRect(o);
      consider(o.x, R.t + h / 2, o, true);
      consider(o.x, R.b - h / 2, o, true);
      const yy = clamp(g(want.y), R.b - h / 2 + 0.25 * u, R.t + h / 2 - 0.25 * u);
      consider(R.r + w / 2, yy, o); consider(R.l - w / 2, yy, o);
      consider(R.r + w / 2, R.t - h / 2, o); consider(R.l - w / 2, R.t - h / 2, o);
      consider(R.r + w / 2, R.b + h / 2, o); consider(R.l - w / 2, R.b + h / 2, o);
      // on top of or under `o`, wherever along it the pointer is, as long as the two still overlap
      if (Math.abs(g(want.x) - o.x) < (w + R.r - R.l) / 2 - 0.1 * u) { consider(g(want.x), R.t + h / 2, o, true); consider(g(want.x), R.b - h / 2, o, true); }
    };
    for (const o of others) around(o);
    const fits = (b) => free && b.stack && !isSurface(def) && !isSurface(b.host.def); // (Centre off: on top of or under it, down onto its shape, resting on something)
    const down = (b) => { const R = partRect(b.host); return this.settle({ def, type, x: b.x, y: b.y, z: b.z, rot }, b.host, b.y > (R.b + R.t) / 2 ? -1 : 1, others); };
    let st = null;
    const b0 = best, tried = new Set();
    // (one that settles on nothing, or only where it would jam a turret: the next nearest spot on another part, beside one
    // only where it really meets it)
    const meets = (b) => { const q = snugged(b); return partsTouch({ def, type, x: q.x, y: q.y, z: q.z, rot }, q.host) ? q : null; };
    while (best && fits(best) && !(st = down(best)) && tried.size < 4) {
      tried.add(best.host); best = null; bestD = radius;
      for (const o of others) if (!tried.has(o)) around(o);
      if (best && !fits(best)) best = meets(best);
    }
    if (!st && best && fits(best)) best = null;
    if (free && !best && (!b0 || fits(b0)) && !zLocked(def) && !def.twinZ && !isSurface(def) && z0 !== partDefaultZ(def)) {
      // (Centre off, a part with a depth of its own (one being moved) that went nowhere at its host's: on what lies under
      // it at its own depth, if anything, as it was placed before parts settled)
      bestD = radius; own = true;
      for (const o of others) around(o);
      if (best && fits(best)) { st = down(best); if (!st) best = null; }
      else if (best) best = meets(best); // (beside a part it really meets there, it goes there as before)
    }
    if (!best && b0 && fits(b0)) best = b0; // (red where it was put)
    if (best) {
      if (st) return { x: st.pr.x, y: st.pr.y, z: st.pr.z, host: st.host, att: st.host, attached: true, ok: true };
      best = snugged(best);
      if (fits(best) || (free && this.jams({ def, type, x: best.x, y: best.y, z: best.z, rot }, best.host, others))) return { x: best.x, y: best.y, z: best.z, host: null, att: null, attached: false, ok: false }; // (Centre off: nor beside a turret, against it and the hull, jamming it)
      return { x: best.x, y: best.y, z: best.z, host: best.host, att: free ? best.host : this.attFor(best.host, best.stack), attached: true, ok: true };
    }
    const z = this.zFit(type, gx, gy, rot, z0, others);
    // a flush part (an internal gun, a gear leg) dropped into a body is set into it, so it hangs on that body
    const into = def.flush && z != null && others.find((o) => !isSurface(o.def) && partsOverlap({ def, type, x: gx, y: gy, z, rot }, o));
    if (into) return { x: gx, y: gy, z, host: into, att: into, attached: true, ok: true };
    return { x: gx, y: gy, z: z == null ? cleanZ(z0, def) : z, host: null, att: null, attached: false, ok: z != null };
  },

  // 3D: put a part against the surface under the pointer (hit from Render3D.surfaceHit, in part space):
  // under or over a wing where the pointer is, on a fuselage's flank or back, or stacked on a part's end.
  // Wings, legs and fins go by the blueprint plane as before (null).
  attach(type, rot, hit, others) {
    const def = PARTS[type], host = hit.part;
    if (innerRadar(def)) { // (a radar set sinks into the nose under the pointer, if it has room there)
      const s = host && radarHost(host.def) && insideSpot(type, rot, host, { x: hit.x, y: hit.y }, others, this.radarFwd(def.radarSet.warn));
      return s ? { x: s.x, y: s.y, z: s.z, host, att: host, attached: true, ok: true } : { x: hit.x, y: hit.y, z: hit.z, host: null, att: null, attached: false, ok: false };
    }
    if (zLocked(def) || !host) return null;
    const { w, h } = partDims({ def, rot }), hd = partDepth({ def }) / 2, R = partRect(host), surf = isSurface(host.def), hhd = partDepth(host) / 2;
    const hz = host.def.twinZ ? (hit.z < 0 ? -1 : 1) * partZ(host) : partZ(host); // the copy of a pair that was hit
    const ax = Math.abs(hit.nx), ay = Math.abs(hit.ny), az = Math.abs(hit.nz), u = this.unit(), q = (v) => Math.round(v * (u < 1 ? 200 : 100)) / (u < 1 ? 200 : 100); // (a drone: to 5 mm)
    let x = hit.x, y = hit.y, z = hit.z, stack = false, slide = null, settle = 0;
    const free = this.freePlace(), mid = (v, c, half) => (Math.abs(v - c) < Math.min(0.3 * u, 0.15 * half) ? c : v); // (free: within 15% of the middle, still to the middle)
    if (ay >= ax && ay >= az && !surf && free && !isSurface(def)) { // (Centre off: on its top or underneath, where the pointer is; down onto its shape, not its box)
      x = mid(hit.x, host.x, R.r - R.l); z = mid(hit.z, hz, 2 * hhd); y = hit.ny > 0 ? R.t + h / 2 : R.b - h / 2;
      settle = hit.ny > 0 ? -1 : 1;
    } else if (ay >= ax && ay >= az && !surf) { x = host.x; z = hz; y = hit.ny > 0 ? R.t + h / 2 : R.b - h / 2; stack = true; } // its end: stack on it
    else if (ax >= az) { // under or over it (pods and stores always hang underneath, off their pylons)
      if (surf && def.pod && hit.nx < 0) x = this.underside(host, hit.z) + w / 2;
      else if (surf) x = hit.x + Math.sign(hit.nx) * w / 2;
      else { x = hit.nx > 0 ? R.r + w / 2 : R.l - w / 2; slide = ['x', hit.nx > 0 ? -1 : 1, (w + R.r - R.l) / 2 - 0.05]; }
    }
    else { // on its flank
      z = surf ? hit.z + Math.sign(hit.nz) * hd : hz + Math.sign(hit.nz) * (hhd + hd);
      if (!surf && (!def.twinZ || !hz)) slide = ['z', def.twinZ ? -1 : -Math.sign(hit.nz), hhd + hd - 0.05];
    }
    x = q(x); y = q(y); z = q(z);
    if (!def.twinZ && Math.abs(z) < 0.08 * u) z = 0; // onto the centre line
    z = cleanZ(z, def);
    let pr = { def, type, x, y, z, rot }, ok = !others.some((o) => partsClash(pr, o));
    if (ok && settle) { // down onto the deck's shape, not its box, resting on the host (or what stands on it there); else nowhere
      const st = this.settle(pr, host, settle, others);
      if (!st) return { x: pr.x, y: pr.y, z: pr.z, host, att: null, attached: false, ok: false };
      return { x: st.pr.x, y: st.pr.y, z: st.pr.z, host: st.host, att: st.host, attached: true, ok: true };
    }
    if (ok && slide) { // in until it meets the hull's shape, not its box
      const sq = this.snug(pr, slide[0], slide[1], slide[2], others);
      if (sq && (slide[0] !== 'z' || cleanZ(sq.z, def) === sq.z)) pr = sq;
    }
    return { x: pr.x, y: pr.y, z: pr.z, host, att: this.attFor(host, stack), attached: true, ok };
  },

  mirrorOk(type, x, y, ignore, rot = 0, z) {
    const def = PARTS[type], self = { def, type, x, y, z, rot }, m = this.mirrorOf(self);
    if (!m) return false;
    const probe = { def, type, ...m };
    if (partsClash(probe, self)) return false;
    return !this.parts.some((o) => !ignore.includes(o) && partsClash(probe, o));
  },

  // ex: {z, att (the part it hangs on), host (the part it was put against), skin, mm}. A new part takes the
  // paint of what it is put on (a wing on a stealth fuselage comes in stealth grey).
  addPart(type, x, y, rot = 0, ex = {}) {
    const def = PARTS[type];
    const att = ex.att || null, host = ex.host || att;
    const skin = ex.skin !== undefined ? cleanSkin(ex.skin, def) : host ? cleanSkin(skinOf(host), def) : null;
    const p = makePart(type, x, y, { flip: x < 0, rot, z: cleanZ(ex.z, def), att: att ? att.id : null, skin }), mm = cleanMm(ex.mm, def);
    if (mm != null) p.mm = mm;
    this.parts.push(p);
    if (this.symmetry && this.mirrorOk(type, x, y, [], rot, p.z)) {
      const s = this.mirrorOf(p), mh = att && (att.mirror || att);
      const m = makePart(type, s.x, s.y, { flip: s.x < 0, rot: s.rot, z: s.z, att: mh ? mh.id : null, skin });
      if (mm != null) m.mm = mm;
      this.parts.push(m);
      p.mirror = m; m.mirror = p;
    }
    this.selected = p;
    this.changed();
    this.renderInfo();
    Sound.click();
    // (P4 play-test) the first rack (or seat) placed in a hull or turret takes over its built-in ammunition (or crew):
    // say so, or the rounds the stats lose read as the rack taking them away
    if (att && att.def.mods && (def.rack || def.seat)) {
      const k = def.seat ? 'crew' : 'ammo', built = att.def.mods.filter((m) => m.k === k);
      const first = !this.parts.some((q) => q !== p && q !== p.mirror && q.att === att.id && (k === 'crew' ? q.def.seat : q.def.rack));
      if (first && built.length) UI.toast(k === 'ammo' ? `The ${att.def.name}'s ${built.reduce((n, m) => n + (m.rounds || 0), 0)} built-in rounds now live in your racks: the racks hold all it carries`
        : `The ${att.def.name}'s ${built.length} built-in crew step out for your seats: give a seat to each job it needs`);
    }
  },

  // Parts go with everything attached to them.
  removeParts(list) {
    const kids = this.kidsOf(list), gone = new Set([...list, ...kids]), hs = this.airChoice ? this.hangars() : null;
    this.parts = this.parts.filter((q) => !gone.has(q));
    if (hs) { const left = hs.map((h, i) => (gone.has(h) ? undefined : this.airChoice[i] || null)).filter((c) => c !== undefined); this.airChoice = left.some(Boolean) ? left : null; } // [C1] (each Hangar Deck left keeps its own pick: airChoice is by their order)
    this.selected = null;
    this.linkMirrors();
    this.changed();
    this.renderInfo();
    if (kids.length) UI.toast(`Removed ${gone.size} parts, with what was attached to ${list.length > 1 ? 'them' : 'it'} (Undo brings them back)`);
  },
  deleteSelected() {
    const p = this.selected;
    if (!p) return;
    if (this.drag && this.drag.part) this.cancelDrag();
    this.removeParts([p, p.mirror].filter(Boolean));
  },

  duplicateSelected() {
    if (this.multi) { this.paste({ parts: designRows([...this.sel]) }); return; }
    const p = this.selected;
    if (!p) return;
    // a part out on a wing: another one further along it
    const host = this.hosts().get(p);
    if (host && host.def.wing && !isSurface(p.def) && !zLocked(p.def)) {
      const z = this.zFit(p.type, p.x, p.y, p.rot || 0, partZ(p) + partDepth(p) + 0.2, this.parts);
      if (z != null) { this.addPart(p.type, p.x, p.y, p.rot || 0, { z, att: host, skin: p.skin, mm: p.mm }); return; }
    }
    const s = this.snap(p.type, { x: p.x, y: partRect(p).t + partDims(p).h / 2, z: p.z }, [], p.rot || 0);
    if (!s.ok) { UI.toast('No room to duplicate it there'); return; }
    this.addPart(p.type, s.x, s.y, p.rot || 0, { z: s.z, att: s.att, host: s.host, skin: p.skin, mm: p.mm });
  },

  // Turn the selected part (and its mirror twin) a quarter turn; while dragging from the palette, turn the
  // part being placed. If it no longer fits where it is, it moves to the nearest free spot. A part with
  // others attached turns with them, about its middle.
  rotateSelected() {
    const d = this.drag;
    if (d && d.fromPalette) { d.rot = ((d.rot || 0) + 1) & 3; if (d.last) this.dragTo(d.last.x, d.last.y); Sound.click(); return; }
    const p = this.selected;
    if (!p) { UI.toast('Select a part to rotate it (R)'); return; }
    const m = p.mirror;
    const H = this.hosts();
    if (this.kidsOf([p, m].filter(Boolean), H).length) { // with what hangs on it (and its twin, turned the mirrored way)
      this.turnGroups(m ? [[p, 1], [m, this.kind === 'plane' || this.kind === 'tank' || this.kind === 'ship' ? 1 : -1]] : [[p, 1]], H);
      return;
    }
    const k = ((p.rot || 0) + 1) & 3, ignore = [p, m].filter(Boolean);
    const s = this.snap(p.type, { x: p.x, y: p.y, z: p.z }, ignore, k);
    if (!s.ok) { UI.toast('No room to turn it here'); return; }
    this.setPose(p, { ...s, rot: k });
    if (m) {
      if (this.mirrorOk(p.type, p.x, p.y, ignore, k, p.z)) this.setPose(m, this.mirrorOf(p));
      else { p.mirror = null; m.mirror = null; }
    }
    Sound.click();
    this.changed();
    this.renderInfo();
  },
  // A quarter turn of parts (and everything attached to them) about a point.
  turnGroup(list, cx, cy) { return this.turnGroups([[list, 1, cx, cy]]); },
  // Several such turns at once, each [parts or a part, dir (1 anticlockwise, -1 clockwise), about x, y
  // (default: the part's middle)], all or none.
  turnGroups(specs, H = this.hosts()) {
    const sets = specs.map(([r, dir, cx, cy]) => { const list = Array.isArray(r) ? r : [r]; return { g: [...new Set([...list, ...this.kidsOf(list, H)])], dir, cx: cx ?? list[0].x, cy: cy ?? list[0].y }; });
    const g = [...new Set(sets.flatMap((t) => t.g))], old = g.map((p) => this.pose(p));
    for (const t of sets) for (const p of t.g) {
      const dx = p.x - t.cx, dy = p.y - t.cy;
      this.setPose(p, t.dir > 0 ? { x: t.cx - dy, y: t.cy + dx, rot: (p.rot || 0) + 1 } : { x: t.cx + dy, y: t.cy - dx, rot: (p.rot || 0) + 3 });
    }
    if (!this.groupFits(g)) { g.forEach((p, i) => this.setPose(p, old[i])); UI.toast('No room to turn them here'); return false; }
    this.linkMirrors();
    Sound.click();
    this.changed();
    this.renderInfo();
    return true;
  },

  // Move parts (with everything attached to them) by a step, across the blueprint too (dz); their mirror
  // twins follow mirrored where they fit, else they stay and stop being twins. False if there's no room.
  shift(list, dx, dy, dz = 0, H = this.hosts()) {
    const g = [...new Set([...list, ...this.kidsOf(list, H)])], inG = new Set(g), old = new Map(g.map((p) => [p, this.pose(p)]));
    const tk = new Map(list.map((p) => [p, p.mirror && !inG.has(p.mirror) ? this.kidsOf([p.mirror], H).filter((q) => !inG.has(q)) : []])); // (found before anything moves)
    for (const p of g) this.setPose(p, { x: p.x + dx, y: p.y + dy, z: p.z + this.zStep(p, dz, list, H) });
    if (!this.groupFits(g) || list.some((p) => p.mirror && inG.has(p.mirror) && partsClash(p, p.mirror))) { for (const [p, o] of old) this.setPose(p, o); return false; }
    const moved = new Set(g);
    for (const p of list) {
      const m = p.mirror;
      if (!m || inG.has(m)) continue;
      const pose = this.mirrorOf(p), kids = tk.get(p), mo = this.pose(m), ko = kids.map((q) => this.pose(q));
      if (pose) {
        this.setPose(m, pose);
        kids.forEach((q, i) => this.setPose(q, { x: ko[i].x + m.x - mo.x, y: ko[i].y + m.y - mo.y, z: ko[i].z + this.zStep(q, m.z - mo.z, [m], H) }));
        if (this.groupFits([m, ...kids])) { moved.add(m); kids.forEach((q) => moved.add(q)); continue; }
        this.setPose(m, mo); kids.forEach((q, i) => this.setPose(q, ko[i]));
      }
      p.mirror = null; m.mirror = null;
    }
    this.letGo(moved);
    return true;
  },
  // Parts that moved away from what they hang on (which stayed) no longer hang on it.
  letGo(moved) {
    const byId = new Map(this.parts.map((q) => [q.id, q]));
    for (const q of moved) { const h = byId.get(q.att); if (h && !moved.has(h) && !this.holds(h, q)) q.att = null; }
  },
  // Arrow keys: move the selected part (and its twin) by a step in screen directions, if there is room.
  nudge(dx, dy) {
    const d = this.toPart(dx, dy);
    if (!this.shift([this.selected], d.x, d.y)) { UI.toast('No room to move it there'); return; }
    this.changed();
    this.renderInfo();
  },

  // ---------------------------------------------------------------- depth and paint
  // Move the selected parts in or out across the blueprint ([ and ], or the depth slider). Wings span both
  // sides and rocket legs and fins stand all round, so they stay put.
  nudgeZ(dz) {
    let list = [...this.sel].filter((p) => !zLocked(p.def));
    if (!list.length) { UI.toast(this.selected ? `${this.selected.def.name} spans the craft: it stays on the centre line` : 'Select a part to move it in or out ([ ])'); return; }
    list = list.filter((p) => !(p.mirror && list.includes(p.mirror) && partZ(p) < 0)); // (both of a pair: the left one follows the right)
    if (!this.shift(list, 0, 0, dz)) { UI.toast('No room there'); return; }
    this.linkMirrors();
    this.changed();
    this.renderInfo();
  },
  // live: while the slider moves (no undo step until it is let go). A slider drag starts again from where
  // the parts were when it began each time, so the twin and what hangs on things are judged at the
  // depth it ends at, not on the way.
  setDepth(z, live) {
    const p = this.selected;
    if (!p || zLocked(p.def)) return;
    let G = this.zGesture;
    if (!G || G.part !== p) G = this.zGesture = { part: p, z0: partZ(p), was: this.parts.map((q) => [q, this.pose(q), q.mirror, q.att]), H: this.hosts() };
    for (const [q, o, m, a] of G.was) { this.setPose(q, o); q.mirror = m; q.att = a; }
    const dz = cleanZ(z, p.def) - G.z0;
    if (Math.abs(dz) > 1e-4 && !this.shift([p], 0, 0, dz, G.H) && !live) UI.toast('No room there');
    this.linkMirrors();
    this.changed(!!live);
    this.renderDepth(live);
  },
  withTwins(list) { return [...new Set([...list, ...list.map((p) => p.mirror).filter(Boolean)])]; },
  // What a part takes its paint from when matching: the part it hangs on, else the biggest part it's fixed to.
  hostOf(p, H = this.hosts()) {
    const byId = new Map(this.parts.map((q) => [q.id, q])), h = H.get(p);
    if (h) return h;
    const ns = [...((this.adj && this.adj.get(p.id)) || [])].map((id) => byId.get(id)).filter((q) => q && skinnable(q.def));
    return ns.sort((a, b) => b.def.w * b.def.h - a.def.w * a.def.h)[0] || null;
  },
  // Paint the selected parts and their twins (null: their own look).
  paintSel(skin) {
    const list = this.withTwins([...this.sel]).filter((p) => skinnable(p.def));
    if (!list.length) { UI.toast('Wheels, struts, chutes and shields keep their colours'); return; }
    for (const p of list) p.skin = cleanSkin(skin, p.def);
    Sound.click();
    this.changed();
    this.renderInfo();
  },
  // Match: each selected part takes the paint of what it hangs on.
  matchPaint() {
    const list = this.withTwins([...this.sel]).filter((p) => skinnable(p.def));
    const H = this.hosts();
    let n = 0;
    for (const p of list) { const h = this.hostOf(p, H); if (h) { p.skin = cleanSkin(skinOf(h), p.def); n++; } }
    if (!n) { UI.toast(this.selected ? 'It isn’t attached to anything to match' : 'Select a part to match its paint (M)'); return; }
    Sound.click();
    this.changed();
    this.renderInfo();
    UI.toast(`Matched ${n} part${n > 1 ? 's' : ''} to what ${n > 1 ? 'they hang' : 'it hangs'} on`);
  },
  // The whole craft in the paint of the selected part.
  paintAll() {
    const p = this.selected;
    if (!p) return;
    const skin = skinOf(p);
    for (const q of this.parts) if (skinnable(q.def)) q.skin = cleanSkin(skin, q.def);
    Sound.click();
    this.changed();
    this.renderInfo();
    UI.toast(skin ? `The whole craft in ${SKINS[skin].name.toLowerCase()}` : 'Every part back in its own colours');
  },

  // ---------------------------------------------------------------- several parts at once
  // Add or remove a part from the selection (shift-click, or a tap in Select mode).
  toggleSel(p) {
    if (!p) return;
    const s = new Set(this.sel);
    if (s.has(p)) s.delete(p); else s.add(p);
    this._primary = s.has(p) ? p : [...s].pop() || null;
    this.sel = s;
    this.renderInfo();
  },
  selectAll() { this.setSel(this.parts); },
  setSel(list) {
    const arr = [...new Set(list)];
    this._primary = arr[arr.length - 1] || null;
    this.sel = new Set(arr);
    this.renderInfo();
  },
  // Where a part's centre is on screen (CSS pixels), in either view; null if it can't be seen.
  partScreen(p) {
    if (this.in3D()) return Render3D.designToScreen(p.x, p.y, partZc(p));
    const r = this.canvas.getBoundingClientRect(), d = this.toDisp(p.x, p.y);
    return { x: r.left + r.width / 2 + (d.x - this.cam.x) * this.cam.scale, y: r.top + r.height / 2 - (d.y - this.cam.y) * this.cam.scale };
  },
  // A box dragged across the blueprint: everything whose centre falls inside joins the selection.
  boxSelect(x0, y0, x1, y1, add) {
    const l = Math.min(x0, x1), r = Math.max(x0, x1), t = Math.min(y0, y1), b = Math.max(y0, y1);
    const hit = this.parts.filter((p) => { const s = this.partScreen(p); return s && s.x >= l && s.x <= r && s.y >= t && s.y <= b; });
    this.setSel(add ? [...this.sel, ...hit] : hit);
    if (hit.length) Sound.click();
  },
  showBox(b) {
    const el = $('#sel-box');
    if (!b) { el.hidden = true; return; }
    el.hidden = false;
    Object.assign(el.style, { left: `${Math.min(b.sx, b.x)}px`, top: `${Math.min(b.sy, b.y)}px`, width: `${Math.abs(b.x - b.sx)}px`, height: `${Math.abs(b.y - b.sy)}px` });
  },
  // The 2D grid: parts snap to a quarter-metre grid. (In 3D they always attach right where they're dropped.)
  setGrid(on) {
    if (this.in3D()) { UI.toast('The grid is for the 2D blueprint: in 3D parts attach right where you drop them'); return; }
    this.grid = !!on;
    this.redraw();
    store.set('rss.grid', this.grid);
    $('#btn-grid').setAttribute('aria-pressed', String(this.grid));
    UI.toast(this.grid ? (this.unit() < 1 ? 'Grid on: parts snap to a 2.5 cm grid' : 'Grid on: parts snap to a quarter-metre grid') : 'Grid off: parts attach right where you drop them');
    this.renderDepth();
  },
  setSelectMode(on) {
    this.selectMode = !!on;
    const b = $('#btn-select');
    b.setAttribute('aria-pressed', String(this.selectMode));
    if (on) UI.toast(isTouch ? 'Select mode: tap parts to pick several, or drag a box round them' : 'Select mode: click parts to pick several, or drag a box round them');
  },
  // Does a set of parts (already where they would go) clear everything else?
  groupFits(group, also = []) {
    const skip = new Set([...group, ...also]);
    return !group.some((p) => this.parts.some((o) => !skip.has(o) && partsClash(p, o)));
  },
  copySel(cut) {
    const list = [...this.sel];
    if (!list.length) { UI.toast('Select parts to copy them'); return; }
    // a single part brings its mirror twin along, as the single-part buttons do, and everything attached to
    // the copied parts comes too
    const base = list.length === 1 && list[0].mirror ? [list[0], list[0].mirror] : list, parts = [...base, ...this.kidsOf(base)];
    this.clip = { kind: this.kind, parts: designRows(parts) };
    store.set('rss.clip', this.clip);
    $('#btn-paste').hidden = false;
    if (cut) { this.removeParts(base); UI.toast(`Cut ${parts.length} part${parts.length > 1 ? 's' : ''}`); } else UI.toast(`Copied ${parts.length} part${parts.length > 1 ? 's' : ''} · Ctrl+V or Paste to place`);
  },
  // Paste the copied parts at the nearest free spot above (or beside) where they came from, selected so
  // they can be dragged into place. Parts keep their depth, paint and what they hang on among themselves.
  paste(clip = this.clip) {
    if (!clip || !clip.parts || !clip.parts.length) { UI.toast('Nothing copied yet'); return; }
    const made = cleanAtt(partsFromDesign(clip.parts));
    if (!made.length) { UI.toast('Nothing copied yet'); return; }
    let b = -Infinity, t = Infinity;
    for (const p of made) { const r = partRect(p); b = Math.max(b, r.t); t = Math.min(t, r.b); }
    const h = b - t, src = made.map((p) => ({ x: p.x, y: p.y }));
    const place = (dx, dy) => { made.forEach((p, i) => this.setPose(p, { x: src[i].x + dx, y: src[i].y + dy })); return this.groupFits(made); };
    let ok = false;
    for (let k = 0; k < 120 && !ok; k++) { // up first, then out to the sides, a quarter metre at a time
      const ring = Math.floor(k / 3), side = k % 3, dy = h + 0.25 + ring * 0.5, dx = side === 0 ? 0 : (side === 1 ? 1 : -1) * (ring + 1) * 0.75;
      ok = place(dx, side === 0 ? dy : (ring + 1) * 0.5);
    }
    if (!ok) { UI.toast('No room to paste here'); return; }
    this.parts.push(...made);
    this.linkMirrors();
    if (this.symmetry) { // with symmetry on, one-sided parts get their twin, on the twin of what they hang on
      const twins = [];
      for (const p of [...made]) {
        if (p.mirror || !this.mirrorOk(p.type, p.x, p.y, [], p.rot, p.z)) continue;
        const s = this.mirrorOf(p), m = makePart(p.type, s.x, s.y, { flip: s.x < 0, rot: s.rot, z: s.z, skin: p.skin, mm: p.mm });
        this.parts.push(m); made.push(m); twins.push(m); p.mirror = m; m.mirror = p;
      }
      const byId = new Map(this.parts.map((q) => [q.id, q]));
      for (const m of twins) { const h = byId.get(m.mirror.att); m.att = h ? (h.mirror || h).id : null; }
    }
    this.linkMirrors();
    this.setSel(made);
    this.changed();
    const r = this.canvas.getBoundingClientRect();
    if (made.some((q) => { const c = this.partScreen(q); return !c || c.x < r.left || c.x > r.right || c.y < r.top || c.y > r.bottom; })) this.fitView(); // keep them in sight
    Sound.click();
    UI.toast(`Pasted ${made.length} part${made.length > 1 ? 's' : ''}: drag any of them to move them together`);
  },
  deleteSel() {
    if (!this.multi) { this.deleteSelected(); return; }
    if (this.drag && this.drag.part) this.cancelDrag();
    this.removeParts(this.withTwins([...this.sel]));
  },
  // A quarter turn of the whole selection about its middle.
  rotateSel() {
    if (!this.multi) { this.rotateSelected(); return; }
    const g = [...this.sel], k = this.gridOn() ? 4 / this.unit() : this.unit() < 1 ? 200 : 100;
    this.turnGroup(g, Math.round((g.reduce((s, p) => s + p.x, 0) / g.length) * k) / k, Math.round((g.reduce((s, p) => s + p.y, 0) / g.length) * k) / k);
  },
  nudgeSel(dx, dy) {
    if (!this.multi) { this.nudge(dx, dy); return; }
    const d = this.toPart(dx, dy);
    if (!this.shift([...this.sel], d.x, d.y)) { UI.toast('No room to move them there'); return; }
    this.linkMirrors();
    this.changed();
  },

  // ---------------------------------------------------------------- palette & panels
  // The tabs: the parts for the kind of craft being built first (a plane gets cockpits, fuselage, wings, aero
  // engines, gear and weapons), then More for everything else, since any part still goes on any craft.
  buildPalette() {
    const tabs = $('#palette-tabs'), own = (VEHICLE_KINDS[this.kind] || VEHICLE_KINDS.rocket).cats;
    if (!this.moreCats && !own.includes(this.category)) this.category = own[0];
    tabs.innerHTML = '';
    const tab = (c, extra) => {
      const b = el('button', { class: 'tab' + (extra ? ' extra' : ''), role: 'tab', 'aria-selected': String(c.id === this.category), text: c.name });
      b.addEventListener('click', () => { this.category = c.id; this.buildPalette(); });
      tabs.append(b);
    };
    for (const id of own) tab(PART_CATEGORIES.find((c) => c.id === id));
    if (this.moreCats) for (const c of PART_CATEGORIES) if (!own.includes(c.id)) tab(c, true);
    const more = el('button', { class: 'tab more', 'aria-expanded': String(!!this.moreCats), title: this.moreCats ? 'Only the parts for this kind of craft' : 'Parts for other kinds of craft too', text: this.moreCats ? 'Fewer' : 'More…' });
    more.addEventListener('click', () => { this.moreCats = !this.moreCats; this.buildPalette(); Sound.click(); });
    tabs.append(more);
    const items = $('#palette-items');
    items.innerHTML = '';
    const dpr = Math.min(devicePixelRatio || 1, 2), fam = partFamilies();
    let group = null;
    for (const type of fam.order) {
      const def = PARTS[type];
      if (def.cat !== this.category) continue;
      const g = fam.of.get(type) || null;
      if (g !== group) { group = g; if (g) items.append(el('div', { class: 'tray-group', text: g })); } // (each look-alike jet's parts together)
      const item = el('button', { class: 'part-item', title: def.desc || def.name });
      item.append(renderPartIcon(type, 56, dpr, this.viewRot)); // drawn the way the blueprint shows it
      item.append(el('span', { class: 'part-name', text: def.name }));
      item.append(el('span', { class: 'part-spec', text: this.specLine(def) }));
      if (Budget.on) item.append(el('span', { class: 'part-cost', text: money(def.cost) })); // (prices only in a battle with a budget)
      this.bindPaletteItem(item, type);
      items.append(item);
    }
    this.layout();
  },

  specLine(def) {
    if (def.ship && typeof Ship !== 'undefined') { const l = Ship.line(def); if (l) return l; } // (the ships update: a ship part's own line, in knots)
    if (def.gv) {
      const w = def.weapon, A = def.armour, r = def.searchRadar || def.trackRadar;
      // (the big update) drone bays and counter-drone kit
      if (def.dock) return `${def.dock.n} drone${def.dock.n > 1 ? 's' : ''} ≤ ${money(def.dock.budget)}`;
      if (def.cuas) { const C = def.cuas, m = (x) => (x >= 1000 ? `${+(x / 1000).toFixed(1)} km` : `${x} m`); if (C.jam) return `Jams ${m(C.jam)}`; if (C.detect) return `Hears ${m(C.detect)}`; if (C.gun) return `${m(C.gun.range)} · airburst`; if (C.laser) return `${m(C.laser.range)} · laser`; }
      if (def.cage && def.slat) return `slats ${Math.round(def.slat * 100)}%`;
      if (A && (def.outline || def.round) && A.min != null) return `${A.mm} mm · ${this.frontOf(def)} front`;
      if (def.engine) return `${def.engine.kw} kW`;
      if (w && w.kind === 'tgun') return `${w.cal} mm · ${w.reload.toFixed(1)} s`;
      if (w && w.kind === 'agun') return `${w.cal} mm · ${w.rate}/s`;
      if (r) return `${r.range / 1000} km`;
      if (def.ring) return `${def.ring.rate}°/s · ${def.ring.cap} t`;
      if (def.track || def.awheel) return `${(def.track || def.awheel).load} t`;
      if (w && w.range) return `${w.label} · ${w.range / 1000} km`;
      if (def.rack) return `${def.rack.rounds} rounds`;
      if (A) return `${A.mm} mm`;
    }
    if (def.drone) return this.droneLine(def); // (the big update: a drone part's one line)
    if (def.radarSet) { const R = def.radarSet; return R.warn ? `${R.range / 1000} km behind` : `${R.range / 1000} km ${R.cone >= 180 ? 'all round' : '±' + R.cone + '°'}`; } // (a radar: how far and where it looks)
    if (def.wing) return `${def.wing.area} m² · ${def.wing.span} m span`;
    if (def.thrust) return `${def.thrust} kN · ${def.ispVac}s`;
    if (def.fuel) return `${def.fuel} t fuel`;
    return `${def.mass} t`;
  },

  // A drone part in the tray, in a few words: "FPV · 108 km/h", "4 motors · 0.36 m", "1.6 kgf · 4.2 g/W", "50 Wh",
  // "Radio 2.5 km", "FPV 100°", "Zoom 12× · thermal", "350 mm", "frag"; a wing its area and span; else its weight.
  droneLine(def) {
    const r = def.drone, w = def.weapon, km = (m) => `${+(m / 1000).toFixed(1)} km`, L = r.link, kg = def.mass * 1000;
    if (r.fc) return `${r.fc.kind === 'fpv' ? 'FPV' : 'GPS'} · ${Math.round(r.fc.vmax * 3.6)} km/h`;
    if (r.frame) return `${r.frame.tips.length} motors · ${def.w} m`;
    if (r.motor && def.thrust) return `${+((def.thrust * 1000) / G0).toFixed(1)} kgf · ${+(def.ispSL / 3600).toFixed(1)} g/W`;
    if (r.cell) { const wh = def.fuel * 1e6; return wh >= 1000 ? `${+(wh / 1000).toFixed(1)} kWh` : `${Math.round(wh)} Wh`; }
    if (L) return L.kind === 'fibre' ? `Fibre ${km(L.range)}` : L.kind === 'sat' ? `Satellite ${km(L.range)}` : `${L.kind === 'long' ? 'Long-range' : 'Radio'} ${km(L.range)}`;
    if (r.cam) return r.cam.gimbal ? `Zoom ${Math.max(...(r.cam.zoom || [1]))}×${r.cam.thermal ? ' · thermal' : ''}` : `FPV ${r.cam.fov}°`;
    if (r.warhead) return r.warhead.pen > 0 ? `${r.warhead.pen} mm${r.warhead.tandem ? ' · tandem' : ''}` : 'frag';
    if (w && w.kind === 'bomb') return `${w.ammo} × ${w.each} kg`;
    if (w && w.kind === 'missile') return `${w.ammo} × ${w.heat || w.dmg} mm · ${km(w.range)}`;
    if (def.wing) return `${def.wing.area} m² · ${def.wing.span} m span`;
    return kg < 1 ? `${Math.round(kg * 1000)} g` : `${+kg.toFixed(1)} kg`;
  },

  bindPaletteItem(item, type) {
    let start = null;
    item.addEventListener('pointerdown', (e) => { start = { x: e.clientX, y: e.clientY, id: e.pointerId, drag: false }; });
    item.addEventListener('pointermove', (e) => {
      if (!start || start.id !== e.pointerId) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!start.drag && ((dy < -8 && Math.abs(dy) > Math.abs(dx) * 0.8) || (!isTouch && Math.hypot(dx, dy) > 6))) {
        start.drag = true;
        item.setPointerCapture(e.pointerId);
        this.drag = { type, fromPalette: true, offset: { x: 0, y: 0 }, rot: this.defaultRot(PARTS[type]) };
        this.selected = null; this.renderInfo();
        if (this.in3D()) Render3D.editView(true);
      }
      if (start.drag) this.dragTo(e.clientX, e.clientY);
    });
    const end = (e) => {
      if (!start || start.id !== e.pointerId) return;
      const wasDrag = start.drag;
      start = null;
      if (e.type === 'pointercancel') { this.cancelDrag(); return; }
      if (wasDrag) this.dropDrag(e.clientY);
      else { this.cancelDrag(); this.quickAdd(type); }
    };
    item.addEventListener('pointerup', end);
    item.addEventListener('pointercancel', end);
  },

  // Tap on a palette item: attach it somewhere sensible (on armour, where the part goes on a tank: tankSpot; on a drone,
  // droneSpot). An aimed part on a ground vehicle comes pointing forward (defaultRot), as do a drone's axial parts.
  quickAdd(type) {
    const def = PARTS[type];
    if (innerRadar(def)) return this.radarSpot(type); // (a radar set goes inside a nose: radarSpot)
    const area = this.viewArea();
    const centre = this.pointerToPart(area.cx, area.cy) || this.com || { x: 0, y: 0 };
    const rot = def.shape === 'mastdome' && this.kind === 'plane' ? 1 : this.defaultRot(def), { w: dw, h: dh } = partDims({ def, rot }); // (a mast stands up out of a plane's back: −x is up)
    let spot = this.kind === 'tank' ? this.tankSpot(type, centre) : null;
    if (this.kind === 'drone') { // (the big update) a drone's parts: on the frame's arms, on top and underneath (droneSpot)
      const s = this.droneSpot(type, centre);
      if (s && s.why) { UI.toast(s.why); return; }
      spot = s;
    }
    if (this.kind === 'ship' && typeof Ship !== 'undefined') { // (the ships update) hull segments end to end, the rest on, in and under them (Ship.spotOf)
      const s = Ship.spotOf(type, this.parts, { x: centre.x, y: centre.y, sym: this.symmetry, rot });
      if (s && s.why) { UI.toast(s.why); return; }
      if (s && s.shift) { // (a midsection in behind the bow: the bow, and what is on it, forward first)
        if (!this.shift(s.shift.parts, s.shift.dx, s.shift.dy)) { UI.toast('No room there. Drag the part into place instead.'); return; }
      }
      spot = s || (def.gv && def.place ? this.tankSpot(type, centre) : null); // (a gun house's guns and roof kit as on a tank)
    }
    // (armour with a hull or turret already: a part with nowhere of its kind left goes nowhere odd either)
    if (!spot && this.kind === 'tank' && def.place && this.parts.some((p) => p.def.place === 'hull' || p.def.place === 'ring')) { UI.toast('No room for it there. Drag the part into place instead.'); return; }
    // a spot that fits, with the part it hangs on (a wing for pods), at the first free depth there
    const fit = (t) => {
      const z = this.zFit(type, t.x, t.y, rot, t.z, this.parts);
      if (z == null) return null;
      const probe = { def, type, x: t.x, y: t.y, z, rot };
      const host = this.parts.find((o) => partsMounted(probe, o) && (!def.pod || isSurface(o.def)));
      if ((isSurface(def) || def.pod) && !host) return null;
      return { x: t.x, y: t.y, z, host: host || t.host || null, att: host || t.att || null };
    };
    if (!spot && this.parts.length && (isSurface(def) || def.pod)) {
      // planes: a main wing goes through the fuselage just behind the centre of mass, tail surfaces through
      // the rearmost hull part, a canard through the front one, pods under a wing (one more pair further
      // out along it each time)
      const g = (v) => Math.round(v * 4) / 4, hull = this.parts.filter((p) => !isSurface(p.def) && !p.def.pod && !p.def.wheel);
      const com = this.com || { x: 0, y: 0 }, tries = [];
      const rear = hull.reduce((m, p) => (!m || partRect(p).b < partRect(m).b ? p : m), null);
      const front = hull.reduce((m, p) => (!m || partRect(p).t > partRect(m).t ? p : m), null);
      const at = (y) => hull.find((p) => partRect(p).b <= y && partRect(p).t >= y) || rear;
      if (def.pod) for (const wg of this.parts.filter((p) => p.def.wing && !p.def.wing.control)) tries.push({ x: g(wg.x + def.w * 0.35), y: wg.y });
      else if (def.shape === 'vtail' && rear) for (const dy of [0, 0.5, 1]) tries.push({ x: g(partRect(rear).l - def.w / 2 + 0.25), y: g(rear.y + dy) });
      else if (def.wing && def.wing.control && type === 'canard' && front) tries.push({ x: front.x, y: g(front.y) });
      else if ((def.wing && def.wing.control) || type === 'stabilizer') { if (rear) for (const dy of [0, -0.5, 0.5]) tries.push({ x: rear.x, y: g(rear.y + dy) }); }
      else if (def.wing) for (const dy of [0, -0.5, 0.5, -1, 1]) { const y = g(com.y - def.h / 4 - 0.2 + dy), h = at(y); if (h) tries.push({ x: h.x, y }); }
      for (const t of tries) if ((spot = fit(t))) break;
    } else if (!spot && this.parts.length) {
      const centred = this.parts.filter((p) => Math.abs(p.x) < 0.01 && Math.abs(partZc(p)) < 0.01);
      const sorted = centred.sort((a, b) => partRect(b).t - partRect(a).t);
      const topP = sorted[0], botP = sorted[sorted.length - 1];
      const tries = [];
      const top = topP && { x: 0, y: partRect(topP).t + dh / 2, host: topP };
      const bottom = botP && { x: 0, y: partRect(botP).b - dh / 2, host: botP };
      const round = def.radarSet && def.radarSet.cone >= 180; // (a radar that sees all round: a rotodome, a mast)
      if (round && this.kind === 'plane') { // on top of the fuselage (−x is up) at the centre of mass, on the widest body there
        const com = this.com || { x: 0, y: 0 }, cy = Math.round(com.y * 4) / 4;
        const H = centred.filter((p) => radarHost(p.def) && partRect(p).b <= cy && partRect(p).t >= cy).sort((a, b) => (partRect(b).r - partRect(b).l) - (partRect(a).r - partRect(a).l))[0];
        if (H) tries.push({ x: partRect(H).l - dw / 2, y: cy, host: H, att: H });
      }
      if (def.side || def.leg || def.fin || def.shape === 'rcs' || def.shape === 'girder') {
        for (const p of centred) tries.push({ x: p.def.w / 2 + dw / 2, y: def.fin ? partRect(p).b + dh / 2 : p.y, host: p, att: p });
      } else if (def.control || def.chute || def.aero || round) tries.push(top, bottom);
      else tries.push(bottom, top);
      for (const t of tries.filter(Boolean)) if ((spot = fit({ ...t, z: 0 }))) break;
    }
    if (!spot) { const s = this.snap(type, centre, [], rot); spot = s.ok ? s : null; }
    // else the free attachment nearest the middle of the view, wherever it is on the craft
    if (!spot && this.parts.length) { const s = this.snap(type, centre, [], rot, Infinity); spot = s.ok && s.attached ? s : null; }
    if (!spot) { UI.toast('No room there. Drag the part into place instead.'); return; }
    this.addPart(type, spot.x, spot.y, spot.rot ?? rot, { z: spot.z, att: spot.att, host: spot.host });
    if ((this.kind === 'tank' || this.kind === 'drone' || this.kind === 'ship') && !this.in3D()) this.keepInView(this.kind === 'ship'); // (the tank seen taking shape, not under the part's card)
  },
  // Where a tapped part goes on a drone (droneSpotOf, above): a pose, { why } for a toast, or null (today's rules).
  droneSpot(type, at) { return droneSpotOf(type, this.parts, at); },
  // ---------------------------------------------------------------- radar sets (the big update)
  // The bodies a set may go in (attached, on the centre line), the front-most first along the craft's nose (planes and
  // rockets: their top end; other kinds: their right end); for a tail set, the rear-most first.
  radarFwd(warn) { const F = (PILOT[this.kind] || PILOT.rocket).F; return warn ? { x: -F.x, y: -F.y } : { x: F.x, y: F.y }; },
  radarHosts(warn) {
    const f = this.radarFwd(warn);
    const key = (p) => { const R = partRect(p); return f.y > 0.5 ? R.t : f.y < -0.5 ? -R.b : f.x > 0.5 ? R.r : -R.l; };
    return { fwd: f, list: this.parts.filter((p) => (!this.ctrl || this.attached.has(p.id)) && radarHost(p.def) && Math.abs(partZc(p)) < 0.01).sort((a, b) => key(b) - key(a)) };
  },
  // A tap on a radar set in the tray: it goes into the front of the first nose, cockpit or fuselage with room for it (a tail
  // set into the back of the last), and the jet goes see-through for a moment so you see it there. A set of the same kind
  // already aboard (forward or tail) is swapped out: the new one tries its host first.
  radarSpot(type) {
    const def = PARTS[type], rot = this.defaultRot(def), warn = !!def.radarSet.warn, { fwd, list } = this.radarHosts(warn);
    const old = this.parts.find((p) => innerRadar(p.def) && (!this.ctrl || this.attached.has(p.id)) && !!p.def.radarSet.warn === warn) || null;
    const oh = old && list.find((h) => h.id === old.att);
    const hosts = oh ? [oh, ...list.filter((h) => h !== oh)] : list, others = this.parts.filter((p) => p !== old);
    for (const H of hosts) {
      const s = insideSpot(type, rot, H, null, others, fwd);
      if (!s) continue;
      if (old) this.parts = this.parts.filter((p) => p !== old && p.att !== old.id); // (out with the old one: one step to undo, with the new one in)
      this.addPart(type, s.x, s.y, rot, { z: s.z, att: H, host: H });
      if (!this.in3D()) { // (the nose seen, not under the set's card or a button: the set brought to the middle if it is)
        this.keepInView();
        const q = this.selected, sp = q && this.partScreen(q), a = this.viewArea();
        if (sp && document.elementFromPoint(sp.x, sp.y) !== this.canvas) { this.cam.x += (sp.x - a.cx) / this.cam.scale; this.cam.y += (a.cy - sp.y) / this.cam.scale; }
      }
      UI.toast(old ? `${def.name} replaces the ${old.def.name} in the ${H.def.name}` : `${def.name} fitted in the ${H.def.name}`);
      this.peek();
      return;
    }
    UI.toast(`No room for the ${def.name} inside: try a bigger nose (a Radome has the most room) or a Radar Pod.`);
  },
  // "Fit a radar" (the warning's button): the set the front-most nose was built for (its radarFit: what its hidden radar
  // was before the big update), else a pulse-Doppler.
  fitRadar() {
    const h = this.radarHosts(false).list[0];
    this.quickAdd((h && h.def.radarFit && PARTS[h.def.radarFit] ? h.def.radarFit : 'radarPD'));
  },

  // Fit the view if any part is outside the room the panels leave it (on a phone: above the part's card). 2D.
  // (the ships update) centred: also when the craft has grown well off the middle of the view (a ship grows a segment at a
  // time, bow forward and stern aft, and was left at one side with the other empty)
  keepInView(centred) {
    this.area = null;
    const a = this.viewArea(), x0 = a.cx - a.w / 2, y0 = a.cy - a.h / 2, c = this.canvas.getBoundingClientRect(), k = this.cam.scale;
    let l = Infinity, r = -Infinity;
    for (const p of this.parts) {
      const R = partRect(p);
      for (const [x, y] of [[R.l, R.b], [R.r, R.b], [R.l, R.t], [R.r, R.t]]) {
        const d = this.toDisp(x, y), sx = c.left + c.width / 2 + (d.x - this.cam.x) * k, sy = c.top + c.height / 2 - (d.y - this.cam.y) * k;
        if (sx < x0 || sx > x0 + a.w || sy < y0 || sy > y0 + a.h) { this.fitView(); return; }
        l = Math.min(l, sx); r = Math.max(r, sx);
      }
    }
    if (centred && r > l && Math.abs((l + r) / 2 - a.cx) > 0.15 * a.w) this.fitView();
  },

  // ---------------------------------------------------------------- armour (the ground update)
  // The turn a part comes in at: an aimed part (a gun, a launcher, a dish) on a ground vehicle points forward with its
  // base down (rot 3: its own +y along +x); anything else, and every part from before, upright as always.
  defaultRot(def, kind = this.kind) {
    if (def && def.drone && def.drone.rot != null) return def.drone.rot; // (a drone's axial parts point forward: the charges, the body, the wing, the pusher)
    // a radar that looks one way faces the craft's nose (planes and rockets unturned, helicopters, cars and Armour a
    // quarter turn); a tail set faces back
    if (def && def.radarSet && def.radarSet.cone < 180) { const F = (PILOT[kind] || PILOT.rocket).F, r = F.x > 0.5 ? 3 : F.x < -0.5 ? 1 : F.y < -0.5 ? 2 : 0; return (r + (def.radarSet.warn ? 2 : 0)) & 3; }
    return def && def.aim && (isGround(kind) || isSea(kind)) ? 3 : 0; // (a ship's guns as a tank's)
  },
  // A hull's or turret's side outline in part space, turned as the part is (counter-clockwise): def.outline, else its box.
  outlineOf(p) {
    const d = p.def;
    return (d.outline || BOX_OUTLINE).map(([fx, fy]) => { const q = partPt(p, fx * d.w, fy * d.h); return [q.x, q.y]; });
  },
  // The armour other parts sit inside: hulls, turret rings and turrets.
  casings(parts = this.parts) { return parts.filter((p) => p.def.gv && (p.def.place === 'hull' || p.def.place === 'ring' || p.def.place === 'roof')); },
  // Is a point m clear inside an armour shell: within its outline (a round one: its upright cylinder) and its depth?
  within(H, x, y, z, m) {
    const d = H.def, hz = partZ(H);
    if (d.round) { const R = partRect(H); return y >= R.b + m && y <= R.t - m && Math.hypot(x - H.x, z - hz) <= d.w / 2 - m; }
    if (Math.abs(z - hz) > partDepth(H) / 2 - m) return false;
    const P = this.outlineOf(H);
    for (let i = 0; i < P.length; i++) {
      const [ax, ay] = P[i], [bx, by] = P[(i + 1) % P.length];
      if ((bx - ax) * (y - ay) - (by - ay) * (x - ax) < m * Math.hypot(bx - ax, by - ay)) return false;
    }
    return true;
  },
  // Is part (or pose) q all inside the armour: every corner of its box in one shell or another (a turret's crew sit
  // down through the ring into the hull)?
  inArmour(q, cs = this.casings(), m = 0.03) {
    const R = partRect(q), z = partZ(q), hd = partDepth(q) / 2;
    for (const x of [R.l, R.r]) for (const y of [R.b, R.t]) for (const zz of [z - hd, z + hd]) if (!cs.some((H) => H !== q && this.within(H, x, y, zz, m))) return false;
    return true;
  },
  // The flat of a part's roof: [from x, to x] (a round turret: the middle of its dome).
  roofOf(H) {
    if (H.def.round || !H.def.outline) { const R = partRect(H), k = H.def.round ? 0.3 : 0.5; return [H.x - (R.r - R.l) * k, H.x + (R.r - R.l) * k]; }
    const P = this.outlineOf(H);
    let best = null, ny = -1;
    for (let i = 0; i < P.length; i++) {
      const [ax, ay] = P[i], [bx, by] = P[(i + 1) % P.length], L = Math.hypot(bx - ax, by - ay) || 1;
      if ((ax - bx) / L > ny) { ny = (ax - bx) / L; best = [Math.min(ax, bx), Math.max(ax, bx)]; }
    }
    return best;
  },
  // How far forward a part's shape reaches at height y (its front face there), from its clash shape (2D = 3D).
  frontAt(H, y) {
    const k = (H.rot || 0) & 3, s = k & 1 ? null : clashSection(H, clashShape(H.def, H.flip), k, y);
    return s ? s[1] : partRect(H).r;
  },
  // Does an upright part (a brick or plate stood on a front) touch H's front face, within 3 cm at the nearest height
  // they share? (Against a part at another turn the clash rules only know boxes, so the snug stops at H's box: in front
  // of a nose that slopes back from the bottom, that is in the air.)
  onFront(q, H) {
    const P = partRect(q), R = partRect(H);
    let gap = Infinity;
    for (let y = Math.max(P.b, R.b); y <= Math.min(P.t, R.t) + 1e-9; y += 0.02) gap = Math.min(gap, P.l - this.frontAt(H, y));
    return gap < 0.03;
  },
  // Where a tapped part goes on a tank, by its def.place: {x, y, z, rot, host, att}, or null (the usual tap then). A hull
  // on an empty blueprint (else behind the last one); tracks and armoured wheels beside the biggest hull, symmetry
  // adding the other side; engines, crew, racks and fuel inside, the first free spot within the armour; a ring on the
  // roof, a turret on the ring; guns in the turret's front face (with no turret, the hull's), the trunnion in the face,
  // so the breech is inside, pointing forward; launchers on a bare ring, else against the turret's face or on a roof;
  // radars at the back of the roof, sights at the front, gun mounts in the middle; smoke and AA guns on the turret's
  // sides; plates and bricks on the face nearest the middle of the view (a front upright, a roof flat); skirts and
  // slats over the tracks' outer faces.
  tankSpot(type, centre) {
    const def = PARTS[type], place = def.place, parts = this.parts;
    if (!place) return null;
    const rot0 = this.defaultRot(def), dep = partDepth({ def }), piv = def.aim && def.aim.pivot != null ? def.aim.pivot : 0.5;
    const big = (f) => parts.filter((p) => f(p.def)).reduce((m, p) => (!m || p.def.w * p.def.h > m.def.w * m.def.h ? p : m), null);
    const hull = big((d) => d.place === 'hull'), tur = big((d) => d.place === 'ring');
    const pose = (x, y, z, host, rot = rot0) => ({ def, type, x: +x.toFixed(3), y: +y.toFixed(3), z: cleanZ(+z.toFixed(3), def), rot, host, att: host });
    const free = (q) => !parts.some((o) => partsClash(q, o));
    const dims = (rot = rot0) => partDims({ def, rot });
    const { w, h } = dims();
    // the gun's pivot in a face at x: an aimed part turned forward (rot 3) has its breech at x - length/2
    const into = (x) => (rot0 === 3 ? x + def.h / 2 - piv * def.h : x + w / 2);
    const steps = (n, d) => { const o = [0]; for (let k = 1; k <= n; k++) o.push(k * d, -k * d); return o; };
    if (place === 'hull') {
      if (!parts.length) return pose(0, 0.45 + h / 2, 0, null);
      const hs = parts.filter((p) => p.def.place === 'hull');
      if (!hs.length) return null;
      const last = hs.reduce((m, p) => (partRect(p).l < partRect(m).l ? p : m)), R = partRect(last), q = pose(R.l - w / 2, R.b + h / 2, partZ(last), null);
      return free(q) ? q : null;
    }
    if (!hull && !tur) return null;
    const main = tur || hull, M = partRect(main), mz = partZ(main), md = partDepth(main) / 2;
    if (place === 'side' && hull) { // beside the hull, the bottom 0.45 m below its belly; wheels 1.6 m apart from the front back
      const R = partRect(hull), y = R.b - 0.45 + h / 2, xs = def.track ? [hull.x] : [];
      if (!def.track) for (let x = R.r - w / 2 - 0.3; x >= R.l + w / 2 - 0.3; x -= 1.6) xs.push(x);
      for (const s of [1, -1]) for (const x of xs) { const q = pose(x, y, partZ(hull) + s * (partDepth(hull) / 2 + dep / 2), hull); if (free(q)) return q; }
      return null;
    }
    if (place === 'inside') {
      const seat = def.seat, crew = seat && seat !== 'driver', H = crew && tur ? tur : hull || tur, cs = this.casings();
      const R = partRect(H), hz = partZ(H), m = 0.03, ring = parts.find((p) => p.def.ring && p.att === H.id), cx = ring ? ring.x : H.x;
      const xs = [];
      for (let x = R.l + w / 2 + m + 0.005; x <= R.r - w / 2 - m; x += 0.1) xs.push(x);
      if (seat === 'driver' || def.module === 'fuel') xs.reverse(); // (the driver and the fuel up front; engines and troops at the back)
      else if (!def.engine && !def.troops) xs.sort((a, b) => Math.abs(a - cx) - Math.abs(b - cx)); // (racks and the carousel under the turret)
      const ys = [];
      if (H === tur) for (let y = R.t - h / 2 - m - 0.005; y >= R.b - h / 2; y -= 0.1) ys.push(y); // (a turret's crew sit down into its basket)
      else for (let y = R.b + h / 2 + m + 0.005; y <= R.t - h / 2 - m; y += 0.1) ys.push(y);
      for (const dz of steps(Math.floor(partDepth(H) / 0.4), 0.2)) for (const x of xs) for (const y of ys) {
        const q = pose(x, y, hz + dz, H);
        if (this.inArmour(q, cs) && free(q)) return q;
      }
      return null;
    }
    if (place === 'roof') { // a ring on the hull roof 0.3 m ahead of its middle (that taken: on the turret, a cupola)
      for (const H of [hull, tur]) {
        if (!H) continue;
        const [a, b] = this.roofOf(H), x = (a + b) / 2 + (H === hull ? 0.3 : 0), q = pose(b - a >= w ? clamp(x, a + w / 2, b - w / 2) : x, partRect(H).t + h / 2, partZ(H), H);
        if (free(q)) return q;
      }
      return null;
    }
    if (place === 'ring') { // a turret on the top ring
      for (const g of parts.filter((p) => p.def.ring && !(p.rot & 3)).sort((a, b) => partRect(b).t - partRect(a).t)) { const q = pose(g.x, partRect(g).t + h / 2, partZ(g), g); if (free(q)) return q; }
      return null;
    }
    if (place === 'front') { // in the front face at mid-height, beside or over anything already there
      const face = () => {
        for (const dy of steps(4, 0.1)) for (const dz of steps(Math.floor(md / 0.05), 0.05)) {
          const y = main.y + dy, z = mz + dz;
          if (y - h / 2 < M.b || y + h / 2 > M.t || Math.abs(dz) + dep / 2 > md) continue;
          // (a launcher isn't set into the armour like a gun's breech: its back end against the face, where the face
          // reaches furthest forward over its height)
          const x = def.flush ? into(this.frontAt(main, y)) : Math.max(...[y - h / 2, y, y + h / 2].map((yy) => this.frontAt(main, yy))) + w / 2;
          const q = pose(x, y, z, main);
          if (clear(q)) return q;
        }
        return null;
      };
      // (and clear of the gun barrels and the kit set into the armour, which a part that isn't flush could pass through)
      const clear = (q) => free(q) && (def.flush || !parts.some((o) => o.def.flush && partsOverlap(q, o)));
      if (def.flush) return face();
      // A launcher sits on top of a bare ring as the stock rocket and missile carriers have it (side by side across it,
      // its trunnion over the middle); on a turret, against its front face; else on the roof; with no turret and no
      // room up there, against the hull's front.
      const mount = (H) => {
        const [a, b] = this.roofOf(H), hz = partZ(H), hd = partDepth(H) / 2, y = partRect(H).t + h / 2, off = rot0 === 3 ? def.h / 2 - piv * def.h : 0;
        for (const dz of steps(Math.floor(hd / (dep + 0.02)), dep + 0.02)) for (let k = 0; k <= 40; k++) for (const s of k ? [-1, 1] : [1]) {
          const tx = (a + b) / 2 + s * k * 0.05;
          if (tx < a || tx > b || Math.abs(dz) + dep / 2 > hd + 0.01) continue;
          const q = pose(tx + off, y, hz + dz, H);
          if (clear(q)) return q;
        }
        return null;
      };
      for (const g of parts.filter((p) => p.def.ring && !(p.rot & 3) && !parts.some((o) => o.att === p.id && o.def.place === 'ring')).sort((a, b) => partRect(b).t - partRect(a).t)) {
        const q = mount(g);
        if (q) return q;
      }
      return (tur && face()) || mount(main) || (!tur && face()) || null;
    }
    if (place === 'top') { // on the roof: radars at the back, sights at the front, gun mounts with their pivot over the middle
      // (the big update) a roof cage over the biggest ring's turret, its bottom on the turret's roof, hung on the turret
      // (so it turns with it); a drone bay on the hull's back deck, behind the turret
      if (def.cage) {
        const rings = parts.filter((p) => p.def.ring).sort((p, q) => q.def.w * q.def.h - p.def.w * p.def.h);
        const T = rings.map((g) => parts.find((p) => p.att === g.id && p.def.place === 'ring')).find(Boolean) || tur;
        const q = T && pose(T.x, partRect(T).t + h / 2, partZ(T), T);
        if (q && free(q)) return q;
      }
      if (def.dock && hull) {
        const [a, b] = this.roofOf(hull), HR = partRect(hull), hz = partZ(hull), hd = partDepth(hull) / 2;
        for (const dz of steps(Math.floor(hd / 0.1), 0.1)) for (let x = a + w / 2 + 0.1; x + w / 2 <= b + 0.01; x += 0.1) {
          if (Math.abs(dz) + dep / 2 > hd) continue;
          const q = pose(x, HR.t + h / 2, hz + dz, hull);
          if (free(q)) return q;
        }
      }
      const [a, b] = this.roofOf(main), radar = !!(def.searchRadar || def.trackRadar), sight = def.module === 'sight';
      const x0 = radar ? a + w / 2 + 0.1 : sight ? b - w / 2 - 0.1 : rot0 === 3 ? (a + b) / 2 + def.h / 2 - piv * def.h : (a + b) / 2;
      for (const dz of steps(Math.floor(md / 0.1), 0.1)) for (let k = 0; k <= 40; k++) {
        const x = x0 + (radar ? k : -k) * 0.1, z = mz + dz;
        if (x - w / 2 < M.l - 0.5 || x + w / 2 > M.r + 0.5 || Math.abs(dz) + dep / 2 > md) continue;
        const q = pose(x, M.t + h / 2, z, main);
        if (free(q)) return q;
      }
      return null;
    }
    if (place === 'flank') { // on the turret's side (a pair, with symmetry): aimed ones pivoting over its middle, smoke up front by the roof
      for (const dy of steps(4, 0.15)) for (const s of [1, -1]) {
        const y = (def.aim ? main.y : M.t - h / 2 - 0.05) + dy, x = def.aim ? main.x + def.h / 2 - piv * def.h : this.frontAt(main, y) - w / 2 - 0.1;
        const q = pose(x, y, mz + s * (md + dep / 2), main);
        if (!free(q)) continue;
        const sq = this.snug(q, 'z', -s, md, parts); // (in against a round turret)
        return sq && cleanZ(sq.z, def) === sq.z && free(sq) ? { ...q, z: sq.z } : q;
      }
      return null;
    }
    if (place === 'face') { // the face nearest the middle of the view: a front (upright, rot 1, slid back onto it), else a roof
      const cands = [], grid = (A, B) => A.flatMap((u) => B.map((v) => [u, v]));
      for (const H of parts.filter((p) => p.def.gv && (p.def.place === 'hull' || p.def.place === 'ring'))) {
        const R = partRect(H), P = H.def.outline ? this.outlineOf(H) : null, fr = dims(1), fl = dims(0), hz = partZ(H), zs = steps(3, dep + 0.02).filter((o) => Math.abs(o) + dep / 2 <= partDepth(H) / 2 + 0.01);
        let y0 = P ? Infinity : R.b, y1 = P ? -Infinity : R.t; // (the height of its forward faces)
        if (P) for (let i = 0; i < P.length; i++) { const [ax, ay] = P[i], [bx, by] = P[(i + 1) % P.length]; if ((by - ay) / (Math.hypot(bx - ax, by - ay) || 1) > 0.3) { y0 = Math.min(y0, ay, by); y1 = Math.max(y1, ay, by); } }
        const yf = y1 > y0 ? (y0 + y1) / 2 : H.y, [a, b] = this.roofOf(H);
        // up front: beside or above and below anything there (a casemate's gun); on the roof: along it and across
        // (then 10 cm steps, for a nose that only reaches its box low down: the MBT's)
        const oys = steps(3, fr.h + 0.02), fine = steps(7, 0.1).filter((o) => !oys.some((u) => Math.abs(u - o) < 1e-6));
        cands.push({ H, rot: 1, axis: 'x', max: R.r - R.l, at: [R.r, yf], ps: grid([...oys, ...fine].filter((o) => Math.abs(o) <= (y1 - y0) / 2 + 0.01), zs).map(([oy, oz]) => [R.r + fr.w / 2 + 0.02, yf + oy, hz + oz]) });
        cands.push({ H, rot: 0, axis: 'y', max: R.t - R.b, at: [(a + b) / 2, R.t], ps: grid(steps(4, fl.w + 0.02).filter((o) => Math.abs(o) <= (b - a - fl.w) / 2 + 0.01), zs).map(([ox, oz]) => [(a + b) / 2 + ox, R.t + fl.h / 2 + 0.02, hz + oz]) });
      }
      cands.sort((p, q) => Math.hypot(p.at[0] - centre.x, p.at[1] - centre.y) - Math.hypot(q.at[0] - centre.x, q.at[1] - centre.y));
      for (const c of cands) for (const [x, y, z] of c.ps) {
        const q = pose(x, y, z, c.H, c.rot);
        if (!free(q)) continue;
        const sq = this.snug(q, c.axis, -1, c.max, parts); // (slid in until it meets the plate: then within 3 cm of it)
        if (sq && free(sq) && partsOverlap(sq, c.H, -0.03, -0.03) && (c.rot !== 1 || this.onFront(sq, c.H))) return { ...q, x: sq.x, y: sq.y };
      }
      return null;
    }
    if (place === 'skirt') { // over a track's outer face, its top level with the track's, along it
      const sides = parts.filter((p) => p.def.track).sort((a, b) => partZ(b) - partZ(a)), cz = this.com ? this.com.z || 0 : 0;
      for (const T of sides) {
        const R = partRect(T), s = Math.sign(partZ(T) - cz) || 1, z = partZ(T) + s * (partDepth(T) / 2 + dep / 2);
        for (const o of [0, -1, 1, -2, 2]) {
          const x = T.x + o * (w + 0.02);
          if (spanOverlap(x - w / 2, x + w / 2, R.l, R.r) < Math.min(w, R.r - R.l) / 3) continue;
          const q = pose(x, R.t - h / 2, z, T);
          if (free(q)) return q;
        }
      }
      return null;
    }
    return null;
  },

  // Armour (and a car carrying ground-update parts): its turret groups, what Gear, Armour and Aim make of the design
  // (each null while it can't say), and the turrets' traverse and depression sweep, 150 ms after the last edit. Other
  // craft never come here.
  groundStats(ps, adj) {
    const on = this.kind === 'tank' || this.kind === 'ship' || (this.kind === 'car' && ps.some((p) => p.def.gv)); // (a ship's turrets: their arcs and the guns' dip, as a tank's)
    clearTimeout(this.sweepT);
    this.tg = on ? Aim.groupsOfParts(ps, adj) : null;
    this.tgOf = on ? new Map() : null;
    if (!on) { this.statsData.ground = null; this.sweeps = this.sweepSig = null; return; }
    for (const g of this.tg) for (const id of g.ids) this.tgOf.set(id, g); // (outer first: the innermost wins)
    const safe = (f) => { try { return f() || null; } catch (e) { console.error(e); return null; } };
    this.statsData.ground = { gear: safe(() => Gear.stats(ps)), armour: safe(() => Armour.summary(ps)), aim: safe(() => Aim.summary(ps)) };
    const tg = this.tg;
    this.sweepT = setTimeout(() => this.landSweep(tg, ps), 150);
  },
  // The sweep's answer arrives with no input: when it changes the arcs or the warnings, they are shown again at once
  // (stats and picture). Kept by turret, in order, so an undo that brings the same turrets back draws nothing new.
  landSweep(tg, ps) {
    if (tg !== this.tg) return; // (a newer edit has its own on the way)
    this.sweeps = tg.map((g) => { try { return Aim.sweep(ps, g) || null; } catch (e) { console.error(e); return null; } });
    const r3 = (a) => Math.round(a * 1000) / 1000;
    const sig = JSON.stringify(this.sweeps.map((r) => r && [r.yawLim && [...r.yawLim].map(r3), r.dep && [...r.dep].map(r3)]));
    if (sig === this.sweepSig) return;
    this.sweepSig = sig;
    this.renderStats();
    if (this.selected && !$('#part-info').hidden) this.renderTurret();
    this.redraw();
  },
  // a traverse limit [lo, hi] (radians) in words: ±130°, or −40°/+130°
  arcText([lo, hi]) {
    const d0 = Math.round((-lo * 180) / Math.PI), d1 = Math.round((hi * 180) / Math.PI);
    return Math.abs(d0 - d1) <= 2 ? `±${Math.round((d0 + d1) / 2)}°` : `${d0 > 0 ? '−' : '+'}${Math.abs(d0)}°/${d1 < 0 ? '−' : '+'}${Math.abs(d1)}°`;
  },
  sweepOf(g) { const i = this.tg ? this.tg.indexOf(g) : -1; return (i >= 0 && this.sweeps && this.sweeps[i]) || null; },
  // a turret's main weapon: the biggest gun in it, else its tracking dish
  primaryOf(g) {
    let best = null;
    for (const p of g.members) if (p.def.aim && (p.def.weapon ? !best || !best.def.weapon || (p.def.weapon.cal || 0) > (best.def.weapon.cal || 0) : !best)) best = p;
    return best;
  },
  // The vehicle's main gun (the biggest tank gun), if any.
  mainGun(ps) { return ps.filter((p) => p.def.aim && p.def.weapon && p.def.weapon.kind === 'tgun').sort((a, b) => b.def.weapon.cal - a.def.weapon.cal)[0] || null; },
  // Who rides in it and what holds its rounds: a hull's or turret's own crew and racks (def.mods) until a seat (or a
  // rack, or the carousel) is put in it, then the placed ones (an old cab's crew does every job).
  crewOf(ps) {
    const seated = new Set(), racked = new Set(), roles = [], stores = [];
    for (const p of ps) { if (p.def.seat && p.att != null) seated.add(p.att); if ((p.def.rack || p.def.autoload) && p.att != null) racked.add(p.att); }
    for (const p of ps) {
      const d = p.def;
      if (!d.gv && d.control) roles.push('driver', 'gunner', 'loader', 'commander');
      if (d.mods) for (const m of d.mods) {
        if (m.k === 'crew' && !seated.has(p.id)) { roles.push(m.role); if (m.also) roles.push(m.also); }
        if (m.k === 'ammo' && !racked.has(p.id)) stores.push({ rounds: m.rounds || 0, autoload: m.autoload || 0 });
      }
      if (d.seat) roles.push(d.seat);
      if (d.rack) stores.push({ rounds: d.rack.rounds || 0, autoload: d.autoload || 0 });
    }
    return { roles, stores };
  },
  // A plated part's faces against a level shot: [{kind: front|rear|roof|sides|plate, mm, ang (° from upright), eff (mm)}],
  // the front ones from the top down (2D = 3D = hits: the outline is the hit shape).
  facesOf(p) {
    const d = p.def, A = d.armour, mm = p.mm != null ? p.mm : A.mm, k = (p.rot || 0) & 3, out = [], RAD = Math.PI / 180;
    const eff = (t, c) => Math.round(Math.min(t / Math.max(c, 1e-6), 6 * t));
    if (A.slab) return [{ kind: 'plate', mm, ang: 0, eff: mm }];
    if (d.round || A.round) {
      const R = A.round || {}, sl = (d.round && d.round.slope) || 0, f = mm * (R.f ?? 1);
      out.push({ kind: 'front', mm: Math.round(f), ang: sl, eff: eff(f, Math.cos(sl * RAD)) }, { kind: 'sides', mm: Math.round(mm * (R.s ?? 1)) },
        { kind: 'roof', mm: Math.round(mm * (R.t ?? 1)) }, { kind: 'rear', mm: Math.round(mm * (R.r ?? 1)) });
      return out;
    }
    if (!d.outline) return [{ kind: 'all', mm }];
    const o = d.outline, n = o.length, E = A.edge || [], open = A.open || [], fr = [];
    let roof = null, rear = null;
    for (let i = 0; i < n; i++) {
      const [x0, y0] = o[i], [x1, y1] = o[(i + 1) % n], L = Math.hypot((x1 - x0) * d.w, (y1 - y0) * d.h) || 1;
      let nx = ((y1 - y0) * d.h) / L, ny = (-(x1 - x0) * d.w) / L, my = (y0 + y1) / 2;
      for (let j = 0; j < k; j++) { const t = nx; nx = -ny; ny = t; }
      const t = Math.round(mm * (E[i] ?? 1)), f = { mm: t, open: open.includes(i), ang: Math.round(Math.acos(Math.min(1, Math.abs(nx))) / RAD), eff: eff(t, nx), my };
      if (nx > 0.3) fr.push({ kind: 'front', ...f });
      else if (ny > 0.7 && (!roof || ny > roof.ny)) roof = { kind: 'roof', ...f, ny };
      else if (nx < -0.3 && (!rear || t < rear.mm)) rear = { kind: 'rear', ...f };
    }
    out.push(...fr.sort((a, b) => b.my - a.my), { kind: 'sides', mm: Math.round(mm * (A.z ?? 1)) });
    if (roof) out.push(roof);
    if (rear) out.push(rear);
    return out;
  },
  // ...in words, for the armour control: "Glacis 45 mm at 63° → 99 mm · lower 45 mm at 53° → 75 mm · sides 40 mm"
  facesText(p) {
    const F = this.facesOf(p), fronts = F.filter((f) => f.kind === 'front').length, hull = p.def.place === 'hull', of = (k) => F.find((f) => f.kind === k);
    const fr = of('front'), sd = of('sides'), rr = of('rear'), roof = of('roof');
    if (fronts === 1 && sd && rr && fr.ang < 5 && fr.mm === sd.mm && sd.mm === rr.mm) return `${fr.mm} mm all round${roof ? ` · roof ${roof.mm} mm` : ''}`; // (a ring)
    let i = 0;
    return F.map((f) => {
      if (f.kind === 'plate') return `${f.mm} mm, on top of the plate behind it`;
      if (f.kind === 'all') return `${f.mm} mm all round`;
      const name = f.kind !== 'front' ? f.kind : i++ === 0 ? (fronts > 1 && hull ? 'Glacis' : 'Front') : 'lower';
      if (f.open) return `${name} open`;
      return `${name} ${f.mm} mm` + (f.kind === 'front' && f.ang >= 5 ? ` at ${f.ang}° → ${f.eff} mm` : '');
    }).join(' · ');
  },
  // the weakest forward plate against a level shot (mm), for the tray
  frontOf(def) { const F = this.facesOf({ def, rot: 0 }).filter((f) => f.kind === 'front' && !f.open); return F.length ? Math.min(...F.map((f) => f.eff)) : 0; },
  // power to weight (hp/t), from the engines and the mass, while Gear.stats can't say
  hptOf(ps) { let kw = 0, kg = 0; for (const p of ps) { kg += partKg(p); if (p.def.engine) kw += p.def.engine.kw || 0; } return kg ? (kw * 1.341) / (kg / 1000) : 0; },
  // What a turret's parts meet turned by a about its ring (plan view, at the heights they share): [member, other] or null.
  // Names the part that stops a turret for the warning and Test turret.
  hitAt(g, a) {
    const c = g.c, cs = Math.cos(a), sn = Math.sin(a), top = c.y, ex = 0.01;
    const obs = this.parts.filter((p) => !g.ids.has(p.id) && p !== g.ring && !p.def.inner && partRect(p).t > top + 0.05);
    for (const m of g.members) {
      if (m.def.inner || m.def.round) continue; // (a round turret's footprint is the same however it turns)
      const A = partRect(m), mz = partZ(m), mh = partDepth(m) / 2;
      const P = [[A.l, mz - mh], [A.r, mz - mh], [A.r, mz + mh], [A.l, mz + mh]].map(([x, z]) => [c.x + (x - c.x) * cs - (z - c.z) * sn, c.z + (x - c.x) * sn + (z - c.z) * cs]);
      for (const o of obs) {
        const B = partRect(o);
        if (Math.min(A.t, B.t) - Math.max(A.b, B.b) <= ex) continue;
        for (const oz of partZs(o)) {
          const oh = partDepth(o) / 2, Q = [[B.l, oz - oh], [B.r, oz - oh], [B.r, oz + oh], [B.l, oz + oh]];
          let apart = false; // (separating axes: the box's two and the turned box's two)
          for (const [ux, uz] of [[1, 0], [0, 1], [cs, sn], [-sn, cs]]) {
            const pr = (S) => S.map(([x, z]) => x * ux + z * uz), a1 = pr(P), b1 = pr(Q);
            if (Math.max(...a1) <= Math.min(...b1) + ex || Math.max(...b1) <= Math.min(...a1) + ex) { apart = true; break; }
          }
          if (!apart) return [m, o];
        }
      }
    }
    return null;
  },
  // The stats rows and warnings for armour (and for a car's ground-update parts): spec §2.5. All of them are warnings;
  // only the missing control part (a hull or crewed turret) keeps it from launching.
  groundWarnings(ps, warn) {
    const G = this.statsData.ground || {}, gear = G.gear, has = (f) => ps.some((p) => f(p.def)), tank = this.kind === 'tank', RAD = Math.PI / 180;
    const byId = new Map(ps.map((p) => [p.id, p])), runs = ps.filter((p) => p.def.track || p.def.awheel), cz = this.com ? this.com.z || 0 : 0;
    const sgn = (d) => `${d < 0 ? '−' : '+'}${Math.abs(Math.round(d))}°`;
    if (tank) {
      if (!runs.length) warn.push('Add tracks or armoured wheels beside the hull.');
      else {
        const sides = new Set(runs.map((p) => Math.sign(partZ(p) - cz)));
        if (!sides.has(1) || !sides.has(-1)) warn.push(`${runs.some((p) => p.def.track) ? 'Tracks' : 'Wheels'} on one side only: it will drive in circles.`);
        // (what stands on the ground is the lowest part: tracks over a rocket's engine never touch it)
        const low = ps.reduce((m, p) => (partRect(p).b < partRect(m).b ? p : m)), dy = Math.min(...runs.map((p) => partRect(p).b)) - partRect(low).b;
        if (dy > 0.3) warn.push(`The ${runs.some((p) => p.def.track) ? 'tracks don’t' : 'wheels don’t'} reach the ground: the ${low.def.name} sits ${dy.toFixed(1)} m lower.`);
      }
      if (!has((d) => d.engine)) warn.push('Add an engine inside the hull: without one it won’t move.');
    }
    const hpt = gear ? gear.hpt : this.hptOf(ps);
    if (runs.length && has((d) => d.engine) && hpt < 10) warn.push(`Underpowered: ${Math.round(hpt)} hp/t, it will crawl uphill.`);
    if (gear && runs.length && gear.overload > 0.05) {
      const what = runs.some((p) => p.def.track) ? 'Tracks' : 'Wheels', drop = gear.top0 != null && gear.top0 > gear.top + 0.5 ? `from ${Math.round(gear.top0)} ` : '';
      warn.push(`${what} rated for ${Math.round(gear.loadT)} t carry ${Math.round(gear.mass)} t: top speed drops ${drop}to ${Math.round(gear.top)} km/h.`);
    }
    const C = this.crewOf(ps), role = (r) => C.roles.includes(r), W = this.mainGun(ps);
    if (runs.length && !role('driver')) warn.push('No driver: it can’t move until someone takes the seat.');
    if (W && !role('gunner') && !C.roles.some((r) => r && r !== 'driver')) warn.push('No gunner: the main gun can’t fire until someone takes the seat.');
    if (W && !role('loader') && !(W.def.weapon.cal >= 100 && (has((d) => d.autoload) || C.stores.some((e) => e.autoload)))) warn.push('No loader: reloads take 50% longer.');
    if (W && !C.stores.length) warn.push(`The ${W.def.name} has only its ${W.def.weapon.ammo} ready rounds: add an Ammo Rack.`);
    if (ps.some((p) => p.def.ring && p.rot & 3)) warn.push('Turret rings work flat on the roof: parts on the ring turn with it.');
    for (const g of this.tg || []) {
      if (g.jam) {
        const a = byId.get(g.jam[0]), b = byId.get(g.jam[1]);
        warn.push(`The ${g.ring.def.name} can’t turn: the ${a ? a.def.name : 'turret'} touches both the turret and the ${b ? b.def.name : 'hull'}.`);
        continue;
      }
      if (g.mass > (g.ring.def.ring.cap || 0)) warn.push(`This turret is heavy for its ring: it turns at ${Math.round(g.rate / RAD)}°/s.`);
      const S = this.sweepOf(g);
      if (S && S.yawLim) {
        const [lo, hi] = S.yawLim, hit = this.hitAt(g, hi + 5 * RAD) || this.hitAt(g, lo - 5 * RAD);
        warn.push(`The turret stops at ${this.arcText(S.yawLim)}: beyond that ${hit ? `the ${hit[0].def.name} hits the ${hit[1].def.name}` : 'it hits the hull'}.`);
      }
      const P = this.primaryOf(g), D = S && P && ((S.deps && S.deps.get && S.deps.get(P.id)) || null), dep = D ? D.a || D : S && S.dep;
      if (dep && P && P.def.aim.el) {
        const el0 = P.def.aim.el[0], fwd = dep[0] / RAD, lim = S.yawLim;
        let worst = -Infinity, at = 0;
        for (let i = 0; i < dep.length; i++) { // (where the turret can turn to: a sector it can't reach doesn't count)
          const a = (((i * 30 + 180) % 360) - 180) * RAD;
          if ((!lim || (a >= lim[0] + 15 * RAD - 1e-6 && a <= lim[1] - 15 * RAD + 1e-6)) && dep[i] / RAD > worst) { worst = dep[i] / RAD; at = i; } // (each sector spans ±15°)
        }
        if (worst > el0 + 1.5 && worst > fwd + 1) {
          const where = at >= 4 && at <= 8 ? 'over the back deck' : 'to the side';
          warn.push(`${worst <= 0 ? `The gun only dips ${sgn(worst)}` : `The gun can’t come down below ${sgn(worst)}`} ${where} (${sgn(Math.max(el0, fwd))} forward).`);
        }
      }
    }
    for (const p of ps) if (p.def.aim && p.def.weapon && !(p.rot & 1)) { warn.push(`The ${p.def.name} points ${p.rot & 2 ? 'down' : 'up'}: turn it with R so it points forward.`); break; }
    const cs = this.casings(ps);
    for (const p of ps) if (p.def.gv && p.def.inner && !this.inArmour(p, cs, -0.02)) {
      warn.push(`The ${p.def.name} sits outside the ${cs.length ? 'hull' : 'armour'}: ${p.def.module === 'ammo' ? 'one hit can set it off' : 'one hit can knock it out'}.`);
      break;
    }
    if (gear && runs.length && gear.tip > 0 && gear.tip < 0.6) warn.push(`Top-heavy: it may tip over on side slopes (tips at ${gear.tip.toFixed(2)} g).`);
    const rs = ps.find((p) => p.def.weapon && p.def.weapon.radar);
    if (rs && !has((d) => d.trackRadar)) warn.push(`The ${rs.def.name} needs a Tracking Radar on board.`);
    if (runs.length && has((d) => d.wheel && d.wheel.drive)) warn.push('Car Wheels don’t drive with tracks or armoured wheels: they roll free.');
    if (tank && !has((d) => d.weapon && d.weapon.kind !== 'smoke')) warn.push('No gun: it can drive and capture, but not fight.');
    // (the big update) a drone's parts on a tank fly nothing; a bay that can't carry the drone picked for it carries its own
    if (has((d) => d.drone)) warn.push('Drone parts only work on a drone: carry one in a Drone Rack, Hangar or Launch Tubes.');
    if (typeof Drone !== 'undefined') for (const D of new Set(ps.filter((p) => p.def.dock).map((p) => p.def))) {
      const b = this.bayDrone(D.dock);
      if (b.why) warn.push(`The ${D.name} can’t carry the ${b.chosen} (${this.whyShort(b.why)}): it carries the ${b.name}.`);
    }
  },
  // a bay's refusal in brackets: "Too dear: $3,190 of $3,000" → "too dear", "Takes multirotors only" → "it takes multirotors only"
  whyShort(why) { const m = /^([^:]+):/.exec(why || ''), t = String(m ? m[1] : why || '').replace(/^./, (c) => c.toLowerCase()); return /^takes /.test(t) ? `it ${t}` : t; },
  // The line under the stats: "85 mm APHE 124 mm at 1 km · reload 7.0 s · turret 24°/s · gun −5°/+22° · crew 5 · pivots
  // 40°/s · climbs 28° · tips at 0.71 g · 42 rounds" (what Aim, Gear and Armour can say so far)
  groundLine(ps) {
    const G = this.statsData.ground || {}, A = G.aim, g = G.gear, out = [], sgn = (d) => `${d < 0 ? '−' : '+'}${Math.abs(Math.round(d))}°`;
    if (A) {
      const W = ps.find((p) => p.def.aim && p.def.weapon && p.def.name === A.gun), w = W && W.def.weapon, sh = w && w.shells && typeof SHELLS !== 'undefined' && SHELLS[w.shells[0]];
      out.push(sh ? `${w.cal} mm ${sh.label} ${A.pen1k} mm at 1 km` : `${A.gun}${A.pen1k ? ` ${A.pen1k} mm` : ''}`);
      if (w && w.kind === 'agun') out.push(`${w.rate} rounds/s`); else if (A.reload) out.push(`reload ${A.reload.toFixed(1)} s`);
      const tg = W && this.tgOf && this.tgOf.get(W.id);
      out.push(tg && tg.jam ? 'turret jammed' : A.trav ? `${tg ? 'turret' : 'traverse'} ${Math.round(A.trav)}°/s` : 'fixed');
      if (A.el) out.push(`gun ${sgn(A.el[0])}/${sgn(A.el[1])}`);
    }
    const crew = A ? A.crew : G.armour && G.armour.crew;
    if (crew) out.push(`crew ${crew}`);
    if (g) { if (g.pivot) out.push(`pivots ${Math.round(g.pivot)}°/s`); if (g.climb) out.push(`climbs ${Math.round(g.climb)}°`); if (g.tip) out.push(`tips at ${g.tip.toFixed(2)} g`); }
    const rounds = A ? A.rounds : G.armour && G.armour.rounds;
    if (rounds) out.push(`${rounds} rounds`);
    // (the big update) the drones its bays carry: "drones: Bumble FPV ×3"
    const bays = typeof Drone !== 'undefined' ? ps.filter((p) => p.def.dock) : [];
    if (bays.length) { const n = new Map(); for (const p of bays) { const b = this.bayDrone(p.def.dock); n.set(b.name, (n.get(b.name) || 0) + b.n); } out.push(`drones: ${[...n].map(([k, v]) => `${k} ×${v}`).join(', ')}`); }
    return out.join(' · ');
  },

  // X-ray (X): the armour goes see-through and what is inside it shows: crew, ammunition, engines, fuel (parts.js draws
  // it in 2D through PartPaint.xray, Parts3D in 3D). Offered while something on the design sits inside armour; on unless
  // switched off (rss.xray). The armour view (2D) colours each plate by how thick it is against a level shot.
  // Aircraft (the big update's radar sets, inside noses): their own X-ray switch, off unless switched on (rss.xrayAir), and a
  // 1.6 s peek after a set is fitted, swapped or dropped. Armour keeps its own (rss.xray), as before.
  xrayAvail() { return this.parts.some((p) => p.def.mods || p.def.inner); },
  xrayArmour() { return this.parts.some((p) => p.def.gv && (p.def.mods || p.def.inner)); },
  xrayOn() { return this.xrayArmour() ? !!this.xray : !!this.xrayAir; }, // (the switch, without the peek)
  xrayShown() { return this.xrayAvail() && (this.xrayArmour() ? !!this.xray : !!this.xrayAir || performance.now() < (this.peekUntil || 0)); },
  setXray(on) {
    const armour = this.xrayArmour();
    if (armour) { this.xray = !!on; store.set('rss.xray', this.xray); } else { this.xrayAir = !!on; store.set('rss.xrayAir', this.xrayAir); }
    this.peekUntil = 0; clearTimeout(this._peekT);
    this.renderTools();
    this.redraw();
    UI.toast(!on ? 'X-ray off' : this.kind === 'ship' && armour ? 'X-ray on: her watertight compartments (numbered from the bow), magazines in red, engines and crew' : armour ? 'X-ray on: the armour is see-through, so you can see the crew, ammunition and engine inside' : 'X-ray on: the noses holding a radar are see-through');
  },
  // A look inside for 1.6 s (a set just fitted, swapped or dropped): one redraw now and one when it ends, then idle.
  peek() {
    this.peekUntil = performance.now() + 1600;
    this.redraw();
    clearTimeout(this._peekT);
    this._peekT = setTimeout(() => this.redraw(), 1610);
  },
  setArmourView(on) {
    this.armourView = !!on;
    this.renderTools();
    this.redraw();
    UI.toast(this.armourView ? 'Armour view: red is thin, yellow 100 mm, green 250 mm, blue over 450 mm (against a level shot)' : 'Armour view off');
  },
  renderTools() {
    const x = $('#btn-xray'), a = $('#btn-armour'), av = this.xrayAvail(), plated = this.parts.some((p) => p.def.gv && p.def.armour);
    if (x.hidden !== !av) x.hidden = !av;
    x.setAttribute('aria-pressed', String(av && this.xrayOn()));
    if (a.hidden !== !plated) a.hidden = !plated;
    a.setAttribute('aria-pressed', String(!!this.armourView && plated));
  },

  // The armour control: a plated part's thickness, in 5 mm steps between its def's limits, for every selected part and
  // their twins (each kept within its own limits). live: while the slider moves (one undo step when it is let go).
  setMm(v, live) {
    const list = this.withTwins([...this.sel]).filter((q) => cleanMm(v, q.def) != null);
    if (!list.length) return;
    for (const q of list) { const m = cleanMm(v, q.def); if (Math.abs(m - q.def.armour.mm) < 0.5) delete q.mm; else q.mm = m; }
    this.changed(!!live);
    if (live) this.renderArmour(true); else this.renderInfo();
  },
  stepMm(k) { const p = this.selected, A = p && p.def.armour; if (A && A.min != null) this.setMm((p.mm ?? A.mm) + 5 * k); },
  renderArmour(live) {
    const row = $('#pi-armour'), p = this.selected, q = p && (p.def.armour ? p : [...this.sel].find((o) => o.def.armour));
    if (!q) { row.hidden = true; return; }
    row.hidden = false;
    const A = q.def.armour, mm = q.mm ?? A.mm, dial = A.min != null && A.max != null, input = $('#pi-mm');
    for (const id of ['#btn-mm-down', '#pi-mm', '#btn-mm-up']) $(id).hidden = !dial;
    if (dial && !live) { input.min = A.min; input.max = A.max; input.step = 5; input.value = mm; }
    $('#btn-mm-down').disabled = !dial || mm <= A.min; $('#btn-mm-up').disabled = !dial || mm >= A.max;
    $('#pi-mm-val').textContent = dial ? `${mm} mm` : `${mm} mm · fixed`;
    $('#pi-mm-faces').textContent = this.facesText(q);
    if (!this.multi) $('#pi-specs').textContent = this.partSpecs(q);
  },
  // the turret block: how far the selected turret (or the turret a part rides on) turns, how fast, and the gun's
  // elevation; Test turret in 3D
  renderTurret() {
    const row = $('#pi-turret'), p = !this.multi && this.selected, g = p && this.tgOf && (p.def.ring ? this.tg.find((q) => q.ring === p) : this.tgOf.get(p.id));
    const W = p && p.def.aim ? p : g && this.primaryOf(g);
    if ((!g && !(p && p.def.aim)) || !isGround(this.kind)) { row.hidden = true; return; } // (other craft fire aimed guns straight ahead)
    row.hidden = false;
    const RAD = Math.PI / 180, sgn = (d) => `${d < 0 ? '−' : '+'}${Math.abs(Math.round(d))}°`, S = g && this.sweepOf(g), out = [];
    if (g) out.push(g.jam ? 'jammed' : `${S && S.yawLim ? this.arcText(S.yawLim) : 'all round'} · ${Math.round(g.rate / RAD)}°/s`);
    else if (W.def.aim.trav) out.push(`${sgn(W.def.aim.trav[0])}/${sgn(W.def.aim.trav[1])} on its own mount`);
    else if (W.def.aim.casemate) out.push(`±${W.def.aim.casemate[0]}° in the hull · ${W.def.aim.casemate[1]}°/s`);
    if (W && W.def.aim.el) out.push(`gun ${sgn(W.def.aim.el[0])}/${sgn(W.def.aim.el[1])}`);
    $('#pi-arc').textContent = out.join(' · ');
    $('#btn-test-turret').hidden = !g || !!g.jam;
  },
  // Test turret: the selected turret swings once through its arc over 3 s in the 3D view, and what stops it flashes
  testTurret() {
    const p = this.selected, g = p && this.tgOf && (p.def.ring ? this.tg.find((q) => q.ring === p) : this.tgOf.get(p.id));
    if (!g || g.jam) { UI.toast(g ? 'That turret can’t turn: see the warning' : 'Select a turret ring to test it'); return; }
    if (!this.in3D()) { UI.toast('Test turret shows in the 3D view: press V or 3D'); return; }
    const S = this.sweepOf(g), lim = S && S.yawLim ? [S.yawLim[0], S.yawLim[1]] : null, RAD = Math.PI / 180;
    const hit = lim ? [this.hitAt(g, lim[1] + 5 * RAD), this.hitAt(g, lim[0] - 5 * RAD)].filter(Boolean).flatMap((h) => h) : [];
    this.turretTest = { g, t0: performance.now(), lim, hit };
    this.redraw();
    Sound.click();
  },
  // per 3D frame while it runs (Render3D.renderBuilder): the ring turned for the time since it began (0, round to one
  // end, to the other, back; or once all the way round), with the parts it meets at the ends; null once it is over
  turretNow() {
    const T = this.turretTest;
    if (!T) return null;
    const k = (performance.now() - T.t0) / 3000, R = T.g.ring;
    if (k >= 1 || !this.parts.includes(R) || App.scene !== 'build') { R.aimYaw = 0; this.turretTest = null; this.redraw(); return null; }
    let a = k * TAU, near = false;
    if (T.lim) {
      const [lo, hi] = T.lim, s = k * 2 * (hi - lo);
      a = s < hi ? s : s < 2 * hi - lo ? 2 * hi - s : lo + (s - (2 * hi - lo));
      near = Math.min(Math.abs(a - hi), Math.abs(a - lo)) < 0.12;
    }
    R.aimYaw = a;
    return { tgOf: this.tgOf, hit: near ? T.hit : null };
  },
  // The 3D hangar's traverse fan (Render3D): the selected turret's ring top and its free arc ([lo, hi], null: all round)
  arcs3d() {
    const p = !this.multi && !this.drag && this.selected, g = p && this.tgOf && (p.def.ring ? this.tg.find((q) => q.ring === p) : this.tgOf.get(p.id));
    if (!g) return null;
    const S = this.sweepOf(g);
    return { c: g.c, lim: g.jam ? [0, 0] : S && S.yawLim ? S.yawLim : null };
  },
  // The 2D arcs: the selected gun's (or the selected ring's main gun's) elevation fan at its trunnion, with dotted rays
  // where the sweep finds it can dip no lower ahead and, turned round, over the back; a ring's traverse in words.
  drawArcs(ctx, lw, XY) {
    const p = !this.multi && !this.drag && this.selected;
    if (!p || !this.tg) return;
    const g = p.def.ring ? this.tg.find((q) => q.ring === p) : this.tgOf.get(p.id), W = p.def.aim ? p : g ? this.primaryOf(g) : null, RAD = Math.PI / 180;
    if (!W && !g) return;
    const S = g && this.sweepOf(g), labels = [];
    if (W && W.def.aim.el) {
      const d = W.def, a = d.aim, pv = a.pivot != null ? a.pivot : 0.5, T = partPt(W, 0, -d.h / 2 + pv * d.h), L = Math.max(1.5, (d.h - pv * d.h) * 1.15), k = (W.rot || 0) & 3;
      const dir = (el) => { let gx = -Math.sin(el), gy = Math.cos(el); for (let i = 0; i < k; i++) { const t = gx; gx = -gy; gy = t; } return [gx, gy]; };
      const e0 = a.el[0] * RAD, e1 = a.el[1] * RAD;
      ctx.beginPath(); ctx.moveTo(T.x, T.y);
      for (let i = 0; i <= 16; i++) { const [gx, gy] = dir(e0 + ((e1 - e0) * i) / 16); ctx.lineTo(T.x + gx * L, T.y + gy * L); }
      ctx.closePath(); ctx.fillStyle = 'rgba(255,181,71,0.12)'; ctx.fill(); ctx.lineWidth = lw; ctx.strokeStyle = 'rgba(255,181,71,0.75)'; ctx.stroke();
      const D = S && S.deps && S.deps.get && S.deps.get(W.id), dep = D ? D.a || D : S && W === (g && this.primaryOf(g)) ? S.dep : null;
      if (dep) {
        ctx.setLineDash([0.04, 0.14]); ctx.lineCap = 'round'; ctx.lineWidth = 3 * lw; ctx.strokeStyle = '#ff8a5c';
        const ray = (x, y, gx, gy) => { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + gx * L, y + gy * L); ctx.stroke(); };
        const [fx, fy] = dir(Math.max(e0, dep[0])); ray(T.x, T.y, fx, fy);
        const lim = S.yawLim, back = g && dep.length > 6 && (!lim || (lim[0] <= -Math.PI + 1e-6 && lim[1] >= Math.PI - 1e-6));
        if (back) { const [bx, by] = dir(Math.max(e0, dep[6])); ray(2 * g.c.x - T.x, T.y, -bx, by); } // (the turret turned to the rear, if it can)
        ctx.setLineDash([]); ctx.lineCap = 'butt';
      }
      const [ex, ey] = dir(e1);
      labels.push([T.x + ex * L, T.y + ey * L, `${a.el[0] < 0 ? '−' : '+'}${Math.abs(a.el[0])}°/+${a.el[1]}°`]);
    }
    if (g && p.def.ring) labels.push([g.c.x, g.c.y + 0.25, g.jam ? 'can’t turn' : S && S.yawLim ? `turns ${this.arcText(S.yawLim)}` : 'turns all round']);
    this.arcLabels = labels.map(([x, y, t]) => [...XY(x, y), t]);
  },

  setKind(kind) {
    if (!VEHICLE_KINDS[kind] || kind === this.kind) return;
    this.kindSymmetry(kind);
    this.kind = kind;
    this.category = KIND_TAB[kind] || this.category;
    this.linkMirrors();
    this.buildPalette();
    this.renderKind();
    this.changed();
    this.fitView();
    if (typeof App !== 'undefined' && App.hint3D) { App.hint3D(); this.layout(); } // (the 3D hint's words are the kind's)
    Sound.click();
  },
  // A tap on a kind button. Armour (or, the big update, a Drone) from a blueprint with none of its parts on it (the stock
  // Hopper a new player meets, a plane): a new, empty design of that kind, the old one a tap of Undo away; the player's
  // own unsaved work is asked about first.
  pickKind(kind) {
    const own = { tank: (d) => d.gv, drone: (d) => d.drone || d.type === 'droneCore', ship: (d) => d.ship }[kind];
    if (!own || this.kind === kind || !this.parts.length || this.parts.some((p) => own(p.def))) { this.setKind(kind); this.droneTip(); return; }
    const K = VEHICLE_KINDS[kind].name, was = this.name, fresh = () => {
      this.parts = []; this.selected = null; this.savedAs = null; this.name = K;
      this.setKind(kind); this.renderInfo();
      UI.toast(`A new ${K} design: Undo brings back the ${was}`);
      this.droneTip();
    };
    if (!this.unsavedWork()) return fresh();
    UI.modal({
      title: `A new ${K} design?`,
      body: el('p', { text: kind === 'tank' ? `The ${was} has no armour parts. A tank starts from a hull on an empty blueprint; Undo brings these parts back.`
        : kind === 'ship' ? `The ${was} has no ship parts. A ship starts from a hull: add a bow, a midsection and a stern on an empty blueprint; Undo brings these parts back.`
        : `The ${was} has no drone parts. A drone starts from a frame on an empty blueprint; Undo brings these parts back.` }),
      actions: [{ label: 'Keep these parts', onClick: () => this.setKind(kind) }, { label: `New ${K} design`, primary: true, onClick: fresh }],
    });
  },
  // (the big update) the first time a Drone is picked with an empty blueprint: how six taps make one (once: rss.droneTip)
  droneTip() {
    if (this.kind !== 'drone' || this.parts.length || store.get('rss.droneTip', false)) return;
    store.set('rss.droneTip', true);
    UI.toast('Six taps make a drone: a frame, a flight controller, motors twice, a battery and a camera.');
  },
  // Planes, armour and drones mirror left and right and keep their own symmetry settings (on unless switched off); the
  // others share one. True if it just changed.
  symKey(kind) { return kind === 'plane' ? 'rss.symmetryPlane' : kind === 'tank' ? 'rss.symmetryTank' : kind === 'drone' ? 'rss.symmetryDrone' : kind === 'ship' ? 'rss.symmetryShip' : 'rss.symmetry'; },
  kindSymmetry(kind) {
    const want = store.get(this.symKey(kind), true), b = $('#btn-sym');
    b.title = kind === 'plane' ? 'Symmetry: parts out on one wing get a twin on the other' : kind === 'rocket' ? 'Symmetry: parts get a twin on the other side of the stack'
      : kind === 'tank' ? 'Symmetry: parts get a twin on the other side' : kind === 'drone' ? 'Symmetry: mirror left and right (motors go on in pairs)'
      : kind === 'ship' ? 'Symmetry: parts get a twin on the other side (propellers and rudders go on in pairs)' : 'Symmetry: parts get a twin front and back';
    if (want === this.symmetry) return false;
    this.symmetry = want;
    b.setAttribute('aria-pressed', String(want));
    return true;
  },
  renderKind() {
    document.querySelectorAll('[data-kind]').forEach((b) => {
      b.setAttribute('aria-checked', String(b.dataset.kind === this.kind));
      b.disabled = !!this.mp && !this.mp.kinds.includes(b.dataset.kind); // battles: the kinds that game allows
    });
  },
  // The launch button: Launch, or in a multiplayer room Fly (sandbox) and Ready (battle).
  renderLaunch() {
    const b = $('#btn-launch'), live = typeof MP !== 'undefined' && MP.live, ready = live && MP.pvp && MP.me && MP.me.ready;
    const t = !live ? 'Launch!' : MP.pvp ? (ready ? 'Ready ✓' : 'Ready') : 'Fly';
    if (b.textContent !== t) b.textContent = t;
    b.classList.toggle('on', !!ready);
    if (typeof Spawns !== 'undefined') Spawns.renderBtn(); // (the sandbox's Start button beside it: mpui.js)
  },

  // The blueprint's colours, from the theme layer at the top of style.css (--bp-*, --font): read once, the fallbacks
  // the same values for a page without the stylesheet
  theme() {
    if (this._th) return this._th;
    let cs = null;
    try { cs = getComputedStyle(document.documentElement); } catch (e) { cs = null; }
    const v = (k, d) => { const x = cs && cs.getPropertyValue(k).trim(); return x || d; };
    return (this._th = { bg1: v('--bp-bg-1', '#1a1d15'), bg2: v('--bp-bg-2', '#0f110c'), grid: v('--bp-grid', '201, 181, 131'), ruler: v('--bp-ruler', 'rgba(180, 173, 148, .5)'),
      sym: v('--bp-sym', 'rgba(226, 181, 42, .45)'), fade: v('--bp-fade', '15, 17, 12'), sel: v('--bp-sel', '#e2b52a'), halo: v('--bp-halo', 'rgba(7, 8, 6, .9)'),
      flag: v('--bp-flag', '#e2b52a'), flagText: v('--bp-flag-text', '#14160f'), labelBg: v('--bp-label-bg', 'rgba(7, 8, 6, .88)'), label: v('--bp-label', '#e2b52a'),
      font: v('--font', 'system-ui, sans-serif') });
  },

  // Nose-to-tail length of a design (along part y).
  length(ps) {
    let lo = Infinity, hi = -Infinity;
    for (const p of ps) { const r = partRect(p); lo = Math.min(lo, r.b); hi = Math.max(hi, r.t); }
    return hi > lo ? hi - lo : 0;
  },

  renderStats() {
    const s = this.statsData;
    const set = (id, t) => { $(id).textContent = t; };
    set('#s-name', this.name);
    set('#s-mass', fmt.mass(s.mass));
    set('#s-thrust', `${Math.round(s.thrust / 1000).toLocaleString('en-US')} kN`);
    const kind = this.kind, rocket = kind === 'rocket', tank = kind === 'tank', ship = kind === 'ship';
    set('#s-twr', s.thrust ? s.twr.toFixed(2) : '—');
    set('#s-twr-label', rocket ? 'TWR' : 'T/W');
    $('#s-twr-row').hidden = kind === 'car' || tank || ship;
    // armour: mass, power to weight, top speed and the front's thickness instead of thrust, T/W, fuel and stages
    for (const id of ['#s-thrust-row', '#s-dv-row', '#s-stage-box']) $(id).hidden = tank || ship;
    for (const id of ['#s-power-row', '#s-top-row', '#s-front-row']) $(id).hidden = !tank;
    // (the ships update) a ship: displacement, draught, stability and top speed in knots in their place
    for (const id of ['#s-disp-row', '#s-draught-row', '#s-stab-row']) $(id).hidden = !ship;
    $('#s-mass-row').hidden = ship;
    $('#stats').classList.toggle('ship', ship);
    this.renderSnapC();
    if (ship) this.renderShipStats(s.ship);
    if (tank) {
      const G = s.ground || {}, ps0 = this.parts.filter((p) => this.attached.has(p.id)), hpt = G.gear ? G.gear.hpt : this.hptOf(ps0);
      set('#s-power', hpt > 0 ? `${Math.round(hpt)} hp/t` : '—');
      set('#s-top', G.gear && G.gear.top > 0 ? `${Math.round(G.gear.top)} km/h` : '—');
      set('#s-front', G.armour && G.armour.front > 0 ? `${Math.round(G.armour.front)} mm` : '—');
    }
    set('#s-dv-label', rocket ? 'Δv vac' : 'Fuel');
    set('#s-dv', rocket ? `${Math.round(s.dv).toLocaleString('en-US')} m/s` : fmt.mass(s.fuel));
    set('#s-stages', String(this.stages.length));
    $('#s-twr').className = s.thrust && s.twr < 1 && (rocket || kind === 'heli') ? 'bad' : '';
    const drone = kind === 'drone', link = $('#s-link-row');
    if (link.hidden !== !drone) link.hidden = !drone;
    $('#stats').classList.toggle('drone', drone); // (its battery and top-speed rows are wider: css)
    if (drone) this.renderDroneStats(s);
    $('#budget-row').hidden = !Budget.on; // (a battle's money: Budget, util.js; none in solo play or a sandbox room)
    if (Budget.on) {
      set('#s-cost', money(s.cost));
      set('#s-funds', money(Budget.funds));
      $('#s-cost').className = Budget.over(s.cost) ? 'bad' : '';
    }
    const warn = [], ps = this.parts.filter((p) => this.attached.has(p.id)), has = (f) => ps.some(f);
    if (ship) { // (the ships update: her hull's warnings show from the first segment, bridge or none; no rocket staging words)
      if (!this.ctrl) warn.push('Add a bridge (Superstructure): she is steered from it.');
      if (typeof Ship !== 'undefined') Ship.warnings(this.ctrl ? ps : this.parts, s.ship, warn, { arcs: this.shipArcs() });
    } else if (!this.ctrl) warn.push(tank ? 'Add a hull: it holds the crew.' : kind === 'car' ? 'Add a Driver Cab (or any command part) to drive.' : drone ? 'Add a flight controller (Frames).' : 'Add a command part (pod, probe, cockpit or cab) to fly.');
    else if (kind === 'plane') {
      const com = this.com, col = this.col, L = Math.max(4, s.air.length);
      if (!has((p) => p.def.wing && !p.def.wing.control)) warn.push('Add a wing to fly: drop it through the fuselage near the yellow centre of mass.');
      if (!has((p) => p.def.thrust)) warn.push('Add an engine: a propeller or a jet.');
      if (!has((p) => p.def.wheel) && !has((p) => p.def.float || p.def.hull)) warn.push('Add landing gear under the fuselage to roll down the runway (or floats to start on the water).'); // [WP5] (a hull floats as floats do: a flying boat)
      else if (has((p) => p.def.wheel) && com) {
        const ahead = ps.some((p) => p.def.wheel && p.y > com.y), behind = ps.some((p) => p.def.wheel && p.y < com.y);
        if (!ahead || !behind) warn.push('Put landing gear both ahead of and behind the centre of mass, or it will tip onto its nose or tail.');
      }
      if (!has((p) => p.def.wing && p.def.wing.control)) warn.push('An elevator at the tail makes it much easier to steer.');
      if (!has((p) => p.def.shape === 'vtail' || (p.def.wing && p.def.wing.dihedral > 0.3))) warn.push('Add a tail fin, or it will yaw and spin.');
      if (com && col) {
        const m = (com.y - col.y) / L; // how far the lift sits behind the weight, in plane lengths
        if (m < -0.01) warn.push('The centre of lift (blue) is ahead of the centre of mass: it will flip over. Move the wing back or the weight forward.');
        else if (m > 0.22) warn.push('Very nose-heavy: the centre of lift is far behind the centre of mass, so it may not lift its nose. Move the wing forward.');
      }
      if (s.thrust && s.twr < 0.2) warn.push('Underpowered: it will struggle to take off.');
    } else if (tank) this.groundWarnings(ps, warn);
    else if (kind === 'car') {
      const run = has((p) => p.def.track || p.def.awheel);
      if (!run && !has((p) => p.def.wheel && p.def.wheel.drive)) warn.push('Add car wheels under the chassis to drive.');
      const wing = ps.find((p) => p.def.wing);
      if (wing) warn.push(`A wing part (${wing.def.name}) stops a car driving.`);
      if (s.ground) this.groundWarnings(ps, warn);
    } else if (drone) this.droneWarnings(ps, warn);
    else if (kind === 'heli') {
      if (!has((p) => p.def.air && p.def.air.kind === 'rotor')) warn.push('Add a main rotor on top.');
      else if (s.twr < 1) warn.push('Too heavy to lift off: the rotor needs T/W above 1.');
    } else if (!s.thrust) warn.push('No engine fires in stage 1.');
    else if (s.twr < 1) warn.push('Too heavy to lift off: TWR below 1.');
    // radar (any kind): radar missiles with nothing to guide them, a set outside any nose, two radars looking forward
    if (this.ctrl) warn.push(...radarProblems(ps));
    if (!ship && typeof Ship !== 'undefined' && ps.some((p) => p.def.ship)) Ship.kitWarnings(ps, null, warn); // (ship kit on another kind: torpedo tubes on a tank, cells with no radar)
    this.renderRadar(s.radar, ps);
    // lopsided: engines or weight off to one side, or something hanging past a wing tip
    if (this.ctrl && this.cot && Math.abs(this.cot.z) > 0.3) warn.push(`The engines push ${Math.abs(this.cot.z).toFixed(1)} m off the centre line, so it will swing to one side. Turn on symmetry or balance them.`);
    if (this.ctrl && this.com && Math.abs(this.com.z) > 0.15 && !ship) warn.push('More weight on one side than the other: it will lean that way.'); // (a ship's list is her own warning)
    const onPs = new Map(ps.map((p) => [p.id, p]));
    if (ps.some((p) => { const h = onPs.get(p.att); return h && h.def.wing && !isSurface(p.def) && Math.abs(partZ(p)) - partDepth(p) / 2 > h.def.wing.span / 2; })) warn.push('Something hangs past a wing tip.');
    if (s.loose) warn.push(`${s.loose} part${s.loose > 1 ? 's' : ''} not attached. They stay behind.`);
    if (this.mp) warn.push(...MP.designProblems(s, ps, kind)); // the battle's budget, and the carrier's size limits
    $('#s-warn').textContent = warn.join(' ');
    $('#s-warn').hidden = !warn.length;
    const gl = ship ? this.shipLine(s.ship) : s.ground ? this.groundLine(ps) : '', gEl = $('#s-ground');
    gEl.hidden = !gl;
    if (gl) gEl.textContent = gl;
    const a = s.air, airLine = kind === 'plane' && a.stall > 0;
    $('#s-air').hidden = !airLine && !drone;
    if (drone) this.renderDroneLine(s.drone, ps);
    else if (airLine) {
      $('#s-air').textContent = `Stalls at ${Math.round(a.stall * 3.6)} km/h (${Math.round(a.stallFlaps * 3.6)} with flaps) · lifts off near ${Math.round(a.stallFlaps * 1.2 * 3.6)} km/h · wing ${Math.round(a.wingArea)} m²`
        + ` · strong to ${a.g.toFixed(a.g < 10 ? 1 : 0)} g · wings break above ${Math.round(a.vne * 0.36) * 10} km/h${a.mmax ? ` or Mach ${a.mmax}` : ' (more up high)'}`;
    }
    const list = $('#s-stage-list');
    list.innerHTML = '';
    const byId = new Map(this.parts.map((p) => [p.id, p]));
    this.stages.forEach((st, i) => {
      const dv = s.perStage[i] || 0, twr = s.stageTwr[i] || 0;
      list.append(el('li', null,
        el('span', { class: 'stage-badge', text: String(i + 1) }),
        el('span', { class: 'stage-desc', text: describeStage(st, byId) }),
        el('span', { class: 'stage-dv', text: dv > 0.5 ? `${Math.round(dv)} m/s${twr ? ` · ${twr.toFixed(1)}` : ''}` : '' })));
    });
    $('#btn-launch').disabled = !this.ctrl;
    this.renderLaunch();
  },

  // The Radar row (any kind with a radar part or radar missiles aboard): the best radar's kind, reach and cover, amber
  // when nothing aboard guides the radar missiles; and the Fit a radar button while that holds.
  renderRadar(R, ps) {
    const row = $('#s-radar-row'), fix = $('#s-fix'), on = !!R && (R.missiles || !!R.sea || ps.some((p) => p.def.radarSet));
    if (row.hidden !== !on) row.hidden = !on;
    const need = !!this.ctrl && !!R && R.missiles && !R.guiding;
    if (fix.hidden !== !need) fix.hidden = !need;
    if (!on) return;
    const b = R.best, dd = $('#s-radar'), N = R.sea;
    if (N && !b && !R.missiles) { // ([C4] a ship's own radars: air and surface search, fire control; amber when her SAM cells have no fire-control radar)
      const km = (m) => `${+(m / 1000).toFixed(1)} km`, bits = [N.air ? `air ${km(N.air)}` : '', N.surf ? `surface ${km(N.surf)}` : '', N.fc ? `fire control${N.fc > 1 ? ' ×' + N.fc : ''}` : ''].filter(Boolean);
      dd.textContent = bits.length ? bits.join(' · ') : 'none';
      dd.className = N.cells && !N.fc ? 'warnv' : '';
      return;
    }
    dd.textContent = b ? `${b.kind} ${b.range / 1000} km ${b.cone >= 180 ? 'all round' : '±' + b.cone + '°'}${R.tail ? ' · tail' : ''}` : R.tail ? 'tail only' : 'none';
    dd.className = R.missiles && !R.guiding ? 'warnv' : '';
  },

  // ---------------------------------------------------------------- drones (the big update: spec-drones §10.4-10.5)
  // A drone's stats rows (s.drone: Drone.stats of its attached parts): its weight in kilograms, its thrust as times its
  // weight, the battery and how long it hovers on it (a winged one: how long it cruises), its top speed (Level and Acro;
  // a winged one's cruise) and its link. Thrust in kN and the stages mean nothing on a drone: hidden.
  renderDroneStats(s) {
    // (each half of a two-part value keeps together: on a phone it wraps at the " · ", not in the middle of "97 km/h")
    const D = s.drone, set = (id, t) => { $(id).textContent = t.split(' · ').map((x) => x.replace(/ /g, '\u00a0')).join(' · '); }, wing = !!(D && D.wing);
    for (const id of ['#s-thrust-row', '#s-stage-box']) $(id).hidden = true;
    $('#s-top-row').hidden = false;
    set('#s-mass', `${s.mass.toFixed(2)} kg`);
    set('#s-twr-label', 'Thrust');
    set('#s-twr', D && D.twr > 0 ? `${D.twr.toFixed(1)}× weight` : '—');
    $('#s-twr').className = D && !wing && D.twr > 0 && D.twr < 1.1 ? 'bad' : '';
    set('#s-dv-label', 'Battery');
    // (the battery's and top speed's extra words in their own spans: the folded stats on a small phone show only the core)
    const parts = (id, ...xs) => { const dd = $(id); dd.textContent = ''; xs.forEach((x, i) => { if (x) dd.append(i === 1 ? x.replace(/ /g, '\u00a0') : el('span', { class: 's-more', text: i ? (/^ · /.test(x) ? '\u00a0· ' + x.slice(3).replace(/ /g, '\u00a0') : x.replace(/(\S) (?=\S)/g, '$1\u00a0')) : x.replace(/ /g, '\u00a0') })); }); }; // (it wraps only after a " · ", which stays on the first line)
    const wh = D ? D.wh : 0, whT = wh >= 1000 ? `${+(wh / 1000).toFixed(1)} kWh` : `${Math.round(wh)} Wh`;
    if (!(wh > 0)) set('#s-dv', 'none');
    else parts('#s-dv', '', whT, wing ? (D.cruiseMin > 0 ? ` · ~${Math.round(D.cruiseMin)} min` : '') : D.hoverMin > 0 ? ` · hover ${D.hoverMin.toFixed(1)} min` : '');
    if (!D || !(D.vTop > 0)) set('#s-top', '—');
    else if (wing) set('#s-top', `~${Math.round(D.vTop * 3.6)} km/h`);
    else parts('#s-top', 'Level ', `${Math.round(D.vTop * 3.6)} km/h`, ` · Acro ${Math.round(D.vAcro * 3.6)}`);
    set('#s-link', D && D.link ? this.linkText(D.link) : '—');
  },
  // (the ships update) each gun turret's traverse for the ship's warnings: the turret's main gun's x and its arc (degrees;
  // 360 all round), from the sweep (landSweep shows the warnings again when it lands)
  shipArcs() {
    const out = [];
    if (!this.tg || !this.sweeps) return out;
    this.tg.forEach((g, i) => {
      const r = this.sweeps[i], gun = this.primaryOf(g);
      if (!r || !gun || !gun.def.weapon) return;
      out.push({ x: gun.x, deg: r.yawLim ? ((r.yawLim[1] - r.yawLim[0]) * 180) / Math.PI : 360 });
    });
    return out;
  },
  // (the ships update) a ship's rows (Ship.stats): displacement, draught, stability (GM: red when she'd capsize, amber when
  // she'd roll heavily) and top speed in knots
  renderShipStats(S) {
    const set = (id, t) => { $(id).textContent = t; }, up = !!S && S.hull && !S.sinks;
    const t = (kg) => { const v = kg / 1000; return v < 10 ? `${v.toFixed(1)}\u00a0t` : `${Math.round(v).toLocaleString('en-US')}\u00a0t`; };
    $('#s-top-row').hidden = false;
    set('#s-disp', S && S.mass > 0 ? t(S.mass) : '—');
    set('#s-draught', up ? `${S.draft.toFixed(1)}\u00a0m` : S && S.sinks ? 'sinks' : '—');
    $('#s-draught').className = S && S.sinks ? 'bad' : '';
    set('#s-gm', up ? `GM\u00a0${S.GM < 0 ? '−' : ''}${Math.abs(S.GM).toFixed(Math.abs(S.GM) < 10 ? 1 : 0)}\u00a0m` : '—');
    $('#s-gm').className = up && (S.capsize || S.GM < 0) ? 'bad' : up && S.GM < SHIP.BUILD.gmLow ? 'warnv' : '';
    set('#s-top', up && S.top > 0 ? `~${Math.round(S.top * SHIP.KN)}\u00a0kn` : '—');
  },
  // the line under a ship's warnings: her freeboard, compartments (and how many lie open), her engines' power, her turning
  // circle and a trim worth knowing
  shipLine(S) {
    if (!S || !S.hull) return '';
    const out = S.sinks ? [] : [`freeboard ${Math.max(0, S.freeboard).toFixed(1)} m`];
    out.push(`${S.comps} compartment${S.comps === 1 ? '' : 's'}${S.open ? ` (${S.open} open)` : ''}`);
    if (S.kw > 0) out.push(`${Math.round(S.kw).toLocaleString('en-US')} kW`);
    if (S.turn > 0 && S.top > 0) out.push(`turns in ~${Math.round(S.turn / 10) * 10} m`);
    if (Math.abs(S.trim) >= 0.5 && !S.sinks) out.push(`trim ${Math.abs(S.trim).toFixed(1)}° by the ${S.trim > 0 ? 'bow' : 'stern'}`);
    const wing = this.airWing(); // ([C1] a carrier: "air wing: 6 × FS-35C, 6 × Striker")
    if (wing) out.push(`air wing: ${wing}`);
    return out.join(' · ');
  },
  // a ship's waterline (the blueprint draws it across her, Render3D as a sheet in 3D): the sea plane she floats at in part
  // space (y = a + bx·x + bz·z) a little past her length and beam, red when she sinks; null for any other kind or no hull
  waterline3d() {
    const S = this.kind === 'ship' && this.statsData && this.statsData.ship;
    if (!S || !S.hull) return null;
    const L = S.x1 - S.x0, m = Math.max(2, 0.12 * L), mz = S.hb + Math.max(1.5, 0.25 * Math.min(L, 4 * S.hb));
    return { x0: S.x0 - m, x1: S.x1 + m, z0: -mz, z1: mz, a: S.plane.a, bx: S.plane.bx, bz: S.plane.bz, bad: !!S.sinks };
  },
  // ...and in 2D: a blue line across the blueprint at her waterline, the water under it faintly blue (part space)
  drawWaterline(ctx, lw) {
    const W = this.waterline3d();
    if (!W) return;
    const S = this.statsData.ship, y = (x) => W.a + W.bx * x, low = S.keel - Math.max(0.5, 0.03 * (S.x1 - S.x0));
    ctx.save();
    ctx.beginPath(); ctx.moveTo(W.x0, y(W.x0)); ctx.lineTo(W.x1, y(W.x1)); ctx.lineTo(W.x1, low); ctx.lineTo(W.x0, low); ctx.closePath();
    ctx.fillStyle = W.bad ? 'rgba(255,93,93,0.10)' : 'rgba(79,182,255,0.14)'; ctx.fill();
    ctx.beginPath(); ctx.moveTo(W.x0, y(W.x0)); ctx.lineTo(W.x1, y(W.x1));
    ctx.strokeStyle = W.bad ? '#ff5d5d' : '#4fb6ff'; ctx.lineWidth = 2 * lw;
    if (W.bad) ctx.setLineDash([6 * lw, 4 * lw]);
    ctx.stroke();
    ctx.restore();
  },
  // (the ships update) a ship in X-ray (2D, over the see-through parts; Ship.xray): each watertight compartment a band of
  // blue inside her hull, alternately light and dark, numbered from the bow; bulkheads as bright lines across the hull, the
  // armour belt as an amber band, magazines in red, engines in orange, pumps in cyan, damage control parties in green
  // (the crews are drawn by the parts themselves)
  drawShipXray(ctx, lw, XY) {
    const X = Ship.xray(this.parts), labels = [];
    for (const c of X.comps) {
      const R = partRect(c.H), S = c.H.def.shull;
      ctx.save(); ctx.beginPath(); shullPath(ctx, c.H); ctx.clip();
      ctx.fillStyle = c.n % 2 ? 'rgba(79,182,255,0.20)' : 'rgba(79,182,255,0.08)';
      ctx.fillRect(c.x0, R.b - 1, c.x1 - c.x0, R.t - R.b + 2);
      ctx.restore();
      const xm = (c.x0 + c.x1) / 2, sec = shullSec(S.st, xm - c.H.x);
      if (c.x1 - c.x0 > 1.5) labels.push([...XY(xm, c.H.y + sec[1] + 0.62 * (sec[0] - sec[1])), String(c.n)]); // (over the hold's kit, under the deck's)
    }
    ctx.lineWidth = 2.5 * lw; ctx.strokeStyle = '#7fc8ff';
    for (const b of X.bulkheads) { const sec = shullSec(b.H.def.shull.st, b.x - b.H.x); ctx.beginPath(); ctx.moveTo(b.x, b.H.y + sec[1]); ctx.lineTo(b.x, b.H.y + sec[0]); ctx.stroke(); }
    for (const b of X.belts) {
      ctx.save(); ctx.beginPath(); shullPath(ctx, b.H); ctx.clip();
      ctx.fillStyle = 'rgba(255,181,71,0.35)'; ctx.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
      ctx.restore();
    }
    const COL = { mag: ['rgba(255,93,93,0.45)', '#ff5d5d'], engine: ['rgba(255,150,60,0.18)', '#ff9b3c'], pump: ['rgba(95,215,255,0.18)', '#5fd7ff'], dc: ['rgba(120,220,120,0.2)', '#78dc78'] };
    ctx.lineWidth = 2 * lw;
    for (const m of X.marks) {
      const R = partRect(m.p), [f, k] = COL[m.kind];
      ctx.fillStyle = f; ctx.fillRect(R.l, R.b, R.r - R.l, R.t - R.b);
      ctx.strokeStyle = k; ctx.strokeRect(R.l, R.b, R.r - R.l, R.t - R.b);
    }
    this.xrayLabels = labels.length > 1 ? labels : null;
  },
  // a drone link in words: "Radio 2.5 km", "Long-range 8 km", "Fibre 5 km · can't be jammed", "Satellite · 0.25 s lag"
  linkText(L) {
    const km = (m) => `${+(m / 1000).toFixed(1)} km`;
    return L.kind === 'fibre' ? `Fibre ${km(L.range)} · can’t be jammed` : L.kind === 'sat' ? `Satellite · ${L.lag || 0.25} s lag` : `${L.kind === 'long' ? 'Long-range' : 'Radio'} ${km(L.range)}`;
  },
  // The line under the stats: how hard it works to hover and how fast it climbs, the drone bays it fits (or why it fits
  // none), and in grey what is worth knowing: no camera, more parts than a bay takes.
  renderDroneLine(D, ps) {
    const box = $('#s-air');
    box.textContent = '';
    if (!D || !this.ctrl) { box.hidden = true; return; }
    const out = [];
    if (D.wing) out.push('Flies on its wing: it can’t hover');
    else if (D.twr > 0) out.push(`Hovers at ${Math.round(D.hover * 100)}% · climbs ${D.climb} m/s`);
    if (D.fits.length) out.push(`fits: ${D.fits.map((k) => PARTS[k].name).join(', ')}`);
    else {
      // (why not: the most generous bay of its sort, a multirotor's or a winged drone's, says what is wrong)
      const ks = Object.keys(D.why), sort = ks.filter((k) => !/^Takes /.test(D.why[k])), pick = (sort.length ? sort : ks).sort((a, b) => PARTS[b].dock.budget - PARTS[a].dock.budget)[0];
      if (pick) out.push(`fits no bay: ${this.whyText(D.why[pick], PARTS[pick].name)}`);
    }
    box.append(out.join(' · '));
    const notes = [];
    if (!ps.some((p) => p.def.drone && p.def.drone.cam)) notes.push('No camera: you’ll fly it from behind');
    if (ps.length > DRONE.MAX_PARTS) notes.push(`Too big for any drone bay (${DRONE.MAX_PARTS} parts at most)`);
    if (notes.length) box.append(el('span', { class: 's-note', text: `${out.length ? ' · ' : ''}${notes.join(' · ')}` }));
    box.hidden = false;
  },
  // a bay's refusal in a sentence's middle: "Too dear: $3,190 of $3,000" → "too dear for the Drone Rack ($3,190 of $3,000)"
  whyText(why, bay) { const m = /^([^:]+): (.+)$/.exec(why || ''); return m ? `${m[1].toLowerCase()} for the ${bay} (${m[2]})` : String(why || '').replace(/^./, (c) => c.toLowerCase()); },
  // A drone's warnings (spec-drones §10.4): no motors, no battery joined to them, too heavy or sluggish, the weight off
  // the motors' middle, props lower than anything else with no legs, a winged one's lift ahead of its weight, armour
  // parts. (No controller is the general first line; loose parts, the budget and lopsided thrust are everyone's.)
  droneWarnings(ps, warn) {
    const D = this.statsData.drone || {}, has = (f) => ps.some((p) => f(p.def)), c = this.com;
    const lift = (d) => !!(d.thrust && d.air && d.air.kind === 'rotor' && !d.wing), motor = (d) => !!(d.thrust && d.air && (d.air.kind === 'rotor' || d.air.kind === 'prop'));
    if (!has(motor)) warn.push('Add motors (Motors & power): nothing lifts it.');
    else if (!fuelGroups(ps, this.adj).some((g) => g.tanks.some((t) => t.def.fuel > 0) && g.engines.some((e) => motor(e.def)))) warn.push('Add a battery (Motors & power): the motors have no power.');
    const rot = ps.filter((p) => lift(p.def));
    if (rot.length && !D.wing) {
      if (D.twr < 1.1) warn.push(`Too heavy to lift: thrust ${(D.twr * D.kg).toFixed(1)} of ${D.kg.toFixed(1)} kg.`);
      else if (D.twr < 1.4) warn.push(`Sluggish: thrust only ${D.twr.toFixed(1)}× its weight.`);
      // the weight's middle against the motors' middle, seen from above, against the motors' span
      let T = 0, tx = 0, tz = 0, x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const p of rot) {
        const f = p.def.thrust, R = partRect(p), z = partZ(p), d = partDepth(p) / 2;
        T += f; tx += f * p.x; tz += f * z; x0 = Math.min(x0, R.l); x1 = Math.max(x1, R.r); z0 = Math.min(z0, z - d); z1 = Math.max(z1, z + d);
      }
      const dx = c ? c.x - tx / T : 0, dz = c ? (c.z || 0) - tz / T : 0, off = Math.hypot(dx, dz);
      if (c && off > 0.12 * Math.max(x1 - x0, z1 - z0)) {
        const where = Math.abs(dx) >= Math.abs(dz) ? (dx > 0 ? 'ahead of' : 'behind') : dz > 0 ? 'to the right of' : 'to the left of';
        warn.push(`Off balance: the weight is ${Math.round(off * 100)} cm ${where} the motors’ middle; it will drift and fight itself.`);
      }
      const rest = ps.filter((p) => !lift(p.def)), low = (list) => Math.min(...list.map((p) => partRect(p).b));
      if (!has((d) => d.drone && d.drone.legs) && (!rest.length || low(rot) <= low(rest) + 1e-6)) warn.push('The props touch the ground first: add landing legs.');
    }
    // a winged drone: its lift (wings and tail, as a plane's centre of lift) ahead of its weight flips it
    if (D.wing && this.col && c && this.col.x > c.x + 0.005) warn.push('Wing ahead of the balance point: it will flip. Move the wing back or the battery forward.');
    if (has((d) => d.gv)) warn.push('Armour parts don’t work on a drone.');
  },
  // What a bay carries: the picked drone (droneChoice) if it fits this bay, else its stock drone. { name, n, chosen (the
  // pick's name), why (why the pick doesn't fit) }
  bayDrone(D) {
    const t = hasOwn(TEMPLATES, D.stock) && TEMPLATES[D.stock].kind === 'drone' ? TEMPLATES[D.stock] : null, stock = t ? t.name : 'its stock drone';
    const c = this.droneChoice, des = c && this.choiceDesign(c);
    if (!des) return { name: stock, n: D.n, chosen: null, why: null };
    const f = Drone.fits(des, D, Drone.freeBays()); // (sandbox: any price)
    return f.ok ? { name: des.name, n: D.n, chosen: des.name, why: null } : { name: stock, n: D.n, chosen: des.name, why: f.why };
  },
  // a pick as a design ({ name, kind, parts }), or null (a stock drone this game doesn't have)
  choiceDesign(c) {
    if (c.key) { const t = hasOwn(TEMPLATES, c.key) && TEMPLATES[c.key].kind === 'drone' ? TEMPLATES[c.key] : null; return t ? { name: t.name, kind: 'drone', parts: templateRows(t) } : null; }
    return Array.isArray(c.parts) ? { name: c.name, kind: 'drone', parts: c.parts } : null;
  },
  // The part panel's bay row: what the selected bay carries, a tap away from the picker.
  renderDock() {
    const row = $('#pi-dock'), p = !this.multi && this.selected, D = p && p.def.dock, on = !!D && typeof Drone !== 'undefined';
    if (row.hidden !== !on) row.hidden = !on;
    if (!on) return;
    const b = this.bayDrone(D);
    $('#btn-dock').textContent = `Carries: ${b.name} ×${b.n} ▸`;
  },
  // The picker: the stock drones, then the hangar's drone designs, each with its picture, weight, width and price, and a
  // tick or the reason the bay can't take it. A tap on one that fits makes it what every bay it fits carries. (Names are
  // the player's own text: DOM nodes only, never innerHTML.)
  pickDrone() {
    const p = this.selected, D = p && p.def.dock;
    if (!D || typeof Drone === 'undefined') return;
    const dpr = Math.min(devicePixelRatio || 1, 2), list = el('div', { class: 'design-list dock-pick' }), cur = this.bayDrone(D);
    const cards = [
      ...Object.keys(TEMPLATES).filter((k) => TEMPLATES[k].kind === 'drone').map((k) => ({ choice: { key: k }, d: { name: TEMPLATES[k].name, kind: 'drone', parts: templateRows(TEMPLATES[k]) } })),
      ...this.designs().filter((x) => x.kind === 'drone').map((x) => ({ choice: { name: x.name, parts: x.parts }, d: x })),
    ];
    for (const { choice, d } of cards) {
      const ps = partsFromDesign(d.parts), st = Drone.stats(ps), f = Drone.fits({ kind: 'drone', parts: ps }, D, Drone.freeBays());
      const span = typeof MP !== 'undefined' && MP.measure ? MP.measure(ps).span : 0, name = String(d.name || 'Drone').slice(0, 40);
      const line = `${st.kg.toFixed(1)} kg · ${span.toFixed(2)} m · ${money(designCost(ps))}`;
      const main = el('button', { class: 'design-main', title: f.ok ? `Carry the ${name}` : f.why },
        renderDesignThumb(d, 64, 64, dpr, 0),
        el('span', { class: 'design-text' }, el('span', { class: 'template-name', text: name }), el('span', { class: 'template-blurb', text: line }),
          el('span', { class: f.ok ? 'dock-ok' : 'dock-why', text: f.ok ? '✓ fits' : f.why })));
      main.disabled = !f.ok;
      if (f.ok) main.addEventListener('click', () => {
        UI.closeModal();
        const c = Drone.cleanChoice(choice);
        if (!c) return;
        this.droneChoice = c;
        this.changed();
        this.renderInfo();
        UI.toast(`The ${p.def.name} carries the ${name} ×${D.n}`);
      });
      list.append(el('div', { class: 'design' + (name === cur.name && f.ok ? ' current' : '') }, main));
    }
    const words = ['no', 'one', 'two', 'three', 'four', 'five', 'six'], who = p.def.name.split(' ').pop().toLowerCase(), its = /s$/.test(who) ? `${who}’` : `${who}’s`;
    const body = el('div', { class: 'hangar' },
      el('p', { class: 'hangar-hint', text: `Each ${p.def.name} carries ${words[D.n] || D.n} drone${D.n > 1 ? 's' : ''} of up to ${D.kg} kg and ${D.span} m across. Pick what it carries:` }),
      cards.length ? list : el('p', { class: 'hangar-hint', text: 'No drones to pick: save a drone design in the hangar first.' }),
      el('p', { class: 'hangar-hint dock-foot', text: `The ${its} price covers ${words[D.n] || D.n} drone${D.n > 1 ? 's' : ''} of up to ${money(D.budget)}${D.n > 1 ? ' each' : ''}: a cheaper one gives no money back.` }));
    UI.modal({ kicker: 'Drone bay', title: `${p.def.name}: ${cur.name} ×${D.n}`, body, actions: [{ label: 'Close' }] });
  },

  // ---- [C1] a carrier's Hangar Decks (CARRIERS.md §3.10): what each carries, picked as a drone bay's drone is
  // the Hangar Decks aboard, in part order (airChoice[i] is the i-th one's pick)
  hangars() { return this.parts.filter((p) => p.def.airGroup); },
  // What a Hangar Deck carries: its pick if it still fits, else its stock aircraft. { name, n, chosen, why }
  hangarAir(p) {
    const A = p.def.airGroup, i = this.hangars().indexOf(p), c = this.airChoice && i >= 0 ? this.airChoice[i] : null;
    const st = typeof Carrier !== 'undefined' ? Carrier.rowsOf(null, A) : null, stock = st ? st.name : 'its stock aircraft';
    const r = c && typeof Carrier !== 'undefined' ? Carrier.rowsOf(c, A) : null;
    if (!r) return { name: stock, n: A.n, chosen: null, why: null };
    const f = Carrier.fits({ kind: r.kind, parts: r.rows }, A, true);
    return f.ok ? { name: r.name, n: A.n, chosen: r.name, why: null } : { name: stock, n: A.n, chosen: r.name, why: f.why };
  },
  // the stats line's air wing: "6 × FS-35C, 6 × Striker" (the same aircraft merged), or '' with no Hangar Deck
  airWing() {
    const hs = typeof Carrier !== 'undefined' ? this.hangars() : [];
    if (!hs.length) return '';
    const n = new Map();
    for (const p of hs) { const a = this.hangarAir(p); n.set(a.name, (n.get(a.name) || 0) + a.n); }
    return [...n].map(([k, v]) => `${v} × ${k}`).join(', ');
  },
  // The part panel's hangar row: what the selected Hangar Deck carries, a tap away from the picker.
  renderAir() {
    const row = $('#pi-air'), p = !this.multi && this.selected, on = !!(p && p.def.airGroup) && typeof Carrier !== 'undefined';
    if (!row) return;
    if (row.hidden !== !on) row.hidden = !on;
    if (!on) return;
    const a = this.hangarAir(p);
    $('#btn-air').textContent = `Carries: ${a.n} × ${a.name} ▸`;
  },
  // The picker: the stock planes and helicopters, then the hangar's plane and helicopter designs, each with its picture, size,
  // weight and price, and a tick or the reason this Hangar Deck can't take it. A tap on one that fits makes it what this
  // Hangar Deck carries. (Names are the player's own text: DOM nodes only, never innerHTML.)
  pickAir() {
    const p = this.selected, A = p && p.def.airGroup;
    if (!A || typeof Carrier === 'undefined') return;
    const i = this.hangars().indexOf(p), dpr = Math.min(devicePixelRatio || 1, 2), list = el('div', { class: 'design-list dock-pick' }), cur = this.hangarAir(p);
    const air = (k) => k === 'plane' || k === 'heli';
    const cards = [
      ...Object.keys(TEMPLATES).filter((k) => air(TEMPLATES[k].kind) && TEMPLATES[k].group !== 'ship').map((k) => ({ choice: { key: k }, d: { name: TEMPLATES[k].name, kind: TEMPLATES[k].kind, parts: templateRows(TEMPLATES[k]) } })),
      ...this.designs().filter((x) => air(x.kind)).map((x) => ({ choice: { name: x.name, kind: x.kind, parts: x.parts }, d: x })),
    ];
    for (const { choice, d } of cards) {
      const ps = partsFromDesign(d.parts), f = Carrier.fits({ kind: d.kind, parts: ps }, A, true), m = Carrier.measure(ps, d.kind), name = String(d.name || 'Plane').slice(0, 40);
      const line = `${(m.kg / 1000).toFixed(1)} t · ${m.span.toFixed(1)} m across · ${m.len.toFixed(1)} m long · ${money(designCost(ps))}`;
      const main = el('button', { class: 'design-main', title: f.ok ? `Carry the ${name}` : f.why },
        renderDesignThumb(d, 64, 64, dpr, 0),
        el('span', { class: 'design-text' }, el('span', { class: 'template-name', text: name }), el('span', { class: 'template-blurb', text: line }),
          el('span', { class: f.ok ? 'dock-ok' : 'dock-why', text: f.ok ? '✓ fits' : f.why })));
      main.disabled = !f.ok;
      if (f.ok) main.addEventListener('click', () => {
        UI.closeModal();
        const c = Carrier.cleanPick(choice, A), n = this.hangars().length;
        if (!c || i < 0) return;
        const list2 = (this.airChoice || []).slice(0, n);
        while (list2.length < n) list2.push(null);
        list2[i] = c;
        this.airChoice = list2.some(Boolean) ? list2 : null;
        this.changed();
        this.renderInfo();
        UI.toast(`The ${p.def.name} carries ${A.n} × ${name}`);
      });
      list.append(el('div', { class: 'design' + (name === cur.name && f.ok ? ' current' : '') }, main));
    }
    const kinds = (A.kinds || ['plane', 'heli']).map((k) => (k === 'heli' ? 'helicopters' : 'planes')).join(' or ');
    const body = el('div', { class: 'hangar' },
      el('p', { class: 'hangar-hint', text: `Each ${p.def.name} carries ${A.n} ${kinds} of up to ${A.span} m across, ${A.len} m long and ${A.kg / 1000} t (wings folded or not). Pick what it carries:` }),
      cards.length ? list : el('p', { class: 'hangar-hint', text: 'No aircraft to pick: save a plane or helicopter design in the hangar first.' }));
    UI.modal({ kicker: 'Hangar Deck', title: `${p.def.name}: ${cur.n} × ${cur.name}`, body, actions: [{ label: 'Close' }] });
  },

  renderInfo() {
    this.redraw();
    const p = this.selected;
    const box = $('#part-info');
    $('#build-ui').classList.toggle('has-info', !!p); // phones: the 3D hint gives way to it
    if (!p) { box.hidden = true; this.layout(); return; }
    box.hidden = false;
    this.renderDepth();
    this.renderPaint();
    this.renderArmour();
    this.renderTurret();
    this.renderDock();
    this.renderAir();
    if (this.multi) {
      const g = [...this.sel], mass = g.reduce((s, q) => s + (q.mm != null ? armourMassT(q.def, q.mm) : q.def.mass), 0), cost = g.reduce((s, q) => s + (q.def.cost || 0) + (q.mm != null ? armourCostDelta(q.def, q.mm) : 0), 0);
      this.renderHolds(null);
      $('#pi-name').textContent = `${g.length} parts selected`;
      $('#pi-specs').textContent = `${mass.toFixed(2)} t` + (Budget.on ? ` · ${money(cost)}` : '');
      $('#pi-desc').textContent = isTouch ? 'Drag any of them to move them together. Copy to paste them again (here or in another design).'
        : 'Drag any of them to move them together · Ctrl+C / Ctrl+V copy and paste (also into another design) · R turns them · [ ] move them in and out · Delete removes them.';
      this.layout();
      return;
    }
    const d = p.def;
    $('#pi-name').textContent = d.name + (p.mirror || d.twinZ ? ' ×2' : '');
    $('#pi-desc').textContent = d.desc || '';
    $('#pi-specs').textContent = this.partSpecs(p);
    this.renderHolds(p);
    this.layout();
  },
  // The host chip: a nose (or any body) holding radar sets names each, a tap away (the set is hidden inside it).
  renderHolds(p) {
    const box = $('#pi-holds'), sets = p ? this.parts.filter((q) => q.att === p.id && innerRadar(q.def)) : [];
    if (!box) return;
    box.hidden = !sets.length;
    box.textContent = '';
    for (const q of sets) {
      const b = el('button', { class: 'pi-chip', text: `Holds: ${q.def.name} ›` });
      b.addEventListener('click', () => this.setSel([q]));
      box.append(b);
    }
  },
  // The part panel's numbers: mass (an armour part's as dialled), fuel, thrust, a ground part's power, load, speed,
  // calibre, reload, rounds, range, and a gun's shells (what each goes through at 500 m and 1 km), then the price.
  partSpecs(p) {
    if (p.def.drone) return this.droneSpecs(p).join(' · '); // (the big update: a drone part in kilograms and its own numbers)
    const d = p.def, specs = [`${p.mm != null ? +armourMassT(d, p.mm).toFixed(2) : d.mass} t`];
    if (d.fuel) specs.push(`${d.fuel} t ${d.solid ? 'solid fuel' : 'fuel'}`);
    if (d.thrust) specs.push(`${d.thrust} kN`, `Isp ${d.ispSL}–${d.ispVac} s`);
    if (d.torque) specs.push(`${d.torque / 1000} kN·m`);
    if (d.wing && !d.wing.control) { const W = wingAero(d); specs.push(`breaks above ${Math.round(W.vne * 0.36) * 10} km/h${W.mmax ? ` or Mach ${W.mmax}` : ' (more up high)'}`); } // (to 10 km/h)
    if (d.heatShield || d.maxTemp !== 2000) specs.push(`max ${d.maxTemp} K`);
    const sh = d.ship && typeof Ship !== 'undefined' ? Ship.specs(d) : []; // (the ships update: a ship part's own lines, then a gun's shells)
    if (sh.length) specs.push(...sh, ...this.shellSpecs(d.weapon));
    else if (d.gv) specs.push(...this.groundSpecs(d));
    if (d.radarSet) specs.push(...radarSpecs(d.radarSet));
    if (Budget.on) specs.push(money(p.mm != null ? d.cost + armourCostDelta(d, p.mm) : d.cost));
    return specs.join(' · ');
  },
  // A drone part's panel line: its weight (with its charge and stores), its role's numbers, then the price.
  droneSpecs(p) {
    const d = p.def, r = d.drone, w = d.weapon, kg = partKg(p), km = (m) => `${+(m / 1000).toFixed(1)} km`, out = [kg < 1 ? `${Math.round(kg * 1000)} g` : `${+kg.toFixed(2)} kg`];
    if (r.fc) out.push(`${Math.round(r.fc.vmax * 3.6)} km/h`, `climbs ${r.fc.vz} m/s`, ...(r.fc.radio ? [`its radio ${km(r.fc.radio)}`] : []), r.fc.fs === 'drop' ? 'link lost: it falls' : 'link lost: it flies home');
    if (r.frame) out.push(`${r.frame.tips.length} motor stations`, `${d.w} m across`);
    if (r.motor && d.thrust) out.push(`Thrust ${+((d.thrust * 1000) / G0).toFixed(1)} kgf`, `${+(d.ispSL / 3600).toFixed(1)} g/W`, ...(d.air && d.air.torque ? [`torque ${d.air.torque}`] : []));
    if (r.cell) { const wh = d.fuel * 1e6; out.push(`Charge ${wh >= 1000 ? `${+(wh / 1000).toFixed(1)} kWh` : `${Math.round(wh)} Wh`}`, ...(r.loud ? ['loud'] : [])); }
    if (r.link) out.push(`Range ${km(r.link.range)}`, r.link.kind === 'fibre' ? 'can’t be jammed' : r.link.lag ? `lag ${r.link.lag} s` : 'jammable');
    if (r.cam) out.push(...(r.cam.gimbal ? [`Zoom ${(r.cam.zoom || [1])[0]}-${Math.max(...(r.cam.zoom || [1]))}×`, ...(r.cam.thermal ? ['thermal'] : []), `spots ${km(r.cam.spot)}`]
      : [`Field ${r.cam.fov}°`, ...(r.cam.tilt ? [`tilted ${Math.round((r.cam.tilt * 180) / Math.PI)}° up`] : [])]));
    if (r.warhead) out.push(r.warhead.pen > 0 ? `Pierces ${r.warhead.pen} mm${r.warhead.tandem ? ' (tandem)' : ''}` : `Bursts ${r.warhead.blast} m`, 'contact fuse', `arms ${typeof DRONE !== 'undefined' ? DRONE.ARM_D : 20} m out`);
    if (w && w.kind === 'bomb') out.push(`${w.ammo} × ${w.each} kg`, `${w.blast} m burst`);
    if (w && w.kind === 'missile') out.push(`${w.ammo} missiles`, km(w.range), ...(w.heat ? [`${w.heat} mm`] : []));
    if (d.wing && !d.wing.control) { const W = wingAero(d); out.push(`breaks above ${Math.round(W.vne * 0.36) * 10} km/h`); }
    if (Budget.on) out.push(money(d.cost));
    return out;
  },
  // kinetic rounds lose penetration as they slow (by (v/v0)^1.43, slowed by the air as in flight); the rest don't
  PEN_KIN: { ap: 1, aphe: 1, apcr: 1, apds: 1, apfsds: 1, ball: 1 },
  penAt(S, D) { return Math.round(this.PEN_KIN[S.type] ? S.pen * Math.exp(-1.43 * S.k * (EARTH.rho0 || 1.2) * D) : S.pen || 0); },
  // a gun's shells: what each goes through at 500 m and 1 km (kinetic), or its blast
  shellSpecs(w) {
    const out = [];
    if (w && w.shells && typeof SHELLS !== 'undefined') for (const k of w.shells) {
      const S = SHELLS[k];
      if (!S) continue;
      out.push(S.pen && this.PEN_KIN[S.type] ? `${S.label} ${this.penAt(S, 500)}/${this.penAt(S, 1000)} mm at 500/1000 m` : S.pen ? `${S.label} ${S.pen} mm` : `${S.label} ${S.he || 0} mm blast`);
    }
    return out;
  },
  groundSpecs(d) {
    const out = [], w = d.weapon;
    if (d.engine) out.push(`${d.engine.kw} kW (${Math.round(d.engine.kw * 1.341)} hp)`, d.engine.fuel);
    if (d.track || d.awheel) { const t = d.track || d.awheel; out.push(`carries ${t.load} t`, `${Math.round(t.vmax * 3.6)} km/h`); }
    if (d.ring) out.push(`${d.ring.rate}°/s with up to ${d.ring.cap} t`, ...(d.ring.stab ? ['stabilised'] : []));
    if (d.mods) {
      const crew = d.mods.filter((m) => m.k === 'crew').length, rounds = d.mods.reduce((n, m) => n + (m.k === 'ammo' ? m.rounds || 0 : 0), 0);
      if (crew) out.push(`crew ${crew}`);
      if (rounds) out.push(`${rounds} rounds`);
    }
    if (w && w.kind === 'tgun') out.push(`${w.cal} mm`, `reload ${w.reload.toFixed(1)} s`, `${w.ammo} ready`);
    else if (w && w.kind === 'agun') out.push(`${w.cal} mm`, `${w.rate} rounds/s`, `${w.ammo} rounds`);
    else if (w && w.kind === 'smoke') out.push(`${w.ammo} salvos`);
    else if (w && (w.kind === 'missile' || w.kind === 'rocket')) out.push(`${w.ammo}${w.stow ? ` + ${w.stow}` : ''} ${w.label || 'rockets'}`, ...(w.range ? [`${w.range / 1000} km`] : []), ...(w.heat ? [`${w.heat} mm`] : []));
    out.push(...this.shellSpecs(w));
    if (d.searchRadar || d.trackRadar) out.push(`${(d.searchRadar || d.trackRadar).range / 1000} km`);
    if (d.rack) out.push(`${d.rack.rounds} rounds`, ...(d.autoload ? [`loads every ${d.autoload} s`] : []));
    if (d.seat) out.push(d.seat);
    if (d.troops) out.push(`${d.troops} troops`);
    // (the big update) drone bays and counter-drone kit
    if (d.dock) { const D = d.dock; out.push(`Carries ${D.n} drone${D.n > 1 ? 's' : ''}: up to ${D.kg} kg, ${D.span} m, ${money(D.budget)}${D.n > 1 ? ' each' : ''}`); }
    const C = d.cuas;
    if (C && C.jam) out.push(`Jams radios: they break up inside ${C.jam} m and are lost inside ${Math.round(C.jam * (typeof DRONE !== 'undefined' ? DRONE.LINK.LOSE : 0.32))} m`);
    if (C && C.detect) out.push(`Hears drones out to ${+(C.detect / 1000).toFixed(1)} km`);
    if (C && C.gun) out.push(`${C.gun.range} m alone, ${C.gun.cued} m with a sensor`, `${C.gun.rate} rounds/s`, `${C.gun.ammo} rounds`, 'airburst');
    if (C && C.laser) out.push(`${C.laser.range} m alone, ${C.laser.cued} m with a sensor`, `${C.laser.on} s of beam, ${C.laser.cool} s to cool`);
    if (d.cage && d.slat) out.push(`Crushes ${Math.round(d.slat * 100)}% of plain shaped charges`);
    return out;
  },
  // The depth row: where the part sits across the blueprint (a pair: how far out each one is).
  renderDepth(live) {
    const p = this.selected, row = $('#pi-depth'), core = p && p.def.gv && /^(hull|ring|roof)$/.test(p.def.place) && (p.def.place === 'hull' || !this.freePlace()) && Math.abs(partZ(p)) < 0.005; // (a tank's hull, ring or turret on the centre line: room for its armour instead; with Centre off a ring or turret can be moved across)
    if (!p || this.multi || zLocked(p.def) || core || innerRadar(p.def)) { row.hidden = true; return; } // (a radar set: its depth is its host's)
    row.hidden = false;
    const d = p.def, z = partZ(p), wings = this.parts.filter((q) => q.def.wing).map((q) => q.def.wing.span / 2 + 1);
    const lim = Math.min(zMax(p.def), Math.ceil(Math.max(4, Math.abs(z) + 1, ...wings))), input = $('#pi-z');
    $('#pi-z-label').textContent = d.twinZ ? 'Spread' : 'Depth';
    if (!live) { input.min = d.twinZ ? +twinMinZ(d).toFixed(2) : -lim; input.max = lim; input.step = this.unit() < 1 ? (this.gridOn() ? 0.025 : 0.005) : this.gridOn() ? 0.25 : 0.05; input.value = z; }
    $('#pi-z-val').textContent = this.zText(p);
  },
  // Where a part sits across, in words: out each side for a pair, else which side of the centre line.
  zText(p) {
    const z = partZ(p), a = Math.abs(z).toFixed(2);
    if (p.def.twinZ) return `±${a} m`;
    if (Math.abs(z) < 0.005) return 'centre';
    return this.kind === 'plane' || this.kind === 'tank' || this.kind === 'drone' || this.kind === 'ship' ? `${z > 0 ? 'right' : 'left'} ${a} m` : `${z > 0 ? '+' : '−'}${a} m`;
  },
  // The paint row: a swatch per skin (and the part's own look), lit for the paint the selection wears.
  renderPaint() {
    const row = $('#pi-paint'), list = this.withTwins([...this.sel]).filter((q) => skinnable(q.def));
    if (!list.length) { row.hidden = true; return; }
    row.hidden = false;
    const box = $('#pi-skins');
    if (!box.childElementCount) for (const id of ['', ...SKIN_IDS]) {
      const sk = SKINS[id], b = el('button', { class: 'skin-sw' + (id ? '' : ' own'), role: 'radio', 'data-skin': id, title: sk ? sk.name : 'Its own colours', 'aria-label': sk ? sk.name : 'Its own colours' });
      const tones = sk && sk.camo ? (typeof sk.camo === 'string' ? [sk.camo] : sk.camo.c) : null; // (a camouflage: a band of each of its tones)
      if (sk) b.style.background = tones ? `linear-gradient(135deg, ${sk.base} 0 45%, ${tones.map((c, i) => `${c} ${45 + (25 * i) / tones.length}% ${45 + (25 * (i + 1)) / tones.length}%`).join(', ')}, ${sk.base} 70%)` : sk.base;
      box.append(b);
    }
    const cur = new Set(list.map((q) => q.skin || ''));
    for (const b of box.children) b.setAttribute('aria-checked', String(cur.size === 1 && cur.has(b.dataset.skin)));
    const H = this.hosts();
    $('#btn-match').disabled = !list.some((q) => this.hostOf(q, H));
  },

  // Panels and buttons sit above the tray, whatever its height (it changes with the screen and the font),
  // and on phones the Fit button stays clear of the part panel.
  layout() {
    this.area = null;
    this.redraw();
    const ui = $('#build-ui');
    if (!ui || ui.hidden) return;
    ui.style.setProperty('--pal-h', `${Math.round(innerHeight - $('#palette').getBoundingClientRect().top)}px`);
    const fit = $('.fit-col'), info = $('#part-info');
    fit.style.bottom = ''; fit.style.right = ''; fit.classList.remove('row'); info.style.maxHeight = ''; info.style.overflowY = '';
    const hint = $('#build-3d-hint'); if (hint) hint.style.left = hint.style.maxWidth = hint.style.transform = hint.style.whiteSpace = '';
    if (info.hidden) return;
    let i = info.getBoundingClientRect(), f = fit.getBoundingClientRect();
    if (!(f.bottom > i.top - 6 && f.top < i.bottom && f.right > i.left && f.left < i.right)) return;
    // above the panel; a panel too tall for that on a wide screen (an armour part's): beside it. On a phone building
    // armour, with no room under the stats for the column (a small screen, a tall panel), a row of icons, and if even
    // that won't go, the panel a little shorter (it scrolls): the stats and the kind buttons are never covered
    if (innerWidth <= 760) {
      const top = $('#stats').getBoundingClientRect().bottom + 8;
      if ((this.kind === 'tank' || this.kind === 'drone' || this.kind === 'ship') && i.top - 8 - f.height < top) { // (and a drone's: the big update; a ship's)
        fit.classList.add('row'); f = fit.getBoundingClientRect();
        if (i.top - 8 - f.height < top) { info.style.maxHeight = `${Math.max(120, Math.floor(i.bottom - top - f.height - 8))}px`; info.style.overflowY = 'auto'; i = info.getBoundingClientRect(); }
      }
      fit.style.bottom = `${Math.round(innerHeight - i.top + 8)}px`;
    } else if (i.top - 8 - f.height >= $('#build-top').getBoundingClientRect().bottom + 6) fit.style.bottom = `${Math.round(innerHeight - i.top + 8)}px`;
    else fit.style.right = `${Math.round(innerWidth - i.left + 8)}px`;
    this.hintClear(fit);
  },
  // (P4 play-test) on a wide screen the 3D hint keeps clear of the Fit column when that moves in beside the part panel:
  // between the stats and the column, wrapping
  hintClear(fit) {
    const hint = $('#build-3d-hint');
    if (!hint || innerWidth <= 760) return;
    hint.style.left = hint.style.maxWidth = hint.style.transform = hint.style.whiteSpace = '';
    if (hint.hidden) return;
    const h = hint.getBoundingClientRect(), f = fit.getBoundingClientRect();
    if (!(h.right > f.left - 6 && h.left < f.right && h.bottom > f.top && h.top < f.bottom + 6)) return;
    const L = $('#stats').getBoundingClientRect().right + 10;
    hint.style.left = `${Math.round(L)}px`; hint.style.transform = 'none'; hint.style.whiteSpace = 'normal'; hint.style.maxWidth = `${Math.max(180, Math.round(f.left - 10 - L))}px`;
  },

  // ---------------------------------------------------------------- modals
  // ---------------------------------------------------------------- saved designs
  // The hangar keeps up to 100 designs in this browser. The blueprint remembers which one it is (savedAs),
  // so Save overwrites it in place and the button shows when there are changes that aren't saved yet.
  designs() { return store.get('rss.hangar', []).filter((x) => x && x.name && Array.isArray(x.parts)); },
  snapOf(d) { return JSON.stringify(d.air ? [d.kind || 'rocket', d.parts, d.drone || null, d.air] : d.drone ? [d.kind || 'rocket', d.parts, d.drone] : [d.kind || 'rocket', d.parts]); }, // (the bays' drone too, once picked; [C1] the air wing)
  // (the saved design read back the way the blueprint writes it, so one saved by an older version isn't
  // taken for changed)
  markSaved(d) {
    const ps = partsFromDesign(d.parts), c = this.choiceIn(d, ps), a = this.airIn(d, ps);
    this.savedAs = d.name; this.savedSnap = this.snapOf({ kind: d.kind, parts: designRows(ps), ...(c ? { drone: c } : {}), ...(a ? { air: a } : {}) }); this.save(); this.renderSaveState();
  },
  isDirty() { return !this.savedAs || this.snapOf(this.serialize()) !== this.savedSnap; },
  // work that would be lost by loading something else: changes since the last save, or since a template was loaded
  unsavedWork() { return this.parts.length > 0 && (this.savedAs ? this.isDirty() : this.snapOf(this.serialize()) !== this.baseSnap); },
  renderSaveState() {
    const b = $('#btn-save');
    if (!b) return;
    const dirty = this.isDirty();
    b.classList.toggle('unsaved', !!this.savedAs && dirty);
    b.classList.toggle('saved', !dirty);
    b.querySelector('.save-text').textContent = dirty ? 'Save' : 'Saved';
    b.title = !this.savedAs ? 'Save this design to the hangar (Ctrl+S)' : dirty ? `Save the changes to “${this.savedAs}” (Ctrl+S)` : `“${this.savedAs}” is saved in the hangar`;
  },
  storeDesign(name) {
    name = (name || '').trim().slice(0, 40) || (VEHICLE_KINDS[this.kind] ? VEHICLE_KINDS[this.kind].name : 'Rocket');
    this.name = name;
    const d = { ...this.serialize(), name, savedAt: Date.now() };
    const list = this.designs().filter((x) => x.name !== name);
    list.unshift(d);
    if (!store.set('rss.hangar', list.slice(0, 100))) { UI.toast('Could not save: this browser is not letting the game store anything', 'warn'); return false; }
    this.markSaved(d);
    this.renderStats();
    UI.toast(list.length > 100 ? `Saved “${name}” (the oldest design made room)` : `Saved “${name}”`);
    return true;
  },
  // Save button: straight into the design it already is, otherwise ask for a name.
  quickSave() {
    if (!this.parts.length) { UI.toast('Nothing to save yet: add some parts first'); return; }
    if (this.savedAs && this.designs().some((x) => x.name === this.savedAs)) { if (this.isDirty()) this.storeDesign(this.savedAs); else UI.toast(`“${this.savedAs}” is already saved`); return; }
    this.saveAs();
  },
  // A name box that warns before it replaces a different design with the same name.
  nameField(onSubmit) {
    const input = el('input', { type: 'text', maxlength: '40', value: this.name, 'aria-label': 'Design name', autocomplete: 'off', spellcheck: 'false' });
    const note = el('p', { class: 'hangar-note' });
    const check = () => {
      const n = input.value.trim();
      const clash = n && n !== this.savedAs && this.designs().some((x) => x.name === n);
      note.textContent = clash ? `You already have a design called “${n}”. Saving replaces it.` : '';
      note.hidden = !clash;
      return clash;
    };
    input.addEventListener('input', check);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); onSubmit(); } });
    check();
    return { input, note, check };
  },
  saveAs(after) {
    if (!this.parts.length) { UI.toast('Nothing to save yet: add some parts first'); return; }
    const wrap = el('div', { class: 'hangar' });
    const done = () => { if (this.storeDesign(f.input.value)) { UI.closeModal(); if (after) after(); } };
    const f = this.nameField(done);
    wrap.append(el('div', { class: 'hangar-save' }, f.input), f.note,
      el('p', { class: 'hangar-hint', text: 'Saved designs live in the Hangar, ready to load again or to copy as a code and share.' }));
    UI.modal({ kicker: 'Hangar', title: 'Save design', body: wrap, actions: [{ label: 'Cancel' }, { label: 'Save', primary: true, keepOpen: true, onClick: done }] });
    f.input.focus(); f.input.select();
  },

  // Designs travel as a short text code: "RSS1." + base64url of compact JSON, rows [type, x, y, flip, rot];
  // "RSS2." when parts also carry [..., z, att, skin] (depth, what they hang on, paint), and "RSS3." when some
  // also carry [..., mm] (armour dialled thicker or thinner), which older versions can't read. (The big update) a design
  // whose bays carry a picked drone adds d: { k: its key } for a stock one, { n: name, p: its rows, the same format } for a
  // saved one; older versions ignore it, and the prefix still goes by the design's own rows.
  designCode(d) {
    let ext = false, mm = false;
    const rowsOf = (list, own) => list.map((q) => {
      const r = [q.type, q.x, q.y, q.flip ? 1 : 0, q.rot || 0], more = [q.z ?? null, q.att ?? null, q.skin ?? null, q.mm ?? null];
      while (more.length && more[more.length - 1] == null) more.pop();
      if (more.length) { if (own) ext = true; r.push(...more); }
      if (own && more.length > 3) mm = true;
      return r;
    });
    const o = { n: d.name, k: d.kind || 'rocket', p: rowsOf(d.parts, true) }, c = d.drone;
    if (c && (c.key || Array.isArray(c.parts))) o.d = c.key ? { k: c.key } : { n: c.name, p: rowsOf(c.parts, false) };
    if (Array.isArray(d.air)) o.a = d.air.map((a) => (!a ? null : a.key ? { k: a.key } : { n: a.name, t: a.kind, p: rowsOf(a.parts || [], false) })); // ([C1] the air wing)
    const bytes = new TextEncoder().encode(JSON.stringify(o));
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return (mm ? 'RSS3.' : ext ? 'RSS2.' : 'RSS1.') + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },
  parseCode(text) {
    const m = /RSS[123]\.([A-Za-z0-9_-]+)/.exec(text || '');
    if (!m) return null;
    try {
      const b = atob(m[1].replace(/-/g, '+').replace(/_/g, '/'));
      const o = JSON.parse(new TextDecoder().decode(Uint8Array.from(b, (ch) => ch.charCodeAt(0))));
      const raw = Array.isArray(o.p) ? o.p.slice(0, 20000) : [];
      // (rows stay in place, unknown ones as null, so the att indices still point right)
      const rowsOf = (list) => list.map((q) => (Array.isArray(q) && typeof q[0] === 'string' && hasOwn(PARTS, q[0]) && isFinite(q[1]) && isFinite(q[2])
        ? { type: q[0], x: +q[1], y: +q[2], flip: !!q[3], rot: (q[4] | 0) & 3, z: q[5] == null ? undefined : +q[5], att: Number.isInteger(q[6]) ? q[6] : undefined, skin: typeof q[7] === 'string' ? q[7] : undefined, mm: Number.isFinite(q[8]) ? q[8] : undefined }
        : null));
      const parts = rowsOf(raw);
      const n = parts.filter(Boolean).length;
      if (!n) return null;
      const out = { name: String(o.n || 'Imported').slice(0, 40), kind: hasOwn(VEHICLE_KINDS, o.k) ? o.k : 'rocket', parts, dropped: raw.length - n, cut: (Array.isArray(o.p) ? o.p.length : 0) - raw.length };
      // (the big update) the drone its bays carry, cleaned as a save's is (Drone.cleanChoice: a stock key, or at most 40 rows)
      const D = o.d;
      if (D && typeof D === 'object' && typeof Drone !== 'undefined') out.drone = Drone.cleanChoice(D.k != null ? { key: D.k } : { name: D.n, parts: Array.isArray(D.p) && D.p.length <= DRONE.MAX_PARTS ? rowsOf(D.p) : null });
      // ([C1] the air wing its Hangar Decks carry, cleaned as a save's is: Carrier.cleanAir against the design's own hangars)
      if (Array.isArray(o.a) && typeof Carrier !== 'undefined') {
        const air = Carrier.cleanAir(o.a.slice(0, CARRIER.MAX_HANGARS).map((a) => (!a || typeof a !== 'object' ? null : a.k != null ? { key: a.k }
          : { name: a.n, kind: a.t, parts: Array.isArray(a.p) && a.p.length <= CARRIER.MAX_PARTS ? rowsOf(a.p).filter(Boolean) : null })), parts.filter(Boolean));
        if (air) out.air = air;
      }
      return out;
    } catch (e) { return null; }
  },
  copyCode(d) {
    const code = this.designCode(d);
    const fallback = () => {
      const ta = el('textarea', { class: 'code-box', readonly: '', rows: '4', 'aria-label': 'Design code' });
      ta.value = code;
      UI.modal({ kicker: 'Hangar', title: `Code for “${d.name}”`, body: el('div', null, el('p', { class: 'hangar-hint', text: 'Copy this code. Paste it into “Paste a code” in any copy of the game to get the design back.' }), ta), actions: [{ label: 'Done', primary: true }] });
      ta.focus(); ta.select();
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(() => UI.toast(`Copied the code for “${d.name}”`), fallback);
    else fallback();
  },
  pasteCode() {
    const ta = el('textarea', { class: 'code-box', rows: '4', placeholder: 'RSS1.…', 'aria-label': 'Design code', spellcheck: 'false' });
    const note = el('p', { class: 'hangar-note', hidden: '' });
    const go = (keep) => {
      const d = this.parseCode(ta.value);
      if (!d) { note.textContent = 'That is not a design code. Codes start with RSS1., RSS2. or RSS3.'; note.hidden = false; return; }
      UI.closeModal();
      this.savedAs = null;
      this.loadDesign(d);
      this.baseSnap = null; // pasted in: counts as unsaved work until it is saved
      if (keep) { // never quietly replace one of your own designs that happens to share the name
        const taken = new Set(this.designs().map((x) => x.name));
        let n = d.name, i = 2;
        while (taken.has(n)) n = `${d.name.slice(0, 35)} (${i++})`;
        this.storeDesign(n);
      }
      if (d.cut) UI.toast(`That design is too big: ${d.cut} parts past the 20,000th were left out`, 'warn');
      else if (d.dropped) UI.toast(`${d.dropped} part${d.dropped > 1 ? 's' : ''} from a newer version were left out`, 'warn');
      else if (!keep) UI.toast(`Loaded “${d.name}”`);
    };
    UI.modal({
      kicker: 'Hangar', title: 'Paste a design code',
      body: el('div', null, el('p', { class: 'hangar-hint', text: 'Paste a code someone copied from their hangar.' }), ta, note),
      actions: [{ label: 'Cancel' }, { label: 'Load', keepOpen: true, onClick: () => go(false) }, { label: 'Load and save', primary: true, keepOpen: true, onClick: () => go(true) }],
    });
    ta.focus();
  },

  openHangar() {
    const wrap = el('div', { class: 'hangar' });
    const saves = this.designs();
    const save = () => { if (this.storeDesign(f.input.value)) UI.closeModal(); };
    const f = this.nameField(save);
    f.input.id = 'hangar-name';
    const saveBtn = el('button', { class: 'btn primary small', text: 'Save' });
    saveBtn.addEventListener('click', save);
    wrap.append(el('div', { class: 'hangar-save' }, f.input, saveBtn), f.note);
    const tools = el('div', { class: 'hangar-tools' });
    const paste = el('button', { class: 'btn small', text: 'Paste a code' });
    paste.prepend(icon('copy'));
    paste.addEventListener('click', () => this.pasteCode());
    // (phones have no room for a Clear button on the top bar)
    const clear = el('button', { class: 'btn small danger', text: 'Clear the blueprint' });
    clear.prepend(icon('trash'));
    clear.addEventListener('click', () => { UI.closeModal(); this.confirmClear(); });
    tools.append(paste, clear);
    wrap.append(tools);
    wrap.append(el('h3', { class: 'summary-h', text: saves.length ? `Your designs · ${saves.length}` : 'Your designs' }));
    if (!saves.length) wrap.append(el('p', { class: 'hangar-hint', text: 'Nothing saved yet. Name the blueprint above and press Save, or use the Save button next to its name.' }));
    else {
      const list = el('div', { class: 'design-list' });
      const dpr = Math.min(devicePixelRatio || 1, 2);
      for (const s of saves) {
        const known = s.parts.filter((q) => q && hasOwn(PARTS, q.type));
        const kind = VEHICLE_KINDS[s.kind] ? VEHICLE_KINDS[s.kind].name : 'Rocket';
        const when = s.savedAt ? new Date(s.savedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '';
        const current = s.name === this.savedAs;
        const main = el('button', { class: 'design-main', title: `Load “${s.name}”` },
          renderDesignThumb(s, 64, 64, dpr, (VEHICLE_KINDS[s.kind] || VEHICLE_KINDS.rocket).launchRot),
          el('span', { class: 'design-text' },
            el('span', { class: 'template-name', text: s.name }),
            el('span', { class: 'template-blurb', text: `${kind} · ${known.length} parts${Budget.on ? ' · ' + money(designCost(known)) : ''}${when ? ' · ' + when : ''}${current ? ' · on the blueprint' : ''}` })));
        const code = el('button', { class: 'btn icon-only small', 'aria-label': `Copy a code for ${s.name}`, title: 'Copy as a code to share' });
        code.append(icon('copy'));
        const del = el('button', { class: 'btn icon-only small danger', 'aria-label': `Delete ${s.name}`, title: 'Delete' });
        del.append(icon('trash'));
        const row = el('div', { class: 'design' + (current ? ' current' : '') }, main, code, del);
        main.addEventListener('click', () => {
          const go = () => { UI.closeModal(); this.loadDesign(s); this.markSaved(s); UI.toast(`Loaded “${s.name}”`); };
          if (s.name !== this.savedAs && this.unsavedWork()) this.confirmLeave(go);
          else go();
        });
        code.addEventListener('click', () => this.copyCode(s));
        // two taps to delete: the first one asks
        del.addEventListener('click', () => {
          if (!del.classList.contains('armed')) { del.classList.add('armed'); del.textContent = 'Delete?'; setTimeout(() => { if (del.isConnected && del.classList.contains('armed')) { del.classList.remove('armed'); del.textContent = ''; del.append(icon('trash')); } }, 2500); return; }
          store.set('rss.hangar', this.designs().filter((x) => x.name !== s.name));
          if (s.name === this.savedAs) { this.savedAs = null; this.save(); this.renderSaveState(); }
          row.remove();
          UI.toast(`Deleted “${s.name}”`);
        });
        list.append(row);
      }
      wrap.append(list);
    }
    const groups = { rocket: 'Example rockets', plane: 'Planes', military: 'Military aircraft', car: 'Cars', tank: 'Ground forces', heli: 'Helicopters', drone: 'Drones', ship: 'Ships' };
    // (P4 play-test: building Armour, its stock vehicles first, not five screens down; a drone, the stock drones)
    const order = this.kind === 'tank' || this.kind === 'drone' || this.kind === 'ship' ? [this.kind, ...Object.keys(groups).filter((k) => k !== this.kind)] : Object.keys(groups);
    for (const kind of order) {
      // (a template's own group first: the flying boat is filed under Ships; a warship is a ship, never a military aircraft)
      const keys = Object.keys(TEMPLATES).filter((k) => { const t = TEMPLATES[k]; return (groups[t.group] ? t.group : t.kind === 'tank' ? 'tank' : t.kind === 'ship' ? 'ship' : t.military ? 'military' : t.kind || 'rocket') === kind; });
      const sc = kind === 'ship' ? new Map(keys.map((k) => [k, shipClass(TEMPLATES[k])])) : null;
      if (sc) keys.sort((a, b) => sc.get(a).rank - sc.get(b).rank || sc.get(a).cost - sc.get(b).cost); // (by class, then cost: the flying boat last)
      if (!keys.length) continue;
      wrap.append(el('h3', { class: 'summary-h', text: groups[kind] }));
      if (kind === 'tank') wrap.append(el('p', { class: 'hangar-hint', text: 'Open one, turn on X-ray, and see how it’s built.' }));
      const tl = el('div', { class: 'template-list' });
      for (const key of keys) {
        const t = TEMPLATES[key];
        const cls = kind === 'tank' ? groundClass(t) : sc ? sc.get(key).name : null;
        const b = el('button', { class: 'template' },
          el('span', { class: 'template-name', text: t.name }),
          el('span', { class: 'template-blurb', text: cls ? `${cls} · ${t.blurb}` : t.blurb }));
        b.addEventListener('click', () => {
          const go = () => { UI.closeModal(); this.loadTemplate(key); };
          if (this.unsavedWork()) this.confirmLeave(go); else go();
        });
        tl.append(b);
      }
      wrap.append(tl);
    }
    UI.modal({ kicker: 'Hangar', title: 'Vehicles', body: wrap, actions: [{ label: 'Close' }] });
    $('#modal-card').scrollTop = 0; // focusing Close would otherwise open the list scrolled to the bottom
    if (!isTouch) f.input.focus({ preventScroll: true });
  },
  // Loading over a saved design with unsaved changes: offer to keep them first.
  confirmLeave(go) {
    UI.modal({
      title: this.savedAs ? `Save the changes to “${this.savedAs}”?` : 'Save this design first?', body: 'Loading another design replaces the blueprint.',
      actions: [{ label: 'Cancel' }, { label: 'Discard', danger: true, onClick: go }, { label: 'Save first', primary: true, onClick: () => { if (!this.savedAs) this.saveAs(go); else if (this.storeDesign(this.savedAs)) go(); } }],
    });
  },

  // ---------------------------------------------------------------- input
  bindDom() {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      if (App.scene !== 'build') return;
      c.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
      if (this.pointers.size === 2) {
        if (this.drag && !this.drag.fromPalette) this.cancelDrag();
        this.pan = null;
        this.pinch = this.pinchInfo();
        this.orbit = null;
        return;
      }
      if (this.in3D()) { this.down3D(e); return; }
      const w = this.screenToWorld(e.clientX, e.clientY), hits = this.hitParts(w), add = e.shiftKey || e.ctrlKey || e.metaKey, pick = add || this.selectMode;
      // parts at different depths behind one another: the selected one keeps hold, and a tap on it picks the one behind
      const i = !this.multi ? hits.indexOf(this.selected) : -1, hit = i >= 0 ? hits[i] : hits[0] || null;
      if (hit && e.button === 0 && pick && (add || !this.sel.has(hit))) this.toggleSel(hit); // pick several
      else if (hit && e.button !== 2 && e.button !== 1) { this.grab(hit, w, e.pointerId); if (i >= 0 && hits.length > 1) this.drag.behind = hits[(i + 1) % hits.length]; }
      else if (pick && e.button === 0) this.box = { pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, add };
      else {
        this.pan = { pointerId: e.pointerId };
        this.panMoved = false;
      }
    });
    c.addEventListener('pointermove', (e) => {
      if (App.scene !== 'build') return;
      const p = this.pointers.get(e.pointerId);
      if (!p) { if (e.pointerType === 'mouse') this.hover(e.clientX, e.clientY); return; }
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (this.pointers.size === 2 && this.pinch) {
        const now = this.pinchInfo();
        if (this.in3D()) { // pinch zooms, two fingers moving together slide the view
          this.cam.scale = clamp(this.cam.scale * (now.d / this.pinch.d), 3, 90 / this.unit());
          Render3D.panBy(now.cx - this.pinch.cx, now.cy - this.pinch.cy);
        } else {
          this.zoomAt(now.d / this.pinch.d, now.cx, now.cy);
          this.cam.x -= (now.cx - this.pinch.cx) / this.cam.scale;
          this.cam.y += (now.cy - this.pinch.cy) / this.cam.scale;
        }
        this.pinch = now;
        return;
      }
      if (this.orbit && this.orbit.pointerId === e.pointerId) {
        if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 6) this.orbit.moved = true;
        if (this.orbit.moved) Render3D.orbitBy(dx, dy);
        return;
      }
      if (this.pan3d && this.pan3d.pointerId === e.pointerId) { Render3D.panBy(dx, dy); return; }
      if (this.box && this.box.pointerId === e.pointerId) { this.box.x = e.clientX; this.box.y = e.clientY; this.showBox(this.box); return; }
      if (this.drag && !this.drag.fromPalette && this.drag.pointerId === e.pointerId) {
        if (!this.drag.moved && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < 6) return;
        if (!this.drag.moved && this.in3D()) Render3D.editView(true);
        this.drag.moved = true;
        this.dragTo(e.clientX, e.clientY);
      } else if (this.pan && this.pan.pointerId === e.pointerId) {
        if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 4) this.panMoved = true;
        this.cam.x -= dx / this.cam.scale;
        this.cam.y += dy / this.cam.scale;
      }
    });
    const up = (e) => {
      if (App.scene !== 'build') return;
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch = null;
      if (this.pan3d && this.pan3d.pointerId === e.pointerId) { this.pan3d = null; return; }
      if (this.box && this.box.pointerId === e.pointerId) {
        const b = this.box;
        this.box = null; this.showBox(null);
        if (e.type === 'pointercancel') return;
        if (Math.hypot(b.x - b.sx, b.y - b.sy) > 6) this.boxSelect(b.sx, b.sy, b.x, b.y, b.add);
        else if (!b.add) { this.selected = null; this.renderInfo(); } // a tap on empty blueprint clears it
        return;
      }
      if (this.orbit && this.orbit.pointerId === e.pointerId) {
        // a tap selects the part under it (or clears the selection)
        if (!this.orbit.moved && e.type !== 'pointercancel') { this.selected = this.orbit.part || null; this.renderInfo(); }
        this.orbit = null;
        return;
      }
      if (this.drag && !this.drag.fromPalette && this.drag.pointerId === e.pointerId) {
        if (e.type === 'pointercancel') this.cancelDrag();
        else if (this.drag.moved) this.dropDrag(e.clientY);
        else { // a tap: in Select mode it drops the part from the group; on a part already selected, it picks the one behind
          const d = this.drag;
          this.endDrag();
          if (this.selectMode && d.list.length > 1) this.toggleSel(d.part);
          else if (d.behind) { this.selected = d.behind; this.renderInfo(); }
        }
      }
      if (this.pan && this.pan.pointerId === e.pointerId) {
        if (!this.panMoved && e.type !== 'pointercancel') { this.selected = null; this.renderInfo(); }
        this.pan = null;
      }
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', () => { if (this.hover3d) this.redraw(); this.hover3d = null; });
    c.addEventListener('wheel', (e) => {
      if (App.scene !== 'build') return;
      e.preventDefault();
      const f = Math.exp(-e.deltaY * 0.0015);
      if (this.in3D()) this.cam.scale = clamp(this.cam.scale * f, 3, 90 / this.unit());
      else this.zoomAt(f, e.clientX, e.clientY);
    }, { passive: false });
    c.addEventListener('contextmenu', (e) => e.preventDefault());

    addEventListener('keydown', (e) => {
      const t = e.target, slider = t.tagName === 'INPUT' && t.type === 'range'; // (a focused slider keeps its arrow keys, not the rest)
      if (App.scene !== 'build' || UI.modalOpen || (t.tagName === 'INPUT' && !slider) || t.tagName === 'TEXTAREA' || (slider && e.code.startsWith('Arrow'))) return;
      // the Ctrl shortcuts are fixed; the rest are the binding table's (Keys, controls.js: their defaults the old keys)
      const mod = e.ctrlKey || e.metaKey, K = (id) => Keys.is(e.code, id);
      if (mod && e.code === 'KeyS') { e.preventDefault(); if (e.shiftKey) this.saveAs(); else this.quickSave(); return; }
      if (K('bDelete') && this.selected) { e.preventDefault(); this.deleteSel(); }
      else if (mod && e.code === 'KeyA') { e.preventDefault(); this.selectAll(); }
      else if (mod && e.code === 'KeyC') { e.preventDefault(); this.copySel(); }
      else if (mod && e.code === 'KeyX') { e.preventDefault(); this.copySel(true); }
      else if (mod && e.code === 'KeyV') { e.preventDefault(); this.paste(); }
      else if (mod && e.code === 'KeyZ') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); }
      else if (mod && e.code === 'KeyY') { e.preventDefault(); this.redo(); }
      else if (mod && e.code === 'KeyD') { e.preventDefault(); this.duplicateSelected(); }
      else if (K('bLaunch') && this.ctrl) App.launch();
      else if (K('bFit')) this.fitView();
      else if (K('bRotate') && !mod) this.rotateSel();
      else if (K('b3d')) App.setPreview3D(!Settings.get('build3d'));
      else if (K('bGrid') && !mod) this.setGrid(!this.grid);
      else if (K('bMatch') && !mod) this.matchPaint();
      else if (K('bXray') && !mod && this.xrayAvail()) this.setXray(!this.xrayOn()); // (Ctrl+X is cut)
      else if ((K('bIn') || K('bOut')) && !this.drag) { e.preventDefault(); const k = this.unit() * (e.shiftKey ? 1 : this.gridOn() ? 0.25 : 0.1); this.nudgeZ(K('bIn') ? -k : k); }
      else if (e.code === 'Escape') { if (this.drag) this.cancelDrag(); else { this.selected = null; this.renderInfo(); if (this.selectMode) this.setSelectMode(false); } }
      else if (this.selected && !this.drag && e.code.startsWith('Arrow')) {
        e.preventDefault();
        const k = this.unit() * (e.shiftKey ? 1 : this.gridOn() ? 0.25 : 0.1), dir = { ArrowLeft: [-k, 0], ArrowRight: [k, 0], ArrowUp: [0, k], ArrowDown: [0, -k] }[e.code];
        if (dir) this.nudgeSel(dir[0], dir[1]);
      }
    });

    $('#btn-launch').addEventListener('click', () => App.launch());
    $('#s-fix').addEventListener('click', () => this.fitRadar());
    $('#btn-delete').addEventListener('click', () => this.deleteSel());
    $('#btn-dup').addEventListener('click', () => this.duplicateSelected());
    $('#btn-copy').addEventListener('click', () => this.copySel());
    $('#btn-rotate').addEventListener('click', () => this.rotateSel());
    $('#btn-select').addEventListener('click', () => this.setSelectMode(!this.selectMode));
    $('#btn-paste').addEventListener('click', () => this.paste());
    $('#btn-paste').hidden = !this.clip;
    $('#btn-fit').addEventListener('click', () => this.fitView());
    $('#btn-grid').setAttribute('aria-pressed', String(!!this.grid));
    $('#btn-grid').addEventListener('click', () => this.setGrid(!this.grid));
    $('#btn-snapc').addEventListener('click', () => this.setSnapCentre(!this.snapC));
    // depth: the slider moves the part live and counts as one step to undo when it's let go
    const zIn = $('#pi-z'), zStep = (k) => this.nudgeZ(k * this.unit() * (this.gridOn() ? 0.25 : 0.1));
    zIn.addEventListener('input', () => this.setDepth(+zIn.value, true));
    zIn.addEventListener('change', () => { this.setDepth(+zIn.value, true); this.changed(); this.renderInfo(); });
    $('#btn-z-in').addEventListener('click', () => zStep(-1));
    $('#btn-z-out').addEventListener('click', () => zStep(1));
    // armour: the slider dials it live, one step to undo when it's let go; the steppers 5 mm at a time
    const mmIn = $('#pi-mm');
    mmIn.addEventListener('input', () => this.setMm(+mmIn.value, true));
    mmIn.addEventListener('change', () => this.setMm(+mmIn.value));
    $('#btn-mm-down').addEventListener('click', () => this.stepMm(-1));
    $('#btn-mm-up').addEventListener('click', () => this.stepMm(1));
    $('#btn-test-turret').addEventListener('click', () => this.testTurret());
    $('#btn-dock').addEventListener('click', () => this.pickDrone()); // (the big update: what a drone bay carries)
    $('#btn-air').addEventListener('click', () => this.pickAir()); // ([C1] what a Hangar Deck carries)
    $('#btn-xray').addEventListener('click', () => this.setXray(!this.xrayOn()));
    $('#btn-armour').addEventListener('click', () => this.setArmourView(!this.armourView));
    $('#pi-skins').addEventListener('click', (e) => { const b = e.target.closest('.skin-sw'); if (b) this.paintSel(b.dataset.skin || null); });
    $('#btn-match').addEventListener('click', () => this.matchPaint());
    $('#btn-paint-all').addEventListener('click', () => this.paintAll());
    $('#btn-undo').addEventListener('click', () => this.undo());
    $('#btn-redo').addEventListener('click', () => this.redo());
    const sym = $('#btn-sym');
    sym.setAttribute('aria-pressed', String(this.symmetry));
    sym.addEventListener('click', () => {
      this.symmetry = !this.symmetry;
      this.redraw();
      store.set(this.symKey(this.kind), this.symmetry);
      sym.setAttribute('aria-pressed', String(this.symmetry));
      UI.toast(!this.symmetry ? 'Symmetry off' : this.kind === 'plane' ? 'Symmetry on: whatever goes out on one wing gets a twin on the other'
        : this.kind === 'tank' ? 'Symmetry on: whatever goes on one side gets a twin on the other' : 'Symmetry on: parts are mirrored across the centre line');
    });
    $('#btn-clear').addEventListener('click', () => this.confirmClear());
    $('#btn-save').addEventListener('click', () => this.quickSave());
    $('#s-name').addEventListener('click', () => this.saveAs()); // tap the name to rename or save a copy
    // the stats panel folds down to its name and numbers (on by default on short phone screens)
    const stats = $('#stats'), tog = $('#btn-stats');
    const fold = (on) => {
      stats.classList.toggle('collapsed', on);
      this.layout();
      tog.setAttribute('aria-expanded', String(!on));
      tog.setAttribute('aria-label', on ? 'Show more' : 'Show less'); tog.title = tog.getAttribute('aria-label');
    };
    fold(store.get('rss.statsFolded', innerHeight < 520 || (innerHeight < 700 && innerWidth <= 760)));
    tog.addEventListener('click', () => { const on = !stats.classList.contains('collapsed'); fold(on); store.set('rss.statsFolded', on); });
    $('#btn-templates').addEventListener('click', () => this.openHangar());
    document.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => this.pickKind(b.dataset.kind)));
    this.moreMenu();
  },
  // A narrow phone's top bar: Hangar, 3D, Symmetry, X-ray and Clear move into the "…" popover (the very same buttons,
  // their handlers and ids kept) and back when the window widens again
  moreMenu() {
    const more = $('#btn-more'), pop = $('#more-pop');
    if (!more || !pop || !window.matchMedia) return;
    const ids = ['#btn-templates', '#btn-3d-build', '#btn-sym', '#btn-xray', '#btn-clear'];
    const home = ids.map((id) => { const b = $(id); return { b, parent: b.parentNode, next: b.nextSibling }; });
    const show = (on) => { pop.hidden = !on; more.setAttribute('aria-expanded', String(on)); more.classList.toggle('on', on); };
    const mq = matchMedia('(max-width: 480px)');
    const place = () => {
      show(false);
      if (mq.matches) { for (const h of home) pop.append(h.b); }
      else for (const h of home) h.parent.insertBefore(h.b, h.next); // (each before the text node that followed it: those never move)
      this.redraw();
    };
    if (mq.addEventListener) mq.addEventListener('change', place); else if (mq.addListener) mq.addListener(place);
    place();
    more.addEventListener('click', (e) => { e.stopPropagation(); show(pop.hidden); Sound.click(); });
    pop.addEventListener('click', (e) => { if (e.target.closest('button') && !e.target.closest('.toggle')) show(false); }); // (a toggle stays open to show its new state)
    addEventListener('pointerdown', (e) => { if (!pop.hidden && !pop.contains(e.target) && !more.contains(e.target)) show(false); }, true);
    addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden) show(false); }, true);
  },

  confirmClear() {
    UI.modal({
      title: 'Clear the blueprint?', body: 'Every part on the blueprint will be removed. You can undo this.',
      actions: [{ label: 'Cancel' }, { label: 'Clear', danger: true, primary: true, onClick: () => { this.parts = []; this.selected = null; this.savedAs = null; this.changed(); this.renderInfo(); } }],
    });
  },

  pinchInfo() {
    const [a, b] = [...this.pointers.values()];
    return { d: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
  },
  zoomAt(f, sx, sy) {
    this.redraw();
    const before = this.screenToDisp(sx, sy);
    this.cam.scale = clamp(this.cam.scale * f, Math.min(3, this.zoomMin()), 90 / this.unit());
    const after = this.screenToDisp(sx, sy);
    this.cam.x += before.x - after.x;
    this.cam.y += before.y - after.y;
  },

  // Start moving a part from where the pointer took hold of it (w: that point in part space). It takes
  // along the rest of the selection (if it's in it) and everything attached to them; the mirror twins of
  // the parts taken follow mirrored, with whatever is attached to them.
  grab(part, w, pointerId) {
    const list = this.multi && this.sel.has(part) ? [...this.sel] : [part], H = this.hosts();
    const group = [...new Set([...list, ...this.kidsOf(list, H)])], inG = new Set(group);
    const twins = [...new Set(list.map((p) => p.mirror).filter((m) => m && !inG.has(m)))];
    const twinKids = new Map(twins.map((m) => [m, this.kidsOf([m], H).filter((q) => !inG.has(q))]));
    const origs = new Map([...group, ...twins, ...[...twinKids.values()].flat()].map((q) => [q, this.pose(q)]));
    this.drag = { part, type: part.type, offset: { x: w.x - part.x, y: w.y - part.y }, orig: this.pose(part), moved: false, pointerId, list, group, twins, twinKids, origs, H };
    if (list.length > 1) this._primary = part; else this.selected = part;
    this.renderInfo();
  },
  // 3D: a mouse drags any part; a finger drags the part already selected (tap it first), so a finger on
  // the craft can still turn the view. Anything else orbits; the right or middle button slides the view.
  down3D(e) {
    if (e.pointerType === 'mouse' && (e.button === 1 || e.button === 2)) { this.pan3d = { pointerId: e.pointerId }; return; }
    const hit = Render3D.pickPart(e.clientX, e.clientY), part = hit && hit.part;
    const add = e.shiftKey || e.ctrlKey || e.metaKey, pick = add || this.selectMode;
    if (pick && part && (add || !this.sel.has(part))) { this.toggleSel(part); return; }
    if (pick && !part) { this.box = { pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, add }; return; }
    const sel = this.selected, mine = part && (this.sel.has(part) || (sel && part === sel.mirror));
    if (part && (e.pointerType === 'mouse' || mine)) {
      // hold it where the pointer took it; if the blueprint is side-on just now (the view turns to face it
      // once the part moves), the part comes to the pointer instead
      const at = this.pointerToPart(e.clientX, e.clientY, partZc(part)), r = partRect(part);
      const near = at && at.x > r.l - 1 && at.x < r.r + 1 && at.y > r.b - 1 && at.y < r.t + 1;
      this.grab(part, near ? at : part, e.pointerId);
      return;
    }
    this.orbit = { pointerId: e.pointerId, moved: false, part };
  },
  // Mouse hover: show which part a click would take.
  hover(cx, cy) {
    const c = this.canvas;
    if (this.in3D()) {
      const hit = Render3D.pickPart(cx, cy), was = this.hover3d;
      this.hover3d = hit && hit.part ? hit.part : null;
      if (this.hover3d !== was) this.redraw(); // (the highlight moves)
      c.style.cursor = this.hover3d ? 'grab' : 'default';
    } else c.style.cursor = this.hitPart(this.screenToWorld(cx, cy)) ? 'grab' : 'default';
  },
  // What the 3D view draws as the part being placed: the part and, with symmetry, its mirror twin, in the
  // paint it will take from what it goes on.
  ghosts() {
    const d = this.drag;
    if (!d || !d.fromPalette || !d.ghost) return [];
    const g = d.ghost, rot = d.rot || 0, def = PARTS[d.type], skin = g.host ? cleanSkin(skinOf(g.host), def) : null;
    const list = [{ type: d.type, x: g.x, y: g.y, z: g.z, rot, flip: g.x < 0, skin, ok: g.ok }];
    if (g.ok && this.symmetry && this.mirrorOk(d.type, g.x, g.y, [], rot, g.z)) { const m = this.mirrorOf({ type: d.type, ...g, rot }); list.push({ type: d.type, ...m, flip: m.x < 0, skin, ok: true }); }
    return list;
  },
  markers3d() { return !this.drag; },

  // The pointer moved while dragging: find the spot (in 3D on the surface under it, else on the blueprint)
  // and move the part there, with everything that goes with it.
  dragTo(cx, cy) {
    const d = this.drag;
    this.redraw();
    d.last = { x: cx, y: cy };
    const lift = d.fromPalette && isTouch ? 44 : 0; // keep a part from the tray visible above the finger
    const pal = $('#palette'), overPalette = cy > pal.getBoundingClientRect().top;
    pal.classList.toggle('drop-remove', !d.fromPalette);
    pal.classList.toggle('drop-hot', overPalette);
    const rot = d.part ? d.part.rot || 0 : d.rot || 0, moving = d.origs ? [...d.origs.keys()] : [];
    let s = null;
    if (this.in3D() && Render3D.surfaceHit) {
      const hit = Render3D.surfaceHit(cx, cy - lift, new Set(moving));
      if (hit && hit.part) { this.mpp = hit.mpp; s = this.attach(d.type, rot, hit, this.parts.filter((p) => !d.origs || !d.origs.has(p))); }
    }
    if (!s) {
      const z0 = d.part ? d.orig.z : undefined, w = this.pointerToPart(cx, cy - lift, d.part ? partZc(d.part) : 0);
      if (!w) return; // the 3D view sees the blueprint edge-on: keep the last spot
      this.mpp = w.mpp;
      s = this.snap(d.type, { x: w.x - d.offset.x, y: w.y - d.offset.y, z: z0 }, moving, rot);
    }
    if (isTouch && s.attached && s.ok && !(d.ghost && d.ghost.attached && d.ghost.ok) && navigator.vibrate) navigator.vibrate(8); // a tick as it snaps on
    d.ghost = s;
    d.host = s.host || null;
    if (d.part) this.moveDragged(s);
  },
  // Put the dragged part at spot s, the rest of what it takes along by the same step, and the mirror
  // twins where they mirror it (or back where they were, if they don't fit there).
  moveDragged(s) {
    const d = this.drag, o = d.orig, dx = s.x - o.x, dy = s.y - o.y, dz = s.z - o.z;
    this.redraw();
    for (const [q, p] of d.origs) this.setPose(q, p);
    for (const q of d.group) { const p = d.origs.get(q); this.setPose(q, { x: p.x + dx, y: p.y + dy, z: p.z + this.zStep(q, dz, d.list, d.H) }); }
    this.setPose(d.part, s);
    const outside = this.parts.filter((q) => !d.origs.has(q)), moving = new Set(d.group);
    d.twinMoved = new Set();
    for (const m of d.twins) {
      const p = m.mirror, pose = p && this.mirrorOf(p);
      if (!pose) continue;
      const mo = d.origs.get(m), kids = d.twinKids.get(m) || [];
      this.setPose(m, pose);
      for (const k of kids) { const ko = d.origs.get(k); this.setPose(k, { x: ko.x + m.x - mo.x, y: ko.y + m.y - mo.y, z: ko.z + this.zStep(k, m.z - mo.z, [m], d.H) }); }
      const fits = ![m, ...kids].some((q) => outside.some((r) => partsClash(q, r)) || d.group.some((r) => partsClash(r, q)));
      if (fits) { d.twinMoved.add(m); moving.add(m); kids.forEach((k) => moving.add(k)); } else { this.setPose(m, mo); for (const k of kids) this.setPose(k, d.origs.get(k)); }
    }
    // the group has to clear everything that stays, twins left where they were included
    d.ghost = { ...s, ok: s.ok && this.groupFits(d.group, [...moving]) };
  },

  // The drag is over: let the 3D view move again and the tray stop offering to take the part back.
  endDrag() {
    this.drag = null;
    this.mpp = null;
    this.redraw();
    if (Render3D.ready) Render3D.editView(false);
    const pal = $('#palette');
    pal.classList.remove('drop-remove', 'drop-hot');
  },

  dropDrag(clientY) {
    const d = this.drag;
    this.endDrag();
    if (!d || !d.ghost) return;
    const overPalette = clientY > $('#palette').getBoundingClientRect().top, s = d.ghost;
    if (d.fromPalette) {
      if (overPalette || !s.ok) return;
      this.addPart(d.type, s.x, s.y, d.rot || 0, { z: s.z, att: s.att, host: s.host });
      if (innerRadar(PARTS[d.type]) && this.selected && this.selected.type === d.type) this.peek(); // (a radar set: see it inside)
      return;
    }
    const p = d.part;
    if (!this.parts.includes(p)) return; // gone while it was being dragged
    if (overPalette) { if (d.list.length > 1) this.deleteSel(); else { this.selected = p; this.deleteSelected(); } return; }
    if (!s.ok) { this.cancelDrag(d); this.changed(); return; }
    // the part hangs on what it was dropped against; the others it took along keep theirs while they still
    // touch them, and a twin hangs on the twin of its host
    const byId = new Map(this.parts.map((q) => [q.id, q])), inG = new Set(d.group);
    p.att = s.att ? s.att.id : null;
    for (const q of d.group) {
      const h = q !== p && byId.get(q.att);
      if (h && !inG.has(h) && !this.holds(h, q)) q.att = null;
    }
    for (const m of d.twins) {
      const q = m.mirror;
      if (!q) continue;
      if (!d.twinMoved || !d.twinMoved.has(m)) { q.mirror = null; m.mirror = null; continue; } // it stayed where it was
      const h = byId.get(q.att);
      m.att = h ? (h.mirror || h).id : null;
    }
    // a single part (with nothing on it) dropped off the centre line gets a twin, with symmetry on
    if (d.list.length === 1 && !p.mirror && d.group.length === 1 && this.symmetry && this.mirrorOk(p.type, p.x, p.y, [p], p.rot || 0, p.z)) {
      const t = this.mirrorOf(p), h = byId.get(p.att), m = makePart(p.type, t.x, t.y, { flip: t.x < 0, rot: t.rot, z: t.z, att: h ? (h.mirror || h).id : null, skin: p.skin, mm: p.mm });
      this.parts.push(m); p.mirror = m; m.mirror = p;
    }
    this.linkMirrors();
    this.changed();
    this.renderInfo();
    if (innerRadar(p.def)) this.peek();
  },

  cancelDrag(dd) {
    const d = dd || this.drag;
    if (d && d.origs) for (const [q, o] of d.origs) this.setPose(q, o);
    this.endDrag();
  },

  // ---------------------------------------------------------------- render
  render(ctx, W, H, dpr) {
    const S = this.cam.scale * dpr;
    const Wd = W * dpr, Hd = H * dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const g = ctx.createLinearGradient(0, 0, 0, Hd), T = this.theme();
    g.addColorStop(0, T.bg1); g.addColorStop(1, T.bg2);
    ctx.fillStyle = g; ctx.fillRect(0, 0, Wd, Hd);
    const X = (x) => Wd / 2 + (x - this.cam.x) * S, Y = (y) => Hd / 2 - (y - this.cam.y) * S;
    const x0 = this.cam.x - Wd / 2 / S, x1 = this.cam.x + Wd / 2 / S;
    const y0 = this.cam.y - Hd / 2 / S, y1 = this.cam.y + Hd / 2 / S;
    // the grid: in grid mode every half metre (and quarter, close up), else only faint 2 m lines for scale
    // (a drone's blueprint: all of it a tenth the size, lines every 20 cm, the ruler in centimetres)
    const u = this.unit(), su = this.cam.scale * u, grid = this.gridOn(), minor = u * (su > 40 ? 0.25 : su > 14 ? 0.5 : 1);
    ctx.lineWidth = 1;
    for (const [stepv, col] of grid ? [[minor, `rgba(${T.grid},0.045)`], [2 * u, `rgba(${T.grid},0.10)`]] : [[2 * u, `rgba(${T.grid},0.045)`]]) {
      ctx.strokeStyle = col;
      ctx.beginPath();
      for (let x = Math.floor(x0 / stepv) * stepv; x <= x1; x += stepv) { const sx = Math.round(X(x)) + 0.5; ctx.moveTo(sx, 0); ctx.lineTo(sx, Hd); }
      for (let y = Math.floor(y0 / stepv) * stepv; y <= y1; y += stepv) { const sy = Math.round(Y(y)) + 0.5; ctx.moveTo(0, sy); ctx.lineTo(Wd, sy); }
      ctx.stroke();
    }
    // ruler on the left edge, in metres
    ctx.fillStyle = T.ruler;
    ctx.font = `500 ${9 * dpr}px "IBM Plex Mono", ui-monospace, monospace`;
    ctx.textAlign = 'left';
    const rot = this.viewRot;
    if (!rot && u < 1) { for (let i = Math.ceil(y0 / (2 * u)); i * 2 * u <= y1; i++) if (su > 8) ctx.fillText(`${i * 20} cm`, 4 * dpr, Y(i * 2 * u) - 3 * dpr); }
    else if (!rot) for (let y = Math.ceil(y0 / 2) * 2; y <= y1; y += 2) if (this.cam.scale > 8) ctx.fillText(`${y} m`, 4 * dpr, Y(y) - 3 * dpr);
    // the symmetry axis is the part-space centre line, wherever the view turns it
    ctx.strokeStyle = this.symmetry ? T.sym : `rgba(${T.grid},0.25)`;
    ctx.setLineDash([6 * dpr, 6 * dpr]);
    const ax = this.toDisp(0, 1), far = (Wd + Hd) / S;
    ctx.beginPath(); ctx.moveTo(X(-ax.x * far), Y(-ax.y * far)); ctx.lineTo(X(ax.x * far), Y(ax.y * far)); ctx.stroke();
    ctx.setLineDash([]);
    const XY = (x, y) => { const d = this.toDisp(x, y); return [X(d.x), Y(d.y)]; };

    ctx.setTransform(S, 0, 0, -S, Wd / 2 - this.cam.x * S, Hd / 2 + this.cam.y * S);
    ctx.rotate(rot);
    const lw = 1.2 / this.cam.scale;
    if (this.turretTest) { this.turretTest.g.ring.aimYaw = 0; this.turretTest = null; } // (a 3D test, left for 2D)
    // X-ray and the armour view: parts.js draws plated parts see-through or coloured by thickness while these are set
    PartPaint.xray = this.xrayShown() ? this.parts : null; PartPaint.armour = !!this.armourView;
    // an aircraft's X-ray (or a set's peek): the bodies holding radar sets go see-through over them
    const hosts = PartPaint.xray && !this.xrayArmour() ? new Set(this.parts.filter((p) => innerRadar(p.def)).map((p) => p.att)) : null;
    const d = this.drag;
    PartPaint.ship = shipPaintOf(this.parts, this.name, 0, true); // [WP16a] (a ship's model context, afresh as she is edited, and name, for her parts' 2D art: null without a ship part)
    try {
      // back to front (the view looks from +z): parts on the far side are drawn first and fade into the
      // blueprint; wings and pods go over the hull they pass through
      for (const p of sideOrder(this.parts)) {
        const loose = !this.attached.has(p.id), z = partZ(p);
        ctx.globalAlpha = (loose ? 0.4 : 1) * (hosts && hosts.has(p.id) ? 0.35 : 1);
        drawPart(ctx, p, lw);
        if (z < -0.05 && !p.def.twinZ) { partPath(ctx, p); ctx.fillStyle = `rgba(${T.fade},${Math.min(0.5, 0.15 + 0.04 * -z).toFixed(3)})`; ctx.fill(); }
      }
      ctx.globalAlpha = 1;
      this.xrayLabels = null;
      if (this.kind === 'ship' && PartPaint.xray && typeof Ship !== 'undefined') this.drawShipXray(ctx, lw, XY); // (the ships update: her compartments, belt and magazines)
      if (this.selected) {
        for (const p of this.multi ? this.sel : [this.selected, this.selected.mirror]) {
          if (!p) continue;
          const r = partRect(p);
          const pad = 0.08 + 2 / this.cam.scale; // (an ink halo under a solid yellow box: it reads on any paint)
          ctx.strokeStyle = T.halo; ctx.lineWidth = 6 / this.cam.scale;
          ctx.strokeRect(r.l - pad, r.b - pad, r.r - r.l + 2 * pad, r.t - r.b + 2 * pad);
          ctx.strokeStyle = T.sel; ctx.lineWidth = 3 / this.cam.scale;
          ctx.strokeRect(r.l - pad, r.b - pad, r.r - r.l + 2 * pad, r.t - r.b + 2 * pad);
        }
        const R = !this.multi && this.selected.def.radarSet;
        if (R) { // where a radar looks: a wedge ±its cone along the part's own +y (a circle all round), 3 craft lengths out
          const sp = this.selected, ax = partAxis(sp), a0 = Math.atan2(ax.y, ax.x), c = (R.cone * Math.PI) / 180, L = 3 * Math.max(4, this.length(this.parts));
          ctx.beginPath();
          if (R.cone >= 180) ctx.arc(sp.x, sp.y, L, 0, TAU);
          else { ctx.moveTo(sp.x, sp.y); ctx.arc(sp.x, sp.y, L, a0 - c, a0 + c); ctx.closePath(); }
          ctx.fillStyle = 'rgba(95,215,255,0.10)'; ctx.fill();
          ctx.strokeStyle = 'rgba(95,215,255,0.5)'; ctx.lineWidth = 1.5 / this.cam.scale; ctx.setLineDash([0.3, 0.2]); ctx.stroke(); ctx.setLineDash([]);
        }
      }
      if (d && d.fromPalette && d.ghost) {
        const [g0, g1] = this.ghosts().length ? this.ghosts() : [{ ...d.ghost, rot: d.rot || 0, flip: d.ghost.x < 0 }];
        const gp = { def: PARTS[d.type], type: d.type, deployed: 0, ...g0 };
        ctx.globalAlpha = 0.75;
        drawPart(ctx, gp, lw);
        // the twin, where it shows in the side view (a left/right twin hides right behind the part)
        if (g1 && (Math.abs(g1.x - gp.x) > 0.01 || Math.abs(g1.y - gp.y) > 0.01)) { ctx.globalAlpha = 0.35; drawPart(ctx, { ...gp, ...g1 }, lw); }
        ctx.globalAlpha = 1;
      }
    } finally { PartPaint.xray = null; PartPaint.armour = false; PartPaint.ship = null; } // [WP16a] (PartPaint.ship cleared)
    if (this.kind === 'ship') this.drawWaterline(ctx, lw); // (the ships update: where she floats)
    this.arcLabels = null;
    if (this.tg) this.drawArcs(ctx, lw, XY);
    if (d && d.part && d.ghost && !d.ghost.ok) {
      ctx.fillStyle = 'rgba(255,93,93,0.35)';
      for (const q of d.group) { const r = partRect(q); ctx.fillRect(r.l, r.b, r.r - r.l, r.t - r.b); }
    } else if (d && d.ghost && !d.ghost.ok) {
      const r = partRect({ def: PARTS[d.type], x: d.ghost.x, y: d.ghost.y, rot: d.rot || 0 });
      ctx.fillStyle = 'rgba(255,93,93,0.35)';
      ctx.fillRect(r.l, r.b, r.r - r.l, r.t - r.b);
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // centre of mass and thrust markers
    if (this.com) {
      const [cx, cy] = XY(this.com.x, this.com.y), r = 9 * dpr;
      ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill();
      ctx.fillStyle = '#14181f';
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r, 0, Math.PI / 2); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r, Math.PI, Math.PI * 1.5); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#14181f'; ctx.lineWidth = 1.5 * dpr; ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
    }
    if (this.col && this.kind === 'plane') { // centre of lift: a blue disc with a wing through it
      const [cx, cy] = XY(this.col.x, this.col.y), r = 8 * dpr;
      ctx.fillStyle = '#4aa8ff'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#0b2440'; ctx.lineWidth = 1.5 * dpr; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx - r * 1.6, cy); ctx.lineTo(cx + r * 1.6, cy); ctx.strokeStyle = '#4aa8ff'; ctx.lineWidth = 2.5 * dpr; ctx.stroke();
    }
    if (this.cot) {
      const [cx, cy] = XY(this.cot.x, this.cot.y);
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(-rot); ctx.translate(0, 14 * dpr); // an arrow along the thrust
      ctx.fillStyle = '#c38cff';
      ctx.beginPath(); ctx.moveTo(0, -10 * dpr); ctx.lineTo(7 * dpr, 6 * dpr); ctx.lineTo(0, 2 * dpr); ctx.lineTo(-7 * dpr, 6 * dpr); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    if (this.xrayLabels) { // a ship's compartments, numbered from the bow (X-ray)
      ctx.font = `600 ${10 * dpr}px "IBM Plex Mono", ui-monospace, monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const [x, y, t] of this.xrayLabels) { const w = ctx.measureText(t).width + 8 * dpr; ctx.fillStyle = 'rgba(5,9,18,0.8)'; ctx.fillRect(x - w / 2, y - 8 * dpr, w, 16 * dpr); ctx.fillStyle = '#7fc8ff'; ctx.fillText(t, x, y); }
    }
    if (this.arcLabels) { // the arcs' numbers
      ctx.font = `600 ${10 * dpr}px "IBM Plex Mono", ui-monospace, monospace`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      for (const [x, y, t] of this.arcLabels) { const w = ctx.measureText(t).width + 8 * dpr; ctx.fillStyle = T.labelBg; ctx.fillRect(x + 4 * dpr, y - 8 * dpr, w, 16 * dpr); ctx.fillStyle = T.label; ctx.fillText(t, x + 8 * dpr, y); }
    }
    // stage badges
    ctx.font = `600 ${10 * dpr}px "IBM Plex Mono", ui-monospace, monospace`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const p of this.parts) {
      const st = this.stageOf.get(p.id);
      if (!st) continue;
      const r = partRect(p);
      const [ex, ey] = XY(p.x < -0.01 ? r.l : r.r, p.y), [px, py] = XY(p.x, p.y), k = 10 * dpr / (Math.hypot(ex - px, ey - py) || 1);
      const sx = ex + (ex - px) * k, sy = ey + (ey - py) * k;
      ctx.fillStyle = 'rgba(5,9,18,0.85)';
      ctx.beginPath(); ctx.arc(sx, sy, 8 * dpr, 0, TAU); ctx.fill();
      ctx.strokeStyle = T.label; ctx.lineWidth = 1 * dpr; ctx.stroke();
      ctx.fillStyle = T.label;
      ctx.fillText(String(st), sx, sy + 0.5 * dpr);
    }
    // the side view can't show depth: copies of a part behind one another get a count, and the selected
    // part says where it sits across
    const stacks = new Map();
    for (const p of this.parts) {
      const k = `${p.type}|${p.x.toFixed(2)}|${p.y.toFixed(2)}|${p.rot || 0}`;
      stacks.set(k, { p, n: (stacks.has(k) ? stacks.get(k).n : 0) + (p.def.twinZ ? 2 : 1) });
    }
    ctx.font = `600 ${9.5 * dpr}px "IBM Plex Mono", ui-monospace, monospace`;
    for (const { p, n } of stacks.values()) {
      if (n < 3 && !(n === 2 && !p.def.twinZ)) continue;
      const r = partRect(p), [ex, ey] = XY(r.l, r.t), [fx, fy] = XY(r.r, r.b), bx = Math.max(ex, fx) - 2 * dpr, by = Math.min(ey, fy) + 2 * dpr;
      ctx.fillStyle = 'rgba(5,9,18,0.85)'; ctx.fillRect(bx - 22 * dpr, by, 22 * dpr, 13 * dpr);
      ctx.fillStyle = '#9fd1ff'; ctx.fillText(`×${n}`, bx - 11 * dpr, by + 7 * dpr);
    }
    const sp = this.selected;
    if (sp && !this.multi && !zLocked(sp.def) && !innerRadar(sp.def) && !d) {
      const r = partRect(sp), [ex, ey] = XY(r.l, r.b), [fx, fy] = XY(r.r, r.t), t = this.zText(sp);
      ctx.textAlign = 'left';
      const w = ctx.measureText(t).width + 10 * dpr, bx = Math.min(ex, fx), by = Math.max(ey, fy) + 6 * dpr;
      ctx.fillStyle = T.labelBg; ctx.fillRect(bx, by, w, 15 * dpr);
      ctx.fillStyle = T.label; ctx.fillText(t, bx + 5 * dpr, by + 8 * dpr);
    }
    if (sp && !this.multi && !d) { // the selected part's name on a yellow flag over its top-left corner
      const r = partRect(sp), [ex, ey] = XY(r.l, r.t), [fx, fy] = XY(r.r, r.b), name = String(sp.def.name || sp.type);
      ctx.font = `700 ${11 * dpr}px ${T.font}`; ctx.textAlign = 'left';
      const w = ctx.measureText(name).width + 14 * dpr, h = 20 * dpr, bx = Math.min(ex, fx) - 2 * dpr, by = Math.min(ey, fy) - h - 7 * dpr;
      ctx.fillStyle = T.halo; ctx.fillRect(bx + 2 * dpr, by + 3 * dpr, w, h);
      ctx.fillStyle = T.flag; ctx.fillRect(bx, by, w, h);
      ctx.fillStyle = T.flagText; ctx.fillText(name, bx + 7 * dpr, by + h / 2 + 0.5 * dpr);
    }
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'center';
  },
};
