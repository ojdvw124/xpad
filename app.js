'use strict';

// ---------- config ----------
const PADS = [
  { id: 'kick',  name: 'KICK',   file: 'samples/kick.wav' },
  { id: 'snare', name: 'SNARE',  file: 'samples/snare.wav' },
  { id: 'clap',  name: 'CLAP',   file: 'samples/clap.wav' },
  { id: 'hihat', name: 'HI-HAT', file: 'samples/hihat.wav' },
];
// Roll values in beats (1/1 = one beat).
const DIVS = [
  { label: '1/1',  beats: 1 },
  { label: '1/2',  beats: 1 / 2 },
  { label: '1/4',  beats: 1 / 4 },
  { label: '1/8',  beats: 1 / 8 },
  { label: '1/16', beats: 1 / 16 },
];
const BPM_MIN = 60, BPM_MAX = 200;
const LOOKAHEAD = 0.04;      // seconds scheduled ahead
const TICK_MS = 8;
const NUDGE_RATE = 0.04;     // phase shift per second while nudge is held (4%)
const NUDGE_STEP = 0.005;    // phase shift per nudge tap
const STORE_KEY = 'xpad-v1';

// ---------- state ----------
const state = {
  bpm: 128,
  volume: 0.875,             // 0.875 = 0 dB
  quantize: true,
  autoOffset: 0,             // AUTO BPM phase calibration, set with NUDGE
  linkOffset: 0,             // Traktor LINK phase calibration, set with NUDGE
  pads: PADS.map(() => ({ pitch: 0, decay: 1 })),
};
loadState();

function loadState() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (!s) return;
    if (typeof s.bpm === 'number') state.bpm = clamp(s.bpm, BPM_MIN, BPM_MAX);
    if (typeof s.volume === 'number') state.volume = clamp(s.volume, 0, 1);
    if (typeof s.quantize === 'boolean') state.quantize = s.quantize;
    if (typeof s.autoOffset === 'number') state.autoOffset = clamp(s.autoOffset, -0.3, 0.3);
    if (typeof s.linkOffset === 'number') state.linkOffset = clamp(s.linkOffset, -0.3, 0.3);
    if (Array.isArray(s.pads)) s.pads.forEach((p, i) => {
      if (!state.pads[i] || !p) return;
      if (typeof p.pitch === 'number') state.pads[i].pitch = clamp(p.pitch, -12, 12);
      if (typeof p.decay === 'number') state.pads[i].decay = clamp(p.decay, 0, 1);
    });
  } catch (e) { /* storage unavailable */ }
}

let saveTimer = 0;
function saveState() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
  }, 300);
}

function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
const $ = (id) => document.getElementById(id);

// ---------- audio graph ----------
const AC = window.AudioContext || window.webkitAudioContext;
const ctx = new AC({ latencyHint: 'interactive' });
const master = ctx.createGain();
const limiter = ctx.createDynamicsCompressor();
limiter.threshold.value = -1;
limiter.knee.value = 0;
limiter.ratio.value = 20;
limiter.attack.value = 0.001;
limiter.release.value = 0.08;
master.connect(limiter).connect(ctx.destination);

function volumeDb(v) { return v <= 0 ? -Infinity : -42 + 48 * v; }
function applyVolume() {
  const db = volumeDb(state.volume);
  master.gain.setTargetAtTime(db === -Infinity ? 0 : Math.pow(10, db / 20), ctx.currentTime, 0.01);
}
applyVolume();

const buffers = [];
async function loadSamples() {
  await Promise.all(PADS.map(async (p, i) => {
    const res = await fetch(p.file);
    const data = await res.arrayBuffer();
    buffers[i] = await new Promise((ok, fail) => ctx.decodeAudioData(data, ok, fail));
  }));
}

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
const lastVoice = PADS.map(() => null);
const pending = PADS.map(() => []);   // voices not yet ended
const lastHit = PADS.map(() => -1);   // start time of last scheduled hit
const flashQueue = [];
const ownHits = [];                   // start times of our own hits, masked out of AUTO BPM

function playVoice(i, t) {
  const buf = buffers[i];
  if (!buf) return;
  const p = state.pads[i];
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
  saveState();
}

// ---------- rolls ----------
const rolls = PADS.map(() => null);  // { div, first }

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
}
setInterval(tick, TICK_MS);

// ---------- build UI ----------
const padEls = [];
const cellEls = [];

