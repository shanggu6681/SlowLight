(async () => {
'use strict';
const $=id=>document.getElementById(id), cv=$('view');
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),rad=Math.PI/180;
const params=new URLSearchParams(location.search);
const renderer=new SlowRenderer(cv), gl=renderer.gl;
const coarse=matchMedia('(pointer:coarse)');
const setText=(id,text)=>{const el=$(id);if(el.textContent!==text)el.textContent=text;};
let graphicsReady=false, frameRequest=0;
function fatal(e){
 graphicsReady=false;
 console.error(e);
 $('loadText').textContent=!gl?e.message:'图形设备无法正常绘制。请尝试系统浏览器，或关闭其他占用显存的页面。';
 $('splash').hidden=false;$('retry').hidden=false;
}
$('retry').onclick=()=>location.reload();
try {await renderer.prepare();}catch(e){fatal(e);return;}
graphicsReady=true;

const places=[
 // Position x/z, yaw right, pitch up, first time, tip.
 [0,10,0,-1.6,20,'拖动画面环顾，按 WASD 移动'],
 [-1.28,.45,0,6,60,'面朝钟，按住 Shift + S 后退，看数字倒走'],
 [3.68,2.55,26.29,-5.5,23,'按 G 或点挥手，看镜中的自己何时回应'],
 [2,8,157,-25,24,'点挥手或按 G，注意影子的手臂什么时候抬起'],
 [0,10,0,0,20,'请看中央蓝灯，演示期间会自动后退'],
 [-3.5,6.6,-17,-5,24.9,'蓝球每秒横穿 12 米。观察它从一个位置分成两道影像'],
 [-2.8,.8,-39,15,27,'观察风轮叶片，按 C 对照瞬时传播的形状']
];
let waves=[],beta=[0,0,0],manualMute=false;
// Medium of light: 'vacuum' keeps c relative to the source; 'air' lets the
// light keep c relative to air that drifts at windFrac * c towards windDirDeg.
let medium='vacuum',windFrac=.30,windDirDeg=0,windBeta=[0,0,0];
const audio=new LightAudio(), pressed=new Set(),stick=[0,0];
let pos, yaw,pitch,forward,right,up,t,hist,site=0,paused=false,running=false,instant=false,sound=false,modeC=4,flashes,auto=false,startTime=0;
let speed=0,fireId=-1000,pulseCount=0,litUntil=0;
const lightSource=[0,1.65,2], meetings=[];
let firePath=0;
let frameT=0,dirty=true,noticeTimer,fps=60,frames=0,measuring=0,deadline=0;
let target=null, lastPick=-Infinity, reading=null, wantPick=false;
let retreat=false, rotation=1, drag=null, pinch=null, stickId=null;
const fingers=new Map(), taps=new Map();
let lastTap=null;
const modal=()=>$('settings').open||$('manual').open;
const touring=()=>auto||retreat;
let walking=3,sprinting=8,volume=.65,vfov=63;
const frozen=()=>paused||document.hidden||modal()||!graphicsReady;
function schedule(){
 if(graphicsReady&&!document.hidden&&!frameRequest)frameRequest=requestAnimationFrame(frame);
}
function invalidate(){
 dirty=true;wantPick=true;schedule();
}
function resetClock(){frameT=deadline=frames=measuring=0;}
cv.addEventListener('webglcontextlost',e=>{
 e.preventDefault();graphicsReady=false;clearInput();soundTick();
 setText('loadText','正在恢复画面…');$('splash').hidden=false;
});
cv.addEventListener('webglcontextrestored',async()=>{
 try{
   await renderer.prepare();graphicsReady=true;resetClock();invalidate();soundTick();
   $('splash').hidden=true;
 }catch(e){fatal(e);}
});

const actualC=()=>instant?Infinity:modeC;
const setIcon=(id,name)=>$(id).querySelector('use').setAttribute('href','#i-'+name);
function tip(msg,ms=3000){
 clearTimeout(noticeTimer);$('notice').textContent=msg;$('notice').hidden=false;
 noticeTimer=setTimeout(()=>$('notice').hidden=true,ms);
}
function orient(){
 const y=yaw*rad,p=pitch*rad;
 forward=[Math.sin(y)*Math.cos(p),Math.sin(p),-Math.cos(y)*Math.cos(p)];
 right=[Math.cos(y),0,Math.sin(y)];
 up=[-Math.sin(y)*Math.sin(p),Math.cos(p),Math.cos(y)*Math.sin(p)];
}
function timer(t){
 const ticks=Math.floor(t*10+1e-7);
 const pad=v=>String(Math.floor(v)).padStart(2,'0');
 return pad(ticks/600%60)+':'+pad(ticks/10%60)+'.'+ticks%10;
}
function soundTick(){audio.update({t,pos,right,forward,paused:frozen(),flashTime:fireId,volume});}
async function soundSet(on){
 sound=on; audio.mute(!sound);
 if(sound){
   try{await audio.enable();}catch(e){sound=false;tip('声音未能启动，请点按声音按钮重试。');}
 }
 const msg=sound?'声音已开':'开启声音';
 $('audio').setAttribute('aria-pressed',String(sound));
 $('audio').classList.toggle('active',sound);$('audio').title=msg+' (M)';$('audio').setAttribute('aria-label',sound?'关闭立体声':'开启立体声');
 $('audio').querySelector('span').textContent=msg;setIcon('audio',sound?'on':'off');
}
function wave(){
 if(t-(waves[0]??-1000)<3.20)return;
 if(site===4){tip('此演示使用透明探测点，切到平面镜或日光投影可挥手。');return;}
 if(paused)pause(false);
 waves.unshift(t);waves.length=Math.min(waves.length,4);
 if(site!==2&&site!==3)tip('想看延迟动作，切换到平面镜或日光投影后再挥手。',2200);
}
function updateReadout(){
 const waveAge=t-(waves[0]??-1000);
 $('gesture').hidden=waveAge>=3.2;
 if(waveAge<3.2)setText('gesture',waveAge<.60?'抬臂中':waveAge<2.60?'正在挥手':'放下手臂');
 $('wave').classList.toggle('active',waveAge<3.2);
 setText('now',timer(t));setText('speed',speed.toFixed(1));
 const over=speed-actualC();
 setText('mode',speed<.01?'静止':Math.abs(over)<.015?'同光速':over>0?'超光速':'低于光速');
 $('speed').closest('.speed').classList.toggle('over',over>.015);
 if(fireId>-100){
   const age=t-fireId;
   const wx=windBeta[0]*modeC*age,wz=windBeta[2]*modeC*age;
   const range=Math.hypot(pos[0]-lightSource[0]-wx,pos[1]-1.65,pos[2]-lightSource[2]-wz);
   const gap=hist.q-firePath-range;
   const on=t<litUntil;
   const status=$('flashStatus');
   status.hidden=age>Math.max(8,range/modeC+2)&&!auto;
   status.classList.toggle('lit',on);
   setText('arrival',instant?'瞬时画面 · 慢光仍在传播':'+'+age.toFixed(1)+' s   ·   '+(on?'第 '+pulseCount+' 次相遇':(gap<0?'距光前沿 '+(-gap).toFixed(1)+' m':'已相遇 '+pulseCount+' 次')));
   $('timeline').hidden=!auto;
   if(auto){
     $('timeline').style.setProperty('--elapsed',Math.min(100,100*age/7)+'%');
     for(const [i,mark] of [...$('timeline').children].entries())mark.classList.toggle('past',i<pulseCount);
   }
 }
}
function clearInput(){
 pressed.clear();drag=pinch=stickId=null;fingers.clear();taps.clear();
 stick[0]=stick[1]=0;$('touchMove').firstElementChild.style.transform='none';
 $('touchMove').classList.remove('held');
}
function pause(value){
 paused=value;setIcon('pause',value?'play':'pause');
 $('pause').title=value?'继续 (P)':'暂停 (P)';$('pause').setAttribute('aria-label',value?'继续':'暂停');
 $('stepOnce').hidden=!value;
 resetClock();invalidate();clearInput();soundTick();
}
function menu(open){document.body.classList.toggle('choosing',open);$('menu').hidden=!open;$('places').setAttribute('aria-expanded',String(open));}
function tourLabel(){
 const active=touring(), reverse=site===1;
 const txt=active?'退出演示':reverse?'倒退演示':site===4?'再看一次':'追光演示';
 const b=$('tour');
 b.classList.toggle('playing',active);
 b.title=txt;b.querySelector('span').textContent=txt;
 b.querySelector('small').textContent=active?'':reverse?'4 s':'7 s';
 setIcon('tour',active?'stop':'play');
}
function setPlace(id,silent=false){
 unpin();retreat=false;
 site=id;const a=places[id];pos=[a[0],1.65,a[1]];yaw=a[2];pitch=a[3];t=a[4];
 clearInput();orient();menu(false);
 auto=id===4;startTime=t;speed=0;beta=[0,0,0];waves=[];pulseCount=0;meetings.length=0;
 clearTimeout(noticeTimer);$('notice').hidden=true;
 if(auto||id===1){$('sensor').value=0;$('depth').checked=false;$('legend').hidden=true;}
 if(id===3)$('sun').value=0;
 if(auto){instant=false;modeC=4;syncC();}
 if(id===1 && (instant||modeC>=sprinting)){instant=false;modeC=Math.min(4,sprinting/2);syncC();}
 hist=new ConeHistory(modeC,pos);hist.advance(0,modeC,pos,right);hist.advance(t,modeC,pos,right);
 fireId=-1000;flashes=[-1000,-1000,-1000,-1000];$('flashStatus').hidden=true;
 syncWind();
 $('places').querySelector('span').textContent=$('menu').children[id].childNodes[1].textContent;
 [...$('menu').children].forEach((b,i)=>b.classList.toggle('selected',i===id));
 audio.reset();pause(false);updateReadout();
 tourLabel();
 const touchTips=['左手移动，右手转头 · 轻点物体测光程','点「倒退演示」，或开启奔跑后向下拉摇杆','点「挥手」，看镜中的自己何时回应','点「挥手」，看影子何时举起手臂','','','点「瞬时对照」，对比叶片的形状'];
 if(!silent && !auto)tip((coarse.matches&&touchTips[id])||a[5],3100);
 if(auto)flash(!silent);
}
function cancelAuto(){
 if(touring()){
   auto=retreat=false;tourLabel();tip('已退出演示，可自由移动',1600);
 }
}
function playTour(){
 if(touring()){cancelAuto();updateReadout();invalidate();return;}
 if(site!==1){setPlace(4);return;}
 modeC=4;instant=false;syncC();setPlace(1,true);
 // The demo is calibrated independently of the user's walk/run preferences.
 if(modeC!==4){modeC=4;syncC();hist=new ConeHistory(4,pos).advance(t,4,pos,right);}
 retreat=true;tourLabel();tip('看远处大钟和本地时钟，接下来会以 8 m/s 后退',1800);
}
function flash(allowAudio=true){
 if(paused)pause(false);
 if(t-fireId<.5)return;
 fireId=t;flashes.unshift(t);flashes.pop();
 pulseCount=0;meetings.length=0;firePath=hist.q;litUntil=0;invalidate();
 soundTick();if(allowAudio&&!sound&&!manualMute)soundSet(true);
 updateReadout();
}
function advanceTo(time,head){
 if(fireId>-100 && hist.q-firePath<50){
   const prev=hist.track[hist.track.length-1].p, dt=time-hist.t;
   for(const f of meetFront(prev,head,lightSource,hist.q-firePath,dt*modeC,windBeta)){
      const at=hist.t+dt*f;
      if(meetings.length && at-meetings[meetings.length-1]<1e-6)continue;
      pulseCount++;litUntil=at+.38;meetings.push(at);
   }
 }
 hist.advance(time,modeC,head,right);
}
function step(dt){
 let start=pos.slice(),t0=t;t+=dt;
 let walk=stick[1]+Number(pressed.has('KeyW')||pressed.has('ArrowUp'))-Number(pressed.has('KeyS')||pressed.has('ArrowDown'));
 let strafe=stick[0]+Number(pressed.has('KeyD')||pressed.has('ArrowRight'))-Number(pressed.has('KeyA')||pressed.has('ArrowLeft'));
 if(strafe||walk)cancelAuto();
 if(retreat){
    const a=t-startTime;
    if(t0<startTime+.7 && a>.7)advanceTo(startTime+.7,pos);
    pos[2]=places[1][1]+8*clamp(a-.7,0,3.3);
    if(a>=4){
      if(t0<startTime+4&&t>startTime+4)advanceTo(startTime+4,pos);
      retreat=false;tourLabel();tip('倒退结束 · 停下后大钟继续正走',2600);}
 }else if(auto){
    const a=t-startTime;
    for(const s of [3,5]){
      if(t0<startTime+s&&t>startTime+s)advanceTo(startTime+s,[0,1.65,s===3?10:26]);
    }
    pos[2]=10+8*clamp(a-3,0,2);
    if(a>=7.1){auto=false;tourLabel();tip('同一束光相遇 '+pulseCount+' 次'+(sound?' · 只有一次爆响':''),3000);}
 }else{
    const n=Math.max(1,Math.hypot(walk,strafe)), rate=running||pressed.has('ShiftLeft')||pressed.has('ShiftRight')?sprinting:walking;
    const x=dt*rate*strafe/n,z=dt*rate*walk/n;

    // Keep the camera outside the mirror housing, instrument, mast and lamp.
    const exclude=(x,z,w,h,rx,rz)=>{
      const dx=pos[0]-x,dz=pos[2]-z;
      const u=dx*rx+dz*rz,v=-dx*rz+dz*rx;
      if(Math.abs(u)<w&&Math.abs(v)<h){
        if(w-Math.abs(u)<h-Math.abs(v)){const j=(u>0?w:-w)-u;pos[0]+=rx*j;pos[2]+=rz*j;}
        else{const j=(v>0?h:-h)-v;pos[0]-=rz*j;pos[2]+=rx*j;}
      }
    };
    // Subdivide long frames so a fast observer cannot tunnel through a panel.
    const segments=Math.max(1,Math.ceil(Math.hypot(x,z)/.28));
    for(let k=0;k<segments;k++){
    pos[0]=clamp(pos[0]+(right[0]*x+right[2]*z)/segments,-19,19);
    pos[2]=clamp(pos[2]+(right[2]*x-right[0]*z)/segments,-14,32);
    exclude(6.2,-2.55,2.92,.50,.89661,.44294);
    exclude(0,-8,4.42,.78,1,0);exclude(-7.05,-4.54,.52,.52,1,0);exclude(0,2,.52,.52,1,0);
    }
 }
 speed=dt>0?Math.hypot(pos[0]-start[0],pos[2]-start[2])/dt:0;
 beta=pos.map((q,i)=>dt?(q-start[i])/dt/modeC:0);
 advanceTo(t,pos);
 updateReadout();soundTick();
}
function unpin(){
 target=reading=null;$('pin').hidden=$('readings').hidden=true;
 $('inspect').setAttribute('aria-pressed','false');
}
let clean=false,hintTimer;
function setClean(on){
 clean=on;document.body.classList.toggle('clean',on);
 clearTimeout(hintTimer);
 $('cleanHint').hidden=!on;
 if(on){
   menu(false);unpin();clearInput();
   hintTimer=setTimeout(()=>$('cleanHint').hidden=true,1700);
 }
 cv.focus({preventScroll:true});
}
$('cleanView').onclick=()=>setClean(true);
$('hideUI').onclick=()=>{$('settings').close();setClean(true);};
function pin(x,y){
 reading=null;target={x:clamp(x,0,.999999),y:clamp(y,0,.999999)};
 lastPick=-Infinity;
 const dot=$('pin');dot.hidden=false;
 dot.style.left=target.x*100+'%';dot.style.top=target.y*100+'%';
 $('inspect').setAttribute('aria-pressed','true');
 $('notice').hidden=true;
 $('readings').hidden=true;invalidate();
}
function showReading(sample){
 if(!sample || sample.point!==target)return;
 reading=sample;
 const box=$('readings'), rows=$('paths');
 let paths=sample.paths;
 if(paths.length===2 && paths.every(p=>p.label==='无入射光'))paths=paths.slice(0,1);
 const first=box.hidden || rows.childElementCount!==paths.length;
 if(first){
   rows.replaceChildren(...paths.map(()=>{
     const r=document.createElement('div');
     r.append(document.createElement('b'),document.createElement('span'));return r;
   }));
 }
 paths.forEach((p,i)=>{
   const r=rows.children[i];
   const label=(paths.length>1?(i===0?'A · ':'B · '):'')+(p.reflected?'镜中 · ':'')+(p.shadow?p.shadow.label+'投影':p.label);
   const travel=p.shadow||p;
   const distance=travel.distance==null?(p.label==='远景'?'不计光程':'转向运动方向'):travel.distance.toFixed(2)+' m';
   const text=p.distance==null?distance:distance+'  /  '+(travel.delay===0?'瞬时':travel.delay.toFixed(2)+' s 前');
   if(r.firstChild.textContent!==label)r.firstChild.textContent=label;
   if(r.lastChild.textContent!==text)r.lastChild.textContent=text;
 });
 box.hidden=false;
 box.style.setProperty('--px',target.x*100+'%');box.style.setProperty('--py',target.y*100+'%');
 box.classList.toggle('under',target.y<.44);
}
function draw(){
 if(!graphicsReady)return;
 const now=performance.now();
 const point=target&&!renderer.pending&&(wantPick||now-lastPick>=100)?target:null;
 if(point){lastPick=now;wantPick=false;}
 const dark=renderer.draw({pos,right,up,forward,t,beta,relative:$('sensor').value==='1',wind:windBeta,instant,hist,waves,flashes,
    probe:site===4,sun:Number($('sun').value),depth:$('depth').checked,vfov,quality:$('quality').value,point,overview:site===0});
 $('darkness').hidden=!dark;
 dirty=false;
 if($('settings').open)setText('stats',renderer.width+' × '+renderer.height+'   ·   '+Math.round(fps)+' FPS   ·   声速 343 m/s');
}
function frame(now){
 frameRequest=0;
 if(!graphicsReady||document.hidden)return;
 if(renderer.pending)showReading(renderer.poll());
 const active=!frozen(), lowPower=$('quality').value==='.48';
 if(active && lowPower && now<deadline-2){schedule();return;}
 const dt=frameT?Math.max(0,Math.min(.35,(now-frameT)*.001)):0;
 frameT=now;
 if(active){
    deadline=lowPower?Math.max(deadline+1000/30,now+1000/30-4):0;
    step(dt);dirty=true;
    if(dt>0){measuring+=dt;frames++;}
    if(measuring>=1.1){
      fps=frames/measuring;frames=measuring=0;
      if($('quality').value==='auto')renderer.adapt(fps);
    }
 }
 if(dirty || (target && wantPick && !renderer.pending)){
   try{draw();}catch(e){fatal(e);return;}
 }
 if(active||renderer.pending)schedule();
}
const marks=[.5,1,2,4,8,12,24,50,100];
function fromDial(i){
 const v=i*.008,k=Math.min(7,Math.floor(v));return +(marks[k]+(marks[k+1]-marks[k])*(v-k)).toFixed(1);
}
function toDial(v){
 let i=0;while(i<7&&marks[i+1]<v)i++;return Math.round((i+(v-marks[i])/(marks[i+1]-marks[i]))*125);
}
function syncC(){
 $('exact').value=modeC;
 const dial=$('c');dial.value=toDial(modeC);dial.style.setProperty('--progress',dial.value/10+'%');
 $('cv').textContent=instant?'∞':modeC.toFixed(1);
 dial.setAttribute('aria-valuetext',instant?'瞬时':modeC+' 米每秒');
 $('compare').classList.toggle('active',instant);$('compare').setAttribute('aria-pressed',String(instant));
 $('compare').querySelector('span').textContent=instant?'恢复慢光':'瞬时对照';
 [...$('ticks').children].forEach((b,i)=>b.classList.toggle('current',!instant&&marks[i]===modeC));
 $('compare').setAttribute('aria-label',instant?'恢复慢光':'瞬时对照');
 invalidate();
}
// Four wind directions only: 0 front (-z), 90 right (+x), 180 back (+z), 270 left (-x).
const dirWord=deg=>deg===0?'前':deg===90?'右':deg===180?'后':'左';
const snapDir=deg=>((Math.round(deg/90)%4+4)%4)*90;
function syncWind(){
 const air=medium==='air';
 $('mediumVac').setAttribute('aria-pressed',String(!air));$('mediumAir').setAttribute('aria-pressed',String(air));
 $('mediumVac').classList.toggle('active',!air);$('mediumAir').classList.toggle('active',air);
 $('windRow').hidden=!air;
 setText('mediumNote',air?'光速相对空气不变':'光速相对光源不变');
 windDirDeg=snapDir(windDirDeg);
 const b=air?windFrac:0,a=windDirDeg*rad;
 windBeta=[Math.sin(a)*b,0,-Math.cos(a)*b];
 const sp=$('windSpeed');
 sp.value=Math.round(windFrac*100);sp.style.setProperty('--progress',windFrac*100+'%');
 for(const btn of $('windDirs').querySelectorAll('button')){
   const on=+btn.dataset.deg===windDirDeg;
   btn.classList.toggle('active',on);btn.setAttribute('aria-pressed',String(on));
 }
 setText('windSpeedV','向'+dirWord(windDirDeg)+' '+(windFrac*modeC).toFixed(1)+' m/s');
 // Ground-frame light speeds: with the wind c(1+b), against it c(1-b), sideways c*sqrt(1-b^2).
 const along=modeC*(1+b),against=modeC*(1-b),side=modeC*Math.sqrt(Math.max(0,1-b*b));
 setText('windSpeeds','地面光速：向'+dirWord(windDirDeg)+' '+along.toFixed(1)+' · 向'+dirWord((windDirDeg+180)%360)+' '+against.toFixed(1)+' · 横向 '+side.toFixed(2)+' m/s');
 invalidate();
}
function setMedium(m){
 if(medium===m)return;
 medium=m;syncWind();updateReadout();
 tip(m==='air'?'空气介质：光速相对于空气不变，可调风速与风向':'真空：光速相对于光源不变',2600);
}
function changeC(v,quick=false){
 if(modeC!==v){
    cancelAuto();
    beta=beta.map(b=>b*modeC/v);modeC=v;
    hist.advance(t,modeC,pos,right);
 }
 instant=quick;syncC();syncWind();updateReadout();
}
marks.forEach(v=>{
 const b=document.createElement('button');b.textContent=v;b.setAttribute('aria-label','光速 '+v+' 米每秒');b.onclick=()=>changeC(v);$('ticks').append(b);
});
$('exact').onchange=e=>changeC(clamp(Math.round(Number(e.target.value)*10)/10||4,.5,100));
$('c').oninput=e=>changeC(fromDial(+e.target.value));
$('compare').onclick=()=>changeC(modeC,!instant);
$('mediumVac').onclick=()=>setMedium('vacuum');
$('mediumAir').onclick=()=>setMedium('air');
$('windSpeed').oninput=e=>{windFrac=clamp(+e.target.value/100,0,.95);syncWind();updateReadout();};
$('windDirs').onclick=e=>{const btn=e.target.closest('button');if(!btn)return;windDirDeg=clamp(+btn.dataset.deg,0,359);syncWind();updateReadout();};
$('places').onclick=()=>menu($('menu').hidden);
$('follow').onclick=()=>menu(false);
$('menu').onclick=e=>{const b=e.target.closest('button');if(b)setPlace(+b.dataset.site);};
document.addEventListener('pointerdown',e=>{if(!e.target.closest('#sites'))menu(false);});
$('pause').onclick=()=>pause(!paused);$('fire').onclick=()=>{cancelAuto();flash();};
$('reset').onclick=()=>{modeC=4;instant=false;$('sensor').value=0;setRun(false);$('sun').value=0;$('depth').checked=false;$('legend').hidden=true;medium='vacuum';windFrac=.30;windDirDeg=0;syncC();setPlace(0);};
$('audio').onclick=()=>{manualMute=sound;soundSet(!sound);};
$('wave').onclick=wave;
function setRun(on){
 running=on;
 $('run').classList.toggle('active',on);
 $('run').setAttribute('aria-pressed',String(on));
}
$('run').onclick=()=>setRun(!running);
$('tour').onclick=playTour;
$('inspect').onclick=()=>{if(target)unpin();else{pin(.5,.5);tip('点画面换测量位置，读数包含镜面反射',2350);}};
$('unpin').onclick=unpin;
$('stepOnce').onclick=()=>{
 if(!paused || modal())return;
 step(.1);invalidate();
};
for(const [btn,dialog] of [['options','settings'],['help','manual']]){
 const dlg=$(dialog);
 $(btn).onclick=()=>{
   if(document.pointerLockElement)document.exitPointerLock();
   dlg.showModal();dlg.scrollTop=0;clearInput();soundTick();invalidate();
 };
 dlg.querySelector('.close').onclick=()=>dlg.close();
 dlg.onclick=e=>{
   if(e.target!==dlg)return;
   const b=dlg.getBoundingClientRect();
   if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)dlg.close();
 };
 dlg.onclose=()=>{resetClock();invalidate();soundTick();};
}
const settings=[['walk',v=>walking=v,' m/s'],['sprint',v=>sprinting=v,' m/s'],
                ['look',v=>rotation=v/100,'%'],['volume',v=>volume=v/100,'%'],['fov',v=>vfov=v,'°']];
