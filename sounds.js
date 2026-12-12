'use strict';
// Sounds built in code at start-up: the app ships with no third-party samples,
// so every bank can be sold without licensing anything.
const SYNTH = (() => {
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const SR = 44100;

  function render(dur, build) {
    const oc = new OAC(2, Math.ceil(dur * SR), SR);
    build(oc, oc.destination);
    return new Promise((ok, fail) => {
      oc.oncomplete = (e) => ok(e.renderedBuffer);
      const p = oc.startRendering();
      if (p && p.then) p.then(ok, fail);
    }).then(normalize);
  }

  // Same level as the bundled drum samples (peak about -13 dBFS), so the mixer gain set
  // for the drums suits every bank; long sustained sounds are held down by their RMS.
  const PEAK = 0.24, MAX_RMS = 0.06;
  function normalize(buf) {
    let peak = 0, sum = 0, n = 0;
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < d.length; i++) { peak = Math.max(peak, Math.abs(d[i])); sum += d[i] * d[i]; }
      n += d.length;
    }
    if (peak > 0) {
      const g = Math.min(PEAK / peak, MAX_RMS / Math.sqrt(sum / n));
      for (let c = 0; c < buf.numberOfChannels; c++) {
        const d = buf.getChannelData(c);
        for (let i = 0; i < d.length; i++) d[i] *= g;
      }
    }
    return buf;
  }

  function noise(oc, dur) {
    const b = oc.createBuffer(2, Math.ceil(dur * oc.sampleRate), oc.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const s = oc.createBufferSource();
    s.buffer = b;
    s.start(0);
    return s;
  }

  function osc(oc, type, freq) {
    const o = oc.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.start(0);
    return o;
  }

  function filt(oc, type, freq, q = 0.707) {
    const f = oc.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  }

  // Percussive envelope: attack, then exponential decay to silence.
  function env(oc, attack, decay, peak = 1, at = 0) {
    const g = oc.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + Math.max(attack, 0.0005));
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    return g;
  }

  function chain(...nodes) {
    for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
    return nodes[nodes.length - 1];
  }

  function crash(oc, out) {
    chain(noise(oc, 1.8), filt(oc, 'highpass', 3500), env(oc, 0.001, 1.6), out);
    chain(noise(oc, 1.8), filt(oc, 'bandpass', 5200, 1.2), env(oc, 0.001, 0.9, 0.6), out);
  }

  const RECIPES = {
    rim: [0.12, (oc, out) => {
      chain(osc(oc, 'triangle', 1750), env(oc, 0.0005, 0.03), out);
      chain(noise(oc, 0.12), filt(oc, 'bandpass', 3000, 3), env(oc, 0.0005, 0.02, 0.6), out);
    }],
    tom: [0.6, (oc, out) => {
      const o = osc(oc, 'sine', 180);
      o.frequency.setValueAtTime(180, 0);
      o.frequency.exponentialRampToValueAtTime(85, 0.3);
      chain(o, env(oc, 0.002, 0.45), out);
      chain(noise(oc, 0.05), filt(oc, 'lowpass', 2500), env(oc, 0.0005, 0.02, 0.3), out);
    }],
    shaker: [0.2, (oc, out) => {
      chain(noise(oc, 0.2), filt(oc, 'bandpass', 7000, 1.5), filt(oc, 'highpass', 4000), env(oc, 0.02, 0.1, 0.8), out);
    }],
    openhat: [0.6, (oc, out) => {
      const bp = filt(oc, 'bandpass', 10000, 0.8);
      const sum = oc.createGain();
      sum.gain.value = 0.2;
      [2, 3, 4.16, 5.43, 6.79, 8.21].forEach((r) => osc(oc, 'square', 40 * r).connect(sum));
      chain(sum, bp, filt(oc, 'highpass', 7000), env(oc, 0.001, 0.45), out);
      chain(noise(oc, 0.6), filt(oc, 'highpass', 8000), env(oc, 0.001, 0.35, 0.4), out);
    }],
    riser: [1.3, (oc, out) => {
      const bp = filt(oc, 'bandpass', 400, 4);
      bp.frequency.setValueAtTime(400, 0);
      bp.frequency.exponentialRampToValueAtTime(9000, 1.2);
      const g = oc.createGain();
      g.gain.setValueAtTime(0, 0);
      g.gain.linearRampToValueAtTime(1, 1.2);
      g.gain.linearRampToValueAtTime(0, 1.25);
      chain(noise(oc, 1.3), bp, g, out);
    }],
    laser: [0.3, (oc, out) => {
      const o = osc(oc, 'sawtooth', 3000);
      o.frequency.setValueAtTime(3000, 0);
      o.frequency.exponentialRampToValueAtTime(120, 0.22);
      chain(o, filt(oc, 'lowpass', 6000), env(oc, 0.001, 0.25), out);
    }],
    siren: [1.2, (oc, out) => {
      const o = osc(oc, 'square', 900);
      const lfo = osc(oc, 'sine', 3);
      const depth = oc.createGain();
      depth.gain.value = 300;
      lfo.connect(depth).connect(o.frequency);
      const g = oc.createGain();
      g.gain.setValueAtTime(0, 0);
      g.gain.linearRampToValueAtTime(0.5, 0.02);
      g.gain.setValueAtTime(0.5, 1.0);
      g.gain.linearRampToValueAtTime(0, 1.2);
      chain(o, filt(oc, 'lowpass', 3000), g, out);
    }],
    crash: [1.8, crash],
    sub808: [1.2, (oc, out) => {
      const o = osc(oc, 'sine', 120);
      o.frequency.setValueAtTime(120, 0);
      o.frequency.exponentialRampToValueAtTime(50, 0.08);
      const sh = oc.createWaveShaper();
      const curve = new Float32Array(1024);
      for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh(2.2 * (i / 511.5 - 1));
      sh.curve = curve;
      chain(o, env(oc, 0.002, 1.1), sh, out);
    }],
    stab: [0.5, (oc, out) => {
      const lp = filt(oc, 'lowpass', 6000, 4);
      lp.frequency.setValueAtTime(6000, 0);
      lp.frequency.exponentialRampToValueAtTime(800, 0.25);
      const sum = oc.createGain();
      sum.gain.value = 0.15;
      [220, 261.63, 329.63, 392].forEach((f) => {
        osc(oc, 'sawtooth', f * 0.997).connect(sum);
        osc(oc, 'sawtooth', f * 1.003).connect(sum);
      });
      chain(sum, lp, env(oc, 0.003, 0.35), out);
    }],
    cowbell: [0.4, (oc, out) => {
      const sum = oc.createGain();
      sum.gain.value = 0.4;
      osc(oc, 'square', 587).connect(sum);
      osc(oc, 'square', 845).connect(sum);
      chain(sum, filt(oc, 'bandpass', 2640, 1), env(oc, 0.001, 0.35), out);
    }],
    revcrash: [1.8, crash],
  };

  async function make(name) {
    const r = RECIPES[name];
    if (!r) throw new Error('Sonido desconocido: ' + name);
    const buf = await render(r[0], r[1]);
    if (name === 'revcrash') {
      for (let c = 0; c < buf.numberOfChannels; c++) buf.getChannelData(c).reverse();
    }
    return buf;
  }

  return { make };
})();
