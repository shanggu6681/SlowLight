window.lightGLSL = `
float glowPulse(float time) {
 vec4 dt=time-uFlashes;
 vec4 flash=smoothstep(vec4(0.),vec4(.018),dt)*(1.-smoothstep(vec4(.075),vec4(.34),dt));
 return max(max(flash.x,flash.y),max(flash.z,flash.w));
}
// Low-lying transmitter, with a fixed luminous centre and a separate metal housing.
void lamp(inout Hit a,vec3 ro,vec3 rd,float off){
 cube(a,ro,rd,vec3(0,.106,2),vec3(.505,.106,.505),dark);
 cube(a,ro,rd,vec3(0,.23,2),vec3(.328,.102,.328),ivory);
 cube(a,ro,rd,vec3(0,.77,2),vec3(.095,.5,.095),dark);
 cube(a,ro,rd,vec3(0,1.267,2),vec3(.235,.112,.235),orange);
 cube(a,ro,rd,vec3(0,1.4,2),vec3(.27,.048,.27),dark);
 cube(a,ro,rd,vec3(0,1.95,2),vec3(.23,.047,.23),dark);
 orb(a,ro,rd,beacon,.237,ice,.76,6);
 if(a.id==6) {
   float w=glowPulse(uTime-delayAt(off+WK*length(ro-beacon)));
   a.base=mix(vec3(.026,.42,.53)+ice*pow(.5+.5*a.n.y,4.),vec3(1.6),w);
   if(abs(a.n.y)<.24)a.base=ice+w;
 }
}
// Bouncing sphere. Search only the portion of a ray inside its narrow vertical column,
// intersect it against the time-varying height and bisect the first entering surface.
const vec3 bounce=vec3(3.56,0,-3.95);
float heightAt(float t){float v=fract(t*.48);return .50+4.*v*(1.-v)*3.15;}
float bounceHit(vec3 o,vec3 d,float off,float cap,out vec3 n) {
 vec3 q=o-bounce; vec2 b=q.xz; float z=max(dot(d.xz,d.xz),.0000001);
 float a=dot(b,d.xz), disc=a*a-z*(dot(b,b)-.46*.46);
 if(disc<0.)return 999.;
 float l=max(.001,(-a-sqrt(disc))/z),h=min(cap,(-a+sqrt(disc))/z);
 if(l>h)return 999.;
 vec2 y=q.y+d.y*vec2(l,h);
 if(min(y.x,y.y)>4.13 || max(y.x,y.y)<0.)return 999.;
 float stepD=(h-l)/float(uSlices);float lo=l;
 for(int i=1;i<=uSlices;i++){
  float hi=l+stepD*float(i);
  vec3 delta=q+d*hi;delta.y-=heightAt(uTime-delayAt(off+WK*hi));
  if(dot(delta,delta)<=.2116){
    for(int j=0;j<int(uCone[32].w);j++){
      float mid=.5*(lo+hi);
      vec3 v=q+d*mid;v.y-=heightAt(uTime-delayAt(off+WK*mid));
      if(dot(v,v)<.2116)hi=mid;else lo=mid;
    }
    n=normalize(q+d*hi-vec3(0,heightAt(uTime-delayAt(off+WK*hi)),0));return hi;
  }
  lo=hi;
 }
 return 999.;
}
// Pendulum moving on a plane, a second time reference behind the viewer.
float pendulum(vec3 o,vec3 d,float off,float cap,out vec3 col){
 float t=(20.-o.z)/d.z;
 if(t<.001||t>=cap)return 999.;
 vec2 v=o.xy+t*d.xy-vec2(-4.85,5.0);
 if(abs(v.x)>4.||v.y>0.||v.y< -5.)return 999.;
 float angle=1.06*sin((uTime-delayAt(off+WK*t))*1.75);
 vec2 ax=vec2(sin(angle),-cos(angle));
 if(abs(dot(v,vec2(-ax.y,ax.x)))<.041&&band(dot(v,ax),0.,3.7)>.5){col=dark;return t;}
 float k=length(v-ax*3.58);
 if(k<.58){col=k>.48?dark:k>.17?orange:ivory;return t;}
 return 999.;
}
void stage(inout Hit a,vec3 ro,vec3 rd,float off,bool shadowRay) {
 if(rd.y<-.00001){
   float t=-ro.y/rd.y;
   put(a,t,vec3(0,1,0),vec3(.7),0.,0);
 }
 vec3 n,clr;
 vec3 inv=1./mix(rd,vec3(1.e-8),lessThan(abs(rd),vec3(1.e-8)));
 if(touches(ro,inv,vec3(0,2.28,-8),vec3(4.43,2.29,1.07),a.d))clockModel(a,ro,rd,off);
 if(touches(ro,inv,mir,vec3(2.42,2.25,1.29),a.d))mirrorSurface(a,ro,rd);
 if(touches(ro,inv,vec3(-6.75,3.52,-4.2),vec3(2.47,3.53,2.23),a.d))fan(a,ro,rd,off);
 if(touches(ro,inv,vec3(0,1.,2),vec3(.51,1.01,.51),a.d))lamp(a,ro,rd,off);
 if(shadowRay && a.id>=0)return;
 float bp=bounceHit(ro,rd,off,a.d,n);
 if(bp<a.d){
    float r=n.y; put(a,bp,n,abs(r)<.09?ivory:vec3(1.,.28,.055),0.,7);
 }
 if(touches(ro,inv,vec3(-4.85,2.6,20),vec3(4.34,2.61,.22),a.d)){
 float pn=pendulum(ro,rd,off,a.d,clr);
 if(pn<a.d)put(a,pn,vec3(0.0,0.0,rd.z > 0.0 ? -1.0 : 1.0),clr,0.,4);
 cube(a,ro,rd,vec3(-4.85,5.07,20),vec3(4.3,.13,.20),dark);
 for(int i=0;i<2;i++){
   float s=i==0?-1.:1.;
   cube(a,ro,rd,vec3(-4.85+4.16*s,2.50,20),vec3(.13,2.5,.175),ivory);
   cube(a,ro,rd,vec3(-4.85+4.16*s,.5,20),vec3(.16,.5,.21),orange);
 }
 }
 for(int i=0;i<2;i++){
   float s=i==0?-1.:1.;
   if(!touches(ro,inv,vec3(s*18.5,1.4,-1.),vec3(.25,1.41,1.41),a.d))continue;
   cube(a,ro,rd,vec3(s*18.5,.75,-1.),vec3(.24,.75,1.4),dark);
   cube(a,ro,rd,vec3(s*18.5,2.05,-1.),vec3(.14,.75,1.4),orange);
 }
 if(shadowRay && a.id>=0)return;
 // The earliest obstruction along this past-directed ray occludes all later hits.
 float kind=0.;float hitD=a.d;
 hitConeBall(ro,rd,off,hitD,n,kind);
 if(shadowRay && kind>.5){a.d=hitD;return;}
 if(!uProbe){
   float selfKind=0.;vec3 sn;
   hitConeSelf(ro,rd,off,hitD,sn,selfKind);
   if(selfKind>.5){kind=selfKind;n=sn;}
 }
 if(kind>.5 && hitD<a.d){
   vec3 paint=vec3(.035,.47,.97);float emissive=.11;
   if(kind<1.5){
      float bandPos=dot(n,vec3(.95,.0,.31));
      if(abs(bandPos)<.084||abs(bandPos+.22)<.032)paint=ice*1.4;
      if(bandPos>.70)paint=dark*.70;
   }else{
      paint=kind<2.5?orange:kind<3.5?ivory:vec3(.10,.17,.22);
      if(kind>2.5&&kind<3.5&&abs(n.y-.08)<.41)paint=dark+ice*(.20+.33*pow(1.-abs(n.y-.08)*2.4,4.));
      if(kind>2.5&&kind<3.5&&abs(n.y+.39)<.04)paint=hot;
      if(kind>1.5&&kind<2.5&&abs(n.y+.51)<.11)paint=dark;
      if(kind<2.5 && abs(n.y-.48)<.11)paint=ivory;
      if(kind>3.5&&n.y<-.62)paint=orange;
      if(kind>4.5)paint=hot;
      emissive=0.;
   }
   put(a,hitD,n,paint,emissive,kind<1.5?9:8);
 }
}
float lineAA(float r,float w,float aa){return 1.-smoothstep(w-aa,w+aa,r);}
vec3 paintFloor(vec3 p,vec3 rd,float rayD){
 vec2 q=p.xz;
 float aa=clamp((rayD*uTan/uRes.y)*.82,.001,.42);
 float farAA=min(.38,aa/max(.06,abs(rd.y)));
 vec2 uv=q+vec2(.4,.5);
 vec2 dq=abs(mod(uv+1.5,3.)-1.5);
 vec3 col=mix(vec3(.61,.655,.65),vec3(.75,.75,.685),.35+.45*h21(floor(uv/3.)));
 col*=1.-.43*max(lineAA(dq.x,.012,aa)*min(1.,.022/aa),lineAA(dq.y,.012,farAA)*min(1.,.018/farAA));
 col+=.035*(ns(q*3.)-.5)+.044*(h21(floor(q*118.))-.5);
 float radius=length(q-vec2(0,5.)),edge=max(abs(q.x)/21.,abs(q.y-8.)/26.);
 if(edge>.98){
   vec2 v=q*vec2(.16,1.);
   col=mix(vec3(.72,.49,.32),vec3(.93,.72,.49),fractal(v));
   col+=.03*ns(q*7.);
   if(edge<1.)col=vec3(.18,.24,.25);
 }else{
  float x=abs(q.x), lane=abs(q.y+1.);
  if(lane<.76){
    col=mix(col,vec3(.26,.355,.41),.91);
    if(lane>.54)col=vec3(.12,.21,.255);
    col=mix(col,ice*.74,lineAA(lane,.040,farAA)*min(1.,.105/farAA));
    if(mod(q.x+.12,.5)<.24)col=mix(col,ivory,lineAA(abs(lane-.48),.028,farAA)*min(1.,.072/farAA));
  }
  if(abs(lane-.87)<.044)col=ivory;
  float r=length(q-vec2(0,2.));
  if(r<1.31)col*=.63;
  if(abs(r-1.355)<.043|| (abs(r-1.5)<.021&&mod(atan(q.y-2.,q.x)*6.,1.)<.44))col=ivory;
  if(q.y>3.6&&x<1.58){
    if(x>1.404)col=dark*1.45;
    if(abs(x-1.48)<.026)col=ice;
    if(abs(x-1.34)<.018)col=ivory;
    if(x<.047&&mod(q.y-2.,1.)<.41)col=ivory;
    float whole=mod(q.y-2.+.045,1.);
    if(whole<.07&&x>1.12)col=ivory;
    if(mod(q.y-2.+.04,4.)<.115&&x>.71&&x<1.4) col=orange;
    float tag=floor((q.y-2.)*.25+.5)*4.;
    if(q.x<0.&&tag>=4.&&abs(q.y-2.-tag)<.29){
      vec2 uv=vec2((q.x+.69),2.+tag-q.y)*4.25;
      float label=led(uv,int(mod(tag,10.)),.045);
      if(tag>=10.)label+=led(uv+vec2(1.11,0),int(floor(tag*.1)),.045);
      col=mix(col,ivory,sat(label));
    }
  }
  if(x>15.8&&x<16.06)col=orange;
  if(x>16.16&&x<16.23)col=ivory;
  if(abs(length(q-bounce.xz)-.91)<.042)col=orange;
  if(abs(radius-11.)<.034 && x>3. && lane>.96)col=ivory;
  float occl=min(min(length(q-beacon.xz)*1.55,length(q-(turbine-wn*.46).xz)*.85),length(q-vec2(0,-8))*.25);
  col*=.72+.28*smoothstep(.0,1.1,occl);
 }
 return col;
}
vec3 surface(Hit a,vec3 p,vec3 rd,float dist,float shade,float flash){
 vec3 n=a.n;
 vec3 base=a.id==0?paintFloor(p,rd,dist):a.base;
 float light=dot(n,uSun);
 vec3 env=mix(vec3(.42,.408,.414),vec3(.67,.76,.88),n.y*.5+.5);
 float diffuse=sqrt(sat(light));
 vec3 color=base*(env+vec3(.78,.642,.37)*(1.-shade)*diffuse);
 vec3 H=normalize(uSun-rd);
 float gloss=a.id==0?.115:.39;
 color+=vec3(1.,.86,.64)*(1.-shade)*gloss*pow(sat(dot(n,H)),a.id==0?60.:34.);
 float rim=pow(1.-sat(-dot(rd,n)),3.);
 color+=rim*(a.id==0?.04:.19)*vec3(.80,.91,1.);
 if(a.id>=7)color+=.27*vec3(.68,.84,1.)*pow(sat(dot(rd,reflect(normalize(vec3(.18,.72,-.71)),n))),18.);
 if(a.id>=7)color+=vec3(.13,.075,.01)*pow(1.-sat(-dot(rd,n)),2.);
 color=mix(color,base,a.glow);
 color+=flash*vec3(.69,.93,1.);
 return mix(color,vec3(.91,.804,.70),smoothstep(6.,150.,dist)*.86);
}
// Re-use one intersection kernel for up to four rays: camera, reflection,
// sunlight, lamp. Shadow rays start at the observed surface time and travel
// further into the past. No full-resolution intermediate surface is retained.
vec4 bytes(uint x){
 return vec4(uvec4(x,x>>8u,x>>16u,x>>24u)&uvec4(255u))/255.;
}
void main(){
 bool measure=uPick.x>=0;
 vec2 frag=measure?vec2(uPick)+.5:gl_FragCoord.xy;
 vec2 q=(2.*frag-uRes)/uRes.y;
 vec3 rd=normalize(uForward+uTan*(q.x*uRight+q.y*uUp)),ro=uCam;
 bool litRay=true;
 if(uSensor>0){
   litRay=sensorRay(rd);
   if(litRay){
     vec3 d=rd-uWind;float dl=length(d);
     litRay=dl>1e-5;
     if(litRay){rd=d/dl;WK=1./dl;}
   }
 }else{
   WK=windK(rd);litRay=WK>0.;
 }
 if(!litRay){outColor=measure?vec4(0.):vec4(.017,.036,.058,1.);return;}
 bool reflected=false;
 int state=0; // 0 primary/mirror, 1 sunlight, 2 flash
 float cap=FAR, off=0.,halo=0.,shade=0.,flash=0.,blockDistance=0.;
 vec3 eye=ro,look=rd,point=ro,lightDir=rd;
 float lightDist=0.,meterDistance=0.;
 Hit face=Hit(FAR,vec3(0,1,0),vec3(.5),0.,-1);
 int blocker=-1;
 for(int k=0;k<uPaths;k++){
   Hit a=Hit(cap,vec3(0,1,0),vec3(.5),0.,-1);
   stage(a,ro,rd,off,state!=0 && !measure);
   if(state==0){
     point=ro+a.d*rd;
     vec3 rel=beacon-ro;
     float proj=dot(rd,rel),m=length(rel-rd*proj);
     if(proj>0.&&proj<a.d+.25&&m<2.){
        float pulse=glowPulse(uTime-delayAt(off+WK*proj));
        halo+=.018*exp(-3.25*m)+pulse*(1.35*exp(-2.*m)+.65*exp(-7.5*abs(rel.y-rd.y*proj)))*(1.-smoothstep(.35,2.,m));
     }
     meterDistance=off+WK*(a.id==6?length(rel):a.d);
     off+=WK*a.d;
     if(a.id==5 && !reflected){
       reflected=true;rd=reflect(rd,a.n);WK=windK(rd);ro=point+.004*rd;off+=WK*.004;continue;
     }
     face=a;look=rd;
     if(reflected)eye-=2.*mn*(dot(eye-mir,mn)-.13);
     if(a.id<0 || (!measure&&uDebug>.5) || (measure&&a.id!=0))break;
     vec3 b=beacon-point;lightDist=length(b);
     if(!measure && lightDist<14. && a.id!=6 && dot(a.n,b)>0.){
        lightDir=b/max(lightDist,.001);
        flash=glowPulse(uTime-delayAt(off+windK(lightDir)*lightDist))*6.*sat(dot(a.n,lightDir))/(1.+lightDist*lightDist);
     }
     ro=point+a.n*.009;
     if(dot(a.n,uSun)>.001 && abs(point.x)<=35. && abs(point.z)<=46.){
        state=1;rd=uSun;WK=windK(uSun);cap=35.;continue;
     }
   }else if(state==1){
     if(a.d<cap){shade=1.;blockDistance=off+WK*a.d;blocker=a.id;}
   }else{
     if(a.d<cap)flash=0.;
     break;
   }
   if(flash<=0.)break;
   state=2;rd=lightDir;WK=windK(lightDir);cap=lightDist-.27;
 }
 if(measure){
   uint tag=uint(face.id+1)+(reflected?16u:0u)+(blocker>=0?32u:0u);
   int field=int(gl_FragCoord.x);
   outColor=bytes(field==0?floatBitsToUint(meterDistance):field==1?floatBitsToUint(blockDistance):
                  (tag<<24u)|uint(blocker+1));
   return;
 }
 vec3 rgb;
 if(face.id<0)rgb=skyColor(look,eye);
 else if(uDebug>.5){
   float lag=delayAt(off);
   vec3 col1=mix(vec3(.03,.13,.19),vec3(.18,.96,.95),sat(lag*.25));
   col1=mix(col1,vec3(1.,.37,.09),sat((lag-4.)*.16));
   rgb=col1*(.52+.47*sat(dot(face.n,uSun)))*(1.-.26*fract(lag))+vec3(.24)*(1.-smoothstep(.0,.042,fract(lag)));
 }else rgb=surface(face,point,look,off,shade,flash);
 if(reflected)rgb=rgb*vec3(.82,.95,.99)+vec3(.016,.039,.059);
 rgb+=ice*halo;
 vec2 v=frag/uRes-.5;
 rgb*=1.-.20*dot(v,v);
 rgb=clamp(rgb*uExposure,0.,1.);
 rgb+=(h21(frag)-.5)/208.;
 outColor=vec4(rgb,1.);
}
`;
