'use strict';

// ---------- config ----------
const VERSION = '2.1';
const BANKS = [
  { label: 'DRUMS', color: '#4fd0ff', sounds: [
    { name: 'KICK', file: 'samples/kick.wav' },
    { name: 'SNARE', file: 'samples/snare.wav' },
    { name: 'CLAP', file: 'samples/clap.wav' },
    { name: 'HI-HAT', file: 'samples/hihat.wav' },
  ] },
  { label: 'PERC', color: '#6dffa8', sounds: [
    { name: 'RIM', synth: 'rim' },
    { name: 'TOM', synth: 'tom' },
    { name: 'SHAKER', synth: 'shaker' },
    { name: 'OPEN HAT', synth: 'openhat' },
  ] },
  { label: 'FX', color: '#ff6fd8', sounds: [
    { name: 'RISER', synth: 'riser' },
    { name: 'LASER', synth: 'laser' },
    { name: 'SIREN', synth: 'siren' },
    { name: 'CRASH', synth: 'crash' },
  ] },
  { label: 'BASS', color: '#ffb547', sounds: [
    { name: '808', synth: 'sub808' },
    { name: 'STAB', synth: 'stab' },
    { name: 'COWBELL', synth: 'cowbell' },
    { name: 'REVERSE', synth: 'revcrash' },
  ] },
];
const SOUNDS = BANKS.flatMap((b) => b.sounds);
const NPADS = 4;

// Roll values in beats (1/1 = one beat).
const DIVS = [
  { label: '1/1', beats: 1 },
  { label: '1/2', beats: 1 / 2 },
  { label: '1/4', beats: 1 / 4 },
  { label: '1/8', beats: 1 / 8 },
  { label: '1/16', beats: 1 / 16 },
];
// send: the dry signal stays and the effect is added (tails ring out on release).
// insert: the effect replaces the dry signal as WET goes up.
const FX_TYPES = [
  { id: 'echo', name: 'ECHO', mode: 'send', x: 'FEEDBACK' },
  { id: 'reverb', name: 'REVERB', mode: 'send', x: 'SIZE' },
  { id: 'flanger', name: 'FLANGER', mode: 'send', x: 'DEPTH' },
  { id: 'trans', name: 'TRANS', mode: 'insert', x: 'GATE' },
  { id: 'crush', name: 'CRUSH', mode: 'insert', x: 'BITS' },
  { id: 'sweep', name: 'SWEEP', mode: 'insert', x: 'RESO' },
];
const FX_BEATS = [
  { label: '1/4', beats: 1 / 4 },
  { label: '1/2', beats: 1 / 2 },
  { label: '3/4', beats: 3 / 4 },
  { label: '1', beats: 1 },
  { label: '2', beats: 2 },
  { label: '4', beats: 4 },
];
const BPM_MIN = 60, BPM_MAX = 200;
const LOOKAHEAD = 0.04;      // seconds scheduled ahead
const TICK_MS = 8;
const NUDGE_RATE = 0.04;     // phase shift per second while nudge is held (4%)
const NUDGE_STEP = 0.005;    // phase shift per nudge tap
const STORE_KEY = 'xpad-v1'; // kept from 1.x so settings carry over
const MAX_FILE = 15 * 1024 * 1024;

// MIDI targets. Keys look like "n0.36" (note 36, channel 1) or "c*.7" (CC 7, any channel).
const MIDI_TARGETS = [
  ...Array.from({ length: NPADS }, (_, i) => ({ id: 'pad' + i, name: 'Pad ' + (i + 1) })),
  ...DIVS.map((d, k) => ({ id: 'roll' + k, name: 'Roll ' + d.label })),
  ...BANKS.map((b, k) => ({ id: 'bank' + k, name: 'Banco ' + 'ABCD'[k] })),
  { id: 'bankNext', name: 'Banco siguiente' },
  { id: 'tap', name: 'TAP' },
  { id: 'fx', name: 'FX on (mientras se pulsa)' },
  { id: 'fxHold', name: 'FX HOLD' },
  { id: 'fxNext', name: 'FX siguiente' },
  { id: 'quant', name: 'QUANTIZE' },
  { id: 'filter', name: 'FILTER (knob/fader)', cont: true },
  { id: 'fxX', name: 'FX X (knob/fader)', cont: true },
  { id: 'fxY', name: 'FX WET (knob/fader)', cont: true },
  { id: 'volume', name: 'VOLUME (knob/fader)', cont: true },
];
const DEFAULT_MAP = {
  'n*.36': 'pad0', 'n*.37': 'pad1', 'n*.38': 'pad2', 'n*.39': 'pad3',
  'n*.40': 'roll0', 'n*.41': 'roll1', 'n*.42': 'roll2', 'n*.43': 'roll3', 'n*.44': 'roll4',
};

// The Mac that runs the bridge. Its .local name stays the same on any wifi.
const HOME_BRIDGE = 'http://admins-MacBook-Pro.local:8770/';

// ---------- state ----------
const state = {
  bpm: 128,
  volume: 0.875,             // 0.875 = 0 dB
  quantize: true,
  autoOffset: 0,             // AUTO BPM phase calibration, set with NUDGE
  linkOffset: 0,             // Traktor LINK phase calibration, set with NUDGE
  clockOffset: 0,            // MIDI clock phase calibration, set with NUDGE
  bank: 0,
  sounds: SOUNDS.map(() => ({ pitch: 0, decay: 1, custom: null })),
  filter: 0,                 // -1 low-pass … 0 off … +1 high-pass
  fx: { type: 'echo', beat: 3, x: 0.5, y: 0.6 },
  midiMap: { ...DEFAULT_MAP },
  bridgeUrl: HOME_BRIDGE,    // where LINK sends the GitHub Pages app
};
loadState();

function loadState() {
  try {
    applyState(JSON.parse(localStorage.getItem(STORE_KEY)));
  } catch (e) { /* storage unavailable */ }
}

// Takes over saved settings, checking every value (also used to restore a backup).
function applyState(s) {
  if (!s || typeof s !== 'object') return;
  if (typeof s.bpm === 'number') state.bpm = clamp(s.bpm, BPM_MIN, BPM_MAX);
  if (typeof s.volume === 'number') state.volume = clamp(s.volume, 0, 1);
  if (typeof s.quantize === 'boolean') state.quantize = s.quantize;
  ['autoOffset', 'linkOffset', 'clockOffset'].forEach((k) => {
    if (typeof s[k] === 'number') state[k] = clamp(s[k], -0.3, 0.3);
  });
  if (typeof s.bridgeUrl === 'string' && /^http:\/\/[^\s/]+\/?$/.test(s.bridgeUrl)) state.bridgeUrl = s.bridgeUrl;
  if (Number.isInteger(s.bank)) state.bank = clamp(s.bank, 0, BANKS.length - 1);
  // 1.x saved four pads as `pads`; they are the first bank now.
  const list = Array.isArray(s.sounds) ? s.sounds : Array.isArray(s.pads) ? s.pads : [];
  list.forEach((p, i) => {
    if (!state.sounds[i] || !p) return;
    if (typeof p.pitch === 'number') state.sounds[i].pitch = clamp(p.pitch, -12, 12);
    if (typeof p.decay === 'number') state.sounds[i].decay = clamp(p.decay, 0, 1);
    if (typeof p.custom === 'string') state.sounds[i].custom = p.custom.slice(0, 80);
  });
  if (typeof s.filter === 'number') state.filter = clamp(s.filter, -1, 1);
  if (s.fx && typeof s.fx === 'object') {
    if (FX_TYPES.some((t) => t.id === s.fx.type)) state.fx.type = s.fx.type;
    if (Number.isInteger(s.fx.beat)) state.fx.beat = clamp(s.fx.beat, 0, FX_BEATS.length - 1);
    if (typeof s.fx.x === 'number') state.fx.x = clamp(s.fx.x, 0, 1);
    if (typeof s.fx.y === 'number') state.fx.y = clamp(s.fx.y, 0, 1);
  }
  if (s.midiMap && typeof s.midiMap === 'object') {
    const ids = new Set(MIDI_TARGETS.map((t) => t.id));
    state.midiMap = {};
    for (const [k, v] of Object.entries(s.midiMap)) {
      if (/^[nc][0-9*]{1,2}\.\d{1,3}$/.test(k) && ids.has(v)) state.midiMap[k] = v;
    }
  }
}

let saveTimer = 0;
function saveState() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 300);
}
function saveNow() {
  clearTimeout(saveTimer);
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
}

function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
const $ = (id) => document.getElementById(id);
const soundIndex = (pad) => state.bank * NPADS + pad;
const padSound = (pad) => state.sounds[soundIndex(pad)];

// ---------- audio graph ----------
// pads -> master -> filter (LP, HP) -> FX (dry + sends) -> bus -> limiter -> out
const AC = window.AudioContext || window.webkitAudioContext;
const ctx = new AC({ latencyHint: 'interactive' });
const master = ctx.createGain();
const lpf = ctx.createBiquadFilter();
const hpf = ctx.createBiquadFilter();
lpf.type = 'lowpass';
hpf.type = 'highpass';
lpf.frequency.value = 20000;
hpf.frequency.value = 10;
const fxIn = ctx.createGain();
const dry = ctx.createGain();
const bus = ctx.createGain();
const limiter = ctx.createDynamicsCompressor();
limiter.threshold.value = -1;
limiter.knee.value = 0;
limiter.ratio.value = 20;
limiter.attack.value = 0.001;
limiter.release.value = 0.08;
master.connect(lpf).connect(hpf).connect(fxIn).connect(dry).connect(bus).connect(limiter).connect(ctx.destination);

function volumeDb(v) { return v <= 0 ? -Infinity : -42 + 48 * v; }
function applyVolume() {
  const db = volumeDb(state.volume);
  master.gain.setTargetAtTime(db === -Infinity ? 0 : Math.pow(10, db / 20), ctx.currentTime, 0.01);
}
applyVolume();

function applyFilter() {
  const v = state.filter, now = ctx.currentTime;
  const lp = v < -0.02 ? 20000 * Math.pow(150 / 20000, -v) : 20000;
  const hp = v > 0.02 ? 20 * Math.pow(6000 / 20, v) : 10;
  const q = 0.8 + 3 * Math.abs(v);
  lpf.frequency.setTargetAtTime(lp, now, 0.015);
  hpf.frequency.setTargetAtTime(hp, now, 0.015);
  lpf.Q.setTargetAtTime(v < -0.02 ? q : 0.7, now, 0.015);
  hpf.Q.setTargetAtTime(v > 0.02 ? q : 0.7, now, 0.015);
}
applyFilter();

// ---------- effects ----------
function makeIR(seconds) {
  const len = Math.ceil(seconds * ctx.sampleRate);
  const b = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
  }
  return b;
}

