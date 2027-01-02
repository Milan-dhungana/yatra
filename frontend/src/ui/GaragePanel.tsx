import { useState } from 'react';
import { VEHICLE_CATALOG, type VehicleCategory, type VehicleId } from '../game/vehicles';
import { useGame } from '../game/state';
import { engineSoundChime } from '../game/engineSound';

type Props = { onClose: () => void };

export default function GaragePanel({ onClose }: Props) {
  const [filter, setFilter] = useState<'all' | VehicleCategory>('all');
  const bikeVariant = useGame((s) => s.bikeVariant);
  const unlockedVehicles = useGame((s) => s.unlockedVehicles);
  const vehicleColors = useGame((s) => s.vehicleColors);
  const npr = useGame((s) => s.npr);
  const fuelPct = useGame((s) => s.fuelPct);
  const setBikeVariant = useGame((s) => s.setBikeVariant);
  const unlockVehicle = useGame((s) => s.unlockVehicle);
  const setVehicleColor = useGame((s) => s.setVehicleColor);
  const refuelVehicle = useGame((s) => s.refuelVehicle);

  const visible = VEHICLE_CATALOG.filter((v) => filter === 'all' || v.category === filter);

  const handleAction = (id: VehicleId) => {
    if (unlockedVehicles.includes(id)) {
      setBikeVariant(id);
      engineSoundChime('pickup');
    } else {
      const ok = unlockVehicle(id);
      engineSoundChime(ok ? 'discover' : 'fail');
    }
  };

  return (
    <section className="modal-overlay" role="dialog" aria-modal="true" aria-label="Vehicle Garage" onClick={onClose}>
      <div className="yatra-modal" onClick={(e) => e.stopPropagation()}>
        <header className="yatra-modal-head">
          <div>
            <span className="yatra-modal-kicker">YATRA GARAGE · ग्यारेज</span>
            <h2>Select &amp; Customize Vehicle</h2>
          </div>
          <div className="yatra-modal-meta">
            <span className="npr-pill">NPR {npr.toLocaleString()}</span>
            <button
              className="game-action"
              disabled={fuelPct >= 99 || npr < 200}
              onClick={() => {
                const ok = refuelVehicle(200);
                engineSoundChime(ok ? 'spend' : 'fail');
              }}
            >
              ⛽ Refuel ({Math.round(fuelPct)}%) · NPR 200
            </button>
            <button className="yatra-modal-close" onClick={onClose} aria-label="Close garage">×</button>
          </div>
        </header>

        <div className="yatra-tab-row" role="tablist">
          {([
            ['all', `All (${VEHICLE_CATALOG.length})`],
            ['two_wheeler', 'Motorcycles & Scooters'],
            ['car', 'Cars & SUVs'],
            ['public', 'Public & Taxi'],
          ] as const).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={filter === id} className={filter === id ? 'active' : ''} onClick={() => setFilter(id)}>
              {label}
            </button>
          ))}
        </div>

        <div className="yatra-card-grid">
          {visible.map((v) => {
            const owned = unlockedVehicles.includes(v.id);
            const active = bikeVariant === v.id;
            const canAfford = npr >= v.priceNpr;
            const selectedColor = vehicleColors[v.id] ?? v.paintSwatches[0];
            const topKmh = Math.round(v.boostSpeedMs * 3.6);
            return (
              <article key={v.id} className={active ? 'garage-card active' : 'garage-card'}>
                <div className="garage-card-head">
                  <div>
                    <small>{v.categoryLabel} · {v.nepaliName}</small>
                    <h3>{v.name}</h3>
                  </div>
                  <span className={owned ? 'status-chip owned' : 'status-chip locked'}>
                    {active ? 'Equipped' : owned ? 'Owned' : `NPR ${v.priceNpr.toLocaleString()}`}
                  </span>
                </div>
                <p className="garage-desc">{v.description}</p>
                <div className="garage-specs">
                  <div><span>Top Speed</span><div className="spec-bar"><i style={{ width: `${Math.min(100, (topKmh / 160) * 100)}%` }} /></div><b>{topKmh} km/h</b></div>
                  <div><span>Accel</span><div className="spec-bar"><i style={{ width: `${Math.min(100, (v.accelMs2 / 8) * 100)}%` }} /></div><b>{v.accelMs2.toFixed(1)}</b></div>
                  <div><span>Size</span><b>{v.width.toFixed(1)}×{v.length.toFixed(1)} m</b></div>
                </div>
                <div className="garage-swatches" aria-label={`Paint colors for ${v.name}`}>
                  {v.paintSwatches.map((hex) => (
                    <button
                      key={hex}
                      title={hex}
                      className={selectedColor === hex ? 'swatch active' : 'swatch'}
                      style={{ background: hex }}
                      disabled={!owned}
                      onClick={() => setVehicleColor(v.id, hex)}
                    />
                  ))}
                </div>
                <button
                  className={active ? 'garage-btn active' : owned ? 'garage-btn' : 'garage-btn buy'}
                  disabled={active || (!owned && !canAfford)}
                  onClick={() => handleAction(v.id)}
                >
                  {active ? 'Currently Driving' : owned ? 'Select Vehicle' : canAfford ? `Unlock · NPR ${v.priceNpr.toLocaleString()}` : `Need NPR ${(v.priceNpr - npr).toLocaleString()} more`}
                </button>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
