import { create } from 'zustand';
import { CITIES, getCityLocations, type CityId, type Coordinates } from './locations';
import { engineSoundStart } from './engineSound';
import type { BikeVariant } from './yatraAssets';

export type CameraMode = 'follow' | 'first' | 'cockpit';
export type TimeOfDay = 'morning' | 'golden' | 'dusk';
export type Weather = 'clear' | 'haze' | 'rain' | 'fog';
export type PhotoFilter = 'none' | 'warm' | 'noir' | 'vintage' | 'vivid';
export type RiderStyle = 'he' | 'she';
export type Dialogue = { speaker: string; role: string; lines: string[]; line: number } | null;

const DISCOVERY_STORAGE_KEY = 'yatra_discovered_landmarks_v1';
const XP_STORAGE_KEY = 'yatra_xp_v1';
const RIDER_STORAGE_KEY = 'yatra_rider_style_v1';
const BIKE_STORAGE_KEY = 'yatra_bike_variant_v1';
const CAMERA_STORAGE_KEY = 'yatra_camera_v1';
const TIME_STORAGE_KEY = 'yatra_time_v1';
const CITY_STORAGE_KEY = 'yatra_city_v1';

function readStorage<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw && (allowed as readonly string[]).includes(raw) ? (raw as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeStorage(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore storage errors
  }
}

