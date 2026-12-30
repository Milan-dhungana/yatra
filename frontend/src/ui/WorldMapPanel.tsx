import { useEffect, useMemo, useRef, useState } from 'react';
import type { Map as MapLibreMap, Marker } from 'maplibre-gl';
import { getCityLocations, getLocation, type CityId, type Coordinates } from '../game/locations';

type Props = {
  cityId: CityId;
  playerPosition: Coordinates;
  destinationId: string;
  onClose: () => void;
  onStartHere: (destinationId: string) => void;
};

function distanceMetres(a: Coordinates, b: Coordinates) {
  const rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad, dLon = (b[0] - a[0]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function formatDistance(metres: number) {
  return metres >= 1000 ? `${(metres / 1000).toFixed(1)} km` : `${Math.round(metres)} m`;
}

const PLACE_PHOTOS: Record<string, { file: string; credit: string }> = {
  'kathmandu-durbar': { file: 'Kathmandu_Durbar_Square,_Kathmandu,_Nepal.jpg', credit: 'Bikash Darai · CC BY-SA 4.0' },
  'swayambhu': { file: 'Swayambhunath.jpg', credit: 'Bernard Gagnon · CC BY-SA 3.0' },
  'pashupatinath': { file: 'Pashupatinath_Temple-2020.jpg', credit: 'Bijay Chaurasia · CC BY-SA 4.0' },
  'patan-durbar': { file: 'Krishna_Mandir-Patan_Durbar_Square.jpg', credit: 'Safalphotos · CC BY-SA 4.0' },
};

export default function WorldMapPanel({ cityId, playerPosition, destinationId, onClose, onStartHere }: Props) {
  const mapNode = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const maplibreRef = useRef<typeof import('maplibre-gl') | null>(null);
  const playerMarker = useRef<Marker | null>(null);
  const placeMarkers = useRef<Marker[]>([]);
  const [search, setSearch] = useState('');
  const [ready, setReady] = useState(false);
  const [focusedId, setFocusedId] = useState(destinationId);
  const [routeInfo, setRouteInfo] = useState<{ distance: number; duration: number } | null>(null);
  const places = useMemo(() => getCityLocations(cityId), [cityId]);
  const selected = getLocation(focusedId);
  const selectedPhoto = PLACE_PHOTOS[selected.id];
  const visiblePlaces = places.filter((place) => place.name.toLowerCase().includes(search.trim().toLowerCase()));

  useEffect(() => {
    if (!mapNode.current || mapRef.current) return;
    let disposed = false;
    let map: MapLibreMap | null = null;
    void import('maplibre-gl').then((lib) => {
      if (disposed || !mapNode.current) return;
      maplibreRef.current = lib;
      map = new lib.Map({
        container: mapNode.current,
        center: playerPosition,
        zoom: cityId === 'kathmandu' ? 12.2 : 13.4,
        pitch: 0,
        style: {
          version: 8,
          sources: {
            osm: {
              type: 'raster',
              // CARTO now requires an API key for external basemap use. OSM's
              // standard raster tiles work without credentials for this map.
              tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
              tileSize: 256,
              attribution: '© OpenStreetMap contributors',
            },
          },
          layers: [{
            id: 'osm-raster', type: 'raster', source: 'osm',
            paint: {
              'raster-brightness-min': 0.08,
              'raster-brightness-max': 0.72,
              'raster-saturation': -0.28,
              'raster-contrast': 0.08,
            },
          }],
        },
        attributionControl: false,
      });
      map.addControl(new lib.NavigationControl({ showCompass: true }), 'bottom-right');
      map.addControl(new lib.AttributionControl({ compact: true }), 'bottom-left');
      map.on('load', () => {
        map?.addSource('selected-route', {
          type: 'geojson',
          data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [] } },
        });
        map?.addLayer({
          id: 'selected-route-casing', type: 'line', source: 'selected-route',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#24180c', 'line-width': 9, 'line-opacity': 0.86 },
        });
        map?.addLayer({
          id: 'selected-route-line', type: 'line', source: 'selected-route',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#f2a321', 'line-width': 5, 'line-opacity': 0.98 },
        });
        setReady(true);
      });
      mapRef.current = map;
      const playerEl = document.createElement('span');
      playerEl.className = 'map-current-location'; playerEl.setAttribute('aria-label', 'You are here');
      playerMarker.current = new lib.Marker({ element: playerEl, anchor: 'center' }).setLngLat(playerPosition).addTo(map);
    });
    return () => {
      disposed = true;
      placeMarkers.current.forEach((marker) => marker.remove()); placeMarkers.current = [];
      playerMarker.current?.remove(); playerMarker.current = null;
      map?.remove(); mapRef.current = null;
    };
  }, [cityId]);

  useEffect(() => {
    if (!mapRef.current) return;
    playerMarker.current?.setLngLat(playerPosition);
  }, [playerPosition]);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  useEffect(() => {
    const map = mapRef.current;
    const lib = maplibreRef.current;
    if (!map || !lib || !ready) return;
    placeMarkers.current.forEach((marker) => marker.remove());
    placeMarkers.current = places.map((place) => {
      const el = document.createElement('button');
      el.className = place.id === focusedId ? 'map-place-pin selected' : 'map-place-pin';
      el.type = 'button'; el.title = place.name; el.setAttribute('aria-label', `Center map on ${place.name}`);
      el.textContent = '✦';
      const marker = new lib.Marker({ element: el, anchor: 'bottom' }).setLngLat(place.coordinates).addTo(map);
      el.addEventListener('click', () => { setFocusedId(place.id); map.flyTo({ center: place.coordinates, zoom: Math.max(map.getZoom(), 14.5), duration: 650 }); });
      return marker;
    });
  }, [places, focusedId, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    let cancelled = false;
    const from = playerPosition;
    const to = selected.coordinates;
    const routeSource = map.getSource('selected-route') as import('maplibre-gl').GeoJSONSource | undefined;
    if (!routeSource) return;
    const showRoute = (coordinates: Coordinates[], distance: number, duration: number) => {
      if (cancelled) return;
      routeSource.setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } });
      setRouteInfo({ distance, duration });
      const bounds = coordinates.reduce((value, coordinate) => value.extend(coordinate), new (maplibreRef.current!.LngLatBounds)(coordinates[0], coordinates[0]));
      map.fitBounds(bounds, { padding: { top: 105, right: 105, bottom: 105, left: 405 }, maxZoom: 14.8, duration: 700 });
    };
    const straightDistance = distanceMetres(from, to);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 8000);
    void fetch(`https://router.project-osrm.org/route/v1/driving/${from[0]},${from[1]};${to[0]},${to[1]}?overview=full&geometries=geojson&steps=false`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Road route unavailable');
        return response.json();
      })
      .then((body) => {
        const route = body.routes?.[0];
        const coordinates = route?.geometry?.coordinates as Coordinates[] | undefined;
        if (coordinates?.length) showRoute(coordinates, route.distance, route.duration);
        else showRoute([from, to], straightDistance, straightDistance / 5.5);
      })
      .catch(() => showRoute([from, to], straightDistance, straightDistance / 5.5))
      .finally(() => window.clearTimeout(timeoutId));
    return () => { cancelled = true; controller.abort(); window.clearTimeout(timeoutId); };
  }, [focusedId, playerPosition[0], playerPosition[1], ready, selected.coordinates]);

  const centerOnPlace = (coordinates: Coordinates) => mapRef.current?.flyTo({ center: coordinates, zoom: 15.1, duration: 700 });

  return <section className="map-explorer" role="dialog" aria-modal="true" aria-label={`${getLocation(destinationId).name} map`}>
    <div className="map-explorer-canvas" ref={mapNode} />
    <aside className="map-explorer-sidebar">
      <div className="map-explorer-heading">
        <span className="map-explorer-kicker">YATRA · NEPAL</span>
        <button className="map-explorer-close" onClick={onClose} aria-label="Close map">×</button>
        <h2>Where to?</h2>
        <p lang="ne">कहाँ जाने?</p>
      </div>
      <label className="map-search"><span>⌕</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a place" autoFocus /></label>
      <div className="map-place-list">
        <span className="map-list-label">{search ? 'SEARCH RESULTS' : 'PLACES NEAR YOU'}</span>
        {visiblePlaces.map((place) => {
          const distance = distanceMetres(playerPosition, place.coordinates);
          return <button key={place.id} className={place.id === focusedId ? 'map-place-row active' : 'map-place-row'} onClick={() => { setFocusedId(place.id); centerOnPlace(place.coordinates); }}>
            <span className="map-place-icon">{place.id === destinationId ? '▲' : '◆'}</span>
            <span className="map-place-name"><b>{place.name}</b><small>{place.subtitle}</small></span>
            <span className="map-place-distance">{formatDistance(distance)}</span>
          </button>;
        })}
        {!visiblePlaces.length && <p className="map-empty">No matching places in {cityId}.</p>}
      </div>
      <div className="map-selected-place">
        <span>PLACE DETAILS</span>
        <b>{selected.name}</b>
        {selectedPhoto && <a className="map-place-photo" href={`https://commons.wikimedia.org/wiki/File:${selectedPhoto.file.replaceAll(' ', '_')}`} target="_blank" rel="noreferrer" aria-label={`View ${selected.name} photo and license on Wikimedia Commons`}><img src={`https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(selectedPhoto.file)}?width=960`} alt={`${selected.name} in Nepal`} loading="lazy" /><small>Photo: {selectedPhoto.credit}</small></a>}
        <small>{selected.subtitle}</small>
        <div className="map-route-summary"><strong>{formatDistance(routeInfo?.distance ?? distanceMetres(playerPosition, selected.coordinates))}</strong><span>by road</span><i>·</i><span>about {Math.max(1, Math.round((routeInfo?.duration ?? distanceMetres(playerPosition, selected.coordinates) / 5.5) / 60))} min</span></div>
        <button onClick={() => onStartHere(focusedId)}>Start here <span>→</span></button>
      </div>
    </aside>
  </section>;
}
