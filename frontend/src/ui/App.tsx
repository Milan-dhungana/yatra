import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { gameEvents, setVirtual, installInput, useGame, type PhotoFilter, type RiderStyle, type TimeOfDay, type Weather } from '../game/state';
import { CITIES, getCity, getCityLocations, getLocation, LOCATIONS } from '../game/locations';
import MapExperience from '../game/MapExperience';
import BikeModel from '../game/BikeModel';
import { engineSoundSpeakDialogue, engineSoundStart, setEngineMuted } from '../game/engineSound';
import type { BikeVariant } from '../game/yatraAssets';
import { getVehicleSpec } from '../game/vehicles';
import { getMission } from '../game/missions';

const WorldMapPanel = lazy(() => import('./WorldMapPanel'));
const GaragePanel = lazy(() => import('./GaragePanel'));
const MissionsPanel = lazy(() => import('./MissionsPanel'));

function ControlButton({ label, action, children }: { label: string; action: 'forward' | 'back' | 'left' | 'right' | 'boost' | 'wheelie' | 'brake'; children: string }) {
  return <button
    className="touch-button"
    aria-label={label}
    onPointerDown={(event) => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); setVirtual(action, true); }}
    onPointerUp={() => setVirtual(action, false)}
    onPointerCancel={() => setVirtual(action, false)}
    onLostPointerCapture={() => setVirtual(action, false)}
  >{children}</button>;
}

function formatDistance(metres: number) {
  return metres >= 1000 ? `${(metres / 1000).toFixed(1)} km` : `${Math.round(metres)} m`;
};

// Helper: convert heading degrees to compass label
const dirToLabel = (deg: number) => {
  const vals = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const i = Math.round((deg % 360 + 360) / 45) % 8;
  return vals[i];
};