function crushCurve(bits) {
  const n = 2048, steps = Math.pow(2, bits) / 2, c = new Float32Array(n);
  for (let i = 0; i < n; i++) c[i] = Math.round((i / (n - 1) * 2 - 1) * steps) / steps;
  return c;
}

const effects = {};
FX_TYPES.forEach((t) => {
  const send = ctx.createGain();
  const wet = ctx.createGain();
  send.gain.value = 0;
  wet.gain.value = 0;
  fxIn.connect(send);
  wet.connect(bus);
  effects[t.id] = { send, wet };
});
(() => {
  const e = effects.echo;
  e.delay = ctx.createDelay(6);
  e.fb = ctx.createGain();
  const hp = ctx.createBiquadFilter(), lp = ctx.createBiquadFilter();
  hp.type = 'highpass'; hp.frequency.value = 250;
  lp.type = 'lowpass'; lp.frequency.value = 6000;
  e.send.connect(e.delay);
  e.delay.connect(hp).connect(lp).connect(e.fb).connect(e.delay);
  e.delay.connect(e.wet);
})();
(() => {
  const e = effects.reverb;
  // One convolver per room size: swapping a convolver's buffer is not allowed everywhere.
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass'; hp.frequency.value = 180;
  e.send.connect(hp);
  e.rooms = [1.2, 2.6, 5].map((sec) => {
    const conv = ctx.createConvolver();
    conv.buffer = makeIR(sec);
    const g = ctx.createGain();
    g.gain.value = 0;
    hp.connect(g).connect(conv).connect(e.wet);
    return g;
  });
  e.size = -1;
})();
(() => {
  const e = effects.flanger;
  e.delay = ctx.createDelay(0.05);
  e.delay.delayTime.value = 0.005;
  e.fb = ctx.createGain();
  e.lfo = ctx.createOscillator();
  e.depth = ctx.createGain();
  e.lfo.connect(e.depth).connect(e.delay.delayTime);
  e.lfo.start();
  e.send.connect(e.delay);
  e.delay.connect(e.fb).connect(e.delay);
  e.delay.connect(e.wet);
})();
(() => {
  const e = effects.trans;
  e.gate = ctx.createGain();
  e.send.connect(e.gate).connect(e.wet);
  e.next = null;
})();
(() => {
  const e = effects.crush;
  e.shaper = ctx.createWaveShaper();
  e.bits = 0;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.value = 9000;
  e.send.connect(e.shaper).connect(lp).connect(e.wet);
})();
(() => {
  const e = effects.sweep;
  e.bp = ctx.createBiquadFilter();
  e.bp.type = 'bandpass';
  e.bp.frequency.value = 1500;
  e.lfo = ctx.createOscillator();
  e.depth = ctx.createGain();
  e.depth.gain.value = 1300;
  e.lfo.connect(e.depth).connect(e.bp.frequency);
  e.lfo.start();
  const makeup = ctx.createGain();
  makeup.gain.value = 2;
  e.send.connect(e.bp).connect(makeup).connect(e.wet);
})();

const fx = { active: false, hold: false, touch: false, midi: false };
const fxType = () => FX_TYPES.find((t) => t.id === state.fx.type);
const fxBeatSec = () => FX_BEATS[state.fx.beat].beats * spb();

// Parameters that follow the tempo or the X axis.
function applyFxParams() {
  const now = ctx.currentTime, x = state.fx.x, sec = fxBeatSec();
  const e = effects;
  e.echo.delay.delayTime.setTargetAtTime(clamp(sec, 0.01, 5.9), now, 0.02);
  e.echo.fb.gain.setTargetAtTime(0.15 + 0.72 * x, now, 0.02);
  const size = Math.min(2, Math.floor(x * 3));
  if (size !== e.reverb.size) {
    e.reverb.size = size;
    e.reverb.rooms.forEach((g, k) => g.gain.setTargetAtTime(k === size ? 1 : 0, now, 0.03));
  }
  e.flanger.lfo.frequency.setTargetAtTime(1 / Math.max(sec * 2, 0.05), now, 0.02);
  e.flanger.depth.gain.setTargetAtTime(0.0008 + 0.0035 * x, now, 0.02);
  e.flanger.fb.gain.setTargetAtTime(0.2 + 0.65 * x, now, 0.02);
  const bits = Math.round(12 - 10 * x);
  if (bits !== e.crush.bits) { e.crush.bits = bits; e.crush.shaper.curve = crushCurve(bits); }
  e.sweep.lfo.frequency.setTargetAtTime(1 / Math.max(sec, 0.05), now, 0.02);
  e.sweep.bp.Q.setTargetAtTime(1 + 14 * x, now, 0.02);
}

// Which effect is heard, and how much of it.
function applyFx() {
  const now = ctx.currentTime;
  fx.active = fx.touch || fx.midi || fx.hold;
  const cur = fxType(), y = state.fx.y;
  FX_TYPES.forEach((t) => {
    const e = effects[t.id];
    const on = fx.active && t.id === cur.id;
    e.send.gain.setTargetAtTime(on ? 1 : 0, now, 0.005);
    // A send effect keeps its wet level after release so the echo or reverb tail rings out.
    if (on) e.wet.gain.setTargetAtTime(t.mode === 'send' ? y * 1.1 : y, now, 0.01);
    else if (t.mode === 'insert' || t.id === 'flanger') e.wet.gain.setTargetAtTime(0, now, 0.01);
  });
  dry.gain.setTargetAtTime(fx.active && cur.mode === 'insert' ? 1 - y : 1, now, 0.01);
  renderFx();
}

// TRANS cuts the sound on and off in time: gate events are scheduled from tick().
function scheduleTrans(now, horizon) {
  const e = effects.trans, g = e.gate.gain;
  const on = fx.active && state.fx.type === 'trans';
  if (!on) {
    if (e.next !== null) { g.cancelScheduledValues(0); g.setValueAtTime(1, now); e.next = null; }
    return;
  }
  const step = fxBeatSec();
  const duty = 0.1 + 0.8 * state.fx.x;
  if (e.next === null) {
    g.cancelScheduledValues(0);
    g.setValueAtTime(1, now);
    e.next = gridNext(step, now);
    // Already inside an "off" part of the step: close now.
    const prev = e.next - step;
    if (now > prev + duty * step) g.setValueAtTime(0, now + 0.003);
  }
  while (e.next < horizon) {
    const t = e.next, off = t + duty * step;
    g.setValueAtTime(0, t);
    g.linearRampToValueAtTime(1, t + 0.003);
    g.setValueAtTime(1, off);
    g.linearRampToValueAtTime(0, off + 0.003);
    e.next = t + step;
  }
}
function resetTrans() { effects.trans.next = null; }

// ---------- sample loading ----------
const buffers = [];
const defaultBuffers = [];

async function loadDefaults() {
  await Promise.all(SOUNDS.map(async (s, i) => {
    let buf;
    if (s.file) {
      const res = await fetch(s.file);
      buf = await decode(await res.arrayBuffer());
    } else {
      buf = await SYNTH.make(s.synth);
    }
    defaultBuffers[i] = buf;
    if (!buffers[i]) buffers[i] = buf;
  }));
}

function decode(data) {
  return new Promise((ok, fail) => ctx.decodeAudioData(data, ok, fail));
}

// User samples live in IndexedDB, so they survive reloads and work offline.
const store = (() => {
  let dbp = null;
  function db() {
    dbp = dbp || new Promise((ok, fail) => {
      const r = indexedDB.open('rollpad', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('samples');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => { dbp = null; fail(r.error); };   // let the next call try again
    });
    return dbp;
  }
  async function run(mode, fn) {
    const d = await db();
    return new Promise((ok, fail) => {
      let tx;
      // iOS can drop the connection while the app is in the background: reopen next time.
      try { tx = d.transaction('samples', mode); } catch (e) { dbp = null; fail(e); return; }
      const req = fn(tx.objectStore('samples'));
      tx.oncomplete = () => ok(req && req.result);
      tx.onerror = tx.onabort = () => fail(tx.error);
    });
  }
  return {
    get: (k) => run('readonly', (s) => s.get(k)),
    put: (k, v) => run('readwrite', (s) => s.put(v, k)),
    del: (k) => run('readwrite', (s) => s.delete(k)),
  };
})();

// A read that fails is tried again and never forgets the sound: only a sample that is
// really gone goes back to the original. Resolves to how many could not be read.
async function loadCustom() {
  let failed = 0;
  await Promise.all(state.sounds.map(async (s, i) => {
    if (!s.custom) return;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) await new Promise((ok) => setTimeout(ok, 250 * attempt));
      try {
        const data = await store.get(i);
        if (!data) { s.custom = null; saveState(); return; }
        buffers[i] = await decode(data.slice(0));
        return;
      } catch (e) { /* try again */ }
    }
    failed++;
  }));
  return failed;
}

async function setCustomSample(i, file) {
  if (file.size > MAX_FILE) throw new Error('El archivo pasa de 15 MB');
  const data = await file.arrayBuffer();
  const buf = await decode(data.slice(0));
  if (buf.duration > 30) throw new Error('El sonido dura más de 30 s');
  await store.put(i, data);
  buffers[i] = buf;
  state.sounds[i].custom = file.name.replace(/\.[^.]+$/, '').slice(0, 80);
  saveState();
}

async function resetSample(i) {
  try { await store.del(i); } catch (e) { /* ignore */ }
  buffers[i] = defaultBuffers[i];
  state.sounds[i].custom = null;
  saveState();
}

const soundName = (i) => (state.sounds[i].custom ? state.sounds[i].custom.toUpperCase() : SOUNDS[i].name);

// Context time of the sample that is reaching the speakers at performance time `perf`.
function heardAt(perf) {
  if (ctx.getOutputTimestamp) {
    const ts = ctx.getOutputTimestamp();
    if (ts.contextTime > 0 && ts.performanceTime > 0) {
      const t = ts.contextTime + (perf - ts.performanceTime) / 1000;
      return clamp(t, ctx.currentTime - 0.5, ctx.currentTime);
    }
  }
  return ctx.currentTime - (ctx.outputLatency || 0) - (ctx.baseLatency || 0) - (performance.now() - perf) / 1000;
}
const heardNow = () => heardAt(performance.now());

// ---------- voices ----------
const lastVoice = Array(NPADS).fill(null);
const pending = Array.from({ length: NPADS }, () => []);   // voices not yet ended
const lastHit = Array(NPADS).fill(-1);                     // start time of last scheduled hit
const flashQueue = [];
const ownHits = [];                   // start times of our own hits, masked out of AUTO BPM