const prefs='slow-light.display.v2';
function savePrefs(){
 const data=Object.fromEntries(settings.map(([name])=>[name,$(name).value]));
 data.quality=$('quality').value;
 try{localStorage.setItem(prefs,JSON.stringify(data));}catch{}
}
let saved={};
try{saved=JSON.parse(localStorage.getItem(prefs))||{};}catch{}
for(const [id,fn,unit] of settings){
 const el=$(id);
 if(Number.isFinite(+saved[id]))el.value=saved[id];
 el.oninput=()=>{
   const v=+el.value;fn(v);setText(id+'V',v+unit);
   el.style.setProperty('--progress',(v-el.min)*100/(el.max-el.min)+'%');invalidate();
 };
 el.onchange=savePrefs;el.oninput();
}
if([...$('quality').options].some(o=>o.value===saved.quality))$('quality').value=saved.quality;
$('quality').onchange=()=>{renderer.scale=1;resetClock();savePrefs();invalidate();};
$('sensor').onchange=$('sun').onchange=invalidate;
$('depth').onchange=()=>{invalidate();$('legend').hidden=!$('depth').checked;};
$('defaults').onclick=()=>{
 for(const [id] of settings){const el=$(id);el.value=el.defaultValue;el.oninput();}
 $('quality').value='auto';$('quality').onchange();
 $('sensor').value=$('sun').value='0';$('depth').checked=false;$('depth').onchange();
 medium='vacuum';windFrac=.30;windDirDeg=0;
 changeC(4);savePrefs();
};
const fs=$('fullscreen');
if(document.fullscreenEnabled && document.documentElement.requestFullscreen){
 fs.hidden=false;
 fs.onclick=async()=>{
   try{
     if(document.fullscreenElement)await document.exitFullscreen();
     else await document.documentElement.requestFullscreen();
   }catch{setText('stats','浏览器未允许全屏，可试试横屏。');}
 };
 document.addEventListener('fullscreenchange',()=>{
   setText('fullscreen',document.fullscreenElement?'退出全屏':'进入全屏');invalidate();
 });
}
function turn(x,y){
 if(modal()||touring())return;
 yaw+=x*rotation;pitch=clamp(pitch-y*rotation,-84,84);orient();
 if(paused)hist.advance(t,modeC,pos,right);
 invalidate();
}
function span(){
 const [a,b]=fingers.values();
 return Math.max(12,Math.hypot(a.x-b.x,a.y-b.y));
}
cv.onpointerdown=e=>{
 if(clean&&document.pointerLockElement===cv&&e.button===0){setClean(false);return;}
 if(document.pointerLockElement || e.button!==0 || fingers.size>=2)return;
 cv.focus({preventScroll:true});
 const p={x:e.clientX,y:e.clientY};
 cv.setPointerCapture(e.pointerId);fingers.set(e.pointerId,p);
 if(fingers.size===2){
    drag=null;pinch={initial:span(),tan:Math.tan(vfov*rad*.5)};
 }else drag={id:e.pointerId,start:p,last:p,moved:false};
};
cv.onpointermove=e=>{
 if(document.pointerLockElement===cv){turn(e.movementX*.135,e.movementY*.135);return;}
 if(!fingers.has(e.pointerId))return;
 const p={x:e.clientX,y:e.clientY};
 fingers.set(e.pointerId,p);
 if(pinch){
   const angle=Math.round(2*Math.atan(pinch.tan*pinch.initial/span())/rad);
   $('fov').value=clamp(angle,40,105);$('fov').oninput();return;
 }
 if(!drag||drag.id!==e.pointerId)return;
 if(!drag.moved && Math.hypot(p.x-drag.start.x,p.y-drag.start.y)<(e.pointerType==='touch'?6:3))return;
 drag.moved=true;
 const k=110/Math.max(390,Math.min(innerWidth,innerHeight))*(vfov/63);
 turn((p.x-drag.last.x)*k,(p.y-drag.last.y)*k);drag.last=p;
};
function release(e){
 if(!fingers.delete(e.pointerId))return;
 if(pinch){pinch=null;savePrefs();}
 if(!drag||drag.id!==e.pointerId)return;
 if(e.type==='pointerup' && !drag.moved){
   if(clean){drag=null;setClean(false);return;}
   const x=e.clientX/innerWidth,y=e.clientY/innerHeight;
   if(target&&Math.hypot((x-target.x)*innerWidth,(y-target.y)*innerHeight)<16)unpin();
   else pin(x,y);
 }
 drag=null;
}
cv.onlostpointercapture=cv.onpointerup=cv.onpointercancel=release;
cv.oncontextmenu=e=>e.preventDefault();
cv.ondblclick=()=>{
 if(cv.requestPointerLock&&!coarse.matches){
   unpin();
   try{cv.requestPointerLock()?.catch(()=>tip('可直接拖动画面转向'));}catch{tip('可直接拖动画面转向');}
 }
};
// A browser may omit the compatibility click after a fast swipe, and when
// a second finger taps while the first holds the stick. Accept a short, local
// pointer release once, leaving links, text entry and scrolling to the browser.
document.addEventListener('pointerdown',e=>{
 if(e.pointerType!=='touch')return;
 lastTap=null;
 const button=e.target.closest('button');
 if(!button||button.disabled||button.closest('dialog')||button.id==='retry')return;
 taps.set(e.pointerId,{button,x:e.clientX,y:e.clientY});
},true);
document.addEventListener('pointermove',e=>{
 const p=taps.get(e.pointerId);
 if(p&&Math.hypot(e.clientX-p.x,e.clientY-p.y)>12)taps.delete(e.pointerId);
},true);
document.addEventListener('pointercancel',e=>taps.delete(e.pointerId),true);
document.addEventListener('pointerup',e=>{
 const p=taps.get(e.pointerId);
 if(!p)return;
 taps.delete(e.pointerId);
 if(!p.button.contains(document.elementFromPoint(e.clientX,e.clientY)))return;
 lastTap={id:e.pointerId,t:e.timeStamp,x:e.clientX,y:e.clientY};
 p.button.click();
},true);
document.addEventListener('click',e=>{
 // Opening a menu or dialog can retarget the native click onto the backdrop.
 // Match the released touch instead of relying on an unchanged DOM target.
 if(!lastTap || !e.isTrusted || !e.detail || Math.abs(e.timeStamp-lastTap.t)>650)return;
 if((e.pointerType==='touch'||!e.pointerType||e.sourceCapabilities?.firesTouchEvents)
     && (e.pointerId===lastTap.id || Math.hypot(e.clientX-lastTap.x,e.clientY-lastTap.y)<18)){
   lastTap=null;e.stopImmediatePropagation();e.preventDefault();
 }
},true);
const joy=$('touchMove');
function moveJoy(e){
 if(stickId!==e.pointerId)return;
 const b=joy.getBoundingClientRect(),x=e.clientX-b.x-b.width/2,y=e.clientY-b.y-b.height/2;
 const r=b.width*.31,mag=Math.hypot(x,y);
 const strength=clamp((mag/r-.14)/.86,0,1)/Math.max(.001,mag);
 stick[0]=x*strength;stick[1]=-y*strength;
 joy.firstElementChild.style.transform='translate('+stick[0]*r+'px,'+(-stick[1]*r)+'px)';
}
joy.onpointerdown=e=>{
 if(stickId!==null)return;
 stickId=e.pointerId;joy.setPointerCapture(e.pointerId);joy.classList.add('held');moveJoy(e);
};
joy.onpointermove=moveJoy;
joy.onpointerup=joy.onpointercancel=joy.onlostpointercapture=e=>{
 if(e.pointerId!==stickId)return;
 stickId=null;stick[0]=stick[1]=0;joy.firstElementChild.style.transform='none';joy.classList.remove('held');
};
window.addEventListener('keydown',e=>{
 if(e.ctrlKey||e.altKey||e.metaKey||$('settings').open||$('manual').open)return;
 const k=e.code;
 if(k==='KeyU'||(clean&&(k==='Escape'||k==='Enter'))){
   e.preventDefault();if(!e.repeat)setClean(!clean);return;
 }
 if(clean&&(k==='KeyI'||k==='KeyH'))setClean(false);
 if(k==='Escape'){if(!$('menu').hidden)menu(false);else unpin();return;}
 if(k==='Period' && paused){$('stepOnce').click();e.preventDefault();return;}
 if(['KeyW','KeyA','KeyS','KeyD','ShiftLeft','ShiftRight','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(k)){
   if(e.target.type==='range'&&k.startsWith('Arrow'))return;
   pressed.add(k);e.preventDefault();return;
 }
 const b={KeyI:'inspect',KeyG:'wave',KeyR:'reset',KeyM:'audio',KeyC:'compare',KeyH:'help',KeyP:'pause',Space:'fire'}[k];
 if(b){e.preventDefault();if(!e.repeat)$(b).click();}
 if(/^Digit[1-7]$/.test(k)&&!e.repeat)setPlace(+k.at(-1)-1);
});
window.addEventListener('keyup',e=>pressed.delete(e.code));
window.addEventListener('resize',()=>{clearInput();invalidate();});
window.addEventListener('pageshow',()=>{resetClock();invalidate();});
window.addEventListener('blur',clearInput);
// Some mobile browsers require a new gesture after an interruption.
document.addEventListener('pointerdown',()=>{
 const ctx=audio.ctx;
 if(sound&&ctx&&ctx.state!=='running'&&!document.hidden)ctx.resume().catch(()=>{});
},true);
document.addEventListener('visibilitychange',()=>{
 clearInput();resetClock();
 if(document.hidden){
   cancelAnimationFrame(frameRequest);frameRequest=0;soundTick();
   if(audio.ctx?.state==='running')audio.ctx.suspend().catch(()=>{});
 }else{
   invalidate();soundTick();
   if(sound&&audio.ctx?.state!=='running')soundSet(true);
 }
});
if(params.get('c')&&Number.isFinite(+params.get('c')))modeC=clamp(Math.round(+params.get('c')*10)/10,.5,100);
if(params.get('medium')==='air')medium='air';
if(params.has('wind')&&Number.isFinite(+params.get('wind')))windFrac=clamp(+params.get('wind')/modeC,0,.95);
if(params.has('winddir')&&Number.isFinite(+params.get('winddir')))windDirDeg=snapDir(Math.round(+params.get('winddir')));
syncC(); setPlace(clamp(parseInt(params.get('site'))||1,1,7)-1,true);
if(params.get('sensor')==='1'){$('sensor').value='1';invalidate();}
if(params.has('still'))pause(true);
if(params.has('test')){
 // Restricted to local validation. No external resources or evaluation.
 window.labTest={get state(){return {t,pos:pos.slice(),yaw,pitch,c:actualC(),speed,pulseCount,meetings:meetings.map(at=>at-fireId),path:hist.q,modeC,instant,site,fps,paused,auto,retreat,sound,vfov,reading,medium,windBeta:windBeta.slice(),windFrac,windDir:windDirDeg,audio:audio.ctx?.state};},
   step(dt){step(dt);invalidate();draw();},site:setPlace,pause,changeC,draw,pin,read(x,y){
    draw();const a=new Uint8Array(4);gl.readPixels(Math.round(x*(cv.width-1)),Math.round((1-y)*(cv.height-1)),1,1,gl.RGBA,gl.UNSIGNED_BYTE,a);return [...a];
   }};
}
try{draw();$('splash').hidden=true;schedule();}catch(e){fatal(e);}
})();
