// Synthesized motorcycle engine (WebAudio, no audio assets).
// Created/resumed on a user gesture (Kick-start button / any key). RPM comes
// from vehiclePhysics.getEngineRpm so the pitch follows the gearbox model.
let ctx: AudioContext | null = null;
let osc: OscillatorNode | null = null;
let osc2: OscillatorNode | null = null;
let intakeOsc: OscillatorNode | null = null;
let intakeGain: GainNode | null = null;
let pulseOsc: OscillatorNode | null = null;
let pulseDepth: GainNode | null = null;
let filter: BiquadFilterNode | null = null;
let gain: GainNode | null = null;
let noiseGain: GainNode | null = null;
let master: GainNode | null = null;
let muted = false;
type Bed = { panner: PannerNode; gain: GainNode; filter: BiquadFilterNode };
let brakeGain: GainNode | null = null;
let trafficBed: Bed | null = null;
let crowdBed: Bed | null = null;
let rainGain: GainNode | null = null;
let listenerForward = { x: 0, z: -1 };
let listenerPosition = { x: 0, z: 0 };
let lastAmbientUpdate = 0;
let nextHorn = 6;
let nextBell = 12;
let nextDog = 4;
let nextBird = 1;
let nextCrowdTalk = 7;
let activeSpeech: SpeechSynthesisUtterance | null = null;
let activeSpeechKind: 'ambient' | 'dialogue' | null = null;

type Point = { x: number; z: number };
const CROWD_BARKS = [
  'Namaste! Fresh momo and hot chiya!',
  'Come have a look, dai! Handmade souvenirs!',
  'Taxi, taxi! Going around Durbar Square?',
  'Fresh vegetables, just brought in today!',
  'Welcome to Basantapur! Take your time.',
];

