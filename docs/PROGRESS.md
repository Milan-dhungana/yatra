# Development progress

## Current playable slice

- Playable 3D Kathmandu Valley covering Kathmandu, Patan and Bhaktapur from a bundled OpenStreetMap based extract with 12,000+ building footprint features and 34,000+ mapped street segments. Nearby blocks stream into the scene around the rider; façades are generated from the real footprints.
- Basantapur plaza details, vendors, pedestrians, motorcycle/rider and landmark markers are part of the Kathmandu world. Selecting another Kathmandu Valley landmark moves the ride start to that place.
- Shared destination selection for Pokhara and Kathmandu, with curated landmark coordinates and city-specific route lists.
- Kathmandu Valley landmarks include Basantapur, Swayambhunath, Boudhanath, Pashupatinath, Patan, Bhaktapur and Dharahara.
- React, TypeScript and Vite frontend with a full-screen ride setup.
- Live Pokhara street/building map and 3D terrain from the Maptoolkit community style, based on OpenStreetMap and Copernicus DEM; optional Mapbox Standard provider.
- Actual Pokhara landmark coordinates and road-route lookup through OSRM demo or Mapbox Directions.
- Real motorcycle GLB model with model scale and animation loading support.
- Direct throttle, steering, braking, boost and wheelie controls over the real 3D map, plus route guidance, moving map camera and responsive touch controls.
- Django project scaffold, player profile model and versioned profile API.

## Known gaps

- Default Maptoolkit community map and OSRM demo endpoints are not production SLAs. Production/high-volume use needs an eligible Maptoolkit plan and a dedicated routing provider or Mapbox credentials.
- Free steering can leave the road surface; the lightweight arcade controller does not simulate suspension, collisions, traffic or road snapping.
- Kathmandu geometry is a bundled OSM based extract; building façades and generic block heights are generated, and mapped coverage may have gaps. Pokhara uses live provider tiles.
- Destinations are curated points, not a complete tourism dataset. Tal Barahi is correctly identified as boat access and excluded from drive routing.
- The Django backend remains a profile API scaffold; authentication, other domain APIs, PostGIS schema and deployment are outstanding.
- Mobile touch controls need real-device validation.

## Verification

- Frontend TypeScript and Vite production build pass with a bundled MapLibre worker URL; this also fixes MapLibre GL JS v6's worker resolution under Vite.
- The production bundle still contains large mapping and Three.js chunks; real network/device performance measurement remains outstanding.
- Django migrations, system check and four player API tests passed earlier using SQLite. Backend was unchanged by the geospatial work.

## Asset/licence register

See `assets/ATTRIBUTION.md` for map, route and motorcycle model sources and their required terms/credits.
