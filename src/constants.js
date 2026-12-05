import * as THREE from 'three';

/* =====================================================================
   1. CONSTANTS, RELEASE VERSION, WEAPON BALLISTICS & MAP STATE
   ===================================================================== */
export const APP_VERSION = '0.5.0';

// Optional free Online Leaderboard config (Google OAuth + Google Sheets via Apps Script).
// See docs/ONLINE_LEADERBOARD_SETUP.md for the 5-minute $0 setup guide.
export const LEADERBOARD_CONFIG = {
  googleClientId: '803863914917-tcrncpqh50l8553r9nbglo3tkg3pqhk0.apps.googleusercontent.com',
  appsScriptUrl: 'https://script.google.com/macros/s/AKfycbywPt-zXyqDevyG9mrL6T0mKJvXxCi7CQSreRtl_JpkwNiKAhFaPadG6c3OsuOeGpbacg/exec'
};

export const WEAPONS = [
  {
    id: 0,
    name: '105MM M102 HOWITZER',
    short: '105MM',
    fov: 34,
    cooldown: 3.8,
    overdriveCooldown: 0.26,
    speed: 195,
    radius: 17.5,
    damage: 280,
    spread: 0.0028,
    shake: 1.35,
    agc: 0.92,
    tracerLen: 5.5,
    tracerWidth: 0.42
  },
  {
    id: 1,
    name: '40MM L/60 BOFORS',
    short: '40MM',
    fov: 22,
    cooldown: 0.42,
    overdriveCooldown: 0.11,
    speed: 280,
    radius: 7.4,
    damage: 115,
    spread: 0.0065,
    shake: 0.36,
    agc: 0.28,
    tracerLen: 4.0,
    tracerWidth: 0.24
  },
  {
    id: 2,
    name: '25MM GAU-12 EQUALIZER',
    short: '25MM',
    fov: 13,
    cooldown: 0.075,
    overdriveCooldown: 0.032,
    speed: 370,
    radius: 3.1,
    damage: 44,
    spread: 0.011,
    shake: 0.09,
    agc: 0.07,
    tracerLen: 2.8,
    tracerWidth: 0.14
  },
  {
    id: 3,
    name: 'AGM-176 MISSILE SWARM',
    short: 'SWARM',
    fov: 32,
    cooldown: 1.4,
    overdriveCooldown: 0.45,
    infAmmoCooldown: 0.65,
    speed: 135,
    radius: 6.2,
    damage: 145,
    spread: 0.001,
    shake: 0.55,
    agc: 0.22,
    tracerLen: 5.2,
    tracerWidth: 0.42,
    isSwarm: true
  },
  {
    id: 4,
    name: 'B61 TACTICAL NUKE',
    short: 'NUKE',
    fov: 38,
    cooldown: 1.6,
    overdriveCooldown: 0.85,
    infAmmoCooldown: 1.15,
    speed: 145,
    radius: 62.0,
    damage: 1400,
    spread: 0.0008,
    shake: 3.2,
    agc: 1.45,
    tracerLen: 8.5,
    tracerWidth: 0.85,
    isNuke: true
  }
];

