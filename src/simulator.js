import * as THREE from 'three';
import {
  WEAPONS,
  DEFAULT_MAP_DATA,
  activeMap,
  setActiveMap,
  getTerrainHeight,
  formatDMS
} from './constants.js';
import { TacticalAudio } from './audio.js';
import { RealWorldMapLoader } from './mapLoader.js';
import { FLIR_VERTEX_SHADER, FLIR_FRAGMENT_SHADER } from './flirShader.js';
import { ThermalAssetLib } from './assets.js';
import { ArcadeManager } from './arcade.js';

/* =====================================================================
   7. MAIN AC-130H SPECTRE SIMULATOR
   ===================================================================== */
export class AC130Simulator {
  constructor() {
    this.viewport = document.getElementById('viewport');
    this.reticleCanvas = document.getElementById('reticle-canvas');
    this.reticleCtx = this.reticleCanvas.getContext('2d');
    this.compassCanvas = document.getElementById('compass-canvas');
    this.compassCtx = this.compassCanvas.getContext('2d');

    this.audio = new TacticalAudio();
    this.assets = new ThermalAssetLib();
    this.arcade = new ArcadeManager(this.audio);

    this.state = 'BRIEFING';
    this.prevStateBeforeInspector = 'BRIEFING';
    this.prevStateBeforeRealMap = 'BRIEFING';
    this.endlessMode = false;
    this.clock = new THREE.Clock();
    this.elapsed = 0;

    this.isBlackHot = false;
    this.agcFlash = 0;
    this.calibFlicker = 0;
    this.shakeAmp = 0;

    this.orbitCenter = new THREE.Vector3(0, 0, 0);
    this.orbitRadius = 158;
    this.orbitAltitude = 142;
    this.orbitAngle = 0.65;
    this.orbitSpeed = 0.088;

    this.aimTarget = new THREE.Vector3(-42, 0, -10);
    this.aimVel = new THREE.Vector3();
    this.currentFov = WEAPONS[0].fov;

    this.weaponIdx = 0;
    this.weaponCooldowns = [0, 0, 0];
    this.gatlingHeat = 0;
    this.gatlingOverheated = false;
    this.isFiring = false;

    this.keys = {};
    this.pointerLocked = false;
    this.pointerLockUnsupported = false;
    this.lastMouseX = null;
    this.lastMouseY = null;
    this.isDragging = false;
    this.touchDragId = null;

    this.inspYaw = 0.65;
    this.inspPitch = 0.34;
    this.inspDist = 8.5;
    this.inspUnitKey = 'friendly';
    this.inspCurrentModel = null;

    this.phase = 1;
    this.phaseTimer = 0;
    this.spawnTimer = 2.0;
    this.vehicleTimer = 10;
    this.friendlyFireWarnings = 0;
    this.lastDangerRadioTime = -10;
    this.stats = { kills: 0, vehKills: 0, roundsFired: 0 };

    this.buildings = [];
    this.navGrid = null;
    this.manualWaypoint = null;
    this.waypointBeacon = null;
    this.friendlies = [];
    this.enemies = [];
    this.vehicles = [];
    this.debris = [];
    this.projectiles = [];
    this.effects = [];
    this.craters = [];
    this.heli = null;

    this._initRendererAndScenes();
    this._buildActiveWorld();
    this._initInspectorScene();
    this._setInspectorUnit('friendly');
    this._resetMissionEntities();
    this._bindEvents();
    this._onResize();

    this.animate = this.animate.bind(this);
    requestAnimationFrame(this.animate);
  }