PADS.forEach((p, i) => {
  const ch = document.createElement('div');
  ch.className = 'channel';
  const kp = document.createElement('div');
  const kd = document.createElement('div');
  ch.append(kp, kd);
  $('channels').append(ch);
  makeKnob(kp, {
    label: 'PITCH', min: -12, max: 12, def: 0, bipolar: true,
    get: () => state.pads[i].pitch,
    set: (v) => { state.pads[i].pitch = Math.abs(v) < 0.15 ? 0 : Math.round(v * 10) / 10; },
    fmt: (v) => (v > 0 ? '+' : '') + v.toFixed(1) + ' st',
  });
  makeKnob(kd, {
    label: 'DECAY', min: 0, max: 1, def: 1,
    get: () => state.pads[i].decay,
    set: (v) => { state.pads[i].decay = v; },
    fmt: (v) => Math.round(v * 100) + '%',
  });

  const pad = document.createElement('div');
  pad.className = 'pad';
  pad.dataset.pad = i;
  pad.innerHTML = `<span class="pad-led"></span><span class="pad-name">${p.name}</span>`;
  $('pads').append(pad);
  padEls.push(pad);
});

DIVS.forEach((d, k) => {
  const c = document.createElement('div');
  c.className = 'cell';
  c.dataset.cell = k;
  c.textContent = d.label;
  $('strip').append(c);
  cellEls.push(c);
});

makeKnob($('volume'), {
  label: 'VOLUME', min: 0, max: 1, def: 0.875,
  get: () => state.volume,
  set: (v) => { state.volume = v; applyVolume(); },
  fmt: (v) => {
    const db = volumeDb(v);
    return db === -Infinity ? '−∞ dB' : (db > 0 ? '+' : '') + db.toFixed(1) + ' dB';
  },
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
}

// ---------- pads + strip touch ----------
const pointers = new Map();  // pointerId -> { pad: index|null, cell: index|null }
let lastPad = 0;

function hitTest(x, y) {
  const el = document.elementFromPoint(x, y);
  if (!el) return { pad: null, cell: null };
  const pad = el.closest('.pad');
  const cell = el.closest('.cell');
  return {
    pad: pad ? +pad.dataset.pad : null,
    cell: cell ? +cell.dataset.cell : null,
  };
}

function onSurfaceDown(e) {
  const h = hitTest(e.clientX, e.clientY);
  if (h.pad == null && h.cell == null) return;
  e.preventDefault();
  if (h.pad != null) {
    pointers.set(e.pointerId, { pad: h.pad, cell: null, seq: 0 });
    lastPad = h.pad;
    // While a roll is running the new pad takes it over on the beat, so no off-grid hit.
    if (!rolls.some(Boolean)) playVoice(h.pad, ctx.currentTime);
  } else {
    pointers.set(e.pointerId, { pad: null, cell: h.cell, seq: ++touchSeq });
  }
  recompute();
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
function onSurfaceUp(e) {
  if (!pointers.delete(e.pointerId)) return;
  recompute();
}
$('pads').addEventListener('pointerdown', onSurfaceDown);
$('strip').addEventListener('pointerdown', onSurfaceDown);
window.addEventListener('pointermove', onSurfaceMove);
window.addEventListener('pointerup', onSurfaceUp);
window.addEventListener('pointercancel', onSurfaceUp);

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
  PADS.forEach((_, i) => { if (rolls[i]) ref = Math.max(ref, lastStarted(i)); });
  PADS.forEach((_, i) => { if (!targets.includes(i)) stopRoll(i); });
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
  recompute();
}

// ---------- tempo controls ----------
function renderBpm() { $('bpm').textContent = state.bpm.toFixed(1); }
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
// While locked to Traktor the tempo comes from Traktor, so TAP and -/+ do nothing.
repeatButton($('bpmDown'), () => { if (linkLocked()) return; stopAuto(); setBpm(state.bpm - 0.1); });
repeatButton($('bpmUp'), () => { if (linkLocked()) return; stopAuto(); setBpm(state.bpm + 0.1); });

let taps = [];
holdButton($('tap'), (e) => {
  if (linkLocked()) return;
  stopAuto();
  const t = heardAt(e.timeStamp);
  if (taps.length && t - taps[taps.length - 1] > 2) taps = [];
  taps.push(t);
  if (taps.length > 8) taps.shift();
  const n = taps.length - 1;
  if (n >= 1) {
    const bpm = 60 * n / (taps[n] - taps[0]);
    if (bpm >= BPM_MIN && bpm <= BPM_MAX) {
      state.bpm = Math.round(bpm * 10) / 10;
      renderBpm();
      saveState();
    }
  }
  // Phase: average the taps against the new grid.
  const s = spb();
  let sum = 0;
  taps.forEach((tt, k) => { sum += tt - (k - n) * s; });
  anchor = sum / taps.length;
});

let nudgeDir = 0;
function nudge(el, dir) {
  holdButton(el, () => { shiftPhase(-dir * NUDGE_STEP); nudgeDir = dir; }, () => { nudgeDir = 0; saveState(); });
}
nudge($('nudgeFwd'), 1);
nudge($('nudgeBack'), -1);

// With AUTO or LINK on, nudging also calibrates their phase (and is remembered).
function shiftPhase(d) {
  anchor += d;
  if (auto.on) state.autoOffset = clamp(state.autoOffset + d, -0.3, 0.3);
  if (linkLocked()) state.linkOffset = clamp(state.linkOffset + d, -0.3, 0.3);
}

function renderQuant() {
  const b = $('quant');
  b.textContent = state.quantize ? 'ON' : 'OFF';
  b.classList.toggle('on', state.quantize);
}
holdButton($('quant'), () => { state.quantize = !state.quantize; renderQuant(); saveState(); });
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
    setTimeout(renderAuto, 2000);
    return;
  }
  renderAuto();
}

