import * as THREE from 'three';

/* =====================================================================
   2. PROCEDURAL CANVAS TEXTURES (GLOW, SMOKE, IR STROBE, ROTOR BLUR)
   ===================================================================== */
export function createGlowTexture(innerStop = 0.25) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(innerStop, 'rgba(240,240,240,0.85)');
  g.addColorStop(0.65, 'rgba(180,180,180,0.28)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

export function createStrobeFlareTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 54);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,255,255,0.92)');
  g.addColorStop(0.45, 'rgba(220,220,220,0.22)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(14, 64); ctx.lineTo(114, 64);
  ctx.moveTo(64, 14); ctx.lineTo(64, 114);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

export function createRotorBlurTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
  g.addColorStop(0, 'rgba(180,180,180,0.0)');
  g.addColorStop(0.25, 'rgba(170,170,170,0.22)');
  g.addColorStop(0.82, 'rgba(190,190,190,0.34)');
  g.addColorStop(0.95, 'rgba(210,210,210,0.52)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(128, 128, 124, 0, Math.PI * 2);
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function _makeSeededRand(seedInit) {
  let s = seedInit >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function createTerrainDetailTexture() {
  const sz = 512;
  const c = document.createElement('canvas');
  c.width = sz;
  c.height = sz;
  const ctx = c.getContext('2d');
  const rand = _makeSeededRand(40219);

  // Multiplicative detail map centered near 0.90 so vertex thermal colors stay accurate
  ctx.fillStyle = '#dedede';
  ctx.fillRect(0, 0, sz, sz);

  // Broad organic soil / rocky thermal patches (wrapped seamlessly across edges)
  for (let i = 0; i < 240; i++) {
    const x = rand() * sz;
    const y = rand() * sz;
    const r = 10 + rand() * 34;
    const bright = rand() > 0.48;
    const v = bright ? Math.round(230 + rand() * 24) : Math.round(166 + rand() * 36);
    const a = 0.09 + rand() * 0.13;
    for (const ox of [-sz, 0, sz]) {
      for (const oy of [-sz, 0, sz]) {
        if (x + ox + r < 0 || x + ox - r > sz || y + oy + r < 0 || y + oy - r > sz) continue;
        const g = ctx.createRadialGradient(x + ox, y + oy, 1, x + ox, y + oy, r);
        g.addColorStop(0, `rgba(${v},${v},${v},${a})`);
        g.addColorStop(1, `rgba(${v},${v},${v},0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Subtle dry erosion rills & stony ridge striations
  ctx.lineCap = 'round';
  for (let i = 0; i < 95; i++) {
    const x = rand() * sz;
    const y = rand() * sz;
    const ang = (rand() - 0.5) * 0.9 + 0.35;
    const len = 18 + rand() * 52;
    const v = rand() > 0.5 ? 245 : 152;
    ctx.strokeStyle = `rgba(${v},${v},${v},${0.08 + rand() * 0.08})`;
    ctx.lineWidth = 1.0 + rand() * 2.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }

  // Fine high-frequency grit / pebble micro-texture (stays crisp at 25mm zoom)
  for (let i = 0; i < 4200; i++) {
    const x = rand() * sz;
    const y = rand() * sz;
    const w = 1 + rand() * 2.4;
    const v = rand() > 0.5 ? Math.round(232 + rand() * 23) : Math.round(145 + rand() * 48);
    ctx.fillStyle = `rgba(${v},${v},${v},${0.16 + rand() * 0.16})`;
    ctx.fillRect(x, y, w, w);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

export function createRoadAsphaltTexture() {
  const w = 256;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const rand = _makeSeededRand(88317);

  // Clear transparent outer edge so road shoulders blend naturally onto terrain
  ctx.clearRect(0, 0, w, h);

  // Gravel shoulder bands + warm thermal asphalt deck
  const baseGrad = ctx.createLinearGradient(0, 0, w, 0);
  baseGrad.addColorStop(0.0, 'rgba(95,95,95,0.0)');
  baseGrad.addColorStop(0.06, 'rgba(104,104,104,0.72)');
  baseGrad.addColorStop(0.11, 'rgba(132,132,132,0.98)');
  baseGrad.addColorStop(0.15, 'rgba(146,146,146,1.0)');
  baseGrad.addColorStop(0.50, 'rgba(154,154,154,1.0)');
  baseGrad.addColorStop(0.85, 'rgba(146,146,146,1.0)');
  baseGrad.addColorStop(0.89, 'rgba(132,132,132,0.98)');
  baseGrad.addColorStop(0.94, 'rgba(104,104,104,0.72)');
  baseGrad.addColorStop(1.0, 'rgba(95,95,95,0.0)');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle curb shadow groove along both pavement edges
  ctx.fillStyle = 'rgba(54,54,54,0.48)';
  ctx.fillRect(24, 0, 5, h);
  ctx.fillRect(w - 29, 0, 5, h);

  // Slightly darker worn dual tire tracks in left & right lanes
  for (const tx of [66, 98, 158, 190]) {
    const tg = ctx.createLinearGradient(tx - 12, 0, tx + 12, 0);
    tg.addColorStop(0, 'rgba(96,96,96,0)');
    tg.addColorStop(0.5, 'rgba(108,108,108,0.34)');
    tg.addColorStop(1, 'rgba(96,96,96,0)');
    ctx.fillStyle = tg;
    ctx.fillRect(tx - 12, 0, 24, h);
  }

  // Asphalt aggregate speckle
  for (let i = 0; i < 3000; i++) {
    const x = 18 + rand() * (w - 36);
    const y = rand() * h;
    const v = rand() > 0.5 ? Math.round(162 + rand() * 34) : Math.round(108 + rand() * 28);
    ctx.fillStyle = `rgba(${v},${v},${v},${0.22 + rand() * 0.22})`;
    ctx.fillRect(x, y, 1.8, 1.8);
  }

  // Realistic tar-sealed asphalt cracks & transverse joints
  ctx.strokeStyle = 'rgba(64,64,64,0.42)';
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 16; i++) {
    let cx = 34 + rand() * (w - 68);
    let cy = rand() * h;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let s = 0; s < 5; s++) {
      cx += (rand() - 0.5) * 28;
      cy += (rand() - 0.5) * 24;
      ctx.lineTo(Math.max(28, Math.min(w - 28, cx)), cy);
    }
    ctx.stroke();
  }

  // Crisp solid edge markings (paint has different thermal emissivity than asphalt)
  ctx.fillStyle = 'rgba(218,218,218,0.68)';
  ctx.fillRect(36, 0, 4, h);
  ctx.fillRect(w - 40, 0, 4, h);

  // Dashed highway centerline
  ctx.fillStyle = 'rgba(232,232,232,0.82)';
  for (let y = 16; y < h; y += 64) {
    ctx.fillRect(w * 0.5 - 2.5, y, 5, 34);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

export function createBuildingFacadeTexture() {
  const sz = 512;
  const c = document.createElement('canvas');
  c.width = sz;
  c.height = sz;
  const ctx = c.getContext('2d');
  const rand = _makeSeededRand(55901);

  // Stucco / precast concrete thermal wall base
  ctx.fillStyle = '#c4c4c4';
  ctx.fillRect(0, 0, sz, sz);

  // Subtle concrete panel mottling & weathering streaks
  for (let i = 0; i < 1600; i++) {
    const x = rand() * sz;
    const y = rand() * sz;
    const v = rand() > 0.5 ? Math.round(205 + rand() * 34) : Math.round(156 + rand() * 32);
    ctx.fillStyle = `rgba(${v},${v},${v},0.16)`;
    ctx.fillRect(x, y, 2 + rand() * 5, 2 + rand() * 4);
  }

  // 4 stories x 4 structural bays
  const rows = 4;
  const cols = 4;
  const cellW = sz / cols;
  const cellH = sz / rows;

  for (let r = 0; r < rows; r++) {
    const ry = r * cellH;
    // Horizontal floor slab / cornice band
    ctx.fillStyle = '#d8d8d8';
    ctx.fillRect(0, ry, sz, 9);
    ctx.fillStyle = '#929292';
    ctx.fillRect(0, ry + 9, sz, 4);

    for (let col = 0; col < cols; col++) {
      const cx = col * cellW;
      // Vertical structural pilaster column
      ctx.fillStyle = '#b4b4b4';
      ctx.fillRect(cx, ry + 13, 12, cellH - 13);
      ctx.fillStyle = '#d2d2d2';
      ctx.fillRect(cx + 12, ry + 13, 3, cellH - 13);

      // Recessed window bay (glass reads cold/dark in FLIR WHOT and crisp bright in BHOT!)
      const wx = cx + 26;
      const wy = ry + 26;
      const ww = cellW - 44;
      const wh = cellH - 52;

      // Exterior recessed reveal + warm lintel/sill
      ctx.fillStyle = '#868686';
      ctx.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
      ctx.fillStyle = '#e0e0e0';
      ctx.fillRect(wx - 6, wy + wh + 2, ww + 12, 7); // projecting sill

      // Cold reflective glass pane (occasional subtly warmer interior room)
      const warmInterior = rand() < 0.22;
      ctx.fillStyle = warmInterior ? '#6e6e6e' : '#2c2c2c';
      ctx.fillRect(wx, wy, ww, wh);

      // Window frame mullions
      ctx.fillStyle = '#9c9c9c';
      ctx.fillRect(wx + ww * 0.5 - 2, wy, 4, wh);
      ctx.fillRect(wx, wy + wh * 0.42, ww, 3);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

export function createRoofTexture() {
  const sz = 256;
  const c = document.createElement('canvas');
  c.width = sz;
  c.height = sz;
  const ctx = c.getContext('2d');
  const rand = _makeSeededRand(31107);

  ctx.fillStyle = '#b6b6b6';
  ctx.fillRect(0, 0, sz, sz);

  // Tar-and-gravel roof membrane speckle
  for (let i = 0; i < 1800; i++) {
    const x = rand() * sz;
    const y = rand() * sz;
    const v = rand() > 0.5 ? Math.round(190 + rand() * 40) : Math.round(132 + rand() * 40);
    ctx.fillStyle = `rgba(${v},${v},${v},0.22)`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Structural tar paper membrane seam lines
  ctx.strokeStyle = 'rgba(78,78,78,0.45)';
  ctx.lineWidth = 2;
  for (let y = 32; y < sz; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(sz, y);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(78,78,78,0.28)';
  for (let x = 64; x < sz; x += 128) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, sz);
    ctx.stroke();
  }

  // Subtle weathered tar patches
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = `rgba(92,92,92,${0.18 + rand() * 0.16})`;
    ctx.fillRect(rand() * (sz - 40), rand() * (sz - 40), 18 + rand() * 34, 14 + rand() * 28);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

export function createMasonryWallTexture() {
  const w = 256;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const rand = _makeSeededRand(99043);

  ctx.fillStyle = '#bcbcbc';
  ctx.fillRect(0, 0, w, h);

  // Staggered cinderblock / concrete courses
  const rows = 6;
  const cols = 8;
  const bw = w / cols;
  const bh = h / rows;
  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (bw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const bx = col * bw + offset;
      const by = r * bh;
      const shade = Math.round(168 + rand() * 44);
      ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
      ctx.fillRect(bx + 1.5, by + 1.5, bw - 3, bh - 3);
    }
  }
  // Top concrete coping bar
  ctx.fillStyle = '#dcdcdc';
  ctx.fillRect(0, 0, w, 10);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}


/* =====================================================================
   6. SHARED HIGH-FIDELITY GEOMETRY & THERMAL MATERIAL ASSET LIBRARY
   ===================================================================== */
export class ThermalAssetLib {
  constructor() {
    this.glowTex = createGlowTexture(0.25);
    this.smokeTex = createGlowTexture(0.42);
    this.strobeTex = createStrobeFlareTexture();
    this.rotorBlurTex = createRotorBlurTexture();
    this.terrainDetailTex = createTerrainDetailTexture();
    this.roadTex = createRoadAsphaltTexture();
    this.facadeTex = createBuildingFacadeTexture();
    this.roofTex = createRoofTexture();
    this.wallTex = createMasonryWallTexture();

    this.geo = {
      box: new THREE.BoxGeometry(1, 1, 1),
      cyl8: new THREE.CylinderGeometry(0.5, 0.5, 1, 8),
      cyl12: new THREE.CylinderGeometry(0.5, 0.5, 1, 12),
      cyl16: new THREE.CylinderGeometry(0.5, 0.5, 1, 16),
      taperLimb: new THREE.CylinderGeometry(0.52, 0.40, 1, 10),
      taperBoot: new THREE.CylinderGeometry(0.46, 0.54, 1, 10),
      taperTube: new THREE.CylinderGeometry(0.40, 0.56, 1, 12),
      sphere8: new THREE.SphereGeometry(0.5, 10, 8),
      sphere12: new THREE.SphereGeometry(0.5, 14, 12),
      hemiDome: new THREE.SphereGeometry(0.5, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62),
      cone8: new THREE.ConeGeometry(0.5, 1, 8),
      cone12: new THREE.ConeGeometry(0.5, 1, 12),
      torus: new THREE.TorusGeometry(0.5, 0.16, 8, 16),
      torusThin: new THREE.TorusGeometry(0.5, 0.08, 6, 14),
      crater: new THREE.CircleGeometry(1, 18),
      ring: new THREE.RingGeometry(0.7, 1.0, 28)
    };
    this.geo.crater.rotateX(-Math.PI / 2);
    this.geo.ring.rotateX(-Math.PI / 2);

    this.mat = {
      glass: new THREE.MeshLambertMaterial({ color: 0x202020 }),
      interiorDark: new THREE.MeshLambertMaterial({ color: 0x343434 }),
      metalDark: new THREE.MeshLambertMaterial({ color: 0x484848 }),
      metalCold: new THREE.MeshLambertMaterial({ color: 0x5c5c5c }),
      sheetMetal: new THREE.MeshLambertMaterial({ color: 0x7c7c7c }),
      sheetMetalAlt: new THREE.MeshLambertMaterial({ color: 0x909090 }),
      canvas: new THREE.MeshLambertMaterial({ color: 0x848484 }),
      canvasRib: new THREE.MeshLambertMaterial({ color: 0x6e6e6e }),
      hullHeli: new THREE.MeshLambertMaterial({ color: 0x747474 }),
      hullHeliDark: new THREE.MeshLambertMaterial({ color: 0x585858 }),
      hullHeliWarm: new THREE.MeshLambertMaterial({ color: 0x9e9e9e }),
      rotorBlade: new THREE.MeshLambertMaterial({ color: 0x8a8a8a }),
      gearCool: new THREE.MeshLambertMaterial({ color: 0x868686, emissive: 0x484848, emissiveIntensity: 0.25 }),
      armorVest: new THREE.MeshLambertMaterial({ color: 0xb2b2b2, emissive: 0x808080, emissiveIntensity: 0.50 }),
      tireWarm: new THREE.MeshLambertMaterial({ color: 0xb6b6b6, emissive: 0x7c7c7c, emissiveIntensity: 0.42 }),
      rimCool: new THREE.MeshLambertMaterial({ color: 0x5a5a5a }),
      brakeHot: new THREE.MeshBasicMaterial({ color: 0xd4d4d4 }),
      uniformWarm: new THREE.MeshLambertMaterial({ color: 0xe2e2e2, emissive: 0xc6c6c6, emissiveIntensity: 0.80 }),
      skinHot: new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0xededed, emissiveIntensity: 0.96 }),
      pilotWarm: new THREE.MeshBasicMaterial({ color: 0xe0e0e0 }),
      engineHot: new THREE.MeshBasicMaterial({ color: 0xf4f4f4 }),
      grilleHot: new THREE.MeshBasicMaterial({ color: 0xfafafa }),
      exhaustBlazing: new THREE.MeshBasicMaterial({ color: 0xffffff }),
      barrelWarm: new THREE.MeshLambertMaterial({ color: 0xa2a2a2, emissive: 0x5a5a5a, emissiveIntensity: 0.22 }),
      warheadCool: new THREE.MeshLambertMaterial({ color: 0x7e7e7e }),
      woodGrip: new THREE.MeshLambertMaterial({ color: 0x6e6e6e }),
      wreckChar: new THREE.MeshLambertMaterial({ color: 0x323232 })
    };
  }

  _addBox(parent, sx, sy, sz, x, y, z, mat) {
    const m = new THREE.Mesh(this.geo.box, mat);
    m.scale.set(sx, sy, sz);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }

  _addCyl(parent, r, h, x, y, z, mat, geo = this.geo.cyl8) {
    const m = new THREE.Mesh(geo, mat);
    m.scale.set(r * 2, h, r * 2);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }

  _addSphere(parent, sx, sy, sz, x, y, z, mat, geo = this.geo.sphere8) {
    const m = new THREE.Mesh(geo, mat);
    m.scale.set(sx, sy, sz);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }

  _buildDetailedWheel(radius, width, tireMat) {
    const spinGroup = new THREE.Group();

    // Main tire carcass
    const tire = new THREE.Mesh(this.geo.cyl16, tireMat);
    tire.rotation.z = Math.PI / 2;
    tire.scale.set(radius * 2, width, radius * 2);
    spinGroup.add(tire);

    // Sidewall shoulder rings for chunkier off-road silhouette
    for (const side of [-1, 1]) {
      const shoulder = new THREE.Mesh(this.geo.torus, tireMat);
      shoulder.rotation.y = Math.PI / 2;
      shoulder.scale.set(radius * 1.48, radius * 1.48, width * 0.72);
      shoulder.position.x = side * width * 0.34;
      spinGroup.add(shoulder);
    }

    // Raised radial tread lugs (visible spinning even from FLIR orbit / Recon Inspector)
    const lugCount = 8;
    for (let i = 0; i < lugCount; i++) {
      const ang = (i / lugCount) * Math.PI * 2;
      const lug = new THREE.Mesh(this.geo.box, this.mat.metalDark);
      lug.scale.set(width * 0.92, radius * 0.11, radius * 0.22);
      lug.position.set(0, Math.cos(ang) * radius * 0.98, Math.sin(ang) * radius * 0.98);
      lug.rotation.x = ang;
      spinGroup.add(lug);
    }

    // Recessed wheel rim + cross spokes + warm brake disc hub
    const rim = new THREE.Mesh(this.geo.cyl12, this.mat.rimCool);
    rim.rotation.z = Math.PI / 2;
    rim.scale.set(radius * 1.12, width * 1.04, radius * 1.12);
    spinGroup.add(rim);

    for (let s = 0; s < 3; s++) {
      const spoke = new THREE.Mesh(this.geo.box, this.mat.sheetMetalAlt);
      spoke.scale.set(width * 1.07, radius * 0.94, radius * 0.14);
      spoke.rotation.x = (s * Math.PI) / 3;
      spinGroup.add(spoke);
    }

    const hub = new THREE.Mesh(this.geo.cyl8, this.mat.brakeHot);
    hub.rotation.z = Math.PI / 2;
    hub.scale.set(radius * 0.44, width * 1.10, radius * 0.44);
    spinGroup.add(hub);

    return spinGroup;
  }

  /* =====================================================================
     SOLDIER MODELS (FRIENDLY SOF / INSURGENT RIFLEMAN / RPG-7 GUNNER)
     ===================================================================== */
  createSoldierModel(role = 'friendly') {
    const root = new THREE.Group();
    const uniformMat = this.mat.uniformWarm.clone();
    const skinMat = this.mat.skinHot.clone();
    const vestMat = this.mat.armorVest.clone();
    const gearMat = this.mat.gearCool.clone();
    const metalMat = this.mat.metalCold;
    const metalDark = this.mat.metalDark;

    const addBox = (p, sx, sy, sz, x, y, z, mat) => this._addBox(p, sx, sy, sz, x, y, z, mat);
    const addCyl = (p, r, h, x, y, z, mat, geo) => this._addCyl(p, r, h, x, y, z, mat, geo);
    const addSph = (p, sx, sy, sz, x, y, z, mat, geo) => this._addSphere(p, sx, sy, sz, x, y, z, mat, geo);

    // Pelvis + tactical battle belt + hip pouches
    const pelvis = new THREE.Group();
    pelvis.position.y = 0.96;
    root.add(pelvis);

    addBox(pelvis, 0.34, 0.17, 0.24, 0, 0, 0, uniformMat);
    addBox(pelvis, 0.37, 0.065, 0.27, 0, 0.055, 0, gearMat); // Battle belt
    addBox(pelvis, 0.08, 0.075, 0.04, 0, 0.055, 0.14, metalMat); // Belt buckle
    addBox(pelvis, 0.10, 0.13, 0.09, -0.19, 0.01, -0.02, gearMat); // Left dump pouch
    addBox(pelvis, 0.16, 0.10, 0.09, 0, 0.02, -0.15, gearMat); // Rear IFAK pouch

    if (role === 'friendly') {
      // Right hip drop-leg holster + pistol grip
      addBox(pelvis, 0.08, 0.15, 0.11, 0.19, -0.03, 0.03, gearMat);
      addBox(pelvis, 0.05, 0.09, 0.045, 0.20, 0.05, 0.05, metalDark);
    } else {
      // Utility pouch & cloth waist sash
      addBox(pelvis, 0.09, 0.11, 0.09, 0.19, 0.01, 0.01, gearMat);
    }

    // Torso (waist pivot)
    const torso = new THREE.Group();
    torso.position.y = 0.08;
    pelvis.add(torso);

    // Sculpted upper & lower torso + trapezius shoulders
    addBox(torso, 0.35, 0.20, 0.23, 0, 0.12, 0, uniformMat);
    addBox(torso, 0.42, 0.32, 0.25, 0, 0.34, 0, uniformMat);
    addSph(torso, 0.44, 0.16, 0.24, 0, 0.49, 0, uniformMat, this.geo.sphere12);

    let antennaPivot = null;
    let scarfTail = null;

    if (role === 'friendly') {
      // JPC Plate Carrier: front/back armor plates + cummerbund + shoulder pads
      addBox(torso, 0.36, 0.34, 0.30, 0, 0.29, 0.005, vestMat);
      addBox(torso, 0.45, 0.16, 0.28, 0, 0.19, 0, vestMat); // Cummerbund
      for (const s of [-1, 1]) {
        addBox(torso, 0.09, 0.07, 0.24, s * 0.15, 0.49, 0, gearMat); // Shoulder straps
      }
      // 3x individual front STANAG magazine pouches + admin pouch + PTT radio
      for (const mx of [-0.105, 0, 0.105]) {
        addBox(torso, 0.082, 0.15, 0.07, mx, 0.19, 0.175, gearMat);
        addBox(torso, 0.072, 0.035, 0.055, mx, 0.275, 0.17, metalDark); // Mag tops
      }
      addBox(torso, 0.18, 0.09, 0.05, 0.01, 0.36, 0.165, gearMat); // Chest admin panel
      addBox(torso, 0.06, 0.08, 0.05, -0.14, 0.38, 0.16, metalDark); // Comms PTT

      // Rear assault hydration pack w/ horizontal MOLLE straps + PRC-152 radio
      addBox(torso, 0.30, 0.38, 0.17, 0, 0.29, -0.21, gearMat);
      addBox(torso, 0.26, 0.16, 0.07, 0, 0.21, -0.30, vestMat);
      for (const sy of [0.18, 0.28, 0.38]) {
        addBox(torso, 0.31, 0.025, 0.18, 0, sy, -0.21, metalDark);
      }
      addBox(torso, 0.08, 0.18, 0.07, -0.15, 0.39, -0.22, metalDark); // Radio brick

      // Articulated whip antenna
      antennaPivot = new THREE.Group();
      antennaPivot.position.set(-0.15, 0.48, -0.22);
      torso.add(antennaPivot);
      const antBase = addCyl(antennaPivot, 0.014, 0.16, 0, 0.08, 0, metalMat);
      antBase.rotation.x = -0.10;
      const antWhip = addCyl(antennaPivot, 0.008, 0.50, 0, 0.38, -0.04, metalMat);
      antWhip.rotation.x = -0.16;
    } else {
      // Insurgent Chicom Chest Rig w/ 4 individual mag pockets & cross-chest strap
      addBox(torso, 0.39, 0.22, 0.28, 0, 0.24, 0.01, vestMat);
      for (const mx of [-0.12, -0.04, 0.04, 0.12]) {
        addBox(torso, 0.062, 0.17, 0.065, mx, 0.23, 0.165, gearMat);
      }
      const strap = addBox(torso, 0.44, 0.055, 0.29, 0, 0.34, 0, gearMat);
      strap.rotation.z = 0.48;

      if (role === 'rpg') {
        // Canvas rocket carrier backpack + 2 spare PG-7V rockets protruding over right shoulder
        const packGroup = new THREE.Group();
        packGroup.position.set(0.03, 0.32, -0.21);
        packGroup.rotation.z = -0.22;
        torso.add(packGroup);

        addBox(packGroup, 0.24, 0.46, 0.14, 0, 0, 0, gearMat);
        for (const rx of [-0.055, 0.055]) {
          addCyl(packGroup, 0.022, 0.22, rx, 0.28, 0, metalMat);
          const spareCone = new THREE.Mesh(this.geo.cone8, this.mat.warheadCool);
          spareCone.scale.set(0.11, 0.24, 0.11);
          spareCone.position.set(rx, 0.45, 0);
          packGroup.add(spareCone);
        }
      } else {
        // Rolled canvas utility pack on lower back
        const roll = addCyl(torso, 0.075, 0.34, 0, 0.15, -0.19, gearMat);
        roll.rotation.z = Math.PI / 2;
      }
    }

    // Neck + Articulated Head Group
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.54, 0);
    torso.add(headGroup);

    addCyl(headGroup, 0.068, 0.11, 0, 0.04, 0, skinMat);
    addSph(headGroup, 0.23, 0.27, 0.24, 0, 0.18, 0.015, skinMat, this.geo.sphere12);
    // Subtle chin/jaw contour
    addBox(headGroup, 0.13, 0.08, 0.10, 0, 0.11, 0.09, skinMat);

    let strobeMat = null;
    let strobeSprite = null;
    if (role === 'friendly') {
      // High-cut FAST ballistic helmet + ARC rails + Peltor ComTac earcups + Dual-tube NVGs
      const helmet = new THREE.Mesh(this.geo.hemiDome, gearMat);
      helmet.scale.set(0.285, 0.27, 0.30);
      helmet.position.set(0, 0.20, -0.01);
      headGroup.add(helmet);

      // ARC rails & ear protection cups
      for (const s of [-1, 1]) {
        addBox(headGroup, 0.025, 0.045, 0.16, s * 0.135, 0.22, -0.01, metalDark);
        addSph(headGroup, 0.055, 0.10, 0.085, s * 0.132, 0.16, -0.005, gearMat); // Earpro cup
      }
      // Boom mic
      const mic = addCyl(headGroup, 0.009, 0.12, -0.085, 0.12, 0.10, metalMat);
      mic.rotation.z = 1.1;
      mic.rotation.x = 0.4;

      // Helmet rear counterweight battery pack
      addBox(headGroup, 0.11, 0.07, 0.055, 0, 0.20, -0.155, metalDark);

      // Front NVG shroud + articulated-looking dual-tube AN/PVS-31 binocular tubes
      addBox(headGroup, 0.07, 0.065, 0.04, 0, 0.245, 0.145, metalMat);
      addBox(headGroup, 0.095, 0.025, 0.05, 0, 0.255, 0.175, metalDark);
      for (const nx of [-0.036, 0.036]) {
        const tube = addCyl(headGroup, 0.022, 0.11, nx, 0.24, 0.205, metalMat);
        tube.rotation.x = Math.PI / 2 - 0.18;
      }

      // Tactical eyepro visor strip
      addBox(headGroup, 0.16, 0.042, 0.05, 0, 0.19, 0.115, this.mat.glass);

      // Top IR Strobe Beacon housing + pulsing flare
      addBox(headGroup, 0.075, 0.035, 0.095, 0, 0.345, -0.02, metalDark);
      strobeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const strobeBulb = addSph(headGroup, 0.12, 0.10, 0.12, 0, 0.375, -0.02, strobeMat);
      strobeBulb.name = 'irStrobeBulb';

      const spMat = new THREE.SpriteMaterial({
        map: this.strobeTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      strobeSprite = new THREE.Sprite(spMat);
      strobeSprite.position.set(0, 0.40, -0.02);
      strobeSprite.scale.set(2.8, 2.8, 1);
      headGroup.add(strobeSprite);
    } else {
      // Layered keffiyeh / shemagh headwrap + neck wrap + articulated trailing scarf tail
      const crown = addSph(headGroup, 0.28, 0.18, 0.28, 0, 0.26, -0.01, gearMat, this.geo.sphere12);
      crown.rotation.x = -0.1;
      const band = new THREE.Mesh(this.geo.torus, vestMat);
      band.rotation.x = Math.PI / 2;
      band.scale.set(0.25, 0.25, 0.22);
      band.position.set(0, 0.24, -0.005);
      headGroup.add(band);

      // Lower face/neck scarf fold
      addCyl(headGroup, 0.098, 0.09, 0, 0.09, 0.02, gearMat, this.geo.cyl12);

      if (role === 'rpg') {
        // Dust goggles resting on forehead
        addBox(headGroup, 0.16, 0.055, 0.05, 0, 0.255, 0.125, metalDark);
      }

      // Articulated scarf tail trailing behind neck
      scarfTail = new THREE.Group();
      scarfTail.position.set(0.05, 0.14, -0.11);
      headGroup.add(scarfTail);
      const tailMesh = addBox(scarfTail, 0.11, 0.24, 0.03, 0, -0.11, -0.03, gearMat);
      tailMesh.rotation.x = 0.28;
    }

    // Articulated Legs: Hip -> Knee -> Ankle -> Boot (with joint spheres & kneepads)
    const makeLeg = (side) => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.125, -0.04, 0);
      pelvis.add(hip);

      addSph(hip, 0.16, 0.16, 0.16, 0, 0, 0, uniformMat);
      addCyl(hip, 0.094, 0.43, 0, -0.215, 0, uniformMat, this.geo.taperLimb);
      // Cargo pocket on outer thigh
      addBox(hip, 0.045, 0.15, 0.12, side * 0.082, -0.20, 0.01, gearMat);

      const knee = new THREE.Group();
      knee.position.set(0, -0.43, 0);
      hip.add(knee);

      addSph(knee, 0.145, 0.145, 0.145, 0, 0, 0, uniformMat);
      if (role === 'friendly') {
        // Hard-shell tactical kneepad
        addBox(knee, 0.10, 0.11, 0.06, 0, 0.01, 0.072, gearMat);
      }
      addCyl(knee, 0.076, 0.40, 0, -0.20, 0, uniformMat, this.geo.taperLimb);

      const ankle = new THREE.Group();
      ankle.position.set(0, -0.39, 0);
      knee.add(ankle);

      // Detailed combat boot (collar + vamp + toe cap + sole)
      addCyl(ankle, 0.068, 0.12, 0, -0.02, 0, gearMat, this.geo.taperBoot);
      addBox(ankle, 0.125, 0.09, 0.23, 0, -0.08, 0.055, gearMat);
      addSph(ankle, 0.12, 0.085, 0.11, 0, -0.085, 0.145, gearMat);
      addBox(ankle, 0.132, 0.032, 0.26, 0, -0.125, 0.06, metalDark); // Treaded boot sole

      return { hip, knee, ankle };
    };
    const leftLeg = makeLeg(-1);
    const rightLeg = makeLeg(1);

    // Articulated Arms: Shoulder -> Elbow -> Wrist -> Hand (with shoulder caps & elbow pads)
    const makeArm = (side) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.255, 0.44, 0);
      torso.add(shoulder);

      addSph(shoulder, 0.145, 0.145, 0.145, 0, 0, 0, uniformMat);
      if (role === 'friendly') {
        addBox(shoulder, 0.035, 0.09, 0.08, side * 0.072, -0.08, 0, vestMat); // Shoulder Velcro patch
      }
      addCyl(shoulder, 0.070, 0.30, 0, -0.15, 0, uniformMat, this.geo.taperLimb);

      const elbow = new THREE.Group();
      elbow.position.set(0, -0.29, 0);
      shoulder.add(elbow);

      addSph(elbow, 0.115, 0.115, 0.115, 0, 0, 0, uniformMat);
      if (role === 'friendly') {
        addBox(elbow, 0.08, 0.08, 0.05, 0, 0, -0.052, gearMat); // Elbow pad
      }
      addCyl(elbow, 0.058, 0.27, 0, -0.13, 0, uniformMat, this.geo.taperLimb);

      const wrist = new THREE.Group();
      wrist.position.set(0, -0.265, 0);
      elbow.add(wrist);

      if (role === 'friendly') {
        // Tactical watch on left wrist + gloved hand
        if (side === -1) addBox(wrist, 0.045, 0.035, 0.055, 0, 0.03, 0.035, metalDark);
        addSph(wrist, 0.095, 0.105, 0.095, 0, -0.03, 0.01, gearMat);
      } else {
        addSph(wrist, 0.095, 0.105, 0.095, 0, -0.03, 0.01, skinMat);
      }

      return { shoulder, elbow, wrist };
    };
    const leftArm = makeArm(-1);
    const rightArm = makeArm(1);

    // Weapon Group (pivots for recoil & aiming)
    const weaponGroup = new THREE.Group();
    weaponGroup.position.set(0.16, 0.34, 0.30);
    torso.add(weaponGroup);

    let muzzlePos = new THREE.Vector3(0, 0.04, 0.85);
    if (role === 'rpg') {
      // RPG-7V: launch tube, wood heat shield, Venturi rear cone, PGO-7 scope, dual grips, PG-7V warhead
      const tube = addCyl(weaponGroup, 0.044, 1.34, 0.06, 0.14, 0.02, metalMat, this.geo.cyl12);
      tube.rotation.x = Math.PI / 2;

      const heatShield = addCyl(weaponGroup, 0.056, 0.44, 0.06, 0.14, -0.08, this.mat.woodGrip, this.geo.cyl12);
      heatShield.rotation.x = Math.PI / 2;

      const coneRear = new THREE.Mesh(this.geo.cone12, metalMat);
      coneRear.rotation.x = -Math.PI / 2;
      coneRear.scale.set(0.16, 0.24, 0.16);
      coneRear.position.set(0.06, 0.14, -0.68);
      weaponGroup.add(coneRear);

      // Dual pistol grips + PGO-7 side optical sight
      addBox(weaponGroup, 0.038, 0.13, 0.05, 0.06, 0.05, 0.26, this.mat.woodGrip);
      addBox(weaponGroup, 0.038, 0.12, 0.05, 0.06, 0.05, 0.06, this.mat.woodGrip);
      const scope = addCyl(weaponGroup, 0.026, 0.16, -0.02, 0.19, 0.18, metalDark);
      scope.rotation.x = Math.PI / 2;

      // Sculpted PG-7V warhead: booster stem + shoulder + nose cone + piezo fuse
      const stem = addCyl(weaponGroup, 0.036, 0.16, 0.06, 0.14, 0.72, metalDark);
      stem.rotation.x = Math.PI / 2;
      const bulb = addSph(weaponGroup, 0.155, 0.155, 0.24, 0.06, 0.14, 0.85, this.mat.warheadCool, this.geo.sphere12);
      bulb.name = 'rpgBulb';
      const nose = new THREE.Mesh(this.geo.cone12, this.mat.warheadCool);
      nose.rotation.x = Math.PI / 2;
      nose.scale.set(0.14, 0.24, 0.14);
      nose.position.set(0.06, 0.14, 1.01);
      weaponGroup.add(nose);
      const fuse = addCyl(weaponGroup, 0.012, 0.09, 0.06, 0.14, 1.14, metalMat);
      fuse.rotation.x = Math.PI / 2;

      muzzlePos.set(0.06, 0.14, 1.18);
    } else if (role === 'friendly') {
      // M4A1 SOPMOD Block II: receiver, quad-rail, suppressor, EOTech + magnifier, PEQ-15, foregrip, Crane stock
      addBox(weaponGroup, 0.058, 0.095, 0.34, 0, 0, 0.02, metalDark); // Upper/lower receiver
      addBox(weaponGroup, 0.056, 0.072, 0.28, 0, 0.012, 0.31, metalMat); // Rail handguard
      const barrel = addCyl(weaponGroup, 0.018, 0.20, 0, 0.02, 0.50, metalMat);
      barrel.rotation.x = Math.PI / 2;
      // Suppressor (slightly warm thermal signature)
      const supp = addCyl(weaponGroup, 0.028, 0.24, 0, 0.02, 0.68, this.mat.barrelWarm, this.geo.cyl12);
      supp.rotation.x = Math.PI / 2;
      // Optic + PEQ-15 IR laser box + vertical foregrip
      addBox(weaponGroup, 0.044, 0.062, 0.11, 0, 0.078, 0.04, gearMat);
      addBox(weaponGroup, 0.046, 0.036, 0.09, 0, 0.062, 0.34, gearMat); // PEQ-15
      addBox(weaponGroup, 0.032, 0.10, 0.036, 0, -0.065, 0.32, gearMat); // Vertical foregrip
      // Pistol grip + STANAG mag + buffer tube + Crane stock
      const pGrip = addBox(weaponGroup, 0.038, 0.11, 0.048, 0, -0.085, -0.07, gearMat);
      pGrip.rotation.x = -0.25;
      const mag = addBox(weaponGroup, 0.038, 0.17, 0.068, 0, -0.105, 0.12, gearMat);
      mag.rotation.x = 0.14;
      const buf = addCyl(weaponGroup, 0.022, 0.24, 0, 0.01, -0.24, metalMat);
      buf.rotation.x = Math.PI / 2;
      addBox(weaponGroup, 0.056, 0.12, 0.19, 0, -0.015, -0.32, gearMat);

      muzzlePos.set(0, 0.02, 0.84);
    } else {
      // AK-47 / AKM: stamped receiver, wood handguard & stock, gas tube, curved banana mag, front sight tower
      addBox(weaponGroup, 0.058, 0.092, 0.36, 0, 0, 0.02, metalDark);
      addBox(weaponGroup, 0.054, 0.082, 0.22, 0, 0.0, 0.31, this.mat.woodGrip);
      const stock = addBox(weaponGroup, 0.048, 0.11, 0.26, 0, -0.025, -0.27, this.mat.woodGrip);
      stock.rotation.x = 0.08;
      const pGrip = addBox(weaponGroup, 0.036, 0.11, 0.045, 0, -0.085, -0.09, this.mat.woodGrip);
      pGrip.rotation.x = -0.28;
      // Gas tube + barrel + front sight post
      const gas = addCyl(weaponGroup, 0.015, 0.24, 0, 0.052, 0.33, metalMat);
      gas.rotation.x = Math.PI / 2;
      const barrel = addCyl(weaponGroup, 0.016, 0.36, 0, 0.02, 0.56, this.mat.barrelWarm);
      barrel.rotation.x = Math.PI / 2;
      addBox(weaponGroup, 0.022, 0.065, 0.03, 0, 0.055, 0.68, metalMat);
      // Iconic curved banana magazine (two angled segments)
      const magTop = addBox(weaponGroup, 0.040, 0.13, 0.066, 0, -0.085, 0.14, metalMat);
      magTop.rotation.x = 0.22;
      const magBot = addBox(weaponGroup, 0.038, 0.11, 0.064, 0, -0.175, 0.18, metalMat);
      magBot.rotation.x = 0.46;

      muzzlePos.set(0, 0.02, 0.78);
    }

    const mfMat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const muzzleFlash = new THREE.Sprite(mfMat);
    muzzleFlash.position.copy(muzzlePos);
    muzzleFlash.scale.set(1.4, 1.4, 1);
    weaponGroup.add(muzzleFlash);

    rightArm.shoulder.rotation.x = role === 'rpg' ? -1.45 : -1.08;
    rightArm.elbow.rotation.x = -0.55;
    leftArm.shoulder.rotation.x = role === 'rpg' ? -1.35 : -1.05;
    leftArm.shoulder.rotation.y = 0.42;
    leftArm.elbow.rotation.x = -0.45;

    root.scale.setScalar(1.38);

    return {
      root,
      pelvis,
      torso,
      headGroup,
      leftLeg,
      rightLeg,
      leftArm,
      rightArm,
      weaponGroup,
      antennaPivot,
      scarfTail,
      muzzleFlash,
      strobeMat,
      strobeSprite,
      mats: { uniformMat, skinMat, vestMat, gearMat }
    };
  }

  /* =====================================================================
     4x4 PICKUP TECHNICAL (DSHK 12.7MM + ARTICULATED GUNNER & SUSPENSION)
     ===================================================================== */
  createTechnicalModel() {
    const root = new THREE.Group();
    const bodyMat = this.mat.sheetMetal.clone();
    const hoodMat = this.mat.engineHot.clone();
    const tireMat = this.mat.tireWarm.clone();
    const exhaustMat = this.mat.exhaustBlazing.clone();

    const addBox = (p, sx, sy, sz, x, y, z, mat) => this._addBox(p, sx, sy, sz, x, y, z, mat);
    const addCyl = (p, r, h, x, y, z, mat, geo) => this._addCyl(p, r, h, x, y, z, mat, geo);
    const addSph = (p, sx, sy, sz, x, y, z, mat, geo) => this._addSphere(p, sx, sy, sz, x, y, z, mat, geo);

    // Axles & Drivetrain (unsprung, stays planted with wheels)
    for (const az of [1.54, -1.54]) {
      const axle = addCyl(root, 0.085, 2.02, 0, 0.48, az, this.mat.metalDark);
      axle.rotation.z = Math.PI / 2;
      addSph(root, 0.30, 0.28, 0.30, 0, 0.48, az, this.mat.metalCold); // Diff pumpkin
    }
    const driveshaft = addCyl(root, 0.055, 3.0, 0, 0.56, 0, this.mat.metalCold);
    driveshaft.rotation.x = Math.PI / 2;

    // Wheels (front pair has steering pivots!)
    const wheels = [];
    const frontSteerPivots = [];
    const wheelOffsets = [
      [-1.04, 0.48, 1.54, true],
      [1.04, 0.48, 1.54, true],
      [-1.04, 0.48, -1.54, false],
      [1.04, 0.48, -1.54, false]
    ];
    for (const [wx, wy, wz, isFront] of wheelOffsets) {
      const mount = new THREE.Group();
      mount.position.set(wx, wy, wz);
      root.add(mount);
      const spin = this._buildDetailedWheel(0.47, 0.34, tireMat);
      mount.add(spin);
      wheels.push(spin);
      if (isFront) frontSteerPivots.push(mount);
    }

    // Sprung Chassis Group (rolls/heaves on suspension & weapon recoil!)
    const chassis = new THREE.Group();
    root.add(chassis);

    // Ladder frame rails & under-hood hot engine sump + catalytic exhaust run
    for (const sx of [-0.62, 0.62]) {
      addBox(chassis, 0.14, 0.22, 4.90, sx, 0.72, 0, this.mat.metalDark);
    }
    addBox(chassis, 1.88, 0.20, 4.86, 0, 0.78, 0, this.mat.metalCold);
    addBox(chassis, 0.92, 0.32, 1.15, 0, 0.88, 1.58, hoodMat); // Hot engine block underside

    // Glowing exhaust pipe + hot muffler + angled tailpipe
    const exhRun = addCyl(chassis, 0.055, 3.6, -0.58, 0.62, -0.25, exhaustMat);
    exhRun.rotation.x = Math.PI / 2;
    const muffler = addCyl(chassis, 0.12, 0.72, -0.64, 0.60, -1.25, exhaustMat);
    muffler.rotation.x = Math.PI / 2;
    const tailPipe = addCyl(chassis, 0.068, 0.68, -0.78, 0.56, -2.35, exhaustMat);
    tailPipe.rotation.x = Math.PI / 2;

    // Front Hood, Flared Fenders, Radiator Grille, Headlights & Heavy Bullbar/Winch
    addBox(chassis, 1.92, 0.56, 1.66, 0, 1.14, 1.56, bodyMat);
    addBox(chassis, 1.50, 0.14, 1.28, 0, 1.42, 1.58, hoodMat); // Hot hood core
    for (const lz of [1.25, 1.55, 1.85]) {
      addBox(chassis, 1.24, 0.04, 0.08, 0, 1.49, lz, this.mat.grilleHot); // Hot hood louvers
    }
    addBox(chassis, 1.42, 0.38, 0.12, 0, 1.10, 2.40, this.mat.grilleHot); // Blazing radiator grille
    for (let gx = -0.52; gx <= 0.52; gx += 0.26) {
      addBox(chassis, 0.04, 0.36, 0.15, gx, 1.10, 2.41, this.mat.metalDark); // Grille bars
    }
    for (const sx of [-0.80, 0.80]) {
      addBox(chassis, 0.26, 0.18, 0.12, sx, 1.16, 2.38, this.mat.engineHot); // Warm headlights
    }
    // Steel front bumper + A-frame bullbar + winch drum
    addBox(chassis, 2.12, 0.24, 0.30, 0, 0.76, 2.52, this.mat.sheetMetalAlt);
    addBox(chassis, 1.22, 0.08, 0.08, 0, 1.32, 2.58, this.mat.metalCold);
    for (const sx of [-0.58, 0.58]) {
      addBox(chassis, 0.08, 0.52, 0.08, sx, 1.06, 2.58, this.mat.metalCold);
    }
    const winch = addCyl(chassis, 0.10, 0.44, 0, 0.88, 2.58, this.mat.metalDark);
    winch.rotation.z = Math.PI / 2;

    // Flared wheel arches + mudflaps
    for (const [fx, fz] of [[-1.02, 1.54], [1.02, 1.54], [-1.02, -1.54], [1.02, -1.54]]) {
      addBox(chassis, 0.22, 0.12, 1.14, fx, 1.04, fz, this.mat.metalDark);
      addBox(chassis, 0.26, 0.32, 0.05, fx, 0.66, fz - 0.58, this.mat.metalDark); // Mudflap
    }

    // Cab: Pillars, Recessed Cool Glass, Interior Dash & Warm Driver Silhouette, Mirrors
    addBox(chassis, 1.92, 0.50, 1.50, 0, 1.14, 0.16, bodyMat); // Lower doors
    addBox(chassis, 1.90, 0.12, 1.44, 0, 2.04, 0.08, bodyMat); // Cab roof
    addBox(chassis, 1.72, 0.10, 0.90, 0, 2.12, 0.06, this.mat.sheetMetalAlt); // Roof rack tray
    // A & B pillars
    for (const sx of [-0.88, 0.88]) {
      const aPil = addBox(chassis, 0.11, 0.68, 0.11, sx, 1.70, 0.78, bodyMat);
      aPil.rotation.x = -0.34;
      addBox(chassis, 0.12, 0.68, 0.16, sx, 1.70, -0.50, bodyMat);
      // Side mirror arm + housing
      addBox(chassis, 0.24, 0.05, 0.05, sx * 1.14, 1.46, 0.66, this.mat.metalDark);
      addBox(chassis, 0.10, 0.20, 0.14, sx * 1.24, 1.50, 0.66, this.mat.metalCold);
    }
    const ws = addBox(chassis, 1.66, 0.60, 0.07, 0, 1.70, 0.80, this.mat.glass);
    ws.rotation.x = -0.34;
    addBox(chassis, 1.84, 0.50, 0.98, 0, 1.68, 0.14, this.mat.glass); // Side windows
    addBox(chassis, 1.62, 0.44, 0.07, 0, 1.68, -0.56, this.mat.glass); // Rear cab window
    // Warm seated driver silhouette inside cab
    addBox(chassis, 0.42, 0.44, 0.28, -0.42, 1.46, 0.10, this.mat.pilotWarm);
    addSph(chassis, 0.26, 0.28, 0.26, -0.42, 1.80, 0.12, this.mat.skinHot);

    // Pickup Cargo Bed (distinct side walls, floor, tailgate, ammo crates, spare wheel)
    addBox(chassis, 1.94, 0.16, 1.92, 0, 0.92, -1.54, bodyMat); // Bed floor
    for (const sx of [-0.90, 0.90]) {
      addBox(chassis, 0.14, 0.56, 1.92, sx, 1.22, -1.54, bodyMat);
    }
    addBox(chassis, 1.94, 0.54, 0.12, 0, 1.21, -2.46, bodyMat); // Tailgate
    addBox(chassis, 2.04, 0.20, 0.22, 0, 0.74, -2.54, this.mat.sheetMetalAlt); // Rear bumper
    // Ammo boxes stowed in pickup bed
    addBox(chassis, 0.52, 0.30, 0.36, 0.54, 1.15, -1.04, this.mat.metalCold);
    addBox(chassis, 0.46, 0.26, 0.34, -0.56, 1.13, -1.96, this.mat.sheetMetalAlt);

    // Heavy Rollbar Cage behind cab + dual roof spotlights
    addBox(chassis, 1.82, 0.12, 0.12, 0, 2.12, -0.62, this.mat.metalCold);
    for (const sx of [-0.82, 0.82]) {
      addBox(chassis, 0.10, 0.84, 0.10, sx, 1.72, -0.62, this.mat.metalCold);
      const brace = addBox(chassis, 0.09, 0.92, 0.09, sx, 1.66, -1.02, this.mat.metalCold);
      brace.rotation.x = 0.78;
      addCyl(chassis, 0.10, 0.12, sx * 0.55, 2.22, -0.58, this.mat.sheetMetalAlt);
    }

    // Articulated Whip Antenna on bed corner
    const antennaPivot = new THREE.Group();
    antennaPivot.position.set(0.86, 1.50, -2.38);
    chassis.add(antennaPivot);
    const antShaft = addCyl(antennaPivot, 0.018, 1.65, 0, 0.82, 0, this.mat.metalCold);
    antShaft.rotation.x = -0.10;

    // 360° Turret Pedestal + Elevating DShK 12.7mm + Recoil Assembly + Articulated Gunner
    const turret = new THREE.Group();
    turret.position.set(0, 1.02, -1.46);
    chassis.add(turret);

    // Tripod base + pedestal post + pintle yoke
    addCyl(turret, 0.10, 1.24, 0, 0.62, 0, this.mat.metalCold, this.geo.cyl12);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const leg = addBox(turret, 0.07, 0.78, 0.07, Math.sin(a) * 0.24, 0.28, Math.cos(a) * 0.24, this.mat.metalDark);
      leg.rotation.y = a;
      leg.rotation.x = -0.58;
    }

    // Elevating gun cradle (pitches up/down to track target elevation)
    const gunPitch = new THREE.Group();
    gunPitch.position.set(0, 1.26, 0);
    turret.add(gunPitch);

    // Armored gun shield w/ sighting notch
    addBox(gunPitch, 0.74, 0.56, 0.06, 0, 0.08, 0.34, this.mat.sheetMetalAlt);
    addBox(gunPitch, 0.16, 0.22, 0.09, 0, 0.26, 0.34, this.mat.interiorDark);

    // Recoiling receiver & finned 12.7mm heavy barrel
    const gunRecoil = new THREE.Group();
    gunPitch.add(gunRecoil);

    addBox(gunRecoil, 0.20, 0.22, 0.78, 0, 0.02, 0.12, this.mat.metalDark);
    const barrel = addCyl(gunRecoil, 0.044, 1.28, 0, 0.04, 1.06, this.mat.barrelWarm, this.geo.cyl12);
    barrel.rotation.x = Math.PI / 2;
    // Cooling fins along DShK barrel
    for (let fz = 0.62; fz <= 1.10; fz += 0.10) {
      const fin = addCyl(gunRecoil, 0.066, 0.03, 0, 0.04, fz, this.mat.metalCold);
      fin.rotation.x = Math.PI / 2;
    }
    // Iconic rectangular DShK muzzle brake
    addBox(gunRecoil, 0.13, 0.11, 0.22, 0, 0.04, 1.72, this.mat.metalDark);
    // Side ammo box + brass feed belt + twin spade grips
    addBox(gunRecoil, 0.28, 0.24, 0.26, -0.26, -0.02, 0.14, this.mat.sheetMetalAlt);
    addBox(gunRecoil, 0.14, 0.07, 0.14, -0.14, 0.04, 0.14, this.mat.barrelWarm);
    for (const gx of [-0.12, 0.12]) {
      addCyl(gunRecoil, 0.022, 0.18, gx, 0.0, -0.32, this.mat.woodGrip);
    }

    const mfMat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const muzzleFlash = new THREE.Sprite(mfMat);
    muzzleFlash.position.set(0, 0.04, 1.92);
    muzzleFlash.scale.set(2.5, 2.5, 1);
    gunRecoil.add(muzzleFlash);

    // Articulated DShK Gunner standing in bed holding spade grips
    const gunnerRoot = new THREE.Group();
    gunnerRoot.position.set(0, 0.02, -0.62);
    turret.add(gunnerRoot);

    for (const sx of [-0.14, 0.14]) {
      addCyl(gunnerRoot, 0.085, 0.68, sx, 0.34, 0, this.mat.uniformWarm, this.geo.taperLimb);
    }
    const gunnerTorso = new THREE.Group();
    gunnerTorso.position.set(0, 0.68, 0);
    gunnerRoot.add(gunnerTorso);
    addBox(gunnerTorso, 0.42, 0.48, 0.25, 0, 0.24, 0, this.mat.uniformWarm);
    addBox(gunnerTorso, 0.40, 0.26, 0.27, 0, 0.25, 0.01, this.mat.armorVest);

    const gunnerHead = new THREE.Group();
    gunnerHead.position.set(0, 0.52, 0.02);
    gunnerTorso.add(gunnerHead);
    addSph(gunnerHead, 0.25, 0.28, 0.26, 0, 0.14, 0, this.mat.skinHot, this.geo.sphere12);
    addSph(gunnerHead, 0.28, 0.17, 0.28, 0, 0.22, -0.01, this.mat.gearCool, this.geo.sphere12);

    const gunnerArms = [];
    for (const sx of [-1, 1]) {
      const sh = new THREE.Group();
      sh.position.set(sx * 0.24, 0.42, 0.04);
      sh.rotation.x = -1.18;
      sh.rotation.y = -sx * 0.22;
      gunnerTorso.add(sh);
      addCyl(sh, 0.062, 0.28, 0, -0.14, 0, this.mat.uniformWarm);
      const el = new THREE.Group();
      el.position.set(0, -0.28, 0);
      el.rotation.x = -0.35;
      sh.add(el);
      addCyl(el, 0.052, 0.25, 0, -0.12, 0, this.mat.uniformWarm);
      addSph(el, 0.09, 0.09, 0.09, 0, -0.25, 0, this.mat.skinHot);
      gunnerArms.push({ sh, el });
    }

    root.scale.setScalar(1.25);

    return {
      root,
      chassis,
      wheels,
      frontSteerPivots,
      turret,
      gunPitch,
      gunRecoil,
      antennaPivot,
      gunner: { root: gunnerRoot, torso: gunnerTorso, head: gunnerHead, arms: gunnerArms },
      muzzleFlash,
      gunnerParts: [gunnerRoot],
      mats: { bodyMat, hoodMat, tireMat, exhaustMat }
    };
  }

  /* =====================================================================
     6x6 TROOP CARGO TRUCK (ARTICULATED TAILGATE, STEERING & TROOPS)
     ===================================================================== */
  createCargoTruckModel() {
    const root = new THREE.Group();
    const bodyMat = this.mat.sheetMetal.clone();
    const hoodMat = this.mat.engineHot.clone();
    const tireMat = this.mat.tireWarm.clone();
    const exhaustMat = this.mat.exhaustBlazing.clone();

    const addBox = (p, sx, sy, sz, x, y, z, mat) => this._addBox(p, sx, sy, sz, x, y, z, mat);
    const addCyl = (p, r, h, x, y, z, mat, geo) => this._addCyl(p, r, h, x, y, z, mat, geo);
    const addSph = (p, sx, sy, sz, x, y, z, mat, geo) => this._addSphere(p, sx, sy, sz, x, y, z, mat, geo);

    // 3 Solid Axles + Differentials + Driveshaft
    const zAxles = [2.35, -1.25, -2.55];
    for (const wz of zAxles) {
      const ax = addCyl(root, 0.11, 2.46, 0, 0.58, wz, this.mat.metalDark);
      ax.rotation.z = Math.PI / 2;
      addSph(root, 0.36, 0.34, 0.36, 0, 0.58, wz, this.mat.metalCold);
    }
    const shaft = addCyl(root, 0.075, 5.0, 0, 0.68, -0.1, this.mat.metalCold);
    shaft.rotation.x = Math.PI / 2;

    // 6x6 Detailed Wheels (front axle steers!)
    const wheels = [];
    const frontSteerPivots = [];
    for (let ai = 0; ai < zAxles.length; ai++) {
      const wz = zAxles[ai];
      for (const side of [-1.24, 1.24]) {
        const mount = new THREE.Group();
        mount.position.set(side, 0.58, wz);
        root.add(mount);
        const spin = this._buildDetailedWheel(0.57, 0.42, tireMat);
        mount.add(spin);
        wheels.push(spin);
        if (ai === 0) frontSteerPivots.push(mount);
      }
    }

    // Sprung Chassis Group
    const chassis = new THREE.Group();
    root.add(chassis);

    // Heavy dual-rail chassis + dual cylindrical fuel tanks + spare tire rack
    for (const sx of [-0.74, 0.74]) {
      addBox(chassis, 0.18, 0.30, 7.25, sx, 0.94, 0, this.mat.metalDark);
    }
    addBox(chassis, 2.26, 0.24, 7.18, 0, 1.02, 0, this.mat.metalCold);
    for (const sx of [-1.08, 1.08]) {
      const tank = addCyl(chassis, 0.26, 1.22, sx, 0.88, 0.38, this.mat.sheetMetalAlt, this.geo.cyl12);
      tank.rotation.x = Math.PI / 2;
      addBox(chassis, 0.36, 0.06, 0.58, sx * 1.04, 0.72, 1.28, this.mat.metalDark); // Cab side step
    }
    // Under-chassis hot engine sump
    addBox(chassis, 1.15, 0.36, 1.38, 0, 1.08, 2.50, hoodMat);

    // Hood, Radiator Grille, Headlight Guards & Heavy Front Bumper
    addBox(chassis, 2.08, 0.88, 1.78, 0, 1.58, 2.52, bodyMat);
    addBox(chassis, 1.62, 0.18, 1.36, 0, 2.02, 2.56, hoodMat); // Blazing engine hood
    for (const sx of [-1.05, 1.05]) {
      // Side engine louvers
      for (const lz of [2.15, 2.45, 2.75]) {
        addBox(chassis, 0.06, 0.34, 0.12, sx, 1.64, lz, this.mat.grilleHot);
      }
      // Front mudguards / fenders
      addBox(chassis, 0.44, 0.14, 1.48, sx * 1.08, 1.32, 2.38, this.mat.metalCold);
    }
    addBox(chassis, 1.72, 0.64, 0.12, 0, 1.56, 3.43, this.mat.grilleHot);
    for (let gx = -0.68; gx <= 0.68; gx += 0.22) {
      addBox(chassis, 0.045, 0.62, 0.16, gx, 1.56, 3.44, this.mat.metalDark);
    }
    addBox(chassis, 2.48, 0.36, 0.32, 0, 0.98, 3.56, this.mat.sheetMetalAlt);
    for (const sx of [-0.94, 0.94]) {
      addBox(chassis, 0.28, 0.22, 0.14, sx, 1.24, 3.48, this.mat.engineHot); // Headlights
      addBox(chassis, 0.12, 0.12, 0.20, sx * 0.72, 0.98, 3.74, this.mat.metalDark); // Tow hooks
    }

    // Military Cab + Recessed Windshield + Roof Hatch + Wing Mirrors + Warm Driver
    addBox(chassis, 2.26, 0.74, 1.60, 0, 1.54, 0.96, bodyMat);
    addBox(chassis, 2.24, 0.14, 1.56, 0, 2.66, 0.94, bodyMat);
    addBox(chassis, 0.72, 0.10, 0.72, 0.42, 2.74, 0.92, this.mat.sheetMetalAlt); // Roof hatch
    for (const sx of [-1.06, 1.06]) {
      addBox(chassis, 0.14, 0.74, 0.16, sx, 2.24, 1.68, bodyMat);
      addBox(chassis, 0.14, 0.74, 0.22, sx, 2.24, 0.24, bodyMat);
      // Tall wing mirror assembly
      addBox(chassis, 0.28, 0.05, 0.05, sx * 1.18, 2.38, 1.52, this.mat.metalDark);
      addBox(chassis, 0.28, 0.05, 0.05, sx * 1.18, 1.98, 1.52, this.mat.metalDark);
      addBox(chassis, 0.10, 0.42, 0.16, sx * 1.30, 2.18, 1.52, this.mat.metalCold);
    }
    addBox(chassis, 1.98, 0.62, 0.10, 0, 2.24, 1.76, this.mat.glass);
    addBox(chassis, 2.18, 0.56, 1.12, 0, 2.24, 0.98, this.mat.glass);
    // Warm driver + passenger silhouettes
    addBox(chassis, 0.44, 0.46, 0.30, -0.52, 2.04, 0.94, this.mat.pilotWarm);
    addSph(chassis, 0.28, 0.30, 0.28, -0.52, 2.40, 0.96, this.mat.skinHot);
    addBox(chassis, 0.42, 0.44, 0.28, 0.52, 2.02, 0.96, this.mat.pilotWarm);
    addSph(chassis, 0.26, 0.28, 0.26, 0.52, 2.38, 0.98, this.mat.skinHot);

    // Tall Heat-Shielded Vertical Exhaust Stack w/ Curved Rain Cap
    const stack = addCyl(chassis, 0.088, 2.24, 1.24, 2.04, 0.12, exhaustMat, this.geo.cyl12);
    const shield = addCyl(chassis, 0.13, 1.25, 1.24, 1.95, 0.12, this.mat.metalCold, this.geo.cyl8);
    shield.scale.set(0.24, 1.25, 0.24);
    const stackTip = addCyl(chassis, 0.088, 0.28, 1.28, 3.22, 0.06, exhaustMat);
    stackTip.rotation.z = -0.55;

    // Articulated Cab Radio Whip Antenna
    const antennaPivot = new THREE.Group();
    antennaPivot.position.set(-1.12, 2.66, 0.24);
    chassis.add(antennaPivot);
    const ant = addCyl(antennaPivot, 0.018, 1.55, 0, 0.76, 0, this.mat.metalCold);
    ant.rotation.x = -0.08;

    // Cargo Bed + Arched Canvas Canopy w/ Structural Bows
    addBox(chassis, 2.44, 0.20, 4.18, 0, 1.24, -1.78, bodyMat); // Floor
    for (const sx of [-1.16, 1.16]) {
      addBox(chassis, 0.12, 0.68, 4.16, sx, 1.62, -1.78, bodyMat); // Slatted sideboards
      for (const sz of [-3.3, -2.3, -1.3, -0.3]) {
        addBox(chassis, 0.16, 0.68, 0.10, sx, 1.62, sz, this.mat.metalDark);
      }
    }
    addBox(chassis, 2.42, 0.70, 0.12, 0, 1.62, 0.28, bodyMat); // Front headboard

    // Arched multi-facet canvas canopy (walls + beveled shoulders + curved roof crown)
    for (const sx of [-1.14, 1.14]) {
      addBox(chassis, 0.10, 1.16, 4.02, sx, 2.52, -1.78, this.mat.canvas);
      const bevel = addBox(chassis, 0.44, 0.12, 4.02, sx * 0.85, 3.22, -1.78, this.mat.canvas);
      bevel.rotation.z = sx > 0 ? -0.56 : 0.56;
    }
    addBox(chassis, 1.66, 0.12, 4.02, 0, 3.35, -1.78, this.mat.canvas); // Canopy roof crown
    addBox(chassis, 2.30, 1.38, 0.10, 0, 2.62, 0.22, this.mat.canvas); // Front canvas bulkhead
    // Structural exterior canopy ribs
    for (let rz = -3.6; rz <= 0.1; rz += 0.92) {
      addBox(chassis, 2.42, 1.20, 0.08, 0, 2.52, rz, this.mat.canvasRib);
      addBox(chassis, 1.72, 0.16, 0.09, 0, 3.36, rz, this.mat.canvasRib);
    }

    // Interior bench seats + seated warm troop silhouettes (hidden when dismounted)
    const troopGroup = new THREE.Group();
    chassis.add(troopGroup);
    for (const sx of [-0.76, 0.76]) {
      addBox(chassis, 0.36, 0.10, 3.6, sx, 1.66, -1.78, this.mat.woodGrip);
      for (const tz of [-0.65, -1.65, -2.65]) {
        addBox(troopGroup, 0.36, 0.48, 0.26, sx, 1.96, tz, this.mat.uniformWarm);
        addSph(troopGroup, 0.24, 0.26, 0.24, sx, 2.34, tz, this.mat.skinHot);
      }
    }

    // Articulated Hinged Rear Tailgate (pivots at bottom edge z = -3.86)
    const tailgate = new THREE.Group();
    tailgate.position.set(0, 1.28, -3.86);
    chassis.add(tailgate);
    addBox(tailgate, 2.36, 0.68, 0.12, 0, 0.34, 0, bodyMat);
    for (const sx of [-0.82, 0, 0.82]) {
      addBox(tailgate, 0.10, 0.72, 0.16, sx, 0.34, -0.02, this.mat.metalDark); // Tailgate latches/ribs
    }

    // Articulated Rear Canvas Flap (rolls/lifts up on dismount)
    const canvasFlap = new THREE.Group();
    canvasFlap.position.set(0, 3.24, -3.80);
    chassis.add(canvasFlap);
    addBox(canvasFlap, 2.18, 1.12, 0.08, 0, -0.56, 0, this.mat.canvas);

    // Rear bumper + mudflaps
    addBox(chassis, 2.42, 0.24, 0.24, 0, 0.94, -3.76, this.mat.sheetMetalAlt);
    for (const sx of [-1.22, 1.22]) {
      addBox(chassis, 0.44, 0.42, 0.06, sx, 0.64, -3.28, this.mat.metalDark);
    }

    root.scale.setScalar(1.22);

    return {
      root,
      chassis,
      wheels,
      frontSteerPivots,
      tailgate,
      canvasFlap,
      troopGroup,
      antennaPivot,
      turret: null,
      muzzleFlash: null,
      gunnerParts: [troopGroup],
      mats: { bodyMat, hoodMat, tireMat, exhaustMat }
    };
  }

  /* =====================================================================
     SIKORSKY UH-60 BLACK HAWK (DOORS, DOOR GUNS, FLIR TURRET, STABILATOR)
     ===================================================================== */
  createBlackHawkModel() {
    const root = new THREE.Group();
    const addBox = (p, sx, sy, sz, x, y, z, mat) => this._addBox(p, sx, sy, sz, x, y, z, mat);
    const addCyl = (p, r, h, x, y, z, mat, geo) => this._addCyl(p, r, h, x, y, z, mat, geo);
    const addSph = (p, sx, sy, sz, x, y, z, mat, geo) => this._addSphere(p, sx, sy, sz, x, y, z, mat, geo);

    // Main Contoured Fuselage (central cabin + sloped upper shoulder + belly)
    addBox(root, 2.48, 0.42, 5.5, 0, 0.68, 0.25, this.mat.hullHeliDark); // Belly floor
    addBox(root, 2.42, 0.46, 5.4, 0, 2.14, 0.22, this.mat.hullHeli); // Upper cabin roof
    // Structural cabin posts (front/rear of sliding troop doors)
    addBox(root, 2.46, 1.25, 1.35, 0, 1.44, 2.18, this.mat.hullHeli);
    addBox(root, 2.44, 1.25, 1.55, 0, 1.44, -1.78, this.mat.hullHeli);
    // Interior cabin floor, troop seats & dark interior backdrop
    addBox(root, 2.18, 1.10, 2.25, 0, 1.40, 0.22, this.mat.interiorDark);
    addBox(root, 0.42, 0.14, 1.85, 0, 1.02, 0.18, this.mat.metalCold);

    // Sculpted Nose, Avionics Bay, Weather Radome, Wire-Strike Cutters & Pitot Probes
    const nose = addBox(root, 2.18, 1.24, 2.25, 0, 1.16, 3.68, this.mat.hullHeli);
    nose.rotation.x = 0.14;
    const radome = addSph(root, 1.72, 0.94, 1.48, 0, 0.96, 4.78, this.mat.hullHeliDark, this.geo.sphere12);
    radome.name = 'radome';
    // Wire-strike protection blades (upper & lower) + twin pitot probes
    addBox(root, 0.08, 0.56, 0.42, 0, 2.42, 3.22, this.mat.metalCold);
    addBox(root, 0.08, 0.44, 0.34, 0, 0.56, 4.35, this.mat.metalCold);
    for (const sx of [-0.62, 0.62]) {
      const pitot = addCyl(root, 0.025, 0.62, sx, 1.22, 5.15, this.mat.metalCold);
      pitot.rotation.x = Math.PI / 2;
    }

    // Articulated Chin AN/AAQ-22 FLIR Gimbal Turret
    const flirTurret = new THREE.Group();
    flirTurret.position.set(0, 0.54, 4.55);
    root.add(flirTurret);
    addCyl(flirTurret, 0.14, 0.24, 0, 0.10, 0, this.mat.metalDark);
    addSph(flirTurret, 0.46, 0.44, 0.46, 0, -0.14, 0, this.mat.hullHeliDark, this.geo.sphere12);
    addSph(flirTurret, 0.16, 0.16, 0.12, 0.07, -0.14, 0.21, this.mat.glass); // Lens

    // Stepped Armored Cockpit Canopy + Frame Mullions + Warm Pilots w/ Flight Helmets
    const canopy = addBox(root, 2.14, 0.88, 1.62, 0, 1.72, 3.16, this.mat.glass);
    canopy.rotation.x = -0.38;
    for (const mx of [-1.04, 0, 1.04]) {
      const mul = addBox(root, 0.11, 0.92, 0.14, mx, 1.73, 3.20, this.mat.hullHeli);
      mul.rotation.x = -0.38;
    }
    // Lower chin glass windows
    for (const sx of [-0.68, 0.68]) {
      addBox(root, 0.62, 0.34, 0.10, sx, 1.12, 4.02, this.mat.glass);
    }
    // Dual warm pilots + flight helmets + cockpit glare shield
    addBox(root, 1.85, 0.24, 0.58, 0, 1.38, 3.48, this.mat.interiorDark);
    for (const sx of [-0.50, 0.50]) {
      addBox(root, 0.44, 0.52, 0.34, sx, 1.46, 2.86, this.mat.pilotWarm);
      addSph(root, 0.32, 0.34, 0.34, sx, 1.82, 2.88, this.mat.skinHot, this.geo.sphere12);
      addSph(root, 0.35, 0.26, 0.36, sx, 1.89, 2.86, this.mat.gearCool, this.geo.sphere12);
    }

    // Articulated Sliding Main Cabin Doors (left & right slide aft along rails!)
    const makeCabinDoor = (side) => {
      const door = new THREE.Group();
      door.position.set(side * 1.24, 1.44, 0.22);
      root.add(door);
      addBox(door, 0.12, 1.24, 2.16, 0, 0, 0, this.mat.hullHeli);
      addBox(door, 0.15, 0.58, 0.72, 0, 0.14, 0.36, this.mat.glass);
      addBox(door, 0.15, 0.58, 0.72, 0, 0.14, -0.44, this.mat.glass);
      addBox(door, 0.18, 0.08, 2.20, 0, 0.60, 0, this.mat.metalDark); // Top slide rail
      return door;
    };
    const leftDoor = makeCabinDoor(-1);
    const rightDoor = makeCabinDoor(1);

    // Rescue Hoist Boom above Right Cabin Door
    addBox(root, 0.56, 0.22, 0.62, 1.42, 2.28, 0.78, this.mat.metalCold);
    const hoistDrum = addCyl(root, 0.14, 0.36, 1.62, 2.22, 0.78, this.mat.sheetMetalAlt);
    hoistDrum.rotation.x = Math.PI / 2;

    // Articulated Side Door Gunner M134/M240 Mounts (left & right forward gunner windows)
    const doorGuns = [];
    for (const side of [-1, 1]) {
      const gunPivot = new THREE.Group();
      gunPivot.position.set(side * 1.28, 1.34, 1.48);
      root.add(gunPivot);
      addBox(gunPivot, 0.24, 0.10, 0.10, side * 0.08, -0.10, 0, this.mat.metalDark); // Pintle arm
      const barrel = addCyl(gunPivot, 0.042, 1.05, side * 0.52, -0.02, 0, this.mat.barrelWarm);
      barrel.rotation.z = Math.PI / 2;
      addBox(gunPivot, 0.34, 0.16, 0.18, side * 0.18, -0.02, 0, this.mat.metalDark); // Receiver
      doorGuns.push({ pivot: gunPivot, side });
    }

    // Twin T700 Turboshaft Engine Nacelles, Intakes, Transmission Cowling & Blazing HIRSS Exhausts
    addBox(root, 1.98, 0.88, 3.85, 0, 2.68, 0.18, this.mat.hullHeliWarm);
    addBox(root, 1.38, 0.42, 2.15, 0, 3.16, 0.36, this.mat.hullHeli); // Doghouse transmission fairing
    // ALQ-144 IR Jammer Beacon ("Disco Ball") behind mast + Dorsal SATCOM Dome
    addCyl(root, 0.22, 0.38, 0, 3.38, -1.22, this.mat.engineHot, this.geo.cyl12);
    addSph(root, 0.72, 0.28, 0.72, 0, 2.98, -2.15, this.mat.sheetMetalAlt, this.geo.sphere12);

    for (const side of [-1.08, 1.08]) {
      // Sculpted nacelle pod + front intake bellmouth
      const nac = addCyl(root, 0.44, 3.10, side, 2.66, 0.24, this.mat.hullHeliWarm, this.geo.cyl12);
      nac.rotation.x = Math.PI / 2;
      const intake = addCyl(root, 0.36, 0.24, side, 2.66, 1.84, this.mat.interiorDark, this.geo.cyl12);
      intake.rotation.x = Math.PI / 2;

      // Blazing HIRSS dual-baffle exhaust shroud
      const shroud = addBox(root, 0.58, 0.54, 1.38, side * 1.08, 2.66, -1.38, this.mat.hullHeliDark);
      shroud.rotation.y = side * 0.18;
      const exCore = addCyl(root, 0.24, 1.26, side * 1.14, 2.66, -1.42, this.mat.exhaustBlazing, this.geo.cyl12);
      exCore.rotation.x = Math.PI / 2;
      exCore.rotation.z = -side * 0.18;
    }

    // Tapered Tailboom, Dorsal Driveshaft Cover & Swept Vertical Pylon
    const boom = new THREE.Mesh(this.geo.taperTube, this.mat.hullHeli);
    boom.rotation.x = Math.PI / 2;
    boom.scale.set(1.15, 7.1, 1.38);
    boom.position.set(0, 1.88, -5.68);
    root.add(boom);

    addBox(root, 0.36, 0.24, 6.6, 0, 2.48, -5.45, this.mat.hullHeliWarm); // Tail rotor driveshaft fairing
    // Ventral blade antennas under tailboom
    addBox(root, 0.06, 0.38, 0.24, 0, 1.24, -4.6, this.mat.metalDark);
    addBox(root, 0.06, 0.32, 0.20, 0, 1.34, -6.4, this.mat.metalDark);

    const fin = addBox(root, 0.38, 2.85, 1.38, 0, 3.02, -9.18, this.mat.hullHeli);
    fin.rotation.x = -0.34;
    addBox(root, 0.42, 0.54, 0.85, 0.14, 3.74, -9.44, this.mat.hullHeliWarm); // Tail rotor gearbox housing

    // Articulated Horizontal Tail Stabilator (pitches down in hover, levels in flight!)
    const stabilator = new THREE.Group();
    stabilator.position.set(0, 1.96, -8.85);
    root.add(stabilator);
    addBox(stabilator, 4.25, 0.16, 0.98, 0, 0, 0, this.mat.hullHeli);
    for (const sx of [-2.08, 2.08]) {
      addBox(stabilator, 0.12, 0.24, 0.84, sx, 0.02, -0.04, this.mat.hullHeliDark); // Endplate tips
    }

    // Articulated Main Landing Gear Struts + Oleos + Tail Wheel
    const landingGear = [];
    for (const side of [-1, 1]) {
      const gearGroup = new THREE.Group();
      gearGroup.position.set(side * 1.18, 0.92, 1.62);
      root.add(gearGroup);

      const arm = addBox(gearGroup, 0.20, 0.94, 0.28, side * 0.24, -0.26, -0.08, this.mat.metalCold);
      arm.rotation.z = side > 0 ? -0.36 : 0.36;
      const oleo = addCyl(gearGroup, 0.07, 0.68, side * 0.14, -0.22, 0.08, this.mat.sheetMetalAlt);
      oleo.rotation.z = side > 0 ? -0.24 : 0.24;

      const wh = this._buildDetailedWheel(0.38, 0.32, this.mat.tireWarm);
      wh.position.set(side * 0.42, -0.58, -0.10);
      gearGroup.add(wh);
      landingGear.push({ group: gearGroup, side });
    }
    const tailStrut = addBox(root, 0.14, 0.72, 0.18, 0, 1.24, -8.72, this.mat.metalCold);
    tailStrut.rotation.x = 0.28;
    const tailWh = this._buildDetailedWheel(0.24, 0.22, this.mat.tireWarm);
    tailWh.position.set(0, 0.88, -8.84);
    root.add(tailWh);

    // 4-Blade Main Rotor Assembly (swashplate, mast, pitch links, cuffs, swept-tip blades, blur disc)
    const mainRotor = new THREE.Group();
    mainRotor.position.set(0, 3.58, 0.42);
    root.add(mainRotor);

    addCyl(mainRotor, 0.24, 0.66, 0, -0.22, 0, this.mat.metalCold, this.geo.cyl12); // Mast
    addCyl(mainRotor, 0.42, 0.14, 0, -0.14, 0, this.mat.sheetMetalAlt, this.geo.cyl12); // Swashplate
    addSph(mainRotor, 0.76, 0.34, 0.76, 0, 0.08, 0, this.mat.metalDark, this.geo.sphere12); // Hub cap

    const mainBlades = [];
    for (let i = 0; i < 4; i++) {
      const bladePivot = new THREE.Group();
      bladePivot.rotation.y = (i * Math.PI) / 2;
      mainRotor.add(bladePivot);

      // Pitch link rod + root cuff
      addCyl(bladePivot, 0.025, 0.26, 0.18, -0.04, 0.34, this.mat.sheetMetalAlt);
      addBox(bladePivot, 0.28, 0.14, 0.95, 0, 0.07, 0.68, this.mat.metalCold);
      // Main airfoil spar
      addBox(bladePivot, 0.38, 0.055, 6.4, 0, 0.08, 4.1, this.mat.rotorBlade);
      // Signature UH-60 swept-back blade tip
      const tip = addBox(bladePivot, 0.36, 0.05, 0.85, -0.09, 0.08, 7.52, this.mat.sheetMetalAlt);
      tip.rotation.y = -0.26;

      mainBlades.push(bladePivot);
    }
    const blurDisc = new THREE.Mesh(
      new THREE.CircleGeometry(7.9, 32),
      new THREE.MeshBasicMaterial({
        map: this.rotorBlurTex,
        transparent: true,
        opacity: 0.46,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    blurDisc.rotation.x = -Math.PI / 2;
    blurDisc.position.y = 0.07;
    mainRotor.add(blurDisc);

    // Canted 20° 4-Blade Tail Rotor + Blur Disc
    const tailRotor = new THREE.Group();
    tailRotor.position.set(0.46, 3.78, -9.48);
    tailRotor.rotation.z = -0.34;
    root.add(tailRotor);

    addSph(tailRotor, 0.32, 0.28, 0.28, 0, 0, 0, this.mat.metalDark);
    for (let i = 0; i < 4; i++) {
      const tb = new THREE.Mesh(this.geo.box, this.mat.rotorBlade);
      tb.scale.set(0.05, 0.20, 1.62);
      tb.rotation.x = (i * Math.PI) / 2;
      tb.position.set(0, Math.sin(tb.rotation.x) * 0.82, Math.cos(tb.rotation.x) * 0.82);
      tailRotor.add(tb);
    }
    const tailBlur = new THREE.Mesh(
      new THREE.CircleGeometry(1.65, 20),
      new THREE.MeshBasicMaterial({
        map: this.rotorBlurTex,
        transparent: true,
        opacity: 0.36,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    tailBlur.rotation.y = Math.PI / 2;
    tailRotor.add(tailBlur);

    // Top-of-Fin Pulsing IR Strobe Beacon
    const strobeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const strobe = addSph(root, 0.28, 0.24, 0.28, 0, 4.44, -9.68, strobeMat);
    strobe.name = 'tailStrobe';

    const strobeSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.strobeTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      })
    );
    strobeSprite.position.set(0, 4.50, -9.68);
    strobeSprite.scale.set(4.6, 4.6, 1);
    root.add(strobeSprite);

    root.scale.setScalar(1.08);
    return {
      root,
      mainRotor,
      mainBlades,
      tailRotor,
      leftDoor,
      rightDoor,
      doorGuns,
      flirTurret,
      stabilator,
      landingGear,
      strobeMat,
      strobeSprite
    };
  }

  /* =====================================================================
     AC-130H SPECTRE GUNSHIP (FOR CLOUD-DESCENT INSERTION CUTSCENE)
     ===================================================================== */
  createAC130Model() {
    const root = new THREE.Group();
    const addBox = (p, sx, sy, sz, x, y, z, mat) => this._addBox(p, sx, sy, sz, x, y, z, mat);
    const addCyl = (p, r, h, x, y, z, mat, geo) => this._addCyl(p, r, h, x, y, z, mat, geo);
    const addSph = (p, sx, sy, sz, x, y, z, mat, geo) => this._addSphere(p, sx, sy, sz, x, y, z, mat, geo);

    // Forward-facing along +Z
    // Main Fuselage Cylinder
    const fuselage = addCyl(root, 1.95, 16.5, 0, 0, 0.5, this.mat.hullHeli, this.geo.cyl16);
    fuselage.rotation.x = Math.PI / 2;

    // Cockpit Nose Cone & Radome
    const noseMid = addCyl(root, 1.65, 3.6, 0, -0.15, 10.2, this.mat.hullHeli, this.geo.cyl16);
    noseMid.rotation.x = Math.PI / 2;
    const radome = addSph(root, 2.35, 2.1, 3.2, 0, -0.35, 12.1, this.mat.hullHeliDark, this.geo.sphere12);
    radome.name = 'radome';

    // Dark Cockpit Windscreen Visor Band
    addBox(root, 2.3, 0.72, 1.85, 0, 0.65, 10.2, this.mat.glass);
    // Under-nose AN/AAQ-26 FLIR Sensor Ball
    addSph(root, 0.75, 0.75, 0.75, -0.45, -1.75, 9.6, this.mat.metalDark);
    addSph(root, 0.36, 0.36, 0.36, -0.45, -1.85, 9.95, this.mat.engineHot);

    // Upswept Aft Cargo Tail Boom
    const tailBoom = addCyl(root, 1.55, 7.6, 0, 0.55, -10.8, this.mat.hullHeli, this.geo.cyl12);
    tailBoom.rotation.x = Math.PI / 2 + 0.14;
    const tailCap = addSph(root, 1.45, 1.35, 2.6, 0, 1.15, -14.8, this.mat.hullHeliDark, this.geo.sphere8);
    tailCap.name = 'tailCap';

    // Landing Gear Sponsons along lower fuselage flanks
    for (const sx of [-2.05, 2.05]) {
      addBox(root, 0.75, 1.25, 6.2, sx, -1.15, 0.2, this.mat.hullHeliDark);
    }

    // High Straight-Tapered Hercules Main Wings
    addBox(root, 32.0, 0.55, 3.8, 0, 1.55, 1.2, this.mat.hullHeliWarm);
    addBox(root, 22.0, 0.72, 4.4, 0, 1.50, 1.3, this.mat.hullHeli);
    // Wingtip pods
    for (const sx of [-16.1, 16.1]) {
      const tipPod = addCyl(root, 0.28, 3.2, sx, 1.55, 1.2, this.mat.hullHeliDark);
      tipPod.rotation.x = Math.PI / 2;
    }

    // Tall Swept Vertical Stabilizer + Horizontal Tailplanes
    const vStab = addBox(root, 0.52, 6.8, 4.2, 0, 4.4, -12.6, this.mat.hullHeli);
    vStab.rotation.x = -0.22;
    addBox(root, 12.6, 0.36, 2.4, 0, 1.5, -13.2, this.mat.hullHeliWarm);

    // 4x Allison T56 Turboprop Engine Nacelles + Hot Exhausts + Spinning 4-Blade Props
    const props = [];
    const engineXs = [-10.2, -5.4, 5.4, 10.2];
    for (const ex of engineXs) {
      const nac = addCyl(root, 0.72, 4.6, ex, 0.95, 2.5, this.mat.hullHeliDark, this.geo.cyl12);
      nac.rotation.x = Math.PI / 2;
      // Glowing thermal turbine exhaust pipes behind wing
      const exh = addCyl(root, 0.42, 1.2, ex, 0.92, -0.2, this.mat.exhaustBlazing, this.geo.cyl8);
      exh.rotation.x = Math.PI / 2;

      const propGroup = new THREE.Group();
      propGroup.position.set(ex, 0.95, 4.95);
      root.add(propGroup);

      // Spinner cone
      const spin = new THREE.Mesh(this.geo.cone8, this.mat.metalCold);
      spin.scale.set(0.65, 1.0, 0.65);
      spin.rotation.x = Math.PI / 2;
      spin.position.z = 0.35;
      propGroup.add(spin);

      // 4 propeller blades
      for (let b = 0; b < 4; b++) {
        const ang = (b * Math.PI) / 2;
        const blade = new THREE.Mesh(this.geo.box, this.mat.rotorBlade);
        blade.scale.set(0.24, 3.6, 0.08);
        blade.rotation.z = ang;
        propGroup.add(blade);
      }

      // Translucent rotor blur disc
      const disc = new THREE.Mesh(
        new THREE.CircleGeometry(2.05, 20),
        new THREE.MeshBasicMaterial({
          map: this.rotorBlurTex,
          transparent: true,
          opacity: 0.48,
          side: THREE.DoubleSide,
          depthWrite: false
        })
      );
      propGroup.add(disc);
      props.push(propGroup);
    }

    // Starboard (Right / -X in Three.js with +Z forward & +Y up) Weapon Suite
    // Matches the ship's clockwise orbit looking down at the AO so the guns aim inward toward the target
    const barrel105 = addCyl(root, 0.16, 2.8, -2.4, -0.55, -2.6, this.mat.engineHot);
    barrel105.rotation.z = Math.PI / 2 + 0.25;
    const barrel40 = addCyl(root, 0.11, 2.2, -2.25, -0.55, -0.6, this.mat.engineHot);
    barrel40.rotation.z = Math.PI / 2 + 0.25;
    const barrel25 = addCyl(root, 0.09, 1.6, -2.15, -0.55, 2.4, this.mat.engineHot);
    barrel25.rotation.z = Math.PI / 2 + 0.25;

    // Wingtip & Tail IR Strobe Flares
    const strobes = [];
    for (const [sx, sy, sz] of [[-16.2, 1.6, 1.2], [16.2, 1.6, 1.2], [0, 7.9, -13.6]]) {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.strobeTex,
          color: 0xffffff,
          transparent: true,
          opacity: 0.9,
          depthWrite: false,
          blending: THREE.AdditiveBlending
        })
      );
      sp.position.set(sx, sy, sz);
      sp.scale.set(3.8, 3.8, 1);
      root.add(sp);
      strobes.push(sp);
    }

    return { root, props, strobes };
  }
}
