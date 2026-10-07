// All sound is synthesised: a starter, a flat-six catching and settling to idle,
// rain, and a couple of small interface ticks. No audio files.
export function createSound() {
  let ctx = null, master = null, engine = null, rainGain = null, noiseBuf = null;
  let enabled = false;

  function noise() {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf; src.loop = true;
    return src;
  }

  function init() {
    if (ctx) return;
    // iOS mutes Web Audio with the ringer switch unless the page asks for playback
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp).connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    rainGain = ctx.createGain(); rainGain.gain.value = 0;
    const rf = ctx.createBiquadFilter(); rf.type = 'bandpass'; rf.frequency.value = 5200; rf.Q.value = 0.5;
    const rn = noise(); rn.connect(rf).connect(rainGain).connect(master); rn.start();
  }

  // Safari and iOS only let audio start from inside a tap, click or key press.
  // Call this from those handlers; it is harmless to call repeatedly.
  let primed = false;
  function unlock() {
    init();
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    if (!primed) {
      primed = true;
      const s = ctx.createBufferSource();
      s.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      s.connect(ctx.destination); s.start(0);
    }
  }

  function setEnabled(on) {
    enabled = on;
    if (on) unlock();
    if (master) master.gain.setTargetAtTime(on ? 0.9 : 0, ctx.currentTime, 0.08);
  }

  // quick = join an engine that is already running (sound switched on after a silent start)
  function ignite(quick = false) {
    if (!enabled || engine) return;
    const t = ctx.currentTime;
    if (quick) return startEngine(t, true);
    // starter motor
    const so = ctx.createOscillator(); so.type = 'sawtooth'; so.frequency.setValueAtTime(92, t); so.frequency.linearRampToValueAtTime(118, t + 0.8);
    const chop = ctx.createOscillator(); chop.type = 'square'; chop.frequency.value = 13;
    const chopG = ctx.createGain(); chopG.gain.value = 0.5;
    const sg = ctx.createGain(); sg.gain.setValueAtTime(0, t); sg.gain.linearRampToValueAtTime(0.16, t + 0.05); sg.gain.setValueAtTime(0.16, t + 0.78); sg.gain.linearRampToValueAtTime(0, t + 0.9);
    const sf = ctx.createBiquadFilter(); sf.type = 'bandpass'; sf.frequency.value = 780; sf.Q.value = 1.2;
    const am = ctx.createGain(); am.gain.value = 0.5;
    chop.connect(chopG).connect(am.gain);
    so.connect(sf).connect(am).connect(sg).connect(master);
    so.start(t); chop.start(t); so.stop(t + 1); chop.stop(t + 1);

    startEngine(t + 0.82, false);
  }

  // engine: three detuned voices, firing-order tremolo, low-passed
  function startEngine(t1, quick) {
    const out = ctx.createGain(); out.gain.setValueAtTime(0, t1);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.9;
    if (quick) {
      out.gain.linearRampToValueAtTime(0.16, t1 + 0.6);
      lp.frequency.setValueAtTime(190, t1);
    } else {
      out.gain.linearRampToValueAtTime(0.75, t1 + 0.12); out.gain.exponentialRampToValueAtTime(0.16, t1 + 2.6);
      lp.frequency.setValueAtTime(260, t1); lp.frequency.linearRampToValueAtTime(900, t1 + 0.35); lp.frequency.exponentialRampToValueAtTime(190, t1 + 2.4);
    }
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const x = i / 128 - 1; curve[i] = Math.tanh(x * 2.6); }
    shaper.curve = curve;
    const trem = ctx.createGain(); trem.gain.value = 0.7;
    const lfo = ctx.createOscillator(); lfo.type = 'sawtooth';
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.3;
    lfo.connect(lfoG).connect(trem.gain);
    const voices = [[1, 'sawtooth', 0.5], [1.5, 'sawtooth', 0.28], [0.5, 'square', 0.3], [3.02, 'triangle', 0.12]].map(([mul, type, g]) => {
      const o = ctx.createOscillator(); o.type = type;
      const vg = ctx.createGain(); vg.gain.value = g;
      o.connect(vg).connect(shaper); o.start(t1);
      return { o, mul };
    });
    shaper.connect(trem).connect(lp).connect(out).connect(master);
    lfo.start(t1);
    const setF = (f, when, ramp) => {
      for (const v of voices) v.o.frequency[ramp](f * v.mul, when);
      lfo.frequency[ramp](f * 3, when);
    };
    if (quick) setF(41, t1, 'setValueAtTime');
    else {
      setF(28, t1, 'setValueAtTime');
      setF(96, t1 + 0.32, 'linearRampToValueAtTime');
      setF(41, t1 + 2.2, 'exponentialRampToValueAtTime');
    }
    engine = { voices, lfo, lp, out, ready: t1 + (quick ? 0.6 : 2.4) };
  }

  // 0..1, driven by scroll speed: the idle lifts a little as the car turns
  function rev(v) {
    if (!engine || !enabled || !Number.isFinite(v) || ctx.currentTime < engine.ready) return;
    const f = 41 + v * 34, t = ctx.currentTime;
    for (const o of engine.voices) o.o.frequency.setTargetAtTime(f * o.mul, t, 0.12);
    engine.lfo.frequency.setTargetAtTime(f * 3, t, 0.12);
    engine.lp.frequency.setTargetAtTime(190 + v * 520, t, 0.12);
    engine.out.gain.setTargetAtTime(0.16 + v * 0.14, t, 0.15);
  }

  function rain(level) {
    if (!rainGain || !enabled) return;
    rainGain.gain.setTargetAtTime(level * 0.11, ctx.currentTime, 0.2);
  }

  function tick(freq = 1800, vol = 0.05) {
    if (!enabled) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(freq * 0.5, t + 0.06);
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
    o.connect(g).connect(master); o.start(t); o.stop(t + 0.1);
  }

  function impact() {
    if (!enabled) return;
    const t = ctx.currentTime;
    const n = noise();
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.setValueAtTime(2600, t); f.frequency.exponentialRampToValueAtTime(500, t + 0.25); f.Q.value = 2;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.22, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    n.connect(f).connect(g).connect(master); n.start(t); n.stop(t + 0.35);
  }

  return { setEnabled, unlock, ignite, rev, rain, tick, impact, get enabled() { return enabled; }, get running() { return !!ctx && ctx.state === 'running'; } };
}