function stopAuto() {
  if (!auto.on && !auto.stream) return;
  auto.nodes.forEach((n) => { try { n.disconnect(); } catch (e) { /* ignore */ } });
  if (auto.nodes[3]) auto.nodes[3].port.onmessage = null;
  if (auto.stream) auto.stream.getTracks().forEach((t) => t.stop());
  Object.assign(auto, { on: false, locked: false, stream: null, nodes: [], level: 0 });
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* ignore */ }
  renderAuto();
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
  while (ownHits.length && ownHits[0] < d.t - 2) ownHits.shift();
  for (let k = 0; k < d.flux.length; k++) {
    const t = d.t + k * d.hop;
    auto.flux[auto.count % auto.size] = isOwnSound(t) ? 0 : d.flux[k];
    auto.count++;
  }
  auto.level = auto.level * 0.8 + d.level * 0.2;
}

function analyzeAuto() {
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
  const scores = [];
  for (let lag = lagMin; lag <= lagMax; lag++) {
    const bpm = 60 / (lag * hop);
    const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 124) / 0.6, 2));
    const s = (ac(lag) + 0.5 * ac(2 * lag) + 0.25 * ac(4 * lag)) * prior;
    scores[lag] = s;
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
    renderAuto();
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
  renderAuto();
}

function setAutoText(t) { $('autoText').textContent = t; }
function renderAuto() {
  const b = $('auto');
  b.classList.toggle('on', auto.on);
  b.classList.toggle('searching', auto.on && !auto.locked);
  b.classList.toggle('locked', auto.on && auto.locked);
  setAutoText(auto.on ? (auto.locked ? 'LOCK' : 'AUTO') : 'AUTO');
}
function renderMeter() {
  const db = auto.on ? 10 * Math.log10(auto.level + 1e-12) : -100;
  $('meter').style.width = clamp((db + 70) / 60, 0, 1) * 100 + '%';
}
holdButton($('auto'), () => { if (auto.on) stopAuto(); else startAuto(); });
renderAuto();

// ---------- Traktor LINK ----------
// The bridge on the Traktor Mac (bridge/xpad_bridge.py) joins Traktor's Ableton Link
// session and sends tempo and beat position over a WebSocket. Clocks are matched with
// ping/pong (the fastest round trip wins), then the grid follows Link's beat timeline,
// bar included. Link beats are "heard" times, like our own anchor.
const LINK_SAMPLES = 30;
const LINK_SNAP = 0.03;              // phase errors above this jump, smaller ones glide

const link = {
  on: false, ws: null, connected: false, peers: 0, locked: false,
  sync: [], offset: null, pingTimer: 0, retryTimer: 0,
};
const bridgeServed = location.protocol === 'http:';

function linkLocked() { return link.on && link.locked; }

function setLink(on) {
  if (on === link.on) return;
  link.on = on;
  if (on) {
    stopAuto();
    linkConnect();
  } else {
    clearInterval(link.pingTimer);
    clearTimeout(link.retryTimer);
    if (link.ws) { link.ws.onclose = null; link.ws.close(); }
    Object.assign(link, { ws: null, connected: false, locked: false, peers: 0 });
  }
  renderLink();
}

