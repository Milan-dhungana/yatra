# Yatra Kathmandu — Technical Implementation Plan

Status: living phased roadmap (incremental). The original audit was grounded in `ae582b1`; several proposed systems have since shipped. See `docs/PROGRESS.md` for current implementation status and open limitations. The historical phase checklists below are acceptance guidance, not a claim that every item remains unimplemented.

## 1. Audit summary (current state)

### Working core — preserve, do not replace
- `frontend/src/game/BasantapurWorld.tsx`: main 3D Kathmandu world. Loads `/data/real/terrain.json`, `/data/real/manifest.json`, `/data/kathmandu-valley-osm.json`, `/data/real/mountain_profiles.json`; streams 500 m real OSM/DEM chunks around the player; spatial grid index (`OSMGrid`), ground height sampling, building wall collisions, terrain mesh, grass, water, buildings, facade details, trees, street kit, life, temples, landmarks, deliveries.
- `frontend/src/game/state.ts`: shared Zustand state (camera mode, time of day, input, odometer, deliveries, discovery, pause).
- `frontend/src/game/vehiclePhysics.ts`: SI-unit motorcycle dynamics (speed, lean, suspension, wheelie, boost, brake).
- `frontend/src/game/BikeModel.tsx`: loads the supplied Kathmandu main-motorcycle GLB for the Classic player bike, animates named wheels and steering, and mounts the procedural `RiderModel`.
- `frontend/src/game/life.tsx`, `streetKit.tsx`, `temples.tsx`, `engineSound.ts`: instanced pedestrians/traffic/animals, street props, landmark architecture, procedural audio.
- `frontend/src/ui/App.tsx`, `WorldMapPanel.tsx`: HUD, minimap, MapLibre + OSRM navigation, landmark photos, touch controls.
- `tools/gis/build_basantapur_real.py`: reproducible OSM PBF + Copernicus DEM pipeline. The freshly regenerated bundle records 351,149 buildings, 33,321 roads, 1,450 chunks, 697 landmarks, 49 traffic signals and surveyed-vs-estimated height provenance. `tools/gis/reindex_bundled_chunks.py` can repair tile coverage from checked-in geometry without needing the source PBF or DEM.

### Integrated assets and presentation
- The Yatra GLB catalog is loaded through `frontend/src/game/yatraAssets.ts` and used for player and traffic bikes, nearby traffic and pedestrians, street props, animals and landmark models, with instanced fallbacks for distance/performance.
- `frontend/src/game/postfx.tsx` is wired into the main scene on non-low-power profiles, with the current render, bloom, sun glow, color grading and output passes.
- The user-supplied player motorcycle is stored at `frontend/public/assets/models/kathmandu-main-motorcycle.glb`.

### Current open risks
- Building heights are mostly estimated; only 219 OSM `height` tags are surveyed. Never present the generated heights as survey-grade.
- The player can leave mapped roads, and the vehicle model is arcade-style rather than a full tire simulation.
- The bundled map is now a fresh export from the Geofabrik Nepal OSM extract (2026-12-31 snapshot) and Copernicus DEM GLO-30 tile. It remains a rectangular coverage crop rather than an administrative Kathmandu Valley boundary.
- The build reports large Three.js and MapLibre chunks; target-device frame-time, memory and touch testing remain outstanding.
- External Maptoolkit/OSRM free endpoints are not production SLAs.

## 2. Principles and constraints
1. **Geographic honesty**: use real OSM geometry and DEM terrain; label estimated building heights as estimates; no fabricated "real" coordinates or placeholder buildings where OSM footprints exist.
2. **Incremental, additive**: keep the current playable world running at every milestone; replace individual visuals/systems behind existing interfaces rather than rewriting `BasantapurWorld.tsx`.
3. **Performance budget**: 500 m chunk streaming, spatial index, instancing and LOD remain the backbone. Any new asset is budgeted by triangle count and count-per-chunk; no whole-city loads. Target stable 30+ fps on a 4-core laptop with `LOW_POWER` safeguards.
4. **Verify every milestone**: `tsc --noEmit`, `vite build`, dev server smoke test, and feature-specific browser/runtime checks; report changed files and results.

## 3. Phased implementation

### Phase 0 — Baseline verification & documentation
- Write this plan before code changes.
- Confirm current build/typecheck passes as the baseline; record any pre-existing failures.
- Validate chunk/terrain manifest integrity and attribution requirements.

### Phase 1 — Quality, lighting and post-processing (highest visual impact, low risk)
- Fix `frontend/src/game/postfx.tsx`:
  - Remove `addAfterEffect(composer.render)`; use `RenderPass` as the single scene render.
  - Construct `UnrealBloomPass(new THREE.Vector2(w, h), strength, radius, threshold)`.
  - Make `ColorGradingPass` neutral at `saturation = 1.0`, `contrast = 1.0`, `exposure = 1.0`.
  - Make `VolumetricLightPass` a subtle radial screen-space sun glow aligned with the actual sun direction, not a darkening angle function.
  - Handle resize, low-power disable, and dispose.
- Wire `PostFX` into `BasantapurWorld.tsx` Canvas with `!LOW_POWER` guard; expose intensity in state if useful.
- Improve `LIGHTING` presets (sun elevation/azimuth by `timeOfDay`, sky/fog colors, exposure, shadow bias) and add subtle atmospheric haze consistent with DEM mountain skyline.
- **Verify**: typecheck, build, dev runtime with no WebGL/postfx errors; visually confirm morning/golden/dusk differences.