export const FPV_DRONES = [
  {
    id: 0,
    key: 'heat',
    name: 'HEAT STRIKE FPV',
    short: 'HEAT FPV',
    role: 'ANTI-ARMOR KAMIKAZE',
    desc: 'PG-7VL tandem shaped-charge strike quad. Devastates vehicles & structures on impact or manual trigger.',
    fov: 94,
    cruiseSpeed: 42,
    minSpeed: 18,
    maxSpeed: 76,
    batteryLife: 28,
    cooldown: 1.8,
    radius: 11.5,
    damage: 250,
    vehDamageMult: 2.7,
    structMult: 1.55,
    shake: 1.1,
    agc: 0.78,
    impactSoundId: 0,
    isKamikaze: true,
    isBomber: false,
    isAirburst: false,
    ammo: 1
  },
  {
    id: 1,
    key: 'frag',
    name: 'AIRBURST FRAG FPV',
    short: 'FRAG FPV',
    role: 'ANTI-INFANTRY AIRBURST',
    desc: 'High-agility tungsten shrapnel drone. Trigger mid-air [LMB/SPACE] above squads for wide fragmentation.',
    fov: 98,
    cruiseSpeed: 48,
    minSpeed: 20,
    maxSpeed: 84,
    batteryLife: 24,
    cooldown: 1.4,
    radius: 17.8,
    damage: 195,
    vehDamageMult: 0.55,
    structMult: 0.45,
    shake: 0.75,
    agc: 0.55,
    impactSoundId: 1,
    isKamikaze: true,
    isBomber: false,
    isAirburst: true,
    ammo: 1
  },
  {
    id: 2,
    key: 'bomber',
    name: 'DROP-BOMBER QUAD',
    short: 'BOMBER',
    role: 'REUSABLE 4x MORTAR CARRIER',
    desc: 'Heavy 6-rotor bomber with live CCIP drop ring. Slow down [S] & drop 4x fin-stabilized mortars, then RTB [Q].',
    fov: 88,
    cruiseSpeed: 28,
    minSpeed: 6,
    maxSpeed: 50,
    batteryLife: 40,
    cooldown: 3.2,
    dropCooldown: 0.45,
    radius: 9.4,
    damage: 178,
    vehDamageMult: 1.35,
    structMult: 0.92,
    shake: 0.62,
    agc: 0.42,
    impactSoundId: 1,
    isKamikaze: false,
    isBomber: true,
    isAirburst: false,
    ammo: 4
  }
];

