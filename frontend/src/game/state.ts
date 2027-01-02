import { create } from 'zustand';
import { CITIES, getCityLocations, type CityId, type Coordinates } from './locations';
import { engineSoundStart } from './engineSound';
import { DEFAULT_UNLOCKED_VEHICLES, getVehicleSpec, type VehicleId } from './vehicles';
import { MISSION_CATALOG, MISSION_PLACES, getMission, type MissionKind } from './missions';
import type { InteractionPrompt } from './interactions';
import { npcDialogueManager, type ActiveNpcBubble } from './dialogueManager';

export type CameraMode = 'follow' | 'first' | 'cockpit';
export type TimeOfDay = 'sunrise' | 'morning' | 'afternoon' | 'golden' | 'dusk' | 'night';
export type Weather = 'clear' | 'cloudy' | 'haze' | 'rain' | 'fog';
export type PhotoFilter = 'none' | 'warm' | 'noir' | 'vintage' | 'vivid';
export type RiderStyle = 'he' | 'she';
export type TurnSignal = 'off' | 'left' | 'right' | 'hazard';
export type Dialogue = { speaker: string; role: string; lines: string[]; line: number } | null;
export type MissionHistoryEntry = {
  missionId: string;
  title: string;
  kind: MissionKind;
  rewardNpr: number;
  xp: number;
  completedAt: string;
};

const DISCOVERY_STORAGE_KEY = 'yatra_discovered_landmarks_v1';
const XP_STORAGE_KEY = 'yatra_xp_v1';
const NPR_STORAGE_KEY = 'yatra_npr_v1';
const UNLOCKED_VEHICLES_KEY = 'yatra_unlocked_vehicles_v1';
const VEHICLE_COLORS_KEY = 'yatra_vehicle_colors_v1';
const MISSION_HISTORY_KEY = 'yatra_mission_history_v1';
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

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function saveJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage errors
  }
}

function loadDiscovered(): string[] {
  const parsed = loadJson<unknown>(DISCOVERY_STORAGE_KEY, []);
  return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
}

function loadUnlockedVehicles(): VehicleId[] {
  const parsed = loadJson<unknown>(UNLOCKED_VEHICLES_KEY, DEFAULT_UNLOCKED_VEHICLES);
  if (!Array.isArray(parsed)) return [...DEFAULT_UNLOCKED_VEHICLES];
  const merged = new Set<VehicleId>(DEFAULT_UNLOCKED_VEHICLES);
  for (const item of parsed) {
    if (typeof item === 'string') merged.add(item as VehicleId);
  }
  return [...merged];
}

function loadVehicleColors(): Partial<Record<VehicleId, string>> {
  const parsed = loadJson<unknown>(VEHICLE_COLORS_KEY, {});
  return parsed && typeof parsed === 'object' ? (parsed as Partial<Record<VehicleId, string>>) : {};
}

function loadMissionHistory(): MissionHistoryEntry[] {
  const parsed = loadJson<unknown>(MISSION_HISTORY_KEY, []);
  return Array.isArray(parsed) ? (parsed as MissionHistoryEntry[]).slice(0, 25) : [];
}

function loadNumber(key: string, fallback: number): number {
  try {
    const raw = localStorage.getItem(key);
    const n = raw ? Number(raw) : fallback;
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
  } catch {
    return fallback;
  }
}

const CAMERA_ORDER: CameraMode[] = ['follow', 'first', 'cockpit'];
const RIDER_STYLES: readonly RiderStyle[] = ['he', 'she'];
const VEHICLE_IDS: readonly VehicleId[] = [
  'classic', 'red', 'ridehail', 'scooter', 'tempo', 'taxi', 'hatchback', 'sedan', 'suv', 'jeep', 'microbus', 'bus',
];
const TIME_OPTIONS: readonly TimeOfDay[] = ['sunrise', 'morning', 'afternoon', 'golden', 'dusk', 'night'];
const CITY_OPTIONS: readonly CityId[] = ['kathmandu', 'pokhara'];

