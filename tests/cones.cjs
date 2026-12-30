// Run with node tests/cones.cjs. Also load after src/cones.js in a browser
// to exercise actual GLSL pixels on WebGL2 with EXT_color_buffer_float.
(() => {
  'use strict';
  if (typeof window === 'undefined') require('../src/cones.js');
  const check = (ok, msg) => { if (!ok) throw new Error(msg); };
  const near = (a, b, err = 1e-7) => check(Math.abs(a - b) < err, a + ' expected ' + b);
  const origin = [0,1.65,0];
  const hist = new ConeHistory(4, origin);
  hist.advance(1, 8, [0,1.65,8]);
  near(hist.travel(0), 4);
  near(hist.delay(12), 3);
  hist.advance(2, 8, [0,1.65,16]);
  near(hist.travel(0), 12);   // Earlier 1s at 4 m/s, latest 1s at 8 m/s
  near(hist.delay(14), 2.5); // Starting epoch also extends into negative time
  near(hist.delay(2), .25);
  hist.advance(2, 2, [0,1.65,16]);
  near(hist.travel(0), 12);
  near(hist.delay(2), .25); // Speed changes never teleport the light's history
  hist.advance(3, 2, [0,1.65,16]);
  near(hist.delay(8), 1.75);
  near(hist.travel(0), 14);
  const multi = hist.pack();
  near(multi[1], 3);
  near(multi[2], 4);
  const leg = new ConeHistory(4, origin);
  for (const t of [0, .5, 1, 1.25, 2]) {
    leg.advance(t,4,[0,1.65,8*t]);
    near(t - leg.delay(8*t+4), -1-t); // receding from a beacon at z=-4
    near(t - leg.delay(20-8*t), -5+3*t);
  }
  leg.advance(3,4,[0,1.65,16]);
  near(leg.pack()[2], 3); // now stationary, then one straight leg, then static prehistory
  // One flash, three reception events, at 2s, 4s and 6s.
  const pulse = new ConeHistory(4, [0,1.65,8]);
  for (const [t,z] of [[2,8],[3,8],[4,16],[5,24],[6,24]]) {
    pulse.advance(t, 4, [0,1.65,z]);
    if (t % 2 === 0) near(pulse.travel(0), z);
    else check(Math.abs(pulse.travel(0)-z) > 3.99, 'No reception between crossings');
  }
  let t = 0;
  const varied = new ConeHistory(8,origin);
  for (let i=1; i<360; ++i) {
    t += .016;
    varied.advance(t, .5 + (i * 13 % 70), [Math.sin(t), 1.65, t], [Math.cos(t), 0, Math.sin(t)]);
    const u = varied.pack();
    check(u.length===384 && u[1]<=30 && u[2]<=21 && u.every(Number.isFinite), 'uniform budget');
    for (const d of [0, .25, 1, 11.4, 48, 128]) near(varied.travel(t - varied.delay(d)), d);
    for (let j=1; j<u[1]; ++j) {
      near(u[j*4+1],u[j*4+4]);
      near(u[j*4+2] + (u[j*4+1]-u[j*4])*u[j*4+3], u[j*4+6], 2e-5);
    }
  }
  const scrub = new ConeHistory(4,origin);
  let expectedPath=0;
  for(let i=0;i<12000;++i) {
    expectedPath+=scrub.c/60;
    scrub.advance((i+1)/60, 90+(i%11), origin);
  }
  check(scrub.epochs.length<100,'Discard obsolete speed changes');
  near(scrub.q,expectedPath,1e-6);
  for(const d of [0,1,12,128])near(scrub.travel(scrub.t-scrub.delay(d)),d,1e-6);
  const instant = new ConeHistory(4,origin);
  instant.advance(1,1e5,[0,1.65,8]).advance(1.2,1e5,[0,1.65,8]);
  near(instant.delay(128),.00128);
  near(instant.pack()[1],1);
  const lens = pulse.instantaneous();
  near(lens[1],1); near(lens[7],0);
  near(lens[134],24); near(pulse.delay(24),6); near(pulse.pack()[7],.25);
  function meets(p0,p1,r,dr,hits) {
    const actual=meetFront(p0,p1,[0,0,0],r,dr);
    check(actual.length===hits.length, 'front crossings '+actual+' vs '+hits);
    hits.forEach((v,i)=>near(actual[i],v));
  }
  meets([2,0,0],[2,0,0],0,4,[.5]);
  meets([1,0,0],[3,0,0],1,2,[]);
  meets([2,0,0],[0,0,0],0,2,[.5]);
  meets([0,0,-5],[0,0,5],1,2,[1/3,.75]);
  meets([0,0,5],[0,0,6],4,2,[1]);
  meets([0,0,6],[0,0,7],6,2,[]);
  console.log('Cone history OK: integrated c, inverse, superluminal reception, bounded uniform data.');
  if (typeof window === 'undefined') return;

  const gl = document.createElement('canvas').getContext('webgl2');
  check(gl && gl.getExtension('EXT_color_buffer_float'), 'Need WebGL2 float target for tests');
  const pr = gl.createProgram();
  function compile(type, source) {
    const sh=gl.createShader(type);
    gl.shaderSource(sh,'#version 300 es\nprecision highp float;\n'+source);
    gl.compileShader(sh);
    check(gl.getShaderParameter(sh,gl.COMPILE_STATUS),gl.getShaderInfoLog(sh));
    gl.attachShader(pr,sh);
  }
  compile(gl.VERTEX_SHADER, 'void main(){gl_Position=vec4(0,0,0,1);gl_PointSize=1.;}');
  compile(gl.FRAGMENT_SHADER,coneGLSL+`
    uniform vec4 R, D;
    uniform int target;
    out vec4 color;
    void main(){
      float dist=D.w, k; vec3 n;
      if(target==1)hitConeBall(R.xyz,D.xyz,R.w,dist,n,k);
      else if(target==2)hitConeSelf(R.xyz,D.xyz,R.w,dist,n,k);
      else hitMoving(R.xyz,D.xyz,R.w,dist,n,k);
      color=vec4(dist,k,delayAt(dist+R.w),length(n));
    }`);
  gl.linkProgram(pr);
  check(gl.getProgramParameter(pr,gl.LINK_STATUS),gl.getProgramInfoLog(pr));
  gl.useProgram(pr);
  const tex=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,tex); gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA32F,1,1);
  gl.bindFramebuffer(gl.FRAMEBUFFER,gl.createFramebuffer());
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);
  check(gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE,'float FBO');
  gl.viewport(0,0,1,1);
  const get=n=>gl.getUniformLocation(pr,n);
  const r=get('R'), d=get('D'), obj=get('target'), u=get('uCone[0]');
  const result=new Float32Array(4);
  function cast(h,o,dir,off=0,target=0,max=100) {
    gl.uniform4fv(u,h.pack());
    gl.uniform4f(r,...o,off);
    gl.uniform4f(d,...dir,max);
    gl.uniform1i(obj,target);
    gl.drawArrays(gl.POINTS,0,1);
    gl.readPixels(0,0,1,1,gl.RGBA,gl.FLOAT,result);
    check(gl.getError()===gl.NO_ERROR,'WebGL draw error');
    near(result[2],h.delay(result[0]+off),.0001);
    near(result[3],result[1]?1:0,.0001);
    return Array.from(result);
  }
  const forward=[0,0,-1], back=[0,0,1];
  const frozen=new ConeHistory(4,origin);
  near(cast(frozen,origin,forward,0,2)[1],0);
  const liveBall=new ConeHistory(4,origin).advance(4,4,origin);
  const lensNow={pack:()=>liveBall.instantaneous(),delay:()=>0};
  near(cast(lensNow,[0,1.3,5],forward,0,1)[0],5.45,.0001);
  near(liveBall.delay(8),2);
  const mirror=cast(frozen,[0,1.65,-12],back,12,2);
  near(mirror[0],11.795,.0001); near(mirror[1],3);
  near(cast(frozen,[0,1,-12],back,12,2)[1],2);
  near(cast(frozen,[.14,.42,-12],back,12,2)[1],4);
  const waves=get('uWaveAges');
  const gloveAt=age=>[.26+.355*Math.sin(2.44)+.39*Math.sin(3.12+.69*Math.sin(2*Math.PI*(age-1.6))),
                     1.65-.334-.355*Math.cos(2.44)-.39*Math.cos(3.12+.69*Math.sin(2*Math.PI*(age-1.6)))];
  const [gx,gy]=gloveAt(1.60);
  const wrist=[gx,gy,-12];
  const waveTest=(h,src,dir,off,travel,age)=>{
    // The glove centre stays on z=0, so no point can precede z=-.115.
    const lag=h.delay(off+travel);
    gl.uniform4f(waves,lag-.1,1000,1000,1000);
    near(cast(h,src,dir,off,2)[1],0);
    gl.uniform4f(waves,.1,lag+age,1000,1000);
    const hit=cast(h,src,dir,off,2);
    near(hit[1],5);
    near(hit[0],travel,.0015);
    near(lag+age-hit[2],age,.003);
    gl.uniform4f(waves,lag+4.2,1000,1000,1000);
    near(cast(h,src,dir,off,2)[1],0);
  };
  // Off-axis mirror with local clock readings before, during and after the gesture.
  waveTest(frozen,wrist,back,12,11.885,1.6);
  const varyingSpeed = new ConeHistory(4,origin).advance(6,8,origin).advance(8,8,origin);
  waveTest(varyingSpeed,wrist,back,12,11.885,1.6);
  waveTest(new ConeHistory(.5,origin),wrist,back,12,11.885,1.6);
  for (const phase of [1.35,1.85]) {
    const [x,y]=gloveAt(phase);
    waveTest(frozen,[x,y,-12],back,12,11.885,phase);
  }
  // An oblique sun ray from ground, already four metres from the eye.
  const toHand=Math.hypot(gy,1.4);
  waveTest(frozen,[gx,0,-1.515],[0,gy/toHand,1.4/toHand],4,toHand,1.6);
  gl.uniform4f(waves,1000,1000,1000,1000);
  console.log('Timed arm OK: left/right sweep, ground illumination, mirror and varying c.');
  const after=cast(leg,[0,1.65,16],forward);
  near(after[0],7.795,.001); near(after[1],3);
  // Look through two distinct apparent centres at t=2s, c=4m/s.
  const h=new ConeHistory(4, origin).advance(2,4,origin);
  for(const s of [-1,1]) {
    const te=(-64+s*Math.sqrt(64*64+4*128*28))/(2*128);
    const vec=[12*te,0,-6], dir=vec.map(x=>x/Math.hypot(...vec));
    const hit=cast(h,[0,1.3,5],dir,0,1);
    near(hit[1],1);
    near(Math.hypot(hit[0]*dir[0]-12*(2-hit[2]), 6+hit[0]*dir[2]),.55,.0001);
  }
  for(const max of [.1,2,3,8,10,16,48,96]) cast(hist,[0,5,3],back,0,1,max);
  // Independent double-precision reference: enumerate all emission cycles
  // and roots without the shader's branch or bounding-volume shortcuts.
  let seed=92737, hits=0;
  function rand(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
  function ballRef(hist,ro,rd,off){
    const D=hist.pack();
    let limit=100;
    for(let i=1; i<=D[1]; ++i){
      const lo=Math.max(.0008,D[i*4]-off), hi=Math.min(limit,D[i*4+1]-off);
      if(hi<lo) continue;
      const hz=D[4*i+3], tu=hist.t-D[4*i+2]-(off-D[4*i])*hz;
      const v=[rd[0]+12*hz,rd[1],rd[2]];
      const a=v.reduce((r,x)=>r+x*x,0);
      for(let cycle=Math.ceil((tu-hi*hz-2)/4);cycle<=Math.floor((tu-lo*hz+2)/4);cycle++){
        const q=[ro[0]-12*(tu-cycle*4), ro[1]-1.3, ro[2]+1];
        const b=v.reduce((r,x,j)=>r+x*q[j],0), c=q.reduce((r,x)=>r+x*x,-.3025);
        const disc=b*b-a*c;
        if(disc<0 || a<1e-14)continue;
        for(let start of [(-b-Math.sqrt(disc))/a,(-b+Math.sqrt(disc))/a]){
          if(start<lo || start>hi || start>=limit) continue;
          if(Math.abs(tu-hz*start-cycle*4)<=2)limit=start;
        }
      }
    }
    return limit;
  }
  const C=[.5,1,4,8,12,12.00001,20,100,1e5];
  for(let i=0;i<350;i++){
    const h=new ConeHistory(C[i%C.length],origin);
    const scenario=i%5;
    const phase=30*rand();
    if(scenario===1){
      h.advance(phase,4,origin);
      h.advance(phase+.65*rand(),C[(i+4)%C.length],origin);
    }
    if(scenario===2){
      h.advance(phase,12,origin);
      h.advance(phase+1.4*rand(),C[(i+1)%C.length],origin);
    }
    h.advance(phase+2,h.c,origin);
    let o=[40*rand()-20,1.65,46*rand()-14], pt=[48*rand()-24,1.3+rand()-.5,-1], off=rand()*15;
    if(scenario===3) o=[rand()>.5?-25:25,1.3,-1];
    if(scenario===4) {o=[24,1.3,-1];pt=[-24,1.3,-1];}
    let v=pt.map((x,j)=>x-o[j]);const mag=Math.hypot(...v);
    v=v.map(x=>x/mag);
    const expected=ballRef(h,o,v,off), got=cast(h,o,v,off,1)[0];
    if(Math.abs(got-expected)>.003)throw Error(JSON.stringify({o,v,off,expected,got,scenario,epochs:h.epochs,t:h.t}));
    if(got<100)hits++;
  }
  console.log('Crosscheck analytic periodic branches:',hits,'hits of 350 rays');
  console.log('GPU analytic rays OK: body, head, limbs, afterimage, double image, time knots.');
})();
