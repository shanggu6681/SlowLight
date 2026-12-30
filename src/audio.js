// Direct sound in metres and seconds. No asset requests or AudioWorklet files.
(() => {
  "use strict";
  const C = 343, EAR = 0.09, PERIOD = 4, BALL_V = 12;
  const CLOCK = [0, 3, -8], FLASH = [0, 1.65, 2], BALL = [0, 1.30, -1];
  const mod = (t, p) => t - p * Math.floor(t / p);

  // p is the receiving ear NOW. Find the moving source THEN, not its
  // visual image or its present position. tau = |p - s(t - tau)| / C.
  function atEar(source, now, state, side) {
    const p = state.pos, r = state.right, f = state.forward;
    let x = source[0] - (p[0] + side * EAR * r[0]);
    const y = source[1] - (p[1] + side * EAR * r[1]);
    const z = source[2] - (p[2] + side * EAR * r[2]);
    if (source === BALL) {
      // Choose the pass nearest its centre arrival. Its sound fades to zero
      // well before the change of pass, even at the largest path difference.
      const k = Math.round((now - Math.hypot(x, y, z) / C) / PERIOD);
      x += BALL_V * (now - PERIOD * k);
      const q = C * C - BALL_V * BALL_V;
      const tau = (Math.sqrt(C * C * x * x + q * (y * y + z * z)) - BALL_V * x) / q;
      x -= BALL_V * tau;
    }
    const d = Math.hypot(x, y, z), len = Math.max(0.25, d);
    const az = side * (x * r[0] + y * r[1] + z * r[2]) / len;
    const back = Math.max(0, -(x * f[0] + y * f[1] + z * f[2]) / len);
    // Softened 1/r, a simple acoustic head shadow and a softer rear field.
    const scale = source === CLOCK ? 8 : source === BALL ? 7 : 9;
    const gain = (0.75 + 0.25 * az) / Math.hypot(1, d / scale);
    const cutoff = 14500 / (1 + 2.9 * Math.max(0, -az) + 1.3 * back + d / 80);
    return { delay: d / C, gain, cutoff };
  }

  // Three original, deterministic mono effects. Their playback positions
  // are shifted at reception by the per-ear delays, including Doppler.
  function soundBank(ctx) {
    const rate = ctx.sampleRate;
    let seed = 2837539;
    const noise = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2147483648) - 1;
    const buf = seconds => ctx.createBuffer(1, Math.round(seconds * rate), rate);
    const norm = (data, peak) => {
      let m = 1e-6;
      for (let i = 0; i < data.length; i++) m = Math.max(m, Math.abs(data[i]));
      for (let i = 0; i < data.length; i++) data[i] *= peak / m;
    };
    const clock = buf(PERIOD), flash = buf(0.40), wind = buf(PERIOD);
    const ticks = clock.getChannelData(0), bang = flash.getChannelData(0), air = wind.getChannelData(0);
    for (let n = 0; n < PERIOD; n++) {
      const tick = ticks.subarray(n * rate, n * rate + Math.floor(rate * 0.18));
      for (let i = 0; i < tick.length; i++) {
        const t = i / rate, a = t * 2 * Math.PI;
        const strike = Math.exp(-500 * t) + 0.35 * Math.exp(-650 * Math.abs(t - 0.024));
        tick[i] = noise() * strike + Math.sin(2247 * a) * 0.56 * Math.exp(-182 * t)
          + Math.sin(1160 * a) * 0.37 * Math.exp(-99 * t)
          + (n === 0 ? Math.sin(713 * a) * 0.46 * Math.exp(-41 * t) : 0);
      }
      norm(tick, n === 0 ? 0.39 : 0.29);
    }
    let low = 0;
    for (let i = 0; i < bang.length; i++) {
      const t = i / rate, w = noise();
      low += (1 - Math.exp(-4600 / rate)) * (w - low);
      bang[i] = w * Math.exp(-330 * t) + low * 2.1 * Math.exp(-26 * t)
        + 0.47 * Math.sin(510 * t + 5 * (1 - Math.exp(-180 * t))) * Math.exp(-31 * t);
    }
    norm(bang, 0.78);
    let high = 0;
    for (let i = 0; i < air.length; i++) {
      const t = i / rate - PERIOD / 2, w = noise();
      low += (1 - Math.exp(-710 / rate)) * (w - low);
      high += (1 - Math.exp(-9100 / rate)) * (w - high);
      const fade = Math.min(1, Math.max(0, (1.8 - Math.abs(t)) * 4));
      air[i] = fade * ((high - low) * 0.38 + low) / (1 + 1.7 * t * t);
    }
    norm(air, 0.19);
    return { clock, flash, wind };
  }

  function voice(ctx, source, merger) {
    const input = ctx.createGain();
    input.channelCount = 1;
    input.channelCountMode = "explicit";
    const ears = [-1, 1].map((side, channel) => {
      const line = ctx.createDelay(1), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
      filter.type = "lowpass";
      filter.Q.value = -4;
      input.connect(line).connect(filter).connect(gain).connect(merger, 0, channel);
      return { side, line, filter, gain, previous:null };
    });
    return { source, input, ears };
  }

  function renderVoice(v, state, when, fresh) {
    for (const ear of v.ears) {
      const params = atEar(v.source, state.t, state, ear.side);
      // Stationary sources need no more automation until the listener moves.
      const adjust = (p, key) => {
        const value = params[key];
        if (fresh) p.setValueAtTime(value, when);
        else if (value !== ear.previous[key]) p.setTargetAtTime(value, when, 0.014);
      };
      adjust(ear.line.delayTime, 'delay');
      adjust(ear.gain.gain, 'gain');
      adjust(ear.filter.frequency, 'cutoff');
      ear.previous = params;
    }
  }

  function start(ctx, bank, state, now) {
    const out = ctx.createGain(), stereo = ctx.createChannelMerger(2);
    out.gain.value = 0;
    stereo.connect(out).connect(ctx.destination);
    const voices = [CLOCK, FLASH, BALL].map(s => voice(ctx, s, stereo));
    const loops = [];
    function play(i, buffer, offset, loop) {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = loop;
      source.connect(voices[i].input);
      source.start(ctx.currentTime, offset);
      if (loop) loops.push(source);
    }
    play(0, bank.clock, mod(state.t, PERIOD), true);
    play(2, bank.wind, mod(state.t + PERIOD / 2, PERIOD), true);
    return { voices, out, loops, play, epoch: state.t - now };
  }

  class LightAudio {
    constructor() {
      this.ctx = this.state = this.live = null;
      this.muted = false;
      this.lastFlash = -Infinity;
    }
    async enable() {
      if (!this.ctx) {
        const Audio = window.AudioContext || window.webkitAudioContext;
        if (!Audio) throw new Error("此浏览器不支持 Web Audio");
        this.ctx = new Audio({ latencyHint: "interactive" });
      }
      if (this.ctx.state !== "running") await this.ctx.resume();
      if (!this.bank) this.bank = soundBank(this.ctx);
      if (this.state) this.update(this.state);
    }
    mute(value) {
      this.muted = !!value;
      if (this.muted) this.stop();
      else if (this.state) this.update(this.state);
    }
    stop() {
      if (!this.live) return;
      const { out, loops } = this.live, t = this.ctx.currentTime;
      out.gain.setTargetAtTime(0, t, 0.004);
      loops[0].onended = () => out.disconnect();
      for (const loop of loops) loop.stop(t + 0.03);
      this.live = null;
    }
    reset() {
      this.stop();
      this.lastFlash = -Infinity;
      this.state = null;
    }
    update(state) {
      this.state = state;
      if (this.muted || state.paused || state.volume === 0) {
        this.stop();
        return;
      }
      if (!this.bank || this.ctx.state !== "running") return;
      const now = this.ctx.currentTime, t = state.t;
      // Long frame stalls or a scrub must not leave an old clock running.
      if (this.live && Math.abs(t - now - this.live.epoch) > 0.12) this.stop();
      const fresh = !this.live;
      if (fresh) this.live = start(this.ctx, this.bank, state, now);
      const g = this.live;
      for (const v of g.voices) renderVoice(v, state, now, fresh);
      const level = Math.max(0, Math.min(1, state.volume ?? 0.65));
      if (g.level !== level) {
        g.out.gain.setTargetAtTime(0.70 * level, now, 0.008);
        g.level = level;
      }
      if (Number.isFinite(state.flashTime) && state.flashTime !== this.lastFlash && t >= state.flashTime) {
        this.lastFlash = state.flashTime;
        const age = t - state.flashTime;
        if (age < this.bank.flash.duration) g.play(1, this.bank.flash, age, false);
      }
    }
  }

  if (typeof window !== "undefined") window.LightAudio = LightAudio;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { LightAudio, atEar, soundBank, CLOCK, FLASH, BALL };
  }
})();
