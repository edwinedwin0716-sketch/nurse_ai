// 원시섬 0.4: 소리 파일 없이 브라우저에서 바로 만드는 효과음·환경음 (WebAudio).
//   window.SFX.play('step', {surface:'grass'}) · SFX.ambient({fire:.8, water:.3}) · SFX.toggle()
// 소리는 처음 손가락/클릭이 있을 때(unlock) 시작한다. 브라우저가 소리를 막아도 게임은 그대로 돈다.
(function () {
  'use strict';
  const KEY = 'primal_sfx';
  let on = true;
  try { const v = localStorage.getItem(KEY); if (v === '0') on = false; } catch (e) {}
  let ctx = null, master = null, amb = null, noiseBuf = null, started = 0, played = 0, failed = 0, unlocked = false;
  const ambGain = { fire: null, water: null, wind: null, night: null };
  const ambCur = { fire: 0, water: 0, wind: 0, night: 0 };

  function makeNoise(sec) {
    const n = Math.max(1, (ctx.sampleRate * sec) | 0), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  function init() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = on ? .85 : 0;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 5; comp.attack.value = .004; comp.release.value = .16;
      master.connect(comp); comp.connect(ctx.destination);
      noiseBuf = makeNoise(2);
      amb = ctx.createGain(); amb.gain.value = .9; amb.connect(master);
      started = ctx.currentTime;
      buildAmbient();
      return ctx;
    } catch (e) { ctx = null; return null; }
  }
  function unlock() {
    const c = init(); if (!c) return;
    unlocked = true;
    if (c.state === 'suspended') c.resume().catch(() => {});
  }
  function t0() { return ctx ? ctx.currentTime + .005 : 0; }

  // ---- 조각들 ----
  function gainNode(v) { const g = ctx.createGain(); g.gain.value = v; return g; }
  function osc(type, f, when, dur, opts) {
    opts = opts || {};
    const o = ctx.createOscillator(); o.type = type || 'sine';
    o.frequency.setValueAtTime(f, when);
    if (opts.to) { if (opts.curve === 'exp') o.frequency.exponentialRampToValueAtTime(Math.max(20, opts.to), when + dur); else o.frequency.linearRampToValueAtTime(Math.max(20, opts.to), when + dur); }
    if (opts.detune) o.detune.value = opts.detune;
    const g = gainNode(0);
    const peak = opts.gain == null ? .25 : opts.gain;
    const atk = opts.attack == null ? .006 : opts.attack, rel = opts.release == null ? dur * .8 : opts.release;
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(peak, when + atk);
    g.gain.exponentialRampToValueAtTime(.0008, when + Math.max(atk + .02, dur - rel * .2));
    if (opts.filter) {
      const f = ctx.createBiquadFilter(); f.type = opts.filter; f.frequency.value = opts.ff || 900; f.Q.value = opts.q == null ? 1 : opts.q;
      o.connect(g); g.connect(f); f.connect(opts.dest || master);
    } else { o.connect(g); g.connect(opts.dest || master); }
    o.start(when); o.stop(when + dur + .05);
    played++;
    return o;
  }
  function noise(when, dur, opts) {
    opts = opts || {};
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    s.playbackRate.value = opts.rate || 1;
    const f = ctx.createBiquadFilter(); f.type = opts.filter || 'bandpass';
    f.frequency.setValueAtTime(opts.freq || 900, when);
    if (opts.to) f.frequency.exponentialRampToValueAtTime(Math.max(40, opts.to), when + dur);
    f.Q.value = opts.q == null ? 1.2 : opts.q;
    const g = gainNode(0);
    const peak = opts.gain == null ? .3 : opts.gain;
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(peak, when + (opts.attack == null ? .004 : opts.attack));
    g.gain.exponentialRampToValueAtTime(.0008, when + dur);
    s.connect(f); f.connect(g); g.connect(opts.dest || master);
    s.start(when, Math.random() * 1.2); s.stop(when + dur + .03);
    played++;
    return s;
  }
  function pan(node, x) {
    if (!ctx.createStereoPanner) return node;
    const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, x)); node.connect(p); p.connect(master); return p;
  }

  // ---- 소리 목록 ----
  const S = {
    step(o) {
      const when = t0(), surf = (o && o.surface) || 'grass', walk = (o && o.run) ? 1 : 0;
      if (surf === 'water') return noise(when, .16, { filter: 'lowpass', freq: 900, to: 320, gain: .12 + walk * .06, q: .7 });
      if (surf === 'sand') return noise(when, .09, { filter: 'highpass', freq: 1800, gain: .05 + walk * .03, q: .5 });
      if (surf === 'rock') { noise(when, .07, { filter: 'bandpass', freq: 2400, q: 2.4, gain: .06 + walk * .04 }); return osc('triangle', 190, when, .05, { gain: .03, to: 120 }); }
      noise(when, .085, { filter: 'bandpass', freq: 1300 + Math.random() * 500, q: .9, gain: .045 + walk * .035 });
      noise(when, .12, { filter: 'lowpass', freq: 420, gain: .035 + walk * .02 });
    },
    swing(o) {
      const when = t0();
      noise(when, .17, { filter: 'bandpass', freq: 900, to: 2600, q: .8, gain: .09, attack: .01 });
    },
    hitflesh(o) {
      const when = t0();
      noise(when, .12, { filter: 'lowpass', freq: 700, to: 220, gain: .22, q: .6 });
      osc('sine', 120, when, .1, { gain: .16, to: 62, curve: 'exp' });
    },
    hitwood(o) {
      const when = t0();
      osc('triangle', 320, when, .12, { gain: .16, to: 150, curve: 'exp' });
      noise(when, .09, { filter: 'bandpass', freq: 1800, q: 1.6, gain: .12 });
    },
    hitstone(o) {
      const when = t0();
      noise(when, .1, { filter: 'bandpass', freq: 3200, q: 2.6, gain: .14 });
      osc('square', 780, when, .05, { gain: .05, to: 420 });
    },
    hitmetal(o) {
      const when = t0();
      osc('square', 1250, when, .18, { gain: .07, to: 900 });
      osc('sine', 1870, when, .14, { gain: .04 });
      noise(when, .08, { filter: 'highpass', freq: 3000, gain: .08 });
    },
    gather(o) {
      const when = t0();
      noise(when, .18, { filter: 'bandpass', freq: 1500, to: 700, q: .7, gain: .1 });
      osc('triangle', 520, when + .04, .1, { gain: .06, to: 700 });
    },
    pickup(o) {
      const when = t0();
      osc('sine', 660, when, .09, { gain: .09, to: 990 });
      osc('sine', 990, when + .05, .1, { gain: .05, to: 1320 });
    },
    craft(o) {
      const when = t0();
      [523, 659, 784].forEach((f, i) => osc('triangle', f, when + i * .07, .16, { gain: .1, filter: 'lowpass', ff: 2200 }));
    },
    build(o) {
      const when = t0();
      osc('sine', 95, when, .18, { gain: .2, to: 55 });
      noise(when, .14, { filter: 'lowpass', freq: 900, to: 300, gain: .16 });
      noise(when + .09, .1, { filter: 'bandpass', freq: 1600, q: 1.4, gain: .08 });
    },
    chop(o) { noise(t0(), .1, { filter: 'bandpass', freq: 900, to: 380, q: 1.1, gain: .16 }); },
    eat(o) {
      const when = t0();
      for (let i = 0; i < 3; i++) noise(when + i * .11, .09, { filter: 'bandpass', freq: 700 + Math.random() * 500, q: 1.3, gain: .1 });
      osc('sine', 240, when + .05, .12, { gain: .05, to: 180 });
    },
    drink(o) {
      const when = t0();
      for (let i = 0; i < 4; i++) osc('sine', 300 - i * 24, when + i * .1, .13, { gain: .12, to: 150 + i * 10, filter: 'lowpass', ff: 900 });
    },
    heal(o) {
      const when = t0();
      [392, 523, 659].forEach((f, i) => osc('sine', f, when + i * .06, .3, { gain: .07 }));
    },
    hurt(o) {
      const when = t0();
      osc('sawtooth', 220, when, .2, { gain: .12, to: 90, filter: 'lowpass', ff: 800 });
      noise(when, .16, { filter: 'bandpass', freq: 500, q: .7, gain: .12 });
    },
    roar(o) {
      const when = t0(), p = (o && o.pitch) || 1, len = .7 + ((o && o.len) || 0);
      osc('sawtooth', 110 * p, when, len, { gain: .16, to: 58 * p, filter: 'lowpass', ff: 620 + 300 * p, attack: .06, release: .3 });
      osc('square', 55 * p, when + .04, len * .9, { gain: .07, to: 38 * p, filter: 'lowpass', ff: 380 });
      noise(when, len, { filter: 'bandpass', freq: 420 * p, to: 180 * p, q: .8, gain: .09, attack: .08 });
    },
    bite(o) {
      const when = t0();
      noise(when, .09, { filter: 'lowpass', freq: 900, to: 200, gain: .14 });
      osc('square', 160, when, .07, { gain: .06, to: 90 });
    },
    dinoHurt(o) {
      const when = t0(), p = (o && o.pitch) || 1;
      osc('sawtooth', 300 * p, when, .28, { gain: .12, to: 140 * p, filter: 'lowpass', ff: 900 });
    },
    dinoDie(o) {
      const when = t0(), p = (o && o.pitch) || 1;
      osc('sawtooth', 260 * p, when, .7, { gain: .14, to: 60 * p, filter: 'lowpass', ff: 700, release: .4 });
      noise(when + .1, .5, { filter: 'lowpass', freq: 500, to: 120, gain: .1 });
    },
    bow(o) {
      const when = t0();
      noise(when, .12, { filter: 'bandpass', freq: 2600, to: 900, q: 1.6, gain: .08 });
      osc('triangle', 320, when, .1, { gain: .08, to: 180 });
    },
    arrowHit(o) {
      const when = t0();
      noise(when, .08, { filter: 'bandpass', freq: 2200, q: 1.4, gain: .12 });
      osc('sine', 180, when, .08, { gain: .08, to: 100 });
    },
    fireCrackle(o) {
      const when = t0();
      noise(when, .05 + Math.random() * .07, { filter: 'bandpass', freq: 1200 + Math.random() * 2200, q: 2.2, gain: .05 + Math.random() * .06 });
    },
    splash(o) {
      const when = t0();
      noise(when, .3, { filter: 'lowpass', freq: 1400, to: 380, gain: .12, q: .6 });
    },
    day(o) {
      const when = t0();
      [392, 494, 587, 784].forEach((f, i) => osc('sine', f, when + i * .13, .5, { gain: .06 }));
    },
    night(o) {
      const when = t0();
      [392, 330, 262, 196].forEach((f, i) => osc('sine', f, when + i * .15, .6, { gain: .05 }));
    },
    ui(o) { osc('sine', 720, t0(), .05, { gain: .05, to: 820 }); },
    save(o) {
      const when = t0();
      [660, 880].forEach((f, i) => osc('sine', f, when + i * .08, .18, { gain: .06 }));
    },
    dead(o) {
      const when = t0();
      [220, 175, 131].forEach((f, i) => osc('triangle', f, when + i * .22, .7, { gain: .1, filter: 'lowpass', ff: 900 }));
    },
    heartbeat(o) {
      const when = t0();
      osc('sine', 62, when, .16, { gain: .16, to: 44 });
      osc('sine', 58, when + .21, .14, { gain: .1, to: 40 });
    },
    alert(o) { osc('triangle', 880, t0(), .16, { gain: .06, to: 660 }); }
  };

  // ---- 환경음 (거리·상황에 따라 크기가 바뀐다) ----
  function buildAmbient() {
    if (!ctx || ambGain.fire) return;
    // 모닥불: 낮게 지글거리는 소리 + 불꽃 튀는 소리(위의 fireCrackle 을 게임 쪽에서 간헐적으로)
    const fireS = ctx.createBufferSource(); fireS.buffer = noiseBuf; fireS.loop = true;
    const fg = gainNode(0), ff = ctx.createBiquadFilter(); ff.type = 'bandpass'; ff.frequency.value = 520; ff.Q.value = .55;
    fireS.connect(ff); ff.connect(fg); fg.connect(amb); fireS.start();
    ambGain.fire = fg;
    // 바람: 아주 낮은 소리, 천천히 흔들림
    const windS = ctx.createBufferSource(); windS.buffer = noiseBuf; windS.loop = true;
    const wg = gainNode(0), wf = ctx.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = 320; wf.Q.value = .4;
    const lfo = ctx.createOscillator(); lfo.frequency.value = .07; const lfoG = gainNode(90); lfo.connect(lfoG); lfoG.connect(wf.frequency); lfo.start();
    windS.connect(wf); wf.connect(wg); wg.connect(amb); windS.start();
    ambGain.wind = wg;
    // 파도: 낮은 소리가 천천히 오르내림
    const seaS = ctx.createBufferSource(); seaS.buffer = noiseBuf; seaS.loop = true; seaS.playbackRate.value = .8;
    const sg = gainNode(0), sf = ctx.createBiquadFilter(); sf.type = 'lowpass'; sf.frequency.value = 700; sf.Q.value = .3;
    const lfo2 = ctx.createOscillator(); lfo2.frequency.value = .12; const lfo2G = gainNode(260); lfo2.connect(lfo2G); lfo2G.connect(sf.frequency); lfo2.start();
    seaS.connect(sf); sf.connect(sg); sg.connect(amb); seaS.start();
    ambGain.water = sg;
    // 밤: 아주 옅은 귀뚜라미 느낌 (높은 소리를 아주 작게)
    const nS = ctx.createBufferSource(); nS.buffer = noiseBuf; nS.loop = true; nS.playbackRate.value = 1.7;
    const ng = gainNode(0), nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 3200; nf.Q.value = 6;
    nS.connect(nf); nf.connect(ng); ng.connect(amb); nS.start();
    ambGain.night = ng;
  }
  function ambient(cfg) {
    if (!ctx || !ambGain.fire) return;
    const when = ctx.currentTime, k = 1.6;
    for (const key in ambCur) {
      const want = Math.max(0, Math.min(1, (cfg && cfg[key]) || 0)) * { fire: .5, water: .3, wind: .22, night: .1 }[key];
      if (Math.abs(want - ambCur[key]) < .004) continue;
      ambCur[key] = want;
      const g = ambGain[key]; if (!g) continue;
      g.gain.cancelScheduledValues(when);
      g.gain.setValueAtTime(g.gain.value, when);
      g.gain.linearRampToValueAtTime(want, when + k);
    }
  }

  window.SFX = {
    init, unlock,
    get enabled() { return on; },
    setEnabled(v) {
      on = !!v;
      try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (e) {}
      if (master && ctx) { master.gain.cancelScheduledValues(ctx.currentTime); master.gain.setValueAtTime(master.gain.value, ctx.currentTime); master.gain.linearRampToValueAtTime(on ? .85 : 0, ctx.currentTime + .2); }
      if (on) unlock();
      return on;
    },
    toggle() { return this.setEnabled(!on); },
    play(name, opts) {
      if (!on || !unlocked) return;          // 첫 손짓(시작 버튼) 전에는 소리를 만들지 않는다
      if (!ctx && !init()) return;
      if (ctx.state === 'suspended') { ctx.resume().catch(() => {}); }
      const fn = S[name];
      if (!fn) return;
      try { fn(opts || {}); } catch (e) { failed++; }
    },
    ambient,
    stats() { return { on, ctx: !!ctx, unlocked, state: ctx ? ctx.state : 'none', played, failed }; }
  };
})();