function loadDiscovered(): string[] {
  try {
    const raw = localStorage.getItem(DISCOVERY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveDiscovered(ids: string[]) {
  try {
    localStorage.setItem(DISCOVERY_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // ignore storage errors
  }
}

function loadXp(): number {
  try {
    const raw = localStorage.getItem(XP_STORAGE_KEY);
    const n = raw ? Number(raw) : 0;
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

function saveXp(xp: number) {
  try {
    localStorage.setItem(XP_STORAGE_KEY, String(xp));
  } catch {
    // ignore storage errors
  }
}

type GameState = {
  camera: CameraMode;
  riderStyle: RiderStyle;
  onFoot: boolean;
  canMountBike: boolean;
  timeOfDay: TimeOfDay;
  autoTimeCycle: boolean;
  weather: Weather;
  bikeVariant: BikeVariant;
  destinationId: string;
  cityId: CityId;
  playerPosition: Coordinates;
  routeDistance: number;
  routeDuration: number;
  routeRequestId: number;
  routeStatus: 'idle' | 'loading' | 'ready' | 'error';
  routeError: string;
  paused: boolean;
  speed: number;
  odometerKm: number;
  heading: number;
  minimapRoads: string;
  bikeLean: number;
  wheelie: number;
  stoppie: number;
  suspensionDisplacement: number;
  // Photo mode
  photoMode: boolean;
  photoFocal: number;
  photoFilter: PhotoFilter;
  // Discovery & interaction
  discoveredLandmarks: string[];
  discoveryToast: { name: string; subtitle: string; xp: number } | null;
  xp: number;
  interactionPrompt: { label: string; kind: 'tea' | 'temple' | 'viewpoint' | 'mount' | 'npc' } | null;
  dialogue: Dialogue;
  // Food-delivery game loop
  deliveryPhase: 'idle' | 'toPickup' | 'delivering' | 'failed';
  deliveryOrderIndex: number;
  deliveryTimeLeft: number;
  deliveryScore: number;
  deliveryCompleted: number;
  deliveryTarget: Coordinates | null;
  deliveryTargetLabel: string;
  deliveryItem: string;
  startOrder: (orderIndex: number, pickup: Coordinates, pickupLabel: string, item: string) => void;
  advanceToDropoff: (dropoff: Coordinates, dropoffLabel: string, timeLimit: number) => void;
  completeDropoff: (points: number) => void;
  failOrder: () => void;
  setDeliveryTimeLeft: (seconds: number) => void;
  setDeliveryIdle: () => void;
  cycleCamera: () => void;
  setCamera: (camera: CameraMode) => void;
  setRiderStyle: (riderStyle: RiderStyle) => void;
  setOnFoot: (onFoot: boolean) => void;
  setCanMountBike: (canMount: boolean) => void;
  setTimeOfDay: (timeOfDay: TimeOfDay) => void;
  setAutoTimeCycle: (enabled: boolean) => void;
  setWeather: (weather: Weather) => void;
  setBikeVariant: (variant: BikeVariant) => void;
  setPhotoMode: (enabled: boolean) => void;
  setPhotoFocal: (fov: number) => void;
  setPhotoFilter: (filter: PhotoFilter) => void;
  discoverLandmark: (id: string, name: string, subtitle: string, xpGain?: number) => boolean;
  clearDiscoveryToast: () => void;
  addXp: (amount: number) => void;
  setInteractionPrompt: (prompt: GameState['interactionPrompt']) => void;
  openDialogue: (speaker: string, role: string, lines: string[]) => void;
  advanceDialogue: () => void;
  closeDialogue: () => void;
  setDestination: (destinationId: string) => void;
  setCity: (cityId: CityId) => void;
  setPlayerPosition: (playerPosition: Coordinates) => void;
  setBikeMotion: (bikeLean: number, wheelie: number, stoppie: number) => void;
  setRoute: (routeDistance: number, routeDuration: number) => void;
  setRouteStatus: (routeStatus: GameState['routeStatus'], routeError?: string) => void;
  setPaused: (paused: boolean) => void;
  setSpeed: (speed: number) => void;
  setHeading: (heading: number) => void;
  setMinimapRoads: (minimapRoads: string) => void;
  setSuspensionDisplacement: (displacement: number) => void;
};

const CAMERA_ORDER: CameraMode[] = ['follow', 'first', 'cockpit'];
const RIDER_STYLES: readonly RiderStyle[] = ['he', 'she'];
const BIKE_VARIANTS: readonly BikeVariant[] = ['classic', 'red', 'ridehail', 'scooter'];
const TIME_OPTIONS: readonly TimeOfDay[] = ['morning', 'golden', 'dusk'];
const CITY_OPTIONS: readonly CityId[] = ['kathmandu', 'pokhara'];

const INITIAL_CITY = readStorage<CityId>(CITY_STORAGE_KEY, CITY_OPTIONS, 'kathmandu');
const INITIAL_CITY_OBJ = CITIES.find((c) => c.id === INITIAL_CITY) ?? CITIES[1];
const INITIAL_DEST = getCityLocations(INITIAL_CITY)[0]?.id ?? 'kathmandu-durbar';

export const useGame = create<GameState>((set, get) => ({
  camera: readStorage<CameraMode>(CAMERA_STORAGE_KEY, CAMERA_ORDER, 'follow'),
  riderStyle: readStorage<RiderStyle>(RIDER_STORAGE_KEY, RIDER_STYLES, 'he'),
  onFoot: false,
  canMountBike: true,
  timeOfDay: readStorage<TimeOfDay>(TIME_STORAGE_KEY, TIME_OPTIONS, 'golden'),
  autoTimeCycle: false,
  weather: 'clear',
  bikeVariant: readStorage<BikeVariant>(BIKE_STORAGE_KEY, BIKE_VARIANTS, 'classic'),
  destinationId: INITIAL_DEST,
  cityId: INITIAL_CITY,
  playerPosition: INITIAL_CITY_OBJ.start,
  routeDistance: 0,
  routeDuration: 0,
  routeRequestId: 0,
  routeStatus: 'idle',
  routeError: '',
  paused: false,
  speed: 0,
  odometerKm: 0,
  heading: 0,
  minimapRoads: '',
  bikeLean: 0,
  wheelie: 0,
  stoppie: 0,
  suspensionDisplacement: 0,
  photoMode: false,
  photoFocal: 45,
  photoFilter: 'none',
  discoveredLandmarks: loadDiscovered(),
  discoveryToast: null,
  xp: loadXp(),
  interactionPrompt: null,
  dialogue: null,
  deliveryPhase: 'idle',
  deliveryOrderIndex: 0,
  deliveryTimeLeft: 0,
  deliveryScore: 0,
  deliveryCompleted: 0,
  deliveryTarget: null,
  deliveryTargetLabel: '',
  deliveryItem: '',
  startOrder: (orderIndex, pickup, pickupLabel, item) => set({ deliveryPhase: 'toPickup', deliveryOrderIndex: orderIndex, deliveryTarget: pickup, deliveryTargetLabel: pickupLabel, deliveryItem: item, deliveryTimeLeft: 0 }),
  advanceToDropoff: (dropoff, dropoffLabel, timeLimit) => set({ deliveryPhase: 'delivering', deliveryTarget: dropoff, deliveryTargetLabel: dropoffLabel, deliveryTimeLeft: timeLimit }),
  completeDropoff: (points) => set((s) => {
    const nextXp = s.xp + Math.round(points * 0.5);
    saveXp(nextXp);
    return { deliveryPhase: 'idle', deliveryOrderIndex: s.deliveryOrderIndex + 1, deliveryScore: s.deliveryScore + points, deliveryCompleted: s.deliveryCompleted + 1, deliveryTimeLeft: 0, xp: nextXp };
  }),
  failOrder: () => set({ deliveryPhase: 'failed' }),
  setDeliveryTimeLeft: (seconds) => set((s) => (s.deliveryTimeLeft === seconds ? s : { deliveryTimeLeft: seconds })),
  setDeliveryIdle: () => set({ deliveryPhase: 'idle' }),
  cycleCamera: () => set((s) => {
    const idx = CAMERA_ORDER.indexOf(s.camera);
    const next = CAMERA_ORDER[(idx + 1) % CAMERA_ORDER.length];
    writeStorage(CAMERA_STORAGE_KEY, next);
    return { camera: next };
  }),
  setCamera: (camera) => {
    writeStorage(CAMERA_STORAGE_KEY, camera);
    set({ camera });
  },
  setRiderStyle: (riderStyle) => {
    writeStorage(RIDER_STORAGE_KEY, riderStyle);
    set({ riderStyle });
  },
  setOnFoot: (onFoot) => set({ onFoot }),
  setCanMountBike: (canMountBike) => set((s) => (s.canMountBike === canMountBike ? s : { canMountBike })),
  setTimeOfDay: (timeOfDay) => {
    writeStorage(TIME_STORAGE_KEY, timeOfDay);
    set({ timeOfDay });
  },
  setAutoTimeCycle: (autoTimeCycle) => set({ autoTimeCycle }),
  setWeather: (weather) => set({ weather }),
  setBikeVariant: (bikeVariant) => {
    writeStorage(BIKE_STORAGE_KEY, bikeVariant);
    set({ bikeVariant });
  },
  setPhotoMode: (photoMode) => set({ photoMode }),
  setPhotoFocal: (photoFocal) => set({ photoFocal }),
  setPhotoFilter: (photoFilter) => set({ photoFilter }),
  discoverLandmark: (id, name, subtitle, xpGain = 75) => {
    const state = get();
    if (state.discoveredLandmarks.includes(id)) return false;
    const next = [...state.discoveredLandmarks, id];
    const nextXp = state.xp + xpGain;
    saveDiscovered(next);
    saveXp(nextXp);
    set({ discoveredLandmarks: next, xp: nextXp, discoveryToast: { name, subtitle, xp: xpGain } });
    return true;
  },
  clearDiscoveryToast: () => set({ discoveryToast: null }),
  addXp: (amount) => set((s) => {
    const nextXp = s.xp + amount;
    saveXp(nextXp);
    return { xp: nextXp };
  }),
  setInteractionPrompt: (interactionPrompt) => set((s) => {
    if (s.interactionPrompt?.label === interactionPrompt?.label && s.interactionPrompt?.kind === interactionPrompt?.kind) return s;
    return { interactionPrompt };
  }),
  openDialogue: (speaker, role, lines) => set({ dialogue: { speaker, role, lines, line: 0 }, paused: true }),
  advanceDialogue: () => set((state) => {
    if (!state.dialogue) return state;
    if (state.dialogue.line + 1 >= state.dialogue.lines.length) {
      return { dialogue: null, paused: false };
    }
    return { dialogue: { ...state.dialogue, line: state.dialogue.line + 1 } };
  }),
  closeDialogue: () => set({ dialogue: null, paused: false }),
  setDestination: (destinationId) => set((state) => ({ destinationId, onFoot: false, routeRequestId: state.routeRequestId + 1, routeStatus: 'loading', routeError: '' })),
  setCity: (cityId) => set((state) => {
    if (state.cityId === cityId) return state;
    writeStorage(CITY_STORAGE_KEY, cityId);
    const city = CITIES.find((item) => item.id === cityId) ?? CITIES[0];
    const destination = getCityLocations(cityId)[0];
    return {
      cityId,
      destinationId: destination.id,
      playerPosition: city.start,
      onFoot: false,
      speed: 0,
      odometerKm: 0,
      routeDistance: 0,
      routeDuration: 0,
      routeRequestId: state.routeRequestId + 1,
      routeStatus: 'loading',
      routeError: '',
    };
  }),
  setPlayerPosition: (playerPosition) => set((state) => {
    const rad = Math.PI / 180;
    const lat1 = state.playerPosition[1] * rad, lat2 = playerPosition[1] * rad;
    const dLat = lat2 - lat1, dLon = (playerPosition[0] - state.playerPosition[0]) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
    const stepKm = 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
    if (stepKm > 0.01) return { playerPosition };
    return stepKm > 0 ? { playerPosition, odometerKm: state.odometerKm + stepKm } : { playerPosition };
  }),
  setRoute: (routeDistance, routeDuration) => set({ routeDistance, routeDuration, routeStatus: 'ready', routeError: '' }),
  setBikeMotion: (bikeLean, wheelie, stoppie) => set((state) => state.bikeLean === bikeLean && state.wheelie === wheelie && state.stoppie === stoppie ? state : { bikeLean, wheelie, stoppie }),
  setRouteStatus: (routeStatus, routeError = '') => set({ routeStatus, routeError }),
  setPaused: (paused) => set({ paused }),
  setSpeed: (speed) => set((state) => (state.speed === speed ? state : { speed })),
  setHeading: (heading) => set((state) => (state.heading === heading ? state : { heading })),
  setMinimapRoads: (minimapRoads) => set((state) => (state.minimapRoads === minimapRoads ? state : { minimapRoads })),
  setSuspensionDisplacement: (displacement: number) => set({ suspensionDisplacement: displacement }),
}));

type Input = { forward: number; turn: number; boost: boolean; brake: boolean; wheelie: boolean; horn: boolean };
export const input: Input = { forward: 0, turn: 0, boost: false, brake: false, wheelie: false, horn: false };
const held = new Set<string>();

export const gameEvents = {
  hornPulseAt: 0,
  dismountToggle: false,
  interactPulse: false,
  capturePhoto: null as null | ((filter: PhotoFilter) => void),
};

export function setVirtual(action: 'forward' | 'back' | 'left' | 'right' | 'boost' | 'wheelie' | 'brake', active: boolean) {
  const key = `virtual:${action}`;
  if (active) held.add(key); else held.delete(key);
  refreshInput();
}

function refreshInput() {
  const down = (...keys: string[]) => keys.some((key) => held.has(key));
  input.forward = Number(down('w', 'arrowup', 'virtual:forward')) - Number(down('s', 'arrowdown', 'virtual:back'));
  input.turn = Number(down('a', 'arrowleft', 'virtual:left')) - Number(down('d', 'arrowright', 'virtual:right'));
  input.boost = down('shift', 'virtual:boost');
  input.brake = down(' ', 'virtual:brake');
  input.wheelie = down('f', 'virtual:wheelie');
  input.horn = down('h');
}

export function installInput() {
  const onDown = (event: KeyboardEvent) => {
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || (target instanceof HTMLElement && target.isContentEditable)) return;
    engineSoundStart();
    const key = event.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) event.preventDefault();
    const st = useGame.getState();
    if ((key === 'c' || key === 'v') && !event.repeat && !st.photoMode) st.cycleCamera();
    if (key === 'e' && !event.repeat && !st.photoMode) {
      if (st.interactionPrompt && st.interactionPrompt.kind !== 'mount') {
        gameEvents.interactPulse = true;
      } else {
        gameEvents.dismountToggle = true;
      }
    }
    if (key === 'p' && !event.repeat) st.setPhotoMode(!st.photoMode);
    if (key === 'h' && !event.repeat && !st.photoMode) gameEvents.hornPulseAt = performance.now();
    if (key === 'escape' && !event.repeat) {
      if (st.photoMode) st.setPhotoMode(false);
      else st.setPaused(!st.paused);
    }
    held.add(key); refreshInput();
  };
  const onUp = (event: KeyboardEvent) => { held.delete(event.key.toLowerCase()); refreshInput(); };
  const clear = () => { held.clear(); refreshInput(); };
  window.addEventListener('keydown', onDown);
  window.addEventListener('keyup', onUp);
  window.addEventListener('blur', clear);
  document.addEventListener('visibilitychange', clear);
  return () => {
    window.removeEventListener('keydown', onDown);
    window.removeEventListener('keyup', onUp);
    window.removeEventListener('blur', clear);
    document.removeEventListener('visibilitychange', clear);
    clear();
  };
}