function playVoice(i, t) {
  const si = soundIndex(i);
  const buf = buffers[si];
  if (!buf) return;
  const p = state.sounds[si];
  const rate = Math.pow(2, p.pitch / 12);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = rate;
  const env = ctx.createGain();
  const choke = ctx.createGain();
  src.connect(env).connect(choke).connect(master);

  const full = buf.duration / rate;
  let end = t + full;
  if (p.decay < 0.995) {
    const dur = 0.02 + p.decay * p.decay * full;
    env.gain.setValueAtTime(1, t);
    env.gain.setTargetAtTime(0, t + dur * 0.35, dur * 0.22);
    end = Math.min(end, t + dur * 1.6);
  }

  // Retrigger chokes the previous hit of the same pad, like the hardware.
  const prev = lastVoice[i];
  if (prev && prev.end > t) {
    prev.choke.gain.setValueAtTime(1, t);
    prev.choke.gain.linearRampToValueAtTime(0, t + 0.004);
    try { prev.src.stop(t + 0.005); } catch (e) { /* already stopped */ }
    prev.chokedAt = t;
  }

  src.start(t);
  src.stop(end + 0.01);
  const v = { src, choke, start: t, end, prev };
  src.onended = () => {
    const list = pending[i];
    const k = list.indexOf(v);
    if (k >= 0) list.splice(k, 1);
    v.prev = null;
    src.disconnect();
    choke.disconnect();
  };
  lastVoice[i] = v;
  pending[i].push(v);
  lastHit[i] = t;
  flashQueue.push({ pad: i, time: t });
  ownHits.push(t);
}

// Drop hits that were scheduled but have not started yet.
function cancelFuture(i) {
  const now = ctx.currentTime;
  const list = pending[i];
  let cancelled = false, restored = null;
  for (let k = list.length - 1; k >= 0; k--) {
    const v = list[k];
    if (v.start <= now) continue;
    try { v.src.stop(0); } catch (e) { /* ignore */ }
    v.src.disconnect();
    list.splice(k, 1);
    cancelled = true;
    restored = v.prev;
  }
  if (!cancelled) return;
  if (restored) {
    // Undo the choke a cancelled hit had scheduled on the voice before it.
    restored.choke.gain.cancelScheduledValues(0);
    restored.choke.gain.setValueAtTime(1, now);
    try { restored.src.stop(restored.end + 0.01); } catch (e) { /* ignore */ }
  }
  lastVoice[i] = restored;
  lastHit[i] = restored ? restored.start : -1;
  for (let k = flashQueue.length - 1; k >= 0; k--) {
    if (flashQueue[k].pad === i && flashQueue[k].time > now) flashQueue.splice(k, 1);
  }
}

// ---------- tempo grid ----------
let anchor = 0;  // context time (as heard) of a beat
const spb = () => 60 / state.bpm;
const stepSec = (d) => DIVS[d].beats * spb();
function gridNext(step, from) {
  return anchor + Math.ceil((from - anchor) / step - 1e-6) * step;
}

function setBpm(bpm) {
  bpm = Math.round(clamp(bpm, BPM_MIN, BPM_MAX) * 10) / 10;
  if (bpm === state.bpm) return;
  setBpmExact(bpm);
}

// Changes tempo keeping the current beat phase.
function setBpmExact(bpm) {
  const now = heardNow();
  const pos = (now - anchor) / spb();
  state.bpm = bpm;
  anchor = now - pos * spb();
  renderBpm();
  applyFxParams();
  resetTrans();
  saveState();
}

// ---------- rolls ----------
const rolls = Array(NPADS).fill(null);  // { div, first }

// `ref` is the latest roll hit already heard on any pad (-1 if none): a pad that takes
// over a roll continues on that beat instead of starting a new one.
function setRoll(i, d, ref = -1) {
  const cur = rolls[i];
  if (cur && cur.div === d) return;
  if (cur) cancelFuture(i);
  const now = ctx.currentTime + 0.003;
  const step = stepSec(d);
  const own = lastHit[i];
  const last = Math.max(own, ref);
  let first;
  if (state.quantize) {
    first = gridNext(step, Math.max(now, last + step * 0.5));
    // A grid point that passed a moment ago still counts: fire right away.
    const prevGrid = first - step;
    if (!cur && now - prevGrid < 0.025 && last < prevGrid - step * 0.5) first = now;
  } else if (ref >= 0) {
    first = ref + Math.ceil((Math.max(now, own + step * 0.5) - ref) / step - 1e-6) * step;
  } else {
    first = Math.max(now, own + step);
  }
  rolls[i] = { div: d, first };
  tick();
}

// Start time of the last hit of pad `i` that has already begun playing.
function lastStarted(i) {
  const now = ctx.currentTime;
  let t = lastHit[i] <= now ? lastHit[i] : -1;
  for (const v of pending[i]) if (v.start <= now && v.start > t) t = v.start;
  if (t < 0 && rolls[i] && lastHit[i] > now) t = lastHit[i] - stepSec(rolls[i].div);
  return t;
}

function stopRoll(i) {
  if (!rolls[i]) return;
  rolls[i] = null;
  cancelFuture(i);
}

function tick() {
  const now = ctx.currentTime;
  const horizon = now + LOOKAHEAD;
  rolls.forEach((r, i) => {
    if (!r) return;
    const step = stepSec(r.div);
    for (let guard = 0; guard < 64; guard++) {
      let t;
      if (r.first != null) t = r.first;
      else if (state.quantize) t = gridNext(step, lastHit[i] + step * 0.5);
      else t = lastHit[i] + step;
      if (t < now) t = state.quantize ? gridNext(step, now) : now;
      if (t > horizon) break;
      r.first = null;
      playVoice(i, t);
    }
  });
  scheduleTrans(now, horizon + 0.02);
}

// The scheduler runs from a worker timer: main-thread timers get delayed while the
// page is busy drawing, and a late tick means a late roll hit.
(() => {
  try {
    const src = `setInterval(() => postMessage(0), ${TICK_MS});`;
    const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    w.onmessage = tick;
  } catch (e) {
    setInterval(tick, TICK_MS);
  }
})();

// ---------- build UI ----------
const padEls = [];
const cellEls = [];
const knobRenders = [];

for (let i = 0; i < NPADS; i++) {
  const ch = document.createElement('div');
  ch.className = 'channel';
  const kp = document.createElement('div');
  const kd = document.createElement('div');
  ch.append(kp, kd);
  $('channels').append(ch);
  knobRenders.push(makeKnob(kp, {
    label: 'PITCH', min: -12, max: 12, def: 0, bipolar: true,
    get: () => padSound(i).pitch,
    set: (v) => { padSound(i).pitch = Math.abs(v) < 0.15 ? 0 : Math.round(v * 10) / 10; },
    fmt: (v) => (v > 0 ? '+' : '') + v.toFixed(1) + ' st',
  }));
  knobRenders.push(makeKnob(kd, {
    label: 'DECAY', min: 0, max: 1, def: 1,
    get: () => padSound(i).decay,
    set: (v) => { padSound(i).decay = v; },
    fmt: (v) => Math.round(v * 100) + '%',
  }));

  const pad = document.createElement('div');
  pad.className = 'pad';
  pad.dataset.pad = i;
  pad.innerHTML = '<span class="pad-glow"></span><span class="pad-num"></span><span class="pad-led"></span><span class="pad-name"></span>';
  pad.querySelector('.pad-num').textContent = i + 1;
  $('pads').append(pad);
  padEls.push(pad);
}
const padGlows = padEls.map((el) => el.querySelector('.pad-glow'));

DIVS.forEach((d, k) => {
  const c = document.createElement('div');
  c.className = 'cell';
  c.dataset.cell = k;
  c.textContent = d.label;
  $('strip').append(c);
  cellEls.push(c);
});

const bankEls = BANKS.map((b, k) => {
  const el = document.createElement('button');
  el.className = 'bank';
  el.style.setProperty('--c', b.color);
  el.innerHTML = `<b>${'ABCD'[k]}</b><span>${b.label}</span>`;
  holdButton(el, () => setBank(k));
  $('banks').append(el);
  return el;
});

function setBank(k) {
  if (k === state.bank) return;
  state.bank = k;
  renderBank();
  saveState();
}

function renderBank() {
  const b = BANKS[state.bank];
  document.documentElement.style.setProperty('--accent', b.color);
  bankEls.forEach((el, k) => el.classList.toggle('on', k === state.bank));
  padEls.forEach((el, i) => {
    el.querySelector('.pad-name').textContent = soundName(soundIndex(i));
    el.classList.toggle('custom', !!padSound(i).custom);
  });
  knobRenders.forEach((r) => r());
}

const renderVolume = makeKnob($('volume'), {
  label: 'VOLUME', min: 0, max: 1, def: 0.875,
  get: () => state.volume,
  set: (v) => { state.volume = v; applyVolume(); },
  fmt: (v) => {
    const db = volumeDb(v);
    return db === -Infinity ? '−∞ dB' : (db > 0 ? '+' : '') + db.toFixed(1) + ' dB';
  },
});

const renderFilter = makeKnob($('filter'), {
  label: 'FILTER', min: -1, max: 1, def: 0, bipolar: true,
  get: () => state.filter,
  set: (v) => { state.filter = Math.abs(v) < 0.04 ? 0 : v; applyFilter(); },
  fmt: (v) => (v < -0.02 ? 'LOW ' + Math.round(-v * 100) : v > 0.02 ? 'HIGH ' + Math.round(v * 100) : 'OFF'),
});

function makeKnob(host, o) {
  host.classList.add('knob');
  host.innerHTML = '<div class="knob-label"></div><div class="knob-body"><div class="knob-cap"><i class="knob-ptr"></i></div></div><div class="knob-val"></div>';
  host.querySelector('.knob-label').textContent = o.label;
  const body = host.querySelector('.knob-body');
  const cap = host.querySelector('.knob-cap');
  const out = host.querySelector('.knob-val');
  const range = o.max - o.min;

  function render() {
    const v = o.get();
    const f = (v - o.min) / range;
    cap.style.transform = `rotate(${-135 + 270 * f}deg)`;
    const a = 270 * f;
    const c = o.bipolar ? 135 : 0;
    body.style.setProperty('--s', Math.min(a, c) + 'deg');
    body.style.setProperty('--e', Math.max(a, c) + 'deg');
    out.textContent = o.fmt(v);
  }

  let drag = null, lastDown = 0;
  body.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    body.setPointerCapture(e.pointerId);
    if (e.timeStamp - lastDown < 300) {  // double tap resets
      o.set(o.def);
      render();
      saveState();
      drag = null;
      lastDown = 0;
      return;
    }
    lastDown = e.timeStamp;
    drag = { id: e.pointerId, y: e.clientY, v: o.get() };
  });
  body.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const v = clamp(drag.v + (drag.y - e.clientY) / 220 * range, o.min, o.max);
    o.set(v);
    render();
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    saveState();
  };
  body.addEventListener('pointerup', end);
  body.addEventListener('pointercancel', end);
  render();
  return render;
}