const INITIAL_CITY = readStorage<CityId>(CITY_STORAGE_KEY, CITY_OPTIONS, 'kathmandu');
const INITIAL_CITY_OBJ = CITIES.find((c) => c.id === INITIAL_CITY) ?? CITIES[1];
const INITIAL_DEST = getCityLocations(INITIAL_CITY)[0]?.id ?? 'kathmandu-durbar';
const INITIAL_VEHICLE = readStorage<VehicleId>(BIKE_STORAGE_KEY, VEHICLE_IDS, 'classic');

type GameState = {
  camera: CameraMode;
  riderStyle: RiderStyle;
  onFoot: boolean;
  sitting: boolean;
  canMountBike: boolean;
  timeOfDay: TimeOfDay;
  autoTimeCycle: boolean;
  weather: Weather;
  bikeVariant: VehicleId;
  unlockedVehicles: VehicleId[];
  vehicleColors: Partial<Record<VehicleId, string>>;
  headlightsOn: boolean;
  turnSignal: TurnSignal;
  gear: string;
  fuelPct: number;
  npr: number;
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
  photoZoom: number;
  photoHeight: number;
  photoHideHud: boolean;
  photoFilter: PhotoFilter;
  // Discovery & interaction
  discoveredLandmarks: string[];
  discoveryToast: { name: string; subtitle: string; xp: number; npr?: number } | null;
  xp: number;
  interactionPrompt: InteractionPrompt | null;
  dialogue: Dialogue;
  npcBubble: ActiveNpcBubble | null;
  // Mission / Delivery framework
  deliveryPhase: 'idle' | 'toPickup' | 'delivering' | 'failed';
  deliveryOrderIndex: number;
  activeMissionId: string;
  deliveryTimeLeft: number;
  deliveryScore: number;
  deliveryCompleted: number;
  deliveryTarget: Coordinates | null;
  deliveryTargetLabel: string;
  deliveryItem: string;
  missionHistory: MissionHistoryEntry[];
  // Actions
  startOrder: (orderIndex: number, pickup: Coordinates, pickupLabel: string, item: string) => void;
  startMission: (missionId: string) => void;
  advanceToDropoff: (dropoff: Coordinates, dropoffLabel: string, timeLimit: number) => void;
  completeDropoff: (points: number, rewardNpr?: number) => void;
  failOrder: () => void;
  setDeliveryTimeLeft: (seconds: number) => void;
  setDeliveryIdle: () => void;
  cycleCamera: () => void;
  setCamera: (camera: CameraMode) => void;
  setRiderStyle: (riderStyle: RiderStyle) => void;
  setOnFoot: (onFoot: boolean) => void;
  setSitting: (sitting: boolean) => void;
  setCanMountBike: (canMount: boolean) => void;
  setTimeOfDay: (timeOfDay: TimeOfDay) => void;
  setAutoTimeCycle: (enabled: boolean) => void;
  setWeather: (weather: Weather) => void;
  setBikeVariant: (variant: VehicleId) => void;
  unlockVehicle: (variant: VehicleId) => boolean;
  setVehicleColor: (variant: VehicleId, color: string) => void;
  toggleHeadlights: () => void;
  setTurnSignal: (signal: TurnSignal) => void;
  setGear: (gear: string) => void;
  setFuelPct: (pct: number) => void;
  refuelVehicle: (costNpr?: number) => boolean;
  addNpr: (amount: number) => void;
  spendNpr: (amount: number) => boolean;
  showToast: (name: string, subtitle: string, xp?: number, npr?: number) => void;
  setPhotoMode: (enabled: boolean) => void;
  setPhotoFocal: (fov: number) => void;
  setPhotoZoom: (zoom: number) => void;
  setPhotoHeight: (height: number) => void;
  setPhotoHideHud: (hide: boolean) => void;
  setPhotoFilter: (filter: PhotoFilter) => void;
  discoverLandmark: (id: string, name: string, subtitle: string, xpGain?: number) => boolean;
  clearDiscoveryToast: () => void;
  addXp: (amount: number) => void;
  setInteractionPrompt: (prompt: InteractionPrompt | null) => void;
  setNpcBubble: (bubble: ActiveNpcBubble | null) => void;
  respondToNpc: (key: 'N' | 'E') => void;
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
  resetNewGame: () => void;
};

