import { create } from 'zustand';
import { CITIES, getCityLocations, type CityId, type Coordinates } from './locations';

export type CameraMode = 'follow' | 'first';
export type TimeOfDay = 'morning' | 'golden' | 'dusk';
type GameState = {
  camera: CameraMode;
  timeOfDay: TimeOfDay;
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
  heading: number;
  minimapRoads: string;
  bikeLean: number;
  wheelie: number;
  stoppie: number;
  suspensionDisplacement: number;
  cycleCamera: () => void;
  setCamera: (camera: CameraMode) => void;
  setTimeOfDay: (timeOfDay: TimeOfDay) => void;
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

export const useGame = create<GameState>((set) => ({
  camera: 'first',
  timeOfDay: 'golden',
  destinationId: 'kathmandu-durbar',
  cityId: 'kathmandu',
  playerPosition: CITIES[1].start,
  routeDistance: 0,
  routeDuration: 0,
  routeRequestId: 0,
  routeStatus: 'idle',
  routeError: '',
  paused: false,
  speed: 0,
  heading: 0,
  minimapRoads: '',
  bikeLean: 0,
  wheelie: 0,
  stoppie: 0,
  suspensionDisplacement: 0,
  cycleCamera: () => set((s) => ({ camera: s.camera === 'follow' ? 'first' : 'follow' })),
  setCamera: (camera) => set({ camera }),
  setTimeOfDay: (timeOfDay) => set({ timeOfDay }),
  setDestination: (destinationId) => set((state) => ({ destinationId, routeRequestId: state.routeRequestId + 1, routeStatus: 'loading', routeError: '' })),
  setCity: (cityId) => set((state) => {
    if (state.cityId === cityId) return state;
    const city = CITIES.find((item) => item.id === cityId) ?? CITIES[0];
    const destination = getCityLocations(cityId)[0];
    return {
      cityId,
      destinationId: destination.id,
      playerPosition: city.start,
      speed: 0,
      routeDistance: 0,
      routeDuration: 0,
      routeRequestId: state.routeRequestId + 1,
      routeStatus: 'loading',
      routeError: '',
    };
  }),
  setPlayerPosition: (playerPosition) => set({ playerPosition }),
  setRoute: (routeDistance, routeDuration) => set({ routeDistance, routeDuration, routeStatus: 'ready', routeError: '' }),
  setBikeMotion: (bikeLean, wheelie, stoppie) => set((state) => state.bikeLean === bikeLean && state.wheelie === wheelie && state.stoppie === stoppie ? state : { bikeLean, wheelie, stoppie }),
  setRouteStatus: (routeStatus, routeError = '') => set({ routeStatus, routeError }),
  setPaused: (paused) => set({ paused }),
  setSpeed: (speed) => set((state) => (state.speed === speed ? state : { speed })),
  setHeading: (heading) => set((state) => (state.heading === heading ? state : { heading })),
  setMinimapRoads: (minimapRoads) => set((state) => (state.minimapRoads === minimapRoads ? state : { minimapRoads })),
  setSuspensionDisplacement: (displacement: number) => set({ suspensionDisplacement: displacement })
}));

type Input = { forward: number; turn: number; boost: boolean; brake: boolean; wheelie: boolean };
export const input: Input = { forward: 0, turn: 0, boost: false, brake: false, wheelie: false };
const held = new Set<string>();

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
}

export function installInput() {
  const onDown = (event: KeyboardEvent) => {
    const key = event.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) event.preventDefault();
    if (key === 'c' && !event.repeat) useGame.getState().cycleCamera();
    if (key === 'v' && !event.repeat) useGame.getState().cycleCamera();
    if (key === 'escape' && !event.repeat) useGame.getState().setPaused(!useGame.getState().paused);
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