// ---------- FX panel ----------
const fxTypeEls = FX_TYPES.map((t) => {
  const el = document.createElement('button');
  el.className = 'fx-type';
  el.textContent = t.name;
  holdButton(el, () => setFxType(t.id));
  $('fxTypes').append(el);
  return el;
});
const fxBeatEls = FX_BEATS.map((b, k) => {
  const el = document.createElement('button');
  el.className = 'fx-beat';
  el.textContent = b.label;
  holdButton(el, () => { state.fx.beat = k; applyFxParams(); resetTrans(); renderFx(); saveState(); });
  $('fxBeats').append(el);
  return el;
});

function setFxType(id) {
  if (id === state.fx.type) return;
  state.fx.type = id;
  resetTrans();
  applyFx();
  saveState();
}

function renderFx() {
  const t = fxType();
  fxTypeEls.forEach((el, k) => el.classList.toggle('on', FX_TYPES[k].id === t.id));
  fxBeatEls.forEach((el, k) => el.classList.toggle('on', k === state.fx.beat));
  $('xyX').textContent = t.x + ' →';
  $('fxHold').classList.toggle('on', fx.hold);
  $('xy').classList.toggle('active', fx.active);
  const dot = $('xyDot').style;
  dot.left = state.fx.x * 100 + '%';
  dot.top = (1 - state.fx.y) * 100 + '%';
  $('fxInfo').textContent = fx.active ? `${t.name} · ${FX_BEATS[state.fx.beat].label} · ${Math.round(state.fx.y * 100)}%` : `${t.name} · ${FX_BEATS[state.fx.beat].label}`;
}

(() => {
  const xy = $('xy');
  let id = null, rect = null;
  const move = (e) => {
    state.fx.x = clamp((e.clientX - rect.left) / rect.width, 0, 1);
    state.fx.y = clamp(1 - (e.clientY - rect.top) / rect.height, 0, 1);
    applyFxParams();
    applyFx();
  };
  xy.addEventListener('pointerdown', (e) => {
    if (id !== null) return;
    e.preventDefault();
    xy.setPointerCapture(e.pointerId);
    id = e.pointerId;
    rect = xy.getBoundingClientRect();
    fx.touch = true;
    if (state.fx.type === 'trans') resetTrans();
    move(e);
  });
  xy.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
  const up = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    fx.touch = false;
    applyFx();
    saveState();
  };
  xy.addEventListener('pointerup', up);
  xy.addEventListener('pointercancel', up);
})();

function toggleHold() {
  fx.hold = !fx.hold;
  resetTrans();
  applyFx();
}
holdButton($('fxHold'), toggleHold);

// ---------- pads + strip touch ----------
const pointers = new Map();  // pointer/MIDI/key id -> { pad: index|null, cell: index|null, seq }
let lastPad = 0;

// Hit testing on cached rectangles: no layout work while fingers move.
let geo = null;
function measure() {
  geo = {
    pads: padEls.map((el) => el.getBoundingClientRect()),
    cells: cellEls.map((el) => el.getBoundingClientRect()),
  };
}
const inside = (r, x, y) => x >= r.left && x < r.right && y >= r.top && y < r.bottom;
window.addEventListener('resize', () => { geo = null; });
window.addEventListener('orientationchange', () => { geo = null; });

function hitTest(x, y) {
  if (!geo) measure();
  const pad = geo.pads.findIndex((r) => inside(r, x, y));
  const cell = geo.cells.findIndex((r) => inside(r, x, y));
  return { pad: pad < 0 ? null : pad, cell: cell < 0 ? null : cell };
}

function padDown(id, pad) {
  pointers.set(id, { pad, cell: null, seq: 0 });
  lastPad = pad;
  // While a roll is running the new pad takes it over on the beat, so no off-grid hit.
  if (!rolls.some(Boolean)) playVoice(pad, ctx.currentTime);
  recompute();
}
function cellDown(id, cell) {
  pointers.set(id, { pad: null, cell, seq: ++touchSeq });
  recompute();
}
function release(id) {
  if (pointers.delete(id)) recompute();
}

function onSurfaceDown(e) {
  const h = hitTest(e.clientX, e.clientY);
  if (h.pad == null && h.cell == null) return;
  e.preventDefault();
  if (h.pad != null) padDown(e.pointerId, h.pad);
  else cellDown(e.pointerId, h.cell);
}
function onSurfaceMove(e) {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  const cell = hitTest(e.clientX, e.clientY).cell;
  if (cell === p.cell) return;
  p.cell = cell;
  if (cell != null) p.seq = ++touchSeq;
  recompute();
}
$('pads').addEventListener('pointerdown', (e) => { geo = null; onSurfaceDown(e); });
$('strip').addEventListener('pointerdown', onSurfaceDown);
window.addEventListener('pointermove', onSurfaceMove);
window.addEventListener('pointerup', (e) => release(e.pointerId));
window.addEventListener('pointercancel', (e) => release(e.pointerId));

// While a finger is on the strip, the roll plays every pad being touched. Touching a
// different pad hands the roll over to it on the beat; with no pad touched, the pads
// that were rolling keep going (at first: the pads the strip fingers came from, or the
// last pad played). The latest strip finger sets the roll value.
let touchSeq = 0;
let rollTargets = [];
function recompute() {
  const ptrs = [...pointers.values()];
  const held = [...new Set(ptrs.filter((p) => p.pad != null && p.cell == null).map((p) => p.pad))];
  const onStrip = ptrs.filter((p) => p.cell != null);
  let div = null, targets = [];
  if (onStrip.length) {
    div = onStrip.reduce((a, b) => (b.seq > a.seq ? b : a)).cell;
    if (held.length) targets = held;
    else if (rollTargets.length) targets = rollTargets;
    else {
      const origin = [...new Set(onStrip.filter((p) => p.pad != null).map((p) => p.pad))];
      targets = origin.length ? origin : [lastPad];
    }
  }
  rollTargets = targets;

  let ref = -1;
  for (let i = 0; i < NPADS; i++) if (rolls[i]) ref = Math.max(ref, lastStarted(i));
  for (let i = 0; i < NPADS; i++) if (!targets.includes(i)) stopRoll(i);
  targets.forEach((i) => setRoll(i, div, ref));

  cellEls.forEach((c, k) => c.classList.toggle('active', k === div));
  padEls.forEach((el, i) => {
    el.classList.toggle('held', held.includes(i));
    el.classList.toggle('rolling', !!rolls[i]);
    el.classList.toggle('selected', i === lastPad);
  });
}

function releaseAll() {
  pointers.clear();
  fx.touch = false;
  fx.midi = false;
  applyFx();
  recompute();
}

// ---------- tempo controls ----------
const bpmEl = $('bpm');
function renderBpm() { bpmEl.textContent = state.bpm.toFixed(1); }
renderBpm();

function holdButton(el, onDown, onUp) {
  let id = null;
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    id = e.pointerId;
    el.classList.add('pressed');
    onDown(e);
  });
  const up = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    el.classList.remove('pressed');
    if (onUp) onUp(e);
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
}

function repeatButton(el, fn) {
  let t1 = 0, t2 = 0;
  holdButton(el, () => {
    fn();
    t1 = setTimeout(() => { t2 = setInterval(fn, 60); }, 400);
  }, () => { clearTimeout(t1); clearInterval(t2); });
}
// While locked to Traktor or MIDI clock the tempo comes from outside, so TAP and -/+ do nothing.
const extLocked = () => linkLocked() || clockLocked();
repeatButton($('bpmDown'), () => { if (extLocked()) return; stopAuto(); setBpm(state.bpm - 0.1); });
repeatButton($('bpmUp'), () => { if (extLocked()) return; stopAuto(); setBpm(state.bpm + 0.1); });

let taps = [];
function doTap(perf) {
  if (extLocked()) return;
  stopAuto();
  const t = heardAt(perf);
  if (taps.length && t - taps[taps.length - 1] > 2) taps = [];
  taps.push(t);
  if (taps.length > 8) taps.shift();
  const n = taps.length - 1;
  if (n >= 1) {
    const bpm = 60 * n / (taps[n] - taps[0]);
    if (bpm >= BPM_MIN && bpm <= BPM_MAX) {
      state.bpm = Math.round(bpm * 10) / 10;
      renderBpm();
      applyFxParams();
      saveState();
    }
  }
  // Phase: average the taps against the new grid.
  const s = spb();
  let sum = 0;
  taps.forEach((tt, k) => { sum += tt - (k - n) * s; });
  anchor = sum / taps.length;
  resetTrans();
}
holdButton($('tap'), (e) => doTap(e.timeStamp));

let nudgeDir = 0;
function nudge(el, dir) {
  holdButton(el, () => { shiftPhase(-dir * NUDGE_STEP); nudgeDir = dir; }, () => { nudgeDir = 0; saveState(); });
}
nudge($('nudgeFwd'), 1);
nudge($('nudgeBack'), -1);

// With a sync source on, nudging also calibrates its phase (and is remembered).
function shiftPhase(d) {
  anchor += d;
  resetTrans();
  if (auto.on) state.autoOffset = clamp(state.autoOffset + d, -0.3, 0.3);
  if (linkLocked()) state.linkOffset = clamp(state.linkOffset + d, -0.3, 0.3);
  if (clockLocked()) state.clockOffset = clamp(state.clockOffset + d, -0.3, 0.3);
}

function renderQuant() {
  const b = $('quant');
  b.textContent = state.quantize ? 'QUANTIZE ON' : 'QUANTIZE OFF';
  b.classList.toggle('on', state.quantize);
}
function toggleQuant() { state.quantize = !state.quantize; renderQuant(); saveState(); }
holdButton($('quant'), toggleQuant);
renderQuant();

// ---------- AUTO BPM ----------
// Listens through the mic, builds an onset envelope of the kick band and fits a
// beat grid to the last few seconds: tempo, and where the beats fall.
const AUTO_WINDOW = 10;              // seconds of envelope analysed
const AUTO_MIN_SECONDS = 4;          // before the first estimate
const AUTO_BPM_MIN = 78, AUTO_BPM_MAX = 180;
const AUTO_CONF = 2.5;               // grid peak, in std devs above the mean, needed to lock
const AUTO_MIN_LEVEL = 1e-6;         // kick band below about -60 dBFS is treated as silence
const INPUT_LATENCY = 0.015;         // guess for mic delay; NUDGE calibrates the rest
const DETECT_DELAY = 0.0065;         // onset envelope peaks this long after the transient (measured)
const OWN_MASK = 0.25;               // seconds after each of our hits ignored by the detector