function speakLine(text: string, kind: 'ambient' | 'dialogue', volume: number) {
  if (muted || typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') return false;
  const synth = window.speechSynthesis;
  if (kind === 'dialogue' && activeSpeechKind === 'ambient') {
    synth.cancel();
    activeSpeech = null;
    activeSpeechKind = null;
  }
  if (activeSpeechKind !== null) return false;

  const utterance = new SpeechSynthesisUtterance(text);
  const voices = synth.getVoices();
  utterance.voice =
    voices.find((voice) => /^(en-NP|en-IN)/i.test(voice.lang)) ??
    voices.find((voice) => /^(en-GB|en-US)/i.test(voice.lang)) ??
    null;
  utterance.lang = utterance.voice?.lang ?? 'en-IN';
  utterance.rate = kind === 'ambient' ? 0.94 : 0.98;
  utterance.pitch = kind === 'ambient' ? 0.92 : 1;
  utterance.volume = Math.max(0, Math.min(1, volume));
  activeSpeech = utterance;
  activeSpeechKind = kind;
  const clearSpeech = () => {
    if (activeSpeech !== utterance) return;
    activeSpeech = null;
    activeSpeechKind = null;
  };
  utterance.onend = clearSpeech;
  utterance.onerror = clearSpeech;
  synth.speak(utterance);
  return true;
}

function stopAmbientSpeech() {
  if (activeSpeechKind !== 'ambient' || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  activeSpeech = null;
  activeSpeechKind = null;
}

function setPan(panner: PannerNode, x: number, z: number) {
  if (!ctx) return;
  // Sync WebAudio listener position and orientation (approximates Three.js AudioListener for HRTF panning).
  const rx = x - listenerPosition.x;
  const rz = z - listenerPosition.z;
  // Rotate world delta into camera-heading space so passing horns/bells pan authentically left/right.
  const fx = listenerForward.x, fz = listenerForward.z;
  const rightX = -fz, rightZ = fx;
  const localX = rx * rightX + rz * rightZ;
  const localZ = -(rx * fx + rz * fz);
  if (panner.positionX) {
    panner.positionX.setTargetAtTime(localX, ctx.currentTime, 0.1);
    panner.positionY.setTargetAtTime(0, ctx.currentTime, 0.1);
    panner.positionZ.setTargetAtTime(localZ, ctx.currentTime, 0.1);
  } else panner.setPosition(localX, 0, localZ);
}

function makePanner() {
  const panner = ctx!.createPanner();
  panner.panningModel = 'HRTF'; panner.distanceModel = 'inverse';
  panner.refDistance = 2; panner.maxDistance = 90; panner.rolloffFactor = 1.1;
  return panner;
}

function makeNoiseBed(low: number, high: number): Bed {
  const panner = makePanner();
  const filter = ctx!.createBiquadFilter(); filter.type = 'bandpass'; filter.frequency.value = (low + high) / 2; filter.Q.value = 0.55;
  const g = ctx!.createGain(); g.gain.value = 0;
  const noise = ctx!.createBufferSource();
  const buffer = ctx!.createBuffer(1, Math.floor(ctx!.sampleRate * 1.25), ctx!.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  noise.buffer = buffer; noise.loop = true;
  noise.connect(filter); filter.connect(g); g.connect(panner); panner.connect(master!); noise.start();
  return { panner, gain: g, filter };
}

export function setEngineMuted(value: boolean) {
  muted = value;
  if (master && ctx) master.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.05);
  if (muted && typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
    activeSpeech = null;
    activeSpeechKind = null;
  }
}

export function engineSoundStart() {
  if (ctx) { void ctx.resume(); return; }
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = muted ? 0 : 1; master.connect(ctx.destination);
  filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 420;
  gain = ctx.createGain();
  gain.gain.value = muted ? 0 : 0.14;
  osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.value = 55;
  osc2 = ctx.createOscillator();
  osc2.type = 'square';
  osc2.frequency.value = 28;
  const g2 = ctx.createGain();
  g2.gain.value = 0.5;
  osc.connect(filter); osc2.connect(g2); g2.connect(filter);
  filter.connect(gain); gain.connect(master);
  osc.start(); osc2.start();
  // A low firing pulse gives the bike an uneven single-cylinder idle.
  // It speeds up with RPM while the saw and square layers add exhaust body.
  pulseOsc = ctx.createOscillator();
  pulseOsc.type = 'square'; pulseOsc.frequency.value = 12;
  pulseDepth = ctx.createGain(); pulseDepth.gain.value = 0.018;
  pulseOsc.connect(pulseDepth); pulseDepth.connect(gain.gain); pulseOsc.start();
  // Boost adds a restrained intake whine, so it sounds different from normal
  // throttle without changing the surrounding traffic and street ambience.
  intakeOsc = ctx.createOscillator(); intakeOsc.type = 'sine'; intakeOsc.frequency.value = 360;
  const intakeFilter = ctx.createBiquadFilter(); intakeFilter.type = 'bandpass'; intakeFilter.frequency.value = 1100; intakeFilter.Q.value = 0.7;
  intakeGain = ctx.createGain(); intakeGain.gain.value = 0;
  intakeOsc.connect(intakeFilter); intakeFilter.connect(intakeGain); intakeGain.connect(master); intakeOsc.start();
  // Air/road noise loop, gain follows speed.
  const len = ctx.sampleRate * 1.5;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const noise = ctx.createBufferSource();
  noise.buffer = buf; noise.loop = true;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.6;
  noiseGain = ctx.createGain(); noiseGain.gain.value = 0;
  noise.connect(bp); bp.connect(noiseGain); noiseGain.connect(master);
  noise.start();
  // Tyre scrub / brake sound band
  const brakeNoise = ctx.createBufferSource();
  brakeNoise.buffer = buf; brakeNoise.loop = true;
  const brakeFilter = ctx.createBiquadFilter();
  brakeFilter.type = 'bandpass'; brakeFilter.frequency.value = 1450; brakeFilter.Q.value = 3.2;
  brakeGain = ctx.createGain(); brakeGain.gain.value = 0;
  brakeNoise.connect(brakeFilter); brakeFilter.connect(brakeGain); brakeGain.connect(master);
  brakeNoise.start();
  trafficBed = makeNoiseBed(95, 420);
  crowdBed = makeNoiseBed(450, 1450);
  // Subtle monsoon rain ambience bed (enabled when weather === 'rain')
  const rainNoise = ctx.createBufferSource();
  rainNoise.buffer = buf; rainNoise.loop = true;
  const rainFilter = ctx.createBiquadFilter();
  rainFilter.type = 'bandpass'; rainFilter.frequency.value = 1800; rainFilter.Q.value = 0.4;
  rainGain = ctx.createGain(); rainGain.gain.value = 0;
  rainNoise.connect(rainFilter); rainFilter.connect(rainGain); rainGain.connect(master);
  rainNoise.start();
  lastAmbientUpdate = 0;
  nextHorn = 5; nextBell = 11; nextDog = 3; nextBird = 1; nextCrowdTalk = 7;
}

export function engineSoundUpdate(
  rpm: number,
  throttle: number,
  speedMs: number,
  running: boolean,
  boost = false,
  braking = false,
  profile: 'bike' | 'car' | 'bus' = 'bike',
) {
  if (!ctx || !osc || !osc2 || !filter) return;
  const t = ctx.currentTime;
  const pitchMul = profile === 'bus' ? 0.56 : profile === 'car' ? 0.78 : 1.0;
  const f = (38 + (rpm / 8000) * 150) * pitchMul;
  osc.frequency.setTargetAtTime(running ? f : 30 * pitchMul, t, 0.06);
  osc2.frequency.setTargetAtTime(f / (profile === 'bus' ? 1.5 : 2), t, 0.06);
  const pulseBase = profile === 'bike' ? Math.max(7, rpm / 120) : profile === 'bus' ? Math.max(5, rpm / 190) : 0.1;
  if (pulseOsc) pulseOsc.frequency.setTargetAtTime(running ? pulseBase : 0.1, t, 0.08);
  if (intakeOsc) intakeOsc.frequency.setTargetAtTime((220 + rpm * 0.18 + Math.abs(speedMs) * 10) * pitchMul, t, 0.08);
  const cutoffBase = profile === 'bus' ? 210 : profile === 'car' ? 260 : 300;
  filter.frequency.setTargetAtTime(cutoffBase + (rpm / 8000) * 1400 * pitchMul + Math.abs(throttle) * 480, t, 0.08);
  if (gain && !muted) gain.gain.setTargetAtTime(running ? 0.1 + Math.abs(throttle) * 0.09 : 0.05, t, 0.1);
  if (intakeGain) intakeGain.gain.setTargetAtTime(running && boost ? 0.035 + Math.abs(throttle) * 0.025 : 0, t, 0.12);
  if (noiseGain) noiseGain.gain.setTargetAtTime(running ? Math.min(0.12, Math.abs(speedMs) * 0.004) : 0, t, 0.15);
  if (brakeGain) {
    const scrub = running && braking && Math.abs(speedMs) > 3.5 && !muted ? Math.min(0.06, Math.abs(speedMs) * 0.0042) : 0;
    brakeGain.gain.setTargetAtTime(scrub, t, 0.06);
  }
}

export function engineSoundSetListener(forwardX: number, forwardZ: number, playerX = 0, playerZ = 0) {
  const len = Math.hypot(forwardX, forwardZ) || 1;
  listenerForward = { x: forwardX / len, z: forwardZ / len };
  listenerPosition = { x: playerX, z: playerZ };
}

export function engineSoundHorn() {
  if (!ctx || !master || muted) return;
  const t = ctx.currentTime;
  for (const freq of [390, 495]) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.09, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 1600;
    o.connect(lp); lp.connect(g); g.connect(master);
    o.start(t); o.stop(t + 0.38);
  }
}

export function engineSoundRain(intensity: number) {
  if (!ctx || !rainGain) return;
  const target = muted ? 0 : Math.max(0, Math.min(1, intensity)) * 0.085;
  rainGain.gain.setTargetAtTime(target, ctx.currentTime, 0.35);
}

export function engineSoundChime(kind: 'pickup' | 'dropoff' | 'fail' | 'thud' | 'tea' | 'discover' | 'pray' | 'spend') {
  if (!ctx || muted) return;
  const t = ctx.currentTime;
  const tone = (freq: number, at: number, dur: number, type: OscillatorType = 'sine', vol = 0.18) => {
    const o = ctx!.createOscillator(); const g = ctx!.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t + at); g.gain.exponentialRampToValueAtTime(0.001, t + at + dur);
    o.connect(g); g.connect(master ?? ctx!.destination); o.start(t + at); o.stop(t + at + dur);
  };
  if (kind === 'pickup') { tone(660, 0, 0.12); tone(880, 0.1, 0.18); }
  else if (kind === 'dropoff') { tone(523, 0, 0.12); tone(659, 0.09, 0.12); tone(784, 0.18, 0.25); }
  else if (kind === 'fail') { tone(220, 0, 0.25, 'triangle'); tone(165, 0.15, 0.3, 'triangle'); }
  else if (kind === 'discover') { tone(587, 0, 0.16); tone(784, 0.1, 0.18); tone(1047, 0.2, 0.35); }
  else if (kind === 'tea') { tone(523, 0, 0.2, 'triangle', 0.12); tone(659, 0.14, 0.28, 'triangle', 0.11); }
  else if (kind === 'pray') { tone(396, 0, 1.1, 'sine', 0.14); tone(594, 0.08, 1.3, 'sine', 0.09); tone(792, 0.14, 1.5, 'sine', 0.06); }
  else if (kind === 'spend') { tone(740, 0, 0.08, 'sine', 0.1); tone(988, 0.06, 0.14, 'sine', 0.1); }
  else tone(70, 0, 0.14, 'sine', 0.3); // thud
}

