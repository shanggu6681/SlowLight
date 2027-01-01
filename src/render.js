// One WebGL 2 ray kernel for geometry, reflection and shadows. A tap reuses
// it on a 3-pixel offscreen surface. Readback never blocks on a GPU fence.
(() => {
'use strict';
const UNIFORMS = ['Pick','WaveAges','Beta','Second','Probe','Cone[0]','Time','Flashes','Res','Tan',
                  'Cam','Forward','Right','Up','Exposure','Sun','Debug','Wind','Sensor'];
const VERTEX = '#version 300 es\nvoid main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(p*2.-1.,0.,1.); }';
const SUNS = [[-.355,.237,-.905],[.28,.48,.88],[.82,.40,-.24]].map(d=>d.map(x=>x/Math.hypot(...d)));
const ZERO = [0,0,0];
const touch = matchMedia('(pointer:coarse)');
const labels = ['地面','装置','数字钟','风轮','摆锤','镜面','闪光灯','弹跳球','自身','轨道球'];

function decode(pixel, profile) {
  const tag=pixel[2]>>>24, id=(tag&15)-1;
  const lengths=new Float32Array(pixel.buffer,pixel.byteOffset,2);
  const distance=lengths[0],reflected=!!(tag&16);
  if(id<0) return {label:distance===0?'无入射光':'远景', reflected:!!(tag&16), distance:null, delay:null};
  // Match the compressed profile used in the shader, including while changing c.
  function delayAt(d) {
    let i=1;
    while(i<profile[1] && d>profile[i*4+1])i++;
    const j=i*4;
    return profile[j+2]+(d-profile[j])*profile[j+3];
  }
  const path={label:labels[id]||'物体',reflected,distance,delay:delayAt(distance)};
  if((tag&32) && lengths[1]>0){
    const object=(pixel[2]&255)-1;
    path.shadow={label:labels[object]||'装置',distance:lengths[1],delay:delayAt(lengths[1])};
  }
  return path;
}

class Renderer {
  constructor(canvas){
    this.canvas=canvas;
    this.gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false,
                                        powerPreference:touch.matches?'default':'high-performance'});
    this.scale=1;
    this.waveAges=new Float32Array(4);
  }
  async prepare(){
    const gl=this.gl;
    if(!gl) throw Error('需要 WebGL 2，请用开启图形加速的系统浏览器打开。');
    gl.disable(gl.DITHER);
    this.pending=null;
    this.width=this.height=0;
    this.maxSize=Math.min(...gl.getParameter(gl.MAX_VIEWPORT_DIMS));
    this.fbo=gl.createFramebuffer();
    this.packet=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,this.packet);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,3,1);
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,this.packet,0);
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('无法创建光程读数缓存');
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.bindTexture(gl.TEXTURE_2D,null);

    const parallel=gl.getExtension('KHR_parallel_shader_compile');
    function compile(type,source){
      const s=gl.createShader(type);
      gl.shaderSource(s,source);gl.compileShader(s);
      return s;
    }
    const vert=compile(gl.VERTEX_SHADER,VERTEX);
    const program=this.program=gl.createProgram();
    const frag=compile(gl.FRAGMENT_SHADER,'#version 300 es\nprecision highp float;precision highp int;\n'+coneGLSL+worldGLSL+lightGLSL);
    gl.attachShader(program,vert);gl.attachShader(program,frag);
    gl.linkProgram(program);
    if(parallel){
      while(!gl.getProgramParameter(program,parallel.COMPLETION_STATUS_KHR)){
        if(gl.isContextLost())throw Error('图形设备正在恢复');
        await new Promise(resolve=>setTimeout(resolve,16));
      }
    }
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)){
      throw Error(gl.getShaderInfoLog(frag)||gl.getShaderInfoLog(vert)||gl.getProgramInfoLog(program)||'图形程序编译失败');
    }
    gl.useProgram(program);
    const U=this.U={};
    for(const name of UNIFORMS)U[name]=gl.getUniformLocation(program,'u'+name);
    for(const [key,value] of [['uSlices',24],['uPaths',4],['uOctaves',5],['uRidges',3]])
      gl.uniform1i(gl.getUniformLocation(program,key),value);
    gl.uniform1f(U.Exposure,1.);
    gl.deleteShader(frag);
    gl.deleteShader(vert);
    this.buffer=gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER,this.buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER,24,gl.STREAM_READ);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER,null);
  }
  adapt(fps) {
    const min=touch.matches?30:36;
    if(fps<min-2) this.scale=Math.max(.42,this.scale*Math.max(.72,Math.sqrt(fps/min)));
    else if(fps>min+14) this.scale=Math.min(1.14,this.scale+.055);
  }
  resize(quality){
    const gl=this.gl, cv=this.canvas;
    const mobile=touch.matches, auto=quality==='auto';
    const cw=Math.max(2,innerWidth), ch=Math.max(2,innerHeight);
    const ratio=Math.min(window.devicePixelRatio||1,1.6);
    const cap=mobile?(auto?920000:1750000):2800000;
    let s=auto?Math.min(mobile?1.16:1.28,ratio)*this.scale:ratio*Number(quality);
    s=Math.min(s,Math.sqrt(cap/(cw*ch)),this.maxSize/Math.max(cw,ch));
    let w=Math.max(2,Math.round(cw*s)), h=Math.max(2,Math.round(ch*s));
    if(this.width===w && this.height===h)return;
    cv.width=w;cv.height=h;
    this.width=gl.drawingBufferWidth;this.height=gl.drawingBufferHeight;
    if(this.width<1||this.height<1)throw Error('无法分配绘图缓存');
    gl.viewport(0,0,this.width,this.height);
  }
  sample(branch,x,y){
    const gl=this.gl;
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.fbo);
    gl.viewport(0,0,3,1);
    gl.uniform2i(this.U.Pick,x,y);
    gl.drawArrays(gl.TRIANGLES,0,3);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER,this.buffer);
    gl.readPixels(0,0,3,1,gl.RGBA,gl.UNSIGNED_BYTE,branch*12);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER,null);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.viewport(0,0,this.width,this.height);
    gl.uniform2i(this.U.Pick,-1,-1);
  }
  poll(){
    const gl=this.gl, item=this.pending;
    if(!item) return null;
    const status=gl.clientWaitSync(item.fence,0,0);
    if(status===gl.TIMEOUT_EXPIRED)return null;
    gl.deleteSync(item.fence);this.pending=null;
    if(status===gl.WAIT_FAILED)return null;
    // Consume the entire PBO, including the reserved second-branch slot.
    const data=new Uint32Array(6);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER,this.buffer);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER,0,data);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER,null);
    const paths=[];
    for(let i=0;i<item.branches;i++)paths.push(decode(data.subarray(i*3,i*3+3),item.profile));
    return {point:item.point,t:item.t,paths};
  }
  draw({pos,right,up,forward,t,beta,relative,wind,instant,hist,waves,flashes,probe,sun,depth,vfov,quality,point,overview}){
    const gl=this.gl;
    this.resize(quality);
    const w=this.width,h=this.height;
    const pick=point&&!this.pending;
    const x=pick?Math.min(w-1,Math.floor(point.x*w)):-1;
    const y=pick?h-1-Math.min(h-1,Math.floor(point.y*h)):-1;
    // The overview includes the full rotor and the mirror in portrait. Each
    // experiment keeps a closer lens so the instrument remains readable.
    const fit=overview?1.34:.94;
    const tan=Math.tan(vfov*Math.PI/360)*Math.min(overview?3.25:2.28,Math.max(1,fit*h/w));
    const cones=instant?hist.instantaneous():hist.pack();
    const v=relative&&!instant?beta:ZERO;
    const air=instant?ZERO:(wind||ZERO);
    const ratio2=v[0]*v[0]+v[2]*v[2], branches=ratio2>1.00002?2:1;
    const dark=ratio2>=.99999 && v[0]*forward[0]+v[2]*forward[2]<=Math.sqrt(Math.max(0,ratio2-1));
    for(let i=0;i<4;i++)this.waveAges[i]=waves[i]==null?1000:t-waves[i];
    const U=this.U;
    gl.useProgram(this.program);
    gl.uniform2i(U.Pick,-1,-1);
    gl.uniform3fv(U.Beta,v);gl.uniform1i(U.Probe,probe);
    gl.uniform3fv(U.Wind,air);gl.uniform1i(U.Sensor,relative?1:0);
    gl.uniform4fv(U.WaveAges,this.waveAges);
    gl.uniform2f(U.Res,w,h);gl.uniform1f(U.Tan,tan);gl.uniform3fv(U.Cam,pos);
    gl.uniform3fv(U.Right,right);gl.uniform3fv(U.Up,up);gl.uniform3fv(U.Forward,forward);
    gl.uniform1f(U.Time,t);gl.uniform4fv(U.Flashes,flashes);gl.uniform4fv(U['Cone[0]'],cones);
    gl.uniform1f(U.Debug,depth?1:0);gl.uniform3fv(U.Sun,SUNS[sun]);
    for(let branch=0;branch<branches;branch++){
      gl.uniform1i(U.Second,branch);
      if(pick)this.sample(branch,x,y);
      if(branch>0){
        gl.enable(gl.BLEND);gl.blendColor(0,0,0,.5);gl.blendFunc(gl.CONSTANT_ALPHA,gl.ONE_MINUS_CONSTANT_ALPHA);
      }else gl.disable(gl.BLEND);
      gl.drawArrays(gl.TRIANGLES,0,3);
    }
    if(point && !this.pending){
      this.pending={point,branches,t,profile:cones.slice(0,124),fence:gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0)};
      gl.flush();
    }
    return dark;
  }
}
window.SlowRenderer=Renderer;
})();
