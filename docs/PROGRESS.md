# Development progress

## Current playable slice

- Playable 3D Kathmandu Valley covering Kathmandu, Patan and Bhaktapur from a fresh Geofabrik Nepal OSM extract and Copernicus DEM GLO-30 tile, with 351,149 building footprints, 33,321 mapped roads, 517 water features, 697 landmarks, and 500 m chunk streaming (`frontend/public/data/real/`). Building heights are mostly estimated (`median_by_type`, `osm_levels_x3.0`, `median_global`); only 221 OSM `height` tags are surveyed.
- **Geographic chunk coverage:** roads, water, and building footprints are assigned to every 500 m tile their geometry intersects. The regenerated dataset has 1,450 chunk files; polygon assignment excludes empty tiles inside concave footprint bounding boxes. Terrain, roads, buildings, water and landmarks share the exporter’s local tangent-plane origin.
- **Post-processing & lighting (`postfx.tsx`, `SceneLighting`):** Fixed `EffectComposer` pipeline (`RenderPass` -> `UnrealBloomPass` -> `SunGlowPass` -> neutral `ColorGradingPass` -> `OutputPass`), physical sky scattering for morning/golden, starfield for dusk, player-following shadow frustum, and `LOW_POWER` bypass.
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
