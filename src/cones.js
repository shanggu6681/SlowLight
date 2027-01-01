// Positions use metres, all clocks use world seconds. Q(t) = integral of c(t).
// If a ray has travelled d, its emission time is Q^-1(Q(now) - d).
(function (root) {
  'use strict';
  const RANGE = 128, STEPS = 30, TRACKS = 21;
  const clamp = (x, a, b) => Math.max(a, Math.min(x, b));
  function rightOf(v) {
    const len = Math.hypot(v[0], v[2]);
    return len > 1e-6 ? [v[0] / len, v[2] / len] : [1, 0];
  }
  function indexAt(knots, x, key) {
    let lo = 0, hi = knots.length;
    while (lo + 1 < hi) {
      const m = (lo + hi) >> 1;
      if (knots[m][key] <= x) lo = m;
      else hi = m;
    }
    return lo;
  }
  // Adaptive piecewise-linear approximation. Preserve endpoints and split the
  // interval whose interior has the largest interpolation error first.
  function simplify(points, budget, errorOf) {
    if (points.length <= budget) return points;
    const sections = [];
    function add(i, j) {
      let err = 0, pick = -1;
      for (let k = i + 1; k < j; ++k) {
        const e = errorOf(points[i], points[j], points[k]);
        if (e > err) { err = e; pick = k; }
      }
      if (pick >= 0) sections.push({i, j, pick, err});
    }
    const result = [0, points.length - 1];
    add(...result);
    while (result.length < budget && sections.length) {
      let best = 0;
      for (let i = 1; i < sections.length; ++i)
        if (sections[i].err > sections[best].err) best = i;
      const {i, j, pick} = sections.splice(best, 1)[0];
      result.push(pick);
      add(i, pick); add(pick, j);
    }
    return result.sort((a, b) => a - b).map(i => points[i]);
  }
  function poseError(a, b, m) {
    const f = (m.q - a.q) / (b.q - a.q);
    let err = 0;
    for (let j = 0; j < 3; ++j) {
      const z = (m.p[j] - a.p[j]) - (b.p[j] - a.p[j]) * f;
      err += z * z;
    }
    // The distance to a shoulder gives angular error a linear unit.
    for (let j = 0; j < 2; ++j) {
      const z = (m.r[j] - a.r[j]) - (b.r[j] - a.r[j]) * f;
      err += 0.09 * z * z;
    }
    return err;
  }
  class ConeHistory {
    constructor(initialC = 4, pos = [0, 1.65, 10]) {
      this.t = 0;
      this.q = 0;
      this.c = initialC;
      this.epochs = [{t: 0, q: 0, c: initialC}];
      this.track = [{q: 0, p: Array.from(pos), r: [1, 0]}];
      this.buffer = new Float32Array(4 * 96);
    }
    advance(t, c, pos, right = [1, 0, 0]) {
      if (!(c > 0) || !Number.isFinite(c) || !(t >= this.t) || !Number.isFinite(t))
        throw new RangeError('Invalid light speed or non-monotonic time');
      this.t = t;
      const last = this.epochs[this.epochs.length - 1];
      this.q = last.q + (t - last.t) * last.c;
      if (c !== this.c) {
        if (last.t === t) last.c = c;
        else this.epochs.push({t, q: this.q, c});
        this.c = c;
      }
      // Keep the epoch straddling the oldest supported ray. Absolute Q never
      // changes when old knots are retired, even during continuous scrubbing.
      if (this.epochs.length > 96 && this.epochs[1].q <= this.q - RANGE) {
        const first = indexAt(this.epochs, this.q - RANGE, 'q');
        this.epochs.splice(0, first);
      }
      const a = this.track;
      const pose = {q: this.q, p: Array.from(pos), r: rightOf(right)};
      if (a.length && a[a.length - 1].q === this.q) a.pop();
      if (a.length > 1 && poseError(a[a.length - 2], pose, a[a.length - 1]) < 1e-10) a.pop();
      a.push(pose);
      // Keep one knot beyond RANGE for interpolation.
      let i = 0;
      while (i + 1 < a.length && a[i + 1].q <= this.q - RANGE) ++i;
      if (i) a.splice(0, i);
      if (a.length > 1024) this.track = simplify(a, 384, poseError);
      return this;
    }
    travel(tEmit) {
      const k = this.epochs[indexAt(this.epochs, tEmit, 't')];
      return this.q - k.q - (tEmit - k.t) * k.c;
    }
    delay(distance) {
      const q = this.q - Math.max(0, distance);
      const k = this.epochs[indexAt(this.epochs, q, 'q')];
      return this.t - k.t - (q - k.q) / k.c;
    }
    // A purely visual reference sample at one world time. It has zero delay
    // everywhere, with the body at its current pose. Never insert it in Q(t).
    instantaneous() {
      const d = this.reference || (this.reference = new Float32Array(this.buffer.length));
      const { p, r } = this.track[this.track.length - 1];
      d.set([this.t % 4, 1, 1, RANGE, 0, RANGE, 0, 0]);
      d.set([p[0]-.54, p[1]-1.66, p[2]-.54, 0, p[0]+.54, p[1]+.21, p[2]+.54, 6,
             ...p, 0, ...p, RANGE, ...r, ...r], 31 * 4);
      return d;
    }
    pack() {
      const dst = this.buffer;
      if (this.epochs.length === 1 && this.track.length <= 2) {
        const end = this.track[this.track.length-1], begin = this.track[0];
        if (end.p.every((n,i)=>n===begin.p[i]) && end.r.every((n,i)=>n===begin.r[i])) {
          // Most observations are made from a fixed pose at one speed.
          // No adaptive interpolation, pose copies, or expiry search needed.
          const {p,r}=end;
          dst.set([this.t%4,1,1,RANGE,0,RANGE,0,1/this.c]);
          dst.set([p[0]-.54,p[1]-1.66,p[2]-.54,RANGE/this.c,p[0]+.54,p[1]+.21,p[2]+.54,6,
                   ...p,0,...p,RANGE,...r,...r],31*4);
          return dst;
        }
      }
      // 0 = [t mod cycle, speed segment count, pose segment count, range]
      // 1..30 = [start distance, end distance, start age, dt/dd].
      const profile = [{d: 0, age: 0}];
      for (let i = this.epochs.length - 1; i > 0; --i) {
        const e = this.epochs[i], d = this.q - e.q;
        if (d >= RANGE) break;
        if (d > profile[profile.length - 1].d) profile.push({d, age: this.t - e.t});
      }
      profile.push({d: RANGE, age: this.delay(RANGE)});
      const ranges = simplify(profile, STEPS + 1, (a,b,m) =>
        Math.abs(m.age - a.age - (b.age - a.age) * (m.d - a.d) / (b.d - a.d)));
      for (let i = 1; i < ranges.length; ++i) {
        const a = ranges[i - 1], b = ranges[i];
        dst.set([a.d, b.d, a.age, (b.age - a.age) / (b.d - a.d)], 4 * i);
      }
      // 31,32 = self swept box, 31.w = oldest possible event age, 32.w = refinement steps.
      // 33..95 = pose triples
      // (head A, d0), (head B, d1), (right A.xz, right B.xz).
      const poses = this.track.slice();
      const edge = this.q - RANGE;
      if (poses[0].q > edge) poses.unshift({...poses[0], q: edge});
      else if (poses[0].q < edge) {
        const a = poses[0], b = poses[1], k = (edge - a.q) / (b.q - a.q);
        poses[0] = {q: edge, p: a.p.map((v, i) => v + k * (b.p[i] - v)),
                    r: a.r.map((v, i) => v + k * (b.r[i] - v))};
      }
      const clipped = simplify(poses, TRACKS + 1, poseError).reverse();
      const low = [Infinity, Infinity, Infinity], high = low.map(x => -x);
      for (let i = 0; i < clipped.length; ++i) {
        const a = clipped[i];
        for (let j = 0; j < 3; ++j) {
          low[j] = Math.min(low[j], a.p[j]); high[j] = Math.max(high[j], a.p[j]);
        }
        if (i + 1 < clipped.length) {
          const b = clipped[i + 1];
          dst.set([...a.p, this.q - a.q, ...b.p, this.q - b.q, ...a.r, ...b.r], 4 * (33 + i * 3));
        }
      }
      dst.set([low[0] - .54, low[1] - 1.66, low[2] - .54, ranges[ranges.length - 1].age,
               high[0] + .54, high[1] + .21, high[2] + .54, 6], 31 * 4);
      dst.set([this.t % 4, ranges.length - 1, clipped.length - 1, RANGE], 0);
      return dst;
    }
  }
  // A medium drifting at beta * c: light keeps its speed c relative to the
  // medium. For a lab direction u (unit, from the receiver towards the source)
  // the air-frame distance is k * lab distance, with k below. 0 means no light
  // can come from that direction (medium faster than light, looking upstream).
  function windFactor(u, beta) {
    const b = u[0] * beta[0] + u[1] * beta[1] + u[2] * beta[2];
    const b2 = beta[0] * beta[0] + beta[1] * beta[1] + beta[2] * beta[2];
    const disc = b * b + 1 - b2;
    if (!(disc > 0)) return 0;
    const den = Math.sqrt(disc) - b;
    return den > 1e-6 ? 1 / den : 0;
  }
  // Intersections of one continuously expanding spherical front and a segment
  // of the detector path, measured as fractions in (0,1]. Include tangencies
  // once, never count an event again at the start of the next segment.
  function meetFront(from, to, source, radius, spread, beta = [0, 0, 0]) {
    if (!(spread>0)) return [];
    // A moving medium drags the front centre at beta * radius (beta = v/c).
    let a=-spread*spread, b=-radius*spread, c=-radius*radius;
    for(let i=0;i<3;i++) {
      const d=to[i]-from[i]-beta[i]*spread, p=from[i]-source[i]-beta[i]*radius;
      a+=d*d; b+=p*d; c+=p*p;
    }
    const clip = x => x>1e-8 && x<=1+1e-8;
    if(Math.abs(a)<1e-12) return Math.abs(b)<1e-12 ? [] : [-c/(2*b)].filter(clip);
    const det=b*b-a*c;
    if(det<0) return [];
    const q=-b-(b<0?-1:1)*Math.sqrt(det);
    if(q===0) return [];
    const roots=det===0?[q/a]:[q/a,c/q];
    return roots.filter(clip).sort((x,y)=>x-y);
  }
  root.meetFront = meetFront;
  root.windFactor = windFactor;
  root.ConeHistory = ConeHistory;
  root.coneGLSL = `
uniform highp vec4 uCone[96];
uniform highp vec4 uWaveAges;
uniform vec3 uWind;
float WK=1.;
float windK(vec3 u){
  float b=dot(u,uWind);
  float disc=b*b+1.-dot(uWind,uWind);
  if(disc<=0.)return 0.;
  float den=sqrt(disc)-b;
  return den>1e-5?1./den:0.;
}
float delayAt(float d) {
  int i=1, n=int(uCone[0].y);
  if (n>1 && d>uCone[1].y) {
    while(i<n) {
      int m=(i+n)/2;
      if(d>uCone[m].y) i=m+1; else n=m;
    }
  }
  vec4 k=uCone[i];
  return k.z+(d-k.x)*k.w;
}

// Solve |q + s v| = r over this ray segment. v includes object motion, so
// both sub- and superluminal intersections require the very same quadratic.
float coneFirst(vec3 q, vec3 v, float r2, float lo, float hi) {
  float a=dot(v,v);
  if(a<1e-14 || hi<lo) return -1.;
  float mid=-dot(q,v)/a;
  vec3 side=q+v*mid;
  float h=r2-dot(side,side);
  if(h<0.) return -1.;
  float halfT=sqrt(h/a);
  float s=mid-halfT;
  if(s<lo) s=mid+halfT;
  return (s>=lo && s<=hi)?s:-1.;
}

// Infinite period-4 train, clipped to the emitter rail. Any one world
// instant has just one ball. One observation can contain many images.
void hitConeBall(vec3 ro, vec3 rd, float offset, inout float limit, out vec3 norm, out float kind) {
  norm=vec3(0); kind=0.;
  float lo=.0008, hi=min(limit,max(0.,uCone[0].w-offset)/WK);
  vec2 rel=ro.yz-vec2(1.30,-1.);
  float a=dot(rd.yz,rd.yz);
  if(a>1e-12) {
    float m=-dot(rel,rd.yz)/a;
    vec2 r=rel+rd.yz*m;
    float h=.3025-dot(r,r);
    if(h<0.) return;
    float spread=sqrt(h/a);
    lo=max(lo,m-spread-.0005);
    hi=min(hi,m+spread+.0005);
  } else if(dot(rel,rel)>.3025) return;
  if(abs(rd.x)>1e-7) {
    vec2 xx=(vec2(-24.551,24.551)-ro.x)/rd.x;
    lo=max(lo,min(xx.x,xx.y)); hi=min(hi,max(xx.x,xx.y));
  } else if(abs(ro.x)>24.55) return;
  if(hi<=lo) return;
  int count=int(uCone[0].y);
  for(int i=1;i<=count;i++) {
    vec4 k=uCone[i];
    if(k.y<offset+WK*lo) continue;
    if(k.x>offset+WK*hi) break;
    float l=max(lo,(k.x-offset)/WK);
    float span=min(hi,(k.y-offset)/WK)-l;
    if(span<=0.) continue;
    float age=k.z+(offset+WK*l-k.x)*k.w;
    float vel=12.*k.w*WK;
    if (vel==0.) {
      vec3 delta=ro-vec3(12.*(mod(uCone[0].x+2.,4.)-2.),1.3,-1.);
      float distance=coneFirst(delta,rd,.3025,lo,hi);
      if(distance>=0.) {
        limit=distance; norm=normalize(delta+rd*distance); kind=1.;
      }
      return;
    }
    float cx=12.*(mod(uCone[0].x-age+2.,4.)-2.);
    vec3 q=ro+rd*l-vec3(cx,1.3,-1.);
    vec3 v=rd+vec3(vel,0,0);
    // Only examine periods whose x support intersects this sightline,
    // nearest first. At c=.5 the 49.1 m rail can cover at most 27.
    float stepX=(v.x>=0.)?48.:-48.;
    float shift=ceil((q.x-.551*sign(stepX))/stepX)*stepX;
    int periods=int(ceil(abs(v.x)*span/48.))+1;
    for(int j=0;j<periods;j++) {
      vec3 uq=q-vec3(shift,0,0);
      if((uq.x+v.x*span)*sign(stepX)<-.551) break;
      float start=max(0.,(cx+shift-24.)/vel);
      float stop=min(span,(cx+shift+24.)/vel);
      float f=coneFirst(uq,v,.3025,start,stop);
      if(f>=0.) {
        limit=l+f; norm=normalize(uq+v*f); kind=1.; return;
      }
      shift+=stepX;
    }
  }
}

void conePart(vec3 q, vec3 v, vec3 invSize, float skew, float id,
              inout float nearest, inout vec3 best, inout float part) {
  q.x+=skew*q.y; v.x+=skew*v.y;
  q*=invSize; v*=invSize;
  float s=coneFirst(q,v,1.,0.,nearest);
  if(s>=0.) {
    nearest=s; part=id; best=(q+s*v)*invSize;
    best.y+=skew*best.x;
  }
}

// Reachable iff some event began between nearAge and farAge + 3.2.
bool coneWaving(float nearAge,float farAge) {
  float mid=.5*(nearAge+farAge+3.2);
  return any(lessThan(abs(uWaveAges-vec4(mid)),vec4(mid-nearAge)));
}

// The arm and glove stay in the local shoulder plane. The same field is
// queried by eye, mirror and sunlight, with each ray's FULL path length.
float coneArmField(vec3 point,float path,out vec3 normal,out float id) {
  vec4 t=uWaveAges-vec4(delayAt(path)+1.6);
  float p=abs(t.x)<abs(t.y)?t.x:t.y;
  if(abs(t.z)<abs(p))p=t.z;
  if(abs(t.w)<abs(p))p=t.w;
  float edge=1.6-abs(p);
  float lift=smoothstep(0.,.60,edge);
  float swing=.69*smoothstep(.48,.86,edge)*sin(6.2831853*p);
  vec2 angle=mix(vec2(.19),vec2(2.44,3.12),lift)+vec2(0.,swing);
  vec2 x=sin(angle),y=-cos(angle);
  vec3 upper=vec3(x.x,y.x,0.),lower=vec3(x.y,y.y,0.);
  vec3 a=point-vec3(.26,-.334,0.);
  vec3 b=a-.355*upper;
  vec3 up=a-clamp(dot(a,upper),0.,.355)*upper;
  vec3 low=b-clamp(dot(b,lower),0.,.31)*lower;
  vec3 hand=b-.39*lower;
  float f=dot(up,up)-.094*.094;
  normal=up;id=4.;
  float g=dot(low,low)-.078*.078;
  if(g<f) {f=g;normal=low;}
  g=dot(hand,hand)-.115*.115;
  if(g<f) {f=g;normal=hand;id=5.;}
  return f;
}

void coneArm(vec3 q,vec3 v,float path,bool activeWave,
             inout float nearest,inout vec3 normal,inout float id) {
  // Clip against the full envelope of a raised right arm before sampling.
  vec3 inv=1./mix(vec3(1e-8),v,greaterThan(abs(v),vec3(1e-8)));
  vec3 e=(vec3(.07,-1.19,-.116)-q)*inv,f=(vec3(1.13,.49,.116)-q)*inv;
  vec3 a=min(e,f),b=max(e,f);
  float lo=max(0.,max(a.x,max(a.y,a.z))),hi=min(nearest,min(b.x,min(b.y,b.z)));
  if(lo>=hi)return;
  float fromAge=0.,toAge=0.;
  if(activeWave) {
    fromAge=delayAt(path+WK*lo);toAge=delayAt(path+WK*hi);
    activeWave=coneWaving(fromAge,toAge);
  }
  if(!activeWave) {
    // Analytic resting pose with the same joint endpoints as the gesture.
    vec3 axis=vec3(.18885889,-.98200423,0.);
    vec3 r=q-vec3(.26,-.334,0.);
    vec3 side=r-dot(r,axis)*axis,dir=v-dot(v,axis)*axis;
    float hit=coneFirst(side,dir,.094*.094,0.,nearest);
    if(hit>=0. && abs(dot(r+hit*v,axis)-.1775)<=.1775) {
      nearest=hit;normal=side+hit*dir;id=4.;
    }
    hit=coneFirst(side,dir,.078*.078,0.,nearest);
    if(hit>=0. && abs(dot(r+hit*v,axis)-.510)<=.155) {
      nearest=hit;normal=side+hit*dir;id=4.;
    }
    conePart(r,v,vec3(1./.094),0.,4.,nearest,normal,id);
    conePart(r-.355*axis,v,vec3(1./.094),0.,4.,nearest,normal,id);
    conePart(r-.745*axis,v,vec3(1./.115),0.,5.,nearest,normal,id);
    return;
  }
  // Bound the step both in body coordinates and in elapsed emission time.
  int steps=int(clamp(ceil(15.*length(v)*(hi-lo)+74.*(toAge-fromAge)),4.,56.));
  vec3 N;float mat;
  float prev=lo;
  bool inside=coneArmField(q+v*lo,path+WK*lo,N,mat)<=0.;
  for(int i=1;i<=steps;i++){
    float s=mix(lo,hi,float(i)/float(steps));
    bool within=coneArmField(q+v*s,path+WK*s,N,mat)<=0.;
    if(within!=inside){
      for(int k=0;k<int(uCone[32].w);k++){
        float m=.5*(prev+s);
        if((coneArmField(q+v*m,path+WK*m,N,mat)<=0.)==inside)prev=m;else s=m;
      }
      nearest=.5*(prev+s);normal=N;id=mat;return;
    }
    prev=s;
  }
}
void hitConeSelf(vec3 ro,vec3 rd,float offset,inout float limit,out vec3 norm,out float kind) {
  kind=0.; norm=vec3(0.);
  bool wave=coneWaving(0.,uCone[31].w);
  vec3 extra=wave?vec3(.60,.30,.60):vec3(0.);
  vec3 safeD=mix(vec3(1e-8),rd,greaterThan(abs(rd),vec3(1e-8)));
  vec3 b0=(uCone[31].xyz-vec3(extra.x,0.,extra.z)-ro)/safeD, b1=(uCone[32].xyz+extra-ro)/safeD;
  vec3 nearB=min(b0,b1),farB=max(b0,b1);
  float lo=max(offset>0.?.001:1.73,max(nearB.x,max(nearB.y,nearB.z))-.001);
  float hi=min(limit,min(farB.x,min(farB.y,farB.z))+.001);
  if(lo>hi) return;
  int n=int(uCone[0].z);
  for(int i=0;i<n;i++) {
    int idx=33+3*i;
    vec4 p=uCone[idx], endP=uCone[idx+1];
    if(endP.w<offset+WK*lo || endP.w-p.w<1e-6) continue;
    if(p.w>offset+WK*hi) break;
    float start=max(lo,(p.w-offset)/WK), span=min(hi,(endP.w-offset)/WK)-start;
    if(span<=0.) continue;
    float S0=offset+WK*start;
    vec3 dv=(endP.xyz-p.xyz)/(endP.w-p.w);
    vec3 q=ro+rd*start-(p.xyz+dv*(S0-p.w)), v=rd-dv*WK;
    vec3 trunk=q+vec3(0,.73,0);
    float mid=clamp(-dot(trunk,v)/max(dot(v,v),1e-12),0.,span);
    vec3 closest=trunk+mid*v;
    if(dot(closest,closest)>(wave?2.15:1.05)) continue;
    vec4 facing=uCone[idx+2];
    vec2 ax=mix(facing.xy,facing.zw,clamp((S0+WK*mid-p.w)/(endP.w-p.w),0.,1.));
    ax=(dot(ax,ax)<.0001)?facing.xy:normalize(ax);
    vec3 x=vec3(ax.x,0.,ax.y), z=vec3(-ax.y,0.,ax.x);
    vec3 Q=vec3(dot(q,x),q.y,dot(q,z)), V=vec3(dot(v,x),v.y,dot(v,z));
    // Keep candidates local to this trajectory segment. Writing the shader's
    // out parameter from several nested inout calls can lose the first hit on D3D11.
    vec3 N=vec3(0);
    float part=0., hit=span;
    conePart(Q,V,vec3(1./.205),0.,3.,hit,N,part);
    conePart(Q+vec3(0,.611,0),V,1./vec3(.301,.445,.213),0.,2.,hit,N,part);
    conePart(Q-vec3(-.333,-.657,0.),V,1./vec3(.094,.394,.095),-.213,4.,hit,N,part);
    for(int j=0;j<2;j++) {
      float k=j==0?1.:-1.;
      conePart(Q-vec3(k*.146,-1.255,0.),V,1./vec3(.119,.395,.127),.094*k,4.,hit,N,part);
    }
    coneArm(Q,V,S0,wave,hit,N,part);
    if(part>0.) {
      kind=part;
      limit=start+hit;
      norm=normalize(x*N.x+z*N.z+vec3(0,N.y,0));
      return;
    }
  }
}
void hitMoving(vec3 ro,vec3 rd,float offset,inout float limit,out vec3 norm,out float kind) {
  hitConeBall(ro,rd,offset,limit,norm,kind);
  float k; vec3 n;
  hitConeSelf(ro,rd,offset,limit,n,k);
  if(k>0.) { kind=k; norm=n; }
}
`;
})(typeof window === 'undefined' ? globalThis : window);