### Phase 2 — Wire the committed GLB asset catalog (`loadYatra`)
- Audit selected GLBs (triangle counts, pivot/scale, animations) from `manifest.json`.
- Extend `frontend/src/yatra-assets.js` (or add typed TS wrapper `frontend/src/game/yatraAssets.ts`) with a cached, chunk-scoped loader: load only models needed within the active streaming radius; pool/dispose on chunk eviction; respect `LOW_POWER`.
- Use real models where they upgrade visuals without breaking performance:
  - Player motorcycle / rider variants (optional selection in HUD).
  - Traffic vehicles (bus, taxi, jeep, car, microbus, safa, scooter, bicycle) replacing/augmenting procedural boxes in `life.tsx`.
  - Pedestrians with `idle`/`walk` animation clips instead of static instanced capsules (instanced or pooled by nearby chunks).
  - Street furniture and cultural props (prayer flags, tea stall, fruit stall, streetlights, poles, dhunge dhara) in `streetKit.tsx`.
  - Landmark hero models (Dharahara, stupa, temple) where coordinates match real landmark data.
- Keep instancing for high-count items; GLBs only for near-camera/hero items with a distance LOD back to instanced geometry.
- **Verify**: asset loading via network tab, no 404s, bounded draw calls/triangles, animations playing, typecheck + build.

### Phase 3 — True first-person and walking mode
- Add `CameraMode = 'follow' | 'first' | 'cockpit'` or reinterpret `'first'` as a real handlebars/cockpit view: position at rider eye height, forward along bike heading, slight speed-dependent FOV and lean, handlebar/gauge overlay from bike model, collision-aware near clip.
- Add foot/walk mode toggle (e.g. `E` or HUD button): dismount bike, walk on terrain with building collision, camera height ~1.65 m, re-mount near bike; supports three-person/foot first-person toggle.
- Update `state.ts` input bindings and `App.tsx` HUD/controls hint; ensure pause/touch controls stay coherent.
- **Verify**: mode switching, collision against real building footprints, camera never clips into terrain, typecheck + build.

### Phase 4 — Dynamic weather & time-of-day cycle
- Add `Weather = 'clear' | 'haze' | 'rain' | 'fog'` and optional automatic time progression toggle.
- Interpolate sun angle, sky, fog density/color, ambient/hemisphere intensity, road wetness/specular, rain particle system (instanced/points around player), audible rain ambience via `engineSound.ts`.
- Weather affects handling (reduced grip on wet road) and visibility; keep low-power fallback.
- **Verify**: all weather states render, no performance collapse, handling effect measurable, typecheck + build.

### Phase 5 — Living traffic, pedestrians, and road adherence
- Build road graph from real OSM ways in active chunks (already indexed): snap AI vehicles to road centerlines/lanes, respect one-way and speed tiers, follow intersections, stop at signals and behind traffic, yield to pedestrians at crosswalks.
- Upgrade pedestrian navigation: sidewalks/paths from OSM `highway=footway|pedestrian|sidewalk`, crosswalk usage, avoidance of vehicles; use animated GLB walk clips from Phase 2.
- Add vehicle/pedestrian interaction (braking, horn/ambient cues), local street activity near shops and squares.
- Add Nepalese traffic lights and road signs from real OSM tags where available; do not invent signals where OSM has none.
- **Verify**: AI stays on real roads across chunk boundaries, no stuck vehicles, reduced intersections collisions, typecheck + build.

### Phase 6 — Gameplay: photo mode, landmark discovery, deliveries
- Photo mode: hide HUD, free orbit/zoom camera around player or landmark, preset focal lengths, optional filter/time-of-day override, high-DPI canvas capture/download.
- Landmark discovery: radius-based discovery using `LOCATIONS` plus OSM-tagged historic/amenity landmarks in streamed chunks; toast, journal, XP/progress persisted to localStorage (or Django API when available).
- Delivery missions: expand `DELIVERY_ORDERS` with real landmark endpoints, route guidance using existing OSRM panel, ETA/distance from real coordinates, weather/time bonus.
- Interactive locations: tea stall, temple courtyard, viewpoint with contextual prompt and camera/audio response.
- **Verify**: full mission loop, photo export, discovery persistence, typecheck + build.

### Phase 7 — Performance hardening and production readiness
- Profile chunk streaming, draw calls, triangles, texture memory; tune `LOW_POWER` thresholds and LOD distances.
- Compress oversized GLBs/textures, lazy-load heavy UI (MapLibre panel), preload adjacent chunks on movement direction.
- Validate mobile/touch controls (or documented device test), harden external API fallbacks (OSRM/tiles) with timeouts/cache.
- Run full verification suite: typecheck, production build, backend tests, runtime smoke test.

## 4. Verification checklist (per milestone)
- `cd frontend && npx tsc --noEmit`
- `cd frontend && npm run build`
- Run dev server and open in browser; check console for errors, WebGL warnings, failed network requests; confirm feature behavior interactively.
- Check `docs/PROGRESS.md` and `assets/ATTRIBUTION.md` remain accurate as assets/features change.

## 5. Non-goals / honest limitations
- Survey-grade building heights and interior maps are not available; heights remain estimated except where OSM `height` tags exist.
- Free third-party tile/routing endpoints are best-effort demos, not production SLAs.
- Not a full driving simulator: motorcycle physics remain arcade-realistic with suspension/lean, not full tire-model simulation.