  _initRendererAndScenes() {
    const w = window.innerWidth;
    const h = window.innerHeight;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.viewport.appendChild(this.renderer.domElement);

    const dpr = this.renderer.getPixelRatio();
    this.renderTarget = new THREE.WebGLRenderTarget(Math.floor(w * dpr), Math.floor(h * dpr), {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat
    });

    this.postScene = new THREE.Scene();
    this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.flirMaterial = new THREE.ShaderMaterial({
      vertexShader: FLIR_VERTEX_SHADER,
      fragmentShader: FLIR_FRAGMENT_SHADER,
      uniforms: {
        tDiffuse: { value: this.renderTarget.texture },
        uTime: { value: 0 },
        uBlackHot: { value: 0 },
        uAgcFlash: { value: 0 },
        uCalibFlicker: { value: 0 },
        uResolution: { value: new THREE.Vector2(w * dpr, h * dpr) }
      },
      depthTest: false,
      depthWrite: false
    });
    this.postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.flirMaterial));

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x464646);
    this.scene.fog = new THREE.FogExp2(0x464646, 0.00158);

    this.camera = new THREE.PerspectiveCamera(WEAPONS[0].fov, w / h, 1.5, 2200);

    const ambient = new THREE.AmbientLight(0xffffff, 1.35);
    this.scene.add(ambient);

    const hemiLight = new THREE.HemisphereLight(0xf0f0f0, 0x707070, 1.15);
    this.scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 2.15);
    dirLight.position.set(-120, 180, -80);
    this.scene.add(dirLight);

    const rimLight = new THREE.DirectionalLight(0xc8c8c8, 0.95);
    rimLight.position.set(140, 90, 120);
    this.scene.add(rimLight);

    this.envGroup = new THREE.Group();
    this.entityGroup = new THREE.Group();
    this.fxGroup = new THREE.Group();
    this.scene.add(this.envGroup, this.entityGroup, this.fxGroup);
    this._initWaypointBeacon();
  }

  _initWaypointBeacon() {
    const g = new THREE.Group();
    g.visible = false;

    const outerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const outerRing = new THREE.Mesh(this.assets.geo.ring, outerMat);
    outerRing.scale.setScalar(4.8);
    outerRing.position.y = 0.22;
    g.add(outerRing);

    const innerMat = new THREE.MeshBasicMaterial({
      color: 0xf0f0f0,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const innerRing = new THREE.Mesh(this.assets.geo.ring, innerMat);
    innerRing.scale.setScalar(2.1);
    innerRing.position.y = 0.28;
    g.add(innerRing);

    const pillarMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.65,
      depthWrite: false
    });
    const pillar = new THREE.Mesh(this.assets.geo.cyl8, pillarMat);
    pillar.scale.set(0.28, 6.0, 0.28);
    pillar.position.y = 3.1;
    g.add(pillar);

    const flareMat = new THREE.SpriteMaterial({
      map: this.assets.strobeTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const flare = new THREE.Sprite(flareMat);
    flare.scale.set(7.5, 7.5, 1);
    flare.position.y = 6.2;
    g.add(flare);

    this.scene.add(g);
    this.waypointBeacon = { group: g, outerRing, outerMat, innerRing, pillarMat, flare, flareMat };
  }

  _clearGroup(group) {
    while (group.children.length > 0) {
      const ch = group.children.pop();
      group.remove(ch);
    }
  }

  _clearReticle() {
    this.reticleCtx.clearRect(0, 0, this.reticleCanvas.width, this.reticleCanvas.height);
  }

  _buildActiveWorld() {
    this._clearGroup(this.envGroup);
    this.buildings = [];

    if (activeMap.isRealWorld && activeMap.osm) {
      this._buildRealWorldEnvironment();
    } else {
      this._buildSyntheticEnvironment();
    }

    const lz = activeMap.waypoints.LZ;
    this._buildLZMarkings(lz.x, lz.y);
    this._buildNavGrid();

    this.orbitAltitude = 142 + (activeMap.orbitAltOffset || 0);
    document.getElementById('hud-ao-label').textContent = `AO: ${activeMap.name}`;
    document.getElementById('brief-ao-badge').textContent = `AO: ${activeMap.name}`;
  }

  _createHorizonTerrainGeometry(innerHalf = 220, outerHalf = 960, innerSegs = 124, outerSegs = 24) {
    const coords = [];
    const innerStep = (innerHalf * 2) / innerSegs;
    const outerSpan = outerHalf - innerHalf;
    const linearSpan = Math.min(outerSpan * 0.45, innerStep * outerSegs);
    const nonLinearSpan = outerSpan - linearSpan;

    for (let i = outerSegs; i >= 1; i--) {
      const t = i / outerSegs;
      const dist = innerHalf + linearSpan * t + nonLinearSpan * Math.pow(t, 2.35);
      coords.push(-dist);
    }
    for (let i = 0; i <= innerSegs; i++) {
      coords.push(-innerHalf + (i / innerSegs) * (innerHalf * 2));
    }
    for (let i = 1; i <= outerSegs; i++) {
      const t = i / outerSegs;
      const dist = innerHalf + linearSpan * t + nonLinearSpan * Math.pow(t, 2.35);
      coords.push(dist);
    }

    const n = coords.length;
    const positions = new Float32Array(n * n * 3);
    let ptr = 0;
    for (let iz = 0; iz < n; iz++) {
      const z = coords[iz];
      for (let ix = 0; ix < n; ix++) {
        positions[ptr++] = coords[ix];
        positions[ptr++] = 0;
        positions[ptr++] = z;
      }
    }

    const quadCount = (n - 1) * (n - 1);
    const indices = new Uint32Array(quadCount * 6);
    let iPtr = 0;
    for (let iz = 0; iz < n - 1; iz++) {
      const row0 = iz * n;
      const row1 = (iz + 1) * n;
      for (let ix = 0; ix < n - 1; ix++) {
        const a = row0 + ix;
        const b = row0 + ix + 1;
        const c = row1 + ix;
        const d = row1 + ix + 1;
        indices[iPtr++] = a;
        indices[iPtr++] = c;
        indices[iPtr++] = b;
        indices[iPtr++] = b;
        indices[iPtr++] = c;
        indices[iPtr++] = d;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    return geo;
  }

  _scatterHorizonTrees(minR, maxR, count, seedStart = 9101) {
    const trunkMat = new THREE.MeshLambertMaterial({ color: 0x4c4c4c });
    const foliageMat = new THREE.MeshLambertMaterial({ color: 0x606060 });
    const coneGeo = new THREE.ConeGeometry(2.5, 7.8, 5);

    const trunks = new THREE.InstancedMesh(this.assets.geo.cyl8, trunkMat, count);
    const crowns = new THREE.InstancedMesh(coneGeo, foliageMat, count);

    let seed = seedStart;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const dummy = new THREE.Object3D();
    let placed = 0;
    for (let attempt = 0; attempt < count * 3 && placed < count; attempt++) {
      const ang = rand() * Math.PI * 2;
      const r = minR + Math.sqrt(rand()) * (maxR - minR);
      const x = Math.cos(ang) * r;
      const z = Math.sin(ang) * r;
      const gy = getTerrainHeight(x, z);
      const slope = Math.hypot(
        getTerrainHeight(x + 8, z) - gy,
        getTerrainHeight(x, z + 8) - gy
      ) / 8;
      if (slope > 0.72) continue;

      const sc = 0.9 + rand() * 1.15;
      const rotY = rand() * Math.PI * 2;

      dummy.position.set(x, gy + 1.15 * sc, z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(0.6 * sc, 2.5 * sc, 0.6 * sc);
      dummy.updateMatrix();
      trunks.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(x, gy + 4.9 * sc, z);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      crowns.setMatrixAt(placed, dummy.matrix);

      placed++;
    }

    trunks.count = placed;
    crowns.count = placed;
    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    this.envGroup.add(trunks, crowns);
  }

  _buildSyntheticEnvironment() {
    const terrainGeo = this._createHorizonTerrainGeometry(220, 960, 124, 24);

    const pos = terrainGeo.attributes.position;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = getTerrainHeight(x, z);
      pos.setY(i, y);

      const distCenter = Math.hypot(x, z);
      let heat = 0.26 + Math.sin(x * 0.07) * Math.cos(z * 0.07) * 0.036;
      heat += THREE.MathUtils.clamp(y * 0.0085, -0.05, 0.11);

      const creekFade = 1 - THREE.MathUtils.smoothstep(distCenter, 225, 360);
      const creekCenter = 52 + Math.sin(z * 0.035) * 8;
      const distCreek = Math.abs(x - creekCenter);
      if (distCreek < 6.5 && creekFade > 0.01) {
        const wMask = (1 - THREE.MathUtils.smoothstep(distCreek, 2.5, 6.5)) * creekFade;
        heat = THREE.MathUtils.lerp(heat, 0.075, wMask);
      }

      const roadFade = 1 - THREE.MathUtils.smoothstep(distCenter, 205, 340);
      if (roadFade > 0.01) {
        const distNS = Math.abs(x);
        const distEW = Math.abs(z);
        const distLZRoad = this._distToSegment(x, z, 0, 12, 74, 74);

        let roadMask = 0;
        if (distNS < 6.2) roadMask = Math.max(roadMask, 1 - THREE.MathUtils.smoothstep(distNS, 3.6, 6.2));
        if (distEW < 6.2) roadMask = Math.max(roadMask, 1 - THREE.MathUtils.smoothstep(distEW, 3.6, 6.2));
        if (distLZRoad < 4.5) roadMask = Math.max(roadMask, 1 - THREE.MathUtils.smoothstep(distLZRoad, 2.6, 4.5));

        if (roadMask > 0 && (distCreek > 5.0 || creekFade < 0.2)) {
          heat = THREE.MathUtils.lerp(heat, 0.43, roadMask * roadFade);
        }
      }

      const distLZ = Math.hypot(x - 74, z - 74);
      if (distLZ < 14) {
        heat = THREE.MathUtils.lerp(heat, 0.35, 1 - THREE.MathUtils.smoothstep(distLZ, 10, 14));
      }

      const outerMottle = Math.sin(x * 0.015 - z * 0.012) * Math.cos(z * 0.018 + x * 0.01) * 0.032;
      const micro = (Math.sin(x * 0.73 + z * 0.41) * Math.cos(z * 0.67 - x * 0.29)) * 0.024;
      heat = THREE.MathUtils.clamp(heat + micro + outerMottle * THREE.MathUtils.smoothstep(distCenter, 190, 380), 0.06, 0.50);

      colors[i * 3] = heat;
      colors[i * 3 + 1] = heat;
      colors[i * 3 + 2] = heat;
    }

    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    terrainGeo.computeVertexNormals();
    this.envGroup.add(new THREE.Mesh(terrainGeo, new THREE.MeshLambertMaterial({ vertexColors: true })));

    this._buildBridge(52, 0);

    const matWall = new THREE.MeshLambertMaterial({ color: 0x8a8a8a });
    const matWallAlt = new THREE.MeshLambertMaterial({ color: 0x9c9c9c });
    const matRoofCool = new THREE.MeshLambertMaterial({ color: 0x5c5c5c });
    const matRoofWarm = new THREE.MeshLambertMaterial({ color: 0x8e8e8e });
    const matHvacWarm = new THREE.MeshBasicMaterial({ color: 0xb6b6b6 });
    const matFence = new THREE.MeshLambertMaterial({ color: 0x767676 });
    const matSandbag = new THREE.MeshLambertMaterial({ color: 0x6e6e6e });

    const addBuilding = (x, z, w, h, d, rotY = 0, warmRoof = false) => {
      const gy = getTerrainHeight(x, z);
      const g = new THREE.Group();
      g.position.set(x, gy, z);
      g.rotation.y = rotY;

      const body = new THREE.Mesh(this.assets.geo.box, warmRoof ? matWallAlt : matWall);
      body.scale.set(w, h, d);
      body.position.y = h * 0.5 - 0.8;
      g.add(body);

      const roof = new THREE.Mesh(this.assets.geo.box, warmRoof ? matRoofWarm : matRoofCool);
      roof.scale.set(w + 0.35, 0.42, d + 0.35);
      roof.position.y = h - 0.65;
      g.add(roof);

      const hvac = new THREE.Mesh(this.assets.geo.box, matHvacWarm);
      hvac.scale.set(Math.min(2.4, w * 0.25), 0.9, Math.min(2.2, d * 0.25));
      hvac.position.set(w * 0.22, h, d * 0.18);
      g.add(hvac);

      this.envGroup.add(g);
      this.buildings.push({
        type: 'obb',
        x,
        z,
        hw: w * 0.5,
        hd: d * 0.5,
        cos: Math.cos(-rotY),
        sin: Math.sin(-rotY),
        wCos: Math.cos(rotY),
        wSin: Math.sin(rotY),
        radius: Math.hypot(w * 0.5, d * 0.5),
        height: h
      });
    };

    const addWall = (x, z, w, h, d, rotY = 0) => {
      const m = new THREE.Mesh(this.assets.geo.box, matFence);
      m.scale.set(w, h, d);
      m.position.set(x, getTerrainHeight(x, z) + h * 0.5 - 0.4, z);
      m.rotation.y = rotY;
      this.envGroup.add(m);
      this.buildings.push({
        type: 'obb',
        x,
        z,
        hw: w * 0.5,
        hd: d * 0.5,
        cos: Math.cos(-rotY),
        sin: Math.sin(-rotY),
        wCos: Math.cos(rotY),
        wSin: Math.sin(rotY),
        radius: Math.hypot(w * 0.5, d * 0.5),
        height: h
      });
    };

    const addSandbagNest = (x, z, rotY = 0) => {
      const g = new THREE.Group();
      g.position.set(x, getTerrainHeight(x, z), z);
      g.rotation.y = rotY;
      const m1 = new THREE.Mesh(this.assets.geo.box, matSandbag);
      m1.scale.set(4.5, 1.1, 0.9);
      m1.position.set(0, 0.55, 1.4);
      g.add(m1);
      const m2 = new THREE.Mesh(this.assets.geo.box, matSandbag);
      m2.scale.set(0.9, 1.1, 3.0);
      m2.position.set(-2.0, 0.55, 0);
      g.add(m2);
      const m3 = m2.clone();
      m3.position.x = 2.0;
      g.add(m3);
      this.envGroup.add(g);
    };

    addBuilding(-24, -22, 13, 8.5, 10, 0.04, false);
    addBuilding(-42, -26, 10, 6.2, 11, -0.08, true);
    addBuilding(-28, 22, 12, 7.8, 12, 0.02, false);
    addBuilding(-54, 18, 11, 6.0, 9, 0.12, true);
    addBuilding(22, -24, 15, 9.5, 11, -0.05, false);
    addBuilding(20, -44, 10, 6.5, 9, 0.10, false);
    addBuilding(34, 18, 13, 9.0, 10, 0.03, true);
    addBuilding(20, 44, 14, 7.2, 10, -0.04, false);
    addBuilding(46, 36, 10, 11.5, 10, 0.0, false);
    addBuilding(-14, 48, 12, 6.8, 9, 0.08, false);
    addBuilding(78, -22, 12, 7.5, 11, -0.1, true);
    addBuilding(86, 26, 11, 6.5, 9, 0.05, false);

    addWall(34, 52, 26, 2.5, 0.7, 0);
    addWall(12, 34, 0.7, 2.5, 22, 0);
    addWall(-34, -8, 18, 2.2, 0.7, 0);
    addSandbagNest(-14, -12, 0.4);
    addSandbagNest(16, 14, -2.4);
    addSandbagNest(42, 4, -1.5);
    addSandbagNest(58, 62, -2.2);

    this._addParkedProp(-18, -14, 0.25);
    this._addParkedProp(28, 28, -1.2);
    this._addParkedProp(-42, 12, 1.5);

    this._buildTrees();
  }

  _buildBridge(bx, bz) {
    const gy = getTerrainHeight(bx, bz) + 2.4;
    const deckMat = new THREE.MeshLambertMaterial({ color: 0x8c8c8c });
    const railMat = new THREE.MeshLambertMaterial({ color: 0x686868 });
    const g = new THREE.Group();
    g.position.set(bx, gy, bz);

    const deck = new THREE.Mesh(this.assets.geo.box, deckMat);
    deck.scale.set(18, 0.85, 9.2);
    g.add(deck);

    for (const side of [-4.4, 4.4]) {
      const rail = new THREE.Mesh(this.assets.geo.box, railMat);
      rail.scale.set(18, 1.25, 0.45);
      rail.position.set(0, 0.9, side);
      g.add(rail);
    }
    this.envGroup.add(g);
  }

  _buildLZMarkings(lx, lz) {
    const gy = getTerrainHeight(lx, lz) + 0.14;
    const padMat = new THREE.MeshBasicMaterial({ color: 0x969696 });
    const g = new THREE.Group();
    g.position.set(lx, gy, lz);

    const bar1 = new THREE.Mesh(this.assets.geo.box, padMat);
    bar1.scale.set(0.85, 0.08, 7.5);
    bar1.position.x = -2.8;
    g.add(bar1);
    const bar2 = bar1.clone();
    bar2.position.x = 2.8;
    g.add(bar2);
    const cross = new THREE.Mesh(this.assets.geo.box, padMat);
    cross.scale.set(5.8, 0.08, 0.85);
    g.add(cross);

    const ring = new THREE.Mesh(this.assets.geo.ring, padMat);
    ring.scale.setScalar(11.5);
    ring.position.y = 0.04;
    g.add(ring);

    this.envGroup.add(g);
  }

  _addParkedProp(x, z, rotY) {
    const g = new THREE.Group();
    g.position.set(x, getTerrainHeight(x, z), z);
    g.rotation.y = rotY;
    const bodyMat = new THREE.MeshLambertMaterial({ color: 0x6c6c6c });
    const b = new THREE.Mesh(this.assets.geo.box, bodyMat);
    b.scale.set(2.1, 1.2, 4.4);
    b.position.y = 0.7;
    g.add(b);
    const top = new THREE.Mesh(this.assets.geo.box, bodyMat);
    top.scale.set(1.9, 0.75, 2.2);
    top.position.set(0, 1.55, -0.2);
    g.add(top);
    this.envGroup.add(g);
  }

  _buildTrees() {
    const trunkMat = new THREE.MeshLambertMaterial({ color: 0x4e4e4e });
    const foliageMat = new THREE.MeshLambertMaterial({ color: 0x646464 });
    const coneGeo = new THREE.ConeGeometry(2.3, 7.2, 6);

    let seed = 4219;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < 95; i++) {
      const x = (rand() - 0.5) * 320;
      const z = (rand() - 0.5) * 320;
      if (Math.abs(x) < 12 || Math.abs(z) < 12) continue;
      if (Math.hypot(x - 74, z - 74) < 22) continue;
      if (this._isBlockedByBuilding(x, z, 5)) continue;

      const gy = getTerrainHeight(x, z);
      const sc = 0.75 + rand() * 0.7;
      const g = new THREE.Group();
      g.position.set(x, gy, z);
      const trunk = new THREE.Mesh(this.assets.geo.cyl8, trunkMat);
      trunk.scale.set(0.55 * sc, 2.4 * sc, 0.55 * sc);
      trunk.position.y = 1.1 * sc;
      g.add(trunk);
      const crown = new THREE.Mesh(coneGeo, foliageMat);
      crown.scale.set(sc, sc, sc);
      crown.position.y = 4.6 * sc;
      g.add(crown);
      this.envGroup.add(g);
    }

    // Scatter ambient distant foliage on surrounding ridges outside the play zone
    this._scatterHorizonTrees(225, 760, 220, 9101);
  }

  _buildRealWorldEnvironment() {
    const osm = activeMap.osm;
    const terrainGeo = this._createHorizonTerrainGeometry(240, 960, 144, 24);

    const pos = terrainGeo.attributes.position;
    const colors = new Float32Array(pos.count * 3);

    const roadSegs = [];
    for (const r of osm.roads) {
      for (let i = 0; i < r.pts.length - 1; i++) {
        roadSegs.push({
          x1: r.pts[i].x, z1: r.pts[i].z,
          x2: r.pts[i + 1].x, z2: r.pts[i + 1].z,
          w: Math.max(r.width, 3.6)
        });
      }
    }
    const waterSegs = [];
    for (const w of osm.waterLines) {
      for (let i = 0; i < w.pts.length - 1; i++) {
        waterSegs.push({
          x1: w.pts[i].x, z1: w.pts[i].z,
          x2: w.pts[i + 1].x, z2: w.pts[i + 1].z,
          w: w.width
        });
      }
    }

    const lz = activeMap.waypoints.LZ;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = getTerrainHeight(x, z);
      pos.setY(i, y);

      let heat = 0.255 + THREE.MathUtils.clamp(y * 0.0036, -0.06, 0.11);
      heat += (Math.sin(x * 0.43 + z * 0.29) * Math.cos(z * 0.37 - x * 0.19)) * 0.022;

      if (Math.abs(x) <= 252 && Math.abs(z) <= 252) {
        for (const op of osm.openPolys) {
          if (RealWorldMapLoader.pointInPolygon(x, z, op)) {
            heat = 0.195;
            break;
          }
        }

        for (let s = 0; s < roadSegs.length; s++) {
          const rs = roadSegs[s];
          const minX = Math.min(rs.x1, rs.x2) - rs.w - 2;
          const maxX = Math.max(rs.x1, rs.x2) + rs.w + 2;
          if (x < minX || x > maxX) continue;
          const minZ = Math.min(rs.z1, rs.z2) - rs.w - 2;
          const maxZ = Math.max(rs.z1, rs.z2) + rs.w + 2;
          if (z < minZ || z > maxZ) continue;
          const d = this._distToSegment(x, z, rs.x1, rs.z1, rs.x2, rs.z2);
          if (d < rs.w + 1.8) {
            const m = 1 - THREE.MathUtils.smoothstep(d, rs.w * 0.6, rs.w + 1.8);
            heat = Math.max(heat, THREE.MathUtils.lerp(heat, 0.44, m));
          }
        }

        let inWater = false;
        for (const wp of osm.waterPolys) {
          if (RealWorldMapLoader.pointInPolygon(x, z, wp)) { inWater = true; break; }
        }
        if (!inWater) {
          for (let s = 0; s < waterSegs.length; s++) {
            const ws = waterSegs[s];
            if (this._distToSegment(x, z, ws.x1, ws.z1, ws.x2, ws.z2) < ws.w) {
              inWater = true;
              break;
            }
          }
        }
        if (inWater) heat = 0.075;

        const dLZ = Math.hypot(x - lz.x, z - lz.y);
        if (dLZ < 14) {
          heat = THREE.MathUtils.lerp(heat, 0.34, 1 - THREE.MathUtils.smoothstep(dLZ, 10, 14));
        }
      } else {
        // Subtle large-scale thermal terrain texture across outer horizon ridges
        heat += Math.sin(x * 0.014 + z * 0.011) * Math.cos(z * 0.016 - x * 0.009) * 0.032;
      }

      heat = THREE.MathUtils.clamp(heat, 0.06, 0.49);
      colors[i * 3] = heat;
      colors[i * 3 + 1] = heat;
      colors[i * 3 + 2] = heat;
    }

    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    terrainGeo.computeVertexNormals();
    this.envGroup.add(new THREE.Mesh(terrainGeo, new THREE.MeshLambertMaterial({ vertexColors: true })));

    const matRoofCool = new THREE.MeshLambertMaterial({ color: 0x5c5c5c });
    const matWall = new THREE.MeshLambertMaterial({ color: 0x949494 });
    const matHvacWarm = new THREE.MeshBasicMaterial({ color: 0xb6b6b6 });
    const bldMats = [matRoofCool, matWall];

    for (const b of osm.buildings) {
      try {
        const shape = new THREE.Shape();
        shape.moveTo(b.poly[0].x - b.cx, -(b.poly[0].z - b.cz));
        for (let i = 1; i < b.poly.length; i++) {
          shape.lineTo(b.poly[i].x - b.cx, -(b.poly[i].z - b.cz));
        }
        shape.closePath();

        const skirt = 5.5;
        const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
          depth: b.height + skirt,
          bevelEnabled: false
        });
        extrudeGeo.rotateX(-Math.PI / 2);

        const gy = getTerrainHeight(b.cx, b.cz);
        const mesh = new THREE.Mesh(extrudeGeo, bldMats);
        mesh.position.set(b.cx, gy - skirt, b.cz);
        this.envGroup.add(mesh);

        if (b.radius > 7.5) {
          const hvac = new THREE.Mesh(this.assets.geo.box, matHvacWarm);
          hvac.scale.set(2.2, 0.85, 1.8);
          hvac.position.set(b.cx, gy + b.height + 0.35, b.cz);
          this.envGroup.add(hvac);
        }

        this.buildings.push({
          type: 'poly',
          x: b.cx,
          z: b.cz,
          poly: b.poly,
          radius: b.radius,
          height: b.height
        });
      } catch (e) {
        // Skip malformed OSM polygons safely
      }
    }

    const trunkMat = new THREE.MeshLambertMaterial({ color: 0x4e4e4e });
    const foliageMat = new THREE.MeshLambertMaterial({ color: 0x626262 });
    const coneGeo = new THREE.ConeGeometry(2.4, 7.6, 6);

    let placed = 0;
    for (let attempt = 0; attempt < 420 && placed < 110; attempt++) {
      const x = (Math.random() - 0.5) * 380;
      const z = (Math.random() - 0.5) * 380;
      if (Math.hypot(x - lz.x, z - lz.y) < 18) continue;
      if (this._isBlockedByBuilding(x, z, 4.5)) continue;

      let inForest = false;
      for (const fp of osm.forestPolys) {
        if (RealWorldMapLoader.pointInPolygon(x, z, fp)) { inForest = true; break; }
      }
      if (!inForest && Math.random() > 0.18) continue;

      const gy = getTerrainHeight(x, z);
      const sc = 0.72 + Math.random() * 0.65;
      const g = new THREE.Group();
      g.position.set(x, gy, z);
      const trunk = new THREE.Mesh(this.assets.geo.cyl8, trunkMat);
      trunk.scale.set(0.5 * sc, 2.2 * sc, 0.5 * sc);
      trunk.position.y = 1.0 * sc;
      g.add(trunk);
      const crown = new THREE.Mesh(coneGeo, foliageMat);
      crown.scale.set(sc, sc, sc);
      crown.position.y = 4.6 * sc;
      g.add(crown);
      this.envGroup.add(g);
      placed++;
    }

    // Subtle ambient distant foliage across surrounding hills beyond the OSM play zone
    this._scatterHorizonTrees(250, 740, 150, 7319);
  }

  /* -------------------------------------------------------------------
     LIVE 3D MODEL RECON INSPECTOR SCENE (RUNS THROUGH SAME FLIR SHADER)
     ------------------------------------------------------------------- */
  _initInspectorScene() {
    this.inspScene = new THREE.Scene();
    this.inspScene.background = new THREE.Color(0x3a3a3a);
    this.inspCamera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 0.15, 220);

    const amb = new THREE.AmbientLight(0xffffff, 1.35);
    this.inspScene.add(amb);
    const hemi = new THREE.HemisphereLight(0xf0f0f0, 0x6e6e6e, 1.05);
    this.inspScene.add(hemi);
    const key = new THREE.DirectionalLight(0xffffff, 2.05);
    key.position.set(16, 28, 18);
    this.inspScene.add(key);
    const rim = new THREE.DirectionalLight(0xc4c4c4, 1.0);
    rim.position.set(-18, 12, -16);
    this.inspScene.add(rim);

    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(12.5, 13.0, 0.3, 48),
      new THREE.MeshLambertMaterial({ color: 0x5a5a5a })
    );
    pad.position.y = -0.15;
    this.inspScene.add(pad);

    const gridMat = new THREE.MeshBasicMaterial({ color: 0x787878, side: THREE.DoubleSide });
    for (const r of [2.5, 5.5, 9.5]) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.05, r + 0.05, 48), gridMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.02;
      this.inspScene.add(ring);
    }

    this.inspPivot = new THREE.Group();
    this.inspScene.add(this.inspPivot);
  }

  _setInspectorUnit(key) {
    this.inspUnitKey = key;
    this._clearGroup(this.inspPivot);

    const meta = {
      friendly: {
        title: 'FRIENDLY OPERATOR — ALPHA SQUAD',
        desc: 'FAST Helmet w/ Dual NVGs, ComTacs & IR Strobe, JPC Plate Carrier w/ Mag Pouches & Whip Antenna, Suppressed SOPMOD M4A1',
        dist: 5.2, targetY: 1.25
      },
      rifleman: {
        title: 'HOSTILE INSURGENT RIFLEMAN',
        desc: 'AKM w/ Curved Banana Mag & Wood Furniture, Chicom 4-Cell Chest Rig, Articulated Shemagh Scarf — No IR Strobe',
        dist: 5.2, targetY: 1.25
      },
      rpg: {
        title: 'HOSTILE RPG-7 ANTI-ARMOR GUNNER',
        desc: 'RPG-7V Launcher w/ PGO-7 Scope, Heat Shield & PG-7V Warhead + Dual Spare Rocket Pack',
        dist: 5.4, targetY: 1.25
      },
      technical: {
        title: '4x4 PICKUP TECHNICAL (DSHK 12.7MM)',
        desc: 'Steering Front Axle, Sprung Chassis, Bullbar/Winch, Elevating/Recoiling Finned DShK w/ Shield & Articulated Gunner',
        dist: 11.5, targetY: 1.6
      },
      cargo: {
        title: '6x6 TROOP CARGO TRUCK',
        desc: 'Steering Front Axle, Tandem Rear Differentials, Arched Canvas Canopy, Articulated Rear Tailgate & Seated Troop Silhouettes',
        dist: 14.5, targetY: 2.0
      },
      heli: {
        title: 'SIKORSKY UH-60 BLACK HAWK (DUSTOFF 2-1)',
        desc: 'Swept-Tip 4-Blade Rotor, Sliding Troop Doors, Scanning Door Guns & Chin FLIR Ball, Pitching Stabilator, HIRSS Exhausts',
        dist: 23.0, targetY: 2.3
      }
    }[key];

    document.getElementById('insp-title').textContent = meta.title;
    document.getElementById('insp-desc').textContent = meta.desc;
    this.inspDist = meta.dist;
    this.inspTargetY = meta.targetY;

    if (key === 'friendly' || key === 'rifleman' || key === 'rpg') {
      this.inspCurrentModel = { type: 'soldier', role: key, m: this.assets.createSoldierModel(key) };
    } else if (key === 'technical') {
      this.inspCurrentModel = { type: 'vehicle', m: this.assets.createTechnicalModel() };
    } else if (key === 'cargo') {
      this.inspCurrentModel = { type: 'vehicle', m: this.assets.createCargoTruckModel() };
    } else {
      this.inspCurrentModel = { type: 'heli', m: this.assets.createBlackHawkModel() };
    }
    this.inspPivot.add(this.inspCurrentModel.m.root);

    document.querySelectorAll('.insp-unit-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.unit === key);
    });
  }

  /* -------------------------------------------------------------------
     MISSION ENTITY SPAWNING & RESET
     ------------------------------------------------------------------- */
  _resetMissionEntities() {
    this._clearGroup(this.entityGroup);
    this._clearGroup(this.fxGroup);

    this.friendlies = [];
    this.enemies = [];
    this.vehicles = [];
    this.debris = [];
    this.projectiles = [];
    this.effects = [];
    this.craters = [];
    this.heli = null;
    this.manualWaypoint = null;
    if (this.waypointBeacon) this.waypointBeacon.group.visible = false;
    this._syncWaypointHUD();

    this.phase = 1;
    this.phaseTimer = 0;
    this.spawnTimer = 2.0;
    this.vehicleTimer = 9.0;
    this.endlessMode = false;
    this.friendlyFireWarnings = 0;
    this.lastDangerRadioTime = -10;
    this.stats = { kills: 0, vehKills: 0, roundsFired: 0 };
    this.arcade.reset();
    this.weaponCooldowns = [0, 0, 0];
    this.gatlingHeat = 0;
    this.gatlingOverheated = false;

    document.getElementById('radio-log').innerHTML = '';

    const start = activeMap.waypoints.START;
    const offsets = [
      [-2.2, -2.0], [2.2, -1.6], [-2.0, 2.2], [2.4, 2.0]
    ];
    const callsigns = ['Alpha 1-1', 'Alpha 1-2', 'Alpha 1-3', 'Alpha 1-4'];

    for (let i = 0; i < 4; i++) {
      const sx = start.x + offsets[i][0];
      const sz = start.y + offsets[i][1];
      const unit = this._spawnSoldierUnit('friendly', sx, sz, {
        callsign: callsigns[i],
        formOffset: new THREE.Vector2(offsets[i][0], offsets[i][1]),
        strobeOffset: i * 0.28,
        route: [],
        routeIdx: 0,
        stuckTimer: 0,
        stuckCheckPos: new THREE.Vector2(sx, sz)
      });
      this._planFriendlyRoute(unit, activeMap.waypoints.PHASE1.x, activeMap.waypoints.PHASE1.y, true);
      this.friendlies.push(unit);
    }

    this.aimTarget.set(start.x * 0.65, getTerrainHeight(start.x * 0.65, start.y * 0.65), start.y * 0.65);
    this.orbitCenter.set(start.x * 0.35, 0, start.y * 0.35);

    this._spawnEnemySquad(activeMap.ambushPoints[0].x, activeMap.ambushPoints[0].y, 4, true);
    this._spawnEnemySquad(activeMap.ambushPoints[1].x, activeMap.ambushPoints[1].y, 4, false);
    this._spawnEnemySquad(activeMap.waypoints.PHASE1.x + 14, activeMap.waypoints.PHASE1.y - 10, 3, false);

    this._updateMissionHUD();
    this._updateSquadHUD();
    this._updateStatsHUD();
  }

  _distToSegment(px, pz, x1, z1, x2, z2) {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 1e-6) return Math.hypot(px - x1, pz - z1);
    const t = THREE.MathUtils.clamp(((px - x1) * dx + (pz - z1) * dz) / lenSq, 0, 1);
    return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
  }

  _closestPointOnSegment(px, pz, x1, z1, x2, z2) {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 1e-6) return { x: x1, z: z1, distSq: (px - x1) ** 2 + (pz - z1) ** 2 };
    const t = THREE.MathUtils.clamp(((px - x1) * dx + (pz - z1) * dz) / lenSq, 0, 1);
    const cx = x1 + t * dx;
    const cz = z1 + t * dz;
    return { x: cx, z: cz, distSq: (px - cx) ** 2 + (pz - cz) ** 2 };
  }

  _isBlockedByBuilding(x, z, pad = 1.2) {
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      const dx = x - b.x;
      const dz = z - b.z;
      const maxR = b.radius + pad;
      if (dx * dx + dz * dz > maxR * maxR) continue;

      if (b.type === 'obb') {
        const lx = dx * b.cos - dz * b.sin;
        const lz = dx * b.sin + dz * b.cos;
        if (Math.abs(lx) <= b.hw + pad && Math.abs(lz) <= b.hd + pad) return true;
      } else if (b.type === 'poly' && b.poly) {
        if (RealWorldMapLoader.pointInPolygon(x, z, b.poly)) return true;
        const padSq = pad * pad;
        const poly = b.poly;
        for (let j = 0, k = poly.length - 1; j < poly.length; k = j++) {
          const cp = this._closestPointOnSegment(x, z, poly[k].x, poly[k].z, poly[j].x, poly[j].z);
          if (cp.distSq < padSq) return true;
        }
      } else {
        return true;
      }
    }
    return false;
  }

  _resolveBuildingCollision(pos, entityRadius = 1.15, bounceVel = null, yBottom = null) {
    let hitAny = false;
    // Two passes handle tight corners where two buildings/walls meet
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < this.buildings.length; i++) {
        const b = this.buildings[i];
        const dx = pos.x - b.x;
        const dz = pos.z - b.z;
        const maxR = b.radius + entityRadius + 0.2;
        if (dx * dx + dz * dz > maxR * maxR) continue;

        if (yBottom !== null) {
          const roofY = getTerrainHeight(b.x, b.z) + b.height;
          if (yBottom > roofY) continue;
        }

        let pushX = 0, pushZ = 0, nx = 0, nz = 0;
        let collided = false;

        if (b.type === 'obb') {
          const lx = dx * b.cos - dz * b.sin;
          const lz = dx * b.sin + dz * b.cos;
          const clampedX = THREE.MathUtils.clamp(lx, -b.hw, b.hw);
          const clampedZ = THREE.MathUtils.clamp(lz, -b.hd, b.hd);
          const inside = Math.abs(lx) <= b.hw && Math.abs(lz) <= b.hd;

          if (inside) {
            const penX = b.hw - Math.abs(lx) + entityRadius;
            const penZ = b.hd - Math.abs(lz) + entityRadius;
            let plx = 0, plz = 0;
            if (penX < penZ) {
              plx = lx >= 0 ? penX : -penX;
            } else {
              plz = lz >= 0 ? penZ : -penZ;
            }
            pushX = plx * b.wCos - plz * b.wSin;
            pushZ = plx * b.wSin + plz * b.wCos;
            const plen = Math.hypot(pushX, pushZ) || 1;
            nx = pushX / plen;
            nz = pushZ / plen;
            collided = true;
          } else {
            const diffX = lx - clampedX;
            const diffZ = lz - clampedZ;
            const distSq = diffX * diffX + diffZ * diffZ;
            if (distSq < entityRadius * entityRadius) {
              const dist = Math.sqrt(distSq) || 0.001;
              const pen = entityRadius - dist;
              const plx = (diffX / dist) * pen;
              const plz = (diffZ / dist) * pen;
              pushX = plx * b.wCos - plz * b.wSin;
              pushZ = plx * b.wSin + plz * b.wCos;
              const plen = Math.hypot(pushX, pushZ) || 1;
              nx = pushX / plen;
              nz = pushZ / plen;
              collided = true;
            }
          }
        } else if (b.type === 'poly' && b.poly) {
          const poly = b.poly;
          const inside = RealWorldMapLoader.pointInPolygon(pos.x, pos.z, poly);
          let best = null;
          for (let j = 0, k = poly.length - 1; j < poly.length; k = j++) {
            const cp = this._closestPointOnSegment(pos.x, pos.z, poly[k].x, poly[k].z, poly[j].x, poly[j].z);
            if (!best || cp.distSq < best.distSq) best = cp;
          }
          if (best) {
            const dist = Math.sqrt(best.distSq);
            if (inside) {
              let dirX = best.x - pos.x;
              let dirZ = best.z - pos.z;
              let dLen = Math.hypot(dirX, dirZ);
              if (dLen < 0.001) {
                dirX = pos.x - b.x;
                dirZ = pos.z - b.z;
                dLen = Math.hypot(dirX, dirZ) || 1;
              }
              nx = dirX / dLen;
              nz = dirZ / dLen;
              pushX = nx * (dist + entityRadius);
              pushZ = nz * (dist + entityRadius);
              collided = true;
            } else if (dist < entityRadius) {
              const dirX = pos.x - best.x;
              const dirZ = pos.z - best.z;
              const dLen = Math.hypot(dirX, dirZ) || 0.001;
              nx = dirX / dLen;
              nz = dirZ / dLen;
              const pen = entityRadius - dist;
              pushX = nx * pen;
              pushZ = nz * pen;
              collided = true;
            }
          }
        }

        if (collided) {
          pos.x += pushX;
          pos.z += pushZ;
          hitAny = true;
          if (bounceVel) {
            const vn = bounceVel.x * nx + bounceVel.z * nz;
            if (vn < 0) {
              const restitution = 0.42;
              bounceVel.x -= (1 + restitution) * vn * nx;
              bounceVel.z -= (1 + restitution) * vn * nz;
            }
          }
        }
      }
    }
    return hitAny;
  }

  _moveSoldierWithAvoidance(unit, dirX, dirZ, step) {
    const len = Math.hypot(dirX, dirZ);
    if (len < 1e-4) return;
    const ux = dirX / len;
    const uz = dirZ / len;
    const pad = 1.2;

    // Try direct heading first, then progressive steering offsets around building corners
    const angles = [0, 0.55, -0.55, 1.1, -1.1, 1.65, -1.65];
    for (let i = 0; i < angles.length; i++) {
      const a = angles[i];
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const tx = ux * ca - uz * sa;
      const tz = ux * sa + uz * ca;
      const nx = unit.pos.x + tx * step;
      const nz = unit.pos.z + tz * step;
      if (!this._isBlockedByBuilding(nx, nz, pad)) {
        unit.pos.x = nx;
        unit.pos.z = nz;
        this._resolveBuildingCollision(unit.pos, pad);
        unit.pos.y = getTerrainHeight(unit.pos.x, unit.pos.z);
        unit.yaw = Math.atan2(tx, tz);
        return;
      }
    }
    this._resolveBuildingCollision(unit.pos, pad);
    unit.pos.y = getTerrainHeight(unit.pos.x, unit.pos.z);
  }

  /* -------------------------------------------------------------------
     2D OBSTACLE-AWARE A* NAVGRID & SQUAD WAYPOINT SYSTEM
     ------------------------------------------------------------------- */
  _isBlockedByWater(x, z) {
    const waterPolys = activeMap.osm && activeMap.osm.waterPolys;
    if (!waterPolys || waterPolys.length === 0) return false;
    for (let i = 0; i < waterPolys.length; i++) {
      if (RealWorldMapLoader.pointInPolygon(x, z, waterPolys[i])) return true;
    }
    return false;
  }

  _buildNavGrid() {
    const min = -180;
    const max = 180;
    const cellSize = 3;
    const cols = Math.round((max - min) / cellSize);
    const rows = cols;
    const blocked = new Uint8Array(cols * rows);

    for (let gz = 0; gz < rows; gz++) {
      const wz = min + (gz + 0.5) * cellSize;
      for (let gx = 0; gx < cols; gx++) {
        const wx = min + (gx + 0.5) * cellSize;
        if (this._isBlockedByBuilding(wx, wz, 1.55) || this._isBlockedByWater(wx, wz)) {
          blocked[gz * cols + gx] = 1;
        }
      }
    }

    this.navGrid = { min, max, cellSize, cols, rows, blocked };
  }

  _worldToNavCell(x, z) {
    const g = this.navGrid;
    const gx = THREE.MathUtils.clamp(Math.floor((x - g.min) / g.cellSize), 0, g.cols - 1);
    const gz = THREE.MathUtils.clamp(Math.floor((z - g.min) / g.cellSize), 0, g.rows - 1);
    return { gx, gz };
  }

  _navCellToWorld(gx, gz) {
    const g = this.navGrid;
    return {
      x: g.min + (gx + 0.5) * g.cellSize,
      z: g.min + (gz + 0.5) * g.cellSize
    };
  }

  _findNearestWalkableCell(gx, gz, maxRadius = 12) {
    const g = this.navGrid;
    if (!g.blocked[gz * g.cols + gx]) return { gx, gz };
    for (let r = 1; r <= maxRadius; r++) {
      let best = null;
      let bestDistSq = Infinity;
      for (let dz = -r; dz <= r; dz++) {
        const nz = gz + dz;
        if (nz < 0 || nz >= g.rows) continue;
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
          const nx = gx + dx;
          if (nx < 0 || nx >= g.cols) continue;
          if (!g.blocked[nz * g.cols + nx]) {
            const d2 = dx * dx + dz * dz;
            if (d2 < bestDistSq) {
              bestDistSq = d2;
              best = { gx: nx, gz: nz };
            }
          }
        }
      }
      if (best) return best;
    }
    return { gx, gz };
  }

  _resolveWalkablePoint(x, z, pad = 1.65) {
    const clampR = 174;
    const p = new THREE.Vector3(
      THREE.MathUtils.clamp(x, -clampR, clampR),
      0,
      THREE.MathUtils.clamp(z, -clampR, clampR)
    );
    this._resolveBuildingCollision(p, pad);
    p.x = THREE.MathUtils.clamp(p.x, -clampR, clampR);
    p.z = THREE.MathUtils.clamp(p.z, -clampR, clampR);
    if (this.navGrid && (this._isBlockedByBuilding(p.x, p.z, 1.35) || this._isBlockedByWater(p.x, p.z))) {
      const c = this._worldToNavCell(p.x, p.z);
      const wCell = this._findNearestWalkableCell(c.gx, c.gz, 14);
      const wPos = this._navCellToWorld(wCell.gx, wCell.gz);
      p.x = wPos.x;
      p.z = wPos.z;
    }
    p.y = getTerrainHeight(p.x, p.z);
    return p;
  }

  _hasNavLineOfSight(x0, z0, x1, z1) {
    const dist = Math.hypot(x1 - x0, z1 - z0);
    if (dist < 0.2) return true;
    const step = 1.5;
    const steps = Math.max(2, Math.ceil(dist / step));
    const g = this.navGrid;
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const sx = x0 + (x1 - x0) * t;
      const sz = z0 + (z1 - z0) * t;
      if (this._isBlockedByBuilding(sx, sz, 1.4)) return false;
      if (g) {
        const cx = Math.floor((sx - g.min) / g.cellSize);
        const cz = Math.floor((sz - g.min) / g.cellSize);
        if (cx >= 0 && cx < g.cols && cz >= 0 && cz < g.rows && g.blocked[cz * g.cols + cx]) {
          return false;
        }
      }
    }
    return true;
  }

  _findNavPath(startX, startZ, goalX, goalZ) {
    const resolvedGoal = this._resolveWalkablePoint(goalX, goalZ, 1.6);
    const gxFinal = resolvedGoal.x;
    const gzFinal = resolvedGoal.z;

    if (!this.navGrid) {
      return [new THREE.Vector2(gxFinal, gzFinal)];
    }

    if (this._hasNavLineOfSight(startX, startZ, gxFinal, gzFinal)) {
      return [new THREE.Vector2(gxFinal, gzFinal)];
    }

    const g = this.navGrid;
    const sRaw = this._worldToNavCell(startX, startZ);
    const eRaw = this._worldToNavCell(gxFinal, gzFinal);
    const sCell = this._findNearestWalkableCell(sRaw.gx, sRaw.gz, 10);
    const eCell = this._findNearestWalkableCell(eRaw.gx, eRaw.gz, 10);

    const cols = g.cols;
    const rows = g.rows;
    const total = cols * rows;
    const startIdx = sCell.gz * cols + sCell.gx;
    const goalIdx = eCell.gz * cols + eCell.gx;

    if (startIdx === goalIdx) {
      return [new THREE.Vector2(gxFinal, gzFinal)];
    }

    const gScore = new Float32Array(total);
    gScore.fill(Infinity);
    const cameFrom = new Int32Array(total);
    cameFrom.fill(-1);
    const closed = new Uint8Array(total);

    // Binary min-heap storing [fScore, cellIdx] in parallel arrays for zero GC overhead
    const heapIdx = [];
    const heapF = [];
    const pushHeap = (idx, f) => {
      let i = heapIdx.length;
      heapIdx.push(idx);
      heapF.push(f);
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heapF[p] <= f) break;
        heapIdx[i] = heapIdx[p];
        heapF[i] = heapF[p];
        i = p;
      }
      heapIdx[i] = idx;
      heapF[i] = f;
    };
    const popHeap = () => {
      const top = heapIdx[0];
      const lastIdx = heapIdx.pop();
      const lastF = heapF.pop();
      const len = heapIdx.length;
      if (len > 0) {
        let i = 0;
        while (true) {
          const l = (i << 1) + 1;
          const r = l + 1;
          let smallest = i;
          if (l < len && heapF[l] < (smallest === i ? lastF : heapF[smallest])) smallest = l;
          if (r < len && heapF[r] < (smallest === i ? lastF : heapF[smallest])) smallest = r;
          if (smallest === i) break;
          heapIdx[i] = heapIdx[smallest];
          heapF[i] = heapF[smallest];
          i = smallest;
        }
        heapIdx[i] = lastIdx;
        heapF[i] = lastF;
      }
      return top;
    };

    const octile = (ax, az, bx, bz) => {
      const dx = Math.abs(ax - bx);
      const dz = Math.abs(az - bz);
      return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
    };

    gScore[startIdx] = 0;
    pushHeap(startIdx, octile(sCell.gx, sCell.gz, eCell.gx, eCell.gz));

    const dirs = [
      [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
      [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]
    ];

    let found = false;
    let bestFallbackIdx = startIdx;
    let bestFallbackH = Infinity;
    let expansions = 0;
    const maxExpansions = 6500;

    while (heapIdx.length > 0 && expansions++ < maxExpansions) {
      const cur = popHeap();
      if (closed[cur]) continue;
      closed[cur] = 1;

      if (cur === goalIdx) {
        found = true;
        break;
      }

      const cx = cur % cols;
      const cz = (cur - cx) / cols;
      const hCur = octile(cx, cz, eCell.gx, eCell.gz);
      if (hCur < bestFallbackH) {
        bestFallbackH = hCur;
        bestFallbackIdx = cur;
      }

      const curG = gScore[cur];
      for (let d = 0; d < 8; d++) {
        const dx = dirs[d][0];
        const dz = dirs[d][1];
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 0 || nx >= cols || nz < 0 || nz >= rows) continue;

        const nIdx = nz * cols + nx;
        if (closed[nIdx] || g.blocked[nIdx]) continue;

        // Strict no corner-cutting on diagonal steps
        if (dx !== 0 && dz !== 0) {
          if (g.blocked[cz * cols + nx] || g.blocked[nz * cols + cx]) continue;
        }

        const tentG = curG + dirs[d][2];
        if (tentG < gScore[nIdx]) {
          gScore[nIdx] = tentG;
          cameFrom[nIdx] = cur;
          const h = octile(nx, nz, eCell.gx, eCell.gz);
          pushHeap(nIdx, tentG + h);
        }
      }
    }

    const endIdx = found ? goalIdx : bestFallbackIdx;
    if (endIdx === startIdx && !found) {
      return [new THREE.Vector2(gxFinal, gzFinal)];
    }

    const rawPts = [];
    let trace = endIdx;
    while (trace !== -1 && trace !== startIdx) {
      const tx = trace % cols;
      const tz = (trace - tx) / cols;
      const wp = this._navCellToWorld(tx, tz);
      rawPts.push(new THREE.Vector2(wp.x, wp.z));
      trace = cameFrom[trace];
    }
    rawPts.reverse();

    if (rawPts.length === 0) {
      return [new THREE.Vector2(gxFinal, gzFinal)];
    }
    if (found) {
      rawPts[rawPts.length - 1].set(gxFinal, gzFinal);
    }

    // String-pull line-of-sight smoothing
    const smooth = [];
    let anchorX = startX;
    let anchorZ = startZ;
    let i = 0;
    while (i < rawPts.length) {
      let farthest = i;
      for (let j = rawPts.length - 1; j > i; j--) {
        if (this._hasNavLineOfSight(anchorX, anchorZ, rawPts[j].x, rawPts[j].y)) {
          farthest = j;
          break;
        }
      }
      smooth.push(rawPts[farthest]);
      anchorX = rawPts[farthest].x;
      anchorZ = rawPts[farthest].y;
      i = farthest + 1;
    }

    return smooth.length > 0 ? smooth : [new THREE.Vector2(gxFinal, gzFinal)];
  }

  _getActiveObjectiveTarget() {
    if (this.endlessMode) return null;
    if (this.phase === 1) return activeMap.waypoints.PHASE1;
    if (this.phase === 2) return activeMap.waypoints.PHASE2;
    return activeMap.waypoints.LZ;
  }

  _planFriendlyRoute(unit, goalX, goalZ, useFormOffset = true) {
    const tx = goalX + (useFormOffset && unit.formOffset ? unit.formOffset.x : 0);
    const tz = goalZ + (useFormOffset && unit.formOffset ? unit.formOffset.y : 0);
    unit.route = this._findNavPath(unit.pos.x, unit.pos.z, tx, tz);
    unit.routeIdx = 0;
    unit.stuckTimer = 0;
    if (!unit.stuckCheckPos) unit.stuckCheckPos = new THREE.Vector2(unit.pos.x, unit.pos.z);
    else unit.stuckCheckPos.set(unit.pos.x, unit.pos.z);
  }

  _planSquadToTarget(goalX, goalZ, useFormOffset = true) {
    for (const f of this.friendlies) {
      if (!f.alive || f.boarded) continue;
      this._planFriendlyRoute(f, goalX, goalZ, useFormOffset);
    }
  }

  _syncWaypointHUD() {
    const btnSet = document.getElementById('btn-set-wp');
    const btnAuto = document.getElementById('btn-auto-obj');
    if (btnSet) btnSet.classList.toggle('active', !!this.manualWaypoint);
    if (btnAuto) btnAuto.classList.toggle('active', !this.manualWaypoint);
  }

  _setSquadWaypoint(x, z) {
    if (this.state !== 'PLAYING') return;
    const alive = this.friendlies.filter((f) => f.alive && !f.boarded);
    if (alive.length === 0) return;

    const resolved = this._resolveWalkablePoint(x, z, 1.8);
    this.manualWaypoint = resolved;
    this._planSquadToTarget(resolved.x, resolved.z, true);

    if (this.waypointBeacon) {
      this.waypointBeacon.group.position.set(resolved.x, resolved.y, resolved.z);
      this.waypointBeacon.group.visible = true;
    }

    this.audio.playRelayClick();
    this._syncWaypointHUD();
    this._addRadio('ALPHA 1-1', 'Copy Spectre, moving to your marked waypoint!');
  }

  _clearSquadWaypoint(arrived = false) {
    const hadWp = !!this.manualWaypoint;
    this.manualWaypoint = null;
    if (this.waypointBeacon) this.waypointBeacon.group.visible = false;
    this._syncWaypointHUD();

    const obj = this._getActiveObjectiveTarget();
    if (obj) {
      this._planSquadToTarget(obj.x, obj.y, true);
    }

    if (hadWp) {
      if (arrived) {
        this._addRadio('ALPHA 1-1', obj ? 'Waypoint reached — resuming primary objective.' : 'Waypoint reached — holding perimeter.');
      } else {
        this.audio.playRelayClick();
        this._addRadio('ALPHA 1-1', obj ? 'Copy Spectre, resuming active phase objective.' : 'Copy Spectre, holding position.');
      }
    }
  }

  _spawnSoldierUnit(role, x, z, extra = {}) {
    const pos = new THREE.Vector3(x, getTerrainHeight(x, z), z);
    this._resolveBuildingCollision(pos, 1.6);
    pos.y = getTerrainHeight(pos.x, pos.z);

    const model = this.assets.createSoldierModel(role);
    model.root.position.copy(pos);
    this.entityGroup.add(model.root);

    // Bravery attribute: Alpha Team (SOF) is steadier; hostiles vary from timid to hardened
    const bravery =
      role === 'friendly' ? 0.62 + Math.random() * 0.24 :
      role === 'rpg' ? 0.44 + Math.random() * 0.34 :
      0.20 + Math.random() * 0.52;

    return {
      role,
      isFriendly: role === 'friendly',
      alive: true,
      boarded: false,
      hp: role === 'friendly' ? 140 : (role === 'rpg' ? 65 : 55),
      maxHp: role === 'friendly' ? 140 : 60,
      pos,
      vel: new THREE.Vector3(),
      yaw: 0,
      speed: role === 'friendly' ? 4.4 : 3.5 + Math.random() * 0.9,
      walkPhase: Math.random() * Math.PI * 2,
      fireCooldown: 0.8 + Math.random() * 1.4,
      flashTimer: 0,
      deathAge: 0,
      // Morale / Physical Panic Reaction State
      bravery,
      stress: 0,
      panicState: 'NORMAL', // NORMAL | FLINCH | PRONE_COVER | FLEE | CROUCH_PINNED
      panicTimer: 0,
      panicDir: new THREE.Vector2(1, 0),
      // Articulated Ragdoll Physics State
      ragdoll: {
        rx: 0, ry: 0, rz: 0,
        wx: 0, wy: 0, wz: 0,
        sleeping: false,
        wasLaunched: false,
        lLegHip: 0, lLegVel: 0,
        rLegHip: 0, rLegVel: 0,
        lKnee: 0, lKneeVel: 0,
        rKnee: 0, rKneeVel: 0,
        lArmSh: -1.0, lArmVel: 0,
        rArmSh: -1.0, rArmVel: 0,
        lElbow: -0.45, lElbowVel: 0,
        rElbow: -0.55, rElbowVel: 0,
        torsoPitch: 0, torsoVel: 0,
        headPitch: 0, headPitchVel: 0,
        headYaw: 0, headYawVel: 0
      },
      model,
      ...extra
    };
  }

  _spawnEnemySquad(cx, cz, count = 4, includeRpg = false) {
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.6;
      const dist = 2.5 + Math.random() * 5.0;
      let sx = cx + Math.cos(ang) * dist;
      let sz = cz + Math.sin(ang) * dist;
      if (this._isBlockedByBuilding(sx, sz, 2.2)) {
        sx = cx + Math.cos(ang + Math.PI) * 6.0;
        sz = cz + Math.sin(ang + Math.PI) * 6.0;
      }
      const role = includeRpg && i === 0 ? 'rpg' : 'rifleman';
      this.enemies.push(this._spawnSoldierUnit(role, sx, sz));
    }
  }

  _spawnVehicle(type = 'technical') {
    const paths = activeMap.vehiclePaths;
    const rawPath = paths[Math.floor(Math.random() * paths.length)];
    const path = rawPath.map((v) => v.clone());
    const start = path[0];
    const model = type === 'cargo'
      ? this.assets.createCargoTruckModel()
      : this.assets.createTechnicalModel();

    const pos = new THREE.Vector3(start.x, getTerrainHeight(start.x, start.y), start.y);
    this._resolveBuildingCollision(pos, 3.0);
    pos.y = getTerrainHeight(pos.x, pos.z);
    model.root.position.copy(pos);
    this.entityGroup.add(model.root);

    const v = {
      type,
      alive: true,
      state: 'DRIVING',
      hp: type === 'cargo' ? 210 : 155,
      pos,
      vel: new THREE.Vector3(),
      yaw: 0,
      pitch: 0,
      roll: 0,
      angVel: new THREE.Vector3(), // x: pitchVel, y: yawVel, z: rollVel
      physSleeping: true,
      mass: type === 'cargo' ? 2.1 : 1.0,
      halfW: type === 'cargo' ? 1.55 : 1.25,
      halfL: type === 'cargo' ? 4.2 : 3.0,
      height: type === 'cargo' ? 3.5 : 2.35,
      speed: type === 'cargo' ? 9.5 : 13.5,
      path,
      pathIdx: 1,
      fireCooldown: 1.5,
      flashTimer: 0,
      dismounted: false,
      wreckAge: 0,
      smokeTimer: 0,
      model
    };
    this.vehicles.push(v);
    this._addRadio('OVERLORD', `Hostile ${type === 'cargo' ? '6x6 troop truck' : 'armed technical'} inbound on perimeter road.`);
  }

  _spawnExtractionHeli() {
    const lz = activeMap.waypoints.LZ;
    const startPos = new THREE.Vector3(lz.x + 175, getTerrainHeight(lz.x, lz.y) + 64, lz.y + 150);
    const model = this.assets.createBlackHawkModel();
    model.root.position.copy(startPos);
    this.entityGroup.add(model.root);

    this.heli = {
      state: 'APPROACH',
      pos: startPos,
      lzPos: new THREE.Vector3(lz.x, getTerrainHeight(lz.x, lz.y) + 0.15, lz.y),
      yaw: Math.atan2(lz.x - startPos.x, lz.y - startPos.z),
      boardTimer: 0,
      model
    };
    this._addRadio('DUSTOFF 2-1', 'Spectre 1-1, Dustoff inbound to Extraction LZ. Keep the pad clear!');
  }

  /* -------------------------------------------------------------------
     COMBAT, AI, VEHICLES, EXTRACTION & BALLISTICS LOOP
     ------------------------------------------------------------------- */
  _updateCombat(dt) {
    for (let i = 0; i < 3; i++) {
      if (this.weaponCooldowns[i] > 0) this.weaponCooldowns[i] = Math.max(0, this.weaponCooldowns[i] - dt);
    }

    if (this.isFiring && this.weaponIdx === 2 && !this.gatlingOverheated) {
      this.gatlingHeat = Math.min(1, this.gatlingHeat + dt * 0.28);
      if (this.gatlingHeat >= 1) {
        this.gatlingOverheated = true;
        this._addRadio('FIRE CONTROL', '25mm GAU-12 barrel overheat — cooling down.');
      }
    } else {
      this.gatlingHeat = Math.max(0, this.gatlingHeat - dt * (this.gatlingOverheated ? 0.34 : 0.24));
      if (this.gatlingOverheated && this.gatlingHeat <= 0.25) {
        this.gatlingOverheated = false;
      }
    }

    if (this.isFiring) {
      this._fireWeapon();
    }

    const aliveFriendlies = this.friendlies.filter((f) => f.alive && !f.boarded);
    if (aliveFriendlies.length > 0) {
      let cx = 0, cz = 0;
      for (const f of aliveFriendlies) { cx += f.pos.x; cz += f.pos.z; }
      cx /= aliveFriendlies.length;
      cz /= aliveFriendlies.length;
      this.orbitCenter.x = THREE.MathUtils.lerp(this.orbitCenter.x, cx, dt * 0.45);
      this.orbitCenter.z = THREE.MathUtils.lerp(this.orbitCenter.z, cz, dt * 0.45);
    } else if (this.endlessMode) {
      this.orbitCenter.x = THREE.MathUtils.lerp(this.orbitCenter.x, 0, dt * 0.2);
      this.orbitCenter.z = THREE.MathUtils.lerp(this.orbitCenter.z, 0, dt * 0.2);
    }

    this.spawnTimer -= dt;
    const aliveEnemies = this.enemies.filter((e) => e.alive).length;
    const maxEnemies = this.endlessMode ? 24 : 14 + this.phase * 3;
    if (this.spawnTimer <= 0 && aliveEnemies < maxEnemies) {
      this.spawnTimer = this.endlessMode ? 7.5 : 10.5 - this.phase * 1.4;
      const pt = activeMap.ambushPoints[Math.floor(Math.random() * activeMap.ambushPoints.length)];
      this._spawnEnemySquad(pt.x, pt.y, 3 + Math.floor(Math.random() * 2), Math.random() < 0.38);
    }

    this.vehicleTimer -= dt;
    const aliveVeh = this.vehicles.filter((v) => v.alive).length;
    if (this.vehicleTimer <= 0 && aliveVeh < (this.endlessMode ? 3 : 2)) {
      this.vehicleTimer = this.endlessMode ? 17 : 22;
      this._spawnVehicle(Math.random() < 0.36 ? 'cargo' : 'technical');
    }

    this._updateMissionPhases(dt, aliveFriendlies);
    this._updateFriendlies(dt);
    this._updateEnemies(dt);
    this._updateVehicles(dt);
    this._updateDebris(dt);
    this._updateHeli(dt);
    this._updateProjectilesAndVfx(dt);
    this.arcade.update(dt);

    if (this.manualWaypoint && this.waypointBeacon && this.waypointBeacon.group.visible) {
      const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 5.2);
      const ringScale = 3.6 + pulse * 2.4;
      this.waypointBeacon.outerRing.scale.setScalar(ringScale);
      this.waypointBeacon.outerMat.opacity = 0.92 - pulse * 0.45;
      this.waypointBeacon.innerRing.rotation.z = this.elapsed * 1.4;
      const strobeOn = (this.elapsed % 0.85) < 0.22;
      this.waypointBeacon.flareMat.opacity = strobeOn ? 0.96 : 0.35;
      const fScale = strobeOn ? 8.4 : 4.8;
      this.waypointBeacon.flare.scale.set(fScale, fScale, 1);
      this.waypointBeacon.pillarMat.opacity = 0.42 + pulse * 0.36;
    }

    const wpn = WEAPONS[this.weaponIdx];
    let dangerClose = false;
    for (const f of aliveFriendlies) {
      if (Math.hypot(f.pos.x - this.aimTarget.x, f.pos.z - this.aimTarget.z) < wpn.radius + 7) {
        dangerClose = true;
        break;
      }
    }
    document.getElementById('danger-banner').classList.toggle('hidden-ui', !dangerClose);
  }

  _updateMissionPhases(dt, aliveFriendlies) {
    if (this.endlessMode) return;

    if (aliveFriendlies.length === 0 && (!this.heli || this.heli.state !== 'DEPART')) {
      this._endMission(false, 'All Alpha Team operators were lost in action.');
      return;
    }

    const avgPos = new THREE.Vector2(0, 0);
    for (const f of aliveFriendlies) { avgPos.x += f.pos.x; avgPos.y += f.pos.z; }
    if (aliveFriendlies.length > 0) avgPos.divideScalar(aliveFriendlies.length);

    if (this.phase === 1) {
      const goal = activeMap.waypoints.PHASE1;
      const dist = avgPos.distanceTo(goal);
      const total = activeMap.waypoints.START.distanceTo(goal);
      const pct = THREE.MathUtils.clamp((1 - dist / Math.max(1, total)) * 33, 0, 33);
      document.getElementById('hud-progress-bar').style.width = `${pct.toFixed(0)}%`;

      if (dist < 14) {
        this.phase = 2;
        if (!this.manualWaypoint) {
          this._planSquadToTarget(activeMap.waypoints.PHASE2.x, activeMap.waypoints.PHASE2.y, true);
        }
        this._addRadio('ALPHA 1-1', 'Objective Alpha reached! Pushing toward Compound Bravo. Keep eyes on the flanks.');
        this._spawnEnemySquad(activeMap.waypoints.PHASE2.x + 18, activeMap.waypoints.PHASE2.y + 12, 4, true);
        this._updateMissionHUD();
      }
    } else if (this.phase === 2) {
      const goal = activeMap.waypoints.PHASE2;
      const dist = avgPos.distanceTo(goal);
      const total = activeMap.waypoints.PHASE1.distanceTo(goal);
      const pct = 33 + THREE.MathUtils.clamp((1 - dist / Math.max(1, total)) * 33, 0, 33);
      document.getElementById('hud-progress-bar').style.width = `${pct.toFixed(0)}%`;

      if (dist < 14) {
        this.phase = 3;
        if (!this.manualWaypoint) {
          this._planSquadToTarget(activeMap.waypoints.LZ.x, activeMap.waypoints.LZ.y, true);
        }
        this._addRadio('ALPHA 1-1', 'Compound clear! Moving to Extraction LZ. Requesting Dustoff 2-1 immediately!');
        this._spawnVehicle('technical');
        this._updateMissionHUD();
      }
    } else if (this.phase === 3) {
      const lz = activeMap.waypoints.LZ;
      const dist = avgPos.distanceTo(lz);
      const total = activeMap.waypoints.PHASE2.distanceTo(lz);
      const pct = 66 + THREE.MathUtils.clamp((1 - dist / Math.max(1, total)) * 34, 0, 34);
      document.getElementById('hud-progress-bar').style.width = `${pct.toFixed(0)}%`;

      if (dist < 18 && !this.heli) {
        this._spawnExtractionHeli();
      }
    }
  }

  _updateFriendlies(dt) {
    const t = this.elapsed;
    for (const f of this.friendlies) {
      if (f.boarded) continue;
      if (!f.alive) {
        this._updateDeadSoldier(f, dt);
        continue;
      }

      // Stress decay & physical panic countdown
      f.stress = Math.max(0, f.stress - dt * 0.22);
      if (f.panicTimer > 0) {
        f.panicTimer -= dt;
        if (f.panicTimer <= 0) f.panicState = 'NORMAL';
      }

      const cycle = (t + f.strobeOffset) % 1.08;
      const on = cycle < 0.11;
      if (f.model.strobeMat) {
        f.model.strobeMat.color.setHex(on ? 0xffffff : 0x555555);
      }
      if (f.model.strobeSprite) {
        f.model.strobeSprite.material.opacity = on ? 0.96 : 0.0;
      }

      let nearestEnemy = null;
      let minD = 56;
      for (const e of this.enemies) {
        if (!e.alive) continue;
        const d = f.pos.distanceTo(e.pos);
        if (d < minD) { minD = d; nearestEnemy = e; }
      }

      let targetX = f.pos.x;
      let targetZ = f.pos.z;
      let moving = false;

      if (f.panicState === 'PRONE_COVER' || f.panicState === 'FLINCH' || f.panicState === 'CROUCH_PINNED') {
        moving = false;
        this._resolveBuildingCollision(f.pos, 1.2);
        f.pos.y = getTerrainHeight(f.pos.x, f.pos.z);
      } else if (f.panicState === 'FLEE') {
        // Tactical break-contact dash away from danger-close threat
        moving = true;
        this._moveSoldierWithAvoidance(f, f.panicDir.x, f.panicDir.y, f.speed * 1.38 * dt);
        f.walkPhase += dt * 14.5;
      } else if (this.heli && this.heli.state === 'BOARDING') {
        targetX = this.heli.lzPos.x;
        targetZ = this.heli.lzPos.z;
        moving = true;
        if (Math.hypot(f.pos.x - targetX, f.pos.z - targetZ) < 4.5) {
          f.boarded = true;
          f.model.root.visible = false;
          continue;
        }
      } else if (f.route && f.routeIdx < f.route.length) {
        let wp = f.route[f.routeIdx];
        let dWp = Math.hypot(wp.x - f.pos.x, wp.y - f.pos.z);
        while (dWp < 2.8 && f.routeIdx < f.route.length - 1) {
          f.routeIdx++;
          wp = f.route[f.routeIdx];
          dWp = Math.hypot(wp.x - f.pos.x, wp.y - f.pos.z);
        }
        targetX = wp.x;
        targetZ = wp.y;
        const holdEnemyDist = this.manualWaypoint ? 12 : 20;
        if (dWp > 1.8 && (!nearestEnemy || minD > holdEnemyDist)) {
          moving = true;
        }
      }

      if (moving && f.panicState === 'NORMAL') {
        const dx = targetX - f.pos.x;
        const dz = targetZ - f.pos.z;
        this._moveSoldierWithAvoidance(f, dx, dz, f.speed * dt);
        f.walkPhase += dt * 9.5;

        // Stuck detector: re-plan A* route if <1.2m progress over 1.5s
        f.stuckTimer = (f.stuckTimer || 0) + dt;
        if (!f.stuckCheckPos) f.stuckCheckPos = new THREE.Vector2(f.pos.x, f.pos.z);
        if (f.stuckTimer >= 1.5) {
          const moved = Math.hypot(f.pos.x - f.stuckCheckPos.x, f.pos.z - f.stuckCheckPos.y);
          if (moved < 1.2) {
            if (this.heli && this.heli.state === 'BOARDING') {
              this._planFriendlyRoute(f, this.heli.lzPos.x, this.heli.lzPos.z, false);
            } else if (this.manualWaypoint) {
              this._planFriendlyRoute(f, this.manualWaypoint.x, this.manualWaypoint.z, true);
            } else {
              const obj = this._getActiveObjectiveTarget();
              if (obj) this._planFriendlyRoute(f, obj.x, obj.y, true);
            }
          }
          f.stuckTimer = 0;
          f.stuckCheckPos.set(f.pos.x, f.pos.z);
        }
      } else {
        f.stuckTimer = 0;
        if (f.stuckCheckPos) f.stuckCheckPos.set(f.pos.x, f.pos.z);
      }

      // Suppressed or diving friendlies don't fire until they recover composure
      f.fireCooldown -= dt;
      if (nearestEnemy && (f.panicState === 'NORMAL' || f.panicState === 'CROUCH_PINNED')) {
        const dx = nearestEnemy.pos.x - f.pos.x;
        const dz = nearestEnemy.pos.z - f.pos.z;
        if (!moving) f.yaw = Math.atan2(dx, dz);
        if (f.fireCooldown <= 0) {
          f.fireCooldown = (f.panicState === 'CROUCH_PINNED' ? 1.45 : 0.75) + Math.random() * 0.7;
          f.flashTimer = 0.08;
          this._spawnSmallArmsTracer(f.pos, nearestEnemy.pos);
          if (Math.random() < (f.panicState === 'CROUCH_PINNED' ? 0.25 : 0.42)) {
            nearestEnemy.hp -= 24;
            if (nearestEnemy.hp <= 0) this._killSoldier(nearestEnemy, f.pos, 18);
          }
        }
      }

      this._animateSoldier(f, moving, dt);
    }

    // Auto-resume primary mission objective once Alpha Team reaches a manual waypoint
    if (this.manualWaypoint) {
      const activeSquad = this.friendlies.filter((u) => u.alive && !u.boarded);
      if (activeSquad.length > 0) {
        let cx = 0, cz = 0;
        let allClose = true;
        for (const u of activeSquad) {
          cx += u.pos.x;
          cz += u.pos.z;
          if (Math.hypot(u.pos.x - this.manualWaypoint.x, u.pos.z - this.manualWaypoint.z) > 10.5) {
            allClose = false;
          }
        }
        cx /= activeSquad.length;
        cz /= activeSquad.length;
        const avgDist = Math.hypot(cx - this.manualWaypoint.x, cz - this.manualWaypoint.z);
        if (avgDist < 7.5 || allClose) {
          this._clearSquadWaypoint(true);
        }
      }
    }
  }

  _updateEnemies(dt) {
    const aliveFriendlies = this.friendlies.filter((f) => f.alive && !f.boarded);
    const fallbackPoint = new THREE.Vector3(activeMap.waypoints.PHASE1.x, 0, activeMap.waypoints.PHASE1.y);

    for (const e of this.enemies) {
      if (!e.alive) {
        this._updateDeadSoldier(e, dt);
        continue;
      }

      // Stress decay & physical panic countdown
      e.stress = Math.max(0, e.stress - dt * 0.16);
      if (e.panicTimer > 0) {
        e.panicTimer -= dt;
        if (e.panicTimer <= 0) e.panicState = 'NORMAL';
      }

      if (e.panicState === 'PRONE_COVER' || e.panicState === 'FLINCH' || e.panicState === 'CROUCH_PINNED') {
        this._resolveBuildingCollision(e.pos, 1.2);
        e.pos.y = getTerrainHeight(e.pos.x, e.pos.z);
        this._animateSoldier(e, false, dt);
        continue;
      }

      if (e.panicState === 'FLEE') {
        // Erratic panic scatter sprint away from the blast
        const wobble = Math.sin(this.elapsed * 5.2 + e.walkPhase * 0.2) * 0.35;
        const fx = e.panicDir.x * Math.cos(wobble) - e.panicDir.y * Math.sin(wobble);
        const fz = e.panicDir.x * Math.sin(wobble) + e.panicDir.y * Math.cos(wobble);
        this._moveSoldierWithAvoidance(e, fx, fz, e.speed * 1.48 * dt);
        e.walkPhase += dt * 15.5;
        this._animateSoldier(e, true, dt);
        continue;
      }

      let target = null;
      let targetPos = null;
      let minD = Infinity;
      for (const f of aliveFriendlies) {
        const d = e.pos.distanceTo(f.pos);
        if (d < minD) { minD = d; target = f; targetPos = f.pos; }
      }

      if (!targetPos) {
        if (!this.endlessMode) continue;
        targetPos = fallbackPoint;
        minD = Math.hypot(targetPos.x - e.pos.x, targetPos.z - e.pos.z);
      }

      const dx = targetPos.x - e.pos.x;
      const dz = targetPos.z - e.pos.z;

      const engageRange = target ? (e.role === 'rpg' ? 48 : 34) : 14;
      let moving = false;
      if (minD > engageRange) {
        moving = true;
        this._moveSoldierWithAvoidance(e, dx, dz, e.speed * dt);
        e.walkPhase += dt * 8.5;
      } else {
        e.yaw = Math.atan2(dx, dz);
        this._resolveBuildingCollision(e.pos, 1.2);
        e.pos.y = getTerrainHeight(e.pos.x, e.pos.z);
      }

      e.fireCooldown -= dt;
      if (target && minD < engageRange + 16 && e.fireCooldown <= 0) {
        e.fireCooldown = e.role === 'rpg' ? 4.2 + Math.random() * 1.8 : 1.15 + Math.random() * 1.1;
        e.flashTimer = e.role === 'rpg' ? 0.16 : 0.08;
        this._spawnSmallArmsTracer(e.pos, target.pos, e.role === 'rpg');
        if (Math.random() < (e.role === 'rpg' ? 0.22 : 0.16)) {
          target.hp -= e.role === 'rpg' ? 22 : 9;
          if (target.hp <= 0) {
            this._killSoldier(target, e.pos, e.role === 'rpg' ? 75 : 22);
            this._addRadio('ALPHA 1-1', `Man down! ${target.callsign} is hit! Spectre, we need fire support!`);
            this._updateSquadHUD();
          }
        }
      }

      this._animateSoldier(e, moving, dt);
    }
  }

  _applyThreatStimulus(origin, effectRadius, maxDamage, isGunshipBlast = true) {
    // Scariness combines proximity to the blast zone and the damage potential avoided
    const shockRadius = isGunshipBlast ? effectRadius * 2.55 + 11 : effectRadius * 2.0 + 5;
    let panickedHostiles = 0;
    let alphaHitDeck = false;

    const processUnit = (u) => {
      if (!u.alive || u.boarded) return;
      const dx = u.pos.x - origin.x;
      const dz = u.pos.z - origin.z;
      const d = Math.hypot(dx, dz);
      if (d > shockRadius) return;

      const prox = 1 - d / shockRadius;
      const avoidedDamagePot = maxDamage * Math.pow(prox, 1.15);
      let scariness = prox * 0.62 + Math.min(1.0, avoidedDamagePot / 135) * 0.72;

      // Slight cover dampening if a building stands between the unit and the blast
      const midX = (u.pos.x + origin.x) * 0.5;
      const midZ = (u.pos.z + origin.z) * 0.5;
      if (this._isBlockedByBuilding(midX, midZ, 0.4)) {
        scariness *= 0.68;
      }

      u.stress = Math.min(1.6, u.stress + scariness * 0.85);
      const effectiveThreat = Math.max(scariness, u.stress * 0.72);

      const awayLen = d > 0.01 ? d : 1;
      const awayX = dx / awayLen;
      const awayZ = dz / awayLen;

      if (effectiveThreat > u.bravery) {
        // Threshold exceeded -> full physical panic reaction!
        const excess = effectiveThreat - u.bravery;
        u.panicDir.set(awayX, awayZ);

        if (isGunshipBlast && (excess > 0.28 || d < effectRadius * 1.35)) {
          // Massive near-miss -> immediately dive prone / hit the dirt
          u.panicState = 'PRONE_COVER';
          u.panicTimer = 2.4 + Math.random() * 1.9;
          u.yaw = Math.atan2(awayX, awayZ);
          if (u.isFriendly) alphaHitDeck = true;
        } else if (!u.isFriendly && Math.random() < 0.68) {
          // Hostile breaks morale and sprints away wildly
          u.panicState = 'FLEE';
          u.panicTimer = 3.2 + Math.random() * 2.4;
        } else if (u.isFriendly && isGunshipBlast && d < effectRadius * 1.7) {
          // Alpha Team breaks contact / scrambles away from danger-close ordnance
          u.panicState = 'FLEE';
          u.panicTimer = 1.6 + Math.random() * 1.0;
          alphaHitDeck = true;
        } else {
          // Pinned down / hunkered in crouch
          u.panicState = 'CROUCH_PINNED';
          u.panicTimer = 2.1 + Math.random() * 1.6;
        }

        if (!u.isFriendly) panickedHostiles++;
      } else if (scariness > 0.24 && u.panicState === 'NORMAL') {
        // Sub-threshold shock -> sharp physical flinch & duck
        u.panicState = 'FLINCH';
        u.panicTimer = 0.55 + Math.random() * 0.4;
      }
    };

    for (const f of this.friendlies) processUnit(f);
    for (const e of this.enemies) processUnit(e);

    if (alphaHitDeck && isGunshipBlast && this.elapsed - this.lastDangerRadioTime > 7.5) {
      this.lastDangerRadioTime = this.elapsed;
      this._addRadio('ALPHA 1-1', 'WHOA! Hitting the dirt — that ordnance was right on top of us!');
    }

    if (panickedHostiles >= 3 && isGunshipBlast) {
      this.arcade.awardBonus(origin, 'PANIC SCATTER!', 75, 1);
    }
  }

  _updateVehiclePhysics(v, dt) {
    if (v.physSleeping) return;

    // Integrate linear velocity & gravity
    v.vel.y -= 19.5 * dt;
    v.pos.addScaledVector(v.vel, dt);
    v.vel.multiplyScalar(Math.max(0, 1 - dt * 0.35));

    // Integrate 3D angular tumble
    v.pitch += v.angVel.x * dt;
    v.yaw += v.angVel.y * dt;
    v.roll += v.angVel.z * dt;
    v.angVel.multiplyScalar(Math.max(0, 1 - dt * 1.15));

    // Bounce off buildings (no clipping through walls!)
    const hitWall = this._resolveBuildingCollision(v.pos, v.halfW + 0.6, v.vel, v.pos.y);
    if (hitWall) {
      v.angVel.y += (Math.random() - 0.5) * 3.5;
      v.angVel.z += (Math.random() - 0.5) * 2.8;
    }

    // Compute lowest local corner of the rotated vehicle box so flipped/tilted wrecks sit flush on terrain
    const euler = new THREE.Euler(v.pitch, v.yaw, v.roll, 'YXZ');
    const q = new THREE.Quaternion().setFromEuler(euler);
    const corner = new THREE.Vector3();
    let minLocalY = Infinity;
    for (const sx of [-v.halfW, v.halfW]) {
      for (const sy of [0, v.height]) {
        for (const sz of [-v.halfL, v.halfL]) {
          corner.set(sx, sy, sz).applyQuaternion(q);
          if (corner.y < minLocalY) minLocalY = corner.y;
        }
      }
    }

    const gy = getTerrainHeight(v.pos.x, v.pos.z);
    const lowestWorldY = v.pos.y + minLocalY;
    if (lowestWorldY <= gy) {
      v.pos.y += gy - lowestWorldY;
      if (v.vel.y < -2.2) {
        v.vel.y = -v.vel.y * 0.34;
        v.angVel.x += (Math.random() - 0.5) * 1.8;
        v.angVel.z += (Math.random() - 0.5) * 1.8;
      } else {
        v.vel.y = 0;
      }
      // Ground sliding friction
      v.vel.x *= Math.max(0, 1 - dt * 5.2);
      v.vel.z *= Math.max(0, 1 - dt * 5.2);
      v.angVel.multiplyScalar(Math.max(0, 1 - dt * 4.8));

      // Gently settle onto nearest stable 90-degree face (wheels, side, or roof)
      const snapRoll = Math.round(v.roll / (Math.PI * 0.5)) * (Math.PI * 0.5);
      const snapPitch = Math.round(v.pitch / Math.PI) * Math.PI;
      v.roll = THREE.MathUtils.lerp(v.roll, snapRoll, dt * 4.5);
      v.pitch = THREE.MathUtils.lerp(v.pitch, snapPitch, dt * 4.5);

      if (v.vel.lengthSq() < 0.08 && v.angVel.lengthSq() < 0.06 && Math.abs(v.roll - snapRoll) < 0.03) {
        v.vel.set(0, 0, 0);
        v.angVel.set(0, 0, 0);
        v.roll = snapRoll;
        v.pitch = snapPitch;
        v.physSleeping = true;
      }
    }

    v.model.root.position.copy(v.pos);
    v.model.root.rotation.set(v.pitch, v.yaw, v.roll, 'YXZ');
  }

  _applyBlastToVehicle(v, blastPos, wpn, isKillBlow = false) {
    const dx = v.pos.x - blastPos.x;
    const dz = v.pos.z - blastPos.z;
    const dist = Math.hypot(dx, dz);
    const reach = wpn.radius * 1.55 + 4.0;
    if (dist > reach) return false;

    const falloff = Math.max(0.18, 1 - dist / reach);
    const awayX = dist > 0.1 ? dx / dist : (Math.random() - 0.5);
    const awayZ = dist > 0.1 ? dz / dist : (Math.random() - 0.5);

    if (v.alive && !isKillBlow) {
      // Near-miss shock rocks an intact vehicle on its suspension
      const rock = (wpn.damage / 180) * falloff / v.mass;
      v.roll += (Math.random() < 0.5 ? 1 : -1) * Math.min(0.28, rock * 0.22);
      v.pitch += (Math.random() - 0.5) * Math.min(0.20, rock * 0.16);
      return false;
    }

    // Full 3D rigid-body launch / flip impulse (works on kill AND on already-destroyed wrecks!)
    const power = (wpn.id === 0 ? 22.0 : (wpn.id === 1 ? 11.5 : 4.2)) * falloff / v.mass;
    v.physSleeping = false;
    v.vel.x += awayX * power * (0.75 + Math.random() * 0.4);
    v.vel.z += awayZ * power * (0.75 + Math.random() * 0.4);
    v.vel.y += power * (0.58 + Math.random() * 0.35) + (isKillBlow ? 3.5 : 1.0);

    const spin = power * 0.32;
    v.angVel.x += (Math.random() - 0.5) * spin;
    v.angVel.y += (Math.random() - 0.5) * spin * 1.2;
    v.angVel.z += (awayX >= 0 ? -1 : 1) * (0.6 + Math.random() * 0.8) * spin;
    return power > 7.5;
  }

  _spawnVehicleDebris(origin, count = 4) {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xe8e8e8 });
      const mesh = new THREE.Mesh(this.assets.geo.box, mat);
      mesh.scale.set(0.45 + Math.random() * 0.7, 0.2 + Math.random() * 0.35, 0.5 + Math.random() * 0.8);
      mesh.position.set(origin.x, origin.y + 1.6, origin.z);
      this.fxGroup.add(mesh);
      const ang = Math.random() * Math.PI * 2;
      const spd = 6 + Math.random() * 14;
      this.debris.push({
        mesh,
        pos: mesh.position.clone(),
        vel: new THREE.Vector3(Math.cos(ang) * spd, 8 + Math.random() * 11, Math.sin(ang) * spd),
        angVel: new THREE.Vector3((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14),
        age: 0,
        maxAge: 9.0
      });
    }
  }

  _updateDebris(dt) {
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.age += dt;
      if (d.age >= d.maxAge) {
        this.fxGroup.remove(d.mesh);
        this.debris.splice(i, 1);
        continue;
      }
      d.vel.y -= 20 * dt;
      d.pos.addScaledVector(d.vel, dt);
      this._resolveBuildingCollision(d.pos, 0.45, d.vel, d.pos.y);
      const gy = getTerrainHeight(d.pos.x, d.pos.z) + 0.15;
      if (d.pos.y <= gy) {
        d.pos.y = gy;
        d.vel.y = Math.abs(d.vel.y) > 2 ? -d.vel.y * 0.35 : 0;
        d.vel.x *= Math.max(0, 1 - dt * 5);
        d.vel.z *= Math.max(0, 1 - dt * 5);
        d.angVel.multiplyScalar(Math.max(0, 1 - dt * 5));
      }
      d.mesh.position.copy(d.pos);
      d.mesh.rotation.x += d.angVel.x * dt;
      d.mesh.rotation.y += d.angVel.y * dt;
      d.mesh.rotation.z += d.angVel.z * dt;
      const cool = THREE.MathUtils.clamp(d.age / d.maxAge, 0, 1);
      const shade = THREE.MathUtils.lerp(0.95, 0.28, cool);
      d.mesh.material.color.setRGB(shade, shade, shade);
    }
  }

  _updateVehicles(dt) {
    const aliveFriendlies = this.friendlies.filter((f) => f.alive && !f.boarded);
    for (const v of this.vehicles) {
      if (!v.alive) {
        v.wreckAge += dt;
        v.smokeTimer -= dt;
        if (v.wreckAge < 22 && v.smokeTimer <= 0) {
          v.smokeTimer = 0.45;
          this._spawnSmokePuff(v.pos.x, v.pos.y + 1.8, v.pos.z, 3.2, 5.5);
        }
        this._updateVehiclePhysics(v, dt);
        continue;
      }

      // Smoothly damp suspension rock back to level while driving
      v.pitch = THREE.MathUtils.lerp(v.pitch, 0, dt * 5.0);
      v.roll = THREE.MathUtils.lerp(v.roll, 0, dt * 5.0);
      let steerAngle = 0;
      let isMoving = false;

      if (v.state === 'DRIVING' && v.pathIdx < v.path.length) {
        const wp = v.path[v.pathIdx];
        const dx = wp.x - v.pos.x;
        const dz = wp.y - v.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 4.5) {
          v.pathIdx++;
          if (v.pathIdx >= v.path.length) {
            v.state = 'ENGAGING';
            if (v.type === 'cargo' && !v.dismounted) {
              v.dismounted = true;
              if (v.model.troopGroup) v.model.troopGroup.visible = false;
              this._spawnEnemySquad(v.pos.x - 4, v.pos.z - 4, 5, true);
              this._addRadio('ALPHA 1-1', 'Hostile infantry dismounting from cargo truck!');
            }
          }
        } else {
          isMoving = true;
          const targetYaw = Math.atan2(dx, dz);
          let diff = targetYaw - v.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          steerAngle = THREE.MathUtils.clamp(diff * 1.15, -0.52, 0.52);
          v.yaw += diff * Math.min(1, dt * 4.5);

          v.pos.x += Math.sin(v.yaw) * v.speed * dt;
          v.pos.z += Math.cos(v.yaw) * v.speed * dt;
          this._resolveBuildingCollision(v.pos, v.halfW + 0.8);
          v.pos.y = getTerrainHeight(v.pos.x, v.pos.z);

          for (const w of v.model.wheels) {
            w.rotation.x += v.speed * dt * 1.4;
          }
        }
      }

      // Articulated front wheel steering, sprung chassis heave/roll & whip antenna sway
      if (v.model.frontSteerPivots) {
        for (const p of v.model.frontSteerPivots) {
          p.rotation.y = THREE.MathUtils.lerp(p.rotation.y, steerAngle, Math.min(1, dt * 8));
        }
      }
      if (v.model.chassis) {
        const driveBump = isMoving ? Math.sin(this.elapsed * 13.5 + v.pos.x * 0.25) * 0.045 : Math.sin(this.elapsed * 26) * 0.006;
        const turnRoll = -steerAngle * (isMoving ? 0.14 : 0);
        const recoilPitch = (v.recoilKick || 0) * -0.05;
        v.model.chassis.position.y = THREE.MathUtils.lerp(v.model.chassis.position.y, driveBump, Math.min(1, dt * 14));
        v.model.chassis.rotation.z = THREE.MathUtils.lerp(v.model.chassis.rotation.z, turnRoll, Math.min(1, dt * 8));
        v.model.chassis.rotation.x = THREE.MathUtils.lerp(v.model.chassis.rotation.x, recoilPitch, Math.min(1, dt * 16));
      }
      if (v.model.antennaPivot) {
        const antBack = isMoving ? -0.28 - Math.sin(this.elapsed * 9.5) * 0.08 : -0.05 + Math.sin(this.elapsed * 3.2) * 0.03;
        v.model.antennaPivot.rotation.x = THREE.MathUtils.lerp(v.model.antennaPivot.rotation.x, antBack, Math.min(1, dt * 8));
        v.model.antennaPivot.rotation.z = THREE.MathUtils.lerp(v.model.antennaPivot.rotation.z, -steerAngle * 0.45, Math.min(1, dt * 8));
      }

      // Cargo truck articulated tailgate drop & rear canvas flap lift on troop dismount
      if (v.type === 'cargo') {
        const targetGate = v.dismounted ? -1.48 : 0;
        const targetFlap = v.dismounted ? 1.25 : (isMoving ? 0.12 + Math.sin(this.elapsed * 11) * 0.06 : 0.04);
        if (v.model.tailgate) {
          v.model.tailgate.rotation.x = THREE.MathUtils.lerp(v.model.tailgate.rotation.x, targetGate, Math.min(1, dt * 4.5));
        }
        if (v.model.canvasFlap) {
          v.model.canvasFlap.rotation.x = THREE.MathUtils.lerp(v.model.canvasFlap.rotation.x, targetFlap, Math.min(1, dt * 4.5));
        }
      }

      v.model.root.position.copy(v.pos);
      v.model.root.rotation.set(v.pitch, v.yaw, v.roll, 'YXZ');

      v.recoilKick = Math.max(0, (v.recoilKick || 0) - dt * 6.5);

      if (v.type === 'technical' && v.model.turret && aliveFriendlies.length > 0) {
        const target = aliveFriendlies[0];
        const dx = target.pos.x - v.pos.x;
        const dy = (target.pos.y + 1.0) - (v.pos.y + 2.4);
        const dz = target.pos.z - v.pos.z;
        const d = Math.hypot(dx, dz);
        const worldAim = Math.atan2(dx, dz);
        let relYaw = worldAim - v.yaw;
        while (relYaw > Math.PI) relYaw -= Math.PI * 2;
        while (relYaw < -Math.PI) relYaw += Math.PI * 2;
        v.model.turret.rotation.y = THREE.MathUtils.lerp(v.model.turret.rotation.y, relYaw, Math.min(1, dt * 6));

        const aimPitch = THREE.MathUtils.clamp(-Math.atan2(dy, Math.max(6, d)), -0.42, 0.28);
        if (v.model.gunPitch) {
          v.model.gunPitch.rotation.x = THREE.MathUtils.lerp(v.model.gunPitch.rotation.x, aimPitch, Math.min(1, dt * 8));
        }
        if (v.model.gunRecoil) {
          v.model.gunRecoil.position.z = -v.recoilKick * 0.16;
        }
        if (v.model.gunner) {
          v.model.gunner.torso.rotation.x = THREE.MathUtils.lerp(v.model.gunner.torso.rotation.x, 0.12 - aimPitch * 0.35 - v.recoilKick * 0.10, Math.min(1, dt * 10));
          v.model.gunner.head.rotation.x = aimPitch * 0.6;
        }

        v.fireCooldown -= dt;
        if (d < 78 && v.fireCooldown <= 0) {
          v.fireCooldown = 1.65 + Math.random() * 1.0;
          v.flashTimer = 0.14;
          v.recoilKick = 1.0;
          this._spawnSmallArmsTracer(
            new THREE.Vector3(v.pos.x, v.pos.y + 2.4, v.pos.z),
            target.pos,
            true
          );
          if (Math.random() < 0.24) {
            target.hp -= 14;
            if (target.hp <= 0) {
              this._killSoldier(target, v.pos, 32);
              this._updateSquadHUD();
            }
          }
        }
      }

      if (v.model.muzzleFlash) {
        v.flashTimer = Math.max(0, v.flashTimer - dt);
        v.model.muzzleFlash.material.opacity = v.flashTimer > 0 ? 0.95 : 0;
      }
    }
  }

  _updateHeli(dt) {
    if (!this.heli) return;
    const h = this.heli;
    h.model.mainRotor.rotation.y += dt * 26;
    h.model.tailRotor.rotation.x += dt * 38;

    const strobeOn = (this.elapsed % 0.95) < 0.12;
    h.model.strobeSprite.material.opacity = strobeOn ? 0.95 : 0;

    let targetPitch = 0;
    let targetDoorZ = 0.22; // Closed
    let targetStabPitch = 0.08;
    let targetConing = -0.05; // Blades flexed gently upward under lift
    let targetGearFlex = 0;

    if (h.state === 'APPROACH') {
      const toLZ = h.lzPos.clone().sub(h.pos);
      const horizDist = Math.hypot(toLZ.x, toLZ.z);
      if (horizDist > 4) {
        h.yaw = Math.atan2(toLZ.x, toLZ.z);
        const spd = Math.min(24, Math.max(6, horizDist * 0.55));
        h.pos.x += (toLZ.x / horizDist) * spd * dt;
        h.pos.z += (toLZ.z / horizDist) * spd * dt;
        const desiredY = h.lzPos.y + Math.min(58, horizDist * 0.42 + 6);
        h.pos.y = THREE.MathUtils.lerp(h.pos.y, desiredY, dt * 1.8);
        // Nose pitches slightly down in cruise, flares nose-up during deceleration onto LZ
        targetPitch = horizDist < 42 ? -0.14 : 0.12;
        targetStabPitch = horizDist < 38 ? 0.48 : 0.12;
        targetDoorZ = horizDist < 28 ? -1.52 : 0.22;
      } else {
        h.pos.y = THREE.MathUtils.lerp(h.pos.y, h.lzPos.y, dt * 1.6);
        targetPitch = -0.06;
        targetStabPitch = 0.56;
        targetDoorZ = -1.62;
        if (Math.abs(h.pos.y - h.lzPos.y) < 0.45) {
          h.pos.y = h.lzPos.y;
          h.state = 'BOARDING';
          this._addRadio('DUSTOFF 2-1', 'Wheels down on the LZ! Alpha Team, get aboard now!');
        }
      }
    } else if (h.state === 'BOARDING') {
      targetPitch = 0;
      targetStabPitch = 0.58;
      targetDoorZ = -1.65; // Sliding cabin doors wide open
      targetConing = -0.015; // Relaxed lift load on the ground
      targetGearFlex = 0.16; // Trailing-arm oleos compressed under weight
      const remaining = this.friendlies.filter((f) => f.alive && !f.boarded).length;
      h.boardTimer += dt;
      if (remaining === 0 || h.boardTimer > 12) {
        for (const f of this.friendlies) {
          if (f.alive) { f.boarded = true; f.model.root.visible = false; }
        }
        h.state = 'DEPART';
        this._addRadio('DUSTOFF 2-1', 'Alpha Team is aboard! Lifting off — awesome cover, Spectre!');
      }
    } else if (h.state === 'DEPART') {
      targetPitch = 0.20; // Aggressive nose-down acceleration climb
      targetStabPitch = 0.06;
      targetDoorZ = 0.22; // Slide doors shut on climb-out
      targetConing = -0.075; // High lift blade coning
      h.pos.y += dt * 14;
      h.pos.x += Math.sin(h.yaw) * dt * 26;
      h.pos.z += Math.cos(h.yaw) * dt * 26;
      if (h.pos.y > h.lzPos.y + 42) {
        this.entityGroup.remove(h.model.root);
        this.heli = null;
        if (!this.endlessMode) {
          this._endMission(true, 'Alpha Team successfully extracted aboard Dustoff 2-1.');
        }
        return;
      }
    }

    h.pitch = THREE.MathUtils.lerp(h.pitch || 0, targetPitch, Math.min(1, dt * 3.0));
    const hoverRoll = h.state === 'BOARDING' ? 0 : Math.sin(this.elapsed * 1.4) * 0.04;

    h.model.root.position.copy(h.pos);
    h.model.root.rotation.set(h.pitch, h.yaw, hoverRoll, 'YXZ');

    // Drive UH-60 articulated doors, stabilator, blade coning, chin FLIR, door guns & landing gear
    if (h.model.leftDoor && h.model.rightDoor) {
      h.model.leftDoor.position.z = THREE.MathUtils.lerp(h.model.leftDoor.position.z, targetDoorZ, Math.min(1, dt * 3.2));
      h.model.rightDoor.position.z = THREE.MathUtils.lerp(h.model.rightDoor.position.z, targetDoorZ, Math.min(1, dt * 3.2));
    }
    if (h.model.stabilator) {
      h.model.stabilator.rotation.x = THREE.MathUtils.lerp(h.model.stabilator.rotation.x, targetStabPitch, Math.min(1, dt * 2.8));
    }
    if (h.model.mainBlades) {
      for (const b of h.model.mainBlades) {
        b.rotation.x = THREE.MathUtils.lerp(b.rotation.x, targetConing, Math.min(1, dt * 4.0));
      }
    }
    if (h.model.flirTurret) {
      h.model.flirTurret.rotation.y = Math.sin(this.elapsed * 0.9) * 0.75;
    }
    if (h.model.doorGuns) {
      for (const dg of h.model.doorGuns) {
        dg.pivot.rotation.y = Math.sin(this.elapsed * 1.3 + dg.side) * 0.42;
        dg.pivot.rotation.z = dg.side * (-0.18 + Math.sin(this.elapsed * 0.8) * 0.08);
      }
    }
    if (h.model.landingGear) {
      for (const lg of h.model.landingGear) {
        lg.group.rotation.z = THREE.MathUtils.lerp(lg.group.rotation.z, lg.side * targetGearFlex, Math.min(1, dt * 6));
      }
    }
  }

  _animateSoldier(u, moving, dt) {
    const m = u.model;
    m.root.position.copy(u.pos);
    m.root.rotation.y = u.yaw;

    const lerpRate = Math.min(1, dt * 11);
    const defaultArmX = u.role === 'rpg' ? -1.45 : -1.08;
    const defaultLeftArmX = u.role === 'rpg' ? -1.35 : -1.05;
    const recoil = u.flashTimer > 0 ? Math.min(1, u.flashTimer / 0.08) : 0;

    let targetLElbow = -0.45;
    let targetRElbow = -0.55;
    let targetLAnkle = 0;
    let targetRAnkle = 0;
    let targetHeadX = 0;
    let targetHeadY = 0;
    let targetTorsoY = 0;

    if (u.panicState === 'PRONE_COVER') {
      // Hit the dirt: drop flat onto terrain with elbows bent shielding head
      m.root.rotation.x = THREE.MathUtils.lerp(m.root.rotation.x, 1.38, lerpRate);
      m.root.rotation.z = THREE.MathUtils.lerp(m.root.rotation.z, 0, lerpRate);
      m.pelvis.position.y = THREE.MathUtils.lerp(m.pelvis.position.y, 0.34, lerpRate);
      m.torso.rotation.x = THREE.MathUtils.lerp(m.torso.rotation.x, -0.2, lerpRate);
      m.leftLeg.hip.rotation.x = THREE.MathUtils.lerp(m.leftLeg.hip.rotation.x, 0.15, lerpRate);
      m.rightLeg.hip.rotation.x = THREE.MathUtils.lerp(m.rightLeg.hip.rotation.x, -0.1, lerpRate);
      m.leftLeg.knee.rotation.x = THREE.MathUtils.lerp(m.leftLeg.knee.rotation.x, 0.35, lerpRate);
      m.rightLeg.knee.rotation.x = THREE.MathUtils.lerp(m.rightLeg.knee.rotation.x, 0.35, lerpRate);
      m.leftArm.shoulder.rotation.x = THREE.MathUtils.lerp(m.leftArm.shoulder.rotation.x, -2.55, lerpRate);
      m.rightArm.shoulder.rotation.x = THREE.MathUtils.lerp(m.rightArm.shoulder.rotation.x, -2.45, lerpRate);
      targetLElbow = -1.35;
      targetRElbow = -1.30;
      targetLAnkle = 0.55;
      targetRAnkle = 0.55;
      targetHeadX = -0.35;
    } else if (u.panicState === 'FLEE') {
      // Wild panicked sprint: deep forward lean, frantic stride, raised arms on insurgents
      const sw = Math.sin(u.walkPhase);
      m.root.rotation.x = THREE.MathUtils.lerp(m.root.rotation.x, 0, lerpRate);
      m.root.rotation.z = THREE.MathUtils.lerp(m.root.rotation.z, sw * 0.14, lerpRate);
      m.torso.rotation.x = THREE.MathUtils.lerp(m.torso.rotation.x, u.isFriendly ? 0.44 : 0.34, lerpRate);
      targetTorsoY = -sw * 0.20;
      m.pelvis.position.y = 0.88 + Math.abs(Math.cos(u.walkPhase)) * 0.09;
      m.leftLeg.hip.rotation.x = sw * 0.92;
      m.rightLeg.hip.rotation.x = -sw * 0.92;
      m.leftLeg.knee.rotation.x = Math.max(0, -sw * 0.85);
      m.rightLeg.knee.rotation.x = Math.max(0, sw * 0.85);
      targetLAnkle = sw < 0 ? 0.42 : -0.18;
      targetRAnkle = sw > 0 ? 0.42 : -0.18;
      targetHeadX = -0.22;
      targetHeadY = Math.sin(this.elapsed * 6.5 + u.walkPhase * 0.1) * 0.42;
      if (!u.isFriendly) {
        // Hostile waving/flailing arms overhead in panic
        m.leftArm.shoulder.rotation.x = -2.45 + sw * 0.45;
        m.rightArm.shoulder.rotation.x = -2.35 - sw * 0.45;
        targetLElbow = -0.75 + Math.cos(u.walkPhase) * 0.35;
        targetRElbow = -0.75 - Math.cos(u.walkPhase) * 0.35;
      } else {
        // Friendly low tactical combat dash
        m.leftArm.shoulder.rotation.x = -1.25 + sw * 0.25;
        m.rightArm.shoulder.rotation.x = -1.25 - sw * 0.25;
        targetLElbow = -0.68;
        targetRElbow = -0.72;
      }
    } else if (u.panicState === 'CROUCH_PINNED') {
      // Deep crouch, hunched torso, suppressed behind cover
      m.root.rotation.x = THREE.MathUtils.lerp(m.root.rotation.x, 0, lerpRate);
      m.root.rotation.z = THREE.MathUtils.lerp(m.root.rotation.z, 0, lerpRate);
      m.pelvis.position.y = THREE.MathUtils.lerp(m.pelvis.position.y, 0.58, lerpRate);
      m.torso.rotation.x = THREE.MathUtils.lerp(m.torso.rotation.x, 0.48, lerpRate);
      m.leftLeg.hip.rotation.x = THREE.MathUtils.lerp(m.leftLeg.hip.rotation.x, -0.95, lerpRate);
      m.rightLeg.hip.rotation.x = THREE.MathUtils.lerp(m.rightLeg.hip.rotation.x, -0.75, lerpRate);
      m.leftLeg.knee.rotation.x = THREE.MathUtils.lerp(m.leftLeg.knee.rotation.x, 1.35, lerpRate);
      m.rightLeg.knee.rotation.x = THREE.MathUtils.lerp(m.rightLeg.knee.rotation.x, 1.25, lerpRate);
      m.leftArm.shoulder.rotation.x = THREE.MathUtils.lerp(m.leftArm.shoulder.rotation.x, -1.55, lerpRate);
      m.rightArm.shoulder.rotation.x = THREE.MathUtils.lerp(m.rightArm.shoulder.rotation.x, -1.55, lerpRate);
      targetLElbow = -0.85;
      targetRElbow = -0.90;
      targetLAnkle = -0.35;
      targetRAnkle = -0.30;
      targetHeadX = -0.32;
    } else if (u.panicState === 'FLINCH') {
      // Sudden shock duck & defensive brace
      m.root.rotation.x = THREE.MathUtils.lerp(m.root.rotation.x, 0, lerpRate);
      m.root.rotation.z = THREE.MathUtils.lerp(m.root.rotation.z, 0.16, lerpRate);
      m.pelvis.position.y = THREE.MathUtils.lerp(m.pelvis.position.y, 0.74, lerpRate);
      m.torso.rotation.x = THREE.MathUtils.lerp(m.torso.rotation.x, 0.52, lerpRate);
      m.leftLeg.hip.rotation.x = THREE.MathUtils.lerp(m.leftLeg.hip.rotation.x, -0.55, lerpRate);
      m.rightLeg.hip.rotation.x = THREE.MathUtils.lerp(m.rightLeg.hip.rotation.x, -0.45, lerpRate);
      m.leftLeg.knee.rotation.x = THREE.MathUtils.lerp(m.leftLeg.knee.rotation.x, 0.85, lerpRate);
      m.rightLeg.knee.rotation.x = THREE.MathUtils.lerp(m.rightLeg.knee.rotation.x, 0.75, lerpRate);
      m.leftArm.shoulder.rotation.x = THREE.MathUtils.lerp(m.leftArm.shoulder.rotation.x, -2.05, lerpRate);
      m.rightArm.shoulder.rotation.x = THREE.MathUtils.lerp(m.rightArm.shoulder.rotation.x, -1.95, lerpRate);
      targetLElbow = -1.25;
      targetRElbow = -1.20;
      targetHeadX = 0.25;
      targetHeadY = -0.35;
    } else {
      // Normal standing / walking combat posture with subtle breathing, head scan & recoil
      m.root.rotation.x = THREE.MathUtils.lerp(m.root.rotation.x, 0, lerpRate);
      m.root.rotation.z = THREE.MathUtils.lerp(m.root.rotation.z, 0, lerpRate);
      const breath = Math.sin(this.elapsed * 2.4 + (u.strobeOffset || u.bravery * 6)) * 0.025;
      m.torso.rotation.x = THREE.MathUtils.lerp(m.torso.rotation.x, (moving ? 0.12 : 0.03) + breath - recoil * 0.12, lerpRate);
      m.leftArm.shoulder.rotation.x = THREE.MathUtils.lerp(m.leftArm.shoulder.rotation.x, defaultLeftArmX - recoil * 0.18, lerpRate);
      m.rightArm.shoulder.rotation.x = THREE.MathUtils.lerp(m.rightArm.shoulder.rotation.x, defaultArmX - recoil * 0.22, lerpRate);

      if (moving) {
        const sw = Math.sin(u.walkPhase);
        m.leftLeg.hip.rotation.x = sw * 0.58;
        m.rightLeg.hip.rotation.x = -sw * 0.58;
        m.leftLeg.knee.rotation.x = Math.max(0, -sw * 0.48);
        m.rightLeg.knee.rotation.x = Math.max(0, sw * 0.48);
        targetLAnkle = sw < 0 ? 0.28 : -0.14;
        targetRAnkle = sw > 0 ? 0.28 : -0.14;
        targetTorsoY = -sw * 0.10;
        targetHeadY = Math.sin(this.elapsed * 1.4 + u.bravery * 9) * 0.18;
        m.pelvis.position.y = 0.96 + Math.abs(Math.cos(u.walkPhase)) * 0.05;
      } else {
        m.leftLeg.hip.rotation.x = THREE.MathUtils.lerp(m.leftLeg.hip.rotation.x, 0.14, dt * 8);
        m.rightLeg.hip.rotation.x = THREE.MathUtils.lerp(m.rightLeg.hip.rotation.x, -0.14, dt * 8);
        m.leftLeg.knee.rotation.x = THREE.MathUtils.lerp(m.leftLeg.knee.rotation.x, 0.06, dt * 8);
        m.rightLeg.knee.rotation.x = THREE.MathUtils.lerp(m.rightLeg.knee.rotation.x, 0.06, dt * 8);
        targetHeadY = Math.sin(this.elapsed * 1.1 + u.bravery * 12) * 0.12;
        m.pelvis.position.y = THREE.MathUtils.lerp(m.pelvis.position.y, 0.94, lerpRate);
      }
    }

    // Apply secondary joint articulations (elbows, ankles, head, torso twist, weapon recoil, antenna/scarf)
    m.torso.rotation.y = THREE.MathUtils.lerp(m.torso.rotation.y, targetTorsoY, lerpRate);
    m.leftArm.elbow.rotation.x = THREE.MathUtils.lerp(m.leftArm.elbow.rotation.x, targetLElbow, lerpRate);
    m.rightArm.elbow.rotation.x = THREE.MathUtils.lerp(m.rightArm.elbow.rotation.x, targetRElbow, lerpRate);
    if (m.leftLeg.ankle && m.rightLeg.ankle) {
      m.leftLeg.ankle.rotation.x = THREE.MathUtils.lerp(m.leftLeg.ankle.rotation.x, targetLAnkle, lerpRate);
      m.rightLeg.ankle.rotation.x = THREE.MathUtils.lerp(m.rightLeg.ankle.rotation.x, targetRAnkle, lerpRate);
    }
    if (m.headGroup) {
      m.headGroup.rotation.x = THREE.MathUtils.lerp(m.headGroup.rotation.x, targetHeadX - recoil * 0.08, lerpRate);
      m.headGroup.rotation.y = THREE.MathUtils.lerp(m.headGroup.rotation.y, targetHeadY, lerpRate);
    }
    if (m.weaponGroup) {
      m.weaponGroup.position.z = THREE.MathUtils.lerp(m.weaponGroup.position.z, 0.30 - recoil * 0.09, Math.min(1, dt * 22));
      m.weaponGroup.rotation.x = THREE.MathUtils.lerp(m.weaponGroup.rotation.x, -recoil * 0.18, Math.min(1, dt * 22));
    }
    if (m.antennaPivot) {
      const swayX = (moving ? -0.18 - Math.sin(u.walkPhase * 2) * 0.10 : Math.sin(this.elapsed * 2.8) * 0.04);
      const swayZ = moving ? Math.cos(u.walkPhase) * 0.12 : Math.cos(this.elapsed * 2.1) * 0.03;
      m.antennaPivot.rotation.x = THREE.MathUtils.lerp(m.antennaPivot.rotation.x, swayX, lerpRate);
      m.antennaPivot.rotation.z = THREE.MathUtils.lerp(m.antennaPivot.rotation.z, swayZ, lerpRate);
    }
    if (m.scarfTail) {
      const flutter = moving ? 0.45 + Math.sin(u.walkPhase * 2.2) * 0.24 : 0.08 + Math.sin(this.elapsed * 3.1) * 0.06;
      m.scarfTail.rotation.x = THREE.MathUtils.lerp(m.scarfTail.rotation.x, flutter, lerpRate);
    }

    u.flashTimer = Math.max(0, u.flashTimer - dt);
    u.model.muzzleFlash.material.opacity = u.flashTimer > 0 ? 0.92 : 0;
  }

  _applyRagdollImpulse(unit, blastOrigin, blastPower = 35, isPostDeath = false) {
    const away = unit.pos.clone().sub(blastOrigin);
    const horizDist = Math.hypot(away.x, away.z);
    away.y = 0;
    if (horizDist > 0.05) away.divideScalar(horizDist);
    else away.set(Math.cos(Math.random() * 6.28), 0, Math.sin(Math.random() * 6.28));

    const scale = THREE.MathUtils.clamp(blastPower / 65, 0.35, 3.2);
    const horizSpeed = (4.8 + Math.random() * 6.0) * scale;
    const upSpeed = (3.4 + Math.random() * 4.5) * scale + (isPostDeath ? 1.8 : 0);

    unit.vel.x += away.x * horizSpeed;
    unit.vel.y = Math.max(unit.vel.y + upSpeed, upSpeed * 0.85);
    unit.vel.z += away.z * horizSpeed;

    const r = unit.ragdoll;
    r.sleeping = false;
    r.wx += (Math.random() - 0.5) * 10 * scale + 3.2 * scale;
    r.wy += (Math.random() - 0.5) * 11 * scale;
    r.wz += (Math.random() - 0.5) * 10 * scale;

    // Whip articulated limbs, elbows, knees, head & torso outward from shockwave
    r.lLegVel += (Math.random() - 0.5) * 14 * scale;
    r.rLegVel += (Math.random() - 0.5) * 14 * scale;
    r.lKneeVel += (Math.random() - 0.3) * 16 * scale;
    r.rKneeVel += (Math.random() - 0.3) * 16 * scale;
    r.lArmVel += (Math.random() - 0.5) * 18 * scale;
    r.rArmVel += (Math.random() - 0.5) * 18 * scale;
    r.lElbowVel += (Math.random() - 0.5) * 20 * scale;
    r.rElbowVel += (Math.random() - 0.5) * 20 * scale;
    r.torsoVel += (Math.random() - 0.5) * 10 * scale;
    r.headPitchVel += (Math.random() - 0.5) * 14 * scale;
    r.headYawVel += (Math.random() - 0.5) * 14 * scale;

    if (isPostDeath && upSpeed > 7.5 && !r.wasLaunched) {
      r.wasLaunched = true;
      this.arcade.awardBonus(unit.pos, 'CORPSE LAUNCH!', 50, 1);
    }
  }

  _killSoldier(unit, blastOrigin, blastPower = 35) {
    if (!unit.alive) return;
    unit.alive = false;
    unit.deathAge = 0;
    unit.panicState = 'NORMAL';

    const r = unit.ragdoll;
    r.rx = unit.model.root.rotation.x;
    r.ry = unit.yaw;
    r.rz = unit.model.root.rotation.z;
    r.lLegHip = unit.model.leftLeg.hip.rotation.x;
    r.rLegHip = unit.model.rightLeg.hip.rotation.x;
    r.lKnee = unit.model.leftLeg.knee.rotation.x;
    r.rKnee = unit.model.rightLeg.knee.rotation.x;
    r.lArmSh = unit.model.leftArm.shoulder.rotation.x;
    r.rArmSh = unit.model.rightArm.shoulder.rotation.x;
    r.lElbow = unit.model.leftArm.elbow.rotation.x;
    r.rElbow = unit.model.rightArm.elbow.rotation.x;
    r.torsoPitch = unit.model.torso.rotation.x;
    r.headPitch = unit.model.headGroup.rotation.x;
    r.headYaw = unit.model.headGroup.rotation.y;
    r.wasLaunched = false;

    this._applyRagdollImpulse(unit, blastOrigin, blastPower, false);

    if (unit.model.strobeSprite) unit.model.strobeSprite.material.opacity = 0;
    if (unit.model.muzzleFlash) unit.model.muzzleFlash.material.opacity = 0;

    if (!unit.isFriendly) {
      this.stats.kills++;
      this._updateStatsHUD();

      // Cap old cooled enemy ragdolls at 45 for consistent performance in Endless Mode
      const deadEnemies = this.enemies.filter((e) => !e.alive);
      if (deadEnemies.length > 45) {
        const oldest = deadEnemies.reduce((a, b) => (a.deathAge > b.deathAge ? a : b));
        const idx = this.enemies.indexOf(oldest);
        if (idx !== -1) {
          this.entityGroup.remove(oldest.model.root);
          this.enemies.splice(idx, 1);
        }
      }
    }
  }

  _updateDeadSoldier(unit, dt) {
    unit.deathAge += dt;
    const r = unit.ragdoll;
    const m = unit.model;

    if (!r.sleeping) {
      // Gravity & 3D ballistic motion
      unit.vel.y -= 18.5 * dt;
      unit.pos.addScaledVector(unit.vel, dt);
      unit.vel.multiplyScalar(Math.max(0, 1 - dt * 0.28));

      // Bounce ragdoll off building walls (zero clipping!)
      const hitWall = this._resolveBuildingCollision(unit.pos, 0.85, unit.vel, unit.pos.y);
      if (hitWall) {
        r.wx += (Math.random() - 0.5) * 6;
        r.wz += (Math.random() - 0.5) * 6;
        r.lArmVel += (Math.random() - 0.5) * 10;
        r.rArmVel += (Math.random() - 0.5) * 10;
      }

      // Integrate 3D body tumble
      r.rx += r.wx * dt;
      r.ry += r.wy * dt;
      r.rz += r.wz * dt;

      // Integrate articulated limb flop with joint limits & damping
      const stepJoint = (val, vel, minV, maxV, restV, damp) => {
        vel += (restV - val) * 3.5 * dt;
        vel *= Math.max(0, 1 - damp * dt);
        val += vel * dt;
        if (val < minV) { val = minV; vel *= -0.35; }
        if (val > maxV) { val = maxV; vel *= -0.35; }
        return [val, vel];
      };
      [r.lLegHip, r.lLegVel] = stepJoint(r.lLegHip, r.lLegVel, -1.25, 1.1, 0.18, 4.2);
      [r.rLegHip, r.rLegVel] = stepJoint(r.rLegHip, r.rLegVel, -1.25, 1.1, -0.22, 4.2);
      [r.lKnee, r.lKneeVel] = stepJoint(r.lKnee, r.lKneeVel, 0.0, 1.75, 0.35, 4.6);
      [r.rKnee, r.rKneeVel] = stepJoint(r.rKnee, r.rKneeVel, 0.0, 1.75, 0.25, 4.6);
      [r.lArmSh, r.lArmVel] = stepJoint(r.lArmSh, r.lArmVel, -2.8, 0.9, -0.35, 3.8);
      [r.rArmSh, r.rArmVel] = stepJoint(r.rArmSh, r.rArmVel, -2.8, 0.9, -0.45, 3.8);
      [r.lElbow, r.lElbowVel] = stepJoint(r.lElbow, r.lElbowVel, -1.85, 0.05, -0.42, 4.4);
      [r.rElbow, r.rElbowVel] = stepJoint(r.rElbow, r.rElbowVel, -1.85, 0.05, -0.55, 4.4);
      [r.torsoPitch, r.torsoVel] = stepJoint(r.torsoPitch, r.torsoVel, -0.55, 0.65, 0.05, 5.0);
      [r.headPitch, r.headPitchVel] = stepJoint(r.headPitch, r.headPitchVel, -0.7, 0.7, 0.08, 4.8);
      [r.headYaw, r.headYawVel] = stepJoint(r.headYaw, r.headYawVel, -0.95, 0.95, 0.15, 4.8);

      // Ground contact bounce, slide friction, and natural flat settling
      const gy = getTerrainHeight(unit.pos.x, unit.pos.z) + 0.22;
      if (unit.pos.y <= gy) {
        unit.pos.y = gy;
        if (unit.vel.y < -2.4) {
          unit.vel.y = -unit.vel.y * 0.30;
          r.wx *= 0.65;
          r.wz *= 0.65;
          r.lLegVel += (Math.random() - 0.5) * 6;
          r.rLegVel += (Math.random() - 0.5) * 6;
        } else {
          unit.vel.y = 0;
        }

        unit.vel.x *= Math.max(0, 1 - dt * 6.5);
        unit.vel.z *= Math.max(0, 1 - dt * 6.5);
        r.wx *= Math.max(0, 1 - dt * 6.5);
        r.wy *= Math.max(0, 1 - dt * 6.5);
        r.wz *= Math.max(0, 1 - dt * 6.5);

        // Settle flat onto front or back on the terrain
        const targetRx = Math.sin(r.rx) >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
        r.rx = THREE.MathUtils.lerp(r.rx, targetRx, dt * 6.5);
        r.rz = THREE.MathUtils.lerp(r.rz, 0, dt * 6.5);

        if (
          unit.vel.lengthSq() < 0.04 &&
          Math.abs(r.wx) + Math.abs(r.wy) + Math.abs(r.wz) < 0.12 &&
          Math.abs(r.rx - targetRx) < 0.04
        ) {
          unit.vel.set(0, 0, 0);
          r.wx = r.wy = r.wz = 0;
          r.rx = targetRx;
          r.rz = 0;
          r.sleeping = true;
        }
      }

      m.root.position.copy(unit.pos);
      m.root.rotation.set(r.rx, r.ry, r.rz, 'YXZ');
      m.pelvis.position.y = THREE.MathUtils.lerp(m.pelvis.position.y, 0.9, dt * 5);
      m.torso.rotation.x = r.torsoPitch;
      m.leftLeg.hip.rotation.x = r.lLegHip;
      m.rightLeg.hip.rotation.x = r.rLegHip;
      m.leftLeg.knee.rotation.x = r.lKnee;
      m.rightLeg.knee.rotation.x = r.rKnee;
      if (m.leftLeg.ankle && m.rightLeg.ankle) {
        m.leftLeg.ankle.rotation.x = 0.32;
        m.rightLeg.ankle.rotation.x = 0.28;
      }
      m.leftArm.shoulder.rotation.x = r.lArmSh;
      m.rightArm.shoulder.rotation.x = r.rArmSh;
      m.leftArm.elbow.rotation.x = r.lElbow;
      m.rightArm.elbow.rotation.x = r.rElbow;
      if (m.headGroup) {
        m.headGroup.rotation.x = r.headPitch;
        m.headGroup.rotation.y = r.headYaw;
      }
    }

    // Gradually cool thermal body heat over 14 seconds toward ambient terrain grey
    const cool = THREE.MathUtils.clamp(unit.deathAge / 14, 0, 1);
    const shade = THREE.MathUtils.lerp(0.84, 0.34, cool);
    unit.model.mats.uniformMat.color.setRGB(shade, shade, shade);
    unit.model.mats.skinMat.color.setRGB(shade + 0.05, shade + 0.05, shade + 0.05);
    if (unit.model.mats.uniformMat.emissive) {
      unit.model.mats.uniformMat.emissiveIntensity = THREE.MathUtils.lerp(0.80, 0.0, cool);
      unit.model.mats.skinMat.emissiveIntensity = THREE.MathUtils.lerp(0.96, 0.0, cool);
      unit.model.mats.vestMat.emissiveIntensity = THREE.MathUtils.lerp(0.50, 0.0, cool);
      unit.model.mats.gearMat.emissiveIntensity = THREE.MathUtils.lerp(0.25, 0.0, cool);
    }
  }

  _destroyVehicle(v, blastPos = null, wpn = null) {
    v.alive = false;
    v.state = 'WRECK';
    v.wreckAge = 0;
    v.model.mats.bodyMat.color.setHex(0x363636);
    v.model.mats.hoodMat.color.setHex(0x888888);
    v.model.mats.tireMat.color.setHex(0x424242);
    v.model.mats.tireMat.emissiveIntensity = 0.0;
    for (const gp of v.model.gunnerParts) gp.visible = false;
    if (v.model.muzzleFlash) v.model.muzzleFlash.material.opacity = 0;

    this._spawnVehicleDebris(v.pos, v.type === 'cargo' ? 6 : 4);
    if (blastPos && wpn) {
      this._applyBlastToVehicle(v, blastPos, wpn, true);
    }

    this.stats.vehKills++;
    this._updateStatsHUD();
    this._addRadio('FIRE CONTROL', 'Direct hit! Hostile vehicle neutralized.');
  }

  _spawnSmallArmsTracer(from, to, heavy = false) {
    const start = new THREE.Vector3(from.x, from.y + 1.5, from.z);
    const end = new THREE.Vector3(to.x + (Math.random() - 0.5) * 3, to.y + 1.2, to.z + (Math.random() - 0.5) * 3);
    const dir = end.clone().sub(start).normalize();
    const mesh = new THREE.Mesh(
      this.assets.geo.box,
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    mesh.scale.set(heavy ? 0.16 : 0.08, heavy ? 0.16 : 0.08, heavy ? 2.4 : 1.4);
    mesh.position.copy(start);
    mesh.lookAt(end);
    this.fxGroup.add(mesh);

    this.effects.push({
      type: 'tracer',
      mesh,
      vel: dir.multiplyScalar(heavy ? 115 : 140),
      life: 0.35,
      maxLife: 0.35
    });

    // Nearby gunfire & RPG rockets cause physical flinch / cover reactions
    if (heavy || Math.random() < 0.32) {
      this._applyThreatStimulus(end, heavy ? 7.5 : 3.8, heavy ? 42 : 15, false);
    }
  }

  _fireWeapon() {
    const wpn = WEAPONS[this.weaponIdx];
    if (this.weaponCooldowns[this.weaponIdx] > 0) return;
    if (this.weaponIdx === 2 && this.gatlingOverheated) return;

    this.weaponCooldowns[this.weaponIdx] = wpn.cooldown;
    this.stats.roundsFired++;
    this.shakeAmp = Math.max(this.shakeAmp, wpn.shake * 0.42);
    this.audio.playFire(wpn.id);

    const origin = this.camera.position.clone().add(new THREE.Vector3(0, -3.5, 0));
    const aimDir = this.aimTarget.clone().sub(origin).normalize();

    aimDir.x += (Math.random() - 0.5) * wpn.spread * 2;
    aimDir.y += (Math.random() - 0.5) * wpn.spread * 2;
    aimDir.z += (Math.random() - 0.5) * wpn.spread * 2;
    aimDir.normalize();

    const mesh = new THREE.Mesh(
      this.assets.geo.box,
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    mesh.scale.set(wpn.tracerWidth, wpn.tracerWidth, wpn.tracerLen);
    mesh.position.copy(origin);
    mesh.lookAt(origin.clone().add(aimDir));
    this.fxGroup.add(mesh);

    this.projectiles.push({
      weapon: wpn,
      pos: origin,
      vel: aimDir.multiplyScalar(wpn.speed),
      mesh,
      age: 0
    });
  }

  _triggerExplosion(pos, wpn) {
    this.audio.playImpact(wpn.id);
    this.shakeAmp = Math.max(this.shakeAmp, wpn.shake);
    this.agcFlash = Math.max(this.agcFlash, wpn.agc);

    const flashMesh = new THREE.Mesh(
      this.assets.geo.sphere12,
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1.0 })
    );
    flashMesh.position.set(pos.x, pos.y + 0.6, pos.z);
    flashMesh.scale.setScalar(wpn.radius * 0.35);
    this.fxGroup.add(flashMesh);

    this.effects.push({
      type: 'flash',
      mesh: flashMesh,
      startScale: wpn.radius * 0.35,
      endScale: wpn.radius * 1.45,
      life: wpn.id === 0 ? 0.52 : (wpn.id === 1 ? 0.30 : 0.16),
      maxLife: wpn.id === 0 ? 0.52 : (wpn.id === 1 ? 0.30 : 0.16)
    });

    if (wpn.id <= 1) {
      const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
      const ring = new THREE.Mesh(this.assets.geo.ring, ringMat);
      ring.position.set(pos.x, pos.y + 0.3, pos.z);
      ring.scale.setScalar(1.5);
      this.fxGroup.add(ring);
      this.effects.push({
        type: 'ring',
        mesh: ring,
        endScale: wpn.radius * 1.7,
        life: wpn.id === 0 ? 0.65 : 0.36,
        maxLife: wpn.id === 0 ? 0.65 : 0.36
      });
    }

    const craterMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      depthWrite: false
    });
    const crater = new THREE.Mesh(this.assets.geo.crater, craterMat);
    crater.position.set(pos.x, pos.y + 0.12, pos.z);
    crater.scale.setScalar(wpn.radius * 0.42);
    this.fxGroup.add(crater);
    this.craters.push({ mesh: crater, age: 0, maxAge: wpn.id === 0 ? 20 : 11 });
    if (this.craters.length > 36) {
      const old = this.craters.shift();
      this.fxGroup.remove(old.mesh);
    }

    const puffs = wpn.id === 0 ? 8 : (wpn.id === 1 ? 4 : 2);
    for (let i = 0; i < puffs; i++) {
      this._spawnSmokePuff(
        pos.x + (Math.random() - 0.5) * wpn.radius * 0.55,
        pos.y + 0.6 + Math.random() * 1.6,
        pos.z + (Math.random() - 0.5) * wpn.radius * 0.55,
        wpn.radius * (0.28 + Math.random() * 0.25),
        wpn.id === 0 ? 6.5 : 3.2
      );
    }

    let killsThisShot = 0;
    let rpgKillsThisShot = 0;
    let vehKillsThisShot = 0;
    let dangerCloseSave = false;
    const aliveFriendlies = this.friendlies.filter((f) => f.alive && !f.boarded);

    for (const e of this.enemies) {
      const d = Math.hypot(e.pos.x - pos.x, e.pos.z - pos.z);
      if (!e.alive) {
        // Post-death ragdoll blast physics: keep launching already-dead bodies!
        const ragReach = wpn.radius * 1.45;
        if (d < ragReach) {
          const falloff = 1 - (d / ragReach) * 0.65;
          this._applyRagdollImpulse(e, pos, wpn.damage * falloff, true);
        }
        continue;
      }
      if (d < wpn.radius) {
        const falloff = 1 - (d / wpn.radius) * 0.72;
        const dmg = wpn.damage * falloff;
        e.hp -= dmg;
        if (e.hp <= 0) {
          this._killSoldier(e, pos, dmg * 1.15);
          killsThisShot++;
          if (e.role === 'rpg') rpgKillsThisShot++;
          for (const f of aliveFriendlies) {
            if (Math.hypot(f.pos.x - e.pos.x, f.pos.z - e.pos.z) < 15) {
              dangerCloseSave = true;
              break;
            }
          }
        }
      }
    }

    for (const v of this.vehicles) {
      const d = Math.hypot(v.pos.x - pos.x, v.pos.z - pos.z);
      if (!v.alive) {
        // Post-death vehicle wreck physics: subsequent blasts flip & toss dead trucks!
        const launched = this._applyBlastToVehicle(v, pos, wpn, false);
        if (launched) {
          this.arcade.awardBonus(v.pos, 'WRECK LAUNCH!', 75, 1);
        }
        continue;
      }
      if (d < wpn.radius + 3.2) {
        const falloff = 1 - (d / (wpn.radius + 3.2)) * 0.65;
        v.hp -= wpn.damage * falloff;
        if (v.hp <= 0) {
          this._destroyVehicle(v, pos, wpn);
          vehKillsThisShot++;
        } else {
          this._applyBlastToVehicle(v, pos, wpn, false);
        }
      } else if (d < wpn.radius * 1.6) {
        this._applyBlastToVehicle(v, pos, wpn, false);
      }
    }

    let hitFriendly = false;
    for (const f of this.friendlies) {
      if (f.boarded) continue;
      const d = Math.hypot(f.pos.x - pos.x, f.pos.z - pos.z);
      if (!f.alive) {
        if (d < wpn.radius * 1.35) {
          this._applyRagdollImpulse(f, pos, wpn.damage * 0.6, false);
        }
        continue;
      }
      if (d < wpn.radius * 0.85) {
        hitFriendly = true;
        const dmg = wpn.damage * 0.45;
        f.hp -= dmg;
        if (f.hp <= 0) {
          this._killSoldier(f, pos, dmg);
          this._updateSquadHUD();
          this._endMission(false, `Blue-on-blue incident! ${f.callsign} was neutralized by friendly gunship fire.`);
          return;
        }
      }
    }

    // Physical fear/panic evaluation for surviving NPCs on both sides
    this._applyThreatStimulus(pos, wpn.radius, wpn.damage, true);

    if (hitFriendly) {
      this.friendlyFireWarnings++;
      this.arcade.onFriendlyFirePenalty();
      this._addRadio('ALPHA 1-1', 'CHECK FIRE! CHECK FIRE! You are dropping rounds on our IR strobes!');
    } else {
      if (killsThisShot > 0 || vehKillsThisShot > 0) {
        this.arcade.recordKillBatch(pos, {
          kills: killsThisShot,
          rpgKills: rpgKillsThisShot,
          vehKills: vehKillsThisShot,
          dangerCloseSave
        });
      }
      if (killsThisShot >= 3) {
        this._addRadio('FIRE CONTROL', `Good effect on target! ${killsThisShot} hostiles neutralized.`);
      }
    }
  }

  _spawnSmokePuff(x, y, z, size, maxLife) {
    const spMat = new THREE.SpriteMaterial({
      map: this.assets.smokeTex,
      color: 0x303030,
      transparent: true,
      opacity: 0.65,
      depthWrite: false
    });
    const sp = new THREE.Sprite(spMat);
    sp.position.set(x, y, z);
    sp.scale.set(size, size, 1);
    this.fxGroup.add(sp);
    this.effects.push({
      type: 'smoke',
      mesh: sp,
      vel: new THREE.Vector3((Math.random() - 0.5) * 1.6, 2.2 + Math.random() * 2.4, (Math.random() - 0.5) * 1.6),
      startScale: size,
      endScale: size * 2.4,
      life: maxLife,
      maxLife
    });
  }

  _updateProjectilesAndVfx(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.age += dt;
      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);

      const gy = getTerrainHeight(p.pos.x, p.pos.z);
      let hitBuilding = false;
      for (let bIdx = 0; bIdx < this.buildings.length; bIdx++) {
        const b = this.buildings[bIdx];
        const dx = p.pos.x - b.x;
        const dz = p.pos.z - b.z;
        if (dx * dx + dz * dz <= b.radius * b.radius) {
          const bTop = getTerrainHeight(b.x, b.z) + b.height;
          if (p.pos.y <= bTop && this._isBlockedByBuilding(p.pos.x, p.pos.z, 0.15)) {
            hitBuilding = true;
            break;
          }
        }
      }

      if (hitBuilding || p.pos.y <= gy || p.age > 4.5) {
        if (!hitBuilding) p.pos.y = gy;
        else p.pos.y = Math.max(gy, p.pos.y);
        this.fxGroup.remove(p.mesh);
        this.projectiles.splice(i, 1);
        this._triggerExplosion(p.pos, p.weapon);
      }
    }

    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i];
      fx.life -= dt;
      const pct = 1 - Math.max(0, fx.life / fx.maxLife);
      if (fx.life <= 0) {
        this.fxGroup.remove(fx.mesh);
        this.effects.splice(i, 1);
        continue;
      }

      if (fx.type === 'flash') {
        const sc = THREE.MathUtils.lerp(fx.startScale, fx.endScale, pct);
        fx.mesh.scale.setScalar(sc);
        fx.mesh.material.opacity = (1 - pct) * (1 - pct);
      } else if (fx.type === 'ring') {
        fx.mesh.scale.setScalar(THREE.MathUtils.lerp(1.5, fx.endScale, pct));
        fx.mesh.material.opacity = (1 - pct) * 0.85;
      } else if (fx.type === 'smoke') {
        fx.mesh.position.addScaledVector(fx.vel, dt);
        const sc = THREE.MathUtils.lerp(fx.startScale, fx.endScale, pct);
        fx.mesh.scale.set(sc, sc, 1);
        fx.mesh.material.opacity = (1 - pct) * 0.58;
      } else if (fx.type === 'tracer') {
        fx.mesh.position.addScaledVector(fx.vel, dt);
      }
    }

    for (let i = this.craters.length - 1; i >= 0; i--) {
      const c = this.craters[i];
      c.age += dt;
      const t = c.age / c.maxAge;
      if (t >= 1) {
        this.fxGroup.remove(c.mesh);
        this.craters.splice(i, 1);
      } else {
        const shade = THREE.MathUtils.lerp(0.98, 0.25, t);
        c.mesh.material.color.setRGB(shade, shade, shade);
        c.mesh.material.opacity = (1 - t) * 0.85;
      }
    }
  }

  /* -------------------------------------------------------------------
     HUD, COMPASS, DYNAMIC WEAPON RETICLES & RADIO FEED
     ------------------------------------------------------------------- */
  _addRadio(sender, msg) {
    this.audio.playRadioChirp();
    const log = document.getElementById('radio-log');
    const el = document.createElement('div');
    el.className = 'radio-line';
    el.innerHTML = `<span class="font-bold">[${sender}]</span> <span class="opacity-90">${msg}</span>`;
    log.appendChild(el);
    while (log.children.length > 4) log.removeChild(log.firstChild);
  }

  _updateMissionHUD() {
    const phaseEl = document.getElementById('hud-phase');
    const detailEl = document.getElementById('hud-obj-detail');
    if (this.endlessMode) {
      phaseEl.textContent = 'ENDLESS OVERWATCH — FREE FIRE ZONE';
      detailEl.textContent = 'Eliminate incoming hostile squads and technical convoys';
      return;
    }
    if (this.phase === 1) {
      phaseEl.textContent = 'PHASE 1/3 — ADVANCE TO CROSSROADS';
      detailEl.textContent = 'Escort Alpha Team (blinking IR strobes) to Objective Alpha';
    } else if (this.phase === 2) {
      phaseEl.textContent = 'PHASE 2/3 — SECURE COMPOUND BRAVO';
      detailEl.textContent = 'Clear hostiles & vehicles blocking Alpha Team’s advance';
    } else {
      phaseEl.textContent = 'PHASE 3/3 — EXTRACTION LZ';
      detailEl.textContent = 'Defend Alpha Team until Dustoff 2-1 completes pickup';
    }
  }

  _updateSquadHUD() {
    const ok = this.friendlies.filter((f) => f.alive).length;
    document.getElementById('hud-squad-count').textContent = `${ok}/4 OK`;
  }

  _updateStatsHUD() {
    document.getElementById('hud-kills').textContent = String(this.stats.kills);
    document.getElementById('hud-veh-kills').textContent = String(this.stats.vehKills);
  }

  _updateHUD() {
    const wpn = WEAPONS[this.weaponIdx];
    document.getElementById('hud-polarity').textContent = this.isBlackHot ? 'FLIR: BHOT' : 'FLIR: WHOT';
    document.getElementById('hud-zoom').textContent = `FOV ${Math.round(this.currentFov)}°`;

    const { mLat, mLon } = RealWorldMapLoader.metersPerDeg(activeMap.lat);
    const curLat = activeMap.lat - this.aimTarget.z / mLat;
    const curLon = activeMap.lon + this.aimTarget.x / mLon;
    document.getElementById('hud-coords').textContent = `${formatDMS(curLat, true)} ${formatDMS(curLon, false)}`;

    const asl = Math.round(activeMap.baseAltM + this.camera.position.y);
    const slant = Math.round(this.camera.position.distanceTo(this.aimTarget));
    document.getElementById('hud-alt').textContent = `ALT ${asl}m ASL`;
    document.getElementById('hud-slant').textContent = `RNG ${slant}m`;

    const statusLine = document.getElementById('weapon-status-line');
    const cd = this.weaponCooldowns[this.weaponIdx];
    if (this.weaponIdx === 2 && this.gatlingOverheated) {
      statusLine.textContent = `${wpn.name} — OVERHEATED (${Math.round(this.gatlingHeat * 100)}%)`;
    } else if (cd > 0.15) {
      statusLine.textContent = `${wpn.name} — RELOADING ${cd.toFixed(1)}s`;
    } else {
      statusLine.textContent = `${wpn.name} — READY`;
    }

    this._drawCompass();
    this._drawReticle();
  }

  _drawCompass() {
    const c = this.compassCanvas;
    const ctx = this.compassCtx;
    const w = c.width;
    const h = c.height;
    ctx.clearRect(0, 0, w, h);

    const dir = this.aimTarget.clone().sub(this.camera.position);
    const hdgRad = Math.atan2(dir.x, -dir.z);
    const hdgDeg = ((hdgRad * 180) / Math.PI + 360) % 360;

    const fg = this.isBlackHot ? 'rgba(18,24,20,0.9)' : 'rgba(235,248,238,0.92)';
    ctx.strokeStyle = fg;
    ctx.fillStyle = fg;
    ctx.font = '11px "Share Tech Mono", monospace';
    ctx.textAlign = 'center';

    const pxPerDeg = w / 90;
    const startDeg = Math.floor((hdgDeg - 45) / 5) * 5;
    for (let d = startDeg; d <= hdgDeg + 45; d += 5) {
      const norm = ((d % 360) + 360) % 360;
      const x = w * 0.5 + (d - hdgDeg) * pxPerDeg;
      const major = norm % 15 === 0;
      ctx.beginPath();
      ctx.moveTo(x, h - 2);
      ctx.lineTo(x, h - (major ? 10 : 5));
      ctx.stroke();

      if (major) {
        let lbl = String(norm).padStart(3, '0');
        if (norm === 0) lbl = 'N';
        else if (norm === 90) lbl = 'E';
        else if (norm === 180) lbl = 'S';
        else if (norm === 270) lbl = 'W';
        ctx.fillText(lbl, x, 11);
      }
    }

    ctx.beginPath();
    ctx.moveTo(w * 0.5, h);
    ctx.lineTo(w * 0.5 - 4, h - 6);
    ctx.lineTo(w * 0.5 + 4, h - 6);
    ctx.closePath();
    ctx.fill();
  }

  _drawReticle() {
    const c = this.reticleCanvas;
    const ctx = this.reticleCtx;
    const w = c.width;
    const h = c.height;
    ctx.clearRect(0, 0, w, h);

    if (this.state !== 'PLAYING') return;

    const cx = w * 0.5;
    const cy = h * 0.5;
    const fg = this.isBlackHot ? 'rgba(16,22,18,0.88)' : 'rgba(238,252,242,0.9)';
    const dim = this.isBlackHot ? 'rgba(16,22,18,0.38)' : 'rgba(238,252,242,0.36)';

    ctx.strokeStyle = fg;
    ctx.fillStyle = fg;
    ctx.lineWidth = 1.6;

    if (this.weaponIdx === 0) {
      const b = 52;
      const k = 16;
      ctx.beginPath();
      ctx.moveTo(cx - b, cy - b + k); ctx.lineTo(cx - b, cy - b); ctx.lineTo(cx - b + k, cy - b);
      ctx.moveTo(cx + b - k, cy - b); ctx.lineTo(cx + b, cy - b); ctx.lineTo(cx + b, cy - b + k);
      ctx.moveTo(cx - b, cy + b - k); ctx.lineTo(cx - b, cy + b); ctx.lineTo(cx - b + k, cy + b);
      ctx.moveTo(cx + b - k, cy + b); ctx.lineTo(cx + b, cy + b); ctx.lineTo(cx + b, cy + b - k);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(cx - 120, cy); ctx.lineTo(cx - b - 10, cy);
      ctx.moveTo(cx + b + 10, cy); ctx.lineTo(cx + 120, cy);
      ctx.moveTo(cx, cy - 95); ctx.lineTo(cx, cy - b - 10);
      ctx.moveTo(cx, cy + b + 10); ctx.lineTo(cx, cy + 95);
      ctx.stroke();

      ctx.fillRect(cx - 1.5, cy - 1.5, 3, 3);

      const cd = this.weaponCooldowns[0];
      if (cd > 0) {
        const pct = 1 - cd / WEAPONS[0].cooldown;
        ctx.strokeStyle = dim;
        ctx.beginPath();
        ctx.arc(cx, cy, 24, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = fg;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(cx, cy, 24, -Math.PI / 2, -Math.PI / 2 + pct * Math.PI * 2);
        ctx.stroke();
      }
    } else if (this.weaponIdx === 1) {
      ctx.beginPath();
      ctx.moveTo(cx - 96, cy); ctx.lineTo(cx - 12, cy);
      ctx.moveTo(cx + 12, cy); ctx.lineTo(cx + 96, cy);
      ctx.moveTo(cx, cy - 82); ctx.lineTo(cx, cy - 12);
      ctx.moveTo(cx, cy + 12); ctx.lineTo(cx, cy + 82);
      ctx.stroke();

      for (const off of [-60, -36, 36, 60]) {
        ctx.beginPath();
        ctx.moveTo(cx + off, cy - 5); ctx.lineTo(cx + off, cy + 5);
        ctx.moveTo(cx - 5, cy + off); ctx.lineTo(cx + 5, cy + off);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(cx, cy, 26, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 46, cy); ctx.lineTo(cx - 26, cy);
      ctx.moveTo(cx + 26, cy); ctx.lineTo(cx + 46, cy);
      ctx.moveTo(cx, cy - 46); ctx.lineTo(cx, cy - 26);
      ctx.moveTo(cx, cy + 26); ctx.lineTo(cx, cy + 46);
      ctx.stroke();
      ctx.fillRect(cx - 1.5, cy - 1.5, 3, 3);

      if (this.gatlingHeat > 0.02) {
        ctx.strokeStyle = this.gatlingOverheated ? '#ff6b6b' : fg;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.arc(cx, cy, 34, -Math.PI * 0.75, -Math.PI * 0.75 + this.gatlingHeat * Math.PI * 1.5);
        ctx.stroke();
      }
    }

    if (!this.endlessMode) {
      const wp2 = this.phase === 1
        ? activeMap.waypoints.PHASE1
        : (this.phase === 2 ? activeMap.waypoints.PHASE2 : activeMap.waypoints.LZ);
      const wp3 = new THREE.Vector3(wp2.x, getTerrainHeight(wp2.x, wp2.y) + 2, wp2.y);
      wp3.project(this.camera);
      if (wp3.z < 1) {
        const sx = (wp3.x * 0.5 + 0.5) * w;
        const sy = (-wp3.y * 0.5 + 0.5) * h;
        const label = this.phase === 3 ? 'LZ' : `OBJ ${this.phase === 1 ? 'ALPHA' : 'BRAVO'}`;
        ctx.strokeStyle = fg;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(sx, sy - 9); ctx.lineTo(sx + 9, sy); ctx.lineTo(sx, sy + 9); ctx.lineTo(sx - 9, sy);
        ctx.closePath();
        ctx.stroke();
        ctx.font = '11px "Share Tech Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(label, sx, sy - 13);
      }
    }

    // Manual Squad Waypoint tactical vector line & diamond marker
    if (this.manualWaypoint) {
      const mwp = this.manualWaypoint;
      const wpProj = new THREE.Vector3(mwp.x, mwp.y + 1.8, mwp.z).project(this.camera);
      const aliveSquad = this.friendlies.filter((u) => u.alive && !u.boarded);

      if (wpProj.z < 1) {
        const wx = (wpProj.x * 0.5 + 0.5) * w;
        const wy = (-wpProj.y * 0.5 + 0.5) * h;

        let distM = 0;
        if (aliveSquad.length > 0) {
          let ax = 0, ay = 0, az = 0;
          for (const u of aliveSquad) {
            ax += u.pos.x; ay += u.pos.y; az += u.pos.z;
          }
          ax /= aliveSquad.length;
          ay /= aliveSquad.length;
          az /= aliveSquad.length;
          distM = Math.round(Math.hypot(mwp.x - ax, mwp.z - az));

          const sqProj = new THREE.Vector3(ax, ay + 1.5, az).project(this.camera);
          if (sqProj.z < 1) {
            const sx = (sqProj.x * 0.5 + 0.5) * w;
            const sy = (-sqProj.y * 0.5 + 0.5) * h;
            ctx.save();
            ctx.strokeStyle = this.isBlackHot ? 'rgba(16,28,20,0.75)' : 'rgba(195,255,214,0.78)';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([7, 5]);
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(wx, wy);
            ctx.stroke();
            ctx.restore();
          }
        }

        const pulse = 1 + 0.16 * Math.sin(this.elapsed * 6.0);
        const rOuter = 11 * pulse;
        ctx.save();
        ctx.strokeStyle = this.isBlackHot ? 'rgba(12,24,16,0.95)' : 'rgba(210,255,224,0.95)';
        ctx.fillStyle = this.isBlackHot ? 'rgba(12,24,16,0.95)' : 'rgba(210,255,224,0.95)';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(wx, wy - rOuter);
        ctx.lineTo(wx + rOuter, wy);
        ctx.lineTo(wx, wy + rOuter);
        ctx.lineTo(wx - rOuter, wy);
        ctx.closePath();
        ctx.stroke();

        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(wx, wy - 5);
        ctx.lineTo(wx + 5, wy);
        ctx.lineTo(wx, wy + 5);
        ctx.lineTo(wx - 5, wy);
        ctx.closePath();
        ctx.stroke();

        ctx.font = 'bold 11px "Share Tech Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`ALPHA WP ${distM}M`, wx, wy - rOuter - 7);
        ctx.restore();
      }
    }

    // Arcade Mode floating 3D-projected score & trick popups
    if (this.arcade.enabled && this.arcade.popups.length > 0) {
      ctx.font = 'bold 13px "Share Tech Mono", monospace';
      ctx.textAlign = 'center';
      for (const pop of this.arcade.popups) {
        const p3 = pop.pos.clone().project(this.camera);
        if (p3.z >= 1) continue;
        const t = pop.age / pop.maxAge;
        const sx = (p3.x * 0.5 + 0.5) * w;
        const sy = (-p3.y * 0.5 + 0.5) * h - t * 38;
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - t * t);
        ctx.fillStyle = 'rgba(0,0,0,0.72)';
        ctx.fillText(pop.text, sx + 1.5, sy + 1.5);
        ctx.fillStyle = this.isBlackHot ? '#142018' : pop.color;
        ctx.fillText(pop.text, sx, sy);
        ctx.restore();
      }
    }
  }

  /* -------------------------------------------------------------------
     STATE TRANSITIONS, POINTER LOCK & INPUT HANDLERS
     ------------------------------------------------------------------- */
  _requestPointerLock() {
    if (this.pointerLockUnsupported || !this.viewport.requestPointerLock) return;
    try {
      const res = this.viewport.requestPointerLock();
      if (res && typeof res.catch === 'function') {
        res.catch(() => {
          this.pointerLockUnsupported = true;
        });
      }
    } catch (err) {
      this.pointerLockUnsupported = true;
    }
  }

  _exitPointerLock() {
    if (!document.pointerLockElement || !document.exitPointerLock) return;
    try {
      const res = document.exitPointerLock();
      if (res && typeof res.catch === 'function') {
        res.catch(() => {});
      }
    } catch (err) {}
  }

  _startMission() {
    this.audio.init();
    this.state = 'PLAYING';
    this.lastMouseX = null;
    this.lastMouseY = null;
    document.getElementById('modal-briefing').classList.add('hidden-ui');
    document.getElementById('modal-pause').classList.add('hidden-ui');
    document.getElementById('modal-debrief').classList.add('hidden-ui');
    document.getElementById('modal-realmap').classList.add('hidden-ui');
    document.getElementById('inspector-hud').classList.add('hidden-ui');
    document.getElementById('hud').classList.remove('hidden-ui');
    document.getElementById('touch-controls').classList.remove('hidden-ui');
    this._requestPointerLock();

    if (document.getElementById('radio-log').children.length === 0) {
      this._addRadio('OVERLORD', `Spectre 1-1 on station over ${activeMap.name}. Weapons free on hostiles; protect Alpha's IR strobes.`);
    }
  }

  _pauseMission() {
    if (this.state !== 'PLAYING') return;
    this.state = 'PAUSED';
    this.isFiring = false;
    this._exitPointerLock();
    this._clearReticle();
    document.getElementById('modal-pause').classList.remove('hidden-ui');
  }

  _resumeMission() {
    if (this.state !== 'PAUSED') return;
    this.state = 'PLAYING';
    this.lastMouseX = null;
    this.lastMouseY = null;
    document.getElementById('modal-pause').classList.add('hidden-ui');
    this._requestPointerLock();
  }

  _endMission(victory, reason) {
    this.state = 'ENDED';
    this.isFiring = false;
    this._exitPointerLock();
    this._clearReticle();

    document.getElementById('hud').classList.add('hidden-ui');
    document.getElementById('touch-controls').classList.add('hidden-ui');
    document.getElementById('danger-banner').classList.add('hidden-ui');

    document.getElementById('debrief-tag').textContent = victory ? 'MISSION ACCOMPLISHED' : 'MISSION FAILED';
    document.getElementById('debrief-tag').className = `text-xs tracking-[0.2em] ${victory ? 'text-emerald-300' : 'text-red-400'}`;
    document.getElementById('debrief-title').textContent = victory ? 'ALPHA TEAM EXTRACTED' : 'OVERWATCH COMPROMISED';
    document.getElementById('debrief-reason').textContent = reason;

    const aliveSquad = this.friendlies.filter((f) => f.alive).length;
    document.getElementById('stat-kills').textContent = String(this.stats.kills);
    document.getElementById('stat-veh').textContent = String(this.stats.vehKills);
    document.getElementById('stat-squad').textContent = `${aliveSquad}/4`;
    document.getElementById('stat-rounds').textContent = String(this.stats.roundsFired);

    document.getElementById('btn-endless').classList.toggle('hidden-ui', !victory);
    document.getElementById('modal-debrief').classList.remove('hidden-ui');
  }

  _continueEndless() {
    this.audio.init();
    this.endlessMode = true;
    this.state = 'PLAYING';
    this.isFiring = false;
    this.lastMouseX = null;
    this.lastMouseY = null;

    if (this.heli) {
      this.entityGroup.remove(this.heli.model.root);
      this.heli = null;
    }
    this.manualWaypoint = null;
    if (this.waypointBeacon) this.waypointBeacon.group.visible = false;
    this._syncWaypointHUD();

    this.spawnTimer = 1.5;
    this.vehicleTimer = 6.0;

    document.getElementById('modal-debrief').classList.add('hidden-ui');
    document.getElementById('hud').classList.remove('hidden-ui');
    document.getElementById('touch-controls').classList.remove('hidden-ui');
    document.getElementById('hud-progress-bar').style.width = '100%';
    this._updateMissionHUD();
    this._addRadio('OVERLORD', 'Endless Overwatch authorized. Maintain orbit and neutralize all hostile reinforcements.');
    this._requestPointerLock();
  }

  _toggleInspector() {
    this.audio.init();
    this.audio.playRelayClick();
    if (this.state === 'INSPECTOR') {
      document.getElementById('inspector-hud').classList.add('hidden-ui');
      if (this.prevStateBeforeInspector === 'PLAYING') {
        this._startMission();
      } else if (this.prevStateBeforeInspector === 'PAUSED') {
        this.state = 'PAUSED';
        document.getElementById('modal-pause').classList.remove('hidden-ui');
        document.getElementById('hud').classList.remove('hidden-ui');
      } else {
        this.state = 'BRIEFING';
        document.getElementById('modal-briefing').classList.remove('hidden-ui');
      }
      return;
    }

    this.prevStateBeforeInspector = this.state;
    this.state = 'INSPECTOR';
    this.isFiring = false;
    this._exitPointerLock();
    this._clearReticle();

    document.getElementById('modal-briefing').classList.add('hidden-ui');
    document.getElementById('modal-pause').classList.add('hidden-ui');
    document.getElementById('modal-debrief').classList.add('hidden-ui');
    document.getElementById('modal-realmap').classList.add('hidden-ui');
    document.getElementById('hud').classList.add('hidden-ui');
    document.getElementById('touch-controls').classList.add('hidden-ui');
    document.getElementById('inspector-hud').classList.remove('hidden-ui');
  }

  _openRealMapModal() {
    this.audio.init();
    this.audio.playRelayClick();
    if (this.state === 'PLAYING') {
      this.prevStateBeforeRealMap = 'PLAYING';
      this.state = 'PAUSED';
    } else {
      this.prevStateBeforeRealMap = this.state;
    }
    this.isFiring = false;
    this._exitPointerLock();
    this._clearReticle();
    document.getElementById('modal-pause').classList.add('hidden-ui');
    document.getElementById('modal-debrief').classList.add('hidden-ui');
    document.getElementById('modal-realmap').classList.remove('hidden-ui');
  }

  _closeRealMapModal() {
    document.getElementById('modal-realmap').classList.add('hidden-ui');
    if (this.prevStateBeforeRealMap === 'PLAYING') {
      this._resumeMission();
    } else if (this.prevStateBeforeRealMap === 'PAUSED') {
      document.getElementById('modal-pause').classList.remove('hidden-ui');
    } else if (this.prevStateBeforeRealMap === 'ENDED') {
      document.getElementById('modal-debrief').classList.remove('hidden-ui');
    }
  }

  async _loadRealWorldAO(lat, lon, name) {
    const box = document.getElementById('realmap-status-box');
    const txt = document.getElementById('realmap-status-text');
    const pctEl = document.getElementById('realmap-status-pct');
    const bar = document.getElementById('realmap-status-bar');

    box.classList.remove('hidden-ui');
    const setProg = (p, msg) => {
      txt.textContent = msg;
      pctEl.textContent = `${p}%`;
      bar.style.width = `${p}%`;
    };

    try {
      const mapData = await RealWorldMapLoader.loadLocation(lat, lon, name, setProg);
      setActiveMap(mapData);
      this._buildActiveWorld();
      this._resetMissionEntities();
      setTimeout(() => {
        box.classList.add('hidden-ui');
        this._startMission();
        if (mapData.summary) {
          this._addRadio('SATCOM', `3D AO loaded — ${mapData.summary}`);
        }
      }, 550);
    } catch (err) {
      setProg(0, `Error: ${err.message || 'Failed to load geospatial tiles'}`);
    }
  }

  _selectWeapon(idx) {
    this.weaponIdx = ((idx % 3) + 3) % 3;
    this.audio.playRelayClick();
    for (let i = 0; i < 3; i++) {
      document.getElementById(`btn-wpn-${i}`).classList.toggle('active', i === this.weaponIdx);
    }
  }

  _togglePolarity() {
    this.isBlackHot = !this.isBlackHot;
    this.calibFlicker = 1.0;
    this.audio.playRelayClick();
    document.body.classList.toggle('bhot-mode', this.isBlackHot);
  }

  _toggleArcadeMode() {
    this.audio.init();
    this.audio.playRelayClick();
    this.arcade.setEnabled(!this.arcade.enabled);
    if (this.arcade.enabled && this.state === 'PLAYING') {
      this.arcade.showCallout('ARCADE MODE ENGAGED!', 'MULTIKILLS • STREAKS • PHYSICS BONUSES', 2);
    }
  }

  _slewByPixels(dx, dy) {
    const forward = this.aimTarget.clone().sub(this.camera.position);
    forward.y = 0;
    if (forward.lengthSq() < 1e-4) forward.set(0, 0, -1);
    forward.normalize();
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();

    const sens = (this.currentFov / 34) * 0.24;
    this.aimTarget.addScaledVector(right, dx * sens);
    this.aimTarget.addScaledVector(forward, -dy * sens);

    const maxR = 175;
    this.aimTarget.x = THREE.MathUtils.clamp(this.aimTarget.x, -maxR, maxR);
    this.aimTarget.z = THREE.MathUtils.clamp(this.aimTarget.z, -maxR, maxR);
    this.aimTarget.y = getTerrainHeight(this.aimTarget.x, this.aimTarget.z);
  }

  _bindEvents() {
    window.addEventListener('resize', () => this._onResize());

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.viewport;
    });
    document.addEventListener('pointerlockerror', () => {
      this.pointerLockUnsupported = true;
    });

    window.addEventListener('keydown', (e) => {
      if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
      this.keys[e.code] = true;

      if (e.code === 'Tab') {
        e.preventDefault();
        this._togglePolarity();
      } else if (e.code === 'Digit1') {
        this._selectWeapon(0);
      } else if (e.code === 'Digit2') {
        this._selectWeapon(1);
      } else if (e.code === 'Digit3') {
        this._selectWeapon(2);
      } else if (e.code === 'KeyF') {
        this._selectWeapon(this.weaponIdx + 1);
      } else if (e.code === 'KeyE' && this.state === 'PLAYING') {
        this._setSquadWaypoint(this.aimTarget.x, this.aimTarget.z);
      } else if (e.code === 'KeyR' && this.state === 'PLAYING') {
        this._clearSquadWaypoint(false);
      } else if (e.code === 'KeyX') {
        this._toggleArcadeMode();
      } else if (e.code === 'KeyM') {
        this._toggleInspector();
      } else if (e.code === 'KeyG') {
        if (!document.getElementById('modal-realmap').classList.contains('hidden-ui')) {
          this._closeRealMapModal();
        } else {
          this._openRealMapModal();
        }
      } else if (e.code === 'KeyP' || e.code === 'Escape') {
        if (this.state === 'PLAYING') this._pauseMission();
        else if (this.state === 'PAUSED') this._resumeMission();
        else if (this.state === 'INSPECTOR') this._toggleInspector();
      } else if (e.code === 'Space' && this.state === 'PLAYING') {
        e.preventDefault();
        this.isFiring = true;
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
      if (e.code === 'Space') this.isFiring = false;
    });

    this.viewport.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (this.state === 'PLAYING' || this.state === 'INSPECTOR') {
        this._togglePolarity();
      }
    });

    this.viewport.addEventListener('mousedown', (e) => {
      this.audio.init();
      if (this.state === 'PLAYING') {
        if (e.button === 0) {
          if (!this.pointerLocked && !this.pointerLockUnsupported) {
            this._requestPointerLock();
          }
          this.isFiring = true;
        } else if (e.button === 1) {
          e.preventDefault();
          this._setSquadWaypoint(this.aimTarget.x, this.aimTarget.z);
        }
      } else if (this.state === 'INSPECTOR') {
        this.isDragging = true;
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.isFiring = false;
      this.isDragging = false;
    });

    window.addEventListener('mousemove', (e) => {
      if (this.state === 'PLAYING') {
        if (this.pointerLocked) {
          this._slewByPixels(e.movementX, e.movementY);
        } else if (this.pointerLockUnsupported || this.lastMouseX !== null) {
          if (this.lastMouseX !== null) {
            this._slewByPixels(e.clientX - this.lastMouseX, e.clientY - this.lastMouseY);
          }
          this.lastMouseX = e.clientX;
          this.lastMouseY = e.clientY;
        }
      } else if (this.state === 'INSPECTOR' && this.isDragging) {
        const dx = e.clientX - (this.lastMouseX ?? e.clientX);
        const dy = e.clientY - (this.lastMouseY ?? e.clientY);
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
        this.inspYaw -= dx * 0.008;
        this.inspPitch = THREE.MathUtils.clamp(this.inspPitch + dy * 0.006, 0.08, 1.35);
      }
    });

    this.viewport.addEventListener('wheel', (e) => {
      if (this.state === 'PLAYING') {
        e.preventDefault();
        this._selectWeapon(this.weaponIdx + (e.deltaY > 0 ? 1 : -1));
      } else if (this.state === 'INSPECTOR') {
        e.preventDefault();
        this.inspDist = THREE.MathUtils.clamp(this.inspDist + e.deltaY * 0.012, 2.8, 38);
      }
    }, { passive: false });

    this.viewport.addEventListener('touchstart', (e) => {
      this.audio.init();
      if (e.touches.length === 1) {
        const t = e.touches[0];
        this.touchDragId = t.identifier;
        this.lastMouseX = t.clientX;
        this.lastMouseY = t.clientY;
      }
    }, { passive: true });

    this.viewport.addEventListener('touchmove', (e) => {
      for (const t of e.touches) {
        if (t.identifier === this.touchDragId) {
          const dx = t.clientX - (this.lastMouseX ?? t.clientX);
          const dy = t.clientY - (this.lastMouseY ?? t.clientY);
          this.lastMouseX = t.clientX;
          this.lastMouseY = t.clientY;
          if (this.state === 'PLAYING') {
            this._slewByPixels(dx * 1.4, dy * 1.4);
          } else if (this.state === 'INSPECTOR') {
            this.inspYaw -= dx * 0.01;
            this.inspPitch = THREE.MathUtils.clamp(this.inspPitch + dy * 0.008, 0.08, 1.35);
          }
        }
      }
    }, { passive: true });

    this.viewport.addEventListener('touchend', () => {
      this.touchDragId = null;
      this.lastMouseX = null;
      this.lastMouseY = null;
    });

    const touchFire = document.getElementById('touch-fire');
    touchFire.addEventListener('touchstart', (e) => { e.preventDefault(); this.audio.init(); this.isFiring = true; });
    touchFire.addEventListener('touchend', (e) => { e.preventDefault(); this.isFiring = false; });

    document.getElementById('btn-start-mission').addEventListener('click', () => this._startMission());
    document.getElementById('btn-resume').addEventListener('click', () => this._resumeMission());
    document.getElementById('btn-pause').addEventListener('click', () => this._pauseMission());
    document.getElementById('btn-restart').addEventListener('click', () => {
      this._resetMissionEntities();
      this._startMission();
    });
    document.getElementById('btn-debrief-restart').addEventListener('click', () => {
      this._resetMissionEntities();
      this._startMission();
    });
    document.getElementById('btn-endless').addEventListener('click', () => this._continueEndless());

    document.getElementById('btn-set-wp').addEventListener('click', () => {
      this._setSquadWaypoint(this.aimTarget.x, this.aimTarget.z);
    });
    document.getElementById('btn-auto-obj').addEventListener('click', () => {
      this._clearSquadWaypoint(false);
    });

    document.getElementById('btn-polarity').addEventListener('click', () => this._togglePolarity());
    document.getElementById('insp-polarity').addEventListener('click', () => this._togglePolarity());

    document.getElementById('btn-arcade').addEventListener('click', () => this._toggleArcadeMode());
    document.getElementById('btn-brief-arcade').addEventListener('click', () => this._toggleArcadeMode());
    document.getElementById('btn-pause-arcade').addEventListener('click', () => this._toggleArcadeMode());

    document.getElementById('btn-inspector').addEventListener('click', () => this._toggleInspector());
    document.getElementById('btn-brief-inspector').addEventListener('click', () => this._toggleInspector());
    document.getElementById('btn-pause-inspector').addEventListener('click', () => this._toggleInspector());
    document.getElementById('insp-close').addEventListener('click', () => this._toggleInspector());

    document.getElementById('btn-realmap').addEventListener('click', () => this._openRealMapModal());
    document.getElementById('btn-brief-realmap').addEventListener('click', () => this._openRealMapModal());
    document.getElementById('btn-pause-realmap').addEventListener('click', () => this._openRealMapModal());
    document.getElementById('btn-debrief-realmap').addEventListener('click', () => this._openRealMapModal());
    document.getElementById('btn-realmap-close').addEventListener('click', () => this._closeRealMapModal());

    for (let i = 0; i < 3; i++) {
      document.getElementById(`btn-wpn-${i}`).addEventListener('click', () => this._selectWeapon(i));
    }

    document.querySelectorAll('.insp-unit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playRelayClick();
        this._setInspectorUnit(btn.dataset.unit);
      });
    });

    document.querySelectorAll('.preset-ao-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.init();
        if (btn.dataset.preset === 'synthetic') {
          setActiveMap(DEFAULT_MAP_DATA);
          this._buildActiveWorld();
          this._resetMissionEntities();
          this._startMission();
        } else {
          this._loadRealWorldAO(parseFloat(btn.dataset.lat), parseFloat(btn.dataset.lon), btn.dataset.name);
        }
      });
    });

    const triggerSearch = async () => {
      const val = document.getElementById('realmap-input').value;
      if (!val.trim()) return;
      const box = document.getElementById('realmap-status-box');
      const txt = document.getElementById('realmap-status-text');
      const pctEl = document.getElementById('realmap-status-pct');
      const bar = document.getElementById('realmap-status-bar');
      box.classList.remove('hidden-ui');
      txt.textContent = 'Resolving coordinates via OpenStreetMap Nominatim...';
      pctEl.textContent = '5%';
      bar.style.width = '5%';
      try {
        const loc = await RealWorldMapLoader.geocodeQuery(val);
        await this._loadRealWorldAO(loc.lat, loc.lon, loc.name);
      } catch (err) {
        txt.textContent = err.message || 'Location search failed.';
        pctEl.textContent = 'ERR';
      }
    };

    document.getElementById('btn-realmap-search').addEventListener('click', triggerSearch);
    document.getElementById('realmap-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') triggerSearch();
    });
  }

  _onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(dpr);
    this.renderTarget.setSize(Math.floor(w * dpr), Math.floor(h * dpr));

    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();

    this.inspCamera.aspect = w / h;
    this.inspCamera.updateProjectionMatrix();

    this.flirMaterial.uniforms.uResolution.value.set(w * dpr, h * dpr);

    this.reticleCanvas.width = w;
    this.reticleCanvas.height = h;

    const cRect = this.compassCanvas.getBoundingClientRect();
    this.compassCanvas.width = Math.max(240, Math.floor(cRect.width || 320));
    this.compassCanvas.height = 28;
  }

  /* -------------------------------------------------------------------
     MAIN ANIMATION & FLIR COMPOSITE RENDER LOOP
     ------------------------------------------------------------------- */
  animate() {
    requestAnimationFrame(this.animate);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.elapsed += dt;

    this.agcFlash = Math.max(0, this.agcFlash - dt * 1.45);
    this.calibFlicker = Math.max(0, this.calibFlicker - dt * 3.8);
    this.shakeAmp = Math.max(0, this.shakeAmp - dt * 3.2);

    this.flirMaterial.uniforms.uTime.value = this.elapsed;
    this.flirMaterial.uniforms.uBlackHot.value = this.isBlackHot ? 1.0 : 0.0;
    this.flirMaterial.uniforms.uAgcFlash.value = this.agcFlash;
    this.flirMaterial.uniforms.uCalibFlicker.value = this.calibFlicker;

    if (this.state === 'INSPECTOR') {
      this._renderInspector(dt);
      return;
    }

    if (this.state === 'PLAYING') {
      const slewKey = 560 * dt;
      let kx = 0, ky = 0;
      if (this.keys['KeyA'] || this.keys['ArrowLeft']) kx -= slewKey;
      if (this.keys['KeyD'] || this.keys['ArrowRight']) kx += slewKey;
      if (this.keys['KeyW'] || this.keys['ArrowUp']) ky -= slewKey;
      if (this.keys['KeyS'] || this.keys['ArrowDown']) ky += slewKey;
      if (kx !== 0 || ky !== 0) this._slewByPixels(kx, ky);

      this.orbitAngle += this.orbitSpeed * dt;
      this._updateCombat(dt);
    } else if (this.state === 'BRIEFING' || this.state === 'ENDED') {
      // Slow live orbiting backdrop on briefing/debrief screens (frozen while PAUSED)
      this.orbitAngle += this.orbitSpeed * 0.35 * dt;
    }

    const targetFov = WEAPONS[this.weaponIdx].fov;
    if (Math.abs(this.currentFov - targetFov) > 0.05) {
      this.currentFov = THREE.MathUtils.lerp(this.currentFov, targetFov, dt * 10);
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    const camX = this.orbitCenter.x + Math.cos(this.orbitAngle) * this.orbitRadius;
    const camZ = this.orbitCenter.z + Math.sin(this.orbitAngle) * this.orbitRadius;
    const baseY = getTerrainHeight(this.orbitCenter.x, this.orbitCenter.z) + this.orbitAltitude;
    const camY = Math.max(baseY, getTerrainHeight(camX, camZ) + 55);

    const sx = (Math.random() - 0.5) * this.shakeAmp * 1.1;
    const sy = (Math.random() - 0.5) * this.shakeAmp * 1.1;
    this.camera.position.set(camX + sx, camY + sy, camZ);
    this.camera.lookAt(this.aimTarget.x + sx * 0.6, this.aimTarget.y + 1.2 + sy * 0.6, this.aimTarget.z);

    this.renderer.setRenderTarget(this.renderTarget);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene, this.postCamera);

    if (this.state === 'PLAYING') {
      this._updateHUD();
    }
  }

  _renderInspector(dt) {
    if (!this.isDragging) this.inspYaw += dt * 0.32;

    if (this.inspCurrentModel) {
      const item = this.inspCurrentModel;
      const t = this.elapsed;
      if (item.type === 'soldier') {
        const m = item.m;
        const breath = Math.sin(t * 2.2) * 0.03;
        m.torso.rotation.x = 0.04 + breath;
        m.torso.rotation.y = Math.sin(t * 0.9) * 0.08;
        if (m.headGroup) {
          m.headGroup.rotation.y = Math.sin(t * 1.1) * 0.28;
          m.headGroup.rotation.x = Math.sin(t * 0.7) * 0.08;
        }
        if (m.weaponGroup) {
          m.weaponGroup.rotation.x = breath * 1.2;
        }
        if (m.antennaPivot) {
          m.antennaPivot.rotation.x = -0.06 + Math.sin(t * 2.6) * 0.07;
          m.antennaPivot.rotation.z = Math.cos(t * 1.9) * 0.05;
        }
        if (m.scarfTail) {
          m.scarfTail.rotation.x = 0.16 + Math.sin(t * 3.0) * 0.10;
        }
        if (item.role === 'friendly' && m.strobeSprite) {
          const on = (t % 1.08) < 0.12;
          m.strobeSprite.material.opacity = on ? 0.96 : 0;
        }
      } else if (item.type === 'heli') {
        const m = item.m;
        m.mainRotor.rotation.y += dt * 18;
        m.tailRotor.rotation.x += dt * 28;
        const on = (t % 0.95) < 0.12;
        m.strobeSprite.material.opacity = on ? 0.96 : 0;
        // Showcase sliding cabin doors, scanning FLIR ball, door guns & stabilator
        const doorSlide = THREE.MathUtils.lerp(0.22, -1.55, 0.5 + 0.5 * Math.sin(t * 0.55));
        if (m.leftDoor && m.rightDoor) {
          m.leftDoor.position.z = doorSlide;
          m.rightDoor.position.z = doorSlide;
        }
        if (m.flirTurret) m.flirTurret.rotation.y = Math.sin(t * 1.1) * 0.85;
        if (m.stabilator) m.stabilator.rotation.x = 0.28 + Math.sin(t * 0.65) * 0.22;
        if (m.doorGuns) {
          for (const dg of m.doorGuns) {
            dg.pivot.rotation.y = Math.sin(t * 1.3 + dg.side) * 0.45;
          }
        }
        if (m.mainBlades) {
          for (const b of m.mainBlades) b.rotation.x = -0.045;
        }
      } else if (item.type === 'vehicle') {
        const m = item.m;
        for (const w of m.wheels) w.rotation.x += dt * 2.5;
        const steer = Math.sin(t * 0.75) * 0.36;
        if (m.frontSteerPivots) {
          for (const p of m.frontSteerPivots) p.rotation.y = steer;
        }
        if (m.chassis) {
          m.chassis.position.y = Math.sin(t * 22) * 0.008;
          m.chassis.rotation.z = -steer * 0.08;
        }
        if (m.antennaPivot) {
          m.antennaPivot.rotation.x = -0.14 + Math.sin(t * 3.4) * 0.07;
          m.antennaPivot.rotation.z = -steer * 0.35;
        }
        if (m.turret) {
          m.turret.rotation.y = Math.sin(t * 0.8) * 0.72;
          const elev = Math.sin(t * 1.25) * 0.22 - 0.06;
          if (m.gunPitch) m.gunPitch.rotation.x = elev;
          if (m.gunner) {
            m.gunner.torso.rotation.x = 0.12 - elev * 0.35;
            m.gunner.head.rotation.x = elev * 0.6;
          }
        }
        if (m.tailgate && m.canvasFlap) {
          const openCycle = Math.max(0, Math.sin(t * 0.55));
          m.tailgate.rotation.x = -openCycle * 1.35;
          m.canvasFlap.rotation.x = openCycle * 1.15;
        }
      }
    }

    const r = this.inspDist;
    const cy = this.inspTargetY || 1.4;
    this.inspCamera.position.set(
      Math.sin(this.inspYaw) * Math.cos(this.inspPitch) * r,
      cy + Math.sin(this.inspPitch) * r,
      Math.cos(this.inspYaw) * Math.cos(this.inspPitch) * r
    );
    this.inspCamera.lookAt(0, cy, 0);

    this.renderer.setRenderTarget(this.renderTarget);
    this.renderer.render(this.inspScene, this.inspCamera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene, this.postCamera);
  }
}