export const CUSTOM_LEVELS = [
  {
    id: 'level-1',
    index: 0,
    isRealWorld: false,
    name: 'VALLEY OUTPOST',
    subtitle: 'Fortified crossroads village, creek bridge & forward compound.',
    difficultyTag: 'STANDARD',
    enemyScale: 1.0,
    lat: 37.2296,
    lon: -80.4222,
    baseAltM: 1280,
    orbitAltOffset: 0,
    treeCount: 95,
    treeSeed: 4219,
    creekSpec: { xBase: 52, amp: 8, freq: 0.035, width: 6.5 },
    bridgeSpec: { x: 52, z: 0, length: 18, width: 9.2 },
    heightFn: (x, z) => {
      const hills =
        Math.sin(x * 0.016) * Math.cos(z * 0.015) * 4.5 +
        Math.sin((x + z) * 0.028) * 1.9 +
        Math.cos(x * 0.045 - z * 0.032) * 0.85;
      const distCenter = Math.hypot(x, z);
      const bowl = THREE.MathUtils.smoothstep(distCenter, 65, 195) * 14.0;
      const flatRoad = Math.min(
        1,
        Math.min(Math.abs(x) / 14, Math.abs(z) / 14)
      );
      const creekCenter = 52 + Math.sin(z * 0.035) * 8;
      const creekFade = 1 - THREE.MathUtils.smoothstep(distCenter, 230, 380);
      const creekDip =
        (1 - THREE.MathUtils.smoothstep(Math.abs(x - creekCenter), 2.0, 9.0)) * 3.8 * creekFade;

      let outerRidges = 0;
      if (distCenter > 210) {
        const outerBlend = THREE.MathUtils.smoothstep(distCenter, 210, 440);
        const rawRidge =
          Math.sin(x * 0.0054 + 0.6) * Math.cos(z * 0.0049 - 0.35) * 28.0 +
          Math.sin(x * 0.0092 - z * 0.0076 + 1.1) * 14.5 +
          Math.cos((x + z) * 0.0038) * 12.0 +
          18.0;
        const clampedRidge = Math.max(-10, 52 * Math.tanh(rawRidge / 52));
        outerRidges = clampedRidge * outerBlend;
      }

      return hills * (0.35 + 0.65 * flatRoad) + bowl - creekDip + outerRidges;
    },
    waypoints: {
      START: new THREE.Vector2(-82, -16),
      PHASE1: new THREE.Vector2(-6, 4),
      PHASE2: new THREE.Vector2(30, 34),
      LZ: new THREE.Vector2(74, 74)
    },
    routes: {
      phase1: [new THREE.Vector2(-82, -16), new THREE.Vector2(-46, -6), new THREE.Vector2(-6, 4)],
      phase2: [new THREE.Vector2(-6, 4), new THREE.Vector2(14, 18), new THREE.Vector2(30, 34)],
      phase3: [new THREE.Vector2(30, 34), new THREE.Vector2(52, 54), new THREE.Vector2(74, 74)]
    },
    ambushPoints: [
      new THREE.Vector2(-32, -38), new THREE.Vector2(18, -42), new THREE.Vector2(-44, 34),
      new THREE.Vector2(42, -18), new THREE.Vector2(86, 12), new THREE.Vector2(12, 78),
      new THREE.Vector2(-18, 66), new THREE.Vector2(94, 52), new THREE.Vector2(62, 108)
    ],
    roads: [
      {
        pts: [
          { x: 0, z: -260 }, { x: 0, z: -180 }, { x: 0, z: -90 },
          { x: 0, z: 0 }, { x: 0, z: 12 }, { x: 0, z: 90 },
          { x: 0, z: 180 }, { x: 0, z: 260 }
        ],
        width: 7.4,
        drivable: true
      },
      {
        pts: [
          { x: -260, z: 0 }, { x: -180, z: 0 }, { x: -90, z: 0 },
          { x: 0, z: 0 }, { x: 52, z: 0 }, { x: 120, z: 0 },
          { x: 180, z: 0 }, { x: 260, z: 0 }
        ],
        width: 7.4,
        drivable: true
      },
      {
        pts: [
          { x: 0, z: 12 }, { x: 37, z: 43 }, { x: 74, z: 74 }
        ],
        width: 5.4,
        drivable: true
      }
    ],
    vehiclePaths: [
      [new THREE.Vector2(0, -225), new THREE.Vector2(0, -34), new THREE.Vector2(-24, -12)],
      [new THREE.Vector2(225, 0), new THREE.Vector2(52, 0), new THREE.Vector2(20, 12)],
      [new THREE.Vector2(0, 225), new THREE.Vector2(4, 68), new THREE.Vector2(48, 68)],
      [new THREE.Vector2(-225, 0), new THREE.Vector2(-52, 2), new THREE.Vector2(-16, 20)]
    ],
    buildingsSpec: [
      [-24, -22, 13, 8.5, 10, 0.04, false],
      [-42, -26, 10, 6.2, 11, -0.08, true],
      [-28, 22, 12, 7.8, 12, 0.02, false],
      [-54, 18, 11, 6.0, 9, 0.12, true],
      [22, -24, 15, 9.5, 11, -0.05, false],
      [20, -44, 10, 6.5, 9, 0.10, false],
      [34, 18, 13, 9.0, 10, 0.03, true],
      [20, 44, 14, 7.2, 10, -0.04, false],
      [46, 36, 10, 11.5, 10, 0.0, false],
      [-14, 48, 12, 6.8, 9, 0.08, false],
      [78, -22, 12, 7.5, 11, -0.1, true],
      [86, 26, 11, 6.5, 9, 0.05, false]
    ],
    wallsSpec: [
      [34, 52, 26, 2.5, 0.7, 0],
      [12, 34, 0.7, 2.5, 22, 0],
      [-34, -8, 18, 2.2, 0.7, 0]
    ],
    sandbagsSpec: [
      [-14, -12, 0.4],
      [16, 14, -2.4],
      [42, 4, -1.5],
      [58, 62, -2.2]
    ],
    parkedSpec: [
      [-18, -14, 0.25],
      [28, 28, -1.2],
      [-42, 12, 1.5]
    ]
  },
  {
    id: 'level-2',
    index: 1,
    isRealWorld: false,
    name: 'REDROCK CANYON',
    subtitle: 'Narrow desert gorge, cliffside ambush ridges & convoy highway.',
    difficultyTag: 'ELEVATED',
    enemyScale: 1.15,
    lat: 34.8697,
    lon: -111.7609,
    baseAltM: 1520,
    orbitAltOffset: 10,
    treeCount: 38,
    treeSeed: 7741,
    creekSpec: null,
    bridgeSpec: null,
    heightFn: (x, z) => {
      // Winding canyon floor curving along x = sin(z * 0.015) * 26
      const spineX = Math.sin(z * 0.014) * 26;
      const distGorge = Math.abs(x - spineX);
      const canyonWalls = THREE.MathUtils.smoothstep(distGorge, 34, 135) * 26.0;
      const mesa = Math.sin(x * 0.024) * Math.cos(z * 0.022) * 3.8 + Math.cos((x - z) * 0.032) * 1.6;
      const floorFlatten = THREE.MathUtils.smoothstep(distGorge, 10, 42);
      const distCenter = Math.hypot(x, z);
      let outerRidges = 0;
      if (distCenter > 210) {
        const blend = THREE.MathUtils.smoothstep(distCenter, 210, 450);
        outerRidges = (24 + Math.sin(x * 0.007) * Math.cos(z * 0.006) * 24) * blend;
      }
      return mesa * (0.25 + 0.75 * floorFlatten) + canyonWalls + outerRidges;
    },
    waypoints: {
      START: new THREE.Vector2(-16, -92),
      PHASE1: new THREE.Vector2(8, -18),
      PHASE2: new THREE.Vector2(20, 40),
      LZ: new THREE.Vector2(-4, 92)
    },
    routes: {
      phase1: [new THREE.Vector2(-16, -92), new THREE.Vector2(-10, -55), new THREE.Vector2(8, -18)],
      phase2: [new THREE.Vector2(8, -18), new THREE.Vector2(18, 12), new THREE.Vector2(20, 40)],
      phase3: [new THREE.Vector2(20, 40), new THREE.Vector2(12, 68), new THREE.Vector2(-4, 92)]
    },
    ambushPoints: [
      new THREE.Vector2(-42, -52), new THREE.Vector2(38, -44), new THREE.Vector2(-36, -6),
      new THREE.Vector2(48, 8), new THREE.Vector2(-28, 36), new THREE.Vector2(52, 54),
      new THREE.Vector2(-40, 74), new THREE.Vector2(34, 92), new THREE.Vector2(4, 118)
    ],
    roads: [
      {
        pts: [
          { x: -16, z: -260 }, { x: -24, z: -175 }, { x: -18, z: -92 },
          { x: -10, z: -48 }, { x: 4, z: -12 }, { x: 16, z: 24 },
          { x: 14, z: 62 }, { x: -4, z: 98 }, { x: -16, z: 180 }, { x: -12, z: 260 }
        ],
        width: 8.2,
        drivable: true
      },
      {
        pts: [
          { x: -240, z: -12 }, { x: -95, z: -12 }, { x: 4, z: -12 }, { x: 96, z: -8 }, { x: 240, z: 0 }
        ],
        width: 6.2,
        drivable: true
      }
    ],
    vehiclePaths: [
      [new THREE.Vector2(-12, 225), new THREE.Vector2(-4, 98), new THREE.Vector2(14, 48)],
      [new THREE.Vector2(-16, -225), new THREE.Vector2(-18, -92), new THREE.Vector2(-4, -30)],
      [new THREE.Vector2(220, 0), new THREE.Vector2(78, -8), new THREE.Vector2(16, -12)],
      [new THREE.Vector2(-220, -12), new THREE.Vector2(-75, -12), new THREE.Vector2(-10, -12)]
    ],
    buildingsSpec: [
      [-34, -64, 11, 6.4, 9, 0.14, true],
      [26, -54, 13, 7.2, 10, -0.12, false],
      [-24, -24, 10, 9.8, 10, 0.04, false],
      [34, -22, 14, 7.4, 11, -0.06, true],
      [-26, 14, 12, 6.8, 10, 0.08, false],
      [40, 22, 11, 10.6, 9, -0.15, true],
      [42, 48, 14, 7.0, 10, 0.05, false],
      [-24, 58, 13, 8.2, 11, -0.08, true],
      [26, 78, 11, 6.5, 10, 0.1, false],
      [-32, 92, 12, 7.8, 9, -0.04, false]
    ],
    wallsSpec: [
      [-10, -34, 16, 2.4, 0.8, 0.2],
      [26, 8, 0.8, 2.6, 20, -0.15],
      [4, 62, 18, 2.4, 0.8, -0.22]
    ],
    sandbagsSpec: [
      [-4, -60, 0.1],
      [18, -28, -2.5],
      [-8, 12, 0.6],
      [28, 36, -1.8],
      [10, 74, -2.9]
    ],
    parkedSpec: [
      [-20, -44, 0.45],
      [24, -4, -1.1],
      [-12, 46, 1.35]
    ]
  },
  {
    id: 'level-3',
    index: 2,
    isRealWorld: false,
    name: 'IRONWORKS REFINERY',
    subtitle: 'Dense industrial depot grid, warehouse lanes & technical patrols.',
    difficultyTag: 'HARD',
    enemyScale: 1.3,
    lat: 33.3152,
    lon: 44.3661,
    baseAltM: 420,
    orbitAltOffset: 5,
    treeCount: 22,
    treeSeed: 1903,
    creekSpec: null,
    bridgeSpec: null,
    heightFn: (x, z) => {
      const distCenter = Math.hypot(x, z);
      const micro = Math.sin(x * 0.03) * Math.cos(z * 0.03) * 0.85;
      const berm = THREE.MathUtils.smoothstep(distCenter, 135, 225) * 9.0;
      let outerHills = 0;
      if (distCenter > 220) {
        const blend = THREE.MathUtils.smoothstep(distCenter, 220, 460);
        outerHills = (14 + Math.sin(x * 0.006) * Math.cos(z * 0.0055) * 18) * blend;
      }
      return micro + berm + outerHills;
    },
    waypoints: {
      START: new THREE.Vector2(-88, 66),
      PHASE1: new THREE.Vector2(-26, 12),
      PHASE2: new THREE.Vector2(34, -22),
      LZ: new THREE.Vector2(82, -72)
    },
    routes: {
      phase1: [new THREE.Vector2(-88, 66), new THREE.Vector2(-52, 42), new THREE.Vector2(-26, 12)],
      phase2: [new THREE.Vector2(-26, 12), new THREE.Vector2(6, -4), new THREE.Vector2(34, -22)],
      phase3: [new THREE.Vector2(34, -22), new THREE.Vector2(60, -48), new THREE.Vector2(82, -72)]
    },
    ambushPoints: [
      new THREE.Vector2(-60, 12), new THREE.Vector2(-18, 56), new THREE.Vector2(18, 38),
      new THREE.Vector2(-44, -34), new THREE.Vector2(8, -44), new THREE.Vector2(62, 12),
      new THREE.Vector2(56, -54), new THREE.Vector2(92, -32), new THREE.Vector2(42, -92)
    ],
    roads: [
      { pts: [{ x: -260, z: 42 }, { x: -80, z: 42 }, { x: 0, z: 42 }, { x: 80, z: 42 }, { x: 260, z: 42 }], width: 7.4, drivable: true },
      { pts: [{ x: -260, z: -42 }, { x: -80, z: -42 }, { x: 0, z: -42 }, { x: 80, z: -42 }, { x: 260, z: -42 }], width: 7.4, drivable: true },
      { pts: [{ x: -42, z: -260 }, { x: -42, z: -42 }, { x: -42, z: 42 }, { x: -42, z: 260 }], width: 7.4, drivable: true },
      { pts: [{ x: 42, z: -260 }, { x: 42, z: -42 }, { x: 42, z: 42 }, { x: 42, z: 260 }], width: 7.4, drivable: true }
    ],
    vehiclePaths: [
      [new THREE.Vector2(225, -42), new THREE.Vector2(42, -42), new THREE.Vector2(-12, -42)],
      [new THREE.Vector2(-42, -225), new THREE.Vector2(-42, -42), new THREE.Vector2(-42, 22)],
      [new THREE.Vector2(42, 225), new THREE.Vector2(42, 42), new THREE.Vector2(42, -20)],
      [new THREE.Vector2(-225, 42), new THREE.Vector2(-42, 42), new THREE.Vector2(24, 42)]
    ],
    buildingsSpec: [
      [-68, 16, 16, 9.0, 12, 0, true],
      [-68, -16, 16, 8.2, 12, 0, false],
      [-18, 66, 18, 7.6, 11, 0, false],
      [18, 66, 14, 10.5, 12, 0, true],
      [-14, 16, 15, 11.0, 12, 0, true],
      [16, 14, 14, 8.8, 14, 0, false],
      [-14, -16, 16, 9.2, 12, 0, false],
      [16, -16, 13, 12.0, 11, 0, true],
      [68, 16, 16, 8.5, 13, 0, false],
      [68, -16, 15, 9.8, 12, 0, true],
      [-16, -68, 18, 7.8, 12, 0, false],
      [18, -68, 15, 8.4, 11, 0, true],
      [-68, -68, 14, 9.0, 14, 0, false],
      [68, 68, 14, 9.0, 14, 0, true]
    ],
    wallsSpec: [
      [0, 30, 34, 2.6, 0.8, 0],
      [0, -30, 34, 2.6, 0.8, 0],
      [-30, 0, 0.8, 2.6, 26, 0],
      [30, 0, 0.8, 2.6, 26, 0]
    ],
    sandbagsSpec: [
      [-52, 28, 0.8],
      [-28, -28, -0.7],
      [28, 28, -2.4],
      [56, -30, -1.6]
    ],
    parkedSpec: [
      [-54, -2, 1.57],
      [0, 52, 0],
      [54, 2, -1.57],
      [2, -52, 3.14]
    ]
  },
  {
    id: 'level-4',
    index: 3,
    isRealWorld: false,
    name: 'IRON CITADEL',
    subtitle: 'Fortified hilltop plateau with ring highway & heavy garrison.',
    difficultyTag: 'EXTREME',
    enemyScale: 1.45,
    lat: 34.5553,
    lon: 69.2075,
    baseAltM: 1840,
    orbitAltOffset: 16,
    treeCount: 45,
    treeSeed: 8821,
    creekSpec: null,
    bridgeSpec: null,
    heightFn: (x, z) => {
      const dist = Math.hypot(x, z);
      // Elevated central citadel plateau (r < 54) stepping down to ring road valley (r ~ 78..115)
      const plateau = (1 - THREE.MathUtils.smoothstep(dist, 46, 74)) * 12.5;
      const outerBowl = THREE.MathUtils.smoothstep(dist, 115, 220) * 18.0;
      const noise = Math.sin(x * 0.022) * Math.cos(z * 0.022) * 2.2 + Math.cos((x + z) * 0.04) * 0.85;
      let outerMountains = 0;
      if (dist > 210) {
        const blend = THREE.MathUtils.smoothstep(dist, 210, 450);
        outerMountains = (30 + Math.sin(x * 0.0062) * Math.cos(z * 0.0058) * 28) * blend;
      }
      return plateau + outerBowl + noise * (dist < 44 ? 0.25 : 0.85) + outerMountains;
    },
    waypoints: {
      START: new THREE.Vector2(-96, -68),
      PHASE1: new THREE.Vector2(-74, 10),
      PHASE2: new THREE.Vector2(-22, 46),
      LZ: new THREE.Vector2(0, 0)
    },
    routes: {
      phase1: [new THREE.Vector2(-96, -68), new THREE.Vector2(-84, -26), new THREE.Vector2(-74, 10)],
      phase2: [new THREE.Vector2(-74, 10), new THREE.Vector2(-56, 46), new THREE.Vector2(-22, 46)],
      phase3: [new THREE.Vector2(-22, 46), new THREE.Vector2(-8, 22), new THREE.Vector2(0, 0)]
    },
    ambushPoints: [
      new THREE.Vector2(-68, -42), new THREE.Vector2(-46, 62), new THREE.Vector2(28, 66),
      new THREE.Vector2(72, 26), new THREE.Vector2(68, -42), new THREE.Vector2(24, -72),
      new THREE.Vector2(-24, -68), new THREE.Vector2(30, 18), new THREE.Vector2(-28, -22)
    ],
    roads: [
      // Outer Ring Road
      {
        pts: [
          { x: -86, z: -86 }, { x: 0, z: -92 }, { x: 86, z: -86 },
          { x: 92, z: 0 }, { x: 86, z: 86 }, { x: 0, z: 92 },
          { x: -86, z: 86 }, { x: -92, z: 0 }, { x: -86, z: -86 }
        ],
        width: 7.4,
        drivable: true
      },
      // 4 Radial Highway Approaches into the Ring & Citadel Gates
      { pts: [{ x: 0, z: -260 }, { x: 0, z: -92 }, { x: 0, z: -26 }], width: 7.4, drivable: true },
      { pts: [{ x: 0, z: 260 }, { x: 0, z: 92 }, { x: 0, z: 26 }], width: 7.4, drivable: true },
      { pts: [{ x: -260, z: 0 }, { x: -92, z: 0 }, { x: -26, z: 0 }], width: 7.4, drivable: true },
      { pts: [{ x: 260, z: 0 }, { x: 92, z: 0 }, { x: 26, z: 0 }], width: 7.4, drivable: true }
    ],
    vehiclePaths: [
      [new THREE.Vector2(0, -225), new THREE.Vector2(0, -92), new THREE.Vector2(-64, -84)],
      [new THREE.Vector2(225, 0), new THREE.Vector2(92, 0), new THREE.Vector2(82, 64)],
      [new THREE.Vector2(0, 225), new THREE.Vector2(0, 92), new THREE.Vector2(-52, 84)],
      [new THREE.Vector2(-225, 0), new THREE.Vector2(-92, 0), new THREE.Vector2(-82, 54)]
    ],
    buildingsSpec: [
      // Inner Citadel Bastion Towers (framing central courtyard LZ at 0,0)
      [-28, -28, 12, 11.5, 12, 0.0, true],
      [28, -28, 12, 11.5, 12, 0.0, false],
      [-28, 28, 12, 11.5, 12, 0.0, false],
      [28, 28, 12, 11.5, 12, 0.0, true],
      // Outer Ring Garrison Barracks & Bunkers
      [-62, -62, 13, 7.6, 10, 0.78, false],
      [62, -62, 13, 7.6, 10, -0.78, true],
      [-62, 62, 13, 7.6, 10, -0.78, true],
      [62, 62, 13, 7.6, 10, 0.78, false],
      [0, -64, 14, 8.2, 9, 0.0, false],
      [64, 0, 9, 8.2, 14, 0.0, true],
      [0, 64, 14, 8.2, 9, 0.0, false],
      [-114, -24, 11, 6.8, 11, 0.1, false],
      [114, 24, 11, 6.8, 11, -0.1, true]
    ],
    wallsSpec: [
      [-18, -42, 22, 3.0, 0.9, 0],
      [18, -42, 22, 3.0, 0.9, 0],
      [-18, 42, 22, 3.0, 0.9, 0],
      [18, 42, 22, 3.0, 0.9, 0],
      [-42, -18, 0.9, 3.0, 22, 0],
      [-42, 18, 0.9, 3.0, 22, 0],
      [42, -18, 0.9, 3.0, 22, 0],
      [42, 18, 0.9, 3.0, 22, 0]
    ],
    sandbagsSpec: [
      [-58, -14, 1.5],
      [58, 14, -1.5],
      [-14, 58, 3.1],
      [14, -58, 0.0]
    ],
    parkedSpec: [
      [-74, -44, 0.3],
      [74, -44, -0.3],
      [74, 44, 2.8],
      [-74, 44, -2.8]
    ]
  }
];

export const DEFAULT_MAP_DATA = CUSTOM_LEVELS[0];

export let activeMap = DEFAULT_MAP_DATA;

export function setActiveMap(mapData) {
  activeMap = mapData;
}

export function getTerrainHeight(x, z) {
  return activeMap.heightFn(x, z);
}

export function formatDMS(deg, isLat) {
  const dir = isLat ? (deg >= 0 ? 'N' : 'S') : (deg >= 0 ? 'E' : 'W');
  const a = Math.abs(deg);
  const d = Math.floor(a);
  const mFloat = (a - d) * 60;
  const m = Math.floor(mFloat);
  const s = Math.floor((mFloat - m) * 60);
  const padD = isLat ? String(d).padStart(2, '0') : String(d).padStart(3, '0');
  return `${padD}°${String(m).padStart(2, '0')}'${String(s).padStart(2, '0')}"${dir}`;
}

