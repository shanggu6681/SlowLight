// node tests/audio.cjs — deterministic acoustics and single-trigger checks.
const assert = require("node:assert/strict");
const { LightAudio, atEar, BALL, CLOCK, FLASH } = require("../src/audio.js");
const origin = { t: 20, pos: [0, 1.65, 10], right: [1, 0, 0], forward: [0, 0, -1],
  paused: false, volume: 0.65, flashTime: -1000 };
const close = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, a + ' vs ' + b);
const beacon = atEar(FLASH, 20, origin, 0);
close(beacon.delay, 8/343);
close(atEar(CLOCK, 20, origin, 0).delay, Math.hypot(18, 1.35)/343);
const left = atEar(FLASH, 20, origin, -1), right = atEar(FLASH, 20, origin, 1);
assert.deepEqual(left, right);
const lookingRight = { ...origin, right: [0, 0, 1], forward: [1, 0, 0] };
const earL = atEar(FLASH, 20, lookingRight, -1), earR = atEar(FLASH, 20, lookingRight, 1);
close(earR.delay - earL.delay, 0.18/343);
assert.ok(earL.cutoff > earR.cutoff && earL.gain > earR.gain);

// Use the exact arrival time as the input to the inverse propagation solver.
for (let i = 0; i < 180; i++) {
  const emission = i / 50 - 1.8;
  const listener = {...origin, pos: [i / 5 - 10, 1.65, Math.cos(i) * 17]};
  const path = Math.hypot(listener.pos[0] - 12 * emission, 0.35, listener.pos[2] + 1);
  const now = 20 + emission + path / 343;
  close(atEar(BALL, now, listener, 0).delay, path / 343);
}
// Collinear relative speeds and sound frequency ratio for the moving receiver.
const emissionAt = t => t - atEar(BALL, t, {...origin, pos: [-4*(t-20), 1.3, -1]}, 0).delay;
close((emissionAt(19.1) - emissionAt(19.0)) / 0.1, (343 + 4)/(343 - 12));
close((emissionAt(21.1) - emissionAt(21.0)) / 0.1, (343 - 4)/(343 + 12));

// A lightweight Web Audio double counts starts across repeated updates.
class Param {
  setValueAtTime(v) { this.value = v; }
  setTargetAtTime(v) { this.value = v; }
}
class FakeContext {
  constructor() { this.sampleRate = 44100; this.currentTime = 0; this.state = "suspended"; this.events = []; }
  async resume() { this.state = "running"; }
  createBuffer(ch, n, rate) {
    assert.equal(ch, 1);
    const data = new Float32Array(n);
    return { duration: n/rate, getChannelData: () => data };
  }
  createGain() { return { connect: n => n, disconnect() {}, gain: new Param() }; }
  createDelay() { return { ...this.createGain(), delayTime: new Param() }; }
  createBiquadFilter() { return { ...this.createGain(), frequency: new Param(), Q: new Param() }; }
  createChannelMerger() { return this.createGain(); }
  createBufferSource() {
    const node = this.createGain();
    node.start = (t, offset) => this.events.push({node, t, offset});
    node.stop = () => node.onended?.();
    return node;
  }
}

async function check() {
  global.window = { AudioContext: FakeContext };
  const a = new LightAudio();
  a.update(origin);
  assert.equal(a.ctx, null);
  await a.enable();
  for (const [name, peak] of Object.entries({clock: 0.39, flash: 0.78, wind: 0.19})) {
    const samples = a.bank[name].getChannelData(0);
    close(samples.reduce((p, x) => Math.max(p, Math.abs(x)), 0), peak, 1e-6);
  }
  const triggers = () => a.ctx.events.filter(e => !e.node.loop);
  for (let i = 0; i < 120; i++) {
    a.ctx.currentTime = i/60;
    a.update({...origin, t:20 + i/60, flashTime: i<30 ? -1000 : i<90 ? 20.5 : 21.5});
  }
  assert.deepEqual(triggers().map(e => e.t), [0.5, 1.5]);
  assert.equal(a.ctx.events.length, 4);
  a.update({...origin, paused:true});
  assert.equal(a.live, null);
  a.reset();
  a.update({...origin, flashTime:20});
  assert.equal(triggers().length, 3);
  a.mute(true);
  a.update({...origin, flashTime:20});
  a.mute(false);
  assert.equal(triggers().length, 3);
  console.log("PASS • 343 m/s, stereo ear paths, 180 moving-source arrivals, Doppler, peaks, pause/reset/mute, two impulses in 120 updates");
}
check().catch(e => { console.error(e); process.exitCode = 1; });
