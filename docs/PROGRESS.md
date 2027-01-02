# Development progress

## Current playable slice

- Playable 3D Kathmandu Valley covering Kathmandu, Patan and Bhaktapur from a fresh Geofabrik Nepal OSM extract and Copernicus DEM GLO-30 tile, with 351,149 building footprints, 33,321 mapped roads, 517 water features, 697 landmarks, and 500 m chunk streaming (`frontend/public/data/real/`). Building heights are mostly estimated (`median_by_type`, `osm_levels_x3.0`, `median_global`); only 221 OSM `height` tags are surveyed.
- **Geographic chunk coverage:** roads, water, and building footprints are assigned to every 500 m tile their geometry intersects. The regenerated dataset has 1,450 chunk files; polygon assignment excludes empty tiles inside concave footprint bounding boxes. Terrain, roads, buildings, water and landmarks share the exporter’s local tangent-plane origin.
- **Post-processing & lighting (`postfx.tsx`, `SceneLighting`):** `EffectComposer` pipeline (`RenderPass` -> `UnrealBloomPass` -> `VolumetricLightPass` -> `SunGlowPass` -> neutral `ColorGradingPass` -> `RcasSharpenPass` -> `OutputPass`), physical sky scattering for morning/golden, starfield for dusk, player-following shadow frustum, and `LOW_POWER` bypass. The composer is rendered through a global after-effect (after R3F's own frame render) so the composited output is what shows on screen.
- **Planar reflections (`BasantapurWorld.tsx`):** Closed water polygons and road ribbons get a `Reflector`-based mirror plane laid flat on the XZ ground plane (`FLAT_ROTATION`), using an XY-plane geometry clone for water and a footprint-aligned `PlaneGeometry` for roads.
- **Yatra GLB asset catalog (`yatraAssets.ts`):** Lazy, cached loader wired into `BikeModel` (selectable Classic, Red Bike, Ridehail, Scooter), `Life` (near-camera GLB traffic with spinning wheels, animated `idle`/`walk` pedestrians, cows, street dogs with distance LOD fallback to `InstancedMesh`), `StreetKit` (tea stalls, fruit carts, prayer flags, streetlights), and `Temples` (`dharahara_tower`, `stupa`, `temple_pagoda`, `dhunge_dhara`).
- **Camera & walking modes:** Wide chase (`follow`), true rider eye-height first-person (`first`), handlebar/gauge cockpit (`cockpit`) with speed-dependent FOV and subtle lean, plus dismount/walk mode (`E`) with animated GLB avatar, building footprint collision, and bike re-mount.
- **Dynamic weather & day cycle (`WeatherEffects.tsx`):** `clear`, `haze`, `rain`, and `fog` presets with optional automatic time-of-day cycling, rain particle system, rain ambience via WebAudio (`engineSound.ts`), wet road specular roughness, and reduced wet-road grip in `vehiclePhysics.ts`.
- **Traffic & pedestrian AI (`life.tsx`):** 40 pedestrians and 20 mixed Kathmandu traffic agents follow motorable OSM road classes with class-based speed tiers, `oneway` tag respect, pedestrian/player yielding, horn reaction (`H`), and OSM-mapped signals. Nearby pedestrians use Nepalese GLB models with idle/walk animations; distant crowds use animated instanced figures. Local buses and tempos stop at marked roadside service stops, exchange simulated passengers, and show nearby pickup/drop-off counts. Forty-nine signal nodes are included in the fresh Geofabrik OSM extract (2026-12-31 snapshot); 48 are within 3 m of a mapped road centerline. Nearby streets have denser food stalls and vendors, with brighter fill lighting for facades and road surfaces.
- **Collision & camera safety (`BasantapurWorld.tsx`):** Motorcycle collision samples cover the bike's width as well as its length, depenetration prefers the wall of the footprint actually containing the player, and the follow camera clips at building walls instead of passing through them.
- **Gameplay & hardening:** Photo mode (`P`) with `OrbitControls`, focal length, filters, and PNG capture; radius-based landmark discovery persisted to `localStorage` with XP and toast notifications; expanded Kathmandu Valley delivery loop with weather/dusk bonus multipliers; interactive tea stalls, temples, and Dharahara viewpoint prompts (`E`); lazy-loaded `WorldMapPanel` with 8 s OSRM request timeout.
- Basantapur plaza details, vendors, pedestrians, motorcycle/rider and landmark markers are part of the Kathmandu world. Selecting another Kathmandu Valley landmark moves the ride start to that place.
- Shared destination selection for Pokhara and Kathmandu, with curated landmark coordinates and city-specific route lists.
- Kathmandu Valley landmarks include Basantapur, Swayambhunath, Boudhanath, Pashupatinath, Patan, Bhaktapur and Dharahara.
- React, TypeScript and Vite frontend with a full-screen ride setup.
- Live Pokhara street/building map and 3D terrain from the Maptoolkit community style, based on OpenStreetMap and Copernicus DEM; optional Mapbox Standard provider.
- Actual Pokhara landmark coordinates and road-route lookup through OSRM demo or Mapbox Directions.
- Real motorcycle GLB model with model scale and animation loading support.
- Direct throttle, steering, braking, boost and wheelie controls over the real 3D map, plus route guidance, moving map camera and responsive touch controls.
- Django project scaffold, player profile model and versioned profile API.

## Kathmandu Valley 3D asset pack integration

- Added 119 metric GLB models from the supplied `kathmandu_3d_assets.zip` under `frontend/public/models/yatra/kathmandu/` and registered them into the existing `manifest.json` (62 v4 + 119 new = 181 assets) via `tools/assets/register_kathmandu_pack.py`; no loader changes required.
- `temples.tsx` maps real OSM religious landmark names to authentic models (`boudha_style_stupa`, `pagoda_temple_3tier`, `mani_prayer_wheel_wall`, `ganesh_street_shrine`, `stone_chaitya`, `dhunge_dhara_stone_spout`, `pati_resthouse`, `sattal_2storey_shelter`, `bahal_gateway_arch`, etc.) with procedural fallbacks.
- `BasantapurWorld.tsx` upgrades the nearest eligible OSM residential footprint with a footprint-aligned Newari GLB house (`HeroNewariBuilding`, OSM collision retained), replaces the hero facade with carved `dhwakha_carved_doorway` + `sanjhya_bay_window` + `carved_lattice_window`, and fills Durbar Square with a `pati_square_pavilion`, prayer-wheel wall, guardian lions, water spout, butter-lamp stand, Ganesh shrine, lantern posts, GLB vendors and market carts.
- `streetKit.tsx` mixes in `chiya_cart`, `momo_stall`, `street_food_cart`, `vegetable_vendor_cart`, `paan_kiosk`, `bus_shelter`, `prayer_flags_and_lanterns`, `street_lamp_modern`, `tuki_lantern_post`, `kathmandu_taxi`, and `tempo_three_wheeler` as bounded near-camera GLB props (low-power safe).
- Verified: `npm run typecheck`, `npm run build`, and Three.js `GLTFLoader.parse` across all 119 new GLBs.

## Recent Yatra Nepal upgrades

- **Additional bug & performance fixes (second pass):**
  - Fixed `postfx.tsx` multi-canvas conflict: switched `composer.render()` back into `useFrame(..., 1)` instead of global `addAfterEffect()` (which fired on `SetupBikePreview`'s secondary `<Canvas>` and caused context contention/flickering), and disabled `VolumetricLightPass` when `lightIntensity <= 0.001`.
  - Cut DEM terrain mesh from `1,155,796` triangles down to `~39,000` triangles (`~30×` faster) using a two-tier `TerrainMesh`: full-resolution 25 m local patch (`±750 m` around the player for exact road/building alignment) plus a relief-shaded stride-6 valley skirt with elevation/slope vertex colors (`urban basin -> forested olive hills -> slate ridges`).
  - Capped water `PlanarReflection` to the single nearest closed pond within `180 m`, lowered derived Sobel PBR texture canvas size to `256 px` (`kathmanduTextures.ts`, `assetMaterials.ts`), and deferred old PBR texture disposal by 500 ms so materials never reference disposed textures during upgrade.
  - Stopped `Building` material recreation on `textureVersion` changes (now updates `wallMat`/`roofMat` maps in place), replaced `alphaHash` stippling in `life.tsx` with clean opacity/discard fading, batched chunk fetches (`Promise.all`) to avoid redundant spatial-index rebuilds, tightened `heroBuildings` modulus to keep dense old-city GLB counts bounded, fixed `BikeModel.tsx` paint-tint leak by restoring original materials and disposing clones, fixed delivery card overlap (`top: 68px`) and timer bar denominator, and added safe alley depenetration when switching to wider vehicles.
  - Fixed `favicon.ico` 404 by linking `/favicon.svg` in `index.html`, and tightened `ride-setup-panel` spacing so Step 1 fits cleanly on `1280×720` screens without heavy vertical clipping.
- **Original Nepali artwork inspired by the uploaded reference style (`nepaliArtwork.ts`):**
  - Original procedural **Lungta prayer-flag** textures (blue/white/red/green/yellow with wind-horse & mantra blocks) on `StupaModel`.
  - Original **carved San Jhya wood lattice** texture on `DurbarPagoda` windows.
  - Original weathered **Nepali tin signs** (`"IT'S MOMO, NOT MOMOs"`, `"चिया · खाजा घर"`, `"वसन्तपुर दरबार · HERITAGE ZONE · NO HORNS"`).
  - Mixed signature Kathmandu purple **Jacaranda** blossom trees into `StreetTrees` (~18%) and added animated **temple monkeys** (`PlazaMonkeys`) around Durbar Square.
  - *Note:* Zero pixels were copied from the uploaded third-party reference images; all added textures are original procedural canvases.
- **Verified:** `npm run typecheck`, `npm run build`, and headless Chrome diagnostic (`0` JS exceptions, `0` console errors/warnings, `0` failed network requests including favicon).

- **Critical bug & perf fixes (`BasantapurWorld.tsx`, `life.tsx`):**
  - Removed the per-road `<PlanarReflection>` (`Reflector`) render pass and inline un-disposed `PlaneGeometry` leak that forced a full extra scene render per road segment every frame. Guarded water `PlanarReflection` with `!LOW_POWER`, capped reflector texture size at 256×256, and properly disposed `geo`/`reflectorGeo`.
  - Fixed buildings changing appearance when approaching: replaced the top-32 distance-cutoff `heroBuildings` swap with deterministic ID-only selection across the full `renderBuildings` radius.
  - Cached the road spatial-grid query inside `surfaceAt` once per frame instead of querying 5 times per frame.
  - Increased traffic/pedestrian spawn clearance (`>= 42 m` / `>= 18 m` from player), synced `lifeRef` immediately on spawn, and placed turning vehicles cleanly past junction margins to prevent endpoint oscillation.
- **Verified new landmarks (`locations.ts`):** Added Thamel Chowk (`27.71434, 85.31138`), Garden of Dreams (`27.71411, 85.31483`, OSM way `85650618`), and Kirtipur / Bagh Bhairab (`27.67944, 85.27646`, OSM way `317754743`) — all inside the real DEM/OSM bounding box.
- **Multi-vehicle Garage & physics (`vehicles.ts`, `vehiclePhysics.ts`, `BikeModel.tsx`, `GaragePanel.tsx`):**
  - 12 drivable vehicles using bundled GLB assets (Classic 350, Himal 411, Dhaka Commuter, Valley Scooter, Safa Tempo, Kathmandu Taxi, City Hatchback, Valley Sedan, Himal EV SUV, 4x4 Hill Jeep, KTM Microbus, Sajha City Bus).
  - Per-vehicle SI tuning (top speed, boost, acceleration, braking, turn rate, body roll vs bike lean, wheelie eligibility, collision width/length, camera offsets, fuel capacity/burn rate, and `bike`/`car`/`bus` engine audio profiles).
  - Virtual NPR unlocking, paint customization swatches, fuel gauge + NPR 200 refuel, dynamic headlights (`L`), brake lights, and blinking turn signals (`Z`/`X`).
- **Missions & virtual NPR economy (`missions.ts`, `MissionsPanel.tsx`, `state.ts`):**
  - 9 structured missions across Food Delivery, Grocery Run, Passenger Transport, Medical Express, Tourist Tour, and Time Trial categories with weather/night bonus multipliers, persistent NPR wallet, XP, and mission history.
- **Reusable cultural interactions (`interactions.ts`):**
  - Removed duplicated `npcSpots` array and added momo stall (NPR 120), pani puri & chatpate cart (NPR 60), prayer wheels, butter lamps (NPR 20), bench/pati sitting with seated camera height, chiya stalls (NPR 30), temple bells, viewpoints, and Namaste NPC greetings.
- **Weather, time & Photo Mode (`WeatherEffects.tsx`, `BasantapurWorld.tsx`, `App.tsx`, `MapExperience.tsx`):**
  - Added `cloudy` weather and expanded lighting to 6 presets (`sunrise`, `morning`, `afternoon`, `golden`, `dusk`, `night`) with night starfield and automatic dusk/night lighting.
  - Enhanced HUD telemetry (gear `R`/`N`/`1`–`5`, fuel bar, NPR wallet, headlight/signal icons, active vehicle chip), upgraded Pause/Main Menu (`Continue`, `New Game`, `Garage`, `Map`, `Missions`, `Photo mode`, `Settings`), and enhanced Photo Mode (`Hide UI`, zoom/height sliders, focal length, filters, time, weather, PNG capture).
- **Verified:** `npm run typecheck`, `npm run build` (including lazy chunks for `GaragePanel`, `MissionsPanel`, `WorldMapPanel`), GLB file verification (11/11 garage GLBs present in manifest and disk), and bounding-box verification for the 3 new landmarks. Runtime browser/frame-rate profiling and Django tests (no local `.venv` installed) remain to be run interactively.

## Known gaps

- Default Maptoolkit community map and OSRM demo endpoints are not production SLAs. Production/high-volume use needs an eligible Maptoolkit plan and a dedicated routing provider or Mapbox credentials.
- The player can leave mapped road surfaces; handling is arcade-style, not a full tire/vehicle dynamics model. Road-following AI is separate from the player controller.
- The fresh export uses the Kathmandu coverage rectangle from the source dataset, not an administrative Kathmandu Valley boundary. Building heights remain mostly estimates, and OSM coverage/tagging can be incomplete.
- Kathmandu building façades are generated from mapped footprints and many heights are estimates. OSM coverage and signal tagging can be incomplete. Pokhara uses live provider tiles.
- Destinations are curated points, not a complete tourism dataset. Tal Barahi is correctly identified as boat access and excluded from drive routing.
- The Django backend remains a profile API scaffold; authentication, other domain APIs, PostGIS schema and deployment are outstanding.
- The production build reports several chunks over 500 kB. Frame time, memory, and touch controls still need measurements on target devices; do not treat the current desktop smoke test as a performance certification.

## Verification

- Frontend TypeScript and Vite production build pass with a bundled MapLibre worker URL; this also fixes MapLibre GL JS v6's worker resolution under Vite.
- The production bundle still contains large mapping and Three.js chunks; real network/device performance measurement remains outstanding.
- Django migrations, system check and four player API tests passed earlier using SQLite. Backend was unchanged by the geospatial work.

## Asset/licence register

See `assets/ATTRIBUTION.md` for map, route and motorcycle model sources and their required terms/credits.