function linkConnect() {
  if (!bridgeServed) { renderLink(); return; }
  let ws;
  try { ws = new WebSocket(`ws://${location.host}/ws`); } catch (e) { return linkRetry(); }
  link.ws = ws;
  ws.onopen = () => {
    Object.assign(link, { connected: true, sync: [], offset: null });
    // A quick burst for a first clock estimate, then a ping every second.
    for (let k = 0; k < 10; k++) setTimeout(linkPing, k * 40);
    clearInterval(link.pingTimer);
    link.pingTimer = setInterval(linkPing, 1000);
    renderLink();
  };
  ws.onmessage = (e) => {
    let m;
    try { m = JSON.parse(e.data); } catch (err) { return; }
    if (m.type === 'pong') onPong(m);
    else if (m.type === 'state') onLinkState(m);
  };
  ws.onclose = () => {
    clearInterval(link.pingTimer);
    Object.assign(link, { ws: null, connected: false, locked: false });
    renderLink();
    linkRetry();
  };
}

function linkRetry() {
  clearTimeout(link.retryTimer);
  if (link.on) link.retryTimer = setTimeout(linkConnect, 1000);
}

function linkPing() {
  if (link.ws && link.ws.readyState === 1) link.ws.send(JSON.stringify({ type: 'ping', c: performance.now() }));
}

function onPong(m) {
  const rtt = performance.now() - m.c;
  link.sync.push({ rtt, offset: m.s - (m.c + rtt / 2) });
  if (link.sync.length > LINK_SAMPLES) link.sync.shift();
  link.offset = link.sync.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset;
}

function onLinkState(m) {
  if (!link.on) return;
  link.peers = m.peers;
  const wasLocked = link.locked;
  link.locked = m.peers > 0 && link.offset != null;
  if (link.locked !== wasLocked) renderLink();
  if (!link.locked) return;

  if (Math.abs(m.tempo - state.bpm) > 1e-4) setBpmExact(m.tempo);
  const perf = m.t - link.offset;
  const target = heardAt(perf) - m.beat * spb() + state.linkOffset;
  const bar = 4 * spb();
  let err = (((target - anchor) % bar) + bar) % bar;
  if (err > bar / 2) err -= bar;
  anchor += !wasLocked || Math.abs(err) > LINK_SNAP ? err : 0.25 * err;
}

function renderLink() {
  const b = $('link');
  b.classList.toggle('on', link.on);
  b.classList.toggle('searching', link.on && !link.locked);
  b.classList.toggle('locked', linkLocked());
  let info = 'OFF';
  if (link.on) {
    if (!bridgeServed) info = 'ABRE EL PUENTE';
    else if (!link.connected) info = 'SIN PUENTE';
    else if (!link.peers) info = 'SIN TRAKTOR';
    else info = 'SYNC';
  }
  $('linkInfo').textContent = info;
  $('tap').classList.toggle('disabled', linkLocked());
}

holdButton($('link'), () => setLink(!link.on));
// Opened from the bridge: follow Traktor straight away.
if (bridgeServed) setLink(true);
renderLink();

// ---------- display loop ----------
const beatEls = [...$('beats').children];
let lastFrame = performance.now();
function frame(now) {
  const dt = (now - lastFrame) / 1000;
  lastFrame = now;
  if (nudgeDir) shiftPhase(-nudgeDir * dt * NUDGE_RATE);
  renderMeter();

  const h = heardNow();
  const pos = (h - anchor) / spb();
  const beat = ((Math.floor(pos) % 4) + 4) % 4;
  const frac = pos - Math.floor(pos);
  beatEls.forEach((el, k) => el.classList.toggle('on', k === beat));
  $('tap').classList.toggle('beat', frac < 0.15);

  for (let k = flashQueue.length - 1; k >= 0; k--) {
    if (flashQueue[k].time > h) continue;
    const el = padEls[flashQueue[k].pad];
    flashQueue.splice(k, 1);
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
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
    requestWakeLock();
  }
}
powerBtn.addEventListener('click', powerOn);

function showPower(msg) {
  releaseAll();
  powerMsg.textContent = msg;
  power.classList.remove('hidden');
}

// iOS may interrupt the context briefly (e.g. when the mic starts): try to resume first.
ctx.onstatechange = () => {
  if (ctx.state === 'running' || document.visibilityState !== 'visible' || buffers.length !== PADS.length) return;
  setTimeout(() => {
    ctx.resume().catch(() => {}).finally(() => {
      if (ctx.state !== 'running') showPower('Audio en pausa. Toca para reanudar.');
    });
  }, 200);
};
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { releaseAll(); return; }
  if (ctx.state !== 'running') showPower('Audio en pausa. Toca para reanudar.');
  else requestWakeLock();
});
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('contextmenu', (e) => e.preventDefault());

powerBtn.disabled = true;
loadSamples().then(() => {
  powerBtn.disabled = false;
  powerMsg.textContent = 'Toca ON para encender el audio';
}).catch((err) => {
  powerMsg.textContent = 'No se pudieron cargar los sonidos: ' + err.message;
});

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
recompute();