export const useGame = create<GameState>((set, get) => ({
  camera: readStorage<CameraMode>(CAMERA_STORAGE_KEY, CAMERA_ORDER, 'follow'),
  riderStyle: readStorage<RiderStyle>(RIDER_STORAGE_KEY, RIDER_STYLES, 'he'),
  onFoot: false,
  sitting: false,
  canMountBike: true,
  timeOfDay: readStorage<TimeOfDay>(TIME_STORAGE_KEY, TIME_OPTIONS, 'dusk'),
  autoTimeCycle: false,
  weather: 'clear',
  bikeVariant: INITIAL_VEHICLE,
  unlockedVehicles: loadUnlockedVehicles(),
  vehicleColors: loadVehicleColors(),
  headlightsOn: false,
  turnSignal: 'off',
  gear: 'N',
  fuelPct: 100,
  npr: loadNumber(NPR_STORAGE_KEY, 1500),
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
  photoZoom: 1,
  photoHeight: 1.3,
  photoHideHud: false,
  photoFilter: 'none',
  discoveredLandmarks: loadDiscovered(),
  discoveryToast: null,
  xp: loadNumber(XP_STORAGE_KEY, 0),
  interactionPrompt: null,
  dialogue: null,
  npcBubble: null,
  deliveryPhase: 'idle',
  deliveryOrderIndex: 0,
  activeMissionId: MISSION_CATALOG[0].id,
  deliveryTimeLeft: 0,
  deliveryScore: 0,
  deliveryCompleted: loadMissionHistory().length,
  deliveryTarget: null,
  deliveryTargetLabel: '',
  deliveryItem: '',
  missionHistory: loadMissionHistory(),
  startOrder: (orderIndex, pickup, pickupLabel, item) => {
    const mission = getMission(orderIndex);
    set({
      deliveryPhase: 'toPickup',
      deliveryOrderIndex: orderIndex,
      activeMissionId: mission.id,
      deliveryTarget: pickup,
      deliveryTargetLabel: pickupLabel,
      deliveryItem: item,
      deliveryTimeLeft: 0,
    });
  },
  startMission: (missionId) => {
    const idx = MISSION_CATALOG.findIndex((m) => m.id === missionId);
    const mission = idx >= 0 ? MISSION_CATALOG[idx] : MISSION_CATALOG[0];
    const from = MISSION_PLACES[mission.from] ?? MISSION_PLACES.durbar;
    set({
      deliveryPhase: 'toPickup',
      deliveryOrderIndex: idx >= 0 ? idx : 0,
      activeMissionId: mission.id,
      deliveryTarget: from.coord,
      deliveryTargetLabel: from.name,
      deliveryItem: `${mission.title} · ${mission.item}`,
      deliveryTimeLeft: 0,
    });
  },
  advanceToDropoff: (dropoff, dropoffLabel, timeLimit) =>
    set({ deliveryPhase: 'delivering', deliveryTarget: dropoff, deliveryTargetLabel: dropoffLabel, deliveryTimeLeft: timeLimit }),
  completeDropoff: (points, rewardNpr) =>
    set((s) => {
      const mission = getMission(s.activeMissionId);
      const earnedNpr = rewardNpr ?? mission.rewardNpr;
      const earnedXp = Math.max(mission.xp, Math.round(points * 0.5));
      const nextXp = s.xp + earnedXp;
      const nextNpr = s.npr + earnedNpr;
      const entry: MissionHistoryEntry = {
        missionId: mission.id,
        title: mission.title,
        kind: mission.kind,
        rewardNpr: earnedNpr,
        xp: earnedXp,
        completedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      const nextHistory = [entry, ...s.missionHistory].slice(0, 25);
      writeStorage(XP_STORAGE_KEY, String(nextXp));
      writeStorage(NPR_STORAGE_KEY, String(nextNpr));
      saveJson(MISSION_HISTORY_KEY, nextHistory);
      return {
        deliveryPhase: 'idle',
        deliveryOrderIndex: (s.deliveryOrderIndex + 1) % MISSION_CATALOG.length,
        activeMissionId: MISSION_CATALOG[(s.deliveryOrderIndex + 1) % MISSION_CATALOG.length].id,
        deliveryScore: s.deliveryScore + points,
        deliveryCompleted: s.deliveryCompleted + 1,
        deliveryTimeLeft: 0,
        xp: nextXp,
        npr: nextNpr,
        missionHistory: nextHistory,
        discoveryToast: { name: `${mission.title} Complete!`, subtitle: `+NPR ${earnedNpr} earned`, xp: earnedXp, npr: earnedNpr },
      };
    }),
  failOrder: () => set({ deliveryPhase: 'failed' }),
  setDeliveryTimeLeft: (seconds) => set((s) => (s.deliveryTimeLeft === seconds ? s : { deliveryTimeLeft: seconds })),
  setDeliveryIdle: () => set({ deliveryPhase: 'idle', deliveryTarget: null, deliveryTargetLabel: '' }),
  cycleCamera: () =>
    set((s) => {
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
  setOnFoot: (onFoot) => set({ onFoot, sitting: false }),
  setSitting: (sitting) => set({ sitting }),
  setCanMountBike: (canMountBike) => set((s) => (s.canMountBike === canMountBike ? s : { canMountBike })),
  setTimeOfDay: (timeOfDay) => {
    writeStorage(TIME_STORAGE_KEY, timeOfDay);
    set({ timeOfDay });
  },
  setAutoTimeCycle: (autoTimeCycle) => set({ autoTimeCycle }),
  setWeather: (weather) => set({ weather }),
  setBikeVariant: (bikeVariant) => {
    const state = get();
    if (!state.unlockedVehicles.includes(bikeVariant)) return;
    writeStorage(BIKE_STORAGE_KEY, bikeVariant);
    set({ bikeVariant, fuelPct: 100 });
  },
  unlockVehicle: (variant) => {
    const state = get();
    if (state.unlockedVehicles.includes(variant)) return true;
    const spec = getVehicleSpec(variant);
    if (state.npr < spec.priceNpr) return false;
    const nextNpr = state.npr - spec.priceNpr;
    const nextUnlocked = [...state.unlockedVehicles, variant];
    writeStorage(NPR_STORAGE_KEY, String(nextNpr));
    saveJson(UNLOCKED_VEHICLES_KEY, nextUnlocked);
    writeStorage(BIKE_STORAGE_KEY, variant);
    set({
      npr: nextNpr,
      unlockedVehicles: nextUnlocked,
      bikeVariant: variant,
      fuelPct: 100,
      discoveryToast: { name: `Unlocked ${spec.name}!`, subtitle: `${spec.categoryLabel} added to Garage`, xp: 100 },
    });
    return true;
  },
  setVehicleColor: (variant, color) => {
    const next = { ...get().vehicleColors, [variant]: color };
    saveJson(VEHICLE_COLORS_KEY, next);
    set({ vehicleColors: next });
  },
  toggleHeadlights: () => set((s) => ({ headlightsOn: !s.headlightsOn })),
  setTurnSignal: (turnSignal) => set({ turnSignal }),
  setGear: (gear) => set((s) => (s.gear === gear ? s : { gear })),
  setFuelPct: (fuelPct) => set((s) => {
    const clamped = Math.max(0, Math.min(100, Math.round(fuelPct * 10) / 10));
    return s.fuelPct === clamped ? s : { fuelPct: clamped };
  }),
  refuelVehicle: (costNpr = 200) => {
    const state = get();
    if (state.fuelPct >= 99) return true;
    if (state.npr < costNpr) return false;
    const nextNpr = state.npr - costNpr;
    writeStorage(NPR_STORAGE_KEY, String(nextNpr));
    set({ npr: nextNpr, fuelPct: 100, discoveryToast: { name: 'Tank Refilled', subtitle: `Paid NPR ${costNpr}`, xp: 0 } });
    return true;
  },
  addNpr: (amount) =>
    set((s) => {
      const next = Math.max(0, s.npr + Math.round(amount));
      writeStorage(NPR_STORAGE_KEY, String(next));
      return { npr: next };
    }),
  spendNpr: (amount) => {
    const state = get();
    if (state.npr < amount) return false;
    const next = state.npr - Math.round(amount);
    writeStorage(NPR_STORAGE_KEY, String(next));
    set({ npr: next });
    return true;
  },
  showToast: (name, subtitle, xp = 0, npr) =>
    set((s) => {
      const nextXp = xp > 0 ? s.xp + xp : s.xp;
      if (xp > 0) writeStorage(XP_STORAGE_KEY, String(nextXp));
      return { xp: nextXp, discoveryToast: { name, subtitle, xp, npr } };
    }),
  setPhotoMode: (photoMode) => set({ photoMode, photoHideHud: false }),
  setPhotoFocal: (photoFocal) => set({ photoFocal }),
  setPhotoZoom: (photoZoom) => set({ photoZoom }),
  setPhotoHeight: (photoHeight) => set({ photoHeight }),
  setPhotoHideHud: (photoHideHud) => set({ photoHideHud }),
  setPhotoFilter: (photoFilter) => set({ photoFilter }),
  discoverLandmark: (id, name, subtitle, xpGain = 75) => {
    const state = get();
    if (state.discoveredLandmarks.includes(id)) return false;
    const next = [...state.discoveredLandmarks, id];
    const nextXp = state.xp + xpGain;
    const nextNpr = state.npr + 100;
    saveJson(DISCOVERY_STORAGE_KEY, next);
    writeStorage(XP_STORAGE_KEY, String(nextXp));
    writeStorage(NPR_STORAGE_KEY, String(nextNpr));
    set({ discoveredLandmarks: next, xp: nextXp, npr: nextNpr, discoveryToast: { name, subtitle, xp: xpGain, npr: 100 } });
    return true;
  },
  clearDiscoveryToast: () => set({ discoveryToast: null }),
  addXp: (amount) =>
    set((s) => {
      const nextXp = s.xp + amount;
      writeStorage(XP_STORAGE_KEY, String(nextXp));
      return { xp: nextXp };
    }),
  setInteractionPrompt: (interactionPrompt) =>
    set((s) => {
      if (s.interactionPrompt?.label === interactionPrompt?.label && s.interactionPrompt?.kind === interactionPrompt?.kind) return s;
      return { interactionPrompt };
    }),
  setNpcBubble: (npcBubble) =>
    set((s) => {
      if (s.npcBubble?.entryId === npcBubble?.entryId && s.npcBubble?.responded === npcBubble?.responded && s.npcBubble?.nepali === npcBubble?.nepali) return s;
      return { npcBubble };
    }),
  respondToNpc: (key) => {
    const nowSec = performance.now() / 1000;
    const next = npcDialogueManager.respond(key, nowSec);
    if (next) set({ npcBubble: next });
  },
  openDialogue: (speaker, role, lines) => set({ dialogue: { speaker, role, lines, line: 0 }, paused: true }),
  advanceDialogue: () =>
    set((state) => {
      if (!state.dialogue) return state;
      if (state.dialogue.line + 1 >= state.dialogue.lines.length) {
        return { dialogue: null, paused: false };
      }
      return { dialogue: { ...state.dialogue, line: state.dialogue.line + 1 } };
    }),
  closeDialogue: () => set({ dialogue: null, paused: false }),
  setDestination: (destinationId) =>
    set((state) => ({ destinationId, onFoot: false, sitting: false, routeRequestId: state.routeRequestId + 1, routeStatus: 'loading', routeError: '' })),
  setCity: (cityId) =>
    set((state) => {
      if (state.cityId === cityId) return state;
      writeStorage(CITY_STORAGE_KEY, cityId);
      const city = CITIES.find((item) => item.id === cityId) ?? CITIES[0];
      const destination = getCityLocations(cityId)[0];
      return {
        cityId,
        destinationId: destination.id,
        playerPosition: city.start,
        onFoot: false,
        sitting: false,
        speed: 0,
        odometerKm: 0,
        routeDistance: 0,
        routeDuration: 0,
        routeRequestId: state.routeRequestId + 1,
        routeStatus: 'loading',
        routeError: '',
      };
    }),
  setPlayerPosition: (playerPosition) =>
    set((state) => {
      const rad = Math.PI / 180;
      const lat1 = state.playerPosition[1] * rad, lat2 = playerPosition[1] * rad;
      const dLat = lat2 - lat1, dLon = (playerPosition[0] - state.playerPosition[0]) * rad;
      const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
      const stepKm = 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
      if (stepKm > 0.01) return { playerPosition };
      if (stepKm <= 0) return { playerPosition };
      const spec = getVehicleSpec(state.bikeVariant);
      const burnPct = state.onFoot ? 0 : (stepKm * spec.fuelBurnPerKm / Math.max(1, spec.fuelCapacityL)) * 100;
      const nextFuel = Math.max(0, state.fuelPct - burnPct);
      return { playerPosition, odometerKm: state.odometerKm + stepKm, fuelPct: nextFuel };
    }),
  setRoute: (routeDistance, routeDuration) => set({ routeDistance, routeDuration, routeStatus: 'ready', routeError: '' }),
  setBikeMotion: (bikeLean, wheelie, stoppie) =>
    set((state) => (state.bikeLean === bikeLean && state.wheelie === wheelie && state.stoppie === stoppie ? state : { bikeLean, wheelie, stoppie })),
  setRouteStatus: (routeStatus, routeError = '') => set({ routeStatus, routeError }),
  setPaused: (paused) => set({ paused }),
  setSpeed: (speed) => set((state) => (state.speed === speed ? state : { speed })),
  setHeading: (heading) => set((state) => (state.heading === heading ? state : { heading })),
  setMinimapRoads: (minimapRoads) => set((state) => (state.minimapRoads === minimapRoads ? state : { minimapRoads })),
  setSuspensionDisplacement: (displacement: number) => set({ suspensionDisplacement: displacement }),
  resetNewGame: () => {
    saveJson(DISCOVERY_STORAGE_KEY, []);
    writeStorage(XP_STORAGE_KEY, '0');
    writeStorage(NPR_STORAGE_KEY, '1500');
    saveJson(UNLOCKED_VEHICLES_KEY, DEFAULT_UNLOCKED_VEHICLES);
    saveJson(VEHICLE_COLORS_KEY, {});
    saveJson(MISSION_HISTORY_KEY, []);
    writeStorage(BIKE_STORAGE_KEY, 'classic');
    set({
      discoveredLandmarks: [],
      xp: 0,
      npr: 1500,
      unlockedVehicles: [...DEFAULT_UNLOCKED_VEHICLES],
      vehicleColors: {},
      bikeVariant: 'classic',
      fuelPct: 100,
      missionHistory: [],
      deliveryPhase: 'idle',
      deliveryOrderIndex: 0,
      deliveryScore: 0,
      deliveryCompleted: 0,
      deliveryTarget: null,
      deliveryTargetLabel: '',
      odometerKm: 0,
      onFoot: false,
      sitting: false,
      paused: false,
    });
  },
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
    if (key === 'l' && !event.repeat && !st.photoMode) st.toggleHeadlights();
    if (key === 'z' && !event.repeat && !st.photoMode) st.setTurnSignal(st.turnSignal === 'left' ? 'off' : 'left');
    if (key === 'x' && !event.repeat && !st.photoMode) st.setTurnSignal(st.turnSignal === 'right' ? 'off' : 'right');
    if (key === 'e' && !event.repeat && !st.photoMode) {
      if (st.sitting) {
        st.setSitting(false);
      } else if (st.interactionPrompt && st.interactionPrompt.kind !== 'mount') {
        gameEvents.interactPulse = true;
      } else {
        gameEvents.dismountToggle = true;
      }
    }
    if (key === 'p' && !event.repeat) st.setPhotoMode(!st.photoMode);
    if (key === 'n' && !event.repeat && !st.photoMode) {
      if (st.npcBubble?.responses.some((r) => r.key === 'N')) {
        st.respondToNpc('N');
      } else {
        const bubble = npcDialogueManager.trigger({
          nowSec: performance.now() / 1000,
          npcKey: 'nearby-namaste',
          trigger: 'namaste',
          force: true,
        });
        if (bubble) st.setNpcBubble(bubble);
      }
    }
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
