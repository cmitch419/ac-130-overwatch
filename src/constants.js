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
    name: 'B61 TACTICAL NUKE',
    short: 'NUKE',
    fov: 38,
    cooldown: 1.6,
    overdriveCooldown: 0.90,
    speed: 145,
    radius: 62.0,
    damage: 1400,
    spread: 0.0008,
    shake: 3.2,
    agc: 1.45,
    tracerLen: 8.5,
    tracerWidth: 0.85,
    isNuke: true
  },
  {
    id: 4,
    name: 'AGM-176 MISSILE SWARM',
    short: 'SWARM',
    fov: 32,
    cooldown: 1.4,
    overdriveCooldown: 0.75,
    speed: 135,
    radius: 6.2,
    damage: 145,
    spread: 0.001,
    shake: 0.55,
    agc: 0.22,
    tracerLen: 5.2,
    tracerWidth: 0.42,
    isSwarm: true
  }
];

export const DEFAULT_MAP_DATA = {
  isRealWorld: false,
  name: 'SYNTHETIC VALLEY',
  lat: 37.2296,
  lon: -80.4222,
  baseAltM: 1280,
  orbitAltOffset: 0,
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
  ]
};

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

