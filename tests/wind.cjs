// Run with node tests/wind.cjs. Checks the drifting-medium model: air moves at
// beta*c and light keeps c relative to the air. A lab path of length L along
// lab direction u (unit, receiver -> source) takes k*L/c seconds, k = windFactor.
(() => {
  'use strict';
  if (typeof window === 'undefined') require('../src/cones.js');
  const check = (ok, msg) => { if (!ok) throw new Error(msg); };
  const near = (a, b, err = 1e-9) => check(Math.abs(a - b) < err, a + ' expected ' + b);
  const hyp = v => Math.hypot(v[0], v[1], v[2]);

  // Vacuum: k is one in every direction.
  for (const u of [[1, 0, 0], [0, 0, -1], [.3, -.4, .86]]) near(windFactor(u, [0, 0, 0]), 1);

  // Identity behind the formula: the air-frame backward ray
  // rd_air = beta + u/k is a unit vector, and the lab photon velocity is
  // c*beta - c*rd_air = -c*u/k. So the lab speed is c/k along u.
  let seed = 20261231;
  const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 400; ++i) {
    const bmag = .96 * rand(), th = 2 * Math.PI * rand();
    const beta = [bmag * Math.cos(th), 0, bmag * Math.sin(th)];
    const a = 2 * Math.PI * rand(), el = (rand() - .5) * Math.PI;
    const u = [Math.cos(el) * Math.cos(a), Math.sin(el), Math.cos(el) * Math.sin(a)];
    const k = windFactor(u, beta);
    check(k > 0, 'light must still travel for |beta|<1');
    const r = [beta[0] + u[0] / k, beta[1] + u[1] / k, beta[2] + u[2] / k];
    near(hyp(r), 1, 1e-12);
    const w = [beta[0] - r[0], beta[1] - r[1], beta[2] - r[2]]; // photon velocity / c
    near(k * hyp(w), 1, 1e-9); // lab speed is c/k
    near(k * w[0], -u[0], 1e-9); near(k * w[1], -u[1], 1e-9); near(k * w[2], -u[2], 1e-9); // towards the receiver
  }

  // A photon emitted L metres upwind arrives after k*L/c: its air-frame distance |L u + v dt| = c dt.
  const L = 9, c = 4, beta = [.6, 0, 0], u = [1, 0, 0];
  const k = windFactor(u, beta), dt = k * L / c;
  near(k, 1 / (1 - beta[0]), 1e-12); // upwind: slower by 1/(1-beta)
  near(hyp([L + beta[0] * c * dt, 0, 0]), c * dt, 1e-9);
  near(windFactor([-1, 0, 0], beta), 1 / (1 + beta[0]), 1e-12); // downwind
  near(windFactor(u, beta) * windFactor([-1, 0, 0], beta), 1 / (1 - beta[0] * beta[0]), 1e-12);

  // Higher than light: no light arrives from upstream, downwind still does.
  near(windFactor([1, 0, 0], [1.2, 0, 0]), 0);
  check(windFactor([-1, 0, 0], [1.2, 0, 0]) > 0, 'downwind light with beta>1');

  // meetFront: a stationary detector at x=L, front emitted at the origin when
  // radius=r0, growing by spread per step, centre dragged at beta*radius.
  // Reception when |L - beta*r| = r, i.e. r* = L/(1+beta) for beta>-1.
  for (const b of [-.8, -.25, 0, .4, .9]) {
    const r0 = 1.5, spread = 60, f = L / (1 + b);
    const t = (f - r0) / spread;
    const hits = meetFront([L, 0, 0], [L, 0, 0], [0, 0, 0], r0, spread, [b, 0, 0]);
    check(hits.length === 1, 'one crossing expected for beta=' + b + ' got ' + hits);
    near(hits[0], t, 1e-9);
    const r = r0 + spread * hits[0];
    near(Math.abs(L - b * r), r, 1e-9);
  }
  // Same check with a moving detector passing through the drifting front.
  const bm = [.35, 0, -.45];
  check(hyp(bm) < 1, 'setup');
  {
    const from = [0, 0, 0], to = [6, 0, 4], source = [-2, 0, 1], r0 = 2.2, spread = 5;
    const hits = meetFront(from, to, source, r0, spread, bm);
    check(hits.length > 0, 'moving detector crosses drifting front');
    for (const t of hits) {
      const p = from.map((v, i) => v + t * (to[i] - v));
      const r = r0 + spread * t;
      const d = p.map((v, i) => v - (source[i] + bm[i] * r));
      near(hyp(d), r, 1e-9);
    }
  }
  // The 7 s chase demo (site 5) in three media. The lamp sits at z=2, the
  // observer waits at z=10, walks to z=26 during seconds 3..5. Reception is
  // z_obs(t) = 2 + (vz + c) t. Vacuum: 3 meetings (2,4,6 s), wind toward the observer (+z, 3 m/s, i.e.
  // the 180 deg setting, wind in the face): 1 meeting at 1.14 s, wind away
  // from the observer (-z, 0 deg setting, wind at the back): none within 7 s.
  function tour(vz) {
    const c = 4, dt = .01, beta = [0, 0, vz / c];
    let pos = [0, 1.65, 10], t = 0, q = 0, count = 0;
    for (let i = 0; i < 700; i++) {
      const t1 = t + dt, z = t1 > 3 ? 10 + 8 * Math.min(2, t1 - 3) : 10;
      const head = [0, 1.65, z];
      for (const f of meetFront(pos, head, [0, 1.65, 2], q, dt * c, beta)) {
        // Must be a genuine crossing of the dragged front.
        const at = t + dt * f, p = pos.map((v, k) => v + f * (head[k] - v)), r = q + dt * c * f;
        near(Math.hypot(p[0] - 0, p[1] - 1.65, p[2] - (2 + beta[2] * r)), r, 1e-9);
        count++;
      }
      pos = head; t = t1; q += dt * c;
    }
    return count;
  }
  near(tour(0), 3); near(tour(3), 1); near(tour(-3), 0);
  console.log('Drifting medium OK: windFactor anisotropy, upwind/downwind, superluminal wind, meetFront drag.');
})();
