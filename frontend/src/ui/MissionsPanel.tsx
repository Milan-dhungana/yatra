import { useState } from 'react';
import { MISSION_CATALOG, MISSION_KIND_META, MISSION_PLACES, type MissionKind } from '../game/missions';
import { useGame } from '../game/state';
import { WEATHER_CONFIG } from '../game/WeatherEffects';
import { engineSoundChime } from '../game/engineSound';

type Props = {
  onClose: () => void;
  onMissionStarted: () => void;
};

export default function MissionsPanel({ onClose, onMissionStarted }: Props) {
  const [tab, setTab] = useState<'available' | 'history'>('available');
  const [kindFilter, setKindFilter] = useState<'all' | MissionKind>('all');
  const activeMissionId = useGame((s) => s.activeMissionId);
  const deliveryPhase = useGame((s) => s.deliveryPhase);
  const missionHistory = useGame((s) => s.missionHistory);
  const npr = useGame((s) => s.npr);
  const weather = useGame((s) => s.weather);
  const timeOfDay = useGame((s) => s.timeOfDay);
  const startMission = useGame((s) => s.startMission);
  const setDeliveryIdle = useGame((s) => s.setDeliveryIdle);

  const weatherMult = WEATHER_CONFIG[weather].bonusMultiplier;
  const nightMult = timeOfDay === 'dusk' || timeOfDay === 'night' ? 1.18 : 1.0;
  const totalMult = weatherMult * nightMult;

  const visible = MISSION_CATALOG.filter((m) => kindFilter === 'all' || m.kind === kindFilter);

  return (
    <section className="modal-overlay" role="dialog" aria-modal="true" aria-label="Missions" onClick={onClose}>
      <div className="yatra-modal" onClick={(e) => e.stopPropagation()}>
        <header className="yatra-modal-head">
          <div>
            <span className="yatra-modal-kicker">KATHMANDU DISPATCH · मिसन</span>
            <h2>Missions &amp; Jobs</h2>
          </div>
          <div className="yatra-modal-meta">
            <span className="npr-pill">NPR {npr.toLocaleString()}</span>
            {totalMult > 1.01 && <span className="bonus-pill">Bonus ×{totalMult.toFixed(2)}</span>}
            {deliveryPhase !== 'idle' && (
              <button className="game-action" onClick={() => setDeliveryIdle()}>Cancel Active</button>
            )}
            <button className="yatra-modal-close" onClick={onClose} aria-label="Close missions">×</button>
          </div>
        </header>

        <div className="yatra-tab-row" role="tablist">
          <button role="tab" aria-selected={tab === 'available'} className={tab === 'available' ? 'active' : ''} onClick={() => setTab('available')}>
            Available ({MISSION_CATALOG.length})
          </button>
          <button role="tab" aria-selected={tab === 'history'} className={tab === 'history' ? 'active' : ''} onClick={() => setTab('history')}>
            History ({missionHistory.length})
          </button>
        </div>

        {tab === 'available' ? (
          <>
            <div className="mission-kind-pills">
              <button className={kindFilter === 'all' ? 'active' : ''} onClick={() => setKindFilter('all')}>All</button>
              {(Object.keys(MISSION_KIND_META) as MissionKind[]).map((k) => (
                <button key={k} className={kindFilter === k ? 'active' : ''} onClick={() => setKindFilter(k)}>
                  {MISSION_KIND_META[k].icon} {MISSION_KIND_META[k].label}
                </button>
              ))}
            </div>
            <div className="yatra-card-grid">
              {visible.map((m) => {
                const meta = MISSION_KIND_META[m.kind];
                const from = MISSION_PLACES[m.from]?.name ?? m.from;
                const to = MISSION_PLACES[m.to]?.name ?? m.to;
                const isActive = deliveryPhase !== 'idle' && activeMissionId === m.id;
                const payout = Math.round(m.rewardNpr * totalMult);
                return (
                  <article key={m.id} className={isActive ? 'garage-card active' : 'garage-card'}>
                    <div className="garage-card-head">
                      <div>
                        <small style={{ color: meta.color }}>{meta.icon} {meta.label}</small>
                        <h3>{m.title}</h3>
                      </div>
                      <span className="status-chip owned">NPR {payout}</span>
                    </div>
                    <p className="garage-desc">{m.description}</p>
                    <div className="mission-route-info">
                      <span><b>From:</b> {from}</span>
                      <span><b>To:</b> {to}</span>
                      <span><b>Time limit:</b> {Math.floor(m.timeLimitSec / 60)}:{String(m.timeLimitSec % 60).padStart(2, '0')} · +{m.xp} XP</span>
                    </div>
                    <button
                      className={isActive ? 'garage-btn active' : 'garage-btn buy'}
                      onClick={() => {
                        startMission(m.id);
                        engineSoundChime('pickup');
                        onMissionStarted();
                      }}
                    >
                      {isActive ? 'In Progress' : 'Start Mission →'}
                    </button>
                  </article>
                );
              })}
            </div>
          </>
        ) : (
          <div className="mission-history-list">
            {missionHistory.length === 0 ? (
              <p className="map-empty">No completed missions yet. Pick a job from Available to earn virtual NPR!</p>
            ) : (
              missionHistory.map((h, i) => (
                <div key={`${h.missionId}-${i}`} className="history-row">
                  <span>{MISSION_KIND_META[h.kind]?.icon ?? '✓'} <b>{h.title}</b> <small>· {h.completedAt}</small></span>
                  <span className="history-reward">+NPR {h.rewardNpr} · +{h.xp} XP</span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </section>
  );
}
