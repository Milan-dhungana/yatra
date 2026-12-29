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

// ETA in minutes (placeholder - would calculate from speed/distance)
const etaMinutes = 30;

export default function App() {
  const [started, setStarted] = useState(true);
  const [mapReady, setMapReady] = useState(false);
  const camera = useGame((s) => s.camera);
  const timeOfDay = useGame((s) => s.timeOfDay);
  const destinationId = useGame((s) => s.destinationId);
  const cityId = useGame((s) => s.cityId);
  const paused = useGame((s) => s.paused);
  const speed = useGame((s) => s.speed);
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
        <section className="world-help" aria-label="Driving controls"><span><b>W</b> to go, <b>Shift</b> for faster, <b>A</b> and <b>D</b> to steer. <b>S</b> slows. <b>Space</b> brakes hard.</span><span>Hold <b>S</b> to roll back</span></section>
        <section className="world-location-card"><div className="world-minimap" aria-hidden="true"><span className="world-map-north">N</span><span className="world-map-player">▲</span><svg viewBox="0 0 220 220" role="presentation"><path d="M0 0h220v220H0z" className="map-fill"/><path d="M24 8 77 72 90 106 52 155 12 202 M81 0 102 50 132 77 151 115 209 147 M150 0 136 45 165 75 176 125 154 220 M4 96 68 93 100 115 145 109 217 93 M0 171 49 153 107 164 154 146 220 171 M68 8 84 49 62 82 M113 198 115 167 136 144" className="map-roads"/><path d="M27 38 58 31 68 50 53 65 35 61z M79 112 97 105 102 122 88 137 73 129z M169 29 193 32 198 54 177 62 163 48z M29 177 49 166 64 180 60 198 39 205z" className="map-buildings"/></svg></div><div><span className="world-eyebrow">WHERE TO?</span><h2>{destination.name}</h2><p>{destination.subtitle} · Kathmandu Valley</p></div></section>
        <div className="world-speed" aria-live="polite"><strong>{speed}</strong><span><b>N</b>km/h</span></div>
        <div className="world-attribution">© OpenStreetMap contributors · Maptoolkit · ODbL</div>
      </>}
      <div className="mobile-controls" aria-label="Touch driving controls">
        <div className="steer-controls"><ControlButton label="Steer left" action="left">‹</ControlButton><ControlButton label="Steer right" action="right">›</ControlButton></div>
        <div className="drive-controls"><ControlButton label="Brake" action="brake">−</ControlButton><ControlButton label="Boost" action="boost">⇧</ControlButton><ControlButton label="Wheelie" action="wheelie">↑</ControlButton><ControlButton label="Throttle" action="forward">＋</ControlButton></div>
      </div>
      {paused && <div className="pause-overlay"><div className="pause-panel"><span className="eyebrow">YATRA {city.name.toUpperCase()}</span><h1>Take a breath.</h1><p>Your road journey is waiting.</p><button className="resume-button" onClick={() => setPaused(false)}>Continue riding <span>→</span></button><button className="text-button" onClick={() => setStarted(false)}>Choose another destination</button></div></div>}
      <div className="build-tag"><span /> KATHMANDU VALLEY MAP <b>·</b> {destination.name.toUpperCase()}</div>
    </>}
        {immersiveRide && <div className="hud-overlay">
      <div className="compass-rose" style={{ position: 'fixed', left: '20px', top: '20px', zIndex: '3' }} aria-label="Direction">
        <div className="label n">N</div><div className="label e">E</div><div className="label s">S</div><div className="label w">W</div>
        <div style={{ transform: `rotate(${-speed * 5}deg)` }} className="rose"></div>
      </div>
      <div className="speedometer-large" style={{ position: 'fixed', right: '20px', bottom: '20px', zIndex: '3' }}>
        <div className="speed-value">{speed}</div>
        <div className="speed-small">KM/H</div>
        <div className="arc"><i style={{ transform: `rotate(${-125 + Math.min(speed / 80, 1) * 250}deg)` }} /></div>
      </div>
      <div className="direction-badge" style={{ position: 'fixed', right: '80px', top: '20px', zIndex: '3' }}>{dirToLabel(speed > 0 ? speed * 5 : 0)}</div>
      <div className="eta-badge">ETA {etaMinutes} min</div>
    </div>}
</main>;
}
