import * as THREE from 'three';
import {
  APP_VERSION,
  WEAPONS,
  FPV_DRONES,
  CUSTOM_LEVELS,
  DEFAULT_MAP_DATA,
  activeMap,
  setActiveMap,
  getTerrainHeight,
  formatDMS
} from './constants.js';
import { TacticalAudio } from './audio.js?v=0.5.9';
import { RealWorldMapLoader } from './mapLoader.js';
import { FLIR_VERTEX_SHADER, FLIR_FRAGMENT_SHADER } from './flirShader.js?v=0.5.9';
import { ThermalAssetLib } from './assets.js?v=0.5.9';
import { ArcadeManager } from './arcade.js';
import { LeaderboardManager } from './leaderboard.js?v=0.5.9';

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
    this.leaderboard = new LeaderboardManager();
    this.lbTab = 'personal';
    this.lbBoard = 'REGULATION'; // REGULATION | ENDLESS
    this.lbSort = 'score';       // score | spm
    this.lbVersionFilter = APP_VERSION;
    this.lbModeFilter = 'ARCADE';
    this.lbShowSetup = false;
    this.prevStateBeforeLeaderboard = 'MAIN_MENU';
    this.prevStateBeforeSettings = 'MAIN_MENU';
    this.victoryLeaderboardOpen = false;
    this.lastEndedVictory = false;
    this.onlineSubmittedThisRun = false;
    this.endlessSavedThisRun = false;
    this.playTimeSec = 0;
    this.regulationSnapshot = null;

    this.state = 'MAIN_MENU';
    this.selectedMode = 'REALISTIC'; // REALISTIC | ARCADE | FPV_DRONE | SANDBOX
    this.sandboxMode = false;
    this.fpvMode = false;
    this.fpvDroneIdx = 0;
    this.fpvCooldowns = [0, 0, 0];
    this.fpvActive = null;
    this.fpvSignalLostTimer = 0;
    this.fpvThermalCam = false;
    this.fpvReconZoom = false;
    this.fpvBombs = [];
    this.fpvCockpitRig = null;
    this.fpvCcipRing = null;
    this.fpvActionLatch = false;
    this.currentLevelIdx = 0;        // 0..CUSTOM_LEVELS.length-1, or -1 for Real-World AO
    this.unlockedLevelIdx = this._loadUnlockedLevelIdx();
    this.cutscene = null;
    this.cutsceneGroup = null;
    this.prevStateBeforeInspector = 'SETTINGS';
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
    this._cleanupFpvFlight(false);
    this.fpvCooldowns = [0, 0, 0];
    this.fpvDroneIdx = 0;
    this.fpvReconZoom = false;
    this.weaponCooldowns = [0, 0, 0, 0, 0];
    this.powerups = [];
    this.powerupTimer = 3.5;
    this.swarmMissiles = [];
    this.missileTrails = [];
    this._trailMat = null;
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
    this.navRefreshTimer = 0;
    this.navDirty = true;
    this.roadEntries = [];
    this.footEntries = [];
    this.lastEdgeRadioTime = -20;
    this.manualWaypoint = null;
    this.waypointBeacon = null;
    this.friendlies = [];
    this.enemies = [];
    this.vehicles = [];
    this.debris = [];
    this.projectiles = [];
    this.effects = [];
    this.craters = [];
    this.powerups = [];
    this.powerupTimer = 3.5;
    this.swarmMissiles = [];
    this.missileTrails = [];
    this.heli = null;

    // Restore any demolished buildings back to intact state on mission reset
    let restoredAnyBuilding = false;
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (b.rubbleMesh) {
        this.envGroup.remove(b.rubbleMesh);
        b.rubbleMesh = null;
      }
      if (b.destroyed) {
        b.destroyed = false;
        restoredAnyBuilding = true;
      }
      if (b.maxHp !== undefined) b.hp = b.maxHp;
      if (b.mesh) b.mesh.visible = true;
    }
    if (restoredAnyBuilding && this.navGrid) {
      this._buildNavGrid();
    }

    this._initRendererAndScenes();
    this._buildActiveWorld();
    this._initInspectorScene();
    this._setInspectorUnit('friendly');
    this._resetMissionEntities();
    this._bindEvents();
    this._onResize();
    this._initMainMenuUI();

    this.animate = this.animate.bind(this);
    requestAnimationFrame(this.animate);
  }

  _loadUnlockedLevelIdx() {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('ac130_unlocked_level_v1') : null;
      const n = parseInt(raw, 10);
      if (Number.isFinite(n) && n >= 0) return Math.min(CUSTOM_LEVELS.length - 1, n);
    } catch {}
    return 0;
  }

  _saveUnlockedLevelIdx(idx) {
    this.unlockedLevelIdx = THREE.MathUtils.clamp(idx, 0, CUSTOM_LEVELS.length - 1);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('ac130_unlocked_level_v1', String(this.unlockedLevelIdx));
      }
    } catch {}
  }

  _initMainMenuUI() {
    const verEl = document.getElementById('menu-version-tag');
    if (verEl) verEl.textContent = `RELEASE v${APP_VERSION}`;
    this._syncMainMenuAuthUI();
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
        uFpvAnalog: { value: 0 },
        uFpvStatic: { value: 0 },
        uFpvSignalLost: { value: 0 },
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
    // Attach camera to scene so first-person FPV cockpit arms/props render in camera space
    this.scene.add(this.camera);
    if (typeof this.assets.createFpvCockpitRig === 'function') {
      this.fpvCockpitRig = this.assets.createFpvCockpitRig();
      this.camera.add(this.fpvCockpitRig.root);
    }
    // Live orbiting AC-130H Spectre gunship visible circling overhead during FPV drone flight
    if (typeof this.assets.createAC130Model === 'function') {
      this.orbitGunship = this.assets.createAC130Model();
      this.orbitGunship.root.visible = false;
      this.scene.add(this.orbitGunship.root);
    }
    this._initFpvCcipRing();
    this._initWaypointBeacon();
  }

  _initFpvCcipRing() {
    const g = new THREE.Group();
    g.visible = false;
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const outer = new THREE.Mesh(this.assets.geo.ring, mat);
    outer.rotation.x = -Math.PI / 2;
    outer.scale.setScalar(3.6);
    g.add(outer);

    const inner = new THREE.Mesh(this.assets.geo.ring, mat.clone());
    inner.rotation.x = -Math.PI / 2;
    inner.scale.setScalar(0.85);
    g.add(inner);

    this.scene.add(g);
    this.fpvCcipRing = { group: g, outer, inner };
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
    this._buildSpawnEntries();

    this.orbitAltitude = 142 + (activeMap.orbitAltOffset || 0);
    const hudAo = document.getElementById('hud-ao-label');
    if (hudAo) hudAo.textContent = `AO: ${activeMap.name}`;
  }

  _createHorizonTerrainGeometry(innerHalf = 220, outerHalf = 960, innerSegs = 172, outerSegs = 28) {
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
    const uvs = new Float32Array(n * n * 2);
    let ptr = 0;
    let uvPtr = 0;
    const uvScale = 1 / 42;
    for (let iz = 0; iz < n; iz++) {
      const z = coords[iz];
      for (let ix = 0; ix < n; ix++) {
        const x = coords[ix];
        positions[ptr++] = x;
        positions[ptr++] = 0;
        positions[ptr++] = z;
        uvs[uvPtr++] = x * uvScale;
        uvs[uvPtr++] = z * uvScale;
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
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    return geo;
  }

  _makeWorldTiledBoxGeo(w, h, d, tileW = 14, tileH = 11.5) {
    const geo = new THREE.BoxGeometry(w, h, d);
    const uv = geo.attributes && geo.attributes.uv;
    if (!uv || !uv.array) return geo;
    // BoxGeometry face order: +X (d x h), -X (d x h), +Y (w x d), -Y (w x d), +Z (w x h), -Z (w x h)
    const faceScales = [
      [Math.max(1, d / tileW), Math.max(0.5, h / tileH)],
      [Math.max(1, d / tileW), Math.max(0.5, h / tileH)],
      [Math.max(1, w / tileW), Math.max(1, d / tileW)],
      [Math.max(1, w / tileW), Math.max(1, d / tileW)],
      [Math.max(1, w / tileW), Math.max(0.5, h / tileH)],
      [Math.max(1, w / tileW), Math.max(0.5, h / tileH)]
    ];
    for (let f = 0; f < 6; f++) {
      const [su, sv] = faceScales[f];
      for (let v = 0; v < 4; v++) {
        const idx = (f * 4 + v) * 2;
        uv.array[idx] *= su;
        uv.array[idx + 1] *= sv;
      }
    }
    uv.needsUpdate = true;
    return geo;
  }

  _smoothRoadPolyline(pts) {
    // Corner-preserving Chaikin curve pass so curved OSM roads flow smoothly without jagged facets
    if (!pts || pts.length < 3) return pts || [];
    const out = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const c = pts[i + 1];
      const v1x = b.x - a.x, v1z = b.z - a.z;
      const v2x = c.x - b.x, v2z = c.z - b.z;
      const l1 = Math.hypot(v1x, v1z);
      const l2 = Math.hypot(v2x, v2z);
      if (l1 < 0.8 || l2 < 0.8) {
        out.push(b);
        continue;
      }
      const dot = (v1x * v2x + v1z * v2z) / (l1 * l2);
      // Smooth moderate bends while preserving crisp right-angle street corners
      if (dot > 0.2 && dot < 0.996) {
        const pull1 = Math.min(0.24, 3.2 / l1);
        const pull2 = Math.min(0.24, 3.2 / l2);
        out.push({ x: b.x - v1x * pull1, z: b.z - v1z * pull1 });
        out.push({ x: b.x + v2x * pull2, z: b.z + v2z * pull2 });
      } else {
        out.push(b);
      }
    }
    out.push(pts[pts.length - 1]);
    return out;
  }

  _buildRoadRibbons(roads, maxHalfExtent = 265, opts = {}) {
    if (!Array.isArray(roads) || roads.length === 0) return;

    const yOffset = opts.yOffset !== undefined ? opts.yOffset : 0.14;
    const polyFactor = opts.polyFactor !== undefined ? opts.polyFactor : -2;
    const vRepeatLen = opts.vRepeatLen !== undefined ? opts.vRepeatLen : 18.0;
    const roadMapTex = opts.texture || this.assets.roadTex || null;
    const colorHex = opts.color !== undefined ? opts.color : 0xb8b8b8;

    const positions = [];
    const uvs = [];
    const indices = [];
    let vertBase = 0;

    for (let ri = 0; ri < roads.length; ri++) {
      const r = roads[ri];
      if (!r.pts || r.pts.length < 2) continue;
      const halfW = Math.max(1.8, (r.width || 6.4) * 0.54);
      const smoothPts = this._smoothRoadPolyline(r.pts);

      // Densify polyline every ~2.2m so asphalt ribbons drape cleanly across elevation without facets
      const dense = [];
      for (let pi = 0; pi < smoothPts.length - 1; pi++) {
        const a = smoothPts[pi];
        const b = smoothPts[pi + 1];
        const segLen = Math.hypot(b.x - a.x, b.z - a.z);
        if (segLen < 0.25) continue;
        const steps = Math.max(1, Math.ceil(segLen / 2.2));
        for (let s = 0; s < steps; s++) {
          const t = s / steps;
          dense.push({
            x: a.x + (b.x - a.x) * t,
            z: a.z + (b.z - a.z) * t
          });
        }
      }
      const lastPt = smoothPts[smoothPts.length - 1];
      dense.push({ x: lastPt.x, z: lastPt.z });
      if (dense.length < 2) continue;

      let accLen = 0;
      const roadStartVert = vertBase;
      for (let i = 0; i < dense.length; i++) {
        const cur = dense[i];
        const prev = i > 0 ? dense[i - 1] : cur;
        const next = i < dense.length - 1 ? dense[i + 1] : cur;

        if (i > 0) accLen += Math.hypot(cur.x - prev.x, cur.z - prev.z);

        // Compute normalized incoming & outgoing segment normals for proper miter width compensation
        let tx1 = cur.x - prev.x, tz1 = cur.z - prev.z;
        let tx2 = next.x - cur.x, tz2 = next.z - cur.z;
        const l1 = Math.hypot(tx1, tz1);
        const l2 = Math.hypot(tx2, tz2);
        if (l1 > 1e-4) { tx1 /= l1; tz1 /= l1; } else { tx1 = tx2; tz1 = tz2; }
        if (l2 > 1e-4) { tx2 /= l2; tz2 /= l2; } else { tx2 = tx1; tz2 = tz1; }
        if (Math.hypot(tx1, tz1) < 1e-4) { tx1 = 1; tz1 = 0; tx2 = 1; tz2 = 0; }

        let nx = -(tz1 + tz2);
        let nz = (tx1 + tx2);
        const nLen = Math.hypot(nx, nz);
        if (nLen < 1e-4) {
          nx = -tz1;
          nz = tx1;
        } else {
          nx /= nLen;
          nz /= nLen;
        }
        // Prevent road width pinching on curved bends
        const segNx = -tz1;
        const segNz = tx1;
        const miterDot = Math.max(0.68, nx * segNx + nz * segNz);
        const effHalfW = halfW * Math.min(1.42, 1.0 / miterDot);

        const lx = THREE.MathUtils.clamp(cur.x - nx * effHalfW, -maxHalfExtent, maxHalfExtent);
        const lz = THREE.MathUtils.clamp(cur.z - nz * effHalfW, -maxHalfExtent, maxHalfExtent);
        const rx = THREE.MathUtils.clamp(cur.x + nx * effHalfW, -maxHalfExtent, maxHalfExtent);
        const rz = THREE.MathUtils.clamp(cur.z + nz * effHalfW, -maxHalfExtent, maxHalfExtent);

        const cY = this._getGroundHeight(cur.x, cur.z);
        const lY = Math.max(cY - 0.30, this._getGroundHeight(lx, lz)) + yOffset;
        const rY = Math.max(cY - 0.30, this._getGroundHeight(rx, rz)) + yOffset;

        const vCoord = accLen / vRepeatLen;
        positions.push(lx, lY, lz, rx, rY, rz);
        uvs.push(0, vCoord, 1, vCoord);
        vertBase += 2;

        if (i > 0) {
          const i0 = roadStartVert + (i - 1) * 2;
          const i1 = i0 + 1;
          const i2 = i0 + 2;
          const i3 = i0 + 3;
          indices.push(i0, i2, i1, i1, i2, i3);
        }
      }
    }

    if (positions.length === 0) return;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
    geo.setIndex(new THREE.BufferAttribute(new Uint32Array(indices), 1));
    geo.computeVertexNormals();

    const mat = new THREE.MeshLambertMaterial({
      color: colorHex,
      map: roadMapTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: polyFactor,
      polygonOffsetUnits: polyFactor
    });
    const roadMesh = new THREE.Mesh(geo, mat);
    this.envGroup.add(roadMesh);
  }

  _buildRoadIntersections(roads, maxHalfExtent = 250) {
    if (!Array.isArray(roads) || roads.length < 2 || !this.assets.roadInterTex) return;

    // Cluster shared/crossing OSM road nodes within a 3m grid cell
    const nodeBuckets = new Map();
    for (let ri = 0; ri < roads.length; ri++) {
      const r = roads[ri];
      if (!r.pts || r.drivable === false) continue;
      for (let pi = 0; pi < r.pts.length; pi++) {
        const pt = r.pts[pi];
        if (Math.abs(pt.x) > maxHalfExtent - 6 || Math.abs(pt.z) > maxHalfExtent - 6) continue;
        const key = `${Math.round(pt.x / 3)},${Math.round(pt.z / 3)}`;
        let b = nodeBuckets.get(key);
        if (!b) {
          b = { x: pt.x, z: pt.z, roads: new Set(), maxW: r.width || 5.0, dirX: 1, dirZ: 0 };
          nodeBuckets.set(key, b);
        }
        b.roads.add(ri);
        if ((r.width || 5.0) > b.maxW) {
          b.maxW = r.width || 5.0;
          const next = r.pts[Math.min(r.pts.length - 1, pi + 1)];
          const prev = r.pts[Math.max(0, pi - 1)];
          const dx = next.x - prev.x;
          const dz = next.z - prev.z;
          const dl = Math.hypot(dx, dz);
          if (dl > 0.5) { b.dirX = dx / dl; b.dirZ = dz / dl; }
        }
      }
    }

    const junctions = [];
    for (const b of nodeBuckets.values()) {
      if (b.roads.size < 2) continue;
      // Avoid overlapping pads within 9m of an already placed junction
      let tooClose = false;
      for (let j = 0; j < junctions.length; j++) {
        if (Math.hypot(junctions[j].x - b.x, junctions[j].z - b.z) < 9.5) {
          tooClose = true;
          break;
        }
      }
      if (!tooClose) junctions.push(b);
      if (junctions.length >= 64) break;
    }
    if (junctions.length === 0) return;

    const padGeo = new THREE.PlaneGeometry(1, 1);
    padGeo.rotateX(-Math.PI / 2);
    const padMat = new THREE.MeshLambertMaterial({
      color: 0xbcbcbc,
      map: this.assets.roadInterTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4
    });

    for (let i = 0; i < junctions.length; i++) {
      const j = junctions[i];
      const sz = Math.max(7.2, j.maxW * 1.65);
      const gy = this._getGroundHeight(j.x, j.z);
      const pad = new THREE.Mesh(padGeo, padMat);
      pad.scale.set(sz, 1, sz);
      pad.position.set(j.x, gy + 0.21, j.z);
      pad.rotation.y = -Math.atan2(j.dirZ, j.dirX);
      this.envGroup.add(pad);
    }
  }

  _scatterRoadStreetlights(roads, maxHalfExtent = 235) {
    if (!Array.isArray(roads) || roads.length === 0) return;

    const lampPts = [];
    const maxLamps = 110;
    for (let ri = 0; ri < roads.length && lampPts.length < maxLamps; ri++) {
      const r = roads[ri];
      if (!r.pts || r.pts.length < 2) continue;
      const halfW = Math.max(2.8, (r.width || 6.0) * 0.58);
      let acc = 12;
      let sideToggle = ri % 2 === 0 ? 1 : -1;

      for (let pi = 0; pi < r.pts.length - 1 && lampPts.length < maxLamps; pi++) {
        const a = r.pts[pi];
        const b = r.pts[pi + 1];
        const segLen = Math.hypot(b.x - a.x, b.z - a.z);
        if (segLen < 1) continue;
        const tx = (b.x - a.x) / segLen;
        const tz = (b.z - a.z) / segLen;
        const nx = -tz;
        const nz = tx;

        let d = acc;
        while (d < segLen && lampPts.length < maxLamps) {
          const px = a.x + tx * d + nx * (halfW + 0.85) * sideToggle;
          const pz = a.z + tz * d + nz * (halfW + 0.85) * sideToggle;
          if (
            Math.abs(px) < maxHalfExtent &&
            Math.abs(pz) < maxHalfExtent &&
            !this._isBlockedByBuilding(px, pz, 1.8) &&
            !this._isBlockedByWater(px, pz)
          ) {
            lampPts.push({ x: px, z: pz, nx: -nx * sideToggle, nz: -nz * sideToggle });
          }
          sideToggle = -sideToggle;
          d += 28;
        }
        acc = Math.max(0, d - segLen);
      }
    }

    if (lampPts.length === 0) return;

    const poleMat = new THREE.MeshLambertMaterial({ color: 0x626262 });
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xeaeaea });
    const poles = new THREE.InstancedMesh(this.assets.geo.cyl8, poleMat, lampPts.length);
    const bulbs = new THREE.InstancedMesh(this.assets.geo.box, bulbMat, lampPts.length);
    const dummy = new THREE.Object3D();

    for (let i = 0; i < lampPts.length; i++) {
      const lp = lampPts[i];
      const gy = this._getGroundHeight(lp.x, lp.z);
      dummy.position.set(lp.x, gy + 3.4, lp.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(0.18, 6.8, 0.18);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);

      // Streetlight cantilever arm & warm glowing lamp head leaning slightly over road
      dummy.position.set(lp.x + lp.nx * 0.75, gy + 6.75, lp.z + lp.nz * 0.75);
      dummy.rotation.set(0, Math.atan2(lp.nx, lp.nz), 0);
      dummy.scale.set(0.32, 0.18, 1.25);
      dummy.updateMatrix();
      bulbs.setMatrixAt(i, dummy.matrix);
    }

    poles.instanceMatrix.needsUpdate = true;
    bulbs.instanceMatrix.needsUpdate = true;
    this.envGroup.add(poles, bulbs);
  }

  _scatterTerrainClutter(seedStart = 31337) {
    // Instanced rocky boulders & low thermal scrub bushes for richer ground micro-relief
    const rockMat = new THREE.MeshLambertMaterial({ color: 0x6c6c6c });
    const scrubMat = new THREE.MeshLambertMaterial({ color: 0x464646 });
    const rockGeo = new THREE.DodecahedronGeometry ? new THREE.DodecahedronGeometry(1.0, 0) : this.assets.geo.sphere8;

    const maxRocks = 90;
    const maxScrub = 130;
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, maxRocks);
    const scrubs = new THREE.InstancedMesh(this.assets.geo.sphere8, scrubMat, maxScrub);

    let seed = seedStart;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const lzPt = activeMap.waypoints.LZ;
    const roads = this._getActiveRoads();
    const dummy = new THREE.Object3D();
    const nearRoad = (x, z, pad) => {
      for (let ri = 0; ri < roads.length; ri++) {
        const pts = roads[ri].pts || [];
        for (let pi = 0; pi < pts.length - 1; pi++) {
          if (this._distToSegment(x, z, pts[pi].x, pts[pi].z, pts[pi + 1].x, pts[pi + 1].z) < pad) return true;
        }
      }
      return false;
    };

    let rPlaced = 0;
    for (let attempt = 0; attempt < maxRocks * 4 && rPlaced < maxRocks; attempt++) {
      const x = (rand() - 0.5) * 380;
      const z = (rand() - 0.5) * 380;
      if (Math.hypot(x - lzPt.x, z - lzPt.y) < 18) continue;
      if (nearRoad(x, z, 8.2) || this._isBlockedByBuilding(x, z, 4.0) || this._isBlockedByWater(x, z)) continue;
      const gy = getTerrainHeight(x, z);
      const sx = 0.75 + rand() * 1.9;
      const sy = 0.45 + rand() * 1.1;
      const sz = 0.75 + rand() * 1.8;
      dummy.position.set(x, gy + sy * 0.25, z);
      dummy.rotation.set(rand() * 0.6, rand() * Math.PI * 2, rand() * 0.6);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      rocks.setMatrixAt(rPlaced++, dummy.matrix);
    }

    let sPlaced = 0;
    for (let attempt = 0; attempt < maxScrub * 3 && sPlaced < maxScrub; attempt++) {
      const x = (rand() - 0.5) * 360;
      const z = (rand() - 0.5) * 360;
      if (Math.hypot(x - lzPt.x, z - lzPt.y) < 16) continue;
      if (nearRoad(x, z, 7.2) || this._isBlockedByBuilding(x, z, 3.0) || this._isBlockedByWater(x, z)) continue;
      const gy = getTerrainHeight(x, z);
      const sc = 0.9 + rand() * 1.7;
      dummy.position.set(x, gy + sc * 0.28, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(sc * 1.35, sc * 0.65, sc * 1.25);
      dummy.updateMatrix();
      scrubs.setMatrixAt(sPlaced++, dummy.matrix);
    }

    rocks.count = rPlaced;
    scrubs.count = sPlaced;
    rocks.instanceMatrix.needsUpdate = true;
    scrubs.instanceMatrix.needsUpdate = true;
    this.envGroup.add(rocks, scrubs);
  }

  _scatterHorizonTrees(minR, maxR, count, seedStart = 9101) {
    const trunkMat = new THREE.MeshLambertMaterial({ color: 0x484848 });
    const foliageMat = new THREE.MeshLambertMaterial({ color: 0x5c5c5c });
    const foliageUpperMat = new THREE.MeshLambertMaterial({ color: 0x6a6a6a });
    const lowerCone = new THREE.ConeGeometry(2.6, 5.4, 7);
    const upperCone = new THREE.ConeGeometry(1.75, 4.6, 7);

    const trunks = new THREE.InstancedMesh(this.assets.geo.cyl8, trunkMat, count);
    const lowerCrowns = new THREE.InstancedMesh(lowerCone, foliageMat, count);
    const upperCrowns = new THREE.InstancedMesh(upperCone, foliageUpperMat, count);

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
      dummy.scale.set(0.58 * sc, 2.4 * sc, 0.58 * sc);
      dummy.updateMatrix();
      trunks.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(x, gy + 3.8 * sc, z);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      lowerCrowns.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(x, gy + 6.4 * sc, z);
      dummy.rotation.set(0, rotY + 0.45, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      upperCrowns.setMatrixAt(placed, dummy.matrix);

      placed++;
    }

    trunks.count = placed;
    lowerCrowns.count = placed;
    upperCrowns.count = placed;
    trunks.instanceMatrix.needsUpdate = true;
    lowerCrowns.instanceMatrix.needsUpdate = true;
    upperCrowns.instanceMatrix.needsUpdate = true;
    this.envGroup.add(trunks, lowerCrowns, upperCrowns);
  }

  _buildSyntheticEnvironment() {
    const terrainGeo = this._createHorizonTerrainGeometry(220, 960, 172, 28);

    const pos = terrainGeo.attributes.position;
    const colors = new Float32Array(pos.count * 3);

    const creek = activeMap.creekSpec || null;
    const lzPt = activeMap.waypoints.LZ;
    const roadSegs = [];
    const activeRoads = Array.isArray(activeMap.roads) ? activeMap.roads : [];
    for (let ri = 0; ri < activeRoads.length; ri++) {
      const r = activeRoads[ri];
      if (!r.pts || r.pts.length < 2) continue;
      const halfW = Math.max(2.6, (r.width || 6.4) * 0.55);
      for (let pi = 0; pi < r.pts.length - 1; pi++) {
        roadSegs.push({
          x1: r.pts[pi].x, z1: r.pts[pi].z,
          x2: r.pts[pi + 1].x, z2: r.pts[pi + 1].z,
          halfW
        });
      }
    }

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = getTerrainHeight(x, z);
      pos.setY(i, y);

      // Compute local terrain slope so steep rocky cliffs/ridges carry sharper thermal stone contrast
      const slopeX = (getTerrainHeight(x + 2.5, z) - y) / 2.5;
      const slopeZ = (getTerrainHeight(x, z + 2.5) - y) / 2.5;
      const slopeMag = Math.min(1.0, Math.hypot(slopeX, slopeZ) * 0.85);

      const distCenter = Math.hypot(x, z);
      let heat = 0.245 + Math.sin(x * 0.055) * Math.cos(z * 0.055) * 0.038;
      heat += Math.sin(x * 0.14 - z * 0.11) * 0.018;
      heat += THREE.MathUtils.clamp(y * 0.008, -0.05, 0.11);
      heat += slopeMag * 0.075; // exposed rock/cliff warmth

      let distCreek = 999;
      let creekFade = 0;
      if (creek) {
        creekFade = 1 - THREE.MathUtils.smoothstep(distCenter, 225, 360);
        const creekCenter = creek.xBase + Math.sin(z * creek.freq) * creek.amp;
        distCreek = Math.abs(x - creekCenter);
        if (distCreek < creek.width + 2.5 && creekFade > 0.01) {
          // Damp cool silt bank transitioning to cold flowing water core
          const bankMask = (1 - THREE.MathUtils.smoothstep(distCreek, creek.width * 0.65, creek.width + 2.5)) * creekFade;
          heat = THREE.MathUtils.lerp(heat, 0.15, bankMask * 0.75);
          if (distCreek < creek.width) {
            const wMask = (1 - THREE.MathUtils.smoothstep(distCreek, 2.2, creek.width)) * creekFade;
            heat = THREE.MathUtils.lerp(heat, 0.065, wMask);
          }
        }
      }

      // Subtle warm graded earth shoulder beneath the 3D asphalt road ribbons
      const roadFade = 1 - THREE.MathUtils.smoothstep(distCenter, 255, 390);
      if (roadFade > 0.01 && roadSegs.length > 0) {
        let shoulderMask = 0;
        for (let si = 0; si < roadSegs.length; si++) {
          const s = roadSegs[si];
          const d = this._distToSegment(x, z, s.x1, s.z1, s.x2, s.z2);
          if (d < s.halfW + 3.6) {
            shoulderMask = Math.max(shoulderMask, 1 - THREE.MathUtils.smoothstep(d, s.halfW * 0.8, s.halfW + 3.6));
          }
        }
        if (shoulderMask > 0 && (!creek || distCreek > 5.0 || creekFade < 0.2)) {
          heat = THREE.MathUtils.lerp(heat, 0.34, shoulderMask * roadFade * 0.75);
        }
      }

      const distLZ = Math.hypot(x - lzPt.x, z - lzPt.y);
      if (distLZ < 16) {
        heat = THREE.MathUtils.lerp(heat, 0.35, 1 - THREE.MathUtils.smoothstep(distLZ, 11, 16));
      }

      const outerMottle = Math.sin(x * 0.015 - z * 0.012) * Math.cos(z * 0.018 + x * 0.01) * 0.036;
      const micro = (Math.sin(x * 0.73 + z * 0.41) * Math.cos(z * 0.67 - x * 0.29)) * 0.022;
      heat = THREE.MathUtils.clamp(heat + micro + outerMottle * THREE.MathUtils.smoothstep(distCenter, 190, 380), 0.055, 0.52);

      colors[i * 3] = heat;
      colors[i * 3 + 1] = heat;
      colors[i * 3 + 2] = heat;
    }

    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    terrainGeo.computeVertexNormals();
    this.envGroup.add(new THREE.Mesh(
      terrainGeo,
      new THREE.MeshLambertMaterial({
        vertexColors: true,
        map: this.assets.terrainDetailTex || null
      })
    ));

    // Crisp 3D terrain-conforming asphalt roads with lane markings, curbs & tire tracks
    this._buildRoadRibbons(activeRoads, 265);

    if (activeMap.bridgeSpec) {
      this._buildBridge(activeMap.bridgeSpec.x, activeMap.bridgeSpec.z);
    }

    const matWall = new THREE.MeshLambertMaterial({ color: 0xa4a4a4, map: this.assets.facadeTex || null });
    const matWallAlt = new THREE.MeshLambertMaterial({ color: 0xb6b6b6, map: this.assets.facadeTex || null });
    const matPlinth = new THREE.MeshLambertMaterial({ color: 0x686868 });
    const matParapet = new THREE.MeshLambertMaterial({ color: 0x8c8c8c });
    const matRoofCool = new THREE.MeshLambertMaterial({ color: 0x626262, map: this.assets.roofTex || null });
    const matRoofWarm = new THREE.MeshLambertMaterial({ color: 0x868686, map: this.assets.roofTex || null });
    const matHvacHousing = new THREE.MeshLambertMaterial({ color: 0x989898 });
    const matHvacWarm = new THREE.MeshBasicMaterial({ color: 0xc8c8c8 });
    const matFanDark = new THREE.MeshLambertMaterial({ color: 0x262626 });
    const matShadowApron = new THREE.MeshBasicMaterial({
      color: 0x282828,
      transparent: true,
      opacity: 0.38,
      depthWrite: false
    });
    const matFence = new THREE.MeshLambertMaterial({ color: 0x8c8c8c, map: this.assets.wallTex || null });
    const matPilaster = new THREE.MeshLambertMaterial({ color: 0x9c9c9c });
    const matSandbag = new THREE.MeshLambertMaterial({ color: 0x747474 });
    const matSandbagAlt = new THREE.MeshLambertMaterial({ color: 0x666666 });

    const addBuilding = (x, z, w, h, d, rotY = 0, warmRoof = false) => {
      const gy = getTerrainHeight(x, z);
      const g = new THREE.Group();
      g.position.set(x, gy, z);
      g.rotation.y = rotY;

      // Deterministic style hash per building for rooftop variety
      const styleHash = Math.abs(Math.round(x * 13 + z * 29 + w * 7));

      // Subtle thermal contact shadow apron grounding the building footprint
      const apron = new THREE.Mesh(this.assets.geo.box, matShadowApron);
      apron.scale.set(w + 2.4, 0.08, d + 2.4);
      apron.position.y = 0.08;
      g.add(apron);

      // Concrete foundation plinth extending cleanly into sloped terrain
      const plinth = new THREE.Mesh(this.assets.geo.box, matPlinth);
      plinth.scale.set(w + 0.45, 2.2, d + 0.45);
      plinth.position.y = -0.35;
      g.add(plinth);

      // Textured multi-story building facade with world-scaled window bays
      const bodyGeo = this._makeWorldTiledBoxGeo(w, h, d, 13.5, 10.5);
      const body = new THREE.Mesh(bodyGeo, warmRoof ? matWallAlt : matWall);
      body.position.y = h * 0.5 - 0.15;
      g.add(body);

      // Recessed tar-and-gravel roof deck
      const roofGeo = this._makeWorldTiledBoxGeo(w - 0.4, 0.32, d - 0.4, 11, 11);
      const roof = new THREE.Mesh(roofGeo, warmRoof ? matRoofWarm : matRoofCool);
      roof.position.y = h - 0.12;
      g.add(roof);

      // 3D Raised Perimeter Parapet Walls framing the rooftop
      const pH = 0.72;
      const pT = 0.42;
      const pY = h + pH * 0.5 - 0.18;
      for (const sz of [-(d * 0.5 - pT * 0.5), d * 0.5 - pT * 0.5]) {
        const wallZ = new THREE.Mesh(this.assets.geo.box, matParapet);
        wallZ.scale.set(w + 0.16, pH, pT);
        wallZ.position.set(0, pY, sz);
        g.add(wallZ);
      }
      for (const sx of [-(w * 0.5 - pT * 0.5), w * 0.5 - pT * 0.5]) {
        const wallX = new THREE.Mesh(this.assets.geo.box, matParapet);
        wallX.scale.set(pT, pH, d - pT * 2 + 0.16);
        wallX.position.set(sx, pY, 0);
        g.add(wallX);
      }

      // Detailed Rooftop HVAC Chiller Unit (housing + dark circular fan intake + warm vent)
      const hvacW = Math.min(2.6, w * 0.24);
      const hvacD = Math.min(2.1, d * 0.22);
      const hvacX = w * 0.22 * (styleHash % 2 === 0 ? 1 : -1);
      const hvacZ = d * 0.18;
      const hvacBox = new THREE.Mesh(this.assets.geo.box, matHvacHousing);
      hvacBox.scale.set(hvacW, 0.95, hvacD);
      hvacBox.position.set(hvacX, h + 0.48, hvacZ);
      g.add(hvacBox);
      const hvacVent = new THREE.Mesh(this.assets.geo.box, matHvacWarm);
      hvacVent.scale.set(hvacW * 0.72, 0.22, hvacD * 0.35);
      hvacVent.position.set(hvacX, h + 0.98, hvacZ - hvacD * 0.22);
      g.add(hvacVent);
      const fan = new THREE.Mesh(this.assets.geo.cyl12, matFanDark);
      fan.scale.set(Math.min(hvacW, hvacD) * 0.55, 0.14, Math.min(hvacW, hvacD) * 0.55);
      fan.position.set(hvacX, h + 0.96, hvacZ + hvacD * 0.16);
      g.add(fan);

      // Rooftop Stairwell Bulkhead / Access Penthouse on larger buildings
      if (w * d >= 110) {
        const bhW = Math.min(3.4, w * 0.28);
        const bhD = Math.min(3.0, d * 0.26);
        const bhX = -hvacX * 0.95;
        const bhZ = -d * 0.20;
        const bh = new THREE.Mesh(this.assets.geo.box, matParapet);
        bh.scale.set(bhW, 1.85, bhD);
        bh.position.set(bhX, h + 0.92, bhZ);
        g.add(bh);
        const bhCap = new THREE.Mesh(this.assets.geo.box, matRoofCool);
        bhCap.scale.set(bhW + 0.25, 0.22, bhD + 0.25);
        bhCap.position.set(bhX, h + 1.92, bhZ);
        g.add(bhCap);
      }

      // Secondary architectural silhouette accent (water tank / comms mast / skylights)
      if (styleHash % 3 === 0) {
        // Elevated cylindrical rooftop water tank on steel frame
        const tx = -w * 0.26;
        const tz = d * 0.24;
        const legs = new THREE.Mesh(this.assets.geo.box, matPlinth);
        legs.scale.set(1.1, 0.85, 1.1);
        legs.position.set(tx, h + 0.42, tz);
        g.add(legs);
        const tank = new THREE.Mesh(this.assets.geo.cyl12, matHvacHousing);
        tank.scale.set(1.65, 1.65, 1.65);
        tank.position.set(tx, h + 1.55, tz);
        g.add(tank);
      } else if (styleHash % 3 === 1 && h >= 8.0) {
        // Tall rooftop communications mast + dish
        const mx = w * 0.34;
        const mz = -d * 0.32;
        const mast = new THREE.Mesh(this.assets.geo.cyl8, matParapet);
        mast.scale.set(0.18, 4.2, 0.18);
        mast.position.set(mx, h + 2.1, mz);
        g.add(mast);
        const dish = new THREE.Mesh(this.assets.geo.hemiDome, matHvacWarm);
        dish.scale.set(1.2, 0.55, 1.2);
        dish.rotation.x = 0.85;
        dish.position.set(mx, h + 2.9, mz + 0.35);
        g.add(dish);
      } else if (w >= 12) {
        // Industrial rooftop skylight strips
        for (const sx of [-w * 0.18, w * 0.18]) {
          const sk = new THREE.Mesh(this.assets.geo.box, matFanDark);
          sk.scale.set(w * 0.24, 0.28, d * 0.18);
          sk.position.set(sx, h + 0.12, -d * 0.22);
          g.add(sk);
        }
      }

      // Entry awning / loading dock canopy along front facade
      const awning = new THREE.Mesh(this.assets.geo.box, matPlinth);
      awning.scale.set(Math.min(4.2, w * 0.38), 0.24, 1.4);
      awning.position.set(0, 2.9, d * 0.5 + 0.65);
      g.add(awning);

      this.envGroup.add(g);
      const maxHp = Math.round(280 + w * d * 1.35);
      this.buildings.push({
        type: 'obb',
        kind: 'building',
        x,
        z,
        hw: w * 0.5,
        hd: d * 0.5,
        cos: Math.cos(-rotY),
        sin: Math.sin(-rotY),
        wCos: Math.cos(rotY),
        wSin: Math.sin(rotY),
        radius: Math.hypot(w * 0.5, d * 0.5),
        height: h,
        hp: maxHp,
        maxHp,
        destroyed: false,
        mesh: g,
        rubbleMesh: null
      });
    };

    const addWall = (x, z, w, h, d, rotY = 0) => {
      const g = new THREE.Group();
      g.position.set(x, getTerrainHeight(x, z), z);
      g.rotation.y = rotY;

      const longAxisX = w >= d;
      const span = longAxisX ? w : d;
      const wallGeo = this._makeWorldTiledBoxGeo(w, h, d, 5.5, 2.5);
      const m = new THREE.Mesh(wallGeo, matFence);
      m.position.y = h * 0.5 - 0.35;
      g.add(m);

      // Structural concrete pilasters every ~6.5m along the compound wall
      const pilCount = Math.max(2, Math.floor(span / 6.5) + 1);
      for (let pi = 0; pi < pilCount; pi++) {
        const off = -span * 0.5 + (pi / (pilCount - 1)) * span;
        const pil = new THREE.Mesh(this.assets.geo.box, matPilaster);
        pil.scale.set(longAxisX ? 0.85 : w + 0.38, h + 0.28, longAxisX ? d + 0.38 : 0.85);
        pil.position.set(longAxisX ? off : 0, h * 0.5 - 0.22, longAxisX ? 0 : off);
        g.add(pil);
      }

      this.envGroup.add(g);
      this.buildings.push({
        type: 'obb',
        kind: 'wall',
        x,
        z,
        hw: w * 0.5,
        hd: d * 0.5,
        cos: Math.cos(-rotY),
        sin: Math.sin(-rotY),
        wCos: Math.cos(rotY),
        wSin: Math.sin(rotY),
        radius: Math.hypot(w * 0.5, d * 0.5),
        height: h,
        hp: 165,
        maxHp: 165,
        destroyed: false,
        mesh: g,
        rubbleMesh: null
      });
    };

    const addSandbagNest = (x, z, rotY = 0) => {
      const g = new THREE.Group();
      g.position.set(x, getTerrainHeight(x, z), z);
      g.rotation.y = rotY;
      // Staggered two-course individual sandbag wall (U-shaped fighting position)
      const addBagRow = (bx, bz, count, alongX) => {
        for (let tier = 0; tier < 3; tier++) {
          for (let bi = 0; bi < count; bi++) {
            const off = (bi - (count - 1) * 0.5) * 0.92 + (tier % 2 === 1 ? 0.32 : 0);
            const bag = new THREE.Mesh(this.assets.geo.sphere8, (bi + tier) % 2 === 0 ? matSandbag : matSandbagAlt);
            bag.scale.set(alongX ? 1.05 : 0.65, 0.42, alongX ? 0.65 : 1.05);
            bag.position.set(bx + (alongX ? off : 0), 0.22 + tier * 0.34, bz + (alongX ? 0 : off));
            g.add(bag);
          }
        }
      };
      addBagRow(0, 1.5, 5, true);
      addBagRow(-2.1, 0, 3, false);
      addBagRow(2.1, 0, 3, false);
      // Stowed ammo crate inside fighting position
      const crate = new THREE.Mesh(this.assets.geo.box, matPlinth);
      crate.scale.set(0.9, 0.55, 0.65);
      crate.position.set(-0.7, 0.28, 0.3);
      g.add(crate);
      this.envGroup.add(g);
    };

    const bSpec = activeMap.buildingsSpec || DEFAULT_MAP_DATA.buildingsSpec;
    for (const [bx, bz, bw, bh, bd, rotY, warmRoof] of bSpec) {
      addBuilding(bx, bz, bw, bh, bd, rotY, warmRoof);
    }

    const wSpec = activeMap.wallsSpec || DEFAULT_MAP_DATA.wallsSpec;
    for (const [wx, wz, ww, wh, wd, rotY] of wSpec) {
      addWall(wx, wz, ww, wh, wd, rotY);
    }

    const sSpec = activeMap.sandbagsSpec || DEFAULT_MAP_DATA.sandbagsSpec;
    for (const [sx, sz, rotY] of sSpec) {
      addSandbagNest(sx, sz, rotY);
    }

    const pSpec = activeMap.parkedSpec || DEFAULT_MAP_DATA.parkedSpec;
    for (const [px, pz, rotY] of pSpec) {
      this._addParkedProp(px, pz, rotY);
    }

    this._buildTrees();
    this._scatterTerrainClutter((activeMap.treeSeed || 4219) + 777);
  }

  _buildBridge(bx, bz) {
    const gy = getTerrainHeight(bx, bz) + 2.4;
    const deckMat = new THREE.MeshLambertMaterial({ color: 0x989898 });
    const concreteMat = new THREE.MeshLambertMaterial({ color: 0x7a7a7a });
    const railMat = new THREE.MeshLambertMaterial({ color: 0x626262 });
    const g = new THREE.Group();
    g.position.set(bx, gy, bz);

    // Main concrete bridge girder deck + approach ramps
    const deck = new THREE.Mesh(this.assets.geo.box, deckMat);
    deck.scale.set(19.5, 0.9, 9.6);
    g.add(deck);

    // Structural concrete support piers extending into creek bed
    for (const px of [-6.8, 0, 6.8]) {
      for (const pz of [-3.4, 3.4]) {
        const pier = new THREE.Mesh(this.assets.geo.cyl12, concreteMat);
        pier.scale.set(1.15, 6.2, 1.15);
        pier.position.set(px, -3.2, pz);
        g.add(pier);
      }
      const crossBeam = new THREE.Mesh(this.assets.geo.box, concreteMat);
      crossBeam.scale.set(1.3, 0.9, 8.8);
      crossBeam.position.set(px, -0.75, 0);
      g.add(crossBeam);
    }

    // Concrete curbs + parapet rails + vertical stanchion posts
    for (const side of [-4.45, 4.45]) {
      const curb = new THREE.Mesh(this.assets.geo.box, concreteMat);
      curb.scale.set(19.5, 0.45, 0.72);
      curb.position.set(0, 0.52, side);
      g.add(curb);

      const topRail = new THREE.Mesh(this.assets.geo.box, railMat);
      topRail.scale.set(19.5, 0.28, 0.28);
      topRail.position.set(0, 1.42, side);
      g.add(topRail);

      const midRail = new THREE.Mesh(this.assets.geo.box, railMat);
      midRail.scale.set(19.5, 0.22, 0.24);
      midRail.position.set(0, 0.98, side);
      g.add(midRail);

      for (let px = -9.0; px <= 9.01; px += 3.0) {
        const post = new THREE.Mesh(this.assets.geo.box, concreteMat);
        post.scale.set(0.36, 1.12, 0.36);
        post.position.set(px, 1.05, side);
        g.add(post);
      }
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
    // Detailed cold parked civilian/utility vehicle (wheels, cab, glass, bumpers)
    const g = new THREE.Group();
    g.position.set(x, getTerrainHeight(x, z), z);
    g.rotation.y = rotY;
    const bodyMat = new THREE.MeshLambertMaterial({ color: 0x747474 });
    const darkMat = new THREE.MeshLambertMaterial({ color: 0x3c3c3c });
    const glassMat = this.assets.mat.glass;

    // Lower body chassis + front/rear bumpers
    const chassis = new THREE.Mesh(this.assets.geo.box, bodyMat);
    chassis.scale.set(2.02, 0.78, 4.55);
    chassis.position.y = 0.78;
    g.add(chassis);
    for (const bz of [-2.32, 2.32]) {
      const bumper = new THREE.Mesh(this.assets.geo.box, darkMat);
      bumper.scale.set(2.12, 0.24, 0.22);
      bumper.position.set(0, 0.56, bz);
      g.add(bumper);
    }

    // Cabin + dark cold windshield & side windows
    const cab = new THREE.Mesh(this.assets.geo.box, bodyMat);
    cab.scale.set(1.86, 0.72, 2.1);
    cab.position.set(0, 1.50, -0.15);
    g.add(cab);
    const glass = new THREE.Mesh(this.assets.geo.box, glassMat);
    glass.scale.set(1.90, 0.52, 1.72);
    glass.position.set(0, 1.50, -0.12);
    g.add(glass);

    // 4 Wheels
    for (const [wx, wz] of [[-0.98, 1.42], [0.98, 1.42], [-0.98, -1.42], [0.98, -1.42]]) {
      const wheel = new THREE.Mesh(this.assets.geo.cyl12, darkMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.scale.set(0.84, 0.34, 0.84);
      wheel.position.set(wx, 0.42, wz);
      g.add(wheel);
    }

    this.envGroup.add(g);

    // Register parked prop as a solid destructible OBB obstacle so NPCs & vehicles collide and path around it
    const hw = 1.15;
    const hd = 2.3;
    this.buildings.push({
      type: 'obb',
      kind: 'prop',
      x,
      z,
      hw,
      hd,
      cos: Math.cos(-rotY),
      sin: Math.sin(-rotY),
      wCos: Math.cos(rotY),
      wSin: Math.sin(rotY),
      radius: Math.hypot(hw, hd),
      height: 2.0,
      hp: 120,
      maxHp: 120,
      destroyed: false,
      mesh: g,
      rubbleMesh: null
    });
  }

  _buildTrees() {
    const trunkMat = new THREE.MeshLambertMaterial({ color: 0x484848 });
    const foliageLowMat = new THREE.MeshLambertMaterial({ color: 0x5c5c5c });
    const foliageMidMat = new THREE.MeshLambertMaterial({ color: 0x686868 });
    const foliageTopMat = new THREE.MeshLambertMaterial({ color: 0x747474 });
    const coneLow = new THREE.ConeGeometry(2.55, 3.8, 7);
    const coneMid = new THREE.ConeGeometry(2.05, 3.6, 7);
    const coneTop = new THREE.ConeGeometry(1.35, 3.1, 7);

    let seed = activeMap.treeSeed || 4219;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const lzPt = activeMap.waypoints.LZ;
    const startPt = activeMap.waypoints.START;
    const roads = Array.isArray(activeMap.roads) ? activeMap.roads : [];
    const count = activeMap.treeCount !== undefined ? activeMap.treeCount : 95;

    const trunks = new THREE.InstancedMesh(this.assets.geo.cyl8, trunkMat, count);
    const lows = new THREE.InstancedMesh(coneLow, foliageLowMat, count);
    const mids = new THREE.InstancedMesh(coneMid, foliageMidMat, count);
    const tops = new THREE.InstancedMesh(coneTop, foliageTopMat, count);
    const dummy = new THREE.Object3D();
    let placed = 0;

    for (let i = 0; i < count * 2 && placed < count; i++) {
      const x = (rand() - 0.5) * 340;
      const z = (rand() - 0.5) * 340;
      if (Math.hypot(x - lzPt.x, z - lzPt.y) < 22) continue;
      if (Math.hypot(x - startPt.x, z - startPt.y) < 16) continue;
      let onRoad = false;
      for (let ri = 0; ri < roads.length && !onRoad; ri++) {
        const pts = roads[ri].pts || [];
        for (let pi = 0; pi < pts.length - 1; pi++) {
          if (this._distToSegment(x, z, pts[pi].x, pts[pi].z, pts[pi + 1].x, pts[pi + 1].z) < 10.5) {
            onRoad = true;
            break;
          }
        }
      }
      if (onRoad) continue;
      if (this._isBlockedByBuilding(x, z, 5)) continue;

      const gy = getTerrainHeight(x, z);
      const sc = 0.76 + rand() * 0.72;
      const rotY = rand() * Math.PI * 2;

      dummy.position.set(x, gy + 1.2 * sc, z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(0.52 * sc, 2.5 * sc, 0.52 * sc);
      dummy.updateMatrix();
      trunks.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(x, gy + 3.2 * sc, z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      lows.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(x, gy + 5.2 * sc, z);
      dummy.rotation.set(0, rotY + 0.48, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      mids.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(x, gy + 7.0 * sc, z);
      dummy.rotation.set(0, rotY + 0.96, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      tops.setMatrixAt(placed, dummy.matrix);

      placed++;
    }

    trunks.count = placed;
    lows.count = placed;
    mids.count = placed;
    tops.count = placed;
    trunks.instanceMatrix.needsUpdate = true;
    lows.instanceMatrix.needsUpdate = true;
    mids.instanceMatrix.needsUpdate = true;
    tops.instanceMatrix.needsUpdate = true;
    this.envGroup.add(trunks, lows, mids, tops);

    // Scatter ambient distant foliage on surrounding ridges outside the play zone
    this._scatterHorizonTrees(225, 760, Math.max(90, Math.round(count * 2.2)), (activeMap.treeSeed || 9101) + 4882);
  }

  _buildRealWorldEnvironment() {
    const osm = activeMap.osm;
    const terrainGeo = this._createHorizonTerrainGeometry(240, 960, 172, 28);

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

      // Local slope magnitude gives thermal contrast on hillside cuts, embankments & ridges
      const hStep = (Math.abs(x) <= 255 && Math.abs(z) <= 255) ? 2.8 : 9.0;
      const dx = (getTerrainHeight(x + hStep, z) - getTerrainHeight(x - hStep, z)) / (hStep * 2);
      const dz = (getTerrainHeight(x, z + hStep) - getTerrainHeight(x, z - hStep)) / (hStep * 2);
      const slopeMag = Math.min(1.0, Math.hypot(dx, dz));

      let heat = 0.25 + THREE.MathUtils.clamp(y * 0.0038, -0.06, 0.11) + slopeMag * 0.068;
      heat += (Math.sin(x * 0.43 + z * 0.29) * Math.cos(z * 0.37 - x * 0.19)) * 0.024;

      if (Math.abs(x) <= 252 && Math.abs(z) <= 252) {
        for (const op of osm.openPolys) {
          if (RealWorldMapLoader.pointInPolygon(x, z, op)) {
            heat = 0.195 + slopeMag * 0.03;
            break;
          }
        }

        // Tight, subtle terrain heat under-tint directly beneath 3D road ribbons (prevents coarse vertex stair-stepping!)
        for (let s = 0; s < roadSegs.length; s++) {
          const rs = roadSegs[s];
          const pad = rs.w * 0.72;
          const minX = Math.min(rs.x1, rs.x2) - pad;
          const maxX = Math.max(rs.x1, rs.x2) + pad;
          if (x < minX || x > maxX) continue;
          const minZ = Math.min(rs.z1, rs.z2) - pad;
          const maxZ = Math.max(rs.z1, rs.z2) + pad;
          if (z < minZ || z > maxZ) continue;
          const d = this._distToSegment(x, z, rs.x1, rs.z1, rs.x2, rs.z2);
          if (d < pad) {
            const m = 1 - THREE.MathUtils.smoothstep(d, pad * 0.35, pad);
            heat = Math.max(heat, THREE.MathUtils.lerp(heat, 0.30, m * 0.45));
          }
        }

        let inWater = false;
        let nearWater = false;
        for (const wp of osm.waterPolys) {
          if (RealWorldMapLoader.pointInPolygon(x, z, wp)) { inWater = true; break; }
        }
        if (!inWater) {
          for (let s = 0; s < waterSegs.length; s++) {
            const ws = waterSegs[s];
            const dW = this._distToSegment(x, z, ws.x1, ws.z1, ws.x2, ws.z2);
            if (dW < ws.w) {
              inWater = true;
              break;
            } else if (dW < ws.w + 2.6) {
              nearWater = true;
            }
          }
        }
        if (inWater) heat = 0.07;
        else if (nearWater) heat = THREE.MathUtils.lerp(heat, 0.15, 0.55);

        const dLZ = Math.hypot(x - lz.x, z - lz.y);
        if (dLZ < 14) {
          heat = THREE.MathUtils.lerp(heat, 0.34, 1 - THREE.MathUtils.smoothstep(dLZ, 10, 14));
        }
      } else {
        // Subtle large-scale thermal terrain texture across outer horizon ridges
        heat += Math.sin(x * 0.014 + z * 0.011) * Math.cos(z * 0.016 - x * 0.009) * 0.034;
      }

      heat = THREE.MathUtils.clamp(heat, 0.055, 0.52);
      colors[i * 3] = heat;
      colors[i * 3 + 1] = heat;
      colors[i * 3 + 2] = heat;
    }

    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    terrainGeo.computeVertexNormals();
    this.envGroup.add(new THREE.Mesh(
      terrainGeo,
      new THREE.MeshLambertMaterial({
        vertexColors: true,
        map: this.assets.terrainDetailTex || null
      })
    ));

    // Tiered, non-z-fighting high-res 3D asphalt road ribbons + intersection crosswalk pads + streetlights
    if (Array.isArray(osm.roads) && osm.roads.length > 0) {
      const footPaths = [];
      const minorStreets = [];
      const majorArterials = [];
      for (let ri = 0; ri < osm.roads.length; ri++) {
        const r = osm.roads[ri];
        if (!r.pts || r.pts.length < 2) continue;
        if (r.drivable === false || (r.width || 3.8) < 3.0) {
          footPaths.push({ pts: r.pts, width: Math.max(2.6, (r.width || 2.4) * 1.15), drivable: false });
        } else if ((r.width || 3.8) < 4.7) {
          minorStreets.push({ pts: r.pts, width: Math.max(5.4, (r.width || 3.8) * 1.48), drivable: true });
        } else {
          majorArterials.push({ pts: r.pts, width: Math.max(7.6, (r.width || 5.2) * 1.56), drivable: true });
        }
      }

      if (footPaths.length > 0) {
        this._buildRoadRibbons(footPaths, 255, {
          yOffset: 0.08,
          polyFactor: -1,
          vRepeatLen: 14.0,
          color: 0xa4a4a4,
          texture: this.assets.roadMinorTex || this.assets.roadTex
        });
      }
      if (minorStreets.length > 0) {
        this._buildRoadRibbons(minorStreets, 255, {
          yOffset: 0.13,
          polyFactor: -2,
          vRepeatLen: 18.0,
          color: 0xb2b2b2,
          texture: this.assets.roadMinorTex || this.assets.roadTex
        });
      }
      if (majorArterials.length > 0) {
        this._buildRoadRibbons(majorArterials, 255, {
          yOffset: 0.18,
          polyFactor: -3,
          vRepeatLen: 22.0,
          color: 0xc2c2c2,
          texture: this.assets.roadTex
        });
      }
      this._buildRoadIntersections([...majorArterials, ...minorStreets], 250);
    }

    const matRoofCool = new THREE.MeshLambertMaterial({
      color: 0x707070,
      map: this.assets.roofTex || null
    });
    const matWall = new THREE.MeshLambertMaterial({
      color: 0xa8a8a8,
      map: this.assets.facadeTex || null
    });
    const matBulkhead = new THREE.MeshLambertMaterial({ color: 0x8a8a8a });
    const matHvacHousing = new THREE.MeshLambertMaterial({ color: 0x989898 });
    const matHvacFan = new THREE.MeshBasicMaterial({ color: 0x262626 });
    const matHvacWarm = new THREE.MeshBasicMaterial({ color: 0xd0d0d0 });
    const matMetalDark = new THREE.MeshLambertMaterial({ color: 0x5c5c5c });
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

        // Normalize ExtrudeGeometry world-meter UVs to crisp architectural facade & roof tiling
        const uvAttr = extrudeGeo.attributes && extrudeGeo.attributes.uv;
        if (uvAttr && uvAttr.array) {
          const invScale = 1 / 13.0;
          for (let ui = 0; ui < uvAttr.array.length; ui++) {
            uvAttr.array[ui] *= invScale;
          }
          uvAttr.needsUpdate = true;
        }

        const gy = getTerrainHeight(b.cx, b.cz);
        const bGroup = new THREE.Group();
        const mesh = new THREE.Mesh(extrudeGeo, bldMats);
        mesh.position.set(b.cx, gy - skirt, b.cz);
        bGroup.add(mesh);

        const roofY = gy + b.height;
        if (b.radius > 6.5) {
          // Detailed rooftop HVAC chiller with dark exhaust fan and warm thermal grill
          const hvac = new THREE.Mesh(this.assets.geo.box, matHvacHousing);
          hvac.scale.set(2.4, 0.9, 1.85);
          hvac.position.set(b.cx + Math.min(2.2, b.radius * 0.22), roofY + 0.45, b.cz);
          bGroup.add(hvac);

          const fan = new THREE.Mesh(this.assets.geo.cyl8, matHvacFan);
          fan.scale.set(0.68, 0.14, 0.68);
          fan.position.set(b.cx + Math.min(2.2, b.radius * 0.22) - 0.35, roofY + 0.94, b.cz);
          bGroup.add(fan);

          const vent = new THREE.Mesh(this.assets.geo.box, matHvacWarm);
          vent.scale.set(0.6, 0.24, 1.15);
          vent.position.set(b.cx + Math.min(2.2, b.radius * 0.22) + 0.65, roofY + 0.88, b.cz);
          bGroup.add(vent);
        }

        if (b.radius > 10.5) {
          // Stairwell access penthouse bulkhead on larger commercial/apartment roofs
          const bh = new THREE.Mesh(this.assets.geo.box, matBulkhead);
          bh.scale.set(3.2, 1.85, 2.5);
          bh.position.set(b.cx - Math.min(2.8, b.radius * 0.25), roofY + 0.92, b.cz + Math.min(1.8, b.radius * 0.15));
          bGroup.add(bh);
        }

        if (b.height >= 12.5) {
          // Tall rooftop comms mast + microwave dish
          const mast = new THREE.Mesh(this.assets.geo.cyl8, matMetalDark);
          mast.scale.set(0.16, 4.4, 0.16);
          mast.position.set(b.cx - Math.min(2.0, b.radius * 0.2), roofY + 2.2, b.cz - Math.min(1.6, b.radius * 0.18));
          bGroup.add(mast);

          const dish = new THREE.Mesh(this.assets.geo.cyl8, matHvacHousing);
          dish.scale.set(0.95, 0.18, 0.95);
          dish.rotation.x = 0.65;
          dish.position.set(b.cx - Math.min(2.0, b.radius * 0.2), roofY + 3.6, b.cz - Math.min(1.6, b.radius * 0.18) + 0.35);
          bGroup.add(dish);
        }

        this.envGroup.add(bGroup);

        const maxHp = Math.round(250 + Math.min(280, b.radius * b.radius * 1.1));
        this.buildings.push({
          type: 'poly',
          kind: 'building',
          x: b.cx,
          z: b.cz,
          poly: b.poly,
          radius: b.radius,
          height: b.height,
          hp: maxHp,
          maxHp,
          destroyed: false,
          mesh: bGroup,
          rubbleMesh: null
        });
      } catch (e) {
        // Skip malformed OSM polygons safely
      }
    }

    // Instanced multi-tier conifers matching synthetic world fidelity
    const trunkMat = new THREE.MeshLambertMaterial({ color: 0x4a4a4a });
    const foliageLowMat = new THREE.MeshLambertMaterial({ color: 0x5c5c5c });
    const foliageMidMat = new THREE.MeshLambertMaterial({ color: 0x686868 });
    const foliageTopMat = new THREE.MeshLambertMaterial({ color: 0x747474 });
    const coneLow = new THREE.ConeGeometry(2.55, 3.8, 7);
    const coneMid = new THREE.ConeGeometry(2.05, 3.6, 7);
    const coneTop = new THREE.ConeGeometry(1.35, 3.1, 7);

    const maxTrees = 145;
    const trunks = new THREE.InstancedMesh(this.assets.geo.cyl8, trunkMat, maxTrees);
    const lows = new THREE.InstancedMesh(coneLow, foliageLowMat, maxTrees);
    const mids = new THREE.InstancedMesh(coneMid, foliageMidMat, maxTrees);
    const tops = new THREE.InstancedMesh(coneTop, foliageTopMat, maxTrees);
    const dummy = new THREE.Object3D();

    let placed = 0;
    for (let attempt = 0; attempt < 620 && placed < maxTrees; attempt++) {
      const x = (Math.random() - 0.5) * 390;
      const z = (Math.random() - 0.5) * 390;
      if (Math.hypot(x - lz.x, z - lz.y) < 18) continue;
      if (this._isBlockedByBuilding(x, z, 4.5) || this._isBlockedByWater(x, z)) continue;

      let onRoad = false;
      for (let s = 0; s < roadSegs.length; s++) {
        const rs = roadSegs[s];
        if (this._distToSegment(x, z, rs.x1, rs.z1, rs.x2, rs.z2) < rs.w + 3.2) {
          onRoad = true;
          break;
        }
      }
      if (onRoad) continue;

      let inForest = false;
      for (const fp of osm.forestPolys) {
        if (RealWorldMapLoader.pointInPolygon(x, z, fp)) { inForest = true; break; }
      }
      if (!inForest && Math.random() > 0.2) continue;

      const gy = getTerrainHeight(x, z);
      const sc = 0.72 + Math.random() * 0.68;
      const rotY = Math.random() * Math.PI * 2;

      dummy.position.set(x, gy + 1.15 * sc, z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(0.5 * sc, 2.4 * sc, 0.5 * sc);
      dummy.updateMatrix();
      trunks.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(x, gy + 3.1 * sc, z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      lows.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(x, gy + 5.1 * sc, z);
      dummy.rotation.set(0, rotY + 0.5, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      mids.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(x, gy + 6.9 * sc, z);
      dummy.rotation.set(0, rotY + 1.0, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      tops.setMatrixAt(placed, dummy.matrix);
      placed++;
    }

    trunks.count = placed;
    lows.count = placed;
    mids.count = placed;
    tops.count = placed;
    trunks.instanceMatrix.needsUpdate = true;
    lows.instanceMatrix.needsUpdate = true;
    mids.instanceMatrix.needsUpdate = true;
    tops.instanceMatrix.needsUpdate = true;
    this.envGroup.add(trunks, lows, mids, tops);

    // Scatter instanced roadside thermal streetlights along major OSM boulevards (avoiding buildings & water)
    if (Array.isArray(osm.roads) && osm.roads.length > 0) {
      const litRoads = osm.roads
        .filter((r) => r.drivable !== false && (r.width || 3.8) >= 4.7)
        .map((r) => ({ pts: r.pts, width: Math.max(7.6, (r.width || 5.2) * 1.56) }));
      if (litRoads.length > 0) {
        this._scatterRoadStreetlights(litRoads, 235);
      }
    }

    // Scatter rocky boulders & thermal scrub across open real-world terrain
    this._scatterTerrainClutter(55123);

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
      },
      ac130: {
        title: 'LOCKHEED AC-130H SPECTRE (SPECTRE 1-1)',
        desc: 'Tapered 39m Hercules Wings w/ Drop Tanks & Flap Canoes, 4x Allison T56 Turboprops, Starboard 105mm/40mm/25mm Suite, Scanning Chin FLIR',
        dist: 44.0, targetY: 2.2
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
    } else if (key === 'ac130') {
      const m = this.assets.createAC130Model();
      m.root.position.y = 3.2;
      this.inspCurrentModel = { type: 'ac130', m };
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
    for (const e of this.enemies) this._finishEntityFadeIn(e);
    for (const v of this.vehicles) this._finishEntityFadeIn(v);
    this._clearGroup(this.entityGroup);
    this._clearGroup(this.fxGroup);

    this.friendlies = [];
    this.enemies = [];
    this.vehicles = [];
    this.debris = [];
    this.projectiles = [];
    this.effects = [];
    this.craters = [];
    this.powerups = [];
    this.powerupTimer = 3.5;
    this.swarmMissiles = [];
    this.missileTrails = [];
    this.heli = null;

    // Restore any demolished buildings back to intact state on mission reset
    let restoredAnyBuilding = false;
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (b.rubbleMesh) {
        this.envGroup.remove(b.rubbleMesh);
        b.rubbleMesh = null;
      }
      if (b.destroyed) {
        b.destroyed = false;
        restoredAnyBuilding = true;
      }
      if (b.maxHp !== undefined) b.hp = b.maxHp;
      if (b.mesh) b.mesh.visible = true;
    }
    if (restoredAnyBuilding && this.navGrid) {
      this._buildNavGrid();
    }
    this.manualWaypoint = null;
    this.navDirty = true;
    this.navRefreshTimer = 0;
    this.lastEdgeRadioTime = -20;
    if (this.waypointBeacon) this.waypointBeacon.group.visible = false;
    this._syncWaypointHUD();

    this.phase = 1;
    this.phaseTimer = 0;
    this.spawnTimer = 6.5;
    this.vehicleTimer = 7.5;
    this.endlessMode = false;
    this.friendlyFireWarnings = 0;
    this.lastDangerRadioTime = -10;
    this.stats = { kills: 0, vehKills: 0, roundsFired: 0 };
    this.arcade.reset();
    this.lastEndedVictory = false;
    this.onlineSubmittedThisRun = false;
    this.endlessSavedThisRun = false;
    this.playTimeSec = 0;
    this.regulationSnapshot = null;
    this.weaponIdx = 0;
    this._cleanupFpvFlight(false);
    this.fpvCooldowns = [0, 0, 0];
    this.fpvDroneIdx = 0;
    this.fpvReconZoom = false;
    this.weaponCooldowns = [0, 0, 0, 0, 0];
    for (let i = 0; i < 5; i++) {
      const b = document.getElementById(`btn-wpn-${i}`);
      if (b) b.classList.toggle('active', i === 0);
    }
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
      if (b.destroyed) continue;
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
        if (b.destroyed) continue;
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

  _getGroundHeight(x, z) {
    const base = getTerrainHeight(x, z);
    const br = !activeMap.isRealWorld ? activeMap.bridgeSpec : null;
    if (br && Math.abs(z - br.z) < 4.5 && Math.abs(x - br.x) < 12.5) {
      const deckY = getTerrainHeight(br.x, br.z) + 2.82;
      const dx = Math.abs(x - br.x);
      const t = 1 - THREE.MathUtils.smoothstep(dx, 8.2, 12.5);
      return THREE.MathUtils.lerp(base, Math.max(base, deckY), t);
    }
    return base;
  }

  _getVehicleFootprint(v) {
    const gy = this._getGroundHeight(v.pos.x, v.pos.z);
    const rolled = Math.abs(Math.sin(v.roll || 0)) > 0.55;
    const hw = rolled ? Math.max(v.halfW, v.height * 0.46) : v.halfW;
    const hl = v.halfL;
    return {
      x: v.pos.x,
      z: v.pos.z,
      hw,
      hl,
      cos: Math.cos(-v.yaw),
      sin: Math.sin(-v.yaw),
      wCos: Math.cos(v.yaw),
      wSin: Math.sin(v.yaw),
      radius: Math.hypot(hw, hl),
      yBottom: v.pos.y,
      yTop: v.pos.y + Math.max(1.8, v.height),
      grounded: (v.pos.y - gy) < 2.6
    };
  }

  _isPointInVehicleOBB(x, z, fp, pad = 0) {
    const dx = x - fp.x;
    const dz = z - fp.z;
    const maxR = fp.radius + pad;
    if (dx * dx + dz * dz > maxR * maxR) return false;
    const lx = dx * fp.cos - dz * fp.sin;
    const lz = dx * fp.sin + dz * fp.cos;
    return Math.abs(lx) <= fp.hw + pad && Math.abs(lz) <= fp.hl + pad;
  }

  _isBlockedByVehicle(x, z, pad = 0.85, ignoreVehicle = null, onlyWrecks = false) {
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v === ignoreVehicle) continue;
      if (onlyWrecks && v.alive) continue;
      const fp = this._getVehicleFootprint(v);
      if (!fp.grounded) continue;
      if (this._isPointInVehicleOBB(x, z, fp, pad)) return true;
    }
    return false;
  }

  _resolveVehicleObstacleCollision(pos, entityRadius = 0.85, bounceVel = null, ignoreVehicle = null, yBottom = null) {
    let hitAny = false;
    let hitVehicle = null;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < this.vehicles.length; i++) {
        const v = this.vehicles[i];
        if (v === ignoreVehicle) continue;
        const fp = this._getVehicleFootprint(v);
        if (!fp.grounded && yBottom === null) continue;
        if (yBottom !== null && (yBottom > fp.yTop || yBottom + 1.6 < fp.yBottom)) continue;

        const dx = pos.x - fp.x;
        const dz = pos.z - fp.z;
        const maxR = fp.radius + entityRadius + 0.25;
        if (dx * dx + dz * dz > maxR * maxR) continue;

        const lx = dx * fp.cos - dz * fp.sin;
        const lz = dx * fp.sin + dz * fp.cos;
        const clampedX = THREE.MathUtils.clamp(lx, -fp.hw, fp.hw);
        const clampedZ = THREE.MathUtils.clamp(lz, -fp.hl, fp.hl);
        const inside = Math.abs(lx) <= fp.hw && Math.abs(lz) <= fp.hl;

        let pushX = 0, pushZ = 0, nx = 0, nz = 0;
        let collided = false;

        if (inside) {
          const penX = fp.hw - Math.abs(lx) + entityRadius;
          const penZ = fp.hl - Math.abs(lz) + entityRadius;
          let plx = 0, plz = 0;
          if (penX < penZ) plx = lx >= 0 ? penX : -penX;
          else plz = lz >= 0 ? penZ : -penZ;
          pushX = plx * fp.wCos - plz * fp.wSin;
          pushZ = plx * fp.wSin + plz * fp.wCos;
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
            pushX = plx * fp.wCos - plz * fp.wSin;
            pushZ = plx * fp.wSin + plz * fp.wCos;
            const plen = Math.hypot(pushX, pushZ) || 1;
            nx = pushX / plen;
            nz = pushZ / plen;
            collided = true;
          }
        }

        if (collided) {
          pos.x += pushX;
          pos.z += pushZ;
          hitAny = true;
          hitVehicle = v;
          if (bounceVel) {
            const vn = bounceVel.x * nx + bounceVel.z * nz;
            if (vn < 0) {
              const restitution = 0.38;
              bounceVel.x -= (1 + restitution) * vn * nx;
              bounceVel.z -= (1 + restitution) * vn * nz;
            }
          }
        }
      }
    }
    return { hit: hitAny, hitVehicle };
  }

  _getVehicleCollisionCircles(v) {
    const rolled = Math.abs(Math.sin(v.roll || 0)) > 0.55;
    const rad = (rolled ? Math.max(v.halfW, v.height * 0.46) : v.halfW) * 1.02;
    const fx = Math.sin(v.yaw);
    const fz = Math.cos(v.yaw);
    if (v.type === 'cargo') {
      const o1 = v.halfL * 0.68;
      const o2 = v.halfL * 0.34;
      return [
        { x: v.pos.x - fx * o1, z: v.pos.z - fz * o1, r: rad },
        { x: v.pos.x - fx * o2, z: v.pos.z - fz * o2, r: rad },
        { x: v.pos.x, z: v.pos.z, r: rad },
        { x: v.pos.x + fx * o2, z: v.pos.z + fz * o2, r: rad },
        { x: v.pos.x + fx * o1, z: v.pos.z + fz * o1, r: rad }
      ];
    }
    const off = v.halfL * 0.56;
    return [
      { x: v.pos.x - fx * off, z: v.pos.z - fz * off, r: rad },
      { x: v.pos.x, z: v.pos.z, r: rad },
      { x: v.pos.x + fx * off, z: v.pos.z + fz * off, r: rad }
    ];
  }

  _resolveVehicleVsVehicleCollisions(dt) {
    const n = this.vehicles.length;
    if (n < 2) return;
    const circleCache = new Array(n);
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < n; i++) {
        circleCache[i] = this._getVehicleCollisionCircles(this.vehicles[i]);
      }

      for (let i = 0; i < n; i++) {
        const a = this.vehicles[i];
        for (let j = i + 1; j < n; j++) {
          const b = this.vehicles[j];
          const maxBroad = a.halfL + b.halfL + a.halfW + b.halfW + 1.0;
          const bdx = b.pos.x - a.pos.x;
          const bdz = b.pos.z - a.pos.z;
          if (bdx * bdx + bdz * bdz > maxBroad * maxBroad) continue;
          if (Math.abs(a.pos.y - b.pos.y) > Math.max(a.height, b.height) + 0.8) continue;

          const caList = circleCache[i];
          const cbList = circleCache[j];
          let bestOverlap = 0;
          let bestNx = 0;
          let bestNz = 0;

          for (let ci = 0; ci < caList.length; ci++) {
            const ca = caList[ci];
            for (let cj = 0; cj < cbList.length; cj++) {
              const cb = cbList[cj];
              const dx = cb.x - ca.x;
              const dz = cb.z - ca.z;
              const minD = ca.r + cb.r;
              const dSq = dx * dx + dz * dz;
              if (dSq < minD * minD) {
                const d = Math.sqrt(dSq) || 0.001;
                const ov = minD - d;
                if (ov > bestOverlap) {
                  bestOverlap = ov;
                  bestNx = dx / d;
                  bestNz = dz / d;
                }
              }
            }
          }

          if (bestOverlap <= 0.001) continue;

          const aStatic = !a.alive && a.physSleeping;
          const bStatic = !b.alive && b.physSleeping;
          const aFlying = !a.alive && !a.physSleeping && a.vel.lengthSq() > 16;
          const bFlying = !b.alive && !b.physSleeping && b.vel.lengthSq() > 16;

          let wa = 1 / a.mass;
          let wb = 1 / b.mass;

          // Grounded sleeping wrecks act like heavy anchored obstacles against driving vehicles
          if (a.alive && bStatic) { wa = 1.0; wb = 0.04; }
          else if (b.alive && aStatic) { wa = 0.04; wb = 1.0; }
          else if (a.alive && b.alive) {
            if (a.state !== 'DRIVING' && b.state === 'DRIVING') { wa = 0.15; wb = 0.85; }
            else if (b.state !== 'DRIVING' && a.state === 'DRIVING') { wa = 0.85; wb = 0.15; }
          }

          const wSum = wa + wb || 1;
          const pushA = bestOverlap * (wa / wSum);
          const pushB = bestOverlap * (wb / wSum);

          a.pos.x -= bestNx * pushA;
          a.pos.z -= bestNz * pushA;
          b.pos.x += bestNx * pushB;
          b.pos.z += bestNz * pushB;

          this._resolveBuildingCollision(a.pos, a.halfW + 0.55);
          this._resolveBuildingCollision(b.pos, b.halfW + 0.55);

          if (a.alive) a.pos.y = this._getGroundHeight(a.pos.x, a.pos.z);
          if (b.alive) b.pos.y = this._getGroundHeight(b.pos.x, b.pos.z);

          // Velocity & momentum exchange for flying/tumbling wrecks (first pass only)
          if (pass === 0 && (aFlying || bFlying || (!a.alive && !b.alive && (!a.physSleeping || !b.physSleeping)))) {
            if (!a.alive && a.physSleeping && bFlying) a.physSleeping = false;
            if (!b.alive && b.physSleeping && aFlying) b.physSleeping = false;

            const rvx = b.vel.x - a.vel.x;
            const rvz = b.vel.z - a.vel.z;
            const vn = rvx * bestNx + rvz * bestNz;
            if (vn < 0) {
              const imp = -(1.38 * vn) / ((1 / a.mass) + (1 / b.mass));
              if (!a.alive) {
                a.vel.x -= (imp / a.mass) * bestNx;
                a.vel.z -= (imp / a.mass) * bestNz;
                a.angVel.y += (Math.random() - 0.5) * 3.2;
              } else {
                a.roll += (Math.random() < 0.5 ? 1 : -1) * 0.18;
                a.hp -= Math.min(35, Math.abs(vn) * 1.4);
                if (a.hp <= 0) this._destroyVehicle(a, b.pos, WEAPONS[1]);
              }
              if (!b.alive) {
                b.vel.x += (imp / b.mass) * bestNx;
                b.vel.z += (imp / b.mass) * bestNz;
                b.angVel.y += (Math.random() - 0.5) * 3.2;
              } else {
                b.roll += (Math.random() < 0.5 ? 1 : -1) * 0.18;
                b.hp -= Math.min(35, Math.abs(vn) * 1.4);
                if (b.hp <= 0) this._destroyVehicle(b, a.pos, WEAPONS[1]);
              }
            }
            this.navDirty = true;
          }

          // Flag driving vehicles as blocked so they smoothly steer/replan around the obstacle
          if (a.alive && a.state === 'DRIVING') {
            const fwdDot = Math.sin(a.yaw) * bestNx + Math.cos(a.yaw) * bestNz;
            if (fwdDot > 0.15) {
              a.collisionBlocked = true;
              a.blockedTimer = (a.blockedTimer || 0) + dt * 2.5;
            }
          }
          if (b.alive && b.state === 'DRIVING') {
            const fwdDot = Math.sin(b.yaw) * (-bestNx) + Math.cos(b.yaw) * (-bestNz);
            if (fwdDot > 0.15) {
              b.collisionBlocked = true;
              b.blockedTimer = (b.blockedTimer || 0) + dt * 2.5;
            }
          }

          a.model.root.position.copy(a.pos);
          b.model.root.position.copy(b.pos);
          circleCache[i] = this._getVehicleCollisionCircles(a);
          circleCache[j] = this._getVehicleCollisionCircles(b);
        }
      }
    }
  }

  _resolveSoldierCollisions() {
    const living = [];
    const corpses = [];
    for (let i = 0; i < this.friendlies.length; i++) {
      const f = this.friendlies[i];
      if (f.boarded) continue;
      if (f.alive) living.push(f);
      else if (f.ragdoll && f.ragdoll.sleeping) corpses.push(f);
    }
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.alive) living.push(e);
      else if (e.ragdoll && e.ragdoll.sleeping) corpses.push(e);
    }

    // 1. Living-vs-living personal space separation
    const minSep = 1.08;
    const minSepSq = minSep * minSep;
    for (let i = 0; i < living.length; i++) {
      const a = living[i];
      for (let j = i + 1; j < living.length; j++) {
        const b = living[j];
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < minSepSq) {
          const d = Math.sqrt(dSq) || 0.001;
          const pen = (minSep - d) * 0.5;
          const nx = d > 0.002 ? dx / d : Math.cos(i * 1.7 + j);
          const nz = d > 0.002 ? dz / d : Math.sin(i * 1.7 + j);
          a.pos.x -= nx * pen;
          a.pos.z -= nz * pen;
          b.pos.x += nx * pen;
          b.pos.z += nz * pen;
        }
      }
    }

    // 2. Living-vs-corpses gentle step-around avoidance
    const corpseSep = 0.72;
    const corpseSepSq = corpseSep * corpseSep;
    for (let i = 0; i < living.length; i++) {
      const u = living[i];
      for (let j = 0; j < corpses.length; j++) {
        const c = corpses[j];
        const dx = u.pos.x - c.pos.x;
        const dz = u.pos.z - c.pos.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < corpseSepSq) {
          const d = Math.sqrt(dSq) || 0.001;
          const pen = (corpseSep - d) * 0.35;
          u.pos.x += (dx / d) * pen;
          u.pos.z += (dz / d) * pen;
        }
      }
    }

    // 3. Living-vs-all vehicles (intact & exploded wrecks) + flying wreck crush + buildings
    for (let i = 0; i < living.length; i++) {
      const u = living[i];
      const vehHit = this._resolveVehicleObstacleCollision(u.pos, 0.82, null, null, u.pos.y);
      if (vehHit.hit && vehHit.hitVehicle) {
        const hv = vehHit.hitVehicle;
        // High-speed airborne/tumbling wreck crushes soldiers in its path
        if (!hv.alive && !hv.physSleeping && hv.vel.lengthSq() > 25) {
          this._killSoldier(u, hv.pos, 55);
          if (u.isFriendly) this._updateSquadHUD();
          continue;
        }
        // Moving intact vehicle nudges soldiers aside out of the roadway
        if (hv.alive && hv.state === 'DRIVING' && (hv.currentSpeed || 0) > 4.5 && u.panicState === 'NORMAL') {
          const awayX = u.pos.x - hv.pos.x;
          const awayZ = u.pos.z - hv.pos.z;
          const al = Math.hypot(awayX, awayZ) || 1;
          u.panicDir.set(awayX / al, awayZ / al);
          u.panicState = 'FLEE';
          u.panicTimer = 0.85;
        }
      }
      this._resolveBuildingCollision(u.pos, 1.08);
      u.pos.y = this._getGroundHeight(u.pos.x, u.pos.z);
      u.model.root.position.copy(u.pos);
    }
  }

  _moveSoldierWithAvoidance(unit, dirX, dirZ, step) {
    const len = Math.hypot(dirX, dirZ);
    if (len < 1e-4) return;
    const ux = dirX / len;
    const uz = dirZ / len;
    const pad = 1.15;
    const vehPad = 0.88;

    // Try direct heading first, then progressive steering offsets around buildings & vehicles/wrecks
    const angles = [0, 0.55, -0.55, 1.1, -1.1, 1.65, -1.65];
    for (let i = 0; i < angles.length; i++) {
      const a = angles[i];
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const tx = ux * ca - uz * sa;
      const tz = ux * sa + uz * ca;
      const nx = unit.pos.x + tx * step;
      const nz = unit.pos.z + tz * step;
      if (!this._isBlockedByBuilding(nx, nz, pad) && !this._isBlockedByVehicle(nx, nz, vehPad)) {
        unit.pos.x = nx;
        unit.pos.z = nz;
        this._resolveVehicleObstacleCollision(unit.pos, vehPad, null, null, unit.pos.y);
        this._resolveBuildingCollision(unit.pos, pad);
        unit.pos.y = this._getGroundHeight(unit.pos.x, unit.pos.z);
        unit.yaw = Math.atan2(tx, tz);
        return;
      }
    }
    this._resolveVehicleObstacleCollision(unit.pos, vehPad, null, null, unit.pos.y);
    this._resolveBuildingCollision(unit.pos, pad);
    unit.pos.y = this._getGroundHeight(unit.pos.x, unit.pos.z);
  }

  /* -------------------------------------------------------------------
     2D ROAD-WEIGHTED DYNAMIC A* NAVGRID & SQUAD WAYPOINT SYSTEM
     ------------------------------------------------------------------- */
  _getActiveRoads() {
    if (activeMap.isRealWorld && activeMap.osm && Array.isArray(activeMap.osm.roads)) {
      return activeMap.osm.roads;
    }
    return Array.isArray(activeMap.roads) ? activeMap.roads : [];
  }

  _isBlockedByWater(x, z) {
    const waterPolys = activeMap.osm && activeMap.osm.waterPolys;
    if (!waterPolys || waterPolys.length === 0) return false;
    for (let i = 0; i < waterPolys.length; i++) {
      if (RealWorldMapLoader.pointInPolygon(x, z, waterPolys[i])) return true;
    }
    return false;
  }

  _buildNavGrid() {
    const min = -240;
    const max = 240;
    const cellSize = 3;
    const cols = Math.round((max - min) / cellSize);
    const rows = cols;
    const total = cols * rows;

    const roadMask = new Uint8Array(total); // 0 = offroad, 1 = shoulder/footpath, 2 = drivable road
    const staticBlocked = new Uint8Array(total);
    const staticVehBlocked = new Uint8Array(total);
    const dynBlocked = new Uint8Array(total);
    const dynVehBlocked = new Uint8Array(total);
    const dynCrowdCost = new Float32Array(total);

    // 1. Rasterize road network onto roadMask first so narrow urban streets can keep tighter curb pads
    const roads = this._getActiveRoads();
    for (let ri = 0; ri < roads.length; ri++) {
      const r = roads[ri];
      if (!r.pts || r.pts.length < 2) continue;
      const halfW = Math.max(2.6, (r.width || 4.0) * 0.56);
      const shoulderW = halfW + 2.6;
      const padBound = shoulderW + cellSize;
      for (let si = 0; si < r.pts.length - 1; si++) {
        const p0 = r.pts[si];
        const p1 = r.pts[si + 1];
        const minX = Math.min(p0.x, p1.x) - padBound;
        const maxX = Math.max(p0.x, p1.x) + padBound;
        const minZ = Math.min(p0.z, p1.z) - padBound;
        const maxZ = Math.max(p0.z, p1.z) + padBound;
        const gx0 = THREE.MathUtils.clamp(Math.floor((minX - min) / cellSize), 0, cols - 1);
        const gx1 = THREE.MathUtils.clamp(Math.floor((maxX - min) / cellSize), 0, cols - 1);
        const gz0 = THREE.MathUtils.clamp(Math.floor((minZ - min) / cellSize), 0, rows - 1);
        const gz1 = THREE.MathUtils.clamp(Math.floor((maxZ - min) / cellSize), 0, rows - 1);
        for (let gz = gz0; gz <= gz1; gz++) {
          const wz = min + (gz + 0.5) * cellSize;
          for (let gx = gx0; gx <= gx1; gx++) {
            const wx = min + (gx + 0.5) * cellSize;
            const d = this._distToSegment(wx, wz, p0.x, p0.z, p1.x, p1.z);
            const idx = gz * cols + gx;
            if (r.drivable && d <= halfW) {
              roadMask[idx] = 2;
            } else if (d <= shoulderW && roadMask[idx] < 1) {
              roadMask[idx] = 1;
            }
          }
        }
      }
    }

    // 2. Rasterize static building & water obstacles for both infantry and vehicles
    for (let gz = 0; gz < rows; gz++) {
      const wz = min + (gz + 0.5) * cellSize;
      for (let gx = 0; gx < cols; gx++) {
        const wx = min + (gx + 0.5) * cellSize;
        const idx = gz * cols + gx;
        const inWater = this._isBlockedByWater(wx, wz);
        if (inWater || this._isBlockedByBuilding(wx, wz, 1.45)) {
          staticBlocked[idx] = 1;
          staticVehBlocked[idx] = 1;
        } else {
          const vehPad = roadMask[idx] === 2 ? 1.85 : 2.45;
          if (this._isBlockedByBuilding(wx, wz, vehPad)) {
            staticVehBlocked[idx] = 1;
          }
        }
      }
    }

    this.navGrid = {
      min,
      max,
      cellSize,
      cols,
      rows,
      total,
      roadMask,
      staticBlocked,
      staticVehBlocked,
      dynBlocked,
      dynVehBlocked,
      dynCrowdCost,
      // Keep backward-compatible alias to staticBlocked
      blocked: staticBlocked,
      // Pre-allocated A* scratch buffers (zero GC per path query)
      gScore: new Float32Array(total),
      cameFrom: new Int32Array(total),
      closed: new Uint8Array(total)
    };
    this.navDirty = true;
  }

  _refreshDynamicNavGrid() {
    const g = this.navGrid;
    if (!g) return;
    g.dynBlocked.fill(0);
    g.dynVehBlocked.fill(0);
    g.dynCrowdCost.fill(0);

    const { min, cellSize, cols, rows } = g;

    // 1. Stamp vehicles: wrecks hard-block infantry & vehicles; active/parked vehicles affect pathing too
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      const fp = this._getVehicleFootprint(v);
      if (!fp.grounded) continue;

      const isWreck = !v.alive;
      const isStoppedAlive = v.alive && v.state !== 'DRIVING';
      const maxSpan = fp.radius + 4.5;
      const gx0 = THREE.MathUtils.clamp(Math.floor((fp.x - maxSpan - min) / cellSize), 0, cols - 1);
      const gx1 = THREE.MathUtils.clamp(Math.floor((fp.x + maxSpan - min) / cellSize), 0, cols - 1);
      const gz0 = THREE.MathUtils.clamp(Math.floor((fp.z - maxSpan - min) / cellSize), 0, rows - 1);
      const gz1 = THREE.MathUtils.clamp(Math.floor((fp.z + maxSpan - min) / cellSize), 0, rows - 1);

      for (let gz = gz0; gz <= gz1; gz++) {
        const wz = min + (gz + 0.5) * cellSize;
        for (let gx = gx0; gx <= gx1; gx++) {
          const wx = min + (gx + 0.5) * cellSize;
          const idx = gz * cols + gx;
          if (isWreck) {
            if (this._isPointInVehicleOBB(wx, wz, fp, 0.75)) {
              g.dynBlocked[idx] = 1;
              g.dynVehBlocked[idx] = 1;
            } else if (this._isPointInVehicleOBB(wx, wz, fp, 2.05)) {
              g.dynVehBlocked[idx] = 1;
              g.dynCrowdCost[idx] += 3.8;
            } else if (this._isPointInVehicleOBB(wx, wz, fp, 3.6)) {
              g.dynCrowdCost[idx] += 1.6;
            }
          } else {
            // Alive vehicle: parked/dismounting trucks hard-block infantry inside hull; driving trucks add strong avoidance cost
            if (isStoppedAlive && this._isPointInVehicleOBB(wx, wz, fp, 0.45)) {
              g.dynBlocked[idx] = 1;
              g.dynCrowdCost[idx] += 5.5;
            } else if (this._isPointInVehicleOBB(wx, wz, fp, 1.9)) {
              g.dynCrowdCost[idx] += 4.5;
            }
          }
        }
      }
    }

    // 2. Stamp living & dead NPCs into soft crowd cost field so paths naturally flow around troops & fallen bodies
    const stampSoldier = (u, isDead) => {
      const gx = Math.floor((u.pos.x - min) / cellSize);
      const gz = Math.floor((u.pos.z - min) / cellSize);
      if (gx < 0 || gx >= cols || gz < 0 || gz >= rows) return;
      const centerCost = isDead ? 1.15 : 1.95;
      g.dynCrowdCost[gz * cols + gx] += centerCost;
      if (!isDead) {
        if (gx > 0) g.dynCrowdCost[gz * cols + (gx - 1)] += 0.65;
        if (gx < cols - 1) g.dynCrowdCost[gz * cols + (gx + 1)] += 0.65;
        if (gz > 0) g.dynCrowdCost[(gz - 1) * cols + gx] += 0.65;
        if (gz < rows - 1) g.dynCrowdCost[(gz + 1) * cols + gx] += 0.65;
      }
    };

    for (let i = 0; i < this.friendlies.length; i++) {
      const f = this.friendlies[i];
      if (f.boarded) continue;
      if (f.alive) stampSoldier(f, false);
      else if (f.ragdoll && f.ragdoll.sleeping) stampSoldier(f, true);
    }
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.alive) stampSoldier(e, false);
      else if (e.ragdoll && e.ragdoll.sleeping) stampSoldier(e, true);
    }

    this.navDirty = false;
  }

  _buildSpawnEntries() {
    const g = this.navGrid;
    const roads = this._getActiveRoads();
    const roadEntries = [];
    const footEntries = [];

    const addUnique = (list, entry, minSep) => {
      if (Math.abs(entry.x) > 232 || Math.abs(entry.z) > 232) return;
      if (this._isBlockedByBuilding(entry.x, entry.z, entry.onRoad ? 1.8 : 1.5) || this._isBlockedByWater(entry.x, entry.z)) {
        return;
      }
      for (let i = 0; i < list.length; i++) {
        if (Math.hypot(list[i].x - entry.x, list[i].z - entry.z) < minSep) return;
      }
      list.push(entry);
    };

    // Helper: clip a road segment against circle radius R to find exact outer perimeter crossing
    const findRingCrossings = (p0, p1, ringR) => {
      const dx = p1.x - p0.x;
      const dz = p1.z - p0.z;
      const a = dx * dx + dz * dz;
      if (a < 1e-4) return [];
      const b = 2 * (p0.x * dx + p0.z * dz);
      const c = p0.x * p0.x + p0.z * p0.z - ringR * ringR;
      const disc = b * b - 4 * a * c;
      if (disc < 0) return [];
      const sq = Math.sqrt(disc);
      const hits = [];
      for (const t of [(-b - sq) / (2 * a), (-b + sq) / (2 * a)]) {
        if (t >= 0 && t <= 1) {
          const hx = p0.x + dx * t;
          const hz = p0.z + dz * t;
          // Choose inward-pointing direction along the segment
          const d0 = Math.hypot(p0.x, p0.z);
          const d1 = Math.hypot(p1.x, p1.z);
          const sign = d1 < d0 ? 1 : -1;
          const len = Math.sqrt(a);
          hits.push({ x: hx, z: hz, dirX: (dx / len) * sign, dirZ: (dz / len) * sign });
        }
      }
      return hits;
    };

    // 1. Collect drivable road perimeter entries (outer ring 212m, fallback 175m, plus far road endpoints)
    for (const ringR of [212, 178]) {
      for (let ri = 0; ri < roads.length; ri++) {
        const r = roads[ri];
        if (!r.drivable || !r.pts || r.pts.length < 2) continue;
        for (let si = 0; si < r.pts.length - 1; si++) {
          const hits = findRingCrossings(r.pts[si], r.pts[si + 1], ringR);
          for (const h of hits) {
            addUnique(roadEntries, { ...h, onRoad: true }, 26);
          }
        }
      }
      if (roadEntries.length >= 4) break;
    }

    // Supplement with far endpoints of drivable roads inside the navgrid (great for dense/clipped OSM towns)
    if (roadEntries.length < 4) {
      const candidates = [];
      for (let ri = 0; ri < roads.length; ri++) {
        const r = roads[ri];
        if (!r.drivable || !r.pts || r.pts.length < 2) continue;
        const first = r.pts[0];
        const nextFirst = r.pts[1];
        const last = r.pts[r.pts.length - 1];
        const prevLast = r.pts[r.pts.length - 2];
        for (const [ep, neighbor] of [[first, nextFirst], [last, prevLast]]) {
          const dist = Math.hypot(ep.x, ep.z);
          if (dist >= 115 && Math.abs(ep.x) <= 230 && Math.abs(ep.z) <= 230) {
            const dx = neighbor.x - ep.x;
            const dz = neighbor.z - ep.z;
            const dl = Math.hypot(dx, dz) || 1;
            candidates.push({ x: ep.x, z: ep.z, dirX: dx / dl, dirZ: dz / dl, dist, onRoad: true });
          }
        }
      }
      candidates.sort((a, b) => b.dist - a.dist);
      for (const c of candidates) {
        addUnique(roadEntries, c, 28);
        if (roadEntries.length >= 8) break;
      }
    }

    // Fallback off-road outer compass entries if an AO has virtually no mapped roads
    if (roadEntries.length < 2) {
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const px = Math.cos(ang) * 206;
        const pz = Math.sin(ang) * 206;
        const resolved = this._resolveWalkablePoint(px, pz, 2.4, true);
        addUnique(roadEntries, {
          x: resolved.x,
          z: resolved.z,
          dirX: -Math.cos(ang),
          dirZ: -Math.sin(ang),
          onRoad: false
        }, 36);
      }
    }

    // 2. Foot infiltration perimeter entries: road entries + footpath crossings + clear outer compass points
    for (const re of roadEntries) {
      addUnique(footEntries, { ...re }, 18);
    }
    for (let ri = 0; ri < roads.length; ri++) {
      const r = roads[ri];
      if (!r.pts || r.pts.length < 2) continue;
      for (let si = 0; si < r.pts.length - 1; si++) {
        const hits = findRingCrossings(r.pts[si], r.pts[si + 1], 204);
        for (const h of hits) {
          addUnique(footEntries, { ...h, onRoad: !!r.drivable }, 22);
        }
      }
    }
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2 + 0.14;
      const px = Math.cos(ang) * 206;
      const pz = Math.sin(ang) * 206;
      if (g) {
        const cell = this._worldToNavCell(px, pz);
        const wCell = this._findNearestWalkableCell(cell.gx, cell.gz, 8, false);
        const wPos = this._navCellToWorld(wCell.gx, wCell.gz);
        if (Math.hypot(wPos.x, wPos.z) > 175) {
          addUnique(footEntries, {
            x: wPos.x,
            z: wPos.z,
            dirX: -Math.cos(ang),
            dirZ: -Math.sin(ang),
            onRoad: false
          }, 26);
        }
      }
    }

    this.roadEntries = roadEntries;
    this.footEntries = footEntries.length > 0 ? footEntries : roadEntries;
  }

  _findRoadStagingPoint(targetX, targetZ, minDist = 38, maxDist = 82, preferFromX = 0, preferFromZ = 0) {
    const g = this.navGrid;
    if (!g) return new THREE.Vector2(targetX, targetZ);

    let bestRoad = null;
    let bestRoadScore = -Infinity;
    let bestAny = null;
    let bestAnyScore = -Infinity;

    // Sample cells in the tactical ring around the target (step by 2 cells = 6m for speed)
    const minGx = THREE.MathUtils.clamp(Math.floor((targetX - maxDist - g.min) / g.cellSize), 2, g.cols - 3);
    const maxGx = THREE.MathUtils.clamp(Math.floor((targetX + maxDist - g.min) / g.cellSize), 2, g.cols - 3);
    const minGz = THREE.MathUtils.clamp(Math.floor((targetZ - maxDist - g.min) / g.cellSize), 2, g.rows - 3);
    const maxGz = THREE.MathUtils.clamp(Math.floor((targetZ + maxDist - g.min) / g.cellSize), 2, g.rows - 3);

    const idealDist = (minDist + maxDist) * 0.5;

    for (let gz = minGz; gz <= maxGz; gz += 2) {
      const wz = g.min + (gz + 0.5) * g.cellSize;
      if (Math.abs(wz) > 165) continue;
      for (let gx = minGx; gx <= maxGx; gx += 2) {
        const wx = g.min + (gx + 0.5) * g.cellSize;
        if (Math.abs(wx) > 165) continue;
        const idx = gz * g.cols + gx;
        if (g.staticVehBlocked[idx] || g.dynVehBlocked[idx]) continue;

        const d = Math.hypot(wx - targetX, wz - targetZ);
        if (d < minDist || d > maxDist) continue;

        // Slight bias toward the approach side so vehicles don't drive past the battle just to stop behind it
        const dApproach = Math.hypot(wx - preferFromX, wz - preferFromZ);
        const crowdPen = g.dynCrowdCost[idx] * 2.5;
        const score = 100 - Math.abs(d - idealDist) * 0.85 - dApproach * 0.14 - crowdPen + (Math.random() * 14);

        if (g.roadMask[idx] === 2) {
          if (score > bestRoadScore) {
            bestRoadScore = score;
            bestRoad = new THREE.Vector2(wx, wz);
          }
        } else if (score > bestAnyScore) {
          bestAnyScore = score;
          bestAny = new THREE.Vector2(wx, wz);
        }
      }
    }

    if (bestRoad) return bestRoad;
    if (bestAny) return bestAny;
    const fallback = this._resolveWalkablePoint(targetX + 42, targetZ - 26, 2.5, true);
    return new THREE.Vector2(fallback.x, fallback.z);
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

  _findNearestWalkableCell(gx, gz, maxRadius = 12, isVehicle = false, includeDynamic = true) {
    const g = this.navGrid;
    const isBlockedIdx = (idx) => {
      if (isVehicle) return g.staticVehBlocked[idx] || (includeDynamic && g.dynVehBlocked[idx]);
      return g.staticBlocked[idx] || (includeDynamic && g.dynBlocked[idx]);
    };
    if (!isBlockedIdx(gz * g.cols + gx)) return { gx, gz };
    for (let r = 1; r <= maxRadius; r++) {
      let best = null;
      let bestScore = Infinity;
      for (let dz = -r; dz <= r; dz++) {
        const nz = gz + dz;
        if (nz < 0 || nz >= g.rows) continue;
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
          const nx = gx + dx;
          if (nx < 0 || nx >= g.cols) continue;
          const idx = nz * g.cols + nx;
          if (!isBlockedIdx(idx)) {
            const roadBonus = isVehicle && g.roadMask[idx] === 2 ? -2.0 : 0;
            const sc = dx * dx + dz * dz + roadBonus;
            if (sc < bestScore) {
              bestScore = sc;
              best = { gx: nx, gz: nz };
            }
          }
        }
      }
      if (best) return best;
    }
    return { gx, gz };
  }

  _resolveWalkablePoint(x, z, pad = 1.65, isVehicle = false, ignoreVehicle = null) {
    const clampR = 232;
    const p = new THREE.Vector3(
      THREE.MathUtils.clamp(x, -clampR, clampR),
      0,
      THREE.MathUtils.clamp(z, -clampR, clampR)
    );
    this._resolveBuildingCollision(p, pad);
    this._resolveVehicleObstacleCollision(p, isVehicle ? 2.2 : 1.0, null, ignoreVehicle);
    p.x = THREE.MathUtils.clamp(p.x, -clampR, clampR);
    p.z = THREE.MathUtils.clamp(p.z, -clampR, clampR);
    if (
      this.navGrid &&
      (this._isBlockedByBuilding(p.x, p.z, isVehicle ? 2.0 : 1.35) ||
        this._isBlockedByWater(p.x, p.z) ||
        this._isBlockedByVehicle(p.x, p.z, isVehicle ? 1.8 : 0.85, ignoreVehicle))
    ) {
      const c = this._worldToNavCell(p.x, p.z);
      const wCell = this._findNearestWalkableCell(c.gx, c.gz, 16, isVehicle, true);
      const wPos = this._navCellToWorld(wCell.gx, wCell.gz);
      p.x = wPos.x;
      p.z = wPos.z;
    }
    p.y = this._getGroundHeight(p.x, p.z);
    return p;
  }

  _hasNavLineOfSight(x0, z0, x1, z1, isVehicle = false, ignoreVehicle = null, stayOnRoad = false) {
    const dist = Math.hypot(x1 - x0, z1 - z0);
    if (dist < 0.2) return true;
    const step = isVehicle ? 2.0 : 1.5;
    const steps = Math.max(2, Math.ceil(dist / step));
    const g = this.navGrid;
    const bldPad = isVehicle ? 2.0 : 1.35;
    const vehPad = isVehicle ? 1.85 : 0.85;
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const sx = x0 + (x1 - x0) * t;
      const sz = z0 + (z1 - z0) * t;
      if (this._isBlockedByBuilding(sx, sz, bldPad)) return false;
      if (this._isBlockedByVehicle(sx, sz, vehPad, ignoreVehicle)) return false;
      if (g) {
        const cx = Math.floor((sx - g.min) / g.cellSize);
        const cz = Math.floor((sz - g.min) / g.cellSize);
        if (cx >= 0 && cx < g.cols && cz >= 0 && cz < g.rows) {
          const idx = cz * g.cols + cx;
          if (isVehicle) {
            if (g.staticVehBlocked[idx] || g.dynVehBlocked[idx]) return false;
            if (stayOnRoad && g.roadMask[idx] < 2) return false;
          } else {
            if (g.staticBlocked[idx] || g.dynBlocked[idx]) return false;
          }
        }
      }
    }
    return true;
  }

  _findNavPath(startX, startZ, goalX, goalZ, options = {}) {
    const isVehicle = options.mode === 'vehicle';
    const ignoreVehicle = options.ignoreVehicle || null;

    if (this.navDirty) this._refreshDynamicNavGrid();

    const resolvedGoal = this._resolveWalkablePoint(goalX, goalZ, isVehicle ? 2.2 : 1.6, isVehicle, ignoreVehicle);
    const gxFinal = resolvedGoal.x;
    const gzFinal = resolvedGoal.z;

    if (!this.navGrid) {
      return [new THREE.Vector2(gxFinal, gzFinal)];
    }

    const g = this.navGrid;

    // For infantry, quick straight-line shortcut when clear and short/uncrowded
    if (!isVehicle && Math.hypot(gxFinal - startX, gzFinal - startZ) < 42 && this._hasNavLineOfSight(startX, startZ, gxFinal, gzFinal, false, null)) {
      return [new THREE.Vector2(gxFinal, gzFinal)];
    }

    const sRaw = this._worldToNavCell(startX, startZ);
    const eRaw = this._worldToNavCell(gxFinal, gzFinal);
    const sCell = this._findNearestWalkableCell(sRaw.gx, sRaw.gz, 12, isVehicle, true);
    const eCell = this._findNearestWalkableCell(eRaw.gx, eRaw.gz, 12, isVehicle, true);

    const cols = g.cols;
    const rows = g.rows;
    const startIdx = sCell.gz * cols + sCell.gx;
    const goalIdx = eCell.gz * cols + eCell.gx;

    if (startIdx === goalIdx) {
      return [new THREE.Vector2(gxFinal, gzFinal)];
    }

    // Collect grounded alive vehicles (excluding self) for exact vehicle-vs-vehicle pathing avoidance
    const otherVehFps = [];
    if (isVehicle) {
      for (let i = 0; i < this.vehicles.length; i++) {
        const ov = this.vehicles[i];
        if (!ov.alive || ov === ignoreVehicle) continue;
        const fp = this._getVehicleFootprint(ov);
        if (fp.grounded) otherVehFps.push(fp);
      }
    }

    const staticArr = isVehicle ? g.staticVehBlocked : g.staticBlocked;
    const dynArr = isVehicle ? g.dynVehBlocked : g.dynBlocked;
    const roadArr = g.roadMask;
    const crowdArr = g.dynCrowdCost;

    const isCellBlocked = (idx, cx, cz) => {
      if (idx === startIdx || idx === goalIdx) return false;
      if (staticArr[idx] || dynArr[idx]) return true;
      if (otherVehFps.length > 0) {
        const wx = g.min + (cx + 0.5) * g.cellSize;
        const wz = g.min + (cz + 0.5) * g.cellSize;
        for (let k = 0; k < otherVehFps.length; k++) {
          if (this._isPointInVehicleOBB(wx, wz, otherVehFps[k], 1.85)) return true;
        }
      }
      return false;
    };

    const gScore = g.gScore;
    const cameFrom = g.cameFrom;
    const closed = g.closed;
    gScore.fill(Infinity);
    cameFrom.fill(-1);
    closed.fill(0);

    // Binary min-heap storing [fScore, cellIdx] in parallel arrays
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

    const hScale = isVehicle ? 1.0 : 0.92;
    const octile = (ax, az, bx, bz) => {
      const dx = Math.abs(ax - bx);
      const dz = Math.abs(az - bz);
      return (Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz)) * hScale;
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
    const maxExpansions = isVehicle ? 12000 : 7500;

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
        if (closed[nIdx] || isCellBlocked(nIdx, nx, nz)) continue;

        // Strict no corner-cutting on diagonal steps
        if (dx !== 0 && dz !== 0) {
          if (isCellBlocked(cz * cols + nx, nx, cz) || isCellBlocked(nz * cols + cx, cx, nz)) continue;
        }

        const rm = roadArr[nIdx];
        let terrainMult;
        if (isVehicle) {
          // Strong road preference: stay on roads, swing off-road only to bypass wrecks or reach off-road goal
          terrainMult = rm === 2 ? 1.0 : (rm === 1 ? 2.4 : 5.2);
        } else {
          // Infantry subtly prefers roads/paths and flows around NPC clusters & wrecks
          terrainMult = rm === 2 ? 0.92 : (rm === 1 ? 0.96 : 1.0);
        }

        const crowdPen = crowdArr[nIdx] * (isVehicle ? 0.55 : 0.48);
        const tentG = curG + dirs[d][2] * terrainMult + crowdPen;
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
    const rawOnRoad = [];
    let trace = endIdx;
    while (trace !== -1 && trace !== startIdx) {
      const tx = trace % cols;
      const tz = (trace - tx) / cols;
      const wp = this._navCellToWorld(tx, tz);
      rawPts.push(new THREE.Vector2(wp.x, wp.z));
      rawOnRoad.push(roadArr[trace] === 2);
      trace = cameFrom[trace];
    }
    rawPts.reverse();
    rawOnRoad.reverse();

    if (rawPts.length === 0) {
      return [new THREE.Vector2(gxFinal, gzFinal)];
    }
    if (found) {
      rawPts[rawPts.length - 1].set(gxFinal, gzFinal);
    }

    // String-pull line-of-sight smoothing (for vehicles, preserve road curvature & avoid cutting off-road)
    const smooth = [];
    let anchorX = startX;
    let anchorZ = startZ;
    let anchorRoad = roadArr[startIdx] === 2;
    let i = 0;
    while (i < rawPts.length) {
      let farthest = i;
      const maxJump = isVehicle ? Math.min(rawPts.length - 1, i + 10) : rawPts.length - 1;
      for (let j = maxJump; j > i; j--) {
        const stayOnRoad = isVehicle && anchorRoad && rawOnRoad[j];
        if (this._hasNavLineOfSight(anchorX, anchorZ, rawPts[j].x, rawPts[j].y, isVehicle, ignoreVehicle, stayOnRoad)) {
          farthest = j;
          break;
        }
      }
      smooth.push(rawPts[farthest]);
      anchorX = rawPts[farthest].x;
      anchorZ = rawPts[farthest].y;
      anchorRoad = rawOnRoad[farthest];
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
    if (btnAuto) btnAuto.classList.toggle('hidden-ui', !this.manualWaypoint);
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

  /* -------------------------------------------------------------------
     SMOOTH ENTITY FADE-IN SYSTEM (EDGE INFILTRATION & DISMOUNT)
     ------------------------------------------------------------------- */
  _beginEntityFadeIn(entity, duration = 2.4) {
    if (!entity || !entity.model || !entity.model.root) return;
    if (entity.fadeEntries) this._finishEntityFadeIn(entity);

    const ownedMats = new Set(entity.model.mats ? Object.values(entity.model.mats) : []);
    const tempMatByOrig = new Map();
    const fadeEntries = [];

    entity.model.root.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      const origMat = obj.material;
      let tempMat = tempMatByOrig.get(origMat);
      if (!tempMat) {
        tempMat = ownedMats.has(origMat) ? origMat : origMat.clone();
        tempMatByOrig.set(origMat, tempMat);
        fadeEntries.push({
          origMat,
          tempMat,
          owned: ownedMats.has(origMat),
          meshes: [],
          origTransparent: origMat.transparent,
          origOpacity: origMat.opacity,
          origDepthWrite: origMat.depthWrite,
          origEmissiveIntensity: origMat.emissiveIntensity !== undefined ? origMat.emissiveIntensity : null
        });
      }
      const entry = fadeEntries.find((e) => e.tempMat === tempMat);
      if (entry) {
        entry.meshes.push(obj);
        obj.material = tempMat;
      }
    });

    for (let i = 0; i < fadeEntries.length; i++) {
      const fe = fadeEntries[i];
      fe.tempMat.transparent = true;
      fe.tempMat.opacity = 0;
      fe.tempMat.depthWrite = false;
      if (fe.origEmissiveIntensity !== null) {
        fe.tempMat.emissiveIntensity = 0;
      }
      fe.tempMat.needsUpdate = true;
    }

    entity.fadeAlpha = 0;
    entity.fadeDuration = Math.max(0.15, duration);
    entity.fadeEntries = fadeEntries;
  }

  _updateEntityFade(entity, dt) {
    if (!entity.fadeEntries) return;
    entity.fadeAlpha = Math.min(1, (entity.fadeAlpha || 0) + dt / (entity.fadeDuration || 2.4));
    const t = entity.fadeAlpha;
    const eased = t * t * (3 - 2 * t);

    for (let i = 0; i < entity.fadeEntries.length; i++) {
      const fe = entity.fadeEntries[i];
      fe.tempMat.opacity = eased * fe.origOpacity;
      if (fe.origEmissiveIntensity !== null) {
        fe.tempMat.emissiveIntensity = eased * fe.origEmissiveIntensity;
      }
      if (eased > 0.72 && !fe.tempMat.depthWrite) {
        fe.tempMat.depthWrite = true;
      }
    }

    if (entity.fadeAlpha >= 1) {
      this._finishEntityFadeIn(entity);
    }
  }

  _finishEntityFadeIn(entity) {
    if (!entity || !entity.fadeEntries) return;
    for (let i = 0; i < entity.fadeEntries.length; i++) {
      const fe = entity.fadeEntries[i];
      if (fe.owned) {
        fe.origMat.transparent = fe.origTransparent;
        fe.origMat.opacity = fe.origOpacity;
        fe.origMat.depthWrite = fe.origDepthWrite;
        if (fe.origEmissiveIntensity !== null) {
          fe.origMat.emissiveIntensity = fe.origEmissiveIntensity;
        }
        fe.origMat.needsUpdate = true;
      } else {
        for (let m = 0; m < fe.meshes.length; m++) {
          fe.meshes[m].material = fe.origMat;
        }
        fe.tempMat.dispose();
      }
    }
    entity.fadeEntries = null;
    entity.fadeAlpha = 1;
  }

  _getCombatFocalPoint() {
    const aliveFriendlies = this.friendlies.filter((f) => f.alive && !f.boarded);
    if (aliveFriendlies.length > 0) {
      let cx = 0, cz = 0;
      for (const f of aliveFriendlies) { cx += f.pos.x; cz += f.pos.z; }
      return new THREE.Vector2(cx / aliveFriendlies.length, cz / aliveFriendlies.length);
    }
    return activeMap.waypoints.PHASE1.clone();
  }

  _pickPerimeterEntry(entries, preferNearX = null, preferNearZ = null, isVehicle = false) {
    if (!entries || entries.length === 0) return null;
    const scored = [];
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      // Avoid spawning vehicles directly on top of another vehicle or wreck
      let blockedByVeh = false;
      for (let vi = 0; vi < this.vehicles.length; vi++) {
        const v = this.vehicles[vi];
        const minClear = isVehicle ? 14 : 6;
        if (Math.hypot(v.pos.x - e.x, v.pos.z - e.z) < minClear) {
          blockedByVeh = true;
          break;
        }
      }
      if (blockedByVeh) continue;

      let score = Math.random() * 45;
      if (e.onRoad) score += isVehicle ? 35 : 10;

      // Slightly prefer entries not dead-center inside the player's current reticle view
      const distAim = Math.hypot(e.x - this.aimTarget.x, e.z - this.aimTarget.z);
      score += Math.min(40, distAim * 0.16);

      if (preferNearX !== null && preferNearZ !== null) {
        const dPref = Math.hypot(e.x - preferNearX, e.z - preferNearZ);
        score -= dPref * 0.22;
      }
      scored.push({ entry: e, score });
    }
    if (scored.length === 0) return entries[Math.floor(Math.random() * entries.length)];
    scored.sort((a, b) => b.score - a.score);
    const pool = Math.min(3, scored.length);
    return scored[Math.floor(Math.random() * pool)].entry;
  }

  _spawnSoldierUnit(role, x, z, extra = {}) {
    const resolved = this._resolveWalkablePoint(x, z, 1.4, false);
    const pos = new THREE.Vector3(resolved.x, resolved.y, resolved.z);

    const model = this.assets.createSoldierModel(role);
    model.root.position.copy(pos);
    this.entityGroup.add(model.root);

    // Bravery attribute: Alpha Team (SOF) is steadier; hostiles vary from timid to hardened
    const bravery =
      role === 'friendly' ? 0.62 + Math.random() * 0.24 :
      role === 'rpg' ? 0.44 + Math.random() * 0.34 :
      0.20 + Math.random() * 0.52;

    const unit = {
      role,
      isFriendly: role === 'friendly',
      alive: true,
      boarded: false,
      hp: role === 'friendly' ? 140 : (role === 'rpg' ? 65 : 55),
      maxHp: role === 'friendly' ? 140 : 60,
      pos,
      vel: new THREE.Vector3(),
      yaw: extra.yaw || 0,
      speed: role === 'friendly' ? 4.4 : 3.5 + Math.random() * 0.9,
      walkPhase: Math.random() * Math.PI * 2,
      fireCooldown: 0.8 + Math.random() * 1.4,
      flashTimer: 0,
      deathAge: 0,
      fadeAlpha: 1,
      fadeEntries: null,
      route: [],
      routeIdx: 0,
      repathTimer: 0.4 + Math.random() * 2.2,
      stuckTimer: 0,
      stuckCheckPos: new THREE.Vector2(pos.x, pos.z),
      // Morale / Physical Panic Reaction State
      bravery,
      stress: 0,
      panicState: 'NORMAL', // NORMAL | FLINCH | PRONE_COVER | FLEE | CROUCH_PINNED
      panicTimer: 0,
      panicDir: new THREE.Vector2(1, 0),
      // Articulated 16-Particle Verlet PBD Ragdoll State (initialized on death)
      ragdoll: {
        active: false,
        sleeping: false,
        sleepTimer: 0,
        wasLaunched: false,
        particles: null,
        constraints: null,
        minConstraints: null,
        flight: {
          active: false,
          spent: false,
          arcDist: 0,
          peakAlt: 0,
          airCombo: 0,
          bestAirCombo: 0,
          airborneReached: false,
          touchedGround: false,
          mult: 1,
          lastX: 0,
          lastY: 0,
          lastZ: 0,
          committing: false,
          commitTimer: 0,
          commitMax: 1.5,
          finalPts: 0,
          finalDist: 0,
          finalAirCombo: 0
        }
      },
      model,
      ...extra
    };

    if (extra.fadeInDuration && extra.fadeInDuration > 0) {
      this._beginEntityFadeIn(unit, extra.fadeInDuration);
    }
    return unit;
  }

  _spawnEnemySquad(cx, cz, count = 4, includeRpg = false, opts = {}) {
    const focal = this._getCombatFocalPoint();
    const spawned = [];
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.6;
      const dist = 2.2 + Math.random() * 4.4;
      let sx = cx + Math.cos(ang) * dist;
      let sz = cz + Math.sin(ang) * dist;
      const resolved = this._resolveWalkablePoint(sx, sz, 1.5, false);
      const role = includeRpg && i === 0 ? 'rpg' : 'rifleman';
      const yaw = Math.atan2(focal.x - resolved.x, focal.y - resolved.z);
      const unit = this._spawnSoldierUnit(role, resolved.x, resolved.z, {
        yaw,
        fadeInDuration: opts.fadeInDuration || 0
      });
      if (opts.goalX !== undefined && opts.goalZ !== undefined) {
        unit.route = this._findNavPath(unit.pos.x, unit.pos.z, opts.goalX, opts.goalZ);
        unit.routeIdx = 0;
      }
      this.enemies.push(unit);
      spawned.push(unit);
    }
    this.navDirty = true;
    return spawned;
  }

  _spawnEdgeInfantrySquad(count = 4, includeRpg = false, preferNearX = null, preferNearZ = null) {
    const entry = this._pickPerimeterEntry(this.footEntries, preferNearX, preferNearZ, false);
    if (!entry) return;

    const focal = this._getCombatFocalPoint();
    const inX = entry.dirX;
    const inZ = entry.dirZ;
    const perpX = -inZ;
    const perpZ = inX;
    const baseYaw = Math.atan2(inX, inZ);

    // Compute shared A* approach path from outer perimeter toward the combat zone
    const sharedPath = this._findNavPath(entry.x, entry.z, focal.x, focal.y);

    for (let i = 0; i < count; i++) {
      // Staggered marching column/wedge moving inward from the map edge
      const row = Math.floor(i / 2);
      const side = (i % 2 === 0 ? -1 : 1) * (1.5 + Math.random() * 1.4);
      const trailBack = row * 3.2 + Math.random() * 1.2;
      const sx = entry.x - inX * trailBack + perpX * side;
      const sz = entry.z - inZ * trailBack + perpZ * side;
      const role = includeRpg && i === 0 ? 'rpg' : 'rifleman';
      const unit = this._spawnSoldierUnit(role, sx, sz, {
        yaw: baseYaw,
        fadeInDuration: 2.3 + Math.random() * 0.6,
        route: sharedPath.map((p) => p.clone()),
        routeIdx: 0,
        repathTimer: 2.2 + Math.random() * 2.0
      });
      this.enemies.push(unit);
    }

    this.navDirty = true;
    if (this.elapsed - this.lastEdgeRadioTime > 16) {
      this.lastEdgeRadioTime = this.elapsed;
      this._addRadio('OVERLORD', 'FLIR tracking hostile infantry squad moving in from the outer perimeter.');
    }
  }

  _planVehicleRoute(v, goalX, goalZ) {
    if (this.navDirty) this._refreshDynamicNavGrid();
    const path = this._findNavPath(v.pos.x, v.pos.z, goalX, goalZ, {
      mode: 'vehicle',
      ignoreVehicle: v
    });
    v.goal.set(goalX, goalZ);
    v.path = path && path.length > 0 ? path : [new THREE.Vector2(goalX, goalZ)];
    v.pathIdx = 0;
    v.stuckTimer = 0;
    v.blockedTimer = 0;
    v.replanCooldown = 1.4;
    if (!v.stuckCheckPos) v.stuckCheckPos = new THREE.Vector2(v.pos.x, v.pos.z);
    else v.stuckCheckPos.set(v.pos.x, v.pos.z);
  }

  _spawnVehicle(type = 'technical', opts = {}) {
    const focal = this._getCombatFocalPoint();
    const preferX = opts.preferNearX !== undefined ? opts.preferNearX : null;
    const preferZ = opts.preferNearZ !== undefined ? opts.preferNearZ : null;

    let entry = this._pickPerimeterEntry(this.roadEntries, preferX, preferZ, true);
    if (!entry) {
      const paths = activeMap.vehiclePaths;
      const rawPath = paths[Math.floor(Math.random() * paths.length)];
      const s = rawPath[0];
      const n = rawPath[1] || new THREE.Vector2(0, 0);
      const dx = n.x - s.x;
      const dz = n.y - s.y;
      const dl = Math.hypot(dx, dz) || 1;
      entry = { x: s.x, z: s.y, dirX: dx / dl, dirZ: dz / dl, onRoad: true };
    }

    const resolvedStart = this._resolveWalkablePoint(entry.x, entry.z, 2.4, true);
    const pos = new THREE.Vector3(resolvedStart.x, resolvedStart.y, resolvedStart.z);
    const model = type === 'cargo'
      ? this.assets.createCargoTruckModel()
      : this.assets.createTechnicalModel();

    model.root.position.copy(pos);
    this.entityGroup.add(model.root);

    // Choose a realistic on-road drop-off or firing staging point near the battle
    const goalTargetX = opts.targetX !== undefined ? opts.targetX : focal.x;
    const goalTargetZ = opts.targetZ !== undefined ? opts.targetZ : focal.y;
    const minDist = type === 'cargo' ? 46 : 36;
    const maxDist = type === 'cargo' ? 86 : 74;
    const stagingGoal = this._findRoadStagingPoint(goalTargetX, goalTargetZ, minDist, maxDist, pos.x, pos.z);

    // Build passenger manifest for troop transports
    const cargoManifest = [];
    if (type === 'cargo') {
      const troopCount = opts.count || (4 + (Math.random() < 0.45 ? 1 : 0));
      const includeRpg = opts.includeRpg !== undefined ? opts.includeRpg : (Math.random() < 0.55);
      for (let i = 0; i < troopCount; i++) {
        cargoManifest.push(includeRpg && i === 0 ? 'rpg' : 'rifleman');
      }
    }

    const v = {
      type,
      alive: true,
      state: 'DRIVING', // DRIVING | DISMOUNTING | ENGAGING | PARKED | WRECK
      hp: type === 'cargo' ? 210 : 155,
      pos,
      vel: new THREE.Vector3(),
      yaw: Math.atan2(entry.dirX, entry.dirZ),
      pitch: 0,
      roll: 0,
      angVel: new THREE.Vector3(), // x: pitchVel, y: yawVel, z: rollVel
      physSleeping: true,
      mass: type === 'cargo' ? 2.1 : 1.0,
      halfW: type === 'cargo' ? 1.55 : 1.25,
      halfL: type === 'cargo' ? 4.2 : 3.0,
      height: type === 'cargo' ? 3.5 : 2.35,
      speed: type === 'cargo' ? 9.6 : 13.5,
      currentSpeed: type === 'cargo' ? 6.5 : 9.2,
      goal: stagingGoal.clone(),
      path: [],
      pathIdx: 0,
      stuckTimer: 0,
      blockedTimer: 0,
      collisionBlocked: false,
      replanCooldown: 0,
      repositionTimer: 10 + Math.random() * 6,
      stuckCheckPos: new THREE.Vector2(pos.x, pos.z),
      fireCooldown: 1.5,
      flashTimer: 0,
      dismounted: false,
      tailgateOpen: false,
      cargoManifest,
      dismountTimer: 0,
      fadeAlpha: 1,
      fadeEntries: null,
      wreckAge: 0,
      smokeTimer: 0,
      model
    };

    this._planVehicleRoute(v, stagingGoal.x, stagingGoal.y);
    if (v.path.length > 0) {
      const firstWp = v.path[0];
      const dx = firstWp.x - v.pos.x;
      const dz = firstWp.y - v.pos.z;
      if (Math.hypot(dx, dz) > 1.0) {
        v.yaw = Math.atan2(dx, dz);
      }
    }
    model.root.rotation.set(0, v.yaw, 0, 'YXZ');

    // Smooth fade-in while already rolling inward from the map edge
    this._beginEntityFadeIn(v, 2.5);

    this.vehicles.push(v);
    this.navDirty = true;
    const roadDesc = entry.onRoad ? 'on perimeter road' : 'from outer perimeter';
    this._addRadio(
      'OVERLORD',
      type === 'cargo'
        ? `Hostile 6x6 troop transport inbound ${roadDesc} — intercept before dismount!`
        : `Hostile armed technical inbound ${roadDesc}.`
    );
    return v;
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
    this.playTimeSec += dt;
    const overdrive = this.arcade.hasNoCooldown();
    const infAmmo = this.arcade.hasInfiniteAmmo();
    for (let i = 0; i < 5; i++) {
      if (this.weaponCooldowns[i] > 0) this.weaponCooldowns[i] = Math.max(0, this.weaponCooldowns[i] - dt);
    }
    for (let i = 0; i < this.fpvCooldowns.length; i++) {
      if (this.fpvCooldowns[i] > 0) this.fpvCooldowns[i] = Math.max(0, this.fpvCooldowns[i] - dt);
    }

    if (this.fpvMode) {
      if (this.fpvSignalLostTimer > 0) {
        this.fpvSignalLostTimer = Math.max(0, this.fpvSignalLostTimer - dt);
        if (this.fpvSignalLostTimer <= 0) {
          this._finishFpvSignalLost();
        }
      } else if (this.fpvActive) {
        this._updateFpvFlight(dt);
      } else if (this.isFiring && !this.fpvActionLatch) {
        this.fpvActionLatch = true;
        this._launchFpvDrone();
      }
      this._updateFpvBombs(dt);
    } else {
      if (overdrive || infAmmo) {
        // Overdrive & Infinite Ammo prevent 25mm barrel overheat completely
        this.gatlingOverheated = false;
        this.gatlingHeat = Math.max(0, this.gatlingHeat - dt * 1.4);
      } else if (this.isFiring && this.weaponIdx === 2 && !this.gatlingOverheated) {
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

    // Refresh dynamic obstacle & NPC crowd-cost navgrid layer at 4 Hz (or immediately when dirty)
    this.navRefreshTimer -= dt;
    if (this.navDirty || this.navRefreshTimer <= 0) {
      this._refreshDynamicNavGrid();
      this.navRefreshTimer = 0.25;
    }

    this.spawnTimer -= dt;
    const levelScale = activeMap.enemyScale || 1.0;
    const aliveEnemies = this.enemies.filter((e) => e.alive).length;
    const maxEnemies = Math.round((this.endlessMode ? 24 : 14 + this.phase * 3) * levelScale);
    const aliveVeh = this.vehicles.filter((v) => v.alive).length;
    const maxVeh = this.endlessMode ? 4 : Math.max(3, Math.round(3 * levelScale));
    if (this.spawnTimer <= 0 && aliveEnemies < maxEnemies) {
      this.spawnTimer = (this.endlessMode ? 8.0 : 11.2 - this.phase * 1.4) / Math.sqrt(levelScale);
      const troopCount = 3 + Math.floor(Math.random() * 2);
      const includeRpg = Math.random() < 0.42;
      // Realistic reinforcements: either ride in on a 6x6 troop transport along roads, or infiltrate on foot from the outer edge
      if (aliveVeh < maxVeh && Math.random() < 0.44) {
        this._spawnVehicle('cargo', { count: troopCount + 1, includeRpg });
        this.vehicleTimer = Math.max(this.vehicleTimer, 11.0);
      } else {
        this._spawnEdgeInfantrySquad(troopCount, includeRpg);
      }
    }

    this.vehicleTimer -= dt;
    const currentAliveVeh = this.vehicles.filter((v) => v.alive).length;
    if (this.vehicleTimer <= 0 && currentAliveVeh < maxVeh) {
      this.vehicleTimer = this.endlessMode ? 17 : 22;
      const pickCargo = aliveEnemies < maxEnemies && Math.random() < 0.36;
      this._spawnVehicle(pickCargo ? 'cargo' : 'technical');
    }

    this._updateMissionPhases(dt, aliveFriendlies);
    this._updateFriendlies(dt);
    this._updateEnemies(dt);
    this._updateVehicles(dt);
    this._resolveVehicleVsVehicleCollisions(dt);
    this._resolveSoldierCollisions();
    this._updateDebris(dt);
    this._updateHeli(dt);
    this._updateProjectilesAndVfx(dt);
    this._updateSwarmMissiles(dt);
    this._updateMissileTrails(dt);
    this._updateArcadePowerups(dt);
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
    const dangerRadius = wpn.isNuke ? wpn.radius * 0.38 + 8 : (wpn.isSwarm ? 10 : wpn.radius + 7);
    let dangerClose = false;
    for (const f of aliveFriendlies) {
      if (Math.hypot(f.pos.x - this.aimTarget.x, f.pos.z - this.aimTarget.z) < dangerRadius) {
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
        const p2 = activeMap.waypoints.PHASE2;
        if (this.vehicles.filter((v) => v.alive).length < 3) {
          this._spawnVehicle('cargo', { count: 4, includeRpg: true, preferNearX: p2.x + 60, preferNearZ: p2.y + 40, targetX: p2.x, targetZ: p2.y });
        } else {
          this._spawnEdgeInfantrySquad(4, true, p2.x + 60, p2.y + 40);
        }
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
        if (!e.alive || (e.fadeAlpha !== undefined && e.fadeAlpha < 0.35)) continue;
        const d = f.pos.distanceTo(e.pos);
        if (d < minD) { minD = d; nearestEnemy = e; }
      }

      let targetX = f.pos.x;
      let targetZ = f.pos.z;
      let moving = false;

      if (f.panicState === 'PRONE_COVER' || f.panicState === 'FLINCH' || f.panicState === 'CROUCH_PINNED') {
        moving = false;
        this._resolveVehicleObstacleCollision(f.pos, 0.85, null, null, f.pos.y);
        this._resolveBuildingCollision(f.pos, 1.2);
        f.pos.y = this._getGroundHeight(f.pos.x, f.pos.z);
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
    let repathsThisFrame = 0;

    for (const e of this.enemies) {
      if (!e.alive) {
        this._updateDeadSoldier(e, dt);
        continue;
      }

      if (e.fadeEntries) {
        this._updateEntityFade(e, dt);
      }

      // Stress decay & physical panic countdown
      e.stress = Math.max(0, e.stress - dt * 0.16);
      if (e.panicTimer > 0) {
        e.panicTimer -= dt;
        if (e.panicTimer <= 0) e.panicState = 'NORMAL';
      }

      if (e.panicState === 'PRONE_COVER' || e.panicState === 'FLINCH' || e.panicState === 'CROUCH_PINNED') {
        this._resolveVehicleObstacleCollision(e.pos, 0.85, null, null, e.pos.y);
        this._resolveBuildingCollision(e.pos, 1.2);
        e.pos.y = this._getGroundHeight(e.pos.x, e.pos.z);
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

      const dxGoal = targetPos.x - e.pos.x;
      const dzGoal = targetPos.z - e.pos.z;

      const engageRange = target ? (e.role === 'rpg' ? 48 : 34) : 14;
      let moving = false;
      if (minD > engageRange) {
        moving = true;

        // Budgeted A* navpath planning so enemies route around buildings, destroyed cars & congested chokes
        e.repathTimer = (e.repathTimer !== undefined ? e.repathTimer : 0) - dt;
        const needsRoute = !e.route || e.route.length === 0 || e.routeIdx >= e.route.length;
        if ((needsRoute || e.repathTimer <= 0) && repathsThisFrame < 3) {
          repathsThisFrame++;
          e.route = this._findNavPath(e.pos.x, e.pos.z, targetPos.x, targetPos.z);
          e.routeIdx = 0;
          e.repathTimer = 2.6 + Math.random() * 1.8;
        }

        let moveDx = dxGoal;
        let moveDz = dzGoal;
        if (e.route && e.routeIdx < e.route.length) {
          let wp = e.route[e.routeIdx];
          let dWp = Math.hypot(wp.x - e.pos.x, wp.y - e.pos.z);
          while (dWp < 2.8 && e.routeIdx < e.route.length - 1) {
            e.routeIdx++;
            wp = e.route[e.routeIdx];
            dWp = Math.hypot(wp.x - e.pos.x, wp.y - e.pos.z);
          }
          moveDx = wp.x - e.pos.x;
          moveDz = wp.y - e.pos.z;
        }

        this._moveSoldierWithAvoidance(e, moveDx, moveDz, e.speed * dt);
        e.walkPhase += dt * 8.5;

        // Stuck detector: force replan if blocked by a fresh wreck or corner
        e.stuckTimer = (e.stuckTimer || 0) + dt;
        if (!e.stuckCheckPos) e.stuckCheckPos = new THREE.Vector2(e.pos.x, e.pos.z);
        if (e.stuckTimer >= 1.5) {
          const moved = Math.hypot(e.pos.x - e.stuckCheckPos.x, e.pos.z - e.stuckCheckPos.y);
          if (moved < 1.1 && repathsThisFrame < 4) {
            repathsThisFrame++;
            e.route = this._findNavPath(e.pos.x, e.pos.z, targetPos.x, targetPos.z);
            e.routeIdx = 0;
            e.repathTimer = 2.2;
          }
          e.stuckTimer = 0;
          e.stuckCheckPos.set(e.pos.x, e.pos.z);
        }
      } else {
        e.yaw = Math.atan2(dxGoal, dzGoal);
        e.stuckTimer = 0;
        if (e.stuckCheckPos) e.stuckCheckPos.set(e.pos.x, e.pos.z);
        this._resolveVehicleObstacleCollision(e.pos, 0.85, null, null, e.pos.y);
        this._resolveBuildingCollision(e.pos, 1.2);
        e.pos.y = this._getGroundHeight(e.pos.x, e.pos.z);
      }

      e.fireCooldown -= dt;
      if (target && (e.fadeAlpha === undefined || e.fadeAlpha > 0.45) && minD < engageRange + 16 && e.fireCooldown <= 0) {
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

    // Bounce off buildings & other vehicles (no clipping through walls or wrecks!)
    const hitWall = this._resolveBuildingCollision(v.pos, v.halfW + 0.6, v.vel, v.pos.y);
    const hitVeh = this._resolveVehicleObstacleCollision(v.pos, v.halfW + 0.5, v.vel, v, v.pos.y);
    if (hitWall || hitVeh.hit) {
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

    const gy = this._getGroundHeight(v.pos.x, v.pos.z);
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
        this.navDirty = true;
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
    const power = (wpn.id === 4 ? 38.0 : (wpn.id === 0 ? 22.0 : (wpn.id === 3 ? 14.0 : (wpn.id === 1 ? 11.5 : 4.2)))) * falloff / v.mass;
    v.physSleeping = false;
    this.navDirty = true;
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
        if (d.mesh.material && d.mesh.material.dispose) d.mesh.material.dispose();
        this.debris.splice(i, 1);
        continue;
      }
      d.vel.y -= 20 * dt;
      d.pos.addScaledVector(d.vel, dt);
      this._resolveBuildingCollision(d.pos, 0.45, d.vel, d.pos.y);
      this._resolveVehicleObstacleCollision(d.pos, 0.45, d.vel, null, d.pos.y);
      const gy = this._getGroundHeight(d.pos.x, d.pos.z) + 0.15;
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
      const shade = THREE.MathUtils.lerp(d.startShade || 0.95, 0.27, cool);
      d.mesh.material.color.setRGB(shade, shade, shade);
    }
  }

  _updateVehicles(dt) {
    const aliveFriendlies = this.friendlies.filter((f) => f.alive && !f.boarded);
    const focal = this._getCombatFocalPoint();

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

      if (v.fadeEntries) {
        this._updateEntityFade(v, dt);
      }

      // Smoothly damp suspension rock back to level while driving
      v.pitch = THREE.MathUtils.lerp(v.pitch, 0, dt * 5.0);
      v.roll = THREE.MathUtils.lerp(v.roll, 0, dt * 5.0);
      v.replanCooldown = Math.max(0, (v.replanCooldown || 0) - dt);
      let steerAngle = 0;
      let isMoving = false;

      if (v.state === 'DRIVING') {
        if (!v.path || v.pathIdx >= v.path.length) {
          if (v.type === 'cargo' && !v.dismounted) {
            v.state = 'DISMOUNTING';
            v.tailgateOpen = true;
            v.dismountTimer = 0.55;
            v.currentSpeed = 0;
            this.navDirty = true;
            this._addRadio('ALPHA 1-1', 'Hostile 6x6 halted — infantry dismounting from rear tailgate!');
          } else {
            v.state = v.type === 'cargo' ? 'PARKED' : 'ENGAGING';
            v.currentSpeed = 0;
            this.navDirty = true;
          }
        } else {
          // Advance past close intermediate waypoints smoothly
          let wp = v.path[v.pathIdx];
          let dx = wp.x - v.pos.x;
          let dz = wp.y - v.pos.z;
          let dist = Math.hypot(dx, dz);
          const isFinalWp = v.pathIdx === v.path.length - 1;
          const arriveDist = isFinalWp ? 5.2 : 4.6;

          while (dist < arriveDist && v.pathIdx < v.path.length - 1) {
            v.pathIdx++;
            wp = v.path[v.pathIdx];
            dx = wp.x - v.pos.x;
            dz = wp.y - v.pos.z;
            dist = Math.hypot(dx, dz);
          }

          if (v.pathIdx >= v.path.length - 1 && dist < 5.2) {
            if (v.type === 'cargo' && !v.dismounted) {
              v.state = 'DISMOUNTING';
              v.tailgateOpen = true;
              v.dismountTimer = 0.55;
              v.currentSpeed = 0;
              this.navDirty = true;
              this._addRadio('ALPHA 1-1', 'Hostile 6x6 halted — infantry dismounting from rear tailgate!');
            } else {
              v.state = v.type === 'cargo' ? 'PARKED' : 'ENGAGING';
              v.currentSpeed = 0;
              this.navDirty = true;
            }
          } else {
            // Look ahead along vehicle heading for wrecks, other vehicles, or buildings
            const fwdX = Math.sin(v.yaw);
            const fwdZ = Math.cos(v.yaw);
            const probeNearX = v.pos.x + fwdX * (v.halfL + 3.2);
            const probeNearZ = v.pos.z + fwdZ * (v.halfL + 3.2);
            const probeFarX = v.pos.x + fwdX * (v.halfL + 8.5);
            const probeFarZ = v.pos.z + fwdZ * (v.halfL + 8.5);

            const nearBlocked =
              this._isBlockedByVehicle(probeNearX, probeNearZ, v.halfW + 0.55, v) ||
              this._isBlockedByBuilding(probeNearX, probeNearZ, v.halfW + 0.45);
            const farBlocked =
              this._isBlockedByVehicle(probeFarX, probeFarZ, v.halfW + 0.65, v) ||
              this._isBlockedByBuilding(probeFarX, probeFarZ, v.halfW + 0.55);

            // Re-plan road/bypass A* path if a wreck or other vehicle blocks the lane ahead
            if ((nearBlocked || farBlocked || v.collisionBlocked) && v.replanCooldown <= 0) {
              this._refreshDynamicNavGrid();
              this._planVehicleRoute(v, v.goal.x, v.goal.y);
              v.collisionBlocked = false;
              if (v.path && v.pathIdx < v.path.length) {
                wp = v.path[v.pathIdx];
                dx = wp.x - v.pos.x;
                dz = wp.y - v.pos.z;
                dist = Math.hypot(dx, dz);
              }
            }

            // Compute desired yaw with local steering nudges around close obstacles/wrecks
            let desiredYaw = Math.atan2(dx, dz);
            if (nearBlocked) {
              const offsets = [0.65, -0.65, 1.2, -1.2];
              for (let oi = 0; oi < offsets.length; oi++) {
                const testYaw = desiredYaw + offsets[oi];
                const tx = v.pos.x + Math.sin(testYaw) * (v.halfL + 4.2);
                const tz = v.pos.z + Math.cos(testYaw) * (v.halfL + 4.2);
                if (
                  !this._isBlockedByVehicle(tx, tz, v.halfW + 0.5, v) &&
                  !this._isBlockedByBuilding(tx, tz, v.halfW + 0.5)
                ) {
                  desiredYaw = testYaw;
                  break;
                }
              }
            }

            let diff = desiredYaw - v.yaw;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            steerAngle = THREE.MathUtils.clamp(diff * 1.15, -0.56, 0.56);
            v.yaw += diff * Math.min(1, dt * 4.4);

            // Smooth target speed: slow for sharp turns, final approach, or blocked lane
            const turnFactor = THREE.MathUtils.clamp(1 - Math.abs(diff) * 0.42, 0.35, 1.0);
            const finalGoalDist = Math.hypot(v.goal.x - v.pos.x, v.goal.y - v.pos.z);
            const approachFactor = finalGoalDist < 16 ? THREE.MathUtils.clamp(finalGoalDist / 16, 0.32, 1.0) : 1.0;
            let targetSpeed = v.speed * turnFactor * approachFactor;
            if (nearBlocked || v.collisionBlocked) targetSpeed *= 0.25;

            v.currentSpeed = THREE.MathUtils.lerp(v.currentSpeed || 0, targetSpeed, Math.min(1, dt * 4.5));
            v.collisionBlocked = false;

            if (v.currentSpeed > 0.35) {
              isMoving = true;
              v.pos.x += Math.sin(v.yaw) * v.currentSpeed * dt;
              v.pos.z += Math.cos(v.yaw) * v.currentSpeed * dt;
              this._resolveBuildingCollision(v.pos, v.halfW + 0.65);
              const vehColl = this._resolveVehicleObstacleCollision(v.pos, v.halfW + 0.5, null, v, v.pos.y);
              if (vehColl.hit) {
                v.collisionBlocked = true;
                v.currentSpeed *= 0.25;
              }
              v.pos.y = this._getGroundHeight(v.pos.x, v.pos.z);

              for (const w of v.model.wheels) {
                w.rotation.x += v.currentSpeed * dt * 1.4;
              }
            }

            // Stuck detector: replan if jammed by wrecks, or emergency dismount for cargo trucks near combat
            v.stuckTimer = (v.stuckTimer || 0) + dt;
            if (v.stuckTimer >= 1.6) {
              const moved = Math.hypot(v.pos.x - v.stuckCheckPos.x, v.pos.z - v.stuckCheckPos.y);
              if (moved < 1.8) {
                v.blockedTimer = (v.blockedTimer || 0) + v.stuckTimer;
                const distToBattle = Math.hypot(v.pos.x - focal.x, v.pos.z - focal.y);
                if (v.type === 'cargo' && !v.dismounted && distToBattle < 118 && v.blockedTimer >= 2.6) {
                  v.state = 'DISMOUNTING';
                  v.tailgateOpen = true;
                  v.dismountTimer = 0.45;
                  v.currentSpeed = 0;
                  this.navDirty = true;
                  this._addRadio('ALPHA 1-1', 'Road blocked! Hostile cargo truck halting early to dismount troops!');
                } else {
                  // Pick a fresh staging road point if current one is completely cut off
                  if (v.blockedTimer >= 3.2) {
                    const altGoal = this._findRoadStagingPoint(focal.x, focal.y, 40, 92, v.pos.x, v.pos.z);
                    this._planVehicleRoute(v, altGoal.x, altGoal.y);
                  } else {
                    this._planVehicleRoute(v, v.goal.x, v.goal.y);
                  }
                }
              } else {
                v.blockedTimer = Math.max(0, (v.blockedTimer || 0) - 0.8);
              }
              v.stuckTimer = 0;
              v.stuckCheckPos.set(v.pos.x, v.pos.z);
            }
          }
        }
      } else if (v.state === 'DISMOUNTING') {
        // Staggered realistic troop exit out the rear tailgate of the 6x6 transport
        v.currentSpeed = THREE.MathUtils.lerp(v.currentSpeed || 0, 0, Math.min(1, dt * 6));
        v.tailgateOpen = true;
        v.dismountTimer -= dt;
        if (v.dismountTimer <= 0) {
          if (v.cargoManifest && v.cargoManifest.length > 0) {
            const role = v.cargoManifest.shift();
            const backX = -Math.sin(v.yaw);
            const backZ = -Math.cos(v.yaw);
            const rightX = Math.cos(v.yaw);
            const rightZ = -Math.sin(v.yaw);
            const idx = v.cargoManifest.length;
            const sideOff = (idx % 2 === 0 ? -1 : 1) * (0.9 + Math.random() * 0.8);
            const spawnX = v.pos.x + backX * (v.halfL + 1.65) + rightX * sideOff;
            const spawnZ = v.pos.z + backZ * (v.halfL + 1.65) + rightZ * sideOff;

            const soldier = this._spawnSoldierUnit(role, spawnX, spawnZ, {
              yaw: Math.atan2(backX, backZ),
              fadeInDuration: 0.55
            });
            soldier.route = this._findNavPath(soldier.pos.x, soldier.pos.z, focal.x, focal.y);
            soldier.routeIdx = 0;
            this.enemies.push(soldier);
            this.navDirty = true;
            v.dismountTimer = 0.45 + Math.random() * 0.18;
          } else {
            v.dismounted = true;
            if (v.model.troopGroup) v.model.troopGroup.visible = false;
            v.state = 'PARKED';
            this.navDirty = true;
          }
        }
      } else if (v.state === 'ENGAGING' && v.type === 'technical') {
        // Periodically reposition technical along roads if Alpha Team advances far away
        v.repositionTimer = (v.repositionTimer || 10) - dt;
        if (v.repositionTimer <= 0) {
          v.repositionTimer = 10 + Math.random() * 5;
          const distBattle = Math.hypot(v.pos.x - focal.x, v.pos.z - focal.y);
          if (distBattle > 96) {
            const newGoal = this._findRoadStagingPoint(focal.x, focal.y, 38, 72, v.pos.x, v.pos.z);
            this._planVehicleRoute(v, newGoal.x, newGoal.y);
            v.state = 'DRIVING';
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
        const gateDown = v.tailgateOpen || v.dismounted;
        const targetGate = gateDown ? -1.48 : 0;
        const targetFlap = gateDown ? 1.25 : (isMoving ? 0.12 + Math.sin(this.elapsed * 11) * 0.06 : 0.04);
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

      if (v.type === 'technical' && v.model.turret && aliveFriendlies.length > 0 && (v.fadeAlpha === undefined || v.fadeAlpha > 0.45)) {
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

  /* -------------------------------------------------------------------
     16-PARTICLE VERLET PBD ARTICULATED RAGDOLL PHYSICS
     ------------------------------------------------------------------- */
  _ensureRagdollScratch() {
    if (!this._ragScratch) {
      this._ragScratch = {
        v0: new THREE.Vector3(),
        v1: new THREE.Vector3(),
        v2: new THREE.Vector3(),
        v3: new THREE.Vector3(),
        up: new THREE.Vector3(),
        right: new THREE.Vector3(),
        fwd: new THREE.Vector3(),
        tmpPos: new THREE.Vector3(),
        tmpVel: new THREE.Vector3(),
        mat4: new THREE.Matrix4(),
        qPelvis: new THREE.Quaternion(),
        qChest: new THREE.Quaternion(),
        qInv: new THREE.Quaternion(),
        qBone: new THREE.Quaternion(),
        qLocal: new THREE.Quaternion(),
        restDown: new THREE.Vector3(0, -1, 0),
        restUp: new THREE.Vector3(0, 1, 0)
      };
    }
    return this._ragScratch;
  }

  _initVerletRagdoll(unit) {
    const m = unit.model;
    const S = 1.38; // Matches root.scale in ThermalAssetLib.createSoldierModel
    m.root.updateMatrixWorld(true);

    const sample = (group, lx, ly, lz) => {
      const v = new THREE.Vector3(lx, ly, lz);
      if (group && typeof group.localToWorld === 'function') {
        group.localToWorld(v);
      } else {
        v.multiplyScalar(S).add(unit.pos);
      }
      return v;
    };

    // 16 anatomical joints:
    // 0:pelvis 1:chest 2:head 3:lShoulder 4:rShoulder 5:lElbow 6:lHand
    // 7:rElbow 8:rHand 9:lHip 10:rHip 11:lKnee 12:lFoot 13:rKnee 14:rFoot 15:sternum
    const specs = [
      { pos: sample(m.pelvis, 0, 0, 0),             invMass: 1 / 1.4,  r: 0.16 * S, collide: true },  // 0 pelvis
      { pos: sample(m.torso, 0, 0.44, 0),           invMass: 1 / 1.5,  r: 0.19 * S, collide: true },  // 1 chest
      { pos: sample(m.headGroup, 0, 0.22, 0),       invMass: 1 / 0.65, r: 0.15 * S, collide: true },  // 2 head
      { pos: sample(m.leftArm.shoulder, 0, 0, 0),   invMass: 1 / 0.55, r: 0.11 * S, collide: true },  // 3 lShoulder
      { pos: sample(m.rightArm.shoulder, 0, 0, 0),  invMass: 1 / 0.55, r: 0.11 * S, collide: true },  // 4 rShoulder
      { pos: sample(m.leftArm.elbow, 0, 0, 0),      invMass: 1 / 0.35, r: 0.08 * S, collide: false }, // 5 lElbow
      { pos: sample(m.leftArm.wrist, 0, 0, 0),      invMass: 1 / 0.25, r: 0.08 * S, collide: true },  // 6 lHand
      { pos: sample(m.rightArm.elbow, 0, 0, 0),     invMass: 1 / 0.35, r: 0.08 * S, collide: false }, // 7 rElbow
      { pos: sample(m.rightArm.wrist, 0, 0, 0),     invMass: 1 / 0.25, r: 0.08 * S, collide: true },  // 8 rHand
      { pos: sample(m.leftLeg.hip, 0, 0, 0),        invMass: 1 / 0.65, r: 0.11 * S, collide: false }, // 9 lHip
      { pos: sample(m.rightLeg.hip, 0, 0, 0),       invMass: 1 / 0.65, r: 0.11 * S, collide: false }, // 10 rHip
      { pos: sample(m.leftLeg.knee, 0, 0, 0),       invMass: 1 / 0.45, r: 0.10 * S, collide: false }, // 11 lKnee
      { pos: sample(m.leftLeg.ankle, 0, 0, 0),      invMass: 1 / 0.35, r: 0.11 * S, collide: true },  // 12 lFoot
      { pos: sample(m.rightLeg.knee, 0, 0, 0),      invMass: 1 / 0.45, r: 0.10 * S, collide: false }, // 13 rKnee
      { pos: sample(m.rightLeg.ankle, 0, 0, 0),     invMass: 1 / 0.35, r: 0.11 * S, collide: true },  // 14 rFoot
      { pos: sample(m.torso, 0, 0.26, 0.22),        invMass: 1 / 0.70, r: 0.13 * S, collide: false }  // 15 sternum (3D volume)
    ];

    const particles = specs.map((sp) => ({
      x: sp.pos.x, y: sp.pos.y, z: sp.pos.z,
      px: sp.pos.x, py: sp.pos.y, pz: sp.pos.z,
      invMass: sp.invMass,
      r: sp.r,
      collide: sp.collide
    }));

    // Exact anatomical bone lengths in world units (scaled by S)
    const constraints = [
      // Core spine & head
      [0, 1, 0.52 * S, 1.0],                        // pelvis - chest
      [1, 2, 0.32 * S, 0.95],                       // chest - head
      // Rigid pelvis triangle
      [0, 9,  Math.hypot(0.125, 0.04) * S, 1.0],    // pelvis - lHip
      [0, 10, Math.hypot(0.125, 0.04) * S, 1.0],    // pelvis - rHip
      [9, 10, 0.25 * S, 1.0],                       // lHip - rHip
      // Rigid shoulder yoke
      [1, 3, 0.255 * S, 1.0],                       // chest - lShoulder
      [1, 4, 0.255 * S, 1.0],                       // chest - rShoulder
      [3, 4, 0.51 * S, 1.0],                        // lShoulder - rShoulder
      // 3D ribcage tetrahedron (sternum gives real front/back volume & prevents inversion)
      [15, 1, Math.hypot(0.18, 0.22) * S, 0.95],    // sternum - chest
      [15, 0, Math.hypot(0.34, 0.22) * S, 0.90],    // sternum - pelvis
      [15, 3, Math.hypot(0.255, 0.18, 0.22) * S, 0.90], // sternum - lShoulder
      [15, 4, Math.hypot(0.255, 0.18, 0.22) * S, 0.90], // sternum - rShoulder
      // Semi-rigid torso braces (allow natural waist bend/twist without collapse)
      [9, 3,  Math.hypot(0.13, 0.56) * S, 0.72],    // lHip - lShoulder
      [10, 4, Math.hypot(0.13, 0.56) * S, 0.72],    // rHip - rShoulder
      [9, 4,  Math.hypot(0.38, 0.56) * S, 0.65],    // lHip - rShoulder
      [10, 3, Math.hypot(0.38, 0.56) * S, 0.65],    // rHip - lShoulder
      [0, 3,  Math.hypot(0.255, 0.52) * S, 0.78],   // pelvis - lShoulder
      [0, 4,  Math.hypot(0.255, 0.52) * S, 0.78],   // pelvis - rShoulder
      [1, 9,  Math.hypot(0.125, 0.56) * S, 0.80],   // chest - lHip
      [1, 10, Math.hypot(0.125, 0.56) * S, 0.80],   // chest - rHip
      // Left & right arms
      [3, 5, 0.29 * S, 1.0],                        // lShoulder - lElbow
      [5, 6, 0.265 * S, 1.0],                       // lElbow - lHand
      [4, 7, 0.29 * S, 1.0],                        // rShoulder - rElbow
      [7, 8, 0.265 * S, 1.0],                       // rElbow - rHand
      // Left & right legs
      [9, 11,  0.43 * S, 1.0],                      // lHip - lKnee
      [11, 12, 0.39 * S, 1.0],                      // lKnee - lFoot
      [10, 13, 0.43 * S, 1.0],                      // rHip - rKnee
      [13, 14, 0.39 * S, 1.0]                       // rKnee - rFoot
    ];

    // Minimum-distance anatomical joint limits (push apart only if closer than minDist)
    const minConstraints = [
      [0, 2,  0.66 * S, 0.55],   // head cannot fold into pelvis
      [2, 3,  0.25 * S, 0.50],   // head clear of left shoulder
      [2, 4,  0.25 * S, 0.50],   // head clear of right shoulder
      [2, 15, 0.28 * S, 0.45],   // chin clear of sternum
      [9, 12, 0.38 * S, 0.55],   // realistic max left knee bend
      [10, 14, 0.38 * S, 0.55],  // realistic max right knee bend
      [3, 6,  0.24 * S, 0.45],   // realistic max left elbow bend
      [4, 8,  0.24 * S, 0.45],   // realistic max right elbow bend
      [11, 13, 0.17 * S, 0.40],  // knees don't collapse together
      [12, 14, 0.15 * S, 0.35]   // feet don't collapse together
    ];

    // Re-center m.pelvis at local origin so m.root sits directly at the pelvis center of mass
    m.pelvis.position.set(0, 0, 0);
    unit.pos.set(particles[0].x, particles[0].y, particles[0].z);

    const r = unit.ragdoll;
    r.active = true;
    r.sleeping = false;
    r.sleepTimer = 0;
    r.wasLaunched = false;
    r.particles = particles;
    r.constraints = constraints;
    r.minConstraints = minConstraints;

    this._poseModelFromRagdoll(unit);
  }

  _applyRagdollImpulse(unit, blastOrigin, blastPower = 35, isPostDeath = false) {
    const r = unit.ragdoll;
    if (!r.active || !r.particles) {
      this._initVerletRagdoll(unit);
    }

    r.sleeping = false;
    r.sleepTimer = 0;

    const particles = r.particles;
    const isSmallArms = !isPostDeath && blastPower <= 30;
    const dtRef = r.lastH || (1 / 120); // Matches substep h so (pos - prev) / dtRef == exact m/s velocity
    r.lastH = dtRef;

    const bx = blastOrigin ? blastOrigin.x : unit.pos.x;
    const by = blastOrigin ? blastOrigin.y : unit.pos.y;
    const bz = blastOrigin ? blastOrigin.z : unit.pos.z;

    let maxUpSpeed = 0;

    if (isSmallArms) {
      // Bullet kill: upper torso/chest takes focused knockback while legs buckle naturally under gravity
      const awayX = particles[1].x - bx;
      const awayZ = particles[1].z - bz;
      const d = Math.hypot(awayX, awayZ) || 1;
      const nx = awayX / d;
      const nz = awayZ / d;
      const perpX = -nz;
      const perpZ = nx;
      const sideTwist = (Math.random() - 0.5) * 1.4;
      const hitForce = 2.0 + Math.random() * 1.8;

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        // Upper body (chest/head/shoulders/arms) absorbs impact; feet/knees stay planted and buckle
        let w = 0.35;
        if (i === 1 || i === 15) w = 1.15;
        else if (i === 2) w = 1.25;
        else if (i === 3 || i === 4) w = 0.95;
        else if (i === 5 || i === 6 || i === 7 || i === 8) w = 0.75;
        else if (i === 0 || i === 9 || i === 10) w = 0.45;
        else if (i === 11 || i === 13) w = 0.22;
        else if (i === 12 || i === 14) w = 0.05;

        const vx = (nx * hitForce + perpX * sideTwist * (i === 3 || i === 4 ? (i === 3 ? -1 : 1) : 0.4)) * w;
        const vz = (nz * hitForce + perpZ * sideTwist * (i === 3 || i === 4 ? (i === 3 ? -1 : 1) : 0.4)) * w;
        const vy = (i === 1 || i === 2 ? 0.55 + Math.random() * 0.5 : 0.1) * w;

        p.px -= vx * dtRef;
        p.py -= vy * dtRef;
        p.pz -= vz * dtRef;
      }
      return;
    }

    // Explosive shockwave: Arcade Mode uses full dramatic launch; Realistic Mode tones launch to grounded distances
    const isArcade = !!(this.arcade && this.arcade.enabled);
    const scale = THREE.MathUtils.clamp(blastPower / 65, 0.42, isArcade ? 3.2 : 2.1);
    const horizMult = isArcade ? 1.0 : 0.42;
    const upMult = isArcade ? 1.0 : 0.34;
    const spinMult = isArcade ? 1.0 : 0.52;

    const baseHoriz = (5.0 + Math.random() * 4.5) * scale * horizMult;
    const baseUp = ((3.4 + Math.random() * 3.8) * scale + (isPostDeath ? 2.2 : 0.5)) * upMult;

    // Random slight torque bias so direct dead-center blasts still induce realistic asymmetric tumbles
    const spinBias = (Math.random() - 0.5) * 2.6 * scale * spinMult;
    const pitchBias = (Math.random() - 0.35) * 2.8 * scale * spinMult;
    const pelvisY = particles[0].y;

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const dx = p.x - bx;
      const dy = p.y - by;
      const dz = p.z - bz;
      const horizD = Math.hypot(dx, dz);
      let nx, nz;
      if (horizD > 0.08) {
        nx = dx / horizD;
        nz = dz / horizD;
      } else {
        const ang = Math.random() * Math.PI * 2;
        nx = Math.cos(ang);
        nz = Math.sin(ang);
      }

      // Closer limbs feel stronger overpressure -> natural organic spin & flailing limbs
      const limbDist = Math.hypot(dx, dy, dz);
      const proxBoost = THREE.MathUtils.clamp(1.22 - limbDist * 0.06, 0.72, 1.38);
      // Extremities (hands/feet/head) whip slightly faster than heavy torso core
      const extremityWhip = (i === 2 || i === 6 || i === 8 || i === 12 || i === 14) ? (1.06 + Math.random() * 0.24) : (0.92 + Math.random() * 0.16);
      const relH = p.y - pelvisY; // Positive for upper body, negative for legs

      const vx = nx * baseHoriz * proxBoost * extremityWhip + (-nz) * spinBias * (i % 2 === 0 ? 0.55 : -0.55) + nx * pitchBias * relH;
      const vz = nz * baseHoriz * proxBoost * extremityWhip + nx * spinBias * (i % 2 === 0 ? 0.55 : -0.55) + nz * pitchBias * relH;
      const vy = (baseUp * proxBoost * (0.86 + Math.random() * 0.28)) + (relH < 0 ? Math.abs(pitchBias) * 0.35 : 0);

      if (vy > maxUpSpeed) maxUpSpeed = vy;

      p.px -= vx * dtRef;
      p.py -= vy * dtRef;
      p.pz -= vz * dtRef;
    }

    const f = r.flight;
    const isEligible = !f || !f.spent;

    if (isPostDeath && isEligible && maxUpSpeed > 7.5 && !r.wasLaunched) {
      r.wasLaunched = true;
      this.arcade.awardBonus(unit.pos, 'CORPSE LAUNCH!', 50, 1);
    }

    // Start or chain Air Combo ballistic arc tracker — each corpse is eligible only ONCE,
    // and once it touches the ground no more air combos or corpse launch bonuses can trigger.
    if (isPostDeath && isEligible && this.arcade && this.arcade.enabled && maxUpSpeed > 4.2 && f) {
      const p0 = particles[0];
      if (f.active && !f.committing) {
        if (!f.touchedGround) {
          // Hit again BEFORE touching the ground -> stack AIR COMBO distance multiplier!
          f.airCombo = (f.airCombo || 1) + 1;
          f.bestAirCombo = Math.max(f.bestAirCombo || 1, f.airCombo);
          f.mult = Math.max(f.mult, this.arcade.getMultiplier());
          this.arcade.announceAirCombo(f.airCombo, f.arcDist);
        }
      } else if (!f.spent) {
        f.active = true;
        f.committing = false;
        f.commitTimer = 0;
        f.arcDist = 0;
        f.peakAlt = 0;
        f.airCombo = 1;
        f.bestAirCombo = 1;
        f.airborneReached = false;
        f.touchedGround = false;
        f.mult = this.arcade.getMultiplier();
        f.finalPts = 0;
        f.finalDist = 0;
        f.finalAirCombo = 0;
      }
      f.lastX = p0.x;
      f.lastY = p0.y;
      f.lastZ = p0.z;
    }
  }

  _stepRagdollVerlet(unit, dt) {
    const r = unit.ragdoll;
    const particles = r.particles;
    const constraints = r.constraints;
    const minConstraints = r.minConstraints;
    const sc = this._ensureRagdollScratch();

    const clampedDt = Math.min(dt, 0.033);
    const substeps = 2;
    const h = clampedDt / substeps;
    const gravityStep = 18.8 * h * h;
    const airDamp = Math.pow(0.985, h * 60);
    const dtScale = r.lastH ? THREE.MathUtils.clamp(h / r.lastH, 0.5, 2.0) : 1.0;

    let maxDispSq = 0;
    let groundedCount = 0;

    for (let step = 0; step < substeps; step++) {
      const velScale = step === 0 ? dtScale : 1.0;

      // 1. Verlet integration + air drag + gravity
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const vx = (p.x - p.px) * velScale * airDamp;
        const vy = (p.y - p.py) * velScale * airDamp;
        const vz = (p.z - p.pz) * velScale * airDamp;

        // Clamp extreme velocities for numerical stability
        const vSq = vx * vx + vy * vy + vz * vz;
        const maxStep = 2.2;
        let cvx = vx, cvy = vy, cvz = vz;
        if (vSq > maxStep * maxStep) {
          const s = maxStep / Math.sqrt(vSq);
          cvx *= s; cvy *= s; cvz *= s;
        }

        p.px = p.x;
        p.py = p.y;
        p.pz = p.z;
        p.x += cvx;
        p.y += cvy - gravityStep;
        p.z += cvz;
      }

      // 2. PBD Constraint relaxation + per-particle ground/building/vehicle collisions
      const iters = 5;
      for (let iter = 0; iter < iters; iter++) {
        // Exact bone & ribcage distance constraints
        for (let c = 0; c < constraints.length; c++) {
          const con = constraints[c];
          const a = particles[con[0]];
          const b = particles[con[1]];
          const rest = con[2];
          const stiff = con[3];

          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dz = b.z - a.z;
          const dSq = dx * dx + dy * dy + dz * dz;
          if (dSq < 1e-8) continue;
          const d = Math.sqrt(dSq);
          const diff = ((d - rest) / d) * stiff;
          const wSum = a.invMass + b.invMass;
          const wa = (a.invMass / wSum) * diff;
          const wb = (b.invMass / wSum) * diff;

          a.x += dx * wa;
          a.y += dy * wa;
          a.z += dz * wa;
          b.x -= dx * wb;
          b.y -= dy * wb;
          b.z -= dz * wb;
        }

        // Anatomical minimum-distance constraints (prevent joints collapsing inside body)
        for (let c = 0; c < minConstraints.length; c++) {
          const con = minConstraints[c];
          const a = particles[con[0]];
          const b = particles[con[1]];
          const minDist = con[2];
          const stiff = con[3];

          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dz = b.z - a.z;
          const dSq = dx * dx + dy * dy + dz * dz;
          if (dSq >= minDist * minDist || dSq < 1e-8) continue;
          const d = Math.sqrt(dSq);
          const diff = ((d - minDist) / d) * stiff; // negative -> pushes apart
          const wSum = a.invMass + b.invMass;
          const wa = (a.invMass / wSum) * diff;
          const wb = (b.invMass / wSum) * diff;

          a.x += dx * wa;
          a.y += dy * wa;
          a.z += dz * wa;
          b.x -= dx * wb;
          b.y -= dy * wb;
          b.z -= dz * wb;
        }

        // Keep 3D ribcage tetrahedron from ever turning inside-out (sternum stays on +fwd side)
        if (iter === iters - 1) {
          const pel = particles[0], ch = particles[1], lSh = particles[3], rSh = particles[4], st = particles[15];
          sc.up.set(ch.x - pel.x, ch.y - pel.y, ch.z - pel.z);
          sc.right.set(rSh.x - lSh.x, rSh.y - lSh.y, rSh.z - lSh.z);
          sc.fwd.crossVectors(sc.right, sc.up);
          const fl = sc.fwd.length();
          if (fl > 1e-5) {
            sc.fwd.divideScalar(fl);
            const sx = st.x - ch.x;
            const sy = st.y - ch.y;
            const sz = st.z - ch.z;
            const dot = sx * sc.fwd.x + sy * sc.fwd.y + sz * sc.fwd.z;
            if (dot < 0.08) {
              const push = 0.24 - dot;
              st.x += sc.fwd.x * push;
              st.y += sc.fwd.y * push;
              st.z += sc.fwd.z * push;
            }
          }
        }

        // Per-particle ground contact, friction, and building/vehicle collisions
        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];

          // Building & exploded vehicle collision on key body joints (first & last iter for speed)
          if (p.collide && (iter === 0 || iter === iters - 1)) {
            sc.tmpPos.set(p.x, p.y, p.z);
            const vx = p.x - p.px;
            const vz = p.z - p.pz;
            sc.tmpVel.set(vx, 0, vz);
            const hitB = this._resolveBuildingCollision(sc.tmpPos, p.r + 0.14, sc.tmpVel, p.y);
            const hitV = this._resolveVehicleObstacleCollision(sc.tmpPos, p.r + 0.14, sc.tmpVel, null, p.y);
            if (hitB || hitV.hit) {
              p.x = sc.tmpPos.x;
              p.z = sc.tmpPos.z;
              p.px = p.x - sc.tmpVel.x * 0.65;
              p.pz = p.z - sc.tmpVel.z * 0.65;
            }
          }

          // Terrain & bridge surface contact per particle -> body conforms to hillsides & limbs catch ground!
          const gy = this._getGroundHeight(p.x, p.z) + p.r;
          if (p.y < gy) {
            const impactVy = p.y - p.py;
            p.y = gy;
            if (iter === iters - 1) {
              // Subtle realistic bounce only on hard impacts; otherwise damp cleanly
              if (impactVy < -0.09) {
                p.py = p.y + impactVy * 0.22;
              } else {
                p.py = p.y;
              }
              // Ground sliding + static friction per limb (stops corpses from slowly creeping downhill on slopes)
              const hDispSq = (p.x - p.px) * (p.x - p.px) + (p.z - p.pz) * (p.z - p.pz);
              const friction = hDispSq < 0.00025 ? 0.85 : 0.45;
              p.px = THREE.MathUtils.lerp(p.px, p.x, friction);
              p.pz = THREE.MathUtils.lerp(p.pz, p.z, friction);
            }
          }
        }
      }
    }

    r.lastH = h;

    // Evaluate sleep condition across all 16 joints
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const dx = p.x - p.px;
      const dy = p.y - p.py;
      const dz = p.z - p.pz;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq > maxDispSq) maxDispSq = dSq;
      const gy = this._getGroundHeight(p.x, p.z) + p.r + 0.35;
      if (p.y <= gy) groundedCount++;
    }

    unit.pos.set(particles[0].x, particles[0].y, particles[0].z);

    const maxSpeed = Math.sqrt(maxDispSq) / Math.max(h, 0.001);
    if (groundedCount >= 4 && maxSpeed < 0.45) {
      r.sleepTimer += dt;
      if (r.sleepTimer >= 0.42) {
        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          p.px = p.x; p.py = p.y; p.pz = p.z;
        }
        r.sleeping = true;
        this.navDirty = true;
      }
    } else {
      r.sleepTimer = 0;
    }
  }

  _poseModelFromRagdoll(unit) {
    const r = unit.ragdoll;
    if (!r.active || !r.particles) return;
    const p = r.particles;
    const m = unit.model;
    const sc = this._ensureRagdollScratch();

    const setFrameQuat = (outQ, pFrom, pTo, pLeft, pRight) => {
      sc.up.set(pTo.x - pFrom.x, pTo.y - pFrom.y, pTo.z - pFrom.z);
      if (sc.up.lengthSq() < 1e-8) sc.up.set(0, 1, 0);
      else sc.up.normalize();

      sc.right.set(pRight.x - pLeft.x, pRight.y - pLeft.y, pRight.z - pLeft.z);
      if (sc.right.lengthSq() < 1e-8) sc.right.set(1, 0, 0);
      else sc.right.normalize();

      sc.fwd.crossVectors(sc.right, sc.up);
      if (sc.fwd.lengthSq() < 1e-8) sc.fwd.set(0, 0, 1);
      else sc.fwd.normalize();

      sc.right.crossVectors(sc.up, sc.fwd).normalize();
      sc.mat4.makeBasis(sc.right, sc.up, sc.fwd);
      outQ.setFromRotationMatrix(sc.mat4);
    };

    // 1. Root sits at pelvis center-of-mass with exact pelvis 3D orientation
    m.root.position.set(p[0].x, p[0].y, p[0].z);
    setFrameQuat(sc.qPelvis, p[0], p[1], p[9], p[10]);
    m.root.quaternion.copy(sc.qPelvis);

    // 2. Torso bends/twists relative to pelvis using chest & shoulder frame
    setFrameQuat(sc.qChest, p[0], p[1], p[3], p[4]);
    sc.qInv.copy(sc.qPelvis).invert();
    m.torso.quaternion.multiplyQuaternions(sc.qInv, sc.qChest);

    // Helper: orient a bone group so its local rest axis points exactly from pA -> pB in world space
    const orientBone = (bone, parentWorldQ, restAxis, pA, pB, outWorldQ) => {
      sc.v0.set(pB.x - pA.x, pB.y - pA.y, pB.z - pA.z);
      if (sc.v0.lengthSq() < 1e-8) {
        bone.quaternion.identity();
        if (outWorldQ) outWorldQ.copy(parentWorldQ);
        return;
      }
      sc.v0.normalize();
      sc.qInv.copy(parentWorldQ).invert();
      sc.v0.applyQuaternion(sc.qInv).normalize();
      bone.quaternion.setFromUnitVectors(restAxis, sc.v0);
      if (outWorldQ) {
        outWorldQ.multiplyQuaternions(parentWorldQ, bone.quaternion);
      }
    };

    // 3. Head tilts toward head particle
    if (m.headGroup) {
      orientBone(m.headGroup, sc.qChest, sc.restUp, p[1], p[2], null);
    }

    // 4. Left & right legs (hip -> knee -> ankle)
    orientBone(m.leftLeg.hip, sc.qPelvis, sc.restDown, p[9], p[11], sc.qBone);
    orientBone(m.leftLeg.knee, sc.qBone, sc.restDown, p[11], p[12], null);

    orientBone(m.rightLeg.hip, sc.qPelvis, sc.restDown, p[10], p[13], sc.qBone);
    orientBone(m.rightLeg.knee, sc.qBone, sc.restDown, p[13], p[14], null);

    if (m.leftLeg.ankle && m.rightLeg.ankle) {
      m.leftLeg.ankle.rotation.set(0.32, 0, 0);
      m.rightLeg.ankle.rotation.set(0.28, 0, 0);
    }

    // 5. Left & right arms (shoulder -> elbow -> wrist)
    orientBone(m.leftArm.shoulder, sc.qChest, sc.restDown, p[3], p[5], sc.qBone);
    orientBone(m.leftArm.elbow, sc.qBone, sc.restDown, p[5], p[6], null);

    orientBone(m.rightArm.shoulder, sc.qChest, sc.restDown, p[4], p[7], sc.qBone);
    orientBone(m.rightArm.elbow, sc.qBone, sc.restDown, p[7], p[8], null);
  }

  _killSoldier(unit, blastOrigin, blastPower = 35) {
    if (!unit.alive) return;
    if (unit.fadeEntries) this._finishEntityFadeIn(unit);
    unit.alive = false;
    unit.deathAge = 0;
    unit.panicState = 'NORMAL';
    this.navDirty = true;

    this._initVerletRagdoll(unit);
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

    if (!r.sleeping) {
      if (!r.active || !r.particles) {
        this._initVerletRagdoll(unit);
      }
      this._stepRagdollVerlet(unit, dt);
      this._poseModelFromRagdoll(unit);

      // Accumulate live 3D ballistic arc distance & track ground-touch for Air Combo
      const f = r.flight;
      if (f && f.active && !f.committing && r.particles) {
        const p0 = r.particles[0];
        const stepD = Math.hypot(p0.x - f.lastX, p0.y - f.lastY, p0.z - f.lastZ);
        if (stepD < 15) f.arcDist += stepD;
        f.lastX = p0.x;
        f.lastY = p0.y;
        f.lastZ = p0.z;
        const alt = Math.max(0, p0.y - this._getGroundHeight(p0.x, p0.z));
        if (alt > f.peakAlt) f.peakAlt = alt;
        if (alt > 0.75) {
          f.airborneReached = true;
        } else if (f.airborneReached && alt <= 0.38) {
          // Body hit the ground -> lock out any further air juggles or corpse launches on this body
          f.touchedGround = true;
          f.spent = true;
          r.wasLaunched = true;
        }

        if (r.sleeping) {
          f.spent = true;
          r.wasLaunched = true;
          const comboToScore = Math.max(f.bestAirCombo || 1, f.airCombo || 1);
          if (this.arcade && this.arcade.enabled && f.arcDist >= 1.5) {
            const pts = this.arcade.commitLaunchArc(unit.pos, f.arcDist, comboToScore, f.mult);
            f.committing = true;
            f.commitTimer = f.commitMax;
            f.finalPts = pts;
            f.finalDist = f.arcDist;
            f.finalAirCombo = comboToScore;
          } else {
            f.active = false;
          }
        }
      }
    }

    if (r.flight && r.flight.committing) {
      r.flight.commitTimer -= dt;
      if (r.flight.commitTimer <= 0) {
        r.flight.committing = false;
        r.flight.active = false;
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
    if (!v.alive) return;
    if (v.fadeEntries) this._finishEntityFadeIn(v);

    const interceptedTroops = v.type === 'cargo' && !v.dismounted && v.cargoManifest && v.cargoManifest.length > 0
      ? v.cargoManifest.length
      : 0;
    v.cargoManifest = [];

    v.alive = false;
    v.state = 'WRECK';
    v.wreckAge = 0;
    v.currentSpeed = 0;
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
    this.navDirty = true;

    if (interceptedTroops > 0) {
      this.arcade.awardBonus(v.pos, 'TRANSPORT INTERCEPT!', 150, 2);
      this._addRadio('FIRE CONTROL', `Direct hit! Troop transport neutralized with ${interceptedTroops} hostiles aboard!`);
    } else {
      this._addRadio('FIRE CONTROL', 'Direct hit! Hostile vehicle neutralized.');
    }

    // Cap ancient cooled wrecks at 14 in long sessions while keeping roads littered with tactical obstacles
    const wrecks = this.vehicles.filter((veh) => !veh.alive);
    if (wrecks.length > 14) {
      const oldest = wrecks.reduce((a, b) => (a.wreckAge > b.wreckAge ? a : b));
      const idx = this.vehicles.indexOf(oldest);
      if (idx !== -1) {
        this.entityGroup.remove(oldest.model.root);
        this.vehicles.splice(idx, 1);
      }
    }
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

  /* -------------------------------------------------------------------
     ARCADE MODE SHOOTABLE POWER-UP DROPS
     ------------------------------------------------------------------- */
  _createPowerupModel(type) {
    const root = new THREE.Group();

    // Hot thermal supply crate with high-contrast frame ribs (reads crisply in WHOT & BHOT)
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xfefefe });
    const frameMat = new THREE.MeshLambertMaterial({ color: 0x383838 });
    const crate = new THREE.Group();
    root.add(crate);

    const core = new THREE.Mesh(this.assets.geo.box, coreMat);
    core.scale.set(2.3, 1.9, 2.3);
    core.position.y = 1.05;
    crate.add(core);

    for (const sy of [0.18, 1.92]) {
      const band = new THREE.Mesh(this.assets.geo.box, frameMat);
      band.scale.set(2.55, 0.24, 2.55);
      band.position.y = sy;
      crate.add(band);
    }
    for (const sx of [-1.15, 1.15]) {
      for (const sz of [-1.15, 1.15]) {
        const post = new THREE.Mesh(this.assets.geo.box, frameMat);
        post.scale.set(0.24, 2.05, 0.24);
        post.position.set(sx, 1.05, sz);
        crate.add(post);
      }
    }

    // Floating rotating emblem above crate to distinguish type in 3D FLIR silhouette
    const emblem = new THREE.Group();
    emblem.position.y = 3.5;
    root.add(emblem);
    const emblemMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    if (type === 'zeroSpread') {
      const r1 = new THREE.Mesh(this.assets.geo.torusThin, emblemMat);
      r1.scale.setScalar(1.9);
      emblem.add(r1);
      const dot = new THREE.Mesh(this.assets.geo.sphere8, emblemMat);
      dot.scale.setScalar(0.65);
      emblem.add(dot);
    } else if (type === 'noCooldown') {
      const bolt1 = new THREE.Mesh(this.assets.geo.box, emblemMat);
      bolt1.scale.set(0.55, 1.7, 0.35);
      bolt1.rotation.z = -0.35;
      bolt1.position.set(-0.2, 0.35, 0);
      emblem.add(bolt1);
      const bolt2 = new THREE.Mesh(this.assets.geo.box, emblemMat);
      bolt2.scale.set(0.55, 1.7, 0.35);
      bolt2.rotation.z = -0.35;
      bolt2.position.set(0.25, -0.35, 0);
      emblem.add(bolt2);
    } else if (type === 'infiniteAmmo') {
      // Glowing infinity-loop (∞) emblem for Temporary Infinite Ammo
      const leftLoop = new THREE.Mesh(this.assets.geo.torusThin, emblemMat);
      leftLoop.scale.setScalar(1.25);
      leftLoop.position.x = -0.78;
      emblem.add(leftLoop);
      const rightLoop = new THREE.Mesh(this.assets.geo.torusThin, emblemMat);
      rightLoop.scale.setScalar(1.25);
      rightLoop.position.x = 0.78;
      emblem.add(rightLoop);
    } else if (type === 'swarm') {
      // Cluster of 3 fanned-out mini-missiles silhouette
      for (const ang of [-0.55, 0, 0.55]) {
        const pod = new THREE.Group();
        pod.rotation.z = ang;
        pod.position.x = -ang * 0.9;
        const tube = new THREE.Mesh(this.assets.geo.cyl8, emblemMat);
        tube.scale.set(0.36, 1.55, 0.36);
        pod.add(tube);
        const tip = new THREE.Mesh(this.assets.geo.cone8, emblemMat);
        tip.scale.set(0.38, 0.62, 0.38);
        tip.position.y = 1.02;
        pod.add(tip);
        emblem.add(pod);
      }
    } else {
      // Tactical Nuke warhead + orbital ring silhouette
      const body = new THREE.Mesh(this.assets.geo.cyl8, emblemMat);
      body.scale.set(0.75, 1.85, 0.75);
      body.rotation.z = 0.45;
      emblem.add(body);
      const nose = new THREE.Mesh(this.assets.geo.cone8, emblemMat);
      nose.scale.set(0.75, 0.85, 0.75);
      nose.rotation.z = 0.45;
      nose.position.set(-0.52, 1.15, 0);
      emblem.add(nose);
      const halo = new THREE.Mesh(this.assets.geo.torusThin, emblemMat);
      halo.scale.setScalar(2.2);
      halo.rotation.x = Math.PI * 0.35;
      emblem.add(halo);
    }

    // Pulsing thermal beacon ring & vertical IR strobe flare
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const ring = new THREE.Mesh(this.assets.geo.ring, ringMat);
    ring.position.y = 0.22;
    ring.scale.setScalar(3.4);
    root.add(ring);

    const flareMat = new THREE.SpriteMaterial({
      map: this.assets.strobeTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const flare = new THREE.Sprite(flareMat);
    flare.position.y = 3.5;
    flare.scale.set(7.5, 7.5, 1);
    root.add(flare);

    // Parachute canopy + shroud lines (visible while descending)
    const chute = new THREE.Group();
    chute.position.y = 5.4;
    const canopyMat = new THREE.MeshLambertMaterial({ color: 0xb6b6b6, side: THREE.DoubleSide });
    const canopy = new THREE.Mesh(this.assets.geo.hemiDome, canopyMat);
    canopy.scale.set(6.4, 3.6, 6.4);
    chute.add(canopy);
    for (const [sx, sz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) {
      const line = new THREE.Mesh(this.assets.geo.cyl8, frameMat);
      line.scale.set(0.08, 4.4, 0.08);
      line.position.set(sx * 0.52, -1.9, sz * 0.52);
      line.rotation.z = sx > 0 ? -0.34 : 0.34;
      line.rotation.x = sz > 0 ? 0.34 : -0.34;
      chute.add(line);
    }
    root.add(chute);

    return { root, crate, emblem, ring, ringMat, flare, flareMat, chute };
  }

  _spawnArcadePowerup(forceType = null) {
    if (!this.arcade.enabled) return null;

    // Weighted random selection across 5 power-ups: Deadeye, Overdrive, Infinite Ammo, Swarm (+5), Nuke
    let type = forceType;
    if (!type) {
      const nukeWeight = this.arcade.nukes >= this.arcade.maxNukes ? 0.08 : (this.arcade.nukes === 0 ? 0.22 : 0.18);
      const swarmWeight = this.arcade.swarms >= this.arcade.maxSwarms ? 0.08 : (this.arcade.swarms === 0 ? 0.26 : 0.20);
      const infWeight = 0.18;
      const spreadWeight = 0.20;
      const overWeight = 0.18;
      const total = nukeWeight + swarmWeight + infWeight + spreadWeight + overWeight;
      const roll = Math.random() * total;
      if (roll < nukeWeight) type = 'nuke';
      else if (roll < nukeWeight + swarmWeight) type = 'swarm';
      else if (roll < nukeWeight + swarmWeight + infWeight) type = 'infiniteAmmo';
      else if (roll < nukeWeight + swarmWeight + infWeight + spreadWeight) type = 'zeroSpread';
      else type = 'noCooldown';
    }

    const focal = this._getCombatFocalPoint();
    const aliveFriendlies = this.friendlies.filter((f) => f.alive && !f.boarded);

    let chosen = null;
    for (let attempt = 0; attempt < 28; attempt++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 28 + Math.random() * 78;
      const cx = THREE.MathUtils.clamp(focal.x + Math.cos(ang) * dist, -145, 145);
      const cz = THREE.MathUtils.clamp(focal.y + Math.sin(ang) * dist, -145, 145);
      if (this._isBlockedByBuilding(cx, cz, 3.6) || this._isBlockedByWater(cx, cz)) continue;
      if (aliveFriendlies.some((f) => Math.hypot(f.pos.x - cx, f.pos.z - cz) < 22)) continue;
      if (this.powerups.some((p) => Math.hypot(p.pos.x - cx, p.pos.z - cz) < 24)) continue;
      chosen = { x: cx, z: cz };
      break;
    }

    if (!chosen) {
      const resolved = this._resolveWalkablePoint(focal.x + 48, focal.y - 36, 3.0, true);
      chosen = { x: resolved.x, z: resolved.z };
    }

    const groundY = this._getGroundHeight(chosen.x, chosen.z);
    const startY = groundY + 56;
    const model = this._createPowerupModel(type);
    const pos = new THREE.Vector3(chosen.x, startY, chosen.z);
    model.root.position.copy(pos);
    this.fxGroup.add(model.root);

    const meta =
      type === 'zeroSpread' ? { label: '◎ 0° SPREAD', color: '#67e8f9' } :
      type === 'noCooldown' ? { label: '⚡ OVERDRIVE', color: '#fde047' } :
      type === 'infiniteAmmo' ? { label: '∞ INF AMMO', color: '#4ade80' } :
      type === 'swarm' ? { label: '✦ +5 SWARM', color: '#c084fc' } :
      { label: '☢ +1 NUKE', color: '#fb923c' };

    const pu = {
      type,
      label: meta.label,
      color: meta.color,
      state: 'FALLING',
      pos,
      groundY,
      age: 0,
      groundAge: 0,
      maxGroundAge: 32,
      swayPhase: Math.random() * Math.PI * 2,
      collected: false,
      model
    };
    this.powerups.push(pu);
    return pu;
  }

  _clearArcadePowerups() {
    for (let i = 0; i < this.powerups.length; i++) {
      this.fxGroup.remove(this.powerups[i].model.root);
    }
    this.powerups = [];
  }

  _collectArcadePowerup(pu) {
    if (!pu || pu.collected) return;
    pu.collected = true;
    this.fxGroup.remove(pu.model.root);
    const idx = this.powerups.indexOf(pu);
    if (idx !== -1) this.powerups.splice(idx, 1);

    // Bright thermal pickup burst ring
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide
    });
    const ring = new THREE.Mesh(this.assets.geo.ring, ringMat);
    ring.position.set(pu.pos.x, pu.pos.y + 1.0, pu.pos.z);
    ring.scale.setScalar(1.5);
    this.fxGroup.add(ring);
    this.effects.push({
      type: 'ring',
      mesh: ring,
      endScale: 15,
      life: 0.45,
      maxLife: 0.45
    });

    const granted = this.arcade.grantPowerup(pu.type, pu.pos);
    if (pu.type === 'noCooldown' || pu.type === 'zeroSpread' || pu.type === 'infiniteAmmo') {
      // Deadeye, Overdrive & Infinite Ammo immediately clear active barrel heat (and reload waits for Deadeye/Overdrive)
      if (pu.type !== 'infiniteAmmo') {
        for (let i = 0; i < this.weaponCooldowns.length; i++) this.weaponCooldowns[i] = 0;
      }
      this.gatlingOverheated = false;
      this.gatlingHeat = 0;
    }
    if (granted && granted.radio) {
      this._addRadio('FIRE CONTROL', granted.radio);
    }
  }

  _updateArcadePowerups(dt) {
    if (!this.arcade.enabled) {
      if (this.powerups.length > 0) this._clearArcadePowerups();
      if (this.weaponIdx >= 3) this._selectWeapon(0, true);
      return;
    }

    this.powerupTimer -= dt;
    if (this.powerupTimer <= 0 && this.powerups.length < 3) {
      this._spawnArcadePowerup();
      this.powerupTimer = 11.5 + Math.random() * 5.5;
    }

    for (let i = this.powerups.length - 1; i >= 0; i--) {
      const pu = this.powerups[i];
      pu.age += dt;

      if (pu.state === 'FALLING') {
        pu.pos.y -= 10.5 * dt;
        const sway = Math.sin(this.elapsed * 2.4 + pu.swayPhase) * 0.16;
        pu.model.root.rotation.z = sway;
        if (pu.pos.y <= pu.groundY) {
          pu.pos.y = pu.groundY;
          pu.state = 'GROUNDED';
          pu.model.root.rotation.z = 0;
          pu.model.chute.visible = false;
        }
      } else {
        pu.groundAge += dt;
        if (pu.groundAge >= pu.maxGroundAge) {
          this.fxGroup.remove(pu.model.root);
          this.powerups.splice(i, 1);
          continue;
        }
      }

      const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 6.5 + pu.swayPhase);
      const expiring = pu.state === 'GROUNDED' && (pu.maxGroundAge - pu.groundAge) < 5.0;
      const blinkOn = !expiring || (Math.floor(this.elapsed * 10) % 2 === 0);

      pu.model.root.position.copy(pu.pos);
      pu.model.emblem.rotation.y += dt * 2.6;
      pu.model.emblem.position.y = 3.5 + Math.sin(this.elapsed * 3.8 + pu.swayPhase) * 0.35;
      pu.model.ring.scale.setScalar(3.0 + pulse * 2.1);
      pu.model.ringMat.opacity = blinkOn ? (0.92 - pulse * 0.45) : 0.15;
      pu.model.flareMat.opacity = blinkOn ? (0.55 + pulse * 0.42) : 0.1;
      const fs = 6.2 + pulse * 3.2;
      pu.model.flare.scale.set(fs, fs, 1);
    }
  }

  /* -------------------------------------------------------------------
     ITANO CIRCUS / MISSILE SWARM & TRANSPARENT FADING SMOKE TRAILS
     ------------------------------------------------------------------- */
  _ensureTrailMaterial() {
    if (this._trailMat) return this._trailMat;
    this._trailMat = new THREE.ShaderMaterial({
      vertexShader: `
        attribute float aAlpha;
        attribute float aHeat;
        varying float vAlpha;
        varying float vHeat;
        void main() {
          vAlpha = aAlpha;
          vHeat = aHeat;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying float vAlpha;
        varying float vHeat;
        void main() {
          gl_FragColor = vec4(vec3(vHeat), vAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    return this._trailMat;
  }

  _createMissileTrail(maxLife = 1.65, startWidth = 0.24, endWidth = 0.92, maxPoints = 68) {
    const geo = new THREE.BufferGeometry();
    const maxVerts = maxPoints * 2;
    const positions = new Float32Array(maxVerts * 3);
    const alphas = new Float32Array(maxVerts);
    const heats = new Float32Array(maxVerts);
    const indices = new Uint16Array((maxPoints - 1) * 6);
    for (let i = 0; i < maxPoints - 1; i++) {
      const v0 = i * 2;
      const idx = i * 6;
      indices[idx] = v0;
      indices[idx + 1] = v0 + 1;
      indices[idx + 2] = v0 + 2;
      indices[idx + 3] = v0 + 1;
      indices[idx + 4] = v0 + 3;
      indices[idx + 5] = v0 + 2;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
    geo.setAttribute('aHeat', new THREE.BufferAttribute(heats, 1));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.setDrawRange(0, 0);

    const mesh = new THREE.Mesh(geo, this._ensureTrailMaterial());
    mesh.frustumCulled = false;
    this.fxGroup.add(mesh);

    const trail = {
      mesh,
      geo,
      positions,
      alphas,
      heats,
      maxPoints,
      maxLife,
      startWidth,
      endWidth,
      points: [],
      detached: false
    };
    this.missileTrails.push(trail);
    return trail;
  }

  _pushTrailPoint(trail, x, y, z) {
    if (!trail || trail.detached) return;
    const pts = trail.points;
    if (pts.length > 0) {
      const last = pts[pts.length - 1];
      const dSq = (x - last.x) * (x - last.x) + (y - last.y) * (y - last.y) + (z - last.z) * (z - last.z);
      if (dSq < 0.65 * 0.65) return;
    }
    pts.push({ x, y, z, life: trail.maxLife });
    if (pts.length > trail.maxPoints) {
      pts.shift();
    }
  }

  _updateMissileTrails(dt) {
    if (this.missileTrails.length === 0) return;
    const camPos = this.camera ? this.camera.position : new THREE.Vector3(0, 145, 110);
    const tangent = new THREE.Vector3();
    const toCam = new THREE.Vector3();
    const side = new THREE.Vector3();

    for (let i = this.missileTrails.length - 1; i >= 0; i--) {
      const tr = this.missileTrails[i];
      const pts = tr.points;

      // Age every sample; oldest points at the BACK of the trail expire & disappear first!
      for (let p = 0; p < pts.length; p++) {
        pts[p].life -= dt;
      }
      while (pts.length > 0 && pts[0].life <= 0) {
        pts.shift();
      }

      if (tr.detached && pts.length < 2) {
        this.fxGroup.remove(tr.mesh);
        if (tr.geo && tr.geo.dispose) tr.geo.dispose();
        this.missileTrails.splice(i, 1);
        continue;
      }

      const n = pts.length;
      if (n < 2) {
        tr.geo.setDrawRange(0, 0);
        continue;
      }

      const posArr = tr.positions;
      const alphaArr = tr.alphas;
      const heatArr = tr.heats;

      for (let k = 0; k < n; k++) {
        const cur = pts[k];
        const prev = pts[Math.max(0, k - 1)];
        const next = pts[Math.min(n - 1, k + 1)];
        tangent.set(next.x - prev.x, next.y - prev.y, next.z - prev.z);
        if (tangent.lengthSq() < 1e-6) tangent.set(0, 1, 0);
        else tangent.normalize();

        toCam.set(camPos.x - cur.x, camPos.y - cur.y, camPos.z - cur.z);
        side.crossVectors(tangent, toCam);
        if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
        else side.normalize();

        // Back of the trail (low lifePct) fades smoothly to 0 while billowing wider
        const lifePct = THREE.MathUtils.clamp(cur.life / tr.maxLife, 0, 1);
        const tailTaper = k === 0 ? 0 : (k === 1 ? 0.55 : 1.0);
        const alpha = Math.pow(lifePct, 1.35) * 0.54 * tailTaper;
        const heat = THREE.MathUtils.lerp(0.54, 0.96, Math.pow(lifePct, 0.7));
        const halfW = THREE.MathUtils.lerp(tr.endWidth, tr.startWidth, lifePct) * 0.5;

        const v0 = k * 2;
        const v1 = v0 + 1;
        posArr[v0 * 3]     = cur.x - side.x * halfW;
        posArr[v0 * 3 + 1] = cur.y - side.y * halfW;
        posArr[v0 * 3 + 2] = cur.z - side.z * halfW;
        posArr[v1 * 3]     = cur.x + side.x * halfW;
        posArr[v1 * 3 + 1] = cur.y + side.y * halfW;
        posArr[v1 * 3 + 2] = cur.z + side.z * halfW;

        alphaArr[v0] = alpha;
        alphaArr[v1] = alpha;
        heatArr[v0] = heat;
        heatArr[v1] = heat;
      }

      tr.geo.attributes.position.needsUpdate = true;
      tr.geo.attributes.aAlpha.needsUpdate = true;
      tr.geo.attributes.aHeat.needsUpdate = true;
      tr.geo.setDrawRange(0, (n - 1) * 6);
    }
  }

  _getSwarmLockTargets(centerX, centerZ, maxCount = 10, maxRange = 175) {
    const candidates = [];
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (!v.alive) continue;
      const d = Math.hypot(v.pos.x - centerX, v.pos.z - centerZ);
      if (d > maxRange) continue;
      candidates.push({ kind: 'vehicle', ref: v, dist: d, priority: d * 0.45 });
    }
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e.alive || (e.fadeAlpha !== undefined && e.fadeAlpha < 0.25)) continue;
      const d = Math.hypot(e.pos.x - centerX, e.pos.z - centerZ);
      if (d > maxRange) continue;
      const rpgBonus = e.role === 'rpg' ? 0.78 : 1.0;
      candidates.push({ kind: 'enemy', ref: e, dist: d, priority: d * rpgBonus });
    }
    candidates.sort((a, b) => a.priority - b.priority);
    return candidates.slice(0, maxCount);
  }

  _createSwarmMissileMesh(isCarrier = false) {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const body = new THREE.Mesh(this.assets.geo.cyl8, bodyMat);
    body.rotation.x = Math.PI / 2;
    body.scale.set(isCarrier ? 0.55 : 0.24, isCarrier ? 3.8 : 1.75, isCarrier ? 0.55 : 0.24);
    g.add(body);

    const glowMat = new THREE.SpriteMaterial({
      map: this.assets.glowTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const flare = new THREE.Sprite(glowMat);
    flare.position.set(0, 0, isCarrier ? -2.0 : -1.0);
    flare.scale.set(isCarrier ? 4.8 : 2.8, isCarrier ? 4.8 : 2.8, 1);
    g.add(flare);
    return g;
  }

  _launchSwarmCarrier(origin, aimDir, aimTargetSnap) {
    const wpn = WEAPONS[3];
    const mesh = this._createSwarmMissileMesh(true);
    mesh.position.copy(origin);
    mesh.lookAt(origin.clone().add(aimDir));
    this.fxGroup.add(mesh);

    const trail = this._createMissileTrail(1.45, 0.45, 1.4, 52);
    this._pushTrailPoint(trail, origin.x, origin.y, origin.z);

    this.swarmMissiles.push({
      stage: 'CARRIER',
      weapon: wpn,
      pos: origin.clone(),
      vel: aimDir.clone().multiplyScalar(wpn.speed),
      aimSnap: aimTargetSnap.clone(),
      age: 0,
      burstAge: 0.42,
      mesh,
      trail
    });
  }

  _burstSwarmCarrier(carrier) {
    const pos = carrier.pos.clone();
    const aimSnap = carrier.aimSnap;
    const wpn = carrier.weapon;

    if (carrier.trail) carrier.trail.detached = true;
    this.fxGroup.remove(carrier.mesh);

    if (typeof this.audio.playSwarmBurst === 'function') {
      this.audio.playSwarmBurst();
    }

    // Airburst ejection flash + ring so the split looks dramatic through FLIR!
    const flash = new THREE.Mesh(
      this.assets.geo.sphere12,
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 })
    );
    flash.position.copy(pos);
    flash.scale.setScalar(3.5);
    this.fxGroup.add(flash);
    this.effects.push({
      type: 'flash',
      mesh: flash,
      startScale: 3.5,
      endScale: 16.0,
      life: 0.28,
      maxLife: 0.28
    });
    this._spawnSmokePuff(pos.x, pos.y, pos.z, 7.5, 2.8);

    // Acquire targets across the battlefield: spread 10 missiles across living vehicles & hostiles
    const subCount = 10;
    const locks = this._getSwarmLockTargets(aimSnap.x, aimSnap.z, subCount, 180);

    // Build orthonormal basis around carrier velocity so the 10 pods splay out in a wild 360° anime starburst
    const fwd = carrier.vel.clone().normalize();
    const worldUp = Math.abs(fwd.y) > 0.92 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3().crossVectors(fwd, worldUp).normalize();
    const up = new THREE.Vector3().crossVectors(right, fwd).normalize();

    for (let i = 0; i < subCount; i++) {
      // Assign distinct target first; if fewer than 10 targets exist, double up on high-priority vehicles/enemies
      let targetObj = null;
      let fallbackPoint = null;
      if (locks.length > 0) {
        const chosen = locks[i % locks.length];
        targetObj = chosen.ref;
      } else {
        const fa = (i / subCount) * Math.PI * 2;
        const fr = 6 + Math.random() * 20;
        const fx = aimSnap.x + Math.cos(fa) * fr;
        const fz = aimSnap.z + Math.sin(fa) * fr;
        fallbackPoint = new THREE.Vector3(fx, this._getGroundHeight(fx, fz), fz);
      }

      // Silly mecha-anime radial starburst: huge outward splay + upward/sideways loft!
      const radialAng = (i / subCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.38;
      const radialDir = new THREE.Vector3()
        .addScaledVector(right, Math.cos(radialAng))
        .addScaledVector(up, Math.sin(radialAng))
        .normalize();

      // Launch direction leans heavily outward (72-88% radial, slight upward kick!) so the trails bloom wide
      const splayWeight = 1.25 + Math.random() * 0.65;
      const initDir = new THREE.Vector3()
        .addScaledVector(fwd, 0.35 + Math.random() * 0.25)
        .addScaledVector(radialDir, splayWeight);
      initDir.y += 0.32 + Math.random() * 0.38; // Dramatic upward arc before diving in!
      initDir.normalize();

      const initSpeed = 62 + Math.random() * 18;
      const mesh = this._createSwarmMissileMesh(false);
      mesh.position.copy(pos);
      mesh.lookAt(pos.clone().add(initDir));
      this.fxGroup.add(mesh);

      const trail = this._createMissileTrail(1.85, 0.24, 0.92, 68);
      this._pushTrailPoint(trail, pos.x, pos.y, pos.z);

      this.swarmMissiles.push({
        stage: 'SUBMISSILE',
        weapon: wpn,
        pos: pos.clone(),
        vel: initDir.multiplyScalar(initSpeed),
        speed: initSpeed,
        maxSpeed: 102 + Math.random() * 20,
        target: targetObj,
        fallbackPoint,
        aimSnap: aimSnap.clone(),
        age: 0,
        maxAge: 5.5,
        bloomDur: 0.44 + Math.random() * 0.34, // Wild spread duration before hard homing kicks in
        weaveAxis: radialDir.clone(),
        weavePhase: Math.random() * Math.PI * 2,
        weaveFreq: 7.0 + Math.random() * 3.8,
        weaveAmp: 1.5 + Math.random() * 1.1,
        mesh,
        trail
      });
    }
  }

  _updateSwarmMissiles(dt) {
    if (this.swarmMissiles.length === 0) return;

    const dir = new THREE.Vector3();
    const toTarget = new THREE.Vector3();
    const steerAxis = new THREE.Vector3();
    const lookPt = new THREE.Vector3();

    for (let i = this.swarmMissiles.length - 1; i >= 0; i--) {
      const m = this.swarmMissiles[i];
      m.age += dt;

      if (m.stage === 'CARRIER') {
        m.pos.addScaledVector(m.vel, dt);
        m.mesh.position.copy(m.pos);
        this._pushTrailPoint(m.trail, m.pos.x, m.pos.y, m.pos.z);

        const gy = this._getGroundHeight(m.pos.x, m.pos.z);
        const altAboveGround = m.pos.y - gy;
        const distAim = m.pos.distanceTo(m.aimSnap);
        if (m.age >= m.burstAge || altAboveGround <= 52 || distAim <= 68) {
          this.swarmMissiles.splice(i, 1);
          this._burstSwarmCarrier(m);
        }
        continue;
      }

      // Stage 2: Homing Itano Circus micro-missile
      // Re-acquire a new living hostile mid-flight if assigned target died!
      if (m.target && !m.target.alive) {
        const fresh = this._getSwarmLockTargets(m.pos.x, m.pos.z, 1, 165);
        if (fresh.length > 0) {
          m.target = fresh[0].ref;
        } else {
          m.target = null;
          if (!m.fallbackPoint) {
            m.fallbackPoint = new THREE.Vector3(m.aimSnap.x, this._getGroundHeight(m.aimSnap.x, m.aimSnap.z), m.aimSnap.z);
          }
        }
      }

      const targetPos = m.target
        ? lookPt.set(m.target.pos.x, m.target.pos.y + (m.target.halfL ? 1.5 : 1.0), m.target.pos.z)
        : (m.fallbackPoint || m.aimSnap);

      dir.copy(m.vel);
      const curSpd = dir.length() || 1;
      dir.divideScalar(curSpd);

      toTarget.copy(targetPos).sub(m.pos);
      const distToTarget = toTarget.length();
      if (distToTarget > 0.01) toTarget.divideScalar(distToTarget);

      if (m.age < m.bloomDur) {
        // Phase A: Wild mecha-anime splay & corkscrew weave across the sky!
        const tNorm = m.age / m.bloomDur;
        const wobble = Math.sin(m.age * m.weaveFreq + m.weavePhase) * m.weaveAmp;
        const wobble2 = Math.cos(m.age * m.weaveFreq * 0.8 + m.weavePhase) * m.weaveAmp * 0.65;
        steerAxis.crossVectors(dir, m.weaveAxis);
        if (steerAxis.lengthSq() < 1e-5) steerAxis.set(0, 1, 0);
        else steerAxis.normalize();

        dir.addScaledVector(m.weaveAxis, wobble * dt * 1.45);
        dir.addScaledVector(steerAxis, wobble2 * dt * 1.45);
        // Gentle early homing pull near end of bloom phase so transition is a gorgeous sweeping S-curve
        if (tNorm > 0.55) {
          dir.lerp(toTarget, (tNorm - 0.55) * dt * 2.8);
        }
        dir.normalize();
        m.speed = THREE.MathUtils.lerp(curSpd, m.maxSpeed * 0.78, Math.min(1, dt * 2.5));
      } else {
        // Phase B: High-G aggressive curving homing dive directly into target!
        const postBloom = m.age - m.bloomDur;
        const weaveFade = Math.exp(-postBloom * 3.6);
        const turnRate = distToTarget < 28 ? 16.0 : (distToTarget < 60 ? 10.5 : 7.2);

        if (weaveFade > 0.04) {
          const w = Math.sin(m.age * m.weaveFreq + m.weavePhase) * m.weaveAmp * weaveFade;
          dir.addScaledVector(m.weaveAxis, w * dt * 0.9);
        }
        dir.lerp(toTarget, Math.min(1, dt * turnRate));
        dir.normalize();
        m.speed = THREE.MathUtils.lerp(curSpd, m.maxSpeed, Math.min(1, dt * 4.5));
      }

      m.vel.copy(dir).multiplyScalar(m.speed);
      m.pos.addScaledVector(m.vel, dt);
      m.mesh.position.copy(m.pos);
      m.mesh.lookAt(m.pos.x + dir.x * 5, m.pos.y + dir.y * 5, m.pos.z + dir.z * 5);
      this._pushTrailPoint(m.trail, m.pos.x, m.pos.y, m.pos.z);

      // Check impact: locked target proximity, terrain, building, or timeout
      const gy = this._getGroundHeight(m.pos.x, m.pos.z);
      let hitBuilding = false;
      if (m.age > m.bloomDur * 0.7) {
        for (let bIdx = 0; bIdx < this.buildings.length; bIdx++) {
          const b = this.buildings[bIdx];
          if (b.destroyed) continue;
          const bdx = m.pos.x - b.x;
          const bdz = m.pos.z - b.z;
          if (bdx * bdx + bdz * bdz <= b.radius * b.radius) {
            const bTop = getTerrainHeight(b.x, b.z) + b.height;
            if (m.pos.y <= bTop && this._isBlockedByBuilding(m.pos.x, m.pos.z, 0.2)) {
              hitBuilding = true;
              break;
            }
          }
        }
      }

      const hitTarget = m.age > 0.28 && distToTarget < 3.4;
      if (hitTarget || hitBuilding || m.pos.y <= gy || m.age >= m.maxAge) {
        if (!hitTarget && !hitBuilding) m.pos.y = Math.max(gy, m.pos.y);
        if (m.trail) m.trail.detached = true;
        this.fxGroup.remove(m.mesh);
        this.swarmMissiles.splice(i, 1);
        this._triggerExplosion(m.pos, m.weapon);
      }
    }
  }

  _fireWeapon() {
    const wpn = WEAPONS[this.weaponIdx];
    if (this.weaponCooldowns[this.weaponIdx] > 0) return;

    const overdrive = this.arcade.hasNoCooldown();
    const infAmmo = this.arcade.hasInfiniteAmmo();
    if (this.weaponIdx === 2 && this.gatlingOverheated && !overdrive && !infAmmo) return;

    if (wpn.isSwarm) {
      if (!this.arcade.hasSwarm()) {
        this._selectWeapon(0, true);
        return;
      }
      this.arcade.consumeSwarm();
    } else if (wpn.isNuke) {
      if (!this.arcade.hasNuke()) {
        this._selectWeapon(0, true);
        return;
      }
      this.arcade.consumeNuke();
    }

    let cdDur = wpn.cooldown;
    if (overdrive) {
      cdDur = wpn.overdriveCooldown;
    } else if (infAmmo && (wpn.isSwarm || wpn.isNuke)) {
      cdDur = wpn.infAmmoCooldown || wpn.overdriveCooldown || 0.75;
    }
    this.weaponCooldowns[this.weaponIdx] = cdDur;
    this.stats.roundsFired++;
    this.shakeAmp = Math.max(this.shakeAmp, wpn.shake * (wpn.isNuke ? 0.35 : 0.42));
    this.audio.playFire(wpn.id);

    const origin = this.camera.position.clone().add(new THREE.Vector3(0, -3.5, 0));
    const aimDir = this.aimTarget.clone().sub(origin).normalize();

    if (wpn.isSwarm) {
      this._launchSwarmCarrier(origin, aimDir, this.aimTarget);
      const remLabel = infAmmo ? '∞' : `${this.arcade.swarms}/${this.arcade.maxSwarms}`;
      this._addRadio('SPECTRE 1-1', `Swarm pod away — 10 micro-missiles tracking! (${remLabel} remaining).`);
      if (!this.arcade.hasSwarm()) {
        this._selectWeapon(0, true);
      }
      return;
    }

    const effSpread = this.arcade.hasZeroSpread() ? 0 : wpn.spread;
    if (effSpread > 0) {
      aimDir.x += (Math.random() - 0.5) * effSpread * 2;
      aimDir.y += (Math.random() - 0.5) * effSpread * 2;
      aimDir.z += (Math.random() - 0.5) * effSpread * 2;
      aimDir.normalize();
    }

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

    if (wpn.isNuke) {
      const remLabel = infAmmo ? '∞' : `${this.arcade.nukes}/${this.arcade.maxNukes}`;
      this._addRadio('SPECTRE 1-1', `B61 away! Impact imminent (${remLabel} remaining).`);
      if (!this.arcade.hasNuke()) {
        this._selectWeapon(0, true);
      }
    }
  }

  /* -------------------------------------------------------------------
     FPV DRONE COMMAND SUBSYSTEM (HYBRID OVERWATCH + DIRECT FPV PILOT)
     ------------------------------------------------------------------- */
  _selectFpvDrone(idx) {
    if (!this.fpvMode) return;
    if (this.fpvActive) return; // Lock selection while piloting an active FPV drone
    const clamped = ((idx % FPV_DRONES.length) + FPV_DRONES.length) % FPV_DRONES.length;
    this.fpvDroneIdx = clamped;
    this.audio.playRelayClick();
    for (let i = 0; i < FPV_DRONES.length; i++) {
      const b = document.getElementById(`btn-fpv-${i}`);
      if (b) b.classList.toggle('active', i === this.fpvDroneIdx);
    }
  }

  _syncFpvModeUI() {
    const inFpvFlight = Boolean(this.fpvMode && (this.fpvActive || this.fpvSignalLostTimer > 0));
    document.getElementById('hud-top-bar')?.classList.toggle('hidden-ui', inFpvFlight);
    document.getElementById('weapon-rail')?.classList.toggle('hidden-ui', this.fpvMode);
    document.getElementById('fpv-rail')?.classList.toggle('hidden-ui', !this.fpvMode || inFpvFlight);
    document.getElementById('fpv-osd')?.classList.toggle('hidden-ui', !inFpvFlight);
    document.getElementById('hud-keybinds-wrap')?.classList.toggle('hidden-ui', inFpvFlight);

    const kbBox = document.getElementById('hud-keybinds-box');
    if (kbBox) {
      if (this.fpvMode) {
        kbBox.innerHTML =
          '<div><span class="font-bold">LMB / SPACE</span> Launch FPV &nbsp;•&nbsp; <span class="font-bold">1-3 / WHEEL</span> Drone Type &nbsp;•&nbsp; <span class="font-bold">Z</span> Recon Zoom</div>' +
          '<div><span class="font-bold">WASD / MOUSE</span> Slew &nbsp;•&nbsp; <span class="font-bold">TAB / RMB</span> WHOT/BHOT &nbsp;•&nbsp; <span class="font-bold">E</span> Waypoint &nbsp;•&nbsp; <span class="font-bold">P</span> Pause</div>';
      } else {
        kbBox.innerHTML =
          '<div><span class="font-bold">LMB / SPACE</span> Fire &nbsp;•&nbsp; <span class="font-bold">1-5 / WHEEL</span> Weapons &nbsp;•&nbsp; <span class="font-bold">TAB / RMB</span> WHOT/BHOT</div>' +
          '<div><span class="font-bold">WASD / MOUSE</span> Slew &nbsp;•&nbsp; <span class="font-bold">E</span> Waypoint &nbsp;•&nbsp; <span class="font-bold">P</span> Pause</div>';
      }
    }

    for (let i = 0; i < FPV_DRONES.length; i++) {
      const b = document.getElementById(`btn-fpv-${i}`);
      if (b) b.classList.toggle('active', i === this.fpvDroneIdx);
    }
  }

  _launchFpvDrone() {
    if (!this.fpvMode || this.fpvActive || this.fpvSignalLostTimer > 0) return;
    const spec = FPV_DRONES[this.fpvDroneIdx] || FPV_DRONES[0];
    if (this.fpvCooldowns[spec.id] > 0) {
      this.audio.playRelayClick();
      return;
    }

    // Spawn the FPV drone ~86m back along the overhead camera sightline and ~58m above the aim target
    // so the player immediately sees the target area dead-ahead with room to steer & dive!
    const fromTargetToCam = this.camera.position.clone().sub(this.aimTarget);
    fromTargetToCam.y = 0;
    if (fromTargetToCam.lengthSq() < 1) fromTargetToCam.set(1, 0, 1);
    fromTargetToCam.normalize();

    const spawnBack = spec.isBomber ? 72 : 90;
    const spawnAlt = spec.isBomber ? 56 : 62;
    const spawnX = THREE.MathUtils.clamp(this.aimTarget.x + fromTargetToCam.x * spawnBack, -235, 235);
    const spawnZ = THREE.MathUtils.clamp(this.aimTarget.z + fromTargetToCam.z * spawnBack, -235, 235);
    const spawnGround = this._getGroundHeight(spawnX, spawnZ);
    const spawnY = Math.max(spawnGround + 24, this.aimTarget.y + spawnAlt);
    const pos = new THREE.Vector3(spawnX, spawnY, spawnZ);

    const lookTarget = this.aimTarget.clone();
    if (spec.isBomber) lookTarget.y += 26; // Bomber starts slightly more level for overhead drop runs
    const dir = lookTarget.sub(pos).normalize();
    const yaw = Math.atan2(-dir.x, -dir.z);
    const pitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(dir.y, -0.94, 0.94)), -1.15, 0.45);

    this.fpvActive = {
      spec,
      pos,
      vel: dir.clone().multiplyScalar(spec.cruiseSpeed),
      yaw,
      pitch,
      roll: 0,
      targetRoll: 0,
      throttle: 0.55,
      speed: spec.cruiseSpeed,
      battery: spec.batteryLife,
      maxBattery: spec.batteryLife,
      ammo: spec.ammo,
      dropCd: 0.25,
      age: 0,
      targetPt: this.aimTarget.clone(),
      boosting: false,
      rssi: 98,
      rtbTimer: -1,
      ccipPos: null
    };

    this.stats.roundsFired++;
    this.camera.near = 0.15;
    this.camera.fov = spec.fov;
    this.camera.rotation.order = 'YXZ';
    this.camera.updateProjectionMatrix();

    if (this.fpvCockpitRig) {
      this.fpvCockpitRig.root.visible = true;
      if (this.fpvCockpitRig.fuzeGroup) {
        this.fpvCockpitRig.fuzeGroup.visible = !spec.isBomber;
      }
    }

    document.getElementById('fpv-signal-lost')?.classList.add('hidden-ui');
    this._syncFpvModeUI();
    this._updateFpvOsdDOM();

    this.audio.playFpvLaunch();
    this.audio.startFpvMotor(spec.isBomber);
    this._addRadio('FPV UPLINK', `${spec.name} airborne — live video link locked.`);
  }

  _steerFpvByPixels(dx, dy) {
    const fpv = this.fpvActive;
    if (!fpv) return;
    const sens = fpv.spec.isBomber ? 0.0024 : 0.0031;
    fpv.yaw -= dx * sens;
    fpv.pitch = THREE.MathUtils.clamp(fpv.pitch - dy * sens, -1.32, 0.62);
    // Natural banked turn feel into horizontal steering
    fpv.targetRoll = THREE.MathUtils.clamp(fpv.targetRoll - dx * 0.011, -0.68, 0.68);
  }

  _computeBomberCcip(fpv) {
    // Predict ballistic ground impact of a mortar bomb dropped from fpv.pos with fpv.vel & gravity 26 m/s^2
    const g = 26.0;
    const simPos = fpv.pos.clone();
    simPos.y -= 0.8;
    const vx = fpv.vel.x * 0.88;
    const vz = fpv.vel.z * 0.88;
    let vy = Math.min(0, fpv.vel.y * 0.5) - 2.0;
    const step = 0.08;
    for (let s = 0; s < 55; s++) {
      vy -= g * step;
      simPos.x += vx * step;
      simPos.y += vy * step;
      simPos.z += vz * step;
      const gy = this._getGroundHeight(simPos.x, simPos.z);
      if (simPos.y <= gy + 0.15) {
        simPos.y = gy + 0.18;
        return simPos;
      }
    }
    simPos.y = this._getGroundHeight(simPos.x, simPos.z) + 0.18;
    return simPos;
  }

  _updateFpvFlight(dt) {
    const fpv = this.fpvActive;
    if (!fpv) return;
    const spec = fpv.spec;
    fpv.age += dt;
    if (fpv.dropCd > 0) fpv.dropCd = Math.max(0, fpv.dropCd - dt);

    // Keyboard throttle & optional fine yaw assist
    if (this.keys['KeyW'] || this.keys['ArrowUp']) {
      fpv.throttle = Math.min(1.0, fpv.throttle + dt * 0.85);
    }
    if (this.keys['KeyS'] || this.keys['ArrowDown']) {
      fpv.throttle = Math.max(0.0, fpv.throttle - dt * 0.95);
    }
    if (this.keys['KeyA'] || this.keys['ArrowLeft']) {
      fpv.yaw += dt * 1.45;
      fpv.targetRoll = Math.min(0.52, fpv.targetRoll + dt * 2.4);
    }
    if (this.keys['KeyD'] || this.keys['ArrowRight']) {
      fpv.yaw -= dt * 1.45;
      fpv.targetRoll = Math.max(-0.52, fpv.targetRoll - dt * 2.4);
    }

    fpv.boosting = Boolean(this.keys['ShiftLeft'] || this.keys['ShiftRight']);
    const baseSpeed = THREE.MathUtils.lerp(spec.minSpeed, spec.cruiseSpeed * 1.25, fpv.throttle);
    const targetSpeed = fpv.boosting ? spec.maxSpeed : baseSpeed;
    fpv.speed = THREE.MathUtils.lerp(fpv.speed, targetSpeed, dt * 4.5);

    // Decay bank roll smoothly back to level
    fpv.targetRoll = THREE.MathUtils.lerp(fpv.targetRoll, 0, dt * 5.2);
    fpv.roll = THREE.MathUtils.lerp(fpv.roll, fpv.targetRoll, dt * 8.5);

    // Forward flight vector for YXZ Euler orientation
    const cosP = Math.cos(fpv.pitch);
    const fwdX = -Math.sin(fpv.yaw) * cosP;
    const fwdY = Math.sin(fpv.pitch);
    const fwdZ = -Math.cos(fpv.yaw) * cosP;

    fpv.vel.set(fwdX * fpv.speed, fwdY * fpv.speed, fwdZ * fpv.speed);
    fpv.pos.addScaledVector(fpv.vel, dt);

    // Keep drone inside the combat airspace softly
    const maxR = 248;
    if (Math.abs(fpv.pos.x) > maxR) fpv.pos.x = Math.sign(fpv.pos.x) * maxR;
    if (Math.abs(fpv.pos.z) > maxR) fpv.pos.z = Math.sign(fpv.pos.z) * maxR;
    const groundY = this._getGroundHeight(fpv.pos.x, fpv.pos.z);
    if (fpv.pos.y > groundY + 195) {
      fpv.pos.y = groundY + 195;
      if (fpv.pitch > 0) fpv.pitch *= 0.9;
    }

    // Battery & realistic RSSI signal degradation (low AGL + long range)
    const drainRate = fpv.boosting ? 1.85 : (0.72 + fpv.throttle * 0.42);
    fpv.battery = Math.max(0, fpv.battery - dt * drainRate);
    const agl = Math.max(0, fpv.pos.y - groundY);
    const distFromCenter = Math.hypot(fpv.pos.x - this.orbitCenter.x, fpv.pos.z - this.orbitCenter.z);
    const lowAltPenalty = agl < 14 ? (1 - agl / 14) * 38 : 0;
    const rangePenalty = distFromCenter > 155 ? ((distFromCenter - 155) / 95) * 34 : 0;
    const flicker = Math.sin(this.elapsed * 19.3) * 2.5;
    fpv.rssi = THREE.MathUtils.clamp(Math.round(100 - lowAltPenalty - rangePenalty + flicker), 12, 100);

    // Update continuous brushless motor audio pitch
    const speedNorm = THREE.MathUtils.clamp((fpv.speed - spec.minSpeed) / Math.max(1, spec.maxSpeed - spec.minSpeed), 0, 1);
    this.audio.updateFpvMotor(speedNorm, fpv.boosting);

    // Spin cockpit propellers & add subtle high-speed vibration
    if (this.fpvCockpitRig && this.fpvCockpitRig.root.visible) {
      const spinRate = fpv.boosting ? 76 : (38 + speedNorm * 28);
      for (let i = 0; i < this.fpvCockpitRig.props.length; i++) {
        this.fpvCockpitRig.props[i].rotation.y += dt * spinRate * (i === 0 ? 1 : -1);
      }
      const vib = fpv.boosting ? 0.0045 : 0.0018;
      this.fpvCockpitRig.root.position.set(
        (Math.random() - 0.5) * vib,
        (Math.random() - 0.5) * vib,
        0
      );
    }

    // Bomber Quad CCIP ground impact marker + auto-RTB countdown after last bomb
    if (spec.isBomber) {
      fpv.ccipPos = this._computeBomberCcip(fpv);
      if (this.fpvCcipRing) {
        this.fpvCcipRing.group.visible = fpv.ammo > 0;
        if (fpv.ammo > 0 && fpv.ccipPos) {
          this.fpvCcipRing.group.position.copy(fpv.ccipPos);
          this.fpvCcipRing.outer.rotation.z += dt * 1.4;
          const pulse = 1 + Math.sin(this.elapsed * 8) * 0.08;
          this.fpvCcipRing.outer.scale.setScalar(3.4 * pulse);
        }
      }
      if (fpv.rtbTimer > 0) {
        fpv.rtbTimer -= dt;
        if (fpv.rtbTimer <= 0) {
          this._recallActiveFpv('PAYLOAD EXPENDED — BOMBER RTB');
          return;
        }
      }
    } else if (this.fpvCcipRing) {
      this.fpvCcipRing.group.visible = false;
    }

    // Manual fire / drop trigger
    if (this.isFiring && !this.fpvActionLatch) {
      this.fpvActionLatch = true;
      this._triggerFpvAction();
      if (!this.fpvActive) return;
    }

    // Battery depletion
    if (fpv.battery <= 0) {
      if (spec.isBomber) {
        this._recallActiveFpv('BATTERY DEPLETED — EMERGENCY RTB');
      } else {
        this._detonateActiveFpv('BATTERY DEPLETED — AUTO-DETONATION', spec.isAirburst);
      }
      return;
    }

    // Collision / impact detection with terrain, buildings, vehicles & enemies
    let hit = false;
    let hitReason = 'IMPACT CONFIRMED';

    if (agl <= 1.25) {
      hit = true;
      hitReason = spec.isBomber ? 'TERRAIN COLLISION — AIRFRAME LOST' : 'GROUND IMPACT CONFIRMED';
    }

    if (!hit) {
      for (let i = 0; i < this.vehicles.length; i++) {
        const v = this.vehicles[i];
        if (!v.alive) continue;
        if (v.pos.distanceTo(fpv.pos) < 3.9) {
          hit = true;
          hitReason = 'DIRECT VEHICLE STRIKE!';
          break;
        }
      }
    }

    if (!hit && !spec.isBomber) {
      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        if (!e.alive) continue;
        const dx = e.pos.x - fpv.pos.x;
        const dy = (e.pos.y + 1.0) - fpv.pos.y;
        const dz = e.pos.z - fpv.pos.z;
        if (dx * dx + dy * dy + dz * dz < 6.2) {
          hit = true;
          hitReason = 'DIRECT HOSTILE IMPACT!';
          break;
        }
      }
    }

    if (!hit) {
      for (let i = 0; i < this.buildings.length; i++) {
        const b = this.buildings[i];
        if (b.destroyed) continue;
        const bGy = this._getGroundHeight(b.x, b.z);
        if (fpv.pos.y <= bGy + (b.height || 8) + 0.9) {
          if (this._distanceToBuilding(fpv.pos.x, fpv.pos.z, b) < 1.35) {
            hit = true;
            hitReason = spec.isBomber ? 'STRUCTURE COLLISION — AIRFRAME LOST' : 'STRUCTURE STRIKE!';
            break;
          }
        }
      }
    }

    if (hit) {
      if (spec.isBomber) {
        if (fpv.ammo > 0) {
          this._detonateActiveFpv(hitReason, false);
        } else {
          this._recallActiveFpv(hitReason);
        }
      } else {
        this._detonateActiveFpv(hitReason, false);
      }
      return;
    }

    this._updateFpvOsdDOM();
  }

  _triggerFpvAction() {
    const fpv = this.fpvActive;
    if (!fpv) return;
    if (fpv.spec.isBomber) {
      this._dropFpvMortarBomb();
    } else if (fpv.spec.isAirburst) {
      this._detonateActiveFpv('AIRBURST FRAG DETONATION!', true);
    } else {
      this._detonateActiveFpv('MANUAL DETONATION CONFIRMED', false);
    }
  }

  _dropFpvMortarBomb() {
    const fpv = this.fpvActive;
    if (!fpv || !fpv.spec.isBomber || fpv.ammo <= 0 || fpv.dropCd > 0) return;

    const spec = fpv.spec;
    fpv.ammo--;
    fpv.dropCd = spec.dropCooldown || 0.45;
    this.audio.playFpvBombDrop();

    const mesh = typeof this.assets.createMortarBombMesh === 'function'
      ? this.assets.createMortarBombMesh()
      : new THREE.Mesh(this.assets.geo.box, new THREE.MeshBasicMaterial({ color: 0xffffff }));
    const dropPos = fpv.pos.clone();
    dropPos.y -= 0.8;
    mesh.position.copy(dropPos);
    this.fxGroup.add(mesh);

    const bombVel = new THREE.Vector3(
      fpv.vel.x * 0.88,
      Math.min(0, fpv.vel.y * 0.5) - 2.0,
      fpv.vel.z * 0.88
    );

    this.fpvBombs.push({
      pos: dropPos,
      vel: bombVel,
      mesh,
      age: 0,
      weapon: {
        id: 1,
        impactSoundId: spec.impactSoundId,
        short: 'MORTAR',
        radius: spec.radius,
        damage: spec.damage,
        vehDamageMult: spec.vehDamageMult,
        structMult: spec.structMult,
        shake: spec.shake,
        agc: spec.agc,
        isDrone: true
      }
    });

    this._addRadio('BOMBER QUAD', `Mortar away! (${fpv.ammo}/${spec.ammo} remaining)`);
    if (fpv.ammo <= 0) {
      fpv.rtbTimer = 1.45;
    }
    this._updateFpvOsdDOM();
  }

  _updateFpvBombs(dt) {
    const g = 26.0;
    for (let i = this.fpvBombs.length - 1; i >= 0; i--) {
      const b = this.fpvBombs[i];
      b.age += dt;
      b.vel.y -= g * dt;
      b.pos.addScaledVector(b.vel, dt);
      b.mesh.position.copy(b.pos);

      // Point mortar nose downward along velocity vector
      const vLen = b.vel.length();
      if (vLen > 0.5) {
        b.mesh.lookAt(b.pos.clone().add(b.vel));
        b.mesh.rotateX(-Math.PI / 2);
      }

      const gy = this._getGroundHeight(b.pos.x, b.pos.z);
      let hit = b.pos.y <= gy + 0.25 || b.age > 9.0;
      if (!hit) {
        for (let vi = 0; vi < this.vehicles.length; vi++) {
          const v = this.vehicles[vi];
          if (v.alive && v.pos.distanceTo(b.pos) < 3.2) { hit = true; break; }
        }
      }
      if (!hit) {
        for (let bi = 0; bi < this.buildings.length; bi++) {
          const bld = this.buildings[bi];
          if (bld.destroyed) continue;
          const bGy = this._getGroundHeight(bld.x, bld.z);
          if (b.pos.y <= bGy + (bld.height || 8) + 0.5 && this._distanceToBuilding(b.pos.x, b.pos.z, bld) < 0.8) {
            hit = true;
            break;
          }
        }
      }

      if (hit) {
        b.pos.y = Math.max(b.pos.y, gy + 0.15);
        this.fxGroup.remove(b.mesh);
        this.fpvBombs.splice(i, 1);
        this._triggerExplosion(b.pos, b.weapon);
      }
    }
  }

  _detonateActiveFpv(reason = 'IMPACT CONFIRMED', isAirburst = false) {
    const fpv = this.fpvActive;
    if (!fpv) return;
    const spec = fpv.spec;
    const detPos = fpv.pos.clone();
    const gy = this._getGroundHeight(detPos.x, detPos.z);
    if (!isAirburst) {
      detPos.y = Math.max(detPos.y, gy + 0.25);
    }

    // Center overhead Recon Overwatch near the strike zone so player sees the aftermath immediately!
    this.aimTarget.set(
      THREE.MathUtils.clamp(detPos.x, -175, 175),
      gy,
      THREE.MathUtils.clamp(detPos.z, -175, 175)
    );

    this.fpvCooldowns[spec.id] = spec.cooldown;
    this.fpvActive = null;
    this.audio.stopFpvMotor();
    this.audio.playFpvStaticBurst();

    if (this.fpvCockpitRig) this.fpvCockpitRig.root.visible = false;
    if (this.fpvCcipRing) this.fpvCcipRing.group.visible = false;
    if (this.orbitGunship) this.orbitGunship.root.visible = false;

    this._triggerExplosion(detPos, {
      id: spec.isAirburst ? 1 : 0,
      impactSoundId: spec.impactSoundId,
      short: spec.short,
      radius: spec.radius,
      damage: spec.damage,
      vehDamageMult: spec.vehDamageMult,
      structMult: spec.structMult,
      shake: spec.shake,
      agc: spec.agc,
      isAirburst: Boolean(isAirburst && (detPos.y - gy) > 2.2),
      isDrone: true
    });

    this.fpvSignalLostTimer = 0.58;
    const lostEl = document.getElementById('fpv-signal-lost');
    const titleEl = document.getElementById('fpv-lost-title');
    const subEl = document.getElementById('fpv-lost-sub');
    if (titleEl) titleEl.textContent = 'SIGNAL LOST';
    if (subEl) subEl.textContent = `${reason} — RECONNECTING OVERWATCH UAV...`;
    if (lostEl) lostEl.classList.remove('hidden-ui');
    this._addRadio('FPV UPLINK', `${spec.short}: ${reason}`);
  }

  _recallActiveFpv(reason = 'LINK TERMINATED — RETURNING TO OVERWATCH') {
    const fpv = this.fpvActive;
    if (!fpv) return;
    const spec = fpv.spec;
    // Partial cooldown refund when recalling a Bomber Quad with leftover mortars
    const refundMult = (spec.isBomber && fpv.ammo > 0) ? 0.45 : 0.75;
    this.fpvCooldowns[spec.id] = Math.max(0.6, spec.cooldown * refundMult);
    this.fpvActive = null;
    this.audio.stopFpvMotor();
    this.audio.playFpvStaticBurst();

    if (this.fpvCockpitRig) this.fpvCockpitRig.root.visible = false;
    if (this.fpvCcipRing) this.fpvCcipRing.group.visible = false;
    if (this.orbitGunship) this.orbitGunship.root.visible = false;

    this.fpvSignalLostTimer = 0.30;
    const lostEl = document.getElementById('fpv-signal-lost');
    const titleEl = document.getElementById('fpv-lost-title');
    const subEl = document.getElementById('fpv-lost-sub');
    if (titleEl) titleEl.textContent = 'LINK DISCONNECTED';
    if (subEl) subEl.textContent = reason;
    if (lostEl) lostEl.classList.remove('hidden-ui');
    this._addRadio('FPV UPLINK', reason);
  }

  _finishFpvSignalLost() {
    this.fpvSignalLostTimer = 0;
    this.camera.near = 1.5;
    this.camera.rotation.order = 'XYZ';
    this.currentFov = this.fpvReconZoom ? 18 : 34;
    this.camera.fov = this.currentFov;
    this.camera.updateProjectionMatrix();
    document.getElementById('fpv-signal-lost')?.classList.add('hidden-ui');
    this._syncFpvModeUI();
  }

  _cleanupFpvFlight(keepBombs = false) {
    this.audio.stopFpvMotor();
    this.fpvActive = null;
    this.fpvSignalLostTimer = 0;
    this.fpvActionLatch = false;
    if (this.fpvCockpitRig) this.fpvCockpitRig.root.visible = false;
    if (this.fpvCcipRing) this.fpvCcipRing.group.visible = false;
    if (this.orbitGunship) this.orbitGunship.root.visible = false;
    if (!keepBombs && this.fpvBombs.length > 0) {
      for (const b of this.fpvBombs) this.fxGroup.remove(b.mesh);
      this.fpvBombs = [];
    }
    if (this.camera) {
      this.camera.near = 1.5;
      this.camera.rotation.order = 'XYZ';
      this.camera.updateProjectionMatrix();
    }
    if (this.flirMaterial && this.flirMaterial.uniforms) {
      if (this.flirMaterial.uniforms.uFpvAnalog) this.flirMaterial.uniforms.uFpvAnalog.value = 0;
      if (this.flirMaterial.uniforms.uFpvStatic) this.flirMaterial.uniforms.uFpvStatic.value = 0;
      if (this.flirMaterial.uniforms.uFpvSignalLost) this.flirMaterial.uniforms.uFpvSignalLost.value = 0;
    }
    document.getElementById('fpv-signal-lost')?.classList.add('hidden-ui');
    document.getElementById('fpv-osd')?.classList.add('hidden-ui');
  }

  _updateFpvOsdDOM() {
    const fpv = this.fpvActive;
    if (!fpv) return;
    const spec = fpv.spec;
    const gy = this._getGroundHeight(fpv.pos.x, fpv.pos.z);
    const agl = Math.max(0, Math.round(fpv.pos.y - gy));
    const batPct = Math.round((fpv.battery / Math.max(1, fpv.maxBattery)) * 100);
    const volts = (13.2 + (batPct / 100) * 3.6).toFixed(1);

    const typeEl = document.getElementById('fpv-osd-type');
    if (typeEl) typeEl.textContent = spec.name;

    const rssiEl = document.getElementById('fpv-osd-rssi');
    if (rssiEl) {
      rssiEl.textContent = fpv.rssi < 45 ? `⚠ LOW RSSI ${fpv.rssi}%` : `RSSI ${fpv.rssi}%`;
      rssiEl.className = fpv.rssi < 45 ? 'text-red-400 font-bold pulse-warn' : 'text-emerald-200';
    }

    const camEl = document.getElementById('fpv-osd-cam');
    if (camEl) {
      camEl.textContent = this.fpvThermalCam
        ? `CAM: FLIR ${this.isBlackHot ? 'BHOT' : 'WHOT'} [C]`
        : 'CAM: ANALOG [C]';
    }

    const spdEl = document.getElementById('fpv-osd-spd');
    if (spdEl) spdEl.textContent = fpv.boosting ? `⚡ BOOST ${Math.round(fpv.speed)} m/s` : `SPD ${Math.round(fpv.speed)} m/s`;

    const aglEl = document.getElementById('fpv-osd-agl');
    if (aglEl) aglEl.textContent = `AGL ${agl}m`;

    const batEl = document.getElementById('fpv-osd-bat');
    if (batEl) {
      batEl.textContent = `BAT ${volts}V ${batPct}%`;
      batEl.className = batPct < 25 ? 'text-red-400 font-bold pulse-warn' : 'text-emerald-300 font-bold';
    }

    const payEl = document.getElementById('fpv-osd-payload');
    if (payEl) {
      if (spec.isBomber) {
        payEl.textContent = fpv.ammo > 0 ? `MORTARS ${fpv.ammo}/${spec.ammo}` : 'WINCHESTER — RTB';
      } else if (spec.isAirburst) {
        payEl.textContent = 'AIRBURST ARMED';
      } else {
        payEl.textContent = 'HEAT WARHEAD ARMED';
      }
    }

    const actEl = document.getElementById('fpv-osd-action-hint');
    if (actEl) {
      actEl.textContent = spec.isBomber
        ? `LMB/SPACE Drop Mortar (${fpv.ammo}/${spec.ammo})`
        : (spec.isAirburst ? 'LMB/SPACE Airburst' : 'LMB/SPACE Detonate');
    }
  }

  _drawFpvOverwatchReticle(ctx, w, h, cx, cy, fg, dim) {
    const spec = FPV_DRONES[this.fpvDroneIdx] || FPV_DRONES[0];
    const cd = this.fpvCooldowns[spec.id] || 0;
    const col = this.isBlackHot ? 'rgba(14,116,144,0.92)' : 'rgba(103,232,249,0.95)';

    ctx.save();
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineWidth = 1.7;

    // Outer UAV Recon target designator corners
    const b = 48;
    const k = 15;
    ctx.beginPath();
    ctx.moveTo(cx - b, cy - b + k); ctx.lineTo(cx - b, cy - b); ctx.lineTo(cx - b + k, cy - b);
    ctx.moveTo(cx + b - k, cy - b); ctx.lineTo(cx + b, cy - b); ctx.lineTo(cx + b, cy - b + k);
    ctx.moveTo(cx - b, cy + b - k); ctx.lineTo(cx - b, cy + b); ctx.lineTo(cx - b + k, cy + b);
    ctx.moveTo(cx + b - k, cy + b); ctx.lineTo(cx + b, cy + b); ctx.lineTo(cx + b, cy + b - k);
    ctx.stroke();

    // Inner diamond + crosshairs
    ctx.beginPath();
    ctx.moveTo(cx - 88, cy); ctx.lineTo(cx - 18, cy);
    ctx.moveTo(cx + 18, cy); ctx.lineTo(cx + 88, cy);
    ctx.moveTo(cx, cy - 72); ctx.lineTo(cx, cy - 18);
    ctx.moveTo(cx, cy + 18); ctx.lineTo(cx, cy + 72);
    ctx.moveTo(cx, cy - 9); ctx.lineTo(cx + 9, cy); ctx.lineTo(cx, cy + 9); ctx.lineTo(cx - 9, cy); ctx.closePath();
    ctx.stroke();

    if (cd > 0) {
      const pct = 1 - cd / Math.max(0.1, spec.cooldown);
      ctx.strokeStyle = dim;
      ctx.beginPath();
      ctx.arc(cx, cy, 26, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(cx, cy, 26, -Math.PI / 2, -Math.PI / 2 + pct * Math.PI * 2);
      ctx.stroke();
    }

    ctx.font = 'bold 11px "Share Tech Mono", monospace';
    ctx.textAlign = 'center';
    const statusTxt = cd > 0.05
      ? `PREPPING ${spec.short} (${cd.toFixed(1)}s)`
      : `CLICK / SPACE — LAUNCH ${spec.name}`;
    ctx.fillText(statusTxt, cx, cy + 72);
    ctx.restore();
  }

  _drawFpvFlightReticle(ctx, w, h, cx, cy) {
    const fpv = this.fpvActive;
    if (!fpv) return;
    const isThermalBhot = this.fpvThermalCam && this.isBlackHot;
    const fg = isThermalBhot ? 'rgba(14,20,16,0.92)' : 'rgba(235,255,244,0.92)';
    const accent = isThermalBhot ? 'rgba(14,116,144,0.95)' : 'rgba(103,232,249,0.95)';
    const warn = 'rgba(251,191,36,0.95)';

    ctx.save();
    ctx.strokeStyle = fg;
    ctx.fillStyle = fg;
    ctx.lineWidth = 1.6;

    // 1. Artificial Horizon & Pitch Ladder (rotated by -fpv.roll, shifted by fpv.pitch)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-fpv.roll);
    const pitchPxPerRad = h * 0.42;
    const pitchOff = fpv.pitch * pitchPxPerRad;

    // Horizon line
    ctx.strokeStyle = isThermalBhot ? 'rgba(14,20,16,0.48)' : 'rgba(235,255,244,0.48)';
    ctx.beginPath();
    ctx.moveTo(-115, pitchOff); ctx.lineTo(-34, pitchOff);
    ctx.moveTo(34, pitchOff); ctx.lineTo(115, pitchOff);
    ctx.stroke();

    // +/- 15° and 30° pitch rungs
    ctx.font = '10px "Share Tech Mono", monospace';
    ctx.textAlign = 'left';
    for (const deg of [-30, -15, 15, 30]) {
      const yR = pitchOff - THREE.MathUtils.degToRad(deg) * pitchPxPerRad;
      if (Math.abs(yR) > h * 0.34) continue;
      ctx.beginPath();
      ctx.moveTo(-48, yR); ctx.lineTo(-22, yR);
      ctx.moveTo(22, yR); ctx.lineTo(48, yR);
      ctx.stroke();
      ctx.fillText(`${deg > 0 ? '+' : ''}${deg}`, 52, yR + 3);
    }
    ctx.restore();

    // 2. Center FPV Flight Crosshair / Flight-Path Vector
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.arc(cx, cy, 7, 0, Math.PI * 2);
    ctx.moveTo(cx - 24, cy); ctx.lineTo(cx - 10, cy);
    ctx.moveTo(cx + 10, cy); ctx.lineTo(cx + 24, cy);
    ctx.moveTo(cx, cy - 16); ctx.lineTo(cx, cy - 8);
    ctx.stroke();

    // 3. Bomber Quad projected CCIP HUD indicator
    if (fpv.spec.isBomber && fpv.ccipPos && fpv.ammo > 0) {
      const p = fpv.ccipPos.clone().project(this.camera);
      if (p.z < 1) {
        const bx = (p.x * 0.5 + 0.5) * w;
        const by = (-p.y * 0.5 + 0.5) * h;
        ctx.strokeStyle = warn;
        ctx.fillStyle = warn;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(bx, by, 14, 0, Math.PI * 2);
        ctx.moveTo(bx - 20, by); ctx.lineTo(bx - 8, by);
        ctx.moveTo(bx + 8, by); ctx.lineTo(bx + 20, by);
        ctx.stroke();
        ctx.font = 'bold 10px "Share Tech Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText('DROP CCIP', bx, by + 25);
      }
    }

    // 4. Live Friendly Alpha Squad IFF markers (prevents blue-on-blue during low passes!)
    ctx.font = 'bold 10px "Share Tech Mono", monospace';
    ctx.textAlign = 'center';
    for (const f of this.friendlies) {
      if (!f.alive || f.boarded) continue;
      const fp = new THREE.Vector3(f.pos.x, f.pos.y + 2.2, f.pos.z).project(this.camera);
      if (fp.z >= 1) continue;
      const fx = (fp.x * 0.5 + 0.5) * w;
      const fy = (-fp.y * 0.5 + 0.5) * h;
      if (fx < 10 || fx > w - 10 || fy < 10 || fy > h - 10) continue;
      ctx.strokeStyle = 'rgba(52,211,153,0.95)';
      ctx.fillStyle = 'rgba(52,211,153,0.95)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(fx, fy - 8); ctx.lineTo(fx + 8, fy); ctx.lineTo(fx, fy + 8); ctx.lineTo(fx - 8, fy);
      ctx.closePath();
      ctx.stroke();
      ctx.fillText('ALLY', fx, fy - 11);
    }

    // 5. Overwatch launch sector marker (TGT) so player always knows where they launched toward
    const tp = new THREE.Vector3(fpv.targetPt.x, fpv.targetPt.y + 1.5, fpv.targetPt.z).project(this.camera);
    if (tp.z < 1) {
      const tx = (tp.x * 0.5 + 0.5) * w;
      const ty = (-tp.y * 0.5 + 0.5) * h;
      if (tx > 12 && tx < w - 12 && ty > 12 && ty < h - 12) {
        ctx.strokeStyle = accent;
        ctx.fillStyle = accent;
        ctx.lineWidth = 1.4;
        ctx.strokeRect(tx - 9, ty - 9, 18, 18);
        ctx.fillText('TGT', tx, ty - 12);
      }
    }

    // 6. Live orbiting AC-130H Mothership ("SPECTRE 1-1") sky marker when in view
    if (this.orbitGunship && this.orbitGunship.root.visible) {
      const gPos = this.orbitGunship.root.position;
      const gp = gPos.clone().project(this.camera);
      if (gp.z < 1) {
        const gx = (gp.x * 0.5 + 0.5) * w;
        const gy = (-gp.y * 0.5 + 0.5) * h;
        if (gx > 16 && gx < w - 16 && gy > 16 && gy < h - 16) {
          const distM = Math.round(gPos.distanceTo(fpv.pos));
          ctx.strokeStyle = 'rgba(52,211,153,0.92)';
          ctx.fillStyle = 'rgba(52,211,153,0.92)';
          ctx.lineWidth = 1.4;
          ctx.strokeRect(gx - 12, gy - 8, 24, 16);
          ctx.fillText(`SPECTRE 1-1 • ${distM}m`, gx, gy - 12);
        }
      }
    }

    ctx.restore();
  }

  /* -------------------------------------------------------------------
     DESTRUCTIBLE BUILDINGS -> TUMBLING 3D GIBS, RUBBLE & NAV UNBLOCKING
     ------------------------------------------------------------------- */
  _distanceToBuilding(x, z, b) {
    if (b.type === 'obb') {
      const dx = x - b.x;
      const dz = z - b.z;
      const lx = dx * b.cos - dz * b.sin;
      const lz = dx * b.sin + dz * b.cos;
      const cx = THREE.MathUtils.clamp(lx, -b.hw, b.hw);
      const cz = THREE.MathUtils.clamp(lz, -b.hd, b.hd);
      return Math.hypot(lx - cx, lz - cz);
    }
    if (b.type === 'poly' && b.poly) {
      if (RealWorldMapLoader.pointInPolygon(x, z, b.poly)) return 0;
      let bestSq = Infinity;
      const poly = b.poly;
      for (let j = 0, k = poly.length - 1; j < poly.length; k = j++) {
        const cp = this._closestPointOnSegment(x, z, poly[k].x, poly[k].z, poly[j].x, poly[j].z);
        if (cp.distSq < bestSq) bestSq = cp.distSq;
      }
      return Math.sqrt(bestSq);
    }
    return Math.max(0, Math.hypot(x - b.x, z - b.z) - b.radius);
  }

  _updateNavGridAroundBox(minX, maxX, minZ, maxZ) {
    const g = this.navGrid;
    if (!g) return;
    const gx0 = THREE.MathUtils.clamp(Math.floor((minX - g.min) / g.cellSize), 0, g.cols - 1);
    const gx1 = THREE.MathUtils.clamp(Math.floor((maxX - g.min) / g.cellSize), 0, g.cols - 1);
    const gz0 = THREE.MathUtils.clamp(Math.floor((minZ - g.min) / g.cellSize), 0, g.rows - 1);
    const gz1 = THREE.MathUtils.clamp(Math.floor((maxZ - g.min) / g.cellSize), 0, g.rows - 1);

    for (let gz = gz0; gz <= gz1; gz++) {
      const wz = g.min + (gz + 0.5) * g.cellSize;
      for (let gx = gx0; gx <= gx1; gx++) {
        const wx = g.min + (gx + 0.5) * g.cellSize;
        const idx = gz * g.cols + gx;
        const inWater = this._isBlockedByWater(wx, wz);
        if (inWater || this._isBlockedByBuilding(wx, wz, 1.45)) {
          g.staticBlocked[idx] = 1;
          g.staticVehBlocked[idx] = 1;
        } else {
          g.staticBlocked[idx] = 0;
          const vehPad = g.roadMask[idx] === 2 ? 1.85 : 2.45;
          g.staticVehBlocked[idx] = this._isBlockedByBuilding(wx, wz, vehPad) ? 1 : 0;
        }
      }
    }
    this.navDirty = true;
  }

  _spawnBuildingGibs(b, blastPos, wpn, count, isCollapse = true) {
    const gy = this._getGroundHeight(b.x, b.z);
    const isArcade = !!(this.arcade && this.arcade.enabled);
    const blastScale = (wpn && wpn.isNuke ? 1.85 : (isArcade ? 1.25 : 0.78));

    // Cap total active flying debris/gibs to keep 60fps locked even if a Nuke levels a city block
    const maxDebris = 140;
    if (this.debris.length + count > maxDebris) {
      const removeN = Math.min(this.debris.length, this.debris.length + count - maxDebris);
      for (let k = 0; k < removeN; k++) {
        const old = this.debris.shift();
        if (old && old.mesh) this.fxGroup.remove(old.mesh);
      }
    }

    const spanX = b.type === 'obb' ? b.hw : b.radius * 0.68;
    const spanZ = b.type === 'obb' ? b.hd : b.radius * 0.68;

    for (let i = 0; i < count; i++) {
      // Sample gib origin inside the building's 3D footprint & elevation
      let gx, gz;
      if (b.type === 'obb') {
        const lx = (Math.random() * 2 - 1) * spanX * 0.92;
        const lz = (Math.random() * 2 - 1) * spanZ * 0.92;
        gx = b.x + lx * b.wCos - lz * b.wSin;
        gz = b.z + lx * b.wSin + lz * b.wCos;
      } else {
        const ang = Math.random() * Math.PI * 2;
        const rr = Math.sqrt(Math.random()) * spanX;
        gx = b.x + Math.cos(ang) * rr;
        gz = b.z + Math.sin(ang) * rr;
      }
      const gibY = gy + 0.6 + Math.random() * Math.max(1.2, b.height * 0.92);

      // Mix of glowing interior masonry slabs, structural beams, and cooler outer wall chunks
      const isHotCore = Math.random() < (isCollapse ? 0.55 : 0.35);
      const isBeam = isCollapse && Math.random() < 0.25;
      const startShade = isHotCore ? 0.94 : 0.64;
      const mat = new THREE.MeshLambertMaterial({
        color: new THREE.Color(startShade, startShade, startShade)
      });
      const mesh = new THREE.Mesh(this.assets.geo.box, mat);
      if (isBeam) {
        mesh.scale.set(0.45 + Math.random() * 0.45, 0.42 + Math.random() * 0.35, 1.8 + Math.random() * 2.2);
      } else if (isCollapse) {
        mesh.scale.set(0.85 + Math.random() * 1.65, 0.45 + Math.random() * 1.15, 0.85 + Math.random() * 1.65);
      } else {
        mesh.scale.set(0.45 + Math.random() * 0.75, 0.35 + Math.random() * 0.55, 0.45 + Math.random() * 0.75);
      }
      mesh.position.set(gx, gibY, gz);
      this.fxGroup.add(mesh);

      // Outward radial blast + upward pop velocity
      const dx = gx - blastPos.x;
      const dz = gz - blastPos.z;
      const d = Math.hypot(dx, dz);
      const outX = d > 0.25 ? dx / d : Math.cos(Math.random() * Math.PI * 2);
      const outZ = d > 0.25 ? dz / d : Math.sin(Math.random() * Math.PI * 2);
      const jitterAng = (Math.random() - 0.5) * 0.9;
      const vxDir = outX * Math.cos(jitterAng) - outZ * Math.sin(jitterAng);
      const vzDir = outX * Math.sin(jitterAng) + outZ * Math.cos(jitterAng);

      const hSpd = (isCollapse ? 5.5 + Math.random() * 12.5 : 4.5 + Math.random() * 8.0) * blastScale;
      const uSpd = (isCollapse ? 6.0 + Math.random() * 11.5 : 4.0 + Math.random() * 6.5) * blastScale;

      this.debris.push({
        mesh,
        pos: mesh.position.clone(),
        vel: new THREE.Vector3(vxDir * hSpd, uSpd, vzDir * hSpd),
        angVel: new THREE.Vector3((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9),
        age: 0,
        maxAge: isCollapse ? 10.5 + Math.random() * 3.5 : 6.0,
        startShade
      });
    }
  }

  _createBuildingRubble(b) {
    const gy = this._getGroundHeight(b.x, b.z);
    const g = new THREE.Group();
    g.position.set(b.x, gy, b.z);
    if (b.type === 'obb') {
      g.rotation.y = Math.atan2(b.wSin, b.wCos);
    }

    const rubbleDark = new THREE.MeshLambertMaterial({ color: 0x3b3b3b });
    const rubbleMid = new THREE.MeshLambertMaterial({ color: 0x565656 });
    const emberWarm = new THREE.MeshBasicMaterial({ color: 0xb8b8b8 });

    const hw = b.type === 'obb' ? b.hw : b.radius * 0.62;
    const hd = b.type === 'obb' ? b.hd : b.radius * 0.62;
    const slabCount = b.kind === 'wall' ? 5 : (b.kind === 'prop' ? 3 : 8);

    // Low jagged mound of collapsed wall/roof slabs & smoldering core blocks
    for (let i = 0; i < slabCount; i++) {
      const mat = i === 0 ? emberWarm : (i % 2 === 0 ? rubbleDark : rubbleMid);
      const slab = new THREE.Mesh(this.assets.geo.box, mat);
      const sw = Math.max(1.2, hw * (0.45 + Math.random() * 0.65));
      const sd = Math.max(1.0, hd * (0.45 + Math.random() * 0.65));
      const sh = b.kind === 'prop' ? 0.38 + Math.random() * 0.35 : 0.45 + Math.random() * 0.85;
      slab.scale.set(sw, sh, sd);
      slab.position.set(
        (Math.random() * 2 - 1) * hw * 0.45,
        sh * 0.38,
        (Math.random() * 2 - 1) * hd * 0.45
      );
      slab.rotation.set(
        (Math.random() - 0.5) * 0.42,
        (Math.random() - 0.5) * 1.1,
        (Math.random() - 0.5) * 0.42
      );
      g.add(slab);
    }

    this.envGroup.add(g);
    b.rubbleMesh = g;
  }

  _destroyBuilding(b, blastPos, wpn) {
    if (b.destroyed) return false;
    b.destroyed = true;
    b.hp = 0;
    if (b.mesh) b.mesh.visible = false;

    const gibCount = b.kind === 'prop' ? 8 : (b.kind === 'wall' ? 12 : Math.min(26, Math.max(14, Math.round(b.radius * 2.1))));
    this._spawnBuildingGibs(b, blastPos, wpn, gibCount, true);
    this._createBuildingRubble(b);

    // Rising collapse dust & hot thermal smoke plume
    const gy = this._getGroundHeight(b.x, b.z);
    const plumeCount = b.kind === 'building' ? 6 : 3;
    for (let p = 0; p < plumeCount; p++) {
      this._spawnSmokePuff(
        b.x + (Math.random() - 0.5) * b.radius * 1.1,
        gy + 1.2 + Math.random() * Math.min(6, b.height * 0.55),
        b.z + (Math.random() - 0.5) * b.radius * 1.1,
        Math.max(4.5, b.radius * (0.55 + Math.random() * 0.45)),
        7.5 + Math.random() * 3.0
      );
    }

    // Immediately open the demolished structure's footprint in the navgrid so troops & vehicles can cross the breach!
    const pad = b.radius + 4.5;
    this._updateNavGridAroundBox(b.x - pad, b.x + pad, b.z - pad, b.z + pad);
    return true;
  }

  _damageBuilding(b, dmg, blastPos, wpn) {
    if (b.destroyed || b.hp === undefined) return false;
    b.hp -= dmg;
    if (b.hp <= 0) {
      return this._destroyBuilding(b, blastPos, wpn);
    }
    // Visible masonry chips flying off on heavy non-lethal hits
    if (dmg >= 55) {
      this._spawnBuildingGibs(b, blastPos, wpn, 4, false);
    }
    return false;
  }

  _triggerExplosion(pos, wpn) {
    this.audio.playImpact(wpn.impactSoundId !== undefined ? wpn.impactSoundId : wpn.id);
    this.shakeAmp = Math.max(this.shakeAmp, wpn.shake);
    this.agcFlash = Math.max(this.agcFlash, wpn.agc);

    // Trigger any shootable Arcade power-up crates caught in the blast radius
    if (this.arcade.enabled && this.powerups.length > 0) {
      const puReach = wpn.radius + 4.8;
      for (let i = this.powerups.length - 1; i >= 0; i--) {
        const pu = this.powerups[i];
        const d3 = pu.pos.distanceTo(pos);
        const d2 = Math.hypot(pu.pos.x - pos.x, pu.pos.z - pos.z);
        if (d3 < puReach || d2 < puReach) {
          this._collectArcadePowerup(pu);
        }
      }
    }

    const flashMesh = new THREE.Mesh(
      this.assets.geo.sphere12,
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1.0 })
    );
    flashMesh.position.set(pos.x, pos.y + (wpn.isNuke ? 4.0 : 0.6), pos.z);
    const fStart = wpn.isNuke ? 14.0 : wpn.radius * 0.35;
    const fEnd = wpn.isNuke ? 76.0 : wpn.radius * 1.45;
    const fLife = wpn.isNuke ? 1.65 : (wpn.id === 0 ? 0.52 : (wpn.id === 1 ? 0.30 : 0.16));
    flashMesh.scale.setScalar(fStart);
    this.fxGroup.add(flashMesh);

    this.effects.push({
      type: 'flash',
      mesh: flashMesh,
      startScale: fStart,
      endScale: fEnd,
      life: fLife,
      maxLife: fLife
    });

    if (wpn.id <= 1 || wpn.isNuke) {
      const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92, side: THREE.DoubleSide });
      const ring = new THREE.Mesh(this.assets.geo.ring, ringMat);
      ring.position.set(pos.x, pos.y + 0.35, pos.z);
      ring.scale.setScalar(wpn.isNuke ? 6.0 : 1.5);
      this.fxGroup.add(ring);
      this.effects.push({
        type: 'ring',
        mesh: ring,
        endScale: wpn.isNuke ? wpn.radius * 2.1 : wpn.radius * 1.7,
        life: wpn.isNuke ? 1.75 : (wpn.id === 0 ? 0.65 : 0.36),
        maxLife: wpn.isNuke ? 1.75 : (wpn.id === 0 ? 0.65 : 0.36)
      });

      if (wpn.isNuke) {
        // Secondary wide Mach shockwave ring + rising 3D thermal mushroom cloud
        const ring2Mat = new THREE.MeshBasicMaterial({ color: 0xe8e8e8, transparent: true, opacity: 0.75, side: THREE.DoubleSide });
        const ring2 = new THREE.Mesh(this.assets.geo.ring, ring2Mat);
        ring2.position.set(pos.x, pos.y + 0.55, pos.z);
        ring2.scale.setScalar(3.0);
        this.fxGroup.add(ring2);
        this.effects.push({
          type: 'ring',
          mesh: ring2,
          endScale: wpn.radius * 2.75,
          life: 2.35,
          maxLife: 2.35
        });

        // Rising thermal stem
        for (let s = 0; s < 6; s++) {
          const spMat = new THREE.SpriteMaterial({
            map: this.assets.smokeTex,
            color: s < 3 ? 0xe0e0e0 : 0x707070,
            transparent: true,
            opacity: 0.82,
            depthWrite: false
          });
          const sp = new THREE.Sprite(spMat);
          sp.position.set(pos.x + (Math.random() - 0.5) * 4, pos.y + 3 + s * 4.2, pos.z + (Math.random() - 0.5) * 4);
          sp.scale.set(14 + s * 1.8, 14 + s * 1.8, 1);
          this.fxGroup.add(sp);
          this.effects.push({
            type: 'smoke',
            mesh: sp,
            vel: new THREE.Vector3((Math.random() - 0.5) * 1.8, 4.2 + s * 0.85, (Math.random() - 0.5) * 1.8),
            startScale: 14 + s * 1.8,
            endScale: 34 + s * 3.0,
            life: 10.5,
            maxLife: 10.5
          });
        }
        // Billowing glowing mushroom cap ring
        for (let c = 0; c < 10; c++) {
          const ang = (c / 10) * Math.PI * 2;
          const capMat = new THREE.SpriteMaterial({
            map: this.assets.smokeTex,
            color: 0xffffff,
            transparent: true,
            opacity: 0.9,
            depthWrite: false
          });
          const sp = new THREE.Sprite(capMat);
          sp.position.set(pos.x + Math.cos(ang) * 11, pos.y + 18, pos.z + Math.sin(ang) * 11);
          sp.scale.set(22, 22, 1);
          this.fxGroup.add(sp);
          this.effects.push({
            type: 'smoke',
            mesh: sp,
            vel: new THREE.Vector3(Math.cos(ang) * 3.8, 5.2 + Math.random() * 1.5, Math.sin(ang) * 3.8),
            startScale: 22,
            endScale: 52,
            life: 11.5,
            maxLife: 11.5
          });
        }
      }
    }

    const craterY = wpn.isAirburst ? this._getGroundHeight(pos.x, pos.z) : pos.y;
    const craterMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: wpn.isAirburst ? 0.55 : 0.92,
      depthWrite: false
    });
    const crater = new THREE.Mesh(this.assets.geo.crater, craterMat);
    crater.position.set(pos.x, craterY + 0.12, pos.z);
    crater.scale.setScalar(wpn.isNuke ? 34 : wpn.radius * (wpn.isAirburst ? 0.52 : 0.42));
    this.fxGroup.add(crater);
    this.craters.push({ mesh: crater, age: 0, maxAge: wpn.isNuke ? 36 : (wpn.id === 0 ? 20 : 11) });
    if (this.craters.length > 36) {
      const old = this.craters.shift();
      this.fxGroup.remove(old.mesh);
    }

    const puffs = wpn.isNuke ? 12 : (wpn.id === 0 ? 8 : (wpn.id === 1 ? 4 : 2));
    for (let i = 0; i < puffs; i++) {
      this._spawnSmokePuff(
        pos.x + (Math.random() - 0.5) * wpn.radius * 0.55,
        pos.y + 0.6 + Math.random() * (wpn.isNuke ? 5.5 : 1.6),
        pos.z + (Math.random() - 0.5) * wpn.radius * 0.55,
        wpn.radius * (0.28 + Math.random() * 0.25),
        wpn.isNuke ? 11.0 : (wpn.id === 0 ? 6.5 : 3.2)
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
        const airH = wpn.isAirburst ? Math.max(0, pos.y - e.pos.y) : 0;
        const heightMult = wpn.isAirburst ? THREE.MathUtils.clamp(1.08 - airH / 34, 0.35, 1.08) : 1.0;
        const falloff = (1 - (d / wpn.radius) * 0.72) * heightMult;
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
        // Post-death vehicle wreck physics: subsequent blasts flip & toss dead trucks (bonus awarded once per wreck!)
        const launched = this._applyBlastToVehicle(v, pos, wpn, false);
        if (launched && !v.wreckLaunchAwarded) {
          v.wreckLaunchAwarded = true;
          this.arcade.awardBonus(v.pos, 'WRECK LAUNCH!', 75, 1);
        }
        continue;
      }
      if (d < wpn.radius + 3.2) {
        const falloff = 1 - (d / (wpn.radius + 3.2)) * 0.65;
        v.hp -= wpn.damage * falloff * (wpn.vehDamageMult || 1.0);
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
    const friendlyLethalR = wpn.isNuke ? wpn.radius * 0.35 : (wpn.isSwarm ? wpn.radius * 0.55 : wpn.radius * 0.85);
    for (const f of this.friendlies) {
      if (f.boarded) continue;
      const d = Math.hypot(f.pos.x - pos.x, f.pos.z - pos.z);
      if (!f.alive) {
        if (d < wpn.radius * 1.35) {
          this._applyRagdollImpulse(f, pos, wpn.damage * 0.6, false);
        }
        continue;
      }
      if (d < friendlyLethalR) {
        hitFriendly = true;
        const dmg = wpn.damage * 0.45;
        f.hp -= dmg;
        if (f.hp <= 0) {
          this._killSoldier(f, pos, dmg);
          this._updateSquadHUD();
          this._endMission(false, `Blue-on-blue incident! ${f.callsign} was neutralized by ${wpn.isDrone ? 'friendly drone strike' : 'friendly gunship fire'}.`);
          return;
        }
      }
    }

    // Structural blast damage against buildings, compound walls & parked props
    let buildingsDestroyedThisShot = 0;
    const structMult = wpn.structMult !== undefined
      ? wpn.structMult
      : (wpn.isNuke ? 2.6 : (wpn.id === 0 ? 1.18 : (wpn.id === 1 ? 0.85 : 0.25)));
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (b.destroyed) continue;
      const broad = wpn.radius + b.radius + 2.5;
      const bdx = b.x - pos.x;
      const bdz = b.z - pos.z;
      if (bdx * bdx + bdz * bdz > broad * broad) continue;

      const edgeDist = this._distanceToBuilding(pos.x, pos.z, b);
      if (edgeDist < wpn.radius + 2.0) {
        const falloff = Math.max(0.22, 1 - (edgeDist / (wpn.radius + 2.0)) * 0.72);
        const structDmg = wpn.damage * falloff * structMult;
        if (this._damageBuilding(b, structDmg, pos, wpn)) {
          buildingsDestroyedThisShot++;
        }
      }
    }
    if (buildingsDestroyedThisShot > 0) {
      if (typeof this.audio.playBuildingCollapse === 'function') {
        this.audio.playBuildingCollapse();
      }
      if (this.arcade.enabled && !wpn.isNuke) {
        if (buildingsDestroyedThisShot === 1) {
          this.arcade.awardBonus(pos, 'BUILDING DEMOLISHED!', 250, 2);
        } else {
          this.arcade.awardBonus(pos, `DEMOLITION x${buildingsDestroyedThisShot}!`, 250 * buildingsDestroyedThisShot, 3);
        }
      }
    }

    // Physical fear/panic evaluation for surviving NPCs on both sides
    this._applyThreatStimulus(pos, wpn.radius, wpn.damage, true);

    if (wpn.isNuke && !hitFriendly) {
      this.arcade.awardBonus(pos, 'TACTICAL NUKE DETONATED!', 400, 3);
      this._addRadio('ALPHA 1-1', 'WHOA! Shielding NVGs — massive flash on the horizon! Entire sector leveled!');
    }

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
      const prevX = p.pos.x, prevY = p.pos.y, prevZ = p.pos.z;
      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);

      // Direct mid-air or ground hit detection against shootable Arcade power-up crates
      if (this.arcade.enabled && this.powerups.length > 0) {
        let hitPowerup = null;
        const segX = p.pos.x - prevX, segY = p.pos.y - prevY, segZ = p.pos.z - prevZ;
        const segLenSq = segX * segX + segY * segY + segZ * segZ;
        for (let k = this.powerups.length - 1; k >= 0; k--) {
          const pu = this.powerups[k];
          const cx = pu.pos.x, cy = pu.pos.y + 2.2, cz = pu.pos.z;
          let t = 0;
          if (segLenSq > 1e-6) {
            t = THREE.MathUtils.clamp(((cx - prevX) * segX + (cy - prevY) * segY + (cz - prevZ) * segZ) / segLenSq, 0, 1);
          }
          const dx = cx - (prevX + segX * t);
          const dy = cy - (prevY + segY * t);
          const dz = cz - (prevZ + segZ * t);
          if (dx * dx + dy * dy + dz * dz <= 4.4 * 4.4) {
            hitPowerup = pu;
            break;
          }
        }
        if (hitPowerup) {
          const impactPos = hitPowerup.pos.clone();
          this._collectArcadePowerup(hitPowerup);
          this.fxGroup.remove(p.mesh);
          this.projectiles.splice(i, 1);
          this._triggerExplosion(impactPos, p.weapon);
          continue;
        }
      }

      // Direct mid-air skeet-shoot hit detection against flying ragdolls in Arcade Mode!
      if (this.arcade.enabled) {
        let hitAirCorpse = null;
        const segX = p.pos.x - prevX, segY = p.pos.y - prevY, segZ = p.pos.z - prevZ;
        const segLenSq = segX * segX + segY * segY + segZ * segZ;
        for (let k = 0; k < this.enemies.length; k++) {
          const e = this.enemies[k];
          if (e.alive || !e.ragdoll || !e.ragdoll.flight || !e.ragdoll.flight.active || e.ragdoll.flight.committing || e.ragdoll.flight.spent || e.ragdoll.flight.touchedGround) continue;
          const alt = e.pos.y - this._getGroundHeight(e.pos.x, e.pos.z);
          if (alt < 0.75) continue;
          let t = 0;
          if (segLenSq > 1e-6) {
            t = THREE.MathUtils.clamp(((e.pos.x - prevX) * segX + (e.pos.y - prevY) * segY + (e.pos.z - prevZ) * segZ) / segLenSq, 0, 1);
          }
          const dx = e.pos.x - (prevX + segX * t);
          const dy = e.pos.y - (prevY + segY * t);
          const dz = e.pos.z - (prevZ + segZ * t);
          if (dx * dx + dy * dy + dz * dz <= 3.0 * 3.0) {
            hitAirCorpse = e;
            break;
          }
        }
        if (hitAirCorpse) {
          const impactPos = hitAirCorpse.pos.clone();
          this.fxGroup.remove(p.mesh);
          this.projectiles.splice(i, 1);
          this._triggerExplosion(impactPos, p.weapon);
          continue;
        }
      }

      const gy = getTerrainHeight(p.pos.x, p.pos.z);
      let hitBuilding = false;
      for (let bIdx = 0; bIdx < this.buildings.length; bIdx++) {
        const b = this.buildings[bIdx];
        if (b.destroyed) continue;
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
    if (this.sandboxMode) {
      if (phaseEl) phaseEl.textContent = 'SANDBOX MODE — UNLIMITED FREE FIRE';
      if (detailEl) detailEl.textContent = 'Toggle power-ups on the right panel • Infinite ammo & endless waves';
      return;
    }
    if (this.endlessMode) {
      if (phaseEl) phaseEl.textContent = 'ENDLESS OVERWATCH — FREE FIRE ZONE';
      if (detailEl) detailEl.textContent = 'Eliminate incoming hostile squads and technical convoys';
      return;
    }
    if (this.phase === 1) {
      if (phaseEl) phaseEl.textContent = 'PHASE 1/3 — ADVANCE TO CROSSROADS';
      if (detailEl) detailEl.textContent = 'Escort Alpha Team (blinking IR strobes) to Objective Alpha';
    } else if (this.phase === 2) {
      if (phaseEl) phaseEl.textContent = 'PHASE 2/3 — SECURE COMPOUND BRAVO';
      if (detailEl) detailEl.textContent = 'Clear hostiles & vehicles blocking Alpha Team’s advance';
    } else {
      if (phaseEl) phaseEl.textContent = 'PHASE 3/3 — EXTRACTION LZ';
      if (detailEl) detailEl.textContent = 'Defend Alpha Team until Dustoff 2-1 completes pickup';
    }
  }

  _updateSquadHUD() {
    const el = document.getElementById('hud-squad-count');
    if (!el) return;
    if (this.sandboxMode) {
      el.textContent = 'SANDBOX';
      return;
    }
    const ok = this.friendlies.filter((f) => f.alive).length;
    el.textContent = `${ok}/4 OK`;
  }

  _updateStatsHUD() {
    document.getElementById('hud-kills').textContent = String(this.stats.kills);
    document.getElementById('hud-veh-kills').textContent = String(this.stats.vehKills);
  }

  _updateHUD() {
    document.getElementById('hud-polarity').textContent = this.isBlackHot ? 'FLIR: BHOT' : 'FLIR: WHOT';
    document.getElementById('hud-zoom').textContent = `FOV ${Math.round(this.currentFov)}°`;

    const { mLat, mLon } = RealWorldMapLoader.metersPerDeg(activeMap.lat);
    const curLat = activeMap.lat - this.aimTarget.z / mLat;
    const curLon = activeMap.lon + this.aimTarget.x / mLon;
    document.getElementById('hud-coords').textContent = `${formatDMS(curLat, true)} ${formatDMS(curLon, false)}`;

    const asl = Math.round(activeMap.baseAltM + this.camera.position.y);
    const slant = Math.round(this.camera.position.distanceTo(this.aimTarget));
    document.getElementById('hud-alt').textContent = `ALT ${asl}m`;
    document.getElementById('hud-slant').textContent = `RNG ${slant}m`;

    const overdrive = this.arcade.hasNoCooldown();
    const infAmmo = this.arcade.hasInfiniteAmmo();

    if (this.fpvMode) {
      for (let i = 0; i < FPV_DRONES.length; i++) {
        const dSpec = FPV_DRONES[i];
        const metaEl = document.getElementById(`fpv-meta-${i}`);
        const barEl = document.getElementById(`fpv-bar-${i}`);
        const cd = this.fpvCooldowns[i] || 0;
        if (metaEl) {
          if (this.fpvActive && this.fpvActive.spec.id === i) {
            metaEl.textContent = 'IN FLIGHT';
          } else if (cd > 0.08) {
            metaEl.textContent = `PREP ${cd.toFixed(1)}s`;
          } else {
            metaEl.textContent = dSpec.isBomber
              ? `${dSpec.ammo}x MORTARS • READY`
              : (dSpec.isAirburst ? 'ANTI-INFANTRY • READY' : 'ANTI-ARMOR • READY');
          }
        }
        if (barEl) {
          const pct = cd > 0 ? Math.max(0, 1 - cd / Math.max(0.1, dSpec.cooldown)) * 100 : 100;
          barEl.style.width = `${Math.round(pct)}%`;
        }
      }
      if (this.fpvActive) {
        this._updateFpvOsdDOM();
      }
    } else {
      for (let i = 0; i < WEAPONS.length; i++) {
        const w = WEAPONS[i];
        const metaEl = document.getElementById(`wpn-meta-${i}`);
        const barEl = document.getElementById(`wpn-bar-${i}`);
        const cd = this.weaponCooldowns[i];

        if (i === 2) {
          // 25mm Gatling: barrel heat gauge
          if (metaEl) {
            if (overdrive || infAmmo) metaEl.textContent = 'OVERDRIVE • COOL';
            else if (this.gatlingOverheated) metaEl.textContent = `OVERHEAT ${Math.round(this.gatlingHeat * 100)}%`;
            else if (this.gatlingHeat > 0.08) metaEl.textContent = `HEAT ${Math.round(this.gatlingHeat * 100)}%`;
            else metaEl.textContent = 'READY • COOL';
          }
          if (barEl) {
            const heatPct = (overdrive || infAmmo) ? 100 : Math.round((1 - this.gatlingHeat) * 100);
            barEl.style.width = `${heatPct}%`;
            barEl.style.background = this.gatlingOverheated ? '#ff6b6b' : (this.gatlingHeat > 0.7 ? '#ffd166' : '#6ee7b7');
          }
        } else if (i === 3) {
          // Slot 4: AGM-176 Missile Swarm
          const maxCd = overdrive ? w.overdriveCooldown : (infAmmo ? (w.infAmmoCooldown || 0.65) : w.cooldown);
          const stockStr = infAmmo ? '∞ AMMO' : `${this.arcade.swarms} / ${this.arcade.maxSwarms}`;
          if (metaEl) {
            metaEl.textContent = cd > 0.08 ? `${stockStr} • ${cd.toFixed(1)}s` : (this.arcade.hasSwarm() ? `${stockStr} • ARMED` : stockStr);
          }
          if (barEl) {
            const pct = !this.arcade.hasSwarm() ? 0 : (cd > 0 ? Math.max(0, 1 - cd / maxCd) * 100 : 100);
            barEl.style.width = `${Math.round(pct)}%`;
          }
        } else if (i === 4) {
          // Slot 5: B61 Tactical Nuke
          const maxCd = overdrive ? w.overdriveCooldown : (infAmmo ? (w.infAmmoCooldown || 1.15) : w.cooldown);
          const stockStr = infAmmo ? '∞ AMMO' : `${this.arcade.nukes} / ${this.arcade.maxNukes}`;
          if (metaEl) {
            metaEl.textContent = cd > 0.08 ? `${stockStr} • ${cd.toFixed(1)}s` : (this.arcade.hasNuke() ? `${stockStr} • ARMED` : stockStr);
          }
          if (barEl) {
            const pct = !this.arcade.hasNuke() ? 0 : (cd > 0 ? Math.max(0, 1 - cd / maxCd) * 100 : 100);
            barEl.style.width = `${Math.round(pct)}%`;
          }
        } else {
          // 105mm / 40mm
          const maxCd = overdrive ? w.overdriveCooldown : w.cooldown;
          if (metaEl) {
            if (cd > 0.12 && !overdrive) metaEl.textContent = `RELOAD ${cd.toFixed(1)}s`;
            else if (overdrive) metaEl.textContent = 'RAPID READY';
            else metaEl.textContent = 'READY';
          }
          if (barEl) {
            const pct = cd > 0 ? Math.max(0, 1 - cd / maxCd) * 100 : 100;
            barEl.style.width = `${Math.round(pct)}%`;
            barEl.style.background = cd > 0.12 && !overdrive ? '#ffd166' : '#6ee7b7';
          }
        }
      }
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

    let hdgRad = 0;
    if (this.fpvActive) {
      hdgRad = -this.fpvActive.yaw;
    } else {
      const dir = this.aimTarget.clone().sub(this.camera.position);
      hdgRad = Math.atan2(dir.x, -dir.z);
    }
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

    if (this.fpvMode) {
      if (this.fpvSignalLostTimer > 0) return;
      if (this.fpvActive) {
        this._drawFpvFlightReticle(ctx, w, h, cx, cy);
        return;
      }
      this._drawFpvOverwatchReticle(ctx, w, h, cx, cy, fg, dim);
      return;
    }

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
    } else if (this.weaponIdx === 3) {
      // Slot 4: AGM-176 Missile Swarm multi-target lock-on reticle!
      ctx.save();
      const sCol = this.isBlackHot ? 'rgba(88,28,135,0.92)' : 'rgba(192,132,252,0.95)';
      ctx.strokeStyle = sCol;
      ctx.fillStyle = sCol;
      ctx.lineWidth = 1.8;

      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(cx, cy, 62, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.beginPath();
      ctx.moveTo(cx - 88, cy); ctx.lineTo(cx - 20, cy);
      ctx.moveTo(cx + 20, cy); ctx.lineTo(cx + 88, cy);
      ctx.moveTo(cx, cy - 82); ctx.lineTo(cx, cy - 20);
      ctx.moveTo(cx, cy + 20); ctx.lineTo(cx, cy + 82);
      ctx.stroke();

      // Project live multi-target lock brackets over up to 10 hostiles & hostile vehicles!
      const locks = this._getSwarmLockTargets(this.aimTarget.x, this.aimTarget.z, 10, 180);
      for (let li = 0; li < locks.length; li++) {
        const ref = locks[li].ref;
        const lp = new THREE.Vector3(ref.pos.x, ref.pos.y + 1.6, ref.pos.z).project(this.camera);
        if (lp.z >= 1) continue;
        const lx = (lp.x * 0.5 + 0.5) * w;
        const ly = (-lp.y * 0.5 + 0.5) * h;
        const box = locks[li].kind === 'vehicle' ? 14 : 9;
        ctx.strokeStyle = sCol;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(lx - box, ly - box, box * 2, box * 2);
        ctx.font = 'bold 9px "Share Tech Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`L${String(li + 1).padStart(2, '0')}`, lx, ly - box - 3);
      }

      const swarmStock = this.arcade.hasInfiniteAmmo() ? '∞' : `${this.arcade.swarms}/${this.arcade.maxSwarms}`;
      ctx.font = 'bold 11px "Share Tech Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`✦ SWARM POD [${swarmStock}] • ${locks.length} LOCKS`, cx, cy + 82);
      ctx.restore();
    } else if (this.weaponIdx === 4) {
      // Slot 5: B61 Tactical Nuke reticle: wide dashed blast zone + radiation hazard ticks
      ctx.save();
      ctx.strokeStyle = this.isBlackHot ? 'rgba(154,52,18,0.92)' : 'rgba(251,146,60,0.95)';
      ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = 2.0;
      ctx.setLineDash([10, 7]);
      ctx.beginPath();
      ctx.arc(cx, cy, 86, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.beginPath();
      ctx.arc(cx, cy, 24, 0, Math.PI * 2);
      ctx.stroke();

      // 3 radiation trefoil sectors at 120° intervals
      for (let k = 0; k < 3; k++) {
        const a0 = k * ((Math.PI * 2) / 3) - Math.PI / 2 - 0.35;
        ctx.beginPath();
        ctx.arc(cx, cy, 18, a0, a0 + 0.7);
        ctx.lineTo(cx, cy);
        ctx.closePath();
        ctx.globalAlpha = 0.28;
        ctx.fill();
        ctx.globalAlpha = 1.0;
      }

      ctx.beginPath();
      ctx.moveTo(cx - 118, cy); ctx.lineTo(cx - 28, cy);
      ctx.moveTo(cx + 28, cy); ctx.lineTo(cx + 118, cy);
      ctx.moveTo(cx, cy - 110); ctx.lineTo(cx, cy - 28);
      ctx.moveTo(cx, cy + 28); ctx.lineTo(cx, cy + 110);
      ctx.stroke();

      const nukeStock = this.arcade.hasInfiniteAmmo() ? '∞' : `${this.arcade.nukes}/${this.arcade.maxNukes}`;
      ctx.font = 'bold 11px "Share Tech Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`☢ B61 ARMED [${nukeStock}]`, cx, cy + 104);
      ctx.restore();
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

    // Active Arcade Power-Up reticle indicators (stackable!)
    if (this.arcade.hasZeroSpread()) {
      ctx.save();
      ctx.strokeStyle = this.isBlackHot ? 'rgba(14,116,144,0.92)' : 'rgba(103,232,249,0.95)';
      ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 8); ctx.lineTo(cx + 8, cy); ctx.lineTo(cx, cy + 8); ctx.lineTo(cx - 8, cy);
      ctx.closePath();
      ctx.stroke();
      ctx.font = 'bold 10px "Share Tech Mono", monospace';
      ctx.textAlign = 'left';
      const tStr = this.arcade.zeroSpreadTimer > 0 ? `${this.arcade.zeroSpreadTimer.toFixed(1)}s` : '∞';
      ctx.fillText(`◎ 0° LOCK ${tStr}`, cx + 66, cy - 14);
      ctx.restore();
    }
    if (this.arcade.hasNoCooldown()) {
      ctx.save();
      ctx.strokeStyle = this.isBlackHot ? 'rgba(161,98,7,0.92)' : 'rgba(253,224,71,0.95)';
      ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = 1.6;
      const pR = 40 + Math.sin(this.elapsed * 14) * 2.5;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.arc(cx, cy, pR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = 'bold 10px "Share Tech Mono", monospace';
      ctx.textAlign = 'left';
      const effOver = Math.max(this.arcade.noCooldownTimer, this.arcade.zeroSpreadTimer);
      const tStr = effOver > 0 ? `${effOver.toFixed(1)}s` : '∞';
      ctx.fillText(`⚡ OVERDRIVE ${tStr}`, cx + 66, cy + 2);
      ctx.restore();
    }
    if (this.arcade.hasInfiniteAmmo()) {
      ctx.save();
      ctx.strokeStyle = this.isBlackHot ? 'rgba(21,128,61,0.92)' : 'rgba(74,222,128,0.95)';
      ctx.fillStyle = ctx.strokeStyle;
      ctx.font = 'bold 10px "Share Tech Mono", monospace';
      ctx.textAlign = 'left';
      const tStr = this.arcade.infiniteAmmoTimer > 0 ? `${this.arcade.infiniteAmmoTimer.toFixed(1)}s` : '∞';
      ctx.fillText(`∞ INF AMMO ${tStr}`, cx + 66, cy + 18);
      ctx.restore();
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

    // Shootable Arcade Power-Up 2D HUD target brackets (easy to spot & snipe through FLIR!)
    if (this.arcade.enabled && this.powerups.length > 0) {
      for (const pu of this.powerups) {
        const p3 = new THREE.Vector3(pu.pos.x, pu.pos.y + 2.4, pu.pos.z).project(this.camera);
        if (p3.z >= 1) continue;
        const sx = (p3.x * 0.5 + 0.5) * w;
        const sy = (-p3.y * 0.5 + 0.5) * h;
        const col = this.isBlackHot ? '#142018' : pu.color;
        const pulse = 1 + 0.14 * Math.sin(this.elapsed * 7 + pu.swayPhase);
        const br = 14 * pulse;

        ctx.save();
        ctx.strokeStyle = col;
        ctx.fillStyle = col;
        ctx.lineWidth = 1.8;
        // Corner target brackets
        const k = 6;
        ctx.beginPath();
        ctx.moveTo(sx - br, sy - br + k); ctx.lineTo(sx - br, sy - br); ctx.lineTo(sx - br + k, sy - br);
        ctx.moveTo(sx + br - k, sy - br); ctx.lineTo(sx + br, sy - br); ctx.lineTo(sx + br, sy - br + k);
        ctx.moveTo(sx - br, sy + br - k); ctx.lineTo(sx - br, sy + br); ctx.lineTo(sx - br + k, sy + br);
        ctx.moveTo(sx + br - k, sy + br); ctx.lineTo(sx + br, sy + br); ctx.lineTo(sx + br, sy + br - k);
        ctx.stroke();

        ctx.font = 'bold 11px "Share Tech Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(0,0,0,0.72)';
        ctx.fillText(pu.label, sx + 1, sy - br - 6);
        ctx.fillStyle = col;
        ctx.fillText(pu.label, sx, sy - br - 7);

        if (pu.state === 'FALLING') {
          ctx.font = '10px "Share Tech Mono", monospace';
          ctx.fillText('DROP — SHOOT!', sx, sy + br + 12);
        } else {
          const remPct = Math.max(0, 1 - pu.groundAge / pu.maxGroundAge);
          ctx.fillStyle = 'rgba(0,0,0,0.55)';
          ctx.fillRect(sx - 16, sy + br + 5, 32, 3);
          ctx.fillStyle = col;
          ctx.fillRect(sx - 16, sy + br + 5, 32 * remPct, 3);
        }
        ctx.restore();
      }
    }

    // Live Ballistic Arc Corpse Launch Counters + Commit Flash Burst (Arcade Mode)
    if (this.arcade.enabled) {
      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        if (e.alive || !e.ragdoll || !e.ragdoll.flight || !e.ragdoll.flight.active) continue;
        const f = e.ragdoll.flight;
        const p3 = new THREE.Vector3(e.pos.x, e.pos.y + 1.4, e.pos.z).project(this.camera);
        if (p3.z >= 1) continue;
        const sx = (p3.x * 0.5 + 0.5) * w;
        const sy = (-p3.y * 0.5 + 0.5) * h;

        ctx.save();
        if (!f.committing) {
          // Live tracking counter following the flying corpse along its arc
          const effCombo = Math.max(f.bestAirCombo || 1, f.airCombo || 1);
          const livePts = this.arcade.computeLaunchArcPoints(Math.max(0.1, f.arcDist), effCombo, f.mult || 1);
          const airMult = this.arcade.getAirComboMultiplier(effCombo);
          const tagY = sy - 34;
          const col = this.isBlackHot ? '#142018' : (effCombo >= 3 ? '#f97316' : (effCombo === 2 ? '#fb923c' : '#fde047'));

          ctx.strokeStyle = col;
          ctx.lineWidth = 1.4;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(sx, sy - 4);
          ctx.lineTo(sx, tagY + 14);
          ctx.stroke();
          ctx.setLineDash([]);

          // Target diamond on flying corpse
          ctx.beginPath();
          ctx.moveTo(sx, sy - 7); ctx.lineTo(sx + 7, sy); ctx.lineTo(sx, sy + 7); ctx.lineTo(sx - 7, sy);
          ctx.closePath();
          ctx.stroke();

          const hdr = effCombo >= 2
            ? `▲ AIR COMBO x${effCombo} (x${airMult.toFixed(2)}) • ${f.arcDist.toFixed(1)}M`
            : `▲ ARC ${f.arcDist.toFixed(1)}M`;
          const ptsTxt = `+${livePts.toLocaleString()} PTS`;
          const boxW = effCombo >= 2 ? 196 : 136;

          ctx.fillStyle = 'rgba(8,14,10,0.80)';
          ctx.fillRect(sx - boxW * 0.5, tagY - 16, boxW, 30);
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.4;
          ctx.strokeRect(sx - boxW * 0.5, tagY - 16, boxW, 30);

          ctx.textAlign = 'center';
          ctx.font = 'bold 10px "Share Tech Mono", monospace';
          ctx.fillStyle = col;
          ctx.fillText(hdr, sx, tagY - 4);
          ctx.font = 'bold 12px "Share Tech Mono", monospace';
          ctx.fillStyle = this.isBlackHot ? '#0a140e' : '#ffffff';
          ctx.fillText(ptsTxt, sx, tagY + 10);
        } else {
          // Score lock-in flash burst right after corpse stops moving!
          const prog = 1 - Math.max(0, f.commitTimer / f.commitMax);
          const flashPhase = Math.max(0, 1 - prog / 0.30);
          const fadeOut = prog > 0.65 ? Math.max(0, 1 - (prog - 0.65) / 0.35) : 1;
          const riseY = sy - 26 - prog * 40;

          // Expanding bright lock-in ring
          if (prog < 0.55) {
            const ringR = 10 + (prog / 0.55) * 44;
            ctx.globalAlpha = (1 - prog / 0.55) * 0.92;
            ctx.strokeStyle = flashPhase > 0.3 ? '#ffffff' : '#fde047';
            ctx.lineWidth = 2.8;
            ctx.beginPath();
            ctx.arc(sx, sy, ringR, 0, Math.PI * 2);
            ctx.stroke();
          }

          ctx.globalAlpha = fadeOut;
          const popScale = 1 + flashPhase * 0.30;
          ctx.translate(sx, riseY);
          ctx.scale(popScale, popScale);

          const boxW = f.finalAirCombo >= 2 ? 178 : 148;
          ctx.fillStyle = flashPhase > 0.35 ? 'rgba(255,255,255,0.94)' : 'rgba(14,22,16,0.88)';
          ctx.fillRect(-boxW * 0.5, -19, boxW, 34);
          ctx.strokeStyle = flashPhase > 0.35 ? '#ffffff' : (f.finalAirCombo >= 2 ? '#fb923c' : '#fde047');
          ctx.lineWidth = 2.0;
          ctx.strokeRect(-boxW * 0.5, -19, boxW, 34);

          ctx.textAlign = 'center';
          ctx.font = 'bold 13px "Share Tech Mono", monospace';
          ctx.fillStyle = flashPhase > 0.35 ? '#0b100d' : '#fde047';
          ctx.fillText(`+${f.finalPts.toLocaleString()} PTS`, 0, -4);
          ctx.font = 'bold 10px "Share Tech Mono", monospace';
          ctx.fillStyle = flashPhase > 0.35 ? '#1b2820' : '#a7f3d0';
          const airMult = this.arcade.getAirComboMultiplier(f.finalAirCombo || 1);
          const sub = f.finalAirCombo >= 2
            ? `AIR COMBO x${f.finalAirCombo} (x${airMult.toFixed(2)}) • ${f.finalDist.toFixed(1)}M`
            : `${f.finalDist.toFixed(1)}M LAUNCH ARC`;
          ctx.fillText(sub, 0, 10);
        }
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
    if (!this.viewport || typeof this.viewport.requestPointerLock !== 'function') return;
    if (document.pointerLockElement === this.viewport) return;
    try {
      const res = this.viewport.requestPointerLock();
      if (res && typeof res.catch === 'function') {
        // Ignore transient SecurityError (e.g. outside a user gesture or right after Esc);
        // never permanently disable pointer lock so the next click always re-locks cleanly.
        res.catch(() => {});
      }
    } catch (err) {
      // Ignore transient rejection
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

  _hideAllModals() {
    const ids = [
      'modal-main-menu',
      'modal-mode-select',
      'modal-level-select',
      'modal-settings',
      'modal-pause',
      'modal-gameover',
      'modal-leaderboard',
      'inspector-hud'
    ];
    for (let i = 0; i < ids.length; i++) {
      document.getElementById(ids[i])?.classList.add('hidden-ui');
    }
  }

  _syncMainMenuAuthUI() {
    if (typeof document === 'undefined') return;
    const signedIn = this.leaderboard.isSignedIn();
    document.getElementById('menu-google-signed-out')?.classList.toggle('hidden-ui', signedIn);
    document.getElementById('menu-google-signed-in')?.classList.toggle('hidden-ui', !signedIn);

    if (signedIn && this.leaderboard.user) {
      const nameEl = document.getElementById('menu-user-name');
      const avEl = document.getElementById('menu-user-avatar');
      if (nameEl) nameEl.textContent = this.leaderboard.user.name;
      if (avEl) {
        if (this.leaderboard.user.picture) {
          avEl.src = this.leaderboard.user.picture;
          avEl.classList.remove('hidden-ui');
        } else {
          avEl.classList.add('hidden-ui');
        }
      }
    } else {
      const slot = document.getElementById('menu-google-btn-slot');
      if (slot && this.leaderboard.isGoogleAuthConfigured() && slot.children.length === 0) {
        this.leaderboard.renderGoogleSignInButton(slot, () => {
          this._syncMainMenuAuthUI();
          this._renderLeaderboardModal();
        });
      }
    }
  }

  _openMainMenu() {
    this._cleanupCutscene();
    this._cleanupFpvFlight(false);
    this.fpvMode = false;
    this.victoryLeaderboardOpen = false;
    this.isFiring = false;
    this.sandboxMode = false;
    this.endlessMode = false;
    this.arcade.setSandboxMode(false);
    this._exitPointerLock();
    this._clearReticle();
    this.state = 'MAIN_MENU';

    this._hideAllModals();
    document.getElementById('hud')?.classList.add('hidden-ui');
    document.getElementById('touch-controls')?.classList.add('hidden-ui');
    document.getElementById('danger-banner')?.classList.add('hidden-ui');
    document.getElementById('sandbox-panel')?.classList.add('hidden-ui');
    document.getElementById('modal-main-menu')?.classList.remove('hidden-ui');
    this._syncFpvModeUI();
    this._syncMainMenuAuthUI();
  }

  _openModeSelect() {
    this.audio.init();
    this.audio.playRelayClick();
    this.state = 'MODE_SELECT';
    this._hideAllModals();
    document.getElementById('modal-mode-select')?.classList.remove('hidden-ui');
  }

  _openLevelSelect(mode = this.selectedMode) {
    this.audio.init();
    this.audio.playRelayClick();
    this.selectedMode = mode;
    this.state = 'LEVEL_SELECT';
    this._hideAllModals();

    const stepEl = document.getElementById('level-select-step');
    const badgeEl = document.getElementById('level-mode-badge');
    const hintEl = document.getElementById('level-unlock-hint');
    if (stepEl) {
      stepEl.textContent = mode === 'SANDBOX' ? 'SANDBOX // SELECT OPERATION' : 'NEW GAME // STEP 2 OF 2';
    }
    if (badgeEl) {
      badgeEl.textContent = mode === 'SANDBOX'
        ? 'SANDBOX (ENDLESS + ∞)'
        : (mode === 'FPV_DRONE' ? 'FPV DRONE COMMAND' : mode);
      badgeEl.className = mode === 'ARCADE'
        ? 'px-2.5 py-1 rounded text-[11px] font-bold tracking-widest bg-amber-500/20 border border-amber-400/50 text-amber-200'
        : ((mode === 'SANDBOX' || mode === 'FPV_DRONE')
          ? 'px-2.5 py-1 rounded text-[11px] font-bold tracking-widest bg-cyan-500/20 border border-cyan-400/50 text-cyan-200'
          : 'px-2.5 py-1 rounded text-[11px] font-bold tracking-widest bg-emerald-500/20 border border-emerald-400/40 text-emerald-200');
    }
    if (hintEl) {
      hintEl.textContent = mode === 'SANDBOX'
        ? 'All operations unlocked in Sandbox'
        : `Unlocked ${this.unlockedLevelIdx + 1}/${CUSTOM_LEVELS.length} — beat each operation to unlock the next`;
    }

    this._renderLevelSelectGrid();
    document.getElementById('modal-level-select')?.classList.remove('hidden-ui');
  }

  _renderLevelSelectGrid() {
    const grid = document.getElementById('level-select-grid');
    if (!grid) return;
    grid.innerHTML = '';

    const isSandbox = this.selectedMode === 'SANDBOX';
    for (let i = 0; i < CUSTOM_LEVELS.length; i++) {
      const lvl = CUSTOM_LEVELS[i];
      const unlocked = isSandbox || i <= this.unlockedLevelIdx;
      const btn = document.createElement('button');
      btn.className = 'level-card';
      btn.disabled = !unlocked;
      btn.dataset.levelIdx = String(i);

      const diffColor =
        lvl.difficultyTag === 'EXTREME' ? 'text-red-300 border-red-400/40 bg-red-500/10' :
        lvl.difficultyTag === 'HARD' ? 'text-amber-300 border-amber-400/40 bg-amber-500/10' :
        lvl.difficultyTag === 'ELEVATED' ? 'text-cyan-200 border-cyan-400/40 bg-cyan-500/10' :
        'text-emerald-200 border-emerald-400/40 bg-emerald-500/10';

      btn.innerHTML = `
        <div class="flex items-center justify-between gap-2">
          <span class="text-[10px] tracking-[0.2em] opacity-70">OP 0${i + 1}</span>
          <span class="px-1.5 py-0.5 rounded border text-[10px] font-bold tracking-wider ${unlocked ? diffColor : 'text-white/50 border-white/20'}">
            ${unlocked ? lvl.difficultyTag : 'LOCKED'}
          </span>
        </div>
        <div class="text-base font-bold tracking-wider mt-1 ${unlocked ? 'text-white' : 'text-white/55'}">${lvl.name}</div>
        <div class="text-[11px] opacity-75 font-sans mt-1 leading-snug">
          ${unlocked ? lvl.subtitle : `Complete ${CUSTOM_LEVELS[i - 1].name} to unlock`}
        </div>
      `;

      if (unlocked) {
        btn.addEventListener('click', () => {
          this._deployLevel(i, this.selectedMode);
        });
      }
      grid.appendChild(btn);
    }
  }

  _openSettings() {
    this.audio.init();
    this.audio.playRelayClick();
    if (this.state !== 'SETTINGS') {
      this.prevStateBeforeSettings = this.state;
    }
    this.state = 'SETTINGS';
    this._hideAllModals();
    this._syncSettingsUI();
    document.getElementById('modal-settings')?.classList.remove('hidden-ui');
  }

  _closeSettings() {
    document.getElementById('modal-settings')?.classList.add('hidden-ui');
    if (this.prevStateBeforeSettings === 'PAUSED') {
      this.state = 'PAUSED';
      document.getElementById('modal-pause')?.classList.remove('hidden-ui');
    } else {
      this._openMainMenu();
    }
  }

  _syncSettingsUI() {
    const btnAudio = document.getElementById('btn-set-audio');
    if (btnAudio) btnAudio.textContent = this.audio.muted ? 'AUDIO: OFF' : 'AUDIO: ON';
    const hudAudio = document.getElementById('hud-audio-status');
    if (hudAudio) hudAudio.textContent = this.audio.muted ? 'AUDIO OFF' : 'AUDIO ON';
    const btnPol = document.getElementById('btn-set-polarity');
    if (btnPol) btnPol.textContent = this.isBlackHot ? 'BHOT (BLACK-HOT)' : 'WHOT (WHITE-HOT)';
    const csInput = document.getElementById('set-callsign-input');
    if (csInput) csInput.value = this.leaderboard.callsign;
    const ulEl = document.getElementById('set-unlock-status');
    if (ulEl) ulEl.textContent = `${this.unlockedLevelIdx + 1} / ${CUSTOM_LEVELS.length} Operations Unlocked`;
  }

  /* -------------------------------------------------------------------
     DEPLOYMENT & 3D AC-130 CLOUD-DESCENT INSERTION CUTSCENE
     ------------------------------------------------------------------- */
  _deployLevel(levelIdx, mode = this.selectedMode) {
    const lvl = CUSTOM_LEVELS[levelIdx] || CUSTOM_LEVELS[0];
    this.currentLevelIdx = levelIdx;
    this.selectedMode = mode;
    setActiveMap(lvl);
    this._deployCurrentMapWithCutscene(mode);
  }

  _deployCurrentMapWithCutscene(mode = this.selectedMode, skipFadeIn = false) {
    this.audio.init();
    this.audio.playRelayClick();
    this.victoryLeaderboardOpen = false;
    this.isFiring = false;
    this._clearReticle();
    // Acquire pointer lock immediately inside the user's level-select/restart click gesture
    // so the mouse is already cleanly locked inside the window as soon as combat starts!
    this._requestPointerLock();

    const fadeEl = document.getElementById('cutscene-fade');
    const runSetupAndCutscene = () => {
      this._hideAllModals();
      document.getElementById('hud')?.classList.add('hidden-ui');
      document.getElementById('touch-controls')?.classList.add('hidden-ui');
      document.getElementById('danger-banner')?.classList.add('hidden-ui');

      this._buildActiveWorld();
      this._resetMissionEntities();

      if (mode === 'SANDBOX') {
        this.sandboxMode = true;
        this.fpvMode = false;
        this.endlessMode = true;
        this.arcade.setSandboxMode(true);
        // Remove Alpha extraction progression pressure in Sandbox so player has open endless free-fire
        for (let i = 0; i < this.friendlies.length; i++) {
          this.entityGroup.remove(this.friendlies[i].model.root);
        }
        this.friendlies = [];
        this.spawnTimer = 1.2;
        this.vehicleTimer = 4.5;
        this.powerupTimer = 3.0;
        const bar = document.getElementById('hud-progress-bar');
        if (bar) bar.style.width = '100%';
      } else {
        this.sandboxMode = false;
        this.fpvMode = (mode === 'FPV_DRONE');
        this.endlessMode = false;
        this.arcade.setSandboxMode(false);
        this.arcade.setEnabled(mode === 'ARCADE');
      }

      document.getElementById('sandbox-panel')?.classList.toggle('hidden-ui', !this.sandboxMode);
      this._syncFpvModeUI();
      this._updateMissionHUD();
      this._updateSquadHUD();
      this._syncSandboxButtons();

      this._startInsertionCutscene();
      if (fadeEl) {
        setTimeout(() => fadeEl.classList.remove('blackout'), 90);
      }
    };

    if (fadeEl && !skipFadeIn) {
      fadeEl.classList.add('blackout');
      setTimeout(runSetupAndCutscene, 420);
    } else {
      runSetupAndCutscene();
    }
  }

  _startInsertionCutscene() {
    this._cleanupCutscene(true);
    this.state = 'CUTSCENE';

    const g = new THREE.Group();
    this.scene.add(g);
    this.cutsceneGroup = g;

    const ac130 = this.assets.createAC130Model();
    g.add(ac130.root);

    // Compute target operational orbit point where targeting camera starts
    const orbX = this.orbitCenter.x + Math.cos(this.orbitAngle) * this.orbitRadius;
    const orbZ = this.orbitCenter.z + Math.sin(this.orbitAngle) * this.orbitRadius;
    const baseY = getTerrainHeight(this.orbitCenter.x, this.orbitCenter.z) + this.orbitAltitude;
    const orbY = Math.max(baseY, getTerrainHeight(orbX, orbZ) + 55);

    // Orbit tangent direction (direction AC-130 flies along circular left-bank orbit)
    const tangent = new THREE.Vector3(-Math.sin(this.orbitAngle), 0, Math.cos(this.orbitAngle)).normalize();
    const radialOut = new THREE.Vector3(Math.cos(this.orbitAngle), 0, Math.sin(this.orbitAngle)).normalize();

    const endPos = new THREE.Vector3(orbX, orbY, orbZ);
    // Start 190m behind along approach & 128m higher (well above the cloud deck!)
    const startPos = endPos.clone()
      .addScaledVector(tangent, -190)
      .addScaledVector(radialOut, 34)
      .add(new THREE.Vector3(0, 128, 0));

    // Temporarily soften atmospheric fog during high-altitude cloud descent so the AO emerges clearly below the clouds
    if (this.scene && this.scene.fog) {
      this._savedFogDensity = this.scene.fog.density;
      this.scene.fog.density = 0.00078;
    }

    // Build layered 3D FLIR cloud deck between startPos and operational altitude
    const cloudY = orbY + 62;
    const cloudMat = new THREE.SpriteMaterial({
      map: this.assets.smokeTex,
      color: 0xa6a6a6,
      transparent: true,
      opacity: 0.56,
      depthWrite: false
    });
    const clouds = [];
    for (let i = 0; i < 64; i++) {
      const sp = new THREE.Sprite(cloudMat.clone());
      const frac = i / 64;
      const along = THREE.MathUtils.lerp(-240, 90, frac) + (Math.random() - 0.5) * 65;
      const across = (Math.random() - 0.5) * 240;
      const py = cloudY + (Math.random() - 0.5) * 26;
      const p = endPos.clone()
        .addScaledVector(tangent, along)
        .addScaledVector(radialOut, across);
      p.y = py;
      sp.position.copy(p);
      const sc = 52 + Math.random() * 68;
      sp.scale.set(sc * 1.48, sc * 0.72, 1);
      sp.material.opacity = 0.34 + Math.random() * 0.28;
      g.add(sp);
      clouds.push({ sprite: sp, baseOpacity: sp.material.opacity, drift: (Math.random() - 0.5) * 4.0 });
    }

    this.cutscene = {
      t: 0,
      duration: 4.5,
      ac130,
      clouds,
      startPos,
      endPos,
      tangent,
      radialOut,
      aimPoint: this.aimTarget.clone()
    };

    const csHud = document.getElementById('cutscene-hud');
    const csTitle = document.getElementById('cutscene-title');
    const csSub = document.getElementById('cutscene-sub');
    if (csTitle) csTitle.textContent = `${this.fpvMode ? 'FPV OVERWATCH 1-1' : 'SPECTRE 1-1'} // ${activeMap.name}`;
    if (csSub) csSub.textContent = this.fpvMode
      ? 'ESTABLISHING RECON ORBIT & FPV VIDEO UPLINK...'
      : 'DESCENDING THROUGH CLOUD DECK TO OPERATIONAL ORBIT...';
    if (csHud) csHud.classList.remove('hidden-ui');

    if (typeof this.audio.playCutsceneDescend === 'function') {
      this.audio.playCutsceneDescend();
    }
    this.camera.fov = 52;
    this.camera.updateProjectionMatrix();
    this._updateCutscene(0.001);
  }

  _updateCutscene(dt) {
    const cs = this.cutscene;
    if (!cs) {
      this._finishCutscene();
      return;
    }

    cs.t += dt;
    const u = Math.min(1, cs.t / cs.duration);

    // Smooth ease-in-out flight curve from above clouds down to operational orbit
    const flightU = Math.min(1, u / 0.76);
    const easeFlight = flightU < 0.5
      ? 2 * flightU * flightU
      : 1 - Math.pow(-2 * flightU + 2, 2) / 2;

    const acPos = cs.startPos.clone().lerp(cs.endPos, easeFlight);
    // Gentle curved bank as it settles into orbit
    acPos.addScaledVector(cs.radialOut, Math.sin(flightU * Math.PI) * 16);
    cs.ac130.root.position.copy(acPos);

    // Point AC-130 nose along velocity vector with subtle pitch-down & left bank
    const nextU = Math.min(1, flightU + 0.04);
    const nextEase = nextU < 0.5 ? 2 * nextU * nextU : 1 - Math.pow(-2 * nextU + 2, 2) / 2;
    const lookAhead = cs.startPos.clone().lerp(cs.endPos, nextEase);
    lookAhead.addScaledVector(cs.radialOut, Math.sin(nextU * Math.PI) * 16);
    if (lookAhead.distanceToSquared(acPos) < 0.01) {
      lookAhead.copy(acPos).addScaledVector(cs.tangent, 25);
    }
    cs.ac130.root.lookAt(lookAhead);
    // Bank right into the clockwise targeting pylon turn so starboard guns point down into the AO
    cs.ac130.root.rotateZ(0.16 + 0.18 * easeFlight);

    // Spin all 4 Hercules propellers & pulse wingtip IR strobes
    for (let i = 0; i < cs.ac130.props.length; i++) {
      cs.ac130.props[i].rotation.z += dt * 36;
    }
    const strobeOn = (this.elapsed % 0.85) < 0.11;
    for (let i = 0; i < cs.ac130.strobes.length; i++) {
      cs.ac130.strobes[i].material.opacity = strobeOn ? 0.95 : 0.15;
    }

    // Drift cloud deck & fade clouds out smoothly during final targeting transition
    const fadeOutClouds = u > 0.68 ? Math.max(0, 1 - (u - 0.68) / 0.28) : 1;
    for (let i = 0; i < cs.clouds.length; i++) {
      const c = cs.clouds[i];
      c.sprite.position.x += c.drift * dt;
      c.sprite.material.opacity = c.baseOpacity * fadeOutClouds;
    }

    // Dynamic cinematic wingman camera:
    // Sweeps along the starboard (inside-orbit) flank so the glowing gun suite & right-bank dive stay in view!
    const sweepU = Math.min(1, u / 0.68);
    const camAlong = THREE.MathUtils.lerp(18, -32, sweepU);
    const camOut = THREE.MathUtils.lerp(-34, -20, sweepU);
    const camUp = THREE.MathUtils.lerp(13, 7, sweepU);

    const chasePos = acPos.clone()
      .addScaledVector(cs.tangent, camAlong)
      .addScaledVector(cs.radialOut, camOut)
      .add(new THREE.Vector3(0, camUp, 0));
    const chaseLook = acPos.clone()
      .addScaledVector(cs.tangent, THREE.MathUtils.lerp(-4, 10, sweepU))
      .add(new THREE.Vector3(0, -2.5, 0));

    const targetFov = WEAPONS[this.weaponIdx].fov;
    if (u < 0.68) {
      this.camera.position.copy(chasePos);
      this.camera.lookAt(chaseLook);
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, 54, dt * 4);
      this.camera.updateProjectionMatrix();
    } else {
      const transU = Math.min(1, (u - 0.68) / 0.32);
      const smooth = transU * transU * (3 - 2 * transU);
      const finalCam = cs.endPos.clone();
      const finalLook = new THREE.Vector3(cs.aimPoint.x, cs.aimPoint.y + 1.2, cs.aimPoint.z);

      this.camera.position.lerpVectors(chasePos, finalCam, smooth);
      const curLook = chaseLook.clone().lerp(finalLook, smooth);
      this.camera.lookAt(curLook);
      this.camera.fov = THREE.MathUtils.lerp(54, targetFov, smooth);
      this.camera.updateProjectionMatrix();

      // Hide AC-130 hull right as camera enters the under-wing FLIR sensor pod
      cs.ac130.root.visible = smooth < 0.72;
      const csSub = document.getElementById('cutscene-sub');
      if (csSub && smooth > 0.25) {
        csSub.textContent = 'AN/AAQ-26 FLIR TARGETING OPTICS ONLINE — ACQUIRING AO...';
      }
    }

    if (u >= 1) {
      this._finishCutscene();
    }
  }

  _cleanupCutscene(keepBlackout = false) {
    if (this.cutsceneGroup) {
      this.scene.remove(this.cutsceneGroup);
      this.cutsceneGroup = null;
    }
    if (this._savedFogDensity !== undefined && this.scene && this.scene.fog) {
      this.scene.fog.density = this._savedFogDensity;
      this._savedFogDensity = undefined;
    }
    this.cutscene = null;
    document.getElementById('cutscene-hud')?.classList.add('hidden-ui');
    if (!keepBlackout) {
      document.getElementById('cutscene-fade')?.classList.remove('blackout');
    }
  }

  _finishCutscene() {
    this._cleanupCutscene();
    this.currentFov = WEAPONS[this.weaponIdx].fov;
    this.camera.fov = this.currentFov;
    this.camera.updateProjectionMatrix();
    this.calibFlicker = 0.85;
    this._startMission();
  }

  _startMission() {
    this.audio.init();
    this.state = 'PLAYING';
    this.lastMouseX = null;
    this.lastMouseY = null;
    this._hideAllModals();
    document.getElementById('hud')?.classList.remove('hidden-ui');
    document.getElementById('touch-controls')?.classList.remove('hidden-ui');
    document.getElementById('sandbox-panel')?.classList.toggle('hidden-ui', !this.sandboxMode);
    this._requestPointerLock();

    const radioLog = document.getElementById('radio-log');
    if (radioLog && radioLog.children.length === 0) {
      if (this.sandboxMode) {
        this._addRadio('OVERLORD', `Sandbox Overwatch live over ${activeMap.name}. Infinite ammo enabled — toggle any power-up at will.`);
      } else {
        this._addRadio('OVERLORD', `Spectre 1-1 on station over ${activeMap.name}. Weapons free on hostiles; protect Alpha's IR strobes.`);
      }
    }
  }

  _pauseMission() {
    if (this.state !== 'PLAYING') return;
    this.state = 'PAUSED';
    this.isFiring = false;
    this.fpvActionLatch = false;
    this.audio.stopFpvMotor();
    this._exitPointerLock();
    this._clearReticle();
    document.getElementById('btn-pause-end-endless')?.classList.toggle(
      'hidden-ui',
      !(this.endlessMode && !this.sandboxMode)
    );
    document.getElementById('pause-sandbox-box')?.classList.toggle('hidden-ui', !this.sandboxMode);
    if (this.sandboxMode) this._syncSandboxButtons();
    document.getElementById('modal-pause')?.classList.remove('hidden-ui');
  }

  _resumeMission() {
    if (this.state !== 'PAUSED') return;
    this.state = 'PLAYING';
    this.lastMouseX = null;
    this.lastMouseY = null;
    document.getElementById('modal-pause')?.classList.add('hidden-ui');
    if (this.fpvActive) {
      this.audio.startFpvMotor(this.fpvActive.spec.isBomber);
    }
    this._requestPointerLock();
  }

  _syncSandboxButtons() {
    const labels = {
      infiniteAmmo: '[Z] ∞ INF AMMO',
      zeroSpread: '[X] ◎ DEADEYE (0°)',
      noCooldown: '[C] ⚡ OVERDRIVE'
    };
    document.querySelectorAll('[data-sb-key]').forEach((btn) => {
      const key = btn.dataset.sbKey;
      if (!key) return;
      const on = !!this.arcade.sandboxToggles[key];
      const label = btn.dataset.sbLabel || labels[key] || key;
      btn.classList.toggle('sb-on', on);
      btn.innerHTML = `<span>${label}</span><span>${on ? 'ON' : 'OFF'}</span>`;
    });
  }

  _toggleSandboxPowerup(key) {
    if (!this.sandboxMode) return;
    const nextVal = !this.arcade.sandboxToggles[key];
    this.arcade.setSandboxToggle(key, nextVal);
    if (nextVal && (key === 'noCooldown' || key === 'zeroSpread' || key === 'infiniteAmmo')) {
      for (let i = 0; i < this.weaponCooldowns.length; i++) this.weaponCooldowns[i] = 0;
      this.gatlingOverheated = false;
      this.gatlingHeat = 0;
    }
    this.audio.playRelayClick();
    this._syncSandboxButtons();
    const names = { infiniteAmmo: 'INFINITE AMMO', zeroSpread: 'DEADEYE (0° SPREAD)', noCooldown: 'OVERDRIVE' };
    this._addRadio('SANDBOX', `${names[key] || key}: ${nextVal ? 'ON' : 'OFF'}`);
  }

  _sandboxSpawnWave() {
    if (!this.sandboxMode) return;
    this.audio.playRelayClick();
    this._spawnEdgeInfantrySquad(5, true);
    this._spawnVehicle(Math.random() < 0.5 ? 'technical' : 'cargo');
    this._addRadio('SANDBOX', 'Hostile wave & armored vehicle spawned!');
  }

  _sandboxSpawnCrate() {
    if (!this.sandboxMode) return;
    this.audio.playRelayClick();
    this._spawnArcadePowerup();
    this._addRadio('SANDBOX', 'Supply drop deployed into AO.');
  }

  _formatClock(sec) {
    const s = Math.max(0, Math.round(sec || 0));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  _buildRunSnapshot(victory = this.lastEndedVictory, runType = null) {
    const mode = this.fpvMode ? 'FPV_DRONE' : (this.arcade.enabled ? 'ARCADE' : 'REALISTIC');
    const effectiveRunType = runType || (this.endlessMode ? 'ENDLESS' : 'REGULATION');
    const timeSec = Math.max(1, Math.round(this.playTimeSec || 0));
    const baseScore = this.arcade.enabled
      ? this.arcade.score
      : (this.stats.kills * 100 + this.stats.vehKills * 250 + (victory ? 500 : 0));
    const scorePerMin = timeSec >= 5 ? Math.round(baseScore / (timeSec / 60)) : baseScore;
    return {
      player: this.leaderboard.getActivePlayerName(),
      runType: effectiveRunType,
      score: baseScore,
      scorePerMin,
      timeSec,
      kills: this.stats.kills,
      vehKills: this.stats.vehKills,
      bestStreak: this.arcade.bestStreak,
      bestLaunchM: this.arcade.bestLaunchM,
      mode,
      ao: activeMap.name,
      version: APP_VERSION,
      victory
    };
  }

  _getSubmittableSnapshotForBoard(board = this.lbBoard) {
    if (this.sandboxMode) return null;
    if (board === 'REGULATION') {
      return this.regulationSnapshot ? { ...this.regulationSnapshot, player: this.leaderboard.getActivePlayerName() } : null;
    }
    if (board === 'ENDLESS' && this.endlessMode) {
      return this._buildRunSnapshot(true, 'ENDLESS');
    }
    return null;
  }

  _endMission(victory, reason) {
    this.state = 'ENDED';
    this.lastEndedVictory = !!victory;
    this.isFiring = false;
    this._cleanupFpvFlight(false);
    this._exitPointerLock();
    this._clearReticle();

    document.getElementById('hud')?.classList.add('hidden-ui');
    document.getElementById('touch-controls')?.classList.add('hidden-ui');
    document.getElementById('danger-banner')?.classList.add('hidden-ui');

    const aliveSquad = this.friendlies.filter((f) => f.alive).length;
    const snap = this._buildRunSnapshot(victory, 'REGULATION');

    if (!victory) {
      // FAIL GAME OVER -> clean Restart or Main Menu screen
      this.victoryLeaderboardOpen = false;
      const reasonEl = document.getElementById('gameover-reason');
      if (reasonEl) reasonEl.textContent = reason;
      const kEl = document.getElementById('fail-stat-kills');
      const vEl = document.getElementById('fail-stat-veh');
      const sEl = document.getElementById('fail-stat-score');
      if (kEl) kEl.textContent = String(this.stats.kills);
      if (vEl) vEl.textContent = String(this.stats.vehKills);
      if (sEl) sEl.textContent = snap.score.toLocaleString();
      document.getElementById('modal-gameover')?.classList.remove('hidden-ui');
      return;
    }

    // VICTORY -> Unlock next custom level, save Regulation score, and show Leaderboard automatically!
    let unlockedNext = false;
    if (!this.sandboxMode && this.currentLevelIdx >= 0 && this.currentLevelIdx + 1 < CUSTOM_LEVELS.length) {
      if (this.currentLevelIdx + 1 > this.unlockedLevelIdx) {
        this._saveUnlockedLevelIdx(this.currentLevelIdx + 1);
        unlockedNext = true;
      }
    }

    this.regulationSnapshot = this.sandboxMode ? null : snap;
    let savedRank = null;
    if (!this.sandboxMode) {
      const saved = this.leaderboard.savePersonalScore(snap);
      savedRank = saved.rank;
    }

    this.victoryLeaderboardOpen = true;
    const vTag = document.getElementById('lb-victory-tag');
    const vTitle = document.getElementById('lb-victory-title');
    const vStats = document.getElementById('lb-victory-stats');
    const vNote = document.getElementById('lb-victory-save-note');
    const ulBadge = document.getElementById('lb-unlock-badge');
    const btnNext = document.getElementById('btn-win-next-level');
    const btnEndless = document.getElementById('btn-win-endless');

    if (vTag) vTag.textContent = 'MISSION ACCOMPLISHED // REGULATION SAVED';
    if (vTitle) vTitle.textContent = `${activeMap.name} CLEARED — ALPHA EXTRACTED`;
    if (vStats) {
      vStats.textContent = `SCORE: ${snap.score.toLocaleString()} • KIA: ${snap.kills} • VEH: ${snap.vehKills} • SQUAD: ${aliveSquad}/4 • TIME: ${this._formatClock(snap.timeSec)}`;
    }
    if (ulBadge) {
      ulBadge.classList.toggle('hidden-ui', !unlockedNext);
      if (unlockedNext) {
        ulBadge.textContent = `★ UNLOCKED: ${CUSTOM_LEVELS[this.currentLevelIdx + 1].name}!`;
      }
    }
    if (btnNext) {
      const hasNext = this.currentLevelIdx >= 0 && this.currentLevelIdx + 1 < CUSTOM_LEVELS.length;
      btnNext.classList.toggle('hidden-ui', !hasNext);
      if (hasNext) {
        btnNext.textContent = `NEXT: ${CUSTOM_LEVELS[this.currentLevelIdx + 1].name} →`;
      }
    }
    if (btnEndless) btnEndless.classList.remove('hidden-ui');
    if (vNote) {
      vNote.textContent = savedRank
        ? `REGULATION SCORE SAVED LOCALLY (#${savedRank}) • ${snap.mode} • v${APP_VERSION}`
        : '';
    }

    // Auto-post to Online Google Sheet if signed in with Google
    if (!this.sandboxMode && this.leaderboard.isOnlineConfigured() && this.leaderboard.isSignedIn()) {
      if (vNote) vNote.textContent = `SAVED LOCALLY (#${savedRank}) • SYNCING TO GOOGLE...`;
      this.leaderboard.submitOnlineScore(snap).then((res) => {
        if (res.ok) {
          this.onlineSubmittedThisRun = true;
          if (vNote) {
            vNote.textContent = `SAVED LOCALLY (#${savedRank}) & GOOGLE${res.rank ? ` (#${res.rank})` : ''} AS ${this.leaderboard.getActivePlayerName()} • v${APP_VERSION}`;
          }
          this._renderLeaderboardModal();
        } else if (vNote) {
          vNote.textContent = `SAVED LOCALLY (#${savedRank}) • GOOGLE SYNC FAILED: ${res.error || 'CHECK CONNECTION'}`;
        }
      });
    }

    // Open Leaderboard automatically on every round victory (Online tab if signed in, else Personal)
    const defaultTab = (this.leaderboard.isOnlineConfigured() && this.leaderboard.isSignedIn()) ? 'online' : 'personal';
    this._openLeaderboardModal(defaultTab, 'REGULATION');
  }

  _endEndlessRun(openLeaderboard = true) {
    if (this.sandboxMode || !this.endlessMode) {
      if (openLeaderboard) this._openMainMenu();
      return;
    }

    this.state = 'ENDED';
    this.isFiring = false;
    this._exitPointerLock();
    this._clearReticle();
    document.getElementById('hud')?.classList.add('hidden-ui');
    document.getElementById('touch-controls')?.classList.add('hidden-ui');
    document.getElementById('danger-banner')?.classList.add('hidden-ui');
    document.getElementById('modal-pause')?.classList.add('hidden-ui');

    const snap = this._buildRunSnapshot(true, 'ENDLESS');
    let savedRank = null;
    if (!this.endlessSavedThisRun) {
      this.endlessSavedThisRun = true;
      const saved = this.leaderboard.savePersonalScore(snap);
      savedRank = saved.rank;
    }

    if (!openLeaderboard) {
      if (this.leaderboard.isOnlineConfigured() && this.leaderboard.isSignedIn()) {
        this.leaderboard.submitOnlineScore(snap).catch(() => {});
      }
      return;
    }

    this.victoryLeaderboardOpen = true;
    const vTag = document.getElementById('lb-victory-tag');
    const vTitle = document.getElementById('lb-victory-title');
    const vStats = document.getElementById('lb-victory-stats');
    const vNote = document.getElementById('lb-victory-save-note');
    const ulBadge = document.getElementById('lb-unlock-badge');
    const btnNext = document.getElementById('btn-win-next-level');
    const btnEndless = document.getElementById('btn-win-endless');

    if (vTag) vTag.textContent = 'ENDLESS OVERWATCH // RUN SAVED';
    if (vTitle) vTitle.textContent = `${activeMap.name} — ENDLESS COMPLETE`;
    if (vStats) {
      vStats.textContent = `SCORE: ${snap.score.toLocaleString()} • ${snap.scorePerMin.toLocaleString()}/MIN • KIA: ${snap.kills} • VEH: ${snap.vehKills} • TIME: ${this._formatClock(snap.timeSec)}`;
    }
    if (ulBadge) ulBadge.classList.add('hidden-ui');
    if (btnNext) btnNext.classList.add('hidden-ui');
    if (btnEndless) btnEndless.classList.add('hidden-ui');
    if (vNote) {
      vNote.textContent = savedRank
        ? `ENDLESS SCORE SAVED LOCALLY (#${savedRank}) • ${snap.mode} • v${APP_VERSION}`
        : `ENDLESS SCORE SAVED • ${snap.mode} • v${APP_VERSION}`;
    }

    if (this.leaderboard.isOnlineConfigured() && this.leaderboard.isSignedIn()) {
      if (vNote) vNote.textContent = `SAVED LOCALLY (#${savedRank || '-'}) • SYNCING ENDLESS TO GOOGLE...`;
      this.leaderboard.submitOnlineScore(snap).then((res) => {
        if (res.ok) {
          if (vNote) {
            vNote.textContent = `SAVED LOCALLY (#${savedRank || '-'}) & GOOGLE${res.rank ? ` (#${res.rank})` : ''} AS ${this.leaderboard.getActivePlayerName()} • v${APP_VERSION}`;
          }
          this._renderLeaderboardModal();
        } else if (vNote) {
          vNote.textContent = `SAVED LOCALLY (#${savedRank || '-'}) • GOOGLE SYNC FAILED: ${res.error || 'CHECK CONNECTION'}`;
        }
      });
    }

    const defaultTab = (this.leaderboard.isOnlineConfigured() && this.leaderboard.isSignedIn()) ? 'online' : 'personal';
    this._openLeaderboardModal(defaultTab, 'ENDLESS');
  }

  /* -------------------------------------------------------------------
     LEADERBOARD MODAL (PERSONAL + ONLINE GOOGLE OAUTH / SHEETS)
     ------------------------------------------------------------------- */
  _openLeaderboardModal(initialTab = null, initialBoard = null) {
    this.audio.init();
    this.audio.playRelayClick();
    if (initialTab) this.lbTab = initialTab;
    this.lbBoard = initialBoard || (this.endlessMode ? 'ENDLESS' : 'REGULATION');
    this.lbModeFilter = this.fpvMode ? 'FPV_DRONE' : (this.arcade.enabled ? 'ARCADE' : 'ALL');

    if (this.state === 'PLAYING') {
      this.prevStateBeforeLeaderboard = 'PLAYING';
      this.state = 'PAUSED';
      this.isFiring = false;
      this._exitPointerLock();
      this._clearReticle();
    } else {
      this.prevStateBeforeLeaderboard = this.state;
      document.getElementById('modal-main-menu')?.classList.add('hidden-ui');
      document.getElementById('modal-pause')?.classList.add('hidden-ui');
    }

    document.getElementById('lb-victory-banner')?.classList.toggle('hidden-ui', !this.victoryLeaderboardOpen);
    document.getElementById('btn-lb-close')?.classList.toggle('hidden-ui', this.victoryLeaderboardOpen);

    const badge = document.getElementById('lb-release-badge');
    if (badge) badge.textContent = `RELEASE v${APP_VERSION}`;
    const callsignInput = document.getElementById('lb-callsign-input');
    if (callsignInput) callsignInput.value = this.leaderboard.callsign;
    const modeSel = document.getElementById('lb-filter-mode');
    if (modeSel) modeSel.value = this.lbModeFilter;
    const sortSel = document.getElementById('lb-filter-sort');
    if (sortSel) sortSel.value = this.lbSort;

    document.getElementById('modal-leaderboard').classList.remove('hidden-ui');
    this._renderLeaderboardModal();

    if (this.lbTab === 'online' && this.leaderboard.isOnlineConfigured()) {
      this._refreshOnlineLeaderboard(false);
    }
  }

  _closeLeaderboardModal() {
    if (this.victoryLeaderboardOpen) {
      this._openMainMenu();
      return;
    }
    document.getElementById('modal-leaderboard')?.classList.add('hidden-ui');
    if (this.prevStateBeforeLeaderboard === 'PLAYING') {
      this._resumeMission();
    } else if (this.prevStateBeforeLeaderboard === 'PAUSED') {
      this.state = 'PAUSED';
      document.getElementById('modal-pause')?.classList.remove('hidden-ui');
    } else if (this.prevStateBeforeLeaderboard === 'MAIN_MENU') {
      document.getElementById('modal-main-menu')?.classList.remove('hidden-ui');
    }
  }

  _setLeaderboardStatus(msg, isError = false) {
    const el = document.getElementById('lb-status-msg');
    if (!el) return;
    if (!msg) {
      el.classList.add('hidden-ui');
      el.textContent = '';
      return;
    }
    el.classList.remove('hidden-ui');
    el.className = `mt-2 text-xs ${isError ? 'text-red-300' : 'text-emerald-300'}`;
    el.textContent = msg;
  }

  async _refreshOnlineLeaderboard(force = true) {
    this._setLeaderboardStatus('Loading verified online scores from Google Sheets...', false);
    const res = await this.leaderboard.fetchOnlineScores(force);
    if (!res.configured) {
      this._setLeaderboardStatus('', false);
    } else if (!res.ok) {
      this._setLeaderboardStatus(res.error || 'Could not load online scores.', true);
    } else {
      this._setLeaderboardStatus('', false);
    }
    this._renderLeaderboardModal();
  }

  _renderLeaderboardModal() {
    const isOnline = this.lbTab === 'online';
    const isEndlessBoard = this.lbBoard === 'ENDLESS';
    const tabPersonal = document.getElementById('lb-tab-personal');
    const tabOnline = document.getElementById('lb-tab-online');
    if (tabPersonal) tabPersonal.classList.toggle('active', !isOnline);
    if (tabOnline) tabOnline.classList.toggle('active', isOnline);

    const btnReg = document.getElementById('lb-board-regulation');
    const btnEnd = document.getElementById('lb-board-endless');
    if (btnReg) btnReg.classList.toggle('primary', !isEndlessBoard);
    if (btnEnd) btnEnd.classList.toggle('primary', isEndlessBoard);
    document.getElementById('lb-sort-wrap')?.classList.toggle('hidden-ui', !isEndlessBoard);

    document.getElementById('lb-personal-controls')?.classList.toggle('hidden-ui', isOnline);
    document.getElementById('lb-online-controls')?.classList.toggle('hidden-ui', !isOnline);
    document.getElementById('lb-online-auth-bar')?.classList.toggle('hidden-ui', !isOnline);

    const needsSetup = isOnline && (!this.leaderboard.isOnlineConfigured() || this.lbShowSetup);
    document.getElementById('lb-online-setup')?.classList.toggle('hidden-ui', !needsSetup);
    if (needsSetup) {
      const cIn = document.getElementById('lb-cfg-client-id');
      const uIn = document.getElementById('lb-cfg-script-url');
      if (cIn && !cIn.value) cIn.value = this.leaderboard.config.googleClientId;
      if (uIn && !uIn.value) uIn.value = this.leaderboard.config.appsScriptUrl;
    }

    // Online Google Auth bar state
    if (isOnline) {
      const signedIn = this.leaderboard.isSignedIn();
      document.getElementById('lb-auth-signed-out')?.classList.toggle('hidden-ui', signedIn);
      document.getElementById('lb-auth-signed-in')?.classList.toggle('hidden-ui', !signedIn);
      if (signedIn && this.leaderboard.user) {
        const nameEl = document.getElementById('lb-user-name');
        const avEl = document.getElementById('lb-user-avatar');
        if (nameEl) nameEl.textContent = this.leaderboard.user.name;
        if (avEl) {
          if (this.leaderboard.user.picture) {
            avEl.src = this.leaderboard.user.picture;
            avEl.classList.remove('hidden-ui');
          } else {
            avEl.classList.add('hidden-ui');
          }
        }
      } else {
        const slot = document.getElementById('lb-google-btn-slot');
        const hint = document.getElementById('lb-auth-hint');
        if (this.leaderboard.isGoogleAuthConfigured()) {
          if (hint) hint.textContent = 'Sign in with Google to automatically save scores to the Online Leaderboard.';
          if (slot && slot.children.length === 0) {
            this.leaderboard.renderGoogleSignInButton(slot, () => {
              this._setLeaderboardStatus(`Signed in as ${this.leaderboard.getActivePlayerName()}.`, false);
              this._syncMainMenuAuthUI();
              this._renderLeaderboardModal();
            });
          }
        } else if (hint) {
          hint.textContent = 'Add your free Google OAuth Client ID in Setup (or src/constants.js) to enable Sign-In.';
        }
      }
    }

    // Populate Release Version filter dropdown dynamically from current + historical saved versions
    const verSel = document.getElementById('lb-filter-version');
    if (verSel) {
      const versions = this.leaderboard.getKnownVersions(this.lbTab);
      const prevVal = this.lbVersionFilter;
      verSel.innerHTML = '';
      const addOpt = (val, label) => {
        const o = document.createElement('option');
        o.value = val;
        o.textContent = label;
        verSel.appendChild(o);
      };
      addOpt(APP_VERSION, `v${APP_VERSION} (CURRENT)`);
      addOpt('ALL', 'ALL VERSIONS');
      for (const v of versions) {
        if (v !== APP_VERSION) addOpt(v, `v${v}`);
      }
      if ([...verSel.options].some((o) => o.value === prevVal)) {
        verSel.value = prevVal;
      } else {
        this.lbVersionFilter = APP_VERSION;
        verSel.value = APP_VERSION;
      }
    }

    // Render dynamic table header for Regulation vs Endless columns
    const thead = document.getElementById('lb-table-head');
    if (thead) {
      if (isEndlessBoard) {
        thead.innerHTML = `<tr>
          <th class="py-2 px-2.5">#</th>
          <th class="py-2 px-2">PILOT</th>
          <th class="py-2 px-2 text-right">SCORE</th>
          <th class="py-2 px-2 text-right">SCORE/MIN</th>
          <th class="py-2 px-2 text-right">ENEMIES</th>
          <th class="py-2 px-2 text-right">VEHICLES</th>
          <th class="py-2 px-2 text-right">TIME</th>
          <th class="py-2 px-2 text-center">VER</th>
          <th class="py-2 px-2.5 text-right hidden md:table-cell">DATE</th>
        </tr>`;
      } else {
        thead.innerHTML = `<tr>
          <th class="py-2 px-2.5">#</th>
          <th class="py-2 px-2">PILOT</th>
          <th class="py-2 px-2 text-right">SCORE</th>
          <th class="py-2 px-2 text-right">KIA</th>
          <th class="py-2 px-2 text-right">VEH</th>
          <th class="py-2 px-2 text-right">STRK</th>
          <th class="py-2 px-2 text-right">MAX ARC</th>
          <th class="py-2 px-2 hidden sm:table-cell">AO</th>
          <th class="py-2 px-2 text-center">VER</th>
          <th class="py-2 px-2.5 text-right hidden md:table-cell">DATE</th>
        </tr>`;
      }
    }

    // Render leaderboard rows
    const tbody = document.getElementById('lb-table-body');
    if (!tbody) return;
    const colSpan = isEndlessBoard ? 9 : 10;
    const filters = {
      version: this.lbVersionFilter,
      mode: this.lbModeFilter,
      runType: this.lbBoard,
      sortBy: isEndlessBoard ? this.lbSort : 'score'
    };
    const rows = isOnline
      ? this.leaderboard.getOnlineScores(filters)
      : this.leaderboard.getPersonalScores(filters);

    if (isOnline && !this.leaderboard.isOnlineConfigured()) {
      tbody.innerHTML = `<tr><td colspan="${colSpan}" class="py-8 px-4 text-center opacity-70 font-sans">Online Leaderboard not connected yet. Follow the free setup panel above to link your Google Sheet + Google OAuth Client ID.</td></tr>`;
      return;
    }
    if (isOnline && this.leaderboard.onlineLoading && rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="${colSpan}" class="py-8 px-4 text-center text-emerald-300">Querying Google Sheets leaderboard...</td></tr>`;
      return;
    }
    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="${colSpan}" class="py-8 px-4 text-center opacity-65 font-sans">No ${this.lbBoard.toLowerCase()} scores recorded for ${this.lbVersionFilter === 'ALL' ? 'any version' : `v${this.lbVersionFilter}`} (${this.lbModeFilter}) yet.</td></tr>`;
      return;
    }

    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const activeName = this.leaderboard.getActivePlayerName();

    tbody.innerHTML = rows.slice(0, 100).map((r, idx) => {
      const rank = idx + 1;
      const isMe = r.player === activeName;
      const dStr = r.date ? new Date(r.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '-';
      const rankStyle = rank === 1 ? 'text-amber-300 font-bold' : (rank <= 3 ? 'text-emerald-300 font-bold' : 'opacity-75');
      const verBadge = r.version === APP_VERSION
        ? `<span class="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200 text-[10px]">v${esc(r.version)}</span>`
        : `<span class="px-1.5 py-0.5 rounded bg-white/10 opacity-75 text-[10px]">v${esc(r.version)}</span>`;
      const avatarHtml = r.avatar
        ? `<img src="${esc(r.avatar)}" alt="" class="w-4 h-4 rounded-full inline-block mr-1.5 align-middle" />`
        : '';

      if (isEndlessBoard) {
        return `<tr class="${isMe ? 'bg-emerald-500/10' : 'hover:bg-white/5'}">
          <td class="py-2 px-2.5 ${rankStyle}">#${rank}</td>
          <td class="py-2 px-2 font-bold whitespace-nowrap">${avatarHtml}${esc(r.player)}</td>
          <td class="py-2 px-2 text-right font-bold text-amber-200">${r.score.toLocaleString()}</td>
          <td class="py-2 px-2 text-right font-bold text-cyan-200">${(r.scorePerMin || 0).toLocaleString()}</td>
          <td class="py-2 px-2 text-right">${r.kills}</td>
          <td class="py-2 px-2 text-right">${r.vehKills}</td>
          <td class="py-2 px-2 text-right opacity-85 whitespace-nowrap">${this._formatClock(r.timeSec)}</td>
          <td class="py-2 px-2 text-center">${verBadge}</td>
          <td class="py-2 px-2.5 text-right hidden md:table-cell opacity-65 whitespace-nowrap">${esc(dStr)}</td>
        </tr>`;
      }

      return `<tr class="${isMe ? 'bg-emerald-500/10' : 'hover:bg-white/5'}">
        <td class="py-2 px-2.5 ${rankStyle}">#${rank}</td>
        <td class="py-2 px-2 font-bold whitespace-nowrap">${avatarHtml}${esc(r.player)}</td>
        <td class="py-2 px-2 text-right font-bold text-amber-200">${r.score.toLocaleString()}</td>
        <td class="py-2 px-2 text-right">${r.kills}</td>
        <td class="py-2 px-2 text-right">${r.vehKills}</td>
        <td class="py-2 px-2 text-right opacity-85">${r.bestStreak}</td>
        <td class="py-2 px-2 text-right opacity-85">${r.bestLaunchM ? `${r.bestLaunchM.toFixed(1)}m` : '-'}</td>
        <td class="py-2 px-2 hidden sm:table-cell opacity-75 truncate max-w-[130px]">${esc(r.ao)}</td>
        <td class="py-2 px-2 text-center">${verBadge}</td>
        <td class="py-2 px-2.5 text-right hidden md:table-cell opacity-65 whitespace-nowrap">${esc(dStr)}</td>
      </tr>`;
    }).join('');
  }

  _continueEndless() {
    this.audio.init();
    this.victoryLeaderboardOpen = false;
    this.endlessMode = true;
    this.endlessSavedThisRun = false;
    this.state = 'PLAYING';
    this.isFiring = false;
    this.lastMouseX = null;
    this.lastMouseY = null;

    // Regulation score was already saved at the end of regulation;
    // start tallying fresh Endless stats (while keeping banked Swarms, Nukes & power-up timers!)
    this.playTimeSec = 0;
    this.stats.kills = 0;
    this.stats.vehKills = 0;
    this.arcade.score = 0;
    this.arcade.streak = 0;
    this.arcade.bestStreak = 0;
    this.arcade.bestLaunchM = 0;
    this.arcade.comboCount = 0;
    this.arcade.comboTimer = 0;
    this.arcade._syncHUD();
    this._updateStatsHUD();

    if (this.heli) {
      this.entityGroup.remove(this.heli.model.root);
      this.heli = null;
    }
    this.manualWaypoint = null;
    if (this.waypointBeacon) this.waypointBeacon.group.visible = false;
    this._syncWaypointHUD();

    this.spawnTimer = 1.5;
    this.vehicleTimer = 6.0;

    this._hideAllModals();
    document.getElementById('hud')?.classList.remove('hidden-ui');
    document.getElementById('touch-controls')?.classList.remove('hidden-ui');
    const prog = document.getElementById('hud-progress-bar');
    if (prog) prog.style.width = '100%';
    this._updateMissionHUD();
    this._addRadio('OVERLORD', 'Endless Overwatch started — fresh Endless score tally active. Pause anytime to end & save!');
    this._requestPointerLock();
  }

  _toggleInspector() {
    this.audio.init();
    this.audio.playRelayClick();
    if (this.state === 'INSPECTOR') {
      document.getElementById('inspector-hud')?.classList.add('hidden-ui');
      if (this.prevStateBeforeInspector === 'SETTINGS') {
        this.state = 'SETTINGS';
        document.getElementById('modal-settings')?.classList.remove('hidden-ui');
      } else if (this.prevStateBeforeInspector === 'PAUSED') {
        this.state = 'PAUSED';
        document.getElementById('modal-pause')?.classList.remove('hidden-ui');
        document.getElementById('hud')?.classList.remove('hidden-ui');
      } else if (this.prevStateBeforeInspector === 'PLAYING') {
        this._startMission();
      } else {
        this._openMainMenu();
      }
      return;
    }

    this.prevStateBeforeInspector = this.state;
    this.state = 'INSPECTOR';
    this.isFiring = false;
    this._exitPointerLock();
    this._clearReticle();

    this._hideAllModals();
    document.getElementById('hud')?.classList.add('hidden-ui');
    document.getElementById('touch-controls')?.classList.add('hidden-ui');
    document.getElementById('inspector-hud')?.classList.remove('hidden-ui');
  }

  async _loadRealWorldAO(lat, lon, name) {
    const box = document.getElementById('realmap-status-box');
    const txt = document.getElementById('realmap-status-text');
    const pctEl = document.getElementById('realmap-status-pct');
    const bar = document.getElementById('realmap-status-bar');

    if (box) box.classList.remove('hidden-ui');
    const setProg = (p, msg) => {
      if (txt) txt.textContent = msg;
      if (pctEl) pctEl.textContent = `${p}%`;
      if (bar) bar.style.width = `${p}%`;
    };

    try {
      const mapData = await RealWorldMapLoader.loadLocation(lat, lon, name, setProg);
      this.currentLevelIdx = -1;
      setActiveMap(mapData);
      setTimeout(() => {
        if (box) box.classList.add('hidden-ui');
        this._deployCurrentMapWithCutscene(this.selectedMode);
        if (mapData.summary) {
          setTimeout(() => this._addRadio('SATCOM', `3D AO loaded — ${mapData.summary}`), 600);
        }
      }, 320);
    } catch (err) {
      setProg(0, `Error: ${err.message || 'Failed to load geospatial tiles'}`);
    }
  }

  _getSelectableWeaponSlots() {
    const slots = [0, 1, 2];
    if (this.arcade.hasSwarm()) slots.push(3);
    if (this.arcade.hasNuke()) slots.push(4);
    return slots;
  }

  _cycleWeapon(delta) {
    const slots = this._getSelectableWeaponSlots();
    const curPos = slots.indexOf(this.weaponIdx);
    const nextPos = curPos === -1
      ? 0
      : (((curPos + delta) % slots.length) + slots.length) % slots.length;
    this._selectWeapon(slots[nextPos], true);
  }

  _selectWeapon(idx, explicit = false) {
    if (explicit && idx === 3) {
      if (!this.arcade.enabled) return;
      if (!this.arcade.hasSwarm()) {
        this.audio.playRelayClick();
        this._addRadio('FIRE CONTROL', 'Station 4 empty — shoot a ✦ +5 SWARM or ∞ INF AMMO drop to arm!');
        return;
      }
      this.weaponIdx = 3;
    } else if (explicit && idx === 4) {
      if (!this.arcade.enabled) return;
      if (!this.arcade.hasNuke()) {
        this.audio.playRelayClick();
        this._addRadio('FIRE CONTROL', 'Station 5 empty — shoot a ☢ +1 NUKE or ∞ INF AMMO drop to arm!');
        return;
      }
      this.weaponIdx = 4;
    } else {
      const slots = this._getSelectableWeaponSlots();
      this.weaponIdx = slots.includes(idx) ? idx : 0;
    }
    this.audio.playRelayClick();
    for (let i = 0; i < 5; i++) {
      const b = document.getElementById(`btn-wpn-${i}`);
      if (b) b.classList.toggle('active', i === this.weaponIdx);
    }
  }

  _togglePolarity() {
    this.isBlackHot = !this.isBlackHot;
    this.calibFlicker = 1.0;
    this.audio.playRelayClick();
    document.body.classList.toggle('bhot-mode', this.isBlackHot);
    this._syncSettingsUI();
  }

  _toggleArcadeMode() {
    this.audio.init();
    this.audio.playRelayClick();
    this.arcade.setEnabled(!this.arcade.enabled);
    if (this.arcade.enabled) {
      this.powerupTimer = Math.min(this.powerupTimer, 2.5);
      if (this.state === 'PLAYING') {
        this.arcade.showCallout('ARCADE MODE ENGAGED!', 'SHOOT SUPPLY CRATES: 0° SPREAD • OVERDRIVE • ∞ AMMO • SWARM • NUKE', 2);
      }
    } else {
      this._clearArcadePowerups();
      if (this.weaponIdx >= 3) this._selectWeapon(0, true);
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
      if (!this.pointerLocked) {
        this.lastMouseX = null;
        this.lastMouseY = null;
      }
    });
    document.addEventListener('pointerlockerror', () => {
      // Transient browser rejection (e.g. non-gesture call); keep pointer lock enabled for next click
      this.pointerLocked = false;
    });

    window.addEventListener('keydown', (e) => {
      if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
      this.keys[e.code] = true;

      if (this.state === 'CUTSCENE') {
        if (e.code === 'Space' || e.code === 'Escape' || e.code === 'Enter') {
          e.preventDefault();
          this._finishCutscene();
        }
        return;
      }

      if (e.code === 'Tab') {
        e.preventDefault();
        this._togglePolarity();
      } else if (e.code === 'Digit1' && this.state === 'PLAYING') {
        if (this.fpvMode) this._selectFpvDrone(0);
        else this._selectWeapon(0, true);
      } else if (e.code === 'Digit2' && this.state === 'PLAYING') {
        if (this.fpvMode) this._selectFpvDrone(1);
        else this._selectWeapon(1, true);
      } else if (e.code === 'Digit3' && this.state === 'PLAYING') {
        if (this.fpvMode) this._selectFpvDrone(2);
        else this._selectWeapon(2, true);
      } else if (e.code === 'Digit4' && this.state === 'PLAYING' && !this.fpvMode) {
        this._selectWeapon(3, true);
      } else if (e.code === 'Digit5' && this.state === 'PLAYING' && !this.fpvMode) {
        this._selectWeapon(4, true);
      } else if (e.code === 'KeyF' && this.state === 'PLAYING') {
        if (this.fpvMode) this._selectFpvDrone(this.fpvDroneIdx + 1);
        else this._cycleWeapon(1);
      } else if (e.code === 'KeyC' && this.state === 'PLAYING' && this.fpvMode && this.fpvActive) {
        this.fpvThermalCam = !this.fpvThermalCam;
        this.calibFlicker = 0.85;
        this.audio.playRelayClick();
        this._updateFpvOsdDOM();
      } else if (e.code === 'KeyQ' && this.state === 'PLAYING' && this.fpvMode && this.fpvActive) {
        this._recallActiveFpv('MANUAL RECALL — RETURNING TO OVERWATCH');
      } else if (e.code === 'KeyZ' && this.state === 'PLAYING' && this.fpvMode && !this.fpvActive && !this.sandboxMode) {
        this.fpvReconZoom = !this.fpvReconZoom;
        this.audio.playRelayClick();
      } else if (e.code === 'KeyE' && this.state === 'PLAYING' && !this.fpvActive) {
        this._setSquadWaypoint(this.aimTarget.x, this.aimTarget.z);
      } else if (e.code === 'KeyR' && this.state === 'PLAYING' && !this.fpvActive) {
        this._clearSquadWaypoint(false);
      } else if (this.sandboxMode && (this.state === 'PLAYING' || this.state === 'PAUSED') && e.code === 'KeyZ') {
        this._toggleSandboxPowerup('infiniteAmmo');
      } else if (this.sandboxMode && (this.state === 'PLAYING' || this.state === 'PAUSED') && e.code === 'KeyX') {
        this._toggleSandboxPowerup('zeroSpread');
      } else if (this.sandboxMode && (this.state === 'PLAYING' || this.state === 'PAUSED') && e.code === 'KeyC') {
        this._toggleSandboxPowerup('noCooldown');
      } else if (this.sandboxMode && this.state === 'PLAYING' && e.code === 'KeyV') {
        this._sandboxSpawnWave();
      } else if (this.sandboxMode && this.state === 'PLAYING' && e.code === 'KeyB') {
        this._sandboxSpawnCrate();
      } else if (e.code === 'KeyL') {
        const lbModal = document.getElementById('modal-leaderboard');
        if (lbModal && !lbModal.classList.contains('hidden-ui')) {
          if (!this.victoryLeaderboardOpen) this._closeLeaderboardModal();
        } else if (this.state === 'PLAYING' || this.state === 'PAUSED' || this.state === 'MAIN_MENU') {
          this._openLeaderboardModal();
        }
      } else if (e.code === 'KeyP' || e.code === 'Escape') {
        const lbModal = document.getElementById('modal-leaderboard');
        if (lbModal && !lbModal.classList.contains('hidden-ui')) {
          if (!this.victoryLeaderboardOpen) this._closeLeaderboardModal();
        } else if (this.state === 'SETTINGS') {
          this._closeSettings();
        } else if (this.state === 'MODE_SELECT') {
          this._openMainMenu();
        } else if (this.state === 'LEVEL_SELECT') {
          if (this.selectedMode === 'SANDBOX') this._openMainMenu();
          else this._openModeSelect();
        } else if (this.state === 'PLAYING') {
          this._pauseMission();
        } else if (this.state === 'PAUSED') {
          this._resumeMission();
        } else if (this.state === 'INSPECTOR') {
          this._toggleInspector();
        }
      } else if (e.code === 'Space' && this.state === 'PLAYING') {
        e.preventDefault();
        this.isFiring = true;
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
      if (e.code === 'Space') {
        this.isFiring = false;
        this.fpvActionLatch = false;
      }
    });

    this.viewport.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (this.state === 'PLAYING' || this.state === 'INSPECTOR') {
        this._togglePolarity();
      }
    });

    this.viewport.addEventListener('mousedown', (e) => {
      this.audio.init();
      if (this.state === 'CUTSCENE') {
        this._finishCutscene();
        return;
      }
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
      if (e.button === 0) {
        this.isFiring = false;
        this.fpvActionLatch = false;
      }
      this.isDragging = false;
    });

    window.addEventListener('mousemove', (e) => {
      if (this.state === 'PLAYING') {
        let mdx = 0;
        let mdy = 0;
        if (this.pointerLocked) {
          mdx = e.movementX;
          mdy = e.movementY;
        } else if (this.pointerLockUnsupported || this.lastMouseX !== null) {
          if (this.lastMouseX !== null) {
            mdx = e.clientX - this.lastMouseX;
            mdy = e.clientY - this.lastMouseY;
          }
          this.lastMouseX = e.clientX;
          this.lastMouseY = e.clientY;
        }
        if (mdx !== 0 || mdy !== 0) {
          if (this.fpvActive) {
            this._steerFpvByPixels(mdx, mdy);
          } else if (this.fpvSignalLostTimer <= 0) {
            this._slewByPixels(mdx, mdy);
          }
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
        if (this.fpvMode) {
          if (!this.fpvActive) this._selectFpvDrone(this.fpvDroneIdx + (e.deltaY > 0 ? 1 : -1));
        } else {
          this._cycleWeapon(e.deltaY > 0 ? 1 : -1);
        }
      } else if (this.state === 'INSPECTOR') {
        e.preventDefault();
        this.inspDist = THREE.MathUtils.clamp(this.inspDist + e.deltaY * 0.012, 2.8, 62);
      }
    }, { passive: false });

    this.viewport.addEventListener('touchstart', (e) => {
      this.audio.init();
      if (this.state === 'CUTSCENE') {
        this._finishCutscene();
        return;
      }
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
            if (this.fpvActive) {
              this._steerFpvByPixels(dx * 1.4, dy * 1.4);
            } else if (this.fpvSignalLostTimer <= 0) {
              this._slewByPixels(dx * 1.4, dy * 1.4);
            }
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
    touchFire?.addEventListener('touchstart', (e) => { e.preventDefault(); this.audio.init(); this.isFiring = true; });
    touchFire?.addEventListener('touchend', (e) => { e.preventDefault(); this.isFiring = false; this.fpvActionLatch = false; });

    // 1. Main Menu Controls
    document.getElementById('btn-menu-new-game')?.addEventListener('click', () => this._openModeSelect());
    document.getElementById('btn-menu-sandbox')?.addEventListener('click', () => this._openLevelSelect('SANDBOX'));
    document.getElementById('btn-menu-settings')?.addEventListener('click', () => this._openSettings());
    document.getElementById('btn-menu-leaderboard')?.addEventListener('click', () => {
      this.victoryLeaderboardOpen = false;
      this._openLeaderboardModal();
    });
    document.getElementById('btn-menu-signout')?.addEventListener('click', () => {
      this.leaderboard.signOut();
      const s1 = document.getElementById('menu-google-btn-slot');
      const s2 = document.getElementById('lb-google-btn-slot');
      if (s1) s1.innerHTML = '';
      if (s2) s2.innerHTML = '';
      this._syncMainMenuAuthUI();
    });

    // 2. Mode Select Controls
    document.getElementById('btn-mode-realistic')?.addEventListener('click', () => this._openLevelSelect('REALISTIC'));
    document.getElementById('btn-mode-arcade')?.addEventListener('click', () => this._openLevelSelect('ARCADE'));
    document.getElementById('btn-mode-fpv')?.addEventListener('click', () => this._openLevelSelect('FPV_DRONE'));
    document.getElementById('btn-mode-back')?.addEventListener('click', () => this._openMainMenu());

    // 3. Level Select Controls
    document.getElementById('btn-level-back')?.addEventListener('click', () => {
      if (this.selectedMode === 'SANDBOX') this._openMainMenu();
      else this._openModeSelect();
    });

    // 4. Settings Controls
    document.getElementById('btn-settings-close')?.addEventListener('click', () => this._closeSettings());
    document.getElementById('btn-set-audio')?.addEventListener('click', () => {
      this.audio.init();
      this.audio.muted = !this.audio.muted;
      if (this.audio.master) this.audio.master.gain.value = this.audio.muted ? 0 : 0.42;
      this._syncSettingsUI();
    });
    document.getElementById('btn-set-polarity')?.addEventListener('click', () => this._togglePolarity());
    document.getElementById('set-callsign-input')?.addEventListener('change', (e) => {
      this.leaderboard.setCallsign(e.target.value);
      this._syncSettingsUI();
    });
    document.getElementById('btn-set-inspector')?.addEventListener('click', () => this._toggleInspector());
    document.getElementById('btn-set-reset-progress')?.addEventListener('click', () => {
      this._saveUnlockedLevelIdx(0);
      this._syncSettingsUI();
    });

    // 5. In-Game & Pause Controls
    document.getElementById('btn-pause')?.addEventListener('click', () => this._pauseMission());
    document.getElementById('btn-resume')?.addEventListener('click', () => this._resumeMission());
    document.getElementById('btn-pause-end-endless')?.addEventListener('click', () => this._endEndlessRun(true));
    document.getElementById('btn-pause-settings')?.addEventListener('click', () => this._openSettings());
    document.getElementById('btn-pause-leaderboard')?.addEventListener('click', () => {
      this.victoryLeaderboardOpen = false;
      this._openLeaderboardModal();
    });
    document.getElementById('btn-restart')?.addEventListener('click', () => {
      if (this.endlessMode && !this.sandboxMode && !this.endlessSavedThisRun) {
        this._endEndlessRun(false);
      }
      this._deployCurrentMapWithCutscene(this.selectedMode, true);
    });
    document.getElementById('btn-pause-menu')?.addEventListener('click', () => {
      if (this.endlessMode && !this.sandboxMode && !this.endlessSavedThisRun) {
        this._endEndlessRun(false);
      }
      this._openMainMenu();
    });

    // 6. Fail (Game Over) Controls
    document.getElementById('btn-fail-restart')?.addEventListener('click', () => {
      this._deployCurrentMapWithCutscene(this.selectedMode, true);
    });
    document.getElementById('btn-fail-menu')?.addEventListener('click', () => this._openMainMenu());

    // 7. Post-Victory Leaderboard Banner Actions
    document.getElementById('btn-win-next-level')?.addEventListener('click', () => {
      const nextIdx = this.currentLevelIdx + 1;
      if (nextIdx >= 0 && nextIdx < CUSTOM_LEVELS.length) {
        this._deployLevel(nextIdx, this.selectedMode);
      }
    });
    document.getElementById('btn-win-endless')?.addEventListener('click', () => this._continueEndless());
    document.getElementById('btn-win-replay')?.addEventListener('click', () => {
      this._deployCurrentMapWithCutscene(this.selectedMode, true);
    });
    document.getElementById('btn-win-menu')?.addEventListener('click', () => this._openMainMenu());

    // 8. Sandbox Persistent Power-Up Controls (HUD + Pause Menu)
    document.querySelectorAll('[data-sb-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._toggleSandboxPowerup(btn.dataset.sbKey);
      });
    });
    ['sb-spawn-wave', 'pause-sb-spawn-wave'].forEach((id) => {
      document.getElementById(id)?.addEventListener('click', () => this._sandboxSpawnWave());
    });
    ['sb-spawn-crate', 'pause-sb-spawn-crate'].forEach((id) => {
      document.getElementById(id)?.addEventListener('click', () => this._sandboxSpawnCrate());
    });

    // 9. Waypoints & Inspector Controls
    document.getElementById('btn-set-wp')?.addEventListener('click', () => {
      this._setSquadWaypoint(this.aimTarget.x, this.aimTarget.z);
    });
    document.getElementById('btn-auto-obj')?.addEventListener('click', () => {
      this._clearSquadWaypoint(false);
    });
    document.getElementById('insp-polarity')?.addEventListener('click', () => this._togglePolarity());
    document.getElementById('insp-close')?.addEventListener('click', () => this._toggleInspector());

    // 10. Leaderboard Modal Controls
    document.getElementById('btn-lb-close')?.addEventListener('click', () => this._closeLeaderboardModal());

    document.querySelectorAll('[data-lb-board]').forEach((bBtn) => {
      bBtn.addEventListener('click', () => {
        this.audio.playRelayClick();
        this.lbBoard = bBtn.dataset.lbBoard || 'REGULATION';
        this._setLeaderboardStatus('', false);
        this._renderLeaderboardModal();
      });
    });

    document.getElementById('lb-filter-sort')?.addEventListener('change', (e) => {
      this.lbSort = e.target.value || 'score';
      this._renderLeaderboardModal();
    });

    document.querySelectorAll('.lb-tab').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        this.audio.playRelayClick();
        this.lbTab = tabBtn.dataset.lbTab || 'personal';
        this._setLeaderboardStatus('', false);
        this._renderLeaderboardModal();
        if (this.lbTab === 'online' && this.leaderboard.isOnlineConfigured()) {
          this._refreshOnlineLeaderboard(false);
        }
      });
    });

    document.getElementById('lb-filter-version')?.addEventListener('change', (e) => {
      this.lbVersionFilter = e.target.value;
      this._renderLeaderboardModal();
    });
    document.getElementById('lb-filter-mode')?.addEventListener('change', (e) => {
      this.lbModeFilter = e.target.value;
      this._renderLeaderboardModal();
    });
    document.getElementById('lb-callsign-input')?.addEventListener('change', (e) => {
      this.leaderboard.setCallsign(e.target.value);
      this._renderLeaderboardModal();
    });
    document.getElementById('btn-lb-clear-personal')?.addEventListener('click', () => {
      this.leaderboard.clearPersonalScores(this.lbBoard);
      this._setLeaderboardStatus(`Personal ${this.lbBoard.toLowerCase()} leaderboard cleared.`, false);
      this._renderLeaderboardModal();
    });
    document.getElementById('btn-lb-refresh-online')?.addEventListener('click', () => {
      this._refreshOnlineLeaderboard(true);
    });
    document.getElementById('btn-lb-toggle-setup')?.addEventListener('click', () => {
      this.lbShowSetup = !this.lbShowSetup;
      this._renderLeaderboardModal();
    });
    document.getElementById('btn-lb-save-cfg')?.addEventListener('click', () => {
      const cid = document.getElementById('lb-cfg-client-id')?.value || '';
      const url = document.getElementById('lb-cfg-script-url')?.value || '';
      this.leaderboard.saveOnlineConfig(cid, url);
      this.lbShowSetup = false;
      const slot = document.getElementById('lb-google-btn-slot');
      if (slot) slot.innerHTML = '';
      const menuSlot = document.getElementById('menu-google-btn-slot');
      if (menuSlot) menuSlot.innerHTML = '';
      this._syncMainMenuAuthUI();
      this._renderLeaderboardModal();
      if (this.leaderboard.isOnlineConfigured()) {
        this._refreshOnlineLeaderboard(true);
      }
    });
    document.getElementById('btn-lb-signout')?.addEventListener('click', () => {
      this.leaderboard.signOut();
      const slot = document.getElementById('lb-google-btn-slot');
      if (slot) slot.innerHTML = '';
      const menuSlot = document.getElementById('menu-google-btn-slot');
      if (menuSlot) menuSlot.innerHTML = '';
      this._setLeaderboardStatus('Signed out of Google.', false);
      this._syncMainMenuAuthUI();
      this._renderLeaderboardModal();
    });

    // 11. Helldivers-Style Weapon Rail & FPV Drone Rail Click Handlers
    for (let i = 0; i < 5; i++) {
      const btn = document.getElementById(`btn-wpn-${i}`);
      if (btn) btn.addEventListener('click', () => this._selectWeapon(i, true));
    }
    for (let i = 0; i < FPV_DRONES.length; i++) {
      const fBtn = document.getElementById(`btn-fpv-${i}`);
      if (fBtn) fBtn.addEventListener('click', () => this._selectFpvDrone(i));
    }

    // 12. Inspector Unit Selector
    document.querySelectorAll('.insp-unit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playRelayClick();
        this._setInspectorUnit(btn.dataset.unit);
      });
    });

    // 13. Custom Real-World Location Presets & Search inside Level Select
    document.querySelectorAll('.preset-ao-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.init();
        this._loadRealWorldAO(parseFloat(btn.dataset.lat), parseFloat(btn.dataset.lon), btn.dataset.name);
      });
    });

    const triggerSearch = async () => {
      const inputEl = document.getElementById('realmap-input');
      const val = inputEl ? inputEl.value : '';
      if (!val.trim()) return;
      const box = document.getElementById('realmap-status-box');
      const txt = document.getElementById('realmap-status-text');
      const pctEl = document.getElementById('realmap-status-pct');
      const bar = document.getElementById('realmap-status-bar');
      if (box) box.classList.remove('hidden-ui');
      if (txt) txt.textContent = 'Resolving coordinates via OpenStreetMap Nominatim...';
      if (pctEl) pctEl.textContent = '5%';
      if (bar) bar.style.width = '5%';
      try {
        const loc = await RealWorldMapLoader.geocodeQuery(val);
        await this._loadRealWorldAO(loc.lat, loc.lon, loc.name);
      } catch (err) {
        if (txt) txt.textContent = err.message || 'Location search failed.';
        if (pctEl) pctEl.textContent = 'ERR';
      }
    };

    document.getElementById('btn-realmap-search')?.addEventListener('click', triggerSearch);
    document.getElementById('realmap-input')?.addEventListener('keydown', (e) => {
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
    this.compassCanvas.height = 24;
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

    if (this.state === 'CUTSCENE') {
      try {
        this._updateCutscene(dt);
        this.renderer.setRenderTarget(this.renderTarget);
        this.renderer.render(this.scene, this.camera);
        this.renderer.setRenderTarget(null);
        this.renderer.render(this.postScene, this.postCamera);
      } catch (err) {
        console.error('Cutscene render error:', err);
        const csSub = document.getElementById('cutscene-sub');
        if (csSub) csSub.textContent = `CUTSCENE ERROR: ${err.message || err}`;
      }
      return;
    }

    if (this.state === 'PLAYING') {
      if (!this.fpvActive && this.fpvSignalLostTimer <= 0) {
        const slewKey = 560 * dt;
        let kx = 0, ky = 0;
        if (this.keys['KeyA'] || this.keys['ArrowLeft']) kx -= slewKey;
        if (this.keys['KeyD'] || this.keys['ArrowRight']) kx += slewKey;
        if (this.keys['KeyW'] || this.keys['ArrowUp']) ky -= slewKey;
        if (this.keys['KeyS'] || this.keys['ArrowDown']) ky += slewKey;
        if (kx !== 0 || ky !== 0) this._slewByPixels(kx, ky);
      }

      this.orbitAngle += this.orbitSpeed * dt;
      this._updateCombat(dt);
    } else if (
      this.state === 'MAIN_MENU' ||
      this.state === 'MODE_SELECT' ||
      this.state === 'LEVEL_SELECT' ||
      this.state === 'SETTINGS' ||
      this.state === 'ENDED'
    ) {
      // Slow live orbiting FLIR backdrop on menu/end screens (frozen while PAUSED)
      this.orbitAngle += this.orbitSpeed * 0.35 * dt;
    }

    // Live operational orbit coordinates for AC-130H / Overwatch camera
    const orbX = this.orbitCenter.x + Math.cos(this.orbitAngle) * this.orbitRadius;
    const orbZ = this.orbitCenter.z + Math.sin(this.orbitAngle) * this.orbitRadius;
    const orbBaseY = getTerrainHeight(this.orbitCenter.x, this.orbitCenter.z) + this.orbitAltitude;
    const orbY = Math.max(orbBaseY, getTerrainHeight(orbX, orbZ) + 55);

    // Drive FPV Analog Goggles / Thermal / Signal-Lost shader uniforms & camera placement
    if (this.state === 'PLAYING' && this.fpvMode && (this.fpvActive || this.fpvSignalLostTimer > 0)) {
      // Keep AC-130H Spectre visibly circling overhead along its live clockwise orbit while piloting FPV!
      if (this.orbitGunship) {
        const gs = this.orbitGunship;
        gs.root.visible = true;
        gs.root.position.set(orbX, orbY, orbZ);
        const tanX = -Math.sin(this.orbitAngle);
        const tanZ = Math.cos(this.orbitAngle);
        gs.root.lookAt(orbX + tanX * 40, orbY, orbZ + tanZ * 40);
        gs.root.rotateZ(0.34); // Starboard right-bank into clockwise pylon turn
        for (let i = 0; i < gs.props.length; i++) {
          gs.props[i].rotation.z += dt * 36;
        }
        const strobeOn = (this.elapsed % 0.85) < 0.11;
        for (let i = 0; i < gs.strobes.length; i++) {
          gs.strobes[i].material.opacity = strobeOn ? 0.95 : 0.15;
        }
      }

      if (this.fpvActive) {
        const fpv = this.fpvActive;
        const targetFov = fpv.boosting ? Math.min(108, fpv.spec.fov + 7) : fpv.spec.fov;
        if (Math.abs(this.currentFov - targetFov) > 0.05) {
          this.currentFov = THREE.MathUtils.lerp(this.currentFov, targetFov, dt * 8);
          this.camera.fov = this.currentFov;
          this.camera.updateProjectionMatrix();
        }
        const jitter = (fpv.boosting ? 0.06 : 0.015) + this.shakeAmp * 0.35;
        this.camera.position.set(
          fpv.pos.x + (Math.random() - 0.5) * jitter,
          fpv.pos.y + (Math.random() - 0.5) * jitter,
          fpv.pos.z + (Math.random() - 0.5) * jitter
        );
        this.camera.rotation.order = 'YXZ';
        this.camera.rotation.set(fpv.pitch, fpv.yaw, fpv.roll);

        const staticLevel = THREE.MathUtils.clamp((100 - fpv.rssi) / 115, 0.03, 0.62);
        this.flirMaterial.uniforms.uFpvAnalog.value = this.fpvThermalCam ? 0.0 : 1.0;
        this.flirMaterial.uniforms.uFpvStatic.value = staticLevel;
        this.flirMaterial.uniforms.uFpvSignalLost.value = 0.0;
      } else {
        // Brief analog snow burst on impact / disconnect before returning to Overwatch
        this.flirMaterial.uniforms.uFpvAnalog.value = this.fpvThermalCam ? 0.0 : 1.0;
        this.flirMaterial.uniforms.uFpvStatic.value = 0.95;
        this.flirMaterial.uniforms.uFpvSignalLost.value = 1.0;
      }
    } else {
      if (this.orbitGunship) this.orbitGunship.root.visible = false;
      this.flirMaterial.uniforms.uFpvAnalog.value = 0.0;
      this.flirMaterial.uniforms.uFpvStatic.value = 0.0;
      this.flirMaterial.uniforms.uFpvSignalLost.value = 0.0;

      const targetFov = this.fpvMode
        ? (this.fpvReconZoom ? 18 : 34)
        : WEAPONS[this.weaponIdx].fov;
      if (Math.abs(this.currentFov - targetFov) > 0.05) {
        this.currentFov = THREE.MathUtils.lerp(this.currentFov, targetFov, dt * 10);
        this.camera.fov = this.currentFov;
        this.camera.updateProjectionMatrix();
      }

      const sx = (Math.random() - 0.5) * this.shakeAmp * 1.1;
      const sy = (Math.random() - 0.5) * this.shakeAmp * 1.1;
      this.camera.position.set(orbX + sx, orbY + sy, orbZ);
      this.camera.lookAt(this.aimTarget.x + sx * 0.6, this.aimTarget.y + 1.2 + sy * 0.6, this.aimTarget.z);
    }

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
      } else if (item.type === 'ac130') {
        const m = item.m;
        for (let i = 0; i < m.props.length; i++) {
          m.props[i].rotation.z += dt * 32;
        }
        if (m.flirTurret) m.flirTurret.rotation.y = Math.sin(t * 1.0) * 0.85;
        const on = (t % 0.85) < 0.11;
        for (let i = 0; i < m.strobes.length; i++) {
          m.strobes[i].material.opacity = on ? 0.95 : 0.15;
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