const auto = {
  on: false, locked: false, stream: null, nodes: [],
  hop: 0, size: 0, flux: null, count: 0, t0: 0, level: 0,
  pendingBpm: null, phaseMiss: 0,
};
let workletReady = null;

async function startAuto(testSource) {
  if (auto.on) return;
  setLink(false);
  setClock(false);
  setAutoText('…');
  try {
    if (!ctx.audioWorklet) throw new Error('AudioWorklet');
    workletReady = workletReady || ctx.audioWorklet.addModule('onset-worklet.js');
    await workletReady;
    let src = testSource;
    if (!src) {
      try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'; } catch (e) { /* ignore */ }
      auto.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        video: false,
      });
      auto.stream.getAudioTracks()[0].onended = () => stopAuto();
      src = ctx.createMediaStreamSource(auto.stream);
    }
    const lp1 = ctx.createBiquadFilter();
    const lp2 = ctx.createBiquadFilter();
    lp1.type = lp2.type = 'lowpass';
    lp1.frequency.value = lp2.frequency.value = 150;
    const node = new AudioWorkletNode(ctx, 'onset', { numberOfOutputs: 1, outputChannelCount: [1] });
    const mute = ctx.createGain();
    mute.gain.value = 0;
    src.connect(lp1).connect(lp2).connect(node).connect(mute).connect(ctx.destination);
    node.port.onmessage = (e) => onFlux(e.data);
    Object.assign(auto, { on: true, locked: false, nodes: [src, lp1, lp2, node, mute], hop: 0, count: 0, level: 0, pendingBpm: null, phaseMiss: 0 });
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
  } catch (err) {
    stopAuto();
    setAutoText('NO MIC');
    setTimeout(renderSync, 2000);
    return;
  }
  renderSync();
}

function stopAuto() {
  if (!auto.on && !auto.stream) return;
  auto.nodes.forEach((n) => { try { n.disconnect(); } catch (e) { /* ignore */ } });
  if (auto.nodes[3]) auto.nodes[3].port.onmessage = null;
  if (auto.stream) auto.stream.getTracks().forEach((t) => t.stop());
  Object.assign(auto, { on: false, locked: false, stream: null, nodes: [], level: 0 });
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* ignore */ }
  renderSync();
}

function isOwnSound(t) {
  for (let k = ownHits.length - 1; k >= 0; k--) {
    const h = ownHits[k];
    if (t >= h && t <= h + OWN_MASK) return true;
  }
  return false;
}

function onFlux(d) {
  if (!auto.on) return;
  if (!auto.hop) {
    auto.hop = d.hop;
    auto.size = Math.ceil(AUTO_WINDOW / d.hop);
    auto.flux = new Float32Array(auto.size);
    auto.t0 = d.t;
    auto.count = 0;
  }
  for (let k = 0; k < d.flux.length; k++) {
    const t = d.t + k * d.hop;
    auto.flux[auto.count % auto.size] = isOwnSound(t) ? 0 : d.flux[k];
    auto.count++;
  }
  auto.level = auto.level * 0.8 + d.level * 0.2;
}

function analyzeAuto() {
  // Our own hits are only needed for masking the detector for a couple of seconds.
  const old = ctx.currentTime - 3;
  while (ownHits.length && ownHits[0] < old) ownHits.shift();
  if (!auto.on || !auto.hop || auto.count * auto.hop < AUTO_MIN_SECONDS) return;
  const hop = auto.hop;
  const n = Math.min(auto.count, auto.size);
  const first = auto.count - n;
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = auto.flux[(first + Math.max(i - 1, 0)) % auto.size];
    const b = auto.flux[(first + i) % auto.size];
    const c = auto.flux[(first + Math.min(i + 1, n - 1)) % auto.size];
    x[i] = 0.25 * a + 0.5 * b + 0.25 * c;
  }
  let mean = 0;
  for (let i = 0; i < n; i++) mean += x[i];
  mean /= n;
  const y = x.map((v) => v - mean);

  // Coarse tempo: autocorrelation over the beat lags, with a mild preference
  // for the usual club range to settle half/double-time ambiguity.
  const lagMin = Math.floor(60 / AUTO_BPM_MAX / hop);
  const lagMax = Math.ceil(60 / AUTO_BPM_MIN / hop);
  const acCache = new Map();
  const ac = (lag) => {
    if (lag >= n) return 0;
    if (acCache.has(lag)) return acCache.get(lag);
    let s = 0;
    for (let i = lag; i < n; i++) s += y[i] * y[i - lag];
    s /= n - lag;
    acCache.set(lag, s);
    return s;
  };
  let bestLag = 0, bestScore = -Infinity;
  for (let lag = lagMin; lag <= lagMax; lag++) {
    const bpm = 60 / (lag * hop);
    const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 124) / 0.6, 2));
    const s = (ac(lag) + 0.5 * ac(2 * lag) + 0.25 * ac(4 * lag)) * prior;
    if (s > bestScore) { bestScore = s; bestLag = lag; }
  }
  if (!(bestScore > 0)) return markSearching();
  const coarse = 60 / (bestLag * hop);

  // Fine tempo and phase: slide a beat grid over the envelope.
  const at = (pos) => {
    const i = Math.floor(pos), f = pos - i;
    return i + 1 < n ? x[i] * (1 - f) + x[i + 1] * f : x[i];
  };
  const fineSearch = (center) => {
    let found = { score: -Infinity, bpm: center, phase: 0, phases: null };
    for (let bpm = center * 0.97; bpm <= center * 1.03; bpm += 0.05) {
      const period = 60 / bpm / hop;
      const phases = [];
      for (let ph = 0; ph < period; ph += 0.5) {
        let s = 0, cnt = 0;
        for (let pos = n - 1 - ph; pos >= 0; pos -= period) { s += at(pos); cnt++; }
        phases.push(s / cnt);
      }
      let pi = 0;
      for (let k = 1; k < phases.length; k++) if (phases[k] > phases[pi]) pi = k;
      if (phases[pi] > found.score) found = { score: phases[pi], bpm, phase: pi * 0.5, phases };
    }
    return found;
  };
  let best = fineSearch(coarse);
  // If every other beat of the double tempo is just as strong, the music is at double tempo
  // (e.g. drum & bass read as 87 instead of 174).
  if (coarse * 2 <= AUTO_BPM_MAX * 1.03) {
    const dbl = fineSearch(coarse * 2);
    if (dbl.score >= 0.8 * best.score) best = dbl;
  }
  const ph = best.phases;
  const pm = ph.reduce((a, b) => a + b, 0) / ph.length;
  const sd = Math.sqrt(ph.reduce((a, b) => a + (b - pm) * (b - pm), 0) / ph.length) || 1e-9;
  const conf = (best.score - pm) / sd;
  auto.lastEstimate = { bpm: best.bpm, conf };
  if (conf < AUTO_CONF || auto.level < AUTO_MIN_LEVEL) return markSearching();

  // Time of the last detected beat, moved from the input clock to the "heard" clock.
  const beatInput = auto.t0 + (first + n - 1 - best.phase) * hop;
  const outLat = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
  const target = beatInput - outLat - INPUT_LATENCY - DETECT_DELAY + state.autoOffset;
  const bpm = Math.round(best.bpm * 100) / 100;

  if (!auto.locked) {
    auto.locked = true;
    setBpmExact(bpm);
    anchor = target;
    renderSync();
    return;
  }
  const diff = bpm - state.bpm;
  if (Math.abs(diff) > 1.5) {
    // A real tempo change has to show up twice in a row before we follow it.
    if (auto.pendingBpm != null && Math.abs(auto.pendingBpm - bpm) < 0.5) {
      setBpmExact(bpm);
      anchor = target;
      auto.pendingBpm = null;
    } else {
      auto.pendingBpm = bpm;
    }
    return;
  }
  auto.pendingBpm = null;
  if (Math.abs(diff) >= 0.02) setBpmExact(state.bpm + 0.3 * diff);
  const s = spb();
  let err = (((target - anchor) % s) + s) % s;
  if (err > s / 2) err -= s;
  if (Math.abs(err) > 0.06) {
    if (++auto.phaseMiss >= 2) { anchor += err; auto.phaseMiss = 0; }
  } else {
    anchor += 0.35 * err;
    auto.phaseMiss = 0;
  }
}
setInterval(analyzeAuto, 500);

function markSearching() {
  if (!auto.locked) return;
  auto.locked = false;
  renderSync();
}

function setAutoText(t) { $('autoText').textContent = t; }
let meterW = -1;
function renderMeter() {
  const db = auto.on ? 10 * Math.log10(auto.level + 1e-12) : -100;
  const w = Math.round(clamp((db + 70) / 60, 0, 1) * 100);
  if (w !== meterW) { meterW = w; $('meter').style.width = w + '%'; }
}
holdButton($('auto'), () => { if (auto.on) stopAuto(); else startAuto(); });

// ---------- bridge (Mac) ----------
// The bridge on the Mac (bridge/xpad_bridge.py) serves the app, joins Traktor's Ableton
// Link session and forwards MIDI from USB gear (Pioneer DJM mixers, controllers). Clocks
// are matched with ping/pong (the fastest round trip wins) so bridge timestamps can be
// moved onto our own clock.
const BRIDGE_SAMPLES = 60;           // 15 s of pings: enough to catch a fast round trip
const PING_MS = 250;
const DEAD_MS = 2500;                // no answer for this long: the wifi dropped
const SNAP = 0.03;                   // phase errors above this jump, smaller ones glide

const bridge = {
  ws: null, connected: false, lastSeen: 0, sync: [], offset: null, pingTimer: 0, retryTimer: 0,
  ports: [], peers: 0, tempo: 0,
};
const bridgeServed = location.protocol === 'http:' && !/^(localhost|127\.)/.test(location.hostname) || /[?&]bridge/.test(location.search);

function bridgeConnect() {
  if (!bridgeServed) return;
  let ws;
  try { ws = new WebSocket(`ws://${location.host}/ws`); } catch (e) { return bridgeRetry(); }
  bridge.ws = ws;
  ws.onopen = () => {
    Object.assign(bridge, { connected: true, lastSeen: performance.now(), sync: [], offset: null });
    // A quick burst for a first clock estimate, then a steady ping.
    for (let k = 0; k < 10; k++) setTimeout(bridgePing, k * 40);
    clearInterval(bridge.pingTimer);
    bridge.pingTimer = setInterval(bridgePing, PING_MS);
    renderSync();
  };
  ws.onmessage = (e) => {
    bridge.lastSeen = performance.now();
    let m;
    try { m = JSON.parse(e.data); } catch (err) { return; }
    if (m.type === 'pong') onPong(m);
    else if (m.type === 'state') onLinkState(m);
    else if (m.type === 'midi') onBridgeMidi(m);
    else if (m.type === 'ports') { bridge.ports = Array.isArray(m.names) ? m.names.map(String) : []; renderMidiPorts(); }
  };
  ws.onclose = () => {
    if (bridge.ws !== ws) return;   // already given up on
    clearInterval(bridge.pingTimer);
    Object.assign(bridge, { ws: null, connected: false, ports: [], peers: 0 });
    link.locked = false;
    renderSync();
    renderMidiPorts();
    bridgeRetry();
  };
}