export function engineSoundDialogue() {
  if (!ctx || muted) return;
  const t = ctx.currentTime;
  const notes = [392, 494, 587];
  notes.forEach((freq, i) => {
    const osc = ctx!.createOscillator();
    const gain = ctx!.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t + i * 0.09);
    gain.gain.setValueAtTime(0.001, t + i * 0.09);
    gain.gain.exponentialRampToValueAtTime(0.055, t + i * 0.09 + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, t + i * 0.09 + 0.34);
    osc.connect(gain); gain.connect(master ?? ctx!.destination);
    osc.start(t + i * 0.09); osc.stop(t + i * 0.09 + 0.36);
  });
}

export function engineSoundSpeakDialogue(text: string) {
  speakLine(text, 'dialogue', 0.82);
}

export function engineSoundShopBell(playerX: number, playerZ: number) {
  if (!ctx || muted) return;
  oneShot([880, 1320, 1760], playerX, playerZ, 0.9, 'sine', 0.045);
}

function nearest(points: Point[], x: number, z: number): { point: Point; distance: number } | null {
  let best: Point | null = null, distance = Infinity;
  for (const point of points) {
    if (point.x > 1e8 || point.z > 1e8) continue;
    const d = Math.hypot(point.x - x, point.z - z);
    if (d < distance) { best = point; distance = d; }
  }
  return best ? { point: best, distance } : null;
}

