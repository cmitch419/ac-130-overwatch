import * as THREE from 'three';

/* =====================================================================
   4. REAL-WORLD 3D MAP & TOPOGRAPHY LOADER (AWS TERRARIUM + OSM OVERPASS)
   ===================================================================== */
export class RealWorldMapLoader {
  static OVERPASS_ENDPOINTS = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
    'https://lz4.overpass-api.de/api/interpreter'
  ];

  static latLonToTile(lat, lon, z) {
    const latRad = (lat * Math.PI) / 180;
    const n = Math.pow(2, z);
    const x = ((lon + 180) / 360) * n;
    const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
    return { x, y };
  }

  static metersPerDeg(lat) {
    const mLat = 111132.92;
    const mLon = 111412.84 * Math.cos((lat * Math.PI) / 180);
    return { mLat, mLon };
  }

  static pointInPolygon(px, pz, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i].x, zi = poly[i].z;
      const xj = poly[j].x, zj = poly[j].z;
      const intersect =
        (zi > pz) !== (zj > pz) &&
        px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-9) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  static async geocodeQuery(query) {
    const trimmed = query.trim();
    const coordMatch = trimmed.match(/^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (coordMatch) {
      const lat = parseFloat(coordMatch[1]);
      const lon = parseFloat(coordMatch[2]);
      if (lat >= -85 && lat <= 85 && lon >= -180 && lon <= 180) {
        return { lat, lon, name: `${lat.toFixed(4)}, ${lon.toFixed(4)}` };
      }
    }
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(trimmed)}`;
    const resp = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!resp.ok) throw new Error('Geocoder unavailable');
    const list = await resp.json();
    if (!list || !list.length) throw new Error('Location not found. Try a city name or lat, lon.');
    const best = list[0];
    const shortName = (best.display_name || trimmed).split(',').slice(0, 2).join(', ');
    return {
      lat: parseFloat(best.lat),
      lon: parseFloat(best.lon),
      name: shortName.toUpperCase()
    };
  }

  static async loadLocation(lat, lon, displayName, onProgress = () => {}) {
    const playHalfSpanM = 240;
    const demHalfSpanM = 960;
    onProgress(15, 'Streaming AWS Terrarium 3D horizon elevation tiles...');
    const dem = await this._fetchTerrariumDEM(lat, lon, demHalfSpanM, playHalfSpanM);

    onProgress(42, 'Fetching OpenStreetMap buildings, roads & terrain...');
    const osm = await this._fetchOSMData(lat, lon, playHalfSpanM, onProgress);

    // If the selected area is unmapped or OSM is blocked, generate a compound on the real DEM terrain
    if (osm.buildings.length === 0 && osm.roads.length === 0) {
      onProgress(74, 'Unmapped/offline OSM vectors — generating tactical compound on terrain...');
      this._populateFallbackStructures(osm, lat, lon);
    } else {
      onProgress(82, `Parsed ${osm.buildings.length} buildings & ${osm.roads.length} roads — planning mission...`);
    }

    const missionPlan = this._generateTacticalPlan(dem, osm);
    const summary = `${osm.buildings.length} buildings, ${osm.roads.length} roads, ${Math.round(dem.maxRelElev)}m relief (${osm.source}).`;
    onProgress(100, `AO Ready: ${summary}`);

    return {
      isRealWorld: true,
      name: displayName.toUpperCase(),
      lat,
      lon,
      baseAltM: Math.round(dem.baseElev),
      orbitAltOffset: Math.min(95, Math.max(0, dem.maxRelElev * 0.65)),
      heightFn: (x, z) => dem.sample(x, z),
      osm,
      summary,
      ...missionPlan
    };
  }

  static async _fetchTerrariumDEM(lat, lon, halfSpanM = 960, playHalfSpanM = 240) {
    const z = 13;
    const { mLat, mLon } = this.metersPerDeg(lat);
    const dLat = halfSpanM / mLat;
    const dLon = halfSpanM / mLon;

    const tNW = this.latLonToTile(lat + dLat, lon - dLon, z);
    const tSE = this.latLonToTile(lat - dLat, lon + dLon, z);

    const minTX = Math.floor(tNW.x);
    const maxTX = Math.floor(tSE.x);
    const minTY = Math.floor(tNW.y);
    const maxTY = Math.floor(tSE.y);

    const tilesX = maxTX - minTX + 1;
    const tilesY = maxTY - minTY + 1;

    const canvas = document.createElement('canvas');
    canvas.width = tilesX * 256;
    canvas.height = tilesY * 256;
    const ctx = canvas.getContext('2d');

    let loadedAny = false;
    const jobs = [];
    for (let tx = minTX; tx <= maxTX; tx++) {
      for (let ty = minTY; ty <= maxTY; ty++) {
        const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${tx}/${ty}.png`;
        jobs.push(
          new Promise((resolve) => {
            let done = false;
            const finish = () => {
              if (!done) { done = true; resolve(); }
            };
            const timer = setTimeout(finish, 6500);
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => {
              clearTimeout(timer);
              try {
                ctx.drawImage(img, (tx - minTX) * 256, (ty - minTY) * 256);
                loadedAny = true;
              } catch (e) {}
              finish();
            };
            img.onerror = () => { clearTimeout(timer); finish(); };
            img.src = url;
          })
        );
      }
    }
    await Promise.all(jobs);

    const fallbackSample = (x, zPos) => {
      const inner =
        Math.sin(x * 0.018) * Math.cos(zPos * 0.018) * 6.0 +
        Math.sin((x + zPos) * 0.032) * 2.2;
      const dist = Math.hypot(x, zPos);
      const outerBlend = THREE.MathUtils.smoothstep(dist, 220, 480);
      const outer =
        (Math.sin(x * 0.0055) * Math.cos(zPos * 0.0052) * 28.0 +
         Math.cos((x - zPos) * 0.0042) * 16.0 + 14.0) * outerBlend;
      return inner + outer;
    };

    if (!loadedAny) {
      return { baseElev: 250, maxRelElev: 14, sample: fallbackSample };
    }

    let imgData;
    try {
      imgData = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    } catch (e) {
      return { baseElev: 250, maxRelElev: 14, sample: fallbackSample };
    }

    const gridN = 129;
    const rawGrid = new Float32Array(gridN * gridN);
    let innerMinE = Infinity;
    let innerMaxE = -Infinity;
    let allMinE = Infinity;
    let allMaxE = -Infinity;

    for (let gz = 0; gz < gridN; gz++) {
      const wz = -halfSpanM + (gz / (gridN - 1)) * (halfSpanM * 2);
      const sLat = lat - wz / mLat;
      for (let gx = 0; gx < gridN; gx++) {
        const wx = -halfSpanM + (gx / (gridN - 1)) * (halfSpanM * 2);
        const sLon = lon + wx / mLon;
        const tf = this.latLonToTile(sLat, sLon, z);
        const px = THREE.MathUtils.clamp(Math.floor((tf.x - minTX) * 256), 0, canvas.width - 1);
        const py = THREE.MathUtils.clamp(Math.floor((tf.y - minTY) * 256), 0, canvas.height - 1);
        const idx = (py * canvas.width + px) * 4;
        const elev = imgData[idx] * 256 + imgData[idx + 1] + imgData[idx + 2] / 256 - 32768;
        rawGrid[gz * gridN + gx] = elev;
        if (elev < allMinE) allMinE = elev;
        if (elev > allMaxE) allMaxE = elev;
        if (Math.abs(wx) <= playHalfSpanM && Math.abs(wz) <= playHalfSpanM) {
          if (elev < innerMinE) innerMinE = elev;
          if (elev > innerMaxE) innerMaxE = elev;
        }
      }
    }

    const baseElev = Number.isFinite(innerMinE) ? innerMinE : allMinE;
    const topInnerElev = Number.isFinite(innerMaxE) ? innerMaxE : allMaxE;
    const elevSpan = Math.max(1, topInnerElev - baseElev);
    const vScale = elevSpan > 90 ? 90 / elevSpan : (elevSpan < 25 ? 1.25 : 1.0);
    const maxRelElev = (topInnerElev - baseElev) * vScale;

    // Soft-clamp extreme outer peaks/valleys so the orbiting AC-130 never clips into distant mountains
    const upperSoftKnee = Math.max(38, maxRelElev + 16);
    const upperSoftCap = 62;
    const lowerSoftKnee = -16;
    const lowerSoftCap = 24;

    const grid = new Float32Array(gridN * gridN);
    for (let gz = 0; gz < gridN; gz++) {
      const wz = -halfSpanM + (gz / (gridN - 1)) * (halfSpanM * 2);
      for (let gx = 0; gx < gridN; gx++) {
        const wx = -halfSpanM + (gx / (gridN - 1)) * (halfSpanM * 2);
        let sum = 0;
        let cnt = 0;
        for (let dz = -1; dz <= 1; dz++) {
          const nz = gz + dz;
          if (nz < 0 || nz >= gridN) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = gx + dx;
            if (nx < 0 || nx >= gridN) continue;
            sum += rawGrid[nz * gridN + nx];
            cnt++;
          }
        }
        let rel = (sum / cnt - baseElev) * vScale;
        const r = Math.hypot(wx, wz);
        if (r > playHalfSpanM) {
          const outerFactor = THREE.MathUtils.smoothstep(r, playHalfSpanM, playHalfSpanM + 140);
          let clamped = rel;
          if (clamped > upperSoftKnee) {
            clamped = upperSoftKnee + upperSoftCap * Math.tanh((clamped - upperSoftKnee) / upperSoftCap);
          } else if (clamped < lowerSoftKnee) {
            clamped = lowerSoftKnee - lowerSoftCap * Math.tanh((lowerSoftKnee - clamped) / lowerSoftCap);
          }
          rel = THREE.MathUtils.lerp(rel, clamped, outerFactor);
        }
        grid[gz * gridN + gx] = rel;
      }
    }

    const sample = (x, zPos) => {
      const u = THREE.MathUtils.clamp((x + halfSpanM) / (halfSpanM * 2), 0, 1) * (gridN - 1);
      const v = THREE.MathUtils.clamp((zPos + halfSpanM) / (halfSpanM * 2), 0, 1) * (gridN - 1);
      const x0 = Math.floor(u), z0 = Math.floor(v);
      const x1 = Math.min(gridN - 1, x0 + 1);
      const z1 = Math.min(gridN - 1, z0 + 1);
      const fx = u - x0, fz = v - z0;
      const h00 = grid[z0 * gridN + x0];
      const h10 = grid[z0 * gridN + x1];
      const h01 = grid[z1 * gridN + x0];
      const h11 = grid[z1 * gridN + x1];
      const h0 = h00 + (h10 - h00) * fx;
      const h1 = h01 + (h11 - h01) * fx;
      return h0 + (h1 - h0) * fz;
    };

    return { baseElev, maxRelElev, sample };
  }

  static async _fetchOSMData(lat, lon, halfSpanM, onProgress = () => {}) {
    const { mLat, mLon } = this.metersPerDeg(lat);
    const dLat = halfSpanM / mLat;
    const dLon = halfSpanM / mLon;
    const south = (lat - dLat).toFixed(6);
    const north = (lat + dLat).toFixed(6);
    const west = (lon - dLon).toFixed(6);
    const east = (lon + dLon).toFixed(6);

    // 1. Primary: Official OpenStreetMap v0.6 Map JSON API (fast cgimap, ~200-500ms, no Overpass queue)
    let rawData = null;
    let source = 'OSM v0.6';
    try {
      const osmUrl = `https://api.openstreetmap.org/api/0.6/map.json?bbox=${west},${south},${east},${north}`;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 7000);
      const resp = await fetch(osmUrl, {
        headers: { Accept: 'application/json' },
        signal: ctrl.signal
      });
      clearTimeout(timer);
      if (resp.ok) {
        const json = await resp.json();
        if (json && Array.isArray(json.elements) && json.elements.length > 0) {
          rawData = json;
        }
      }
    } catch (e) {
      // Fall through to parallel Overpass race
    }

    // 2. Fallback: Race multiple live Overpass mirrors in parallel using fast `out geom;` GET requests
    if (!rawData) {
      onProgress(56, 'Primary busy — racing live Overpass mirrors in parallel...');
      const bbox = `${south},${west},${north},${east}`;
      const query = `[out:json][timeout:14];(way["building"](${bbox});way["highway"](${bbox});way["natural"~"water|wood"](${bbox});way["waterway"](${bbox});way["landuse"~"forest|grass|meadow|recreation_ground"](${bbox});way["leisure"~"park|pitch|common"](${bbox});relation["building"](${bbox}););out geom;`;
      const encoded = encodeURIComponent(query);

      const fetchMirror = async (ep) => {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 14000);
        try {
          const resp = await fetch(`${ep}?data=${encoded}`, { signal: ctrl.signal });
          clearTimeout(timer);
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          const json = await resp.json();
          if (!json || !Array.isArray(json.elements)) throw new Error('Invalid JSON');
          return json;
        } catch (err) {
          clearTimeout(timer);
          throw err;
        }
      };

      try {
        rawData = await Promise.any(this.OVERPASS_ENDPOINTS.map(fetchMirror));
        source = 'Overpass';
      } catch (e) {
        source = 'Fallback';
      }
    }

    return this._parseOSMElements(rawData, lat, lon, mLat, mLon, halfSpanM, source);
  }

  static _parseOSMElements(data, lat, lon, mLat, mLon, halfSpanM, source) {
    const result = {
      source,
      buildings: [],
      roads: [],
      waterPolys: [],
      waterLines: [],
      forestPolys: [],
      openPolys: []
    };

    if (!data || !data.elements) return result;

    const nodes = new Map();
    const waysById = new Map();

    for (const el of data.elements) {
      if (el.type === 'node' && el.lat !== undefined && el.lon !== undefined) {
        nodes.set(el.id, {
          x: (el.lon - lon) * mLon,
          z: -(el.lat - lat) * mLat
        });
      } else if (el.type === 'way') {
        waysById.set(el.id, el);
      }
    }

    const extractWayPts = (wayEl) => {
      const pts = [];
      if (Array.isArray(wayEl.geometry) && wayEl.geometry.length >= 2) {
        for (const g of wayEl.geometry) {
          if (g && g.lat !== undefined && g.lon !== undefined) {
            pts.push({
              x: (g.lon - lon) * mLon,
              z: -(g.lat - lat) * mLat
            });
          }
        }
      } else if (Array.isArray(wayEl.nodes)) {
        for (const nid of wayEl.nodes) {
          const p = nodes.get(nid);
          if (p) pts.push(p);
        }
      }
      return pts;
    };

    const addBuildingPoly = (pts, tags) => {
      if (!pts || pts.length < 3) return;
      const first = pts[0];
      const last = pts[pts.length - 1];
      const isClosed = Math.hypot(first.x - last.x, first.z - last.z) < 0.5;
      const poly = isClosed && pts.length > 3 ? pts.slice(0, pts.length - 1) : pts;
      if (poly.length < 3) return;

      let cx = 0, cz = 0;
      for (const p of poly) { cx += p.x; cz += p.z; }
      cx /= poly.length; cz /= poly.length;
      if (Math.abs(cx) > halfSpanM - 6 || Math.abs(cz) > halfSpanM - 6) return;

      let maxR = 0;
      for (const p of poly) {
        const d = Math.hypot(p.x - cx, p.z - cz);
        if (d > maxR) maxR = d;
      }
      if (maxR < 2.0 || maxR > 82) return;

      let h = 7.5;
      if (tags && tags.height) {
        const parsed = parseFloat(tags.height);
        if (!isNaN(parsed)) h = THREE.MathUtils.clamp(parsed, 3.5, 48);
      } else if (tags && tags['building:levels']) {
        const lv = parseFloat(tags['building:levels']);
        if (!isNaN(lv)) h = THREE.MathUtils.clamp(lv * 3.4 + 1.5, 4.0, 48);
      } else {
        h = 5.5 + (Math.abs(Math.sin(cx * 0.31 + cz * 0.17)) * 7.5);
      }

      result.buildings.push({ poly, cx, cz, radius: maxR, height: h });
    };

    // Parse multipolygon building relations first (common for large campus & apartment blocks)
    const handledWayIds = new Set();
    for (const el of data.elements) {
      if (el.type !== 'relation' || !el.tags || !el.tags.building || !Array.isArray(el.members)) continue;
      for (const mem of el.members) {
        if (mem.type !== 'way' || (mem.role && mem.role !== 'outer')) continue;
        if (Array.isArray(mem.geometry) && mem.geometry.length >= 3) {
          const pts = mem.geometry.map((g) => ({
            x: (g.lon - lon) * mLon,
            z: -(g.lat - lat) * mLat
          }));
          addBuildingPoly(pts, el.tags);
          if (mem.ref) handledWayIds.add(mem.ref);
        } else if (mem.ref && waysById.has(mem.ref)) {
          const w = waysById.get(mem.ref);
          addBuildingPoly(extractWayPts(w), w.tags || el.tags);
          handledWayIds.add(mem.ref);
        }
      }
    }

    // Parse standard OSM ways
    for (const el of data.elements) {
      if (el.type !== 'way' || !el.tags) continue;
      const pts = extractWayPts(el);
      if (pts.length < 2) continue;

      const tags = el.tags;
      if ((tags.building || tags['building:part']) && !handledWayIds.has(el.id)) {
        addBuildingPoly(pts, tags);
      } else if (tags.highway) {
        const hw = tags.highway;
        let width = 3.6;
        let drivable = true;
        if (/motorway|trunk|primary/.test(hw)) width = 6.5;
        else if (/secondary|tertiary/.test(hw)) width = 5.0;
        else if (/residential|unclassified|service/.test(hw)) width = 3.8;
        else { width = 2.4; drivable = false; }
        result.roads.push({ pts, width, drivable });
      } else if (tags.natural === 'water' || tags.waterway === 'riverbank') {
        if (pts.length >= 4) result.waterPolys.push(pts);
      } else if (tags.waterway) {
        result.waterLines.push({ pts, width: tags.waterway === 'river' ? 7.5 : 3.6 });
      } else if (tags.natural === 'wood' || tags.landuse === 'forest') {
        if (pts.length >= 4) result.forestPolys.push(pts);
      } else if (
        /park|pitch|common/.test(tags.leisure || '') ||
        /grass|meadow|recreation_ground/.test(tags.landuse || '')
      ) {
        if (pts.length >= 4) result.openPolys.push(pts);
      }
    }

    if (result.buildings.length > 360) {
      result.buildings.sort((a, b) => Math.hypot(a.cx, a.cz) - Math.hypot(b.cx, b.cz));
      result.buildings.length = 360;
    }

    return result;
  }

  static _populateFallbackStructures(osm, lat, lon) {
    // Seeded deterministic tactical compound so unmapped/offline AOs still have rich 3D geometry
    let seed = Math.abs(Math.floor((lat * 10000 + lon * 10000) * 17)) % 2147483647 || 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    osm.roads.push(
      { pts: [{ x: -248, z: -10 }, { x: -120, z: -4 }, { x: -40, z: 0 }, { x: 45, z: 4 }, { x: 130, z: 8 }, { x: 248, z: 14 }], width: 5.4, drivable: true },
      { pts: [{ x: -8, z: -248 }, { x: -4, z: -120 }, { x: 2, z: -30 }, { x: -4, z: 42 }, { x: 4, z: 130 }, { x: 12, z: 248 }], width: 5.4, drivable: true },
      { pts: [{ x: -4, z: 42 }, { x: 52, z: 62 }, { x: 135, z: 92 }, { x: 235, z: 128 }], width: 4.2, drivable: true }
    );

    for (let i = 0; i < 24; i++) {
      const ang = (i / 24) * Math.PI * 2 + (rand() - 0.5) * 0.25;
      const dist = 24 + rand() * 88;
      const cx = Math.cos(ang) * dist;
      const cz = Math.sin(ang) * dist;
      if (Math.abs(cx) < 13 || Math.abs(cz) < 13) continue;
      const hw = 4.5 + rand() * 5.0;
      const hd = 4.0 + rand() * 4.5;
      const poly = [
        { x: cx - hw, z: cz - hd },
        { x: cx + hw, z: cz - hd },
        { x: cx + hw, z: cz + hd },
        { x: cx - hw, z: cz + hd }
      ];
      osm.buildings.push({
        poly,
        cx,
        cz,
        radius: Math.hypot(hw, hd),
        height: 5.5 + rand() * 7.5
      });
    }
  }

  static _generateTacticalPlan(dem, osm) {
    const isClear = (x, z, pad = 6) => {
      for (const b of osm.buildings) {
        if (Math.hypot(x - b.cx, z - b.cz) < b.radius + pad) return false;
      }
      for (const wp of osm.waterPolys) {
        if (this.pointInPolygon(x, z, wp)) return false;
      }
      return true;
    };

    const slopeAt = (x, z) => {
      const h0 = dem.sample(x, z);
      const hx = dem.sample(x + 6, z);
      const hz = dem.sample(x, z + 6);
      return Math.hypot(hx - h0, hz - h0) / 6;
    };

    // 1. Scan candidate grid for best open, flat Extraction LZ
    let bestLZ = new THREE.Vector2(65, 65);
    let bestLZScore = -Infinity;
    for (let gx = -110; gx <= 110; gx += 14) {
      for (let gz = -110; gz <= 110; gz += 14) {
        if (!isClear(gx, gz, 13)) continue;
        const sl = slopeAt(gx, gz);
        let score = 40 - sl * 95;
        const distFromCenter = Math.hypot(gx, gz);
        score -= Math.abs(distFromCenter - 72) * 0.25;
        for (const op of osm.openPolys) {
          if (this.pointInPolygon(gx, gz, op)) { score += 28; break; }
        }
        if (score > bestLZScore) {
          bestLZScore = score;
          bestLZ = new THREE.Vector2(gx, gz);
        }
      }
    }

    // 2. Collect street nodes to build real road graph for Alpha Team
    const graphNodes = [];
    const addGraphNode = (x, z) => {
      for (let i = 0; i < graphNodes.length; i++) {
        if (Math.hypot(graphNodes[i].x - x, graphNodes[i].z - z) < 7.5) return i;
      }
      graphNodes.push({ x, z, adj: [] });
      return graphNodes.length - 1;
    };

    for (const r of osm.roads) {
      let prevIdx = -1;
      for (const p of r.pts) {
        if (Math.abs(p.x) > 155 || Math.abs(p.z) > 155) { prevIdx = -1; continue; }
        const idx = addGraphNode(p.x, p.z);
        if (prevIdx !== -1 && prevIdx !== idx) {
          const d = Math.hypot(graphNodes[idx].x - graphNodes[prevIdx].x, graphNodes[idx].z - graphNodes[prevIdx].z);
          graphNodes[prevIdx].adj.push({ to: idx, cost: d });
          graphNodes[idx].adj.push({ to: prevIdx, cost: d });
        }
        prevIdx = idx;
      }
    }

    const nearestNode = (tx, tz) => {
      let best = -1, bestD = Infinity;
      for (let i = 0; i < graphNodes.length; i++) {
        const d = Math.hypot(graphNodes[i].x - tx, graphNodes[i].z - tz);
        if (d < bestD) { bestD = d; best = i; }
      }
      return best;
    };

    const astar = (startIdx, goalIdx) => {
      if (startIdx < 0 || goalIdx < 0 || startIdx === goalIdx) return null;
      const open = new Set([startIdx]);
      const came = new Map();
      const gScore = new Map([[startIdx, 0]]);
      const fScore = new Map([[startIdx, Math.hypot(graphNodes[goalIdx].x - graphNodes[startIdx].x, graphNodes[goalIdx].z - graphNodes[startIdx].z)]]);
      let guard = 0;

      while (open.size > 0 && guard++ < 600) {
        let cur = -1, bestF = Infinity;
        for (const idx of open) {
          const f = fScore.get(idx) ?? Infinity;
          if (f < bestF) { bestF = f; cur = idx; }
        }
        if (cur === goalIdx) {
          const path = [];
          let c = cur;
          while (c !== undefined) {
            path.push(new THREE.Vector2(graphNodes[c].x, graphNodes[c].z));
            c = came.get(c);
          }
          return path.reverse();
        }
        open.delete(cur);
        const gCur = gScore.get(cur) ?? Infinity;
        for (const edge of graphNodes[cur].adj) {
          const tentG = gCur + edge.cost;
          if (tentG < (gScore.get(edge.to) ?? Infinity)) {
            came.set(edge.to, cur);
            gScore.set(edge.to, tentG);
            const h = Math.hypot(graphNodes[goalIdx].x - graphNodes[edge.to].x, graphNodes[goalIdx].z - graphNodes[edge.to].z);
            fScore.set(edge.to, tentG + h);
            open.add(edge.to);
          }
        }
      }
      return null;
    };

    const startTarget = bestLZ.clone().normalize().multiplyScalar(-90);
    const p1Target = new THREE.Vector2(-startTarget.x * 0.12, -startTarget.y * 0.12);
    const p2Target = bestLZ.clone().multiplyScalar(0.52);

    const pickClearPoint = (target) => {
      if (graphNodes.length > 8) {
        const ni = nearestNode(target.x, target.y);
        if (ni >= 0 && Math.hypot(graphNodes[ni].x - target.x, graphNodes[ni].z - target.y) < 42) {
          return new THREE.Vector2(graphNodes[ni].x, graphNodes[ni].z);
        }
      }
      for (let r = 0; r <= 48; r += 8) {
        for (let a = 0; a < 8; a++) {
          const ang = (a / 8) * Math.PI * 2;
          const cx = target.x + Math.cos(ang) * r;
          const cz = target.y + Math.sin(ang) * r;
          if (isClear(cx, cz, 5)) return new THREE.Vector2(cx, cz);
        }
      }
      return target.clone();
    };

    const wpStart = pickClearPoint(startTarget);
    const wpP1 = pickClearPoint(p1Target);
    const wpP2 = pickClearPoint(p2Target);

    const buildRoute = (a, b) => {
      if (graphNodes.length > 10) {
        const path = astar(nearestNode(a.x, a.y), nearestNode(b.x, b.y));
        if (path && path.length >= 2) {
          path[0] = a.clone();
          path[path.length - 1] = b.clone();
          return path;
        }
      }
      return [a.clone(), a.clone().lerp(b, 0.5), b.clone()];
    };

    // 3. Elevation & Cover-Aware Hostile Ambush Positions
    const ambushPoints = [];
    const centerH = dem.sample(0, 0);
    const candidates = [];
    for (let gx = -115; gx <= 115; gx += 18) {
      for (let gz = -115; gz <= 115; gz += 18) {
        if (!isClear(gx, gz, 4)) continue;
        if (Math.hypot(gx - wpStart.x, gz - wpStart.y) < 32) continue;
        const elevAdvantage = dem.sample(gx, gz) - centerH;
        let nearBld = 0;
        for (const b of osm.buildings) {
          const d = Math.hypot(gx - b.cx, gz - b.cz) - b.radius;
          if (d > 2 && d < 16) { nearBld = 12; break; }
        }
        candidates.push({ x: gx, z: gz, score: elevAdvantage * 1.4 + nearBld + Math.random() * 5 });
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    for (const c of candidates) {
      if (ambushPoints.every((p) => Math.hypot(p.x - c.x, p.y - c.z) > 26)) {
        ambushPoints.push(new THREE.Vector2(c.x, c.z));
        if (ambushPoints.length >= 12) break;
      }
    }
    if (ambushPoints.length < 6) {
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        ambushPoints.push(new THREE.Vector2(Math.cos(ang) * 78, Math.sin(ang) * 78));
      }
    }

    // 4. Vehicle Perimeter Corridors from Real Drivable Roads
    const vehiclePaths = [];
    const drivableRoads = osm.roads.filter((r) => r.drivable && r.pts.length >= 2);
    for (const r of drivableRoads) {
      const first = r.pts[0];
      const last = r.pts[r.pts.length - 1];
      const dFirst = Math.hypot(first.x, first.z);
      const dLast = Math.hypot(last.x, last.z);
      if (Math.max(dFirst, dLast) > 95 && Math.min(dFirst, dLast) < 95) {
        const ordered = dFirst > dLast ? r.pts : [...r.pts].reverse();
        const vecs = ordered.map((p) => new THREE.Vector2(p.x, p.z));
        if (vecs.length >= 2) vehiclePaths.push(vecs);
      }
      if (vehiclePaths.length >= 6) break;
    }
    if (vehiclePaths.length < 2) {
      vehiclePaths.push(
        [new THREE.Vector2(0, -145), new THREE.Vector2(wpP1.x, wpP1.y)],
        [new THREE.Vector2(145, 0), new THREE.Vector2(wpP2.x, wpP2.y)],
        [new THREE.Vector2(0, 145), new THREE.Vector2(bestLZ.x - 16, bestLZ.y - 12)]
      );
    }

    return {
      waypoints: { START: wpStart, PHASE1: wpP1, PHASE2: wpP2, LZ: bestLZ },
      routes: {
        phase1: buildRoute(wpStart, wpP1),
        phase2: buildRoute(wpP1, wpP2),
        phase3: buildRoute(wpP2, bestLZ)
      },
      ambushPoints,
      vehiclePaths
    };
  }
}