function bridgeRetry() {
  clearTimeout(bridge.retryTimer);
  bridge.retryTimer = setTimeout(bridgeConnect, 1000);
}

function bridgePing() {
  // When the wifi drops the socket can stay "open" for minutes. Close it ourselves so the
  // app says so, frees TAP and starts reconnecting.
  if (bridge.connected && performance.now() - bridge.lastSeen > DEAD_MS) {
    const ws = bridge.ws;
    try { ws.close(); } catch (e) { /* ignore */ }
    ws.onclose();
    return;
  }
  if (bridge.ws && bridge.ws.readyState === 1) bridge.ws.send(JSON.stringify({ type: 'ping', c: performance.now() }));
}

function onPong(m) {
  const rtt = performance.now() - m.c;
  bridge.sync.push({ rtt, offset: m.s - (m.c + rtt / 2) });
  if (bridge.sync.length > BRIDGE_SAMPLES) bridge.sync.shift();
  bridge.offset = bridge.sync.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset;
}

// Moves the beat grid onto an outside beat timeline, keeping the bar.
function followTimeline(perf, beat, offset, snap) {
  // Not heardAt(perf): a message held up by wifi can be older than heardAt's window.
  const target = heardNow() - (performance.now() - perf) / 1000 - beat * spb() + offset;
  const bar = 4 * spb();
  let err = (((target - anchor) % bar) + bar) % bar;
  if (err > bar / 2) err -= bar;
  const d = snap || Math.abs(err) > SNAP ? err : 0.25 * err;
  anchor += d;
  if (Math.abs(d) > 0.002) resetTrans();
}

// ---------- Traktor LINK ----------
const link = { on: false, locked: false };
function linkLocked() { return link.on && link.locked; }

function setLink(on) {
  if (on === link.on) return;
  link.on = on;
  link.locked = false;
  if (on) { stopAuto(); setClock(false); }
  renderSync();
}

function onLinkState(m) {
  bridge.peers = m.peers;
  bridge.tempo = m.tempo;
  if (!link.on) return;
  const wasLocked = link.locked;
  link.locked = m.peers > 0 && bridge.offset != null;
  if (link.locked !== wasLocked) renderSync();
  if (!link.locked) return;
  if (Math.abs(m.tempo - state.bpm) > 1e-4) setBpmExact(m.tempo);
  followTimeline(m.t - bridge.offset, m.beat, state.linkOffset, !wasLocked);
}

holdButton($('link'), () => {
  if (!bridgeServed) {
    // LINK needs the copy of the app served by the bridge: go there.
    toast('Abriendo el puente del Mac…');
    location.href = state.bridgeUrl;
    return;
  }
  setLink(!link.on);
});

// ---------- calibration click ----------
// A click on every beat of our grid (higher on the bar's first beat), straight to the
// output, to line the grid up by ear against the DJ software with NUDGE.
const metro = { on: false, next: -1 };
function metroClick(t, accent) {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.frequency.value = accent ? 1760 : 1320;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.5, t + 0.001);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
  osc.connect(g).connect(limiter);
  osc.start(t);
  osc.stop(t + 0.04);
  osc.onended = () => g.disconnect();
}
setInterval(() => {
  if (!metro.on || ctx.state !== 'running') return;
  const s = spb(), now = ctx.currentTime;
  let t = gridNext(s, Math.max(now, metro.next + s * 0.5));
  for (; t < now + 0.12; t += s) {
    const beat = Math.round((t - anchor) / s);
    metroClick(t, ((beat % 4) + 4) % 4 === 0);
    metro.next = t;
  }
}, 25);

// ---------- MIDI ----------
// Comes from Web MIDI where the browser has it (Chrome, Edge) or from the bridge, which
// reads every USB MIDI device on the Mac. MIDI clock (24 ticks per beat) can drive the
// tempo: Pioneer DJM mixers send it from their beat counter when MIDI START is on.
const midi = { web: [], lastSeen: 0, learn: null, learnEl: null };
const clock = { on: false, ticks: [], n: 0, started: false, running: false, lastSeen: 0, tempo: 0 };

function clockLocked() {
  return clock.on && clock.tempo > 0 && performance.now() - clock.lastSeen < 600;
}

function setClock(on) {
  if (on === clock.on) return;
  clock.on = on;
  if (on) { stopAuto(); setLink(false); }
  renderSync();
}
holdButton($('clock'), () => setClock(!clock.on));

function onBridgeMidi(m) {
  if (!Array.isArray(m.d) || bridge.offset == null) return;
  handleMidi(m.d, m.t - bridge.offset);
}

function onClockTick(perf) {
  clock.lastSeen = performance.now();
  clock.n++;
  clock.ticks.push({ n: clock.n, t: perf });
  if (clock.ticks.length > 96) clock.ticks.shift();
  if (clock.n % 6) return;  // re-fit every quarter beat

  // Tempo: straight-line fit of tick time against tick number (4 beats).
  const k = clock.ticks.length;
  if (k < 12) return;
  let sn = 0, st = 0, snn = 0, snt = 0;
  for (const p of clock.ticks) { sn += p.n; st += p.t; snn += p.n * p.n; snt += p.n * p.t; }
  const slope = (k * snt - sn * st) / (k * snn - sn * sn);   // ms per tick
  if (!(slope > 0)) return;
  const bpm = 60000 / (24 * slope);
  if (bpm < 40 || bpm > 300) return;
  const was = clockLocked();
  clock.tempo = bpm;
  if (!clock.on) return;
  if (!was) renderSync();
  const bpmR = Math.round(clamp(bpm, BPM_MIN, BPM_MAX) * 100) / 100;
  if (Math.abs(bpmR - state.bpm) > 0.04) setBpmExact(bpmR);
  // With a START seen, tick 0 is the downbeat: follow the phase too.
  if (clock.started) {
    const last = clock.ticks[k - 1];
    followTimeline(last.t, last.n / 24, state.clockOffset, !was);
  }
}

function handleMidi(d, perf) {
  const s = d[0];
  if (s === 0xF8) return onClockTick(perf);
  if (s === 0xFA) { clock.n = -1; clock.ticks = []; clock.started = true; clock.running = true; return; }
  if (s === 0xFB) { clock.running = true; return; }
  if (s === 0xFC) { clock.running = false; return; }
  if (s >= 0xF0 || d.length < 2) return;
  const type = s & 0xF0, ch = s & 0x0F, d1 = d[1], d2 = d.length > 2 ? d[2] : 0;
  midi.lastSeen = performance.now();
  let key, value, cont = false;
  if (type === 0x90 || type === 0x80) {
    key = `n${ch}.${d1}`;
    value = type === 0x90 && d2 > 0 ? 1 : 0;
  } else if (type === 0xB0) {
    key = `c${ch}.${d1}`;
    value = d2 / 127;
    cont = true;
  } else {
    return;
  }
  if (midi.learn) {
    if (value > 0) learnAssign(key);
    return;
  }
  const target = state.midiMap[key] || state.midiMap[key.replace(/^([nc])\d+/, '$1*')];
  if (target) midiAction(target, key, value, cont);
}

// value: 0..1. Buttons count as pressed above half way, so CC buttons work too.
const midiPressed = new Map();
function midiAction(target, key, value, cont) {
  const t = MIDI_TARGETS.find((x) => x.id === target);
  if (!t) return;
  if (t.cont) {
    if (target === 'filter') { state.filter = Math.abs(value * 2 - 1) < 0.04 ? 0 : value * 2 - 1; applyFilter(); renderFilter(); }
    else if (target === 'fxX') { state.fx.x = value; applyFxParams(); applyFx(); }
    else if (target === 'fxY') { state.fx.y = value; applyFx(); }
    else if (target === 'volume') { state.volume = value; applyVolume(); renderVolume(); }
    saveState();
    return;
  }
  const down = value >= 0.5;
  const was = midiPressed.get(key) || false;
  if (down === was && cont) return;
  midiPressed.set(key, down);
  const id = 'midi:' + key;
  let m;
  if ((m = /^pad(\d)$/.exec(target))) { if (down) padDown(id, +m[1]); else release(id); }
  else if ((m = /^roll(\d)$/.exec(target))) { if (down) cellDown(id, +m[1]); else release(id); }
  else if (target === 'fx') { fx.midi = down; resetTrans(); applyFx(); }
  else if (!down) return;
  else if ((m = /^bank(\d)$/.exec(target))) setBank(+m[1]);
  else if (target === 'bankNext') setBank((state.bank + 1) % BANKS.length);
  else if (target === 'tap') doTap(performance.now());
  else if (target === 'fxHold') toggleHold();
  else if (target === 'fxNext') setFxType(FX_TYPES[(FX_TYPES.findIndex((x) => x.id === state.fx.type) + 1) % FX_TYPES.length].id);
  else if (target === 'quant') toggleQuant();
}

function startWebMidi() {
  if (!navigator.requestMIDIAccess || midi.access) return;
  midi.access = true;
  navigator.requestMIDIAccess({ sysex: false }).then((acc) => {
    const hook = () => {
      midi.web = [];
      acc.inputs.forEach((inp) => {
        midi.web.push(inp.name);
        inp.onmidimessage = (e) => handleMidi(e.data, e.timeStamp);
      });
      renderMidiPorts();
    };
    hook();
    acc.onstatechange = hook;
  }).catch(() => { midi.access = false; });
}

// ---------- keyboard (Mac / iPad with keyboard) ----------
const KEYS = {
  Digit1: 'pad0', Digit2: 'pad1', Digit3: 'pad2', Digit4: 'pad3',
  KeyQ: 'roll0', KeyW: 'roll1', KeyE: 'roll2', KeyR: 'roll3', KeyT: 'roll4',
  Space: 'tap', KeyF: 'fx', KeyB: 'bankNext',
};
window.addEventListener('keydown', (e) => {
  if (e.repeat || e.metaKey || e.ctrlKey || !KEYS[e.code] || !$('sheet').classList.contains('hidden')) return;
  e.preventDefault();
  midiAction(KEYS[e.code], 'key.' + e.code, 1, false);
});
window.addEventListener('keyup', (e) => {
  if (!KEYS[e.code]) return;
  midiAction(KEYS[e.code], 'key.' + e.code, 0, false);
});