function distanceMetres(a: [number, number], b: [number, number]) {
  const rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad;
  const dLon = (b[0] - a[0]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function Speedometer({ speed, odometerKm, compact = false }: { speed: number; odometerKm: number; compact?: boolean }) {
  const maxSpeed = 140;
  const ratio = Math.max(0, Math.min(speed / maxSpeed, 1));
  const angle = -125 + ratio * 250;
  const tickAngles = Array.from({ length: 15 }, (_, i) => -125 + i * (250 / 14));
  const labels = [0, 35, 70, 105, 140];
  const odometer = `${Math.floor(odometerKm).toString().padStart(5, '0')}.${Math.floor((odometerKm % 1) * 10)}`;
  return <div className={compact ? 'speedometer-cluster compact' : 'speedometer-cluster immersive'} aria-label={`Speed ${speed} kilometres per hour, odometer ${odometer} kilometres`}>
    <div className="meter-topline"><span>YATRA</span><i /><small>STREET</small></div>
    <svg className="meter-dial" viewBox="0 0 200 126" role="img" aria-label="Speedometer from zero to 140 kilometres per hour">
      <path className="meter-track" d="M 25 108 A 78 78 0 0 1 175 108" pathLength="100" />
      <path className="meter-progress" d="M 25 108 A 78 78 0 0 1 175 108" pathLength="100" strokeDasharray={`${ratio * 100} 100`} />
      {tickAngles.map((tick, index) => {
        const rad = tick * Math.PI / 180;
        const outer = 78, inner = index % 2 === 0 ? 67 : 71;
        return <line key={index} className={index % 2 === 0 ? 'meter-tick major' : 'meter-tick'} x1={100 + Math.sin(rad) * inner} y1={108 - Math.cos(rad) * inner} x2={100 + Math.sin(rad) * outer} y2={108 - Math.cos(rad) * outer} />;
      })}
      {labels.map((value, index) => {
        const tick = -125 + index * 62.5, rad = tick * Math.PI / 180;
        return <text key={value} className="meter-label" x={100 + Math.sin(rad) * 54} y={108 - Math.cos(rad) * 54 + 3}>{value}</text>;
      })}
      <line className="meter-needle" x1="100" y1="108" x2="100" y2="46" transform={`rotate(${angle} 100 108)`} />
      <circle className="meter-hub" cx="100" cy="108" r="5" />
    </svg>
    <div className="meter-digital"><strong>{speed}</strong><span>km/h</span></div>
    <div className="meter-odo"><span>ODO</span><strong>{odometer}<small>km</small></strong></div>
  </div>;
}

function SetupBikePreview({ variant }: { variant: BikeVariant }) {
  return (
    <div className="ride-setup-bike-preview" aria-hidden="true">
      <Canvas dpr={[1, 1.35]} camera={{ position: [2.5, 1.65, 2.7], fov: 34 }} gl={{ alpha: true, antialias: true, powerPreference: 'low-power' }}>
        <ambientLight intensity={1.25} />
        <directionalLight position={[-2, 5, 4]} intensity={3.3} />
        <Suspense fallback={null}><BikeModel includeRider={false} variant={variant} /></Suspense>
      </Canvas>
    </div>
  );
}

export default function App() {
  const [started, setStarted] = useState(true);
  const [setupStep, setSetupStep] = useState<0 | 1 | null>(0);
  const [mapReady, setMapReady] = useState(false);
  const camera = useGame((s) => s.camera);
  const riderStyle = useGame((s) => s.riderStyle);
  const onFoot = useGame((s) => s.onFoot);
  const canMountBike = useGame((s) => s.canMountBike);
  const timeOfDay = useGame((s) => s.timeOfDay);
  const autoTimeCycle = useGame((s) => s.autoTimeCycle);
  const weather = useGame((s) => s.weather);
  const bikeVariant = useGame((s) => s.bikeVariant);
  const photoMode = useGame((s) => s.photoMode);
  const photoFocal = useGame((s) => s.photoFocal);
  const photoZoom = useGame((s) => s.photoZoom);
  const photoHeight = useGame((s) => s.photoHeight);
  const photoHideHud = useGame((s) => s.photoHideHud);
  const photoFilter = useGame((s) => s.photoFilter);
  const gear = useGame((s) => s.gear);
  const fuelPct = useGame((s) => s.fuelPct);
  const npr = useGame((s) => s.npr);
  const headlightsOn = useGame((s) => s.headlightsOn);
  const turnSignal = useGame((s) => s.turnSignal);
  const discoveredLandmarks = useGame((s) => s.discoveredLandmarks);
  const discoveryToast = useGame((s) => s.discoveryToast);
  const clearDiscoveryToast = useGame((s) => s.clearDiscoveryToast);
  const xp = useGame((s) => s.xp);
  const interactionPrompt = useGame((s) => s.interactionPrompt);
  const dialogue = useGame((s) => s.dialogue);
  const npcBubble = useGame((s) => s.npcBubble);
  const respondToNpc = useGame((s) => s.respondToNpc);
  const advanceDialogue = useGame((s) => s.advanceDialogue);
  const closeDialogue = useGame((s) => s.closeDialogue);
  const destinationId = useGame((s) => s.destinationId);
  const cityId = useGame((s) => s.cityId);
  const paused = useGame((s) => s.paused);
  const speed = useGame((s) => s.speed);
  const odometerKm = useGame((s) => s.odometerKm);
  const heading = useGame((s) => s.heading);
  const minimapRoads = useGame((s) => s.minimapRoads);
  const playerPosition = useGame((s) => s.playerPosition);
  const routeStatus = useGame((s) => s.routeStatus);
  const routeError = useGame((s) => s.routeError);
  const routeDistance = useGame((s) => s.routeDistance);
  const deliveryPhase = useGame((s) => s.deliveryPhase);
  const deliveryTarget = useGame((s) => s.deliveryTarget);
  const deliveryTargetLabel = useGame((s) => s.deliveryTargetLabel);
  const deliveryItem = useGame((s) => s.deliveryItem);
  const activeMissionId = useGame((s) => s.activeMissionId);
  const deliveryTimeLeft = useGame((s) => s.deliveryTimeLeft);
  const deliveryScore = useGame((s) => s.deliveryScore);
  const deliveryCompleted = useGame((s) => s.deliveryCompleted);
  const setDeliveryIdle = useGame((s) => s.setDeliveryIdle);
  const [soundOn, setSoundOn] = useState(true);
  const [mapOpen, setMapOpen] = useState(false);
  const [garageOpen, setGarageOpen] = useState(false);
  const [missionsOpen, setMissionsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showDelivery, setShowDelivery] = useState(false);
  const [pauseTab, setPauseTab] = useState<'main' | 'yatra' | 'credits'>('main');
  const setCamera = useGame((s) => s.setCamera);
  const setRiderStyle = useGame((s) => s.setRiderStyle);
  const cycleCamera = useGame((s) => s.cycleCamera);
  const setTimeOfDay = useGame((s) => s.setTimeOfDay);
  const setAutoTimeCycle = useGame((s) => s.setAutoTimeCycle);
  const setWeather = useGame((s) => s.setWeather);
  const setBikeVariant = useGame((s) => s.setBikeVariant);
  const setPhotoMode = useGame((s) => s.setPhotoMode);
  const setPhotoFocal = useGame((s) => s.setPhotoFocal);
  const setPhotoZoom = useGame((s) => s.setPhotoZoom);
  const setPhotoHeight = useGame((s) => s.setPhotoHeight);
  const setPhotoHideHud = useGame((s) => s.setPhotoHideHud);
  const setPhotoFilter = useGame((s) => s.setPhotoFilter);
  const resetNewGame = useGame((s) => s.resetNewGame);
  const activeVehicle = getVehicleSpec(bikeVariant);
  const setDestination = useGame((s) => s.setDestination);
  const setCity = useGame((s) => s.setCity);
  const setPaused = useGame((s) => s.setPaused);
  const dialogueText = dialogue ? dialogue.lines[dialogue.line] : undefined;

  useEffect(() => {
    if (!discoveryToast) return;
    const t = window.setTimeout(() => clearDiscoveryToast(), 4200);
    return () => window.clearTimeout(t);
  }, [discoveryToast, clearDiscoveryToast]);
  useEffect(() => {
    if (dialogueText) engineSoundSpeakDialogue(dialogueText);
  }, [dialogueText]);

  const cameraLabel = camera === 'follow' ? 'Chase' : camera === 'first' ? '1st-Person' : 'Cockpit';
  const photoFilterCss: Record<PhotoFilter, string> = {
    none: 'none',
    warm: 'sepia(0.24) saturate(1.18) brightness(1.04)',
    noir: 'grayscale(1) contrast(1.22)',
    vintage: 'sepia(0.45) contrast(0.92) brightness(0.98)',
    vivid: 'saturate(1.38) contrast(1.1)',
  };
  const destination = getLocation(destinationId);
  const city = getCity(cityId);
  const cityDestinations = getCityLocations(cityId);
  const isKathmanduWorld = cityId === 'kathmandu';
  const immersiveRide = isKathmanduWorld && started;
  const onMapReady = useCallback(() => setMapReady(true), []);
  const distanceToDestination = Math.round(distanceMetres(playerPosition, destination.coordinates));
  void distanceToDestination;

  useEffect(() => installInput(), []);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      if (event.key.toLowerCase() !== 'm' || !immersiveRide || setupStep !== null) return;
      setMapOpen((open) => {
        setPaused(!open);
        return !open;
      });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [immersiveRide, setPaused, setupStep]);

  useEffect(() => {
    if (!paused) setPauseTab('main');
  }, [paused]);
  useEffect(() => {
    if (setupStep !== null) setPaused(true);
  }, [setupStep, setPaused]);

  const totalPlaces = LOCATIONS.filter((l) => l.city === cityId).length;
  const discoveredInCity = LOCATIONS.filter((l) => l.city === cityId && discoveredLandmarks.includes(l.id));
  const bikeChoices: { id: BikeVariant; label: string; tag?: string; tone: string }[] = [
    { id: 'classic', label: 'Classic', tone: 'linear-gradient(145deg,#5a4636,#271f18)' },
    { id: 'red', label: 'Himal', tone: 'linear-gradient(145deg,#7e2d24,#2e1613)' },
    { id: 'ridehail', label: 'Dhaka', tone: 'linear-gradient(145deg,#2e5847,#172822)' },
    { id: 'scooter', label: 'Scooter', tone: 'linear-gradient(145deg,#566473,#232b34)' },
  ];

  const kickStart = () => {
    if (!mapReady) return;
    engineSoundStart();
    setPaused(false);
    setStarted(true);
    setSetupStep(null);
  };

  const selectTime = (value: TimeOfDay) => setTimeOfDay(value);
  const selectSetupCity = (value: (typeof CITIES)[number]['id']) => {
    if (value !== cityId) setMapReady(false);
    setCity(value);
  };

  return <main className={isKathmanduWorld ? 'experience basantapur-mode' : 'experience'} style={photoMode && photoFilter !== 'none' ? { filter: photoFilterCss[photoFilter] } : undefined}>
    <MapExperience started={started} cityId={cityId} destinationId={destinationId} onMapReady={onMapReady} />

    {setupStep !== null && (
      <div className="ride-setup-overlay">
        <section className="ride-setup-panel" role="dialog" aria-modal="true" aria-labelledby="ride-setup-title">
          <header className="ride-setup-header">
            <div className="ride-setup-brand"><span className="ride-setup-mark" lang="ne">य</span><span>YATRA<small>NEPAL · {city.name.toUpperCase()}</small></span></div>
            <div className="ride-setup-header-note">{setupStep === 0 ? 'MAKE THIS RIDE YOURS' : 'ONE LAST THING BEFORE YOU GO'}</div>
            <button className="ride-setup-exit" onClick={() => { setSetupStep(null); setPaused(false); }}>Exit</button>
          </header>
          <div className="ride-setup-intro">
            <div className="ride-setup-progress" aria-label={`Setup step ${setupStep + 1} of 2`}>
              <span className="active" /><span className={setupStep === 1 ? 'active' : ''} />
              <small>STEP {setupStep + 1} / 2</small>
            </div>
            <h1 id="ride-setup-title">{setupStep === 0 ? 'Where will you ride?' : 'Choose your ride'}</h1>
            <p>{setupStep === 0 ? 'Pick a city and the rider who will take you through it.' : 'Set your motorcycle, the view, and the light.'}</p>
          </div>

          <div className="ride-setup-city-section">
            <div className="ride-setup-section-heading"><span>01</span><div><h2>Choose your city</h2><p>Two places to begin your journey</p></div></div>
            <div className="ride-setup-city-grid" role="group" aria-label="Choose a city">
              {CITIES.map((item) => (
                <button key={item.id} className={cityId === item.id ? 'ride-setup-city active' : 'ride-setup-city'} aria-pressed={cityId === item.id} onClick={() => selectSetupCity(item.id)}>
                  <span className="ride-setup-city-code">{item.id === 'kathmandu' ? 'KTM' : 'PKR'}</span>
                  <span className="ride-setup-city-copy"><b>{item.name}</b><small>{item.region}</small></span>
                  <span className="ride-setup-check" aria-hidden="true">✓</span>
                </button>
              ))}
            </div>
          </div>

          <div className={setupStep === 0 ? 'ride-setup-columns first-step' : 'ride-setup-columns'}>
            <section className="ride-setup-rider-section">
              <div className="ride-setup-section-heading"><span>02</span><div><h2>Who is riding?</h2><p>Choose your rider</p></div></div>
              <div className="ride-setup-rider-grid" role="group" aria-label="Choose a rider">
                {([
                  { id: 'he' as RiderStyle, label: 'He rides', portrait: 'he' },
                  { id: 'she' as RiderStyle, label: 'She rides', portrait: 'she' },
                ]).map((rider) => (
                  <button key={rider.id} className={riderStyle === rider.id ? 'ride-setup-rider active' : 'ride-setup-rider'} aria-pressed={riderStyle === rider.id} onClick={() => setRiderStyle(rider.id)}>
                    <span className={`ride-setup-portrait ${rider.portrait}`} aria-hidden="true"><i /><b /></span>
                    <span className="ride-setup-rider-name">{rider.label}</span>
                    <span className="ride-setup-check" aria-hidden="true">✓</span>
                  </button>
                ))}
              </div>
              {setupStep === 1 && (
                <div className="ride-setup-camera">
                  <div className="ride-setup-section-heading compact"><span>03</span><div><h2>Riding view</h2></div></div>
                  <div className="ride-setup-camera-options" role="group" aria-label="Choose camera view">
                    <button className={camera === 'first' ? 'active' : ''} aria-pressed={camera === 'first'} onClick={() => setCamera('first')}>Rider’s eyes</button>
                    <button className={camera === 'follow' ? 'active' : ''} aria-pressed={camera === 'follow'} onClick={() => setCamera('follow')}>Behind the bike</button>
                  </div>
                </div>
              )}
            </section>

            {setupStep === 1 && (
              <section className="ride-setup-bike-section">
                <div className="ride-setup-section-heading"><span>04</span><div><h2>Choose your motorcycle</h2><p>{bikeChoices.find((choice) => choice.id === bikeVariant)?.label ?? 'Classic'}</p></div></div>
                <SetupBikePreview variant={bikeVariant} />
                <div className="ride-setup-bike-grid" role="group" aria-label="Choose a motorcycle">
                  {bikeChoices.map((choice) => (
                    <button key={choice.id} className={bikeVariant === choice.id ? 'ride-setup-bike active' : 'ride-setup-bike'} aria-pressed={bikeVariant === choice.id} onClick={() => setBikeVariant(choice.id)}>
                      <span className="ride-setup-bike-art" style={{ background: choice.tone }} aria-hidden="true">
                        <svg viewBox="0 0 100 66"><circle cx="25" cy="48" r="11" /><circle cx="77" cy="48" r="11" /><path d="m25 47 12-10 9 3 6-12h11l10 12 7 7M37 37l-4-10h9l5 8m12-7h7m-23 19 8-10h12l6 10m-21-9 10 5h10m-2-7h10" /></svg>
                      </span>
                      <span>{choice.label}</span><span className="ride-setup-check" aria-hidden="true">✓</span>
                    </button>
                  ))}
                </div>
                <div className="ride-setup-time">
                  <div className="ride-setup-section-heading compact"><span>05</span><div><h2>Time of day</h2></div></div>
                  <div className="ride-setup-time-options" role="group" aria-label="Choose time of day">
                    <button className={timeOfDay === 'morning' ? 'active' : ''} aria-pressed={timeOfDay === 'morning'} onClick={() => selectTime('morning')}><i className="morning" />Morning</button>
                    <button className={timeOfDay === 'golden' ? 'active' : ''} aria-pressed={timeOfDay === 'golden'} onClick={() => selectTime('golden')}><i className="golden" />Golden hour</button>
                    <button className={timeOfDay === 'dusk' ? 'active' : ''} aria-pressed={timeOfDay === 'dusk'} onClick={() => selectTime('dusk')}><i className="dusk" />Dusk</button>
                  </div>
                </div>
              </section>
            )}
          </div>

          <footer className="ride-setup-footer">
            <span>{setupStep === 0 ? 'Your city and rider can be changed later.' : mapReady ? 'The streets are ready.' : 'Preparing the streets…'}</span>
            <button className="ride-setup-next" disabled={setupStep === 1 && !mapReady} onClick={() => setupStep === 0 ? setSetupStep(1) : kickStart()}>
              {setupStep === 0 ? 'Next' : mapReady ? 'Kick-start' : 'Loading…'} <b aria-hidden="true">→</b>
            </button>
          </footer>
        </section>
      </div>
    )}

    {!started ? <>
      <div className="launch-vignette" />
      <header className="launch-header">
        <div className="launch-brand"><span className="launch-mark">य</span><span>YATRA<small>NEPAL · {city.name.toUpperCase()}</small></span></div>
        <div className="launch-coordinate"><span /> A JOURNEY THROUGH {city.name.toUpperCase()}</div>
        <div className="launch-edition">NEPAL <i>—</i> 2026</div>
      </header>
      <section className="launch-layout">
        <div className="launch-title-block">
          <div className="launch-overline"><span /> NEPAL · A MOTORCYCLE JOURNEY</div>
          <h1>Yatra <span lang="ne">यात्रा</span></h1>
          <p className="launch-subtitle">{city.tagline}</p>
          <p className="launch-description">Real roads, actual destinations.<br />Choose a city and set out to explore.</p>
          <div className="launch-landmark"><span className="landmark-line" /><span>01</span><b>{destination.name.toUpperCase()} · {city.region.toUpperCase()}</b></div>
        </div>
        <div className="ride-setup">
          <div className="setup-heading"><span className="setup-index">01</span><span><small>BEFORE YOU SET OFF</small><b>How do you want to ride?</b></span></div>
          <div className="choice-row camera-choices" role="group" aria-label="Choose camera view">
            <button className={camera === 'first' ? 'choice-card active' : 'choice-card'} onClick={() => setCamera('first')}><span className="choice-glyph rider-eye">◉</span><span><b>Rider’s eyes</b><small>Ride through the street</small></span><i>{camera === 'first' ? '●' : '○'}</i></button>
            <button className={camera === 'follow' ? 'choice-card active' : 'choice-card'} onClick={() => setCamera('follow')}><span className="choice-glyph behind-bike">◈</span><span><b>Behind the bike</b><small>See more of Kathmandu</small></span><i>{camera === 'follow' ? '●' : '○'}</i></button>
          </div>
          <div className="time-heading"><span className="setup-index">02</span><span><small>SET THE ATMOSPHERE</small><b>Time of day</b></span></div>
          <div className="time-choices" role="group" aria-label="Choose time of day">
            <button className={timeOfDay === 'morning' ? 'time-choice morning active' : 'time-choice morning'} onClick={() => selectTime('morning')}><span className="time-orb">☼</span><b>Morning</b></button>
            <button className={timeOfDay === 'golden' ? 'time-choice golden active' : 'time-choice golden'} onClick={() => selectTime('golden')}><span className="time-orb">◒</span><b>Golden hour</b></button>
            <button className={timeOfDay === 'dusk' ? 'time-choice dusk active' : 'time-choice dusk'} onClick={() => selectTime('dusk')}><span className="time-orb">☾</span><b>Dusk</b></button>
          </div>
          <div className="destination-heading"><span className="setup-index">03</span><span><small>CHOOSE A CITY</small><b>Where to explore?</b></span></div>
          <div className="destination-choices city-choices" role="group" aria-label="Choose a city">
            {CITIES.map((item) => <button key={item.id} className={cityId === item.id ? 'destination-choice active' : 'destination-choice'} onClick={() => setCity(item.id)}>{item.name}</button>)}
          </div>
          <div className="destination-heading landmark-heading"><span className="setup-index">04</span><span><small>LANDMARKS & NEIGHBORHOODS</small><b>Choose a destination</b></span></div>
          <div className="destination-choices" role="group" aria-label="Choose a destination">
            {cityDestinations.map((place) => <button key={place.id} className={destinationId === place.id ? 'destination-choice active' : 'destination-choice'} onClick={() => setDestination(place.id)}>{place.name}</button>)}
          </div>
          {isKathmanduWorld && <p className="route-message">Full Kathmandu Valley 3D map · mapped streets and buildings</p>}
          {!isKathmanduWorld && routeStatus === 'loading' && <p className="route-message">Finding a route on the road network…</p>}
          {!isKathmanduWorld && routeStatus === 'error' && <p className="route-message route-error"><span>{routeError || 'Map or route service unavailable.'}</span><button className="retry-route" onClick={() => setDestination(destinationId)}>Retry route</button></p>}
          {!isKathmanduWorld && routeStatus === 'ready' && <p className="route-message">Road route · {formatDistance(routeDistance)} · {destination.subtitle}</p>}
          <button className="kickstart" onClick={kickStart} disabled={!mapReady}><span className="kickstart-icon">↗</span><span><b>{mapReady ? 'Kick-start' : 'Loading map'}</b><small>{!mapReady ? 'WAITING FOR MAP DATA' : routeStatus === 'ready' ? 'RIDE AND STEER FREELY' : routeStatus === 'loading' ? 'FREE RIDE · ROUTE GUIDE LOADING' : 'FREE RIDE · NO ROUTE GUIDE'}</small></span><span className="kickstart-arrow">→</span></button>
        </div>
      </section>
      <footer className="launch-footer">
        <div className="launch-controls"><span><kbd>W</kbd><small>THROTTLE</small></span><span><kbd>A</kbd><kbd>D</kbd><small>STEER</small></span><span><kbd>SHIFT</kbd><small>BOOST</small></span><span><kbd>SPACE</kbd><small>BRAKE</small></span><span><kbd>F</kbd><small>WHEELIE</small></span><span><kbd>V</kbd><small>VIEW</small></span></div>
        <div className="launch-footer-note"><span /> BUILT FOR THE OPEN ROAD</div>
      </footer>
    </> : <>
      <header className="topbar" style={photoMode ? { display: 'none' } : undefined}>
        <button className="back-to-title" onClick={() => { setStarted(false); setPaused(false); }} aria-label="Back to ride setup">← <span>YATRA</span></button>
        <div className="location"><span className="live-dot" /> <span>{destination.name.toUpperCase()}</span><b>·</b><span>{city.name.toUpperCase()}</span></div>
        <div className="game-actions">
          {immersiveRide && <button className="game-action" onClick={() => cycleCamera()}>View</button>}
          {immersiveRide && <button className="game-action" onClick={() => setMenuOpen((o) => !o)} aria-expanded={menuOpen}>{menuOpen ? 'Close' : 'Menu'}</button>}
          <button className="icon-button pause-button" onClick={() => setPaused(!paused)} aria-label={paused ? 'Resume' : 'Pause'}>{immersiveRide ? paused ? 'Resume' : 'Pause' : paused ? '▶' : 'Ⅱ'}</button>
        </div>
      </header>
      {immersiveRide && !photoMode && menuOpen && (
        <aside
          aria-label="Ride options menu"
          style={{ position: 'fixed', top: '58px', right: '16px', zIndex: 12, width: '248px', display: 'grid', gap: '8px', padding: '12px', borderRadius: '10px', background: 'rgba(20,22,24,.9)', border: '1px solid rgba(255,255,255,.16)', backdropFilter: 'blur(12px)', color: '#f3ebdc', fontSize: '12px', boxShadow: '0 14px 36px rgba(0,0,0,.4)' }}
        >
          <label style={{ display: 'grid', gap: '4px' }}><span style={{ fontSize: '10px', opacity: 0.7, letterSpacing: '.08em' }}>LANDMARK</span>
            <select className="game-action" style={{ width: '100%' }} aria-label="Choose Kathmandu landmark" value={destinationId} onChange={(e) => { setDestination(e.target.value); setMenuOpen(false); }}>
              {cityDestinations.map((place) => <option key={place.id} value={place.id}>{place.name}</option>)}
            </select>
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
            <label style={{ display: 'grid', gap: '4px' }}><span style={{ fontSize: '10px', opacity: 0.7 }}>BIKE</span>
              <select className="game-action" value={bikeVariant} onChange={(e) => setBikeVariant(e.target.value as BikeVariant)}>
                <option value="classic">Classic</option>
                <option value="red">Himal</option>
                <option value="ridehail">Dhaka</option>
                <option value="scooter">Scooter</option>
              </select>
            </label>
            <label style={{ display: 'grid', gap: '4px' }}><span style={{ fontSize: '10px', opacity: 0.7 }}>WEATHER</span>
              <select className="game-action" value={weather} onChange={(e) => setWeather(e.target.value as Weather)}>
                <option value="clear">Clear</option>
                <option value="cloudy">Cloudy</option>
                <option value="haze">Haze</option>
                <option value="rain">Rain</option>
                <option value="fog">Fog</option>
              </select>
            </label>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
            <label style={{ display: 'grid', gap: '4px' }}><span style={{ fontSize: '10px', opacity: 0.7 }}>LIGHTING</span>
              <select className="game-action" value={timeOfDay} onChange={(e) => setTimeOfDay(e.target.value as TimeOfDay)}>
                <option value="sunrise">Sunrise</option>
                <option value="morning">Morning</option>
                <option value="afternoon">Afternoon</option>
                <option value="golden">Golden</option>
                <option value="dusk">Dusk</option>
                <option value="night">Night</option>
              </select>
            </label>
            <button className="game-action" style={{ alignSelf: 'end' }} onClick={() => setAutoTimeCycle(!autoTimeCycle)}>{autoTimeCycle ? 'Cycle: On' : 'Cycle: Off'}</button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
            <button className="game-action" onClick={() => { setGarageOpen(true); setPaused(true); setMenuOpen(false); }}>Garage (12)</button>
            <button className="game-action" onClick={() => { setMissionsOpen(true); setPaused(true); setMenuOpen(false); }}>Missions</button>
            <button className="game-action" onClick={() => { cycleCamera(); }}>{cameraLabel}</button>
            <button className="game-action" disabled={onFoot && !canMountBike} onClick={() => { gameEvents.dismountToggle = true; setMenuOpen(false); }}>{onFoot ? 'Mount (E)' : 'Walk (E)'}</button>
            <button className="game-action" onClick={() => { setPhotoMode(true); setMenuOpen(false); }}>Photo (P)</button>
            <button className="game-action" onClick={() => { const v = !soundOn; setSoundOn(v); setEngineMuted(!v); engineSoundStart(); }}>{soundOn ? 'Sound: On' : 'Muted'}</button>
          </div>
          <div style={{ fontSize: '10px', opacity: 0.8, textAlign: 'center', paddingTop: '2px' }}>NPR {npr.toLocaleString()} · {discoveredLandmarks.length} found · {xp} XP</div>
        </aside>
      )}
      {!immersiveRide && <section className="left-rail real-navigation" aria-label="Road navigation">
        <div className="status-card"><span className="eyebrow">FREE RIDE · {city.name.toUpperCase()}</span><strong>{destination.name}</strong><span className="subtle">{routeStatus === 'ready' ? `${formatDistance(routeDistance)} route guide` : routeStatus === 'loading' ? 'Route guide loading…' : 'Explore the real map'}</span><span className="progress-label">{speed} KM/H <b>{routeStatus === 'ready' ? 'ROUTE GUIDE' : 'FREE RIDE'}</b></span></div>
        <div className="map-destination-list"><span className="map-label">{city.name.toUpperCase()} · DESTINATIONS</span>{cityDestinations.map((place) => <button key={place.id} className={destinationId === place.id ? 'map-destination active' : 'map-destination'} onClick={() => setDestination(place.id)}>{place.name}<span>↗</span></button>)}</div>
      </section>}
      {!immersiveRide && <section className="ride-hud" aria-live="polite">
        <Speedometer speed={speed} odometerKm={odometerKm} compact />
        <div className="vehicle-name"><span className="vehicle-icon">◈</span><span><b>ROAD MOTORCYCLE</b><small>REAL-SCALE 3D MODEL</small></span></div>
      </section>}
      {!immersiveRide && <div className="bottom-bar">
        <div className="desktop-hints"><span><kbd>W</kbd> <small>THROTTLE</small></span><span><kbd>A</kbd><kbd>D</kbd> <small>STEER</small></span><span><kbd>SHIFT</kbd> <small>BOOST</small></span><span><kbd>SPACE</kbd> <small>BRAKE</small></span></div>
        <div className="mode-switch"><button className="selected" onClick={() => setStarted(false)}><span>↶</span> Setup</button></div>
        <button className="camera-switch" onClick={() => setCamera(camera === 'follow' ? 'first' : 'follow')}><span>◎</span><span><small>CHASE CAMERA</small><b>{camera === 'follow' ? 'Wide view' : 'Street view'}</b></span></button>
      </div>}
      {immersiveRide && !photoMode && <>
        <section className="world-help" aria-label="Driving controls" style={{ top: 'auto', bottom: '18px', width: 'auto', maxWidth: 'min(700px, calc(100vw - 440px))', padding: '7px 14px', fontSize: '10.5px', background: 'rgba(20,19,18,.72)', zIndex: 4 }}>
          <span><b>W/S</b> drive · <b>A/D</b> steer · <b>Shift</b> boost · <b>Space</b> brake · <b>L</b> lights · <b>Z/X</b> signal · <b>H</b> horn · <b>N</b> namaste/sorry · <b>E</b> {onFoot ? 'mount' : 'walk'} · <b>C</b> {cameraLabel} · <b>P</b> photo · <b>M</b> map</span>
        </section>
        {npcBubble && (
          <aside className={`npc-hud-bubble emotion-${npcBubble.emotion}`} role="status" aria-live="polite">
            <div className="npc-hud-head">
              <b>{npcBubble.npcIdentity}</b>
              <span className="npc-emotion-tag">{npcBubble.emotion}</span>
            </div>
            <p className="npc-hud-ne" lang="ne">{npcBubble.nepali}</p>
            <p className="npc-hud-en">{npcBubble.english}</p>
            {npcBubble.responses.length > 0 && (
              <div className="npc-hud-actions">
                {npcBubble.responses.map((r) => (
                  <button key={r.key} type="button" onClick={() => respondToNpc(r.key)}>
                    <kbd>{r.key}</kbd> {r.label} · <span lang="ne">{r.nepaliLabel}</span>
                  </button>
                ))}
              </div>
            )}
          </aside>
        )}
        <div className="hud-telemetry-pills" aria-live="polite">
          <div className="hud-pill-row">
            <span className="hud-chip">NPR {npr.toLocaleString()}</span>
            <span className="hud-chip">{activeVehicle.name}</span>
          </div>
          {!onFoot && (
            <div className="hud-pill-row">
              <span className={turnSignal === 'left' ? 'hud-chip active-light' : 'hud-chip'}>←</span>
              <span className={headlightsOn || timeOfDay === 'dusk' || timeOfDay === 'night' ? 'hud-chip active-light' : 'hud-chip'}>💡</span>
              <span className={turnSignal === 'right' ? 'hud-chip active-light' : 'hud-chip'}>→</span>
              <span className="hud-chip gear">{gear}</span>
              <div className="hud-fuel" title="Fuel level">
                <span>⛽</span>
                <div className="hud-fuel-track"><i className={fuelPct < 20 ? 'low' : ''} style={{ width: `${Math.max(2, fuelPct)}%` }} /></div>
                <b>{Math.round(fuelPct)}%</b>
              </div>
            </div>
          )}
        </div>
        {interactionPrompt && <button
          className="game-action"
          style={{ position: 'fixed', bottom: '150px', left: '50%', transform: 'translateX(-50%)', zIndex: 6, background: 'rgba(20,19,18,.88)', borderColor: 'rgba(241,184,107,.8)', color: '#ffe8bd', fontWeight: 600 }}
          onClick={() => { if (interactionPrompt.kind === 'mount') gameEvents.dismountToggle = true; else gameEvents.interactPulse = true; }}
        >
          <kbd>E</kbd> · {interactionPrompt.label}
        </button>}
        {dialogue && <section
          role="dialog"
          aria-modal="true"
          aria-label={`Conversation with ${dialogue.speaker}`}
          className="npc-dialogue"
          onClick={advanceDialogue}
        >
          <div className="npc-dialogue-avatar">य</div>
          <div className="npc-dialogue-copy">
            <small>{dialogue.role}</small>
            <b>{dialogue.speaker}</b>
            <p>{dialogue.lines[dialogue.line]}</p>
            <button type="button" onClick={(event) => { event.stopPropagation(); advanceDialogue(); }}>
              {dialogue.line + 1 >= dialogue.lines.length ? 'Namaste · Close' : 'Continue'} <span>→</span>
            </button>
          </div>
          <button type="button" className="npc-dialogue-close" aria-label="Close dialogue" onClick={(event) => { event.stopPropagation(); closeDialogue(); }}>×</button>
        </section>}
        {discoveryToast && <div
          role="status"
          style={{ position: 'fixed', top: '160px', left: '50%', transform: 'translateX(-50%)', zIndex: 8, padding: '10px 18px', borderRadius: '10px', background: 'rgba(24,22,19,.92)', border: '1px solid rgba(241,184,107,.75)', color: '#fff2dc', textAlign: 'center', boxShadow: '0 8px 26px rgba(0,0,0,.4)' }}
        >
          <div style={{ fontSize: '10px', letterSpacing: '.14em', color: '#f1b86b', fontWeight: 700 }}>LANDMARK DISCOVERED · +{discoveryToast.xp} XP</div>
          <div style={{ fontSize: '15px', fontWeight: 700 }}>{discoveryToast.name}</div>
          <div style={{ fontSize: '11px', color: '#d7cdb9' }}>{discoveryToast.subtitle}</div>
        </div>}
        {isKathmanduWorld && showDelivery && <section className="delivery-card" style={{ left: '22px', top: '68px', transform: 'none', width: '320px' }} aria-label="Food delivery order">
          <div className="delivery-head">
            <span className="delivery-badge">{deliveryPhase === 'delivering' ? '🍜' : deliveryPhase === 'failed' ? '⌛' : '🛵'}</span>
            <div>
              <b>{deliveryPhase === 'toPickup' ? `Pick up: ${deliveryItem}` : deliveryPhase === 'delivering' ? `Deliver: ${deliveryItem}` : deliveryPhase === 'failed' ? 'Order expired' : 'Food delivery'}</b>
              <small>{deliveryPhase === 'failed' ? 'The food went cold…' : deliveryTarget ? `${deliveryPhase === 'toPickup' ? 'Go to' : 'Take to'} ${deliveryTargetLabel} · ${formatDistance(distanceMetres(playerPosition, deliveryTarget))}` : 'Start your shift in Basantapur'}</small>
            </div>
            <button className="delivery-sound" aria-label="Close delivery card" onClick={() => { setShowDelivery(false); setDeliveryIdle(); }}>×</button>
          </div>
          {deliveryPhase === 'delivering' && (() => {
            const limit = Math.max(1, getMission(activeMissionId).timeLimitSec);
            return <div className="delivery-timer">
              <div className="delivery-timer-bar" style={{ width: `${Math.min(100, (deliveryTimeLeft / limit) * 100)}%`, background: deliveryTimeLeft < 15 ? '#e0483a' : '#e8a33a' }} />
              <span>{Math.floor(deliveryTimeLeft / 60)}:{String(deliveryTimeLeft % 60).padStart(2, '0')}</span>
            </div>;
          })()}
          {deliveryPhase === 'failed' && <button className="delivery-next" onClick={() => { setDeliveryIdle(); setMissionsOpen(true); }}>Pick mission →</button>}
          {deliveryPhase === 'idle' && <button className="delivery-next" onClick={() => setMissionsOpen(true)}>Choose mission →</button>}
          <div className="delivery-score"><span>Score <b>{deliveryScore}</b></span><span>{deliveryCompleted} delivered</span><span>{discoveredLandmarks.length} found · <b>{xp} XP</b></span></div>
        </section>}
        <section className="world-location-card">
          <div className="world-minimap" aria-hidden="true" onClick={() => { setMapOpen(true); setPaused(true); }} style={{ cursor: 'pointer' }}>
            <svg viewBox="-170 -170 340 340" role="presentation">
              <path d="M-170 -170h340v340h-340z" className="map-fill" />
              <g transform={`rotate(${-heading})`}>
                <path d={minimapRoads} fill="none" stroke="#b8ab90" strokeWidth={3.2} strokeLinecap="round" />
              </g>
            </svg>
            <span className="world-map-player" style={{ left: 'calc(50% - 8px)', top: 'calc(50% - 10px)', fontSize: '16px' }}>▲</span>
          </div>
          <div>
            <button className="game-action" style={{ marginBottom: '8px', background: 'rgba(246,239,224,.9)', color: '#1c1a17', fontWeight: 600, border: 'none', padding: '0 12px' }} onClick={() => { setMapOpen(true); setPaused(true); }}>
              <kbd style={{ background: 'rgba(0,0,0,.1)', padding: '1px 5px', borderRadius: '3px', marginRight: '6px' }}>M</kbd>Where to?
            </button>
            <h2 style={{ margin: '2px 0 1px' }}>{destination.name}</h2>
            <p>{destination.subtitle}, heading {dirToLabel(heading)}{onFoot ? ' · on foot' : ''}</p>
          </div>
        </section>
        <div className="world-speed" aria-live="polite">
          <strong>{speed}</strong>
          <span><b>{dirToLabel(heading)}</b>km/h</span>
        </div>
        <div className="world-attribution">© OpenStreetMap · ODbL · Copernicus DEM · Heights mostly estimated</div>
      </>}
      {immersiveRide && photoMode && !photoHideHud && <div
        role="toolbar"
        aria-label="Photo mode controls"
        style={{ position: 'fixed', bottom: '20px', left: '50%', transform: 'translateX(-50%)', zIndex: 10, display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', padding: '10px 14px', borderRadius: '10px', background: 'rgba(18,17,15,.88)', border: '1px solid rgba(241,184,107,.55)', color: '#f4ead9', fontSize: '12px', maxWidth: '96vw' }}
      >
        <span><b>Photo Mode</b></span>
        <select className="game-action" aria-label="Focal length" value={photoFocal} onChange={(e) => setPhotoFocal(Number(e.target.value))}>
          <option value={28}>28° Tele</option>
          <option value={45}>45° Std</option>
          <option value={65}>65° Wide</option>
          <option value={80}>80° Ultra</option>
        </select>
        <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px' }}>Zoom
          <input type="range" min={0.6} max={2.5} step={0.1} value={photoZoom} onChange={(e) => setPhotoZoom(Number(e.target.value))} style={{ width: '64px' }} />
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px' }}>Height
          <input type="range" min={0.4} max={4.5} step={0.1} value={photoHeight} onChange={(e) => setPhotoHeight(Number(e.target.value))} style={{ width: '64px' }} />
        </label>
        <select className="game-action" aria-label="Photo filter" value={photoFilter} onChange={(e) => setPhotoFilter(e.target.value as PhotoFilter)}>
          <option value="none">Natural</option>
          <option value="warm">Warm</option>
          <option value="vivid">Vivid</option>
          <option value="vintage">Vintage</option>
          <option value="noir">Noir</option>
        </select>
        <select className="game-action" aria-label="Lighting preset" value={timeOfDay} onChange={(e) => setTimeOfDay(e.target.value as TimeOfDay)}>
          <option value="sunrise">Sunrise</option>
          <option value="morning">Morning</option>
          <option value="afternoon">Afternoon</option>
          <option value="golden">Golden</option>
          <option value="dusk">Dusk</option>
          <option value="night">Night</option>
        </select>
        <select className="game-action" aria-label="Weather preset" value={weather} onChange={(e) => setWeather(e.target.value as Weather)}>
          <option value="clear">Clear</option>
          <option value="cloudy">Cloudy</option>
          <option value="haze">Haze</option>
          <option value="rain">Rain</option>
          <option value="fog">Fog</option>
        </select>
        <button className="game-action" onClick={() => setPhotoHideHud(true)}>Hide UI</button>
        <button className="game-action" style={{ background: '#c97a2b', color: '#fff', fontWeight: 700 }} onClick={() => gameEvents.capturePhoto?.(photoFilter)}>Capture PNG</button>
        <button className="game-action" onClick={() => setPhotoMode(false)}>Exit <kbd>P</kbd></button>
      </div>}
      {immersiveRide && photoMode && photoHideHud && (
        <button
          className="game-action"
          style={{ position: 'fixed', top: '14px', right: '14px', zIndex: 10, opacity: 0.45 }}
          onClick={() => setPhotoHideHud(false)}
        >Show UI</button>
      )}
      {mapOpen && immersiveRide && <Suspense fallback={<div className="world-loading">LOADING MAP…</div>}><WorldMapPanel cityId={cityId} playerPosition={playerPosition} destinationId={destinationId} onClose={() => { setMapOpen(false); setPaused(false); }} onStartHere={(id) => { setDestination(id); setMapOpen(false); setPaused(false); }} /></Suspense>}
      {garageOpen && <Suspense fallback={<div className="world-loading">LOADING GARAGE…</div>}><GaragePanel onClose={() => { setGarageOpen(false); }} /></Suspense>}
      {missionsOpen && <Suspense fallback={<div className="world-loading">LOADING MISSIONS…</div>}><MissionsPanel onClose={() => { setMissionsOpen(false); }} onMissionStarted={() => { setMissionsOpen(false); setShowDelivery(true); setPaused(false); }} /></Suspense>}
      {!photoMode && <div className="mobile-controls" aria-label="Touch driving controls">
        <div className="steer-controls"><ControlButton label="Steer left" action="left">‹</ControlButton><ControlButton label="Steer right" action="right">›</ControlButton></div>
        <div className="drive-controls"><ControlButton label="Brake" action="brake">−</ControlButton><ControlButton label="Boost" action="boost">⇧</ControlButton><ControlButton label="Wheelie" action="wheelie">↑</ControlButton><ControlButton label="Throttle" action="forward">＋</ControlButton></div>
      </div>}
      {paused && setupStep === null && (
        <div className="pause-overlay" role="dialog" aria-modal="true" aria-label="Game paused" onClick={() => setPaused(false)}>
          <div className="yatra-pause-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="yp-head">
              <h2>Paused</h2>
              <span className="yp-sub">{city.name} · {destination.name}</span>
            </div>

            {pauseTab === 'main' && (
              <>
                <button className="yp-keep-btn" onClick={() => setPaused(false)}>Continue</button>

                <div className="yp-actions">
                  <button className="yp-row-btn" onClick={() => setGarageOpen(true)}>
                    <span>Garage · <span className="yp-dev">ग्यारेज</span></span>
                    <small>{activeVehicle.name}</small>
                  </button>
                  {immersiveRide && (
                    <button className="yp-row-btn" onClick={() => setMapOpen(true)}>
                      <span>Map: where to?</span>
                      <kbd>M</kbd>
                    </button>
                  )}
                  <button
                    className="yp-row-btn"
                    onClick={() => setMissionsOpen(true)}
                  >
                    <span>Missions · <span className="yp-dev">मिसन</span></span>
                    {deliveryCompleted > 0 && <small>{deliveryCompleted} done</small>}
                  </button>
                  {immersiveRide && (
                    <button className="yp-row-btn" onClick={() => { setPhotoMode(true); setPaused(false); }}>
                      <span>Photo mode</span>
                      <kbd>P</kbd>
                    </button>
                  )}
                  <button className="yp-row-btn yp-stat-row" onClick={() => setPauseTab('yatra')}>
                    <span>Places found</span>
                    <em className="yp-gold">{discoveredInCity.length} of {totalPlaces}</em>
                  </button>
                  <button className="yp-row-btn" onClick={() => setPauseTab('yatra')}>
                    <span>My Yatra</span>
                    <small>NPR {npr.toLocaleString()} · {xp} XP</small>
                  </button>
                  <button className="yp-row-btn" onClick={() => { if (window.confirm('Start a new game? This resets NPR, XP, unlocked vehicles, and discoveries.')) resetNewGame(); }}>
                    <span>New Game</span>
                  </button>
                  <button className="yp-row-btn" onClick={() => setPauseTab('credits')}>
                    <span>About &amp; Credits</span>
                  </button>
                  <button className="yp-row-btn" onClick={() => { setPaused(false); setStarted(false); }}>
                    <span>Exit game</span>
                  </button>
                </div>

                <div className="yp-section">
                  <h3>City</h3>
                  <div className="yp-card-grid yp-cols-2">
                    {CITIES.map((item) => (
                      <button
                        key={item.id}
                        className={cityId === item.id ? 'yp-pick-card active' : 'yp-pick-card'}
                        aria-pressed={cityId === item.id}
                        style={{ background: item.id === 'kathmandu' ? 'linear-gradient(155deg,#874b32,#2f1f18)' : 'linear-gradient(155deg,#356672,#192c34)' }}
                        onClick={() => { setCity(item.id); setPaused(false); }}
                      >
                        <span className="yp-pick-glyph">{item.id === 'kathmandu' ? '🛕' : '🛶'}</span>
                        <span className="yp-pick-meta">
                          <b>{item.name}</b>
                          {item.id === 'pokhara' && <small>live 3D map</small>}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="yp-section">
                  <h3>Rider</h3>
                  <div className="yp-card-grid yp-cols-2">
                    {([
                      { id: 'he' as RiderStyle, label: 'He rides', bg: 'linear-gradient(155deg,#4e4b34,#222119)', emoji: '🧑' },
                      { id: 'she' as RiderStyle, label: 'She rides', bg: 'linear-gradient(155deg,#8a3430,#2a1615)', emoji: '👩' },
                    ]).map((r) => (
                      <button
                        key={r.id}
                        className={riderStyle === r.id ? 'yp-pick-card active' : 'yp-pick-card'}
                        aria-pressed={riderStyle === r.id}
                        style={{ background: r.bg }}
                        onClick={() => setRiderStyle(r.id)}
                      >
                        <span className="yp-pick-glyph">{r.emoji}</span>
                        <span className="yp-pick-meta"><b>{r.label}</b></span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="yp-section">
                  <h3>Vehicle</h3>
                  <div className="yp-card-grid yp-cols-4">
                    {bikeChoices.map((b) => (
                      <button
                        key={b.id}
                        className={bikeVariant === b.id ? 'yp-bike-card active' : 'yp-bike-card'}
                        aria-pressed={bikeVariant === b.id}
                        onClick={() => setBikeVariant(b.id)}
                      >
                        <div className="yp-bike-swatch" style={{ background: b.tone }}>
                          {b.tag && <span className="yp-badge">{b.tag}</span>}
                          <span>🏍</span>
                        </div>
                        <b>{b.label}</b>
                      </button>
                    ))}
                  </div>
                  <button className="yp-row-btn" style={{ marginTop: '8px' }} onClick={() => setGarageOpen(true)}>
                    <span>Open full Garage (Cars, SUVs, Tempo, Bus)</span>
                    <small>{activeVehicle.name}</small>
                  </button>
                </div>

                <div className="yp-section">
                  <h3>View</h3>
                  <div className="yp-view-seg" role="group" aria-label="Camera view">
                    <button className={camera === 'first' ? 'active' : ''} aria-pressed={camera === 'first'} onClick={() => setCamera('first')}>Rider’s eyes</button>
                    <button className={camera === 'follow' ? 'active' : ''} aria-pressed={camera === 'follow'} onClick={() => setCamera('follow')}>Behind the bike</button>
                    <button className={camera === 'cockpit' ? 'active' : ''} aria-pressed={camera === 'cockpit'} onClick={() => setCamera('cockpit')}>Cockpit</button>
                  </div>
                </div>

                <div className="yp-section">
                  <h3>Atmosphere &amp; Sound</h3>
                  <div className="yp-inline-controls">
                    <select aria-label="Lighting" value={timeOfDay} onChange={(e) => setTimeOfDay(e.target.value as TimeOfDay)}>
                      <option value="sunrise">Sunrise</option>
                      <option value="morning">Morning</option>
                      <option value="afternoon">Afternoon</option>
                      <option value="golden">Golden hour</option>
                      <option value="dusk">Dusk</option>
                      <option value="night">Night</option>
                    </select>
                    <select aria-label="Weather" value={weather} onChange={(e) => setWeather(e.target.value as Weather)}>
                      <option value="clear">Clear</option>
                      <option value="cloudy">Cloudy</option>
                      <option value="haze">Haze</option>
                      <option value="rain">Rain</option>
                      <option value="fog">Fog</option>
                    </select>
                    <button className={autoTimeCycle ? 'active' : ''} onClick={() => setAutoTimeCycle(!autoTimeCycle)}>{autoTimeCycle ? 'Cycle: On' : 'Cycle: Off'}</button>
                    <button className={soundOn ? 'active' : ''} onClick={() => { const v = !soundOn; setSoundOn(v); setEngineMuted(!v); engineSoundStart(); }}>{soundOn ? 'Sound: On' : 'Muted'}</button>
                  </div>
                </div>
              </>
            )}

            {pauseTab === 'yatra' && (
              <div className="yp-subpanel">
                <button className="yp-row-btn" onClick={() => setPauseTab('main')}>← Back to Pause</button>
                <div className="yp-kpi-grid">
                  <div><small>XP</small><b>{xp}</b></div>
                  <div><small>FOUND</small><b>{discoveredInCity.length}/{totalPlaces}</b></div>
                  <div><small>DELIVERED</small><b>{deliveryCompleted}</b></div>
                  <div><small>DISTANCE</small><b>{odometerKm.toFixed(1)} km</b></div>
                </div>
                <h3>Landmarks in {city.name}</h3>
                <ul className="yp-place-list">
                  {LOCATIONS.filter((l) => l.city === cityId).map((place) => {
                    const found = discoveredLandmarks.includes(place.id);
                    return (
                      <li key={place.id} className={found ? 'found' : ''}>
                        <span>{found ? '✓' : '○'} {place.name}</span>
                        <small>{place.subtitle}</small>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {pauseTab === 'credits' && (
              <div className="yp-subpanel">
                <button className="yp-row-btn" onClick={() => setPauseTab('main')}>← Back to Pause</button>
                <h3>About &amp; Open Data Credits</h3>
                <p className="yp-credit-copy">
                  <b>Yatra Nepal</b> — Realistic Open-World Nepal Driving Simulator covering Kathmandu Valley and Pokhara.
                </p>
                <ul className="yp-credit-list">
                  <li><b>Map &amp; Roads:</b> © OpenStreetMap contributors (ODbL 1.0)</li>
                  <li><b>Terrain &amp; Skyline:</b> Copernicus DEM GLO-30 (© DLR / Airbus, EU/ESA)</li>
                  <li><b>Routing &amp; 3D Tiles:</b> Maptoolkit community style &amp; OSRM demo (optional Mapbox)</li>
                  <li><b>Rendering:</b> Three.js, React Three Fiber, Rapier, RCAS-style sharpening pass</li>
                  <li><b>Typography:</b> Marcellus, Mukta, Tiro Devanagari Hindi (SIL OFL 1.1)</li>
                  <li><b>3D Assets:</b> User-supplied motorcycle GLB &amp; bundled Yatra GLB pack</li>
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
      <div className="build-tag" style={photoMode ? { display: 'none' } : undefined}><span /> KATHMANDU VALLEY MAP <b>·</b> {destination.name.toUpperCase()}</div>
    </>}
        {immersiveRide && !photoMode && <div className="hud-overlay" aria-hidden="true" />}
</main>;
}
