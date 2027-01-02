import { useEffect, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Canvas } from '@react-three/fiber';
import { Suspense } from 'react';
import { input, useGame } from './state';
import { getLocation, LOCATIONS, type CityId, type Coordinates } from './locations';
import BikeModel from './BikeModel';
import BasantapurWorld from './BasantapurWorld';
import { motorcycleLean, motorcycleYawRate, stepMotorcycleSpeed } from './vehiclePhysics';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@maptoolkit/maplibre-logo-control/style.css';

type Props = { started: boolean; destinationId: string; cityId: CityId; onMapReady: () => void };
type MapApi = any;
type RouteResponse = { coordinates: Coordinates[]; distance: number; duration: number };

const MAPBOX_STYLE = 'mapbox://styles/mapbox/standard';
const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_ACCESS_TOKEN as string | undefined;
const MAPTOOLKIT_STYLE = 'https://styles.maptoolkit.org/street-3d.json';
const OPEN_MAP_FALLBACK = {
  version: 8 as const,
  sources: {
    openstreetmap: {
      type: 'raster' as const,
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [
    { id: 'paper', type: 'background' as const, paint: { 'background-color': '#d9d2c0' } },
    { id: 'osm-raster', type: 'raster' as const, source: 'openstreetmap', paint: { 'raster-fade-duration': 200 } },
  ],
};
const WIDE_CAMERA = { pitch: 54, zoom: 16.5 };
const CLOSE_CAMERA = { pitch: 64, zoom: 17.8 };

function rideCamera(camera: 'first' | 'follow' | 'cockpit') {
  return camera === 'follow' ? WIDE_CAMERA : CLOSE_CAMERA;
}

function bikeElement() {
  const element = document.createElement('div');
  element.className = 'geo-bike-marker';
  element.setAttribute('aria-label', 'Motorcycle location');
  const root: Root = createRoot(element);
  root.render(<Canvas dpr={[1, 1.5]} camera={{ position: [2.5, 1.65, 2.7], fov: 30 }} gl={{ alpha: true, antialias: true, powerPreference: 'low-power' }}>
    <ambientLight intensity={1.25} />
    <directionalLight position={[-2, 5, 4]} intensity={3.3} />
    <Suspense fallback={null}><BikeModel /></Suspense>
  </Canvas>);
  return { element, root };
}

function bearingBetween(a: Coordinates, b: Coordinates) {
  const rad = Math.PI / 180;
  const y = Math.sin((b[0] - a[0]) * rad) * Math.cos(b[1] * rad);
  const x = Math.cos(a[1] * rad) * Math.sin(b[1] * rad) - Math.sin(a[1] * rad) * Math.cos(b[1] * rad) * Math.cos((b[0] - a[0]) * rad);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

function moveBy(origin: Coordinates, bearing: number, metres: number): Coordinates {
  const radius = 6371000;
  const angle = metres / radius;
  const direction = bearing * Math.PI / 180;
  const latitude = origin[1] * Math.PI / 180;
  const longitude = origin[0] * Math.PI / 180;
  const nextLatitude = Math.asin(Math.sin(latitude) * Math.cos(angle) + Math.cos(latitude) * Math.sin(angle) * Math.cos(direction));
  const nextLongitude = longitude + Math.atan2(Math.sin(direction) * Math.sin(angle) * Math.cos(latitude), Math.cos(angle) - Math.sin(latitude) * Math.sin(nextLatitude));
  return [nextLongitude * 180 / Math.PI, nextLatitude * 180 / Math.PI];
}

async function fetchRoute(origin: Coordinates, destination: Coordinates): Promise<RouteResponse> {
  let url: string;
  if (MAPBOX_TOKEN) {
    url = `https://api.mapbox.com/directions/v5/mapbox/driving/${origin[0]},${origin[1]};${destination[0]},${destination[1]}?geometries=geojson&overview=full&access_token=${encodeURIComponent(MAPBOX_TOKEN)}`;
  } else {
    // Low-volume development route fallback. Production should use a dedicated routing service.
    url = `https://router.project-osrm.org/route/v1/driving/${origin[0]},${origin[1]};${destination[0]},${destination[1]}?overview=full&geometries=geojson&steps=false`;
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Routing service returned ${response.status}.`);
  const body = await response.json();
  const route = MAPBOX_TOKEN ? body.routes?.[0] : body.routes?.[0];
  const coordinates = route?.geometry?.coordinates as Coordinates[] | undefined;
  if (!coordinates?.length) throw new Error('No driveable road route was found for this destination.');
  return { coordinates, distance: route.distance, duration: route.duration };
}

function MapTilesExperience({ started, destinationId, cityId, onMapReady }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapApi>(null);
  const collisionLayers = useRef<string[]>([]);
  const bikeMarker = useRef<MapApi>(null);
  const bikeRoot = useRef<Root>(null);
  const routeCoordinates = useRef<Coordinates[]>([]);
  const riderPosition = useRef<Coordinates | null>(null);
  const lastStoreSync = useRef(0);
  const velocity = useRef(0);
  const heading = useRef(0);
  const destinationRef = useRef(destinationId);
  const routeGeneration = useRef(0);
  const active = useRef(started);
  const mapReady = useRef(false);
  const camera = useGame((s) => s.camera);
  const timeOfDay = useGame((s) => s.timeOfDay);
  const appError = useGame((s) => s.setRouteStatus);
  const setPlayerPosition = useGame((s) => s.setPlayerPosition);
  const setBikeMotion = useGame((s) => s.setBikeMotion);
  const setRoute = useGame((s) => s.setRoute);
  const setSpeed = useGame((s) => s.setSpeed);
  const setHeading = useGame((s) => s.setHeading);
  const routeRequestId = useGame((s) => s.routeRequestId);

  useEffect(() => { active.current = started; }, [started]);

  useEffect(() => {
    let disposed = false;
    let localMap: MapApi;
    let MarkerClass: MapApi;
    let mapKind: 'mapbox' | 'maplibre';
    let fallbackAttempted = false;

    async function mountMap() {
      if (!container.current) return;
      const initial = useGame.getState().playerPosition;
      riderPosition.current = initial;
      const initialCamera = useGame.getState().camera;
      const mapOptions = {
        container: container.current,
        center: initial,
        zoom: 16.1,
        pitch: rideCamera(initialCamera).pitch,
        bearing: 0,
        maxPitch: 78,
        minZoom: 12,
        maxZoom: 20,
        attributionControl: false as const,
        canvasContextAttributes: { antialias: true },
        cooperativeGestures: true,
      };

      if (MAPBOX_TOKEN) {
        const mapbox = await import('mapbox-gl/esm');
        if (disposed) return;
        mapKind = 'mapbox';
        MarkerClass = mapbox.Marker;
        localMap = new mapbox.Map({ ...mapOptions, style: MAPBOX_STYLE, accessToken: MAPBOX_TOKEN });
        localMap.addControl(new mapbox.AttributionControl({ compact: false }), 'bottom-right');
        localMap.addControl(new mapbox.NavigationControl({ visualizePitch: true }), 'top-right');
      } else {
        const [maplibre, logoModule, workerAsset] = await Promise.all([
          import('maplibre-gl'),
          import('@maptoolkit/maplibre-logo-control'),
          import('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'),
        ]);
        if (disposed) return;
        maplibre.setWorkerUrl(workerAsset.default);
        mapKind = 'maplibre';
        MarkerClass = maplibre.Marker;
        localMap = new maplibre.Map({ ...mapOptions, style: MAPTOOLKIT_STYLE });
        localMap.addControl(new maplibre.AttributionControl({ compact: false, customAttribution: '<a href="https://www.maptoolkit.com/copyright/" target="_blank" rel="noopener">© Maptoolkit</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">Openstreetmap</a>' }), 'bottom-right');
        localMap.addControl(new maplibre.NavigationControl({ visualizePitch: true }), 'top-right');
        localMap.addControl(new logoModule.LogoControl(), 'bottom-left');
      }

      map.current = localMap;
      localMap.once('style.load', () => {
        if (disposed) return;
        mapReady.current = true;
        collisionLayers.current = (localMap.getStyle().layers ?? [])
          .filter((layer: { id: string; type?: string }) => {
            const id = layer.id.toLowerCase();
            return (id.includes('building') && (layer.type === 'fill-extrusion' || layer.type === 'fill')) || id.includes('water_area') || id.includes('road_walls') || id.includes('barrier');
          })
          .map((layer: { id: string }) => layer.id);
        onMapReady();
        if (mapKind === 'mapbox') {
          if (!localMap.getSource('mapbox-dem')) {
            localMap.addSource('mapbox-dem', { type: 'raster-dem', url: 'mapbox://mapbox.mapbox-terrain-dem-v1', tileSize: 512, maxzoom: 14 });
          }
          localMap.setTerrain({ source: 'mapbox-dem', exaggeration: 1 });
          localMap.setConfigProperty('basemap', 'lightPreset', ({ sunrise: 'dawn', morning: 'day', afternoon: 'day', golden: 'dusk', dusk: 'dusk', night: 'night' } as const)[useGame.getState().timeOfDay]);
        }
        localMap.addSource('ride-route', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });
        localMap.addLayer({
          id: 'ride-route-line', type: 'line', source: 'ride-route',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#d6a266', 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 3, 18, 7], 'line-opacity': 0.95 },
        });
        localMap.addSource('destination-landmarks', {
          type: 'geojson',
          data: {
            type: 'FeatureCollection',
            features: LOCATIONS.map((place) => ({
              type: 'Feature', geometry: { type: 'Point', coordinates: place.coordinates },
              properties: { id: place.id, name: place.name, subtitle: place.subtitle, routeable: place.routeable, city: place.city },
            })),
          },
        });
        localMap.addLayer({
          id: 'destination-landmark-points', type: 'circle', source: 'destination-landmarks',
          paint: { 'circle-radius': ['case', ['==', ['get', 'routeable'], true], 5, 6], 'circle-color': '#e4aa69', 'circle-stroke-color': '#fff2d5', 'circle-stroke-width': 1.5 },
        });
        localMap.addLayer({
          id: 'destination-landmark-labels', type: 'symbol', source: 'destination-landmarks', minzoom: 14,
          layout: { 'text-field': ['get', 'name'], 'text-size': 11, 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-font': ['Noto Sans Bold'] },
          paint: { 'text-color': '#f5ead5', 'text-halo-color': '#26312d', 'text-halo-width': 1.5 },
        });
        const { element, root } = bikeElement();
        bikeRoot.current = root;
        bikeMarker.current = new MarkerClass({ element, anchor: 'center', rotationAlignment: 'map', pitchAlignment: 'map' }).setLngLat(initial).addTo(localMap);
        void loadRoute(useGame.getState().destinationId, initial);
      });
      localMap.on('error', (event: { error?: Error }) => {
        if (!mapReady.current && event.error && mapKind === 'maplibre' && !fallbackAttempted) {
          fallbackAttempted = true;
          localMap.setStyle(OPEN_MAP_FALLBACK);
        } else if (!mapReady.current && event.error && !fallbackAttempted) {
          appError('error', `Map style could not load: ${event.error.message}`);
        }
      });
      window.setTimeout(() => {
        if (disposed || mapReady.current || fallbackAttempted || mapKind !== 'maplibre') return;
        fallbackAttempted = true;
        localMap.setStyle(OPEN_MAP_FALLBACK);
      }, 8000);
    }

    void mountMap().catch((error: unknown) => {
      const message = error instanceof Error ? error.message : 'Map service failed to load.';
      appError('error', message);
    });

    return () => {
      disposed = true;
      bikeRoot.current?.unmount();
      bikeRoot.current = null;
      bikeMarker.current?.remove();
      bikeMarker.current = null;
      localMap?.remove();
      map.current = null;
      mapReady.current = false;
    };
  }, [appError, onMapReady]);

  async function loadRoute(id: string, origin = useGame.getState().playerPosition) {
    const generation = ++routeGeneration.current;
    destinationRef.current = id;
    const destination = getLocation(id);
    if (!destination.routeable) {
      appError('error', 'This island landmark is reached by boat; choose a road destination.');
      return;
    }
    appError('loading');
    try {
      const result = await fetchRoute(origin, destination.coordinates);
      if (generation !== routeGeneration.current || destinationRef.current !== id) return;
      routeCoordinates.current = result.coordinates;
      if (result.coordinates.length > 1 && (!active.current || Math.abs(velocity.current) < 0.1)) heading.current = bearingBetween(result.coordinates[0], result.coordinates[1]);
      const currentPosition = useGame.getState().playerPosition;
      if (!active.current) {
        riderPosition.current = result.coordinates[0];
        setPlayerPosition(result.coordinates[0]);
      }
      setRoute(result.distance, result.duration);
      const source = map.current?.getSource('ride-route');
      source?.setData({
        type: 'Feature',
        properties: { destination: destination.name, source: MAPBOX_TOKEN ? 'Mapbox Directions' : 'OSRM' },
        geometry: { type: 'LineString', coordinates: result.coordinates },
      });
      bikeMarker.current?.setLngLat(active.current ? currentPosition : result.coordinates[0]);
      if (!active.current) map.current?.easeTo({ center: result.coordinates[0], zoom: 16.8, pitch: 66, bearing: heading.current, duration: 850 });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not calculate a road route.';
      if (generation === routeGeneration.current && destinationRef.current === id) appError('error', message);
    }
  }

  useEffect(() => {
    destinationRef.current = destinationId;
    // Invalidate an in-flight response immediately, before the debounce timer
    // starts the replacement request (including same-destination retries).
    routeGeneration.current += 1;
    appError('loading');
    if (!mapReady.current) return;
    const timer = window.setTimeout(() => { void loadRoute(destinationId); }, 1100);
    return () => window.clearTimeout(timer);
  }, [destinationId, routeRequestId]);

  useEffect(() => {
    riderPosition.current = useGame.getState().playerPosition;
  }, [cityId]);

  useEffect(() => {
    const currentMap = map.current;
    if (!currentMap) return;
        const view = started ? rideCamera(camera) : { pitch: camera === 'first' ? 54 : 45, zoom: 15.5 };
    currentMap.easeTo({ pitch: view.pitch, zoom: view.zoom, duration: 900 });
  }, [camera, started]);

  useEffect(() => {
    if (!container.current) return;
    container.current.parentElement?.setAttribute('data-time', timeOfDay);
    if (MAPBOX_TOKEN) {
      const lightPreset = ({ sunrise: 'dawn', morning: 'day', afternoon: 'day', golden: 'dusk', dusk: 'dusk', night: 'night' } as const)[timeOfDay];
      map.current?.setConfigProperty('basemap', 'lightPreset', lightPreset);
    }
  }, [timeOfDay]);

  useEffect(() => {
    let frame = 0;
    let previous = performance.now();
    let lastCameraUpdate = 0;
    const drive = (now: number) => {
      const dt = Math.min((now - previous) / 1000, 0.05);
      previous = now;
      const state = useGame.getState();
      if (active.current && !state.paused && mapReady.current) {
        velocity.current = stepMotorcycleSpeed(velocity.current, input.forward, input.brake, input.boost, dt);
        if (Math.abs(velocity.current) < 0.02 && input.forward === 0 && !input.brake) velocity.current = 0;
        const yawRate = motorcycleYawRate(velocity.current, input.turn);
        heading.current = (heading.current - yawRate * 180 / Math.PI * dt + 360) % 360;
        setHeading(Math.round(heading.current));
        const travelDirection = velocity.current >= 0 ? heading.current : heading.current + 180;
        const position = moveBy(riderPosition.current ?? state.playerPosition, travelDirection, Math.abs(velocity.current) * dt);
        const currentMap = map.current;
        let blocked = false;
        if (currentMap && collisionLayers.current.length) {
          const screenPoint = currentMap.project(position);
          const nearbyObstacles = currentMap.queryRenderedFeatures([[screenPoint.x - 3, screenPoint.y - 3], [screenPoint.x + 3, screenPoint.y + 3]], { layers: collisionLayers.current });
          blocked = nearbyObstacles.some((feature: { sourceLayer?: string; properties?: Record<string, unknown>; layer?: { id?: string } }) => {
            const layerId = feature.layer?.id?.toLowerCase() ?? '';
            const sourceLayer = feature.sourceLayer?.toLowerCase() ?? '';
            const subtype = String(feature.properties?.subtype ?? '').toLowerCase();
            return sourceLayer === 'building' || sourceLayer === 'water' || layerId.includes('road_walls') || layerId.includes('barrier') || /wall|fence|guard_rail|bollard/.test(subtype) || Boolean(feature.properties?.barrier);
          });
        }
        if (blocked) velocity.current *= 0.12;
        else {
          riderPosition.current = position;
          bikeMarker.current?.setLngLat(position).setRotation(heading.current);
          if (now - lastCameraUpdate > 180) {
            lastCameraUpdate = now;
            const view = rideCamera(camera);
            currentMap?.easeTo({ center: position, bearing: heading.current, pitch: view.pitch, zoom: view.zoom, duration: 175, essential: false });
          }
        }
        if (now - lastStoreSync.current >= 85) {
          lastStoreSync.current = now;
          if (!blocked && riderPosition.current) setPlayerPosition(riderPosition.current);
          setHeading(Math.round(heading.current));
          setSpeed(Math.round(Math.abs(velocity.current) * 3.6));
        }
        setBikeMotion(motorcycleLean(velocity.current, yawRate), input.wheelie && input.forward > 0 && velocity.current > 1.5 ? 0.85 : 0, input.brake && velocity.current > 6 ? 0.5 : 0);
      } else {
        velocity.current *= Math.pow(0.05, dt);
        if (now - lastStoreSync.current >= 85) { lastStoreSync.current = now; setSpeed(Math.round(Math.abs(velocity.current) * 3.6)); }
        setBikeMotion(0, 0, 0);
      }
      frame = requestAnimationFrame(drive);
    };
    frame = requestAnimationFrame(drive);
    return () => cancelAnimationFrame(frame);
  }, [camera, setBikeMotion, setHeading, setPlayerPosition, setSpeed]);

  return <div className="geographic-scene" data-time={timeOfDay}>
    <div ref={container} className="geographic-map" aria-label="Interactive 3D street world of Kathmandu Valley and Pokhara, Nepal" data-map-provider={MAPBOX_TOKEN ? 'mapbox' : 'maptoolkit-openstreetmap'} />
    {!MAPBOX_TOKEN && <div className="map-time-wash" aria-hidden="true" />}
  </div>;
}

export default function MapExperience(props: Props) {
  if (props.cityId === 'kathmandu') {
    return <BasantapurWorld started={props.started} onMapReady={props.onMapReady} />;
  }
  return <MapTilesExperience {...props} />;
}