// ---------- sync status ----------
function renderSync() {
  const set = (id, on, searching, locked) => {
    const b = $(id);
    b.classList.toggle('on', on);
    b.classList.toggle('searching', on && searching);
    b.classList.toggle('locked', on && locked);
  };
  set('auto', auto.on, !auto.locked, auto.locked);
  set('link', link.on, !link.locked, link.locked);
  set('clock', clock.on, !clockLocked(), clockLocked());
  setAutoText(auto.on ? (auto.locked ? 'LOCK' : 'AUTO') : 'AUTO');

  let info = 'MANUAL', src = 'MANUAL';
  if (auto.on) { info = auto.locked ? 'MICRO · LOCK' : 'ESCUCHANDO…'; src = 'AUTO'; }
  else if (link.on) {
    src = 'LINK';
    if (!bridge.connected) info = 'SIN PUENTE';
    else if (!bridge.peers) info = 'SIN TRAKTOR / RB';
    else info = 'LINK · SYNC';
  } else if (clock.on) {
    src = 'MIDI';
    if (clockLocked()) info = clock.started ? 'CLOCK · SYNC' : 'CLOCK · SOLO BPM';
    else if (!bridge.connected && !midi.web.length) info = 'SIN MIDI';
    else info = 'ESPERANDO CLOCK';
  }
  $('syncInfo').textContent = info;
  $('bpmSrc').textContent = src;
  $('tap').classList.toggle('disabled', extLocked());
}
let syncKey = '';
setInterval(() => {
  // Clock or bridge state can change without an event (a mixer stops sending).
  const k = [clockLocked(), bridge.connected, bridge.peers > 0, midi.web.length].join();
  if (k !== syncKey) { syncKey = k; renderSync(); }
}, 250);

// ---------- recording ----------
const rec = { mr: null, chunks: [], dest: null, start: 0, timer: 0, blob: null, ext: 'm4a' };

function toggleRec() {
  if (rec.mr) { rec.mr.stop(); return; }
  if (!window.MediaRecorder || !ctx.createMediaStreamDestination) {
    toast('Este navegador no permite grabar.');
    return;
  }
  rec.dest = rec.dest || ctx.createMediaStreamDestination();
  limiter.connect(rec.dest);
  const types = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'];
  const mime = types.find((m) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || '';
  try {
    rec.mr = new MediaRecorder(rec.dest.stream, mime ? { mimeType: mime, audioBitsPerSecond: 256000 } : undefined);
  } catch (e) {
    limiter.disconnect(rec.dest);
    toast('No se pudo empezar a grabar.');
    return;
  }
  rec.ext = /mp4/.test(rec.mr.mimeType || mime) ? 'm4a' : 'webm';
  rec.chunks = [];
  rec.mr.ondataavailable = (e) => { if (e.data && e.data.size) rec.chunks.push(e.data); };
  rec.mr.onstop = () => {
    try { limiter.disconnect(rec.dest); } catch (e) { /* ignore */ }
    clearInterval(rec.timer);
    rec.blob = new Blob(rec.chunks, { type: rec.mr.mimeType || mime || 'audio/mp4' });
    rec.mr = null;
    renderRec();
    const secs = Math.round((performance.now() - rec.start) / 1000);
    toast(`Grabación lista (${fmtTime(secs)}).`, 'GUARDAR', saveRec, 0);
  };
  rec.mr.start(1000);
  rec.start = performance.now();
  rec.timer = setInterval(renderRec, 500);
  renderRec();
}

function fmtTime(s) { return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }

function renderRec() {
  const on = !!rec.mr;
  $('rec').classList.toggle('on', on);
  $('recText').textContent = on ? fmtTime(Math.floor((performance.now() - rec.start) / 1000)) : 'REC';
}

async function saveRec() {
  if (!rec.blob) return;
  const d = new Date();
  const stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0') +
    '-' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0');
  await saveFile(new File([rec.blob], `rollpad-${stamp}.${rec.ext}`, { type: rec.blob.type }));
}

// Share sheet where there is one (AirDrop, Files…), a download otherwise.
async function saveFile(file) {
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
holdButton($('rec'), toggleRec);

// ---------- toast ----------
let toastTimer = 0;
function toast(text, action, fn, ms = 3500) {
  $('toastText').textContent = text;
  const b = $('toastBtn');
  b.hidden = !action;
  b.textContent = action || '';
  b.onclick = action ? () => { hideToast(); fn(); } : null;
  $('toast').classList.remove('hidden');
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(hideToast, ms);
}
function hideToast() { $('toast').classList.add('hidden'); }
$('toast').addEventListener('pointerdown', (e) => { if (e.target === $('toast')) hideToast(); });

// ---------- backup ----------
// One file with the settings and the user's sounds, to move them to another iPad or
// between the GitHub Pages app and the bridge app (each address keeps its own storage).
const BACKUP_APP = 'rollpad-backup';
const MAX_BACKUP = 340 * 1024 * 1024;

function toBase64(data) {
  return new Promise((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1));
    r.onerror = () => fail(r.error);
    r.readAsDataURL(new Blob([data]));
  });
}
function fromBase64(text) {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) out[k] = bin.charCodeAt(k);
  return out.buffer;
}

