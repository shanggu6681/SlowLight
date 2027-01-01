// Geometry, paint and atmosphere. Camera space is in metres, +Y up.
// Radiance here uses artist-chosen display colours. Intersection times are physical game seconds.
window.worldGLSL = `
uniform vec2 uRes;
uniform float uTime, uTan, uDebug, uExposure;
uniform vec3 uCam, uForward, uRight, uUp, uSun;
uniform vec4 uFlashes;
uniform int uSlices,uPaths,uOctaves,uRidges;
uniform ivec2 uPick;
uniform bool uSecond,uProbe;
uniform int uSensor;
uniform vec3 uBeta;
// In experimental mode an incoming world ray -c d has velocity -c d - v
// relative to the detector. Solve |lambda * look - v/c|=1 for positive lambda.
// With a drifting medium the detector's speed relative to the light frame is
// uBeta - uWind, so the same solver is used there.
// Two incident rays share one local direction when the observer outruns light.
bool sensorRay(inout vec3 rd){
 vec3 beta=uBeta-uWind;
 float along=dot(rd,beta);
 float disc=1.-dot(beta,beta)+along*along;
 if(disc<0.)return false;
 float s=along+(uSecond?-1.:1.)*sqrt(disc);
 if(s<1.e-5)return false;
 rd=normalize(s*rd-beta);return true;
}
out vec4 outColor;
const float PI=3.14159265359;
const float FAR=145.;
const vec3 dark=vec3(.078,.122,.156), ivory=vec3(.94,.94,.86), orange=vec3(1.0,.32,.09);
const vec3 ice=vec3(.23,.95,1.0), hot=vec3(1.,.66,.21);
const vec3 beacon=vec3(0,1.65,2), turbine=vec3(-6.75,3.74,-4.2);
const vec3 mir=vec3(6.2,2.25,-2.55);
const vec3 mn=vec3(-.44294,0,.89661), mx=vec3(.89661,0,.44294);
const vec3 wn=vec3(.66913,0,.743145), wx=vec3(.743145,0,-.66913);
float sat(float x){return clamp(x,0.,1.);}
float box2(vec2 v,vec2 w){vec2 a=abs(v)-w;return length(max(a,0.))+min(max(a.x,a.y),0.);}
float band(float x,float lo,float hi){return step(lo,x)-step(hi,x);}
float h21(vec2 p){
 vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));p3+=dot(p3,p3.yzx+33.33);
 return fract((p3.x+p3.y)*p3.z);
}
float ns(vec2 p){
 vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1)),f.x),f.y);
}
float fractal(vec2 p) {
 float r=0.;float s=.54;
 for(int i=0;i<uOctaves;i++){r+=ns(p)*s;p=mat2(1.7,-1.26,1.26,1.7)*p+5.;s*=.48;}
 return r;
}
vec3 skyColor(vec3 d,vec3 p){
 float h=max(d.y,0.),mu=max(dot(uSun,d),0.);
 vec3 sky=mix(vec3(.99,.81,.65),vec3(.37,.66,.81),smoothstep(-.035,.26,h));
 sky=mix(sky,vec3(.065,.25,.45),smoothstep(.21,.82,h));
 sky+=vec3(.3,.055,-.07)*pow(mu,4.)*exp(-h*2.);
 if(h>.015){
   vec2 uv=d.xz/(h+.075);
   float cl=fractal(uv*vec2(1.3,4.4)+vec2(.72,.74));
   sky=mix(sky,mix(vec3(.97,.96,.94),vec3(1.,.88,.73),mu),smoothstep(.48,.78,cl)*.64*smoothstep(0.,.21,h));
   sky+=.045*smoothstep(.52,.67,ns(uv*vec2(.53,14.)))*smoothstep(.09,.36,h);
 }
 float r=length(uSun-d);
 sky+=vec3(1.,.66,.25)*(.36*exp(-8.*r)+.55*exp(-30.*r));
 sky=mix(sky,vec3(1.35,1.25,1.),1.-smoothstep(.038,.041,r));
 // Distant ridges in three scales with wind eroded strata.
 if(d.y<.235){
   for(int j=0;j<uRidges;j++){
     float k=float(j);
     vec2 a=normalize(d.xz+vec2(.00001))+p.xz/(570.-k*185.);
     float b=atan(a.x,a.y)+k*14.;
     vec2 v=vec2(b*7.1,41.3+13.*k);
     float f=fractal(v);
     float top=(.167-.042*k)*(.32+.75*f)+(.040-.018*k)*smoothstep(.41,.54,f)+.008*ns(v*18.)-.020*k;
     if(d.y<top){
       float rock=fractal(vec2(v.x*12.,d.y*23.));
       float slope=ns(vec2(v.x*8.+d.y*6.,v.y));
       slope+=.32*(fractal(vec2(v.x*27.+16.*d.y, d.y*29.))-.5);
       float ledge=ns(vec2(v.x*1.7,d.y*210.+2.*rock));
       vec3 shale=mix(vec3(.27,.36,.46),vec3(.79,.45,.29),smoothstep(.20,.95,.4*rock+slope+.22*ledge-.11));
       shale+=vec3(.18,.12,.055)*smoothstep(.55,.77,ledge);
       shale*=.82+.27*rock+.15*smoothstep(top-.025,top,d.y);
       vec3 haze=vec3(1.,.79,.65)+vec3(.12,.09,.035)*pow(mu,4.);
       sky=mix(shale,haze,clamp(.74-.21*k+.15*(1.-smoothstep(-.05,.12,d.y)),.22,.88));
     }
   }
 }
 return sky;
}
struct Hit { float d; vec3 n; vec3 base; float glow; int id; };
void put(inout Hit a,float d,vec3 n,vec3 base,float glow,int id){
 if(d>.001 && d<a.d)a=Hit(d,n,base,glow,id);
}
// Conservative, shared world bounds. Exact intersections still run for any
// group touched by a primary, reflected or shadow ray before its closest hit.
bool touches(vec3 ro,vec3 inv,vec3 center,vec3 radius,float cap) {
 vec3 mid=(center-ro)*inv, reach=radius*abs(inv);
 vec3 a=mid-reach, b=mid+reach;
 return max(0.,max(max(a.x,a.y),a.z))<=min(cap,min(min(b.x,b.y),b.z));
}
float rectHit(vec3 p,vec3 dir,vec3 halfSize,out vec3 n) {
 vec3 inv=1./mix(dir,vec3(.000001),lessThan(abs(dir),vec3(.000001)));
 vec3 k=-p*inv,h=abs(inv)*halfSize;
 vec3 near=k-h,far=k+h;
 float t=max(max(near.x,near.y),near.z);
 float z=min(min(far.x,far.y),far.z);
 n=-sign(inv)*step(vec3(t),near);
 if(t<.001){n=sign(inv)*step(far,vec3(z));t=z;}
 return z>=t&&t>.001?t:999.;
}
void cube(inout Hit a,vec3 o,vec3 d,vec3 c,vec3 w,vec3 paint){
 vec3 n;float t=rectHit(o-c,d,w,n);put(a,t,n,paint,0.,1);
}
void orb(inout Hit a,vec3 o,vec3 d,vec3 c,float r,vec3 paint,float glow,int id){
 vec3 p=o-c;float b=dot(p,d),h=b*b-dot(p,p)+r*r;
 if(h>=0.){float t=-b-sqrt(h);put(a,t,(p+t*d)/r,paint,glow,id);}
}
// A true per-sample seven-segment face. Different columns can read different times.
float led(vec2 p,int dig,float aa){
 int mask=dig==0?119:dig==1?36:dig==2?93:dig==3?109:dig==4?46:dig==5?107:dig==6?123:dig==7?37:dig==8?127:111;
 float v=abs(p.y);int m=v>.4?(p.y>0.?1:64):8;
 vec2 e=vec2(abs(p.x),abs(v-(v>.4?.80:0.)));
 float q=(mask&m)==0?2.:max(e.y-.066,e.x+e.y-.39);
 m=(p.y>0.?2:16)*(p.x>0.?2:1);
 vec2 z=abs(vec2(abs(p.x)-.398,v-.40));
 float g=(mask&m)==0?2.:max(z.x-.066,z.x+z.y-.39);
 return 1.-smoothstep(-aa,aa,min(q,g));
}
float clockFace(vec2 p,float te,float aa){
 float ct=floor(mod(te,3600.)*10.);
 float v=0.;p.x-=.065*p.y;
 for(int i=0;i<5;i++){
    float x=float(i)*1.15-2.82+step(2.,float(i))*.45+step(4.,float(i))*.39;
    if(abs(p.x-x)<.54){
      float k=i==0?6000.:i==1?600.:i==2?100.:i==3?10.:1.;
      int digit=int(mod(floor(ct/k),(i==0||i==2)?6.:10.));
      v=led(p-vec2(x,0.),digit,aa);
    }
 }
 v=max(v,1.-smoothstep(.073-aa,.073+aa,length(vec2(p.x+.86,abs(p.y)-.36))));
 v=max(v,1.-smoothstep(.08-aa,.08+aa,length(p-vec2(1.87,-.73))));
 return v;
}
void clockModel(inout Hit a,vec3 ro,vec3 rd,float off){
 vec3 c=vec3(0,3,-8);
 vec3 n;float d=rectHit(ro-c,rd,vec3(4.12,1.56,.415),n);
 if(d<a.d){
  vec3 p=ro+rd*d-c;vec3 col=ivory; float glow=0.;
  vec2 uv=p.xy;
  float edge=box2(uv,vec2(3.76,1.21))-.16;
  if(n.z>.9){
    if(edge<0.){
     float te=uTime-delayAt(off+WK*d);
     float digit=clockFace(uv*1.09,te,(off+WK*d)*uTan/uRes.y);
     col=vec3(.028,.065,.087)+.020*uv.y;
     col+=vec3(.035,.068,.066)*(1.-smoothstep(0.,.85,abs(uv.y)));
     col=mix(col,vec3(.94,1.,.91),digit);glow=.91;
     if(abs(uv.y)>1.14 && abs(uv.y)<1.20 && abs(uv.x)<3.58) {
       col=mod(uv.x+.035,.16)<.07 ? (uv.x<mod(te,4.)*1.79-3.58?vec3(.99,.46,.12):vec3(.19,.31,.35)):dark;
     }
     if(abs(uv.x)>3.57 && abs(uv.y)<.74)col=mix(dark,ice,step(.075,mod(uv.y,.185)));
    } else if(edge<.074) col=dark;
    else if(abs(uv.x)>3.98&&abs(uv.y)>1.25)col=orange;
  } else {col=abs(p.z+.04)<.22?dark:ivory;}
  put(a,d,n,col,glow,2);
 }
 for(int i=0;i<2;i++){
   float x=i==0?-3.24:3.24;
   cube(a,ro,rd,vec3(x,.75,-8),vec3(.235,.75,.30),dark);
   cube(a,ro,rd,vec3(x,.5,-8),vec3(.268,.5,.36),ivory);
   cube(a,ro,rd,vec3(x,.89,-8),vec3(.274,.092,.37),orange);
 }
 cube(a,ro,rd,vec3(0,.13,-8),vec3(4.42,.13,1.06),vec3(.34,.40,.42));
}
float turbineHit(vec3 o,vec3 d,float off,float lim,out vec3 col){
 float t=dot(turbine-o,wn)/dot(d,wn); if(!(t>.001&&t<lim))return 999.;
 vec3 v=o+t*d-turbine;vec2 q=vec2(dot(v,wx),v.y);
 float r=length(q); if(r>3.30)return 999.;
 float a=atan(q.y,q.x)-1.68*(uTime-delayAt(off+WK*t));
 float ang=mod(a+PI/3.,2.*PI/3.)-PI/3.;
 vec2 p=vec2(cos(ang),sin(ang))*r;
 float w=.145+.30*smoothstep(.35,2.9,p.x);
 float dy=(p.y-.17*p.x+.2);
 if(abs(dy)<w && p.x>.08 && r<3.18){
   col=orange;
   if(band(r,2.36,2.66)>.5||band(r,2.76,2.85)>.5)col=ivory;
   if(r<.84||r>3.10)col=dark;
   if(dy/w<-.68)col*=.61;
   return t;
 }
 if(r>3.245){col=dark;return t;}
 return 999.;
}
void fan(inout Hit a,vec3 o,vec3 d,float off){
 vec3 col;float t=turbineHit(o,d,off,a.d,col);
 if(t<a.d)put(a,t,faceforward(wn,d,wn),col,0.,3);
 orb(a,o,d,turbine,.48,ivory,0.,3);
 orb(a,o,d,turbine+wn*.34,.235,dark,0.,1);
 orb(a,o,d,turbine+wn*.53,.09,hot,.95,1);
 cube(a,o,d,turbine-wn*.46-vec3(0,1.89,0),vec3(.16,1.9,.16),dark);
 cube(a,o,d,turbine-wn*.46-vec3(0,3.07,0),vec3(.25,.65,.25),ivory);
 cube(a,o,d,turbine-wn*.46-vec3(0,3.62,0),vec3(.96,.12,.92),dark);
}
float panel(vec3 ro,vec3 rd,out vec3 n,out vec3 uv){
 vec3 v=ro-mir;
 vec3 p=vec3(dot(v,mx),v.y,dot(v,mn)),d=vec3(dot(rd,mx),rd.y,dot(rd,mn));
 float t=rectHit(p,d,vec3(2.62,2.24,.13),n);uv=p+t*d;
 n=mx*n.x+vec3(0,n.y,0)+mn*n.z;return t;
}
void mirrorSurface(inout Hit a,vec3 ro,vec3 rd){
 vec3 n,uv;float t=panel(ro,rd,n,uv);
 if(t>=a.d)return;
 float edge=box2(uv.xy,vec2(2.26,1.84))-.17;
 bool front=dot(n,mn)>.99;
 int id=front&&edge<0.?5:1;
 vec3 col=abs(uv.z)<.065?dark:ivory;
 if(front){
  col=edge<.085?dark:ivory;
  if(edge>.025&&edge<.049)col=ice;
  if(uv.y<-2.08&&abs(uv.x)<2.2)col=dark;
  if(uv.y>2.075&&abs(uv.x)<1.)col=orange;
  if(abs(uv.x)>2.465&&abs(uv.y)>2.06)col=orange;
 }
 put(a,t,n,col,0.,id);
}
`;
