# AC-130H Spectre FLIR Overwatch — Antigravity Handoff

## 1. What to Put in Your Folder
1. Create a new project folder (e.g., `ac130-flir/`).
2. Copy/export the current `index.html` from this chat into that folder.
3. Save this file (`ANTIGRAVITY_HANDOFF.md`) into the same folder (or paste the prompt in Section 3 directly into Antigravity's agent chat).
4. Open the folder in Antigravity and serve it locally (don't open via `file://`—ES module importmaps and live OSM/AWS Terrarium requests need `localhost`):
   ```bash
   npx serve .
   # or
   python3 -m http.server 8000
   ```

---

## 2. Exact Current State of `index.html` (Verified)
Everything below is **already implemented and working** in `index.html`:
- **Tech Stack**: Single-file HTML + Tailwind CDN + Three.js `0.170.0` (ES module importmap). Zero external audio/texture assets (everything is procedurally generated).
- **WebGL FLIR Post-Processing (`FLIR_VERTEX_SHADER` / `FLIR_FRAGMENT_SHADER`)**: Offscreen `WebGLRenderTarget`, WHOT/BHOT toggle (`Tab` / Right-Click), lifted multi-tone greyscale curve (no pitch-black shadow crush), bright-pass thermal bloom, AGC blast washout, scanlines, grain, and calibration flicker.
- **High-Fidelity Procedural 3D Models (`ThermalAssetLib`)**: Articulated soldiers (Friendly SOF Operator w/ pulsing IR helmet strobe, Insurgent Rifleman, RPG-7 Gunner), 4x4 Pickup Technical w/ DShK turret & gunner, 6x6 Troop Cargo Truck, UH-60 Black Hawk extraction helicopter, plus a live FLIR **Model Inspector (`M`)**.
- **Fast Real-World 3D Map Loader (`RealWorldMapLoader`)**: Streams AWS Terrarium DEM elevation tiles (`zoom 14`) + OpenStreetMap buildings/roads/water/parks via `api.openstreetmap.org/api/0.6/map.json` with parallel Overpass `out geom` fallback mirrors and multipolygon building support.
- **Exact Building Collisions (`_isBlockedByBuilding`, `_resolveBuildingCollision`)**: Oriented bounding boxes (OBBs) for Synthetic Valley and exact polygon footprints for Real-World OSM buildings.
- **Ragdoll & Vehicle Physics (`_applyRagdollImpulse`, `_updateDeadSoldier`, `_updateVehiclePhysics`, `_applyBlastToVehicle`)**: Multi-joint articulated NPC ragdolls and 8-corner rigid-body vehicle physics that remain interactive to blasts even after death/destruction.
- **Bravery & Physical Panic Reactions (`_applyThreatStimulus`, `_animateSoldier`)**: Both friendlies and hostiles have a `bravery` threshold and dynamic `stress`; proximity + avoided damage potential triggers physical flinching, diving prone (`PRONE_COVER`), hunkering (`CROUCH_PINNED`), or fleeing (`FLEE`).
- **Arcade Mode (`ArcadeManager`, `X` key)**: Score, multiplier, streaks, multikill banners, floating 3D popups, and trick bonuses (`CORPSE LAUNCH!`, `WRECK LAUNCH!`, `PANIC SCATTER!`, `DANGER CLOSE SAVE!`).

### What Did NOT Make It Into `index.html` Yet
1. **Expanded Viewable Horizon (~1.9 km × 1.9 km)** without expanding the ~440m–480m tactical play area.
2. **Interactive Squad Waypoints (`E` / Middle-Click / HUD buttons)** + **2D Obstacle-Aware A\* NavGrid** so Alpha Team stops getting snagged on buildings.

---

## 3. Copy-Paste Prompt for Antigravity

> **Paste this into Antigravity's Agent chat after opening the folder containing `index.html`:**

```text
We are continuing development on `index.html`, a Three.js (r170) AC-130H Spectre FLIR Overwatch web game.
Before making changes, inspect `index.html` so you preserve all existing systems (WHOT/BHOT WebGL FLIR shader, ThermalAssetLib models + Model Inspector [M], RealWorldMapLoader, OBB/polygon building collisions, articulated ragdolls, post-death vehicle physics, bravery/panic reactions, and Arcade Mode [X]).

Please do the following in order:

### Task 1: Modularize the Project (Optional but Strongly Recommended)
Split the ~1,700-line script inside `index.html` into clean ES modules under `src/` (e.g., `src/constants.js`, `src/audio.js`, `src/flirShader.js`, `src/mapLoader.js`, `src/assets.js`, `src/arcade.js`, `src/simulator.js`, `src/main.js`) keeping the Three.js importmap so it runs directly on any static dev server without a build step (or set up a lightweight Vite config if preferred). Verify there are zero console errors in the browser.

### Task 2: Expand the Viewable Map Horizon (~1.9 km × 1.9 km) Without Growing the Play Area
Currently the terrain ends visibly at 440m (Synthetic) / 480m (Real-World) and camera far plane is 950m.
- Raise `camera.far` to `2200` and tune `FogExp2` so distant terrain blends smoothly into the FLIR horizon.
- Replace the uniform `PlaneGeometry` in `_buildSyntheticEnvironment()` and `_buildRealWorldEnvironment()` with a non-uniform grid mesh: high vertex density inside the ~440–480m play area, smoothly stretching outward to ~±960m so map edges are never visible from orbit.
- In `DEFAULT_MAP_DATA.heightFn`, add rolling outer hills/ridges beyond `r > 210m` and scatter ambient distant trees outside the play zone.
- In `RealWorldMapLoader._fetchTerrariumDEM()`, sample a wider ~1.92 km bounding box (e.g., zoom 13 Terrarium tiles) around the 480m OSM play area so real surrounding mountains/valleys continue to the horizon. Soft-clamp extreme outer elevation so the orbiting AC-130 never clips into distant peaks.
- Keep `aimTarget` clamping, unit spawning, and objectives constrained to the original play area.

### Task 3: Interactive Squad Waypoints + Building-Aware A* Pathfinding
Currently Alpha Team only uses simple steering (`_moveSoldierWithAvoidance`) and gets caught on buildings and L-shaped walls.
- Add `_buildNavGrid()` (e.g., 4m cell resolution across `[-180, 180]`) marking cells blocked by `_isBlockedByBuilding(x, z, 1.55)` and OSM `waterPolys`.
- Add `_findNavPath(startX, startZ, goalX, goalZ)` using A* with 8-way movement (no corner-cutting) + line-of-sight string-pull smoothing.
- Use `_findNavPath()` for both Alpha Team's phase objectives and player-placed manual waypoints, plus a ~1.5s stuck detector that automatically re-plans a soldier's path if they make <1.2m progress.
- Add interactive Squad Waypoint controls:
  - Press `E`, Middle-Click (`button === 1`), or click a new `SET WP [E]` HUD button to order Alpha Team to the current `aimTarget` crosshair (resolved out of buildings).
  - Press `R` or click `AUTO OBJ [R]` to cancel and resume the active phase objective. Also auto-resume once Alpha Team reaches the manual waypoint.
  - Render a pulsing 3D FLIR ground beacon at the manual waypoint and a dashed tactical vector line/diamond on `#reticle-canvas`.

Verify everything in a live browser preview (Synthetic Valley + a Real-World AO like Blacksburg VA or Pripyat).
```

---

## 4. Good Follow-Up Tasks Once Antigravity Has It Split Into Modules
- **Arcade Mode 3b Ideas**: Slow-mo/hitstop micro-pulses on 105mm multikills, bonus score for mid-air vehicle flips, weapon-specific medals (e.g., *Bofors Precision*, *Gau-12 Shredder*), optional "Overdrive / Rapid Reload" streak perk.
- **Enemy Pathfinding Upgrade**: Reuse `_findNavPath()` for hostile squads and RPG flankers so they navigate around urban blocks instead of bunching up against walls.
- **Godot 4 Port**: Keep this web version as the playable prototype/spec and ask Antigravity to scaffold the matching Godot 4 project (`flir_thermal.gdshader`, `NavigationRegion3D`, `PhysicalBoneSimulator3D`).