async function makeBackup() {
  const samples = {};
  for (let i = 0; i < state.sounds.length; i++) {
    if (!state.sounds[i].custom) continue;
    const data = await store.get(i);
    if (data) samples[i] = await toBase64(data);
  }
  const { bridgeUrl, ...settings } = state;   // the address belongs to each device
  const json = JSON.stringify({ app: BACKUP_APP, v: 1, settings, samples });
  return new File([json], `rollpad-copia-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' });
}

// Everything is read and decoded before anything is replaced: a bad file changes nothing.
async function restoreBackup(file) {
  if (file.size > MAX_BACKUP) throw new Error('el archivo es demasiado grande');
  let b;
  try { b = JSON.parse(await file.text()); } catch (e) { b = null; }
  if (!b || b.app !== BACKUP_APP || b.v !== 1 || !b.settings || !Array.isArray(b.settings.sounds)) throw new Error('no es una copia de ROLLPAD');
  const ready = [];
  for (const [k, text] of Object.entries(b.samples || {})) {
    const i = Number(k);
    if (!Number.isInteger(i) || i < 0 || i >= SOUNDS.length || typeof text !== 'string') continue;
    const data = fromBase64(text);
    ready.push({ i, data, buf: await decode(data.slice(0)) });
  }
  for (const r of ready) await store.put(r.i, r.data);
  const has = new Set(ready.map((r) => r.i));
  state.sounds.forEach((s, i) => {
    Object.assign(s, { pitch: 0, decay: 1, custom: null });
    if (!has.has(i)) { buffers[i] = defaultBuffers[i]; store.del(i).catch(() => {}); }
  });
  const { bridgeUrl, ...settings } = b.settings;
  applyState(settings);
  state.sounds.forEach((s, i) => { if (!has.has(i)) s.custom = null; else if (!s.custom) s.custom = 'SONIDO'; });
  ready.forEach((r) => { buffers[r.i] = r.buf; });
  saveNow();
  return ready.length;
}

// Redraws every control after the whole state changed.
function refreshAll() {
  applyVolume(); renderVolume();
  applyFilter(); renderFilter();
  applyFxParams(); applyFx(); renderFx();
  renderBank(); renderBpm(); renderQuant(); renderSync();
  renderSheet();
}

$('backupInput').addEventListener('change', async () => {
  const f = $('backupInput').files[0];
  $('backupInput').value = '';
  if (!f || !confirm('Se cambiarán los sonidos y ajustes de este dispositivo por los de la copia. ¿Seguir?')) return;
  try {
    const n = await restoreBackup(f);
    toast(`Copia restaurada (${n} ${n === 1 ? 'sonido tuyo' : 'sonidos tuyos'}).`);
    refreshAll();
  } catch (e) {
    toast('No se ha restaurado: ' + (e && e.message ? e.message : 'archivo no válido'));
  }
});

// ---------- settings sheet ----------
function openSheet() {
  releaseAll();
  renderSheet();
  $('sheet').classList.remove('hidden');
  startWebMidi();
}
function closeSheet() {
  cancelLearn();
  $('sheet').classList.add('hidden');
}
$('settingsBtn').addEventListener('click', openSheet);
$('sheetClose').addEventListener('click', closeSheet);
$('sheet').addEventListener('pointerdown', (e) => { if (e.target === $('sheet')) closeSheet(); });

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

let fileTarget = -1;
$('fileInput').addEventListener('change', async () => {
  const f = $('fileInput').files[0];
  $('fileInput').value = '';
  if (!f || fileTarget < 0) return;
  try {
    await setCustomSample(fileTarget, f);
    toast(`Cargado en ${'ABCD'[Math.floor(fileTarget / NPADS)]}${fileTarget % NPADS + 1}: ${f.name}`);
  } catch (e) {
    toast('No se pudo cargar: ' + (e && e.message ? e.message : 'formato no compatible'));
  }
  renderBank();
  renderSheet();
});

function renderSheet() {
  const body = $('sheetBody');
  body.textContent = '';

  // Sounds
  const s1 = el('section', 'sec');
  s1.append(el('h3', null, 'Sonidos'), el('p', 'hint', 'Cambia el sonido de cualquier pad por uno tuyo (WAV, MP3, M4A, AIFF; hasta 30 s). Se guarda en este dispositivo.'));
  BANKS.forEach((b, bk) => {
    const grid = el('div', 'snd-grid');
    grid.style.setProperty('--c', b.color);
    grid.append(el('div', 'snd-bank', 'ABCD'[bk] + ' · ' + b.label));
    for (let p = 0; p < NPADS; p++) {
      const i = bk * NPADS + p;
      const row = el('div', 'snd');
      row.append(el('span', 'snd-name', `${p + 1}  ${soundName(i)}`));
      const load = el('button', 'chip', 'CARGAR…');
      load.onclick = () => { fileTarget = i; $('fileInput').click(); };
      row.append(load);
      if (state.sounds[i].custom) {
        const reset = el('button', 'chip ghost', 'ORIGINAL');
        reset.onclick = async () => { await resetSample(i); renderBank(); renderSheet(); };
        row.append(reset);
      }
      grid.append(row);
    }
    s1.append(grid);
  });
  body.append(s1);

  // Backup
  const sc = el('section', 'sec');
  sc.append(el('h3', null, 'Copia de seguridad'));
  sc.append(el('p', 'hint', 'Guarda tus sonidos, ajustes y mapeo MIDI en un archivo. Sirve para pasarlos a otro iPad o de la app de GitHub a la del puente.'));
  const save = el('button', 'chip', 'GUARDAR COPIA');
  save.onclick = async () => {
    try {
      const file = await makeBackup();
      // Reading the sounds can outlast the tap that iOS needs to open the share sheet.
      toast('Copia lista.', 'GUARDAR', () => saveFile(file), 0);
    } catch (e) { toast('No se ha podido hacer la copia.'); }
  };
  const restore = el('button', 'chip ghost', 'RESTAURAR…');
  restore.onclick = () => $('backupInput').click();
  sc.append(save, restore);
  body.append(sc);

  // MIDI
  const s2 = el('section', 'sec');
  s2.append(el('h3', null, 'MIDI'));
  s2.append(el('p', 'hint', 'Conecta tu mesa Pioneer (DJM) o un controlador por USB al Mac del puente y abre la app desde el puente. En Chrome o Edge también funciona conectado directamente. Para sincronizar el tempo con una DJM: activa MIDI en la mesa, pulsa START y toca MIDI en SYNC.'));
  s2.append(el('div', 'ports', ''));
  const list = el('div', 'map');
  MIDI_TARGETS.forEach((t) => {
    const row = el('div', 'map-row');
    row.append(el('span', 'map-name', t.name));
    const keys = Object.keys(state.midiMap).filter((k) => state.midiMap[k] === t.id);
    row.append(el('span', 'map-key', keys.length ? keys.map(fmtKey).join(', ') : '—'));
    const learn = el('button', 'chip', 'APRENDER');
    learn.onclick = () => startLearn(t.id, learn);
    row.append(learn);
    list.append(row);
  });
  s2.append(list);
  const resetMap = el('button', 'chip ghost', 'RESTAURAR MAPEO');
  resetMap.onclick = () => { state.midiMap = { ...DEFAULT_MAP }; saveState(); renderSheet(); };
  s2.append(resetMap);
  body.append(s2);

  // Calibration
  const s3 = el('section', 'sec');
  s3.append(el('h3', null, 'Calibración'));
  const ms = (v) => (v >= 0 ? '+' : '') + Math.round(v * 1000) + ' ms';
  s3.append(el('p', 'hint', `Ajustes de fase guardados con NUDGE · AUTO ${ms(state.autoOffset)} · LINK ${ms(state.linkOffset)} · MIDI ${ms(state.clockOffset)}`));
  s3.append(el('p', 'hint', 'Para calibrar LINK: enciende el clic, escúchalo en el cue junto al tema de Traktor o Rekordbox y mueve NUDGE hasta que el clic caiga encima del bombo.'));
  const clickBtn = el('button', 'chip' + (metro.on ? ' on' : ''), metro.on ? 'CLIC EN CADA BEAT: ON' : 'CLIC EN CADA BEAT: OFF');
  clickBtn.onclick = () => { metro.on = !metro.on; metro.next = -1; renderSheet(); };
  const resetCal = el('button', 'chip ghost', 'PONER A CERO');
  resetCal.onclick = () => { state.autoOffset = state.linkOffset = state.clockOffset = 0; saveState(); renderSheet(); };
  s3.append(clickBtn, resetCal);
  body.append(s3);

  // Bridge
  const sb = el('section', 'sec');
  sb.append(el('h3', null, 'Puente (Mac)'));
  sb.append(el('p', 'hint', bridgeServed
    ? `Abierta desde el puente · ${bridge.connected ? 'conectada' : 'sin conexión'}`
    : `LINK abre ${state.bridgeUrl}`));
  const editUrl = el('button', 'chip ghost', 'CAMBIAR DIRECCIÓN');
  editUrl.onclick = () => {
    const v = prompt('Dirección del puente (la que muestra la ventana del Mac)', state.bridgeUrl);
    if (v == null) return;
    const url = v.trim().replace(/^(?!http:\/\/)/, 'http://').replace(/\/?$/, '/');
    if (!/^http:\/\/[^\s/]+\/$/.test(url)) { toast('Dirección no válida'); return; }
    state.bridgeUrl = url;
    saveState();
    renderSheet();
  };
  sb.append(editUrl);
  body.append(sb);

  // Keyboard + about
  const s4 = el('section', 'sec');
  s4.append(el('h3', null, 'Teclado'));
  s4.append(el('p', 'hint', '1–4 pads · Q W E R T roll 1/1…1/16 · ESPACIO tap · F efecto · B banco siguiente'));
  s4.append(el('p', 'hint dim', `ROLLPAD ${VERSION}`));
  body.append(s4);

  renderMidiPorts();
}

function fmtKey(k) {
  const m = /^([nc])([0-9*]+)\.(\d+)$/.exec(k);
  if (!m) return k;
  const ch = m[2] === '*' ? '' : ' ch' + (+m[2] + 1);
  return (m[1] === 'n' ? 'Nota ' : 'CC ') + m[3] + ch;
}

function renderMidiPorts() {
  const box = document.querySelector('#sheetBody .ports');
  if (!box) return;
  const names = [...bridge.ports.map((n) => n + ' (puente)'), ...midi.web];
  box.textContent = names.length ? 'Dispositivos: ' + names.join(' · ') : (bridge.connected ? 'El puente no ve ningún dispositivo MIDI.' : 'Ningún dispositivo MIDI conectado.');
}

function startLearn(id, btn) {
  cancelLearn();
  midi.learn = id;
  midi.learnEl = btn;
  btn.textContent = 'MUEVE UN CONTROL…';
  btn.classList.add('learning');
}
function cancelLearn() {
  if (midi.learnEl) { midi.learnEl.textContent = 'APRENDER'; midi.learnEl.classList.remove('learning'); }
  midi.learn = null;
  midi.learnEl = null;
}
function learnAssign(key) {
  const id = midi.learn;
  for (const k of Object.keys(state.midiMap)) if (state.midiMap[k] === id) delete state.midiMap[k];
  delete state.midiMap[key];
  delete state.midiMap[key.replace(/^([nc])\d+/, '$1*')];
  state.midiMap[key] = id;
  saveState();
  cancelLearn();
  renderSheet();
}

// ---------- display loop ----------
const beatEls = [...$('beats').children];
const tapEl = $('tap');
let lastFrame = performance.now(), lastBeat = -1, lastTapOn = false;
function frame(now) {
  const dt = (now - lastFrame) / 1000;
  lastFrame = now;
  if (nudgeDir) shiftPhase(-nudgeDir * dt * NUDGE_RATE);
  renderMeter();

  const h = heardNow();
  const pos = (h - anchor) / spb();
  const beat = ((Math.floor(pos) % 4) + 4) % 4;
  const tapOn = pos - Math.floor(pos) < 0.15;
  if (beat !== lastBeat) { lastBeat = beat; beatEls.forEach((e, k) => e.classList.toggle('on', k === beat)); }
  if (tapOn !== lastTapOn) { lastTapOn = tapOn; tapEl.classList.toggle('beat', tapOn); }

  // Pad flashes run on the compositor (no layout), timed to when the hit is heard.
  for (let k = flashQueue.length - 1; k >= 0; k--) {
    if (flashQueue[k].time > h) continue;
    const g = padGlows[flashQueue[k].pad];
    flashQueue.splice(k, 1);
    if (g.animate) g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 170, easing: 'ease-out' });
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------- power / lifecycle ----------
const power = $('power');
const powerBtn = $('powerBtn');
const powerMsg = $('powerMsg');
let wakeLock = null;
let silentEl = null;

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator && document.visibilityState === 'visible') {
      wakeLock = await navigator.wakeLock.request('screen');
    }
  } catch (e) { /* not allowed */ }
}

// Keeps Web Audio audible with the silent switch on, where audioSession is missing.
function silentLoop() {
  if (silentEl) return;
  const n = 8000, buf = new ArrayBuffer(44 + n * 2), dv = new DataView(buf);
  const str = (o, s) => { for (let k = 0; k < s.length; k++) dv.setUint8(o + k, s.charCodeAt(k)); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, 8000, true); dv.setUint32(28, 16000, true); dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true); str(36, 'data'); dv.setUint32(40, n * 2, true);
  silentEl = new Audio(URL.createObjectURL(new Blob([buf], { type: 'audio/wav' })));
  silentEl.loop = true;
  silentEl.setAttribute('playsinline', '');
  silentEl.play().catch(() => {});
}

async function powerOn() {
  try {
    if (navigator.audioSession) navigator.audioSession.type = auto.on ? 'play-and-record' : 'playback';
    else silentLoop();
  } catch (e) { silentLoop(); }
  try { await ctx.resume(); } catch (e) { /* retry on next tap */ }
  if (ctx.state === 'running') {
    if (!anchor) anchor = heardNow();
    power.classList.add('hidden');
    geo = null;
    requestWakeLock();
  }
}
powerBtn.addEventListener('click', powerOn);

function showPower(msg) {
  releaseAll();
  powerMsg.textContent = msg;
  power.classList.remove('hidden');
}

let loaded = false;
// iOS may interrupt the context briefly (e.g. when the mic starts): try to resume first.
ctx.onstatechange = () => {
  if (ctx.state === 'running' || document.visibilityState !== 'visible' || !loaded) return;
  setTimeout(() => {
    ctx.resume().catch(() => {}).finally(() => {
      if (ctx.state !== 'running') showPower('Audio en pausa. Toca para reanudar.');
    });
  }, 200);
};
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { releaseAll(); saveNow(); return; }
  bridge.lastSeen = performance.now();   // timers were asleep: give the bridge a fresh chance
  if (ctx.state !== 'running') showPower('Audio en pausa. Toca para reanudar.');
  else requestWakeLock();
});
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('contextmenu', (e) => e.preventDefault());

powerBtn.disabled = true;
Promise.all([loadDefaults(), loadCustom()]).then(([, failed]) => {
  loaded = true;
  if (failed) toast('No se han podido leer algunos sonidos tuyos. Cierra y vuelve a abrir la app: no se han borrado.', null, null, 8000);
  renderBank();
  powerBtn.disabled = false;
  powerMsg.textContent = 'Toca ON para encender el audio';
}).catch((err) => {
  powerMsg.textContent = 'No se pudieron cargar los sonidos: ' + err.message;
});

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
// Opened from the bridge: connect, and follow Traktor straight away.
if (bridgeServed) { bridgeConnect(); setLink(true); }
// Web MIDI asks for permission in some browsers, so only start it where it is cheap.
if (navigator.requestMIDIAccess && navigator.permissions) {
  navigator.permissions.query({ name: 'midi' }).then((p) => { if (p.state === 'granted') startWebMidi(); }).catch(() => {});
}
renderBank();
applyFxParams();
applyFx();
renderSync();
recompute();