function oneShot(freqs: number[], x: number, z: number, duration: number, type: OscillatorType = 'sine', volume = 0.07) {
  if (!ctx || !master || muted) return;
  const panner = makePanner(); setPan(panner, x, z); panner.connect(master);
  const t = ctx.currentTime;
  for (const [i, frequency] of freqs.entries()) {
    const osc = ctx.createOscillator(), env = ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(frequency, t);
    if (duration > 0.22 && type === 'sine') osc.frequency.exponentialRampToValueAtTime(Math.max(80, frequency * 0.78), t + duration);
    env.gain.setValueAtTime(volume / Math.max(1, freqs.length), t);
    env.gain.exponentialRampToValueAtTime(0.001, t + duration * (1 + i * 0.02));
    osc.connect(env); env.connect(panner); osc.start(t); osc.stop(t + duration + 0.03);
  }
  setTimeout(() => { panner.disconnect(); }, (duration + 0.1) * 1000);
}

/** Update low-cost, reusable positional ambience at a capped 8 Hz. */
export function engineSoundAmbientUpdate(
  playerX: number, playerZ: number, traffic: Point[], walkers: Point[], dogs: Point[], birds: Point[], temple: Point, elapsed: number, active: boolean,
) {
  if (!ctx || !trafficBed || !crowdBed || elapsed - lastAmbientUpdate < 0.12) return;
  lastAmbientUpdate = elapsed;
  const now = ctx.currentTime;
  const car = nearest(traffic, playerX, playerZ), pedestrian = nearest(walkers, playerX, playerZ);
  const dog = nearest(dogs, playerX, playerZ), bird = nearest(birds, playerX, playerZ);
  const bellDistance = Math.hypot(temple.x - playerX, temple.z - playerZ);

  if (car) {
    setPan(trafficBed.panner, car.point.x, car.point.z);
    trafficBed.filter.frequency.setTargetAtTime(170 + Math.max(0, 75 - car.distance) * 3, now, 0.2);
    trafficBed.gain.gain.setTargetAtTime(active ? Math.max(0, 0.055 * (1 - car.distance / 85)) : 0, now, 0.3);
  } else trafficBed.gain.gain.setTargetAtTime(0, now, 0.25);
  if (pedestrian) {
    setPan(crowdBed.panner, pedestrian.point.x, pedestrian.point.z);
    crowdBed.filter.frequency.setTargetAtTime(570 + Math.sin(elapsed * 2.2) * 110, now, 0.3);
    crowdBed.gain.gain.setTargetAtTime(active ? Math.max(0, 0.026 * (1 - pedestrian.distance / 55)) : 0, now, 0.35);
  } else crowdBed.gain.gain.setTargetAtTime(0, now, 0.25);
  if (!active) {
    stopAmbientSpeech();
    return;
  }

  if (pedestrian && pedestrian.distance < 32 && elapsed > nextCrowdTalk) {
    const line = CROWD_BARKS[Math.floor(Math.random() * CROWD_BARKS.length)];
    const volume = 0.08 + 0.12 * (1 - pedestrian.distance / 32);
    speakLine(line, 'ambient', volume);
    nextCrowdTalk = elapsed + 16 + Math.random() * 12;
  }

  if (car && car.distance < 58 && elapsed > nextHorn) {
    nextHorn = elapsed + 9 + Math.random() * 15;
    oneShot([440, 554], car.point.x, car.point.z, 0.34, 'sawtooth', 0.085);
  }
  if (bellDistance < 90 && elapsed > nextBell) {
    nextBell = elapsed + 16 + Math.random() * 17;
    oneShot([523, 785, 1047, 1318], temple.x, temple.z, 2.4, 'sine', 0.09);
  }
  if (dog && dog.distance < 42 && elapsed > nextDog) {
    nextDog = elapsed + 9 + Math.random() * 13;
    oneShot([210, 145, 225], dog.point.x, dog.point.z, 0.24, 'triangle', 0.11);
  }
  if (bird && bird.distance < 28 && elapsed > nextBird) {
    nextBird = elapsed + 1.5 + Math.random() * 3.2;
    oneShot([1760 + Math.random() * 450, 2260 + Math.random() * 500], bird.point.x, bird.point.z, 0.16, 'sine', 0.035);
  }
}
