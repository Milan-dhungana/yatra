import { useCallback, useEffect, useState } from 'react';
import { setVirtual, installInput, useGame, type TimeOfDay } from '../game/state';
import { CITIES, getCity, getCityLocations, getLocation } from '../game/locations';
import MapExperience from '../game/MapExperience';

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

export default function App() {
  const [started, setStarted] = useState(true);
  const [mapReady, setMapReady] = useState(false);
  const camera = useGame((s) => s.camera);
  const timeOfDay = useGame((s) => s.timeOfDay);
  const destinationId = useGame((s) => s.destinationId);
  const cityId = useGame((s) => s.cityId);
  const paused = useGame((s) => s.paused);
  const speed = useGame((s) => s.speed);
  const heading = useGame((s) => s.heading);
  const minimapRoads = useGame((s) => s.minimapRoads);
  const playerPosition = useGame((s) => s.playerPosition);
  const routeStatus = useGame((s) => s.routeStatus);
  const routeError = useGame((s) => s.routeError);
  const routeDistance = useGame((s) => s.routeDistance);
  const setCamera = useGame((s) => s.setCamera);
  const setTimeOfDay = useGame((s) => s.setTimeOfDay);
  const setDestination = useGame((s) => s.setDestination);
  const setCity = useGame((s) => s.setCity);
  const setPaused = useGame((s) => s.setPaused);
  const destination = getLocation(destinationId);
  const city = getCity(cityId);
  const cityDestinations = getCityLocations(cityId);
  const isKathmanduWorld = cityId === 'kathmandu';
  const immersiveRide = isKathmanduWorld && started;
  const onMapReady = useCallback(() => setMapReady(true), []);
  const distanceToDestination = Math.round(distanceMetres(playerPosition, destination.coordinates));
  const etaMinutes = Math.max(1, Math.round(distanceToDestination / 1000 / Math.max(speed, 22) * 60));

  useEffect(() => installInput(), []);

  const kickStart = () => {
    if (!mapReady) return;
    setPaused(false);
    setStarted(true);
  };

  const selectTime = (value: TimeOfDay) => setTimeOfDay(value);

  return <main className={isKathmanduWorld ? 'experience basantapur-mode' : 'experience'}>
    <MapExperience started={started} cityId={cityId} destinationId={destinationId} onMapReady={onMapReady} />

    {!started ? <>
      <div className="launch-vignette" />
      <header className="launch-header">
        <div className="launch-brand"><span className="launch-mark">य</span><span>YATRA<small>NEPAL · {city.name.toUpperCase()}</small></span></div>
        <div className="launch-coordinate"><span /> A JOURNEY THROUGH {city.name.toUpperCase()}</div>
        <div className="launch-edition">NEPAL <i>—</i> 2026</div>
      </header>
      <section className="launch-layout">
        <div className="launch-title-block">
          <div className="launch-overline"><span /> A MOTORCYCLE JOURNEY</div>
          <h1>Yatra <span lang="ne">यात्रा</span></h1>
          <p className="launch-subtitle">{city.tagline}</p>
          <p className="launch-description">Real roads, actual destinations.<br />Choose a city and set out to explore.</p>
          <div className="launch-landmark"><span className="landmark-line" /><span>01</span><b>{destination.name.toUpperCase()} · {city.region.toUpperCase()}</b></div>
        </div>
        <div className="ride-setup">
          <div className="setup-heading"><span className="setup-index">01</span><span><small>BEFORE YOU SET OFF</small><b>How do you want to ride?</b></span></div>
          <div className="choice-row camera-choices" role="group" aria-label="Choose camera view">
            <button className={camera === 'first' ? 'choice-card active' : 'choice-card'} onClick={() => setCamera('first')}><span className="choice-glyph rider-eye">◉</span><span><b>Street chase</b><small>Close to the buildings</small></span><i>{camera === 'first' ? '●' : '○'}</i></button>
            <button className={camera === 'follow' ? 'choice-card active' : 'choice-card'} onClick={() => setCamera('follow')}><span className="choice-glyph behind-bike">◈</span><span><b>Wide chase</b><small>More streets in view</small></span><i>{camera === 'follow' ? '●' : '○'}</i></button>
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
      <header className="topbar">
        <button className="back-to-title" onClick={() => { setStarted(false); setPaused(false); }} aria-label="Back to ride setup">← <span>YATRA</span></button>
        <div className="location"><span className="live-dot" /> <span>{destination.name.toUpperCase()}</span><b>·</b><span>{city.name.toUpperCase()}</span></div>
        <div className="game-actions">
          {immersiveRide && <select className="game-action landmark-select" aria-label="Choose Kathmandu landmark" value={destinationId} onChange={(e) => setDestination(e.target.value)}>
            {cityDestinations.map((place) => <option key={place.id} value={place.id}>{place.name}</option>)}
          </select>}
          {immersiveRide && <button className="game-action" onClick={() => setCamera(camera === 'follow' ? 'first' : 'follow')}>View</button>}
          <button className="icon-button pause-button" onClick={() => setPaused(!paused)} aria-label={paused ? 'Resume' : 'Pause'}>{immersiveRide ? paused ? 'Resume' : 'Pause' : paused ? '▶' : 'Ⅱ'}</button>
        </div>
      </header>
      {!immersiveRide && <section className="left-rail real-navigation" aria-label="Road navigation">
        <div className="status-card"><span className="eyebrow">FREE RIDE · {city.name.toUpperCase()}</span><strong>{destination.name}</strong><span className="subtle">{routeStatus === 'ready' ? `${formatDistance(routeDistance)} route guide` : routeStatus === 'loading' ? 'Route guide loading…' : 'Explore the real map'}</span><span className="progress-label">{speed} KM/H <b>{routeStatus === 'ready' ? 'ROUTE GUIDE' : 'FREE RIDE'}</b></span></div>
        <div className="map-destination-list"><span className="map-label">{city.name.toUpperCase()} · DESTINATIONS</span>{cityDestinations.map((place) => <button key={place.id} className={destinationId === place.id ? 'map-destination active' : 'map-destination'} onClick={() => setDestination(place.id)}>{place.name}<span>↗</span></button>)}</div>
      </section>}
      {!immersiveRide && <section className="ride-hud" aria-live="polite">
        <div className="speedometer"><div className="speed-value">{speed}<small>KM/H</small></div><div className="speed-arc"><i style={{ transform: `rotate(${-125 + Math.min(speed / 80, 1) * 250}deg)` }} /></div></div>
        <div className="vehicle-name"><span className="vehicle-icon">◈</span><span><b>ROAD MOTORCYCLE</b><small>REAL-SCALE 3D MODEL</small></span></div>
      </section>}
      {!immersiveRide && <div className="bottom-bar">
        <div className="desktop-hints"><span><kbd>W</kbd> <small>THROTTLE</small></span><span><kbd>A</kbd><kbd>D</kbd> <small>STEER</small></span><span><kbd>SHIFT</kbd> <small>BOOST</small></span><span><kbd>SPACE</kbd> <small>BRAKE</small></span></div>
        <div className="mode-switch"><button className="selected" onClick={() => setStarted(false)}><span>↶</span> Setup</button></div>
        <button className="camera-switch" onClick={() => setCamera(camera === 'follow' ? 'first' : 'follow')}><span>◎</span><span><small>CHASE CAMERA</small><b>{camera === 'follow' ? 'Wide view' : 'Street view'}</b></span></button>
      </div>}
      {immersiveRide && <>
        <section className="world-help" aria-label="Driving controls" style={{ top: '18px', bottom: 'auto', width: 'auto', padding: '9px 16px', fontSize: '11px', background: 'rgba(20,19,18,.72)', zIndex: 4 }}>
          <span><b>W</b> throttle · <b>S</b> slow/reverse · <b>A</b><b>D</b> steer · <b>Shift</b> boost · <b>Space</b> brake · <b>F</b> wheelie · <b>C</b> camera</span>
        </section>
        <section className="world-location-card">
          <div className="world-minimap" aria-hidden="true">
            <svg viewBox="-170 -170 340 340" role="presentation">
              <path d="M-170 -170h340v340h-340z" className="map-fill" />
              <g transform={`rotate(${-heading})`}>
                <path d={minimapRoads} fill="none" stroke="#b8ab90" strokeWidth={3.2} strokeLinecap="round" />
              </g>
            </svg>
            <span className="world-map-player" style={{ left: 'calc(50% - 8px)', top: 'calc(50% - 10px)', fontSize: '16px' }}>▲</span>
            <span style={{ position: 'absolute', top: '5px', left: '50%', transform: 'translateX(-50%)', color: '#f1b86b', fontSize: '10px', fontWeight: 700 }}>▲</span>
          </div>
          <div>
            <span className="world-eyebrow">KATHMANDU VALLEY · LIVE MAP</span>
            <h2>{destination.name}</h2>
            <p>{destination.subtitle} · {formatDistance(distanceToDestination)} away</p>
          </div>
        </section>
        <div className="world-attribution">© OpenStreetMap contributors · ODbL</div>
      </>}
      <div className="mobile-controls" aria-label="Touch driving controls">
        <div className="steer-controls"><ControlButton label="Steer left" action="left">‹</ControlButton><ControlButton label="Steer right" action="right">›</ControlButton></div>
        <div className="drive-controls"><ControlButton label="Brake" action="brake">−</ControlButton><ControlButton label="Boost" action="boost">⇧</ControlButton><ControlButton label="Wheelie" action="wheelie">↑</ControlButton><ControlButton label="Throttle" action="forward">＋</ControlButton></div>
      </div>
      {paused && <div className="pause-overlay"><div className="pause-panel"><span className="eyebrow">YATRA {city.name.toUpperCase()}</span><h1>Take a breath.</h1><p>Your road journey is waiting.</p><button className="resume-button" onClick={() => setPaused(false)}>Continue riding <span>→</span></button><button className="text-button" onClick={() => setStarted(false)}>Choose another destination</button></div></div>}
      <div className="build-tag"><span /> KATHMANDU VALLEY MAP <b>·</b> {destination.name.toUpperCase()}</div>
    </>}
        {immersiveRide && <div className="hud-overlay">
      <div className="compass-rose" style={{ position: 'fixed', left: '22px', top: '22px', zIndex: 4, width: '112px', height: '112px', borderRadius: '50%', background: 'rgba(20,28,28,.78)', border: '2px solid rgba(226,182,130,.55)', boxShadow: '0 6px 24px rgba(0,0,0,.3)' }} aria-label="Compass heading">
        <div style={{ position: 'absolute', inset: 0, transform: `rotate(${-heading}deg)`, transition: 'transform 0.15s linear' }}>
          <div className="label n" style={{ top: '6px', left: '50%', right: 'auto', bottom: 'auto', transform: `translateX(-50%) rotate(${heading}deg)`, background: 'none', color: '#f0b56c', fontWeight: 800 }}>N</div>
          <div className="label e" style={{ top: '50%', right: '8px', left: 'auto', bottom: 'auto', transform: `translateY(-50%) rotate(${heading}deg)`, background: 'none' }}>E</div>
          <div className="label s" style={{ bottom: '6px', left: '50%', top: 'auto', right: 'auto', transform: `translateX(-50%) rotate(${heading}deg)`, background: 'none' }}>S</div>
          <div className="label w" style={{ left: '8px', top: '50%', right: 'auto', bottom: 'auto', transform: `translateY(-50%) rotate(${heading}deg)`, background: 'none' }}>W</div>
        </div>
        <div style={{ position: 'absolute', left: '50%', top: '50%', width: 0, height: 0, borderLeft: '6px solid transparent', borderRight: '6px solid transparent', borderBottom: '12px solid #f0b56c', transform: 'translate(-50%, -50%)' }} />
      </div>
      <div className="direction-badge" style={{ position: 'fixed', left: '22px', top: '142px', right: 'auto', zIndex: 4, background: 'rgba(20,28,28,.82)', padding: '5px 12px', fontSize: '11px', fontWeight: 700, letterSpacing: '.08em', color: '#f3e6cf' }}>
        {dirToLabel(heading)} · {Math.round(heading)}°
      </div>
      <div className="eta-badge" style={{ position: 'fixed', left: '22px', top: '174px', bottom: 'auto', zIndex: 4, background: 'rgba(20,28,28,.82)', padding: '5px 12px', fontSize: '11px', color: '#d9e8dc' }}>
        {formatDistance(distanceToDestination)} · ETA {etaMinutes} min
      </div>
      <div className="speedometer-large" style={{ position: 'fixed', right: '24px', bottom: '24px', zIndex: 4, width: '128px', height: '112px' }}>
        <div className="speed-value">{speed}</div>
        <div className="speed-small">KM/H</div>
        <div className="arc"><i style={{ transform: `rotate(${-125 + Math.min(speed / 120, 1) * 250}deg)` }} /></div>
      </div>
    </div>}
</main>;
}
