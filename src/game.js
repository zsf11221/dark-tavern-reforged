"use strict";
/* ================= 基础 ================= */
const cv = document.getElementById('game'), ctx = cv.getContext('2d');
const stage = document.getElementById('stage');
let VW=0, VH=0, DPR=1, renderLimit=2.5;
function resize(){
  const coarse = window.matchMedia && matchMedia('(pointer:coarse)').matches;
  DPR = Math.min(window.devicePixelRatio||1, renderLimit, coarse?2:2.5);
  VW = stage.clientWidth; VH = stage.clientHeight;
  cv.width = Math.round(VW*DPR); cv.height = Math.round(VH*DPR);
  ctx.setTransform(DPR,0,0,DPR,0,0);
  ctx.imageSmoothingEnabled = false;
}
window.addEventListener('resize', resize); resize();
/* 旋转 / 浏览器栏收起 / 分屏时画布尺寸跟着变（横竖屏切换不留黑边、不拉伸） */
window.addEventListener('orientationchange', ()=>{ setTimeout(resize,60); setTimeout(resize,340); });
if(window.visualViewport) visualViewport.addEventListener('resize', resize);

const clamp=(v,a,b)=>v<a?a:v>b?b:v;
const rnd=(a,b)=>a+Math.random()*(b-a);
const fxRng=seededRand(913441);
const fxRandomRange=(a,b)=>a+fxRng()*(b-a);
const irnd=(a,b)=>Math.floor(rnd(a,b+1));
const dist2=(a,b)=>{const dx=a.x-b.x,dy=a.y-b.y;return dx*dx+dy*dy;};
const angTo=(a,b)=>Math.atan2(b.y-a.y,b.x-a.x);
function pick(arr){return arr[Math.floor(Math.random()*arr.length)];}

/* ================= 音效 ================= */
let AC=null, muted=false;
function beep(f,d,type,g,slide){
  if(muted) return;
  try{
    if(!AC) AC=new (window.AudioContext||window.webkitAudioContext)();
    if(AC.state==='suspended') AC.resume();
    const o=AC.createOscillator(), gn=AC.createGain(), t=AC.currentTime;
    o.type=type||'square'; o.frequency.setValueAtTime(f,t);
    if(slide) o.frequency.exponentialRampToValueAtTime(Math.max(30,f+slide),t+d);
    gn.gain.setValueAtTime(g||0.05,t); gn.gain.exponentialRampToValueAtTime(0.0001,t+d);
    o.connect(gn); gn.connect(AC.destination); o.start(t); o.stop(t+d);
  }catch(e){}
}
const sfx={
  shoot(p){beep(rnd(620,760)*(p||1),0.07,'square',0.028,-380);},
  /* 弩/弓：破空声——正弦下滑的呼啸，音高随连击涨 */
  bow(p){ p=p||1; beep(760*p,0.08,'sine',0.042,-430*p); beep(330*p,0.05,'triangle',0.02,-110*p); },
  /* 法杖：低沉嗡鸣——低频三角波 + 基频正弦，音高随连击涨 */
  zap(p){ p=p||1; beep(175*p,0.16,'triangle',0.05,55*p); beep(88*p,0.19,'sine',0.045,26*p); },
  /* 剑/近战：金属脆响——高频方波脆响 + 锯齿刮擦，音高随连击涨 */
  melee(p){ p=p||1; beep(1480*p,0.05,'square',0.042,-720*p); beep(920*p,0.075,'sawtooth',0.028,-320*p); },
  hit(p){beep(rnd(165,225)*(p||1),0.06,'square',0.035,-60);},
  hurt(){beep(130,0.18,'sawtooth',0.07,-70);},
  die(){beep(320,0.3,'square',0.05,-260);},
  coin(){beep(1180,0.09,'square',0.04,500);},
  pickup(){beep(520,0.12,'triangle',0.06,320);},
  chest(){[523,659,784].forEach((f,i)=>setTimeout(()=>beep(f,0.14,'triangle',0.06),i*70));},
  skill(){beep(440,0.22,'sawtooth',0.05,520);},
  portal(){[392,523,659,880].forEach((f,i)=>setTimeout(()=>beep(f,0.16,'triangle',0.05),i*80));},
  boss(){beep(82,0.6,'sawtooth',0.09,40);},
  level(){[659,784,1046].forEach((f,i)=>setTimeout(()=>beep(f,0.15,'square',0.045),i*80));}
};
/* ================= 打击感通用辅助（借鉴思路，原创实现） ================= */
/* 连击越高，命中音音调越高：连打越顺、声音越亮，爽感跟着涨 */
function comboPitch(){ return 1+Math.min(24,(G&&G.combo)||0)*0.014; }
/* 按武器类型播专属音效：剑=金属脆响 / 法杖=低沉嗡鸣 / 弩=破空声 */
function weaponSfx(w){ const p=comboPitch(); if(!w) return; if(w.type==='melee') sfx.melee(p); else if(w.type==='staff') sfx.zap(p); else sfx.bow(p); }
/* 受击碎裂：6~8 块碎片沿命中方向迸飞 + 一圈冲击波（击杀时在 killEnemy 里再碎一次大的） */
const effectLimits={
  low:{particles:72, text:22, marks:32, rings:18},
  medium:{particles:150, text:38, marks:55, rings:32},
  high:{particles:265, text:58, marks:90, rings:52}
};
function effectBudget(){ return effectLimits[SETTINGS.quality]||effectLimits.high; }
function isVisible(x,y,margin=60){
  return x>=cam.x-margin&&x<=cam.x+VW+margin&&y>=cam.y-margin&&y<=cam.y+VH+margin;
}
const simpleParticles=[];
function makeParticle(x,y,vx,vy,t,max,color,size){
  const p=simpleParticles.pop()||{};
  Object.assign(p,{x,y,vx,vy,t,max,color,size,recyclable:true});
  return p;
}
function recycleParticle(p){
  if(p.t<=0&&p.recyclable&&simpleParticles.length<300) simpleParticles.push(p);
  return p.t>0;
}
function hitShatter(x,y,ang,color,n){
  if(!G||!G.parts) return;
  const rnd=fxRandomRange;
  const cnt=Math.min(n||Math.floor(rnd(6,9)),effectBudget().particles-G.parts.length);
  for(let i=0;i<cnt;i++){ const a=ang+rnd(-0.75,0.75), s=rnd(90,270);
    G.parts.push(makeParticle(x,y,Math.cos(a)*s,Math.sin(a)*s-30,rnd(0.22,0.46),0.46,color||'#e8e3d3',rnd(2,4.4))); }
  addRing(x,y,'rgba(255,255,255,.9)',26);
}
/* 顿帧分级：普通命中也要有——轻武器 0.03 秒 / 重武器 0.08 秒 / 击杀 0.12 秒（击杀在 killEnemy 里给） */
function hitstopFor(dmg){
  const heavy = dmg>=16 || (P&&P.weapon&&(P.weapon.dmg>=14||P.weapon.rate>=0.55));
  G.hitstop=Math.max(G.hitstop||0, heavy?0.08:0.03);
}
/* Boss 架势：打满架势条 Boss 踉跄 2 秒，踉跄期间受到的伤害翻倍 */
function bossPostureHit(e,dmg){
  if(!(e.kind==='boss'||e.miniBoss||e.boss)) return dmg;
  if(e.postureMax==null){ e.posture=0; e.postureMax=115; e.staggerT=0; }
  if((e.staggerT||0)>0) return dmg*2;
  if((e.postureResume||0)>G.time) return dmg;
  e.posture=(e.posture||0)+dmg/Math.max(1,e.maxhp)*420;
  if(e.posture>=e.postureMax){
    e.posture=0; e.staggerT=2; e.postureResume=G.time+3.2;
    /* 处决演出：全场冻结 0.9 秒看你输出，镜头拉近到 Boss 身上，名字大字横幅；
       这段时间 Boss 动不了、受到的伤害翻倍（staggerT 的翻倍在上面） */
    G.execT=0.9; G.execBoss=e; showExecBanner(e.name||'强敌');
    addText(e.x,e.y-e.r-28,'架势崩坏！处决时间 · 伤害翻倍','#ffe066',16);
    addRing(e.x,e.y,'#ffe066',72); burst(e.x,e.y,16,'#ffe066');
    G.hitstop=Math.max(G.hitstop||0,0.16); cam.shake=Math.min((cam.shake||0)+6,12); sfx.boss();
  }
  return dmg;
}
function updateBossBars(e){
  if(!e) return;
  const bf=document.getElementById('bossFill'); if(bf) bf.style.width=Math.max(0,e.hp/e.maxhp*100)+'%';
  const pf=document.getElementById('postureFill'); if(pf) pf.style.width=clamp(((e.posture||0)/(e.postureMax||100))*100,0,100)+'%';
  if(e.miniBoss&&e.name){ const bn=document.getElementById('bossName'); if(bn&&bn.textContent!==e.name) bn.textContent=e.name; }
}
/* 通用翻滚：全角色都有——空格 / Shift / 手机「翻滚」钮触发，0.3 秒无敌，翻完接攻击有加成 */
function tryRoll(){
  if(!G||!P||G.state!=='play'||paused||P.dead||P.rollT>0||P.freezeT>0) return;
  /* 圣镜「无上闪避」：翻滚冷却中也能凭连翻次数立刻再翻一次 */
  if((P.rollCd||0)>0){ if((P.chainLeft||0)>0){ P.chainLeft--; } else return; }
  else P.chainLeft=(META.mirror&&META.mirror.roll)||0;
  let dx=stickL.dx, dy=stickL.dy; const km=keysMove(); if(km.x||km.y){ dx=km.x; dy=km.y; }
  if(!dx&&!dy){ dx=Math.cos(P.face); dy=Math.sin(P.face); }
  const l=Math.hypot(dx,dy)||1;
  P.rollDx=dx/l; P.rollDy=dy/l; P.rollT=0.3; P.rollDur=0.3;
  P.invuln=Math.max(P.invuln||0,0.3);
  P.rollCd=(G.buffs&&G.buffs.rollPower)?0.3:0.55;
  P.rollBonusT=1.1;
  burst(P.x,P.y,7,'#cfd8e6'); beep(300,0.09,'sine',0.03,180);
}

/* ================= 像素精灵 ================= */
function makeSprite(rows, pal){
  const c=document.createElement('canvas'); c.width=rows[0].length; c.height=rows.length;
  const g=c.getContext('2d');
  rows.forEach((row,y)=>{ for(let x=0;x<row.length;x++){ const col=pal[row[x]]; if(col){ g.fillStyle=col; g.fillRect(x,y,1,1);} }});
  return c;
}
const SKIN='#f2c184', DARK='#20222e';
function shade(hex,amt){
  const n=parseInt(hex.slice(1),16); let r=(n>>16)+amt, g=((n>>8)&255)+amt, b=(n&255)+amt;
  r=clamp(r,0,255); g=clamp(g,0,255); b=clamp(b,0,255);
  return '#'+((r<<16)|(g<<8)|b).toString(16).padStart(6,'0');
}
/* 人物：16×20 厚涂质感 — 外轮廓、高光/暗面分层、发丝、衣纹、腰带、靴子都有像素层次；
   再按职业叠绘头饰：骑士钢盔红缨、刺客兜帽、法师尖帽白须、游侠宽檐帽+络腮胡+皮带斜挎（参考游侠立绘） */
function heroSprite(main, accent, id){
  const c=makeSprite([
    "................",
    ".....oooooo.....",
    "....ohhhhhho....",
    "...ohHHHHHHho...",
    "...ohhhhhhhSo...",
    "...osssssssSo...",
    "...oses..seSo...",
    "...osssssssSo...",
    "....osSmmSso....",
    "...oaaMMMMao....",
    "..oaaMMMMMMao...",
    "..oSaMm##MmDS...",
    "..oSaMMMMMMDS...",
    "...ogggggggg....",
    "....odd..ddo....",
    "....odd..ddo....",
    "....odd..ddo....",
    "...obbb..bbbo...",
    "...obbb..bbbo...",
    "................",
  ],{o:'#14121f',h:accent,H:shade(accent,52),s:SKIN,S:'#d99a5b',e:DARK,m:main,M:shade(main,38),'#':shade(main,78),D:shade(main,-42),a:accent,d:'#3a3f55',b:'#191b26',g:'#f5c542'});
  const g=c.getContext('2d');
  const R=(x,y,w,h,col)=>{ g.fillStyle=col; g.fillRect(x,y,w,h); };
  /* 通用质感：皮甲斜挎背带 + 金扣 + 袖口皮护腕 + 靴面高光 */
  [[4,9],[5,10],[6,11],[10,9],[9,10]].forEach(p=>R(p[0],p[1],1,1,'#6b4a2b'));
  R(7,10,2,2,'#f5c542'); R(2,11,1,2,'#8a6238'); R(13,11,1,2,'#8a6238');
  R(3,17,3,1,'#4a4f63'); R(10,17,3,1,'#4a4f63');
  if(id==='ranger'){
    /* 宽檐帽：帽冠 + 整幅帽檐压住额头（参考图游侠） */
    R(5,0,6,1,shade(accent,34)); R(4,1,8,2,accent); R(4,2,8,1,shade(accent,-28));
    R(2,3,12,1,shade(accent,-30)); R(1,4,14,1,accent); R(1,4,14,1,shade(accent,-12));
    /* 络腮胡：两颊 + 人中 + 下巴一圈棕胡 */
    R(4,6,1,2,'#5b3a1e'); R(11,6,1,2,'#5b3a1e');
    R(6,7,4,1,'#5b3a1e'); R(5,8,6,1,'#54371c'); R(6,8,4,1,'#6b4a2b');
  }
  if(id==='knight'){
    /* 钢盔：顶部高光、面甲、红缨、肩甲 */
    R(7,0,2,1,'#e5484d'); R(4,1,8,2,'#8a97a8'); R(4,1,8,1,'#c3cedb'); R(3,4,10,1,'#7d8798');
    R(4,6,8,1,'#39415a'); R(5,6,1,1,'#ffd94d'); R(10,6,1,1,'#ffd94d');
    R(2,9,2,2,'#7d8798'); R(12,9,2,2,'#7d8798'); R(2,9,2,1,'#c3cedb'); R(12,9,2,1,'#c3cedb');
  }
  if(id==='assassin'){
    /* 兜帽压脸：帽影、面部转暗、只剩一双绿眼、颈巾 */
    R(4,1,8,2,shade(main,-26)); R(3,3,10,2,shade(main,-44)); R(4,5,8,1,'#d99a5b');
    R(5,6,1,1,'#7fe8a8'); R(10,6,1,1,'#7fe8a8'); R(4,8,8,1,'#20302a');
  }
  if(id==='mage'){
    /* 尖顶法帽 + 金环 + 白须垂胸 */
    R(7,0,2,1,main); R(6,1,4,1,main); R(5,2,6,1,shade(main,26)); R(5,3,6,1,'#e8b64c'); R(2,4,12,1,shade(main,-22));
    R(5,7,6,1,'#e8e6da'); R(5,8,6,1,'#cfcaba'); R(6,9,4,1,'#e8e6da'); R(7,10,2,1,'#cfcaba');
  }
  if(id==='cleric'){
    /* 牧师：奶白兜帽垂到双肩、额前金环、胸前金十字、袖口垂着祷告珠绳 */
    R(4,0,8,2,'#f4ecd8'); R(4,0,8,1,'#fffaf0');
    R(3,2,3,7,'#e9dfc6'); R(10,2,3,7,'#e9dfc6');
    R(4,3,8,1,'#f5c542'); R(7,3,2,1,'#fff3b0');
    R(7,9,2,6,'#f5c542'); R(5,11,6,2,'#f5c542');
    R(2,11,1,2,'#c9b98f'); R(13,11,1,2,'#c9b98f');
  }
  return c;
}
/* 怪物：按中世纪 horde 合集的暗色质感重绘 — 深轮廓、哑光皮革/锈铁、武器细节、发光眼
   slime=沼泽史莱姆 / slimeBig=山洞巨魔 / goblin=潜行弩哥布林 / skeleton=骷髅战士(锈剑)
   spider=沼泽巨蛛 / mage=邪教徒斗篷刀 / wolf=直立狼 / orc=兽人铁槌 / boss=巫妖王冠骷髅王 */
function enemySprite(kind){
  const P={
    slime:{rows:[
      "................","................",".....oooooo.....","...ooggggggoo...","..oggggggggggo..","..ogwgggggwggo..",
      "..oggggggggggo..","..ogeggggggego..","..oggggggggggo..",".ogggGGgggggggo.",".oggggggggggggo.","..oooooooooooo.."],
      pal:{o:'#1d4d2a',g:'#3fae5f',G:'#2c7a42',w:'#c9f5d4',e:'#0d3319'}},
    slimeBig:{rows:[
      "..................","......oooooo......",".....oooooooo.....",".....oeooooeo.....",".....oooooooo.....","......oottoo......",
      "...oooooooooooo...","..oooooooooooooo..","..oooooooooooooo..","..ololoooooololo..","...oooooooooooo...","....oooo..oooo....",
      "....odd....ddo....","....odd....ddo....","...obbb....bbbo...",".................."],
      pal:{o:'#67755c',t:'#e8e6da',l:'#6b4a2b',d:'#3a3f55',b:'#191b26',e:'#ffd94d'}},
    goblin:{rows:[
      "................","..oo........oo..",".oggo......oggo.","..ogoooooooo....","...ogggggggo....","...ogeeggeego...",
      "...ogggggggo....","....oggggo......","...ollllllo..r..","..ollllllllo.r..","..slWllllWlsr...","...ollllllo.....",
      "....dd..dd......","....dd..dd......","...obb..bbo.....","................"],
      pal:{o:'#14121f',g:'#7fae4c',e:DARK,l:'#6b4a2b',W:'#a8c686',s:'#7fae4c',r:'#9a744a',d:'#3a3f55',b:'#191b26'}},
    skeleton:{rows:[
      "................",".....oooooo.....","....owwwwwwo....","....owwwwwwo....","....oweeweewo...","....owwwwwwo....",
      ".....owwwwo.....","....o.w..w.o....","...oawwwwwao....","..oawwWwwWwao...","..oawwwwwwwao...","...oaw....wao...",
      "....a......a....","...odd....ddo...","...odd....ddo...","..obbb....bbbo.."],
      pal:{o:'#14121f',w:'#e8e6da',W:'#b0aa99',e:'#ff5d5d',a:'#4a4f63',d:'#3a3f55',b:'#191b26'}},
    spider:{rows:[
      "..................",".oo............oo.","..oo....oo....oo..","...oo..oppppo.o...","....oopppppppoo...",".....oppeepppo....",
      "....opppppppppo...","...opppffppffppo..","...opppppppppo....","..o.op.pp.po.o....",".o...p....p...o...",".................."],
      pal:{o:'#23202b',p:'#4a5548',e:'#ff5d5d',f:'#e8e6da'}},
    mage:{rows:[
      "................",".....oooooo.....","....ohhhhhho....","...ohhhhhhhho...","...ohossssoho...","...ohoe ee o....",
      "...ohossssoho...","....ohhhhho..d..","...orrrrrro..d..","..orrrrrrrro.d..","..orrrgg rrr....","..orrrrrrrro....",
      "...orrrrrro.....","...orr..rro.....","...orr..rro.....","..obbb..bbbo...."],
      pal:{o:'#14121f',h:'#5a5a48',s:'#c9a06a',e:'#ffd94d',r:'#4c463c',g:'#c9930a',d:'#dfe6ee',b:'#191b26'}},
    wolf:{rows:[
      "................","...oo......oo...","...owo....owo...","...owooooooow...","....oooooooo....","....oeooooeo....",
      "....ooooooo.....",".....osssso.....","....oooooooo....","...oooooooooo...","..oooooooooooo..","..oo.oooooo.oo..",
      "....oo....oo....","....oo....oo....","...occ....cco...","................"],
      pal:{o:'#33302e',w:'#57504a',s:'#6b6259',e:'#ffd94d',c:'#e8e6da'}},
    orc:{rows:[
      "................",".....oooooo...hh","....oooooooo..hh","....oeooooeo..hh","....oooooooo.hhh","....ototoooo....",
      "...oooooooooo...","..oooooooooooo..","..olollllllol...","..olollllllol...","...ollllllllo...","....ooo..ooo....",
      "....dd....dd....","....dd....dd....","...obb....bbo...","................"],
      pal:{o:'#5c6e3c',h:'#8a8f9c',e:'#ff5d5d',t:'#e8e6da',l:'#6b4a2b',d:'#3a3f55',b:'#191b26'}},
    bat:{rows:[
      "..................",".ooo..........ooo.",".owwoo......oowwo.","..owwoooooooowwo..","...ooooooooooo....","....ooeeoeeoo.....",
      "....oooooooo......",".....oo..oo.......",".................."],
      pal:{o:'#2c2838',w:'#4c4666',e:'#ffd94d'}},
    boss:{rows:[
      "....................","..y..y..yy..y..y....","...y.y.yyyy.y.y.....","....oooooooooo......","...owwwwwwwwwwo.....","...owwwwwwwwwwo.....",
      "...oweewwwwe ewo....","...owwwwwwwwwwo.....","....owwwwwwwwo......","..ppooooooooooppp...",".pppoawwwwwwwao ppp.",".pppoawwWwwWwao..s..",
      "..ppoaowwwwwao...s..","...ppogggggggo...s..","....ppooooopp....s..","....ppoddpopp.......","......odd..ddo......","......odd..ddo......",
      ".....obbb..bbbo.....","...................."],
      pal:{o:'#1c1a26',w:'#e8e6da',W:'#b0aa99',e:'#ff5d5d',y:'#f5c542',p:'#3a2440',a:'#4a4f63',g:'#c9930a',d:'#3a3f55',b:'#191b26',s:'#8a8f9c'}},
    paladin:{rows:[
      "................",".......gg.......","......oooo......",".....osssso.....","....osssssso....","....oses seso...".replace(' ',''),
      "....osssssso....",".....oooooo.....","..oooswwwwsooo..","..osswwwwwssso..","..osswwrrwwsso..","...oswwrrwso....",
      "....odwwwwdo....","....odd..ddo....","....odd..ddo....","...obbb..bbbo..."],
      pal:{o:'#14121f',s:'#aebdd0',e:'#20222e',g:'#f5c542',w:'#e8e6da',r:'#e5484d',d:'#3a3f55',b:'#191b26'}},
    darkknight:{rows:[
      "................","..o..........o..","..oo........oo..","...oooooooooo...","....oooooooo....","....oreeero.....".replace(' ',''),
      "....oooooooo....",".....oooooo.....","..oooooooooooo..","..oooooooooooo..","..ooooddddoooo..","...oooooooooo...",
      "....ooo..ooo....","....dd....dd....","....dd....dd....","...obb....bbo..."],
      pal:{o:'#14121f',e:'#ff5d5d',d:'#2a2438',b:'#191b26'}},
    lich:{rows:[
      "................","..g..g.gg.g..g..","...g.g.gggg.g...","....oooooooo....","...owwwwwwwwo...","...oweeweewo....".replace(' ',''),
      "...owwwwwwwwo...","....owwwwwwo....","..ppoooooooop...".replace(' ',''),"..ppopppopppp...".replace(' ',''),
      "..ppopppopppp...","...ppooooopp....","....ppoooo......","....pp..pp......","...obb...bbo....","................"],
      pal:{o:'#14121f',w:'#e8e6da',e:'#7fe8ff',g:'#f5c542',p:'#4a3566',b:'#191b26'}},
    gargoyle:{rows:[
      "..................","..oo..........oo..",".oggoo......ooggo.",".oggggooooooggggo.","..ooooogggggoooo..",".....ogeeggo......".replace(' ',''),
      ".....oggggggo.....","....oggggggggo....","...oggggggggggo...","..ogggogggoggggo..","..oggggggggggggo..","...oggo....oggo...",
      "....oo......oo....","....cc......cc....","...ccc......ccc...",".................."],
      pal:{o:'#23202b',g:'#8d929e',e:'#ffd94d',c:'#e8e6da'}},
    plague:{rows:[
      "................",".....oooooo.....","....oooooooo....","...oooooooooo...","....owwwwwwo....","....owwwwwwo....",
      "....owwwwwwo....",".....oooooo.....","...oooooooooo...","..oooooooooooo..","..oooogggooooo..","...oooooooooo...",
      "....ooo..ooo....","....oo....oo....","...obb....bbo...","................"],
      pal:{o:'#14121f',w:'#d8d3c3',g:'#57d977',b:'#191b26'}}
  };
  const d=P[kind]||P.slime;
  const c=makeSprite(d.rows,d.pal);
  const g=c.getContext('2d');
  const R=(x,y,w,h,col)=>{ g.fillStyle=col; g.fillRect(x,y,w,h); };
  if(kind==='skeleton'){ /* 生锈长剑斜举 + 头骨裂纹 */
    R(12,8,1,1,'#c9930a'); R(13,7,1,1,'#d97b4a'); R(14,6,1,1,'#b3543a'); R(15,5,1,1,'#d97b4a'); R(6,2,1,2,'#8f8a7a');
  }
  if(kind==='goblin'){ /* 潜行弩的弩箭与弩弦 */
    R(12,8,4,1,'#eef4fa'); R(14,6,1,5,'#5d4128');
  }
  if(kind==='boss'){ /* 巫妖法杖的毒绿宝珠 */
    R(16,8,3,3,'#57d977'); R(17,9,1,1,'#d8ffd8');
  }
  if(kind==='orc'){ /* 铁槌柄 */
    R(13,4,1,5,'#6b4a2b');
  }
  if(kind==='paladin'){ /* 十字旗纹章补强 + 右手金剑 + 左手盾沿 */
    R(13,8,1,4,'#f5c542'); R(14,7,1,1,'#ffe98a'); R(1,9,1,4,'#aebdd0'); R(1,9,1,1,'#e5484d');
  }
  if(kind==='darkknight'){ /* 漆黑大剑斜举 + 红缨 */
    R(13,6,1,6,'#3a3f55'); R(14,5,1,1,'#565e78'); R(7,0,2,1,'#e5484d');
  }
  if(kind==='lich'){ /* 法杖毒绿宝珠 */
    R(13,7,3,3,'#57d977'); R(14,8,1,1,'#d8ffd8');
  }
  if(kind==='gargoyle'){ /* 翼膜暗面 + 石爪高光 */
    R(2,3,3,3,'#6d727e'); R(15,3,3,3,'#6d727e');
  }
  if(kind==='plague'){ /* 鸟喙面具的长喙 + 腰间药瓶 */
    R(7,7,3,1,'#efe9d8'); R(8,8,1,1,'#efe9d8'); R(11,10,1,2,'#57d977');
  }
  return c;
}
const SPR={};
['slime','slimeBig','goblin','skeleton','spider','mage','bat','wolf','orc','boss','paladin','darkknight','lich','gargoyle','plague'].forEach(k=>SPR[k]=enemySprite(k));
for(const kind of ['fly','ghost','priest']) SPR[kind]=TavernEntities.monster(kind,makeSprite);
SPR.imp=SPR.goblin;
/* 用户提供的 UI 图标素材（本地抠图 PNG，画布里按像素风小尺寸绘制） */
const ICO={};
['skull','heart','mana','bubble'].forEach(n=>{ const im=new Image(); im.src='assets/icons/'+n+'.png'; ICO[n]=im; });
function icoReady(n){ const im=ICO[n]; return !!(im&&im.complete&&im.naturalWidth>0); }
function drawBloodMoon(x,y,r){
  const g=ctx.createRadialGradient(x,y,r*0.4,x,y,r*3.1);
  g.addColorStop(0,'rgba(217,79,79,.34)'); g.addColorStop(0.5,'rgba(160,40,50,.13)'); g.addColorStop(1,'rgba(160,40,50,0)');
  ctx.fillStyle=g; ctx.beginPath(); ctx.arc(x,y,r*3.1,0,6.29); ctx.fill();
  const mg=ctx.createRadialGradient(x-r*0.3,y-r*0.3,r*0.2,x,y,r);
  mg.addColorStop(0,'#f0836b'); mg.addColorStop(0.6,'#d94f4f'); mg.addColorStop(1,'#a52a35');
  ctx.fillStyle=mg; ctx.beginPath(); ctx.arc(x,y,r,0,6.29); ctx.fill();
  ctx.fillStyle='rgba(120,20,30,.35)';
  ctx.beginPath(); ctx.arc(x-r*0.34,y+r*0.2,r*0.16,0,6.29); ctx.fill();
  ctx.beginPath(); ctx.arc(x+r*0.3,y-r*0.34,r*0.11,0,6.29); ctx.fill();
  ctx.beginPath(); ctx.arc(x+r*0.12,y+r*0.44,r*0.08,0,6.29); ctx.fill();
}

/* ================= 渲染质感引擎：预渲染纹理 / 体积明暗 / 动态光照 =================
   地面、墙体、木箱、营地木台与石墙全部预渲染成带噪点、裂纹、倒角高光的纹理贴图，
   每帧只贴图不重算；人物精灵预生成「体积明暗版」与「纯白受击剪影」；
   光照用离屏画布挖洞实现：火把、熔炉、裂隙、法杖弹、燃烧的敌人都会照亮周围。 */
function hash2(x,y){ let h=(Math.imul(x,374761393)+Math.imul(y,668265263))|0; h=Math.imul(h^(h>>>13),1274126177); return ((h^(h>>>16))>>>0)/4294967296; }
function seededRand(seed){ let s=(seed>>>0)||1; return function(){ s=(Math.imul(s,1664525)+1013904223)>>>0; return s/4294967296; }; }
function hexRgb(hex){ const n=parseInt(hex.slice(1),16); return [n>>16&255, n>>8&255, n&255]; }
function rgba(hex,a){ const c=hexRgb(hex); return 'rgba('+c[0]+','+c[1]+','+c[2]+','+a+')'; }
function shadedSprite(spr){
  const c=document.createElement('canvas'); c.width=spr.width; c.height=spr.height;
  const g=c.getContext('2d'); g.drawImage(spr,0,0);
  g.globalCompositeOperation='source-atop';
  const gr=g.createLinearGradient(0,0,0,spr.height);
  gr.addColorStop(0,'rgba(255,242,214,0.20)'); gr.addColorStop(0.42,'rgba(255,255,255,0)');
  gr.addColorStop(0.78,'rgba(8,6,20,0.10)'); gr.addColorStop(1,'rgba(5,4,16,0.30)');
  g.fillStyle=gr; g.fillRect(0,0,c.width,c.height);
  const gr2=g.createLinearGradient(0,0,spr.width,0);
  gr2.addColorStop(0,'rgba(6,4,16,0.14)'); gr2.addColorStop(0.25,'rgba(0,0,0,0)'); gr2.addColorStop(0.8,'rgba(0,0,0,0)'); gr2.addColorStop(1,'rgba(6,4,16,0.10)');
  g.fillStyle=gr2; g.fillRect(0,0,c.width,c.height);
  return c;
}
function whiteSprite(spr){
  const c=document.createElement('canvas'); c.width=spr.width; c.height=spr.height;
  const g=c.getContext('2d'); g.drawImage(spr,0,0);
  g.globalCompositeOperation='source-in'; g.fillStyle='#ffffff'; g.fillRect(0,0,c.width,c.height);
  return c;
}
const glowCache={};
function glowCanvas(color){
  if(glowCache[color]) return glowCache[color];
  const c=document.createElement('canvas'); c.width=c.height=64; const g=c.getContext('2d');
  const gr=g.createRadialGradient(32,32,0,32,32,32);
  /* 光要柔：核心压低、边缘缓降，柔光只负责氛围；像素本体始终按原图整数绘制、不开模糊，边缘保持锐利 */
  gr.addColorStop(0,rgba(color,0.38)); gr.addColorStop(0.38,rgba(color,0.14)); gr.addColorStop(1,rgba(color,0));
  g.fillStyle=gr; g.fillRect(0,0,64,64); glowCache[color]=c; return c;
}
function drawGlow(x,y,r,color,alpha){ ctx.globalAlpha=(alpha==null?1:alpha); ctx.drawImage(glowCanvas(color),x-r,y-r,r*2,r*2); ctx.globalAlpha=1; }
/* 光源登记：世界坐标，渲染末尾统一挖洞 + 叠色 */
let LIGHTS=[];
function addLight(x,y,r,s,flick,seed){ LIGHTS.push({x,y,r,s:(s==null?0.85:s),flick:!!flick,seed:seed||0}); }
const lightCv=document.createElement('canvas'); const lctx=lightCv.getContext('2d');
function renderLighting(offX,offY,dark){
  if(!SETTINGS.light) return;
  if(VW<=0||VH<=0) return;
  if(lightCv.width!==VW||lightCv.height!==VH){ lightCv.width=VW; lightCv.height=VH; }
  lctx.setTransform(1,0,0,1,0,0); lctx.globalCompositeOperation='source-over'; lctx.globalAlpha=1;
  lctx.clearRect(0,0,VW,VH);
  lctx.fillStyle='rgba(6,4,15,'+dark+')'; lctx.fillRect(0,0,VW,VH);
  lctx.globalCompositeOperation='destination-out';
  const lt=performance.now()/1000;
  for(const L of LIGHTS){
    const sx=L.x-offX, sy=L.y-offY;
    if(sx<-L.r||sy<-L.r||sx>VW+L.r||sy>VH+L.r) continue;
    const r=L.r*(L.flick?(1+Math.sin(lt*11+L.seed)*0.055+Math.sin(lt*23+L.seed*2)*0.03):1);
    const g=lctx.createRadialGradient(sx,sy,0,sx,sy,r);
    g.addColorStop(0,'rgba(0,0,0,'+L.s+')'); g.addColorStop(0.52,'rgba(0,0,0,'+(L.s*0.55)+')'); g.addColorStop(1,'rgba(0,0,0,0)');
    lctx.fillStyle=g; lctx.beginPath(); lctx.arc(sx,sy,r,0,6.29); lctx.fill();
  }
  ctx.drawImage(lightCv,0,0,VW,VH);
}
let grainPat=null;
function applyGrain(){
  if(!SETTINGS.grain||!grainPat) return;
  ctx.save(); ctx.globalAlpha=0.05;
  const ox=-Math.floor(fxRng()*128), oy=-Math.floor(fxRng()*128);
  ctx.translate(ox,oy); ctx.fillStyle=grainPat; ctx.fillRect(0,0,VW+128,VH+128); ctx.restore();
}
/* ---- 瓦片纹理（68px = 2 倍 TILE，像素颗粒与精灵统一） ---- */
function texCanvas(fn){ const c=document.createElement('canvas'); c.width=68; c.height=68; fn(c.getContext('2d')); return c; }
function paintFloorTile(g,base,th,v,seed){
  const R=seededRand(seed);
  g.fillStyle=base; g.fillRect(0,0,68,68);
  for(let i=0;i<34;i++){ g.fillStyle=R()<0.5?'rgba(0,0,0,0.07)':'rgba(255,255,255,0.045)'; g.fillRect(Math.floor(R()*66),Math.floor(R()*66),2,2); }
  for(let i=0;i<5;i++){ g.fillStyle='rgba(0,0,0,0.05)'; g.fillRect(Math.floor(R()*60),Math.floor(R()*66),6,2); }
  g.strokeStyle='rgba(0,0,0,0.20)'; g.lineWidth=2; g.strokeRect(1,1,66,66);
  g.fillStyle='rgba(255,255,255,0.055)'; g.fillRect(2,2,64,2); g.fillRect(2,2,2,64);
  g.fillStyle='rgba(0,0,0,0.16)'; g.fillRect(2,64,64,2); g.fillRect(64,2,2,64);
  if(v===1){ g.strokeStyle='rgba(10,6,4,0.34)'; g.lineWidth=2; g.beginPath(); g.moveTo(10+R()*10,4); g.lineTo(22+R()*8,24); g.lineTo(16+R()*8,42); g.lineTo(26+R()*10,64); g.stroke();
    g.strokeStyle='rgba(10,6,4,0.2)'; g.beginPath(); g.moveTo(22,24); g.lineTo(38,32); g.stroke(); }
  if(v===2){ for(let i=0;i<3;i++){ const px=10+R()*44, py=12+R()*44; g.fillStyle='rgba(0,0,0,0.20)'; g.beginPath(); g.ellipse(px,py+2,6,3.4,0,0,6.29); g.fill(); g.fillStyle='rgba(255,255,255,0.10)'; g.beginPath(); g.ellipse(px-1,py,5,2.8,0,0,6.29); g.fill(); } }
  if(v===3){ g.fillStyle=rgba(th.deco,0.16); g.beginPath(); g.ellipse(8,60,16,10,0,0,6.29); g.fill(); g.beginPath(); g.ellipse(62,10,11,7,0,0,6.29); g.fill();
    for(let i=0;i<7;i++){ g.fillStyle=rgba(th.deco,0.3); g.fillRect(Math.floor(R()*64),Math.floor(R()*64),3,2); } }
}
function paintWallTile(g,th,v,seed){
  const R=seededRand(seed);
  g.fillStyle=th.wall; g.fillRect(0,0,68,68);
  const rows=[26,24,18];
  let y=14;
  for(let ri=0;ri<3;ri++){
    const rh=rows[ri]; let x=(ri%2)*-22;
    while(x<68){
      const bw=44, jit=(R()-0.5)*0.09;
      g.fillStyle=jit>0?'rgba(255,255,255,'+jit+')':'rgba(0,0,0,'+(-jit)+')'; g.fillRect(x+2,y+2,bw-3,rh-3);
      g.fillStyle='rgba(255,255,255,0.05)'; g.fillRect(x+2,y+2,bw-3,2);
      x+=bw;
    }
    g.fillStyle='rgba(0,0,0,0.42)'; g.fillRect(0,y+rh-2,68,2);
    y+=rh;
  }
  g.fillStyle='rgba(0,0,0,0.4)';
  for(let ri=0;ri<3;ri++){ const yy=14+rows.slice(0,ri).reduce((a,b)=>a+b,0); let x=((ri%2)*-22)+44; while(x<68){ g.fillRect(x-1,yy,2,rows[ri]); x+=44; } }
  for(let i=0;i<22;i++){ g.fillStyle=R()<0.5?'rgba(0,0,0,0.08)':'rgba(255,255,255,0.04)'; g.fillRect(Math.floor(R()*66),14+Math.floor(R()*52),2,2); }
  /* 墙帽：上亮下沉的石檐 */
  g.fillStyle=th.wallTop; g.fillRect(0,0,68,14);
  g.fillStyle='rgba(255,255,255,0.16)'; g.fillRect(0,0,68,2);
  g.fillStyle='rgba(255,255,255,0.05)'; g.fillRect(0,2,68,4);
  g.fillStyle='rgba(0,0,0,0.38)'; g.fillRect(0,12,68,3);
  g.fillStyle='rgba(0,0,0,0.24)'; g.fillRect(0,60,68,8);
  if(v===1){ g.strokeStyle='rgba(8,5,4,0.4)'; g.lineWidth=2; g.beginPath(); g.moveTo(44,16); g.lineTo(38,32); g.lineTo(44,48); g.stroke(); }
  if(v===2){ g.fillStyle='rgba(70,120,60,0.28)'; g.beginPath(); g.ellipse(10,64,13,6,0,0,6.29); g.fill(); g.beginPath(); g.ellipse(58,66,10,5,0,0,6.29); g.fill(); }
}
function paintCrate(g){
  const R=seededRand(777);
  g.fillStyle='#6e5136'; g.fillRect(0,0,68,68);
  for(let r=0;r<4;r++){ const y=r*17; g.fillStyle=r%2?'rgba(255,255,255,0.03)':'rgba(0,0,0,0.05)'; g.fillRect(0,y,68,17);
    g.fillStyle='rgba(20,12,6,0.55)'; g.fillRect(0,y+15,68,2);
    for(let i=0;i<4;i++){ g.strokeStyle='rgba(46,30,14,0.4)'; g.lineWidth=1.4; g.beginPath(); const gy=y+4+R()*9; g.moveTo(R()*20,gy); g.lineTo(24+R()*40,gy+(R()-0.5)*3); g.stroke(); } }
  g.strokeStyle='#4c3823'; g.lineWidth=7; g.strokeRect(3,3,62,62);
  g.strokeStyle='rgba(30,19,8,0.6)'; g.lineWidth=6; g.beginPath(); g.moveTo(6,62); g.lineTo(62,6); g.stroke();
  g.fillStyle='rgba(255,235,200,0.10)'; g.fillRect(4,4,60,3);
  g.fillStyle='#241708'; [[9,9],[59,9],[9,59],[59,59]].forEach(p=>{ g.beginPath(); g.arc(p[0],p[1],2.4,0,6.29); g.fill(); g.fillStyle='#c9a06a'; g.beginPath(); g.arc(p[0]-0.8,p[1]-0.8,0.9,0,6.29); g.fill(); g.fillStyle='#241708'; });
}
let TEX=null, SPR_S={}, SPR_W={}, SH_TOP=null, SH_LEFT=null, LOB_PAT=null;
function ensureTextures(){
  if(TEX) return;
  TEX=THEMES.map((th,ti)=>({
    floorA:[0,1,2,3].map(v=>texCanvas(g=>paintFloorTile(g,th.floor,th,v,ti*131+v*17+5))),
    floorB:[0,1,2,3].map(v=>texCanvas(g=>paintFloorTile(g,th.floor2,th,v,ti*197+v*29+11))),
    wall:[0,1,2].map(v=>texCanvas(g=>paintWallTile(g,th,v,ti*157+v*41+3))),
    crate:texCanvas(paintCrate)
  }));
  Object.keys(SPR).forEach(k=>{ SPR_S[k]=shadedSprite(SPR[k]); SPR_W[k]=whiteSprite(SPR[k]); });
  HEROES.forEach(h=>{ h.sprS=shadedSprite(h.spr); h.sprW=whiteSprite(h.spr); });
  const sh=document.createElement('canvas'); sh.width=34; sh.height=16; const sg=sh.getContext('2d');
  const gr=sg.createLinearGradient(0,0,0,16); gr.addColorStop(0,'rgba(0,0,0,0.40)'); gr.addColorStop(1,'rgba(0,0,0,0)');
  sg.fillStyle=gr; sg.fillRect(0,0,34,16); SH_TOP=sh;
  const sl=document.createElement('canvas'); sl.width=16; sl.height=34; const slg=sl.getContext('2d');
  const gr2=slg.createLinearGradient(0,0,16,0); gr2.addColorStop(0,'rgba(0,0,0,0.34)'); gr2.addColorStop(1,'rgba(0,0,0,0)');
  slg.fillStyle=gr2; slg.fillRect(0,0,16,34); SH_LEFT=sl;
  /* 营地木台地板 / 石墙图案 */
  const wood=document.createElement('canvas'); wood.width=170; wood.height=68; const wg=wood.getContext('2d');
  const WR=seededRand(4242);
  for(let r=0;r<2;r++){ const y=r*34; wg.fillStyle=r?'#654628':'#6b4c2e'; wg.fillRect(0,y,170,34);
    for(let i=0;i<9;i++){ wg.strokeStyle='rgba(40,24,10,'+(0.12+WR()*0.16)+')'; wg.lineWidth=1.4; wg.beginPath(); const gy=y+5+WR()*24; wg.moveTo(0,gy); wg.bezierCurveTo(50,gy+(WR()-0.5)*5,120,gy+(WR()-0.5)*5,170,gy); wg.stroke(); }
    for(let i=0;i<3;i++){ wg.strokeStyle='rgba(255,226,170,0.06)'; wg.lineWidth=2; wg.beginPath(); const gy=y+4+WR()*26; wg.moveTo(0,gy); wg.lineTo(170,gy+(WR()-0.5)*4); wg.stroke(); }
    const kx=WR()*150+10, ky=y+10+WR()*14; wg.strokeStyle='rgba(40,24,10,0.4)'; wg.lineWidth=1.6; wg.beginPath(); wg.ellipse(kx,ky,5,3,0,0,6.29); wg.stroke(); wg.beginPath(); wg.ellipse(kx,ky,2.2,1.3,0,0,6.29); wg.stroke();
    wg.fillStyle='rgba(0,0,0,0.34)'; wg.fillRect(0,y+32,170,2);
    wg.fillStyle='rgba(0,0,0,0.26)'; wg.fillRect(r?110:36,y,2,32);
    wg.fillStyle='rgba(255,235,200,0.05)'; wg.fillRect(0,y,170,2);
  }
  const stone=document.createElement('canvas'); stone.width=88; stone.height=52; const stg=stone.getContext('2d');
  const SR=seededRand(9182);
  stg.fillStyle='#45403a'; stg.fillRect(0,0,88,52);
  for(let r=0;r<2;r++){ const y=r*26; let x=(r%2)*-44;
    while(x<88){ const jit=(SR()-0.5)*0.1; stg.fillStyle=jit>0?'rgba(255,255,255,'+jit+')':'rgba(0,0,0,'+(-jit)+')'; stg.fillRect(x+2,y+2,41,22);
      stg.fillStyle='rgba(255,255,255,0.05)'; stg.fillRect(x+2,y+2,41,2); x+=44; } }
  stg.fillStyle='rgba(0,0,0,0.35)'; stg.fillRect(0,25,88,2); stg.fillRect(0,51,88,1);
  for(let i=0;i<26;i++){ stg.fillStyle=SR()<0.5?'rgba(0,0,0,0.09)':'rgba(255,255,255,0.045)'; stg.fillRect(Math.floor(SR()*86),Math.floor(SR()*50),2,2); }
  LOB_PAT={wood:ctx.createPattern(wood,'repeat'), stone:ctx.createPattern(stone,'repeat')};
  /* 胶片颗粒 */
  const gr3=document.createElement('canvas'); gr3.width=gr3.height=128; const gg=gr3.getContext('2d');
  for(let i=0;i<2400;i++){ gg.fillStyle=Math.random()<0.5?'rgba(255,255,255,0.55)':'rgba(0,0,0,0.55)'; gg.fillRect(Math.floor(Math.random()*128),Math.floor(Math.random()*128),1,1); }
  grainPat=ctx.createPattern(gr3,'repeat');
  /* 烟雾软贴图 */
  const sm=document.createElement('canvas'); sm.width=sm.height=48; const smg=sm.getContext('2d');
  const sgr=smg.createRadialGradient(24,24,2,24,24,24); sgr.addColorStop(0,'rgba(168,160,182,0.75)'); sgr.addColorStop(0.6,'rgba(140,134,156,0.34)'); sgr.addColorStop(1,'rgba(140,134,156,0)');
  smg.fillStyle=sgr; smg.fillRect(0,0,48,48); SMOKE_C=sm;
}
let SMOKE_C=null;

/* ================= 数据 ================= */
/* 顺序即酒馆底部站台定版顺序：骑士、游侠、法师、盗贼、牧师；
   驭兽师是成就解锁角色，排在最后，只在角色卡里选，不占底部 5 个站台 */
const HEROES=[
  {id:'knight', name:'铁卫·布伦', main:'#4d7dd1', accent:'#f5c542', hp:7, armor:6, energy:180, speed:212,
   skillName:'铁壁举盾', skillCd:12, skillDesc:'举盾 3 秒：挡住正面打来的伤害并反弹回去；再按手持武器追加——剑横扫 / 杖火球 / 弩三连射', desc:'守营多年的重甲老兵，走路沉、步子稳，闲下来爱擦剑。'},
  {id:'ranger', name:'猎风者·长风', main:'#567d3c', accent:'#7a5a33', hp:6, armor:4, energy:170, speed:232,
   skillName:'追踪猎箭', skillCd:8, skillDesc:'射出一支会自动追踪最近敌人的猎箭，伤害高、拐着弯也能中；再按手持武器追加——剑横扫 / 杖火球 / 弩三连射', desc:'在荒原上追风的人，走路不紧不慢，闲下来总爱拉一拉弓弦。'},
  {id:'mage', name:'星术师·铃兰', main:'#7b4bb5', accent:'#e8b64c', hp:4, armor:6, energy:260, speed:204,
   skillName:'星辉法阵', skillCd:14, skillDesc:'在脚下展开法阵 10 秒：站在里面回蓝翻倍、伤害 +30%；再按手持武器追加——剑横扫 / 杖火球 / 弩三连射', desc:'身板脆，走路是飘的，站着不动时法杖会自己慢慢转。'},
  {id:'assassin', name:'影行者·叶影', main:'#3f9e63', accent:'#20302a', hp:5, armor:5, energy:200, speed:246,
   skillName:'影袭背刺', skillCd:10, skillDesc:'瞬间闪到最近敌人身后，下一击背刺必定暴击且伤害翻倍；再按手持武器追加——剑横扫 / 杖火球 / 弩三连射', desc:'在废墟阴影里长大，脚步最快，没事爱在指间转匕首。'},
  {id:'cleric', name:'晨光牧师·薇拉', main:'#ddd3b8', accent:'#f5c542', hp:5, armor:5, energy:230, speed:218,
   skillName:'圣光治愈', skillCd:14, skillDesc:'祈祷圣光：立刻回复 3 点生命（满血溢出的部分转为补护甲），身边的灵兽同伴一起回复 40% 生命；无尽模式里还能为能量水晶回复 30 点；再按手持武器追加——剑横扫 / 杖火球 / 弩三连射', desc:'从晨光修道院来的牧师，一身白金长袍，站着时总把十字杖抱在胸前，队伍里谁受伤都找她。'},
  {id:'beast', name:'驭兽师·阿岚', main:'#8a6a3a', accent:'#57d977', hp:6, armor:5, energy:190, speed:226,
   skillName:'兽群召唤', skillCd:18, skillDesc:'召唤 2 只灵兽助战，自动撕咬最近的敌人；再按手持武器追加——剑横扫 / 杖火球 / 弩三连射', desc:'能听懂兽语的山民，成就「Boss 猎手」达成后加入营地（在下方角色卡里选，不占酒馆站台）。', locked:'boss3'}
];
HEROES.forEach(h=>h.spr=TavernEntities.hero(h.id,false,makeSprite));

const RAR=['普通','优秀','稀有','史诗','传说'], RARCLS=['rar-0','rar-1','rar-2','rar-3','rar-4'];
/* 武器全套奇幻化：无任何现代枪械。法杖类 phase=true —— 法术弹穿透墙体与可破坏障碍 */
const WEAPONS=[
  {name:'破旧短弩', dmg:6, rate:0.26, spd:520, cost:0, pellets:1, spread:0.03, color:'#ffd94d', type:'bow', rar:0, len:16, icon:'oldbow', trait:'可靠'},
  {name:'铁卫长剑', dmg:9, rate:0.38, spd:0, cost:0, pellets:1, spread:0, color:'#dfe6ee', type:'melee', rar:0, len:24, arc:1.9, icon:'sword', trait:'挥砍 · 击退', knock:8},
  {name:'猎手木弓', dmg:7, rate:0.5, spd:560, cost:1, pellets:1, spread:0.01, color:'#c98d4b', type:'bow', rar:0, len:17, icon:'bow', trait:'精准'},
  {name:'连珠手弩', dmg:3, rate:0.09, spd:540, cost:1, pellets:1, spread:0.09, color:'#ffb84d', type:'bow', rar:1, len:16, icon:'repeater', trait:'极速连射'},
  {name:'蜂巢散射弩', dmg:4, rate:0.72, spd:480, cost:3, pellets:5, spread:0.34, color:'#ff8a5c', type:'bow', rar:1, len:16, icon:'scatterbow', trait:'五发散射'},
  {name:'寒冰法杖', dmg:6, rate:0.34, spd:460, cost:2, pellets:1, spread:0.02, color:'#7fd8ff', type:'staff', rar:1, len:18, slow:1.4, icon:'froststaff', phase:true, trait:'穿墙 · 命中减速'},
  {name:'烈焰法杖', dmg:8, rate:0.42, spd:480, cost:3, pellets:1, spread:0.02, color:'#ff6b4a', type:'staff', rar:2, len:18, burn:2.5, icon:'firestaff', phase:true, trait:'穿墙 · 命中燃烧'},
  {name:'猎龙巨弩', dmg:26, rate:1.05, spd:900, cost:4, pellets:1, spread:0, color:'#ff5d7a', type:'bow', rar:2, len:23, pierce:99, icon:'dragonbow', trait:'贯穿全体 · 强击退', knock:14},
  {name:'三发连弩', dmg:5, rate:0.46, spd:600, cost:2, pellets:3, spread:0.13, color:'#a8e063', type:'bow', rar:2, len:17, icon:'triplebow', trait:'三发齐射'},
  {name:'雷电战锤', dmg:16, rate:0.6, spd:0, cost:2, pellets:1, spread:0, color:'#ffe066', type:'melee', rar:3, len:28, arc:2.3, chain:2, icon:'hammer', trait:'挥砍 · 闪电链 · 击退', knock:10},
  {name:'奥术秘杖', dmg:11, rate:0.16, spd:820, cost:3, pellets:1, spread:0.01, color:'#6bf2ff', type:'staff', rar:3, len:21, pierce:99, icon:'arcanestaff', phase:true, trait:'穿墙 · 贯穿'},
  {name:'樱吹雪轮刃', dmg:5, rate:0.6, spd:500, cost:4, pellets:7, spread:0.42, color:'#ff9fd0', type:'bow', rar:3, len:16, icon:'sakura', trait:'七发散射 · 撞墙弹射', bounce:1},
  {name:'群星法杖', dmg:9, rate:0.3, spd:520, cost:3, pellets:3, spread:0.2, color:'#c39bff', type:'staff', rar:4, len:19, homing:0.09, icon:'starstaff', phase:true, trait:'穿墙 · 追踪'},
  {name:'龙息法杖', dmg:7, rate:0.13, spd:640, cost:1, pellets:1, spread:0.05, color:'#f5c542', type:'staff', rar:4, len:19, icon:'dragonstaff', phase:true, trait:'穿墙 · 极速连射'},
  {name:'影牙匕首', dmg:6, rate:0.18, spd:0, cost:0, pellets:1, spread:0, color:'#a8e063', type:'melee', rar:1, len:15, arc:1.3, icon:'dagger', crit:0.25, trait:'极速连刺 · 高暴击', minFloor:2},
  {name:'裂地战斧', dmg:14, rate:0.52, spd:0, cost:0, pellets:1, spread:0, color:'#ff8a5c', type:'melee', rar:1, len:24, arc:2.2, icon:'axe', trait:'重劈 · 强击退', knock:13, minFloor:2},
  {name:'双生猎弩', dmg:5, rate:0.38, spd:580, cost:2, pellets:2, spread:0.09, color:'#ffd9a0', type:'bow', rar:1, len:17, icon:'twinbow', trait:'双发齐射', minFloor:2},
  {name:'银翼长枪', dmg:12, rate:0.42, spd:0, cost:0, pellets:1, spread:0, color:'#cfe8ff', type:'melee', rar:2, len:36, arc:0.9, icon:'spear', trait:'超长直刺 · 窄扇面', knock:6, minFloor:3},
  {name:'瘟疫弯刀', dmg:10, rate:0.34, spd:0, cost:1, pellets:1, spread:0, color:'#7fe8a8', type:'melee', rar:2, len:24, arc:1.9, icon:'saber', poison:2.5, trait:'挥砍 · 中毒持续掉血', minFloor:4},
  {name:'晨星钉锤', dmg:17, rate:0.58, spd:0, cost:1, pellets:1, spread:0, color:'#e8c87a', type:'melee', rar:2, len:26, arc:2.0, icon:'mace', trait:'钝击 · 最强击退', knock:15, minFloor:4},
  {name:'月轮回旋刃', dmg:7, rate:0.5, spd:540, cost:3, pellets:1, spread:0.02, color:'#bfe0ff', type:'bow', rar:2, len:16, icon:'moonwheel', bounce:2, trait:'撞墙弹射 ×2', minFloor:4},
  {name:'穿云长弓', dmg:16, rate:0.8, spd:840, cost:3, pellets:1, spread:0, color:'#a5713d', type:'bow', rar:2, len:21, icon:'longbow', pierce:2, trait:'穿透 2 人 · 远程重箭', knock:8, minFloor:4},
  {name:'剧毒法杖', dmg:7, rate:0.36, spd:470, cost:2, pellets:1, spread:0.02, color:'#57d977', type:'staff', rar:2, len:18, icon:'poisonstaff', phase:true, poison:3, trait:'穿墙 · 中毒持续掉血', minFloor:4},
  {name:'处刑巨剑', dmg:24, rate:0.72, spd:0, cost:2, pellets:1, spread:0, color:'#ff5d7a', type:'melee', rar:3, len:32, arc:2.4, icon:'greatsword', trait:'巨剑横扫 · 大范围', knock:16, minFloor:6},
  {name:'爆裂火弩', dmg:12, rate:0.66, spd:560, cost:3, pellets:3, spread:0.18, color:'#ff6b4a', type:'bow', rar:3, len:18, icon:'firebow', burn:2, trait:'三发散射 · 燃烧', minFloor:6},
  {name:'追猎者之弩', dmg:9, rate:0.4, spd:620, cost:2, pellets:1, spread:0.01, color:'#7fe8a8', type:'bow', rar:3, len:18, icon:'hunterbow', homing:0.07, trait:'箭矢追踪', minFloor:6},
  {name:'雷霆魔典', dmg:10, rate:0.3, spd:600, cost:3, pellets:1, spread:0.01, color:'#ffe066', type:'staff', rar:3, len:19, icon:'tome', phase:true, chain:2, trait:'穿墙 · 闪电链 ×2', minFloor:6},
  {name:'生命汲取杖', dmg:9, rate:0.32, spd:520, cost:2, pellets:1, spread:0.02, color:'#ff8a9d', type:'staff', rar:3, len:19, icon:'vampstaff', phase:true, vamp:0.18, trait:'穿墙 · 命中概率吸血', minFloor:7},
  {name:'虚空魔典', dmg:13, rate:0.24, spd:640, cost:4, pellets:2, spread:0.12, color:'#b07fe8', type:'staff', rar:4, len:20, icon:'voidtome', phase:true, homing:0.06, trait:'穿墙 · 双发追踪', minFloor:9},
  {name:'凤凰羽杖', dmg:10, rate:0.2, spd:600, cost:3, pellets:2, spread:0.1, color:'#ff9a3d', type:'staff', rar:4, len:20, icon:'phoenixstaff', phase:true, burn:3, trait:'穿墙 · 双发燃烧', minFloor:9},
  {name:'归月回旋刃', dmg:11, rate:0.55, spd:560, cost:3, pellets:1, spread:0.01, color:'#bfe0ff', type:'bow', rar:3, len:16, icon:'moonwheel', boomerang:true, pierce:99, trait:'改变玩法 · 飞出去还会飞回来，去回各打一次', minFloor:5, special:1},
  {name:'穿界法杖', dmg:12, rate:0.3, spd:560, cost:3, pellets:1, spread:0.01, color:'#8a5cff', type:'staff', rar:3, len:19, icon:'voidtome', phase:true, phaseRange:9999, pierce:99, trait:'改变玩法 · 法术弹无视墙体厚度，隔墙打怪', minFloor:5, special:1},
  {name:'唤灵魔典', dmg:9, rate:0.34, spd:540, cost:3, pellets:1, spread:0.02, color:'#7fe8a8', type:'staff', rar:4, len:19, icon:'tome', phase:true, summon:true, trait:'改变玩法 · 击杀有概率唤出小灵兽替你打', minFloor:7, special:1},
  {name:'王座审判者', dmg:20, rate:0.5, spd:0, cost:2, pellets:1, spread:0, color:'#f5c542', type:'melee', rar:4, len:30, arc:2.2, chain:2, icon:'greatsword', trait:'成就「征服地牢」解锁 · 巨剑横扫 + 闪电链', knock:14, achLock:'win'}
];
const BUFFS=[
  {ico:'🎯', name:'暴击镜片', desc:'暴击率 +15%（暴击造成双倍伤害）', apply(){G.buffs.crit+=0.15;}},
  {ico:'🧛', name:'吸血獠牙', desc:'击杀敌人有 25% 概率回复 1 点生命', apply(){G.buffs.vamp+=0.25;}},
  {ico:'🩸', name:'破军穿透', desc:'所有投射物可多穿透 1 名敌人', apply(){G.buffs.pierce+=1;}},
  {ico:'❤️', name:'生命上限 +2', desc:'最大生命 +2，并回复 2 点生命', apply(){P.maxhp+=2; P.hp=Math.min(P.maxhp,P.hp+2);}},
  {ico:'⚡', name:'能量核心', desc:'最大能量 +60，能量回复速度 +50%', apply(){P.maxen+=60; G.buffs.enRegen+=0.5;}},
  {ico:'👢', name:'疾风之靴', desc:'移动速度 +12%', apply(){G.buffs.speed*=1.12;}},
  {ico:'🔥', name:'狂暴弹药', desc:'所有武器伤害 +20%', apply(){G.buffs.dmg*=1.2;}},
  {ico:'🛡️', name:'护甲镀层', desc:'最大护甲 +2，并回满护甲', apply(){P.maxar+=2; P.armor=P.maxar;}},
  {ico:'💰', name:'招财猫', desc:'金币掉落量 +50%', apply(){G.buffs.coin*=1.5;}},
  {ico:'❄️', name:'寒霜之心', desc:'你的攻击附带 0.7 秒减速', apply(){G.buffs.frost+=0.7;}},
  {ico:'🏹', name:'连珠手', desc:'射击速度 +18%', apply(){G.buffs.rate*=0.85;}},
  {ico:'🍀', name:'幸运护符', desc:'宝箱开出高稀有武器的概率提升', apply(){G.buffs.luck+=1;}},
  {ico:'🔀', name:'分裂弹芯', desc:'改变打法：远程武器每次多射 1 发，分散火力覆盖成片敌人', apply(){G.buffs.split=(G.buffs.split||0)+1;}},
  {ico:'🪞', name:'荆棘镜面', desc:'改变打法：挥舞近战武器时把敌方子弹反弹回去，近战也能防远程', apply(){G.buffs.reflect=1;}},
  {ico:'🔋', name:'击杀回能', desc:'改变打法：每次击杀回复 6 点能量，法杖流可以不断档连射', apply(){G.buffs.killEn=(G.buffs.killEn||0)+6;}}
];
BUFFS.forEach((b,i)=>{ b.id='bf'+i; });
/* ================= 技能三选一（每过两层触发：到达第 2 / 4 / 6 / 8 / 10 层时弹出） =================
   和天赋分开：天赋是数值小加成，技能是立刻能感觉到的打法变化，专为爽感设计，本局内可叠加（同一技能最多 2 次） */
const SKILLS=[
  {ico:'💥', name:'爆裂弹丸', desc:'爽点：每次命中在落点爆炸，周围的怪吃 45% 溅射伤害，清群飞快', apply(){G.buffs.splash=52;}},
  {ico:'⚡', name:'连锁闪电', desc:'爽点：所有攻击额外跳 2 道闪电链，怪越密打得越爽', apply(){G.buffs.chain=(G.buffs.chain||0)+2;}},
  {ico:'❄️', name:'寒霜新星', desc:'爽点：每 6 秒自动爆一圈寒霜新星，冻慢并打伤贴身的怪，不用按键', apply(){G.buffs.nova=1; G.novaT=2;}},
  {ico:'☄️', name:'陨星召唤', desc:'爽点：每 9 秒一颗陨星自动砸向离你最近的怪堆，范围大伤害', apply(){G.buffs.meteor=1; G.meteorT=3;}},
  {ico:'🔀', name:'三重分裂', desc:'爽点：远程武器每次多射 1 发，弹幕直接厚一层', apply(){G.buffs.split=(G.buffs.split||0)+1;}},
  {ico:'🩸', name:'嗜血狂怒', desc:'爽点：击杀 30% 概率回 1 点血，全部伤害再 +10%，越杀越勇', apply(){G.buffs.vamp+=0.30; G.buffs.dmg*=1.1;}},
  {ico:'🎯', name:'弱点洞悉', desc:'爽点：暴击率 +20%，暴击伤害从 2 倍涨到 2.6 倍，金色数字满天飞', apply(){G.buffs.crit+=0.20; G.buffs.critMul=2.6;}},
  {ico:'🌵', name:'荆棘反甲', desc:'爽点：贴身的怪每秒被荆棘扎伤 7 点，近战怪自己撞上来送命', apply(){G.buffs.thornDps=7;}},
  {ico:'🔋', name:'能量涌泉', desc:'爽点：能量上限 +80、回复 +80%、击杀回 4 点能量，法杖可以不断档连射', apply(){P.maxen+=80; P.energy+=80; G.buffs.enRegen+=0.8; G.buffs.killEn=(G.buffs.killEn||0)+4;}},
  {ico:'🌪', name:'疾风影步', desc:'爽点：移速 +10%，翻滚冷却大减，翻滚后接攻击的加成窗口更长', apply(){G.buffs.speed*=1.1; G.buffs.rollPower=(G.buffs.rollPower||0)+1;}},
  {ico:'🔥', name:'凤凰之心', desc:'爽点：生命上限 +3 并回复 3 点，还多一次倒下自动复活的机会', apply(){P.maxhp+=3; P.hp=Math.min(P.maxhp,P.hp+3); G.revive=(G.revive||0)+1;}},
  {ico:'🏹', name:'疾风连射', desc:'爽点：射速 +22%，子弹嗖嗖地停不下来', apply(){G.buffs.rate*=0.82;}}
];
SKILLS.forEach((s,i)=>{ s.id='sk'+i; });
const THEMES=[
  {name:'1', floor:'#57683e', floor2:'#4d5f36', wall:'#453a30', wallTop:'#63543f', grid:'rgba(0,0,0,.14)', deco:'#5d7346'},
  {name:'2', floor:'#4a5f80', floor2:'#425574', wall:'#3e342a', wallTop:'#5a4c3a', grid:'rgba(0,0,0,.14)', deco:'#4f6a94'},
  {name:'3', floor:'#4a3436', floor2:'#422e30', wall:'#3a3230', wallTop:'#554845', grid:'rgba(0,0,0,.16)', deco:'#6e3b32'},
  {name:'4', floor:'#3c3550', floor2:'#352e47', wall:'#2f2a33', wallTop:'#453e52', grid:'rgba(0,0,0,.16)', deco:'#544a78'},
  {name:'5', floor:'#2e2a3a', floor2:'#282433', wall:'#1f1c26', wallTop:'#383144', grid:'rgba(0,0,0,.2)', deco:'#4a3560'},
  {name:'6', floor:'#4a4030', floor2:'#423a2b', wall:'#5d4a33', wallTop:'#7a6244', grid:'rgba(0,0,0,.15)', deco:'#6e5a38'},
  {name:'7', floor:'#37423c', floor2:'#303b34', wall:'#46523f', wallTop:'#5f7052', grid:'rgba(0,0,0,.15)', deco:'#3f5a48'},
  {name:'8', floor:'#3a4a55', floor2:'#32424c', wall:'#2c3844', wallTop:'#43586a', grid:'rgba(0,0,0,.17)', deco:'#4a6a80'},
  {name:'9', floor:'#503038', floor2:'#472a32', wall:'#40222c', wallTop:'#5c3442', grid:'rgba(0,0,0,.18)', deco:'#70384a'},
  {name:'10', floor:'#2e2a3a', floor2:'#282433', wall:'#1f1c26', wallTop:'#383144', grid:'rgba(0,0,0,.2)', deco:'#4a3560'}
];
const FLOOR_NAMES=['废弃监牢','亡者墓穴','诅咒修道院','铁链刑廊','深渊熔炉','瘟疫墓园','永冻王座','血月祭坛','虚空裂隙','深渊王庭'];
const TOTAL_FLOORS=10, ROOMS_PER_FLOOR=6, CHECKPOINT_FLOOR=5;
/* 局外成长（工坊）：金币存进金库，强化对之后每一局生效；金库、已购强化与第 5 层检查点持久化到 localStorage */
const PERSIST_KEY=TavernSave.key;
function defaultMeta(){ return {bank:0,total:0,runs:0,lv:{hp:0,en:0,spd:0,dmg:0},mats:{iron:0,dust:0,scale:0},forged:[],startWeapon:null,best:1,won:false,tdBest:0,seen:[],ach:[],totalKills:0,bossKills:0,board:[],daily:null,weekly:null,mainClaimed:[],freeSpin:0,rest:0,keepsake:null,trial:null,title:'',skin:false,skinUnlock:false,gems:0,mirror:{hp:0,dmg:0,roll:0,revive:0,luck:0},forms:{},diff:'normal',guideDone:false}; }
let META=defaultMeta();
let CHECKPOINT=null;
function savePersist(){
  try{ TavernSave.storage().setItem(PERSIST_KEY, JSON.stringify({meta:META, checkpoint:CHECKPOINT})); }catch(e){}
}
function loadPersist(){
  try{
    const raw=TavernSave.storage().getItem(PERSIST_KEY);
    if(!raw) return;
    const data=TavernSave.inspect(raw);
    if(data&&data.meta){
      const m=data.meta, d=defaultMeta();
      META.bank=Math.max(0, Math.floor(+m.bank)||0);
      META.total=Math.max(0, Math.floor(+m.total)||0);
      META.runs=Math.max(0, Math.floor(+m.runs)||0);
      if(m.lv) ['hp','en','spd','dmg'].forEach(k=>{ META.lv[k]=clamp(Math.floor(+m.lv[k])||0, 0, 99); });
      if(m.mats) ['iron','dust','scale'].forEach(k=>{ META.mats[k]=Math.max(0, Math.floor(+m.mats[k])||0); });
      if(Array.isArray(m.forged)) META.forged=m.forged.filter(x=>typeof x==='string');
      if(typeof m.startWeapon==='string'&&META.forged.includes(m.startWeapon)) META.startWeapon=m.startWeapon;
      META.best=clamp(Math.floor(+m.best)||1, 1, TOTAL_FLOORS);
      META.won=!!m.won;
      META.tdBest=Math.max(0, Math.floor(+m.tdBest)||0);
      if(Array.isArray(m.seen)) META.seen=m.seen.filter(x=>typeof x==='string');
      if(Array.isArray(m.ach)) META.ach=m.ach.filter(x=>typeof x==='string');
      META.totalKills=Math.max(0, Math.floor(+m.totalKills)||0);
      META.bossKills=Math.max(0, Math.floor(+m.bossKills)||0);
      if(Array.isArray(m.board)) META.board=m.board.filter(b=>b&&typeof b.score==='number').slice(0,8);
      if(m.daily&&typeof m.daily==='object'&&typeof m.daily.date==='string') META.daily={date:m.daily.date,prog:(m.daily.prog&&typeof m.daily.prog==='object')?m.daily.prog:{},claimed:Array.isArray(m.daily.claimed)?m.daily.claimed:[],bonus:!!m.daily.bonus};
      if(m.weekly&&typeof m.weekly==='object'&&typeof m.weekly.week==='string') META.weekly={week:m.weekly.week,prog:(m.weekly.prog&&typeof m.weekly.prog==='object')?m.weekly.prog:{},claimed:Array.isArray(m.weekly.claimed)?m.weekly.claimed.filter(x=>typeof x==='string'):[],bountyClaimed:!!m.weekly.bountyClaimed};
      if(Array.isArray(m.mainClaimed)) META.mainClaimed=m.mainClaimed.filter(x=>typeof x==='string');
      META.freeSpin=Math.max(0,Math.floor(+m.freeSpin)||0);
      META.rest=m.rest?1:0;
      if(m.keepsake&&typeof m.keepsake==='object') META.keepsake=m.keepsake;
      if(typeof m.trial==='string') META.trial=m.trial;
      if(typeof m.title==='string') META.title=m.title;
      META.skin=!!m.skin; META.skinUnlock=!!m.skinUnlock;
      META.gems=Math.max(0, Math.floor(+m.gems)||0);
      if(m.mirror&&typeof m.mirror==='object') ['hp','dmg','roll','revive','luck'].forEach(k=>{ META.mirror[k]=clamp(Math.floor(+m.mirror[k])||0,0,99); });
      if(m.forms&&typeof m.forms==='object') Object.keys(m.forms).forEach(k=>{ if(m.forms[k]) META.forms[k]=1; });
      if(['easy','normal','hard'].includes(m.diff)) META.diff=m.diff;
      META.guideDone=!!m.guideDone;
    }
    if(data&&data.checkpoint&&typeof data.checkpoint==='object'&&typeof data.checkpoint.floor==='number'&&data.checkpoint.weapon&&data.checkpoint.buffs){
      CHECKPOINT=data.checkpoint;
      /* 旧存档的检查点只有旧顺序的 heroIdx（骑士/盗贼/法师/游侠/驭兽师）：换算成角色 id，老存档继续用原来的角色 */
      if(!CHECKPOINT.heroId&&typeof CHECKPOINT.heroIdx==='number'){
        const OLD_ORDER=['knight','assassin','mage','ranger','beast'];
        CHECKPOINT.heroId=OLD_ORDER[CHECKPOINT.heroIdx]||'knight';
      }
    }
  }catch(e){}
}
loadPersist();
const SHOP=[
  {key:'hp', ico:'❤️', name:'生命精华', per:'最大生命 +1', cost:60, max:3},
  {key:'en', ico:'⚡', name:'能量核心', per:'最大能量 +25', cost:50, max:4},
  {key:'spd', ico:'👢', name:'疾行之靴', per:'移动速度 +4%', cost:70, max:3},
  {key:'dmg', ico:'🔥', name:'锋利附魔', per:'全部伤害 +5%', cost:70, max:4}
];
let renderQuality='high';
try {
  const storedQuality=TavernSave.storage().getItem('dark-tavern-quality');
  if(['low','medium','high'].includes(storedQuality)) renderQuality=storedQuality;
} catch {}
let storedAutoFire=false;
try { storedAutoFire=TavernSave.storage().getItem('dark-tavern-attack-mode')==='auto'; } catch {}
let SETTINGS={autoFire:storedAutoFire, light:renderQuality!=='low', grain:renderQuality==='high', aimAssist:false, quality:renderQuality};
/* ================= 圣镜式局外成长（魔晶）：5 项 · 每项 2~5 级 · 价格递增 25→45→… =================
   金币=局内货币（结算进金库买补给）；魔晶=局外货币（精英 +1 / Boss +5~8 / 过层 +2，死亡保留，只花在圣镜与武器形态上） */
const MIRROR=[
  {key:'hp', ico:'🩸', name:'冥血体魄', per:'最大生命 +2 / 级', max:5, costs:[25,45,70,100,140]},
  {key:'dmg', ico:'🔥', name:'烈焰神威', per:'全部伤害 +12% / 级', max:5, costs:[25,45,70,100,140]},
  {key:'roll', ico:'🌀', name:'无上闪避', per:'翻滚后可立刻再翻 1 次 / 级（连翻）', max:2, costs:[40,90]},
  {key:'revive', ico:'🛡', name:'死里逃生', per:'每局抵消 1 次致命伤害并半血站起 / 级', max:3, costs:[90,160,260]},
  {key:'luck', ico:'👑', name:'众神之傲', per:'宝箱高稀有概率提升 · 开局金币 +30 / 级', max:4, costs:[30,60,100,150]}
];
/* ================= 武器双形态：8 把主力武器各有形态 II，改一条核心机制而不是只加数值 ================= */
const FORMS={
  '破旧短弩':{form:'连珠形态', cost:60, desc:'每次开火连发 3 箭成串（单箭伤害降低），弹幕密度翻倍', apply(w){ w.pellets=3; w.dmg=Math.max(2,Math.round(w.dmg*0.55)); w.spread=0.07; }},
  '铁卫长剑':{form:'剑气形态', cost:60, desc:'每次挥砍额外放出一道剑气远程补刀，近战也有远程手段', apply(w){ w.swordWave=1; }},
  '连珠手弩':{form:'追猎形态', cost:80, desc:'箭矢带追踪：拐着弯咬住最近的敌人', apply(w){ w.homing=0.13; }},
  '寒冰法杖':{form:'极寒形态', cost:80, desc:'命中 30% 触发寒霜爆裂：冻慢并打伤目标周围的怪', apply(w){ w.frostBurst=1; }},
  '猎龙巨弩':{form:'索命形态', cost:120, desc:'重箭给目标挂索命印记（4 秒）：你的追踪弹优先咬印记目标', apply(w){ w.mark=4; }},
  '雷电战锤':{form:'雷暴形态', cost:120, desc:'闪电链再多跳 2 个目标，怪越密电得越狠', apply(w){ w.chain=(w.chain||0)+2; }},
  '奥术秘杖':{form:'双生形态', cost:140, desc:'每次施法双发法球（单发伤害略降），覆盖翻倍', apply(w){ w.pellets=2; w.dmg=Math.round(w.dmg*0.75); w.spread=0.09; }},
  '群星法杖':{form:'星陨形态', cost:160, desc:'法球自带索命印记：命中挂印记，追踪弹优先咬印记目标', apply(w){ w.mark=4; }}
};
function applyWeaponForm(w){
  if(!w||w.form) return w;
  const f=FORMS[w.name];
  if(f&&META.forms&&META.forms[w.name]){ f.apply(w); w.form=2; w.formName=f.form; }
  return w;
}
/* ================= 难度：休闲 / 标准 / 挑战（营地可选，影响怪的血与打你的疼法） ================= */
const DIFFS={ easy:{ehp:0.8, edmg:0.7, gemMul:1, label:'休闲'}, normal:{ehp:1, edmg:1, gemMul:1, label:'标准'}, hard:{ehp:1.3, edmg:1.25, gemMul:1.5, label:'挑战'} };
function DIFF(){ return DIFFS[META.diff]||DIFFS.normal; }
/* ================= 连斩评级：C(8+) +10%/+6% · A(25+) +26%/+18% · SSS(50+) +45%/+30%，断连 2 秒清零 ================= */
function comboTier(){
  const c=(G&&G.combo)||0;
  if(c>=50) return {rank:'SSS', cls:'sss', atk:0.45, spd:0.30};
  if(c>=25) return {rank:'A', cls:'a', atk:0.26, spd:0.18};
  if(c>=8) return {rank:'C', cls:'', atk:0.10, spd:0.06};
  return null;
}
function comboAtkMul(){ const t=comboTier(); return t?1+t.atk:1; }
function comboSpdMul(){ const t=comboTier(); return t?1+t.spd:1; }
let _cbCache='';
function updateComboUI(){
  const el=document.getElementById('comboBadge'); if(!el) return;
  const tier=(G&&(G.state==='play'))?comboTier():null;
  const key=tier?(tier.rank+'|'+G.combo+'|'+Math.round(G.comboT*20)):'off';
  if(key===_cbCache) return; _cbCache=key;
  if(!tier){ el.classList.remove('on'); return; }
  el.className='on '+tier.cls;
  document.getElementById('cbRank').textContent=tier.rank;
  document.getElementById('cbNum').textContent=G.combo+' 连斩';
  document.getElementById('cbBonus').textContent='攻速 +'+Math.round(tier.atk*100)+'% · 移速 +'+Math.round(tier.spd*100)+'%';
  const f=document.getElementById('cbFill'); if(f) f.style.transform='scaleX('+clamp(G.comboT/2,0,1)+')';
}
function drawComboGlow(){
  const tier=comboTier(); if(!tier||tier.rank==='C') return;
  const a=tier.rank==='SSS'?(0.10+0.05*Math.sin(performance.now()/160)):0.05;
  const g=ctx.createRadialGradient(VW/2,VH/2,Math.min(VW,VH)*0.34,VW/2,VH/2,Math.max(VW,VH)*0.72);
  g.addColorStop(0,'rgba(245,197,66,0)'); g.addColorStop(1,'rgba(245,197,66,'+a+')');
  ctx.fillStyle=g; ctx.fillRect(0,0,VW,VH);
}
/* 处决横幅：架势打满时弹出（不冻结全场，演出归演出） */
let _execTimer=null;
function showExecBanner(name){
  const b=document.getElementById('execBanner'), n=document.getElementById('execName');
  if(!b||!n) return;
  n.textContent='⚔ 处决 · '+(name||'强敌');
  b.classList.remove('on'); void b.offsetWidth; b.classList.add('on');
  clearTimeout(_execTimer); _execTimer=setTimeout(()=>b.classList.remove('on'),950);
}
/* 命中音调：连击越高越亮，离得越远越闷，怪血越少越尖——耳朵能听出战况 */
function hitPitch(e){
  let p=comboPitch();
  if(e&&P){ const d=Math.hypot(e.x-P.x,e.y-P.y); p*=clamp(1.12-d/1100,0.78,1.12); if(e.maxhp&&e.hp/e.maxhp<0.3) p*=1.1; }
  return p;
}
/* 摇杆响应曲线：推 30% 就有约一半速度，推满才是满速——不再推满才挪得动 */
function stickVec(){
  const x=stickL.dx, y=stickL.dy, m=Math.hypot(x,y);
  if(m<0.06) return {x:0,y:0};
  const mag=Math.min(1, 0.34+0.66*m);
  return {x:x/m*mag, y:y/m*mag};
}
/* 敌群行为（借鉴鱼群思路，原创实现）：同类小怪互相靠拢成群、彼此保持间距、整体朝目标涌；
   被子弹打中或玩家翻滚冲过时 scatterT 拉满，群体瞬间散开，缓过来再重新聚拢 */
const flockGrid=TavernGrid();
const missileGrid=TavernGrid();
function flockForce(e){
  if(!G||!G.enemies) return {x:0,y:0};
  let cx=0, cy=0, n=0, sx=0, sy=0;
  for(const o of flockGrid.near(e.x,e.y,125)){
    if(o===e||o.dead) continue;
    const dx=o.x-e.x, dy=o.y-e.y, d2=dx*dx+dy*dy;
    if(d2<95*95){ cx+=o.x; cy+=o.y; n++; if(d2<36*36&&d2>0.01){ const d=Math.sqrt(d2); sx-=dx/d*(36-d)*0.09; sy-=dy/d*(36-d)*0.09; } }
  }
  if(!n) return {x:sx,y:sy};
  cx=cx/n-e.x; cy=cy/n-e.y;
  const cl=Math.hypot(cx,cy)||1;
  const scatter=(e.scatterT||0)>0?1:0;
  const coh=scatter?-0.55:0.34;
  return {x:cx/cl*coh+sx*(scatter?2.1:1), y:cy/cl*coh+sy*(scatter?2.1:1)};
}
/* ================= 武器工坊：材料 + 合成配方（与冒险者工坊分开） ================= */
const MATS=[
  {id:'iron', name:'碎铁', ico:'⛓', color:'#b8c4cc'},
  {id:'dust', name:'魔尘', ico:'✦', color:'#c39bff'},
  {id:'scale', name:'龙鳞', ico:'🐉', color:'#57d977'}
];
function forgeWeapon(template){ return JSON.parse(JSON.stringify(template)); }
const FORGE_RECIPES=[
  {id:'f_sword', name:'熔火铁卫剑', from:'铁卫长剑 + 烈焰法杖的火芯', cost:{gold:120, iron:6, dust:2},
   weapon:{name:'熔火铁卫剑', dmg:15, rate:0.36, spd:0, cost:0, pellets:1, spread:0, color:'#ff8a5c', type:'melee', rar:2, len:26, arc:2.0, burn:1.6, icon:'sword', trait:'挥砍 · 燃烧 · 击退', knock:9}},
  {id:'f_crossbow', name:'蜂巢连珠弩', from:'连珠手弩 + 蜂巢散射弩的机括', cost:{gold:180, iron:9, dust:3},
   weapon:{name:'蜂巢连珠弩', dmg:4, rate:0.16, spd:560, cost:2, pellets:3, spread:0.22, color:'#ffb84d', type:'bow', rar:2, len:17, icon:'scatterbow', trait:'三发散射 · 连射'}},
  {id:'f_hammer', name:'雷霆战锤·改', from:'雷电战锤 + 雷芯重铸', cost:{gold:240, iron:10, dust:5},
   weapon:{name:'雷霆战锤·改', dmg:23, rate:0.58, spd:0, cost:2, pellets:1, spread:0, color:'#ffe066', type:'melee', rar:3, len:30, arc:2.4, chain:3, icon:'hammer', trait:'挥砍 · 闪电链×3 · 击退', knock:12}},
  {id:'f_dragonbow', name:'猎龙巨弩·改', from:'猎龙巨弩 + 龙鳞弩臂', cost:{gold:300, iron:8, dust:3, scale:2},
   weapon:{name:'猎龙巨弩·改', dmg:36, rate:1.0, spd:940, cost:4, pellets:1, spread:0, color:'#ff5d7a', type:'bow', rar:3, len:24, pierce:99, icon:'dragonbow', trait:'贯穿全体 · 强击退', knock:16}},
  {id:'f_arcanestaff', name:'奥术秘杖·改', from:'奥术秘杖 + 魔尘灌注', cost:{gold:340, dust:11, scale:2},
   weapon:{name:'奥术秘杖·改', dmg:15, rate:0.13, spd:860, cost:3, pellets:1, spread:0.01, color:'#6bf2ff', type:'staff', rar:4, len:22, pierce:99, icon:'arcanestaff', phase:true, trait:'穿墙 · 贯穿 · 极速'}},
  {id:'f_starstaff', name:'群星龙息杖', from:'群星法杖 + 龙息法杖 + 龙鳞杖芯', cost:{gold:460, dust:14, scale:5},
   weapon:{name:'群星龙息杖', dmg:11, rate:0.17, spd:680, cost:2, pellets:3, spread:0.16, color:'#f5c542', type:'staff', rar:4, len:21, homing:0.09, icon:'starstaff', phase:true, trait:'穿墙 · 三发追踪'}},
  {id:'f_axe', name:'熔火裂地斧', from:'裂地战斧 + 熔火斧刃', cost:{gold:220, iron:10, dust:3},
   weapon:{name:'熔火裂地斧', dmg:19, rate:0.5, spd:0, cost:0, pellets:1, spread:0, color:'#ff8a5c', type:'melee', rar:3, len:26, arc:2.3, burn:1.8, icon:'axe', trait:'重劈 · 燃烧 · 强击退', knock:14}},
  {id:'f_dagger', name:'影牙毒匕', from:'影牙匕首 + 瘟疫弯刀的毒囊', cost:{gold:200, iron:6, dust:6},
   weapon:{name:'影牙毒匕', dmg:9, rate:0.16, spd:0, cost:0, pellets:1, spread:0, color:'#7fe8a8', type:'melee', rar:3, len:16, arc:1.4, poison:3, crit:0.3, icon:'dagger', trait:'极速连刺 · 中毒 · 高暴击'}},
  {id:'f_spear', name:'银翼龙枪', from:'银翼长枪 + 龙鳞枪尖', cost:{gold:320, iron:9, dust:4, scale:3},
   weapon:{name:'银翼龙枪', dmg:19, rate:0.4, spd:0, cost:0, pellets:1, spread:0, color:'#cfe8ff', type:'melee', rar:3, len:40, arc:1.0, icon:'spear', trait:'超长直刺 · 击退', knock:9}},
  {id:'f_moonwheel', name:'樱月双轮刃', from:'樱吹雪轮刃 + 月轮回旋刃', cost:{gold:300, iron:8, dust:7},
   weapon:{name:'樱月双轮刃', dmg:7, rate:0.55, spd:560, cost:4, pellets:2, spread:0.2, color:'#ffb7dd', type:'bow', rar:3, len:16, icon:'moonwheel', bounce:2, trait:'双轮齐飞 · 撞墙弹射 ×2'}},
  {id:'f_tome', name:'雷霆虚空魔典', from:'雷霆魔典 + 虚空魔典残页', cost:{gold:420, dust:13, scale:3},
   weapon:{name:'雷霆虚空魔典', dmg:14, rate:0.26, spd:660, cost:3, pellets:1, spread:0.01, color:'#c39bff', type:'staff', rar:4, len:21, icon:'voidtome', phase:true, chain:3, homing:0.05, trait:'穿墙 · 闪电链 ×3 · 微追踪'}},
  {id:'f_phoenix', name:'凤凰龙息杖', from:'凤凰羽杖 + 龙息法杖 + 龙鳞杖芯', cost:{gold:520, dust:12, scale:6},
   weapon:{name:'凤凰龙息杖', dmg:12, rate:0.18, spd:640, cost:2, pellets:2, spread:0.09, color:'#ff9a3d', type:'staff', rar:4, len:21, icon:'phoenixstaff', phase:true, burn:3, trait:'穿墙 · 双发燃烧 · 极速'}}
];
function recipeCostText(r){
  const parts=['金币 '+r.cost.gold];
  MATS.forEach(m=>{ if(r.cost[m.id]) parts.push(m.name+' ×'+r.cost[m.id]); });
  return parts.join(' · ');
}
function canAffordRecipe(r){
  if(META.bank<r.cost.gold) return false;
  return MATS.every(m=>!r.cost[m.id]||META.mats[m.id]>=r.cost[m.id]);
}
function refreshCheckpointUI(){
  const has=!!CHECKPOINT;
  const menuBtn=document.getElementById('btnCheckpointMenu');
  if(menuBtn) menuBtn.style.display=has?'block':'none';
  const endBtn=document.getElementById('btnCheckpoint');
  if(endBtn && G && G.state==='play') { /* end screen controls its own visibility in endGame */ }
  else if(endBtn && (!G || G.state!=='play')) { /* leave endGame logic to decide when shown */ }
}

/* ================= 游戏状态 ================= */
const TILE=34;
let G=null, P=null;
let cam={x:0,y:0,shake:0};
let keys={}, mouse={x:0,y:0,down:false};
let stickL={active:false,dx:0,dy:0,id:null}, stickR={active:false,dx:0,dy:0,id:null};
let lastTime=0, running=false, paused=false;
/* 营地据点状态：inLobby 为真时主画布渲染营地而非地牢 */
var inLobby=true;
var LOB=null;

function heroLocked(h){ return h.locked && !META.ach.includes(h.locked); }
function newGame(heroIdx){
  if(heroLocked(HEROES[heroIdx])) heroIdx=0;
  const h=HEROES[heroIdx];
  P={ x:0,y:0,r:13, hero:h, hp:h.hp, maxhp:h.hp, armor:h.armor, maxar:h.armor,
      energy:h.energy, maxen:h.energy, speed:h.speed, face:0, fireCd:0, skillCd:0,
      hurtT:0, armorDelay:0, invuln:0, stealth:0, dual:0, rollT:0, rollDx:0, rollDy:0,
      rollCd:0, rollDur:0.3, rollBonusT:0, atkStage:0, atkStageT:0, shieldT:0, backstabT:0, circle:null, inCircle:false, hurtLean:0, idleT:0, deadAnim:0,
      weapon:JSON.parse(JSON.stringify(WEAPONS[0])), backup:null, swingT:0, swingDir:1, walkT:0, recoil:0, webT:0 };
  G={ floor:1, coins:0, kills:0, coinTotal:0, time:0, state:'play',
      bullets:[], ebullets:[], enemies:[], allies:[], pickups:[], drops:[], chests:[], parts:[], texts:[], slashes:[], rings:[], decals:[], hitmarks:[], landmarks:[],
      buffs:{crit:0.1, vamp:0, pierce:0, enRegen:1, speed:1, dmg:1, coin:1, frost:0, rate:1, luck:0, split:0, reflect:0, killEn:0, chain:0, splash:0, nova:0, meteor:0, thornDps:0, critMul:2, rollPower:0},
      buffTaken:{}, skillTaken:{}, learnedSkills:[], offerMode:'buff', novaT:6, meteorT:9, fogs:[], dying:false, revive:0, objective:null, introT:0, aiming:false,
      combo:0, comboT:0, ambT:0, gemsEarned:0, execT:0, execBoss:null, execZoom:1, guideStep:(META.guideDone?99:0), guideT:0,
      map:null, rooms:[], portal:null, boss:null, buffChoices:[], startedAt:performance.now(), hitstop:0, banked:false, rerolled:false };
  // 工坊局外成长
  P.maxhp+=META.lv.hp; P.hp=P.maxhp;
  P.maxen+=META.lv.en*25; P.energy=P.maxen;
  P.speed*=1+0.04*META.lv.spd;
  G.buffs.dmg*=1+0.05*META.lv.dmg;
  /* 圣镜局外成长（魔晶）：生命 +2/级 · 伤害 +12%/级 · 死里逃生次数 · 众神之傲（幸运+开局金币） */
  P.maxhp+=(META.mirror.hp||0)*2; P.hp=P.maxhp;
  G.buffs.dmg*=1+0.12*(META.mirror.dmg||0);
  G.buffs.luck+=(META.mirror.luck||0)*0.6;
  G.mirrorRevive=META.mirror.revive||0;
  if(META.mirror.luck){ G.coins+=30*META.mirror.luck; G.coinTotal+=30*META.mirror.luck; }
  // 武器工坊：设为开局武器的合成武器直接带进地牢
  if(META.startWeapon){ const rec=FORGE_RECIPES.find(r=>r.id===META.startWeapon); if(rec) P.weapon=forgeWeapon(rec.weapon); }
  if(DAILY_RUN){ const dm=dailyMod(); if(dm.id==='gold')G.buffs.coin*=1.5; else if(dm.id==='vamp')G.buffs.vamp+=0.2; else if(dm.id==='power')G.buffs.dmg*=1.15; else if(dm.id==='haste')G.buffs.speed*=1.1; const dw=dailyWeapon(); if(dw) P.weapon=JSON.parse(JSON.stringify(dw)); }
  /* 篝火休整增益（营地篝火休整区）：只生效一局 */
  if(META.rest){ META.rest=0; P.maxhp+=2; P.hp=P.maxhp; P.maxen+=60; P.energy=P.maxen; savePersist(); setTimeout(()=>showToast('🔥 休整充足：本局生命 +2 · 能量 +60'),600); }
  /* 训练假人试用武器（营地篝火区选的）：只生效一局 */
  if(!DAILY_RUN && META.trial){ const tw=WEAPONS.find(w=>w.name===META.trial); META.trial=null; savePersist(); if(tw){ P.weapon=JSON.parse(JSON.stringify(tw)); setTimeout(()=>showToast('🎯 试用武器：'+tw.name+'（本局）'),700); } }
  /* 死亡保留（上一局倒下时留下的）：保留的一把武器 / 一个天赋带进本局，只生效一次 */
  if(META.keepsake){ const ks=META.keepsake; META.keepsake=null; savePersist();
    if(ks.type==='weapon'&&ks.weapon){ P.weapon=JSON.parse(JSON.stringify(ks.weapon)); setTimeout(()=>showToast('🕯 上一局保留的武器：'+ks.weapon.name),800); }
    else if(ks.type==='buff'){ const b=BUFFS.find(x=>x.id===ks.id); if(b){ b.apply(); G.buffTaken[b.id]=(G.buffTaken[b.id]||0)+1; setTimeout(()=>showToast('🕯 上一局保留的天赋：'+b.name),800); } } }
  /* 成就永久天赋奖励：深入地牢→移速 +5%，武器收藏家→暴击 +5% */
  if(META.ach.includes('f5')) G.buffs.speed*=1.05;
  if(META.ach.includes('dex15')) G.buffs.crit+=0.05;
  applyWeaponForm(P.weapon); /* 开局武器若已解锁形态 II，自动以形态 II 出战 */
  seenWeapon(P.weapon.name);
  genFloor();
  updateHUD(); updateBuffBar();
}

function rollWeapon(minRar){
  const luck=G?G.buffs.luck:0;
  const floor=G?G.floor:1;
  const tier=w=>w.minFloor||[1,1,3,5,8][w.rar]||1;
  let pool=WEAPONS.filter(w=>w.rar>0&&tier(w)<=floor&&(!w.achLock||META.ach.includes(w.achLock)));
  if(!pool.length) pool=WEAPONS.filter(w=>w.rar>0);
  /* 改变玩法的三把（回旋刃 / 穿界法杖 / 唤灵魔典）权重只有普通武器的 1/4，爆率低才有惊喜 */
  const wpool=[]; pool.forEach(w=>{ const n=w.special?1:4; for(let i=0;i<n;i++) wpool.push(w); });
  let w=pick(wpool);
  if(luck>0 && Math.random()<0.45) { const hi=pool.filter(x=>x.rar>=3); if(hi.length) w=pick(hi); }
  if(minRar && w.rar<minRar) { const hi=pool.filter(x=>x.rar>=minRar); if(hi.length) w=pick(hi); }
  return TavernInventory.imbue(applyWeaponForm(JSON.parse(JSON.stringify(w))));
}

/* ================= 地图生成 ================= */
function genFloor(){
  const W=54,H=40;
  const tiles=new Uint8Array(W*H).fill(1);
  const rooms=[]; let tries=0;
  const want=ROOMS_PER_FLOOR;
  while(rooms.length<want && tries<900){
    tries++;
    const w=irnd(8,13), h=irnd(7,11), x=irnd(2,W-w-2), y=irnd(2,H-h-2);
    const r={x,y,w,h,cx:x+(w>>1),cy:y+(h>>1),id:rooms.length,cleared:false,visited:false};
    if(rooms.some(o=>x<o.x+o.w+2&&x+w+2>o.x&&y<o.y+o.h+2&&y+h+2>o.y)) continue;
    rooms.push(r);
  }
  rooms.forEach(r=>{ for(let y=r.y;y<r.y+r.h;y++) for(let x=r.x;x<r.x+r.w;x++) tiles[y*W+x]=0; });
  // 走廊：按顺序连中心 + 额外一条环路；挖 2×2 宽（横竖都至少 2 格，不再卡墙缝），
  // 并记下哪些地面是走廊（corr），渲染时给路面单独提亮，和墙体拉开区别
  const centers=rooms.map(r=>({x:r.cx,y:r.cy}));
  const links=[]; for(let i=1;i<centers.length;i++) links.push([i-1,i]);
  if(centers.length>3) links.push([centers.length-1,1]);
  const corr=new Set();
  links.forEach(([a,b])=>{
    let {x:x1,y:y1}=centers[a]; const {x:x2,y:y2}=centers[b];
    const carve=(x,y)=>{
      for(let dy=0;dy<2;dy++) for(let dx=0;dx<2;dx++){
        const xx=x+dx, yy=y+dy; if(xx<1||yy<1||xx>=W-1||yy>=H-1) continue;
        const idx=yy*W+xx; if(tiles[idx]===1) corr.add(idx); tiles[idx]=0;
      }
    };
    while(x1!==x2){ carve(x1,y1); x1+=Math.sign(x2-x1); }
    while(y1!==y2){ carve(x1,y1); y1+=Math.sign(y2-y1); }
    carve(x1,y1);
  });
  // 装饰物（障碍摆件，不挡子弹只挡路的矮箱子用 tile 3 表示装饰地面）
  const decos=[];
  rooms.forEach(r=>{
    const n=irnd(1,3);
    for(let i=0;i<n;i++) decos.push({x:(r.x+rnd(0.5,r.w-0.5))*TILE, y:(r.y+rnd(0.5,r.h-0.5))*TILE, k:irnd(0,3)});
  });
  // 可破坏障碍：tile=2（碎石堆/木箱/破裂石柱），挡路挡弹但可打碎，碎后变地面并可能掉落
  const tileHp=new Uint8Array(W*H);
  let placedD=0, guardD=0;
  while(placedD<22 && guardD<300){
    guardD++;
    const r=pick(rooms); if(r.id===0) continue;
    const tx=irnd(r.x+1,r.x+r.w-2), ty=irnd(r.y+1,r.y+r.h-2);
    if(tiles[ty*W+tx]!==0) continue;
    if(Math.abs(tx-r.cx)<=0&&Math.abs(ty-r.cy)<=0) continue;
    tiles[ty*W+tx]=2; tileHp[ty*W+tx]=3; placedD++;
  }
  G.map={W,H,tiles,tileHp,corr,links}; G.rooms=rooms; G.decos=decos; G.threats=[]; G.bossCast=null; P.freezeT=0;
  G.bullets=[];G.ebullets=[];G.enemies=[];G.pickups=[];G.drops=[];G.chests=[];G.parts=[];G.texts=[];G.slashes=[];G.rings=[];G.decals=[];G.hitmarks=[];
  if(!G.allies) G.allies=[];
  G.boss=null;
  /* 每层标志性元素：一眼认出在哪一层（藤蔓 / 冰晶 / 水洼 / 暗影火盆 / 金柱 / 岩浆裂缝 / 霜墓 / 血坛 / 虚空裂口 / 王座骨堆） */
  G.landmarks=[];
  { const lk=['vine','ice','water','shadow','gold','lava','frost','blood','void','bone'][G.floor-1]||'vine';
    rooms.forEach(r=>{ const n=irnd(2,3); for(let i=0;i<n;i++) G.landmarks.push({kind:lk, x:(r.x+rnd(1,r.w-1))*TILE, y:(r.y+rnd(1,r.h-1))*TILE, ph:rnd(0,6.28)}); }); }
  // 玩家出生在第一个房间
  P.x=(rooms[0].cx+0.5)*TILE; P.y=(rooms[0].cy+0.5)*TILE; rooms[0].visited=true; rooms[0].cleared=true;
  // 裂隙在最远的房间
  let far=rooms[1]||rooms[0], fd=-1;
  rooms.forEach(r=>{ const d=(r.cx-rooms[0].cx)**2+(r.cy-rooms[0].cy)**2; if(d>fd){fd=d;far=r;} });
  G.portal={x:(far.cx+0.5)*TILE, y:(far.cy+0.5)*TILE, room:far.id, t:0};
  G.portalCd=0.8; /* 刚进一层时短暂不触发踩门传送，免得出生/读档瞬间误触 */
  // 敌人与宝箱
  const isBossFloor = G.floor===TOTAL_FLOORS;
  /* 特殊房间：宝箱房 / 商店房（神秘商人）/ 挑战房 / 许愿池 / 隐藏房，按层轮换组合 */
  G.combatSeen=0; G.merchant=null; G.pool=null;
  { const cand=rooms.filter(r=>r.id!==0&&r.id!==far.id);
    const order=['chest','shop','challenge','wish','hidden'];
    cand.forEach((r,i)=>{ let sp=order[(i+G.floor-1)%order.length]; if(sp==='hidden'&&G.floor<2) sp='chest'; r.special=sp; }); }
  rooms.forEach((r,i)=>{
    if(i===0) return;
    if(isBossFloor && r.id===far.id){
      spawnBoss((r.cx+0.5)*TILE,(r.cy+0.5)*TILE);
      spawnEnemy('mage',(r.cx-2)*TILE,(r.cy+2)*TILE,r.id);
      spawnEnemy('skeleton',(r.cx+2.5)*TILE,(r.cy+2)*TILE,r.id);
      return;
    }
    if(MBOSS[G.floor] && r.id===far.id){
      spawnMiniBoss((r.cx+0.5)*TILE,(r.cy+0.5)*TILE,r.id);
      spawnEnemy(pickEnemyKind(),(r.cx-2)*TILE,(r.cy+2)*TILE,r.id);
      spawnEnemy(pickEnemyKind(),(r.cx+2.5)*TILE,(r.cy+2)*TILE,r.id);
      return;
    }
    /* 分布均匀：每个非出生房都保证有怪，不再出现大片空房。
       第 1 层每房 2~4 只（出口房 4 只守门），其余层沿用随层增长；
       出生点按房间横向分段散开，不再扎堆在一个角落。 */
    let n = G.floor===1
      ? (r.id===far.id?3:1+(i%2)) /* 第 1 层缓坡：每房 1~2 只、出口房 3 只，伤害还减半（hurtPlayer） */
      : Math.min(12, irnd(3,5)+Math.floor((G.floor-1)*0.9));
    /* 新手第一局缓冲：第 1 层前两间战斗房只放 1 只怪，各放 1 个血包，第一间再放一把武器先学换武器 */
    if(G.floor===1&&G.combatSeen<2){ n=1; G.combatSeen++; G.pickups.push({kind:'heart',x:(r.cx+0.5)*TILE,y:(r.cy+0.5)*TILE,vx:0,vy:0,t:0}); if(G.combatSeen===1) dropWeapon((r.cx+1.5)*TILE,(r.cy+0.5)*TILE,0); }
    if(r.special==='chest') n=Math.min(n,1);
    if(r.special==='hidden') n=0;
    if(r.special==='challenge') n+=(G.floor===1?1:3);
    for(let k=0;k<n;k++){
      const fx=(k+0.5)/Math.max(1,n);
      const ex=(r.x+1.3+fx*Math.max(1,(r.w-2.6))+rnd(-0.35,0.35))*TILE, ey=(r.y+rnd(1.5,r.h-1.5))*TILE;
      spawnEnemy(pickEnemyKind(), ex, ey, r.id);
    }
    if(r.special==='chest'){ G.chests.push({x:(r.cx-1)*TILE,y:(r.y+r.h-1.2)*TILE,room:r.id,opened:false,t:0},{x:(r.cx+1.5)*TILE,y:(r.y+r.h-1.2)*TILE,room:r.id,opened:false,t:2}); }
    if(r.special==='hidden'){ G.chests.push({x:(r.cx+0.5)*TILE,y:(r.cy+0.5)*TILE,room:r.id,opened:false,t:0}); G.pickups.push({kind:'heart',x:(r.cx-1)*TILE,y:(r.cy+0.5)*TILE,vx:0,vy:0,t:0}); }
    if(r.special==='shop'){ G.merchant={x:(r.cx+0.5)*TILE,y:(r.cy+0.5)*TILE,room:r.id,used:false}; }
    if(r.special==='wish'){ G.pool={x:(r.cx+0.5)*TILE,y:(r.cy+0.5)*TILE,room:r.id,used:false}; }
    if(r.special==='challenge'){ const es=G.enemies.filter(e=>e.room===r.id&&!e.dead); if(es.length){ const e=es[es.length-1]; if(!e.elite){ e.elite=true; e.hp*=2.6; e.maxhp*=2.6; e.r*=1.3; } } }
    if(Math.random()<0.55) G.chests.push({x:(r.cx+0.5)*TILE, y:(r.y+r.h-1.2)*TILE, room:r.id, opened:false, t:rnd(0,6)});
  });
  // 房间里散落少量金币/能量
  setupObjective(far);
  showToast('第 '+G.floor+' / '+TOTAL_FLOORS+' 层 · '+FLOOR_NAMES[G.floor-1]);
}
/* ================= 每层小目标：限时清房 / 守点 30 秒 / 护送灵体 ================= */
function setupObjective(far){
  G.objective=null;
  if(G.floor>=TOTAL_FLOORS) return;
  const cand=G.rooms.filter(r=>r.id!==0&&r.id!==far.id&&G.enemies.some(e=>e.room===r.id&&!e.dead));
  if(!cand.length) return;
  const room=pick(cand);
  const type=['timed','defend','escort'][(G.floor+irnd(0,2))%3];
  if(type==='timed') G.objective={type, room:room.id, t:35, started:false, done:false, label:'⏱ 限时清房'};
  else if(type==='defend') G.objective={type, room:room.id, x:(room.cx+0.5)*TILE, y:(room.cy+0.5)*TILE, prog:0, need:30, spawnT:5, done:false, label:'🛡 守点'};
  else G.objective={type, room:far.id, npc:{x:P.x+30, y:P.y+10, hp:40, maxhp:40}, done:false, label:'👻 护送灵体到出口房'};
  if(G.objective) setTimeout(()=>{ if(G&&G.objective) showToast('✦ 本层小目标：'+objDesc()); },900);
}
function objDesc(){
  const o=G.objective; if(!o) return '';
  if(o.type==='timed') return '限时清房：'+(o.started?Math.max(0,o.t.ceil(o.t))+' 秒内':'走进目标房间开始计时，35 秒内')+'清空标记房间，奖励宝箱';
  if(o.type==='defend') return '守点：站在金色法阵里累计 '+(o.need)+' 秒（已 '+Math.floor(o.prog)+' 秒），怪会不断来扰';
  return '护送：带灵体到出口房，别让它被怪打散（灵体血 '+Math.max(0,Math.ceil(o.npc.hp))+'）';
}
function objReward(){
  const o=G.objective; o.done=true;
  G.coins+=30+G.floor*6; G.coinTotal+=30+G.floor*6;
  dropWeapon(P.x+24,P.y,2);
  G.chests.push({x:P.x-24,y:P.y,room:roomAt(P.x,P.y)>=0?roomAt(P.x,P.y):0,opened:false,t:0});
  showToast('✦ 小目标完成！奖励金币 + 一把稀有武器 + 宝箱'); sfx.level(); updateHUD();
}
function updateObjective(dt){
  const o=G.objective; if(!o||o.done) return;
  const pr=$('objChip');
  if(o.type==='timed'){
    const inRoom=roomAt(P.x,P.y)===o.room;
    if(inRoom&&!o.started) o.started=true;
    if(o.started&&o.t>0){
      o.t-=dt;
      if(G.enemies.every(e=>e.room!==o.room||e.dead)){ objReward(); return; }
      if(o.t<=0){ o.done=true; showToast('⏱ 限时清房超时，小目标失败（不影响通关）'); }
    }
  } else if(o.type==='defend'){
    if(Math.hypot(P.x-o.x,P.y-o.y)<62){
      o.prog+=dt;
      o.spawnT-=dt;
      if(o.spawnT<=0&&o.prog<o.need){ o.spawnT=6; const e=spawnEnemy(pickEnemyKind(),o.x+rnd(-90,90),o.y+rnd(-90,90),o.room); e.active=true; e.roomActive=true; }
      if(o.prog>=o.need){ objReward(); return; }
    }
  } else if(o.type==='escort'){
    const n=o.npc;
    const d=Math.hypot(P.x-n.x,P.y-n.y);
    if(d>34){ const a=Math.atan2(P.y-n.y,P.x-n.x); n.x+=Math.cos(a)*Math.min(d-26,190*dt*3)*dt*0+Math.cos(a)*190*dt*(d>140?1.4:1); n.y+=Math.sin(a)*190*dt*(d>140?1.4:1); }
    G.enemies.forEach(e=>{ if(!e.dead&&e.active&&Math.hypot(e.x-n.x,e.y-n.y)<30) n.hp-=dt*4; });
    if(n.hp<=0){ o.done=true; showToast('👻 灵体被打散了，小目标失败（不影响通关）'); }
    else if(Math.hypot(n.x-G.portal.x,n.y-G.portal.y)<84){ objReward(); return; }
  }
  if(pr){ pr.style.display='block'; pr.textContent='✦ '+objDesc(); }
}
function pickEnemyKind(){
  const f=G.floor;
  const table=[['slime',5],['goblin',3+f],['bat',2],['wolf',f>=1?2:0],['spider',f>=2?3:1],['skeleton',f>=2?3:0],['mage',f>=3?2:0],['orc',f>=3?2:0],['slimeBig',f>=3?1:0],['fly',f>=4?2:0],['ghost',f>=5?2:0],['priest',f>=6?1:0]];
  let tot=0; table.forEach(t=>tot+=t[1]); let r=rnd(0,tot);
  for(const t of table){ r-=t[1]; if(r<=0) return t[0]; }
  return 'slime';
}
const EDEF={
  slime:{hp:14,spd:52,dmg:1,r:13,score:1},
  slimeBig:{hp:44,spd:40,dmg:1,r:20,score:3},
  goblin:{hp:18,spd:96,dmg:1,r:13,score:1},
  skeleton:{hp:20,spd:62,dmg:1,r:13,score:2,shoot:2.6},
  spider:{hp:12,spd:138,dmg:1,r:11,score:1,shoot:3.4},
  mage:{hp:16,spd:56,dmg:1,r:13,score:2,shoot:3.1},
  wolf:{hp:13,spd:152,dmg:1,r:12,score:2},
  orc:{hp:36,spd:58,dmg:1,r:15,score:3},
  bat:{hp:9,spd:118,dmg:1,r:11,score:1},
  fly:{hp:10,spd:158,dmg:1,r:11,score:2},
  ghost:{hp:17,spd:72,dmg:1,r:12,score:2,shoot:3.2},
  priest:{hp:22,spd:54,dmg:1,r:13,score:3},
  borc:{hp:62,spd:66,dmg:2,r:22,score:20},
  toad:{hp:88,spd:40,dmg:2,r:26,score:20},
  serpent:{hp:72,spd:96,dmg:1,r:22,score:20},
  boss:{hp:980,spd:46,dmg:2,r:30,score:50,shoot:1.5},
  paladin:{hp:64,spd:56,dmg:2,r:21,score:20},
  darkknight:{hp:78,spd:66,dmg:2,r:21,score:20},
  lich:{hp:60,spd:50,dmg:2,r:20,score:20,shoot:2.4},
  gargoyle:{hp:92,spd:54,dmg:2,r:25,score:20},
  plague:{hp:68,spd:58,dmg:2,r:20,score:20}
};
/* ================= 具名 Boss（按用户给的 4 张图绘制：本地立绘 + 受击闪白版） =================
   兽人蛮王（第 3 层）/ 巨蛤蟆（第 6 层）/ 云蛇飞龙（第 8 层）/ 骷髅弓箭手（第 10 层终局） */
const BOSS_IMG={};
[['orc','data:image/png;base64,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'],['toad','data:image/png;base64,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'],['serpent','data:image/png;base64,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'],['archer','data:image/png;base64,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']].forEach(([k,src])=>{
  const im=new Image();
  im.onload=()=>{ try{
    const c=document.createElement('canvas'); c.width=im.naturalWidth; c.height=im.naturalHeight; c.getContext('2d').drawImage(im,0,0);
    const w=document.createElement('canvas'); w.width=c.width; w.height=c.height; const wg=w.getContext('2d');
    wg.drawImage(c,0,0); wg.globalCompositeOperation='source-in'; wg.fillStyle='#ffffff'; wg.fillRect(0,0,w.width,w.height);
    BOSS_IMG[k]={img:c,white:w};
  }catch(e){} };
  im.src=src;
});
/* 酒馆大厅原画（用户定版参考图）：加载成功后作为大厅场景底图，加载失败自动回退程序绘制 */
const TAVERN_IMG=new Image(); TAVERN_IMG.src='assets/iron-and-ember.webp';
const MBOSS={
  2:{type:'paladin', kind:'paladin', name:'十字军圣骑士 · 罗兰德', drop:'骑士圣剑'},
  3:{type:'orc', kind:'borc', name:'兽人蛮王 · 铁颅', drop:'雷电战锤'},
  4:{type:'darkknight', kind:'darkknight', name:'黑骑士 · 莫德雷德', drop:'归月回旋刃'},
  5:{type:'lich', kind:'lich', name:'巫妖法师 · 卡萨尔', drop:'虚空魔典'},
  6:{type:'toad', kind:'toad', name:'巨蛤蟆 · 吞泽咕噜王', drop:'唤灵魔典'},
  7:{type:'gargoyle', kind:'gargoyle', name:'巨型石像鬼 · 格鲁姆', drop:'雷电战锤'},
  8:{type:'serpent', kind:'serpent', name:'云蛇飞龙 · 苍岚', drop:'凤凰羽杖'},
  9:{type:'plague', kind:'plague', name:'瘟疫医生 · 鸦喙', drop:'影牙毒匕'}
};
function spawnEnemy(kind,x,y,room,boss=false){
  const d=EDEF[kind], scale=(1+(G.floor-1)*0.22)*DIFF().ehp;
  if(tileAt(x,y)>=1){ const r=G.rooms[room]; if(r){ x=(r.cx+0.5)*TILE; y=(r.cy+0.5)*TILE; } }
  const elite = !boss&&kind!=='boss' && Math.random()<0.08+G.floor*0.016+((DAILY_RUN&&dailyMod().id==='elite')?0.08:0);
  /* 精英压迫走位，普通敌人的速度和攻击保持原样。 */
  const e={kind,x,y,r:d.r*(elite?1.35:1), hp:d.hp*scale*(elite?3.2:1), maxhp:d.hp*scale*(elite?3.2:1),
    spd:d.spd*rnd(0.85,1.15)*(elite?1.06:1), dmg:d.dmg*(elite?1.3:1), room, active:false, elite, shootCd:rnd(1,2.6),
    atkCd:0, slowT:0, burnT:0, burnTick:0, poisonT:0, poisonTick:0, wakeT:0, hitT:0, wob:rnd(0,6.28), phase:rnd(0,6.28), dead:false,
    pounceCd:rnd(1,2.4), pounceT:0, pounceDx:0, pounceDy:0, enraged:false};
  /* 词缀（第 2 层起）：分裂 / 瞬移 / 回血，头顶带标记、血条常驻；
     瘟疫祭司固定是「刷怪源」——会不停生小怪，一眼可辨，要先打它 */
  if(kind==='priest') e.affix='source';
  else if(!boss&&G.floor>=2&&kind!=='boss'&&Math.random()<0.20) e.affix=pick(['split','blink','regen','rage','shield']);
  if(elite&&!e.affix&&kind!=='boss') e.affix=pick(['split','blink','regen','rage','shield']); /* 精英必带词缀，星标+词缀一眼可辨 */
  if(e.affix) e.blinkT=rnd(2.4,4);
  e.shieldT=rnd(1,3);
  e.srcT=5;
  G.enemies.push(e); return e;
}
const AFFIX_TXT={split:'🧬 分裂', blink:'🌀 瞬移', regen:'💚 回血', rage:'🔥 狂怒', shield:'🛡 护盾', source:'👑 刷怪源'};
/* 护盾吸收（词缀护盾 / 圣骑士圣光护盾共用）：先扣护盾，溢出才伤本体；返回实际扣血 */
function shieldAbsorb(e,dmg){
  if((e.shieldHp||0)>0&&dmg>0){ const ab=Math.min(e.shieldHp,dmg); e.shieldHp-=ab; dmg-=ab;
    burst(e.x,e.y,3,'#7fe8ff'); if(e.shieldHp<=0) addText(e.x,e.y-e.r-18,'护盾破碎！','#7fe8ff',12); }
  return dmg;
}
/* 词缀护盾/狂怒的周期行为（地牢与塔防共用） */
function affixPassive(e,dt){
  if(e.affix==='shield'){ e.shieldT=(e.shieldT||0)-dt;
    if(e.shieldT<=0){ e.shieldT=7; const cap=e.maxhp*0.25; if((e.shieldHp||0)<cap){ e.shieldHp=cap; addRing(e.x,e.y,'#7fe8ff',e.r+12); } } }
  if(e.affix==='rage'&&!e.rageOn&&e.hp>0&&e.hp<e.maxhp*0.4){ e.rageOn=true; e.spd*=1.35; addText(e.x,e.y-e.r-20,'狂怒爆发！','#ff5d5d',13); burst(e.x,e.y,8,'#ff5d5d'); }
}
function spawnBoss(x,y){
  const e=spawnEnemy('boss',x,y,G.portal.room);
  /* 终局 Boss：金骷髅弓箭手——金骷髅头、深蓝长袍金甲、青光长弓，三连射 / 穿透箭 / 召唤骷髅 */
  e.hp*=1.22; e.maxhp=e.hp; e.dmg*=1.2;
  e.bossType='archer'; e.name='金骷髅神射手 · 骨瞳'; e.bossDrop='王座审判者'; e.skillCd=2.2; e.skillIdx=0; G.boss=e;
  document.getElementById('bossName').innerHTML='<img class="ico" src="data:image/png;base64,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" alt=""> '+e.name;
}

/* ================= 碰撞 ================= */
function tileAt(wx,wy){
  const tx=Math.floor(wx/TILE), ty=Math.floor(wy/TILE);
  if(tx<0||ty<0||tx>=G.map.W||ty>=G.map.H) return 1;
  return G.map.tiles[ty*G.map.W+tx];
}
function collide(e, nx, ny){
  // 圆 vs 墙体瓦片
  const pts=[[nx-e.r,ny-e.r],[nx+e.r,ny-e.r],[nx-e.r,ny+e.r],[nx+e.r,ny+e.r],[nx,ny-e.r],[nx,ny+e.r],[nx-e.r,ny],[nx+e.r,ny]];
  for(const [px,py] of pts) if(tileAt(px,py)>=1) return true;
  return false;
}
function moveEntity(e, dx, dy){
  if(!collide(e, e.x+dx, e.y)) e.x+=dx;
  if(!collide(e, e.x, e.y+dy)) e.y+=dy;
}

/* ================= 战斗 ================= */
function playerShoot(dt){
  const w=P.weapon;
  P.fireCd-=dt; if(P.fireCd>0) return;
  const dual = P.dual>0;
  const cost = dual?0:TavernCombat.energyCost(w);
  if(w.type!=='melee' && P.energy<cost) { P.fireCd=0.15; return; }
  P.fireCd = w.rate * G.buffs.rate * (dual?0.55:1) / comboAtkMul(); /* 连斩评级反哺攻速 */
  /* ===== 攻击三段：连打三下自成节奏——近战 横砍→竖劈→重击；远程 普通→双发→穿透弹 ===== */
  let stage=P.atkStage||0; if((P.atkStageT||0)<=0) stage=0;
  P.atkStage=(stage+1)%3; P.atkStageT=1.1;
  /* 翻滚后接攻击 +30% / 站在法师法阵里 +30% */
  const rollMul=(P.rollBonusT>0&&P.rollT<=0)?1.3:1;
  const circMul=P.inCircle?1.3:1;
  let stageMul=1, stagePierce=0, stagePellets=0;
  if(w.type==='melee'){ stageMul=[1,1.15,1.6][stage]; }
  else { if(stage===1){ stagePellets=1; stageMul=0.9; } if(stage===2){ stagePierce=3; stageMul=1.2; } }
  const DMUL=G.buffs.dmg*rollMul*circMul*stageMul;
  if(w.type==='melee'){
    P.energy=Math.max(0,P.energy-w.cost);
    P.swingT=0.22; P.swingDir*=-1;
    weaponSfx(w);
    const range=w.len+30+(stage===2?8:(stage===1?4:0));
    const effArc=stage===1?w.arc*0.7:w.arc;
    let firstHit=null;
    G.enemies.forEach(e=>{
      if(e.dead||!e.active) return;
      const d=Math.sqrt(dist2(P,e));
      if(d<range+e.r){
        let da=Math.atan2(e.y-P.y,e.x-P.x)-P.face;
        while(da>Math.PI)da-=Math.PI*2; while(da<-Math.PI)da+=Math.PI*2;
        if(Math.abs(da)<effArc/2+0.3){
          if(w.burn){ e.burnT=w.burn; e.burnTick=0.4; }
          if(w.poison){ e.poisonT=w.poison; e.poisonTick=0.4; }
          let isCrit=Math.random()<G.buffs.crit+(w.crit||0);
          let md=w.dmg*DMUL;
          if(P.backstabT>0){ isCrit=true; md*=2; P.backstabT=0; addText(P.x,P.y-32,'背刺暴击！','#7fe8a8',15); }
          runeImpact(e,w,isCrit,md);
          damageEnemy(e, md*(isCrit?(G.buffs.critMul||2):1), P.face, runeChain((w.chain||0)+(G.buffs.chain||0),w), (w.knock||6)*(stage===2?1.8:1));
          if(!firstHit) firstHit=e;
          if(w.vamp&&Math.random()<w.vamp&&P.hp<P.maxhp){ P.hp++; addText(P.x,P.y-24,'吸血 +1','#ff8a9d'); }
          burst(e.x,e.y,6,'#ffb84d'); burst(e.x,e.y,3,'#fff3b0'); addDecal(e.x,e.y,'crack');
        }
      }
    });
    if(firstHit&&G.buffs.splash){ G.enemies.forEach(o=>{ if(!o.dead&&o!==firstHit&&dist2(o,firstHit)<G.buffs.splash*G.buffs.splash) damageEnemy(o, w.dmg*DMUL*0.45, P.face, 0, 3); }); burst(firstHit.x,firstHit.y,12,'#ffb84d'); addRing(firstHit.x,firstHit.y,'#ff8a5c',G.buffs.splash); }
    if(stage===2&&firstHit) addText(P.x,P.y-34,'重击！','#ffd94d',15);
    /* 形态II「剑气形态」：挥砍额外放出一道剑气，飞出去补刀 */
    if(w.swordWave){ const wa=P.face; G.bullets.push({x:P.x+Math.cos(wa)*18, y:P.y+Math.sin(wa)*18, vx:Math.cos(wa)*470, vy:Math.sin(wa)*470,
      dmg:w.dmg*DMUL*0.6, r:6, color:'#bfe0ff', pierce:1, slow:0, burn:0, homing:0, poison:0, chain:0, vamp:0, crit:0, life:0.85, from:'p', phase:false, wtype:'staff', icon:'sword',
      wallDist:0, halved:false, extraCost:0, bounce:0, knock:3, px:0, py:0, boomerang:false, traveled:0, returned:false, wallMax:TILE*1.15, summon:false});
      addText(P.x,P.y-40,'剑气！','#bfe0ff',11); }
    // 近战也能砸碎身前的可破坏障碍
    for(let dd=14;dd<range+10;dd+=10){ const txp=P.x+Math.cos(P.face)*dd, typ=P.y+Math.sin(P.face)*dd; if(tileAt(txp,typ)===2){ damageTile(txp,typ,w.dmg*2); break; } }
    /* 挥砍弧光：横砍是宽弧、竖劈是窄而长的竖弧、重击弧光更大更亮——打出去看得见 */
    G.slashes.push({x:P.x,y:P.y,ang:P.face,arc:effArc,len:range,t:0.16,max:0.16,color:w.color,stage,vert:stage===1,big:stage===2});
    return;
  }
  P.energy-=cost;
  P.recoil=1;
  weaponSfx(w);
  /* 法杖出手：杖尖先窜出一道分叉闪电，再飞出法球——闪电分叉看得见 */
  if(w.type==='staff'){
    const mx=P.x+Math.cos(P.face)*16, my=P.y+Math.sin(P.face)*16;
    for(let k=-1;k<=1;k++){ const aa=P.face+k*0.38; G.parts.push({kind:'arc',x:mx,y:my,x2:mx+Math.cos(aa)*46,y2:my+Math.sin(aa)*46,t:0.14,max:0.14}); }
  }
  if(stage===2) addText(P.x,P.y-30,'穿透弹！','#bfe0ff',12);
  const PEL=w.pellets+(G.buffs.split||0)+stagePellets;
  const wallEnergy=w.phase&&cost>0?{cost:Math.max(.25,cost*.3),paid:false}:null;
  const SPD=w.spd*(stage===2?1.15:1);
  for(let i=0;i<PEL;i++){
    const a=P.face+(PEL>1?(i-(PEL-1)/2)*(w.spread/Math.max(1,PEL-1))*2:rnd(-w.spread,w.spread));
    G.bullets.push({x:P.x+Math.cos(P.face)*16, y:P.y+Math.sin(P.face)*16, vx:Math.cos(a)*SPD, vy:Math.sin(a)*SPD,
      dmg:w.dmg*DMUL, r:stage===2?5:4, color:w.color, pierce:(w.pierce||0)+G.buffs.pierce+stagePierce, slow:w.slow||0, burn:w.burn||0,
      homing:w.homing||0, poison:w.poison||0, chain:runeChain((w.chain||0)+(G.buffs.chain||0),w), rune:w.rune, vamp:w.vamp||0, crit:w.crit||0, life:1.4, from:'p', phase:!!w.phase, wtype:w.type, icon:w.icon,
      wallDist:0, halved:false, wallEnergy, bounce:w.bounce||0, knock:w.knock||0, px:0, py:0,
      boomerang:!!w.boomerang, traveled:0, returned:false, wallMax:w.phaseRange||TILE*1.15, summon:!!w.summon, mark:w.mark||0, frostBurst:w.frostBurst||0});
  }
  cam.shake=Math.min(cam.shake+ (w.pellets>2?2.4:0.7), 5);
}
function critRoll(){ return Math.random()<G.buffs.crit; }
function addRing(x,y,color,maxR){ if(G&&G.rings.length<effectBudget().rings) G.rings.push({x,y,t:0.26,max:0.26,color,maxR:maxR||26}); }
function addDecal(x,y,kind){ if(G){ G.decals.push({x,y,kind,t:4,max:4,r:rnd(10,17)}); if(G.decals.length>40) G.decals.shift(); } }
function evolvedNearby(type, entity=P){
  return !!(G.td&&G.buildings.some(b=>b.type===type&&b.evolved&&!b.dead&&dist2(entity,b)<185*185));
}
function runeImpact(e,w,critical,dmg){
  const rune=w&&w.rune;
  if(!rune||e.dead) return;
  if(rune==='ember'){ e.burnT=Math.max(e.burnT,1.4); e.emberBurst=Math.max(e.emberBurst||0,dmg*.28); }
  if(rune==='winter'){
    const duration=TavernCombat.frostDuration(rune,e,evolvedNearby('mage',e)||runeSet('winter'));
    if(duration){ e.freezeT=Math.max(e.freezeT||0,duration); e.runeFreezeUntil=2.4; addRing(e.x,e.y,'#99ddf6',29); }
    e.slowT=Math.max(e.slowT,1.1);
  }
  if(rune==='grave') e.graveMark=true;
  if(rune==='blade'&&critical){
    const marked=e.markT>0;
    e.markT=Math.max(e.markT||0,P.hero.id==='assassin'||runeSet('blade')?5:2.4);
    if(!marked&&P.hero.id==='assassin') P.skillCd=Math.max(0,P.skillCd-.75);
  }
}
function runeSet(rune){
  return !!(rune&&P.weapon?.rune===rune&&P.backup?.rune===rune);
}
function runeChain(chain,w){
  return TavernCombat.augmentedChain(chain,w.rune,!!P.inCircle,evolvedNearby('thunder')||runeSet('storm'));
}
function runeDeath(e){
  if(e.emberBurst&&e.burnT>0){
    const power=e.emberBurst; e.emberBurst=0;
    const radius=evolvedNearby('cannon',e)||runeSet('ember')?85:54;
    addRing(e.x,e.y,'#ff925e',radius);
    for(const enemy of G.enemies.slice()){
      if(enemy===e||enemy.dead||(!G.td&&!enemy.active)||dist2(e,enemy)>=radius*radius) continue;
      if(G.td) tdDamage(enemy,power,angTo(e,enemy),0,2,'p');
      else damageEnemy(enemy,power,angTo(e,enemy),0,2);
    }
  }
  if(!e.graveMark||G.allies.filter(a=>!a.dead).length>=TavernCombat.summonLimit(P.hero.id,evolvedNearby('barracks')||runeSet('grave'))||Math.random()>=.5) return;
  G.allies.push({kind:G.td?'revenant':'imp',x:e.x,y:e.y,r:10,hp:29,maxhp:29,dmg:8,atkCd:0,dead:false,lifeT:22,phase:rnd(0,6)});
  addRing(e.x,e.y,'#bcadff',30);
}
function damageEnemy(e, dmg, ang, chain, knock){
  if(e.dead) return;
  if((e.stoneT||0)>0){ e.hitT=0.08; addText(e.x+rnd(-6,6),e.y-e.r-6,'石像免疫','#b0aa99',11); return; } /* 石像鬼石像形态：打不动 */
  /* Boss 架势：踉跄中伤害翻倍；普通命中攒架势（架势逻辑在 bossPostureHit） */
  dmg=bossPostureHit(e,dmg);
  dmg=shieldAbsorb(e,dmg); if(dmg<=0){ e.hitT=0.1; return; }
  e.hp-=dmg; e.hitT=0.12; e.active=true; e.hurtLean=0.22;
  if(G.hitmarks&&G.hitmarks.length<effectBudget().marks) G.hitmarks.push({x:e.x,y:e.y-e.r*0.4,t:0.14,max:0.14,crit:dmg>=20});
  addRing(e.x,e.y, dmg>=20?'#f5c542':'rgba(255,255,255,.85)', dmg>=20?40:(dmg>=12?30:20));
  /* 受击碎裂：6~8 块碎片按命中方向飞 + 冲击波 */
  hitShatter(e.x,e.y,ang==null?rnd(0,6.28):ang,(P&&P.weapon)?P.weapon.color:'#e8e3d3');
  if(e.kind==='boss'||e.miniBoss) updateBossBars(e);
  if(e.kind==='boss') burst(e.x,e.y,8,'#c39bff');
  /* 连击计数：2 秒内连续命中不断累积，断连清零；评级反哺攻速/移速（comboTier） */
  G.combo=(G.combo||0)+1; G.comboT=2;
  if(G.combo>0&&G.combo%15===0) addText(P.x,P.y-36,G.combo+' 连击！','#ffd94d',17);
  if((e.kind==='orc'||e.kind==='borc')&&!e.enraged&&e.hp>0&&e.hp<e.maxhp*0.5){ e.enraged=true; e.spd*=1.35; addText(e.x,e.y-e.r-20,'狂怒！','#ff5d5d',14); burst(e.x,e.y,8,'#ff5d5d'); }
  if(knock) moveEntity(e, Math.cos(ang)*knock*(e.kind==='boss'?0.15:1), Math.sin(ang)*knock*(e.kind==='boss'?0.15:1));
  /* 顿帧：普通命中也有——轻武器 0.03 秒 / 重武器 0.08 秒 */
  hitstopFor(dmg);
  addText(e.x+rnd(-8,8), e.y-e.r-6, Math.round(dmg), dmg>=20?'#f5c542':(dmg>=12?'#ffd9a0':'#fff'), dmg>=20?19:(dmg>=12?15:12.5));
  burst(e.x,e.y,3,'#ffffff');
  sfx.hit(hitPitch(e));
  e.scatterT=0.55; /* 被打散：敌群短暂散开再聚拢 */
  if(G.buffs.frost>0) e.slowT=Math.max(e.slowT,G.buffs.frost);
  if(chain){
    let left=chain;
    G.enemies.forEach(o=>{ if(left>0&&o!==e&&!o.dead&&dist2(o,e)<120*120){ left--; o.hp-=dmg*0.6; o.hitT=0.12; G.parts.push({kind:'arc',x:e.x,y:e.y-e.r*0.4,x2:o.x,y2:o.y-o.r*0.4,t:0.16,max:0.16}); addText(o.x,o.y-o.r-6,Math.round(dmg*0.6),'#ffe066'); if(o.hp<=0) killEnemy(o); }});
  }
  if(e.hp<=0) killEnemy(e);
}
function killEnemy(e){
  if(e.dead) return; e.dead=true; G.kills++;
  if(e.bossType){
    for(const minion of G.enemies) if(minion.ritualOwner===e) minion.dead=true;
  }
  if(e.ritualOwner) P.energy=Math.min(P.maxen,P.energy+6);
  runeDeath(e);
  if(!G.td){ META.totalKills++; dailyProg('kills',1); if(e.elite) dailyProg('elite',1); }
  if(G.buffs.killEn) P.energy=Math.min(P.maxen,P.energy+G.buffs.killEn);
  if(e.miniBoss){ META.bossKills++;
    /* 具名 Boss 专属掉落：蛮王掉雷电战锤 / 蛤蟆王掉影牙毒匕 / 飞龙掉凤凰羽杖，没设专属的才随机史诗 */
    const spec=e.bossDrop?WEAPONS.find(w=>w.name===e.bossDrop):null;
    if(spec) G.drops.push({x:e.x-26,y:e.y,w:JSON.parse(JSON.stringify(spec)),t:0}); else dropWeapon(e.x,e.y,3);
    G.chests.push({x:e.x+28,y:e.y,room:e.room,opened:false,t:0}); for(let mi=0;mi<8;mi++) G.pickups.push({kind:'coin',x:e.x+rnd(-20,20),y:e.y+rnd(-20,20),vx:rnd(-70,70),vy:rnd(-70,70),t:0}); showToast(e.name+' 倒下！掉落专属武器「'+(spec?spec.name:'史诗武器')+'」+ 宝箱'); document.getElementById('bossBar').classList.remove('on'); if(G.boss===e) G.boss=null; MUS.mode='dungeon'; checkAch(); savePersist(); }
  if(e.kind==='boss'&&!G.td){ META.bossKills++; checkAch();
    const spec2=e.bossDrop?WEAPONS.find(w=>w.name===e.bossDrop):null;
    if(spec2) G.drops.push({x:e.x-26,y:e.y,w:JSON.parse(JSON.stringify(spec2)),t:0}); }
  /* 唤灵魔典：击杀有概率唤出小灵兽助战（最多 2 只，活 25 秒） */
  if(!G.td && P.weapon.summon && G.allies && G.allies.filter(a=>!a.dead).length<2 && Math.random()<0.45){
    G.allies.push({kind:'imp', x:e.x, y:e.y, r:10, hp:26, maxhp:26, atkCd:0, dead:false, lifeT:25, phase:rnd(0,6)});
    addText(e.x,e.y-26,'灵兽苏醒！','#7fe8a8',13); addRing(e.x,e.y,'#7fe8a8',30);
  }
  /* 词缀「分裂」：死了还要再裂出两只小史莱姆（精英裂得更壮） */
  if(e.affix==='split'&&!G.td){ for(let si=0;si<2;si++){ const s=spawnEnemy('slime',e.x+rnd(-18,18),e.y+rnd(-18,18),e.room); s.active=true; s.roomActive=true; s.affix=null; if(e.elite){ s.hp*=1.6; s.maxhp*=1.6; } } addText(e.x,e.y-22,'分裂！','#7fe8a8'); }
  /* 魔晶（局外货币）：精英 +1、Boss +5~8，本局先记账，结算时入账，死亡也保留 */
  if(e.elite) G.gemsEarned=(G.gemsEarned||0)+1;
  if(e.miniBoss) G.gemsEarned=(G.gemsEarned||0)+5;
  if(e.kind==='boss') G.gemsEarned=(G.gemsEarned||0)+8;
  sfx.die();
  /* 死亡动态：白色灵魂剪影从尸体里升起、缩小、歪倒消散，不再是瞬间消失 */
  G.parts.push({kind:'ghost',ekind:e.kind,x:e.x,y:e.y,vx:rnd(-5,5),vy:-54,t:0.42,max:0.42,S:(e.kind==='boss'?2.9:(e.kind==='slimeBig'?2.7:(e.kind==='orc'?2.5:(e.kind==='spider'||e.kind==='bat'?2.1:2.25))))*(e.elite?1.22:1),flip:Math.random()<0.5?-1:1});
  addRing(e.x,e.y, e.kind==='boss'?'#b07fe8':(e.elite?'#f5c542':'#ffffff'), e.kind==='boss'?90:(e.elite?52:30));
  for(let wi=0;wi<3;wi++) G.parts.push({x:e.x+rnd(-8,8),y:e.y,vx:rnd(-12,12),vy:rnd(-70,-40),t:rnd(0.5,0.9),max:0.9,color:'rgba(200,190,255,.9)',size:rnd(2.5,4),kind:'wisp'});
  for(let sm=0;sm<3;sm++) G.parts.push({kind:'smoke',x:e.x+rnd(-9,9),y:e.y+rnd(-6,4),vx:rnd(-9,9),vy:rnd(-24,-12),t:rnd(0.6,1.1),max:1.1,size:rnd(7,13)});
  if(e.kind==='slimeBig'){ for(let si=0;si<2;si++){ const s=spawnEnemy('slime',e.x+rnd(-20,20),e.y+rnd(-20,20),e.room); s.active=true; s.roomActive=true; } addText(e.x,e.y-22,'分裂！','#7fe8a8'); }
  burst(e.x,e.y, e.kind==='boss'?40:(e.elite?22:13), e.elite?'#f5c542':'#c9c2b8');
  /* 击杀再碎一次：更大的碎裂迸溅 + 倒地化光（ghost 灵魂剪影在上面已生成） */
  hitShatter(e.x,e.y,rnd(0,6.28), e.elite?'#f5c542':'#e8e3d3', irnd(8,11));
  /* 击杀顿帧统一 0.12 秒 */
  G.hitstop=Math.max(G.hitstop, 0.12);
  cam.shake=Math.min(cam.shake+(e.kind==='boss'?9:2.5),10);
  if(G.buffs.vamp>0 && Math.random()<G.buffs.vamp && P.hp<P.maxhp){ P.hp++; addText(P.x,P.y-24,'+1','#57d977'); }
  // 掉落
  const coinN=e.ritualOwner?0:Math.round(irnd(1,3)*G.buffs.coin*(e.elite?4:1)*(e.kind==='boss'?30:1));
  for(let i=0;i<Math.min(coinN,10);i++) G.pickups.push({kind:'coin',x:e.x+rnd(-14,14),y:e.y+rnd(-14,14),vx:rnd(-60,60),vy:rnd(-60,60),t:0});
  if(!e.ritualOwner&&Math.random()<0.5) G.pickups.push({kind:'energy',x:e.x+rnd(-12,12),y:e.y+rnd(-12,12),vx:rnd(-50,50),vy:rnd(-50,50),t:0});
  if(!e.ritualOwner&&Math.random()<0.07) G.pickups.push({kind:'heart',x:e.x,y:e.y,vx:0,vy:0,t:0});
  /* 材料掉落（武器工坊合成用）：碎铁常见、魔尘稀有、龙鳞只在深层/精英/Boss */
  const matRoll=(idx,ch)=>{ if(!e.ritualOwner&&Math.random()<ch) G.pickups.push({kind:'mat'+idx,x:e.x+rnd(-12,12),y:e.y+rnd(-12,12),vx:rnd(-50,50),vy:rnd(-50,50),t:0}); };
  if(e.kind==='boss'){ matRoll(0,1); matRoll(1,1); matRoll(2,1); matRoll(2,1); }
  else if(e.elite){ matRoll(0,0.8); matRoll(1,0.5); matRoll(2,0.3); matRoll(2,0.45); } /* 精英额外掉好材料：龙鳞概率叠加 */
  else { matRoll(0,0.18); matRoll(1,0.10); if(G.floor>=6) matRoll(2,0.05); }
  if(e.elite && Math.random()<0.7) dropWeapon(e.x,e.y,2);
  if(e.kind==='boss'){ onBossDown(); }
  // 房间清空判定
  const room=G.rooms[e.room];
  if(room && !room.cleared && G.enemies.every(o=>o.room!==e.room||o.dead)){
    room.cleared=true;
    if(room.special==='challenge'&&!G.td){ dropWeapon(e.x,e.y-10,2); G.chests.push({x:e.x+22,y:e.y,room:room.id,opened:false,t:0}); addText(P.x,P.y-56,'挑战房奖励！','#ffd94d'); }
    if(Math.random()<0.6 && !G.chests.some(c=>c.room===room.id))
      G.chests.push({x:e.x,y:e.y,room:room.id,opened:false,t:0});
    addText(P.x,P.y-40,'房间清空！','#f5c542');
    /* 出口房清完的那一刻明确告诉玩家门开了 */
    if(G.portal&&room.id===G.portal.room&&G.floor<TOTAL_FLOORS){
      addRing(G.portal.x,G.portal.y,'#2fd4c4',70);
      showToast('出口清空 · 裂隙已解锁，踩上去直接传送！');
      sfx.portal();
    }
  }
  updateHUD();
}
function dropWeapon(x,y,minRar){
  const w=rollWeapon(minRar||0);
  G.drops.push({x,y,w,t:0});
}
function onBossDown(){
  document.getElementById('bossBar').classList.remove('on');
  setTimeout(()=>{ if(G&&G.state==='play') endGame(true); },900);
  for(let i=0;i<6;i++) G.pickups.push({kind:'coin',x:G.boss.x+rnd(-40,40),y:G.boss.y+rnd(-40,40),vx:rnd(-90,90),vy:rnd(-90,90),t:0});
}
function hurtPlayer(dmg){
  if(P.invuln>0||P.rollT>0||G.state!=='play'||G.dying) return;
  /* 难度与新手缓坡：挑战难度怪打你更疼；第 1 层怪的伤害减半，先学会再挨打 */
  if(!G.td){ dmg*=DIFF().edmg; if(G.floor===1) dmg*=0.5; }
  if(G.td&&G.shieldUp){ G.shieldUp=false; G.shieldT=Math.max(8,18-2*(G.skills.guardian||1)); P.invuln=0.8; addRing(P.x,P.y,'#7fe8ff',40); addText(P.x,P.y-28,'光盾抵挡！','#7fe8ff',14); burst(P.x,P.y,10,'#7fe8ff'); sfx.skill(); return; }
  /* 骑士举盾：正面打来的伤害被盾挡下，并把一股伤害反弹给最近的敌人 */
  if((P.shieldT||0)>0){
    let ne=null,bd=1e18; G.enemies.forEach(e=>{ if(!e.dead){ const d=dist2(e,P); if(d<bd){bd=d;ne=e;} } });
    if(ne){ const ta=Math.atan2(ne.y-P.y,ne.x-P.x); let da=ta-P.face; while(da>Math.PI)da-=Math.PI*2; while(da<-Math.PI)da+=Math.PI*2;
      if(Math.abs(da)<1.05){
        addRing(P.x,P.y,'#7fe8ff',44); addText(P.x,P.y-30,'举盾格挡 · 反弹！','#7fe8ff',14); burst(P.x,P.y,10,'#7fe8ff');
        beep(1250,0.08,'square',0.05,-520); P.invuln=Math.max(P.invuln,0.35);
        const reflection=(P.weapon.rune==='ward'?22+8*Number(evolvedNearby('altar')||runeSet('ward')):14)*G.buffs.dmg;
        if(G.td) tdDamage(ne,reflection,ta,0,6,'p'); else damageEnemy(ne,reflection,ta,0,6);
        return;
      } }
  }
  /* 受击反馈：短暂保护、红闪、震屏和后仰踉跄 */
  P.invuln=G.td?.55:.46; P.hurtT=0.3; P.hurtLean=0.35; P.armorDelay=5;
  document.getElementById('dmgFlash').style.opacity=1;
  setTimeout(()=>document.getElementById('dmgFlash').style.opacity=0,210);
  { let ne=null,bd=1e18; G.enemies.forEach(e=>{ if(!e.dead){ const d=dist2(e,P); if(d<bd){bd=d;ne=e;} } });
    if(ne){ const a=Math.atan2(P.y-ne.y,P.x-ne.x); moveEntity(P,Math.cos(a)*10,Math.sin(a)*10); } }
  sfx.hurt(); cam.shake=Math.min(cam.shake+4,9);
  if(P.armor>0){ const take=Math.min(P.armor,dmg); P.armor-=take; dmg-=take; }
  if(dmg>0) P.hp-=dmg;
  if(P.hp<=0){ P.hp=0;
    /* 圣镜「死里逃生」：致命伤害被圣镜挡下，半血站起（每局按圣镜等级给次数） */
    if(!G.td && (G.mirrorRevive||0)>0){ G.mirrorRevive--; P.hp=Math.ceil(P.maxhp/2); P.armor=P.maxar; P.invuln=2; addRing(P.x,P.y,'#c39bff',64); burst(P.x,P.y,22,'#c39bff'); showToast('🪞 死里逃生！圣镜替你挡下致命一击（剩 '+G.mirrorRevive+' 次）'); sfx.level(); }
    /* 天赋已满改给的「复活机会」：倒下时自动消耗一次，半血站起来 */
    else if(!G.td && G.revive>0){ G.revive--; P.hp=Math.ceil(P.maxhp/2); P.armor=P.maxar; P.invuln=2; addRing(P.x,P.y,'#ffd94d',60); burst(P.x,P.y,20,'#ffd94d'); showToast('✦ 复活机会生效！半血站起来了'); sfx.level(); }
    else if(G.td){ tdPlayerDown(); }
    else if(!G.dying){ /* 死亡动作：先倒地化光演 0.7 秒，再出结算——不再是瞬间弹面板 */
      G.dying=true; P.deadAnim=0.7;
      burst(P.x,P.y,18,'#ffe9b0'); burst(P.x,P.y,10,'#ffffff'); addRing(P.x,P.y,'#ffe9b0',62);
      addText(P.x,P.y-30,'倒下了…','#ffd9a0',15); sfx.die(); cam.shake=Math.min(cam.shake+5,10);
      setTimeout(()=>{ if(G&&G.dying) endGame(false); },720);
    } }
  if(!G.td) updateHUD(); else updateTDHud(true);
}
/* 技能与武器联动：放技能时按手持武器追加一击——拿剑横扫 / 拿法杖火球 / 拿弩三连射，换武器等于换技能味 */
function skillWeaponLink(){
  const w=P.weapon; if(!w) return;
  if(w.type==='melee'){
    G.slashes.push({x:P.x,y:P.y,ang:P.face,arc:3.6,len:w.len+44,t:0.2,max:0.2,color:w.color,big:true});
    G.enemies.forEach(e=>{ if(!e.dead&&e.active&&dist2(e,P)<(w.len+58)*(w.len+58)) damageEnemy(e,20*G.buffs.dmg,P.face,(w.chain||0)+(G.buffs.chain||0),10); });
    addText(P.x,P.y-44,'武器联动 · 横扫！',w.color,13); sfx.melee(comboPitch());
  } else if(w.type==='staff'){
    G.bullets.push({x:P.x+Math.cos(P.face)*16,y:P.y+Math.sin(P.face)*16,vx:Math.cos(P.face)*520,vy:Math.sin(P.face)*520,
      dmg:24*G.buffs.dmg,r:6,color:'#ff8a5c',pierce:0,slow:0,burn:2,homing:0,poison:0,chain:0,vamp:0,crit:0,life:1.1,from:'p',phase:false,wtype:'staff',icon:'firestaff',
      wallDist:0,halved:false,extraCost:0,bounce:0,knock:6,px:0,py:0,boomerang:false,traveled:0,returned:false,wallMax:TILE*1.15,summon:false,splash:64});
    addText(P.x,P.y-44,'武器联动 · 火球！','#ff8a5c',13); sfx.zap(comboPitch());
  } else {
    for(let k=-1;k<=1;k++){ const a=P.face+k*0.13;
      G.bullets.push({x:P.x+Math.cos(P.face)*16,y:P.y+Math.sin(P.face)*16,vx:Math.cos(a)*640,vy:Math.sin(a)*640,
        dmg:11*G.buffs.dmg,r:4,color:w.color,pierce:G.buffs.pierce,slow:0,burn:0,homing:0,poison:0,chain:G.buffs.chain||0,vamp:0,crit:0,life:1.3,from:'p',phase:false,wtype:'bow',icon:w.icon,
        wallDist:0,halved:false,extraCost:0,bounce:0,knock:3,px:0,py:0,boomerang:false,traveled:0,returned:false,wallMax:TILE*1.15,summon:false});
    }
    addText(P.x,P.y-44,'武器联动 · 三连射！',w.color,13); sfx.bow(comboPitch());
  }
}
function useSkill(){
  if(!P||!G||paused||P.freezeT>0) return;
  if(G.td){ tdSkill(); return; }
  if(P.skillCd>0||G.state!=='play'||G.dying) return;
  const h=P.hero; P.skillCd=h.skillCd; sfx.skill();
  if(P.weapon.rune==='ward'&&h.id==='cleric'){
    P.shieldT=2.5; addRing(P.x,P.y,'#f2d8a0',46);
  }
  /* ===== 角色技能：每个角色一种打法，不再只是伤害数字不同 ===== */
  if(h.id==='cleric'){ /* 圣光治愈：回自己 3 点生命，满血溢出转补护甲；身边的灵兽同伴一起回 40% 生命 */
    const healed=Math.min(3,P.maxhp-P.hp); P.hp+=healed;
    const armorGain=Math.min(3-healed,P.maxar-P.armor); P.armor+=armorGain;
    let allyN=0;
    (G.allies||[]).forEach(a=>{ if(!a.dead&&a.hp<a.maxhp){ a.hp=Math.min(a.maxhp,a.hp+Math.ceil(a.maxhp*0.4)); allyN++; } });
    addRing(P.x,P.y,'#ffe98a',54); addRing(P.x,P.y,'#fff3b0',32); burst(P.x,P.y,14,'#ffe98a');
    addText(P.x,P.y-26,'圣光治愈'+(healed?' +'+healed+' 生命':'')+(armorGain?' · 护甲 +'+armorGain:'')+(allyN?' · 同伴已治愈':''),'#ffe98a',14);
  }
  if(h.id==='knight'){ /* 举盾 3 秒：挡正面伤害并反弹（格挡判定在 hurtPlayer） */
    P.shieldT=3; addRing(P.x,P.y,'#7fe8ff',40); addText(P.x,P.y-26,'铁壁举盾！正面格挡反弹','#7fe8ff',14); burst(P.x,P.y,8,'#7fe8ff');
  }
  if(h.id==='assassin'){ /* 闪到最近敌人身后，下一击背刺必暴击翻倍 */
    const ne=nearestEnemy(430);
    if(ne){ const a=Math.atan2(ne.y-P.y,ne.x-P.x), bx=ne.x+Math.cos(a)*(ne.r+17), by=ne.y+Math.sin(a)*(ne.r+17);
      burst(P.x,P.y,10,'#7fe8a8');
      if(!collide(P,bx,by)){ P.x=bx; P.y=by; } else if(!collide(P,ne.x-Math.cos(a)*(ne.r+17),ne.y-Math.sin(a)*(ne.r+17))){ P.x=ne.x-Math.cos(a)*(ne.r+17); P.y=ne.y-Math.sin(a)*(ne.r+17); }
      P.face=a; P.backstabT=2.5; P.invuln=Math.max(P.invuln,0.25);
      burst(P.x,P.y,10,'#7fe8a8'); addText(P.x,P.y-26,'影袭 · 背刺就绪！','#7fe8a8',14);
    } else { P.stealth=2; addText(P.x,P.y-26,'影袭 · 附近没有敌人，先隐身','#7fe8a8'); }
  }
  if(h.id==='mage'){ /* 脚下法阵 10 秒：站里面回蓝翻倍、伤害 +30%（生效判定在 update / playerShoot） */
    P.circle={x:P.x,y:P.y,r:76,t:10}; addRing(P.x,P.y,'#c39bff',76);
    addText(P.x,P.y-26,'星辉法阵展开！','#c39bff',14); burst(P.x,P.y,12,'#c39bff');
  }
  if(h.id==='beast'){
    for(let i=0;i<2;i++) G.allies.push({kind:'imp', x:P.x+rnd(-26,26), y:P.y+rnd(-26,26), r:10, hp:34, maxhp:34, atkCd:0, dead:false, lifeT:25, phase:rnd(0,6)});
    addText(P.x,P.y-26,'兽群来援！','#7fe8a8'); burst(P.x,P.y,10,'#7fe8a8');
  }
  if(h.id==='ranger'){ /* 追踪猎箭：自动追最近的怪 */
    G.bullets.push({x:P.x+Math.cos(P.face)*16,y:P.y+Math.sin(P.face)*16,vx:Math.cos(P.face)*640,vy:Math.sin(P.face)*640,
      dmg:27*G.buffs.dmg,r:5,color:'#a8e063',pierce:0,slow:0,burn:0,homing:0.22,poison:0,chain:0,vamp:0,crit:0.15,life:2.2,from:'p',phase:false,wtype:'bow',icon:'hunterbow',
      wallDist:0,halved:false,extraCost:0,bounce:0,knock:5,px:0,py:0,boomerang:false,traveled:0,returned:false,wallMax:TILE*1.15,summon:false});
    addText(P.x,P.y-26,'追踪猎箭！','#a8e063',14); sfx.bow(comboPitch());
  }
  skillWeaponLink();
}

/* ================= 具名 Boss AI：每个 Boss 一套自己的打法 ================= */
function bossContact(e,dt,d){
  if(d<e.r+P.r+2&&e.atkCd<=0){ e.atkCd=e.enraged?0.65:0.9; hurtPlayer(e.dmg); }
}
function bossSummon(e,kind,n,cap){
  const alive=G.enemies.filter(o=>!o.dead&&o.room===e.room).length;
  if(alive>cap) return;
  for(let i=0;i<n;i++){ const s=spawnEnemy(kind,e.x+rnd(-52,52),e.y+rnd(-52,52),e.room); s.active=true; s.roomActive=true; }
}
function bossPressure(e,dt){
  if(P.dead||P.hp<=0||(e.staggerT||0)>0||dist2(e,P)>420*420) return;
  const enraged=e.hp<=e.maxhp*.5;
  if(enraged&&!e.pressurePhase){
    e.pressurePhase=true;
    if(!G.td){ addRing(e.x,e.y,'#ff825c',72); showToast('Boss 狂暴 · 小心地面预警'); }
  }
  e.pressureCd=(e.pressureCd??4)-dt;
  if(e.pressureCd>0) return;
  e.pressureCd=enraged?4.2:6.2;
  const x=P.x, y=P.y;
  const damage=G.td?1.8:2.15;
  G.threats.push({owner:e,x,y,r:56,t:.92,life:.92,damage});
  if(enraged){
    const angle=angTo(e,P)+(Math.random()<.5?-1:1)*Math.PI/2;
    const sideX=x+Math.cos(angle)*86, sideY=y+Math.sin(angle)*86;
    if(tileAt(sideX,sideY)===0) G.threats.push({owner:e,x:sideX,y:sideY,r:52,t:1.34,life:1.34,damage});
  }
}
function updateThreats(dt){
  if((G.execT||0)>0) return;
  for(let i=G.threats.length-1;i>=0;i--){
    const warning=G.threats[i];
    if(!warning.owner.dead){
      warning.t-=dt;
      if(warning.t>0) continue;
      addRing(warning.x,warning.y,'#ff8c63',warning.r);
      burst(warning.x,warning.y,18,'#ffb268');
      if(!P.dead&&dist2(P,warning)<warning.r**2) hurtPlayer(warning.damage);
    }
    G.threats.splice(i,1);
  }
}
function drawThreats(offsetX,offsetY){
  if(!G.threats.length||(G.execT||0)>0) return;
  ctx.save();
  ctx.translate(offsetX,offsetY);
  for(const mark of G.threats){
    if(!isVisible(mark.x,mark.y,mark.r)) continue;
    const progress=1-mark.t/mark.life;
    ctx.fillStyle='rgba(227,69,49,'+(.14+.14*progress)+')';
    ctx.strokeStyle='#ffad6f'; ctx.lineWidth=2.5;
    ctx.beginPath(); ctx.arc(mark.x,mark.y,mark.r,0,Math.PI*2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle='#ffd9a0'; ctx.lineWidth=3;
    ctx.beginPath(); ctx.arc(mark.x,mark.y,mark.r-6,-Math.PI/2,progress*Math.PI*2-Math.PI/2); ctx.stroke();
  }
  ctx.restore();
}
function bossArenaCast(boss,kind,room,second=false){
  const phase=boss.hp<=boss.maxhp*.5?2:1;
  const duration=TavernBoss.spells[kind].duration-(phase===2?.14:0);
  let safe=null, areas, vertical;
  if(kind==='inferno'){
    vertical=second?!boss.infernoVertical:Math.random()<.5;
    boss.infernoVertical=vertical;
    ({safe,areas}=TavernBoss.firePlan(room,P,TILE,vertical,(x,y)=>tileAt(x,y)===0));
  }else if(kind==='frost'){
    areas=[{x:P.x,y:P.y,r:53}];
    const angle=angTo(boss,P)+Math.PI/2;
    const offsets=phase===2?[1,-1]:[Math.random()<.5?-1:1];
    for(const side of offsets){
      const x=P.x+Math.cos(angle)*68*side,y=P.y+Math.sin(angle)*68*side;
      if(roomAt(x,y)===boss.room&&tileAt(x,y)===0) areas.push({x,y,r:42});
    }
  }else{
    const alive=G.enemies.filter(e=>!e.dead&&e.ritualOwner===boss).length;
    const count=Math.min(phase===2?4:3,5-alive);
    areas=TavernBoss.summonSlots(room,P,TILE,count,(x,y)=>!collide({r:13},x,y)
      && G.enemies.every(e=>e.dead||e.room!==boss.room||Math.hypot(x-e.x,y-e.y)>=e.r+16));
    if(!areas.length) return false;
  }
  G.bossCast={boss,room,kind,phase,duration,remaining:duration,areas,safe,second,impact:.24};
  sfx.skill();
  return true;
}

function readyBossArenaSpell(boss,dt){
  if(G.bossCast||G.dying||roomAt(P.x,P.y)!==boss.room) return false;
  const room=G.rooms[boss.room];
  if(!room) return false;
  boss.ritualCd=(boss.ritualCd??3.8)-dt;
  if(boss.ritualCd>0) return false;
  const order=TavernBoss.spellOrder(boss.bossType);
  for(let i=0;i<order.length;i++){
    const selection=order[(boss.ritualIndex||0)%order.length];
    boss.ritualIndex=(boss.ritualIndex||0)+1;
    if(bossArenaCast(boss,selection,room)){
      boss.ritualCd=G.bossCast.phase===2?4.2:5.8;
      return true;
    }
  }
  return false;
}

function updateBossArena(dt){
  const cast=G.bossCast;
  if(!cast) return;
  if(cast.boss.dead){G.bossCast=null;return;}
  if((G.execT||0)>0||(cast.boss.staggerT||0)>0) return;
  if(cast.remaining>0){
    cast.remaining=Math.max(0,cast.remaining-dt);
    if(cast.remaining>0) return;
    const {boss,kind,areas,phase}=cast;
    if(kind==='summon'){
      const minions=phase===2?['skeleton','wolf','goblin','skeleton']:['skeleton','goblin','wolf'];
      areas.forEach((area,index)=>{
        if(collide({r:13},area.x,area.y)||Math.hypot(area.x-P.x,area.y-P.y)<30) return;
        const e=spawnEnemy(minions[index],area.x,area.y,boss.room,true);
        e.active=true; e.roomActive=true; e.affix=null; e.ritualOwner=boss;
        e.wakeT=.5; e.hp*=.82; e.maxhp=e.hp;
        addRing(e.x,e.y,'#d6abfb',34);
      });
    }else{
      for(const area of areas){
        if(area.r){ burst(area.x,area.y,12,'#a9e7ff'); addRing(area.x,area.y,'#a9e7ff',area.r); }
      }
      if(areas.some(area=>TavernBoss.contains(area,P.x,P.y))){
        const durable=P.hp+P.armor;
        hurtPlayer(kind==='inferno'?(phase===2?3.2:2.65):1.45);
        if(kind==='frost'&&P.hp+P.armor<durable&&!G.dying){
          P.freezeT=phase===2?.88:.7;
          addText(P.x,P.y-28,'冻结！','#a9e7ff',15);
        }
      }
      if(kind==='inferno'){ cam.shake=Math.min(cam.shake+2.4,7); sfx.hit(); }
    }
    return;
  }
  cast.impact-=dt;
  if(cast.impact>0) return;
  G.bossCast=null;
  if(cast.kind==='inferno'&&cast.phase===2&&!cast.second&&roomAt(P.x,P.y)===cast.boss.room)
    bossArenaCast(cast.boss,'inferno',cast.room,true);
}
function drawBossArena(ox,oy){
  const cast=G.bossCast;
  if(!cast||(G.execT||0)>0) return;
  ctx.save();
  ctx.translate(ox,oy);
  TavernBoss.draw(ctx,cast,G.time,P);
  ctx.restore();
}
function syncBossSpellHud(){
  const cast=!inLobby&&G?.state==='play'&&!G.dying?G.bossCast:null;
  const frozen=!!(!inLobby&&G?.state==='play'&&P?.freezeT>0);
  const kind=frozen?'frost':cast?.kind;
  const fighting=!!(!inLobby&&G?.state==='play'&&!G.td&&G.boss?.active&&!G.boss.dead&&P&&roomAt(P.x,P.y)===G.boss.room);
  stage.classList.toggle('dungeon-boss-fight',fighting);
  const hud=$('bossCastHud');
  if(hud.hidden===!!kind) hud.hidden=!kind;
  stage.classList.toggle('player-frozen',frozen);
  if(!kind) return;
  const spell=TavernBoss.spells[kind];
  const label=frozen?'冻结 · 暂时无法移动或开火':spell.name+' · '+spell.cue;
  if($('bossCastLabel').textContent!==label) $('bossCastLabel').textContent=label;
  const icon=$('bossCastIcon');
  if(icon.src!==TavernBoss.icons[kind].src) icon.src=TavernBoss.icons[kind].src;
  hud.style.setProperty('--cast-color',spell.color);
  const progress=frozen?Math.min(1,P.freezeT/.88):Math.max(0,cast.remaining/cast.duration);
  $('bossCastProgress').style.transform='scaleX('+progress+')';
}
function bossAI(e,dt,d,a){
  if(G.bossCast?.boss===e||readyBossArenaSpell(e,dt)) return {x:0,y:0};
  let mx=0,my=0;
  e.skillCd=(e.skillCd==null?2.4:e.skillCd)-dt;
  const roomMinions=()=>G.enemies.filter(o=>!o.dead&&o.room===e.room).length;
  /* 冲锋 / 俯冲共用：dashT 期间沿 dash 方向高速直冲，撞到人更疼 */
  if((e.dashT||0)>0){ e.dashT-=dt; moveEntity(e,e.dashDx*(e.dashSpd||430)*dt,e.dashDy*(e.dashSpd||430)*dt);
    if(d<e.r+P.r+3&&e.atkCd<=0){ e.atkCd=0.9; hurtPlayer(2); addText(P.x,P.y-30,'被撞飞！','#ff8a8a',13); }
    return {x:0,y:0}; }
  if(e.bossType==='orc'){
    /* 兽人蛮王：灰绿大兽人抡铁锤——重锤砸地 / 冲锋 / 血少狂怒 */
    if(!e.enraged&&e.hp<e.maxhp*0.4){ e.enraged=true; e.spd*=1.4; addText(e.x,e.y-e.r-24,'蛮王狂怒！速度大涨','#ff5d5d',16); burst(e.x,e.y,14,'#ff5d5d'); sfx.boss(); }
    if(d>e.r+P.r+8){ mx=Math.cos(a); my=Math.sin(a); }
    bossContact(e,dt,d);
    if(e.skillCd<=0){ e.skillCd=rnd(2.3,3.2)/(e.enraged?1.45:1); const idx=(e.skillIdx||0)%2; e.skillIdx=(e.skillIdx||0)+1;
      if(idx===0){ /* 重锤砸地：脚下冲击波 */
        addText(e.x,e.y-e.r-22,'重锤砸地！','#ffb84d',15); addRing(e.x,e.y,'#ffb84d',105); addRing(e.x,e.y,'#ff8a5c',70);
        burst(e.x,e.y+8,18,'#c9a06a'); cam.shake=Math.min(cam.shake+6,11); G.hitstop=Math.max(G.hitstop,0.08); beep(90,0.3,'sawtooth',0.09,-40);
        if(d<108) hurtPlayer(2);
      } else { /* 冲锋 */
        e.dashT=0.5; e.dashSpd=440; e.dashDx=Math.cos(a); e.dashDy=Math.sin(a);
        addText(e.x,e.y-e.r-22,'蛮王冲锋！','#ffb84d',15); burst(e.x,e.y,8,'#cfc8bd');
      } }
  } else if(e.bossType==='toad'){
    /* 巨蛤蟆：一跳一跳地逼近——跳压 / 舌头抓人 / 喷毒液 / 召唤小蛤蟆 */
    if((e.leapT||0)>0){ e.leapT-=dt; const lt=Math.max(0.12,e.leapT); moveEntity(e,(e.leapX-e.x)/lt*dt*1.6,(e.leapY-e.y)/lt*dt*1.6);
      if(e.leapT<=0){ addRing(e.x,e.y,'#8ee06a',96); burst(e.x,e.y,16,'#9aa48e'); cam.shake=Math.min(cam.shake+5,10); beep(110,0.24,'sawtooth',0.08,-50);
        addText(e.x,e.y-e.r-20,'跳压落地！','#8ee06a',14); if(Math.hypot(P.x-e.x,P.y-e.y)<98) hurtPlayer(2); }
      return {x:0,y:0}; }
    e.hopT=(e.hopT||0)-dt;
    if(e.hopT<=0){ e.hopT=0.95; e.hopMoveT=0.34; e.hopDx=Math.cos(a); e.hopDy=Math.sin(a); }
    if((e.hopMoveT||0)>0){ e.hopMoveT-=dt; mx=e.hopDx*2.3; my=e.hopDy*2.3; }
    bossContact(e,dt,d);
    if(e.skillCd<=0){ e.skillCd=rnd(2.4,3.3); const idx=(e.skillIdx||0)%4; e.skillIdx=(e.skillIdx||0)+1;
      if(idx===0){ e.leapT=0.55; e.leapX=P.x; e.leapY=P.y; addText(e.x,e.y-e.r-22,'蛤蟆跳压！快躲开','#8ee06a',15); addRing(P.x,P.y,'#e5484d',60); }
      else if(idx===1){ /* 舌头抓人：把玩家拽到蛤蟆嘴边 */
        if(d>70&&d<245){ G.parts.push({kind:'tongue',x:e.x,y:e.y-6,x2:P.x,y2:P.y-4,t:0.22,max:0.22});
          const pull=Math.min(d-42,95);
          moveEntity(P,-Math.cos(a)*pull,-Math.sin(a)*pull); /* a 是蛤蟆→玩家的方向，取反就是把玩家拽向蛤蟆 */
          hurtPlayer(1); addText(P.x,P.y-28,'被舌头拽住了！','#e88aa0',13); }
        else addText(e.x,e.y-e.r-22,'蛤蟆伸了伸舌头','#8ee06a',12); }
      else if(idx===2){ for(let i=-1;i<=1;i++){ const aa=a+i*0.2; G.ebullets.push({x:e.x,y:e.y-8,vx:Math.cos(aa)*245,vy:Math.sin(aa)*245,dmg:1,r:6,color:'#8ee06a',life:2.4,kind:'poison'}); } addText(e.x,e.y-e.r-22,'喷毒液！','#8ee06a',13); beep(420,0.1,'square',0.03,-160); }
      else { bossSummon(e,'slime',2,9); addText(e.x,e.y-e.r-22,'召唤小蛤蟆！','#8ee06a',13); } }
  } else if(e.bossType==='serpent'){
    /* 云蛇飞龙：会飞——盘旋逼近 / 俯冲 / 喷毒雾 / 召唤风（唤来飞怪 + 一阵推风） */
    const wob=Math.sin(G.time*2.2+e.phase)*0.55;
    if(d>e.r+P.r+16){ mx=Math.cos(a)+Math.cos(a+Math.PI/2)*wob*0.5; my=Math.sin(a)+Math.sin(a+Math.PI/2)*wob*0.5; const l=Math.hypot(mx,my)||1; mx/=l; my/=l; }
    bossContact(e,dt,d);
    if(e.skillCd<=0){ e.skillCd=rnd(2.5,3.4); const idx=(e.skillIdx||0)%3; e.skillIdx=(e.skillIdx||0)+1;
      if(idx===0){ e.dashT=0.46; e.dashSpd=540; e.dashDx=Math.cos(a); e.dashDy=Math.sin(a); addText(e.x,e.y-e.r-22,'飞龙俯冲！','#7fd8ff',15); burst(e.x,e.y,8,'#bfe0ff'); }
      else if(idx===1){ if(!G.fogs) G.fogs=[]; G.fogs.push({x:P.x+rnd(-30,30),y:P.y+rnd(-30,30),r:64,t:5,tick:0}); addText(e.x,e.y-e.r-22,'喷毒雾！','#8ee06a',14);
        for(let i=0;i<3;i++){ const aa=a+rnd(-0.25,0.25); G.ebullets.push({x:e.x,y:e.y-8,vx:Math.cos(aa)*230,vy:Math.sin(aa)*230,dmg:1,r:6,color:'#8ee06a',life:2.2,kind:'poison'}); } }
      else { bossSummon(e,'fly',2,9); const pa=Math.atan2(P.y-e.y,P.x-e.x); moveEntity(P,Math.cos(pa)*34,Math.sin(pa)*34); addText(e.x,e.y-e.r-22,'召唤狂风！','#7fd8ff',14); burst(P.x,P.y,10,'#bfe0ff'); } }
  } else if(e.bossType==='archer'){
    /* 骷髅弓箭手：拉开距离放箭——三连射 / 穿透箭 / 召唤骷髅 */
    if(d>245){ mx=Math.cos(a); my=Math.sin(a); }
    else if(d<165){ mx=-Math.cos(a); my=-Math.sin(a); }
    else { mx=Math.cos(a+Math.PI/2)*Math.sin(G.time*0.9+e.phase)*0.65; my=Math.sin(a+Math.PI/2)*Math.sin(G.time*0.9+e.phase)*0.65; }
    if((e.burstN||0)>0){ e.burstT=(e.burstT||0)-dt;
      if(e.burstT<=0){ e.burstT=0.16; e.burstN--; G.ebullets.push({x:e.x,y:e.y-10,vx:Math.cos(a)*345,vy:Math.sin(a)*345,dmg:1,r:5,color:'#7fe8ff',life:3}); beep(520,0.06,'square',0.025,-180); } }
    if(e.skillCd<=0){ e.skillCd=rnd(2.4,3.3); const idx=(e.skillIdx||0)%3; e.skillIdx=(e.skillIdx||0)+1;
      if(idx===0){ e.burstN=3; e.burstT=0; addText(e.x,e.y-e.r-22,'三连射！','#7fe8ff',14); }
      else if(idx===1){ G.ebullets.push({x:e.x,y:e.y-10,vx:Math.cos(a)*540,vy:Math.sin(a)*540,dmg:2,r:8,color:'#bfe0ff',life:2.6}); addText(e.x,e.y-e.r-22,'穿透箭！','#bfe0ff',15); addRing(e.x,e.y,'#7fe8ff',44); beep(700,0.12,'sine',0.04,-320); }
      else { bossSummon(e,'skeleton',2,10); addText(e.x,e.y-e.r-22,'召唤骷髅！','#c9c2b8',14); } }
  } else if(e.bossType==='paladin'){
    /* 十字军圣骑士：白甲红十字——圣光护盾 / 冲锋 / 圣光新星，半血还会给自己治愈一次 */
    if(d>e.r+P.r+8){ mx=Math.cos(a); my=Math.sin(a); }
    bossContact(e,dt,d);
    if(!e.healed&&e.hp<e.maxhp*0.5){ e.healed=true; const hh=Math.round(e.maxhp*0.15); e.hp=Math.min(e.maxhp,e.hp+hh); addText(e.x,e.y-e.r-24,'圣光治愈 +'+hh,'#ffe98a',15); addRing(e.x,e.y,'#ffe98a',70); sfx.level(); }
    if(e.skillCd<=0){ e.skillCd=rnd(2.6,3.4); const idx=(e.skillIdx||0)%3; e.skillIdx=(e.skillIdx||0)+1;
      if(idx===0){ e.shieldHp=Math.round(e.maxhp*0.3); addText(e.x,e.y-e.r-22,'圣光护盾！先打破它','#ffe98a',15); addRing(e.x,e.y,'#7fe8ff',56); beep(880,0.14,'sine',0.04,-220); }
      else if(idx===1){ e.dashT=0.45; e.dashSpd=460; e.dashDx=Math.cos(a); e.dashDy=Math.sin(a); addText(e.x,e.y-e.r-22,'圣骑士冲锋！','#ffe98a',15); burst(e.x,e.y,8,'#ffe98a'); }
      else { for(let i=0;i<8;i++){ const aa=i/8*Math.PI*2; G.ebullets.push({x:e.x,y:e.y-6,vx:Math.cos(aa)*215,vy:Math.sin(aa)*215,dmg:1,r:5,color:'#ffe98a',life:2.4}); } addText(e.x,e.y-e.r-22,'圣光新星！','#ffe98a',15); addRing(e.x,e.y,'#ffe98a',64); beep(660,0.16,'triangle',0.05,-160); } }
  } else if(e.bossType==='darkknight'){
    /* 黑骑士：漆黑重甲——影袭突进 / 召唤骷髅骑士 / 暗影箭 */
    if(d>e.r+P.r+8){ mx=Math.cos(a); my=Math.sin(a); }
    bossContact(e,dt,d);
    if(e.skillCd<=0){ e.skillCd=rnd(2.3,3.1); const idx=(e.skillIdx||0)%3; e.skillIdx=(e.skillIdx||0)+1;
      if(idx===0){ e.dashT=0.42; e.dashSpd=530; e.dashDx=Math.cos(a); e.dashDy=Math.sin(a); addText(e.x,e.y-e.r-22,'黑骑士影袭！','#b07fe8',15); burst(e.x,e.y,10,'#4a3566'); }
      else if(idx===1){ bossSummon(e,'skeleton',2,10); addText(e.x,e.y-e.r-22,'召唤骷髅骑士！','#c9c2b8',14); }
      else { for(let i=-1;i<=1;i++){ const aa=a+i*0.22; G.ebullets.push({x:e.x,y:e.y-8,vx:Math.cos(aa)*265,vy:Math.sin(aa)*265,dmg:1,r:6,color:'#b07fe8',life:2.4}); } addText(e.x,e.y-e.r-22,'暗影箭！','#b07fe8',14); beep(300,0.12,'sawtooth',0.04,120); } }
  } else if(e.bossType==='lich'){
    /* 巫妖法师：保持距离施法——闪烁换位 / 召唤亡魂 / 寒霜散射 */
    if(d>230){ mx=Math.cos(a); my=Math.sin(a); }
    else if(d<150){ mx=-Math.cos(a); my=-Math.sin(a); }
    else { mx=Math.cos(a+Math.PI/2)*Math.sin(G.time*0.8+e.phase)*0.6; my=Math.sin(a+Math.PI/2)*Math.sin(G.time*0.8+e.phase)*0.6; }
    if(e.skillCd<=0){ e.skillCd=rnd(2.4,3.2); const idx=(e.skillIdx||0)%3; e.skillIdx=(e.skillIdx||0)+1;
      if(idx===0){ burst(e.x,e.y,14,'#b07fe8'); const ba=a+rnd(-0.7,0.7), bd2=150; const nx=e.x+Math.cos(ba)*bd2, ny=e.y+Math.sin(ba)*bd2; if(!collide(e,nx,ny)){ e.x=nx; e.y=ny; } burst(e.x,e.y,14,'#b07fe8'); addText(e.x,e.y-e.r-22,'巫妖闪烁！','#b07fe8',14); }
      else if(idx===1){ bossSummon(e,Math.random()<0.5?'skeleton':'ghost',2,10); addText(e.x,e.y-e.r-22,'召唤亡魂！','#b07fe8',14); }
      else { for(let i=-2;i<=2;i++){ const aa=a+i*0.16; G.ebullets.push({x:e.x,y:e.y-8,vx:Math.cos(aa)*250,vy:Math.sin(aa)*250,dmg:1,r:5,color:'#7fd8ff',life:2.4}); } addText(e.x,e.y-e.r-22,'寒霜散射！','#7fd8ff',14); beep(740,0.1,'sine',0.035,-260); } }
  } else if(e.bossType==='gargoyle'){
    /* 巨型石像鬼：石像形态（免疫+回血）/ 飞扑砸地 / 碎石散射 */
    if((e.stoneT||0)>0){ e.stoneT-=dt; e.hp=Math.min(e.maxhp,e.hp+e.maxhp*0.025*dt); if(Math.random()<dt*3) burst(e.x,e.y,1,'#b0aa99'); return {x:0,y:0}; }
    if((e.gLeapT||0)>0){ e.gLeapT-=dt; const lt=Math.max(0.12,e.gLeapT); moveEntity(e,(e.leapX-e.x)/lt*dt*1.6,(e.leapY-e.y)/lt*dt*1.6);
      if(e.gLeapT<=0){ addRing(e.x,e.y,'#b0aa99',100); burst(e.x,e.y,18,'#8d929e'); cam.shake=Math.min(cam.shake+6,11); beep(100,0.26,'sawtooth',0.08,-45);
        addText(e.x,e.y-e.r-20,'石像鬼砸地！','#b0aa99',14); if(Math.hypot(P.x-e.x,P.y-e.y)<102) hurtPlayer(2); }
      return {x:0,y:0}; }
    if(d>e.r+P.r+8){ mx=Math.cos(a); my=Math.sin(a); }
    bossContact(e,dt,d);
    if(e.skillCd<=0){ e.skillCd=rnd(2.6,3.4); const idx=(e.skillIdx||0)%3; e.skillIdx=(e.skillIdx||0)+1;
      if(idx===0){ e.stoneT=2.2; addText(e.x,e.y-e.r-22,'石像形态！打不动，还在回血','#b0aa99',15); addRing(e.x,e.y,'#b0aa99',52); beep(180,0.2,'square',0.05,-60); }
      else if(idx===1){ e.gLeapT=0.55; e.leapX=P.x; e.leapY=P.y; addText(e.x,e.y-e.r-22,'石像鬼飞扑！快躲开','#b0aa99',15); addRing(P.x,P.y,'#e5484d',62); }
      else { for(let i=-2;i<=2;i++){ const aa=a+i*0.18; G.ebullets.push({x:e.x,y:e.y-6,vx:Math.cos(aa)*255,vy:Math.sin(aa)*255,dmg:1,r:6,color:'#b0aa99',life:2.2}); } addText(e.x,e.y-e.r-22,'碎石散射！','#b0aa99',14); } }
  } else if(e.bossType==='plague'){
    /* 瘟疫医生：鸦喙面具——喷毒雾 / 瘟疫药瓶 / 召唤鸦群，始终和玩家保持距离放毒 */
    if(d>225){ mx=Math.cos(a); my=Math.sin(a); }
    else if(d<150){ mx=-Math.cos(a); my=-Math.sin(a); }
    else { mx=Math.cos(a+Math.PI/2)*Math.sin(G.time*0.85+e.phase)*0.6; my=Math.sin(a+Math.PI/2)*Math.sin(G.time*0.85+e.phase)*0.6; }
    if(e.skillCd<=0){ e.skillCd=rnd(2.4,3.2); const idx=(e.skillIdx||0)%3; e.skillIdx=(e.skillIdx||0)+1;
      if(idx===0){ if(!G.fogs) G.fogs=[]; G.fogs.push({x:P.x+rnd(-24,24),y:P.y+rnd(-24,24),r:66,t:5,tick:0}); addText(e.x,e.y-e.r-22,'瘟疫毒雾！','#7fe8a8',15); }
      else if(idx===1){ for(let i=-1;i<=1;i++){ const aa=a+i*0.2; G.ebullets.push({x:e.x,y:e.y-8,vx:Math.cos(aa)*250,vy:Math.sin(aa)*250,dmg:1,r:6,color:'#57d977',life:2.4,kind:'poison'}); } addText(e.x,e.y-e.r-22,'瘟疫药瓶！','#7fe8a8',14); beep(420,0.1,'square',0.03,-160); }
      else { bossSummon(e,'bat',3,11); addText(e.x,e.y-e.r-22,'鸦群来袭！','#7fe8a8',14); } }
  }
  return {x:mx,y:my};
}

/* ================= 更新 ================= */
function keysMove(){
  let x=0,y=0;
  if(keys['KeyA']||keys['ArrowLeft'])x-=1; if(keys['KeyD']||keys['ArrowRight'])x+=1;
  if(keys['KeyW']||keys['ArrowUp'])y-=1; if(keys['KeyS']||keys['ArrowDown'])y+=1;
  const l=Math.hypot(x,y); if(l>0){x/=l;y/=l;}
  return {x,y};
}
function nearestEnemy(range){
  let best=null,bd=range*range;
  G.enemies.forEach(e=>{ if(!e.dead&&e.active){ const d=dist2(e,P); if(d<bd){bd=d;best=e;} }});
  return best;
}
/* 手动瞄准的开火门槛：瞄准方向的扇形里真有敌人才发射（贴脸的敌人不限方向） */
function targetInAim(td){
  return !!(G&&P&&TavernInput.canAttack(P,G.enemies,td));
}
function autoAim(td){
  const blockedByWalls=td||P.weapon.type!=='staff'||!P.weapon.phase;
  const target=TavernInput.autoTarget(P,G.enemies,td,enemy=>{
    if(!blockedByWalls) return true;
    const dx=enemy.x-P.x, dy=enemy.y-P.y;
    const steps=Math.ceil(Math.hypot(dx,dy)/8);
    for(let i=1;i<=steps;i++) if(tileAt(P.x+dx*i/steps,P.y+dy*i/steps)>=1) return false;
    return true;
  });
  if(!target) return false;
  P.face=angTo(P,target);
  return true;
}
function update(dt){
  if(!G||G.state!=='play') return;
  G.time+=dt;
  /* 死亡演出 0.7 秒：全场停住，只推进倒地化光的粒子/文字/冲击环 */
  if(G.dying){
    P.deadAnim=Math.max(0,(P.deadAnim||0.7)-dt);
    G.parts=G.parts.filter(p=>{ p.t-=dt; if(p.vx){ p.x+=p.vx*dt; p.y+=p.vy*dt; } return p.t>0; });
    G.texts=G.texts.filter(t=>{ t.t-=dt; t.y-=34*dt; return t.t>0; });
    G.rings=G.rings.filter(r=>{ r.t-=dt; return r.t>0; });
    cam.shake=Math.max(0,cam.shake-dt*26);
    return;
  }
  /* Boss 出场 2 秒：全场定格，只剩名牌与震屏 */
  if(G.introT>0){ G.introT-=dt; cam.shake=Math.max(cam.shake,3); if(G.introT<=0){ const bi=$('bossIntro'); if(bi) bi.classList.remove('on'); } return; }
  if((G.execT||0)>0) G.execT-=dt; /* 处决时间：敌人冻结（在敌人循环里判定），玩家照常输出 */
  updateThreats(dt);
  updateBossArena(dt);
  updateGuide(dt);
  updateObjective(dt);
  /* 毒雾区（云蛇飞龙喷的）：站在里面持续掉血 */
  if(G.fogs&&G.fogs.length){ G.fogs=G.fogs.filter(f=>{ f.t-=dt;
    if(Math.hypot(P.x-f.x,P.y-f.y)<f.r){ f.tick=(f.tick||0)-dt; if(f.tick<=0){ f.tick=0.6; hurtPlayer(1); addText(P.x,P.y-24,'毒雾！','#8ee06a',11); } }
    if(Math.random()<0.4) G.parts.push({kind:'ambient',x:f.x+rnd(-f.r,f.r)*0.7,y:f.y+rnd(-f.r,f.r)*0.5,vx:rnd(-4,4),vy:rnd(-16,-8),t:0.8,max:0.8,color:'#57d977',size:rnd(2.4,4.4)});
    return f.t>0; }); }
  /* ===== 技能三选一的持续型技能：寒霜新星 / 陨星 / 荆棘反甲 / 法师法阵 ===== */
  if(G.buffs.nova){ G.novaT=(G.novaT==null?6:G.novaT)-dt;
    if(G.novaT<=0){ G.novaT=6; addRing(P.x,P.y,'#7fd8ff',130);
      G.enemies.slice().forEach(e=>{ if(!e.dead&&e.active&&dist2(e,P)<130*130){ e.slowT=Math.max(e.slowT,1.4); damageEnemy(e,14*G.buffs.dmg,P.face,0,3); G.parts.push({x:e.x,y:e.y-24,kind:'bolt',t:0.16,max:0.16}); } });
      addText(P.x,P.y-34,'寒霜新星！','#7fd8ff',14); } }
  if(G.buffs.meteor){ G.meteorT=(G.meteorT==null?9:G.meteorT)-dt;
    if(G.meteorT<=0){ G.meteorT=9; const cand=G.enemies.filter(e=>!e.dead&&e.active&&dist2(e,P)<480*480).sort((a,b)=>dist2(a,P)-dist2(b,P))[0];
      if(cand){ burst(cand.x,cand.y,22,'#ffb84d'); burst(cand.x,cand.y,12,'#ff6b4a'); addRing(cand.x,cand.y,'#ff8a5c',95); addDecal(cand.x,cand.y,'scorch'); cam.shake=Math.min(cam.shake+4,9);
        G.enemies.slice().forEach(e=>{ if(!e.dead&&dist2(e,cand)<95*95) damageEnemy(e,42*G.buffs.dmg,0,0,8); });
        addText(cand.x,cand.y-34,'☄ 陨星坠落！','#ffb84d',15); } } }
  if(G.buffs.thornDps){ G.enemies.slice().forEach(e=>{ if(!e.dead&&e.active&&dist2(e,P)<62*62){ e.hp-=G.buffs.thornDps*dt; e.hitT=Math.max(e.hitT,0.05); if(e.hp<=0) killEnemy(e); } }); }
  if(P.circle){ P.circle.t-=dt;
    if(P.circle.t<=0){ P.circle=null; P.inCircle=false; }
    else { P.inCircle=Math.hypot(P.x-P.circle.x,P.y-P.circle.y)<P.circle.r; if(P.inCircle) P.energy=Math.min(P.maxen,P.energy+26*dt); } }
  /* 灵兽 / 召唤物：追最近的活怪撕咬 */
  if(G.allies) G.allies.forEach(a=>{
    if(a.dead) return;
    a.lifeT-=dt; if(a.lifeT<=0){ a.dead=true; burst(a.x,a.y,6,'#7fe8a8'); return; }
    a.atkCd-=dt;
    let tgt=null,bd=1e18; G.enemies.forEach(e=>{ if(!e.dead&&e.active){ const d=dist2(e,a); if(d<bd){bd=d;tgt=e;} } });
    if(!tgt){ const a2=Math.atan2(P.y-a.y,P.x-a.x); if(Math.hypot(P.x-a.x,P.y-a.y)>44) moveEntity(a,Math.cos(a2)*170*dt,Math.sin(a2)*170*dt); return; }
    const d=Math.sqrt(bd), a2=Math.atan2(tgt.y-a.y,tgt.x-a.x);
    if(d>tgt.r+a.r+3) moveEntity(a,Math.cos(a2)*205*dt,Math.sin(a2)*205*dt);
    else if(a.atkCd<=0){ a.atkCd=0.75; damageEnemy(tgt, 8*G.buffs.dmg, a2, 0, 2); burst(tgt.x,tgt.y,3,'#7fe8a8'); }
  });
  if(G.allies) G.allies=G.allies.filter(a=>!a.dead);
  if(G.hitmarks) G.hitmarks=G.hitmarks.filter(m=>{ m.t-=dt; return m.t>0; });
  /* --- 玩家 --- */
  let mv=keysMove();
  if(stickL.active&&(Math.abs(stickL.dx)>0.06||Math.abs(stickL.dy)>0.06)){ mv=stickVec(); }
  P.freezeT=Math.max(0,(P.freezeT||0)-dt);
  if(P.freezeT>0) mv={x:0,y:0};
  const spd=P.speed*G.buffs.speed*comboSpdMul()*(P.stealth>0?1.3:1)*((P.webT||0)>0?0.55:1);
  P.webT=Math.max(0,(P.webT||0)-dt);
  if(P.rollT>0){ P.rollT-=dt; moveEntity(P, P.rollDx*600*dt, P.rollDy*600*dt); }
  else moveEntity(P, mv.x*spd*dt, mv.y*spd*dt);
  if(mv.x||mv.y){ P.walkT+=dt*10; P.idleT=0;
    P.dustT=(P.dustT||0)-dt;
    /* 脚步性格：骑士步子沉、灰大；刺客步子快、灰小；其余居中（法师是飘的，几乎不扬灰） */
    const dustGap=P.hero.id==='assassin'?0.09:(P.hero.id==='knight'?0.19:0.14);
    if(P.dustT<=0){ P.dustT=dustGap; const ds=P.hero.id==='knight'?rnd(3,4.6):(P.hero.id==='mage'?rnd(1.2,2):rnd(2,3.6)); G.parts.push({x:P.x+rnd(-6,6),y:P.y+13,vx:rnd(-14,14),vy:rnd(-26,-8),t:0.34,max:0.34,color:'rgba(190,175,150,.8)',size:ds}); }
  } else {
    P.idleT=(P.idleT||0)+dt;
    /* 待机小动作的火花：骑士擦剑 / 法师转杖 / 刺客转匕首 / 游侠试弦——偶尔在武器处冒一点光 */
    if(P.idleT>1.4&&Math.random()<dt*1.4){ const wx=P.x+Math.cos(P.face)*16, wy=P.y+Math.sin(P.face)*13;
      G.parts.push({x:wx+rnd(-3,3),y:wy+rnd(-3,3),vx:rnd(-6,6),vy:rnd(-16,-6),t:0.4,max:0.4,color:P.hero.id==='mage'?'#c39bff':'#ffe98a',size:rnd(1.6,2.6)}); }
  }
  /* 低血喘气：血量见底时头顶冒汗珠，提醒玩家该撤了 */
  if(P.hp>0&&P.hp<=Math.ceil(P.maxhp*0.3)&&Math.random()<dt*1.3) G.parts.push({kind:'ambient',x:P.x+10,y:P.y-17,vx:5,vy:12,t:0.5,max:0.5,color:'#7fd8ff',size:2.4});
  P.hurtT=Math.max(0,P.hurtT-dt); P.invuln=Math.max(0,P.invuln-dt);
  P.hurtLean=Math.max(0,(P.hurtLean||0)-dt); P.rollCd=Math.max(0,(P.rollCd||0)-dt);
  P.atkStageT=Math.max(0,(P.atkStageT||0)-dt); if(P.atkStageT<=0) P.atkStage=0;
  P.shieldT=Math.max(0,(P.shieldT||0)-dt); P.backstabT=Math.max(0,(P.backstabT||0)-dt);
  if(P.rollT<=0) P.rollBonusT=Math.max(0,(P.rollBonusT||0)-dt);
  P.skillCd=Math.max(0,P.skillCd-dt); P.dual=Math.max(0,P.dual-dt); P.stealth=Math.max(0,P.stealth-dt);
  P.swingT=Math.max(0,P.swingT-dt); P.recoil=Math.max(0,(P.recoil||0)-dt*7);
  P.armorDelay-=dt;
  if(P.armorDelay<=0&&P.armor<P.maxar){ P.armor=Math.min(P.maxar,P.armor+dt*0.66); }
  P.energy=Math.min(P.maxen, P.energy + dt*(P.weapon.type==='staff'?13:11)*G.buffs.enRegen);
  let firing=false;
  if(SETTINGS.autoFire) firing=autoAim(false);
  else if(stickR.active&&(Math.abs(stickR.dx)>0.25||Math.abs(stickR.dy)>0.25)){
    P.face=Math.atan2(stickR.dy,stickR.dx); firing=true;
    if(SETTINGS.aimAssist){ const ne=nearestEnemy(340); // 可选吸附：开了才轻微修正
      if(ne){ const ta=angTo(P,ne); let da=ta-P.face; while(da>Math.PI)da-=2*Math.PI; while(da<-Math.PI)da+=2*Math.PI; if(Math.abs(da)<0.6) P.face=ta; } }
  } else if(mouse.down){
    const wx=cam.x+mouse.x, wy=cam.y+mouse.y;
    P.face=Math.atan2(wy-P.y,wx-P.x);
    if(SETTINGS.aimAssist){ const ne=nearestEnemy(360);
      if(ne){ const ta=angTo(P,ne); let da=ta-P.face; while(da>Math.PI)da-=2*Math.PI; while(da<-Math.PI)da+=2*Math.PI; if(Math.abs(da)<0.22) P.face=ta; } }
    firing=true;
  } else {
    if(mv.x||mv.y) P.face=Math.atan2(mv.y,mv.x);
  }
  /* 有敌人了才发射：瞄准方向上没敌人就不开火，不空放、不耗能量 */
  if(P.freezeT>0||(firing&&!SETTINGS.autoFire&&!targetInAim(false))) firing=false;
  G.aiming=firing;
  if(firing) playerShoot(dt); else P.fireCd=Math.min(P.fireCd,0.05);
  // 刺客现身暴击标记
  if(P.stealth>0&&firing) P.stealth=0;
  /* --- 敌人 --- */
  const pxRoom = roomAt(P.x,P.y);
  flockGrid.rebuild(G.enemies);
  G.enemies.forEach(e=>{
    if(e.dead) return;
    const room=G.rooms[e.room];
    if(!e.active){
      if((room&&pxRoom===e.room)||dist2(e,P)<240*240) { e.active=true; e.roomActive=true; e.wakeT=0.55; if((e.kind==='boss'||e.miniBoss)&&!e.introDone){ e.introDone=true; MUS.mode='boss'; document.getElementById('bossBar').classList.add('on'); sfx.boss(); bossIntro(e.name); } }
      else return;
    }
    e.hitT=Math.max(0,e.hitT-dt); e.hurtLean=Math.max(0,(e.hurtLean||0)-dt); e.atkCd-=dt; e.shootCd-=dt;
    /* Boss 架势崩坏：踉跄 2 秒动不了（星星直冒），这 2 秒受到的伤害翻倍 */
    if((e.staggerT||0)>0){ e.staggerT-=dt;
      if(Math.random()<dt*7) G.parts.push({x:e.x+rnd(-15,15),y:e.y-e.r-9,vx:0,vy:-13,t:0.4,max:0.4,color:'#ffe066',size:2.6});
      if(e.kind==='boss'||e.miniBoss) updateBossBars(e);
      return; }
    if((G.execT||0)>0) return; /* 处决时间：全场敌人冻结 */
    if(e.burnT>0){ e.burnT-=dt; e.burnTick-=dt; if(e.burnTick<=0){ e.burnTick=0.5; e.hp-=3; addText(e.x,e.y-e.r-4,'3','#ff8a5c'); if(e.hp<=0){killEnemy(e);return;} } }
    if(e.poisonT>0){ e.poisonT-=dt; e.poisonTick-=dt; if(e.poisonTick<=0){ e.poisonTick=0.5; e.hp-=2; addText(e.x,e.y-e.r-4,'毒 2','#7fe8a8'); if(e.hp<=0){killEnemy(e);return;} } }
    /* 词缀行为：回血（每秒回 2.5% 上限）/ 瞬移（周期性闪到玩家侧方）/ 刷怪源（周期性生小怪） */
    e.scatterT=Math.max(0,(e.scatterT||0)-dt); e.markT=Math.max(0,(e.markT||0)-dt);
    if(e.affix==='regen'&&e.hp<e.maxhp){ e.hp=Math.min(e.maxhp,e.hp+e.maxhp*0.025*dt); if(Math.random()<dt*2) G.parts.push({kind:'ambient',x:e.x+rnd(-8,8),y:e.y-14,vx:0,vy:-14,t:0.5,max:0.5,color:'#57d977',size:2.2}); }
    affixPassive(e,dt);
    if(e.affix==='blink'){ e.blinkT=(e.blinkT==null?3:e.blinkT)-dt;
      if(e.blinkT<=0){ e.blinkT=rnd(2.8,4.2); burst(e.x,e.y,8,'#b07fe8');
        const ba=rnd(0,6.28), bx=P.x+Math.cos(ba)*120, by=P.y+Math.sin(ba)*120;
        if(!collide(e,bx,by)){ e.x=bx; e.y=by; } burst(e.x,e.y,8,'#b07fe8'); addText(e.x,e.y-e.r-16,'瞬移！','#c39bff',11); } }
    if(e.affix==='source'){ e.srcT=(e.srcT==null?5:e.srcT)-dt;
      if(e.srcT<=0){ e.srcT=6; const alive=G.enemies.filter(o=>!o.dead&&o.room===e.room).length;
        if(alive<9){ const s=spawnEnemy('slime',e.x+rnd(-40,40),e.y+rnd(-40,40),e.room); s.active=true; s.roomActive=true; s.affix=null; addText(e.x,e.y-e.r-16,'刷怪！','#ffd94d',11); addRing(e.x,e.y,'#f5c542',30); } } }
    /* 角色动态追踪：步频按真实位移推进；atkCd/shootCd 跳变=刚出手，触发攻击前冲/施法后坐 */
    { const _mx=e.x-(e._lx==null?e.x:e._lx), _my=e.y-(e._ly==null?e.y:e._ly); e._lx=e.x; e._ly=e.y;
      const _md=Math.hypot(_mx,_my); e.walkPh=(e.walkPh||0)+_md*0.115; e.moveAmt=_md>0.02?Math.min(1,_md*2.4):Math.max(0,(e.moveAmt||0)-dt*6);
      if(e._pa===undefined){ e._pa=e.atkCd; e._ps=e.shootCd; }
      if(e.atkCd>e._pa+0.35) e.lungeT=0.22; if(e.shootCd>e._ps+0.35) e.castT=0.2;
      e._pa=e.atkCd; e._ps=e.shootCd; e.lungeT=Math.max(0,(e.lungeT||0)-dt); e.castT=Math.max(0,(e.castT||0)-dt); }
    if(e.wakeT>0){ e.wakeT-=dt; return; }
    e.runeFreezeUntil=Math.max(0,(e.runeFreezeUntil||0)-dt);
    if(e.freezeT>0){ e.freezeT-=dt; return; }
    if(e.slowT>0)e.slowT-=dt;
    const d=Math.sqrt(dist2(e,P)), a=angTo(e,P);
    const slowMul=e.slowT>0?0.45:1;
    let mx=0,my=0;
    const stealthHide = P.stealth>0;
    if(!stealthHide && e.bossType){
      const bm=bossAI(e,dt,d,a); mx=bm.x; my=bm.y;
    } else if(!stealthHide){
      if(e.kind==='skeleton'||e.kind==='mage'){
        if(d>230){ mx=Math.cos(a); my=Math.sin(a); }
        else if(d<150){ mx=-Math.cos(a); my=-Math.sin(a); }
        else { mx=Math.cos(a+Math.PI/2)*Math.sin(G.time*0.8+e.phase)*0.6; my=Math.sin(a+Math.PI/2)*Math.sin(G.time*0.8+e.phase)*0.6; }
        if(e.shootCd<=0 && d<330){
          e.shootCd=EDEF[e.kind].shoot*rnd(0.85,1.2);
          const bs=e.kind==='mage'?200:250;
          G.ebullets.push({x:e.x,y:e.y,vx:Math.cos(a)*bs,vy:Math.sin(a)*bs,dmg:e.elite?1.3:1,r:5,color:e.kind==='mage'?'#c39bff':'#e8e6da',life:3,homing:e.kind==='mage'?0.5:0});
          beep(340,0.08,'square',0.02,-120);
        }
      } else if(e.kind==='boss'){
        if(d>90){ mx=Math.cos(a); my=Math.sin(a); }
        e.phase+=dt;
        if(e.shootCd<=0){
          e.shootCd=1.5;
          const mode=irnd(0,2);
          if(mode===0){ for(let i=0;i<10;i++){ const aa=i/10*Math.PI*2+e.phase; G.ebullets.push({x:e.x,y:e.y,vx:Math.cos(aa)*170,vy:Math.sin(aa)*170,dmg:1,r:5,color:'#ff5d7a',life:3.4}); } }
          else if(mode===1){ for(let i=-1;i<=1;i++){ const aa=a+i*0.22; G.ebullets.push({x:e.x,y:e.y,vx:Math.cos(aa)*280,vy:Math.sin(aa)*280,dmg:1,r:5,color:'#ffd94d',life:2.6}); } }
          else { const s=spawnEnemy('slime',e.x+rnd(-50,50),e.y+rnd(-50,50),e.room); s.active=true; }
          beep(120,0.2,'sawtooth',0.05,-40);
        }
        if(d<e.r+P.r+4&&e.atkCd<=0){ e.atkCd=0.9; hurtPlayer(1); }
      } else if(e.kind==='bat'){
        e.wob+=dt*6; mx=Math.cos(a)+Math.cos(e.wob)*0.5; my=Math.sin(a)+Math.sin(e.wob)*0.5;
        const l=Math.hypot(mx,my)||1; mx/=l;my/=l;
        if(d<e.r+P.r+2&&e.atkCd<=0){ e.atkCd=e.elite?1.2:0.8; hurtPlayer(1); }
      } else if(e.kind==='spider'){
        if(d>110){ mx=Math.cos(a); my=Math.sin(a); }
        else if(d<70){ mx=-Math.cos(a); my=-Math.sin(a); }
        if(e.shootCd<=0 && d<280){
          e.shootCd=EDEF.spider.shoot*rnd(0.85,1.2);
          G.ebullets.push({x:e.x,y:e.y,vx:Math.cos(a)*190,vy:Math.sin(a)*190,dmg:0,r:6,color:'#c9f5d4',life:2.6,kind:'web'});
          beep(500,0.07,'square',0.018,-200);
        }
        if(d<e.r+P.r+2&&e.atkCd<=0){ e.atkCd=e.elite?.92:.85; hurtPlayer(e.dmg); }
      } else if(e.kind==='wolf'){
        e.pounceCd-=dt;
        if(e.pounceT>0){ e.pounceT-=dt; mx=e.pounceDx*3.1; my=e.pounceDy*3.1; }
        else{
          mx=Math.cos(a); my=Math.sin(a);
          if(e.pounceCd<=0 && d>90 && d<230){ e.pounceCd=rnd(2.2,3.4); e.pounceT=0.32; e.pounceDx=Math.cos(a); e.pounceDy=Math.sin(a); burst(e.x,e.y,4,'#cfc8bd'); beep(220,0.09,'sawtooth',0.025,-60); }
        }
        if(d<e.r+P.r+2&&e.atkCd<=0){ e.atkCd=e.elite?.92:.85; hurtPlayer(e.dmg); burst(P.x,P.y,5,'#e5484d'); }
      } else {
        mx=Math.cos(a); my=Math.sin(a);
        if(d<e.r+P.r+2&&e.atkCd<=0){ e.atkCd=e.elite?.92:.85; hurtPlayer(e.dmg); burst(P.x,P.y,5,'#e5484d'); }
      }
    } else { e.wob+=dt; mx=Math.cos(e.wob)*0.3; my=Math.sin(e.wob)*0.3; }
    /* 敌群聚合/散开：小怪成群涌动（flockForce），被打散后缓过来再聚拢；飞行与 Boss 不参与 */
    if(!e.bossType&&e.kind!=='boss'&&e.kind!=='bat'&&e.kind!=='fly'&&(mx||my)){
      const f=flockForce(e); mx=mx*0.72+f.x*0.5; my=my*0.72+f.y*0.5;
      const fl=Math.hypot(mx,my); if(fl>1.35){ mx=mx/fl*1.35; my=my/fl*1.35; }
    }
    // 敌人之间轻微分离
    moveEntity(e, mx*e.spd*slowMul*dt, my*e.spd*slowMul*dt);
    if(e.kind==='boss'||e.miniBoss) updateBossBars(e);
  });
  /* --- 子弹 --- */
  stepBullets(G.bullets,dt,true);
  stepBullets(G.ebullets,dt,false);
  /* --- 拾取物 --- */
  G.pickups=G.pickups.filter(pk=>{
    pk.t+=dt;
    const d=Math.sqrt(dist2(pk,P));
    if(d<110){ const a=angTo(pk,P); pk.x+=Math.cos(a)*260*dt; pk.y+=Math.sin(a)*260*dt; }
    else { pk.x+=(pk.vx||0)*dt; pk.y+=(pk.vy||0)*dt; pk.vx*=0.9; pk.vy*=0.9; }
    if(d<24){
      if(pk.kind==='coin'){ G.coins++; G.coinTotal++; sfx.coin(); }
      if(pk.kind&&pk.kind.indexOf('mat')===0){ const m=MATS[+pk.kind.slice(3)]; if(m){ META.mats[m.id]++; savePersist(); addText(P.x,P.y-24,m.name+' +1',m.color); } sfx.pickup(); }
      if(pk.kind==='energy'){ const amt=pk.amt||(P.weapon.type==='staff'?12:8); P.energy=Math.min(P.maxen,P.energy+amt); addText(P.x,P.y-24,'+'+amt+' ⚡','#7fd8ff'); addRing(P.x,P.y,'#7fd8ff',22); burst(P.x,P.y,5,'#7fd8ff'); sfx.pickup(); }
      if(pk.kind==='heart'){ if(P.hp<P.maxhp){P.hp++; addText(P.x,P.y-24,'+1 ❤','#ff8a9d');} else {G.coins+=5;G.coinTotal+=5; addText(P.x,P.y-24,'满血 · +5 金币','#f5c542');} addRing(P.x,P.y,'#ff8a9d',24); burst(P.x,P.y,6,'#ff8a9d'); sfx.pickup(); }
      updateHUD(); return false;
    }
    return pk.t<40;
  });
  G.drops.forEach(d=>d.t+=dt);
  G.chests.forEach(c=>c.t+=dt);
  G.portal.t+=dt;
  /* --- 粒子/文字/挥砍 --- */
  G.parts=G.parts.filter(p=>{ p.t-=dt; if(p.vx){p.x+=p.vx*dt;p.y+=p.vy*dt; if(p.kind!=='wisp'&&p.kind!=='smoke'&&p.kind!=='ambient'&&p.kind!=='fog'&&p.kind!=='ghost')p.vy+=300*dt;} return p.t>0; });
  /* 连击衰减 + 按层环境粒子：1 层萤火 / 2 层落雪 / 3 层余烬 / 9-10 层灰烬 / 其余浮尘 */
  if(G.comboT>0){ G.comboT-=dt; if(G.comboT<=0) G.combo=0; }
  G.ambT-=dt;
  if(G.ambT<=0){ G.ambT=0.24;
    const amb={1:['#a8e063',-14],2:['#eaf9ff',16],3:['#ff8a5c',-20],9:['#9a958a',12],10:['#9a958a',12]}[G.floor]||['rgba(200,190,170,.55)',-6];
    G.parts.push({kind:'ambient',x:P.x+rnd(-VW/2,VW/2),y:P.y+rnd(-VH/2,VH/2),vx:rnd(-8,8),vy:amb[1],t:rnd(1.4,2.6),max:2.6,color:amb[0],size:rnd(1.6,3)});
    /* 雾气层：2 层寒雾 / 3 层热雾 / 9-10 层灰雾，整团软雾贴地飘移 */
    if((G.floor===2||G.floor===3||G.floor===9||G.floor===10)&&Math.random()<0.55)
      G.parts.push({kind:'fog',x:P.x+rnd(-VW/2-70,VW/2+70),y:P.y+rnd(-VH/2,VH/2),vx:rnd(7,16),vy:rnd(-2,2),t:rnd(3,5),max:5,size:rnd(50,95)});
  }
  G.rings=G.rings.filter(r=>{ r.t-=dt; return r.t>0; });
  G.decals=G.decals.filter(d=>{ d.t-=dt; return d.t>0; });
  G.texts=G.texts.filter(t=>{ t.t-=dt; t.y-=34*dt; return t.t>0; });
  G.slashes=G.slashes.filter(s=>{ s.t-=dt; return s.t>0; });
  /* --- 交互提示 --- */
  updatePrompt();
  /* --- 房间访问 --- */
  if(pxRoom>=0){ const rr2=G.rooms[pxRoom]; if(!rr2.visited&&rr2.special){ const sn={chest:'宝箱房',shop:'商店房 · 有神秘商人',challenge:'挑战房 · 清空有大奖',wish:'许愿池的房间',hidden:'隐藏房！'}[rr2.special]; if(sn) showToast('✦ '+sn); } rr2.visited=true; }
  /* --- 相机 --- */
  cam.x=clamp(P.x-VW/2,0,Math.max(0,G.map.W*TILE-VW));
  cam.y=clamp(P.y-VH/2,0,Math.max(0,G.map.H*TILE-VH));
  cam.shake=Math.max(0,cam.shake-dt*26);
  drawMinimap();
  /* 裂隙踩上就进（放在帧末：过门会重建本层，后面不能再用旧层状态） */
  G.portalCd=Math.max(0,(G.portalCd||0)-dt);
  if(G.portalCd<=0&&G.floor<TOTAL_FLOORS&&dist2(G.portal,P)<40*40&&!G.enemies.some(e=>!e.dead&&e.room===G.portal.room)) enterPortal();
}
function roomAt(x,y){
  const tx=x/TILE, ty=y/TILE;
  for(const r of G.rooms) if(tx>=r.x&&tx<r.x+r.w&&ty>=r.y&&ty<r.y+r.h) return r.id;
  return -1;
}
function damageTile(wx,wy,dmg){
  const tx=Math.floor(wx/TILE), ty=Math.floor(wy/TILE);
  if(tx<0||ty<0||tx>=G.map.W||ty>=G.map.H) return false;
  const idx=ty*G.map.W+tx;
  if(G.map.tiles[idx]!==2) return false;
  G.map.tileHp[idx]-=Math.max(1,Math.round(dmg/6));
  burst(wx,wy,5,'#c9a06a'); cam.shake=Math.min(cam.shake+1.2,6); sfx.hit();
  if(G.map.tileHp[idx]<=0){
    G.map.tiles[idx]=0; G.map.tileHp[idx]=0;
    burst(wx,wy,16,'#a8835a'); burst(wx,wy,8,'#6e5136');
    for(let sm=0;sm<3;sm++) G.parts.push({kind:'smoke',x:wx+rnd(-8,8),y:wy,vx:rnd(-8,8),vy:rnd(-20,-10),t:rnd(0.5,0.9),max:0.9,size:rnd(6,11)});
    sfx.die();
    addText(wx,wy-12,'打碎了！','#f5c542');
    if(Math.random()<0.40) G.pickups.push({kind:'coin',x:wx,y:wy,vx:rnd(-50,50),vy:rnd(-50,50),t:0});
    if(Math.random()<0.30) G.pickups.push({kind:'energy',amt:25,big:true,x:wx+rnd(-8,8),y:wy+rnd(-8,8),vx:rnd(-40,40),vy:rnd(-40,40),t:0});
    if(Math.random()<0.12) G.pickups.push({kind:'heart',big:true,x:wx,y:wy,vx:0,vy:0,t:0});
    if(Math.random()<0.08) G.pickups.push({kind:'mat0',x:wx+rnd(-8,8),y:wy,vx:rnd(-40,40),vy:rnd(-40,40),t:0});
  }
  return true;
}
function stepBullets(arr,dt,isPlayer){
  for(let i=arr.length-1;i>=0;i--){
    const b=arr[i]; b.life-=dt;
    if(isPlayer&&b.wtype==='staff'&&Math.random()<0.55) G.parts.push({x:b.x,y:b.y,vx:0,vy:0,t:0.28,max:0.28,color:b.color,size:rnd(2,4)});
    if(b.homing){
      /* 索命印记：追踪弹优先咬带印记的目标，没有印记才找最近的 */
      let tgt=isPlayer?nearestEnemy(300):P;
      if(isPlayer){ let mk=null,md=340*340; G.enemies.forEach(e=>{ if(!e.dead&&e.active&&(e.markT||0)>0){ const d=dist2(e,b); if(d<md){md=d;mk=e;} } }); if(mk) tgt=mk; }
      if(tgt){ const ta=Math.atan2(tgt.y-b.y,tgt.x-b.x), ca=Math.atan2(b.vy,b.vx);
        let da=ta-ca; while(da>Math.PI)da-=2*Math.PI; while(da<-Math.PI)da+=2*Math.PI;
        const turn=(isPlayer?b.homing:0.02)* (isPlayer?60:60) *dt*0.06*60*0.016;
        const na=ca+clamp(da,-0.09,0.09)*(isPlayer?1.6:0.5);
        const sp=Math.hypot(b.vx,b.vy); b.vx=Math.cos(na)*sp; b.vy=Math.sin(na)*sp; }
    }
    b.px=b.x; b.py=b.y;
    b.x+=b.vx*dt; b.y+=b.vy*dt;
    let kill=b.life<=0;
    if(isPlayer&&b.boomerang){
      b.traveled=(b.traveled||0)+Math.hypot(b.vx,b.vy)*dt;
      if(!b.returned&&b.traveled>250){ b.returned=true; b.hitTargets?.clear(); }
      if(b.returned){
        const ta=Math.atan2(P.y-b.y,P.x-b.x), sp=Math.hypot(b.vx,b.vy)||1;
        b.vx+= (Math.cos(ta)*sp-b.vx)*Math.min(1,dt*7); b.vy+=(Math.sin(ta)*sp-b.vy)*Math.min(1,dt*7);
        const nl=Math.hypot(b.vx,b.vy)||1; b.vx=b.vx/nl*sp; b.vy=b.vy/nl*sp;
        if(Math.hypot(P.x-b.x,P.y-b.y)<22){ kill=true; G.parts.push({x:P.x,y:P.y-14,vx:0,vy:-20,t:0.3,max:0.3,color:'#bfe0ff',size:3}); }
      }
    }
    const tt=tileAt(b.x,b.y);
    if(isPlayer&&b.phase&&tt===0&&b.wallDist>0&&!b.halved){
      b.halved=true; b.dmg*=0.5;
      if(b.wallEnergy&&!b.wallEnergy.paid){
        b.wallEnergy.paid=true;
        P.energy=Math.max(0,P.energy-b.wallEnergy.cost);
        addText(b.x,b.y-10,'穿墙耗能','#7fd8ff',11);
      }
    }
    if(tt>=1){
      if(isPlayer&&tt===2){ if(damageTile(b.x,b.y,b.dmg)) kill=true; }
      else if(isPlayer&&b.phase&&tt===1){
        /* 穿墙法杖只穿一层墙；穿界法杖 wallMax 极大，隔多堵墙也能打到 */
        b.wallDist+=Math.hypot(b.vx,b.vy)*dt;
        if(b.wallDist>(b.wallMax||TILE*1.15)){ kill=true; burst(b.x,b.y,4,b.color); }
      }
      else if(isPlayer&&b.bounce>0&&tt===1){
        b.bounce--;
        if(tileAt(b.x,b.py)>=1){ b.vx=-b.vx; b.x=b.px; } else { b.vy=-b.vy; b.y=b.py; }
        burst(b.x,b.y,3,b.color); sfx.hit();
      }
      else { kill=true; burst(b.x,b.y,2,b.color);
        /* 没打中：墙上只冒一小撮灰扑扑的碎屑 + 轻响，和命中时的火花/顿挫分开 */
        if(isPlayer){ G.parts.push({x:b.x,y:b.y,vx:rnd(-14,14),vy:rnd(-24,-6),t:0.3,max:0.3,color:'rgba(150,145,135,.8)',size:rnd(1.6,2.6)}); if(Math.random()<0.4) beep(190,0.04,'square',0.012,-60); } }
    }
    if(!kill&&isPlayer){
      for(const e of G.enemies){
        if(e.dead||!e.active||b.hitTargets?.has(e)) continue;
        const rr=e.r+b.r;
        if((e.x-b.x)**2+(e.y-b.y)**2<rr*rr){
          if(!b.hitTargets&&(b.pierce>0||b.boomerang)) b.hitTargets=new Set();
          b.hitTargets?.add(e);
          const wasCrit0=Math.random()<G.buffs.crit+(b.crit||0);
          let wasCrit=wasCrit0;
          let dmg=b.dmg*(wasCrit?(G.buffs.critMul||2):1);
          if(P.stealth>0){ dmg*=1.8; P.stealth=0; }
          if(P.backstabT>0){ dmg*=2; wasCrit=true; P.backstabT=0; addText(e.x,e.y-e.r-30,'背刺暴击！','#7fe8a8',14); }
          if(wasCrit) addText(e.x,e.y-e.r-16,'暴击!','#f5c542');
          e._lastBase=dmg;
          if(b.slow) e.slowT=Math.max(e.slowT,b.slow);
          if(b.burn){ e.burnT=b.burn; e.burnTick=0.4; }
          if(b.poison){ e.poisonT=b.poison; e.poisonTick=0.4; }
          /* 元素击打特效：火焰爆裂+焦痕 / 寒冰碎裂+霜痕 / 其余按武器色迸溅 */
          if(b.burn){ burst(e.x,e.y,9,'#ff6b4a'); burst(e.x,e.y,5,'#ffb84d'); addDecal(e.x,e.y,'scorch'); }
          else if(b.slow){ burst(e.x,e.y,8,'#7fd8ff'); burst(e.x,e.y,4,'#eaf9ff'); addDecal(e.x,e.y,'frost'); }
          else if(b.poison){ burst(e.x,e.y,8,'#57d977'); burst(e.x,e.y,4,'#a8e063'); }
          else if(b.wtype==='bow'){ burst(e.x,e.y,7,'#a92c31'); burst(e.x,e.y,4,'#e5484d'); }
          else burst(e.x,e.y,5,b.color);
          runeImpact(e,b,wasCrit,dmg);
          damageEnemy(e,dmg,Math.atan2(b.vy,b.vx),b.chain||0,b.knock);
          /* 形态II：索命印记 / 寒霜爆裂 */
          if(b.mark){ e.markT=b.mark; addText(e.x,e.y-e.r-24,'🎯 索命印记','#ff5d7a',11); addRing(e.x,e.y,'#ff5d7a',26); }
          if(b.frostBurst&&Math.random()<0.3){ addRing(e.x,e.y,'#7fd8ff',74); burst(e.x,e.y,10,'#7fd8ff');
            G.enemies.slice().forEach(o=>{ if(!o.dead&&o!==e&&dist2(o,e)<74*74){ o.slowT=Math.max(o.slowT,1.6); damageEnemy(o,b.dmg*0.4,Math.atan2(o.y-e.y,o.x-e.x),0,2); } });
            addText(e.x,e.y-e.r-24,'寒霜爆裂！','#7fd8ff',12); }
          /* 法杖命中：电弧向旁边两个怪分叉（只是看得见的闪电分叉，伤害走闪电链） */
          if(b.wtype==='staff'){ let fk=0; G.enemies.forEach(o=>{ if(fk<2&&o!==e&&!o.dead&&dist2(o,e)<105*105){ fk++; G.parts.push({kind:'arc',x:e.x,y:e.y-e.r*0.4,x2:o.x,y2:o.y-o.r*0.4,t:0.15,max:0.15}); } }); }
          /* 爆炸类（技能「爆裂弹丸」/ 联动火球）：落点范围溅射 */
          { const spl=b.splash||G.buffs.splash||0;
            if(spl>0){ burst(e.x,e.y,10,'#ffb84d'); addRing(e.x,e.y,'#ff8a5c',spl);
              G.enemies.forEach(o=>{ if(!o.dead&&o!==e&&dist2(o,e)<spl*spl) damageEnemy(o,b.dmg*0.45,Math.atan2(o.y-e.y,o.x-e.x),0,3); }); } }
          if(b.vamp&&Math.random()<b.vamp&&P.hp<P.maxhp){ P.hp++; addText(P.x,P.y-24,'吸血 +1','#ff8a9d'); }
          if(b.pierce>0){ b.pierce--; } else kill=true;
          break;
        }
      }
    }
    if(!kill&&!isPlayer&&G.buffs.reflect&&P.swingT>0&&(P.x-b.x)**2+(P.y-b.y)**2<52*52){
      G.bullets.push({x:P.x+Math.cos(P.face)*16,y:P.y+Math.sin(P.face)*16,vx:Math.cos(P.face)*560,vy:Math.sin(P.face)*560,dmg:12*G.buffs.dmg,r:4,color:'#ffe98a',pierce:0,slow:0,burn:0,homing:0,poison:0,chain:0,vamp:0,crit:0,life:1.1,from:'p',phase:false,wtype:'bow',icon:'',wallDist:0,halved:false,extraCost:0,bounce:0,knock:2,px:0,py:0});
      addText(P.x,P.y-30,'反弹！','#ffe98a'); sfx.hit(); kill=true;
    }
    if(!kill&&!isPlayer){
      const rr=P.r+b.r;
      if((P.x-b.x)**2+(P.y-b.y)**2<rr*rr){
        if(b.kind==='web'){ P.webT=1.3; addText(P.x,P.y-24,'蛛网缠身！','#c9f5d4'); burst(P.x,P.y,6,'#c9f5d4'); }
        else if(b.kind==='poison'){ P.webT=Math.max(P.webT||0,1.1); hurtPlayer(b.dmg); addText(P.x,P.y-24,'中毒减速！','#8ee06a',11); }
        else hurtPlayer(b.dmg);
        kill=true;
      }
    }
    if(kill) arr.splice(i,1);
  }
}
function burst(x,y,n,color){
  const rnd=fxRandomRange;
  const count=Math.min(n,effectBudget().particles-G.parts.length);
  for(let i=0;i<count;i++){ const a=rnd(0,6.28), s=rnd(30,150);
    G.parts.push(makeParticle(x,y,Math.cos(a)*s,Math.sin(a)*s-40,rnd(0.2,0.5),0.5,color,rnd(2,4.5))); }
}
function addText(x,y,txt,color,size){ if(G.texts.length>=effectBudget().text) return; G.texts.push({x,y,txt:''+txt,color,t:0.8,size:size||12.5}); }

/* ================= 交互 ================= */
let nearAction=null;
function updatePrompt(){
  nearAction=null;
  const pr=document.getElementById('prompt');
  const chest=G.chests.find(c=>!c.opened&&dist2(c,P)<52*52);
  if(chest){ nearAction={type:'chest',o:chest}; pr.textContent='[ E ] 打开宝箱'; pr.style.display='block'; return; }
  const drop=G.drops.find(d=>dist2(d,P)<52*52);
  if(drop){
    nearAction={type:'drop',o:drop};
    const w=drop.w, equipped=P.weapon, rune=TavernInventory.runes[w.rune];
    const formatAttack=weapon=>weapon.dmg+(weapon.pellets>1?'×'+weapon.pellets:'')+' / '+weapon.rate.toFixed(2)+'秒';
    pr.textContent='[ E ] '+w.name+' · '+RAR[w.rar]+' · '+formatAttack(equipped)+' → '+formatAttack(w)+(rune?' · '+rune.build:'');
    pr.style.display='block';
    return;
  }
  if(G.merchant&&!G.merchant.used&&dist2(G.merchant,P)<56*56){ nearAction={type:'merchant'}; pr.textContent='[ E ] 神秘商人 · 随机宝物 40 金币（本层一次）'; pr.style.display='block'; return; }
  if(G.pool&&!G.pool.used&&dist2(G.pool,P)<56*56){ nearAction={type:'pool'}; pr.textContent='[ E ] 许愿池 · 许愿 20 金币（本层一次）'; pr.style.display='block'; return; }
  if(dist2(G.portal,P)<58*58){
    const left=G.enemies.filter(e=>!e.dead&&e.room===G.portal.room).length;
    if(left>0){ nearAction={type:'portalLocked',left}; pr.textContent=G.floor>=TOTAL_FLOORS?'骷髅王守着出口，先击败它！':('🔒 裂隙锁着 · 出口房还剩 '+left+' 只怪 — 清完踩上去就能走（按 E 再确认）'); pr.style.display='block'; return; }
    if(G.floor<TOTAL_FLOORS){ nearAction={type:'portal'}; pr.textContent='裂隙已解锁 · 踩上去直接去第 '+(G.floor+1)+' 层'+(G.floor===CHECKPOINT_FLOOR?'（中点检查点）':''); pr.style.display='block'; return; }
    pr.textContent='骷髅王守着出口，先击败它！'; pr.style.display='block'; return;
  }
  pr.style.display='none';
}
/* 真正过门：踩上去自动触发，按 E 也走这里 */
function enterPortal(){
  if(!G||G.state!=='play'||G.floor>=TOTAL_FLOORS) return;
  sfx.portal();
  G.gemsEarned=(G.gemsEarned||0)+2; /* 过层奖励魔晶（局外货币） */
  if(G.guideStep===3) G.guideStep=4; /* 引导最后一步：踩上裂隙即完成 */
  addText(P.x,P.y-40,'🔮 魔晶 +2','#c39bff',12);
  G.floor++;
  dailyProg('floor',G.floor);
  if(G.floor>META.best){ META.best=G.floor; savePersist(); }
  genFloor();
  if(G.floor===CHECKPOINT_FLOOR+1) saveCheckpoint();
  /* 每过两层（到达偶数层）给技能三选一，其余层给天赋三选一 */
  if(G.floor%2===0) offerSkill(); else offerBuff();
  updateHUD();
}
function swapWeapons(){
  if(!P||!P.backup||!G||G.state!=='play') return;
  const t=P.weapon; P.weapon=P.backup; P.backup=t; P.fireCd=Math.max(P.fireCd,0.12);
  sfx.pickup(); addText(P.x,P.y-30,'换上 '+P.weapon.name,'#8fd0ff',13); updateHUD();
}
function doInteract(){
  if(G&&G.td){ tdInteract(); return; }
  if(!nearAction||G.state!=='play') return;
  if(nearAction.type==='chest'){
    const c=nearAction.o; c.opened=true; dailyProg('chests',1); sfx.chest();
    if(G.guideStep===3){ G.guideStep=4; }
    burst(c.x,c.y,14,'#f5c542');
    const roll=Math.random();
    if(roll<0.62) dropWeapon(c.x,c.y-16,0);
    else if(roll<0.82){ for(let i=0;i<6;i++)G.pickups.push({kind:'coin',x:c.x+rnd(-16,16),y:c.y+rnd(-10,10),vx:rnd(-70,70),vy:rnd(-70,70),t:0}); }
    else { G.pickups.push({kind:'heart',x:c.x,y:c.y-14,vx:0,vy:0,t:0}); addText(c.x,c.y-30,'治疗药水','#57d977'); }
  }
  if(nearAction.type==='drop'){
    const d=nearAction.o;
    const old=P.weapon; P.weapon=applyWeaponForm(d.w); G.drops.splice(G.drops.indexOf(d),1);
    /* 双武器背包：副武器位空着时，换下来的武器收进背包（Tab / 滚轮随时切回）；背包满了才掉回地上 */
    if(!P.backup){ P.backup=old; addText(P.x,P.y-44,'旧武器收进背包 · Tab/滚轮可切回','#8fd0ff',12); }
    else G.drops.push({x:d.x,y:d.y,w:old,t:0});
    seenWeapon(P.weapon.name);
    sfx.pickup(); updateHUD();
    addText(P.x,P.y-28,P.weapon.name,'#f5c542');
  }
  if(nearAction.type==='merchant'){
    const m=G.merchant;
    if(G.coins<40){ showToast('金币不够：神秘商人的宝物要 40 金币'); beep(150,0.16,'square',0.05,-50); return; }
    G.coins-=40; m.used=true; sfx.chest();
    const roll=Math.random();
    if(roll<0.45){ dropWeapon(m.x,m.y-18,2); showToast('神秘商人掏出一把稀有武器！'); }
    else if(roll<0.72){ P.armor=P.maxar; G.pickups.push({kind:'heart',x:m.x,y:m.y-14,vx:0,vy:0,t:0}); showToast('神秘商人：护甲回满 + 一颗爱心'); }
    else { const b=pick(BUFFS); b.apply(); if(G.buffTaken) G.buffTaken[b.id]=(G.buffTaken[b.id]||0)+1; showToast('神秘商人送你天赋：'+b.name); }
    updateHUD(); return;
  }
  if(nearAction.type==='pool'){
    const pl=G.pool;
    if(G.coins<20){ showToast('金币不够：许愿要 20 金币'); beep(150,0.16,'square',0.05,-50); return; }
    G.coins-=20; pl.used=true; sfx.level();
    const roll=Math.random();
    if(roll<0.3){ P.hp=Math.min(P.maxhp,P.hp+3); addText(P.x,P.y-30,'许愿池回复 3 点生命','#57d977'); }
    else if(roll<0.55){ P.armor=P.maxar; P.energy=P.maxen; addText(P.x,P.y-30,'护甲与能量回满','#7fd8ff'); }
    else if(roll<0.8){ for(let i=0;i<5;i++) G.pickups.push({kind:'coin',x:pl.x+rnd(-16,16),y:pl.y+rnd(-8,8),vx:rnd(-60,60),vy:rnd(-60,60),t:0}); showToast('许愿池涌出金币！'); }
    else { const b=pick(BUFFS); b.apply(); if(G.buffTaken) G.buffTaken[b.id]=(G.buffTaken[b.id]||0)+1; showToast('许愿池赐你天赋：'+b.name); }
    updateHUD(); return;
  }
  if(nearAction.type==='portalLocked'){
    /* 锁门时按 E 必须有反馈：报数 + 红圈 + 震屏 + 低鸣，不再是按了没反应 */
    const left=nearAction.left||G.enemies.filter(e=>!e.dead&&e.room===G.portal.room).length;
    showToast('🔒 裂隙锁着：出口房还剩 '+left+' 只怪，先清掉它们！');
    addText(G.portal.x,G.portal.y-44,'还剩 '+left+' 只怪','#ff8a8a',15);
    addRing(G.portal.x,G.portal.y,'#e5484d',54);
    cam.shake=Math.min(cam.shake+2.5,7);
    beep(150,0.16,'square',0.05,-50);
    return;
  }
  if(nearAction.type==='portal'){
    enterPortal();
  }
}

/* ================= 检查点（第 5 层打完后） ================= */
function saveCheckpoint(){
  CHECKPOINT={ heroIdx:HEROES.indexOf(P.hero), heroId:P.hero.id, floor:CHECKPOINT_FLOOR+1,
    maxhp:P.maxhp, maxar:P.maxar, maxen:P.maxen, speed:P.speed,
    weapon:JSON.parse(JSON.stringify(P.weapon)),
    backupWeapon:P.backup?JSON.parse(JSON.stringify(P.backup)):null,
    buffs:JSON.parse(JSON.stringify(G.buffs)),
    skillTaken:JSON.parse(JSON.stringify(G.skillTaken||{})), learnedSkills:(G.learnedSkills||[]).slice(),
    coins:G.coins, kills:G.kills, coinTotal:G.coinTotal, time:G.time };
  savePersist();
  refreshCheckpointUI();
  showToast('✦ 中点检查点已记录 · 倒下可从第 '+(CHECKPOINT_FLOOR+1)+' 层继续');
}
function startFromCheckpoint(){
  if(!CHECKPOINT) return;
  setLobbyMode(false);
  const cp=CHECKPOINT;
  const byId=cp.heroId?HEROES.findIndex(h=>h.id===cp.heroId):-1;
  const heroIdx=byId>=0?byId:((typeof cp.heroIdx==='number'&&cp.heroIdx>=0&&cp.heroIdx<HEROES.length)?cp.heroIdx:0);
  newGame(heroIdx);
  G.floor=cp.floor;
  P.maxhp=cp.maxhp; P.hp=cp.maxhp; P.maxar=cp.maxar; P.armor=cp.maxar;
  P.maxen=cp.maxen; P.energy=cp.maxen; P.speed=cp.speed;
  P.weapon=JSON.parse(JSON.stringify(cp.weapon));
  if(cp.backupWeapon) P.backup=JSON.parse(JSON.stringify(cp.backupWeapon));
  G.buffs=JSON.parse(JSON.stringify(cp.buffs));
  if(cp.skillTaken) G.skillTaken=JSON.parse(JSON.stringify(cp.skillTaken));
  if(Array.isArray(cp.learnedSkills)) G.learnedSkills=cp.learnedSkills.slice();
  G.coins=cp.coins; G.kills=cp.kills; G.coinTotal=cp.coinTotal; G.time=cp.time;
  genFloor();
  $('menuScr').classList.remove('on'); $('endScr').classList.remove('on'); $('pauseScr').classList.remove('on'); $('buffScr').classList.remove('on');
  $('hud').classList.add('on'); $('topBtns').classList.add('on');
  running=true; paused=false;
  updateHUD(); updateBuffBar();
  showToast('从检查点继续 · 第 '+cp.floor+' 层');
}

/* ================= 天赋 / 技能三选一 ================= */
function offerBuff(){
  G.offerMode='buff'; G.rerolled=false;
  renderBuffChoices();
  paused=true;
  document.getElementById('buffScr').classList.add('on');
}
/* 每过两层触发一次：到达偶数层（2 / 4 / 6 / 8 / 10）时，用技能三选一代替这一层的天赋 */
function offerSkill(){
  G.offerMode='skill'; G.rerolled=false;
  renderBuffChoices();
  paused=true;
  document.getElementById('buffScr').classList.add('on');
  showToast('⚡ 过关奖励 · 技能三选一！');
}
function renderBuffChoices(){
  const isSkill=G.offerMode==='skill';
  const SRC=isSkill?SKILLS:BUFFS;
  const pool=[...SRC].sort(()=>Math.random()-0.5).slice(0,3);
  G.buffChoices=pool;
  const tt=document.getElementById('buffTitle'), ts=document.getElementById('buffSub');
  if(tt) tt.textContent=isSkill?('⚡ 技能三选一 · 第 '+G.floor+' 层奖励'):'✦ 选择一个天赋';
  if(ts) ts.textContent=isSkill?'每过两层解锁一次：技能立刻生效、本局内叠加（同一技能最多选 2 次），选一个最爽的打法。':'深入地牢的馈赠，本局内持续生效，可以叠加。';
  const grid=document.getElementById('buffGrid'); grid.innerHTML='';
  const comp=[['💰','金币补偿','这个'+(isSkill?'技能':'天赋')+'本局已叠满 2 次，改给 70 金币',()=>{ G.coins+=70; G.coinTotal+=70; }],
              ['🎁','补给补偿','这个'+(isSkill?'技能':'天赋')+'本局已叠满 2 次，改给血包：回满生命与护甲',()=>{ P.hp=P.maxhp; P.armor=P.maxar; }],
              ['✦','复活机会','这个'+(isSkill?'技能':'天赋')+'本局已叠满 2 次，改给一次复活机会（倒下时半血站起）',()=>{ G.revive=(G.revive||0)+1; }]];
  let ci=0;
  pool.forEach(b=>{
    const takenMap=isSkill?G.skillTaken:G.buffTaken;
    const taken=(takenMap&&takenMap[b.id])||0;
    const btn=document.createElement('button'); btn.className='buff-card';
    if(taken>=2){
      const c=comp[ci++%comp.length];
      btn.innerHTML='<div class="bi">'+c[0]+'</div><div class="bn">'+c[1]+'</div><div class="bd">'+c[2]+'（原'+(isSkill?'技能':'天赋')+'「'+b.name+'」已满）</div>';
      btn.onclick=()=>{ c[3](); sfx.level(); document.getElementById('buffScr').classList.remove('on'); paused=false; updateHUD(); updateBuffBar(); showToast((isSkill?'技能':'天赋')+'已满 → '+c[1]); };
    } else {
      btn.innerHTML='<div class="bi">'+b.ico+'</div><div class="bn">'+b.name+(taken?' · 已叠 '+taken+' 次':'')+'</div><div class="bd">'+b.desc+'</div>';
      btn.onclick=()=>{ b.apply(); if(isSkill){ G.skillTaken[b.id]=taken+1; if(!G.learnedSkills.includes(b.id)) G.learnedSkills.push(b.id); } else G.buffTaken[b.id]=taken+1; sfx.level(); document.getElementById('buffScr').classList.remove('on'); paused=false; updateHUD(); updateBuffBar(); showToast((isSkill?'获得技能：':'获得天赋：')+b.name); };
    }
    grid.appendChild(btn);
  });
  const rb=document.getElementById('btnReroll');
  rb.disabled = G.rerolled || G.coins<30;
  rb.textContent = G.rerolled ? '🎲 已重随过' : ('🎲 重随一次（30 金币 · 现有 '+G.coins+'）');
}
function updateBuffBar(){
  const bar=document.getElementById('buffBar'); bar.innerHTML='';
  // 用已选天赋计数无法直接追踪，改为显示数值型增益摘要
  const b=G.buffs; const items=[];
  if(b.crit>0.1)items.push('🎯'); if(b.vamp>0)items.push('🧛'); if(b.pierce>0)items.push('🩸');
  if(b.frost>0)items.push('❄️'); if(b.luck>0)items.push('🍀'); if(b.dmg>1)items.push('🔥');
  if(b.coin>1)items.push('💰'); if(b.rate<1)items.push('🏹'); if(b.speed>1)items.push('👢'); if(b.enRegen>1)items.push('⚡');
  /* 已学技能单独亮出来，一眼看清这局的打法 */
  (G.learnedSkills||[]).forEach(id=>{ const s=SKILLS.find(x=>x.id===id); if(s) items.push(s.ico); });
  items.forEach(i=>{ const d=document.createElement('div'); d.className='buff-ico'; d.textContent=i; bar.appendChild(d); });
  bar.classList.toggle('on', items.length>0);
}

/* ================= 渲染 ================= */
const v2Atlas=new Image();
v2Atlas.src='assets/catacomb-masonry.png';
const v2Props=new Image();
v2Props.src='assets/vault-props.png';
function drawVaultProp(index,x,y,size){
  if(!v2Props.naturalWidth) return false;
  ctx.drawImage(v2Props,index*32,0,32,32,Math.round(x-size/2),Math.round(y-size*.73),size,size);
  return true;
}
let v2AtlasApplied=false;
function useV2Tiles(){
  ensureTextures();
  if(v2AtlasApplied||!v2Atlas.naturalWidth) return;
  const tile=(x,y)=>texCanvas(g=>{
    g.imageSmoothingEnabled=false;
    g.drawImage(v2Atlas,x*16,y*16,16,16,0,0,68,68);
  });
  for(let floor=0;floor<TEX.length;floor++){
    TEX[floor].floorA=Array.from({length:4},(_,v)=>tile(v,floor));
    TEX[floor].floorB=Array.from({length:4},(_,v)=>tile(v+4,floor));
    TEX[floor].wall=Array.from({length:3},(_,v)=>tile(v+8,floor));
  }
  v2AtlasApplied=true;
}
function draw(){
  const rnd=fxRandomRange;
  ctx.clearRect(0,0,VW,VH);
  if(!G){ if(inLobby) drawLobby(); else drawBackdrop(); return; }
  if(G.td){ drawTD(); return; }
  useV2Tiles();
  LIGHTS=[];
  const th=THEMES[G.floor-1], tex=TEX[G.floor-1];
  const shx=rnd(-cam.shake,cam.shake), shy=rnd(-cam.shake,cam.shake);
  const ox=-cam.x+shx, oy=-cam.y+shy;
  ctx.fillStyle='#08070f'; ctx.fillRect(0,0,VW,VH);
  if(G.floor===TOTAL_FLOORS) drawBloodMoon(VW-84,72,27);
  ctx.save(); ctx.translate(ox,oy);
  /* 处决镜头：架势打满的 0.9 秒里镜头平滑拉近到 Boss 身上 */
  { const zt=(G.execT>0&&G.execBoss&&!G.execBoss.dead)?1.22:1; G.execZoom=(G.execZoom||1)+(zt-(G.execZoom||1))*0.22;
    if(G.execZoom>1.01&&G.execBoss){ const b=G.execBoss; ctx.translate(b.x,b.y); ctx.scale(G.execZoom,G.execZoom); ctx.translate(-b.x,-b.y); } }
  // 地面 / 墙体：预渲染纹理贴图（石板接缝、砖缝、裂纹、苔藓、倒角高光按坐标取变体）
  const x0=Math.max(0,Math.floor(cam.x/TILE)-1), x1=Math.min(G.map.W-1,Math.ceil((cam.x+VW)/TILE)+1);
  const y0=Math.max(0,Math.floor(cam.y/TILE)-1), y1=Math.min(G.map.H-1,Math.ceil((cam.y+VH)/TILE)+1);
  for(let ty=y0;ty<=y1;ty++)for(let tx=x0;tx<=x1;tx++){
    const t=G.map.tiles[ty*G.map.W+tx], px=tx*TILE, py=ty*TILE, hv=hash2(tx,ty);
    if(t===1){ ctx.drawImage(tex.wall[Math.floor(hv*3)%3],px,py,TILE,TILE);
      /* 每层柱子造型：按层主题色在部分墙面刻出立柱竖纹 + 柱头，换层一眼不同（颜色随 THEMES.deco 走） */
      if(hv<0.16){ ctx.fillStyle=rgba(th.deco,0.4); ctx.fillRect(px+TILE/2-2,py+13,4,TILE-13); ctx.fillStyle=rgba(th.deco,0.65); ctx.fillRect(px+TILE/2-5,py+11,10,3); ctx.fillRect(px+TILE/2-5,py+TILE-4,10,3); } }
    else if(t===2){ const hp=G.map.tileHp?G.map.tileHp[ty*G.map.W+tx]:3;
      ctx.drawImage(tex.floorA[Math.floor(hv*4)%4],px,py,TILE,TILE);
      ctx.drawImage(tex.crate,px+2,py+3,TILE-4,TILE-4);
      ctx.fillStyle='rgba(0,0,0,.28)'; ctx.beginPath(); ctx.ellipse(px+TILE/2,py+TILE-2,TILE/2-3,3.4,0,0,6.29); ctx.fill();
      ctx.strokeStyle='rgba(20,12,6,.8)'; ctx.lineWidth=1.6; ctx.beginPath();
      if(hp<=2){ ctx.moveTo(px+9,py+10); ctx.lineTo(px+16,py+19); ctx.lineTo(px+12,py+28); }
      if(hp<=1){ ctx.moveTo(px+24,py+11); ctx.lineTo(px+18,py+20); ctx.lineTo(px+25,py+29); }
      ctx.stroke(); ctx.lineWidth=1;
    }
    else { const arr=((tx+ty)%2===0)?tex.floorA:tex.floorB; ctx.drawImage(arr[Math.floor(hv*4)%4],px,py,TILE,TILE);
      if(G.map.corr?.has(ty*G.map.W+tx)) TavernDungeon.corridor(ctx,G.map,tx,ty,px,py,TILE);
    }
  }
  // 环境遮蔽：墙根在地面上投下软影，墙面与地面不再是两个平面硬拼
  for(let ty=y0;ty<=y1;ty++)for(let tx=x0;tx<=x1;tx++){
    const t=G.map.tiles[ty*G.map.W+tx]; if(t===1) continue;
    const px=tx*TILE, py=ty*TILE;
    if(ty>0&&G.map.tiles[(ty-1)*G.map.W+tx]===1) ctx.drawImage(SH_TOP,px,py,TILE,16);
    if(tx>0&&G.map.tiles[ty*G.map.W+tx-1]===1) ctx.drawImage(SH_LEFT,px,py,16,TILE);
    if(ty>0&&tx>0&&G.map.tiles[(ty-1)*G.map.W+tx]!==1&&G.map.tiles[ty*G.map.W+tx-1]!==1&&G.map.tiles[(ty-1)*G.map.W+tx-1]===1){ ctx.globalAlpha=0.5; ctx.drawImage(SH_TOP,px,py,TILE,12); ctx.globalAlpha=1; }
  }
  // 元素地印：火焰焦痕 / 寒冰霜痕，打完几秒后淡去
  G.decals.forEach(d=>{
    ctx.globalAlpha=Math.min(0.55, d.t/d.max*0.8);
    if(d.kind==='scorch'){ ctx.fillStyle='#17110b'; ctx.beginPath(); ctx.ellipse(d.x,d.y,d.r,d.r*0.62,0,0,6.29); ctx.fill(); ctx.fillStyle='rgba(255,107,74,.35)'; ctx.beginPath(); ctx.ellipse(d.x,d.y,d.r*0.45,d.r*0.28,0,0,6.29); ctx.fill(); }
    else if(d.kind==='frost') { ctx.fillStyle='#cfeeff'; ctx.beginPath(); ctx.ellipse(d.x,d.y,d.r,d.r*0.62,0,0,6.29); ctx.fill(); ctx.fillStyle='rgba(127,216,255,.5)'; ctx.beginPath(); ctx.ellipse(d.x,d.y,d.r*0.5,d.r*0.3,0,0,6.29); ctx.fill(); }
    else { ctx.strokeStyle='rgba(12,8,6,.8)'; ctx.lineWidth=1.4; ctx.beginPath(); ctx.moveTo(d.x-d.r,d.y+2); ctx.lineTo(d.x-3,d.y-2); ctx.lineTo(d.x+2,d.y+3); ctx.lineTo(d.x+d.r,d.y-2); ctx.moveTo(d.x-2,d.y-3); ctx.lineTo(d.x+1,d.y+2); ctx.lineTo(d.x-4,d.y+d.r*0.5); ctx.stroke(); ctx.lineWidth=1; }
    ctx.globalAlpha=1;
  });
  // 装饰：碎石带高光与落地影、石块、摇曳的蜡烛（带真实光源）、散落的骨头
  G.decos.forEach(d=>{
    if(d.x<cam.x-40||d.x>cam.x+VW+40||d.y<cam.y-40||d.y>cam.y+VH+40)return;
    const dh=hash2(Math.round(d.x),Math.round(d.y));
    ctx.fillStyle='rgba(0,0,0,.22)'; ctx.beginPath(); ctx.ellipse(d.x,d.y+6,11,3.6,0,0,6.29); ctx.fill();
    if(d.k!==2&&dh<.52){
      const primary=[0,1,4,0,2,1,3,4,3,4][G.floor-1];
      if(drawVaultProp(primary,d.x,d.y,32+(d.k===0?7:0))){
        if(primary===2) TavernRenderer.embers(ctx,d.x,d.y-5,G.time,dh,SETTINGS.quality);
        return;
      }
    }
    if(d.k===0){ /* 碎石堆 */
      ctx.fillStyle=shade(th.wall,-24); ctx.fillRect(d.x-8,d.y-3,10,8); ctx.fillRect(d.x+1,d.y-5,8,10); ctx.fillRect(d.x-3,d.y-7,7,6);
      ctx.fillStyle='rgba(255,255,255,.16)'; ctx.fillRect(d.x-8,d.y-3,10,2); ctx.fillRect(d.x+1,d.y-5,8,2); ctx.fillRect(d.x-3,d.y-7,7,2);
      ctx.fillStyle='rgba(0,0,0,.25)'; ctx.fillRect(d.x-8,d.y+3,10,2); ctx.fillRect(d.x+1,d.y+3,8,2);
    }
    else if(d.k===1){ /* 石块 + 苔点 */
      ctx.fillStyle=shade(th.wall,-10); ctx.beginPath(); ctx.ellipse(d.x,d.y+1,7,5,0,0,6.29); ctx.fill();
      ctx.fillStyle='rgba(255,255,255,.14)'; ctx.beginPath(); ctx.ellipse(d.x-1.6,d.y-0.8,4,2.4,0,0,6.29); ctx.fill();
      ctx.fillStyle=rgba(th.deco,0.55); ctx.beginPath(); ctx.arc(d.x+4,d.y+3,1.8,0,6.29); ctx.fill();
    }
    else if(d.k===2){ /* 蜡烛：烛身、烛泪、双层火焰 + 光 */
      ctx.fillStyle='#3d3428'; ctx.fillRect(d.x-5,d.y+4,10,3);
      ctx.fillStyle='#e8dfc8'; ctx.fillRect(d.x-2.4,d.y-4,4.8,9); ctx.fillStyle='#f7efdb'; ctx.fillRect(d.x-2.4,d.y-4,1.8,9);
      ctx.fillStyle='#d8cbae'; ctx.fillRect(d.x+1.4,d.y-1,1.6,4);
      const fl=Math.sin(G.time*11+dh*40)*0.9;
      drawGlow(d.x,d.y-9,30,'#ffb84d',0.75);
      ctx.fillStyle='#ff8a3d'; ctx.beginPath(); ctx.ellipse(d.x+fl*0.4,d.y-8.6,2.7,4.4+fl*0.5,0,0,6.29); ctx.fill();
      ctx.fillStyle='#ffd94d'; ctx.beginPath(); ctx.ellipse(d.x+fl*0.3,d.y-7.8,1.4,2.6+fl*0.3,0,0,6.29); ctx.fill();
      addLight(d.x,d.y-8,86,0.85,true,dh*40);
    }
    else { /* 骨头 */
      ctx.save(); ctx.translate(d.x,d.y); ctx.rotate(dh*2.4-1.2);
      ctx.fillStyle='#ddd6c2'; ctx.fillRect(-9,-1.4,18,2.8);
      ctx.beginPath(); ctx.arc(-9,-1.8,2.4,0,6.29); ctx.arc(-9,1.8,2.4,0,6.29); ctx.arc(9,-1.8,2.4,0,6.29); ctx.arc(9,1.8,2.4,0,6.29); ctx.fill();
      ctx.fillStyle='rgba(0,0,0,.18)'; ctx.fillRect(-9,0.6,18,1); ctx.restore();
    }
  });
  /* 每层标志性元素（按层不同，一眼认层） */
  if(G.landmarks) G.landmarks.forEach(lm=>{
    if(lm.x<cam.x-50||lm.x>cam.x+VW+50||lm.y<cam.y-50||lm.y>cam.y+VH+50) return;
    const sw=Math.sin(G.time*1.6+lm.ph)*2;
    if(lm.kind==='vine'){ ctx.strokeStyle='rgba(88,140,60,.85)'; ctx.lineWidth=3; ctx.beginPath(); ctx.moveTo(lm.x-16,lm.y-18); ctx.quadraticCurveTo(lm.x+sw,lm.y,lm.x-6,lm.y+18); ctx.stroke(); ctx.lineWidth=1; ctx.fillStyle='rgba(120,190,80,.9)'; [[-14,-10],[2,2],[-10,12]].forEach(o=>{ ctx.beginPath(); ctx.ellipse(lm.x+o[0],lm.y+o[1],5,2.6,0.6,0,6.29); ctx.fill(); }); }
    else if(lm.kind==='water'){ ctx.fillStyle='rgba(50,110,170,.5)'; ctx.beginPath(); ctx.ellipse(lm.x,lm.y,26,13,0,0,6.29); ctx.fill(); ctx.fillStyle='rgba(140,200,255,.4)'; ctx.beginPath(); ctx.ellipse(lm.x-6,lm.y-3,13,5,0,0,6.29); ctx.fill(); ctx.strokeStyle='rgba(160,215,255,.35)'; ctx.beginPath(); ctx.ellipse(lm.x,lm.y,26+sw,13+sw*0.5,0,0,6.29); ctx.stroke();
      /* 调色板循环：水面高光按时间在青蓝之间流转（只换颜色不动画形，几乎零算力） */
      const wcyc=['rgba(127,216,255,.5)','rgba(90,200,230,.5)','rgba(160,235,255,.5)','rgba(110,180,255,.5)'][Math.floor(G.time*1.4+lm.ph)%4];
      ctx.fillStyle=wcyc; ctx.beginPath(); ctx.ellipse(lm.x+7,lm.y+2,8,3.4,0,0,6.29); ctx.fill(); drawGlow(lm.x,lm.y,26,'#4da3ff',0.14+0.08*Math.sin(G.time*2+lm.ph)); }
    else if(lm.kind==='lava'){ ctx.strokeStyle='#ff6b2a'; ctx.lineWidth=2.4; ctx.beginPath(); ctx.moveTo(lm.x-20,lm.y+6); ctx.lineTo(lm.x-6,lm.y-4); ctx.lineTo(lm.x+4,lm.y+5); ctx.lineTo(lm.x+20,lm.y-5); ctx.stroke(); ctx.lineWidth=1; drawGlow(lm.x,lm.y,30,'#ff7a3d',0.5+0.18*Math.sin(G.time*3+lm.ph));
      /* 调色板循环：岩浆裂缝在橙红与金黄之间呼吸流转 */
      drawGlow(lm.x+2,lm.y,16,['#ff6b2a','#ffb84d','#ff8a3d','#ffd94d'][Math.floor(G.time*1.8+lm.ph)%4],0.3);
      ctx.fillStyle='#ffb84d'; ctx.beginPath(); ctx.arc(lm.x+2,lm.y+1,2.4,0,6.29); ctx.fill(); }
    else if(lm.kind==='ice'){ ctx.fillStyle='rgba(170,225,255,.75)'; ctx.beginPath(); ctx.moveTo(lm.x,lm.y-20); ctx.lineTo(lm.x+7,lm.y+8); ctx.lineTo(lm.x-7,lm.y+8); ctx.closePath(); ctx.fill(); ctx.fillStyle='rgba(230,250,255,.8)'; ctx.beginPath(); ctx.moveTo(lm.x,lm.y-20); ctx.lineTo(lm.x+3,lm.y+8); ctx.lineTo(lm.x-1,lm.y+8); ctx.closePath(); ctx.fill(); }
    else if(lm.kind==='shadow'){ ctx.fillStyle='#241d33'; ctx.fillRect(lm.x-9,lm.y-4,18,14); ctx.fillStyle='#8a5cff'; ctx.beginPath(); ctx.ellipse(lm.x,lm.y-8+sw*0.4,3.4,5.4,0,0,6.29); ctx.fill(); drawGlow(lm.x,lm.y-8,24,'#8a5cff',0.5); }
    else if(lm.kind==='gold'){ ctx.fillStyle='#8a6a2f'; ctx.fillRect(lm.x-5,lm.y-18,10,30); ctx.fillStyle='#f5c542'; ctx.fillRect(lm.x-7,lm.y-20,14,5); ctx.fillRect(lm.x-7,lm.y+9,14,4); drawGlow(lm.x,lm.y,22,'#f5c542',0.3); }
    else if(lm.kind==='frost'){ ctx.fillStyle='#5d6a78'; ctx.beginPath(); ctx.ellipse(lm.x,lm.y+8,15,5,0,0,6.29); ctx.fill(); ctx.fillStyle='#8a97a8'; ctx.fillRect(lm.x-3,lm.y-16,6,24); ctx.fillStyle='rgba(200,235,255,.7)'; ctx.fillRect(lm.x-3,lm.y-16,6,3); }
    else if(lm.kind==='blood'){ ctx.fillStyle='rgba(150,30,40,.55)'; ctx.beginPath(); ctx.ellipse(lm.x,lm.y,17,8,0,0,6.29); ctx.fill(); ctx.fillStyle='#e5484d'; ctx.beginPath(); ctx.arc(lm.x,lm.y-12+sw*0.5,3,0,6.29); ctx.fill(); drawGlow(lm.x,lm.y-10,20,'#e5484d',0.4); }
    else if(lm.kind==='void'){ ctx.strokeStyle='rgba(160,110,255,.8)'; ctx.lineWidth=2; ctx.beginPath(); ctx.arc(lm.x,lm.y,11+sw*0.6,G.time*1.4+lm.ph,G.time*1.4+lm.ph+4.4); ctx.stroke(); ctx.lineWidth=1; ctx.fillStyle='#0a0618'; ctx.beginPath(); ctx.arc(lm.x,lm.y,7,0,6.29); ctx.fill(); drawGlow(lm.x,lm.y,26,'#8a5cff',0.45); }
    else { ctx.fillStyle='#ddd6c2'; ctx.beginPath(); ctx.arc(lm.x-6,lm.y+4,5,0,6.29); ctx.arc(lm.x+6,lm.y+6,4,0,6.29); ctx.fill(); ctx.fillStyle='#b8b09a'; ctx.fillRect(lm.x-10,lm.y+8,20,3); }
  });
  /* 小目标标记：守点法阵 / 护送灵体 / 限时房光柱 */
  if(G.objective&&!G.objective.done){
    const o=G.objective;
    if(o.type==='defend'){
      ctx.strokeStyle='rgba(245,197,66,.85)'; ctx.lineWidth=2.4; ctx.beginPath(); ctx.arc(o.x,o.y,62,0,6.29); ctx.stroke(); ctx.lineWidth=1;
      ctx.strokeStyle='rgba(245,197,66,.4)'; ctx.beginPath(); ctx.arc(o.x,o.y,62,-Math.PI/2,-Math.PI/2+6.29*(o.prog/o.need)); ctx.lineWidth=5; ctx.stroke(); ctx.lineWidth=1;
      ctx.fillStyle='#ffd94d'; ctx.font='bold 12px sans-serif'; ctx.textAlign='center'; ctx.fillText('守点 '+Math.floor(o.prog)+' / '+o.need+' 秒',o.x,o.y-72);
    } else if(o.type==='escort'&&o.npc){
      const n=o.npc, bob=Math.sin(G.time*3)*3;
      drawGlow(n.x,n.y,30,'#bfe8ff',0.6);
      ctx.fillStyle='rgba(210,240,255,.9)'; ctx.beginPath(); ctx.arc(n.x,n.y-4+bob,8,0,6.29); ctx.fill();
      ctx.fillStyle='rgba(160,210,255,.55)'; ctx.beginPath(); ctx.ellipse(n.x,n.y+6+bob,7,5,0,0,6.29); ctx.fill();
      ctx.fillStyle='rgba(0,0,0,.6)'; ctx.fillRect(n.x-13,n.y-20+bob,26,4);
      ctx.fillStyle='#7fd8ff'; ctx.fillRect(n.x-12,n.y-19+bob,24*Math.max(0,n.hp/n.maxhp),2.4);
      ctx.fillStyle='#dff6ff'; ctx.font='bold 10px sans-serif'; ctx.textAlign='center'; ctx.fillText('灵体',n.x,n.y-24+bob);
    } else if(o.type==='timed'){
      const r=G.rooms[o.room];
      if(r){ const cx=(r.cx+0.5)*TILE, cy=(r.cy+0.5)*TILE; ctx.fillStyle='rgba(245,197,66,'+(0.10+0.06*Math.sin(G.time*4))+')'; ctx.fillRect(r.x*TILE,r.y*TILE,r.w*TILE,r.h*TILE); ctx.strokeStyle='rgba(245,197,66,.7)'; ctx.lineWidth=2; ctx.strokeRect(r.x*TILE+2,r.y*TILE+2,r.w*TILE-4,r.h*TILE-4); ctx.lineWidth=1;
        if(o.started){ ctx.fillStyle='#ffd94d'; ctx.font='900 15px sans-serif'; ctx.textAlign='center'; ctx.fillText('⏱ '+Math.max(0,o.t).toFixed(0)+'s',cx,(r.y)*TILE+22); } }
    }
  }
  // 裂隙：石框 + 旋涡光面 + 紫色辉光，是房间里最亮的光源
  const po=G.portal, pulse=1+Math.sin(po.t*4)*0.1;
  drawGlow(po.x,po.y,92*pulse,'#2fd4c4',0.85);
  addLight(po.x,po.y,148,0.92,true,3.1);
  ctx.save(); ctx.translate(po.x,po.y);
  ctx.fillStyle='rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(0,21,20,5,0,0,6.29); ctx.fill();
  ctx.fillStyle='#0b2f33'; ctx.fillRect(-15,-22,30,44);
  ctx.fillStyle='#2fd4c4'; ctx.fillRect(-11,-18,22,36);
  const pgr=ctx.createLinearGradient(0,-18,0,18); pgr.addColorStop(0,'rgba(210,255,248,.5)'); pgr.addColorStop(0.5,'rgba(47,212,196,0)'); pgr.addColorStop(1,'rgba(4,40,44,.45)');
  ctx.fillStyle=pgr; ctx.fillRect(-11,-18,22,36);
  ctx.fillStyle='#d8fff8'; const off=(po.t*30)%12; for(let i=0;i<3;i++) ctx.fillRect(-7,-14+((i*12+off)%34),14,3);
  ctx.fillStyle='#4c4438'; ctx.fillRect(-19,-24,6,48); ctx.fillRect(13,-24,6,48); ctx.fillRect(-19,-26,38,6);
  ctx.fillStyle='#776c5d'; ctx.fillRect(-19,-26,38,2); ctx.fillRect(-19,-24,2,48); ctx.fillRect(13,-24,2,48);
  /* 调色板循环：裂隙光面在青、蓝、紫之间缓慢流转 */
  const pcyc=['rgba(47,212,196,.20)','rgba(127,216,255,.20)','rgba(176,127,232,.22)','rgba(47,212,196,.20)'][Math.floor(po.t*0.9)%4];
  ctx.fillStyle=pcyc; ctx.fillRect(-11,-18,22,36);
  ctx.fillStyle='#7df0e2'; ctx.fillRect(-3,-25,6,4);
  ctx.fillStyle='#e8d9ff'; ctx.font='bold 10px sans-serif'; ctx.textAlign='center'; ctx.fillText(G.floor<TOTAL_FLOORS?'下一层':'出口',0,-32);
  ctx.restore();
  if(G.merchant&&!G.merchant.used){ const m=G.merchant; drawGlow(m.x,m.y,46,'#ffd94d',0.5); const mspr=SPR_S.mage||SPR.mage; ctx.drawImage(mspr,m.x-20,m.y-28+Math.sin(G.time*2)*1.6,40,40); ctx.fillStyle='#ffd94d'; ctx.font='bold 11px sans-serif'; ctx.textAlign='center'; ctx.fillText('神秘商人',m.x,m.y-34); }
  if(G.pool){ const pl=G.pool; ctx.fillStyle=pl.used?'#274b5a':'#2b6a86'; ctx.beginPath(); ctx.ellipse(pl.x,pl.y,26,12,0,0,6.29); ctx.fill(); ctx.fillStyle=pl.used?'#3d7a94':'#7fd8ff'; ctx.beginPath(); ctx.ellipse(pl.x,pl.y-2,20,8,0,0,6.29); ctx.fill(); if(!pl.used){ drawGlow(pl.x,pl.y,42,'#7fd8ff',0.5); ctx.fillStyle='#dff6ff'; ctx.font='bold 11px sans-serif'; ctx.textAlign='center'; ctx.fillText('许愿池',pl.x,pl.y-20); } }
  // 宝箱：木纹箱体 + 铁箍 + 金锁，未开时透出暖光
  G.chests.forEach(c=>{
    ctx.fillStyle='rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(c.x,c.y+9,16,4.4,0,0,6.29); ctx.fill();
    if(c.opened){ ctx.fillStyle='#4a3826'; ctx.fillRect(c.x-13,c.y-4,26,12); ctx.fillStyle='#2e2115'; ctx.fillRect(c.x-13,c.y-4,26,5); ctx.fillStyle='rgba(0,0,0,.35)'; ctx.fillRect(c.x-11,c.y+1,22,3); return; }
    const bob=Math.sin(c.t*3)*2;
    drawGlow(c.x,c.y+bob,34,'#f5c542',0.5);
    addLight(c.x,c.y,52,0.5);
    ctx.fillStyle='#7c4f24'; ctx.fillRect(c.x-14,c.y-8+bob,28,17);
    ctx.fillStyle='#96652f'; ctx.fillRect(c.x-14,c.y-8+bob,28,8);
    ctx.fillStyle='#b57f3e'; ctx.fillRect(c.x-14,c.y-8+bob,28,3);
    ctx.fillStyle='rgba(30,18,8,.55)'; ctx.fillRect(c.x-14,c.y-1+bob,28,2); ctx.fillRect(c.x-14,c.y+5+bob,28,1.6);
    ctx.fillStyle='#3a3f55'; ctx.fillRect(c.x-14,c.y-8+bob,4,17); ctx.fillRect(c.x+10,c.y-8+bob,4,17);
    ctx.fillStyle='#596274'; ctx.fillRect(c.x-14,c.y-8+bob,4,2); ctx.fillRect(c.x+10,c.y-8+bob,4,2);
    ctx.fillStyle='#f5c542'; ctx.fillRect(c.x-3.4,c.y-4.4+bob,6.8,8.6);
    ctx.fillStyle='#ffe98a'; ctx.fillRect(c.x-3.4,c.y-4.4+bob,6.8,2.2);
    ctx.fillStyle='#7a5410'; ctx.beginPath(); ctx.arc(c.x,c.y+0.4+bob,1.7,0,6.29); ctx.fill();
  });
  // 掉落武器：稀有度越高光越盛，史诗以上升起一道光柱
  G.drops.forEach(d=>{
    const bob=Math.sin(d.t*3.4)*3;
    const rarCol=['#cfd4d8','#57d977','#4da3ff','#b07fe8','#f5a623'][d.w.rar];
    if(d.w.rar>=3){
      const bg=ctx.createLinearGradient(0,d.y-72,0,d.y+8);
      bg.addColorStop(0,rgba(rarCol,0)); bg.addColorStop(0.75,rgba(rarCol,0.20+0.07*Math.sin(d.t*4))); bg.addColorStop(1,rgba(rarCol,0.34));
      ctx.fillStyle=bg; ctx.fillRect(d.x-3.4,d.y-72,6.8,80);
      addLight(d.x,d.y,64,0.55);
    }
    drawGlow(d.x,d.y+bob,d.w.rar>=3?30:20,rarCol,0.55+0.2*Math.sin(d.t*4));
    ctx.fillStyle='rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(d.x,d.y+10,13,4,0,0,6.29); ctx.fill();
    drawWeaponShape(d.x,d.y+bob,-0.5,d.w);
    ctx.font='bold 10px sans-serif'; ctx.textAlign='center';
    ctx.fillStyle=['#cfd4d8','#57d977','#4da3ff','#b07fe8','#f5a623'][d.w.rar];
    ctx.fillText(d.w.name,d.x,d.y-16+bob);
    const rune=TavernInventory.runes[d.w.rune];
    if(rune){ctx.fillStyle=rune.color;ctx.fillText(rune.name+' · '+rune.build,d.x,d.y-27+bob);}
  });
  // 拾取物
  G.pickups.forEach(pk=>{
    const bob=Math.sin(pk.t*5+pk.x)*2;
    ctx.fillStyle='rgba(0,0,0,.26)'; ctx.beginPath(); ctx.ellipse(pk.x,pk.y+8,7,2.6,0,0,6.29); ctx.fill();
    if(pk.kind==='coin') drawGlow(pk.x,pk.y+bob,13,'#f5c542',0.5);
    if(pk.kind==='energy') addLight(pk.x,pk.y,40,0.4);
    if(pk.kind==='heart') addLight(pk.x,pk.y,44,0.45);
    if(pk.kind==='coin'){ ctx.fillStyle='#f5c542'; ctx.beginPath(); ctx.arc(pk.x,pk.y+bob,5,0,6.29); ctx.fill(); ctx.fillStyle='#c9930a'; ctx.beginPath(); ctx.arc(pk.x,pk.y+bob,2.4,0,6.29); ctx.fill(); ctx.strokeStyle='rgba(255,240,180,.9)'; ctx.lineWidth=1.2; const ca=pk.t*4; ctx.beginPath(); ctx.moveTo(pk.x+Math.cos(ca)*8,pk.y+bob+Math.sin(ca)*8); ctx.lineTo(pk.x+Math.cos(ca)*11,pk.y+bob+Math.sin(ca)*11); ctx.moveTo(pk.x+Math.cos(ca+2.4)*8,pk.y+bob+Math.sin(ca+2.4)*8); ctx.lineTo(pk.x+Math.cos(ca+2.4)*11,pk.y+bob+Math.sin(ca+2.4)*11); ctx.stroke(); ctx.lineWidth=1; }
    if(pk.kind==='energy'){ const er=pk.big?8:4.6; ctx.fillStyle='rgba(77,163,255,.3)'; ctx.beginPath(); ctx.arc(pk.x,pk.y+bob,er+4.5,0,6.29); ctx.fill(); ctx.fillStyle='#4da3ff'; ctx.beginPath(); ctx.arc(pk.x,pk.y+bob,er,0,6.29); ctx.fill(); ctx.fillStyle='#bfe0ff'; ctx.beginPath(); ctx.arc(pk.x-1.4,pk.y-1.4+bob,er*0.37,0,6.29); ctx.fill(); if(pk.big){ if(icoReady('mana')) ctx.drawImage(ICO.mana,pk.x-10,pk.y-11+bob,20,20); else { ctx.fillStyle='#fff6bf'; ctx.font='bold 11px sans-serif'; ctx.textAlign='center'; ctx.fillText('⚡',pk.x,pk.y+4+bob); } } }
    if(pk.kind==='heart'){ ctx.fillStyle='rgba(229,72,77,.28)'; ctx.beginPath(); ctx.arc(pk.x,pk.y+bob,12+Math.sin(pk.t*6)*1.6,0,6.29); ctx.fill(); if(icoReady('heart')){ const hs=pk.big?25:18; ctx.drawImage(ICO.heart,pk.x-hs/2,pk.y-hs/2+bob,hs,hs*0.93); } else { ctx.fillStyle='#e5484d'; ctx.font=(pk.big?'21px':'15px')+' sans-serif'; ctx.textAlign='center'; ctx.fillText('♥',pk.x,pk.y+(pk.big?8:5)+bob); } ctx.fillStyle='#ffd9de'; ctx.font='9px sans-serif'; ctx.fillText('+',pk.x+8,pk.y-6+bob); }
    if(pk.kind&&pk.kind.indexOf('mat')===0){ const m=MATS[+pk.kind.slice(3)]; if(m){ ctx.fillStyle=m.color; ctx.globalAlpha=0.3; ctx.beginPath(); ctx.arc(pk.x,pk.y+bob,9+Math.sin(pk.t*6)*1.6,0,6.29); ctx.fill(); ctx.globalAlpha=1; ctx.font='13px sans-serif'; ctx.textAlign='center'; ctx.fillText(m.ico,pk.x,pk.y+5+bob); } }
  });
  // 敌人（按 y 排序和玩家一起画）
  const drawables=[];
  G.enemies.forEach(e=>{ if(!e.dead&&isVisible(e.x,e.y,100)&&(e.active||dist2(e,P)<420*420)) drawables.push({y:e.y,o:'e',e}); });
  if(G.allies) G.allies.forEach(a=>{ if(!a.dead) drawables.push({y:a.y,o:'a',a}); });
  drawables.push({y:P.y,o:'p'});
  drawables.sort((a,b)=>a.y-b.y);
  drawables.forEach(d=>{ if(d.o==='e'){ drawEnemy(d.e); ctx.globalAlpha=1; } else if(d.o==='a'){ const a=d.a, gs=SPR_S.imp||SPR.imp; ctx.fillStyle='rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(a.x,a.y+9,9,3.4,0,0,6.29); ctx.fill(); drawGlow(a.x,a.y,20,'#7fe8a8',0.35); if(gs) ctx.drawImage(gs,a.x-13,a.y-16+Math.sin(G.time*6+a.phase)*1.4,26,26); if(a.hp<a.maxhp){ ctx.fillStyle='rgba(0,0,0,.6)'; ctx.fillRect(a.x-11,a.y-22,22,3.4); ctx.fillStyle='#7fe8a8'; ctx.fillRect(a.x-10.4,a.y-21.4,20.8*Math.max(0,a.hp/a.maxhp),2); } } else drawPlayer(); });
  /* 法师法阵：紫色符文圈缓缓转，站在里面回蓝 + 伤害（生效判定在 update） */
  if(P.circle&&P.circle.t>0){ const c=P.circle;
    drawGlow(c.x,c.y,c.r+16,'#c39bff',0.3); addLight(c.x,c.y,c.r+50,0.6);
    ctx.save(); ctx.globalAlpha=0.75; ctx.strokeStyle='#c39bff'; ctx.lineWidth=2.2;
    ctx.beginPath(); ctx.arc(c.x,c.y,c.r,0,6.29); ctx.stroke();
    ctx.globalAlpha=0.5; ctx.beginPath(); ctx.arc(c.x,c.y,c.r*0.78,0,6.29); ctx.stroke();
    ctx.globalAlpha=0.85; ctx.fillStyle='#e8d9ff';
    for(let i=0;i<6;i++){ const aa=G.time*0.7+i*Math.PI/3; ctx.fillRect(c.x+Math.cos(aa)*c.r*0.89-2,c.y+Math.sin(aa)*c.r*0.89-2,4,4); }
    ctx.restore(); ctx.globalAlpha=1;
  }
  // 挥砍弧：外层武器色气浪 + 内层白色刃光 + 前缘亮线，挥砍有速度感；竖劈转成竖弧、重击更大
  G.slashes.forEach(s=>{
    const k=s.t/s.max, LL=s.len*(s.big?1.3:1);
    ctx.save(); ctx.translate(s.x,s.y); ctx.rotate(s.ang+(s.vert?1.25:0));
    ctx.globalAlpha=k*0.5; ctx.fillStyle=s.color;
    ctx.beginPath(); ctx.moveTo(0,0); ctx.arc(0,0,LL,-s.arc/2,s.arc/2); ctx.closePath(); ctx.fill();
    ctx.globalAlpha=k*0.55; ctx.fillStyle='#ffffff';
    ctx.beginPath(); ctx.moveTo(0,0); ctx.arc(0,0,LL*0.8,-s.arc/2,s.arc/2); ctx.closePath(); ctx.fill();
    ctx.globalAlpha=k*0.9; ctx.strokeStyle='#ffffff'; ctx.lineWidth=2.4;
    ctx.beginPath(); ctx.arc(0,0,LL*0.94,-s.arc/2,s.arc/2); ctx.stroke();
    ctx.globalAlpha=k*0.5; ctx.strokeStyle=s.color; ctx.lineWidth=4.4;
    ctx.beginPath(); ctx.arc(0,0,LL*1.02,-s.arc/2,s.arc*0.28); ctx.stroke();
    ctx.restore(); ctx.globalAlpha=1;
  });
  /* 瞄准轨迹：手动瞄准时一条虚线预告弹道 + 尽头准星圈，打没打中一眼分清 */
  if(G.aiming&&P.weapon.type!=='melee'){
    const gx=P.x+Math.cos(P.face)*128, gy=P.y+Math.sin(P.face)*128;
    ctx.save(); ctx.setLineDash([7,7]); ctx.strokeStyle='rgba(255,240,200,.4)'; ctx.lineWidth=1.6;
    ctx.beginPath(); ctx.moveTo(P.x+Math.cos(P.face)*20,P.y+Math.sin(P.face)*20); ctx.lineTo(gx,gy); ctx.stroke(); ctx.setLineDash([]);
    ctx.strokeStyle='rgba(255,240,200,.75)'; ctx.beginPath(); ctx.arc(gx,gy,7,0,6.29); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(gx-11,gy); ctx.lineTo(gx-4,gy); ctx.moveTo(gx+4,gy); ctx.lineTo(gx+11,gy); ctx.moveTo(gx,gy-11); ctx.lineTo(gx,gy-4); ctx.moveTo(gx,gy+4); ctx.lineTo(gx,gy+11); ctx.stroke();
    ctx.restore();
  }
  // 子弹
  // 子弹：按武器造型画 —— 弩箭是带尾羽的箭杆、法杖是发光法球、轮刃是旋转花瓣，不再全是圆点
  if(G.bullets.length>150) TavernRenderer.tracers(ctx,G.bullets,isVisible);
  else G.bullets.forEach(b=>{
    if(!isVisible(b.x,b.y)) return;
    const ba=Math.atan2(b.vy,b.vx);
    /* 拖尾：法球拉出渐隐光轨，箭矢拉出细风线 */
    if(b.wtype==='staff'){
      addLight(b.x,b.y,54,0.55);
      const tx=b.x-b.vx*0.045, ty=b.y-b.vy*0.045;
      const tg=ctx.createLinearGradient(tx,ty,b.x,b.y);
      tg.addColorStop(0,rgba(b.color,0)); tg.addColorStop(1,rgba(b.color,0.5));
      ctx.strokeStyle=tg; ctx.lineWidth=b.r*1.5; ctx.lineCap='round';
      ctx.beginPath(); ctx.moveTo(tx,ty); ctx.lineTo(b.x,b.y); ctx.stroke(); ctx.lineCap='butt';
    } else {
      ctx.strokeStyle='rgba(240,235,220,.30)'; ctx.lineWidth=1.6;
      ctx.beginPath(); ctx.moveTo(b.x-b.vx*0.03,b.y-b.vy*0.03); ctx.lineTo(b.x,b.y); ctx.stroke();
    }
    ctx.save(); ctx.translate(b.x,b.y); ctx.rotate(ba);
    if(b.wtype==='staff'){
      drawGlow(0,0,b.r+8,b.color,0.85);
      ctx.fillStyle=b.color; ctx.beginPath(); ctx.arc(0,0,b.r,0,6.29); ctx.fill();
      ctx.fillStyle='rgba(255,255,255,.9)'; ctx.beginPath(); ctx.arc(-1,-1,b.r*0.42,0,6.29); ctx.fill();
    } else if(b.icon==='sakura'){
      ctx.rotate(G.time*14);
      ctx.fillStyle=b.color; for(let i=0;i<4;i++){ ctx.rotate(Math.PI/2); ctx.beginPath(); ctx.ellipse(3.4,0,3.6,1.9,0,0,6.29); ctx.fill(); }
      ctx.fillStyle='#fff0f7'; ctx.beginPath(); ctx.arc(0,0,1.7,0,6.29); ctx.fill();
    } else {
      ctx.fillStyle='#d8c49a'; ctx.fillRect(-8,-1.1,13,2.2);
      ctx.fillStyle='#eef4fa'; ctx.beginPath(); ctx.moveTo(5,-2.6); ctx.lineTo(10,0); ctx.lineTo(5,2.6); ctx.closePath(); ctx.fill();
      ctx.fillStyle=b.color; ctx.fillRect(-8,-3,3.4,2); ctx.fillRect(-8,1,3.4,2);
    }
    ctx.restore();
  });
  G.ebullets.forEach(b=>{ drawGlow(b.x,b.y,b.r+8,b.color,0.75); ctx.fillStyle=b.color; ctx.beginPath(); ctx.arc(b.x,b.y,b.r,0,6.29); ctx.fill(); ctx.fillStyle='rgba(255,255,255,.75)'; ctx.beginPath(); ctx.arc(b.x-1.2,b.y-1.2,b.r*0.36,0,6.29); ctx.fill(); });
  /* 命中标记：打中瞬间在怪身上闪一个叉（暴击金色大叉），和未命中的灰屑完全分开 */
  if(G.hitmarks) G.hitmarks.forEach(m=>{
    const k=m.t/m.max, sz=m.crit?11:7;
    ctx.globalAlpha=k; ctx.strokeStyle=m.crit?'#f5c542':'#ffffff'; ctx.lineWidth=m.crit?2.6:2;
    ctx.beginPath(); ctx.moveTo(m.x-sz,m.y-sz); ctx.lineTo(m.x+sz,m.y+sz); ctx.moveTo(m.x+sz,m.y-sz); ctx.lineTo(m.x-sz,m.y+sz); ctx.stroke(); ctx.lineWidth=1; ctx.globalAlpha=1;
  });
  // 粒子
  G.parts.forEach(p=>{
    if(!isVisible(p.x,p.y,p.kind==='arc'?170:85)) return;
    if(p.kind==='ghost'){ const gs=SPR_W[p.ekind]||SPR[p.ekind]; if(gs){ const k=Math.max(0,p.t/p.max), sc=(p.S||2.2)*(0.5+0.5*k); ctx.globalAlpha=k*0.85; ctx.save(); ctx.translate(p.x,p.y-(1-k)*8); ctx.rotate((1-k)*0.55*(p.flip||1)); ctx.scale(sc*(p.flip||1),sc); ctx.drawImage(gs,-gs.width/2,-gs.height/2); ctx.restore(); ctx.globalAlpha=1; } return; }
    if(p.kind==='bolt'){ ctx.strokeStyle='#ffe066'; ctx.lineWidth=3; ctx.beginPath(); ctx.moveTo(p.x,p.y-64); ctx.lineTo(p.x+6,p.y-30); ctx.lineTo(p.x-3,p.y-14); ctx.lineTo(p.x+4,p.y); ctx.stroke(); return; }
    if(p.kind==='arc'){ ctx.globalAlpha=Math.max(0,p.t/p.max); ctx.strokeStyle='#ffe066'; ctx.lineWidth=2; ctx.beginPath(); ctx.moveTo(p.x,p.y); const seg=4; for(let i=1;i<=seg;i++){ const fx=p.x+(p.x2-p.x)*i/seg, fy=p.y+(p.y2-p.y)*i/seg+(i<seg?rnd(-6,6):0); ctx.lineTo(fx,fy); } ctx.stroke(); ctx.globalAlpha=1; return; }
    if(p.kind==='tongue'){ ctx.globalAlpha=Math.max(0,p.t/p.max); ctx.strokeStyle='#e88aa0'; ctx.lineWidth=4.5; ctx.lineCap='round'; ctx.beginPath(); ctx.moveTo(p.x,p.y); ctx.lineTo(p.x2,p.y2); ctx.stroke(); ctx.lineCap='butt'; ctx.globalAlpha=1; return; }
    if(p.kind==='fog'){ ctx.globalAlpha=Math.sin(Math.min(1,Math.max(0,1-p.t/p.max))*Math.PI)*0.13; if(SMOKE_C) ctx.drawImage(SMOKE_C,p.x-p.size,p.y-p.size*0.6,p.size*2,p.size*1.2); ctx.globalAlpha=1; return; }
    if(p.kind==='smoke'){ const rr=p.size*(1.7-p.t/p.max); ctx.globalAlpha=Math.max(0,p.t/p.max)*0.55; if(SMOKE_C) ctx.drawImage(SMOKE_C,p.x-rr,p.y-rr,rr*2,rr*2); ctx.globalAlpha=1; return; }
    if(p.kind==='wisp'){ ctx.globalAlpha=Math.max(0,p.t/p.max)*0.5; ctx.fillStyle=p.color; ctx.beginPath(); ctx.arc(p.x,p.y,p.size*1.7,0,6.29); ctx.fill(); ctx.globalAlpha=Math.max(0,p.t/p.max)*0.95; ctx.beginPath(); ctx.arc(p.x,p.y,p.size*0.7,0,6.29); ctx.fill(); ctx.globalAlpha=1; return; }
    if(p.kind==='ambient'){ ctx.globalAlpha=Math.max(0,Math.min(1,p.t/p.max))*0.85; ctx.fillStyle=p.color; ctx.beginPath(); ctx.arc(p.x,p.y,p.size,0,6.29); ctx.fill(); ctx.globalAlpha=1; return; }
    /* 普通火花：先铺一层同色辉光再画像素芯，命中点不再是孤零零的方块 */
    if(SETTINGS.quality==='high'&&p.color&&p.color.charAt(0)==='#') drawGlow(p.x,p.y,p.size*2.6,p.color,Math.max(0,p.t/p.max)*0.7);
    ctx.globalAlpha=Math.max(0,p.t/p.max); ctx.fillStyle=p.color; ctx.fillRect(p.x-p.size/2,p.y-p.size/2,p.size,p.size); ctx.globalAlpha=1;
  });
  // 击打冲击环：命中扩散一圈，暴击/击杀更大更亮
  G.rings.forEach(r=>{
    const k=1-r.t/r.max;
    ctx.globalAlpha=(1-k)*0.8; ctx.strokeStyle=r.color; ctx.lineWidth=2.5*(1-k)+0.6;
    ctx.beginPath(); ctx.arc(r.x,r.y,6+k*r.maxR,0,6.29); ctx.stroke();
    ctx.globalAlpha=(1-k)*0.45; ctx.lineWidth=1.2;
    ctx.beginPath(); ctx.arc(r.x,r.y,(6+k*r.maxR)*0.68,0,6.29); ctx.stroke(); ctx.globalAlpha=1;
  });
  // 漂浮文字
  ctx.textAlign='center';
  G.texts.forEach(t=>{ const age=0.8-t.t, pop=age<0.12?(0.6+age/0.12*0.55):Math.max(1,1.15-(age-0.12)*0.3); ctx.font='900 '+((t.size||12.5)*pop)+'px sans-serif'; ctx.globalAlpha=Math.min(1,t.t/0.4); ctx.fillStyle='#000'; ctx.fillText(t.txt,t.x+1.5,t.y+1.5); ctx.fillStyle=t.color; ctx.fillText(t.txt,t.x,t.y); ctx.globalAlpha=1; });
  ctx.restore();
  TavernDungeon.exploration(ctx,G,P,ox,oy,VW,VH,TILE);
  // 动态光照：越深的层越暗，火光/法光/裂隙把黑暗挖开；再叠一层胶片颗粒收尾
  renderLighting(cam.x-shx, cam.y-shy, clamp(.20+G.floor*.011,0,.32));
  /* 每层光色：整层罩一层极淡的主题色，配合地砖色与柱子造型，换层立刻有新地方的感觉 */
  ctx.fillStyle=rgba(th.deco,0.05); ctx.fillRect(0,0,VW,VH);
  /* 亮部泛光：只给最亮的东西（法球 / Boss / 裂隙）叠一层柔光晕，亮部微微过曝发光；
     精灵与墙体本体不做任何模糊处理，像素边缘保持锐利 */
  if(SETTINGS.light){ ctx.save(); ctx.globalCompositeOperation='lighter';
    G.bullets.forEach(b=>{ if(b.wtype==='staff'&&G.bullets.length<=150&&isVisible(b.x,b.y)) drawGlow(b.x+ox,b.y+oy,30,b.color,0.16); });
    if(G.boss&&!G.boss.dead) drawGlow(G.boss.x+ox,G.boss.y+oy,72,'#b07fe8',0.10);
    if(G.portal) drawGlow(G.portal.x+ox,G.portal.y+oy,58,'#2fd4c4',0.13);
    ctx.restore(); }
  if(G.floor===TOTAL_FLOORS){ ctx.fillStyle='rgba(165,35,45,.07)'; ctx.fillRect(0,0,VW,VH); }
  applyGrain();
  // 暗角
  const vg=ctx.createRadialGradient(VW/2,VH/2,Math.min(VW,VH)*0.42,VW/2,VH/2,Math.max(VW,VH)*0.78);
  vg.addColorStop(0,'rgba(0,0,0,0)'); vg.addColorStop(1,'rgba(0,0,0,.36)');
  ctx.fillStyle=vg; ctx.fillRect(0,0,VW,VH);
  drawThreats(ox,oy);
  drawBossArena(ox,oy);
  drawComboGlow(); /* 高连斩金色辉光（A 以上） */
  // 技能冷却提示
  if(G&&G.state==='play'){
    if(G.combo>=5){ ctx.font='900 17px sans-serif'; ctx.textAlign='right'; ctx.fillStyle='#000'; ctx.fillText(G.combo+' 连击',VW-15,104); ctx.fillStyle='#ffd94d'; ctx.fillText(G.combo+' 连击',VW-16,103); }
    ctx.font='bold 12px sans-serif'; ctx.textAlign='left';
    const label=P.hero.skillName+(P.skillCd>0?' · '+P.skillCd.toFixed(0)+'s':' · 就绪 [Q]');
    ctx.fillStyle='rgba(0,0,0,.5)'; const tw=ctx.measureText(label).width+16; ctx.fillRect(VW-tw-12,VH-34,tw,24);
    ctx.fillStyle=P.skillCd>0?'#9a958a':'#7fd8ff'; ctx.fillText(label,VW-tw-4,VH-18);
  }
}
/* ===== 新武器图标：每把武器独立像素造型（掉落 / 手持 / HUD 共用） ===== */
function drawWeaponShape(x,y,ang,w){
  ctx.save(); ctx.translate(x,y); ctx.rotate(ang);
  const ic=w.icon||'sword', C=w.color;
  const px=(a,b,ww,hh,col)=>{ ctx.fillStyle=col; ctx.fillRect(a,b,ww,hh); };
  if(ic==='sword'){
    px(-7,-2,7,4,'#6b4a2b'); px(-7,-2,7,1.4,'#8a6238'); px(-1,-5,3,10,'#f5c542'); px(-1,-5,3,2,'#ffe98a');
    px(2,-1.8,w.len,3.6,'#aeb9c6'); px(2,-1.8,w.len,1.3,'#eef4fa'); px(2+w.len,-1,5,2,'#dfe6ee'); px(4,1,10,1,'rgba(70,90,120,.6)');
  } else if(ic==='hammer'){
    px(-6,-2,16,4,'#6b4a2b'); px(-6,-2,16,1.4,'#8a6238');
    px(9,-8,11,16,'#7d8798'); px(9,-8,11,4,'#c3cedb'); px(9,4,11,3,'#596274'); px(12,-4,5,8,C); px(13.4,-2.4,2.2,4.8,'#fff6bf');
  } else if(ic==='bow'||ic==='oldbow'||ic==='longbow'||ic==='hunterbow'){
    ctx.strokeStyle=ic==='oldbow'?'#8a6238':'#a5713d'; ctx.lineWidth=3; ctx.beginPath(); ctx.arc(2,0,12,-1.25,1.25); ctx.stroke();
    ctx.strokeStyle='rgba(240,240,230,.85)'; ctx.lineWidth=1; ctx.beginPath(); const ex=2+Math.cos(1.25)*12, ey=Math.sin(1.25)*12; ctx.moveTo(2+Math.cos(-1.25)*12,-ey); ctx.lineTo(ex,ey); ctx.stroke();
    px(-3,-1,17,2,'#d8c49a'); px(13,-2.4,5,4.8,'#eef4fa'); if(ic==='oldbow'){ px(4,-6,3,3,'#7a4a2b'); px(4,3,3,3,'#7a4a2b'); }
  } else if(ic==='repeater'||ic==='triplebow'||ic==='scatterbow'||ic==='dragonbow'||ic==='twinbow'||ic==='firebow'){
    const big=ic==='dragonbow', wide=ic==='scatterbow';
    px(-6,-2.4,big?20:16,4.8,'#6b4a2b'); px(-6,-2.4,big?20:16,1.6,'#9a744a');
    ctx.strokeStyle=big?'#3f7d4e':(wide?'#b3543a':'#8a6238'); ctx.lineWidth=big?4:3; ctx.beginPath(); ctx.arc(8,0,wide?13:11,-1.15,1.15); ctx.stroke();
    ctx.strokeStyle='rgba(240,240,230,.8)'; ctx.lineWidth=1; ctx.beginPath(); ctx.moveTo(8,wide?-12.4:-10.4); ctx.lineTo(8,wide?12.4:10.4); ctx.stroke();
    px(2,-1,15,2,'#d8c49a'); px(15,-2,5,4,'#eef4fa');
    if(ic==='triplebow'){ px(2,-4.4,12,1.6,'#d8c49a'); px(2,2.8,12,1.6,'#d8c49a'); }
    if(ic==='scatterbow'){ px(-2,-7,4,4,'#ffb84d'); px(-2,3,4,4,'#ffb84d'); }
    if(big){ px(10,-6,5,4,'#57d977'); px(10,2,5,4,'#57d977'); px(18,-1.6,7,3.2,'#ff5d7a'); }
  } else if(ic==='sakura'){
    px(-6,-1.6,9,3.2,'#6b4a2b');
    ctx.fillStyle='#ff9fd0'; for(let i=0;i<5;i++){ const a=i/5*Math.PI*2; ctx.beginPath(); ctx.arc(9+Math.cos(a)*5,Math.sin(a)*5,3.6,0,6.29); ctx.fill(); }
    ctx.fillStyle='#fff0f7'; ctx.beginPath(); ctx.arc(9,0,3.4,0,6.29); ctx.fill(); ctx.fillStyle='#e5484d'; ctx.beginPath(); ctx.arc(9,0,1.5,0,6.29); ctx.fill();
  } else if(ic==='dagger'){
    px(-6,-2,6,4,'#6b4a2b'); px(0,-4,3,8,'#f5c542'); px(3,-1.4,11,2.8,'#dfe6ee'); px(3,-1.4,11,1,'#ffffff'); px(13,-0.8,4,1.6,'#aeb9c6'); px(4,1.4,7,1,'rgba(127,232,168,.7)');
  } else if(ic==='axe'){
    ctx.save(); ctx.rotate(-0.5); px(-8,-2,20,4,'#6b4a2b'); px(-8,-2,20,1.4,'#8a6238'); ctx.restore();
    px(8,-10,5,20,'#8a8f9c'); px(8,-10,5,3,'#c3cedb'); px(13,-8,7,6,C); px(13,2,7,6,C); px(18,-6,3,12,'#eef4fa');
  } else if(ic==='spear'){
    px(-12,-1.4,30,2.8,'#8a6238'); px(-12,-1.4,30,1,'#b98d54'); px(18,-3.4,5,6.8,'#f5c542');
    px(23,-2,9,4,'#eef4fa'); px(23,-2,9,1.4,'#ffffff'); px(30,-0.8,5,1.6,'#cfe8ff'); px(-4,2,3,6,'#e5484d');
  } else if(ic==='mace'){
    px(-7,-2,15,4,'#6b4a2b'); px(-7,-2,15,1.4,'#8a6238');
    ctx.fillStyle='#8a8f9c'; ctx.beginPath(); ctx.arc(13,0,7,0,6.29); ctx.fill(); ctx.fillStyle='#c3cedb'; ctx.beginPath(); ctx.arc(11,-2,3,0,6.29); ctx.fill();
    px(12,-10,2,4,'#eef4fa'); px(12,6,2,4,'#eef4fa'); px(3,-1,4,2,'#eef4fa'); px(19,-1,4,2,'#eef4fa'); px(11,-2,4,4,C);
  } else if(ic==='saber'){
    px(-7,-2,7,4,'#3a2b20'); px(0,-4.4,3,8.8,'#c9930a');
    px(3,-1.8,8,3.4,'#aeb9c6'); px(11,-3,7,3,'#dfe6ee'); px(17,-4.4,5,2.4,'#eef4fa'); px(5,1.6,9,1,'rgba(87,217,119,.75)'); px(15,1,3,3,'#57d977');
  } else if(ic==='greatsword'){
    px(-8,-2.4,8,4.8,'#3a2b20'); px(-8,-2.4,8,1.6,'#5d4128'); px(0,-6,4,12,'#f5c542'); px(0,-6,4,2,'#ffe98a');
    px(4,-2.6,w.len,5.2,'#aeb9c6'); px(4,-2.6,w.len,1.8,'#eef4fa'); px(4+w.len,-1.4,6,2.8,'#dfe6ee'); px(8,2,12,1.2,'rgba(255,93,122,.7)');
  } else if(ic==='moonwheel'){
    px(-6,-1.6,8,3.2,'#6b4a2b');
    ctx.strokeStyle=C; ctx.lineWidth=3.4; ctx.beginPath(); ctx.arc(11,0,7.4,0,6.29); ctx.stroke();
    ctx.fillStyle='#eef4fa'; [[11,-9],[11,9],[2,0],[20,0]].forEach(s2=>ctx.fillRect(s2[0]-1.4,s2[1]-1.4,2.8,2.8));
    ctx.fillStyle=C; ctx.beginPath(); ctx.arc(11,0,2.6,0,6.29); ctx.fill();
  } else if(ic==='tome'||ic==='voidtome'){
    px(-4,-10,17,20,'#4a2b5a'); px(-4,-10,17,3,C); px(-2,-6,13,13,'#e8e0c8'); px(4,-6,1.6,13,'#4a2b5a'); px(-1,8,11,1.6,'#c9930a');
    ctx.fillStyle=C; ctx.globalAlpha=0.3; ctx.beginPath(); ctx.arc(19,-8,6.4,0,6.29); ctx.fill(); ctx.globalAlpha=1;
    ctx.beginPath(); ctx.arc(19,-8,4,0,6.29); ctx.fill(); ctx.fillStyle='#fff'; ctx.beginPath(); ctx.arc(17.8,-9.2,1.4,0,6.29); ctx.fill();
  } else { /* 法杖系：木杖身 + 元素宝珠 + 光晕，造型按元素区分 */
    px(-7,-1.6,15,3.2,'#5d4128'); px(-7,-1.6,15,1.1,'#8a6238'); px(5,-2.4,3,4.8,'#f5c542');
    ctx.fillStyle=C; ctx.globalAlpha=0.28; ctx.beginPath(); ctx.arc(13,0,8.4,0,6.29); ctx.fill(); ctx.globalAlpha=1;
    if(ic==='froststaff'){ px(10,-6,6,12,'#bfeaff'); px(8,-3,10,6,'#7fd8ff'); px(11.8,-8,2.4,3,'#eaf9ff'); px(11.8,5,2.4,3,'#eaf9ff'); px(6,-1.2,3,2.4,'#eaf9ff'); px(17,-1.2,3,2.4,'#eaf9ff'); }
    else if(ic==='firestaff'||ic==='dragonstaff'||ic==='phoenixstaff'){ ctx.fillStyle='#ff6b4a'; ctx.beginPath(); ctx.arc(13,0,5.6,0,6.29); ctx.fill(); ctx.fillStyle='#ffb84d'; ctx.beginPath(); ctx.arc(13,-1,3.6,0,6.29); ctx.fill(); ctx.fillStyle='#fff3b0'; ctx.beginPath(); ctx.arc(13,-2,1.8,0,6.29); ctx.fill(); px(11,-9,4,4,'#ff6b4a'); if(ic==='dragonstaff'){ px(7,-5,3,3,'#e5484d'); px(7,2,3,3,'#e5484d'); } }
    else if(ic==='starstaff'){ ctx.fillStyle='#c39bff'; ctx.beginPath(); ctx.arc(13,0,5.2,0,6.29); ctx.fill(); ctx.fillStyle='#fff6bf'; [[13,-7],[6,-4],[20,-4],[9,5],[17,5]].forEach(s=>ctx.fillRect(s[0]-1,s[1]-1,2,2)); }
    else { ctx.fillStyle='#6bf2ff'; ctx.beginPath(); ctx.arc(13,0,5.4,0,6.29); ctx.fill(); ctx.fillStyle='#eafcff'; ctx.beginPath(); ctx.arc(11.6,-1.6,2,0,6.29); ctx.fill(); ctx.strokeStyle='#c39bff'; ctx.lineWidth=1.6; ctx.beginPath(); ctx.arc(13,0,8,0,6.29); ctx.stroke(); }
  }
  ctx.restore();
}
function drawWeaponIconTo(g,w){
  g.save(); g.clearRect(0,0,48,24);
  // 在 HUD 小画布上重绘同一套造型（坐标系 48×24，武器横置居中）
  const C=w.color, ic=w.icon||'sword';
  const px=(a,b,ww,hh,col)=>{ g.fillStyle=col; g.fillRect(a,b,ww,hh); };
  g.translate(7,12);
  if(w.type==='staff'&&(ic==='tome'||ic==='voidtome')){
    px(2,-9,20,18,'#4a2b5a'); px(4,-7,16,14,'#e8e0c8'); px(11,-7,2,14,'#4a2b5a'); px(2,-9,20,3,C);
    g.fillStyle=C; g.beginPath(); g.arc(28,-6,4.6,0,6.29); g.fill(); g.fillStyle='#fff'; g.beginPath(); g.arc(26.8,-7.2,1.6,0,6.29); g.fill();
  } else if(w.type==='staff'){
    px(0,-1.6,20,3.2,'#5d4128'); px(12,-2.4,3,4.8,'#f5c542');
    g.fillStyle=C; g.globalAlpha=.3; g.beginPath(); g.arc(27,0,8,0,6.29); g.fill(); g.globalAlpha=1;
    g.beginPath(); g.arc(27,0,5.2,0,6.29); g.fill(); g.fillStyle='#fff'; g.beginPath(); g.arc(25.4,-1.6,1.9,0,6.29); g.fill();
  } else if(w.type==='melee'&&ic==='hammer'){
    px(0,-2,20,4,'#6b4a2b'); px(18,-8,11,16,'#7d8798'); px(18,-8,11,4,'#c3cedb'); px(21,-4,5,8,C);
  } else if(w.type==='melee'&&ic==='axe'){
    px(0,-2,18,4,'#6b4a2b'); px(16,-9,5,18,'#8a8f9c'); px(16,-9,5,3,'#c3cedb'); px(21,-7,8,5,C); px(21,2,8,5,C);
  } else if(w.type==='melee'&&ic==='spear'){
    px(0,-1.4,26,2.8,'#8a6238'); px(24,-3.4,4,6.8,'#f5c542'); px(28,-2,9,4,'#eef4fa'); px(35,-0.8,4,1.6,'#cfe8ff');
  } else if(w.type==='melee'&&ic==='mace'){
    px(0,-2,17,4,'#6b4a2b'); g.fillStyle='#8a8f9c'; g.beginPath(); g.arc(24,0,7,0,6.29); g.fill(); g.fillStyle='#c3cedb'; g.beginPath(); g.arc(22,-2,3,0,6.29); g.fill(); px(23,-10,2,4,'#eef4fa'); px(23,6,2,4,'#eef4fa'); px(23,-2,4,4,C);
  } else if(w.type==='melee'){
    px(0,-2,8,4,'#6b4a2b'); px(8,-5,3,10,'#f5c542'); px(11,-1.8,ic==='greatsword'?24:20,ic==='greatsword'?5:3.6,'#aeb9c6'); px(11,-1.8,ic==='greatsword'?24:20,1.3,'#eef4fa'); if(ic==='dagger'){ px(11,-1.4,10,2.8,'#dfe6ee'); } if(ic==='saber'){ px(24,-4,7,2.6,'#eef4fa'); px(13,1.6,9,1,'rgba(87,217,119,.8)'); }
  } else if(ic==='sakura'||ic==='moonwheel'){
    px(0,-1.6,12,3.2,'#6b4a2b'); g.fillStyle=C; for(let i=0;i<5;i++){ const a=i/5*Math.PI*2; g.beginPath(); g.arc(22+Math.cos(a)*5,Math.sin(a)*5,3.6,0,6.29); g.fill(); } g.fillStyle='#fff0f7'; g.beginPath(); g.arc(22,0,3.2,0,6.29); g.fill();
  } else {
    px(2,-2.4,18,4.8,'#6b4a2b'); px(2,-2.4,18,1.6,'#9a744a');
    g.strokeStyle=C; g.lineWidth=3; g.beginPath(); g.arc(22,0,10,-1.15,1.15); g.stroke();
    g.strokeStyle='rgba(240,240,230,.8)'; g.lineWidth=1; g.beginPath(); g.moveTo(22,-9.5); g.lineTo(22,9.5); g.stroke();
    px(8,-1,16,2,'#d8c49a'); px(22,-2,5,4,'#eef4fa');
  }
  g.restore();
}
/* ================= 角色动态系统 =================
   精灵都是单张静态图，动作靠分层绘制做出来：腿部按步频左右交替迈步、
   身体随步频起伏摇摆、待机呼吸缩放、攻击前冲、受击挤压回弹、施法后坐。
   phase=步频相位（由更新循环按真实位移推进，慢走慢摆、快跑快摆），move=移动强度 0..1 */
const ACTOR_LEG={goblin:3,skeleton:4,mage:3,orc:3,wolf:3,slimeBig:4,boss:4};
function drawChar(spr,S,o){
  const w=spr.width,h=spr.height,dw=w*S,dh=h*S,legR=o.leg||0;
  const sw=(o.move||0)>0.03?Math.sin(o.phase||0)*(o.move||0):0;
  const render=(im,alpha)=>{
    if(alpha!=null)ctx.globalAlpha=alpha;
    if(legR>0&&(o.move||0)>0.03){
      const mid=Math.floor(w/2),bodyDh=dh-legR*S;
      const lx=sw*1.5,lyL=Math.max(0,sw)*1.2,lyR=Math.max(0,-sw)*1.2;
      ctx.drawImage(im,0,0,w,h-legR,-dw/2,-dh/2,dw,bodyDh);
      ctx.drawImage(im,0,h-legR,mid,legR,-dw/2+lx,-dh/2+bodyDh-lyL,mid*S,legR*S);
      ctx.drawImage(im,mid,h-legR,w-mid,legR,-dw/2+mid*S-lx,-dh/2+bodyDh-lyR,(w-mid)*S,legR*S);
    } else ctx.drawImage(im,-dw/2,-dh/2,dw,dh);
    if(alpha!=null)ctx.globalAlpha=1;
  };
  render(spr);
  if(o.white) render(o.white,o.whiteA==null?0.9:o.whiteA);
}
function drawPlayer(){
  const h=P.hero, px=P.x, py=P.y;
  const moving=(keysMove().x||keysMove().y||stickL.active);
  /* 玩家自带一圈暖光，是地牢里最稳的光源 */
  addLight(px,py,176,0.96);
  drawGlow(px,py,54,'#ffd9a0',0.16);
  /* 双层落地阴影 + 呼吸/步态起伏 + 身体随步频轻微左右倾，不再是扁平贴纸 */
  ctx.fillStyle='rgba(0,0,0,.18)'; ctx.beginPath(); ctx.ellipse(px,py+15,16,6,0,0,6.29); ctx.fill();
  ctx.fillStyle='rgba(0,0,0,.36)'; ctx.beginPath(); ctx.ellipse(px,py+13,12,4.4,0,0,6.29); ctx.fill();
  /* ===== 待机/走路性格：骑士沉、法师飘、刺客快、游侠稳 ===== */
  const phaseMul=h.id==='knight'?0.75:(h.id==='assassin'?1.5:(h.id==='mage'?0.7:(h.id==='cleric'?0.9:1.0)));
  const floatY=h.id==='mage'?Math.sin(G.time*2.6)*1.7:0;
  const lowHp=P.hp>0&&P.hp<=Math.ceil(P.maxhp*0.3);
  const pant=lowHp?Math.sin(G.time*7)*0.7:0; /* 血少喘气：呼吸又急又浅 */
  const nearWall=lowHp&&G.map&&[tileAt(px+20,py),tileAt(px-20,py),tileAt(px,py+20),tileAt(px,py-20)].some(t=>t>=1);
  const walkPose=G.hitstop>0?(P.lastDrawWalk??P.walkT):(P.lastDrawWalk=P.walkT);
  let bob=moving?Math.abs(Math.sin(walkPose*phaseMul))*2.2:Math.sin(G.time*2.2)*0.7;
  bob+=floatY+pant*0.4; if(nearWall) bob*=0.5; /* 靠墙时扶着墙，起伏都小了 */
  let lean=moving?Math.sin(walkPose*phaseMul)*0.05:Math.sin(G.time*1.4)*0.012;
  if(lowHp) lean+=0.07; if(nearWall) lean+=0.09; /* 血少佝偻、扶墙 */
  lean-=(P.hurtLean||0)*0.5; /* 受击后仰踉跄 */
  /* 攻击前冲 / 开火后坐 / 受击挤压 / 待机呼吸 / 翻滚整圈旋转：身体不再是贴着走的纸片 */
  let lx=0, ly=0;
  if(P.swingT>0){ const sp=Math.sin((1-P.swingT/0.22)*Math.PI); lx+=Math.cos(P.face)*sp*3.6; ly+=Math.sin(P.face)*sp*3.6; }
  if((P.recoil||0)>0){ lx-=Math.cos(P.face)*(P.recoil||0)*1.6; ly-=Math.sin(P.face)*(P.recoil||0)*1.6; }
  const hk=Math.max(0,(P.hurtT||0)/0.25);
  const brS=moving?1:1+Math.sin(G.time*(lowHp?7:2.2))*(lowHp?0.03:0.016);
  const sqX=(1+0.13*hk)*brS, sqY=(1-0.11*hk)*(moving?1-0.03*Math.abs(Math.sin(walkPose*phaseMul)):2-brS);
  /* 死亡动作：倒地——身体转平、沉下去、化光淡出 */
  const deadK=P.deadAnim>0?(0.7-P.deadAnim)/0.7:0;
  ctx.save(); ctx.translate(px+lx,py-bob+ly+deadK*7); ctx.rotate(lean+(P.rollT>0?(1-P.rollT/(P.rollDur||0.26))*Math.PI*2:0)+deadK*1.35);
  if(deadK>0) ctx.globalAlpha=Math.max(0.2,1-deadK*0.75);
  if(P.stealth>0) ctx.globalAlpha=0.35;
  if(P.invuln>0&&Math.floor(G.time*16)%2===0) ctx.globalAlpha*=0.45;
  const spr=h.sprS||h.spr, S=2.5;
  const flip=Math.cos(P.face)<0?-1:1;
  ctx.scale(flip*sqX,sqY);
  drawChar(spr,S,{leg:6,phase:walkPose*phaseMul,move:h.id==='mage'?(moving?0.4:0):(moving?1:0),white:(P.hurtT>0&&h.sprW)?h.sprW:null,whiteA:Math.min(1,P.hurtT/0.25)*0.55});
  ctx.restore();
  if(deadK>0) drawGlow(px,py,44+deadK*30,'#ffe9b0',0.35+deadK*0.4); /* 化光 */
  // 武器指向
  const w=P.weapon;
  const rec=(P.recoil||0)*4;
  const wx=px+lx+Math.cos(P.face)*(15-rec), wy=py-bob*0.7+Math.sin(P.face)*(13-rec);
  let wang=P.face;
  if(w.type==='melee'&&P.swingT>0) wang=P.face+ (0.9-(P.swingT/0.22)*1.8)*P.swingDir;
  /* 待机小动作：骑士擦剑（微晃）/ 法师转法杖（大摆）/ 刺客转匕首（快摆）/ 游侠试弦（慢摆） */
  if(!moving&&(P.idleT||0)>1.2){ if(h.id==='knight') wang+=Math.sin(G.time*2.2)*0.07; else if(h.id==='mage') wang+=Math.sin(G.time*5.2)*0.55; else if(h.id==='assassin') wang+=Math.sin(G.time*9)*0.4; else if(h.id==='ranger') wang+=Math.sin(G.time*1.8)*0.09; else if(h.id==='cleric') wang+=Math.sin(G.time*2.6)*0.12; }
  drawWeaponShape(wx,wy,wang,w);
  if(P.dual>0) drawWeaponShape(px-Math.cos(P.face)*12,py-Math.sin(P.face)*10,P.face+Math.PI,w);
  /* 骑士举盾：朝向方向一道青色盾弧，挡的方向一眼看清 */
  if((P.shieldT||0)>0){ ctx.save(); ctx.strokeStyle='rgba(127,232,255,.9)'; ctx.lineWidth=3.5; ctx.beginPath(); ctx.arc(px,py,27,P.face-1.05,P.face+1.05); ctx.stroke();
    ctx.strokeStyle='rgba(127,232,255,.35)'; ctx.lineWidth=7; ctx.beginPath(); ctx.arc(px,py,27,P.face-1.05,P.face+1.05); ctx.stroke(); ctx.restore(); }
  if(P.rollT>0){ ctx.strokeStyle='rgba(255,255,255,.5)'; ctx.beginPath(); ctx.arc(px,py,18,0,6.29); ctx.stroke(); }
}
/* 具名 Boss 立绘绘制：按用户给的图——金骷髅弓箭手 / 灰蓝飞龙橙翅 / 灰黑巨蛤蟆黄眼 / 灰绿兽人抡铁锤 */
function drawBossSprite(e){
  const B=BOSS_IMG[e.bossType]; if(!B) return;
  const tgt=G.td?G.core:P;
  const tAng=Math.atan2((tgt?tgt.y:e.y)-e.y,(tgt?tgt.x:e.x)-e.x);
  const flip=(e.bossType==='serpent'||e.bossType==='archer') ? (Math.cos(tAng)<0?-1:1) : 1;
  ctx.fillStyle='rgba(0,0,0,.2)'; ctx.beginPath(); ctx.ellipse(e.x,e.y+e.r*0.92,e.r*1.25,e.r*0.44,0,0,6.29); ctx.fill();
  ctx.fillStyle='rgba(0,0,0,.36)'; ctx.beginPath(); ctx.ellipse(e.x,e.y+e.r*0.85,e.r,e.r*0.34,0,0,6.29); ctx.fill();
  drawGlow(e.x,e.y,e.r+30, e.bossType==='archer'?'#7fe8ff':(e.bossType==='toad'?'#8ee06a':(e.bossType==='serpent'?'#7fb8ff':'#ffb84d')),0.4);
  addLight(e.x,e.y,150,0.8);
  let S=e.bossType==='serpent'?158:(e.bossType==='archer'?116:(e.bossType==='toad'?108:114));
  let bobY=Math.sin(G.time*2.1+e.phase)*0.6, extraScale=1;
  if(e.bossType==='serpent'){ bobY=Math.sin(G.time*3.1+e.phase)*4.2; } /* 会飞：上下盘旋浮动 */
  if(e.bossType==='toad'&&(e.leapT||0)>0){ extraScale=1.22; bobY-=12; } /* 跳压半空：变大 + 离地 */
  if((e.dashT||0)>0) extraScale=1.05;
  const hk=Math.max(0,(e.hitT||0)/0.12);
  const sqX=(1+0.16*hk)*extraScale, sqY=(1-0.13*hk)*extraScale;
  ctx.save(); ctx.translate(e.x,e.y-bobY); ctx.scale(flip*sqX,sqY);
  ctx.drawImage(B.img,-S/2,-S/2,S,S);
  if(e.hitT>0){ ctx.globalAlpha=Math.min(1,e.hitT/0.12)*0.85; ctx.drawImage(B.white,-S/2,-S/2,S,S); ctx.globalAlpha=1; }
  ctx.restore();
  if(e.active&&e.hp<e.maxhp){
    const wdt=64, pct=Math.max(0,e.hp/e.maxhp);
    ctx.fillStyle='rgba(0,0,0,.68)'; ctx.fillRect(e.x-wdt/2-1,e.y-e.r-16,wdt+2,7);
    ctx.fillStyle='#e5484d'; ctx.fillRect(e.x-wdt/2,e.y-e.r-15,wdt*pct,5);
    /* 头顶架势小条：金条攒满就会踉跄 */
    if(e.postureMax!=null){ ctx.fillStyle='rgba(0,0,0,.6)'; ctx.fillRect(e.x-wdt/2-1,e.y-e.r-8,wdt+2,4.6);
      ctx.fillStyle=(e.staggerT||0)>0?'#ffe066':'#c9930a'; ctx.fillRect(e.x-wdt/2,e.y-e.r-7.4,wdt*clamp((e.posture||0)/e.postureMax,0,1),3.4); }
  }
  if((e.staggerT||0)>0){ ctx.font='15px sans-serif'; ctx.textAlign='center'; ctx.fillText('💫',e.x,e.y-e.r-22); }
}
function drawEnemy(e){
  if(e.roster&&drawTDRosterEnemy(e)) return;
  if(SETTINGS.quality==='low'&&G.enemies.length>=80&&!e.boss&&!e.miniBoss){
    const sprites=e.hitT>0?SPR_W:SPR_S;
    const spr=sprites[e.kind]||SPR[e.kind]||SPR.slime;
    const width=spr.width*2.2, height=spr.height*2.2;
    ctx.globalAlpha=e.stealthOn?.3:1;
    ctx.drawImage(spr,Math.round(e.x-width/2),Math.round(e.y-height/2),width,height);
    if(e.elite){ctx.fillStyle='#e7bd73';ctx.fillRect(e.x-3,e.y-height/2-5,6,3);}
    ctx.globalAlpha=1;
    return;
  }
  if(e.boss&&e.abilT>0&&e.abilT<.85){
    ctx.save(); ctx.strokeStyle='#f4a16e'; ctx.globalAlpha=.4+.5*(1-e.abilT/.85);
    ctx.setLineDash([4,4]); ctx.lineWidth=2; ctx.beginPath();
    ctx.arc(e.x,e.y,e.r+18,0,Math.PI*2); ctx.stroke(); ctx.restore();
  }
  if(e.bossType&&BOSS_IMG[e.bossType]){ drawBossSprite(e); return; }
  const spr=SPR_S[e.kind]||SPR[e.kind]||SPR.slime;
  if(e.stealthOn) ctx.globalAlpha=0.22;
  const baseS=e.kind==='boss'?2.9:(e.kind==='slimeBig'?2.7:(e.kind==='orc'?2.5:(e.kind==='spider'||e.kind==='bat'?2.1:2.25)));
  const S=baseS*(e.elite?1.22:1);
  /* 落地阴影分两层：外圈软影 + 脚下实影，人物不再像贴纸浮在地上 */
  ctx.fillStyle='rgba(0,0,0,.18)'; ctx.beginPath(); ctx.ellipse(e.x,e.y+e.r*0.92,e.r*1.15,e.r*0.42,0,0,6.29); ctx.fill();
  ctx.fillStyle='rgba(0,0,0,.34)'; ctx.beginPath(); ctx.ellipse(e.x,e.y+e.r*0.85,e.r*0.9,e.r*0.32,0,0,6.29); ctx.fill();
  if(e.elite) drawGlow(e.x,e.y,e.r+16,'#f5c542',0.35);
  if(e.kind==='boss'){ drawGlow(e.x,e.y,86,'#b07fe8',0.4); addLight(e.x,e.y,150,0.8); }
  /* ===== 动态：步态按真实位移推进，每种怪各有脾气，不再整齐划一地上下浮 ===== */
  const wk=G.hitstop>0?(e.lastDrawWalk??e.walkPh??0):(e.lastDrawWalk=e.walkPh||0), mv=e.moveAmt||0, frozen=(e.freezeT||0)>0;
  const tgt=G.td?G.core:P;
  const tAng=Math.atan2((tgt?tgt.y:e.y)-e.y,(tgt?tgt.x:e.x)-e.x);
  const flip=Math.cos(tAng)<0?-1:1;
  let ebob, sqX=1, sqY=1, rot=Math.sin(wk)*0.05*mv, ox=0, oy=0;
  if(e.kind==='bat'){ /* 蝙蝠扇翅：横向脉动 + 大幅起伏 + 左右倾摆 */
    ebob=Math.sin(G.time*9+e.phase)*3.4; sqX=1+Math.sin(G.time*18+e.phase)*0.07; sqY=1-Math.sin(G.time*18+e.phase)*0.05; rot=Math.sin(G.time*3+e.phase)*0.08;
  } else if(e.kind==='slime'){ /* 史莱姆果冻：落地压扁、弹起拉长 */
    const j=Math.abs(Math.sin(wk)); ebob=j*1.6*mv; sqY=0.86+0.17*j*(0.35+0.65*mv)+0.03*Math.sin(G.time*3+e.phase); sqX=1+(1-sqY)*0.85; rot=0;
  } else if(e.kind==='spider'){ /* 蜘蛛碎步：高频小摆 + 细微抖动 */
    ebob=Math.abs(Math.sin(wk*1.6))*0.9*mv; rot=Math.sin(G.time*13+e.phase)*0.035+Math.sin(wk)*0.03*mv;
  } else { /* 人形/兽形：迈步起伏 + 待机呼吸浮动 */
    ebob=Math.abs(Math.sin(wk))*2.1*mv+Math.sin(G.time*2.1+e.phase)*0.55; sqY=1-0.035*Math.abs(Math.sin(wk))*mv; sqX=1+0.03*Math.abs(Math.sin(wk))*mv;
  }
  if(frozen){ ebob=0; rot=0; sqX=1; sqY=1; }
  /* 攻击前冲 / 施法后坐 / 狼扑击拉伸 */
  if(e.lungeT>0){ const lp=Math.sin((1-e.lungeT/0.22)*Math.PI); ox+=Math.cos(tAng)*lp*6; oy+=Math.sin(tAng)*lp*6; }
  if(e.castT>0){ const cp=Math.sin((1-e.castT/0.2)*Math.PI); ox-=Math.cos(tAng)*cp*3.4; oy-=Math.sin(tAng)*cp*3.4; sqX+=cp*0.05; }
  if(e.kind==='wolf'&&(e.pounceT||0)>0){ sqX*=1.16; sqY*=0.87; ebob+=2.2; }
  /* 受击挤压回弹：被打瞬间压扁并朝受击方向歪一下，再带一点后仰踉跄 */
  const hk=Math.max(0,(e.hitT||0)/0.12);
  sqX*=1+0.20*hk; sqY*=1-0.16*hk; rot+=(flip>0?1:-1)*0.09*hk+(e.hurtLean||0)*0.8*(flip>0?1:-1);
  /* 苏醒弹出：地牢里刚被激活时从小到大冒出来，不再凭空贴在地上 */
  let wakeS=1;
  if((e.wakeT||0)>0){ wakeS=0.72+0.28*(1-e.wakeT/0.55); oy+=e.wakeT*7; }
  ctx.save(); ctx.translate(e.x+ox,e.y-ebob+oy); ctx.rotate(rot); ctx.scale(flip*sqX*wakeS,sqY*wakeS);
  /* 受击闪白：纯白剪影按剩余时间淡出，比叠色发亮干净得多 */
  drawChar(spr,S,{leg:ACTOR_LEG[e.kind]||0,phase:wk,move:frozen?0:mv,white:e.hitT>0?SPR_W[e.kind]:null,whiteA:Math.min(1,e.hitT/0.12)*0.92});
  ctx.restore();
  /* 状态标记改用绘制图形：燃烧火焰（自带光源）/ 冰冻雪花 / 中毒气泡 */
  if(e.burnT>0){
    const fl=Math.sin(G.time*12+e.phase)*1.1, fy=e.y-e.r-15+fl*0.4;
    addLight(e.x,e.y-6,66,0.7,true,e.phase*10);
    drawGlow(e.x,fy,17,'#ff8a3d',0.8);
    ctx.fillStyle='#ff6b4a'; ctx.beginPath(); ctx.ellipse(e.x,fy,4.4,6.8+fl*0.6,0,0,6.29); ctx.fill();
    ctx.fillStyle='#ffb84d'; ctx.beginPath(); ctx.ellipse(e.x,fy+1.4,2.6,4.2,0,0,6.29); ctx.fill();
    ctx.fillStyle='#fff3b0'; ctx.beginPath(); ctx.ellipse(e.x,fy+2.6,1.2,2,0,0,6.29); ctx.fill();
  }
  if(e.slowT>0){
    const sx=e.x+11, sy=e.y-e.r-14;
    ctx.strokeStyle='#aee6ff'; ctx.lineWidth=1.6;
    ctx.beginPath();
    ctx.moveTo(sx-4.4,sy); ctx.lineTo(sx+4.4,sy); ctx.moveTo(sx,sy-4.4); ctx.lineTo(sx,sy+4.4);
    ctx.moveTo(sx-3.1,sy-3.1); ctx.lineTo(sx+3.1,sy+3.1); ctx.moveTo(sx+3.1,sy-3.1); ctx.lineTo(sx-3.1,sy+3.1);
    ctx.stroke(); ctx.lineWidth=1;
    drawGlow(sx,sy,12,'#7fd8ff',0.5);
  }
  if(e.poisonT>0){
    const px2=e.x-11, py2=e.y-e.r-13+Math.sin(G.time*5+e.phase)*1.6;
    ctx.fillStyle='rgba(87,217,119,.85)'; ctx.beginPath(); ctx.arc(px2,py2,3.2,0,6.29); ctx.fill();
    ctx.fillStyle='rgba(190,255,205,.9)'; ctx.beginPath(); ctx.arc(px2-1,py2-1,1.2,0,6.29); ctx.fill();
    ctx.fillStyle='rgba(87,217,119,.6)'; ctx.beginPath(); ctx.arc(px2+4.6,py2+3.4,2.1,0,6.29); ctx.fill();
  }
  // 血条：描边 + 内高光，不再是裸色块；带词缀的怪血条常驻（没受伤也显示）
  if(e.active&&(e.hp<e.maxhp||e.affix)){
    const wdt=e.kind==='boss'?64:34, pct=Math.max(0,e.hp/e.maxhp);
    ctx.fillStyle='rgba(0,0,0,.68)'; ctx.fillRect(e.x-wdt/2-1,e.y-e.r-12,wdt+2,7);
    ctx.fillStyle='#2a0f12'; ctx.fillRect(e.x-wdt/2,e.y-e.r-11,wdt,5);
    ctx.fillStyle=e.elite?'#f5c542':'#e5484d'; ctx.fillRect(e.x-wdt/2,e.y-e.r-11,wdt*pct,5);
    ctx.fillStyle='rgba(255,255,255,.35)'; ctx.fillRect(e.x-wdt/2,e.y-e.r-11,wdt*pct,1.8);
    ctx.fillStyle='rgba(0,0,0,.3)'; ctx.fillRect(e.x-wdt/2,e.y-e.r-7.6,wdt*pct,1.6);
    /* 头顶架势小条（Boss 类）：金条是架势，攒满踉跄 2 秒、伤害翻倍 */
    if((e.kind==='boss'||e.miniBoss||e.boss)&&e.postureMax!=null){
      ctx.fillStyle='rgba(0,0,0,.6)'; ctx.fillRect(e.x-wdt/2-1,e.y-e.r-5.4,wdt+2,4.6);
      ctx.fillStyle=(e.staggerT||0)>0?'#ffe066':'#c9930a'; ctx.fillRect(e.x-wdt/2,e.y-e.r-4.8,wdt*clamp((e.posture||0)/e.postureMax,0,1),3.4);
    }
  }
  if((e.staggerT||0)>0){ ctx.font='15px sans-serif'; ctx.textAlign='center'; ctx.fillText('💫',e.x,e.y-e.r-20); }
  if(e.elite){ ctx.fillStyle='#f5c542'; ctx.font='bold 10px sans-serif'; ctx.textAlign='center'; ctx.fillText('★ 精英',e.x,e.y-e.r-16); }
  /* 词缀标记：常驻在头顶，刷怪源是金色大字 + 光环，一眼可辨、先打它 */
  if(e.affix&&AFFIX_TXT[e.affix]){ const src=e.affix==='source';
    ctx.font=(src?'900 12px':'bold 10px')+' sans-serif'; ctx.textAlign='center';
    ctx.fillStyle=src?'#ffd94d':(e.affix==='split'?'#7fe8a8':(e.affix==='blink'?'#c39bff':'#8affa0'));
    ctx.fillText(AFFIX_TXT[e.affix],e.x,e.y-e.r-(e.elite?26:17));
    if(src){ ctx.strokeStyle='rgba(245,197,66,'+(0.5+0.3*Math.sin(G.time*5))+')'; ctx.lineWidth=1.6; ctx.beginPath(); ctx.arc(e.x,e.y,e.r+7+Math.sin(G.time*5)*1.6,0,6.29); ctx.stroke(); ctx.lineWidth=1; } }
  if((e.shieldHp||0)>0){ ctx.strokeStyle='rgba(127,232,255,.75)'; ctx.lineWidth=2; ctx.beginPath(); ctx.arc(e.x,e.y,e.r+6+Math.sin(G.time*5+e.phase)*1.5,0,6.29); ctx.stroke(); }
  /* 索命印记：红色靶环，追踪弹会优先咬它 */
  if((e.markT||0)>0){ ctx.strokeStyle='rgba(255,93,122,.9)'; ctx.lineWidth=1.8; ctx.beginPath(); ctx.arc(e.x,e.y-e.r*0.35,e.r*0.55,0,6.29); ctx.stroke(); ctx.lineWidth=1;
    ctx.fillStyle='#ff5d7a'; ctx.font='bold 9px sans-serif'; ctx.textAlign='center'; ctx.fillText('索命',e.x,e.y-e.r*0.35+3); }
}
function drawBackdrop(){
  ensureTextures();
  ctx.fillStyle='#0c0a16'; ctx.fillRect(0,0,VW,VH);
  if(LOB_PAT){ ctx.globalAlpha=0.4; ctx.fillStyle=LOB_PAT.stone; ctx.fillRect(0,0,VW,VH); ctx.globalAlpha=1; }
  const vg=ctx.createRadialGradient(VW/2,VH/2,Math.min(VW,VH)*0.3,VW/2,VH/2,Math.max(VW,VH)*0.75);
  vg.addColorStop(0,'rgba(0,0,0,0)'); vg.addColorStop(1,'rgba(0,0,0,.62)');
  ctx.fillStyle=vg; ctx.fillRect(0,0,VW,VH);
}
function drawMinimap(){
  if(!G) return;
  const mc=document.getElementById('minimap'), g=mc.getContext('2d');
  g.clearRect(0,0,104,76);
  g.fillStyle='rgba(6,8,16,.9)'; g.fillRect(0,0,104,76);
  const sx=104/(G.map.W*TILE), sy=76/(G.map.H*TILE);
  const ctr=r=>({x:(r.cx+0.5)*TILE*sx, y:(r.cy+0.5)*TILE*sy});
  g.fillStyle='#cdb993';
  for(const index of G.map.corr||[]){
    if(!G.map.seen?.[index]) continue;
    const tw=TILE*sx, th=TILE*sy;
    g.fillRect(index%G.map.W*tw,Math.floor(index/G.map.W)*th,tw+.25,th+.25);
  }
  /* 房间轮廓：每个去过的房间单独填色 + 描边，相邻房间也分得清；
     当前房金边、出口房紫边，没去过的房间只留一个暗轮廓提示存在 */
  const pxRoom=roomAt(P.x,P.y);
  G.rooms.forEach(r=>{
    const rx=r.x*TILE*sx, ry=r.y*TILE*sy, rw=r.w*TILE*sx, rh=r.h*TILE*sy;
    if(r.visited){
      g.fillStyle = r.id===pxRoom ? 'rgba(245,197,66,.5)' : 'rgba(110,180,245,.42)';
      g.fillRect(rx,ry,rw,rh);
      g.strokeStyle = r.id===G.portal.room ? '#2fd4c4' : (r.id===pxRoom ? '#ffd94d' : 'rgba(230,245,255,.9)');
      g.lineWidth = (r.id===pxRoom||r.id===G.portal.room)?1.8:1.1;
      g.strokeRect(rx+0.5,ry+0.5,Math.max(1,rw-1),Math.max(1,rh-1));
      if(r.special){ g.fillStyle={chest:'#f5c542',shop:'#ffd94d',challenge:'#ff8a5c',wish:'#7fd8ff',hidden:'#ffffff'}[r.special]||'#fff'; g.fillRect(rx+rw/2-1.5,ry+rh/2-1.5,3,3); }
    } else {
      if(r.special==='hidden') return;
      g.strokeStyle='rgba(160,170,200,.28)'; g.lineWidth=1;
      g.strokeRect(rx+0.5,ry+0.5,Math.max(1,rw-1),Math.max(1,rh-1));
    }
  });
  g.lineWidth=1;
  g.fillStyle='#2fd4c4'; g.fillRect(G.portal.x*sx-2.5,G.portal.y*sy-2.5,5,5);
  if(G.boss&&!G.boss.dead){ if(icoReady('skull')) g.drawImage(ICO.skull,G.boss.x*sx-5.5,G.boss.y*sy-5.5,11,11); else { g.fillStyle='#ff5d5d'; g.fillRect(G.boss.x*sx-2.5,G.boss.y*sy-2.5,5,5); } }
  g.fillStyle='#f5c542'; G.chests.forEach(c=>{ if(!c.opened&&G.rooms[c.room].visited) g.fillRect(c.x*sx-1.5,c.y*sy-1.5,3,3); });
  g.fillStyle='#fff'; g.fillRect(P.x*sx-2,P.y*sy-2,4,4);
}

/* ================= 新手分步引导（第一局第 1 层，四步走完就不再打扰） ================= */
const GUIDE_STEPS=[
  '👣 引导 1/4：用 WASD / 方向键 / 左摇杆移动，先在营地和第 1 层走一走',
  '🎯 引导 2/4：按住鼠标左键（手机：右摇杆推向怪）瞄准开火，打倒第一只怪',
  '💰 引导 3/4：金币和魔晶会自动飞向你——金币结算进金库，魔晶死了也不掉',
  '🧰 引导 4/4：靠近宝箱 / 地上的武器按 E 互动；清掉出口房的怪，踩上裂隙去下一层'
];
function updateGuide(dt){
  const el=$('guideTip'); if(!el) return;
  if(!G||G.td||G.state!=='play'||META.guideDone||G.floor>1){ el.classList.remove('on'); return; }
  const s=G.guideStep||0;
  if(s>=GUIDE_STEPS.length){ META.guideDone=true; savePersist(); el.classList.remove('on'); return; }
  G.guideT=(G.guideT||0)+dt;
  if(s===0){ if(G.guideX===undefined){ G.guideX=P.x; G.guideY=P.y; } if(Math.hypot(P.x-G.guideX,P.y-G.guideY)>70) G.guideStep=1; }
  else if(s===1){ if(G.kills>=1) G.guideStep=2; }
  else if(s===2){ if(G.coinTotal>=4) G.guideStep=3; }
  else if(s===3){ /* 完成条件在 enterPortal / 开箱时推进，这里只显示 */ }
  el.textContent=GUIDE_STEPS[G.guideStep||0];
  el.classList.add('on');
}
/* ================= HUD / 流程 ================= */
const $=id=>document.getElementById(id);
function updateHUD(){
  if(!P) return;
  $('hpFill').style.transform='scaleX('+clamp(P.hp/P.maxhp,0,1)+')';
  $('arFill').style.transform='scaleX('+clamp(P.armor/P.maxar,0,1)+')';
  $('enFill').style.transform='scaleX('+clamp(P.energy/P.maxen,0,1)+')';
  $('hpNum').textContent=Math.ceil(P.hp)+'/'+P.maxhp;
  $('arNum').textContent=Math.floor(P.armor)+'/'+P.maxar;
  $('enNum').textContent=Math.floor(P.energy);
  $('coinNum').textContent=G.coins; $('killNum').textContent=G.kills;
  const gn=$('gemNum'); if(gn) gn.textContent=(META.gems||0)+((G.gemsEarned||0)>0?' (+'+G.gemsEarned+')':'');
  $('floorNum').textContent=G.floor+' / '+TOTAL_FLOORS;
  const rd=$('routeDots'); if(rd){ let s=''; for(let i=1;i<=TOTAL_FLOORS;i++) s+= i<G.floor?'●':(i===G.floor?'◉':'○'); rd.textContent=s; rd.style.color='var(--gold)'; }
  const rune=TavernInventory.runes[P.weapon.rune];
  $('wName').title=rune?rune.build+' · '+rune.text+(runeSet(P.weapon.rune)?' 双武器共鸣已激活。':''):'';
  $('wName').textContent=P.weapon.name+(rune?' · '+rune.name+(runeSet(P.weapon.rune)?' ✦':''):''); $('wName').className='wname '+RARCLS[P.weapon.rar];
  const wic=$('wIcon'); if(wic&&typeof drawWeaponIconTo==='function') drawWeaponIconTo(wic.getContext('2d'),P.weapon);
  $('wStat').textContent='伤害 '+P.weapon.dmg+' · 耗蓝 '+TavernCombat.energyCost(P.weapon)+(P.weapon.pellets>1?' · '+P.weapon.pellets+' 发散射':'')+(P.weapon.type==='melee'?' · 近战':'')+(P.weapon.trait?' · '+P.weapon.trait:'')+(P.weapon.form?' · ⚔ 形态II「'+P.weapon.formName+'」':'');
  const wb=$('wBack'); if(wb) wb.textContent=P.backup?('副武器：'+P.backup.name+'（Tab/滚轮切换）'):'副武器：空（捡武器自动收进背包）';
  const oc=$('objChip'); if(oc&&!G.td){ if(G.objective&&!G.objective.done){ oc.style.display='block'; oc.textContent='✦ '+objDesc(); } else oc.style.display='none'; }
}
let toastTimer=null;
function bossIntro(name){
  if(!G) return;
  G.introT=2; cam.shake=9;
  const bi=$('bossIntro'), bn=$('bossIntroName');
  if(bi&&bn){ bn.textContent=name; bi.classList.remove('on'); void bi.offsetWidth; bi.classList.add('on'); }
  MUS.mode='boss';
}
function showToast(txt){
  const t=$('toast'); t.textContent=txt; t.style.opacity=1;
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>t.style.opacity=0,1900);
}
function startRun(heroIdx){
  setLobbyMode(false); MUS.mode='dungeon'; ensureMusic();
  lastEndMode='dungeon';
  $('tdHud').classList.remove('on'); $('tdPanel').classList.remove('on');
  CHECKPOINT=null;
  savePersist();
  refreshCheckpointUI();
  newGame(heroIdx);
  $('menuScr').classList.remove('on'); $('endScr').classList.remove('on'); $('pauseScr').classList.remove('on');
  $('hud').classList.add('on'); $('topBtns').classList.add('on');
  running=true; paused=false;
}
function endGame(win){
  lastEndMode='dungeon';
  G.state=win?'win':'dead'; running=false; MUS.mode='lobby';
  if(win){ CHECKPOINT=null; }
  if(!G.banked){ G.banked=true; META.bank+=G.coinTotal; META.total+=G.coinTotal; META.runs++;
    /* 双货币结算：金币进金库；魔晶入圣镜账户（挑战难度 +50%），死亡也保留 */
    const gemGain=Math.floor((G.gemsEarned||0)*DIFF().gemMul); META.gems=(META.gems||0)+gemGain; G.gemGain=gemGain;
    if(G.floor>META.best)META.best=G.floor; if(win)META.won=true; renderMetaShop(); }
  const sc=G.floor*1000+G.kills*10+G.coinTotal;
  META.board.push({score:sc,floor:G.floor,kills:G.kills,coins:G.coinTotal,date:new Date().toLocaleDateString()});
  META.board.sort((a,b)=>b.score-a.score); META.board=META.board.slice(0,8);
  checkAch(); DAILY_RUN=false;
  savePersist();
  refreshCheckpointUI();
  $('bossBar').classList.remove('on');
  $('endIcon').textContent=win?'🏆':'💀';
  $('endTitle').textContent=win?'地牢征服者！':'你倒在了第 '+G.floor+' 层';
  $('endDesc').textContent=win
    ? '骷髅王在你的'+P.weapon.name+'下化作尘土，'+P.hero.name+'带着 '+G.coinTotal+' 枚金币走出了地牢。这一局的天赋和打法，只属于这一局。'
    : pick(['怪物的数量最终还是压倒了你。','护甲碎裂的那一刻，故事就写好了结局。','地牢不会记住失败者，但宝箱会等下一个人。'])+' 换把武器、换个角色，下一局的房间和掉落全都不一样。';
  /* 结算一屏讲清：到达层数 / 击杀 / 收获（金币+魔晶）/ 历史最高，四行固定 */
  $('stFloor').textContent=G.floor+' / '+TOTAL_FLOORS;
  $('stKill').textContent=G.kills;
  $('stCoin').textContent=G.coinTotal+' 金 · '+(G.gemGain||0)+' 晶';
  const sec=Math.floor(G.time); const timeStr=Math.floor(sec/60)+':'+(''+(sec%60)).padStart(2,'0');
  const sb=$('stBest'); if(sb) sb.textContent='第 '+META.best+' 层';
  /* 死了保留一点：好武器或一个已拿天赋留给下一局（只保留一次） */
  let keepTxt='';
  if(!win&&!META.keepsake){
    if(P.weapon&&P.weapon.rar>=2){ META.keepsake={type:'weapon',weapon:JSON.parse(JSON.stringify(P.weapon))}; keepTxt=' 🕯 已为下一局保留武器「'+P.weapon.name+'」。'; }
    else { const takenIds=Object.keys(G.buffTaken||{}); if(takenIds.length){ const b=BUFFS.find(x=>x.id===takenIds[0]); if(b){ META.keepsake={type:'buff',id:b.id}; keepTxt=' 🕯 已为下一局保留天赋「'+b.name+'」。'; } } }
    if(keepTxt) savePersist();
  }
  $('endMeta').textContent='💰 金币 '+G.coinTotal+' 已进金库（共 '+META.bank+'，局内金币打完一局就结算）；🔮 魔晶 +'+(G.gemGain||0)+'（共 '+(META.gems||0)+'，死亡保留，去补给站升圣镜 / 解锁武器形态 II）。历史最高：第 '+META.best+' 层。本局得分 '+sc+'，存活 '+timeStr+'。'+keepTxt+(META.title?' 称号：「'+META.title+'」。':'');
  $('stFloor').nextElementSibling.textContent='到达层数';
  $('stKill').nextElementSibling.textContent='击杀怪物';
  $('stCoin').nextElementSibling.textContent='收获 · 金币+魔晶';
  $('btnAgain').textContent='再来一局 ▸';
  $('btnCheckpoint').style.display=(!win&&CHECKPOINT)?'block':'none';
  setTimeout(()=>$('endScr').classList.add('on'), win?600:900);
  if(win) sfx.level(); else sfx.die();
}
let lastEndMode='dungeon';
function togglePause(force){
  if(!G||G.state!=='play') return;
  if(G.td && G.placing && force===undefined){ G.placing=null; tdSetHint(''); return; }
  if(G.td && $('tdPanel').classList.contains('on') && force===undefined){ closeTDPanel(); return; }
  paused = force!==undefined?force:!paused;
  $('pauseScr').classList.toggle('on',paused);
  if(paused) $('pauseInfo').textContent = G.td
    ? P.hero.name+' · 无尽塔防第 '+G.wave+' 波 · 已守住 '+G.waveDone+' 波 · 击杀 '+G.kills+' · 金币 '+G.coins+'\n能量水晶 '+Math.ceil(G.core.hp)+'/'+G.core.maxhp+' · 最高纪录 '+META.tdBest+' 波'
    : P.hero.name+' · 第 '+G.floor+' 层 · 击杀 '+G.kills+' · 金币 '+G.coins+' · 武器：'+P.weapon.name+'\n路线 1-2-3-4-5-6-7-8-9-10：已过 '+(G.floor-1)+' 层，当前「'+FLOOR_NAMES[G.floor-1]+'」，终点第 10 层「骷髅王座」';
}

/* ================= 无尽模式 · 塔防防守 =================
   玩法：左右对峙——能量水晶在场地最左边，主角站在它旁边防守；右边墙上是一个
   巨大的黑色漩涡，怪一波波从漩涡中心冒出来，沿横向大道冲向左边的水晶。
   击杀得金币（塔防货币），在水晶旁的老虎机用 60 金摇防御建筑/道具
   （普通 62% · 稀有 28% · 史诗 10%），摇到的建筑点空地放置；每 3 波来一个
   带技能的 Boss；主角倒下 5 秒后在水晶旁复活，能量水晶被打碎才算输。
   最高波次存 localStorage（META.tdBest）。 */
const TD_W=32, TD_H=22, SLOT_COST=60;
const TD_RAR=['普通','稀有','史诗'], TD_RARCOL=['#cfd4d8','#4da3ff','#b07fe8'];
const TD_DEFS={
  arrow:   {name:'箭塔', ico:'🏹', rar:0, solid:1, hp:130, range:158, dmg:7, rate:0.5, up:45, desc:'石基木塔，射程 158 · 伤害 7 · 射速快，守早中期主力。'},
  fence:   {name:'栅栏墙', ico:'🪵', rar:0, solid:1, hp:320, up:30, desc:'厚木栅栏，血量 320。挡住怪的路，怪只能先拆它。'},
  barricade:{name:'拒马', ico:'⚔️', rar:0, solid:1, hp:180, up:35, thorn:4, slowR:54, desc:'尖木拒马：挡路 + 周围怪减速 40% + 每秒扎伤 4 点。'},
  spike:   {name:'地刺陷阱', ico:'🔱', rar:0, ground:1, dmg:22, cd:3, up:35, desc:'有 3 次连发次数（升级 +2 次），次数用完后每 3 秒恢复 1 次。被减速的怪踩中伤害更高。'},
  swamp:   {name:'减速沼泽', ico:'🟢', rar:0, ground:1, slowR:58, up:30, desc:'一片毒沼：站在里面的怪减速 50%，永久生效。'},
  barrel:  {name:'爆炸桶', ico:'🛢️', rar:0, ground:1, dmg:36, splash:74, up:0, desc:'怪靠近就炸：范围 74 内 36 点伤害，一次性。'},
  mine:    {name:'金币矿', ico:'⛏️', rar:0, solid:1, hp:110, up:50, waveGold:16, desc:'每守住一波 +16 金币（升级 +8/波）。越早造越赚。'},
  mage:    {name:'法师塔', ico:'🔮', rar:1, solid:1, hp:115, range:168, dmg:12, rate:0.85, slow:1.3, up:70, desc:'水晶法师塔：射程 168 · 伤害 12 · 命中减速 1.3 秒。'},
  barracks:{name:'哥布林军营', ico:'⛺', rar:1, solid:1, hp:230, up:80, desc:'每 10 秒出 3 个哥布林战士 + 2 个哥布林弓箭手（已削弱），自动出击打怪；要靠陷阱减速 + 塔输出搭配。'},
  frost:   {name:'冰冻陷阱', ico:'❄️', rar:1, ground:1, freeze:2.4, cd:6, trigR:60, up:55, desc:'怪走近触发：范围 60 内冻结 2.4 秒，6 秒冷却。'},
  poison:  {name:'毒雾陷阱', ico:'☠️', rar:1, ground:1, dps:8, dur:4, cd:6, trigR:58, up:55, desc:'触发后喷毒雾 4 秒：范围内怪每秒掉 8 点。'},
  well:    {name:'能量井', ico:'💧', rar:1, solid:1, hp:120, up:65, coreHeal:26, desc:'每守住一波，能量水晶回复 26 点；在井边回能量 +50%。'},
  altar:   {name:'治疗祭坛', ico:'✚', rar:1, solid:1, hp:130, up:65, healR:140, desc:'光环：范围内主角每秒回 1 血，能量水晶每秒回 0.6 血。'},
  crystal: {name:'修复水晶', ico:'💠', rar:1, usable:1, up:0, desc:'道具：使用后能量水晶立刻回复 150 点血。'},
  wpn:     {name:'武器箱', ico:'🎁', rar:1, usable:1, up:0, desc:'道具：使用后随机换一把当前波次能用的武器（本局）。'},
  cannon:  {name:'炮塔', ico:'💣', rar:2, solid:1, hp:170, range:198, dmg:26, rate:1.5, splash:60, up:95, desc:'重炮：射程 198 · 伤害 26 · 落点范围爆炸 60。'},
  thunder: {name:'雷电塔', ico:'⚡', rar:2, solid:1, hp:135, range:178, dmg:11, rate:0.9, chain:2, up:90, locked:'milestone', desc:'里程碑解锁：射程 178 · 伤害 11 · 命中闪电链跳 2 个目标。'},
  watch:   {name:'瞭望塔', ico:'🗼', rar:2, solid:1, hp:140, range:190, dmg:5, rate:0.4, aura:185, up:90, desc:'高塔自带短弩；光环内其他塔射程 +35%、伤害 +20%。'}
};
const TD_BOSSES=[
  {kind:'slimeBig', name:'史莱姆王 · 咕噜', hp:560, ability:'split', col:'#57d977'},
  {kind:'paladin', name:'十字军圣骑士 · 罗兰德', hp:820, ability:'shield', col:'#ffe98a'},
  {kind:'orc', name:'巨魔酋长 · 碎骨者', hp:980, ability:'slam', col:'#ff8a5c'},
  {kind:'darkknight', name:'黑骑士 · 莫德雷德', hp:1250, ability:'summon', col:'#8a8f9c'},
  {kind:'skeleton', name:'骷髅将军 · 白骨令', hp:1450, ability:'summon', col:'#e8e6da'},
  {kind:'lich', name:'巫妖法师 · 卡萨尔', hp:1750, ability:'radial', col:'#b07fe8'},
  {kind:'gargoyle', name:'巨型石像鬼 · 格鲁姆', hp:2300, ability:'slam', col:'#b0aa99'},
  {kind:'boss', name:'巫妖王 · 奥古斯', hp:2100, ability:'radial', col:'#b07fe8'},
  {kind:'plague', name:'瘟疫医生 · 鸦喙', hp:2600, ability:'radial', col:'#7fe8a8'}
];
/* ---- 老虎机主角奖池：装备（穿上身叠属性，可升 3 级）+ 技能（学会后自动生效，可升 3 级） ---- */
const TD_GEAR={
  power:   {name:'力量手套', ico:'🥊', rar:0, fx:'攻击 +12% / 级'},
  boots:   {name:'疾风之靴', ico:'👢', rar:0, fx:'移动速度 +8% / 级'},
  vitality:{name:'活力腰带', ico:'❤️', rar:0, fx:'生命上限 +2 · 护甲 +1 / 级'},
  scope:   {name:'鹰眼瞄准镜', ico:'🔭', rar:0, fx:'暴击率 +7% / 级'},
  core:    {name:'能量核心', ico:'🔷', rar:0, fx:'能量上限 +30 · 能量回复 +25% / 级'},
  fang:    {name:'吸血獠牙', ico:'🩸', rar:1, fx:'击杀回血：概率 +12% · 回复量 +1 / 级'},
  rune:    {name:'连锁符文', ico:'⚡', rar:1, fx:'攻击的闪电链 +1 个目标 / 级'},
  ring:    {name:'疾射指环', ico:'💍', rar:1, fx:'射速 +12%（开火间隔缩短）/ 级'},
  coin:    {name:'幸运金币', ico:'🪙', rar:1, fx:'击杀金币 +20% / 级'},
  dragon:  {name:'龙之心', ico:'🐉', rar:2, fx:'生命上限 +35% · 每秒回复 0.5 生命 / 级'},
  thorn:   {name:'荆棘重甲', ico:'🌵', rar:2, fx:'护甲 +3 / 级 · 贴身敌人每秒受 6 点荆棘伤害 / 级'},
  berserk: {name:'狂战面具', ico:'🎭', rar:2, fx:'攻击 +8% · 暴击伤害 +30% / 级'}
};
const TD_SKILLS={
  bloodlust:{name:'嗜血狂怒', ico:'🩸', rar:0, fx:'每次击杀回复 0.35 生命 / 级'},
  frost:    {name:'寒霜光环', ico:'❄️', rar:0, fx:'身边敌人减速 35% · 光环范围 90（+18 / 级）'},
  nova:     {name:'雷霆新星', ico:'🌩️', rar:1, fx:'每 7 秒自动落雷打击最近的敌人：目标 2+等级 · 伤害 12+9 / 级'},
  flame:    {name:'烈焰弹丸', ico:'🔥', rar:1, fx:'你的射击带范围爆炸（36+10 / 级）并点燃敌人'},
  boom:     {name:'爆裂核心', ico:'💥', rar:2, fx:'每击杀 8 个敌人，尸体处爆发 26 点范围伤害（+16 / 级）'},
  guardian: {name:'守护光盾', ico:'🛡️', rar:2, fx:'光盾抵挡一次伤害，每 18 秒充能（-2 秒 / 级）'}
};
function tdRecalcHero(){
  if(!G||!G.td||!G.heroBase) return;
  const b=G.buffs, g=G.gear||{}, base=G.heroBase;
  const lv=id=>g[id]||0;
  b.dmg=(1+0.05*META.lv.dmg)*(1+0.12*lv('power')+0.08*lv('berserk'));
  b.crit=0.1+0.07*lv('scope');
  b.critMul=2+0.3*lv('berserk');
  b.speed=1+0.08*lv('boots');
  b.rate=Math.pow(0.88,lv('ring'));
  b.vamp=0.12*lv('fang'); b.vampHeal=lv('fang');
  b.chain=lv('rune');
  b.coin=1+0.2*lv('coin');
  b.enRegen=1+0.25*lv('core');
  b.regen=0.5*lv('dragon');
  b.thornDps=6*lv('thorn');
  /* Boss 天赋层：装备重算之后再叠加，天赋不会被老虎机重算冲掉 */
  const tt=G.tdTal; if(tt){ b.dmg*=tt.dmgMul; b.crit+=tt.critAdd; b.speed*=tt.speedMul; b.rate*=tt.rateMul; b.vamp+=tt.vampAdd; b.coin*=tt.coinMul; b.enRegen+=tt.enRegenAdd; b.thornDps=(b.thornDps||0)+(tt.thornAdd||0); }
  const nHp=Math.round(base.maxhp+2*lv('vitality')+base.maxhp*0.35*lv('dragon')+((tt&&tt.maxhp)||0));
  if(nHp!==P.maxhp){ P.hp=Math.max(1,P.hp+(nHp-P.maxhp)); P.maxhp=nHp; }
  const nAr=base.maxar+lv('vitality')+3*lv('thorn')+((tt&&tt.maxar)||0);
  if(nAr!==P.maxar){ P.armor=Math.max(0,P.armor+(nAr-P.maxar)); P.maxar=nAr; }
  const nEn=base.maxen+30*lv('core')+((tt&&tt.maxen)||0);
  if(nEn!==P.maxen){ P.energy=Math.max(0,P.energy+(nEn-P.maxen)); P.maxen=nEn; }
}
function tdHeroStatsHTML(){
  if(!G||!G.td) return '';
  const b=G.buffs;
  return '<span>攻击 <b>×'+b.dmg.toFixed(2)+'</b></span><span>暴击 <b>'+Math.round(b.crit*100)+'%</b>（×'+(b.critMul||2).toFixed(1)+'）</span>'+
    '<span>射速 <b>×'+(1/Math.max(0.4,b.rate)).toFixed(2)+'</b></span><span>移速 <b>×'+b.speed.toFixed(2)+'</b></span>'+
    '<span>生命 <b>'+P.maxhp+'</b></span><span>护甲 <b>'+P.maxar+'</b></span><span>能量 <b>'+P.maxen+'</b></span>'+
    (b.chain?'<span>闪电链 <b>+'+b.chain+'</b></span>':'')+(b.vamp?'<span>击杀回血 <b>'+Math.round(b.vamp*100)+'%</b></span>':'')+
    (b.coin>1?'<span>金币 <b>+'+Math.round((b.coin-1)*100)+'%</b></span>':'')+(b.regen?'<span>回血 <b>'+b.regen+'/秒</b></span>':'');
}
function tdOwnedList(defs, owned){
  return Object.keys(defs).filter(k=>(owned[k]||0)>0).map(k=>{
    const d=defs[k];
    return '<span style="border-color:'+TD_RARCOL[d.rar]+'">'+d.ico+' '+d.name+' <b>Lv'+owned[k]+'</b></span>';
  }).join('');
}
function tdGates(){ return AbyssWatch.available(Math.max(1,G?.wave||0)); }
/* 漩涡中心（像素坐标）：右边墙上，怪从这里冒出来 */
function tdVortex(){ return AbyssWatch.position(AbyssWatch.entrances[0],TILE); }
function startTD(){
  setLobbyMode(false);
  if(typeof heroLocked==='function'&&heroLocked(HEROES[selHero])) selHero=0;
  lastEndMode='td';
  const h=HEROES[selHero];
  P={ x:0,y:0,r:13, hero:h, hp:h.hp, maxhp:h.hp, armor:h.armor, maxar:h.armor,
      energy:h.energy, maxen:h.energy, speed:h.speed, face:-Math.PI/2, fireCd:0, skillCd:0,
      hurtT:0, armorDelay:0, invuln:0, stealth:0, dual:0, rollT:0, rollDx:0, rollDy:0,
      rollCd:0, rollDur:0.3, rollBonusT:0, atkStage:0, atkStageT:0, shieldT:0, backstabT:0, circle:null, inCircle:false, hurtLean:0, idleT:0, deadAnim:0,
      weapon:JSON.parse(JSON.stringify(WEAPONS[0])), swingT:0, swingDir:1, walkT:0, recoil:0, webT:0, dead:false, respawnT:0 };
  P.maxhp+=META.lv.hp; P.hp=P.maxhp;
  P.maxen+=META.lv.en*25; P.energy=P.maxen;
  P.speed*=1+0.04*META.lv.spd;
  if(META.startWeapon){ const rec=FORGE_RECIPES.find(r=>r.id===META.startWeapon); if(rec) P.weapon=forgeWeapon(rec.weapon); }
  const tiles=new Uint8Array(TD_W*TD_H).fill(0);
  for(let x=0;x<TD_W;x++){ tiles[x]=1; tiles[(TD_H-1)*TD_W+x]=1; }
  for(let y=0;y<TD_H;y++){ tiles[y*TD_W]=1; tiles[y*TD_W+TD_W-1]=1; }
  /* Map walls are routed around. Player-built structures still block and can be attacked. */
  [[9,5],[20,5],[9,16],[20,16],[14,6],[17,15]].forEach(p=>{ tiles[p[1]*TD_W+p[0]]=1; });
  /* 能量水晶钉在最左边，主角站在它右边守着 */
  const core={x:3.5*TILE, y:11.5*TILE, hp:600, maxhp:600, r:30};
  G={ td:true, floor:1, threats:[], coins:150+(META.ach.includes('td10')?60:0), coinTotal:0, goldEarned:0, kills:0, time:0, state:'play',
      bullets:[], ebullets:[], enemies:[], allies:[], pickups:[], drops:[], chests:[], parts:[], texts:[], slashes:[], rings:[], decals:[], hitmarks:[], fogs:[],
      buffs:{crit:0.1, vamp:0, pierce:0, enRegen:1, speed:1, dmg:1+0.05*META.lv.dmg, coin:1, frost:0, rate:1, luck:0},
      combo:0, comboT:0, hitstop:0, banked:true, execT:0, execBoss:null, execZoom:1,
      map:{W:TD_W,H:TD_H,tiles,tileHp:new Uint8Array(TD_W*TD_H)}, rooms:[], portal:null, boss:null,
      core, coreFlash:0, wave:0, waveDone:0, phase:'prep', prepT:10, queue:[], spawnT:0, bossRef:null,
      buildings:[], inv:{arrow:1, fence:1}, placing:null, selected:null, banner:'', bannerT:0, hudT:0, ambT:0,
      gear:{}, skills:{}, heroBase:null, novaT:4, boomCount:0, shieldUp:false, shieldT:0, slotSpins:0, slotSpent:0, slotRare:0, slotEpic:0,
      inv2:{}, unlockedThunder:false, waveStats:null, streak:0, streakT:0, heroKills:0, towerChargeT:0, leaks:0, leakBuff:0, mileDmg:0, fogs:[], nextWave:null, wavePlan:null, placePending:null, moving:null, waveType:1, buffTaken:{}, tdTalentPending:0, tdTal:{dmgMul:1,critAdd:0,speedMul:1,rateMul:1,vampAdd:0,coinMul:1,enRegenAdd:0,maxhp:0,maxar:0,maxen:0,thornAdd:0} };
  G.buildings.push({type:'slot', tx:5, ty:9, x:5.5*TILE, y:9.5*TILE, lv:1, hp:99999, maxhp:99999, r:20, cd:0});
  G.heroBase={maxhp:P.maxhp, maxar:P.maxar, maxen:P.maxen};
  tdRecalcHero();
  P.x=core.x+72; P.y=core.y; P.face=0;
  tdCamClamp(); cam.shake=0;
  ['menuScr','endScr','pauseScr','buffScr','forgeScr','mapScr','workshopScr'].forEach(id=>$(id).classList.remove('on'));
  $('hud').classList.remove('on'); $('bossBar').classList.remove('on');
  setTDMore(false);
  $('tdSummary').classList.remove('on');
  $('tdHud').classList.add('on'); $('topBtns').classList.add('on');
  running=true; paused=false;
  tdMakePreview();
  updateTDHud(true);
  showToast('无尽塔防 · 守住能量水晶！');
  tdSetHint('深渊守望 · 备战中：点 🎰 老虎机摇建筑、装备和技能，点 🏗 建造放塔；东门先出怪，第 4 波开放北门，第 7 波开放南门。');
}
function tdCamClamp(){
  const mw=TD_W*TILE, mh=TD_H*TILE;
  cam.x = mw<=VW ? -(VW-mw)/2 : clamp(P.x-VW/2,0,mw-VW);
  cam.y = mh<=VH ? -(VH-mh)/2 : clamp(P.y-VH/2,0,mh-VH);
}
function tdSetHint(txt){ const el=$('tdHint'); if(el) el.textContent=txt||''; }
function tdEffRange(b){ const d=TD_DEFS[b.type]; return (d.range||0)*(1+0.12*(b.lv-1))*(tdSpotAt(b.tx,b.ty)==='range'?1.25:1); }
function tdEffDmg(b){ const d=TD_DEFS[b.type]; return (d.dmg||0)*(1+0.3*(b.lv-1))*(tdSpotAt(b.tx,b.ty)==='dmg'?1.25:1)*((G&&G.towerChargeT>0)?1.3:1); }
/* 场地关键点：高地（塔射程 +25%）与大道口（塔伤害 +25%），摆之前先抢点 */
const TD_SPOTS=[{tx:8,ty:8,k:'range'},{tx:16,ty:14,k:'range'},{tx:23,ty:8,k:'range'},{tx:13,ty:11,k:'dmg'},{tx:19,ty:11,k:'dmg'}];
function tdSpotAt(tx,ty){ const sp=TD_SPOTS.find(x=>x.tx===tx&&x.ty===ty); return sp?sp.k:null; }
function tdBossFor(wave){
  const roster=AbyssWatch.rosterBoss(wave);
  if(roster){ const {kind,cycle}=roster; return {def:{...AbyssWatch.enemies[kind],kind},cycle}; }
  const index=wave<6?0:Math.floor((wave/3-6)/2);
  return {def:TD_BOSSES[index%TD_BOSSES.length],cycle:Math.floor(index/TD_BOSSES.length)};
}
function tdPlanWave(n){
  const kinds=[['slime',5],['goblin',3]];
  if(n>=2) kinds.push(['bat',2],['wolf',2]);
  if(n>=3) kinds.push(['spider',2],['skeleton',2]);
  if(n>=4) kinds.push(['mage',2],['orc',2],['fly',2]);
  if(n>=5) kinds.push(['slimeBig',1],['ghost',2]);
  if(n>=6) kinds.push(['priest',1]);
  const total=kinds.reduce((sum,kind)=>sum+kind[1],0);
  return AbyssWatch.planWave(n,G.wavePlan,()=>{
    let draw=rnd(0,total);
    return kinds.find(([,weight])=>(draw-=weight)<0)[0];
  });
}
function tdMakePreview(){
  if(!G||!G.td) return;
  G.nextWave=tdPlanWave(G.wave+1);
  const counts={};
  for(const entry of G.nextWave.entries) counts[entry.kind]=(counts[entry.kind]||0)+1;
  G.preCounts=counts;
}
const TD_KINDNAME={slime:'史莱姆',goblin:'哥布林',bat:'蝙蝠',wolf:'狼',spider:'蜘蛛',skeleton:'骷髅',mage:'邪教徒',orc:'兽人',slimeBig:'巨魔',fly:'飞翼魔',ghost:'隐身幽魂',priest:'瘟疫祭司',boss:'骷髅王',BOSS:'Boss',paladin:'圣骑士',darkknight:'黑骑士',lich:'巫妖',gargoyle:'石像鬼',plague:'瘟疫医生'};
const TD_ROSTER_IMAGES={};
for(const [kind,def] of Object.entries(AbyssWatch.enemies)){
  TD_KINDNAME[kind]=def.name;
  const image=new Image();
  image.src='assets/endless/'+def.file;
  TD_ROSTER_IMAGES[kind]=image;
}

function tdRosterTarget(e,def){
  if(def.mode==='siege'){
    let nearest=null, limit=def.range**2;
    for(const b of G.buildings){
      if(b.dead||b.type==='slot') continue;
      const distance=dist2(e,b);
      if(distance<limit){ nearest=b; limit=distance; }
    }
    if(nearest) return nearest;
  }
  if(!P.dead&&dist2(e,P)<def.range**2) return P;
  if(dist2(e,G.core)<def.range**2) return G.core;
  return null;
}

function tdRosterCast(e,dt){
  const def=e.roster;
  if(e.boss&&e.hp<=e.maxhp*.45&&!e.abyssPhase){
    e.abyssPhase=true;
    addRing(e.x,e.y,def.color,100);
    addText(e.x,e.y-e.r-25,'深渊觉醒',def.color,17);
  }
  if(e.intent){
    e.intent.time-=dt;
    if(e.intent.time>0) return true;
    tdRosterImpact(e,def,e.intent);
    e.intent=null;
    if(e.hp<=0||G.phase!=='wave') return true;
  }
  e.rosterCd-=dt;
  if(e.rosterCd>0) return false;
  const target=tdRosterTarget(e,def);
  if(!target) return false;
  const windup=e.boss?.95:.65;
  const centered=def.mode==='quake'||def.mode==='rally'||def.mode==='shield';
  e.intent={x:centered?e.x:target.x,y:centered?e.y:target.y,time:windup,max:windup};
  e.rosterCd=def.cd*(e.abyssPhase?.74:1);
  addText(e.x,e.y-e.r-20,def.skill,def.color,e.boss?16:12);
  return true;
}

function tdRosterImpact(e,def,aim){
  const {mode,color,radius}=def;
  const phase=e.abyssPhase?1.24:1;
  const damage=(e.boss?Math.min(5,3+G.wave*.05):2)*phase;
  e.lungeT=.23;
  if(mode==='arrow'||mode==='storm'){
    const direction=Math.atan2(aim.y-e.y,aim.x-e.x);
    const spread=mode==='storm'?(e.abyssPhase?[-.36,-.18,0,.18,.36]:[-.22,0,.22]):[0];
    for(const offset of spread){
      const angle=direction+offset;
      G.ebullets.push({x:e.x,y:e.y,vx:Math.cos(angle)*285,vy:Math.sin(angle)*285,
        dmg:damage,r:mode==='storm'?6:4,color,life:1.5,coreDamage:damage*10});
    }
    burst(e.x,e.y,8,color);
    return;
  }
  if(mode==='leap'){
    const dx=aim.x-e.x, dy=aim.y-e.y;
    const distance=Math.hypot(dx,dy);
    const steps=Math.max(1,Math.ceil(distance/12));
    for(let i=0;i<steps;i++) tdMoveEnemy(e,dx/steps,dy/steps);
    e.route=null;
    aim.x=e.x;
    aim.y=e.y;
  }
  if(mode==='shield') e.shieldHp=Math.max(e.shieldHp||0,e.maxhp*.22);
  if(mode==='rally'){
    for(const ally of G.enemies){
      if(!ally.dead&&!ally.boss&&dist2(ally,e)<155**2) ally.rallyUntil=G.time+3.5;
    }
    addRing(e.x,e.y,color,155);
  }
  if(mode==='tongue') G.parts.push({kind:'tongue',x:e.x,y:e.y,x2:aim.x,y2:aim.y,t:.24,max:.24,color});
  if(mode==='poison'){
    G.fogs.push({x:aim.x,y:aim.y,r:radius,t:3.8,tick:0});
  }
  addRing(aim.x,aim.y,color,radius);
  burst(aim.x,aim.y,e.boss?19:9,color);
  if(e.boss) cam.shake=Math.min(9,cam.shake+4);
  if(!P.dead&&dist2(P,aim)<radius**2){
    const health=P.hp, armor=P.armor;
    hurtPlayer(damage);
    if(mode==='tongue'&&(P.hp<health||P.armor<armor)) P.webT=Math.max(P.webT||0,1.2);
  }
  if(dist2(G.core,aim)<(radius+G.core.r)**2) tdHurtCore(damage*(e.boss?11:5));
  if(mode==='siege'||mode==='quake'||mode==='rally'){
    for(const b of G.buildings){
      if(b.dead||b.type==='slot'||dist2(b,aim)>radius**2) continue;
      b.hp-=damage*(mode==='siege'?13:9);
      b.flashT=.25;
      if(b.hp<=0) b.dead=true;
    }
  }
}

function drawTDRosterEnemy(e){
  const image=TD_ROSTER_IMAGES[e.kind];
  const def=e.roster, aim=e.intent;
  if(aim){
    const progress=1-Math.max(0,aim.time)/aim.max;
    ctx.save();
    ctx.strokeStyle=def.color;
    ctx.fillStyle=def.color;
    ctx.globalAlpha=.23+progress*.33;
    ctx.lineWidth=2+progress*2;
    ctx.beginPath();
    if(def.radius){ ctx.arc(aim.x,aim.y,def.radius,0,Math.PI*2); }
    else { ctx.moveTo(e.x,e.y); ctx.lineTo(aim.x,aim.y); }
    ctx.stroke();
    if(def.radius){ ctx.globalAlpha*=.25; ctx.fill(); }
    ctx.restore();
  }
  if(!image?.naturalWidth) return false;
  const size=e.boss?e.r*3.8:e.r*4;
  const bob=Math.sin(e.walkPh||0)*2*(e.moveAmt||0);
  const lunge=(e.lungeT||0)*22;
  ctx.save();
  ctx.imageSmoothingEnabled=false;
  ctx.drawImage(image,e.x-size/2-lunge,e.y-size*.77+bob,size,size);
  if(e.shieldHp>0||e.rallyUntil>G.time){
    ctx.strokeStyle=e.shieldHp>0?'#98ebff':'#ff9b60';
    ctx.lineWidth=2;
    ctx.beginPath();
    ctx.ellipse(e.x,e.y,e.r+5,e.r*.58,0,0,Math.PI*2);
    ctx.stroke();
  }
  if(e.hp<e.maxhp||e.boss){
    const width=e.boss?64:32;
    ctx.fillStyle='#211723';
    ctx.fillRect(e.x-width/2,e.y-size*.64,width,4);
    ctx.fillStyle=e.boss?'#ff725b':def.color;
    ctx.fillRect(e.x-width/2,e.y-size*.64,width*clamp(e.hp/e.maxhp,0,1),4);
  }
  ctx.restore();
  return true;
}

function tdPreviewText(){
  if(!G||!G.preCounts) return '';
  return Object.keys(G.preCounts).map(k=>(TD_KINDNAME[k]||k)+' ×'+G.preCounts[k]).join(' · ');
}
function tdStartWave(manual){
  if(!G||!G.td||G.phase!=='prep') return;
  if(manual&&G.prepT>3){ const bonus=Math.floor(G.prepT/2); G.coins+=bonus; G.goldEarned+=bonus; addText(P.x,P.y-30,'提前开波 +'+bonus+' 金币','#f5c542'); }
  G.wave++;
  G.wavePlan=G.nextWave?.wave===G.wave?G.nextWave:tdPlanWave(G.wave);
  G.queue=G.wavePlan.entries.slice();
  G.nextWave=null;
  G.waveType=G.wave%3===0?3:(G.wave%3===2?2:1);
  G.waveStats={heroDmg:0, towerDmg:{}, kills:{}, leaks:0};
  G.leaks=0;
  G.leakBuff=G.leakBuffNext||0; G.leakBuffNext=0;
  G.spawnT=0.5; G.phase='wave';
  setTDMore(false);
  $('tdSummary').classList.remove('on');
  const isBoss=G.waveType===3;
  const typeName=G.waveType===1?'小怪潮':(G.waveType===2?'精英波':'Boss 波');
  G.banner=isBoss?('⚠ 第 '+G.wave+' 波 · Boss「'+tdBossFor(G.wave).def.name+'」来袭！'):('第 '+G.wave+' 波 · '+typeName);
  G.bannerT=2.6;
  const opened=tdGates().find(gate=>gate.unlock===G.wave&&G.wave>1);
  if(opened) G.banner+=' · '+opened.name+'开启';
  G.banner+=' · '+G.wavePlan.profile.name;
  if(isBoss) sfx.boss(); else sfx.level();
  const assault=G.wavePlan.profile;
  tdSetHint(G.wavePlan.gates[0].name+'主攻 · '+assault.name+' · '+assault.hint+(isBoss?' · Boss 将随怪群进场':'')+(G.leakBuff?' · 漏怪强化':''));
  updateTDHud(true);
}
function tdSpawnEnemy(kind,parent,entrance,boss=false){
  const gates=tdGates();
  const gate=parent?.gate||entrance||pick(gates);
  const v=AbyssWatch.position(gate,TILE);
  const x=v.x+rnd(-12,12), y=v.y+rnd(-11,11);
  const roster=AbyssWatch.enemies[kind];
  const d=EDEF[roster?.base||kind], n=G.wave, scale=(1+(n-1)*0.30)*(1+(G.leakBuff||0))*DIFF().ehp;
  /* 精英波里精英扎堆，小怪潮里基本不出精英 */
  const elite=!boss&&kind!=='boss'&&(G.waveType===2?Math.random()<0.38:(G.waveType===1?Math.random()<0.02:Math.random()<0.05+n*0.01));
  const e={kind,x,y,r:d.r*(elite?1.3:1), hp:d.hp*scale*(elite?3:1), maxhp:d.hp*scale*(elite?3:1),
    spd:d.spd*rnd(0.88,1.12)*(1+Math.min(0.45,(n-1)*0.02))*(elite?1.03:1), dmg:d.dmg*(elite?1.26:1), room:0, active:true, elite,
    shootCd:rnd(1.2,2.6), atkCd:0, slowT:0, burnT:0, burnTick:0, poisonT:0, poisonTick:0, freezeT:0, wakeT:0, hitT:0,
    wob:rnd(0,6.28), phase:rnd(0,6.28), dead:false, boss:false, gold:Math.round((3+d.score*2+n*0.4)*(elite?4:1)),
    pounceCd:rnd(1,2.4), pounceT:0, pounceDx:0, pounceDy:0, enraged:false,
    flank:(kind!=='boss'&&Math.random()<0.22)?(Math.random()<0.5?-1:1):0, healT:rnd(1.5,3), stealthT:rnd(2,4), stealthOn:false, countedLeak:false, lastHit:''};
  e.roster=roster;
  e.rosterCd=rnd(1.3,3.5);
  e.gate=gate;
  e.routeWave=Math.max(1,G.wave);
  e.routeProfile=G.wavePlan?.profile;
  if(e.routeProfile){ e.hp*=e.routeProfile.hp; e.maxhp=e.hp; e.spd*=e.routeProfile.speed; }
  if(kind==='priest') e.affix='source';
  else if(!boss&&n>=3&&Math.random()<0.16) e.affix=pick(['split','blink','regen','rage','shield']);
  if(elite&&!e.affix) e.affix=pick(['split','blink','regen','rage','shield']); /* 精英必带词缀 */
  if(e.affix) e.blinkT=rnd(2.4,4);
  e.srcT=5; e.shieldT=rnd(1,3);
  G.enemies.push(e);
  /* 从漩涡里被甩出来：黑紫色爆点 + 一圈吸入环 */
  burst(x,y,7,'#8a5cff'); burst(x,y,5,'#1a1030');
  addRing(x,y,'#8a5cff',34);
  return e;
}
function tdSpawnBoss(entrance){
  const {def,cycle}=tdBossFor(G.wave);
  const e=tdSpawnEnemy(def.kind,null,entrance,true);
  const hpMul=1.15*(1+cycle*0.9)*(1+G.wave*0.05);
  e.hp=e.maxhp=Math.round(def.hp*hpMul);
  e.r=Math.max(e.r,26); e.boss=true; e.bossDef=def; e.name=def.name+(cycle>0?' · 第'+(cycle+1)+'轮':'');
  e.gold=160+G.wave*12; e.spd*=0.92; e.abilT=3;
  G.bossRef=e;
  $('bossName').innerHTML='<img class="ico" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAFwAAAB4CAYAAAB/0pV4AAAz1UlEQVR4nO29eZwdV3Xg/z33Vr2lN6lb3Wpt1uZNXmRsY7xhYkKIAziQxGELSYAAZpIhYQlkJpMwmclnEib8spGNOAlkIA5bIAnBGIwxMTgWNth43y3LkrVLrd7fVlX3nt8ft97r1+r3uluSmd/vD5/PR+r36lXduvfcU2c/p+AFeAFegBfgBXgBXoAX4P+PIN1+2Lr1yo7HnctI0zoigojBe9fxvEKhB2PMojdvjqUK1lqq5phO7T8kIoKqAhpmqBI+d4BwHoDS/CgiGPUoYCgxsvaMtnmVMcYuOi/vHUlSW8YaSxgTdfxt167vdjze+ewlIExEuk5kuaDq8TiMsTiXUihbBoasTqUN1CsGQb3m5zb/dpsUYU8EFMGrggHbYwHES4KiQHm5q1wU2ScLXRHuXNbxuCr5rirWdqdgVYdzftGbH9h3v2bNBbUR8eqNpyMkuCwgT8SDelRBVRADohIu0fCQqoAXj3jBO49Ehmq1itQmOTDzUGub1p91NlFjRdcnuwlRFKGqWNudJlW1K566jtvthzStzxtYJMzR2og4Li05cJrW8d7hvaKSULjggGYZaCVhZtrhRNCywcRCyQpqLA0T8aW/+gw/9dPXourJvEdRnAubpyjO+0DtCl4VVUHDttDcMTFQKpX4+7+/kfe/55fnzWt875M0ElQEIoGoIJRW9VBIt0pzjcZYCoWln4T2NUrbFmrXx3CZLEVkSYJYAN57RAwinmR4Rg/dPp3/kP9zcMtTt5Lu9iSpRxM4cmSSKy+5AkRw6vA5gpM0xXufIzggPrD4Ob7d/A6goqSp8iNXXs5f/umfMTKwmprzJFrh3R98N8QmbBhCknh00lDsO/E1qoKIwRg3j9Uthq+T4uHLBedSrI2pzRyChAVyb+z+GX7uuteBBAHpvKLGot4RiUXwVKsJWZriNbCnwIdzylZt50QBAfk5GQ1WDY/ymte/gSxJ6ekp8e7//mGYhbDjc9dV0xn6zx5XEztksgLTpy8b+94HGeS9Yzl02fWUDRsu6igwlstSKvaIHt2zE7NG+Ozn/46fveytQDftwAOBTeRkA0DSSJmcqeJdRksaqOZIp4UxzYVl+4bmtB72UsKT0NfXT0mg1migCEk94zd//3/x0I47SaIGTx/ciRtT1q3fLqVi35JrTJI63gce3kR6Ew4ceKjjNV2lXnPnThSSkYOanXZQvd+Nd5DtV/7pM9+CXNvwPsP7FO9SlIwWsiEg2pjwVwRrhSxzQeNospDWxjCPpYTPGv56RZrXEM5VVaamZ9g/Mc1YpcGR6VkefXYfZ1x4Ib/10T/HD5eQikdQKpsPaVKY1ozastcdKHxpfC3KUtofl+WA05T9e3ez6vSY7Ze/luppji2nbeCyM68GYwElqOaCesf4ZJVaLcU3WUOOSGObghCMMahr50VzpKzzHtA2sSn5X82fhfxyCxgR1CjYiM0bhlm/7hXsOXiYmZ2HKBRjqrWUmXuPkfYcwSYDOrz6POnGk48Xjt47rDV4310768pS1q27oPW5HendWEpqKhzc+aBmRTADkO6ZReMCim9xzMgI9UbKTKWBGCVLsjBpIejb+cICb577TBvS5j7qwmPt629dFqh+HsfJx0zTDBGozjbAeFKFqfosT9z1A97z6+9BLESFMhvWXNgR6UlS60iMxhj27XtgwXFYptBcjNK9OmYHH9esb5YP/OLv8cZX/yT1OhCXEaOICoaMyZk6tUqCWBA0sIk29iAI+Jbt0sarO9HEfGTTdpa2H9DmMyAL7VSBuBDhvdK3oocszYg8PL3rILMNw5p1m9i4ahX2sh4eu+m7GteL9A1tFyPR/EE64qs7hS9bS+nE01UVJw3quyrMRsp7v/pm1vVuBgSvDoPkGojQSBIKBUPqXUCk12CxS057x+E2UGz7guZQtoS1vwC06zfBGAENRlzacGQNx3nnnsOH/+cfEcWw67lHuOvoDiJfp7R1XAtTq09cf2yDrggvFnsWHBMRnMtoNCqAkNkadrSms5OO4dNexLdveo63vHkLQEA2nmolYbZSQyykLpvjrS1TfL5wa90rN2g6wfGXLbi4NUg4LNLFJdA8JoIYQ1xStp+ziWq9yv0PPs3aNUMc2T0GPoj3gcEak4crLfUvjkuIFDrOsRt0RbhINwUm6L+ZqTP53JPqNeb2W7/Fj1z0UsCC97mWoRwem8IKqFF808xvahYLeEDzWPP3BUx73mndKLzTsPOPS9sJc/LBiBBHlqivhBpPTxnKpTJXXPYKXnTxi0kmHf/1d6+nlO3XFZtOJ3YDsjieOsOJnT0PAv1l1ZTG2CwQByyIgHgaSYYxkKlH1bfUNl1AzUpHEm//+XhW0wQ57os0j3V46uU4DtXptPxpMGopFspYI2RZSqPhSH0EGdQRpEdzebZMntYGJ4zwjDrpqqd0zD2t393/CNe/4yNsHr24NWHvMqZmakxPzeIyBZdrIC286tw/bTveQRsBWsKv+XkBKlsH5q7vxoqkeYJoJ56Uq/9CbGMu3n4mff1lkqRBUvWkPuGtb3kbp60/jeKo0hiZ0sV8Jt3ghE172TqhR29vAMrFa7bxVx85gyzN1QsjTExX8C64XVtL74CEpr7MHC6PQ0DbBjTPa+fx7V/bvzT5dnOU+fpgS0bP/63N8AKK5Yh1m9bBgXHcE0/hXIUs86zdeC7F9Hvs/PYTREDxrB612cpOZNAVlk3hzqek8bT6yRhQXvq6twIea2KKcQwaLEbnHN5nLY9eJ7LU4z/kj7vKAqI77oJ5z8f8A20gMnd4/q1l7n7thyTwIs0PiEBciFFrUO/AgVGDV2H75S+hPBqRxWB6uqmt3WHZCE+GD+u+Jx+hMbybFSMX8+H/9K788pycDEwcm2lTB+bE1PG03WK1TRGW68vSCduy8KvMO6ydzxPmnEmtx0fn/b7wVtL6TQGfQbF3BRosB/COLWecyeXnXYFYGNv5BPufvU+zaGbZvGXZCK8WplDgT/7LJxnfdwfX/MSltD+/1WodFUW9z90jTf6sLJSUbcdyvol2EGodqJcW9bazgYXrbX/A5vGY9pnM8wzovL+Z9/SWYraddRqaZPkcFcHQVxzhp175alasG0Q1wxeWH4RYFg9PSse0P60yBWwbOjNsk0DTzYkqtXoK6ue7Sxfob/OZtrTvQ5PzCHPmfFfjJpj+TbdAp/OaundrE7vRYLvwbE5AFNWMnsECo/EwTsD4MC/Fcea2F1MqFDlUneboU3ehPQ20MhekWQy6UrhzWevfoWefJJux0G9wtSJKCLHhM3yWkmYJRpqRheOsQ9GFj39TSaGJ3CbN6nyH0LyPTQEcFqYdqLZt6Dah3LZ5C87vzI6azEWcxztFxOWEEESVSxOq1RmyWobHc+TBZ2HzTp3DWdoNrUuH2BRH1oDf+s0/oWyHOG/L6TQShxHP+JFZVq7qw6lixOA0IFyaVLqAqoROSttiokfbEdOG9O7ntg/a4bymwOykfrZdLFjq1YTZRh1vClgi1NfwrmnbKUM9m1i76VnWnj/C3ueeJm7i7FRCbIpCBK9++UvYetoW0qqhkaZYA1ExIsrdkeoVawyqrun6Zv6z3n0S7YTYduMlr1v03MV8LcvRn/NJiTE5GwhBbMkFvAc2bTqTzZuGScvHuO/mR1m3Lr90EdaypNBU4yCDMgNUJqFac6hzwVQXaCQZ6j1RZPEaTGRp8u52K/r4xbT90kHk0cZEFpkcNJ3oHc89zkLV5nkLVZ15Z4VrBZwNPnRjETOnOqoqeLBFiEsDHN1Xya9ePEsBFkF40zPYlI0r+4epJynOe7LM45wy0N9PbGPIhGf27AcjIY2iifTjFj1vXfMo//h/y6DrFqIX0d0X8JgO0IUYFUViqKV1nnj8MY4e3YvzKeo1sE4FUY9XQ7E0HC7aMqae7vwbFmEp3ju8SYlGjin7IKkJxlpQQURRPHfueIhdu3ax9/AhYl/ive//ORpZFkJcIkjTBTtP+i39OHc/Zb5cWJ7yu+RzsvAKUWxOzeKFRx99jP7BAS656JLAwFVDUFvC6KsGVvPi67bxwL88wdqrUvW71nflKd1jmqRob03LZ4bHZEWfJfEpSOBlRg37Dxxg3+H9TM5MccGF23DGt1TGoCUc9+x2kqOdCL0jFjpd3Om8RcbocHInl4OooALGxhiJGF27EeMjGkmCz3m5SgiuqHqMiTDTvTggGVxcLHb9dfzwTk0OpPRHa/jlX/4v1LMEMeDzDCgRz9DAMM/Kbso9MePTxxgsRIw1ErAG44XMZd19Hq3l0XkjOpzW5WvXAZahy4QjOfLCFMMkPRnWGIoxVKqzHDt6iI2T6xlatQo09xPlrFGBzYMXUP7xiLtv+R5Jerir4tWVwpuSNi71csmFF5JkGcG6zXDek2aOcrlIXC7TU+zj7z73CezajQyvHCKK4lYgeDH2sBRRz9PX55278EinS1nmuXOLnju/Uc340udu4Sde9zP095c59+xtnLZpDSY2QEhGEgSDIDhWDA6xqryhTUPrDF0pvGmu+AwiLRJHgvMCYvAiWGPwKJGxUChSjmLW9I+QOdf6fV4S2mLKdtc5LH1kscMndaNcw8oaKatHVzBVOUKkBvUgxlKMlXoSWIlKYEkm9ynFxQK6hKKyZMQnlhgRx1dvvYc4tsSFiOHVqygXI7xmFIoxZVOi0fBMjU/ivMO78E9zI8g3kT1PX15MUT4BUXfcI3Si+9o6VzSosqrYKOb2b/wHh45MUDY9DK9eBQ5mZqqkWR2TJ5KKyQWoKAbFaAEfHoCusAiFBzAUsUYoxiDGISq4NMMbIcNTKheJTIxiMYHJh4CzNrOehLnoZHNUmVtjt7t3+qGFzTne32nOHbXBTj6VeTuTuxdz6/TvP/0pTjv9DPoKKyiUCninZEmCNRavrjX/pvNMAUe2BBktwsObKBKxOPGt8JjznnqjTpo6vEuxCEbAZRnWCq6lTWg+etvtj/fYLW7Pz/9+vDDoqnwvAR2NnjZXskJsLJnzTE+OkaaNfA9C8MIt4BmaE5WQu1wWhSVNe4MByZNmTKCCdHKKmekZUmdQH3TSifEJnDqcyxHumYu8t7a9qQPonLewzbcRvrYzk3Cw6XCUBZTf7TEId2rltchCApe2M1tPjYarfKbs3Pk4z+yF6ux0WIsPxCZ5WgVm/iYheZRriT1f0rSPI4sP2meeQ5UzBwVPRsOlODHUpmbxGqEuWKlqpFWyYcRgjMWIDb4JsQgGxBISKmw4t4WqtoUQNmY5fFmOI1/B5OOaPHXa5n9NvnSDYHKhZ3K8C14iLrn85bzxNb+ILZXwmaFoY/Am5CwaZV5Sac4BlvOELULhYdLGGNQ3I+8hp9ooiIFibPn3HXdycO9zXP3aC7n79l1kWQOxEWBQXChNadNXWzTc7ifPM2ZFmJPySjuNHicM57SfzrNuc+I0fQxNPbsZzmnORdvyu3KhmSZV/uaGP2R2rMKn/ukveGL3I2RZgwvOvTgvTmi/VzvL1O5sMoelWYoptAkqg9fgMXMeIjH0Fw3VQsTPX/Nm/vTXL8BZQys6aELZhjEmd+o7VASLwasnzTzWKw4lknBMTIgazUfynMid24S5/JY5JM8htRVo8mBtTKlkQyKpNaFsRQXvQNOMatKgGfhTB96lZLWEYini4Xsf5uKXXUpaq3HutvOxYolUUDNnSajP92oZOSqLIDws0ojB+5AsbyQ44w8dmmZ6Yoav3HkzB57byWf+9lNcuP1cJIpoNIL5H5izQcVzbOwo51+4rYVBa4MsEGP5kZdfwyf+7OM0jBLbkOtnY4tzLneD+pbQav+/xX/nbUz+PWhrJIkjcQ2efOIZXn/dtR1XObRmHV/57D+yfv1WJArrBCVJEgQhSw0fvP63ufeeR7jv/u9z5ulnsWJggAiLism9iIAKRsySSfnd1cL8STEi8x5gVWUmrXHvvfdzz3dugRRuv+0uLth+PpIFwaoe1BgiCYbTxoEVtDvRXNrkd56+eAUD5RINTZG4iNOMxmwjuHtFOweWlwBF8CL09JSxDeWczevnVutaJwHQH/WwwhbYf/AwJhbKxR4KJicWHyTXJVdezsi6UT74m9czvHKQ3t5exNgQ92qL4y2nAmIRCvf5IBFehUwVMo+1lgjP6PoSt3/zTr78le/yK7/wS2iTEgPP4dZbbuE97/tlvE+oTDYT2xdqqV/58mcZ/vJnARgYGuD6d76D//T26zHxME5rbUG7dgYTtIkQ12xqIYLzgBXuufM+vvvwnfzZH/zh/CV1iPXu2beT7VdfBcDK/n7e9fqfY8O55/Ajl74cHxmyRkJcMAwNreQnXvlGxqcPMz09xsjQOkJQ2QZ2SVAQlsJ5dz28pSLkVQiZ4gPO+c0PvYe//ZuPc/l52/jv/+1dREMG8QJGKQAlV4XGAWampqjP1tqk3eLkOj0xzR//8cf46O//NbffeSfiLeqDkFNt/s3Vyfy7EPixU8vTjz3Dvqf28um//ySmMk5P74kllk3OzPBHn/pbxg4fY7aekaSOtJGiztM70M+bXv9G7vn+d7j/oYcQU8JLkGmKQb3gtUNa9HGwjBBb0D9DMBUajQSKBhqeWi1FiwUEwWtGsVDgp3/pLXzntq+TNUK6hOuautrlZsCBycMMDa8iSVOcKoXYzqm9zCkfqrnBkVdVHDy8l5E1a/nat77C125nqf3tCrNjexnuj6llGVONJMgv9RSLBdZv2sDQ6hXUGhXiOCayEtgooCL4k+fhTU0DqtVZ0kaV6WqdqYmDvPjyV2EzJbYFXBOfxlKvNdj72MNkFd8+0ImtVuGu730D/5fKZS++ktUb1vHKK16CLQRtp6mBoMGXoYkNRkfa4MkHH2DiyJEwjl/KyO5+/4996tN87FOf5k1vfCvvfss7mUwaKIopwbve8H727NvHnn3PoLbB5s3b0IxQm+RY1I8Cy9DD8UKaJoxNHuO7993Fd2+9nWRinJkkoaIe64Oj62vf/Dq//sF3MXaw3n3IZcLksWm+8dUvMTI4xNVXv5SbvnY7b7juGhKfYiXMLSip8NS+p/nk//kbbr75X5idSJbNvpYEgS/80z/wpX/9B772xW8zMTuNyzK2nr+JfTOHuP3zN1Eo9bJm7WkYU8QYUHXMU/M7wJIsRUItFN4LZSnzpje8DcQiJiLKHJhgye3Z9czzguwWKHz5y//EylVrefqxJ3nDT1+TBwmCcWFzarc+JqpZZqeS1nXP1/0hEGwmimvasWLYsmErF1/0MsYnZ0mTOuVyCcW3+ZG6w5JSRSJL5jKczygP9LF+zRrGq7NkaZJ3XchQl1GZnDpRd/eSMDs9yd5nn2BgcABrTO7EotX0QL1ivFAq9zx/iD4OxEPUzDQlmMJDq/t4+9t+ianqfqamJ4msBN+4WdoHsaSWEvzaSuY9xWKRYqHQykDyPliFaZpQc9UfyppnpmYQNS2DJziPci1eFRPFmEUaEJwyNJ1qEixUg8HkgqtRq+NciOKr9xi1J2/4NEnGaTC9XQrWFhCJ83hu8EM4H8pJ0nTx9ICThXqjgsstx6Ya3/LFCERRjI3ipeIZJw1B+7AYa4NB1dx8MagLKrOE8ANqZMnMlEVYStgqlzpCswFF812ety6veO+p/5AQnjol88GgaNbWBwikZ03udfwhsRRVsNaEaremg03DD+p9yJogdyfkyVGLwZI8vF6bJXWOJA0pu2oI/LPZ1QFAhSRJno/1LYCe3j4Gyr3hfu0u0eC5plwusmZ4lI2b15xSxVI3EEK3osjGLbeuYPCErAT1Lp+L4Npm1w26TjHOnQ7j6RFS58nU44iITA/NendtuT+FNPvhUPj5Z57Ly6+6GK8ZRshr6FtChGKpjC8qb//5d9M3sNxuP8sHI1CMYmwUYbCA4AmexswrSZLiGhmRiYNtEC1eb989EUgjRIRjD+9j5+6HadRnMZESRaEuMbDUPDvJCJotVo9/4vpL09O5cd0aXvWal+FzR0h7la8CNnK8+Q0/xVve8CbqqRI9z/JTTPjPSEC2IrRq+L2nWpmkkUyjrkbdH0Gqi/cl6Dq9jVtfIgDVlTv1ps9+kUtf/mP86E/8KFvXbMLnrloAG+aBNyawUgfPhwR75zt/g1vvup3Tt55D0kgRAYs2fWPhFj6wFWMjxFiyyvNoB+SQxVCwljg21EzwnGbO471n9ZoRVq5axY4HvsmhXUdZdekwG7ZeJHjhuWfv6zje0lwviRDgyMFnMabA2pGRln/ao2A8IrBm9Xbe958/kF90PLJPDPn9PaP83n97P7d94R/Z/pIzcT4N7lI1gVc6xaXB8Z8mKWmS0Ejr3L3jBzzy4IN866Zb8pFO3jLYsGU1d9x2Fzt/8DRpwVPsLRASgByNpEYjqXLlK67lmpf/FNs2hkYQhaRApGUi6d5PZmmEawkVZfeTz/CPn/tHfNbWbii3rMTC+3/93fzxR3/3pBfYPpsbPv6XNFKHWIPxwSeuPo/JeJBcYHsXkI4POnkcF6g0GlSSpjw5+afMRD14EcYqDYgscRTu5bwnqSe4LKM+OcPBg7vZve9pQDHp0o17luR4Ni0yfM5Kxh6bZO8DD5I6waUeIzbPyQv5hiULFOMwWQsn2n2uPZ452ruKalrHiscYQTEYiejvLWONQ7zFeyUysPvQ0aADqwdxRGoZXDnCxz72F0wfHeN3fv8kiEBg9fAIG4dWM+UTnElxJkIlwimkWYaSMXNkin+47XM0ck4mWXHJoZcWMV5kbM+k3vb1HfSvKFOMClQqFVbEfXPWX97YcWJslv/90T9hujrFx/7qY9TGppa1vtM2reWD7/09zj97I+VimdFVq8nwwdDwFmOVu36wg59/y88vuHb/rv3sP3KEyAYXrlco9cZccekVHDlwkFe+8jU0Es/BwzvZ+eTOxSdi4O1vfRsvftEVnL/1XFJNMSZQQSQRe3bvo9gLzz23i3JPia1nbGHLlneQFBrYnxrjrt+Y7BzZboOlnVfGKyk4aTA+ldFX6qEcxbh+j7G5Mynn6Q1X533vuR5jPdNHD3PDDTe0DIPF4PztF/P2N13HRHUSr0o1qRNpcIqhgoktm1aPUFgBSfseCiTVOt4LmNwd4QVwOOcYXbeWP//Dj9BIE75+y6381u98eNF52AiuuvxyXvqKa5H6LDWXBt07z68pxRbnM6wRfKrEhRhnBDzs2zmTazKLw6IJ+QBOG5DAc3vHiOKIysxuRMv8+MsvotBngwcvT/d1qWN8YhIQ1m45h0svuZzJmQpTs1PUkwY+b4nnXIJTh8HQ07eCkYH1HJseJ9E6okKs5O3pQhhtZvooj95753xkAyh8/767GBpax/DIKE4dqOYt/JTMJUxM13HeU0uVbdvOY7A8RMPXaaQpSZqRaUokhpUrh/CFjEI0SFatYMRjJc+TdaFuaXq2AlGGqBBZixYtK8qWZ589zDNf+AHWnYuVwqJFVV0fgGYLpqx8TI88s5+/+vjniUSoNupkqXDZBeeyfssgURwoINg/kvNSRZ2QZg6PQX0GbYEfkycJGUJJeeY94nMvYB42wxsKhZj+njIjW9Z2d+znyZNP3LeLqcokIg6vLlimXnHiWiY4EoLLcdO1GxmMiYLKaaLgEBOICNUbqJKh3P29RzGxsvu5fahXpqcmW/mUK/rK/ODeb/HNb/87o2vPFqtFVJWDBx/uON2lebjJObVTVIS04QFD0mggeNRJsA7yWvsQUIXMZyguz9lQfJ5+oECW+RAaI1T25hkhufc1yANrlZUrBymXohzZXXT7fCMyDd3fTJ4NoGgQ6vm1YoJrwOabCuQpyB4jwf2kYqBZhecVm9cs7XpmN6VShBpHRBkbFRBv8nQ3Q606m6f25XVRp1LFhg+DHJs8RLVeB1VKvTHPHDrAV75xLw88tJukHnhm5rLQ3CDzwa2bt7MT54N65xXjwXqDOMX4kG0rzXzmPA3Y5Fmsb3nHm1m9YSCfyFzUvhO86rUvxwqkWZonnub/mllS2kyenxvLt90XETQLc/IuY+ZYlS995mvcd/dDpGmD6ZkKM5MzTM2M5YVVjkaSUpma4dCxQ/k9lubhS1axkcSIhY9/7s/YPf4ExsfUaynTU7P4NCGtp2iaoc4TYYmIsCYKvDQL5YVNdy5qaCZZipjQPi/3wrW6J+eBWDXCK1/2o6S+fYrdeWNkIqbrdXwr72uuFFvzY8HJlyPYg3jJq0cMqkq9WuehR57g8ceeYcdDDzJNg8f27A7xSqtEpoA2m10axRjHjD/KkemxgPBTybxqNhUzriixopLN8MBz97Lu7DNx3hFFwazec3A/Y1PjGJMhTkm9AxUuOP9shlb1Bb+DEBI4JacqE4ppm4moKHM9CvI8QzwcPHSQeq2TQt9O6QG9tVoNMg2PuSXfxHCutJ6OECnyQGQtWZoiGIpRRKkQ8W+338qjDz9DoadMoSeiVCiCC6ylGQQRsag6EOXwnp0UVx6jjDJNyMNcqsfjEo0iPZEpMXR6L8lQwh2f/ybymgIXbb0sZDVFgjGWmZkpQusfExoBRBFpItQrDcQEtS6y0ioHFy+oSAsVQbXMk2gkfDdETM9MdkH2QoQnaUqWOKJYWi7jZsJ/YOOKpYAtZYwdmeW+Bx+lljQ4eGQC7zOKcUDwutPWkLgUMTY8BSK5YZVvpvPgA9L3Tz/M7kOH8GsGGB4dwB11WLt4Y80lhGbwe0e1syQ7MqGSzfCdr3yNjb9yGrv2eM46fROgiBUkCrnkHoVU+Ldv3UqxGGExlMo9eOeI4gjrI846fQPnn3c2qUuxbeStbbSowIqBFQtm9N7r38utd3+TJx5+bB7iVT1RbPP9mOvsiTcIHqMx9z/0BN+//97cRWBQMlLnwSjqIrzzmJyIxClGbKjH9GFt6h1Yz0PfvgW3+ggP7tjLygtGKI+NSpMWlmohu3Tpt4YSkjjpk5Fz+xjdfho3fvYGvn3756i4GRwenymaKVnmyTJHlmWIKlmakrmMaqNGLa0xXZlmsjHNsekK6sCaEElyvr0ddM7TxfOSK69gcPXAvPm85wPv4+/+7JOcvnX7PN+zWsXYgCyLDWnWYhADzgtTlRlKPUI5LlCIi0RxFLQSLyEjViw2MngvqAvp1sEzGUEeXHAIca9woLqLp/YcZPCMzcRjC/sYngKFz4F4Szx1hhhjYOo5nWaWm77+eX7ylT9HLAWM0kr1ChGhoA4KHrGOKHfjWqMcPnqMh57YxfrVQwwMlfNdb6Yfh/kb4LQ1GygXiky0zWP1qiF6V5RYu26I3fu0lZtZq6cUjckzsUzQiIzgs4xjUzP8x507QvOcvDggE49RYeeuh+jti5mZrRCVymw9Yztla4ko5J7JuYC9JePrt32K3QfGWbmpSLE2KL5TwuIi0BXhnTrEi4BzroWgbNUsdz/2H6wsDpCkKUktIU2ruDQlSRpUq7NEUUjrLdsyl13xCvr6hpjQYzz4WIWzt16Lzxxim6rgHJNQ8axbt4lvfu12It+gMmm57h1vIK2nNERZd9ppuDsdd3zzO6wcHERSR02ayfIenCUXj0xOTFKdraAIaSMFa8BEqI255/s7WmtTARI4/7yLSBINxYASIT4KHf17lKfvPUjvSku/6cHYiCiKnx+Ed+NDIsqadRcIQDK1Rx94fMecCdmutbV/lqBZnXPuBfT3DiEuArX86zf+nWuvvpze/lJwD4iZh/S6q2CKlkY9YpZZPvmJv6OSVFAD67eezuZzXsTIqhF8pNRNhnHa0opEgAzGa1WefOrxoC5KYF9ZmqBJxj1P3oGJhcga0nrImvre9+/ge/fcMTf/4yzc0bXniJUYrdggt06w5fdJhl2DLlcomU6HO8YfvMKOHbdy3w924MUHVThNybzD5fke0JJ5QKiUsAh9fb1sPWMj555+OonPwDn+8y++jZs/+xkUJXEZ4oOl2yoH8U37NaNey4LvPFMcnkNHD1JJJtj1yFP4VBEDQ8NDSFFafdMCuVtopmC0EGZPqMX38XCSEcCgR7ipFZTcBPUIoj5LNuV45TWvp7+0EjGCtw2cGmYqx/j2LTdx5NAxjhy6jat+/DVUZhsMDPRRsGU08xA124XMrc5rcAFkWUaWhnohvCf1IR3BW0W9Q1TxSF5mGWqQvDjSNGXi2ASiFucEbzypWKIi3Hv3na37ZOo4+/zt3L3jO+Bg4Kxeij09SL0EeCI/wfiTVWIxWBsv2j35h4TwgBpbGZCh3MnV6D+ixyYPU/EpIytLJI0G6mIQoadv5bwrH33kfjauX089KSGxkqmnQITNA6RNlbeZHdAqL/QaUpTF4JzDGoNTwLmgwnmfpzB4jERUalX27TuCE8+xyWkowqFn7+cH378XgO1nnsOhqSnWjm6mr2eA3v4eZsar1PfW6Du9D6YGJZD7KobW5dV5emrv9XleMjkC752rzo2iIiIxcRRTsEHl2rJtK3FZiIuWm//5Rp667x5ckuJcs2m7ol5aCA0cosmMTW6A5s2QfN5E3pF7Kk1rHqp5bWn+agPvlKKNMRHU0xmq2WRr3iObz+KiF72E0bWjqLeYvBF9kgpRodnwLNeacivyRLOvj4dTTCoI/be996gG5pfaGoViMVh4eV5i0lDO2H4ZWiyy+8HHAehZu46N64aD1WlM8LPEkvNeyDu7BzCB1YTyw4jQ2V3z8FtolhOhJInHIC1jpadcoGQiqpkgJkIaQnVyEoByb5HB8iANbdBwDvGO6cp4uJ9T6vUEmz9aTZ7d9DqcCpw0wo9/T5nJvYrSUApRTJY4TKyIWEb7+1m14gwue9HF2J/x/O7//K/c9KUbOfjMPfzFJwr8nz/6c/oHVjMQ94BWcD5jJisGi08Na4cHQRtM1hpMTye5N9izemiQNKtRqSRMTteIEHqiIr0DBpemHM1SDu/ZQ1GUWmWWw4efZM+u4GjavOEcyr199ETlPIGnwNt/9jdoTBzms1+7EVcJ/QLaTfVTRTacFMLzFKDj3lOmTcqMPXHBsKrQR0YWqDOKwULPwAC9rUJVePzJJ3j1a97NqsFBenpLXPXqVzJ28EmKpsDDD+xmyjXoK8b86vs/wNlnjvJjr34dpeIw1qb09MS859ffz/az1nLRpT/KyKp1eFvnvb/9IabG97J12yVMTVT56le/yNWXXkXW28NZ527l4XtDvkjfin6M1cCXPTjxmMgxk04GrUp0Wc6oE4VFSk7akNn2KKk2hYfmpdThuMmLcBrVOrEMULaKcw28Kt5lDI8MEanQ2ztnUP3K9R/i2muvwReFYrnMzMwYyaznNT/zekrlEqIFBsoxn7rxE1x15cv45Xe9lwqGtFahWLR84QufYd+lL+Xaa99KoaeX1f2r2HbuFj72p7dw49//M719A1z65B3s2bubV73p5xkY6AW+BIBFsDZkl0kU6lFVoVQugwVjQ6eC4+OU7Tw8ZN0tZDWL8fmuCG805t5hc/y72AqFhfkXKn0gUHdVao2MF19+NrUsobcUai9LhR7qaUJv39wLiYZXjZJ6ixWDsYZtp53PM9HD/Op73skMntgANtxraGQVAysHqM1UscWYYqkXgJ/86Vez/bzNPLnvGBR7Wb96S1CdS2UONxqsX72FZw49BVGBtM2KiQslxMTYYE4iRklUKReGwAU3RRyXsNLdkkzTOkkSTPv5CO+O8WVpKcvpqSreCgaiyOAbjtjElCRGnKFUiLHWUCxFwaOXw+GjR6lOVYgkIvOKLRpiGyp6ybumNclFfHjdgaoLKmPzLX8a4X0e1lChXCqiCrVGRpqlRMUINYJzjiSbQ4QRE94kKEGgQp6SXADyJKOl8g1CKrPFmPnnnVqIbZkgPqheBw/v5r6H7sfaiKhYQKxgpIgYQ0SMEUtfSSCC6aN7iHyDnkKEqGFsfIxIy5RL/cEHTYzkEZbICF4tKhHGFhETg4HZqRpJJqhYPJaBlYO4DCRzWGdYMTTIzOw41MZJpp5rzbfcU8KIYG0hyBmxGBNjbRlc/oIQWdrACW+oCh7F5cCivpQTERgxPazf+CL2Pv0gPzhyG/XsrUREqM0jWio4r5Q0Y+VpW5nds4tPfu4LrNu8Fh8r55x1Do8//gTnbTuPgZ5eIg3Rc5s/EFPVSqi3yYW2FQMenjmwk+DSyzDq6CsElpWmCSoxZ42ewc1e+bsbbgBgYO0gG0a3MtC3Hsl19aYh5bwjzgMc4XU9y1O6595zNNfepBssEWJb/DVXx4PNigKomzpGOlukZ4UhIcvDaYYscxhK/I/3f5i164fZfXAnv/prH4DsYwyN9qDiicr9lIo9FEu99BRta4YJoYGXWItzSlOmzzQ8FkNcKlMsFhkoBt5enz1IuTxIPZmYh4MLzr6Kl15+MUeOVGi6hBWPiMcUPaY2DSgyFcHKZS992a9RWyIvRRaoRou/bVCpFY9qlJalvvk5LY+dzl//3v9D4g3V2YQN64bo6SsRFyOQiEfuu4tfeOfbWo0PbNlQEk+5t8zYdA0acyPHFjadsRaJC0QaIjxPPLYXEVgxHFNNHWnFox3qAt73Kx8gKoTUvLHJKYqFcghQhIpePJ69zzzMN751M2YkYrR4tpQLC6NNx8PxrwZr8nTvXde3DS4rxLZ89iKU6iMiIsw+McNzh+7nizs+z3Uv/VlW9/UjLrgN1XmscVx2+St4dMdDmNiwevVahs8epTLrqVQXvuUvdbDzqYMLnlhVmDw6H8txBGeesY1KbZY9e/ZRn61TWtWPAP39/bjUh9p4E3JZPJ5UJ6EEg6stdurEXobUWv0yQmxL19rriSG9KaHLIyVmx+p865tf5lOfuJFv3fjvOFW8E3ARqkKtXifq7QMjTNZT+vp7mJmd5hWvvIZPf/JGsJ44EdZsXcMZG0/nutf+AuWV/STJFFp3/MFffITXveo6Xv3y17Nr/y7KhZQbPvfXzFameNMvfQjvHHd++8vY0qqQ7eUhthHiPGrBevjOHV/m0ccfY9VZPQxtW0nRnEhAoTODeB5CbCFf70Sc7W5sg6waheyYwtExnZZJRswIInlKmSrG+TxRR3Cuxv/68Ef5xN/+NVe8+BIOjM/gSWm+emv9GVt57ZuuRUqr0PoU0xN1/uCvP0LcF1NevYJBHcWndS688Cruf+g2fL2CQ3nZlT9GbaZKw2f54w4+CnWVmYNGeIUs8YpBZN+Q/FBrPlk0xNaJT4fcwUaj1lXXbPaEKkcrAUiiWY2M8DM/cS1veddv82tveANaNtQaKaMjg3gJr6Ix4rj6yldwx713c2gqxboMoynV+gxEhj1793DgwFFWDntwjppvQDkiljKaVhEcJhauuPgKTt+4hYIqqXo8GSayRD6k6+GDr+fe+27n2V07GD8WlAJjoFAMVrD3uqw1WhsTnWBRUVehuXXrlR2PO5fNeyN4JzDGEkXF0OsKSNccVDPVy4oLZ3noG8/xD3/5CUy2kgvPvxCxLnQdEod4Cf3JfUamoD4NrgQnVJIGDkhrIfO2VqkxMzXN+NR0eJ27c2jeLytzGjyVqrjMkWYe51OS1AUd3SrP7vo+X/ny19hwznYkNRL73tb8Q0n74m+LNcZgbanrq+Z37fpu5+sWHfUkoBOvjw+tFWoF2b3jAIx53vqW3+DJ+47gEoW8z6FRydWzkBVlRVo5honPMEaIlFDMpZ5MHdVGLbhpyeuNNKQ3x8YEC7AZIM1jmXgo9oP2N5iyx0AgqpfnIXu5a1QNquSJwvPKsBbT20VjBlcXqe1L+I0v/Q733f4Q1+jFmLpl9cAwmU8QydsZOZ83TA8xTYkMmqaoCQhs1FPqs3UMNrQodS5keIU6t9BtgpDdhQlB+lKxzMSxI/zpn/4RCAyujSiXQ3/wE1vjyccz4XlE+FITMWJhbLus25Dxv697n6oXbv7Hj/P5//FNRq8eCdpQqHxFTIhsWkxoieEdkYlw4nEZ1BoptYZHJaKWNsgyR0+xJ9S6e/Igtcl5sMeLQauGif0HwQpFp/T0nslgafCEPNxz1uQp4OmUrp43keXtujURA4XQRhKFs180grWOFeVSnq7clr8NgXJNaFdnxSAe0kqV2uw0sxNTjE2Oc2xiMuSaN7vWZ3lnubwvViGGhsxitgrGKXGfxfiCLNd0n7/GU4uxnZLQFAlOnxB+mv+mpkKhpyU0F4yhCT5KtOYfZewZx1U/+yPcd+8+Hrn1O9SSWouKfKu+fo6qrJXA342hUa9RrTkqtUpoIp+mTI9XqNZqmEKRaqOBn63yvg9dD0BpTczq4gUS2cWrzeYLTW1R9sI1ljCmM5P4oQjNJrLD5+U/nVYKxK5XpBTM5+//8x30GmFqoobJCFUV2rxHCAoLQYg650myjNlqjUq1TpokuDTEOGv1LOQGqiWtO6LMklTmmi4Upt0J8mzBmKhFACeyxm5wkiG2UxceIESNYRm9INJCUanXLcbWSYmwcRTUt2ZlWrORlOYu8jyb1RgTakJz/7l3Bl/zEEH12DT1WoVxdxjTbxncHBPFZRhf5iqV/B31/9dCbO3CYS5dgDw0FSrFFntAfJdQ09xYhXQl6XhJGu5xPXr0KJe97hIKdjVf/Mt/YfXGAcTnHUFb6W9tZC9KZGNSlxHHFtTS3ycUohhT9Xz9ps/zrzu+DAgjF49SOLwmDBEfv7ZOa4QoWs4aFxurMywSYqu2DTo/xNbdWzgHSVJv4+3tE5w/VqnQR2q2yebhTPc8+Tg/9pZXkJYdkY3AKFmqeQ55M/gTqN2IDZloVqllimsoew8cpTYxSzrgOeeNW7lzf4mJiZT+ya1CzrbTtI5zi8/LGNsxmfV4SNOwRu8XjtUNlsVSToZ3BYdXcOwvNVbs+9FZFU3Qb99+C5vWnMnAyoi3vvY6nDiabXhC3r7kTTnz9qNGKPbEHDg2xdMP78ZrjS9+60aGX1Qn2xxR3NOAVe3z6hyNP7k1huuMmY/k/yshtk7gvcvT15YDIT04OXSEm//j49z34INo1VJrZKHSrRmJodnjNTRfN0AsBVb0WPp6hYFiD/ue3clzj0/Qv2ebjG65omPCfHDEnboQXA7baYfnLcTWfULLixyJGDZvvVLGn7tb9+w4yHNP/xsPvP4dHD6yj5ecewH9/SVAWoVYIQNOqLuYT//Dv+BmZrnn6dvYcNVQCGiMJ1Dqfs8m0ptpDqe+xuWF2Lp3BFrCkX5iE1q+a9cOFVgRGUyjxle++6984nOf5tjhw6GzG7TqLrVZlmAieqSfqAyP/eABvvPp21l50RC9I5uIWFzWhADw87VG19XuaIdFz3h+kb68sVb0XSyrNl4ucWr4wsdvoD41xYq+IQpSIPIWk5lQwpcZGqnj4L4DFHsbOKaCPG3A0NQ2iWcW1t7AwiSdU1vj/MGWM9YyIj7LC44uB5YbaAWwAxY7lXJw6kF+7Td/kau3v4pCoR9nDUYVNYbMpGSzVR586j946KkHsArR4l7VU57XcsfqBstAeFPjeH4mtNwNHO15idADUxsf1Ue+/QxTtX+jUCjTE/cSxzFGYuKixUaOPTMH6ds2yJqj5ywpBbt1126yvRNbY7cAxfMQYmsi6lShfQOXuqfTjESDab736b1dzhOkCP1b+ujLrzs57UOfNxZ6UrmFnUNsIRk+SRaL+IQFx/FSke8Qrlt8LOjbtVUGL65pdeIQbk+dDGioYlVJYmH0ZRtwVUN0pE+WGguaYbHFA8Wq5M6rxTcuiizPc0jhBXgBXoAX4AV4AV6AF+D/I/h/AXAA50od19lhAAAAAElFTkSuQmCC" alt=""> '+e.name;
  $('bossBar').classList.add('on');
  bossIntro(e.name);
  return e;
}
function tdHurtCore(dmg){
  const c=G.core; if(c.hp<=0) return;
  c.hp-=dmg; G.coreFlash=0.25; cam.shake=Math.min(cam.shake+2.4,8);
  burst(c.x+rnd(-16,16),c.y+rnd(-16,16),4,'#7fe8ff');
  if(c.hp<=0){ c.hp=0; tdEnd(false); }
  updateTDHud(true);
}
function tdPlayerDown(){
  P.dead=true; P.respawnT=5; P.stealth=0; P.dual=0;
  burst(P.x,P.y,18,'#ff8a9d'); addRing(P.x,P.y,'#ff8a9d',44);
  showToast('你倒下了 · 5 秒后在水晶旁复活');
  sfx.die();
}
function tdEnd(retreat){
  if(!G||G.state!=='play') return;
  lastEndMode='td'; G.state='dead'; running=false;
  if(G.waveDone>META.tdBest){ META.tdBest=G.waveDone; }
  savePersist();
  $('bossBar').classList.remove('on'); $('tdHud').classList.remove('on'); $('tdPanel').classList.remove('on');
  $('endIcon').textContent='🔮';
  $('endTitle').textContent=retreat?'主动撤退 · 防线移交':'能量水晶被击碎了';
  $('endDesc').textContent=retreat
    ? '你带着战报退回了营地。能量水晶的火种还在，下次从第 1 波重新守起。'
    : '第 '+(G.wave)+' 波的怪物踏碎了能量水晶。但你守住的每一波，都算数。';
  $('stFloor').textContent=G.waveDone+' 波'; $('stFloor').nextElementSibling.textContent='守住波次';
  $('stKill').textContent=G.kills; $('stKill').nextElementSibling.textContent='击杀怪物';
  $('stCoin').textContent=G.goldEarned; $('stCoin').nextElementSibling.textContent='获得金币';
  const sb2=$('stBest'); if(sb2) sb2.textContent=META.tdBest+' 波';
  const sec=Math.floor(G.time); const tdTimeStr=Math.floor(sec/60)+':'+(''+(sec%60)).padStart(2,'0');
  $('endMeta').textContent='无尽塔防最高纪录：'+META.tdBest+' 波（保存在本机浏览器）。本局用时 '+tdTimeStr+'。本局金币是塔防专用货币，不进工坊金库；打精英/Boss 得的魔晶已存入圣镜账户（共 '+(META.gems||0)+'）。';
  $('btnCheckpoint').style.display='none';
  $('btnAgain').textContent='再守一局 ▸';
  setTimeout(()=>$('endScr').classList.add('on'),800);
  sfx.die();
}
function tdShowSummary(bonus){
  const el=$('tdSummary'); if(!el||!G.waveStats) return;
  const ws=G.waveStats;
  let topT='无', topD=0; Object.keys(ws.towerDmg).forEach(k=>{ if(ws.towerDmg[k]>topD){ topD=ws.towerDmg[k]; topT=(TD_DEFS[k]?TD_DEFS[k].name:k); } });
  let topK='无', topN=0; Object.keys(ws.kills).forEach(k=>{ if(ws.kills[k]>topN){ topN=ws.kills[k]; topK=TD_KINDNAME[k]||k; } });
  el.innerHTML='<div class="ts-t">📋 第 '+G.wave+' 波小结 · 过波 +'+bonus+' 金币</div><div class="ts-details">'+
    '输出最高建筑：<b>'+topT+'</b>'+(topD?'（'+Math.round(topD)+' 伤害）':'')+'<br>'+
    '杀得最多的怪：<b>'+topK+'</b>'+(topN?' ×'+topN:'')+'<br>'+
    '主角本波伤害：<b>'+Math.round(ws.heroDmg)+'</b> · 漏怪：<b>'+(ws.leaks||0)+'</b> 只'+(G.towerChargeT>0?'<br>⚡ 建筑充能中':'')+'</div>';
  el.classList.add('on');
  clearTimeout(tdShowSummary._t); tdShowSummary._t=setTimeout(()=>el.classList.remove('on'),8000);
}
/* ---- 老虎机 / 建造面板 ---- */
let tdSpin={busy:false,timer:null};
function openTDPanel(mode){
  if(!G||!G.td) return;
  paused=true;
  setTDMore(false);
  $('tdPanel').classList.add('on');
  if(mode==='slot') renderSlotPanel();
  else if(mode==='mile') renderMilestonePanel();
  else if(mode==='talent') renderBossTalentPanel();
  else if(mode==='build') renderBuildPanel();
  else if(mode==='hero') renderHeroPanel();
  else if(mode==='info'&&G.selected) renderBuildingInfo(G.selected);
}
function renderBossTalentPanel(){
  const TD_TALENTS=[
    {ico:'🎯', name:'暴击镜片', desc:'暴击率 +15%（暴击造成双倍伤害）', apply(){ G.tdTal.critAdd+=0.15; }},
    {ico:'🧛', name:'吸血獠牙', desc:'击杀敌人有 25% 概率回复 1 点生命', apply(){ G.tdTal.vampAdd+=0.25; }},
    {ico:'🩸', name:'破军穿透', desc:'所有投射物可多穿透 1 名敌人', apply(){ G.buffs.pierce=(G.buffs.pierce||0)+1; }},
    {ico:'❤️', name:'生命上限 +2', desc:'主角最大生命 +2，并回复 2 点生命', apply(){ G.tdTal.maxhp+=2; P.hp=Math.min(P.maxhp+2,P.hp+2); }},
    {ico:'⚡', name:'能量核心', desc:'主角最大能量 +60，能量回复速度 +50%', apply(){ G.tdTal.maxen+=60; G.tdTal.enRegenAdd+=0.5; }},
    {ico:'👢', name:'疾风之靴', desc:'主角移动速度 +12%', apply(){ G.tdTal.speedMul*=1.12; }},
    {ico:'🔥', name:'狂暴弹药', desc:'主角所有武器伤害 +20%', apply(){ G.tdTal.dmgMul*=1.2; }},
    {ico:'🛡️', name:'护甲镀层', desc:'主角最大护甲 +2，并回满护甲', apply(){ G.tdTal.maxar+=2; }},
    {ico:'💰', name:'招财猫', desc:'击杀金币掉落量 +50%', apply(){ G.tdTal.coinMul*=1.5; }},
    {ico:'❄️', name:'寒霜之心', desc:'主角的攻击附带 0.7 秒减速', apply(){ G.buffs.frost=(G.buffs.frost||0)+0.7; }},
    {ico:'🏹', name:'连珠手', desc:'主角射击速度 +18%', apply(){ G.tdTal.rateMul*=0.85; }},
    {ico:'🌵', name:'荆棘反甲', desc:'贴身的怪每秒被荆棘扎伤（与荆棘装备叠加）', apply(){ G.tdTal.thornAdd+=7; }},
    {ico:'🔋', name:'击杀回能', desc:'能量回复速度再 +40%，法杖流不断档', apply(){ G.tdTal.enRegenAdd+=0.4; }},
    {ico:'💙', name:'水晶之心', desc:'能量水晶上限 +100 并回复 100 点', apply(){ G.core.maxhp+=100; G.core.hp=Math.min(G.core.maxhp,G.core.hp+100); }}
  ];
  TD_TALENTS.forEach((b,i)=>{ b.id='tdt'+i; });
  const body=$('tdPanelBody');
  const pool=[...TD_TALENTS].sort(()=>Math.random()-0.5).slice(0,3);
  body.innerHTML='<h2>✦ Boss 击破 · 选择一个天赋</h2><p class="sub">无尽模式专属：每打败一个 Boss 就选一次，天赋本局持续生效、可以叠加（同一天赋最多 2 次，叠满改给补偿）。</p><div class="buff-grid" id="tdTalentGrid"></div>';
  const grid=$('tdTalentGrid');
  const comp=[['💰','金币补偿','该天赋本局已叠满 2 次，改给 70 金币',()=>{ G.coins+=70; G.goldEarned+=70; }],
              ['💙','水晶补偿','该天赋本局已叠满 2 次，改给能量水晶回复 120 点',()=>{ G.core.hp=Math.min(G.core.maxhp,G.core.hp+120); }],
              ['❤️','生命补偿','该天赋本局已叠满 2 次，改给主角回满生命与护甲',()=>{ P.hp=P.maxhp; P.armor=P.maxar; }]];
  let ci=0;
  pool.forEach(b=>{
    const taken=(G.buffTaken&&G.buffTaken[b.id])||0;
    const btn=document.createElement('button'); btn.className='buff-card';
    if(taken>=2){
      const c=comp[ci++%comp.length];
      btn.innerHTML='<div class="bi">'+c[0]+'</div><div class="bn">'+c[1]+'</div><div class="bd">'+c[2]+'（原天赋「'+b.name+'」已满）</div>';
      btn.onclick=()=>{ c[3](); sfx.level(); showToast('Boss 天赋已满 → '+c[1]); updateTDHud(true); closeTDPanel(); };
    } else {
      btn.innerHTML='<div class="bi">'+b.ico+'</div><div class="bn">'+b.name+(taken?' · 已叠 '+taken+' 次':'')+'</div><div class="bd">'+b.desc+'</div>';
      btn.onclick=()=>{ b.apply(); G.buffTaken[b.id]=taken+1; if(b.id==='tdt7'){ tdRecalcHero(); P.armor=P.maxar; } else tdRecalcHero(); sfx.level(); showToast('获得天赋：'+b.name); updateTDHud(true); closeTDPanel(); };
    }
    grid.appendChild(btn);
  });
}
function renderMilestonePanel(){
  const body=$('tdPanelBody');
  body.innerHTML='<h2>🏆 里程碑 · 守住 '+G.waveDone+' 波！</h2><p class="sub">每 10 波一次，三选一（只在本局生效，雷电塔解锁后进老虎机奖池）：</p>'+
    '<div class="buff-grid">'+
    '<button class="buff-card" id="msThunder"><div class="bi">⚡</div><div class="bn">解锁雷电塔</div><div class="bd">新建筑进老虎机奖池，并直接送 1 座到建造背包（闪电链塔）</div></button>'+
    '<button class="buff-card" id="msDmg"><div class="bi">🗡</div><div class="bn">主角永久强化</div><div class="bd">主角伤害 +12%（本局塔防内叠加生效）</div></button>'+
    '<button class="buff-card" id="msCore"><div class="bi">💙</div><div class="bn">水晶扩容</div><div class="bd">能量水晶上限 +150 并回满增加的部分</div></button></div>';
  $('msThunder').onclick=()=>{ G.unlockedThunder=true; G.inv.thunder=(G.inv.thunder||0)+1; sfx.level(); showToast('⚡ 雷电塔已解锁，并送了 1 座到背包！'); closeTDPanel(); };
  $('msDmg').onclick=()=>{ G.mileDmg=(G.mileDmg||0)+0.12; sfx.level(); showToast('🗡 主角伤害 +12%'); closeTDPanel(); };
  $('msCore').onclick=()=>{ G.core.maxhp+=150; G.core.hp+=150; sfx.level(); showToast('💙 能量水晶上限 +150'); updateTDHud(true); closeTDPanel(); };
}
function closeTDPanel(){
  /* 老虎机转动中不许关面板：以前关掉会清掉计时器，60 金扣了、奖没出，账就对不上。
     现在必须等它停稳出奖才放行，扣费和出奖永远成对出现 */
  if(tdSpin.busy){ showToast('老虎机还在转，等它停下出奖再走'); return; }
  $('tdPanel').classList.remove('on');
  if(G&&G.td&&G.state==='play') paused=false;
}
function tdInvTotal(){ let n=0; Object.keys(G.inv).forEach(k=>n+=G.inv[k]); return n; }
const SLOT_CATS=[['build','防御建筑',46],['gear','主角装备',34],['skill','主角技能',20]];
function tdSlotDef(cat,id){ return cat==='build'?TD_DEFS[id]:(cat==='gear'?TD_GEAR[id]:TD_SKILLS[id]); }
function tdSlotPool(cat,rar){
  if(cat==='build') return Object.keys(TD_DEFS).filter(k=>TD_DEFS[k].rar===rar&&(!TD_DEFS[k].locked||(G&&G.unlockedThunder)));
  if(cat==='gear') return Object.keys(TD_GEAR).filter(k=>TD_GEAR[k].rar===rar&&(G.gear[k]||0)<3);
  return Object.keys(TD_SKILLS).filter(k=>TD_SKILLS[k].rar===rar&&(G.skills[k]||0)<3);
}
function tdSlotRoll(){
  const roll=Math.random();
  let rar=roll<0.62?0:(roll<0.90?1:2);
  /* 保底：连摇 5 次必稀有、连摇 10 次必史诗 */
  if(G&&G.slotEpic>=9) rar=2;
  else if(G&&G.slotRare>=4) rar=Math.max(rar,1);
  /* 按类别权重随机排序，依次找有货的池子；都没有就降稀有度再找，最后返金币 */
  {
    const order=[];
    const pool=SLOT_CATS.slice();
    while(pool.length){ let tot=0; pool.forEach(c=>tot+=c[2]); let r=rnd(0,tot), idx=0; for(let i=0;i<pool.length;i++){ r-=pool[i][2]; if(r<=0){ idx=i; break; } } order.push(pool.splice(idx,1)[0]); }
    for(const c of order){ const p=tdSlotPool(c[0],rar); if(p.length) return {cat:c[0], id:pick(p), rar}; }
  }
  for(let r2=rar;r2>=0;r2--) for(const c of SLOT_CATS){ const p=tdSlotPool(c[0],r2); if(p.length) return {cat:c[0], id:pick(p), rar:r2}; }
  for(let r2=2;r2>=0;r2--){ const p=tdSlotPool('build',r2); if(p.length) return {cat:'build', id:pick(p), rar:r2}; }
  return {cat:'gold', id:null, rar};
}
function renderSlotPanel(){
  const body=$('tdPanelBody');
  const poolTxt=[0,1,2].map(r=>{
    const names=Object.keys(TD_DEFS).filter(k=>TD_DEFS[k].rar===r&&(!TD_DEFS[k].locked||G.unlockedThunder)).map(k=>TD_DEFS[k].name)
      .concat(Object.keys(TD_GEAR).filter(k=>TD_GEAR[k].rar===r).map(k=>TD_GEAR[k].name))
      .concat(Object.keys(TD_SKILLS).filter(k=>TD_SKILLS[k].rar===r).map(k=>TD_SKILLS[k].name));
    return '<b style="color:'+TD_RARCOL[r]+'">'+TD_RAR[r]+' '+[62,28,10][r]+'%</b>：'+names.join('、');
  }).join('<br>');
  const ownedHtml=tdOwnedList(TD_GEAR,G.gear)+tdOwnedList(TD_SKILLS,G.skills);
  body.innerHTML='<h2>🎰 命运轮盘 <img class="ico-lg" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGEAAABhCAYAAADGBs+jAAA770lEQVR4nO29d7Ql11Xn/zmhqm5+OXQOUrdaaklWsKJlyREwNg4zxhjsGYPJQ/IMswZ+Nh5gMPb6MTBmDAzBzAAeDNiAo3CSjG1ZyZas0FIntTp3v9Av33dTVZ1z9u+Put2SGXeQ3LPW7w/tXr3e6751656799l7f3c4u+AFeoFeoBfoBXqBXqAX6AV6htTZXti8+WbUWV8FpRTeO5zLznEbASCKEpTS51yISCDP0wu4VwkhsDJ8SNK0p4JXuGaKX3YQpHh/kOLyAHgADQQmLt2K7Tae07pCEJzrXdC61DkYJqI4cuSB7/iaPdublOK8CwSFiJxZyHe+jwH0BXzZcN57aa1ZWv+UpD7DhMAv31yRGxDSlYTLroHxSYeOPGghQ6FSRbkuBBs4sCvnFz47y7ceOMz45i3EbkCBOu+6lPIXsC7Tv/bs9zrXhj6rEC4Gaa0JwV+kexlC8Kw8tQSniv+7bJvhdR8SUAlMtSGE4m8HqCgIChoaMsdNKSy9uw0o1Fggn+5iiS/aus4lpPPR/yUhSH9x4aLcTWuD8xmLE4fkmomEb/23SWg6GJqCOw1EGSRAyKEEpIAz4FzxbwWU4cB+A5uq7Fx7lH2LWirXjTK5fMk59uj513UxNtn/FSFobS+6BgiBRj1my9QqlHowswKHBYYcGGDYQFyC3EHbU/iGCLIcMgr/cI9Hl5s89vsRu4/GvOWbPVZ6R6TWXa+0ei6sUBdXyy/KXc6Qumi7Q+QZAXjVgy0zUqr3+E8/MAAmoJ1ADmEGWAYGygXDRaCsoJKAjmG8Dpdvh01bYULBLERXlrjmlxTbep75PXM41XuW3T/3X6UurgDgImqCUoWTC6FwZOdCCue/17M0QEA0nLp/mTe+Arb6FNIBwg4FZdALwICCrA1xBLEBFNgSDAhEFVh7A0TXwOj/JFQPQz3ACeHfSoe7GmWo5uLbqfImFbQQtC8QlgIJAS8BlKBEY11VyUUUAFw0ITwjAOC7FMC/vBcgChCuv6TG8OYWzANrYljtwQ2XwoHjsCeFtQFMBts3Qv12yCah8w8w9TlwnwdrCt9BBHt6/NBvwW/8WM5TT+wHTMF1FMOJhSxHG0fmhEgJSmAVGFpXl/JNDZrTOfGxyef/RZ9F36UQClx+MdXz2QIA8KRoUSgUWzeXSJMWSw+uUBuExu3DsGYrzM7AlCts/2QEvWXQj0PSg6WVgr82QKIgVtBsghSgIXFFQPE7P72dciPhijWwbn0CvYAJOa4niMlwKERnfGFPh/f92RSrq8LE+iFMSL7r73xWIRTI5juhm35ARLFLjbGA9H9+ZxIJeF/cK4hDEBCFUkJQDlEeiXPBinICyoqQWUVQ2BElEhYoTQmyuMr+DsRBs/YSS9i3hN/3z0RlBxssjAF5IHyuhR7dDcN7IWhYpNCAcQvHhcV7AsPjxde4oux5AvjlH9vHnr+I6Dyds+11DRirw0iA8jpINGQ9MBFXjgg/8aIR9i5WuO1d+2Xylg2o6ZoSSfDenZNfZ6Ozvrp+/XXPsu/PZugz9t4YSxSVzvkBAHneIwRPCMJCvk+y+YzTUex3puK1aKjEpsuGePrBWf77vy1z/WjKtg2Kk63Al7/oue5axcZh2LTdYHbEEOUQa/ABoqj/DQ10Bbo9WAFyoAF+SbjznwJ3PSX88VfA31OHXgsaBqIxqK2H7iqYNRDvgN4hyGdg9QRadwk+4uRshV/4VotP/26LiU2XKesSQjg7v6amdn3Hb3vW7SsS0FojUjjH0/R87H06Oie6ExM8TGyuk9+9SBkhVpaRkmZwwLB5GOpDEGEZ2hTTijV79xo+9uA0AC+5yXPtNqDlyeYVa2uK6oCwouFkE8b29yhvi8EYKGVQMxDbQhi9FLIEyDl5v+PQcSFuGD78eWHTZZbbxjVMVGDhNEcMpMsgOaz511B+I+gl6HwD9v8stAvYu+5VnvG7BEgIAz1hIVEFf55h2IXw66xXrFt3TV8QZ4ecF6oJhw8/IKclOY5h6j4D6zTYSZAOiAPb361SgbwD0xFMKI4+avm+n13kZ36gQpR3efsrLI21ChLDNx92fPwjgiLn1S9NSCVFYoVrQakcIbnQyQOp1ygViGLNYOQYGbVUG3Drux1vvj7hDdcKr319Dl0Dm2OoDUHWhFKZfN3fIMkdBWCghV38PTjxt9A8DEqx8s0GX7wv5X2HMw4fixiob1JaDCL/J2ufsyacphD888L+QTytjYdk/r45JjfDyaevAGJIj8LeNkx7UMf68NtCdRzG3gD5XtCzMHkKpnMGFx17H4nZtN1xQhQ33jLEi9PCrtx4s2bnGk2pEjM/l7LSsmSpYIeFgWqGVrDSVaReoTRYEwjGcPdXcjoWnIIfe3OP5f0attTgaApLHcBAfR1kKSEyGC0ggtJlnNmBLY1DtgDZCkO3dHnL26qE3/S8s6QJJwWjLSIXzq8LQkfPRxCt0RPCQhOAd64pw2MzgAKfFVgPwCqoVSANUN1QQMgwBO1D4AVGYOB6Bcvwq6+O+MQ+4fP3pEyvTVg3lnLdJT2qExpszNF7Hd0eJBFsv8IyPK5AayYwRQ4JhwSYWTAsRcKTRwIjkWbzkPAnuwOvqZgCXWGgbiD2gMeaCB9cASREiKJhqEyAWoD5NuQa4hoV1aFxfJV8cEFMc1I9F36dQwjfnpB6roJoywr1POObfzXG9dvbhCcXoQl6YwwlgZKBS7ZC9P1Qfik+fiVaG1RYAPs+4D5YnYZyCjM9fvZTQ/zsCc9r71jlLxZzfuo1MVs3xQxWDSxlXP+KEnMzOW0XsX9GaB5KqWlPvZaTWIUtC6tZxFf2Ztx9X+C//LTho19WNNue66+Eu3+3zavelID1sLcL22IY2IEJVYzqAh50D+TroKdgaBQqLcKggpqnKl3mZqDcalFqgPcFvy5EI55TnPBcBBGPlfmDtZrrN+X4BzqYqxOwDmIHvtilzJ2AwScJ8eUoWyN4UHY9avj3UaduL/yFVeACfGYGBmPe9vaIe77uuHxjxv/+hPDnX8nYuRb+6F2esRFLVQK14Dl2HBYdPPw4fPWAMNsyPHYs5+oxxZtfWWHzhPB3B3OuebrET31f4MR0zkfen3HpixXbtwuj5SOwcAwO3QojVfARjF4FbgwW5sA4WJnm79/h2X4z3P9AAian23bEO+ekUs8QExH2DintoucrhG/38qfpfM66Wz8l0088DYfgza0hONVGPwlMAWMeBgx4D1rB6Ag0D6AX/44Q347Sm1GiUO4xWD0JbaDdg/X1IhoeUehPtTl4WOFvMbzkOuHKyxRJOfDRuwQljhDBXz4Kt2+O+OEXWd70cs3rvrdKqWJQWljTgL/99Ar//ROebkuIs4ReDquLjpe+Xjg0K+y6LyGKWqzbohldX8HMKMQFZMMCJbvE0sFTPHVvl/apwFwZ9t8Nr3gx/OYUyGLGyu5lVjo9CFCfWBW2lqgdWXtWEPScI+Yi0RXOFDL+JUXNAaWVlYCDf85hVaEuiWEqFPB/0cPWOsQ1oARVAbWC9ncDrwDjIf0DSFJIYjiVw8QIzHXpfW2VrlMcmA/sPWp4MhWShubajYGX31hm3+MZD00ZHjuY8apLhnnRdaskAw4mMihZ0A6M4eZtGt3zTM9GJLHwgT9v8ktvr3DweIcKMLZdYaMYSYTDe7o0W110O2DHF9A9zcmZlF5HUR/XTEaBiVHh0QMpsRRZ9P/1of+Huz51P8dciycPPkbnqRbVan5Wnp6jvHnTOV4uokCRQGvwsGjp0Vno0jkVkDygNYRg8Xdq6GXw2p2w/xBMZYXn3Kwg6gIadAmiOtghKF0Fugyr83DyXpAeROth/0m6Tc2+RyzHVMY7/odDe0FHEamHehKQOvz8ywzveVcEvg5jAk+nMO9gggLzRxUkW8Q3S9iqYX4lZ3ikzEOPVnnnfz7J926K+M+/DEdXPXEIxJEitlAdSMh9Tu40CyehnTm6ocH0Uysc7wIS8U/fzHnRy34AW9rG5su38OIdl5KMNrj1rbeTSMLoxCZO7N37HRl6DiHcgtb/58s+5OhNK+JKGbWGoFYVe/75KGRCdaJBo1Th934q4u3vOc5d74FBDSMJbNiRwHVr4KkOVD1s3wxRFeIUVAzBgtpWBNG774R2C3qe+WnFo/e22LQzRkWa3/5Ij1KjxtaK8ObXpyyesgxIzGt/o8tdH07YNNJi6hHD6GBCvKMCgynUIxiowND3wcoXYM+JM0n83gIoDcn3jvPQn6S8+9ebvPFtljXDZQYHI9KVJugKLhd6NqB6hlKkaVRzavT4+BeFjzzhme3Af/iRn+bnf+4nOHp4gQ1rhzANuPszd/Ezf/Be/JKcld/nqDE/k/MQCYAi4GDbjBy+6/iZ67auX8e73vYOtmzcSroS6KwsMr/wD2gL9+3SvGwT2DiwQVuoJjjdxHaqcLgNtQjKK6DrRaRbb0Ho0TswTdaydDLP7GxgsQUDy46xQcvhFdhickbWCdNHHZqEfadSvvTf17Jp41H8KVh7Rww2hrJApQYqBZMApyAqQ4XCbqwWII0ycLLLuNV8/y2WLz9k6S212dKo0V7Iqaxr45cDrTDIamuR2MAdt9SY6Vmm4jF2rouQpS7TxxZZmF1gZGOJY0ePE2ZSZhZ6RE44F5Q5qyZs2XLzmcL1kcMPSKgLKoPGSJX/8O/fTZx51g+vYfPYAEoHpuZWmFxfo4rjg3/+q7womufy8TKdtMmRffBTPzfIgb1NBlyg0ojotXJ0BO15CA6qDegEiEpQLkGrB90MeotwzcsH+Mjf9lCx5/AxxeVrB1i32bN/oc3hUzGrTcWf/vEqq5+JKZci7JsS8BriUfBdyFagHEOSgO9BnoHLinTGqVB0ZHSA9WUYg9/4kYxf/sUKbrHH0JgiENC5hlJgz6Nl6sOaj31e8acPGLZtexE3X3s5//Hd7+TE/DwrM02e2HWIRx9/nFS6bF17Cb/x4d8l752d32fVhF6yIGbtEiuzXWxFmJy4lptvehm7du3ipg1XUh+rsHF0lKgWc/ipgxw69FX2PHoMpRf56Cem+b2/gMf2KPKVKg+cbLPvvSnXXp7wmlcKKy1PVE8gEerjBqtApx6dKTJneexwBlq4bFuNbneZk4cc3WqD//g3c9z/vkluekmH7kKX8SeE932kzSngT8cq1G/JYW25qK7FDmQOlECpCoQC6pa3wpofKq5Z/iM4eqgI0kYtMt1DrYtYbUV88/FVevOwY72iPip0WpZ/3Ku4+75BHp7OuG3Li/nIh97C2hdfyiO7DvDe9/4hiYlodVexNjA6UqanS2S9DHeeHoCzp7Iriyw9uEAvBTz89V/9D264/BKe2DfDeD3mi5+9hw98+QNs3TZBc2mZ5Zkj7Ly0ytDajAhIuyCrntu2lOiuHeSbn6sRvOJzX58iTiqgFI0xRSWO0Rqkl9NNBY3lwHGYfrzN/G1dBsqaQMaIgasxNBLH1JOrlAeEdRsqdOIUMlvYFdeBUoDMFXUDT6FWzhRdGEaDt3h1OwEhyv64gMoBiBLUwS681HG8V+GP/yliuplzxzbFSjAcOB6xf7HEbddcxZsuHyORhLWXr2XT1o1MPXGKchlWlhb7RSjNUrdHu5tzyeToeYvIZxWC7xUw7Afe+Xr+/L3vZXTjNiDh+uvr/NWHv8ThxSaOUWYOt2mtzpG6DgvLQuYdcaRZXVa88uWeI1NNuCvmD38fVrOYJ741yBc/3aYkJbKTQlxJSSolYqcYGFPEtsM7f6jC+AcmaO7p8chX5vjAJ3N++vvrPDo3AFM5D/9BCWO6rL0RWllRDePUKjgNh9qwcStUR4EGRKuQLRdFHF9oh2l/EmN7kM3B+hgQUF2oBFiGX3ur444P5jQ78OARzbbLthGvJnz1E7/Flpe8BGhzYt80/+Vdv8PQplEky8hciiopdGx4as8hrrj6atq9Jp3O8nm7Yc4uhH4K1uYlAoPMHloh0ZZKI+KtP3gbJr4Dq3+K9/zaezl8LHBk1yJf/sa+M+/f+W7N+78X/tVt8NYfyThwT8bU43D1K6F1fZUtkyvsuFogAnQHlC9QUg7oJrQsj+9ZpJlp3v8T6xkvB/hqxvHpRSbXCsmworamQvEGDwdg/2cVl92aQn2puIcZgpovqmo+gqQCeQ/mP1owfbUH5QpEXb727sBT7Zj9H8v4m8MR1cG1/OibXsZ7f+GHOTWfMXdymXbL8ks/8iuMbRhmcKhKMpTgXYoLGbkL2NggATriuO22W7n/G9/EtivfVgp4TkKIQ7+9TyseeGgP+x49yPr1G3jbj70SkgbgmTk4S6etqMXDfN9tr0b4IsutZVrNLqu9nGTEEA9a7jsgrI8cV74sMLTJwF1tzHCRFeh2gNjRbYJLUlwKHQ2+ssq3jkXsiIVr3t6ATGh/8yjZiiJScPRYYP1aDSg0BkqOyY0e6rD3705x+S0Wqi14yVUQlkHl0JsvBNHIitTDaBl6ZWjntBvwnr/NCBiGhjfy4mu3smnTWuJKwo6XX8b2lQ55r8XM3HFmF6cZHKhQLpdZzTqUjMXYCO8yjNEsrTT58tfuZ2pmhp1rN59bApwDHY1fVpNT+9u84Qd+gB96y1s5svcASWSxpowXw5U7N/PKV9wKtVIBL0n4m//9IVqnlpk6McWf/cMXmJ16BspOAm+5SvP93xdx9Q5DYziiHEUQO/Km5qn9KbMnAlQsn/+YMHmV44abS1xa0YwM9WiFQKetaC73GOjFZAiztsRtv90CAo//eoJNU9IWVEZgclNMfawCVzbADoLtgWvCfBdqNZa/vsCd9zh+9C8dFeDn3nY9W9e9hp3XbOam225E1wbpKc/v/Nb/JO91iRPF3MwC1jo8gqBwzmOtxnlBvCIyCo/niX0HaXdbrBue4MortvN7H/0TfOfs/D572qLfPWdRSK4pVRIioyGJ8N02ew8c5Gv3PMIv/uK/peccCytLvGjLTax96RjWKH7yJ36OXmeZLF3i+L57GRkPJJHwund8iPkVhyHHu5yMfs8uhhIxv/LGmP/6ZwugI4g6oAxP39PFEfPIAxm3vjJm/Us17ZmUztGMW4YCv/ZTCX/1Cc1//X1oHSq0665POGKabLqsSaczhRnQDA5k5FXLI9OGenI1T3SH+cNfuYIQR2zfsJ2hjeNkifDbH/ws1SHFwtwi7aV5sAbVg5AIyCAqNEE0xlhCEKwBIYCJ0HnOdVdsI8fTa+e0Wl0ia/DniBTO7hP6Hl3QiAo02116zRZJo0Y1MogVRsaqfPxTnyXGomzgx3/hx/ss1dSJgC77d+9jdmWAJ6ZWmV1YZLozgnPzfLu3UoCmaoShmoZBC6OqSINGpcK8GcdgrumsZNCEagVOzfYYbsFtN6T8xn9NkEWojUP3EHzvvwpURyBtwonDgcUp+LVPwUlxHDi8wg+/OuY//fq/Y83G9SwsLTOy/VJm9x1jav4Us1OHyKdznGTEKiLRCucCyiocq0U/khSd39YWKMyhEe8xWhGbBJd1sCpG2YA2z7PQv+byikzv7fLa172OH37zv+GBb9zPdTu28uUHv8UNO65mubvEyMAQ2ioio/EZ5DqgvFAdrDB1fJFrr93G5ks2YSVi2xWXQBzRW2gyPztPkIzJoQHSrMns/Al+/bf/jL/7zGf/j5WVLPz4DQkf+uQ6WG5COkBz1zyhajh51PHxvwz85scifugX2uTfyLn2emE61/zK7YYyOZ3JEahq5roTPLLrVlaTNYwODRGbnFtecjW7Dsxy9Y3beN/v/SmxrbDSXGB8sEpIhWACuQuIofA7PpBEEUECCovg8SFgjSXPHUYUykNc1visxWxnlY9/5nNoExG8p19dunAhTFxVkdknurzhTa/jda9+MyeOH2Hb5i08sOcRBs0AuWuzdmINWgFG+u0vFfLQRoKgVcz6zevRCkZGRtl5+SWUSmW8z1hqdvDeU44ipNXFGoVu1Fmda2GU5/DT03z2ri+xMH+cyDT51JceZnZphSLXYPrapgBLow5Z5shT8JTQpTplP8lbXjlMYjP+5M77AXjVDS/jzW99Bz/5Ey/l4NMzHD98nBNTs9z/2JMY0SAULStaoyQQvCAiaKMQXSPkLazVGKuJxODzgCcQGY1JLD1psdLr8NATe3lq324SiZFYUx6oU/ajCi3MnNz3HXl9VnN0JlEdNC7LODBzmA9//M/YsXEbN15zO94FxGoMgmiN844Q2gTx/R4kx8mpk/S6KcePn2Lm+Ayp82zcMEGt2sBGmmi4QifvUY/L+NUAUUKbnNAYYHT7JYRGnUN7F7hsyxrGhpdopnPMzs+Q9ZaJKMCp65RISjHrBsfYeenV7Ng5xnUvupapkyf5hzu/CCh2bL6WG269nqefOMKJg1t44N6nePi+x2lKmzjRKKtAPHnIMRiMMgQ8aJCgUXSxWhGCLqJuLRiv8Srn+OIyh44cJC7B8twiJ6amqZYqXL5xK0eXjtKdW0WPrDlnrHBWTZjcWZWZ3R1e94bX8D23vIa55gkQRxzXyLMcZSKGKwMEJUgopKmsIvhAABIboW3RnedFiKIEHzxJpULay+l2epgkoprU2HnZpbz49hcV/Z+6cEatlSbN1RQTQEUgkaG5uEyz1abTcXhR5CKUjKa72uPaa7ZQrcQsNrtMTy1ycN8MbbfIwuxBPvh7H+TVN13HFddfzYkjLeJKTMgDPd9FofFBsMqgMLjgCEah+z3AJgg60mgUWR6KmENZUtelZAJP7Hmch5/cRySGl1yzjVq1hOsIpXqFux9+lPZqzujEDgXPo9tC9V9ydoW2W2SoMoYTh7iUwYEB0m5GoGAGgBOFcoE8BKLEok1hNnzmUZHBGF04tDzDRlBtlFAGbOR54uCTPLT7EXzXgROsJPzoj7+RtesnKExPkdGdGB0AAuI1SinyzONdYUJOnFzmxIl5unPz7D58kL2HDlO1mlPzy0Rxlbme5elDS0RGkXUDKFAqggAKDwIBQekitY0HayO8d2RpTqBoY0olZf7UAp/74l0FAyPFQL3Gi3dsp2oVnXZK2cYMVCuoSKHM+Rvfz5HKLmFp8oV/vI/7736c3/3V/8xip8MTx06yeWIdI/UaeZphVAnRiigyePFE2qBEk3tHHEdoC0obcAqrDS4EFEXnggmKEBxWaWqlMrpkMEohJmH3oZPkTx7m6JFjXLp1K2u2TFBKYhr1KjYyYISoVCIiAMKaDQPc+cm/Z++uIySRwkaGNuAlJTFVVABBYSUmFwemQDMaQ0REMJrgc7QykHqMVYjz6Mjw9NGDeJcx0oj40t1fJTaaK9YNUbKWJ6fm6HW7rBmqgFMEJ5QiizUCuigBKHXugv/ZIepKQzXGV0QPJswfa/I/Pv/X5O2MSmWAS9dNMDRUwrkEl2Z4ZRGvQClCHkispZ1lRDYqWtuVEFuNCw6UQgJoXSwuhEBkDLlzROUIlzniJHDgqX2sLLU4duwozXYHu/dplNfYsmV0Yoz1k6OsXT/K8HANbMzTB2dYXJ6nUinR6aySBksc26LrQRQo6bt0j+5DYkeOiBCUJkjfF7hiIwkBVE67G/j6g/ehjGKolrB5chDrYSAWKhVFEHAitHrC5uFhul1HSdszTcxoEPFnLQefUwhlM0S5MqzIYL73sOy5dxeVJEbbiPc/8A2iuGhw2jK5kx9+y7/mkh1b6aYpSjxpO2csrtPxPYwx1OIKqctQShcLU4CHYAClybzH6AifCUYZ8rxHu9UjSizr1q7HGAHXoVQp0211ObiwwLHDBhUlGFOlUoHpmSVmji8zMDhEEkp4LWR5Th4iQhwhWFAKIzHOpGRkxGoQQgcfHAJ4lVMqG6ZPLnPX/V/E2MB4bZAdowPkIeCCZ0QpotijlMK4ft+pNqyfXMela9cTx1XmFmbI0eTBg4qI4/LzPTho+j5SgfLcdOslvP36Gzi6lDKzvMLhEyc4vjTHnsNP8t7/90kAVGy5cttOfv6d78BFmmqlinfCaq9HJUlwziNaoZVCtEDQaFMEg2CREMiCJzYGqw0+OJJygraervOcOD6HBM/6ofWsHR7myMIpRsbrzC8uAD3qYw2uuvFSPvpXn2PN0CTee6QiGCK0tvR6ObZmUS6iZBSZa4MKBFG4bJ6ZpSbO95g7fhKX9wge2mGZHcMW8DgX0HEMWJwP1LRGFAQfGKmV6WYpmQugLZkUyQ1t9Tm14JxCeHZ5E4HQTmmlgYX5FRZaK3SDI5ak3xcklC3E1tBdXeBLX/sCeVRmpDbOjs2XUBuo4/MIrRRBK5QEtDW4ABiFeIXSxRHaqMgBoFFoY3F5QFAsLq2w67FdvO1tb+GBrz+IX51AD9Xptns4DyEotI+RXLH7sV2M3zSElBQhhOJzEbRovBPEOZwLBAU20jx15ChPPn4f7bYj4NnYiNk+XCcQUMYg4nBOiKIIlzu0taA1xpj+UWOFNxrBkqMQH4qDLUrO0xR/Xk34dlpcajI2WMa7ESbVOE88/RRbR0c4MTdHZBVXrmvQyjWnVuf45Ge+RBTDhsmNZNdcz6VXXEa9NoCOYsrVOpWkVJz1zh3BBYwtzjlrVXRwGDEYXXSFo/NCIDpmudPl1muv4tff+wHGqhP89Lt+nNmpBXKdY0sR+3btZmrmKG/5nlcz223R7QYiImJrMBRnRVzuWE57rHZWcdKkYiJYXSBymuGqJRLLpuEqodtDxRrnPWIMPhgSGxNrhwsOaxRJVAR5IgX4yLIUXEZQCq8cgYBcQFf2eYTQPwyiNT4XarU6Az1NJDmNepVOy5MTQ/BYhOEoozEYc9m6OjYYds3O89HPfBI+8+13/cHXvp5Lt25lYt0aVpxGiSG2CpPHNBplqtUKyhiCUhgdE8WKgcEar331q/jN3/0QN199IyONYZys0qFDFCzlyKAixeEjx2lcfzXjlTEy5ZibmUUnNbpamDNt1tWGuO+erzA3O4u1UDGG8VqNq9eUaGUpjSTBB0eui/gnMRqlDV5ybKyJVUKzFRiMDVaH4iSF1ViryZ0nCx5F/5BNH4B8l0Loi0IrJAjBBxDNatex0suoJWV0DMpBraxJIoMoxWKrQ5JUGKsYgtTodh3OO1zwGIG9e57g0d2PMb28wPjgJIOVQW684Wqu3X4dw7Uy1bE6K502Pgi9Vg/XCxgNAwNldu7cTp5CJUoIIdDreHRkcbkjVprx6giNRgWtY/JOG1WPKZUNUyeOM73rJOvXraceeVQ9ZrQSM1yvYSSQuy5Ga5RR4OWMuYziCG0NZW+YqFq8aLJeirYapXX/lFtRk/IhEEQQpYrTSM/ayBdBCBqxmnI1ZoSEAVsnzzsstVPiKCKVnKBUP6uo2TjeoBZZ1q2psdjuYZ3Qdpq2V6x2WnTyJp2VLqHnOHzkCBB4dM+3gL+gUqvyittvQ5mEjes2cuuLr0dHlpIu43xOzVdYDh6MITIR5Dld5dB5mWq1DmWYmZ7n+IkZJCh62SInFo6xcGqOCtA88jSjtRIjQ1UascdKGx8gLiXMt1KsDzTKMcudFK0USinSPKekLWN1w/xqICB4NEJRohZRqFjhuq7IrmqFVwGPYPV3Eax920XakOcZ3gUgIrYxpXqdAdFUSxGpCOPDFV68ZZRGuc6TR44iwZBFhmEFoZNRqSlktUcjKSNxFRd6rBmts6FeJsuL1vPlnsN5wxe+8MXCaQN/1F/D1k1b2XbZdq7ZcSUbNm7DC/RyIR6qIC5Dgqc2XIZY02v3KHWWWV5p8s39j7OhXuWqRpXhuuB7bWxV6HlN5jU2FixCzVhaCWjnqVVjToUOtTjmxVsmOL64iHdCmnkCBtFFRS8E1R8CAiiNhMIMKVH9ASeCumjmiNPBS9Fd7EMoUrgiJJHBGPAu0EpTbMkwMFBGS7G7vIMs7dHziiyAW87xKke6Dq0zdOqRNCcpJdiQk3Y9a2slVp2j5zziYbhRZ81gmXoiDNYSqgmEkNPrNsl7y3iX0Vr16JKwe9ce9h7Yz/a1k6zbNAn7H2d0oERVQafXJTIJvVzIs0BkIMJgIgPW0FnsMFy2TA6UaKZlrDXkISWSgNUKtCHrn+MLeSjq46fPmet+YYfi96ACouSc8cEFCCEQgvQ9vybPM3ohR3RMUB7lNd2ilx0vChccrVbO4IBClKbnPFknIziIrMJqqEcxW64cZmBiksxA3M25YtsIC6sdFuZaRFFEXhdG2ynD9SEy52i3M0qNKp96bDfs2s/X7n6AJElod7vE9TImL2CmEkOtUmVsZIhN45OMj66jXi0DYLxHYo2Ny0gQGrGlVK+wkrYYHhhCSU6qAkFZtIbJ0RKrvRadzLPY7uKAJDbFpAbx5EFoJBqtihSMVhqri4k3QqBvmcErRHPeowRnFYJzOd4X2L24uZB5j5X+OCHlKWlDZDWCkPZTvLGJUdIhoPEIKCESDUYIJscIdEOLNHPEJjBejxio1tg0XGGhHTg2u8D2NeNI5Jlv9khKgYlxg9mriOMyL3vprayu5PRcho0ihID3jljHRIlFnGOyUQUNmQmFmTDF51NM4UEJuKxDI9ZE2hUTGKzh0dwRpMxS6sBGhJwC94tBqTLa93CiyAMYpQkq9KcPAErhvBACaMOZ06ohOLKs+/yEEIL0D4k7lFJFyTkI6GfMYNCCpnBeTmkIAeccHjAKPMWXd3hEFMZYnAQirYvObS94F3CZw2cZ4oVyDOsma7TabTpdhdcQ+UAwkIfC2TUGhvCtVSrVEqXYopSiXqpTKpU49PShAiCgMbq/2H7AVo0NSmlycRgFo40StcQTGSFoTSPWGOXR/U6T2BoIEcp2EXqFJriAhGLcgjlznluhAVEBkYDSBb/O3gJ8gUIoBOHR2qIAl3ty8RgJiBiCKnaDMgaUIfOe4ArfcBonayxeAhpd1KxzsBi0N4QIfKZIHWQCWkXgM2IsOs8ZiBKykqPmhKFSgkajg+O6zVt5xY23c98jT9LtLOFMIAPWNoZpDA6xMD1DXNLExqJ0BCFgrcYaSyvNGS7HxHHMmnqZeuTwqaatHVNNTzXRTNQtJs8pR4ZeL0eRF3kiozCRIYoC2jiCEpwUBctiU2q8BAqboTkzr+QCnMJ58VMIvkjFesiDKjAZzyAAo0EjqKBwAXIRRAWCUohyoIRcB0SgYkuIcYhzlEKMF9B4VFB4ArmCoA0ZwrJLaYvDlC1xyZIkivJQnTtuvY6x9eMMTDbw1QjKCXG1zNDYAEnJUq2WCD4gRhGUxhpDnge0eNYNRtxw2TjNbpdMaajEULYEbXFiaaUBp2MEQ6QjxJ1OdwcwQtrJivEYpqg9BAEVFCoUOSS89Kc1FBMMgoDS5x9GdWGjdlThoIW+j1D9mR9KFfl3wKuiICISijO8p6+h8CkBIfcZul/rDgQkKDyKoASFQYtFqyKlLEGRtgORTorEsxNCGsgEUhcQVeSYlLYodDH0SzSiir8KjVLgRYhjTSXRxErRa2U0V3LEC3kaCM5jCMRWWOrkLDQzRBtCrMkicHjiSKO9gC3sfRwrlDzDG601WoSgAkVdsd/JLad58LyF8CwJikKkcFLFCR3QolG2nwUFnAdEyJxDlCo0xffjSaUISqEtBKXx4lHKk+MJ8oxQAg4JDud936ZKoeJaYZQhxtLtOnKkuJ+y/flDtvjMSBF04c9E9V2YKnqF6+WIKNK0fJd6vfgdCj/jclAuZbBiiFSg5VIWV3ocnW9Si8t4IFfgEQy6sOH9fyMU8NVYfH9Cj4ghBNV3oefXhAtO4BVaFk7L5DRvieOocHZBEFNEj9IfJlJsl36GS4quNSUKQSHa4AMgpwcQ6uKPTvAonAheKwi6XwQSvAguCMF7FOZMA4lSqjDOvtCA0EdzSMDoCGMK8GAjgwmKqrKUgqBCYQqVsSjb4+bLxqgaQ5b2EB2QTChVNK1VRccL2grOZ2fuL1iCCErpflqnQEQ++P6Go8gyn2cK3Tk04dl6JLi8aDQo8K8GbdDKYK1Ca4VzgvLgvC+qZyKI6H5KV/dTyYpcCRIUgkedNl39tK8mYCSjaOjXWIpOCOkjsCAapYsdqLTqz40oTIOYArlJUTQrGKOkMEv9inmQQLUeE8eaTDyhP7tjNc948HATGzRpOyPDExG4bOMgBIdSnszlhEwRHBiKEm4xkEoRxJBLsUdVMHgpagx4EH3+esIF+YTTMzNC6L9DFc4XUVitURQOSVRRh1CnoYGSPpYNaBTS9y3qNKc0QCh8vRTXihaU6b9VVB+FqAJpSmFxi+arZwymqH6sKgVkJhTXFNaz+OygpT+7SjAaXPCID4WGiMHlnpbk5CYQaUOv47Da0k4dTkAZCHhECz5IP1B+5p7F8gtI7PFIBDhQsSEEd05BnFUI1sbEcZk4Lhe1175V0WKKMqGyKC0kcYxWmlxylALnA04XOyDowiGji4BHtCKogDcBgiKIImiNozBjqSh6XuFEUU0sSaxBpLDFWmHoz08Ngugiu1tsiL5gVNGFoXShXSr04wQDoHApiDeUKhaP0Ek9XafwPuOm7ZN0uhk+D1hsAT8lkPYCaYBOTzCJQnxhegOKUMAfUH3HjaJUsqyuOh6690ixk0518NW2GHP2A+Vn9QlaP3ugbMABTnKCCuhgMVhya7GJRWlFu0tR0pMirStB0DpCioERBOUI/YF2gkZMYVaK3v1CaxINwWi0DYQ8YCJ1BplZIFOcweBK6KcHFKcVKZhCK4odWuQ6z+iMBucLbUtMUYR3QdHstEiMIShHtxcxNGwRK5jgUSGcMa0oKWYZWfo18qI6GMQj5OgAvhvInOfml9/B9Td+D3tOPMLff/LviVstdGn8uWvCs6nfJYh3OT4ElBVMVOzeyBbIRNxpsxLQuoCrSHGAWkSK11SBr4tIUvd5H54RgtVUShrnimEgogvmBYriiCAE9YyTBwrm9H2fEVW01/SFE57lM4ruB8GHYn0m0mRo5jKHKM3oYBWjFV4Lrv8+CfQdr+q36fRrDacF7fsmMzicKyp2Dz9xlF57lS1btnLDjqshg9yea5T1BaKjpKZprsC3nniKyZvWEJdLKGMwRCRYStbgMgce8ixHTFTk1OW0NTB4CRjR6FD4DO2LjLzn9OBFhRePDhHiFBIrdGoKJBWemTbsfSjawfp2mD4cPp08E4q0ggLEF5UvZYoEg7aa1ZbHqAjygMPR7QXsQEzIDOJ6kCl8JASxeDFFY9jpSXShD3SUQkv/P3wguMCeJw/xc+/6d1Qnx9h94CS77rqHyoDqN5edG6ZekCYszSyxbmKcA0ccAxOXUK1V6eYBbERcKQ6JpEHoSaCbBpQpciv0czeBokXE04+eUf2qVGEqig4YQVmNKgec9gTnKTZeUURBKUQVPT70g6DTgZBQTObxqDNxh5xOKeii0axQPCElR5Qn14q0I2wYrJJYTeoyRAUMUXFD6xHlcOJRqtj9uQRUgDwNLK1mLLU0wyM1rty6FTM0wYMPPUXz+DzHnnqa9nKTdLmfuDs3OLpAdBSE3/yd9/Hnf/MHNEbqJHEJ504HQwothsz5wtFlDgkBpUpFKoI+QpICUkpQiC4YK33nJ2eKgaa/JIUohQ8UMFepfn6meI8O9AV4ZoXFrDk5g1kK9CLFsCmtiqt1f1N4EVKjmWlmmDhGRIp0S1B4D+IFi3lmk/R9oxNFT0BHCkSTZYErLt/B1s2X8mvv/klsXOLOrzzI4f17CXGKt1l/k1wETXAC46N1rr/6Sj778Am++tA0LSlTrSSUVImhRoMsy4m0EKPQopHQxQaF6UeRgX79NRTRNtLvMg191IUCCX2Hq4vmRhGCeJBCW4IUEFjMaebQh6GFdjhTQNrCJwh9oH5mE+TBI0FQovBZoC0ZUT9V380CSVRCG4fXipB6QgjkymCMYrgeMRBFVJ3i8rUjvPl7r2bb9rW89LpX8obXvZEjiy1e9qobaHUX6aRNghIyV2wU3YfYZ6MLLG/Cnt1TjJWe4oO/84sU8y0zfuatP8uh6XlCBJUoxnno4ql6X9Sloej3DwGtI5TkiBi00kUGtp/rVUjhADVn7IjWhiBpn9HSN2uqXzUsdpaSIvYAEFUIXJ9+/bSz1lKkDkSKIIvirFlAUQoWowTnAlknJYohVRHzzZzhoTrBOTrLKT2dsX5shM0b6hCVObWwzD/88xOwdg2XV0psuWQ9f/mxuzh4+DFGhusoESTXqFidWdt37ZiVQK/XZW55nn3fOsTmS9cS4pjVXg6hTinJWDEnWWxmjNZKnDbaSqkzfaBIQPXzOsXKCjNHCH0H29cAX6SeRRVdCwqgX+GTvtooKSb2hn4FS/VHowVVmDbVz2/RT4egNILCB98fMmsIzuDEkXqhjMIaRe5yVpsZC8uepGEYH7DsvHkDPu8REE7NdWiFDt08xaPpdnKayzm9Zo+xeoXd3ZQ0LaOcR9U0crqcYTln6uKcRR2lirKcaJAsY375FA/f9xC2XOUH3/xqPvqp/wVY/vpjf8dP/MjbOLZS5eBKm7Utxw2bh/A+LUyPpj9ajcIGBYVBF2FoEQr3o22FVuCUQ9EfKmjpJ+xVoS2Yfpq8MGGnv1vhDfpSEelnNRXKFNrjQj+NoimE4YpNYQU6IqxknnXVMpetH+WmawZoLjZRJcP87CqttEspjphb7aKU4D0MVxNOVWJWXcpCt03Pd7nq8suwNmF67iTLnS5JqVTEOHLuEufZu7J9Tgiu7zyLXdddbaOCJndt/vEz9/Kigyus2TLCUH2ML3z+U9zz5a/SXlph7uRejswfZ2ikRshzBqwiiAPxxSNbtKCsQXLpow+N0hYXPN4JkSmYl/siMg6K/kG9ImUQfIGCnmkyVH1YqvFe+tF9oQ0B1a9pFhsrywOZCBmaxBjq1Xrhd2xEzZZQ1rBwqsfJ1gzl8iBpL8eEUTqdeRTmTDkzigKd+RW8s5RMzOETU9DLmJioMzmymVMz+/j6A1+iUY9QSpFlnecuhGfGrDmCApdDHJVIfYa2EdNzU8iTwoYtt/Ha738lAC/7ntfSnj/B+9//Af7wjx7k0rV1Sspxw9ZRhhoWawzm9Pk5CUWXWr+OrYzGOc/iQo81G2rFGlShhiKnI2BV7GQVoN/JIP3g7XR6BC1nAjsCGKMIefG7+EAUGzqdnF6umVnucsWEY/26QW7bOsmhQ6dodbustHooXaXddWg0Ehb6vl1Is8IzqaIDghCE5U4T6xUpGZ1Wh+qoo9WYp11eIqSCDQnP2ycUiSeLUtDu9PCZUC7XiIkYG2uw5/jTfPLTTT71ia8yOTHJ1VdewnCjys/90q/yK//hP6F0ztLMLH/6397Pg3v2sdLusHPdAEMhEBmFjinGrXmLpIJ3irTnC8QERaVK9w/wOY0Ouh+hChL0GfiKaCQUP5UYnAuIFLkr8RmxBouQi2Ulr5A0HNfWG9x+/WZ6zS4hy3j0iaOsdlO6aYayFulatHVo1c8TAc5JP2BTtAkcmGtzvWtz+Ngp1o2PsNBz7Dmwn8c//widVY9NKoyPXq7onYvLFziclgDLK8uoVIjiGiO1MrXRMnsOHaUSlYgbCa32Ivfev4y2lnWbNjNSK3H1zvXEAxtZc9X38a+vfQX1RoU6PY6e2ANqlZmVWXYd7FCvWdbXNVFkKdc0BAc6KuJfFzAUZdMgmhSDp7DrmgLzowxBF/UsBLTRxTMQlCGJq5zKPXlPuGxtgzVrNzA3u8DgYELqHcsugwzauQNJ0Cb0o3QHFLURbQy5K06MZkoRGcPhxUXUapeDsw/y4JOfZ99jR9CmgN5r1lylBuv9TPIF0IUVdQS8ajK8psFj9+7l8197lA3r1jNUqVCOS3Q7KZnLSV1OO81ZXFnhNS+/EWMU1YESP/2TbycasCzNL7H3scf58Ge+xj3fPMZys83Kome4EdEb0wyMlJiZ7zHQiElKtgBZ/ehba0Grot5rfED1nXmRXAr9o1eCVorcOcpSQlzAB83u43NMVixbhkYYjVPsZB2tFIePrXByepm6TUgqBifFcV7xAomiF3IGdJVunpLmAe00B5dWONFcZbVbTB37xtf2YpOYen2MKCoOgxQncy78kTbnGU57Oklm+fQ/fprj801OHD7Bq19yK+WkTtWUWE1TsiyHLMdYTaNcwWi4/6GH+OTnvkS9OsDtd9xMySZEsWXbVbfwsY/fQZ5lVMsxxGUO79vPD73xTbQPtVlY7dEKi2wYLBWj/SWgQ4kyGpU7fJqS4chdjoG+o9SIOLQF5zzlqILWEY3BISYGxxhdX+Wl24e5dKzKvbuOsYKmpg1xbKiULTrSpLnDGEvWDti4OMuMN8ymK4yNVTk63eZEK5D6STU0sp2hf8GtLOt++3MfvMeYC5she0GaMDl5herZZbnnzn9i5x3XMBMW6B2bQZsyo0t1QgpbNqzDaFhaWS7y9ZmlXrOI6vDg/fdh4gijIi6f3sLM7CKdboqNLW94w8uoDY7yoT/+MCErntwxNlph1yPf4N3v+VVKJctTjTLHFnPSPOXAoWkklFntpujI4rOAN5pucOTOMjmxBl2OQGtKlRImqdJsr7D35Arzc22sSagFjzYK5/LiFI/SBCv4PIAKrLrAWDlivFLiLx9sUluZVNaOoiIonXvO7Bkq2p0ubJjvWV326anxp8npLuHkYVnsR1YBh67A1S+7nh1XbEeaEUvdjMFOmS1r11NulFAUkXNkLZEpjhhZa+j0ulhjccFyx+030qjVKJU11Ua1iK+8Ymp6mtmjx4hKCS71TC00abXbXHPFFYyOrSHrOYhhtd0l7TqW5uZZXF2k180I2TxPz87TqFb56l0P49Kn2TwcM2I15Sii7XPwgrIJvU6nb8JysJqyDXzr+CoL+ZjS2qK1JY7L52V6lvUI4Ts9xOKZ5wM976nxZy4MJfIN6xiP26SdFFeGaCJh90O7eezrj6OygK1XeOv3/yC6XLSdGNUPyoImKMGaiDTLiXSEMgat4IFvPYpG0+ukVKsNqtUS27ZNcu1V27nxJbf0P/0ciZdnU7vLh//nP/Lw7kdI8WSJIphiUi9KiuNXCEosqECeZQhFdlQTWGkKTeuY7VaK47/nqQ1fKIVw9mG+cA4hRFHCv/TuMWWFg1JM0ex6MpBEKRLlOLrSTE/xv//6LyFAfbxGx2XYYPiN//ibZD0QeuAhQ7C+cLpZp3i8SwiOTjfQauecOjXN5++8r+jrjKBcjtFxQikqE0VFaqNeq9IYGWZxsUlntUO7t8Jtr3oFD+9+mhyHFoPKFZEvahYlH6Ec6ETjxWHEok2XzmrEfdMrxFFNlUqDANRqz2agkKbdsz6M4vSTVoyJsPZce/p5xAnFU57OvRO8l34nUkSMVfVECUPz5EUHEVFiSVPPhz71QZK0RLVSZuP4Jdx4ze2IFSQvCiMhFNlOR0qkYxw5I6MVMl8cu/XeEZciTNSj18txwXN8z1E2XLKJE0cOoDF0g6M1f5LllWlCZ4kobhC3HT0lGFFkyiNK4boBF+WcyNssrKzQU5pqZZOyNjkLo31x6vQcaLNIdesiVf486CI+cVCRUFckdRKKHeLjLgsLh2X64akzV+1mPzdfdztOBEVA6YA2Gi0xTuXFKAPnyL0rzgDYwi8lJiHLMhBhabGJSRKm9p3CVhQesC6i1xO0s+QdR64DkfdFV4gSQlBkPqMSVXj8wAzHep6SmSSOy6pUOv/TUM5Gp8fzK3W6FeW50/+1B6AaY1B5lYnRncpEhQ0WFSDO5E/+9kOoKLC6vIIOlkZ1lH/3jp/ESEKa56ig0QawEV55JA+kaY7xltXVNs5b/v3P/xs+8aX7OPjQQ5RqFWxkUVkxT/Vbhw7x6ltfQSUqeoyMaEIpcOdjh+mIkFQGqSUTqlSqovXzZ8H/z5+9+e2LMyruq6oQsrKaOXqowFih6BdaYYX3/Pp7ef0Pv56ySVi3cZJqXgUpImIlmrTbIQ8QEkXsI44dOcbMkZNkzmDFIk6z3OnRk4yf+dEf4dFdR2h3HfFqh8ePHGOXSNHxF3RRcWucO8d/Yd/xPK11F0gXXQjn3h1FA/HEhu0KBCddcSEtDm+oEp++8x9AYHhwkOHaKOvXbmJ4cIwNExtRSb+LjwRFxJfvf4yF5VPkyhF58Mqx0m4xPD5BxZSpGMvU8glO9I7gfEASoVafJJaaMups9v9ifMfnThfx2Zv0B4ac/9mbiWkUP2mofu2RPM+oZA0RNN054djsNAdPHmfzVVtYbczR2u+pV+tctWMnxkFFLDs3bSQNHURFtJs9ur0Wa9cO8vF7v0A7O8z8zClmjnQZGtuAJVaG5IIO8p2dhGeeCfrdPV/02XQRhfDM7rjwxT1TD9DaMDC0qcgG9b9oyx6VI/c+zaF7n4L+SJ0TU1PcseNGuqnFuf7yBay2aIEo7vHgl+4GNKpSZd36q9TF2bXf/oTdiyUAuCjP3ry46vnse8W6wtCEJzWgk4jINzg1O8+nF+8kRBDFRdr69Dm0yFjEQHWyjs49un1xngkqAsZc3Mf/vkAv0Av0Ar1AL9AL9AK9QGej/w8sFGhKF+WMPQAAAABJRU5ErkJggg==" alt=""></h2>'+
    '<p class="sub">每次 <b style="color:var(--gold)">'+SLOT_COST+' 金币</b>（现有 '+G.coins+'）。三类奖池：<span class="slot-cat cat-build">防御建筑 46%</span> <span class="slot-cat cat-gear">主角装备 34%</span> <span class="slot-cat cat-skill">主角技能 20%</span><br>建筑进建造背包点空地放置；<b style="color:#7fe8a8">装备摇到立刻穿上、技能立刻学会</b>，直接增强主角本局属性，都可叠到 3 级。出率：<br>'+poolTxt+'</p>'+
    '<div class="slot-machine"><div class="slot-lights"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>'+
    '<div class="slot-big" id="slotDisp">🎰 点下面按钮开摇</div>'+
    '<p class="sub" id="slotResult" style="text-align:center;min-height:22px;margin:10px 0 0"></p></div>'+
    '<button class="bigbtn" id="btnSpin" '+(G.coins<SLOT_COST?'disabled style="opacity:.45"':'')+'>🎰 摇一次 · '+SLOT_COST+' <img class="ico" src="data:image/png;base64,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" alt="金币"></button>'+
    ((META.freeSpin||0)>0?'<button class="bigbtn" id="btnFreeSpin" style="background:var(--green);color:#0c2412">🎁 用免费次数摇一次（剩 '+META.freeSpin+' 次 · 每日任务全清奖励）</button>':'')+
    '<p class="sub" style="text-align:center">🎯 保底：已连摇 <b>'+(G.slotRare||0)+'</b> 次没出稀有（第 5 次必稀有）· 已连摇 <b>'+(G.slotEpic||0)+'</b> 次没出史诗（第 10 次必史诗）</p>'+
    '<p class="sub" style="margin-top:12px"><b style="color:var(--ink)">🧍 主角当前属性</b></p><div class="hero-sum">'+tdHeroStatsHTML()+'</div>'+
    (ownedHtml?'<div class="hero-sum">'+ownedHtml+'</div>':'<p class="sub">还没有装备和技能，摇老虎机试试手气。</p>')+
    '<p class="sub" style="text-align:center">建造背包现有 <span id="slotInvCount">'+tdInvTotal()+'</span> 件 · 点「🏗 建造」查看和放置（修复水晶 / 武器箱在建造面板最上面的「道具」区，点【使用】）· 点「🧍 主角强化」看全部装备技能</p>'+
    '<p class="sub" style="text-align:center" id="slotLedger">对账：本局已摇 '+(G.slotSpins||0)+' 次 · 共花费 '+(G.slotSpent||0)+' 金币（每次固定 '+SLOT_COST+'，摇动中不能关面板，不会扣了费没出奖）</p>';
  $('btnSpin').onclick=()=>tdSpinOnce(false);
  const fb=$('btnFreeSpin'); if(fb) fb.onclick=()=>tdSpinOnce(true);
}
function tdSpinOnce(useFree){
  if(tdSpin.busy||!G) return;
  if(useFree){ if((META.freeSpin||0)<=0) return; }
  else if(G.coins<SLOT_COST) return;
  /* 扣费只在这里发生一次：扣完立刻记账（次数 / 总花费），面板上随时能对账；
     转动期间关不掉面板（见 closeTDPanel），所以不会出现扣了费没出奖。免费次数来自每日全清奖励 */
  if(useFree){ META.freeSpin--; savePersist(); }
  else { G.coins-=SLOT_COST; G.slotSpent=(G.slotSpent||0)+SLOT_COST; }
  G.slotSpins=(G.slotSpins||0)+1; tdSpin.busy=true;
  updateTDHud(true);
  const disp=$('slotDisp'), res=$('slotResult'), btn=$('btnSpin');
  btn.disabled=true; res.textContent=''; disp.classList.add('rolling');
  const allItems=[];
  Object.keys(TD_DEFS).forEach(k=>allItems.push({cat:'build',id:k}));
  Object.keys(TD_GEAR).forEach(k=>allItems.push({cat:'gear',id:k}));
  Object.keys(TD_SKILLS).forEach(k=>allItems.push({cat:'skill',id:k}));
  let ticks=0;
  tdSpin.timer=setInterval(()=>{
    ticks++;
    const it=pick(allItems), d=tdSlotDef(it.cat,it.id);
    disp.textContent=d.ico+' '+d.name; disp.style.color=TD_RARCOL[d.rar];
    beep(500+ticks*40,0.04,'square',0.02);
    if(ticks>=13){
      clearInterval(tdSpin.timer); tdSpin.timer=null; tdSpin.busy=false; disp.classList.remove('rolling');
      const win=tdSlotRoll(), wd=win.id?tdSlotDef(win.cat,win.id):null;
      if(win.cat==='gold'||!wd){
        G.coins+=50; G.goldEarned+=50;
        disp.textContent='🪙 金币大奖'; disp.style.color='#f5c542';
        res.innerHTML='装备和技能都满级了！老虎机吐出 <b style="color:var(--gold)">安慰金币 +50</b>（现有金币 '+G.coins+'）';
      } else if(win.cat==='build'){
        G.inv[win.id]=(G.inv[win.id]||0)+1;
        disp.textContent=wd.ico+' '+wd.name; disp.style.color=TD_RARCOL[wd.rar];
        res.innerHTML='<span class="slot-cat cat-build">防御建筑</span> 摇中 <b style="color:'+TD_RARCOL[wd.rar]+'">'+TD_RAR[wd.rar]+' · '+wd.name+'</b>！'+wd.desc+'<br>已进建造背包（现有金币 '+G.coins+'）';
      } else if(win.cat==='gear'){
        G.gear[win.id]=(G.gear[win.id]||0)+1; tdRecalcHero();
        disp.textContent=wd.ico+' '+wd.name; disp.style.color=TD_RARCOL[wd.rar];
        res.innerHTML='<span class="slot-cat cat-gear">主角装备</span> 摇中 <b style="color:'+TD_RARCOL[wd.rar]+'">'+TD_RAR[wd.rar]+' · '+wd.name+'</b>，已穿上身，升到 <b>Lv'+G.gear[win.id]+'</b>！效果：'+wd.fx+'<br>主角属性已提升（现有金币 '+G.coins+'）';
        addText(P.x,P.y-34,'装备 '+wd.name+' Lv'+G.gear[win.id],'#7fe8a8',15); addRing(P.x,P.y,'#7fe8a8',42);
      } else {
        G.skills[win.id]=(G.skills[win.id]||0)+1;
        if(win.id==='guardian'){ G.shieldUp=true; G.shieldT=0; }
        disp.textContent=wd.ico+' '+wd.name; disp.style.color=TD_RARCOL[wd.rar];
        res.innerHTML='<span class="slot-cat cat-skill">主角技能</span> 学会 <b style="color:'+TD_RARCOL[wd.rar]+'">'+TD_RAR[wd.rar]+' · '+wd.name+'</b>，升到 <b>Lv'+G.skills[win.id]+'</b>！效果：'+wd.fx+'<br>技能自动生效（现有金币 '+G.coins+'）';
        addText(P.x,P.y-34,'学会 '+wd.name+' Lv'+G.skills[win.id],'#c39bff',15); addRing(P.x,P.y,'#c39bff',42);
      }
      if(win.rar>=2){ G.slotEpic=0; G.slotRare=0; showToast('🌟 史诗！'+(wd?wd.name:'')); }
      else if(win.rar===1){ G.slotRare=0; G.slotEpic=(G.slotEpic||0)+1; }
      else { G.slotRare=(G.slotRare||0)+1; G.slotEpic=(G.slotEpic||0)+1; }
      sfx.chest();
      btn.disabled=G.coins<SLOT_COST;
      const lg=$('slotLedger'); if(lg) lg.textContent='对账：本局已摇 '+(G.slotSpins||0)+' 次 · 共花费 '+(G.slotSpent||0)+' 金币（每次固定 '+SLOT_COST+'，摇动中不能关面板，不会扣了费没出奖）';
      const ic=$('slotInvCount'); if(ic) ic.textContent=tdInvTotal();
      updateTDHud(true);
    }
  },68);
}
function renderHeroPanel(){
  const body=$('tdPanelBody');
  let html='<h2>🧍 主角强化 · 装备与技能</h2><p class="sub">装备和技能都从 🎰 老虎机摇出（装备 34% · 技能 20%），摇到立刻生效，每件最高 3 级，只在本局塔防内有效。</p>';
  html+='<div class="stat-grid">'+
    '<div class="cell"><div class="v">×'+G.buffs.dmg.toFixed(2)+'</div><div class="k">攻击倍率</div></div>'+
    '<div class="cell"><div class="v">'+Math.round(G.buffs.crit*100)+'%</div><div class="k">暴击率（伤害 ×'+(G.buffs.critMul||2).toFixed(1)+'）</div></div>'+
    '<div class="cell"><div class="v">×'+(1/Math.max(0.4,G.buffs.rate)).toFixed(2)+'</div><div class="k">射速</div></div>'+
    '<div class="cell"><div class="v">×'+G.buffs.speed.toFixed(2)+'</div><div class="k">移动速度</div></div>'+
    '<div class="cell"><div class="v">'+P.maxhp+'</div><div class="k">生命上限</div></div>'+
    '<div class="cell"><div class="v">'+P.maxar+'</div><div class="k">护甲上限</div></div>'+
    '<div class="cell"><div class="v">'+P.maxen+'</div><div class="k">能量上限</div></div>'+
    '<div class="cell"><div class="v">+'+Math.round(((G.buffs.coin||1)-1)*100)+'%</div><div class="k">击杀金币加成</div></div></div>';
  const pips=lv=>{ let s=''; for(let i=1;i<=3;i++) s+='<span class="pip'+(lv>=i?' on':'')+'"></span>'; return s; };
  html+='<p class="sub" style="margin-top:14px"><b style="color:#7fe8a8">⚔ 装备（'+Object.keys(G.gear).length+'/12）</b></p>';
  Object.keys(TD_GEAR).forEach(k=>{
    const d=TD_GEAR[k], lv=G.gear[k]||0;
    html+='<div class="inv-row'+(lv?'':' dim')+'"><div><div class="in">'+d.ico+' '+d.name+' <span style="color:'+TD_RARCOL[d.rar]+'">· '+TD_RAR[d.rar]+'</span>'+(lv?pips(lv):' <span style="color:var(--dim)">未获得</span>')+'</div><div class="id2">'+d.fx+'</div></div></div>';
  });
  html+='<p class="sub" style="margin-top:14px"><b style="color:#c39bff">✦ 技能（'+Object.keys(G.skills).length+'/6）</b></p>';
  Object.keys(TD_SKILLS).forEach(k=>{
    const d=TD_SKILLS[k], lv=G.skills[k]||0;
    html+='<div class="inv-row'+(lv?'':' dim')+'"><div><div class="in">'+d.ico+' '+d.name+' <span style="color:'+TD_RARCOL[d.rar]+'">· '+TD_RAR[d.rar]+'</span>'+(lv?pips(lv):' <span style="color:var(--dim)">未学会</span>')+'</div><div class="id2">'+d.fx+'</div></div></div>';
  });
  body.innerHTML=html;
}
function renderBuildPanel(){
  const body=$('tdPanelBody');
  let html='<h2>🏗 建造背包</h2><p class="sub">点「放置」后回战场，点任意空地（手机点选空地、电脑点鼠标位置）放下；点的位置放不下会自动就近找一格空位。也可以走到位置按 E / 互动键放在身前。升级要点已放置的建筑。</p>';
  const owned=Object.keys(TD_DEFS).filter(k=>(G.inv[k]||0)>0);
  if(!owned.length) html+='<p class="sub">背包是空的。先去 🎰 老虎机摇几件建筑回来。</p>';
  /* 道具单独成区置顶：修复水晶 / 武器箱摇到后就躺在这里，点【使用】生效，不会再「丢了」 */
  const usables=owned.filter(k=>TD_DEFS[k].usable), placeables=owned.filter(k=>!TD_DEFS[k].usable);
  if(usables.length){
    html+='<p class="sub" style="margin-top:10px"><b style="color:#7fe8ff">💠 道具（点【使用】立刻生效）</b></p>';
    usables.forEach(k=>{
      const d=TD_DEFS[k];
      html+='<div class="inv-row" style="border-color:#2f7a8d"><div><div class="in">'+d.ico+' '+d.name+' <span style="color:'+TD_RARCOL[d.rar]+'">· '+TD_RAR[d.rar]+'</span> ×'+G.inv[k]+'</div><div class="id2">'+d.desc+'</div></div>'+
        '<button class="ghostbtn" data-use="'+k+'">使用</button></div>';
    });
  }
  if(placeables.length) html+='<p class="sub" style="margin-top:10px"><b style="color:#ffd9a0">🏗 建筑（点【放置】后点空地放下；摇废了可卖回一半金币，三个一样的能合成高级）</b></p>';
  placeables.forEach(k=>{
    const d=TD_DEFS[k];
    html+='<div class="inv-row"><div><div class="in">'+d.ico+' '+d.name+' <span style="color:'+TD_RARCOL[d.rar]+'">· '+TD_RAR[d.rar]+'</span> ×'+G.inv[k]+'</div><div class="id2">'+d.desc+'</div></div>'+
      '<button class="ghostbtn" data-place="'+k+'">放置</button>'+
      '<button class="ghostbtn" data-sell="'+k+'">卖出 +30</button>'+
      (G.inv[k]>=3?'<button class="ghostbtn" data-merge="'+k+'" style="border-color:var(--gold);color:var(--gold)">合成高级 ×3→1</button>':'')+'</div>';
  });
  Object.keys(G.inv2||{}).filter(k=>(G.inv2[k]||0)>0).forEach(k=>{
    const d=TD_DEFS[k]; if(!d) return;
    html+='<div class="inv-row" style="border-color:var(--gold)"><div><div class="in">'+d.ico+' 高级 · '+d.name+' <span style="color:var(--gold)">· 2 级</span> ×'+G.inv2[k]+'</div><div class="id2">合成产物：放下就是 2 级，血量与伤害都更高。'+d.desc+'</div></div>'+
      '<button class="ghostbtn" data-place="'+k+'@2">放置</button></div>';
  });
  const placed=G.buildings.filter(b=>b.type!=='slot');
  html+='<p class="sub">战场上已有 '+placed.length+' 座建筑。点战场上的建筑可查看详情、升级或拆除。</p>';
  body.innerHTML=html;
  body.querySelectorAll('[data-place]').forEach(b=>{ b.onclick=()=>{ const k=b.getAttribute('data-place'); G.placing=k; G.selected=null; closeTDPanel(); tdSetHint('放置模式：点空地放下「'+TD_DEFS[k].name+'」，Esc 取消'); showToast('放置 '+TD_DEFS[k].name+' · 点空地确认'); }; });
  body.querySelectorAll('[data-use]').forEach(b=>{ b.onclick=()=>{ tdUseItem(b.getAttribute('data-use')); }; });
  body.querySelectorAll('[data-sell]').forEach(b=>{ b.onclick=()=>{ const k=b.getAttribute('data-sell'); if((G.inv[k]||0)<=0) return; G.inv[k]--; G.coins+=30; sfx.coin(); showToast('卖出 '+TD_DEFS[k].name+' · +30 金币（老虎机半价回收）'); renderBuildPanel(); updateTDHud(true); }; });
  body.querySelectorAll('[data-merge]').forEach(b=>{ b.onclick=()=>{ const k=b.getAttribute('data-merge'); if((G.inv[k]||0)<3) return; G.inv[k]-=3; G.inv2[k]=(G.inv2[k]||0)+1; sfx.level(); showToast('合成成功：高级 · '+TD_DEFS[k].name+'（2 级）已进背包'); renderBuildPanel(); updateTDHud(true); }; });
}
function tdUseItem(k){
  if((G.inv[k]||0)<=0) return;
  if(k==='crystal'){
    if(G.core.hp>=G.core.maxhp){ showToast('能量水晶是满的 · 修复水晶没有消耗，还在背包里'); return; }
    G.inv[k]--; G.core.hp=Math.min(G.core.maxhp,G.core.hp+150);
    addRing(G.core.x,G.core.y,'#7fe8ff',70); burst(G.core.x,G.core.y,16,'#7fe8ff');
    showToast('修复水晶：能量水晶 +150'); sfx.level();
  } else if(k==='wpn'){
    G.inv[k]--;
    const savedFloor=G.floor; G.floor=Math.max(1,G.wave);
    P.weapon=rollWeapon(0); G.floor=savedFloor;
    showToast('武器箱：换上了 '+P.weapon.name); sfx.pickup();
  }
  renderBuildPanel(); updateTDHud(true);
}
function renderBuildingInfo(b){
  const d=TD_DEFS[b.type]; if(!d) return;
  const body=$('tdPanelBody');
  const upCost=b.lv<3?d.up*b.lv:0;
  const branch=AbyssWatch.evolutions[b.type];
  const evolveCost=d.up*2;
  const name=b.evolved&&branch?branch.name:d.name;
  const next={...b,lv:b.lv+1};
  const compare=b.lv<3&&d.up
    ? '生命 '+Math.round(b.maxhp)+' → '+Math.round(b.maxhp*1.3)+
      (d.range?' · 射程 '+Math.round(tdEffRange(b))+' → '+Math.round(tdEffRange(next))+
      ' · 伤害 '+tdEffDmg(b).toFixed(1)+' → '+tdEffDmg(next).toFixed(1):'')
    : '';
  let stats='血量 '+Math.ceil(b.hp)+'/'+Math.round(b.maxhp);
  if(d.range) stats+=' · 射程 '+Math.round(tdEffRange(b))+' · 伤害 '+Math.round(tdEffDmg(b)*10)/10+(d.splash?' · 爆炸范围 '+d.splash:'');
  if(d.waveGold) stats+=' · 每波 +'+(d.waveGold+(b.lv-1)*8)+' 金币';
  if(d.coreHeal) stats+=' · 每波回能量水晶 '+(d.coreHeal+(b.lv-1)*10)+' 点';
  const spotK=tdSpotAt(b.tx,b.ty);
  if(spotK==='range') stats+=' · ⛰ 高地加成：射程 +25%';
  if(spotK==='dmg') stats+=' · ⚔ 大道口加成：伤害 +25%';
  if(b.type==='spike') stats+=' · 剩余连发次数 '+(b.charges||0)+' / '+(3+(b.lv-1)*2)+'（用完每 3 秒恢复 1 次）';
  body.innerHTML='<h2>'+d.ico+' '+name+' · '+b.lv+' 级</h2><p class="sub">'+d.desc+'</p><p class="sub">'+stats+'</p>'+
    (compare?'<p class="sub">'+compare+'</p>':'')+
    (branch&&b.lv===3&&!b.evolved?'<button class="bigbtn" id="btnTDEvolve" '+(G.coins<evolveCost?'disabled':'')+'>进化为 '+branch.name+' · '+evolveCost+' 金币</button><p class="sub">'+branch.detail+'</p>':'')+
    (b.lv<3&&d.up?'<button class="bigbtn" id="btnTDUp" '+(G.coins<upCost?'disabled style="opacity:.45"':'')+'>⬆ 升级到 '+(b.lv+1)+' 级 · '+upCost+' 金币（伤害/血量 +30%）</button>':'<p class="sub">已满级。</p>')+
    (b.type==='barrel'?'<button class="bigbtn" id="btnTDBoom" style="background:#e5484d;color:#fff">💥 立刻引爆（不用等怪靠近）</button>':'')+
    '<div style="display:flex;gap:8px;justify-content:center;margin-top:10px;flex-wrap:wrap"><button class="ghostbtn" id="btnTDMove" '+(G.coins<20?'disabled style="opacity:.45"':'')+'>🚚 搬家 · 20 金币（点新位置放下）</button><button class="ghostbtn" id="btnTDSell">拆除 · 返 '+(30*b.lv)+' 金币</button></div>';
  const evolve=$('btnTDEvolve');
  if(evolve) evolve.onclick=()=>{
    if(!G.buildings.includes(b)||b.dead||b.evolved||G.coins<evolveCost) return;
    G.coins-=evolveCost; b.evolved=true;
    sfx.level(); showToast('建筑进化 · '+branch.name);
    renderBuildingInfo(b); updateTDHud(true);
  };
  const up=$('btnTDUp');
  if(up) up.onclick=()=>{ if(G.coins<upCost) return; G.coins-=upCost; b.lv++; const nh=b.maxhp*1.3; b.hp+=nh-b.maxhp; b.maxhp=nh; sfx.level(); showToast(d.name+' 升到 '+b.lv+' 级'); renderBuildingInfo(b); updateTDHud(true); };
  const mvb=$('btnTDMove'); if(mvb) mvb.onclick=()=>{ if(G.coins<20) return; G.coins-=20; G.moving=b; G.selected=null; closeTDPanel(); tdSetHint('搬家模式：点一个空地把「'+d.name+'」搬过去（放不下自动退金币）'); showToast('搬家：点新位置放下'); updateTDHud(true); };
  const bb=$('btnTDBoom'); if(bb) bb.onclick=()=>{ closeTDPanel(); tdExplodeBarrel(b); G.buildings=G.buildings.filter(x=>!x.dead); showToast('💥 爆炸桶已引爆！'); updateTDHud(true); };
  $('btnTDSell').onclick=()=>{ G.coins+=30*b.lv; G.buildings.splice(G.buildings.indexOf(b),1); G.selected=null; sfx.coin(); closeTDPanel(); showToast('已拆除 '+d.name+' · 返 '+(30*b.lv)+' 金币'); updateTDHud(true); };
}
/* ---- 塔防：放置 / 交互 ---- */
function tdPlaceReason(tx,ty){
  if(tx<1||ty<1||tx>=TD_W-1||ty>=TD_H-1) return '太靠边了，换一格空地';
  if(G.map.tiles[ty*TD_W+tx]!==0) return '那是墙 / 障碍，换一格空地';
  const cx=G.core.x/TILE, cy=G.core.y/TILE;
  if(Math.hypot(tx+0.5-cx,ty+0.5-cy)<2.3) return '离能量水晶太近，往外挪一格';
  const v=tdVortex();
  if(Math.hypot(tx+0.5-v.x/TILE,ty+0.5-v.y/TILE)<2.9) return '那是黑色漩涡，怪从那里出来，放不了';
  for(const gt of AbyssWatch.entrances.slice(1)) if(Math.abs(gt.x-tx)<=1&&Math.abs(gt.y-ty)<=1) return '传送门周围需要留出落脚地';
  for(const b of G.buildings) if(b.tx===tx&&b.ty===ty) return '那里已经有建筑了';
  if(Math.floor(P.x/TILE)===tx&&Math.floor(P.y/TILE)===ty) return '你正站在这格上，挪开一步';
  return '';
}
function tdCanPlace(tx,ty){ return tdPlaceReason(tx,ty)===''; }
/* 点的位置放不下时，在附近螺旋找一格能放的（手指点偏一格也不至于放不下） */
function tdFindPlace(tx,ty,maxR){
  if(tdCanPlace(tx,ty)) return {tx,ty};
  for(let r=1;r<=(maxR||1);r++){
    const cand=[];
    for(let dy=-r;dy<=r;dy++) for(let dx=-r;dx<=r;dx++){ if(Math.max(Math.abs(dx),Math.abs(dy))===r) cand.push([tx+dx,ty+dy]); }
    cand.sort((a,b)=>(Math.abs(a[0]-tx)+Math.abs(a[1]-ty))-(Math.abs(b[0]-tx)+Math.abs(b[1]-ty)));
    for(const c of cand) if(tdCanPlace(c[0],c[1])) return {tx:c[0],ty:c[1]};
  }
  return null;
}
function tdTryPlace(tx,ty,snapR){
  const k=G.placing; if(!k) return false;
  /* '@2' = 三个一样的合成出的高级货，放下就是 2 级 */
  let base=k, lv=1;
  if(k.slice(-2)==='@2'){ base=k.slice(0,-2); lv=2; }
  const stockOf=()=> lv===2?((G.inv2&&G.inv2[base])||0):(G.inv[base]||0);
  if(stockOf()<=0){ G.placing=null; tdSetHint(''); updateTDHud(true); return false; }
  const spot=tdFindPlace(tx,ty,snapR==null?1:snapR);
  if(!spot){ beep(160,0.1,'square',0.03,-40); const why=tdPlaceReason(tx,ty); tdSetHint('放不下：'+why+'。放置模式还在，换个空地再点，或按 Esc / 点「✖ 取消放置」。'); showToast('放不下：'+why); return false; }
  tx=spot.tx; ty=spot.ty;
  const d=TD_DEFS[base];
  if(lv===2) G.inv2[base]--; else G.inv[base]--;
  const hpMul=1+0.3*(lv-1);
  const b={type:base, tx, ty, x:(tx+0.5)*TILE, y:(ty+0.5)*TILE, lv, hp:(d.hp||60)*hpMul, maxhp:(d.hp||60)*hpMul, r:d.solid?17:14, cd:0, spawnT:2, trigCd:0, cloudT:0, charges:(base==='spike'?3+(lv-1)*2:0), chargeT:0, flashT:0};
  G.buildings.push(b);
  burst(b.x,b.y,10,'#ffd9a0'); addRing(b.x,b.y,'#f5c542',30); sfx.pickup();
  const spotNote=tdSpotAt(tx,ty)==='range'?' · ⛰ 高地：射程 +25%！':(tdSpotAt(tx,ty)==='dmg'?' · ⚔ 大道口：伤害 +25%！':'');
  showToast(d.name+(lv===2?'（高级）':'')+' 已放下'+spotNote+(stockOf()>0?' · 背包还剩 '+stockOf()+' 座，继续点空地放':''));
  if(stockOf()<=0){ G.placing=null; G.placePending=null; tdSetHint(''); }
  else tdSetHint('继续放置「'+d.name+'」（还剩 '+stockOf()+'）：点空地放下，Esc 取消');
  updateTDHud(true);
  return true;
}
function tdTryMove(tx,ty){
  const b=G.moving; if(!b) return false;
  const idx=G.buildings.indexOf(b); if(idx<0){ G.moving=null; return false; }
  G.buildings.splice(idx,1);
  const spot=tdFindPlace(tx,ty,1);
  if(!spot){ G.buildings.splice(idx,0,b); beep(160,0.1,'square',0.03,-40); showToast('那里放不下，搬家取消（金币已退）'); G.coins+=20; G.moving=null; tdSetHint(''); updateTDHud(true); return false; }
  b.tx=spot.tx; b.ty=spot.ty; b.x=(spot.tx+0.5)*TILE; b.y=(spot.ty+0.5)*TILE;
  G.buildings.splice(idx,0,b);
  burst(b.x,b.y,8,'#ffd9a0'); sfx.pickup();
  showToast(TD_DEFS[b.type].name+' 已搬到新位置');
  G.moving=null; tdSetHint('');
  updateTDHud(true);
  return true;
}
function tdGhostTile(){
  if(document.body.classList.contains('touch')){
    return {tx:Math.floor((P.x+Math.cos(P.face)*44)/TILE), ty:Math.floor((P.y+Math.sin(P.face)*44)/TILE)};
  }
  return {tx:Math.floor((cam.x+mouse.x)/TILE), ty:Math.floor((cam.y+mouse.y)/TILE)};
}
function tdCanvasTap(sx,sy){
  const wx=cam.x+sx, wy=cam.y+sy;
  if(G.moving){ tdTryMove(Math.floor(wx/TILE),Math.floor(wy/TILE)); return true; }
  if(G.placing){
    /* 手机：先出虚影，点第二下同一格才真正放下（点错了能改位置）；电脑点一下直接放 */
    if(document.body.classList.contains('touch')){
      const tx=Math.floor(wx/TILE), ty=Math.floor(wy/TILE);
      if(G.placePending&&G.placePending.tx===tx&&G.placePending.ty===ty){ G.placePending=null; tdTryPlace(tx,ty,2); }
      else { G.placePending={tx,ty}; tdSetHint('虚影已定位：再点一下同一格确认放下，点别处改位置'); }
      return true;
    }
    tdTryPlace(Math.floor(wx/TILE),Math.floor(wy/TILE)); return true;
  }
  let best=null,bd=40*40;
  G.buildings.forEach(b=>{ if(b.type==='slot') return; const d=(b.x-wx)*(b.x-wx)+(b.y-wy)*(b.y-wy); if(d<bd){bd=d;best=b;} });
  if(best){ G.selected=best; openTDPanel('info'); return true; }
  const slot=G.buildings[0];
  if(slot&&Math.hypot(slot.x-wx,slot.y-wy)<52){ openTDPanel('slot'); return true; }
  return false;
}
function tdInteract(){
  if(!G||G.state!=='play'||P.dead) return;
  if(G.moving){ const g=tdGhostTile(); tdTryMove(g.tx,g.ty); return; }
  if(G.placing){ const g=tdGhostTile(); tdTryPlace(g.tx,g.ty,2); return; }
  const slot=G.buildings[0];
  if(slot&&Math.hypot(slot.x-P.x,slot.y-P.y)<84){ openTDPanel('slot'); return; }
  let best=null,bd=64*64;
  G.buildings.forEach(b=>{ if(b.type==='slot') return; const d=(b.x-P.x)*(b.x-P.x)+(b.y-P.y)*(b.y-P.y); if(d<bd){bd=d;best=b;} });
  if(best){ G.selected=best; openTDPanel('info'); }
}
function tdExplodeBarrel(b){
  if(!G||b.dead) return;
  const d=TD_DEFS.barrel;
  burst(b.x,b.y,22,'#ff8a5c'); burst(b.x,b.y,12,'#ffb84d'); addRing(b.x,b.y,'#ff8a5c',d.splash);
  G.enemies.forEach(e=>{ if(!e.dead&&dist2(e,b)<d.splash*d.splash) tdDamage(e,d.dmg,Math.atan2(e.y-b.y,e.x-b.x),0,8,'t:barrel'); });
  cam.shake=Math.min(cam.shake+4,9); sfx.die();
  b.hp=0; b.dead=true;
}
/* ---- 塔防：战斗 ---- */
function tdDamage(e,dmg,ang,chain,knock,src){
  if(e.dead) return;
  /* 减速辅助加成：被减速 / 冻结刚解 / 站在沼泽里的怪，受到的伤害 +20% —— 逼玩家塔+陷阱搭配 */
  if(e.slowT>0||(e.zoneSlow||0)>0) dmg*=1.2;
  /* Boss 架势：踉跄中伤害翻倍（与地牢共用 bossPostureHit） */
  dmg=bossPostureHit(e,dmg);
  dmg=shieldAbsorb(e,dmg); if(dmg<=0){ e.hitT=0.1; return; }
  e.hp-=dmg; e.hitT=0.12; e.active=true; e.hurtLean=0.22;
  if(src) e.lastHit=src;
  if(G.waveStats){ if(src==='p') G.waveStats.heroDmg+=dmg; else if(src&&src.indexOf('t:')===0){ const k=src.slice(2); G.waveStats.towerDmg[k]=(G.waveStats.towerDmg[k]||0)+dmg; } }
  if(G.hitmarks&&G.hitmarks.length<effectBudget().marks) G.hitmarks.push({x:e.x,y:e.y-e.r*0.4,t:0.14,max:0.14,crit:dmg>=20});
  addRing(e.x,e.y, dmg>=20?'#f5c542':'rgba(255,255,255,.85)', dmg>=20?40:(dmg>=12?30:20));
  /* 受击碎裂：碎片按命中方向飞 + 冲击波 */
  hitShatter(e.x,e.y,ang==null?rnd(0,6.28):ang,(P&&P.weapon)?P.weapon.color:'#e8e3d3');
  if(e.boss) updateBossBars(e);
  G.combo=(G.combo||0)+1; G.comboT=2;
  if(e.kind==='orc'&&!e.enraged&&e.hp>0&&e.hp<e.maxhp*0.5){ e.enraged=true; e.spd*=1.35; addText(e.x,e.y-e.r-20,'狂怒！','#ff5d5d',14); burst(e.x,e.y,8,'#ff5d5d'); }
  if(knock) tdMoveEnemy(e, Math.cos(ang)*knock*(e.boss?0.12:1), Math.sin(ang)*knock*(e.boss?0.12:1));
  /* 顿帧：轻武器 0.03 / 重武器 0.08 */
  hitstopFor(dmg);
  addText(e.x+rnd(-8,8), e.y-e.r-6, Math.round(dmg), dmg>=20?'#f5c542':(dmg>=12?'#ffd9a0':'#fff'), dmg>=20?19:(dmg>=12?15:12.5));
  burst(e.x,e.y,3,'#ffffff');
  sfx.hit(hitPitch(e));
  e.scatterT=0.55;
  if(G.buffs.frost>0) e.slowT=Math.max(e.slowT,G.buffs.frost);
  if(chain){
    let left=chain;
    G.enemies.forEach(o=>{ if(left>0&&o!==e&&!o.dead&&dist2(o,e)<120*120){ left--; o.hp-=dmg*0.6; o.hitT=0.12; if(src) o.lastHit=src; G.parts.push({kind:'arc',x:e.x,y:e.y-e.r*0.4,x2:o.x,y2:o.y-o.r*0.4,t:0.16,max:0.16}); addText(o.x,o.y-o.r-6,Math.round(dmg*0.6),'#ffe066'); if(o.hp<=0) tdKill(o); }});
  }
  if(e.hp<=0) tdKill(e);
}
function tdKill(e){
  if(e.dead) return; e.dead=true; G.kills++;
  runeDeath(e);
  if(e.affix==='split'){ for(let si=0;si<2;si++){ const s=tdSpawnEnemy('slime',e); s.x=e.x+rnd(-18,18); s.y=e.y+rnd(-18,18); s.affix=null; } addText(e.x,e.y-22,'分裂！','#7fe8a8'); }
  if(e.elite){ META.gems+=1; savePersist(); }
  if(e.boss){ META.gems+=8; savePersist(); showToast('🔮 魔晶 +8（Boss）· 已存入圣镜账户'); }
  if(G.waveStats) G.waveStats.kills[e.kind]=(G.waveStats.kills[e.kind]||0)+1;
  /* 连杀奖励：3 秒内不断连杀，每满 10 连杀额外发金币 */
  G.streak=(G.streak||0)+1; G.streakT=3;
  if(G.streak>0&&G.streak%10===0){ const sb=12+G.wave; G.coins+=sb; G.goldEarned+=sb; addText(e.x,e.y-e.r-30,G.streak+' 连杀 +'+sb+' 金币','#ffd94d',14); }
  /* 主角击杀给建筑充能：主角亲手杀满 12 只，全建筑伤害 +30% 持续 6 秒 */
  if(e.lastHit==='p'){ G.heroKills=(G.heroKills||0)+1; if(G.heroKills%12===0){ G.towerChargeT=6; showToast('⚡ 主角充能完成：全建筑伤害 +30%（6 秒）'); addRing(P.x,P.y,'#ffe066',46); } }
  sfx.die();
  /* 死亡动态：白色灵魂剪影升起消散（与地牢一致） */
  G.parts.push({kind:'ghost',ekind:e.kind,x:e.x,y:e.y,vx:rnd(-5,5),vy:-54,t:0.42,max:0.42,S:((e.kind==='boss'||e.boss)?2.9:(e.kind==='slimeBig'?2.7:(e.kind==='orc'?2.5:(e.kind==='spider'||e.kind==='bat'?2.1:2.25))))*(e.elite?1.22:1),flip:Math.random()<0.5?-1:1});
  addRing(e.x,e.y, e.boss?'#b07fe8':(e.elite?'#f5c542':'#ffffff'), e.boss?90:(e.elite?52:30));
  for(let wi=0;wi<3;wi++) G.parts.push({x:e.x+rnd(-8,8),y:e.y,vx:rnd(-12,12),vy:rnd(-70,-40),t:rnd(0.5,0.9),max:0.9,color:'rgba(200,190,255,.9)',size:rnd(2.5,4),kind:'wisp'});
  for(let sm=0;sm<3;sm++) G.parts.push({kind:'smoke',x:e.x+rnd(-9,9),y:e.y+rnd(-6,4),vx:rnd(-9,9),vy:rnd(-24,-12),t:rnd(0.6,1.1),max:1.1,size:rnd(7,13)});
  burst(e.x,e.y, e.boss?40:(e.elite?22:13), e.elite?'#f5c542':'#c9c2b8');
  hitShatter(e.x,e.y,rnd(0,6.28), e.elite?'#f5c542':'#e8e3d3', irnd(8,11));
  /* 击杀顿帧统一 0.12 秒 */
  G.hitstop=Math.max(G.hitstop, 0.12);
  cam.shake=Math.min(cam.shake+(e.boss?9:2.5),10);
  const gain=Math.round(e.gold*(G.buffs.coin||1));
  G.coins+=gain; G.goldEarned+=gain;
  addText(e.x,e.y-e.r-18,'+'+gain+' 金币','#f5c542',13);
  if(G.buffs.vamp>0&&Math.random()<G.buffs.vamp&&P.hp<P.maxhp&&!P.dead){ const heal=G.buffs.vampHeal||1; P.hp=Math.min(P.maxhp,P.hp+heal); addText(P.x,P.y-24,'吸血 +'+heal,'#57d977'); }
  if(G.skills.bloodlust&&!P.dead&&P.hp<P.maxhp) P.hp=Math.min(P.maxhp,P.hp+0.35*G.skills.bloodlust);
  if(G.skills.boom&&!e.boss){
    G.boomCount++;
    if(G.boomCount>=8){ G.boomCount=0; const bd=26+16*G.skills.boom;
      burst(e.x,e.y,18,'#ff8a5c'); addRing(e.x,e.y,'#ff8a5c',78); cam.shake=Math.min(cam.shake+3,8);
      G.enemies.forEach(o=>{ if(!o.dead&&o!==e&&dist2(o,e)<78*78) tdDamage(o,bd,Math.atan2(o.y-e.y,o.x-e.x),0,5); });
      addText(e.x,e.y-26,'爆裂核心！','#ffb84d',14);
    }
  }
  if(e.boss){
    G.tdTalentPending=(G.tdTalentPending||0)+1; /* 每打败一个 Boss，选一次天赋 */
    if(e.bossDef&&e.bossDef.ability==='split'){ for(let i=0;i<4;i++){ const s=tdSpawnEnemy('slime',e); s.x=e.x+rnd(-26,26); s.y=e.y+rnd(-26,26); s.hp=s.maxhp*0.6; } addText(e.x,e.y-26,'分裂！','#7fe8a8',15); }
    G.bossRef=null; $('bossBar').classList.remove('on');
    showToast('Boss 击破！+'+e.gold+' 金币');
  }
  updateTDHud(true);
}
function tdCountLeak(e){
  if(e.countedLeak) return; e.countedLeak=true;
  G.leaks=(G.leaks||0)+1;
  if(G.waveStats) G.waveStats.leaks=G.leaks;
  /* 漏怪惩罚：每漏 3 只，水晶护盾碎一层（额外 -15）且下一波怪物强化 +15% */
  if(G.leaks%3===0){
    G.leakBuffNext=0.15;
    tdHurtCore(15);
    showToast('⚠ 已漏 '+G.leaks+' 只：水晶护盾碎裂 -15，下一波怪物强化 +15%！');
    addText(G.core.x,G.core.y-56,'护盾碎裂！','#ff8a8a',15);
  }
}
function tdRepath(enemy){
  // Split or blink may place an enemy inside masonry. Move it to the nearest legal center before routing.
  if(collide(enemy,enemy.x,enemy.y)){
    const tx=Math.floor(enemy.x/TILE), ty=Math.floor(enemy.y/TILE);
    let best=null, bestDistance=Infinity;
    for(let dy=-2;dy<=2;dy++) for(let dx=-2;dx<=2;dx++){
      const x=(tx+dx+.5)*TILE, y=(ty+dy+.5)*TILE;
      const distance=(x-enemy.x)**2+(y-enemy.y)**2;
      if(distance>=bestDistance||collide(enemy,x,y)) continue;
      best={x,y}; bestDistance=distance;
    }
    if(best){ enemy.x=best.x; enemy.y=best.y; }
  }
  enemy.route=AbyssWatch.planRoute(G.map,TILE,enemy,G.core,enemy.routeWave,enemy.routeProfile);
  enemy.pathIndex=0;
}
function tdMoveEnemy(e,dx,dy){
  const ox=e.x, oy=e.y;
  moveEntity(e,dx,dy);
  if(e.kind==='fly'){ return; } /* 飞翼魔直接飞过建筑，只有墙和水晶能拦它 */
  for(const b of G.buildings){
    const d=TD_DEFS[b.type]; if(!d||!d.solid||b.dead) continue;
    const rr=e.r+b.r, ddx=e.x-b.x, ddy=e.y-b.y, dd=ddx*ddx+ddy*ddy;
    if(dd<rr*rr){ e.x=ox; e.y=oy; e.blockedBy=b; return; }
  }
  const c=G.core, rr=e.r+c.r-4, ddx=e.x-c.x, ddy=e.y-c.y;
  if(ddx*ddx+ddy*ddy<rr*rr){ e.x=ox; e.y=oy; e.blockedBy='core'; }
}
function tdShoot(dt){
  const w=P.weapon;
  P.fireCd-=dt; if(P.fireCd>0||P.dead) return;
  const dual=P.dual>0;
  const cost=dual?0:TavernCombat.energyCost(w);
  if(w.type!=='melee'&&P.energy<cost){ P.fireCd=0.15; return; }
  P.fireCd=w.rate*G.buffs.rate*(dual?0.55:1)/comboAtkMul(); /* 连斩评级反哺攻速 */
  /* 攻击三段（同地牢）：近战横砍→竖劈→重击，远程普通→双发→穿透弹；翻滚/法阵加成同样生效 */
  let stage=P.atkStage||0; if((P.atkStageT||0)<=0) stage=0;
  P.atkStage=(stage+1)%3; P.atkStageT=1.1;
  const rollMul=(P.rollBonusT>0&&P.rollT<=0)?1.3:1;
  const circMul=P.inCircle?1.3:1;
  let stageMul=1, stagePierce=0, stagePellets=0;
  if(w.type==='melee'){ stageMul=[1,1.15,1.6][stage]; }
  else { if(stage===1){ stagePellets=1; stageMul=0.9; } if(stage===2){ stagePierce=3; stageMul=1.2; } }
  const TDSCALE=(1+(G.wave-1)*0.04+(G.mileDmg||0))*rollMul*circMul*stageMul;
  if(w.type==='melee'){
    P.energy=Math.max(0,P.energy-w.cost);
    P.swingT=0.22; P.swingDir*=-1; weaponSfx(w);
    const range=w.len+30+(stage===2?8:(stage===1?4:0));
    const effArc=stage===1?w.arc*0.7:w.arc;
    G.enemies.forEach(e=>{
      if(e.dead) return;
      const d=Math.sqrt(dist2(P,e));
      if(d<range+e.r){
        let da=Math.atan2(e.y-P.y,e.x-P.x)-P.face;
        while(da>Math.PI)da-=Math.PI*2; while(da<-Math.PI)da+=Math.PI*2;
        if(Math.abs(da)<effArc/2+0.3){
          if(w.burn){ e.burnT=w.burn; e.burnTick=0.4; }
          if(w.poison){ e.poisonT=w.poison; e.poisonTick=0.4; }
          let isCrit=Math.random()<G.buffs.crit+(w.crit||0);
          let md=w.dmg*G.buffs.dmg*TDSCALE;
          if(P.backstabT>0){ isCrit=true; md*=2; P.backstabT=0; addText(P.x,P.y-32,'背刺暴击！','#7fe8a8',15); }
          runeImpact(e,w,isCrit,md);
          tdDamage(e, md*(isCrit?(G.buffs.critMul||2):1), P.face, runeChain((w.chain||0)+(G.buffs.chain||0),w), (w.knock||6)*(stage===2?1.8:1), 'p');
          burst(e.x,e.y,6,'#ffb84d'); burst(e.x,e.y,3,'#fff3b0'); addDecal(e.x,e.y,'crack');
        }
      }
    });
    G.slashes.push({x:P.x,y:P.y,ang:P.face,arc:effArc,len:range,t:0.16,max:0.16,color:w.color,stage,vert:stage===1,big:stage===2});
    if(w.swordWave){ const wa=P.face; G.bullets.push({x:P.x+Math.cos(wa)*18, y:P.y+Math.sin(wa)*18, vx:Math.cos(wa)*470, vy:Math.sin(wa)*470,
      dmg:w.dmg*G.buffs.dmg*TDSCALE*0.6, r:6, color:'#bfe0ff', pierce:1, slow:0, burn:0, homing:0, poison:0, chain:0, vamp:0, crit:0, life:0.85, from:'p', wtype:'staff', icon:'sword', knock:3, splash:0, boomerang:false, traveled:0, returned:false, summon:false, wallMax:TILE*1.15, phase:false});
      addText(P.x,P.y-40,'剑气！','#bfe0ff',11); }
    return;
  }
  P.energy-=cost; P.recoil=1; weaponSfx(w);
  if(w.type==='staff'){ const mx=P.x+Math.cos(P.face)*16, my=P.y+Math.sin(P.face)*16;
    for(let k=-1;k<=1;k++){ const aa=P.face+k*0.38; G.parts.push({kind:'arc',x:mx,y:my,x2:mx+Math.cos(aa)*46,y2:my+Math.sin(aa)*46,t:0.14,max:0.14}); } }
  const flameLv=G.skills.flame||0;
  const PEL=w.pellets+stagePellets, SPD=w.spd*(stage===2?1.15:1);
  for(let i=0;i<PEL;i++){
    const a=P.face+(PEL>1?(i-(PEL-1)/2)*(w.spread/Math.max(1,PEL-1))*2:rnd(-w.spread,w.spread));
    G.bullets.push({x:P.x+Math.cos(P.face)*16, y:P.y+Math.sin(P.face)*16, vx:Math.cos(a)*SPD, vy:Math.sin(a)*SPD,
      dmg:w.dmg*G.buffs.dmg*TDSCALE, r:stage===2?5:4, color:flameLv?'#ff8a5c':w.color, pierce:(w.pierce||0)+G.buffs.pierce+stagePierce, slow:w.slow||0, burn:Math.max(w.burn||0,flameLv?1.5:0),
      homing:w.homing||0, poison:w.poison||0, chain:runeChain((w.chain||0)+(G.buffs.chain||0),w), rune:w.rune, vamp:w.vamp||0, crit:w.crit||0, life:1.4, from:'p', wtype:w.type, icon:w.icon, knock:w.knock||0, splash:flameLv?(36+10*flameLv):0, boomerang:!!w.boomerang, traveled:0, returned:false, summon:!!w.summon, wallMax:w.phaseRange||TILE*1.15, phase:!!w.phase, mark:w.mark||0, frostBurst:w.frostBurst||0});
  }
  cam.shake=Math.min(cam.shake+(w.pellets>2?2:0.6),5);
}
/* 塔防版武器联动：剑横扫 / 杖火球（塔防子弹自带 splash 爆炸） / 弩三连射 */
function tdSkillWeaponLink(){
  const w=P.weapon; if(!w) return;
  if(w.type==='melee'){
    G.slashes.push({x:P.x,y:P.y,ang:P.face,arc:3.6,len:w.len+44,t:0.2,max:0.2,color:w.color,big:true});
    G.enemies.forEach(e=>{ if(!e.dead&&dist2(e,P)<(w.len+58)*(w.len+58)) tdDamage(e,20*G.buffs.dmg,P.face,(w.chain||0)+(G.buffs.chain||0),10,'p'); });
    addText(P.x,P.y-44,'武器联动 · 横扫！',w.color,13); sfx.melee(comboPitch());
  } else if(w.type==='staff'){
    G.bullets.push({x:P.x+Math.cos(P.face)*16,y:P.y+Math.sin(P.face)*16,vx:Math.cos(P.face)*520,vy:Math.sin(P.face)*520,
      dmg:24*G.buffs.dmg,r:6,color:'#ff8a5c',pierce:0,slow:0,burn:2,homing:0,poison:0,chain:0,vamp:0,crit:0,life:1.1,from:'p',wtype:'staff',icon:'firestaff',knock:6,splash:64,boomerang:false,traveled:0,returned:false,summon:false,wallMax:TILE*1.15,phase:false});
    addText(P.x,P.y-44,'武器联动 · 火球！','#ff8a5c',13); sfx.zap(comboPitch());
  } else {
    for(let k=-1;k<=1;k++){ const a=P.face+k*0.13;
      G.bullets.push({x:P.x+Math.cos(P.face)*16,y:P.y+Math.sin(P.face)*16,vx:Math.cos(a)*640,vy:Math.sin(a)*640,
        dmg:11*G.buffs.dmg,r:4,color:w.color,pierce:G.buffs.pierce||0,slow:0,burn:0,homing:0,poison:0,chain:G.buffs.chain||0,vamp:0,crit:0,life:1.3,from:'p',wtype:'bow',icon:w.icon,knock:3,splash:0,boomerang:false,traveled:0,returned:false,summon:false,wallMax:TILE*1.15,phase:false});
    }
    addText(P.x,P.y-44,'武器联动 · 三连射！',w.color,13); sfx.bow(comboPitch());
  }
}
function tdSkill(){
  if(P.skillCd>0||G.state!=='play'||P.dead) return;
  const h=P.hero; P.skillCd=h.skillCd; sfx.skill();
  if(P.weapon.rune==='ward'&&h.id==='cleric'){
    P.shieldT=2.5; addRing(P.x,P.y,'#f2d8a0',46);
  }
  /* 角色技能（与地牢一致）：举盾 / 背刺 / 法阵 / 追踪箭 / 兽群 / 圣光治愈 */
  if(h.id==='cleric'){ const healed=Math.min(3,P.maxhp-P.hp); P.hp+=healed;
    const armorGain=Math.min(3-healed,P.maxar-P.armor); P.armor+=armorGain;
    let allyN=0;
    (G.allies||[]).forEach(a=>{ if(!a.dead&&a.hp<a.maxhp){ a.hp=Math.min(a.maxhp,a.hp+Math.ceil(a.maxhp*0.4)); allyN++; } });
    let coreTxt='';
    if(G.core&&G.core.hp<G.core.maxhp){ const cg=Math.min(30,G.core.maxhp-G.core.hp); G.core.hp+=cg; coreTxt=' · 能量水晶 +'+cg; }
    addRing(P.x,P.y,'#ffe98a',54); addRing(P.x,P.y,'#fff3b0',32); burst(P.x,P.y,14,'#ffe98a');
    addText(P.x,P.y-26,'圣光治愈'+(healed?' +'+healed+' 生命':'')+(armorGain?' · 护甲 +'+armorGain:'')+(allyN?' · 同伴已治愈':'')+coreTxt,'#ffe98a',14); updateTDHud(true); }
  if(h.id==='beast'){ for(let i=0;i<2;i++) G.allies.push({kind:'gwar',x:P.x+rnd(-24,24),y:P.y+rnd(-24,24),r:11,hp:44,maxhp:44,dmg:11,atkCd:0,dead:false,phase:rnd(0,6)}); addText(P.x,P.y-26,'兽群来援！','#7fe8a8'); }
  if(h.id==='knight'){ P.shieldT=3; addRing(P.x,P.y,'#7fe8ff',40); addText(P.x,P.y-26,'铁壁举盾！正面格挡反弹','#7fe8ff',14); burst(P.x,P.y,8,'#7fe8ff'); }
  if(h.id==='assassin'){
    let ne=null,bd=430*430; G.enemies.forEach(e=>{ if(!e.dead){ const d=dist2(e,P); if(d<bd){bd=d;ne=e;} } });
    if(ne){ const a=Math.atan2(ne.y-P.y,ne.x-P.x); burst(P.x,P.y,10,'#7fe8a8');
      P.x=ne.x+Math.cos(a)*(ne.r+17); P.y=ne.y+Math.sin(a)*(ne.r+17); P.face=a; P.backstabT=2.5; P.invuln=Math.max(P.invuln,0.25);
      burst(P.x,P.y,10,'#7fe8a8'); addText(P.x,P.y-26,'影袭 · 背刺就绪！','#7fe8a8',14);
    } else { P.stealth=2; addText(P.x,P.y-26,'影袭 · 先隐身','#7fe8a8'); }
  }
  if(h.id==='mage'){ P.circle={x:P.x,y:P.y,r:76,t:10}; addRing(P.x,P.y,'#c39bff',76); addText(P.x,P.y-26,'星辉法阵展开！','#c39bff',14); burst(P.x,P.y,12,'#c39bff'); }
  if(h.id==='ranger'){
    G.bullets.push({x:P.x+Math.cos(P.face)*16,y:P.y+Math.sin(P.face)*16,vx:Math.cos(P.face)*640,vy:Math.sin(P.face)*640,
      dmg:27*G.buffs.dmg,r:5,color:'#a8e063',pierce:0,slow:0,burn:0,homing:0.22,poison:0,chain:0,vamp:0,crit:0.15,life:2.2,from:'p',wtype:'bow',icon:'hunterbow',knock:5,splash:0,boomerang:false,traveled:0,returned:false,summon:false,wallMax:TILE*1.15,phase:false});
    addText(P.x,P.y-26,'追踪猎箭！','#a8e063',14); sfx.bow(comboPitch());
  }
  tdSkillWeaponLink();
}
function tdStepBullets(dt){
  missileGrid.rebuild(G.enemies);
  for(let i=G.bullets.length-1;i>=0;i--){
    const b=G.bullets[i]; b.life-=dt;
    if(b.homing){
      let tgt=null,bd=300*300;
      G.enemies.forEach(e=>{ if(!e.dead&&(e.markT||0)>0){ const d=dist2(e,b); if(d<bd){bd=d;tgt=e;} } });
      if(!tgt){ bd=300*300; G.enemies.forEach(e=>{ if(!e.dead){ const d=dist2(e,b); if(d<bd){bd=d;tgt=e;} } }); }
      if(tgt){ const ta=Math.atan2(tgt.y-b.y,tgt.x-b.x), ca=Math.atan2(b.vy,b.vx);
        let da=ta-ca; while(da>Math.PI)da-=2*Math.PI; while(da<-Math.PI)da+=2*Math.PI;
        const na=ca+clamp(da,-0.09,0.09)*1.6, sp=Math.hypot(b.vx,b.vy);
        b.vx=Math.cos(na)*sp; b.vy=Math.sin(na)*sp; }
    }
    b.x+=b.vx*dt; b.y+=b.vy*dt;
    let kill=b.life<=0;
    if(b.boomerang&&!P.dead){
      b.traveled=(b.traveled||0)+Math.hypot(b.vx,b.vy)*dt;
      if(!b.returned&&b.traveled>250){ b.returned=true; b.hitTargets?.clear(); }
      if(b.returned){ const ta=Math.atan2(P.y-b.y,P.x-b.x), sp=Math.hypot(b.vx,b.vy)||1;
        b.vx+=(Math.cos(ta)*sp-b.vx)*Math.min(1,dt*7); b.vy+=(Math.sin(ta)*sp-b.vy)*Math.min(1,dt*7);
        const nl=Math.hypot(b.vx,b.vy)||1; b.vx=b.vx/nl*sp; b.vy=b.vy/nl*sp;
        if(Math.hypot(P.x-b.x,P.y-b.y)<22) kill=true; }
    }
    if(tileAt(b.x,b.y)>=1) kill=true;
    if(!kill){
      for(const e of missileGrid.near(b.x,b.y,85+b.r)){
        if(e.dead||b.hitTargets?.has(e)) continue;
        const rr=e.r+b.r;
        if((e.x-b.x)**2+(e.y-b.y)**2<rr*rr){
          if(!b.hitTargets&&(b.pierce>0||b.boomerang)) b.hitTargets=new Set();
          if(b.hitTargets) b.hitTargets.add(e);
          if(b.splash){
            burst(b.x,b.y,14,'#ffb84d'); addRing(b.x,b.y,'#ff8a5c',b.splash);
            G.enemies.forEach(o=>{ if(!o.dead&&dist2(o,b)<b.splash*b.splash){
              if(b.burn){ o.burnT=Math.max(o.burnT,b.burn); o.burnTick=0.4; }
              runeImpact(o,b,false,b.dmg);
              tdDamage(o,b.dmg,Math.atan2(b.vy,b.vx),0,b.knock,b.from);
            } });
            cam.shake=Math.min(cam.shake+2,7);
          } else {
            let wasCrit=Math.random()<G.buffs.crit+(b.crit||0);
            let dmg=b.dmg*(wasCrit?(G.buffs.critMul||2):1);
            if(P.stealth>0&&b.from==='p'){ dmg*=1.8; P.stealth=0; }
            if(P.backstabT>0&&b.from==='p'){ dmg*=2; wasCrit=true; P.backstabT=0; addText(e.x,e.y-e.r-30,'背刺暴击！','#7fe8a8',14); }
            if(wasCrit) addText(e.x,e.y-e.r-16,'暴击!','#f5c542');
            if(b.slow) e.slowT=Math.max(e.slowT,b.slow);
            if(b.freeze&&!e.boss) e.freezeT=Math.max(e.freezeT,b.freeze);
            if(b.burn){ e.burnT=b.burn; e.burnTick=0.4; }
            if(b.poison){ e.poisonT=b.poison; e.poisonTick=0.4; }
            if(b.burn){ burst(e.x,e.y,9,'#ff6b4a'); addDecal(e.x,e.y,'scorch'); }
            else if(b.slow){ burst(e.x,e.y,8,'#7fd8ff'); addDecal(e.x,e.y,'frost'); }
            else if(b.poison){ burst(e.x,e.y,8,'#57d977'); }
            else if(b.wtype==='bow'){ burst(e.x,e.y,7,'#a92c31'); burst(e.x,e.y,4,'#e5484d'); }
            else burst(e.x,e.y,5,b.color);
            runeImpact(e,b,wasCrit,dmg);
            tdDamage(e,dmg,Math.atan2(b.vy,b.vx),b.chain||0,b.knock,b.from);
            if(b.mark){ e.markT=b.mark; addText(e.x,e.y-e.r-24,'🎯 索命印记','#ff5d7a',11); addRing(e.x,e.y,'#ff5d7a',26); }
            if(b.frostBurst&&Math.random()<0.3){ addRing(e.x,e.y,'#7fd8ff',74); burst(e.x,e.y,10,'#7fd8ff');
              G.enemies.slice().forEach(o=>{ if(!o.dead&&o!==e&&dist2(o,e)<74*74){ o.slowT=Math.max(o.slowT,1.6); tdDamage(o,b.dmg*0.4,Math.atan2(o.y-e.y,o.x-e.x),0,2,b.from); } }); }
            if(b.vamp&&Math.random()<b.vamp&&P.hp<P.maxhp&&!P.dead){ P.hp++; addText(P.x,P.y-24,'吸血 +1','#ff8a9d'); }
          }
          if(b.pierce>0){ b.pierce--; } else kill=true;
          break;
        }
      }
    }
    if(kill) G.bullets.splice(i,1);
  }
  for(let i=G.ebullets.length-1;i>=0;i--){
    const b=G.ebullets[i]; b.life-=dt;
    b.x+=b.vx*dt; b.y+=b.vy*dt;
    let kill=b.life<=0;
    if(tileAt(b.x,b.y)>=1) kill=true;
    if(!kill&&b.coreDamage&&dist2(b,G.core)<(b.r+G.core.r)**2){
      tdHurtCore(b.coreDamage);
      kill=true;
    }
    if(!kill&&!P.dead){
      const rr=P.r+b.r;
      if((P.x-b.x)**2+(P.y-b.y)**2<rr*rr){
        if(b.kind==='web'){ P.webT=1.3; addText(P.x,P.y-24,'蛛网缠身！','#c9f5d4'); burst(P.x,P.y,6,'#c9f5d4'); }
        else hurtPlayer(b.dmg);
        kill=true;
      }
    }
    if(!kill){
      for(const a of G.allies){
        if(a.dead) continue;
        const rr=a.r+b.r;
        if((a.x-b.x)**2+(a.y-b.y)**2<rr*rr){ a.hp-=6; burst(a.x,a.y,3,'#e5484d'); if(a.hp<=0) a.dead=true; kill=true; break; }
      }
    }
    if(kill) G.ebullets.splice(i,1);
  }
}
/* ---- 塔防：主更新 ---- */
function updateTD(dt){
  if(!G||G.state!=='play') return;
  if((G.tdTalentPending||0)>0&&!$('tdPanel').classList.contains('on')){ G.tdTalentPending--; openTDPanel('talent'); return; }
  G.time+=dt;
  if(G.introT>0){ G.introT-=dt; cam.shake=Math.max(cam.shake,3); if(G.introT<=0){ const bi=$('bossIntro'); if(bi) bi.classList.remove('on'); } return; }
  if((G.execT||0)>0) G.execT-=dt;
  updateThreats(dt);
  G.towerChargeT=Math.max(0,(G.towerChargeT||0)-dt);
  if(G.streakT>0){ G.streakT-=dt; if(G.streakT<=0) G.streak=0; }
  if(G.hitmarks) G.hitmarks=G.hitmarks.filter(m=>{ m.t-=dt; return m.t>0; });
  /* Boss 毒雾：站在雾里持续掉血（主角与友军） */
  if(G.fogs) G.fogs.forEach(f=>{ f.t-=dt;
    if(!P.dead&&Math.hypot(P.x-f.x,P.y-f.y)<f.r){ f.tick=(f.tick||0)-dt; if(f.tick<=0){ f.tick=0.6; hurtPlayer(1); addText(P.x,P.y-24,'毒雾！','#7fe8a8',11); } }
    G.allies.forEach(a=>{ if(!a.dead&&Math.hypot(a.x-f.x,a.y-f.y)<f.r){ a.hp-=dt*7; if(a.hp<=0) a.dead=true; } });
    if(Math.random()<0.4) G.parts.push({kind:'ambient',x:f.x+rnd(-f.r,f.r)*0.7,y:f.y+rnd(-f.r,f.r)*0.5,vx:rnd(-4,4),vy:rnd(-16,-8),t:0.8,max:0.8,color:'#57d977',size:rnd(2.4,4.4)});
  });
  if(G.fogs) G.fogs=G.fogs.filter(f=>f.t>0);
  if(G.bannerT>0) G.bannerT-=dt;
  G.coreFlash=Math.max(0,G.coreFlash-dt);
  /* 波次流程 */
  if(G.phase==='prep'){
    G.prepT-=dt;
    if(G.prepT<=3.2&&G.prepT>0&&G.nextWave) tdSetHint('下一波 · '+G.nextWave.profile.name+' · '+G.nextWave.gates[0].name+'主攻 · '+tdPreviewText());
    if(G.prepT<=0) tdStartWave(false);
  } else if(G.phase==='wave'){
    if(G.queue.length){
      G.spawnT-=dt;
      if(G.spawnT<=0){
        const entry=G.queue.shift();
        G.spawnT=G.queue[0]?.gap||0;
        if(entry.kind==='BOSS') tdSpawnBoss(entry.gate); else tdSpawnEnemy(entry.kind,null,entry.gate);
      }
    } else if(!G.enemies.some(e=>!e.dead)){
      G.waveDone=G.wave; dailyProg('td',G.waveDone);
      if(G.waveDone>META.tdBest){ META.tdBest=G.waveDone; savePersist(); }
      let bonus=20+G.wave*4, extra='';
      G.buildings.forEach(b=>{
        const d=TD_DEFS[b.type]; if(!d) return;
        if(d.waveGold){ const g=d.waveGold+(b.lv-1)*8; bonus+=g; extra+=' 金币矿+'+g; }
        if(d.coreHeal){ const heal=d.coreHeal+(b.lv-1)*10; G.core.hp=Math.min(G.core.maxhp,G.core.hp+heal); extra+=' 能量井回'+heal; }
      });
      if(G.wave%3===0){ bonus+=60; extra+=' · 循环大奖励 +60'; }
      G.coins+=bonus; G.goldEarned+=bonus;
      tdShowSummary(bonus);
      G.phase='prep'; G.prepT=10;
      tdMakePreview();
      if(G.waveDone%10===0){ G.milePending=G.waveDone; setTimeout(()=>{ if(G&&G.td&&G.state==='play'&&G.milePending){ G.milePending=0; openTDPanel('mile'); } },700); }
      const nb=G.wave+1;
      if(nb%3===0){ G.banner='⚠ 下一波 Boss「'+tdBossFor(nb).def.name+'」来袭，做好准备！'; G.bannerT=3.4; sfx.boss(); }
      else { G.banner='第 '+G.wave+' 波守住了！+'+bonus+' 金币'; G.bannerT=2.4; }
      tdSetHint('过波奖励 +'+bonus+' 金币'+extra+' · 备战 '+Math.ceil(G.prepT)+' 秒');
      sfx.level();
      updateTDHud(true);
    }
  }
  /* 玩家 */
  if(P.dead){
    P.respawnT-=dt;
    tdSetHint('复活倒计时 '+Math.max(0,P.respawnT).toFixed(0)+' 秒 · 守住能量水晶！');
    if(P.respawnT<=0){ P.dead=false; P.hp=P.maxhp; P.armor=P.maxar; P.invuln=1.5; P.x=G.core.x+72; P.y=G.core.y; P.face=0; burst(P.x,P.y,16,'#7fe8ff'); addRing(P.x,P.y,'#7fe8ff',40); showToast('复活！继续守'); tdSetHint(''); }
  } else {
    let mv=keysMove();
    if(stickL.active&&(Math.abs(stickL.dx)>0.06||Math.abs(stickL.dy)>0.06)){ mv=stickVec(); }
    const wellAura=G.buildings.some(b=>b.type==='well'&&Math.hypot(b.x-P.x,b.y-P.y)<120)?1.5:1;
    const spd=P.speed*G.buffs.speed*comboSpdMul()*(P.stealth>0?1.3:1)*((P.webT||0)>0?0.55:1);
    P.webT=Math.max(0,(P.webT||0)-dt);
    if(P.rollT>0){ P.rollT-=dt; moveEntity(P,P.rollDx*600*dt,P.rollDy*600*dt); }
    else moveEntity(P,mv.x*spd*dt,mv.y*spd*dt);
    /* 玩家与建筑/能量水晶的实体碰撞推出 */
    G.buildings.forEach(b=>{ const d=TD_DEFS[b.type]; if(!d||!d.solid) return; const rr=P.r+b.r, dx=P.x-b.x, dy=P.y-b.y, dd=Math.hypot(dx,dy); if(dd>0.01&&dd<rr){ P.x=b.x+dx/dd*rr; P.y=b.y+dy/dd*rr; } });
    { const c=G.core, rr=P.r+c.r-6, dx=P.x-c.x, dy=P.y-c.y, dd=Math.hypot(dx,dy); if(dd>0.01&&dd<rr){ P.x=c.x+dx/dd*rr; P.y=c.y+dy/dd*rr; } }
    if(mv.x||mv.y){ P.walkT+=dt*10; P.dustT=(P.dustT||0)-dt; if(P.dustT<=0){ P.dustT=0.14; G.parts.push({x:P.x+rnd(-6,6),y:P.y+13,vx:rnd(-14,14),vy:rnd(-26,-8),t:0.34,max:0.34,color:'rgba(190,175,150,.8)',size:rnd(2,3.6)}); } }
    P.energy=Math.min(P.maxen,P.energy+dt*(P.weapon.type==='staff'?13:11)*G.buffs.enRegen*wellAura);
    let firing=false;
    if(SETTINGS.autoFire) firing=autoAim(true);
    else if(stickR.active&&(Math.abs(stickR.dx)>0.25||Math.abs(stickR.dy)>0.25)){
      P.face=Math.atan2(stickR.dy,stickR.dx); firing=true;
      if(SETTINGS.aimAssist){ const ne=(()=>{ let best=null,bd=340*340; G.enemies.forEach(e=>{ if(!e.dead){ const d=dist2(e,P); if(d<bd){bd=d;best=e;} } }); return best; })();
        if(ne){ const ta=angTo(P,ne); let da=ta-P.face; while(da>Math.PI)da-=2*Math.PI; while(da<-Math.PI)da+=2*Math.PI; if(Math.abs(da)<0.6) P.face=ta; } }
    } else if(mouse.down){
      const wx=cam.x+mouse.x, wy=cam.y+mouse.y;
      P.face=Math.atan2(wy-P.y,wx-P.x); firing=true;
    } else {
      if(mv.x||mv.y) P.face=Math.atan2(mv.y,mv.x);
    }
    if(firing&&!SETTINGS.autoFire&&!targetInAim(true)) firing=false;
    G.aiming=firing;
    if(firing) tdShoot(dt); else P.fireCd=Math.min(P.fireCd,0.05);
    if(P.stealth>0&&firing) P.stealth=0;
    /* 通用计时（与地牢一致）：翻滚冷却 / 三段攻击 / 举盾 / 背刺 / 法阵 */
    P.hurtLean=Math.max(0,(P.hurtLean||0)-dt); P.rollCd=Math.max(0,(P.rollCd||0)-dt);
    P.atkStageT=Math.max(0,(P.atkStageT||0)-dt); if(P.atkStageT<=0) P.atkStage=0;
    P.shieldT=Math.max(0,(P.shieldT||0)-dt); P.backstabT=Math.max(0,(P.backstabT||0)-dt);
    if(P.rollT<=0) P.rollBonusT=Math.max(0,(P.rollBonusT||0)-dt);
    if(mv.x||mv.y) P.idleT=0; else P.idleT=(P.idleT||0)+dt;
    if(P.circle){ P.circle.t-=dt; if(P.circle.t<=0){ P.circle=null; P.inCircle=false; } else { P.inCircle=Math.hypot(P.x-P.circle.x,P.y-P.circle.y)<P.circle.r; if(P.inCircle) P.energy=Math.min(P.maxen,P.energy+26*dt); } }
    /* 主角强化：龙之心回血 / 雷霆新星 / 守护光盾充能 / 荆棘光环 */
    if(G.buffs.regen>0&&P.hp<P.maxhp) P.hp=Math.min(P.maxhp,P.hp+G.buffs.regen*dt);
    if(G.skills.nova){
      G.novaT-=dt;
      if(G.novaT<=0){
        G.novaT=Math.max(4.5,7-0.5*(G.skills.nova-1));
        const targets=G.enemies.filter(e=>!e.dead).sort((a,b)=>dist2(a,P)-dist2(b,P)).slice(0,2+G.skills.nova);
        targets.forEach(e=>{ G.parts.push({x:e.x,y:e.y-30,kind:'bolt',t:0.18,max:0.18}); G.parts.push({kind:'arc',x:P.x,y:P.y-10,x2:e.x,y2:e.y-e.r*0.4,t:0.16,max:0.16}); tdDamage(e,(12+9*G.skills.nova)*G.buffs.dmg,0,0); });
        if(targets.length) beep(880,0.08,'square',0.025,-200);
      }
    }
    if(G.skills.guardian&&!G.shieldUp){ G.shieldT-=dt; if(G.shieldT<=0){ G.shieldUp=true; addText(P.x,P.y-28,'光盾就绪','#7fe8ff',12); addRing(P.x,P.y,'#7fe8ff',30); } }
    if(G.buffs.thornDps>0){
      G.enemies.forEach(e=>{ if(!e.dead&&dist2(e,P)<62*62){ e.hp-=G.buffs.thornDps*dt; if(e.hp<=0) tdKill(e); } });
    }
  }
  P.hurtT=Math.max(0,P.hurtT-dt); P.invuln=Math.max(0,P.invuln-dt);
  P.skillCd=Math.max(0,P.skillCd-dt); P.dual=Math.max(0,P.dual-dt); P.stealth=Math.max(0,P.stealth-dt);
  P.swingT=Math.max(0,P.swingT-dt); P.recoil=Math.max(0,(P.recoil||0)-dt*7);
  P.armorDelay-=dt;
  if(P.armorDelay<=0&&P.armor<P.maxar) P.armor=Math.min(P.maxar,P.armor+dt*0.66);
  /* 祭坛治疗 */
  G.buildings.forEach(b=>{
    if(b.type==='altar'){
      const d=TD_DEFS.altar, rr=d.healR*(1+0.12*(b.lv-1));
      if(!P.dead&&Math.hypot(P.x-b.x,P.y-b.y)<rr&&P.hp<P.maxhp) P.hp=Math.min(P.maxhp,P.hp+dt*(1+0.4*(b.lv-1)));
      G.core.hp=Math.min(G.core.maxhp,G.core.hp+dt*0.6*b.lv*(b.evolved?1.8:1));
      if(b.evolved&&!P.dead&&dist2(P,b)<rr*rr) P.armor=Math.min(P.maxar,P.armor+dt*1.15);
    }
  });
  /* 建筑：塔攻击 / 军营出兵 / 陷阱触发 */
  let watchList=G.buildings.filter(b=>b.type==='watch');
  G.buildings.forEach(b=>{
    const d=TD_DEFS[b.type]; if(!d||b.type==='slot') return;
    const branch=b.evolved?AbyssWatch.evolutions[b.type]:null;
    if(d.range){
      b.cd-=dt;
      let aura=1, auraD=1;
      if(b.type!=='watch') watchList.forEach(w=>{ if(Math.hypot(w.x-b.x,w.y-b.y)<TD_DEFS.watch.aura){ aura=1.35; auraD=1.2; } });
      const range=tdEffRange(b)*aura;
      if(b.cd<=0){
        let tgt=null,bd=1e18;
        G.enemies.forEach(e=>{ if(e.dead||e.stealthOn) return; const dd=dist2(e,b); if(dd<range*range){ const dc=dist2(e,G.core); if(dc<bd){bd=dc;tgt=e;} } });
        if(tgt){
          b.cd=d.rate*(branch?.rate||1);
          b.face=Math.atan2(tgt.y-(b.y-16),tgt.x-b.x);
          if(branch){ addRing(b.x,b.y-14,branch.color,21); b.flashT=.15; }
          const dmg=tdEffDmg(b)*auraD;
          if(b.type==='mage') G.parts.push({kind:'ambient',x:b.x,y:b.y-24,vx:0,vy:-8,t:0.3,max:0.3,color:'#c39bff',size:3});
          G.bullets.push({x:b.x,y:b.y-16,vx:Math.cos(b.face)*(b.type==='cannon'?430:560),vy:Math.sin(b.face)*(b.type==='cannon'?430:560),
            dmg, r:b.type==='cannon'?6:4, color:branch?.color||(b.type==='mage'?'#c39bff':(b.type==='cannon'?'#ffb84d':(b.type==='thunder'?'#ffe066':'#ffd94d'))),
            pierce:branch?.pierce||0, hitTargets:branch?.pierce?new Set():null, slow:branch?.slow||d.slow||0, freeze:branch?.freeze||0, burn:branch?.burn||0, homing:b.type==='mage'?0.05:0, poison:0, chain:branch?.chain||d.chain||0, vamp:0, crit:0,
            life:range/520+0.15, from:'t:'+b.type, wtype:b.type==='mage'||b.type==='thunder'?'staff':'bow', icon:b.type==='cannon'?'firebow':'bow', knock:b.type==='cannon'?5:0, splash:b.type==='cannon'?(branch?.splash||d.splash)*(1+0.15*(b.lv-1)):0});
          if(b.type==='cannon'){ cam.shake=Math.min(cam.shake+0.7,4); burst(b.x+Math.cos(b.face)*18,b.y-16+Math.sin(b.face)*18,3,'#ffb84d'); }
        }
      }
    }
    if(b.type==='barracks'){
      b.spawnT-=dt;
      if(b.spawnT<=0){
        b.spawnT=b.evolved?7:10;
        const alive=G.allies.filter(a=>!a.dead).length;
        let made=0;
        for(let i=0;i<3&&alive+made<30;i++){ G.allies.push({kind:b.evolved?'revenant':'gwar',x:b.x+rnd(-20,20),y:b.y+22+rnd(-6,6),r:11,hp:26+8*(b.lv-1)+(b.evolved?12:0),maxhp:26+8*(b.lv-1)+(b.evolved?12:0),dmg:7+2*(b.lv-1)+(b.evolved?3:0),atkCd:0,dead:false,phase:rnd(0,6)}); made++; }
        for(let i=0;i<2&&alive+made<30;i++){ G.allies.push({kind:'garch',x:b.x+rnd(-20,20),y:b.y+26+rnd(-6,6),r:11,hp:18+5*(b.lv-1),maxhp:18+5*(b.lv-1),dmg:6+2*(b.lv-1),atkCd:rnd(0,0.5),dead:false,phase:rnd(0,6)}); made++; }
        if(made) burst(b.x,b.y+20,8,'#a8e063');
      }
    }
    if(b.type==='spike'||b.type==='frost'||b.type==='poison'){
      b.trigCd-=dt;
      if(b.type==='spike'){ /* 连发次数恢复：次数用完后每 3 秒回 1 次（上限 3 + 升级×2） */
        const maxCh=3+(b.lv-1)*2;
        if(b.charges<maxCh){ b.chargeT+=dt; if(b.chargeT>=3){ b.chargeT=0; b.charges++; } }
      }
      if(b.type==='poison'&&b.cloudT>0){
        b.cloudT-=dt;
        G.enemies.forEach(e=>{ if(!e.dead&&dist2(e,b)<d.trigR*d.trigR){ e.poisonT=Math.max(e.poisonT,0.6); } });
        if(Math.random()<0.3) G.parts.push({kind:'ambient',x:b.x+rnd(-30,30),y:b.y+rnd(-16,10),vx:rnd(-4,4),vy:rnd(-16,-8),t:0.7,max:0.7,color:'#57d977',size:rnd(2.4,4.4)});
      }
      if(b.trigCd<=0){
        const trigR=b.type==='spike'?30:(d.trigR||56);
        const nearE=G.enemies.some(e=>!e.dead&&dist2(e,b)<trigR*trigR);
        if(nearE){
          if(b.type==='spike'){ if(b.charges<=0) return; b.charges--; G.enemies.forEach(e=>{ if(!e.dead&&dist2(e,b)<34*34) tdDamage(e,tdEffDmg(b),Math.atan2(e.y-b.y,e.x-b.x),0,3,'t:spike'); }); burst(b.x,b.y,10,'#e8e6da'); b.trigCd=0.45; sfx.hit(); }
          else if(b.type==='frost'){ G.enemies.forEach(e=>{ if(!e.dead&&dist2(e,b)<d.trigR*d.trigR){ e.freezeT=Math.max(e.freezeT,d.freeze*(1+0.25*(b.lv-1))); e.slowT=Math.max(e.slowT,1); } }); addRing(b.x,b.y,'#7fd8ff',d.trigR); burst(b.x,b.y,12,'#7fd8ff'); b.trigCd=d.cd; }
          else if(b.type==='poison'){ b.cloudT=d.dur; b.trigCd=d.cd+d.dur; burst(b.x,b.y,10,'#57d977'); }
        }
      }
    }
    if(b.type==='barrel'){
      if(G.enemies.some(e=>!e.dead&&dist2(e,b)<24*24)) tdExplodeBarrel(b);
    }
  });
  G.buildings=G.buildings.filter(b=>!b.dead);
  /* 拒马/沼泽区域效果 */
  G.enemies.forEach(e=>{
    if(e.dead) return;
    e.zoneSlow=0;
    for(const b of G.buildings){
      const d=TD_DEFS[b.type];
      if(b.type==='swamp'&&dist2(e,b)<d.slowR*d.slowR) e.zoneSlow=Math.max(e.zoneSlow,0.5);
      if(b.type==='barricade'&&dist2(e,b)<d.slowR*d.slowR){ e.zoneSlow=Math.max(e.zoneSlow,0.4); e.hp-=d.thorn*(1+0.3*(b.lv-1))*dt; if(e.hp<=0){ tdKill(e); break; } }
    }
  });
  /* 友军 */
  G.allies.forEach(a=>{
    if(a.dead) return;
    a.atkCd-=dt;
    if(a.lifeT!==undefined){ a.lifeT-=dt; if(a.lifeT<=0){ a.dead=true; return; } }
    /* 友军动态追踪：步频按真实位移推进，攻击瞬间触发前冲/后坐 */
    { const _mx=a.x-(a._lx==null?a.x:a._lx), _my=a.y-(a._ly==null?a.y:a._ly); a._lx=a.x; a._ly=a.y;
      const _md=Math.hypot(_mx,_my); a.walkPh=(a.walkPh||0)+_md*0.115; a.moveAmt=_md>0.02?Math.min(1,_md*2.4):Math.max(0,(a.moveAmt||0)-dt*6);
      a.lungeT=Math.max(0,(a.lungeT||0)-dt); }
    let tgt=null,bd=1e18;
    G.enemies.forEach(e=>{ if(!e.dead&&!(a.kind!=='garch'&&e.kind==='fly')){ const dd=dist2(e,a); if(dd<bd){bd=dd;tgt=e;} } });
    if(!tgt) return;
    const dist=Math.sqrt(bd), ang=Math.atan2(tgt.y-a.y,tgt.x-a.x); a.faceA=ang;
    if(a.kind!=='garch'){
      if(dist>tgt.r+a.r+4){ const mx=Math.cos(ang)*118*dt, my=Math.sin(ang)*118*dt; const ox=a.x,oy=a.y; a.x+=mx; a.y+=my; if(tileAt(a.x,a.y)>=1){ a.x=ox; a.y=oy; } }
      else if(a.atkCd<=0){ a.atkCd=0.7; a.lungeT=0.2; a.lungeA=ang; a.lungeAmp=5.5; tdDamage(tgt,a.dmg,ang,0,2); }
    } else {
      if(dist>200){ const mx=Math.cos(ang)*104*dt, my=Math.sin(ang)*104*dt; const ox=a.x,oy=a.y; a.x+=mx; a.y+=my; if(tileAt(a.x,a.y)>=1){ a.x=ox; a.y=oy; } }
      else if(a.atkCd<=0){ a.atkCd=0.95; a.lungeT=0.16; a.lungeA=ang; a.lungeAmp=-3; G.bullets.push({x:a.x,y:a.y-8,vx:Math.cos(ang)*520,vy:Math.sin(ang)*520,dmg:a.dmg,r:3.4,color:'#a8e063',pierce:0,slow:0,burn:0,homing:0,poison:0,chain:0,vamp:0,crit:0,life:0.55,from:'ally',wtype:'bow',icon:'bow',knock:0,splash:0}); }
      /* 飞行怪（飞翼魔）只有弓手能打，战士够不着 */
    }
  });
  G.allies=G.allies.filter(a=>!a.dead);
  /* 敌人 */
  const c=G.core;
  flockGrid.rebuild(G.enemies);
  G.enemies.forEach(e=>{
    if(e.dead) return;
    e.hitT=Math.max(0,e.hitT-dt); e.hurtLean=Math.max(0,(e.hurtLean||0)-dt); e.atkCd-=dt; e.shootCd-=dt;
    /* Boss 架势崩坏：踉跄 2 秒动不了，伤害翻倍（与地牢一致） */
    if((e.staggerT||0)>0){ e.staggerT-=dt;
      if(Math.random()<dt*7) G.parts.push({x:e.x+rnd(-15,15),y:e.y-e.r-9,vx:0,vy:-13,t:0.4,max:0.4,color:'#ffe066',size:2.6});
      return; }
    if(e.burnT>0){ e.burnT-=dt; e.burnTick-=dt; if(e.burnTick<=0){ e.burnTick=0.5; e.hp-=3; addText(e.x,e.y-e.r-4,'3','#ff8a5c'); if(e.hp<=0){ tdKill(e); return; } } }
    if(e.poisonT>0){ e.poisonT-=dt; e.poisonTick-=dt; if(e.poisonTick<=0){ e.poisonTick=0.5; e.hp-=2; addText(e.x,e.y-e.r-4,'毒 2','#7fe8a8'); if(e.hp<=0){ tdKill(e); return; } } }
    if(e.slowT>0) e.slowT-=dt;
    if((G.execT||0)>0) return; /* 处决时间：全场敌人冻结 */
    /* 词缀行为（塔防）：回血 / 瞬移（闪到水晶侧方）/ 刷怪源（祭司周期生小怪） */
    e.scatterT=Math.max(0,(e.scatterT||0)-dt); e.markT=Math.max(0,(e.markT||0)-dt);
    if(e.affix==='regen'&&e.hp<e.maxhp){ e.hp=Math.min(e.maxhp,e.hp+e.maxhp*0.025*dt); if(Math.random()<dt*2) G.parts.push({kind:'ambient',x:e.x+rnd(-8,8),y:e.y-14,vx:0,vy:-14,t:0.5,max:0.5,color:'#57d977',size:2.2}); }
    affixPassive(e,dt);
    if(e.affix==='blink'){ e.blinkT=(e.blinkT==null?3:e.blinkT)-dt;
      if(e.blinkT<=0){ e.blinkT=rnd(2.8,4.2); burst(e.x,e.y,8,'#b07fe8');
        const ba=rnd(0,6.28), bx=G.core.x+130+Math.cos(ba)*40, by=G.core.y+Math.sin(ba)*110;
        e.x=clamp(bx,TILE*1.4,TD_W*TILE-TILE*1.4); e.y=clamp(by,TILE*1.4,TD_H*TILE-TILE*1.4); e._sx=e.x; e._sy=e.y; e.route=null; burst(e.x,e.y,8,'#b07fe8'); addText(e.x,e.y-e.r-16,'瞬移！','#c39bff',11); } }
    if(e.affix==='source'){ e.srcT=(e.srcT==null?5:e.srcT)-dt;
      if(e.srcT<=0){ e.srcT=7; if(G.enemies.filter(o=>!o.dead).length<26){ const s=tdSpawnEnemy('slime',e); s.x=e.x+rnd(-30,30); s.y=e.y+rnd(-30,30); s.affix=null; addText(e.x,e.y-e.r-16,'刷怪！','#ffd94d',11); } } }
    /* 角色动态追踪：步频按真实位移推进；atkCd/shootCd 跳变=刚出手，触发攻击前冲/施法后坐 */
    { const _mx=e.x-(e._lx==null?e.x:e._lx), _my=e.y-(e._ly==null?e.y:e._ly); e._lx=e.x; e._ly=e.y;
      const _md=Math.hypot(_mx,_my); e.walkPh=(e.walkPh||0)+_md*0.115; e.moveAmt=_md>0.02?Math.min(1,_md*2.4):Math.max(0,(e.moveAmt||0)-dt*6);
      if(e._pa===undefined){ e._pa=e.atkCd; e._ps=e.shootCd; }
      if(e.atkCd>e._pa+0.35) e.lungeT=0.22; if(e.shootCd>e._ps+0.35) e.castT=0.2;
      e._pa=e.atkCd; e._ps=e.shootCd; e.lungeT=Math.max(0,(e.lungeT||0)-dt); e.castT=Math.max(0,(e.castT||0)-dt); }
    e.runeFreezeUntil=Math.max(0,(e.runeFreezeUntil||0)-dt);
    if(e.freezeT>0){ e.freezeT-=dt; return; }
    /* Boss 技能：召唤 / 弹幕 / 重砸 + 新增 跳砸水晶 / 冲锋撞建筑 / 放毒雾（轮换释放） */
    if(e.roster&&tdRosterCast(e,dt)) return;
    if(e.boss&&e.bossDef&&!e.roster){
      bossPressure(e,dt);
      const furious=e.hp<=e.maxhp*.45;
      if(furious&&!e.abyssPhase){
        e.abyssPhase=true; addRing(e.x,e.y,'#f29877',96);
        burst(e.x,e.y,19,'#f29877'); addText(e.x,e.y-e.r-25,'深渊觉醒','#ffd099',18);
      }
      e.abilT-=dt*(e.abyssPhase?1.18:1);
      if(e.abilT<=0){
        const ab=e.bossDef.ability;
        e.abilAlt=!e.abilAlt;
        if(ab==='summon'){ e.abilT=6; for(let i=0;i<2;i++){ const s=tdSpawnEnemy(pick(['skeleton','slime']),e); s.x=e.x+rnd(-40,40); s.y=e.y+rnd(-40,40); } addText(e.x,e.y-e.r-22,'召唤仆从！','#e8e6da',14); }
        else if(ab==='shield'){ e.abilT=6.5; e.shieldHp=Math.round(e.maxhp*0.25); addText(e.x,e.y-e.r-22,'圣光护盾！先打破它','#ffe98a',14); addRing(e.x,e.y,'#7fe8ff',56); }
        else if(ab==='radial'){
          if(e.abilAlt){ e.abilT=5.2; G.fogs.push({x:e.x-40,y:e.y,r:74,t:5.5,tick:0}); addText(e.x,e.y-e.r-22,'毒雾弥漫！','#7fe8a8',14); burst(e.x,e.y,12,'#57d977'); }
          else { e.abilT=4.2; for(let i=0;i<10;i++){ const aa=i/10*Math.PI*2+G.time; G.ebullets.push({x:e.x,y:e.y,vx:Math.cos(aa)*175,vy:Math.sin(aa)*175,dmg:1,r:5,color:'#ff5d7a',life:3.2}); } beep(120,0.2,'sawtooth',0.05,-40); }
        }
        else if(ab==='slam'){
          if(e.abilAlt){ /* 冲锋撞建筑：直线撞向最近的建筑，撞上造成重伤 */
            e.abilT=5.4;
            let tb=null,bd=1e18; G.buildings.forEach(b=>{ if(b.type!=='slot'){ const dd=dist2(e,b); if(dd<bd){bd=dd;tb=b;} } });
            const tgt=tb||c, ca=Math.atan2(tgt.y-e.y,tgt.x-e.x);
            for(let stp=0;stp<7;stp++) tdMoveEnemy(e,Math.cos(ca)*22,Math.sin(ca)*22);
            burst(e.x,e.y,10,'#ffb84d'); cam.shake=Math.min(cam.shake+5,10);
            if(tb&&Math.hypot(tb.x-e.x,tb.y-e.y)<tb.r+e.r+8){ tb.hp-=34; tb.flashT=0.25; burst(tb.x,tb.y,10,'#c9a06a'); addText(e.x,e.y-e.r-22,'冲锋撞塔！','#ff8a5c',14); if(tb.hp<=0){ tb.dead=true; addText(tb.x,tb.y-18,TD_DEFS[tb.type].name+' 被撞毁！','#ff8a8a',13); } }
            else addText(e.x,e.y-e.r-22,'冲锋！','#ff8a5c',14);
          } else { e.abilT=5; addRing(e.x,e.y,'#ff8a5c',96); cam.shake=Math.min(cam.shake+5,10);
            if(Math.hypot(c.x-e.x,c.y-e.y)<110) tdHurtCore(14);
            G.allies.forEach(a=>{ if(!a.dead&&Math.hypot(a.x-e.x,a.y-e.y)<96){ a.hp-=16; if(a.hp<=0) a.dead=true; } });
            addText(e.x,e.y-e.r-22,'重砸！','#ff8a5c',14); }
        }
        else if(ab==='split'){
          if(e.abilAlt){ /* 跳砸水晶：高高跳起砸向水晶旁，逼主角走位拦截 */
            e.abilT=5.6;
            burst(e.x,e.y,8,'#7fe8a8');
            e.x=c.x+118+rnd(-14,14); e.y=c.y+rnd(-36,36); e._sx=e.x; e._sy=e.y; e.route=null;
            addRing(e.x,e.y,'#ff8a5c',84); burst(e.x,e.y,16,'#ff8a5c'); cam.shake=Math.min(cam.shake+7,11);
            if(Math.hypot(P.x-e.x,P.y-e.y)<84&&!P.dead){ hurtPlayer(1); }
            if(Math.hypot(c.x-e.x,c.y-e.y)<120) tdHurtCore(10);
            addText(e.x,e.y-e.r-24,'跳砸水晶！','#ff8a5c',15); sfx.boss();
          } else { e.abilT=5; for(let i=0;i<2;i++){ const s2=tdSpawnEnemy('slime',e); s2.x=e.x+rnd(-30,30); s2.y=e.y+rnd(-30,30); } addText(e.x,e.y-e.r-22,'分裂小史莱姆！','#7fe8a8',13); }
        }
        else e.abilT=5;
      }
    }
    /* 瘟疫祭司：周期性给周围怪回血 */
    if(e.kind==='priest'){
      e.healT-=dt;
      if(e.healT<=0){ e.healT=3; let healed=0;
        G.enemies.forEach(o=>{ if(!o.dead&&o!==e&&!o.boss&&dist2(o,e)<130*130&&o.hp<o.maxhp){ o.hp=Math.min(o.maxhp,o.hp+o.maxhp*0.12); healed++; G.parts.push({kind:'arc',x:e.x,y:e.y-8,x2:o.x,y2:o.y-8,t:0.2,max:0.2}); } });
        if(healed){ addText(e.x,e.y-e.r-18,'治疗 '+healed+' 只','#7fe8a8',11); addRing(e.x,e.y,'#57d977',40); }
      }
    }
    /* 隐身幽魂：周期性隐身，隐身时塔打不着（瞭望塔光环内会被照出来） */
    if(e.kind==='ghost'){
      e.stealthT-=dt;
      if(e.stealthT<=0){ e.stealthOn=!e.stealthOn; e.stealthT=e.stealthOn?2.2:3.4; if(e.stealthOn) burst(e.x,e.y,5,'#c39bff'); }
      if(e.stealthOn&&G.buildings.some(b=>b.type==='watch'&&Math.hypot(b.x-e.x,b.y-e.y)<TD_DEFS.watch.aura)) e.stealthOn=false;
    }
    let tgtX=c.x, tgtY=c.y;
    if(e.routeWave>=4){
      if(!e.route) tdRepath(e);
      let step=e.route[e.pathIndex];
      const reach=Math.max(5,e.spd*dt+1);
      if(step&&Math.hypot(step[0]-e.x,step[1]-e.y)<reach) step=e.route[++e.pathIndex];
      if(step) [tgtX,tgtY]=step;
    } else if(e.flank){
      const wx=(tdVortex().x+c.x)/2;
      if(e.x>wx+40){ tgtX=wx; tgtY=c.y+e.flank*118; } else e.flank=0;
    }
    const dCore=Math.hypot(c.x-e.x,c.y-e.y);
    const aCore=Math.atan2(tgtY-e.y,tgtX-e.x);
    /* 远程怪：够得着主角就射主角 */
    if((e.kind==='skeleton'||e.kind==='mage'||e.kind==='spider')&&!P.dead){
      const dP=Math.hypot(P.x-e.x,P.y-e.y);
      if(e.shootCd<=0&&dP<320){
        e.shootCd=EDEF[e.kind].shoot*rnd(0.85,1.2);
        const aP=Math.atan2(P.y-e.y,P.x-e.x), bs=e.kind==='mage'?200:250;
        if(e.kind==='spider') G.ebullets.push({x:e.x,y:e.y,vx:Math.cos(aP)*190,vy:Math.sin(aP)*190,dmg:0,r:6,color:'#c9f5d4',life:2.6,kind:'web'});
        else G.ebullets.push({x:e.x,y:e.y,vx:Math.cos(aP)*bs,vy:Math.sin(aP)*bs,dmg:e.elite?1.3:1,r:5,color:e.kind==='mage'?'#c39bff':'#e8e6da',life:3});
        beep(340,0.08,'square',0.02,-120);
      }
    }
    /* 移动与攻击目标：近身的友军 > 挡路建筑 > 能量水晶；主角贴身时也会挨打 */
    e.blockedBy=null;
    let actTarget=null;
    if(!P.dead&&Math.hypot(P.x-e.x,P.y-e.y)<e.r+P.r+5) actTarget='player';
    else {
      for(const a of G.allies){ if(!a.dead&&Math.hypot(a.x-e.x,a.y-e.y)<e.r+a.r+4){ actTarget=a; break; } }
    }
    if(actTarget==='player'){ if(e.atkCd<=0){ e.atkCd=e.elite?.92:.85; hurtPlayer(e.dmg); burst(P.x,P.y,5,'#e5484d'); } return; }
    if(actTarget){ if(e.atkCd<=0){ e.atkCd=0.8; actTarget.hp-=e.dmg*7; burst(actTarget.x,actTarget.y,4,'#e5484d'); if(actTarget.hp<=0) actTarget.dead=true; } return; }
    if(dCore<e.r+c.r+8){ if(e.atkCd<=0){ e.atkCd=e.elite?1.3:0.9; tdHurtCore(e.boss?(e.roster?Math.min(63,28+G.wave*.9):22):e.dmg*6); tdCountLeak(e); } return; }
    let auraSlow=0;
    if(G.skills.frost&&!P.dead){ const fr=90+18*(G.skills.frost-1); if(Math.hypot(P.x-e.x,P.y-e.y)<fr) auraSlow=0.35; }
    const slowMul=(e.slowT>0?0.45:1)*(1-(e.zoneSlow||0))*(1-auraSlow);
    let mx=Math.cos(aCore), my=Math.sin(aCore);
    if(e.kind==='bat'){ e.wob+=dt*6; mx+=Math.cos(e.wob)*0.4; my+=Math.sin(e.wob)*0.4; const l=Math.hypot(mx,my)||1; mx/=l; my/=l; }
    if(e.kind==='wolf'){
      e.pounceCd-=dt;
      if(e.pounceT>0){ e.pounceT-=dt; mx*=3; my*=3; }
      else if(e.pounceCd<=0&&dCore>110&&dCore<250){ e.pounceCd=rnd(2.2,3.4); e.pounceT=0.3; burst(e.x,e.y,4,'#cfc8bd'); }
    }
    /* 敌群聚合/散开（塔防）：怪群沿大道成团涌来，被打散再聚拢 */
    if(!e.boss&&e.kind!=='bat'&&e.kind!=='fly'&&!e.route?.[e.pathIndex]){ const f=flockForce(e); mx+=f.x*0.4; my+=f.y*0.4; const fl=Math.hypot(mx,my); if(fl>1.4){ mx=mx/fl*1.4; my=my/fl*1.4; } }
    const speed=e.spd*slowMul*(e.rallyUntil>G.time?1.28:1);
    tdMoveEnemy(e,mx*speed*dt,my*speed*dt);
    if(e.blockedBy&&e.blockedBy!=='core'){
      const b=e.blockedBy;
      if(e.atkCd<=0){ e.atkCd=0.85; b.hp-=e.dmg*8*(e.boss?2.2:1); b.flashT=0.22; burst(b.x+rnd(-8,8),b.y+rnd(-8,8),4,'#c9a06a'); sfx.hit();
        if(b.hp<=0){ b.dead=true; burst(b.x,b.y,16,'#a8835a'); addText(b.x,b.y-18,TD_DEFS[b.type].name+' 被摧毁！','#ff8a8a',13); if(G.selected===b) G.selected=null; } }
    } else if(e.blockedBy==='core'){
      if(e.atkCd<=0){ e.atkCd=e.elite?1.3:0.9; tdHurtCore(e.boss?(e.roster?Math.min(63,28+G.wave*.9):22):e.dmg*6); tdCountLeak(e); }
    }
    /* Path recovery uses net movement over four seconds so slow enemies can keep moving. */
    if(!(e.freezeT>0)&&!e.blockedBy&&!actTarget){
      if(e._sx===undefined){ e._sx=e.x; e._sy=e.y; e._stuckT=0; }
      const moved=Math.hypot(e.x-e._sx,e.y-e._sy);
      if(moved>=10){ e._sx=e.x; e._sy=e.y; e._stuckT=0; }
      else e._stuckT=(e._stuckT||0)+dt;
      if(e._stuckT>4&&e.routeWave>=4){
        const previous=e.route?.[e.pathIndex];
        tdRepath(e);
        if(!e.route.length&&previous){ e.route=[previous]; e.pathIndex=0; }
        e._stuckT=0;
      } else if(e._stuckT>4){
        let bg=null,bd=1e18; tdGates().forEach(gt=>{ const gx=(gt.x+0.5)*TILE, gy=(gt.y+0.5)*TILE, dd=(gx-e.x)**2+(gy-e.y)**2; if(dd<bd){bd=dd;bg={x:gx,y:gy,gate:gt};} });
        if(bg){ burst(e.x,e.y,8,'#c9c2b8'); e.x=bg.x+rnd(-6,6); e.y=bg.y+rnd(-6,6); e._sx=e.x; e._sy=e.y; e.gate=bg.gate; e.pathIndex=0; burst(e.x,e.y,8,'#ff8a8a'); }
        e._stuckT=0;
      }
    }
    if(e.boss&&G.bossRef===e) updateBossBars(e);
  });
  G.enemies=G.enemies.filter(e=>!e.dead);
  G.buildings=G.buildings.filter(b=>!b.dead);
  tdStepBullets(dt);
  /* 粒子/文字/环境 */
  G.parts=G.parts.filter(p=>{ p.t-=dt; if(p.vx){ p.x+=p.vx*dt; p.y+=p.vy*dt; if(p.kind!=='wisp'&&p.kind!=='smoke'&&p.kind!=='ambient'&&p.kind!=='fog'&&p.kind!=='ghost') p.vy+=300*dt; } return recycleParticle(p); });
  if(G.comboT>0){ G.comboT-=dt; if(G.comboT<=0) G.combo=0; }
  G.ambT-=dt;
  if(G.ambT<=0){ G.ambT=0.3; G.parts.push({kind:'ambient',x:G.core.x+rnd(-70,70),y:G.core.y+rnd(-70,70),vx:rnd(-6,6),vy:rnd(-20,-10),t:rnd(1.2,2.2),max:2.2,color:'#7fe8ff',size:rnd(1.6,3)});
    if(G.wave%3===0&&Math.random()<0.7) G.parts.push({kind:'fog',x:G.core.x+rnd(-VW/2,VW/2),y:G.core.y+rnd(-VH/2,VH/2),vx:rnd(7,15),vy:rnd(-2,2),t:rnd(3,5),max:5,size:rnd(55,100)}); }
  G.rings=G.rings.filter(r=>{ r.t-=dt; return r.t>0; });
  G.decals=G.decals.filter(d=>{ d.t-=dt; return d.t>0; });
  G.texts=G.texts.filter(t=>{ t.t-=dt; t.y-=34*dt; return t.t>0; });
  G.slashes=G.slashes.filter(s=>{ s.t-=dt; return s.t>0; });
  /* 交互提示 */
  const pr=$('prompt');
  if(G.moving){ pr.textContent='搬家「'+TD_DEFS[G.moving.type].name+'」：点空地放下 · Esc 取消（退金币）'; pr.style.display='block'; }
  else if(G.placing){ const pd=TD_DEFS[G.placing.replace('@2','')]; pr.textContent=document.body.classList.contains('touch')?('放置「'+pd.name+'」：点一下出虚影、再点一下同一格确认 · 点「✖ 取消放置」退出'):('放置「'+pd.name+'」：点空地确认 · Esc 取消'); pr.style.display='block'; }
  else if(!P.dead&&G.buildings[0]&&Math.hypot(G.buildings[0].x-P.x,G.buildings[0].y-P.y)<84){ pr.textContent='[ E ] 老虎机 · 摇建筑/装备/技能（'+SLOT_COST+' 金币）'; pr.style.display='block'; }
  else pr.style.display='none';
  tdCamClamp();
  cam.shake=Math.max(0,cam.shake-dt*26);
  G.hudT-=dt; if(G.hudT<=0){ G.hudT=0.12; updateTDHud(); }
}
function updateTDHud(force){
  if(!G||!G.td) return;
  $('tdCoreNum').textContent=Math.ceil(G.core.hp)+'/'+G.core.maxhp;
  $('tdCoreFill').style.transform='scaleX('+clamp(G.core.hp/G.core.maxhp,0,1)+')';
  /* 主角自己的血条 / 护甲 / 蓝条：受伤、耗蓝、回血回蓝、复活都走这里实时刷新（updateTD 每 0.12 秒调一次，关键节点还有 force 调用） */
  const hpF=$('tdHpFill'), hpN=$('tdHpNum'), arF=$('tdArFill'), arN=$('tdArNum'), enF=$('tdEnFill'), enN=$('tdEnNum');
  if(hpF&&P){ hpF.style.transform='scaleX('+clamp(P.hp/P.maxhp,0,1)+')'; hpN.textContent=(P.dead?'倒下 · 复活中':Math.ceil(P.hp)+'/'+P.maxhp); hpN.style.color=(P.hp<=P.maxhp*0.3&&!P.dead)?'#ff8a8a':''; }
  if(arF&&P){ arF.style.transform='scaleX('+clamp(P.armor/P.maxar,0,1)+')'; arN.textContent=Math.ceil(P.armor)+'/'+P.maxar; }
  if(enF&&P){ enF.style.transform='scaleX('+clamp(P.energy/P.maxen,0,1)+')'; enN.textContent=Math.floor(P.energy)+'/'+P.maxen; }
  $('tdWave').textContent=G.wave;
  $('tdWaveRule').textContent=G.phase==='prep'
    ? '下波 · '+(G.nextWave?.profile.name||'')+' · '+(G.nextWave?.gates[0].name||'')+'主攻'
    : G.wavePlan?.profile.name||'';
  $('tdPhase').textContent=G.phase==='prep'?('备战 '+Math.max(0,Math.ceil(G.prepT))+'s'):(G.queue.length?('来袭中 · 剩 '+G.queue.length+' 只'):'清剿残敌');
  $('tdGold').textContent=G.coins; $('tdKills').textContent=G.kills;
  $('tdBest').textContent=Math.max(META.tdBest,G.waveDone);
  $('tdInvCount').textContent=tdInvTotal()?('· 背包 '+tdInvTotal()+' 件'):'';
  $('btnTDNext').style.display=G.phase==='prep'?'':'none';
  const placing=!!(G.placing||G.moving);
  $('tdBar').classList.toggle('placing',placing);
  $('btnTDCancel').style.display=placing?'':'none';
  if(placing) setTDMore(false);
  $('btnTDSlot').innerHTML='🎰 命运轮盘 · '+SLOT_COST+' <img class="ico" src="data:image/png;base64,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" alt="金币">'+(G.coins<SLOT_COST?'（金币不足）':'');
  const hs=$('tdHeroStats');
  if(hs){
    const ng=Object.keys(G.gear||{}).length, ns=Object.keys(G.skills||{}).length;
    hs.innerHTML=ng||ns
      ? '🧍 攻击 ×'+G.buffs.dmg.toFixed(2)+' · 暴击 '+Math.round(G.buffs.crit*100)+'% · 装备 '+ng+' · 技能 '+ns+(G.shieldUp?' · 🛡️光盾就绪':'')
      : '🧍 主角强化：暂无（摇老虎机得装备/技能）';
  }
}
/* ---- 塔防：渲染 ---- */
function drawTDBuilding(b){
  const d=TD_DEFS[b.type]; if(!d) return;
  if(b.evolved) drawGlow(b.x,b.y-12,39,AbyssWatch.evolutions[b.type].color,.28);
  const R=(x,y,w,h,col)=>{ ctx.fillStyle=col; ctx.fillRect(x,y,w,h); };
  const x=b.x, y=b.y, t=G.time;
  if(d.ground){
    /* 地面类：陷阱/沼泽/桶 —— 贴地画，带符文圈与材质 */
    if(b.type==='swamp'){
      ctx.fillStyle='rgba(38,66,34,.78)'; ctx.beginPath(); ctx.ellipse(x,y,34,22,0,0,6.29); ctx.fill();
      ctx.fillStyle='rgba(64,110,52,.65)'; ctx.beginPath(); ctx.ellipse(x-8,y-3,20,12,0,0,6.29); ctx.fill();
      ctx.fillStyle='rgba(160,230,140,.35)';
      for(let i=0;i<3;i++){ const bx=x-16+((i*23+t*7)%36), by=y+6-((t*5+i*4)%12); ctx.beginPath(); ctx.arc(bx,by,2.2,0,6.29); ctx.fill(); }
      ctx.strokeStyle='rgba(120,200,90,.4)'; ctx.lineWidth=1.6; ctx.beginPath(); ctx.ellipse(x,y,34,22,0,0,6.29); ctx.stroke(); ctx.lineWidth=1;
      return;
    }
    if(b.type==='barrel'){
      ctx.fillStyle='rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(x,y+9,12,4,0,0,6.29); ctx.fill();
      R(x-9,y-12,18,22,'#8a4a2b'); R(x-9,y-12,18,4,'#a86a3a'); R(x-9,y+6,18,4,'#6e3a20');
      R(x-10,y-6,20,3,'#3a3f55'); R(x-10,y+2,20,3,'#3a3f55');
      ctx.fillStyle='#e5484d'; ctx.beginPath(); ctx.arc(x,y-1,3.4,0,6.29); ctx.fill();
      ctx.fillStyle='#fff'; ctx.font='bold 8px sans-serif'; ctx.textAlign='center'; ctx.fillText('!',x,y+2);
      drawGlow(x,y-2,20,'#ff8a5c',0.35+0.15*Math.sin(t*6+b.tx));
      return;
    }
    /* 陷阱：石板 + 符文，冷却时变暗 */
    const ready=b.trigCd<=0;
    ctx.fillStyle='rgba(0,0,0,.28)'; ctx.beginPath(); ctx.ellipse(x,y+4,20,7,0,0,6.29); ctx.fill();
    R(x-16,y-9,32,17,'#4c463c'); R(x-16,y-9,32,3,'#6a6355'); R(x-16,y+5,32,3,'#332e26');
    const col=b.type==='spike'?'#e8e6da':(b.type==='frost'?'#7fd8ff':'#57d977');
    ctx.globalAlpha=ready?0.95:0.3;
    ctx.strokeStyle=col; ctx.lineWidth=1.8; ctx.beginPath(); ctx.arc(x,y,10+Math.sin(t*3+b.tx)*1.2,0,6.29); ctx.stroke(); ctx.lineWidth=1;
    if(b.type==='spike'){ ctx.fillStyle=col; for(let i=-1;i<=1;i++){ ctx.beginPath(); ctx.moveTo(x+i*8-3,y+4); ctx.lineTo(x+i*8,y-6); ctx.lineTo(x+i*8+3,y+4); ctx.closePath(); ctx.fill(); } }
    else if(b.type==='frost'){ ctx.beginPath(); ctx.moveTo(x-5,y); ctx.lineTo(x+5,y); ctx.moveTo(x,y-6); ctx.lineTo(x,y+6); ctx.moveTo(x-3.6,y-3.6); ctx.lineTo(x+3.6,y+3.6); ctx.moveTo(x+3.6,y-3.6); ctx.lineTo(x-3.6,y+3.6); ctx.stroke(); }
    else { ctx.beginPath(); ctx.arc(x,y-1,3.4,0,6.29); ctx.fillStyle=col; ctx.fill(); ctx.beginPath(); ctx.arc(x-5,y+3,2.2,0,6.29); ctx.arc(x+5,y+3,2.2,0,6.29); ctx.fill(); }
    ctx.globalAlpha=1;
    if(b.type==='poison'&&b.cloudT>0){ drawGlow(x,y,52,'#57d977',0.4); ctx.fillStyle='rgba(87,217,119,.16)'; ctx.beginPath(); ctx.arc(x,y,(TD_DEFS.poison.trigR||56),0,6.29); ctx.fill(); }
    if(b.type==='frost'&&ready) drawGlow(x,y,22,'#7fd8ff',0.4);
    return;
  }
  /* 实体建筑：落地阴影 + 主体 + 高光 + 等级金点 + 血条 */
  ctx.fillStyle='rgba(0,0,0,.32)'; ctx.beginPath(); ctx.ellipse(x,y+15,20,6,0,0,6.29); ctx.fill();
  if(b.type==='slot'){
    drawGlow(x,y-14,44,'#f5c542',0.5+0.14*Math.sin(t*4));
    addLight(x,y-10,86,0.8,true,4.2);
    R(x-17,y-30,34,46,'#5a2333'); R(x-17,y-30,34,6,'#f5c542'); R(x-17,y+10,34,6,'#3d1622');
    R(x-13,y-20,26,16,'#14101f');
    const sym=['🍒','⭐','💎','7️⃣','🍋'];
    ctx.font='13px sans-serif'; ctx.textAlign='center';
    ctx.fillStyle='#ffd94d'; ctx.fillText(sym[Math.floor(t*2+b.tx)%5],x-8,y-8);
    ctx.fillStyle='#7fd8ff'; ctx.fillText(sym[Math.floor(t*2+2)%5],x+1,y-8);
    ctx.fillStyle='#ff8a9d'; ctx.fillText(sym[Math.floor(t*2+4)%5],x+10,y-8);
    R(x+17,y-24,4,14,'#8a8f9c'); ctx.fillStyle='#e5484d'; ctx.beginPath(); ctx.arc(x+19,y-27,4.4,0,6.29); ctx.fill();
    ctx.fillStyle='#f5c542'; ctx.font='bold 9px sans-serif'; ctx.fillText('老虎机',x,y+26);
    return;
  }
  if(b.type==='arrow'||b.type==='watch'){
    R(x-13,y-6,26,22,'#5d5148'); R(x-13,y-6,26,4,'#776c5d'); R(x-13,y+2,26,2,'rgba(0,0,0,.3)');
    R(x-10,y-16,20,b.type==='watch'?12:10,'#6b4a2b'); R(x-10,y-16,20,3,'#8a6238');
    R(x-15,y-19,30,4,'#4c3823');
    if(b.type==='watch'){ R(x-2,y-30,4,12,'#5d4128'); ctx.fillStyle='#e5484d'; ctx.beginPath(); ctx.moveTo(x+2,y-30); ctx.lineTo(x+13,y-26.6); ctx.lineTo(x+2,y-23); ctx.closePath(); ctx.fill(); drawGlow(x,y-28,16,'#ffd94d',0.4);
      /* 塔尖栖着一只乌鸦（瞭望塔的活招牌） */
      ctx.fillStyle='#14141c'; ctx.beginPath(); ctx.ellipse(x-9,y-21.4,5.2,3.3,-0.3,0,6.29); ctx.fill(); ctx.beginPath(); ctx.arc(x-13.4,y-24.2,2.5,0,6.29); ctx.fill();
      ctx.fillStyle='#f5c542'; ctx.beginPath(); ctx.moveTo(x-15.8,y-24.2); ctx.lineTo(x-18.4,y-23.2); ctx.lineTo(x-15.8,y-22.2); ctx.closePath(); ctx.fill();
      ctx.strokeStyle='#14141c'; ctx.lineWidth=1.5; ctx.beginPath(); ctx.moveTo(x-4.4,y-20.4); ctx.lineTo(x-0.4,y-16.8); ctx.stroke(); ctx.lineWidth=1; }
    else drawWeaponShape(x+2,y-13,(b.face==null?-0.4:b.face),WEAPONS[2]);
  }
  else if(b.type==='mage'){
    R(x-12,y-4,24,20,'#453a5e'); R(x-12,y-4,24,4,'#5f4d85'); R(x-12,y+4,24,2,'rgba(0,0,0,.3)');
    R(x-3,y-16,6,13,'#33294a');
    drawGlow(x,y-24,24,'#b07fe8',0.75); addLight(x,y-22,74,0.7,true,b.tx*1.7);
    ctx.fillStyle='#c39bff'; ctx.save(); ctx.translate(x,y-24+Math.sin(t*2.6+b.tx)*1.6); ctx.rotate(Math.PI/4); ctx.fillRect(-5.4,-5.4,10.8,10.8); ctx.restore();
    ctx.fillStyle='#efe2ff'; ctx.save(); ctx.translate(x,y-24+Math.sin(t*2.6+b.tx)*1.6); ctx.rotate(Math.PI/4); ctx.fillRect(-2.6,-2.6,5.2,5.2); ctx.restore();
  }
  else if(b.type==='cannon'){
    R(x-14,y-2,28,18,'#4a4f63'); R(x-14,y-2,28,4,'#68707f'); R(x-14,y+6,28,2,'rgba(0,0,0,.32)');
    ctx.save(); ctx.translate(x,y-6); ctx.rotate(b.face==null?-0.5:b.face);
    R(0,-5,24,10,'#2f3547'); R(0,-5,24,3,'#596274'); R(20,-6.4,7,12.8,'#1e222e');
    ctx.restore();
    ctx.fillStyle='#191b26'; ctx.beginPath(); ctx.arc(x-8,y+13,5,0,6.29); ctx.arc(x+8,y+13,5,0,6.29); ctx.fill();
    ctx.fillStyle='#8a8f9c'; ctx.beginPath(); ctx.arc(x-8,y+11.6,1.8,0,6.29); ctx.arc(x+8,y+11.6,1.8,0,6.29); ctx.fill();
  }
  else if(b.type==='barracks'){
    R(x-19,y-2,38,18,'#5d4a2e'); R(x-19,y-2,38,3,'#77603c');
    ctx.fillStyle='#7a5c33'; ctx.beginPath(); ctx.moveTo(x-22,y-2); ctx.lineTo(x,y-19); ctx.lineTo(x+22,y-2); ctx.closePath(); ctx.fill();
    ctx.fillStyle='#93703d'; ctx.beginPath(); ctx.moveTo(x-22,y-2); ctx.lineTo(x,y-19); ctx.lineTo(x-6,y-2); ctx.closePath(); ctx.fill();
    R(x-5,y+3,10,13,'#2c1e10');
    R(x+13,y-24,2.4,14,'#5d4128'); ctx.fillStyle='#57d977'; ctx.beginPath(); ctx.moveTo(x+15.4,y-24); ctx.lineTo(x+24,y-21); ctx.lineTo(x+15.4,y-18); ctx.closePath(); ctx.fill();
    const frac=1-Math.max(0,b.spawnT)/10;
    ctx.fillStyle='rgba(0,0,0,.55)'; ctx.fillRect(x-16,y+19,32,4);
    ctx.fillStyle='#a8e063'; ctx.fillRect(x-15,y+20,30*frac,2);
  }
  else if(b.type==='mine'){
    R(x-16,y+4,32,12,'#6b4a2b'); R(x-16,y+4,32,3,'#8a6238');
    ctx.fillStyle='#8a8f9c'; [[-10,2],[2,-2],[11,3]].forEach(p=>{ ctx.beginPath(); ctx.moveTo(x+p[0]-6,y+6); ctx.lineTo(x+p[0],y+p[1]-4); ctx.lineTo(x+p[0]+6,y+6); ctx.closePath(); ctx.fill(); });
    drawGlow(x,y-6,20,'#f5c542',0.55);
    ctx.fillStyle='#f5c542'; ctx.save(); ctx.translate(x,y-7+Math.sin(t*3+b.tx)*1.2); ctx.rotate(Math.PI/4); ctx.fillRect(-4.4,-4.4,8.8,8.8); ctx.restore();
    ctx.fillStyle='#fff0b3'; ctx.save(); ctx.translate(x-11,y-1); ctx.rotate(Math.PI/4); ctx.fillRect(-2.6,-2.6,5.2,5.2); ctx.restore();
  }
  else if(b.type==='well'){
    ctx.fillStyle='#31435c'; ctx.beginPath(); ctx.ellipse(x,y+6,17,10,0,0,6.29); ctx.fill();
    ctx.fillStyle='#4da3ff'; ctx.beginPath(); ctx.ellipse(x,y+4,12,7,0,0,6.29); ctx.fill();
    ctx.fillStyle='#bfe0ff'; ctx.beginPath(); ctx.ellipse(x-3,y+2.4,5,2.8,0,0,6.29); ctx.fill();
    R(x-2,y-14,4,16,'#5d4128'); R(x-11,y-14,22,3,'#6b4a2b');
    drawGlow(x,y,30,'#4da3ff',0.6); addLight(x,y,80,0.75,true,b.tx*2.1);
  }
  else if(b.type==='altar'){
    ctx.fillStyle='#5d5a4c'; ctx.beginPath(); ctx.ellipse(x,y+8,19,9,0,0,6.29); ctx.fill();
    ctx.fillStyle='#7a7663'; ctx.beginPath(); ctx.ellipse(x,y+5,15,7,0,0,6.29); ctx.fill();
    R(x-2.4,y-14,4.8,17,'#e8e3d3'); R(x-6,y-10,12,4.4,'#e8e3d3'); R(x-2.4,y-14,4.8,2,'#fff');
    drawGlow(x,y-6,30,'#57d977',0.55); addLight(x,y-4,84,0.7,true,b.tx*1.3);
    ctx.strokeStyle='rgba(87,217,119,.3)'; ctx.lineWidth=1.6; ctx.beginPath(); ctx.arc(x,y+4,TD_DEFS.altar.healR*(1+0.12*(b.lv-1)),0,6.29); ctx.stroke(); ctx.lineWidth=1;
  }
  else if(b.type==='barricade'){
    ctx.fillStyle='#6b4a2b';
    for(let i=-1;i<=1;i++){ ctx.save(); ctx.translate(x+i*11,y+6); ctx.rotate(i*0.24); ctx.fillRect(-3.4,-20,6.8,26); ctx.beginPath(); ctx.moveTo(-3.4,-20); ctx.lineTo(0,-27); ctx.lineTo(3.4,-20); ctx.closePath(); ctx.fill(); ctx.restore(); }
    ctx.fillStyle='rgba(255,235,200,.14)'; for(let i=-1;i<=1;i++) ctx.fillRect(x+i*11-3.4,y-12,2,16);
    R(x-19,y+2,38,5,'#54371c'); R(x-19,y+2,38,2,'#77502a');
  }
  else if(b.type==='fence'){
    R(x-18,y-10,36,22,'#77552f'); R(x-18,y-10,36,4,'#93703d'); R(x-18,y+8,36,4,'#54371c');
    ctx.fillStyle='rgba(30,19,8,.5)'; ctx.fillRect(x-7,y-10,3,22); ctx.fillRect(x+5,y-10,3,22);
    ctx.fillStyle='rgba(255,235,200,.1)'; ctx.fillRect(x-18,y-10,36,2);
    R(x-20,y-13,4,28,'#5d4128'); R(x+16,y-13,4,28,'#5d4128');
  }
  /* 等级金点 + 血条（加粗加大，被打时红闪，一眼看清） */
  if(b.type!=='slot'){
    ctx.fillStyle='#f5c542';
    for(let i=0;i<b.lv;i++){ ctx.beginPath(); ctx.arc(x-8+i*8,y+22,2.4,0,6.29); ctx.fill(); }
    if(b.type==='spike'){ /* 地刺剩余连发次数 */
      ctx.fillStyle='#e8e6da';
      for(let i=0;i<(b.charges||0);i++){ ctx.beginPath(); ctx.arc(x-10+i*7,y+22,2.2,0,6.29); ctx.fill(); }
    }
    if(b.flashT>0){ ctx.globalAlpha=Math.min(0.55,b.flashT*2.4); ctx.fillStyle='#ff3b3b'; ctx.beginPath(); ctx.arc(x,y-2,22,0,6.29); ctx.fill(); ctx.globalAlpha=1; }
    if(b.hp<b.maxhp){
      const pct=Math.max(0,b.hp/b.maxhp);
      ctx.fillStyle='rgba(0,0,0,.78)'; ctx.fillRect(x-21,y-30,42,8);
      ctx.strokeStyle=pct>0.35?'rgba(120,255,160,.7)':'rgba(255,110,110,.85)'; ctx.lineWidth=1.2; ctx.strokeRect(x-21.5,y-30.5,43,9); ctx.lineWidth=1;
      ctx.fillStyle=pct>0.35?'#57d977':'#e5484d'; ctx.fillRect(x-20,y-29,40*pct,6);
      ctx.fillStyle='rgba(255,255,255,.4)'; ctx.fillRect(x-20,y-29,40*pct,2);
    }
  }
}
function drawTDAlly(a){
  const skin=a.kind==='revenant'?'skeleton':'goblin';
  const spr=SPR_S[skin]||SPR[skin], S=2.0;
  ctx.fillStyle='rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(a.x,a.y+11,a.r*0.95,a.r*0.36,0,0,6.29); ctx.fill();
  /* 动态：迈步交替 + 身体摇摆 + 攻击前冲（战士）/开弓后坐（弓手）+ 朝向目标翻转 */
  const wk=a.walkPh||0, mv=a.moveAmt||0;
  const bob=Math.abs(Math.sin(wk))*1.8*mv+Math.sin(G.time*2.2+a.phase)*0.5;
  let ox=0, oy=0;
  if(a.lungeT>0){ const lp=Math.sin((1-a.lungeT/0.2)*Math.PI)*(a.lungeAmp||5); ox+=Math.cos(a.lungeA||0)*lp; oy+=Math.sin(a.lungeA||0)*lp; }
  const flip=Math.cos(a.faceA||0)<0?-1:1;
  const sq=1-0.035*Math.abs(Math.sin(wk))*mv;
  ctx.save(); ctx.translate(a.x+ox,a.y-bob+oy); ctx.rotate(Math.sin(wk)*0.05*mv); ctx.scale(flip*(1+(1-sq)*0.8),sq);
  drawChar(spr,S,{leg:3,phase:wk,move:mv});
  ctx.restore();
  if(a.kind==='garch') drawWeaponShape(a.x+8,a.y-4,0,WEAPONS[2]);
  ctx.fillStyle='#57d977'; ctx.font='bold 8px sans-serif'; ctx.textAlign='center'; ctx.fillText(a.kind==='revenant'?'亡灵近卫':a.kind==='gwar'?'战士':'弓手',a.x,a.y-24);
  if(a.hp<a.maxhp){ const pct=Math.max(0,a.hp/a.maxhp); ctx.fillStyle='rgba(0,0,0,.6)'; ctx.fillRect(a.x-11,a.y-21,22,3.6); ctx.fillStyle='#57d977'; ctx.fillRect(a.x-10.4,a.y-20.4,20.8*pct,2.2); }
}
const arenaGround=new WeakMap();
function endlessGround(map,tex){
  const cached=arenaGround.get(map);
  if(cached?.floor===tex.floorA) return cached.canvas;
  const canvas=document.createElement('canvas');
  canvas.width=TD_W*TILE; canvas.height=TD_H*TILE;
  const ground=canvas.getContext('2d'); ground.imageSmoothingEnabled=false;
  for(let ty=0;ty<TD_H;ty++) for(let tx=0;tx<TD_W;tx++){
    const terrain=map.tiles[ty*TD_W+tx], variant=hash2(tx,ty);
    const floor=(tx+ty)%2===0?tex.floorA:tex.floorB;
    ground.drawImage(terrain===1?tex.wall[Math.floor(variant*3)]:floor[Math.floor(variant*4)],tx*TILE,ty*TILE,TILE,TILE);
  }
  arenaGround.set(map,{floor:tex.floorA,canvas});
  return canvas;
}
function drawTD(){
  const rnd=fxRandomRange;
  useV2Tiles();
  LIGHTS=[];
  const waveIdx=clamp(Math.max(1,G.wave),1,10)-1;
  const th=THEMES[waveIdx], tex=TEX[waveIdx];
  const shx=rnd(-cam.shake,cam.shake), shy=rnd(-cam.shake,cam.shake);
  /* 场外背景：深空渐变 + 微光尘点，不再是纯黑 void */
  const bgG=ctx.createRadialGradient(VW/2,VH/2,80,VW/2,VH/2,Math.max(VW,VH)*0.75);
  bgG.addColorStop(0,'#171226'); bgG.addColorStop(0.55,'#0e0b1a'); bgG.addColorStop(1,'#05040a');
  ctx.fillStyle=bgG; ctx.fillRect(0,0,VW,VH);
  ctx.fillStyle='rgba(160,150,220,.35)';
  for(let i=0;i<42;i++){ const sx=hash2(i,7)*VW, sy=hash2(3,i)*VH; ctx.globalAlpha=0.12+0.2*Math.abs(Math.sin(G.time*0.7+i)); ctx.fillRect(sx,sy,2,2); }
  ctx.globalAlpha=1;
  if(G.wave>0&&G.wave%3===0) drawBloodMoon(VW-84,72,27);
  ctx.save(); ctx.translate(-cam.x+shx,-cam.y+shy);
  /* 处决镜头（塔防）：架势打满时平滑拉近到 Boss 身上 */
  { const zt=(G.execT>0&&G.execBoss&&!G.execBoss.dead)?1.22:1; G.execZoom=(G.execZoom||1)+(zt-(G.execZoom||1))*0.22;
    if(G.execZoom>1.01&&G.execBoss){ const b=G.execBoss; ctx.translate(b.x,b.y); ctx.scale(G.execZoom,G.execZoom); ctx.translate(-b.x,-b.y); } }
  const x0=Math.max(0,Math.floor(cam.x/TILE)-1), x1=Math.min(TD_W-1,Math.ceil((cam.x+VW)/TILE)+1);
  const y0=Math.max(0,Math.floor(cam.y/TILE)-1), y1=Math.min(TD_H-1,Math.ceil((cam.y+VH)/TILE)+1);
  ctx.drawImage(endlessGround(G.map,tex),0,0);
  const incoming=G.phase==='prep'?G.nextWave?.gates[0]:G.queue[0]?.gate;
  for(const gate of AbyssWatch.available(G.wave+(G.phase==='prep'?1:0))){
    const v=AbyssWatch.position(gate,TILE);
    if(incoming===gate){
      drawGlow(v.x,v.y,v.r+26,gate.color,.35+.15*Math.sin(G.time*9));
      ctx.fillStyle=gate.color; ctx.textAlign='center'; ctx.font='bold 12px sans-serif';
      ctx.fillText(gate.name+(G.phase==='prep'?' · 主攻预告':' · 即将出怪'),v.x,v.y-v.r-30);
    }
    if(gate.unlock===1) continue;
    if(v.x>cam.x-v.r*2&&v.x<cam.x+VW+v.r*2&&v.y>cam.y-v.r*2&&v.y<cam.y+VH+v.r*2){
      TavernRenderer.portal(ctx,v.x,v.y,v.r,G.time,gate.color,SETTINGS.quality);
      addLight(v.x,v.y,100,0.62,true,gate.unlock);
    }
  }
  /* 场地关键点：高地（射程 +25%）/ 大道口（伤害 +25%） */
  TD_SPOTS.forEach(sp=>{
    const sx=sp.tx*TILE, sy=sp.ty*TILE;
    ctx.fillStyle=sp.k==='range'?'rgba(127,216,255,.13)':'rgba(255,150,60,.13)'; ctx.fillRect(sx+2,sy+2,TILE-4,TILE-4);
    ctx.strokeStyle=sp.k==='range'?'rgba(127,216,255,.55)':'rgba(255,150,60,.55)'; ctx.lineWidth=1.4; ctx.strokeRect(sx+2.5,sy+2.5,TILE-5,TILE-5); ctx.lineWidth=1;
    ctx.font='11px sans-serif'; ctx.textAlign='center'; ctx.fillText(sp.k==='range'?'⛰':'⚔',sx+TILE/2,sy+TILE/2+4);
  });
  ctx.strokeStyle='rgba(0,0,0,.85)'; ctx.lineWidth=5; ctx.strokeRect(1,1,TD_W*TILE-2,TD_H*TILE-2); ctx.lineWidth=1;
  ctx.strokeStyle='rgba(245,197,66,.28)'; ctx.lineWidth=1.6; ctx.strokeRect(4,4,TD_W*TILE-8,TD_H*TILE-8); ctx.lineWidth=1;
  for(let ty=y0;ty<=y1;ty++)for(let tx=x0;tx<=x1;tx++){
    if(G.map.tiles[ty*TD_W+tx]===1) continue;
    const px=tx*TILE, py=ty*TILE;
    if(ty>0&&G.map.tiles[(ty-1)*TD_W+tx]===1) ctx.drawImage(SH_TOP,px,py,TILE,16);
    if(tx>0&&G.map.tiles[ty*TD_W+tx-1]===1) ctx.drawImage(SH_LEFT,px,py,16,TILE);
  }
  /* 右边黑色漩涡：怪从漩涡中心冒出来。大、够黑、一直在转，
     碎屑被吸着往中心旋进去，出怪时紫光更盛 */
  {
    const v=tdVortex(), t=G.time, spilling=G.phase==='wave'&&incoming===AbyssWatch.entrances[0];
    /* 外层暗紫辉光 + 黑色吸光盘 */
    drawGlow(v.x,v.y,150,'#3a1470',spilling?0.75:0.5);
    const vg=ctx.createRadialGradient(v.x,v.y,4,v.x,v.y,v.r+26);
    vg.addColorStop(0,'rgba(0,0,0,1)');
    vg.addColorStop(0.55,'rgba(2,0,10,.97)');
    vg.addColorStop(0.82,'rgba(16,6,38,.88)');
    vg.addColorStop(1,'rgba(24,10,54,0)');
    ctx.fillStyle=vg; ctx.beginPath(); ctx.arc(v.x,v.y,v.r+26,0,6.29); ctx.fill();
    /* 旋转的螺旋臂：三条弧线绕中心转，越靠里转得越快 */
    for(let arm=0; arm<3; arm++){
      for(let k=0;k<3;k++){
        const rr=v.r-8-k*20, a0=t*(1.15+k*0.55)+arm*(Math.PI*2/3)+k*0.55;
        ctx.strokeStyle=k===0?'rgba(138,92,255,.5)':(k===1?'rgba(96,52,200,.42)':'rgba(60,30,130,.4)');
        ctx.lineWidth=6-k*1.6;
        ctx.beginPath(); ctx.arc(v.x,v.y,rr,a0,a0+1.85); ctx.stroke();
      }
    }
    ctx.lineWidth=1;
    /* 被吸入的碎屑：沿螺旋往中心掉，掉到中心就从外圈重新来 */
    for(let i=0;i<26;i++){
      const prog=((t*0.22+i/26)%1), rr=(v.r+16)*(1-prog)+6;
      const aa=i*2.399+t*(1.6+prog*2.2);
      const px=v.x+Math.cos(aa)*rr, py=v.y+Math.sin(aa)*rr*0.94;
      ctx.globalAlpha=0.14+prog*0.55;
      ctx.fillStyle=i%4===0?'#c9a8ff':'#7a4de0';
      ctx.fillRect(px-1.6,py-1.6,3.2,3.2);
    }
    ctx.globalAlpha=1;
    /* 中心：纯黑的洞，轻轻呼吸 */
    const cr=30+Math.sin(t*2.1)*2.5+(spilling?3:0);
    const cg=ctx.createRadialGradient(v.x,v.y,1,v.x,v.y,cr);
    cg.addColorStop(0,'#000000'); cg.addColorStop(0.78,'#000000'); cg.addColorStop(1,'rgba(30,12,70,.0)');
    ctx.fillStyle=cg; ctx.beginPath(); ctx.arc(v.x,v.y,cr,0,6.29); ctx.fill();
    ctx.strokeStyle='rgba(160,120,255,'+(spilling?0.75:0.45)+')'; ctx.lineWidth=2;
    ctx.beginPath(); ctx.arc(v.x,v.y,cr+3, t%6.29, t%6.29+4.6); ctx.stroke(); ctx.lineWidth=1;
    ctx.fillStyle='rgba(216,190,255,.92)'; ctx.font='bold 11px sans-serif'; ctx.textAlign='center';
    ctx.fillText('东门',v.x,v.y-v.r-12);
    /* 下一波预告：开波前最后 3 秒，漩涡口上方亮出怪种图标与数量 */
    if(G.phase==='prep'&&G.prepT<=3.4&&G.preCounts){
      const keys2=Object.keys(G.preCounts);
      let px=v.x-(keys2.length*44)/2+22;
      ctx.fillStyle='rgba(5,3,12,.78)'; ctx.fillRect(v.x-(keys2.length*44)/2-8,v.y-v.r-64,keys2.length*44+16,40);
      ctx.strokeStyle='rgba(160,120,255,.7)'; ctx.strokeRect(v.x-(keys2.length*44)/2-8,v.y-v.r-64,keys2.length*44+16,40);
      keys2.forEach(k=>{
        if(k==='BOSS'){ ctx.font='17px sans-serif'; ctx.fillText('💀',px,v.y-v.r-40); }
        else { const gs=SPR_S[k]||SPR[k]; if(gs) ctx.drawImage(gs,px-11,v.y-v.r-58,22,22); }
        ctx.fillStyle='#ffd9a0'; ctx.font='bold 11px sans-serif'; ctx.fillText('×'+G.preCounts[k],px,v.y-v.r-28);
        px+=44;
      });
      ctx.fillStyle='#ff8a8a'; ctx.font='bold 11px sans-serif';
      ctx.fillText('下一波 '+Math.max(0,G.prepT).toFixed(0)+' 秒后到达',v.x,v.y-v.r-70-14);
    }
  }
  /* Corrosive cloud border matches the radius used for damage. */
  if(G.fogs) for(const fog of G.fogs){
    if(isVisible(fog.x,fog.y,fog.r)) TavernRenderer.corrosion(ctx,fog,G.time,SETTINGS.quality);
  }
  /* 地印 */
  G.decals.forEach(d=>{
    ctx.globalAlpha=Math.min(0.55,d.t/d.max*0.8);
    if(d.kind==='scorch'){ ctx.fillStyle='#17110b'; ctx.beginPath(); ctx.ellipse(d.x,d.y,d.r,d.r*0.62,0,0,6.29); ctx.fill(); ctx.fillStyle='rgba(255,107,74,.35)'; ctx.beginPath(); ctx.ellipse(d.x,d.y,d.r*0.45,d.r*0.28,0,0,6.29); ctx.fill(); }
    else if(d.kind==='frost'){ ctx.fillStyle='#cfeeff'; ctx.beginPath(); ctx.ellipse(d.x,d.y,d.r,d.r*0.62,0,0,6.29); ctx.fill(); }
    else { ctx.strokeStyle='rgba(12,8,6,.8)'; ctx.lineWidth=1.4; ctx.beginPath(); ctx.moveTo(d.x-d.r,d.y+2); ctx.lineTo(d.x-3,d.y-2); ctx.lineTo(d.x+2,d.y+3); ctx.lineTo(d.x+d.r,d.y-2); ctx.stroke(); ctx.lineWidth=1; }
    ctx.globalAlpha=1;
  });
  /* 地面建筑先画 */
  G.buildings.forEach(b=>{ if(TD_DEFS[b.type]&&TD_DEFS[b.type].ground) drawTDBuilding(b); });
  /* 能量水晶 */
  const c=G.core, t=G.time;
  {
    /* 地面符文法阵：双环 + 旋转刻度 */
    ctx.strokeStyle='rgba(127,232,255,.30)'; ctx.lineWidth=2;
    ctx.beginPath(); ctx.arc(c.x,c.y,58,0,6.29); ctx.stroke();
    ctx.strokeStyle='rgba(127,232,255,.18)';
    ctx.beginPath(); ctx.arc(c.x,c.y,76,0,6.29); ctx.stroke(); ctx.lineWidth=1;
    ctx.save(); ctx.translate(c.x,c.y); ctx.rotate(t*0.25);
    ctx.strokeStyle='rgba(127,232,255,.45)'; ctx.lineWidth=3;
    for(let i=0;i<8;i++){ ctx.rotate(Math.PI/4); ctx.beginPath(); ctx.moveTo(0,-66); ctx.lineTo(0,-58); ctx.stroke(); }
    ctx.restore(); ctx.lineWidth=1;
  }
  {
    const pulse=1+Math.sin(t*2.4)*0.05;
    drawGlow(c.x,c.y,120*pulse,'#4dd8ff',0.85);
    addLight(c.x,c.y,190,0.97,true,1.9);
    ctx.fillStyle='rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(c.x,c.y+30,36,10,0,0,6.29); ctx.fill();
    ctx.fillStyle='#3d362e'; ctx.beginPath(); ctx.ellipse(c.x,c.y+24,30,11,0,0,6.29); ctx.fill();
    ctx.fillStyle='#5d5148'; ctx.beginPath(); ctx.ellipse(c.x,c.y+21,26,9,0,0,6.29); ctx.fill();
    ctx.strokeStyle='#8a97a8'; ctx.lineWidth=3;
    ctx.beginPath(); ctx.arc(c.x,c.y,26*pulse,t%6.28,t%6.28+4.4); ctx.stroke();
    ctx.beginPath(); ctx.arc(c.x,c.y,33*pulse,-(t%6.28),-(t%6.28)+3.4); ctx.stroke(); ctx.lineWidth=1;
    if(!drawVaultProp(5,c.x,c.y-3,76*pulse)){
      drawGlow(c.x,c.y-8,30,'#7fe8ff',0.85);
    }
    if(G.coreFlash>0){ ctx.globalAlpha=G.coreFlash*2.4; ctx.fillStyle='#ff5d5d'; ctx.beginPath(); ctx.arc(c.x,c.y,25*pulse,0,6.29); ctx.fill(); ctx.globalAlpha=1; }
    const pct=Math.max(0,c.hp/c.maxhp);
    ctx.fillStyle='rgba(0,0,0,.62)'; ctx.fillRect(c.x-30,c.y-46,60,7);
    ctx.fillStyle=pct>0.3?'#57d977':'#e5484d'; ctx.fillRect(c.x-29,c.y-45,58*pct,5);
    ctx.fillStyle='rgba(255,255,255,.35)'; ctx.fillRect(c.x-29,c.y-45,58*pct,2);
    ctx.fillStyle='#bfefff'; ctx.font='bold 10px sans-serif'; ctx.textAlign='center'; ctx.fillText('能量水晶',c.x,c.y-52);
  }
  /* 实体按 y 排序：建筑 / 怪 / 友军 / 玩家 */
  const drawables=[];
  G.buildings.forEach(b=>{ if(!(TD_DEFS[b.type]&&TD_DEFS[b.type].ground)) drawables.push({y:b.y+8,o:'b',b}); });
  G.enemies.forEach(e=>{ if(!e.dead&&isVisible(e.x,e.y,100)) drawables.push({y:e.y,o:'e',e}); });
  G.allies.forEach(a=>{ if(!a.dead) drawables.push({y:a.y,o:'a',a}); });
  if(!P.dead) drawables.push({y:P.y,o:'p'});
  drawables.sort((a,b2)=>a.y-b2.y);
  drawables.forEach(d=>{
    if(d.o==='b') drawTDBuilding(d.b);
    else if(d.o==='e'){ drawEnemy(d.e); ctx.globalAlpha=1; if(d.e.boss&&icoReady('skull')){ const sb=Math.sin(G.time*3)*2; ctx.drawImage(ICO.skull,d.e.x-11,d.e.y-d.e.r-34+sb,22,23); } if(d.e.freezeT>0){ ctx.fillStyle='rgba(160,225,255,.4)'; ctx.beginPath(); ctx.ellipse(d.e.x,d.e.y,d.e.r+3,d.e.r+5,0,0,6.29); ctx.fill(); ctx.strokeStyle='rgba(230,250,255,.8)'; ctx.lineWidth=1.6; ctx.strokeRect(d.e.x-d.e.r-2,d.e.y-d.e.r-6,(d.e.r+2)*2,(d.e.r+5)*2); ctx.lineWidth=1; } }
    else if(d.o==='a') drawTDAlly(d.a);
    else drawPlayer();
  });
  /* 守护光盾：主角身上的蓝色护盾圈 */
  if(G.shieldUp&&!P.dead){
    ctx.strokeStyle='rgba(127,232,255,'+(0.55+0.25*Math.sin(t*4))+')'; ctx.lineWidth=2;
    ctx.beginPath(); ctx.arc(P.x,P.y-2,P.r+7+Math.sin(t*4)*1.4,0,6.29); ctx.stroke(); ctx.lineWidth=1;
    drawGlow(P.x,P.y,30,'#7fe8ff',0.3);
  }
  /* 主角头顶迷你血条 + 蓝条：战斗中不用抬头看 HUD 也知道自己还剩多少 */
  if(!P.dead){
    const bw=44;
    ctx.fillStyle='rgba(0,0,0,.62)'; ctx.fillRect(P.x-bw/2,P.y-34,bw,5);
    ctx.fillStyle=P.hp<=P.maxhp*0.3?'#ff5d5d':'#e5484d'; ctx.fillRect(P.x-bw/2+0.5,P.y-33.5,(bw-1)*clamp(P.hp/P.maxhp,0,1),4);
    ctx.fillStyle='rgba(0,0,0,.62)'; ctx.fillRect(P.x-bw/2,P.y-28,bw,4);
    ctx.fillStyle='#4da3ff'; ctx.fillRect(P.x-bw/2+0.5,P.y-27.5,(bw-1)*clamp(P.energy/P.maxen,0,1),3);
  }
  /* 寒霜光环范围（淡淡一圈，让玩家看得见技能在生效） */
  if(G.skills.frost&&!P.dead){
    const fr=90+18*(G.skills.frost-1);
    ctx.fillStyle='rgba(127,216,255,.05)'; ctx.beginPath(); ctx.arc(P.x,P.y,fr,0,6.29); ctx.fill();
    ctx.strokeStyle='rgba(127,216,255,.22)'; ctx.lineWidth=1.4; ctx.beginPath(); ctx.arc(P.x,P.y,fr,0,6.29); ctx.stroke(); ctx.lineWidth=1;
  }
  /* 选中建筑射程圈 */
  if(G.selected&&TD_DEFS[G.selected.type]&&TD_DEFS[G.selected.type].range){
    ctx.strokeStyle='rgba(245,197,66,.5)'; ctx.lineWidth=1.6;
    ctx.beginPath(); ctx.arc(G.selected.x,G.selected.y,tdEffRange(G.selected),0,6.29); ctx.stroke(); ctx.lineWidth=1;
  }
  /* 放置幽灵（手机两段确认时，虚影停在已点的位置上） */
  if(G.placing){
    const g0=(G.placePending&&document.body.classList.contains('touch'))?G.placePending:tdGhostTile();
    const snap=tdFindPlace(g0.tx,g0.ty,document.body.classList.contains('touch')?2:0), g=snap||g0, d=TD_DEFS[G.placing.replace('@2','')], ok=!!snap;
    const gx=g.tx*TILE, gy=g.ty*TILE;
    ctx.fillStyle=ok?'rgba(87,217,119,.3)':'rgba(229,72,77,.32)'; ctx.fillRect(gx,gy,TILE,TILE);
    ctx.strokeStyle=ok?'#57d977':'#e5484d'; ctx.lineWidth=2; ctx.strokeRect(gx+1,gy+1,TILE-2,TILE-2); ctx.lineWidth=1;
    const fakeB={type:G.placing.replace('@2',''),tx:g.tx,ty:g.ty,lv:G.placing.slice(-2)==='@2'?2:1};
    const rr2=d.range?tdEffRange(fakeB):(d.trigR||d.slowR||0);
    if(rr2){ ctx.strokeStyle='rgba(255,255,255,.4)'; ctx.setLineDash([6,5]); ctx.beginPath(); ctx.arc(gx+TILE/2,gy+TILE/2,rr2,0,6.29); ctx.stroke(); ctx.setLineDash([]); }
    const spotK=tdSpotAt(g.tx,g.ty);
    ctx.fillStyle='#fff'; ctx.font='bold 11px sans-serif'; ctx.textAlign='center';
    ctx.fillText(d.ico+' '+d.name+(ok?(spotK==='range'?' · ⛰高地射程+25%':(spotK==='dmg'?' · ⚔大道口伤害+25%':'')):' · 放不下'),gx+TILE/2,gy-6);
  }
  /* 搬家幽灵 */
  if(G.moving){
    const g0=tdGhostTile(), gx=g0.tx*TILE, gy=g0.ty*TILE;
    ctx.fillStyle='rgba(245,197,66,.25)'; ctx.fillRect(gx,gy,TILE,TILE);
    ctx.strokeStyle='#f5c542'; ctx.lineWidth=2; ctx.strokeRect(gx+1,gy+1,TILE-2,TILE-2); ctx.lineWidth=1;
    ctx.fillStyle='#ffd94d'; ctx.font='bold 11px sans-serif'; ctx.textAlign='center';
    ctx.fillText('🚚 搬到这里',gx+TILE/2,gy-6);
  }
  /* 挥砍 / 子弹 / 敌弹 / 粒子 / 环 / 文字（同地牢渲染） */
  if(P.circle&&P.circle.t>0){ const c=P.circle;
    drawGlow(c.x,c.y,c.r+16,'#c39bff',0.3);
    ctx.save(); ctx.globalAlpha=0.7; ctx.strokeStyle='#c39bff'; ctx.lineWidth=2.2;
    ctx.beginPath(); ctx.arc(c.x,c.y,c.r,0,6.29); ctx.stroke(); ctx.restore(); ctx.globalAlpha=1;
  }
  if((P.shieldT||0)>0){ ctx.save(); ctx.strokeStyle='rgba(127,232,255,.9)'; ctx.lineWidth=3.5; ctx.beginPath(); ctx.arc(P.x,P.y,27,P.face-1.05,P.face+1.05); ctx.stroke(); ctx.restore(); }
  G.slashes.forEach(s=>{
    const k=s.t/s.max, LL=s.len*(s.big?1.3:1);
    ctx.save(); ctx.translate(s.x,s.y); ctx.rotate(s.ang+(s.vert?1.25:0));
    ctx.globalAlpha=k*0.5; ctx.fillStyle=s.color;
    ctx.beginPath(); ctx.moveTo(0,0); ctx.arc(0,0,LL,-s.arc/2,s.arc/2); ctx.closePath(); ctx.fill();
    ctx.globalAlpha=k*0.55; ctx.fillStyle='#ffffff';
    ctx.beginPath(); ctx.moveTo(0,0); ctx.arc(0,0,LL*0.8,-s.arc/2,s.arc/2); ctx.closePath(); ctx.fill();
    ctx.restore(); ctx.globalAlpha=1;
  });
  if(G.bullets.length>150) TavernRenderer.tracers(ctx,G.bullets,isVisible);
  else G.bullets.forEach(b=>{
    if(!isVisible(b.x,b.y)) return;
    const ba=Math.atan2(b.vy,b.vx);
    if(b.wtype==='staff'){
      addLight(b.x,b.y,50,0.5);
      const tx=b.x-b.vx*0.045, ty=b.y-b.vy*0.045;
      const tg=ctx.createLinearGradient(tx,ty,b.x,b.y);
      tg.addColorStop(0,rgba(b.color,0)); tg.addColorStop(1,rgba(b.color,0.5));
      ctx.strokeStyle=tg; ctx.lineWidth=b.r*1.5; ctx.lineCap='round';
      ctx.beginPath(); ctx.moveTo(tx,ty); ctx.lineTo(b.x,b.y); ctx.stroke(); ctx.lineCap='butt';
    } else {
      ctx.strokeStyle='rgba(240,235,220,.3)'; ctx.lineWidth=1.6;
      ctx.beginPath(); ctx.moveTo(b.x-b.vx*0.03,b.y-b.vy*0.03); ctx.lineTo(b.x,b.y); ctx.stroke();
    }
    ctx.save(); ctx.translate(b.x,b.y); ctx.rotate(ba);
    if(b.wtype==='staff'){
      drawGlow(0,0,b.r+8,b.color,0.85);
      ctx.fillStyle=b.color; ctx.beginPath(); ctx.arc(0,0,b.r,0,6.29); ctx.fill();
      ctx.fillStyle='rgba(255,255,255,.9)'; ctx.beginPath(); ctx.arc(-1,-1,b.r*0.42,0,6.29); ctx.fill();
    } else if(b.icon==='sakura'){
      ctx.rotate(G.time*14);
      ctx.fillStyle=b.color; for(let i=0;i<4;i++){ ctx.rotate(Math.PI/2); ctx.beginPath(); ctx.ellipse(3.4,0,3.6,1.9,0,0,6.29); ctx.fill(); }
      ctx.fillStyle='#fff0f7'; ctx.beginPath(); ctx.arc(0,0,1.7,0,6.29); ctx.fill();
    } else {
      ctx.fillStyle='#d8c49a'; ctx.fillRect(-8,-1.1,13,2.2);
      ctx.fillStyle='#eef4fa'; ctx.beginPath(); ctx.moveTo(5,-2.6); ctx.lineTo(10,0); ctx.lineTo(5,2.6); ctx.closePath(); ctx.fill();
      ctx.fillStyle=b.color; ctx.fillRect(-8,-3,3.4,2); ctx.fillRect(-8,1,3.4,2);
    }
    ctx.restore();
  });
  G.ebullets.forEach(b=>{ drawGlow(b.x,b.y,b.r+8,b.color,0.75); ctx.fillStyle=b.color; ctx.beginPath(); ctx.arc(b.x,b.y,b.r,0,6.29); ctx.fill(); ctx.fillStyle='rgba(255,255,255,.75)'; ctx.beginPath(); ctx.arc(b.x-1.2,b.y-1.2,b.r*0.36,0,6.29); ctx.fill(); });
  if(G.hitmarks) G.hitmarks.forEach(m=>{
    const k=m.t/m.max, sz=m.crit?11:7;
    ctx.globalAlpha=k; ctx.strokeStyle=m.crit?'#f5c542':'#ffffff'; ctx.lineWidth=m.crit?2.6:2;
    ctx.beginPath(); ctx.moveTo(m.x-sz,m.y-sz); ctx.lineTo(m.x+sz,m.y+sz); ctx.moveTo(m.x+sz,m.y-sz); ctx.lineTo(m.x-sz,m.y+sz); ctx.stroke(); ctx.lineWidth=1; ctx.globalAlpha=1;
  });
  G.parts.forEach(p=>{
    if(!isVisible(p.x,p.y,p.kind==='arc'?170:85)) return;
    if(p.kind==='ghost'){ const gs=SPR_W[p.ekind]||SPR[p.ekind]; if(gs){ const k=Math.max(0,p.t/p.max), sc=(p.S||2.2)*(0.5+0.5*k); ctx.globalAlpha=k*0.85; ctx.save(); ctx.translate(p.x,p.y-(1-k)*8); ctx.rotate((1-k)*0.55*(p.flip||1)); ctx.scale(sc*(p.flip||1),sc); ctx.drawImage(gs,-gs.width/2,-gs.height/2); ctx.restore(); ctx.globalAlpha=1; } return; }
    if(p.kind==='bolt'){ ctx.strokeStyle='#ffe066'; ctx.lineWidth=3; ctx.beginPath(); ctx.moveTo(p.x,p.y-64); ctx.lineTo(p.x+6,p.y-30); ctx.lineTo(p.x-3,p.y-14); ctx.lineTo(p.x+4,p.y); ctx.stroke(); return; }
    if(p.kind==='tongue'){
      ctx.save(); ctx.globalAlpha=p.t/p.max; ctx.strokeStyle=p.color; ctx.lineWidth=5;
      ctx.lineCap='round'; ctx.beginPath(); ctx.moveTo(p.x,p.y); ctx.lineTo(p.x2,p.y2); ctx.stroke(); ctx.restore();
      return;
    }
    if(p.kind==='arc'){ ctx.globalAlpha=Math.max(0,p.t/p.max); ctx.strokeStyle='#ffe066'; ctx.lineWidth=2; ctx.beginPath(); ctx.moveTo(p.x,p.y); const seg=4; for(let i=1;i<=seg;i++){ const fx=p.x+(p.x2-p.x)*i/seg, fy=p.y+(p.y2-p.y)*i/seg+(i<seg?rnd(-6,6):0); ctx.lineTo(fx,fy); } ctx.stroke(); ctx.globalAlpha=1; return; }
    if(p.kind==='fog'){ ctx.globalAlpha=Math.sin(Math.min(1,Math.max(0,1-p.t/p.max))*Math.PI)*0.13; if(SMOKE_C) ctx.drawImage(SMOKE_C,p.x-p.size,p.y-p.size*0.6,p.size*2,p.size*1.2); ctx.globalAlpha=1; return; }
    if(p.kind==='smoke'){ const rr=p.size*(1.7-p.t/p.max); ctx.globalAlpha=Math.max(0,p.t/p.max)*0.55; if(SMOKE_C) ctx.drawImage(SMOKE_C,p.x-rr,p.y-rr,rr*2,rr*2); ctx.globalAlpha=1; return; }
    if(p.kind==='wisp'){ ctx.globalAlpha=Math.max(0,p.t/p.max)*0.5; ctx.fillStyle=p.color; ctx.beginPath(); ctx.arc(p.x,p.y,p.size*1.7,0,6.29); ctx.fill(); ctx.globalAlpha=Math.max(0,p.t/p.max)*0.95; ctx.beginPath(); ctx.arc(p.x,p.y,p.size*0.7,0,6.29); ctx.fill(); ctx.globalAlpha=1; return; }
    if(p.kind==='ambient'){ ctx.globalAlpha=Math.max(0,Math.min(1,p.t/p.max))*0.85; ctx.fillStyle=p.color; ctx.beginPath(); ctx.arc(p.x,p.y,p.size,0,6.29); ctx.fill(); ctx.globalAlpha=1; return; }
    if(SETTINGS.quality==='high'&&p.color&&p.color.charAt(0)==='#') drawGlow(p.x,p.y,p.size*2.6,p.color,Math.max(0,p.t/p.max)*0.7);
    ctx.globalAlpha=Math.max(0,p.t/p.max); ctx.fillStyle=p.color; ctx.fillRect(p.x-p.size/2,p.y-p.size/2,p.size,p.size); ctx.globalAlpha=1;
  });
  G.rings.forEach(r=>{
    const k=1-r.t/r.max;
    ctx.globalAlpha=(1-k)*0.8; ctx.strokeStyle=r.color; ctx.lineWidth=2.5*(1-k)+0.6;
    ctx.beginPath(); ctx.arc(r.x,r.y,6+k*r.maxR,0,6.29); ctx.stroke(); ctx.globalAlpha=1;
  });
  ctx.textAlign='center';
  G.texts.forEach(tx2=>{ const age=0.8-tx2.t, pop=age<0.12?(0.6+age/0.12*0.55):Math.max(1,1.15-(age-0.12)*0.3); ctx.font='900 '+((tx2.size||12.5)*pop)+'px sans-serif'; ctx.globalAlpha=Math.min(1,tx2.t/0.4); ctx.fillStyle='#000'; ctx.fillText(tx2.txt,tx2.x+1.5,tx2.y+1.5); ctx.fillStyle=tx2.color; ctx.fillText(tx2.txt,tx2.x,tx2.y); ctx.globalAlpha=1; });
  ctx.restore();
  renderLighting(cam.x-shx,cam.y-shy,0.34);
  drawThreats(-cam.x+shx,-cam.y+shy);
  if(G.wave>0&&G.wave%3===0){ ctx.fillStyle='rgba(165,35,45,.06)'; ctx.fillRect(0,0,VW,VH); }
  applyGrain();
  const vg=ctx.createRadialGradient(VW/2,VH/2,Math.min(VW,VH)*0.42,VW/2,VH/2,Math.max(VW,VH)*0.78);
  vg.addColorStop(0,'rgba(0,0,0,0)'); vg.addColorStop(1,'rgba(0,0,0,.46)');
  ctx.fillStyle=vg; ctx.fillRect(0,0,VW,VH);
  drawComboGlow();
  if(G.bannerT>0&&G.banner){
    ctx.globalAlpha=Math.min(1,G.bannerT);
    ctx.font='900 clamp(17px,4.4vw,27px) sans-serif'; ctx.textAlign='center';
    ctx.fillStyle='#000'; ctx.fillText(G.banner,VW/2+2,VH*0.2+2);
    ctx.fillStyle=G.banner.indexOf('Boss')>=0?'#ff8a8a':'#ffd94d'; ctx.fillText(G.banner,VW/2,VH*0.2);
    ctx.globalAlpha=1;
  }
  if(G.combo>=5){ ctx.font='900 17px sans-serif'; ctx.textAlign='right'; ctx.fillStyle='#000'; ctx.fillText(G.combo+' 连击',VW-15,104); ctx.fillStyle='#ffd94d'; ctx.fillText(G.combo+' 连击',VW-16,103); }
  if(P.dead){
    ctx.font='900 20px sans-serif'; ctx.textAlign='center';
    ctx.fillStyle='#000'; ctx.fillText('复活中 '+Math.max(0,P.respawnT).toFixed(0)+' 秒',VW/2+2,VH*0.34+2);
    ctx.fillStyle='#7fe8ff'; ctx.fillText('复活中 '+Math.max(0,P.respawnT).toFixed(0)+' 秒',VW/2,VH*0.34);
  }
}
/* ================= 主循环 ================= */
const simulationClock=TavernClock();
function loop(ts){
  requestAnimationFrame(loop);
  const dt=Math.max(0,Math.min(0.065,(ts-lastTime)/1000||0.016)); lastTime=ts;
  if(running&&!paused||inLobby&&!lobbyBlocked()){
    simulationClock.advance(dt, step=>{
      if(running&&!paused){
        if(G&&G.hitstop>0) G.hitstop=Math.max(0,G.hitstop-step);
        if(G&&G.td) updateTD(step);
        else { update(step); updateHUDLight(); }
      }
      if(inLobby&&!lobbyBlocked()) updateLobby(step);
    });
  } else simulationClock.reset();
  updateComboUI();
  if(!G||inLobby||G.td) $('guideTip').classList.remove('on');
  syncBossSpellHud();
  draw();
}
let hudTick=0;
function updateHUDLight(){ hudTick++; if(hudTick%6===0) updateHUD(); }
requestAnimationFrame(loop);

/* ================= 输入 ================= */
window.addEventListener('keydown',e=>{
  keys[e.code]=true;
  if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code)) e.preventDefault();
  if(inLobby){ if(e.code==='KeyE' && !lobbyBlocked()) lobbyInteract(); return; }
  /* Esc 取消放置模式：直接处理，不绕暂停逻辑——以前绕一圈容易被全屏/面板状态吞掉，
     表现就是「Esc 取消不掉」。取消不扣背包、不扣金币 */
  if(e.code==='Escape'&&G&&G.td&&(G.placing||G.moving)){
    if(G.moving){ G.coins+=20; G.moving=null; showToast('已取消搬家（20 金币已退）'); } else { G.placing=null; showToast('已取消放置（背包没扣）'); }
    G.placePending=null; tdSetHint(''); beep(330,0.07,'square',0.03,-80);
    const pr=$('prompt'); if(pr) pr.style.display='none';
    updateTDHud(true); return;
  }
  if(e.code==='KeyE'){ doInteract(); }
  if(e.code==='Tab'){ e.preventDefault(); swapWeapons(); }
  if(e.code==='KeyQ') useSkill();
  /* 翻滚：空格 / Shift（全角色通用，不再用空格开火） */
  if((e.code==='Space'||e.code==='ShiftLeft'||e.code==='ShiftRight')&&!e.repeat) tryRoll();
  if(e.code==='Escape'||e.code==='KeyP') togglePause();
});
window.addEventListener('keyup',e=>{ keys[e.code]=false; if(e.code==='Space') e.preventDefault(); });
let wheelAcc=0;
window.addEventListener('wheel',e=>{ if(!G||G.state!=='play'||paused||inLobby) return; wheelAcc+=e.deltaY; if(Math.abs(wheelAcc)>24){ wheelAcc=0; swapWeapons(); } },{passive:true});
cv.addEventListener('pointermove',e=>{ const r=cv.getBoundingClientRect(); mouse.x=e.clientX-r.left; mouse.y=e.clientY-r.top; });
cv.addEventListener('pointerdown',e=>{ const r=cv.getBoundingClientRect(); const sx=e.clientX-r.left, sy=e.clientY-r.top;
  if(inLobby){ if(!lobbyBlocked()) lobbyTap(sx,sy); return; }
  if(G&&G.td&&G.state==='play'&&!paused){
    if(e.pointerType==='touch'){ tdCanvasTap(sx,sy); return; }
    mouse.x=sx; mouse.y=sy;
    if(tdCanvasTap(sx,sy)) return;
    mouse.down=true; return;
  }
  if(e.pointerType==='touch')return; mouse.down=true; mouse.x=sx; mouse.y=sy; });
window.addEventListener('pointerup',()=>mouse.down=false);
cv.addEventListener('contextmenu',e=>{ e.preventDefault(); useSkill(); });

/* 触屏摇杆 */
function bindStick(el, stick, onTap){
  const nub=el.querySelector('.nub');
  function setFromEvent(e){
    const r=el.getBoundingClientRect(), cx=r.left+r.width/2, cy=r.top+r.height/2;
    let dx=e.clientX-cx, dy=e.clientY-cy; const l=Math.hypot(dx,dy), max=r.width/2-8;
    if(l>max){ dx=dx/l*max; dy=dy/l*max; }
    stick.dx=dx/max; stick.dy=dy/max;
    nub.style.transform='translate(calc(-50% + '+dx+'px), calc(-50% + '+dy+'px))';
  }
  el.addEventListener('pointerdown',e=>{ stick.active=true; stick.id=e.pointerId; el.setPointerCapture(e.pointerId); setFromEvent(e); document.body.classList.add('touch'); });
  el.addEventListener('pointermove',e=>{ if(stick.active&&e.pointerId===stick.id) setFromEvent(e); });
  const end=e=>{ if(e.pointerId===stick.id){ stick.active=false; stick.dx=0; stick.dy=0; nub.style.transform='translate(-50%,-50%)'; } };
  el.addEventListener('pointerup',end); el.addEventListener('pointercancel',end);
}
bindStick($('stickL'),stickL); bindStick($('stickR'),stickR);
$('btnSkill').addEventListener('pointerdown',e=>{ e.preventDefault(); useSkill(); });
$('btnRoll').addEventListener('pointerdown',e=>{ e.preventDefault(); tryRoll(); });
$('btnSwap').addEventListener('pointerdown',e=>{ e.preventDefault(); if(inLobby){ if(!lobbyBlocked()) lobbyInteract(); return; } doInteract(); });
/* ---- 触屏检测：粗指针 / 触摸点 / ontouchstart 任一命中就算触屏设备 ---- */
function detectTouch(){
  const coarse = (window.matchMedia && (matchMedia('(pointer:coarse)').matches || matchMedia('(any-pointer:coarse)').matches))
    || 'ontouchstart' in window || (navigator.maxTouchPoints||0)>0;
  if(coarse) document.body.classList.add('touch');
  return coarse;
}
const IS_COARSE = window.matchMedia && matchMedia('(pointer:coarse)').matches;
detectTouch();
window.addEventListener('pointerdown', e=>{ if(e.pointerType==='touch') document.body.classList.add('touch'); }, {passive:true});
/* 手机同样是手动瞄准：左手走位、右手摇杆自己瞄，方向上有敌人才开火（不再默认自动开火/自动瞄准） */
/* ---- 全屏 + 锁横屏（进地牢/塔防时自动尝试，按钮可手动开关；iOS 等不支持时静默跳过） ---- */
function lockLandscape(){
  try{ if(screen.orientation && screen.orientation.lock){ const r=screen.orientation.lock('landscape'); if(r&&r.catch) r.catch(()=>{}); } }catch(e){}
}
const wechatBrowser=/MicroMessenger/i.test(navigator.userAgent);
function goFullscreen(enterOnly){
  if(wechatBrowser) return;
  if(document.fullscreenElement){
    if(enterOnly){ lockLandscape(); return; }
    try{ document.exitFullscreen(); }catch(e){}
    return;
  }
  const el=document.documentElement;
  if(!el.requestFullscreen) return;
  let p=null;
  try{ p=el.requestFullscreen({navigationUI:'hide'}); }
  catch(e){ try{ p=el.requestFullscreen(); }catch(e2){ return; } }
  if(p&&p.then) p.then(lockLandscape).catch(()=>{});
  else lockLandscape();
}
$('btnFullTop').onclick=()=>goFullscreen(false);
const fullscreenSetting=$('btnSetFullscreen');
fullscreenSetting.onclick=()=>goFullscreen(false);
function syncFullscreenSetting(){
  const active=!!document.fullscreenElement;
  const unavailable=wechatBrowser||(!active&&!document.fullscreenEnabled);
  document.body.classList.toggle('fullscreen-unavailable',unavailable);
  $('touchFullscreenOption').hidden=unavailable;
  fullscreenSetting.textContent=active?'退出全屏':'进入全屏';
}
document.addEventListener('fullscreenchange',syncFullscreenSetting);
syncFullscreenSetting();
const btnFL=$('btnFullLobby'); if(btnFL) btnFL.onclick=()=>goFullscreen(true);
['btnStart','btnEndless','btnCheckpointMenu','btnAgain'].forEach(id=>{
  const b=$(id); if(b) b.addEventListener('click', ()=>{ if(document.body.classList.contains('touch')) goFullscreen(true); });
});
/* ---- 竖屏提示条：触屏 + 竖屏才出现，关掉后本局不再弹 ---- */
let rotateDismissed=false;
function updRotateTip(){
  const tip=$('rotateTip'); if(!tip) return;
  tip.classList.toggle('show', !rotateDismissed && document.body.classList.contains('touch'));
}
$('btnRotateFull').onclick=()=>{ goFullscreen(true); };
$('btnRotateHide').onclick=()=>{ rotateDismissed=true; updRotateTip(); };
window.addEventListener('resize', updRotateTip);
window.addEventListener('orientationchange', ()=>setTimeout(updRotateTip,80));
setInterval(updRotateTip, 1200); updRotateTip();
/* ---- 互动键（代键盘 E）：文案随场景变——开箱 / 换武器 / 进裂隙 / 换人 / 放建筑 / 老虎机 ---- */
const btnSwapEl=$('btnSwap');
setInterval(()=>{
  if(!btnSwapEl) return;
  let label='互动', hot=false;
  if(inLobby){
    if(typeof LOB!=='undefined' && LOB && LOB.near){ label=(LOB.near.hero!==undefined)?'换人':'互动'; hot=true; }
  } else if(G&&G.td){
    if(G.moving){ label='搬到这'; hot=true; }
    else if(G.placing){ label='放置'; hot=true; }
    else if(G.buildings&&G.buildings[0]&&P&&Math.hypot(G.buildings[0].x-P.x, G.buildings[0].y-P.y)<84){ label='老虎机'; hot=true; }
  } else if(nearAction){
    hot=true;
    label=nearAction.type==='chest'?'开箱':(nearAction.type==='drop'?'换武器':(nearAction.type==='portalLocked'?'裂隙锁着':'进裂隙'));
  }
  if(btnSwapEl.textContent!==label) btnSwapEl.textContent=label;
  btnSwapEl.style.borderColor=hot?'#f5c542':'';
  btnSwapEl.style.color=hot?'#ffd94d':'';
},250);

/* ================= 菜单 ================= */
let selHero=0;
const hg=$('heroGrid');
HEROES.forEach((h,i)=>{
  const b=document.createElement('button'); b.className='hero-card'+(i===0?' sel':'');
  if(h.locked){ b.dataset.locked=h.locked; }
  const c=document.createElement('canvas'); c.width=h.spr.width; c.height=h.spr.height; c.getContext('2d').drawImage(h.spr,0,0);
  b.appendChild(c);
  const info=document.createElement('div');
  info.innerHTML='<div class="hn">'+h.name+'</div><div class="hs">'+h.desc+'</div>'+
    '<div class="statline"><span>❤ '+h.hp+'</span><span>🛡 '+h.armor+'</span><span>⚡ '+h.energy+'</span></div>'+
    '<div class="hskill">技能 · '+h.skillName+'：'+h.skillDesc+'</div>'+(h.locked?'<div class="hskill" style="color:var(--gold)">🔒 成就「Boss 猎手」达成后解锁</div>':'');
  b.appendChild(info);
  b.onclick=()=>{ if(typeof heroLocked==='function'&&heroLocked(h)){ showToast('🔒 '+h.name+' 还没解锁：先达成成就「Boss 猎手」（击杀 Boss 3 次）'); beep(160,0.12,'square',0.04,-40); return; } selHero=i; hg.querySelectorAll('.hero-card').forEach((el,k)=>el.classList.toggle('sel',k===i)); beep(660,0.06,'square',0.03); };
  hg.appendChild(b);
});
/* 主菜单 1→10 层路线图 */
(function buildRouteStrip(){
  const strip=$('routeStrip'); if(!strip) return;
  FLOOR_NAMES.forEach((nm,i)=>{
    if(i>0){ const a=document.createElement('span'); a.className='route-arrow'; a.textContent='▸'; strip.appendChild(a); }
    const d=document.createElement('div'); d.className='route-node'+(i===TOTAL_FLOORS-1?' boss':'');
    d.innerHTML='<div class="rn">'+(i+1)+'</div><div class="rf">'+nm+'</div>';
    strip.appendChild(d);
  });
})();
function refreshLobbyStats(){
  const el=document.getElementById('lobbyStats'); if(!el) return;
  el.textContent='🪙 金币 '+META.bank+'  |  🔮 魔晶 '+(META.gems||0)+'  |  💠 宝石（龙鳞） '+META.mats.scale+'  |  🍺 声望 · 冒险 '+META.runs+' 局'+(META.title?' · 称号「'+META.title+'」':'')+(META.freeSpin?' · 免费老虎机 ×'+META.freeSpin:'');
}
function renderMetaShop(){
  /* 同一份商店渲染到两处：隐藏的旧面板（兼容）与补给站打开的补给站页 */
  [['metaBal','metaRuns','shopGrid'],['metaBal2','metaRuns2','shopGrid2']].forEach(ids=>{
    const balEl=$(ids[0]), runEl=$(ids[1]), grid=$(ids[2]);
    if(balEl) balEl.textContent=META.bank;
    if(runEl) runEl.textContent=META.runs;
    if(!grid) return;
    grid.innerHTML='';
    SHOP.forEach(it=>{
      const lv=META.lv[it.key], maxed=lv>=it.max, afford=META.bank>=it.cost;
      const b=document.createElement('button'); b.className='shop-item'; b.disabled=maxed||!afford;
      b.innerHTML='<div class="sn">'+it.ico+' '+it.name+' <span style="color:var(--gold)">'+'●'.repeat(lv)+'○'.repeat(it.max-lv)+'</span></div><div class="sd">'+it.per+' / 级</div><div class="sc">'+(maxed?'已满级':it.cost+' 金币')+'</div>';
      b.onclick=()=>{ if(META.bank<it.cost||META.lv[it.key]>=it.max) return; META.bank-=it.cost; META.lv[it.key]++; savePersist(); sfx.pickup(); renderMetaShop(); };
      grid.appendChild(b);
    });
  });
  refreshLobbyStats();
  renderGoldSink();
  renderMirror();
  renderForms();
}
function renderMirror(){
  const bal=$('mirrorBal'); if(bal) bal.textContent=META.gems||0;
  const grid=$('mirrorGrid'); if(!grid) return;
  grid.innerHTML='';
  MIRROR.forEach(it=>{
    const lv=(META.mirror&&META.mirror[it.key])||0, maxed=lv>=it.max, cost=maxed?null:it.costs[lv];
    const afford=!maxed&&(META.gems||0)>=cost;
    const b=document.createElement('button'); b.className='shop-item'; b.disabled=maxed||!afford;
    b.innerHTML='<div class="sn">'+it.ico+' '+it.name+' <span style="color:var(--purple)">'+'●'.repeat(lv)+'○'.repeat(it.max-lv)+'</span></div><div class="sd">'+it.per+'（现 '+lv+' 级）</div><div class="sc">'+(maxed?'已满级':cost+' 魔晶')+'</div>';
    b.onclick=()=>{ const l2=(META.mirror[it.key]||0); if(l2>=it.max||(META.gems||0)<it.costs[l2]) return; META.gems-=it.costs[l2]; META.mirror[it.key]=l2+1; savePersist(); sfx.level(); showToast('🪞 圣镜「'+it.name+'」升到 '+(l2+1)+' 级 · 下一局生效'); renderMetaShop(); };
    grid.appendChild(b);
  });
}
function renderForms(){
  const el=$('formGrid'); if(!el) return;
  let html='<div class="forge-grid">';
  Object.keys(FORMS).forEach(name=>{
    const f=FORMS[name], owned=!!(META.forms&&META.forms[name]), afford=(META.gems||0)>=f.cost;
    html+='<div class="forge-card"><div class="fn">⚔ '+name+' · 形态II「'+f.form+'」</div><div class="fc">'+f.desc+'<br>解锁后，这把武器每次出场都自动是形态 II。</div>'+
      (owned?'<button class="ghostbtn" disabled style="opacity:.6">✔ 已解锁 · 自动生效</button>'
            :'<button class="ghostbtn" data-form="'+name+'" '+(afford?'':'disabled style="opacity:.45"')+'>🔮 解锁 · '+f.cost+' 魔晶'+(afford?'':'（魔晶不足）')+'</button>')+'</div>';
  });
  html+='</div>';
  el.innerHTML=html;
  el.querySelectorAll('[data-form]').forEach(b=>{ b.onclick=()=>{ const name=b.getAttribute('data-form'), f=FORMS[name]; if(!f||META.forms[name]||(META.gems||0)<f.cost) return; META.gems-=f.cost; META.forms[name]=1; savePersist(); sfx.level(); showToast('⚔ '+name+' 形态II「'+f.form+'」已解锁！'); renderMetaShop(); }; });
}
function renderGoldSink(){
  const el=$('goldSink'); if(!el) return;
  el.innerHTML='<div class="shop-grid">'+
    '<button class="shop-item" id="gsLottery"><div class="sn">🎰 金币抽奖</div><div class="sd">随机出：碎铁×3 / 魔尘×2 / 龙鳞×1 / 免费老虎机×1 / 金币 180 / 休整增益</div><div class="sc">100 金币 / 次</div></button>'+
    '<button class="shop-item" id="gsIron"><div class="sn">⛓ 换碎铁 ×2</div><div class="sd">金币直接换合成材料</div><div class="sc">40 金币</div></button>'+
    '<button class="shop-item" id="gsDust"><div class="sn">✦ 换魔尘 ×1</div><div class="sd">金币直接换合成材料</div><div class="sc">120 金币</div></button>'+
    '<button class="shop-item" id="gsScale"><div class="sn">🐉 换龙鳞 ×1</div><div class="sd">金币直接换合成材料</div><div class="sc">350 金币</div></button></div>';
  const dis=(id,on)=>{ const b=$(id); if(b) b.disabled=!on; };
  dis('gsLottery',META.bank>=100); dis('gsIron',META.bank>=40); dis('gsDust',META.bank>=120); dis('gsScale',META.bank>=350);
  const lot=$('gsLottery'); if(lot) lot.onclick=()=>{ if(META.bank<100) return; META.bank-=100; const r=Math.random(); let msg='';
    if(r<0.28){ META.mats.iron+=3; msg='抽中碎铁 ×3！'; } else if(r<0.5){ META.mats.dust+=2; msg='抽中魔尘 ×2！'; }
    else if(r<0.62){ META.mats.scale+=1; msg='抽中龙鳞 ×1！'; } else if(r<0.78){ META.freeSpin=(META.freeSpin||0)+1; msg='抽中免费老虎机 ×1（塔防里用）！'; }
    else if(r<0.92){ META.bank+=180; msg='抽中金币 180，净赚 80！'; } else { META.rest=1; msg='抽中休整增益：下一局生命 +2、能量 +60（篝火同款）！'; }
    savePersist(); sfx.chest(); showToast('🎰 '+msg); renderMetaShop(); };
  const buy=(id,cost,fn,msg)=>{ const b=$(id); if(b) b.onclick=()=>{ if(META.bank<cost) return; META.bank-=cost; fn(); savePersist(); sfx.coin(); showToast(msg); renderMetaShop(); }; };
  buy('gsIron',40,()=>{ META.mats.iron+=2; },'已兑换碎铁 ×2');
  buy('gsDust',120,()=>{ META.mats.dust+=1; },'已兑换魔尘 ×1');
  buy('gsScale',350,()=>{ META.mats.scale+=1; },'已兑换龙鳞 ×1');
}
renderMetaShop();
refreshCheckpointUI();
/* ================= 武器工坊页面 ================= */
function renderForge(){
  const bar=$('matBar');
  bar.innerHTML='<span style="color:var(--gold)"><img class="ico" src="data:image/png;base64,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" alt=""> 金库 '+META.bank+' 金币</span>'+MATS.map(m=>'<span style="color:'+m.color+'">'+m.ico+' '+m.name+' ×'+META.mats[m.id]+'</span>').join('')+
    '<span>武器库：'+(META.forged.length? META.forged.map(id=>{ const r=FORGE_RECIPES.find(x=>x.id===id); return r?r.name:id; }).join('、') : '空')+'</span>';
  const grid=$('forgeGrid'); grid.innerHTML='';
  FORGE_RECIPES.forEach(r=>{
    const owned=META.forged.includes(r.id), equipped=META.startWeapon===r.id, afford=canAffordRecipe(r);
    const card=document.createElement('div'); card.className='forge-card';
    card.innerHTML='<div class="fn"><span class="'+RARCLS[r.weapon.rar]+'">'+r.name+'</span></div>'+
      '<div class="fc">配方来源：'+r.from+'<br>消耗：<b>'+recipeCostText(r)+'</b><br>属性：伤害 '+r.weapon.dmg+' · '+r.weapon.trait+'</div>';
    const b=document.createElement('button'); b.className='ghostbtn';
    if(equipped){ b.textContent='✔ 已设为开局武器（点击取消）'; b.onclick=()=>{ META.startWeapon=null; savePersist(); sfx.pickup(); renderForge(); }; }
    else if(owned){ b.textContent='设为开局武器'; b.onclick=()=>{ META.startWeapon=r.id; savePersist(); sfx.pickup(); renderForge(); }; }
    else { b.textContent=afford?'⚒ 合成':'材料/金币不足'; b.disabled=!afford; b.onclick=()=>{ if(!canAffordRecipe(r)) return; META.bank-=r.cost.gold; MATS.forEach(m=>{ if(r.cost[m.id]) META.mats[m.id]-=r.cost[m.id]; }); META.forged.push(r.id); savePersist(); sfx.chest(); renderForge(); renderMetaShop(); }; }
    card.appendChild(b); grid.appendChild(card);
  });
}
/* ================= 地图模式页面 ================= */
const FLOOR_MONSTERS=[
  '史莱姆 · 哥布林 · 蝙蝠 · 狼','史莱姆 · 哥布林 · 蜘蛛 · 狼 · 蝙蝠','骷髅战士 · 兽人 · 蜘蛛 · 哥布林 · 狼',
  '骷髅战士 · 邪教徒 · 兽人 · 山洞巨魔','邪教徒 · 骷髅战士 · 兽人 · 巨蛛 · 狼','史莱姆群 · 兽人 · 邪教徒 · 巨魔',
  '骷髅战士 · 蜘蛛 · 邪教徒 · 狼群','兽人 · 骷髅战士 · 邪教徒 · 巨魔','全怪种混编 · 精英频出','金骷髅神射手 · 骨瞳（终局 Boss）· 邪教徒 · 骷髅战士'
];
/* 各层具名 Boss 提示（地图模式详情用） */
const FLOOR_BOSS={3:'中途 Boss：兽人蛮王 · 铁颅（重锤砸地 / 冲锋 / 狂怒）· 专属掉落「雷电战锤」',6:'中途 Boss：巨蛤蟆 · 吞泽咕噜王（跳压 / 舌头抓人 / 喷毒液 / 召唤小蛤蟆）· 专属掉落「影牙毒匕」',8:'中途 Boss：云蛇飞龙 · 苍岚（俯冲 / 喷毒雾 / 召唤狂风）· 专属掉落「凤凰羽杖」',10:'终局 Boss：金骷髅神射手 · 骨瞳（三连射 / 穿透箭 / 召唤骷髅）· 专属掉落「虚空魔典」'};
let selMapFloor=1;
function floorStatus(f){ if(META.won||META.best>f) return ['done','✔ 已通关']; if(META.best===f) return ['now','▶ 已到达']; return ['todo','未通关']; }
function renderMapMode(){
  const grid=$('mapGrid'); grid.innerHTML='';
  for(let f=1;f<=TOTAL_FLOORS;f++){
    const th=THEMES[f-1], st=floorStatus(f);
    const b=document.createElement('button'); b.className='map-card'+(selMapFloor===f?' sel':'');
    b.innerHTML='<span class="mf"><span class="swatch" style="background:'+th.floor+'"></span>第 '+f+' 层 · '+FLOOR_NAMES[f-1]+'<span class="badge '+st[0]+'">'+st[1]+'</span></span>'+
      '<div class="mt">怪物：'+FLOOR_MONSTERS[f-1]+'<br>推荐强度：生命 '+(7+(f-1)*2)+' · 武器伤害 '+(6+f*3)+' 左右 · 精英率 '+(6+f)+' %</div>';
    b.onclick=()=>{ selMapFloor=f; renderMapMode(); };
    grid.appendChild(b);
  }
  const f=selMapFloor, th=THEMES[f-1], st=floorStatus(f);
  $('mapDetail').innerHTML='<b>第 '+f+' 层 · '+FLOOR_NAMES[f-1]+'</b>（'+st[1]+'）<br>主题色调：<span class="swatch" style="background:'+th.floor+'"></span>地面 <span class="swatch" style="background:'+th.wall+'"></span>墙体<br>怪物阵容：'+FLOOR_MONSTERS[f-1]+(FLOOR_BOSS[f]?'<br><span style="color:#ff8a8a">'+FLOOR_BOSS[f]+'</span>':'')+'<br>推荐强度：生命 '+(7+(f-1)*2)+' · 武器伤害 '+(6+f*3)+' 左右'+(f===TOTAL_FLOORS?' · Boss 血量 980，先清小怪再打王':'')+'<br><button class="bigbtn" id="btnStartFloor" style="margin-top:10px">从第 '+f+' 层开始 ▸</button>';
  $('btnStartFloor').onclick=()=>startRunFromFloor(f);
}
function startRunFromFloor(f){
  $('mapScr').classList.remove('on');
  startRun(selHero);
  if(f>1){
    G.floor=f;
    P.maxhp+=(f-1)*1; P.hp=P.maxhp;
    G.buffs.dmg*=1+0.10*(f-1);
    G.coins+=(f-1)*30; G.coinTotal+=(f-1)*30;
    const pool=[...BUFFS].sort(()=>Math.random()-0.5).slice(0,Math.min(4,f-1));
    pool.forEach(b=>b.apply());
    genFloor(); updateHUD(); updateBuffBar();
    showToast('地图模式 · 空降第 '+f+' 层（已补 '+pool.length+' 个天赋）');
  }
}
$('btnForgeBack').onclick=()=>{ $('forgeScr').classList.remove('on'); renderMetaShop(); };
$('btnMapBack').onclick=()=>$('mapScr').classList.remove('on');
$('btnEndless').onclick=()=>{ startTD(); };
$('btnReroll').onclick=()=>{ if(!G||G.rerolled||G.coins<30) return; G.coins-=30; G.rerolled=true; sfx.coin(); renderBuffChoices(); updateHUD(); };
$('btnCheckpoint').onclick=()=>startFromCheckpoint();
$('btnCheckpointMenu').onclick=()=>startFromCheckpoint();
function syncAttackMode(){
  const auto=SETTINGS.autoFire;
  const top=$('btnAuto');
  top.textContent=auto?'⚡ 自动攻击':'🎯 手动攻击';
  top.setAttribute('aria-pressed',String(auto));
  $('setAutoBtn').textContent=auto?'自动攻击 · 自动寻找附近目标':'手动攻击 · 按住鼠标或推右摇杆';
}
function toggleAttackMode(){
  SETTINGS.autoFire=!SETTINGS.autoFire;
  try { TavernSave.storage().setItem('dark-tavern-attack-mode',SETTINGS.autoFire?'auto':'manual'); } catch {}
  syncAttackMode();
  showToast(SETTINGS.autoFire?'⚡ 自动攻击：锁定附近可命中的敌人':'🎯 手动攻击：按住鼠标或推右摇杆瞄准');
  beep(660,0.06,'square',0.03);
}
$('btnAuto').onclick=toggleAttackMode;
syncAttackMode();
$('btnStart').onclick=()=>{ DAILY_RUN=false; startRun(selHero); };
/* 难度选择（营地）：写入存档，怪的血量/伤害与魔晶倍率按难度走 */
function syncDiffBtns(){ document.querySelectorAll('#diffRow .diffbtn').forEach(b=>b.classList.toggle('sel', b.getAttribute('data-diff')===META.diff)); refreshLobbyStats(); }
document.querySelectorAll('#diffRow .diffbtn').forEach(b=>{ b.onclick=()=>{ META.diff=b.getAttribute('data-diff'); savePersist(); syncDiffBtns(); showToast('难度：'+DIFF().label); beep(660,0.06,'square',0.03); }; });
syncDiffBtns();
/* 结算页「回城升级再战」：回营地并直接打开补给站（圣镜 / 形态都在那里） */
const _bes=$('btnEndShop'); if(_bes) _bes.onclick=()=>{ $('endScr').classList.remove('on'); $('hud').classList.remove('on'); $('tdHud').classList.remove('on'); $('topBtns').classList.remove('on'); $('menuScr').classList.add('on'); running=false; G=null; setLobbyMode(true); renderMetaShop(); $('workshopScr').classList.add('on'); };
$('btnAgain').onclick=()=>{ if(lastEndMode==='td') startTD(); else startRun(selHero); };
$('btnEndEndless').onclick=()=>{ startTD(); };
$('btnMenu2').onclick=()=>{ $('endScr').classList.remove('on'); $('hud').classList.remove('on'); $('tdHud').classList.remove('on'); $('tdPanel').classList.remove('on'); $('topBtns').classList.remove('on'); $('menuScr').classList.add('on'); running=false; G=null; setLobbyMode(true); renderMetaShop(); refreshCheckpointUI(); };
$('btnResume').onclick=()=>togglePause(false);
$('btnRestart2').onclick=()=>{ $('pauseScr').classList.remove('on'); if(lastEndMode==='td'&&G&&G.td) startTD(); else if(lastEndMode==='td') startTD(); else startRun(selHero); };
$('btnQuit').onclick=()=>{ $('pauseScr').classList.remove('on'); $('hud').classList.remove('on'); $('tdHud').classList.remove('on'); $('tdPanel').classList.remove('on'); $('bossBar').classList.remove('on'); $('topBtns').classList.remove('on'); $('menuScr').classList.add('on'); running=false; paused=false; G=null; setLobbyMode(true); renderMetaShop(); refreshCheckpointUI(); };
$('btnPause').onclick=()=>togglePause();
/* ---- 设置（齿轮入口）+ 声音图标切换 + 塔防按钮接线 ---- */
function syncSoundBtns(){
  const img=muted?'data:image/png;base64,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':'data:image/png;base64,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';
  $('btnSound').innerHTML='<img src="'+img+'" alt="声音">';
  const sb=$('setSoundBtn'); if(sb) sb.innerHTML='<img class="ico" src="'+img+'" alt=""> '+(muted?'已关 · 点开启':'已开 · 点关闭');
}
function toggleSound(){ muted=!muted; syncSoundBtns(); if(!muted) beep(660,0.08,'square',0.04); }
$('btnSound').onclick=function(){ toggleSound(); };
function syncSetBtns(){
  syncSoundBtns();
  syncAttackMode();
  const ab2=$('setAimBtn'); if(ab2) ab2.textContent=SETTINGS.aimAssist?'已开 · 点关闭':'已关 · 点开启';
  $('setLightBtn').textContent=SETTINGS.light?'已开 · 点关闭':'已关 · 点开启';
  $('setGrainBtn').textContent=SETTINGS.grain?'已开 · 点关闭':'已关 · 点开启';
}
function openSettings(){ if(G&&G.state==='play'&&!inLobby) paused=true; syncSetBtns(); $('setScr').classList.add('on'); }
function closeSettings(){ $('setScr').classList.remove('on'); if(G&&G.state==='play'&&!$('pauseScr').classList.contains('on')&&!$('tdPanel').classList.contains('on')) paused=false; }
$('btnSettings').onclick=()=>openSettings();
$('btnLobbySettings').onclick=()=>openSettings();
$('btnSettings2').onclick=()=>openSettings();
$('btnSetBack').onclick=()=>closeSettings();
$('setSoundBtn').onclick=()=>{ toggleSound(); };
$('setAutoBtn').onclick=toggleAttackMode;
const _aimBtn=$('setAimBtn'); if(_aimBtn) _aimBtn.onclick=function(){ SETTINGS.aimAssist=!SETTINGS.aimAssist; syncSetBtns(); showToast('瞄准吸附：'+(SETTINGS.aimAssist?'开（轻微修正方向）':'关（纯手动瞄准）')); beep(660,0.06,'square',0.03); };
$('setLightBtn').onclick=function(){ SETTINGS.light=!SETTINGS.light; syncSetBtns(); beep(660,0.06,'square',0.03); };
$('setGrainBtn').onclick=function(){ SETTINGS.grain=!SETTINGS.grain; syncSetBtns(); beep(660,0.06,'square',0.03); };
syncSoundBtns();
function setTDMore(open){
  $('btnTDMore').setAttribute('aria-expanded',String(open));
  $('tdMore').classList.toggle('on',open);
}
$('btnTDMore').onclick=()=>setTDMore($('btnTDMore').getAttribute('aria-expanded')!=='true');
$('btnTDSlot').onclick=()=>openTDPanel('slot');
$('btnTDHero').onclick=()=>openTDPanel('hero');
$('btnTDBuild').onclick=()=>openTDPanel('build');
$('btnTDNext').onclick=()=>{ if(G&&G.td&&G.phase==='prep') tdStartWave(true); };
$('btnTDQuit').onclick=()=>{ if(G&&G.td&&G.state==='play') tdEnd(true); };
$('btnTDPanelClose').onclick=()=>closeTDPanel();
$('btnTDCancel').onclick=()=>{ if(G&&G.td&&(G.placing||G.moving)){ if(G.moving){ G.coins+=20; G.moving=null; showToast('已取消搬家（20 金币已退）'); } else { G.placing=null; G.placePending=null; showToast('已取消放置（背包没扣）'); } tdSetHint(''); updateTDHud(true); } };
$('btnWorkshopBack').onclick=()=>{ $('workshopScr').classList.remove('on'); renderMetaShop(); };

/* ================= 出发营地（可走动据点） =================
   开始界面是一座能走动的 2D 像素废墟营地：地牢裂隙进地牢、锻造台+武器架开武器工坊、
   补给站找行脚商人买强化、地图桌选层、公告看每日更新、同伴营位换人、无尽之门进塔防。
   WASD/方向键/左摇杆走动，走到跟前按 E（或点设施）互动。 */
const LOB_W=1000, LOB_H=620;
const LOB_CLASS={knight:'骑士', ranger:'游侠', mage:'法师', assassin:'盗贼', cleric:'牧师', beast:'驭兽师'};
/* 底部站台定版 5 人（骑士/游侠/法师/盗贼/牧师）：驭兽师是成就解锁角色，不上站台，只能在角色卡里选 */
function lobbyHeroList(){ const out=[]; HEROES.forEach((h,i)=>{ if(h.id!=='beast') out.push({h,i,slot:out.length}); }); return out; }
const LOB_BOUND={l:58,r:942,t:112,b:562};
function setLobbyMode(on){
  inLobby=on;
  document.body.classList.toggle('in-lobby', on);
  if(on){ initLobby(); LOB.p.x=500; LOB.p.y=436; LOB.p.face=Math.PI/2; LOB.target=null; LOB.near=null; const pr=$('prompt'); if(pr) pr.style.display='none'; }
}
function lobbyBlocked(){
  return ['forgeScr','mapScr','workshopScr','buffScr','pauseScr','endScr','setScr','dailyScr','taskScr','metaScr','restScr','heroRoster'].some(id=>{ const el=$(id); return el&&el.classList.contains('on'); });
}
function renderRest(){
  const st=$('restState'); if(st) st.textContent=META.rest?'已休整 ✔ 下一局地牢：生命上限 +2、能量上限 +60（进局后消耗）。':'下一局地牢：生命上限 +2、能量上限 +60（休整增益只生效一局）。';
  const bd=$('btnRestDo'); if(bd) bd.textContent=META.rest?'已休整（下一局生效）':'在休息区休整';
  const tl=$('trialList'); if(!tl) return;
  const pool=WEAPONS.filter(w=>w.rar>=1&&!w.achLock);
  tl.innerHTML=pool.map(w=>{
    const dps=(w.dmg/Math.max(0.05,w.rate)*(w.pellets||1)).toFixed(0);
    return '<div class="inv-row"><div><div class="in"><span class="'+RARCLS[w.rar]+'">'+w.name+'</span></div><div class="id2">单发 '+w.dmg+' · 射速 '+(w.rate?w.rate+'s':'近战')+' · 理论秒伤约 '+dps+' · '+w.trait+'</div></div><button class="ghostbtn" data-trial="'+w.name+'">下一局试用</button></div>';
  }).join('');
  tl.querySelectorAll('[data-trial]').forEach(b=>{ b.onclick=()=>{ META.trial=b.getAttribute('data-trial'); savePersist(); showToast('🎯 已定试用武器：'+META.trial+'，下一局开局自带（只生效一局）'); sfx.pickup(); }; });
}
function lobbyHint(txt){ const h=$('modeHint'); if(h) h.textContent=txt; beep(520,0.07,'triangle',0.035,180); }
function hideLobbyPrompt(){ const pr=$('prompt'); if(pr) pr.style.display='none'; }
function selectLobbyHero(i){
  if(heroLocked(HEROES[i])){ showToast('🔒 '+HEROES[i].name+' 还没解锁：先达成成就「Boss 猎手」（击杀 Boss 3 次，现 '+META.bossKills+' 次）'); beep(160,0.12,'square',0.04,-40); return; }
  if(selHero===i){ showToast(HEROES[i].name+' · 当前角色'); return; }
  selHero=i;
  document.querySelectorAll('#heroGrid .hero-card').forEach((el,k)=>el.classList.toggle('sel',k===i));
  beep(660,0.06,'square',0.03);
  showToast('已选择 '+HEROES[i].name+' · 技能：'+HEROES[i].skillName);
}
function initLobby(){
  if(LOB) return;
  const zones=[
    {id:'portal', x:500, y:150, r:88, label:'地牢入口 · 紫色传送门', act(){ DAILY_RUN=false; startRun(selHero); }},
    {id:'checkpoint', x:372, y:150, r:58, label:'记忆水晶 · 检查点', act(){ if(CHECKPOINT) startFromCheckpoint(); }},
    {id:'board', x:298, y:160, r:62, label:'酒馆公告 · 每日更新', act(){ openDaily(); hideLobbyPrompt(); }},
    {id:'dex', x:160, y:140, r:56, label:'藏书架 · 配方 / 图鉴成就', act(){ renderMetaPanel(); $('metaScr').classList.add('on'); hideLobbyPrompt(); }},
    {id:'task', x:838, y:160, r:74, label:'任务板 · 每日/每周/悬赏/主线', act(){ openTasks(); hideLobbyPrompt(); }},
    {id:'forge', x:150, y:274, r:90, label:'铁匠台 · 武器工坊', act(){ renderForge(); $('forgeScr').classList.add('on'); hideLobbyPrompt(); }},
    {id:'rack', x:150, y:414, r:78, label:'武器架 · 武器工坊', act(){ renderForge(); $('forgeScr').classList.add('on'); hideLobbyPrompt(); }},
    {id:'map', x:838, y:378, r:96, label:'地图桌 · 选层开打', act(){ renderMapMode(); $('mapScr').classList.add('on'); hideLobbyPrompt(); }},
    {id:'workshop', x:170, y:508, r:88, label:'酒吧 · 补给站', act(){ renderMetaShop(); $('workshopScr').classList.add('on'); hideLobbyPrompt(); }},
    {id:'fire', x:500, y:282, r:74, label:'休息区 · 回状态/试武器', act(){ renderRest(); $('restScr').classList.add('on'); hideLobbyPrompt(); }},
    {id:'endless', x:862, y:512, r:80, label:'无尽之门 · 无尽塔防（守能量水晶）', act(){ startTD(); }},
  ];
  lobbyHeroList().forEach(o=>{ zones.push({id:'hero'+o.i, hero:o.i, x:368+o.slot*88, y:516, r:56, label:'同伴 · '+o.h.name, act(){ selectLobbyHero(o.i); }}); });
  LOB={ time:0, viewX:0, viewY:0, target:null, near:null, ambT:0, moving:false,
    p:{x:500,y:436,r:13,face:Math.PI/2,walkT:0,dustT:0},
    parts:[], zones,
    solids:[
      {x:424,y:60,w:24,h:100},{x:552,y:60,w:24,h:100},
      {x:818,y:56,w:88,h:100},
      {x:86,y:168,w:128,h:76},
      {x:94,y:330,w:112,h:54},
      {x:756,y:256,w:164,h:80},
      {x:436,y:238,w:128,h:38},
      {x:84,y:486,w:168,h:54},
    ]};
  lobbyHeroList().forEach(o=>{ LOB.solids.push({x:342+o.slot*88,y:452,w:52,h:36}); });
}
function lobbyCollide(nx,ny,r){
  const pts=[[nx-r,ny-r],[nx+r,ny-r],[nx-r,ny+r],[nx+r,ny+r],[nx,ny-r],[nx,ny+r],[nx-r,ny],[nx+r,ny]];
  for(const pt of pts){
    if(pt[0]<LOB_BOUND.l||pt[0]>LOB_BOUND.r||pt[1]<LOB_BOUND.t||pt[1]>LOB_BOUND.b) return true;
    for(const s of LOB.solids){ if(pt[0]>=s.x&&pt[0]<=s.x+s.w&&pt[1]>=s.y&&pt[1]<=s.y+s.h) return true; }
  }
  return false;
}
function lobbyMove(e,dx,dy){
  if(!lobbyCollide(e.x+dx,e.y,e.r)) e.x+=dx;
  if(!lobbyCollide(e.x,e.y+dy,e.r)) e.y+=dy;
}
function lobbyInteract(z){
  initLobby();
  const zn=z||LOB.near; if(!zn) return;
  zn.act();
}
function lobbyTap(sx,sy){
  initLobby();
  const wx=sx-LOB.viewX, wy=sy-LOB.viewY;
  let best=null, bd=1e12;
  LOB.zones.forEach(z=>{ if(z.id==='checkpoint'&&!CHECKPOINT) return; const d=(z.x-wx)*(z.x-wx)+(z.y-wy)*(z.y-wy); if(d<bd){bd=d;best=z;} });
  if(best && bd<(best.r+30)*(best.r+30)){ LOB.target={x:best.x,y:best.y,zone:best}; return; }
  LOB.target={x:clamp(wx,LOB_BOUND.l+14,LOB_BOUND.r-14), y:clamp(wy,LOB_BOUND.t+14,LOB_BOUND.b-14), zone:null};
}
function updateLobby(dt){
  initLobby();
  const p=LOB.p; LOB.time+=dt;
  let mv=keysMove();
  if(stickL.active&&(Math.abs(stickL.dx)>0.06||Math.abs(stickL.dy)>0.06)){
    mv=stickVec();
    LOB.target=null;
  } else if(mv.x||mv.y) LOB.target=null;
  if(LOB.target){
    const dx=LOB.target.x-p.x, dy=LOB.target.y-p.y, d=Math.hypot(dx,dy);
    if(d<14){ const z=LOB.target.zone; LOB.target=null; if(z) lobbyInteract(z); }
    else mv={x:dx/d,y:dy/d};
  }
  LOB.moving=!!(mv.x||mv.y);
  if(LOB.moving){
    p.face=Math.atan2(mv.y,mv.x); p.walkT+=dt*10;
    lobbyMove(p, mv.x*218*dt, mv.y*218*dt);
    p.dustT-=dt;
    if(p.dustT<=0){ p.dustT=0.16; LOB.parts.push({kind:'dust',x:p.x+rnd(-6,6),y:p.y+13,vx:rnd(-10,10),vy:rnd(-20,-8),t:0.32,max:0.32,size:rnd(2,3.4)}); }
  }
  LOB.ambT-=dt;
  if(LOB.ambT<=0){ LOB.ambT=0.13;
    const src=pick([[250,84],[750,84],[64,300],[936,300],[150,196]]);
    LOB.parts.push({kind:'ember',x:src[0]+rnd(-4,4),y:src[1]-8,vx:rnd(-6,6),vy:rnd(-34,-18),t:rnd(0.5,1),max:1,size:rnd(1.6,3)});
    LOB.parts.push({kind:'spark',x:500+rnd(-26,26),y:150+rnd(-44,44),vx:rnd(-8,8),vy:rnd(-16,-4),t:rnd(0.6,1.2),max:1.2,size:rnd(1.6,3)});
  }
  LOB.parts=LOB.parts.filter(pt=>{ pt.t-=dt; pt.x+=pt.vx*dt; pt.y+=pt.vy*dt; return pt.t>0; });
  if(LOB.parts.length>90) LOB.parts.splice(0,LOB.parts.length-90);
  const near=TavernLobby.chooseZone(LOB.zones,p.x,p.y,!!CHECKPOINT);
  LOB.near=near;
  /* 营地裂隙同样踩上就进：走进裂隙（离中心 < 50）直接进地牢，不用再按 E */
  if(near&&near.id==='portal'&&Math.hypot(p.x-500,p.y-150)<50){ lobbyInteract(near); return; }
  const pr=$('prompt');
  if(near){
    pr.innerHTML = near.hero!==undefined
      ? (selHero===near.hero ? HEROES[near.hero].name+' · 当前角色（'+HEROES[near.hero].skillName+'）' : '[ E ] 换成 '+HEROES[near.hero].name+' · '+HEROES[near.hero].skillName)
      : (near.id==='portal' ? '地牢入口 · 走进传送门直接进地牢' : '[ E ] '+near.label);
    pr.style.display='block';
  } else pr.style.display='none';
}
function lobbyWeapon(){
  if(META.startWeapon){ const rec=FORGE_RECIPES.find(r=>r.id===META.startWeapon); if(rec) return rec.weapon; }
  return WEAPONS[0];
}
function lobbyPlate(x,y,txt,hot){
  ctx.font='bold 11px sans-serif';
  const w=ctx.measureText(txt).width+16;
  ctx.fillStyle='rgba(8,6,14,.8)'; ctx.fillRect(x-w/2,y-10,w,20);
  ctx.strokeStyle=hot?'#f5c542':'#3d3852'; ctx.lineWidth=hot?2:1; ctx.strokeRect(x-w/2+0.5,y-9.5,w-1,19); ctx.lineWidth=1;
  ctx.fillStyle=hot?'#f5c542':'#e8e3d3'; ctx.textAlign='center'; ctx.fillText(txt,x,y+4);
}
function drawLobby(){
  initLobby();
  ensureTextures();
  LIGHTS=[];
  const L=LOB, t=L.time, p=L.p;
  L.viewX = VW>=LOB_W ? (VW-LOB_W)/2 : -clamp(p.x-VW/2, 0, LOB_W-VW);
  L.viewY = VH>=LOB_H ? (VH-LOB_H)/2 : -clamp(p.y-VH/2, 0, LOB_H-VH);
  ctx.fillStyle='#0a0912'; ctx.fillRect(0,0,VW,VH);
  ctx.save(); ctx.translate(L.viewX, L.viewY);
  const R=(x,y,w,h,col)=>{ ctx.fillStyle=col; ctx.fillRect(x,y,w,h); };
  ctx.fillStyle='rgba(0,0,0,.65)'; ctx.fillRect(-16,-12,LOB_W+32,LOB_H+34);
  /* 酒馆原画底图：用户定版参考图整幅作大厅场景（等比裁切填满），原画里已有壁炉/书架/传送门/任务板/地图桌/酒吧，
     程序绘制的同名家具全部跳过，只叠加传送门辉光、光照、站台、玩家、粒子与名称牌；原画没加载好时回退程序绘制 */
  const tavernArt = TAVERN_IMG.complete && TAVERN_IMG.naturalWidth>0;
  if(tavernArt){
    const iw=TAVERN_IMG.naturalWidth, ih=TAVERN_IMG.naturalHeight, ta=LOB_W/LOB_H, ia=iw/ih;
    let sx=0, sy=0, sw=iw, sh=ih;
    if(ia>ta){ sw=ih*ta; sx=(iw-sw)/2; } else { sh=iw/ta; sy=(ih-sh)/2; }
    ctx.drawImage(TAVERN_IMG, sx, sy, sw, sh, 0, 0, LOB_W, LOB_H);
    const pulseA=1+Math.sin(t*3)*0.05;
    drawGlow(500,150,132*pulseA,'#a55eea',0.5);
    addLight(500,150,178,0.95,true,5.2);
    [[250,84],[750,84],[64,300],[936,300],[436,128],[564,128]].forEach((tp,i)=>addLight(tp[0],tp[1]-8,138,0.95,true,i*2.3+1));
    addLight(150,240,148,0.95,true,2.9); addLight(500,278,120,0.85,true,4.4);
    TavernRenderer.portal(ctx,500,123,53,t,'#bd65fc',SETTINGS.quality);
    TavernRenderer.embers(ctx,151,245,t,1,SETTINGS.quality);
    TavernRenderer.embers(ctx,500,283,t,2,SETTINGS.quality);
    TavernRenderer.embers(ctx,854,514,t,3,SETTINGS.quality);
  }
  /* 无尽之门：右下角常驻橙金辉光（原画与回退绘制都显示），让无尽塔防入口在酒馆里一眼可见 */
  drawGlow(862,512,96*(1+Math.sin(t*3)*0.06),'#ff9a3c',0.42);
  addLight(862,512,132,0.9,true,3.7);
  if(!tavernArt){
  /* 木地板：预渲染木纹图案（木节、纹理流线、板缝），光下有暖意 */
  if(LOB_PAT){ ctx.fillStyle=LOB_PAT.wood; ctx.fillRect(0,104,LOB_W,LOB_H-104); }
  else R(0,104,LOB_W,LOB_H-104,'#6b4c2e');
  ctx.fillStyle='rgba(30,16,4,.14)'; ctx.fillRect(0,104,LOB_W,10);
  /* 石墙：预渲染砖石图案 + 墙脚阴影带 */
  R(0,0,LOB_W,104,'#38271a');
  for(let wx=0;wx<LOB_W;wx+=46){ R(wx,0,2,104,'rgba(0,0,0,.28)'); R(wx+3,0,1,104,'rgba(255,205,130,.05)'); }
  R(0,0,LOB_W,10,'#241609'); R(0,94,LOB_W,10,'#241609'); R(0,94,LOB_W,2,'#6e5233');
  /* 夜窗：拱窗里是深蓝夜色和一点月光 */
  [[428],[648]].forEach(wn=>{ const wx=wn[0]; R(wx,16,44,62,'#141c33'); R(wx,16,44,4,'#0c1224'); ctx.fillStyle='#aebfe8'; ctx.beginPath(); ctx.arc(wx+31,30,6,0,6.29); ctx.fill(); R(wx-3,12,50,5,'#241609'); R(wx-3,76,50,5,'#241609'); R(wx+20,16,3,62,'rgba(0,0,0,.5)'); });
  /* 挂毯 */
  [[206,'#7a2432','cross'],[770,'#57504e','crow']].forEach(tp=>{
    R(tp[0]-27,6,54,76,tp[1]); R(tp[0]-27,6,54,5,'#c9930a');
    if(tp[2]==='cross'){ ctx.fillStyle='#f5c542'; ctx.fillRect(tp[0]-3,22,6,34); ctx.fillRect(tp[0]-11,32,22,6); }
    else { ctx.fillStyle='#191919'; ctx.beginPath(); ctx.ellipse(tp[0],40,11,7,-0.4,0,6.29); ctx.fill(); ctx.beginPath(); ctx.arc(tp[0]+10,33,4.6,0,6.29); ctx.fill(); ctx.fillStyle='#c9930a'; ctx.beginPath(); ctx.moveTo(tp[0]+14,32); ctx.lineTo(tp[0]+19,34); ctx.lineTo(tp[0]+14,36); ctx.fill(); }
    R(tp[0]-20,82,40,4,'rgba(0,0,0,.4)');
  });
  /* 书架（左上墙面） */
  R(96,12,128,80,'#4c3823'); R(100,16,120,72,'#5d4128');
  const bookCols=['#a93c42','#3f7d4e','#4d7dd1','#c9930a','#7b4bb5','#b3543a'];
  for(let s=0;s<2;s++){ const by=22+s*34; for(let i=0;i<9;i++){ R(106+i*13,by+ (i%3)*2, 9, 26-(i%3)*2, bookCols[(i+s*3)%6]); } R(102,by+28,116,4,'#3d2f21'); }
  /* 架顶药瓶排 + 骷髅 + 一只乌鸦站在书架上 */
  ['#57d977','#e5484d','#4da3ff','#b07fe8','#f5c542'].forEach((bc,i)=>{ R(168+i*11,20,6,12,bc); R(170+i*11,16,2,4,'#d8c49a'); });
  ctx.fillStyle='#e8e3d3'; ctx.beginPath(); ctx.arc(140,66,7,0,6.29); ctx.fill(); R(135,72,10,5,'#e8e3d3'); ctx.fillStyle='#14101f'; ctx.beginPath(); ctx.arc(137,65,1.8,0,6.29); ctx.arc(143,65,1.8,0,6.29); ctx.fill();
  ctx.fillStyle='#101018'; ctx.beginPath(); ctx.ellipse(118,10,10,6,-0.35,0,6.29); ctx.fill(); ctx.beginPath(); ctx.arc(127,5,4.2,0,6.29); ctx.fill();
  ctx.fillStyle='#f5c542'; ctx.beginPath(); ctx.moveTo(131,4); ctx.lineTo(136,6); ctx.lineTo(131,8); ctx.fill();
  ctx.strokeStyle='#101018'; ctx.lineWidth=3; ctx.beginPath(); ctx.moveTo(109,12); ctx.lineTo(100,18); ctx.stroke(); ctx.lineWidth=1;
  /* 红毯 */
  R(372,286,256,166,'#7a2d35'); R(380,294,240,150,'#8c3540');
  ctx.strokeStyle='rgba(245,197,66,.55)'; ctx.lineWidth=2; ctx.strokeRect(388,302,224,134); ctx.lineWidth=1;
  ctx.fillStyle='rgba(245,197,66,.35)';
  [[452,330],[548,330],[452,420],[548,420]].forEach(dm=>{ ctx.save(); ctx.translate(dm[0],dm[1]); ctx.rotate(Math.PI/4); ctx.fillRect(-6,-6,12,12); ctx.restore(); });
  ctx.fillStyle='rgba(245,197,66,.5)'; ctx.fillRect(497,338,6,62); ctx.fillRect(478,360,44,6);
  /* 裂隙 */
  const pulse=1+Math.sin(t*3)*0.05;
  drawGlow(500,112,124*pulse,'#a55eea',0.7);
  addLight(500,112,162,0.95,true,5.2);
  ctx.fillStyle='rgba(165,94,234,.16)'; ctx.beginPath(); ctx.ellipse(500,116,68*pulse,62*pulse,0,0,6.29); ctx.fill();
  ctx.save(); ctx.beginPath(); ctx.ellipse(500,112,40,50,0,0,6.29); ctx.clip();
  R(460,62,80,100,'#2a1245');
  ctx.fillStyle='#8b46d9'; for(let i=0;i<3;i++){ const yy=66+((t*36+i*34)%96); ctx.globalAlpha=.7; ctx.fillRect(466,yy,68,7); } ctx.globalAlpha=1;
  ctx.strokeStyle='#d9b8ff'; ctx.lineWidth=3; ctx.beginPath(); ctx.arc(500,112,20+Math.sin(t*2)*3, t%6.28, t%6.28+4.2); ctx.stroke();
  ctx.lineWidth=2; ctx.beginPath(); ctx.arc(500,112,11+Math.sin(t*2.6)*2, -(t%6.28), -(t%6.28)+3.6); ctx.stroke(); ctx.lineWidth=1;
  ctx.fillStyle='#e9d5ff'; ctx.beginPath(); ctx.arc(500,112,3.2,0,6.29); ctx.fill();
  ctx.restore();
  R(424,58,24,104,'#5a5148'); R(424,58,24,8,'#776c5d'); R(552,58,24,104,'#5a5148'); R(552,58,24,8,'#776c5d');
  R(418,44,164,18,'#5a5148'); R(418,44,164,6,'#776c5d');
  /* 门楣上的鹿头骨 */
  ctx.fillStyle='#ddd6c4'; ctx.beginPath(); ctx.ellipse(500,32,9,11,0,0,6.29); ctx.fill(); R(496,40,8,7,'#ddd6c4');
  ctx.strokeStyle='#ddd6c4'; ctx.lineWidth=2.4; ctx.beginPath(); ctx.moveTo(493,24); ctx.lineTo(478,10); ctx.moveTo(478,10); ctx.lineTo(474,18); ctx.moveTo(478,10); ctx.lineTo(482,4); ctx.moveTo(507,24); ctx.lineTo(522,10); ctx.moveTo(522,10); ctx.lineTo(526,18); ctx.moveTo(522,10); ctx.lineTo(518,4); ctx.stroke(); ctx.lineWidth=1;
  /* 传送门两侧酒桶 */
  [[636,138],[680,138],[876,452],[52,452]].forEach(br=>{ const bx=br[0],by=br[1]; R(bx,by,34,40,'#6b4a2b'); R(bx,by,34,5,'#54371c'); R(bx,by+17,34,4,'#3d2f21'); R(bx,by+35,34,5,'#54371c'); ctx.fillStyle='#8a6238'; ctx.beginPath(); ctx.ellipse(bx+17,by+1,17,5,0,0,6.29); ctx.fill(); });
  R(448,158,104,8,'#4c4438'); R(458,166,84,6,'#3d362e');
  /* 记忆水晶（有检查点时出现） */
  if(CHECKPOINT){
    const bobY=Math.sin(t*2.4)*4;
    drawGlow(372,128+bobY,44,'#4da3ff',0.7);
    addLight(372,128+bobY,92,0.85,true,8.4);
    ctx.fillStyle='rgba(77,163,255,.25)'; ctx.beginPath(); ctx.arc(372,128+bobY,24+Math.sin(t*3)*3,0,6.29); ctx.fill();
    ctx.fillStyle='#4da3ff'; ctx.save(); ctx.translate(372,128+bobY); ctx.rotate(Math.PI/4); ctx.fillRect(-10,-10,20,20); ctx.restore();
    ctx.fillStyle='#bfe0ff'; ctx.save(); ctx.translate(372,128+bobY); ctx.rotate(Math.PI/4); ctx.fillRect(-5,-5,10,10); ctx.restore();
  }
  /* 公告板（点开看每日更新） */
  R(250,106,96,52,'#5d4128'); R(256,112,84,40,'#8a6a45');
  R(264,118,26,16,'#e8e3d3'); R(300,118,30,12,'#d8c49a'); R(264,138,40,10,'#cfc9ba');
  ctx.fillStyle='#e5484d'; ctx.beginPath(); ctx.arc(276,120,2.4,0,6.29); ctx.arc(314,120,2.4,0,6.29); ctx.fill();
  /* 任务板：木架大板 + 龙头通缉令 + 纸条清单 + 旁边的骷髅酒桶 */
  R(748,206,10,26,'#3d2f21'); R(918,206,10,26,'#3d2f21');
  R(742,92,196,118,'#4c3823'); R(742,92,196,6,'#6e5233'); R(748,100,184,102,'#6b4a2b');
  R(758,108,56,72,'#d8c49a'); R(758,108,56,4,'#bfae86');
  ctx.strokeStyle='#5a4632'; ctx.lineWidth=2; ctx.beginPath(); ctx.arc(786,134,13,0,6.29); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(773,128); ctx.lineTo(764,118); ctx.moveTo(799,128); ctx.lineTo(808,118); ctx.stroke(); ctx.lineWidth=1;
  ctx.fillStyle='#5a4632'; ctx.beginPath(); ctx.arc(781,132,1.9,0,6.29); ctx.arc(791,132,1.9,0,6.29); ctx.fill();
  R(770,152,32,3,'#8a6a45'); R(770,160,32,3,'#8a6a45'); R(770,168,22,3,'#8a6a45');
  R(826,108,42,32,'#e8e3d3'); R(830,116,34,3,'#9a958a'); R(830,124,34,3,'#9a958a'); R(830,132,24,3,'#9a958a');
  R(880,108,42,32,'#e8e3d3'); R(884,116,34,3,'#9a958a'); R(884,124,26,3,'#9a958a');
  R(826,150,96,42,'#e8e0cc'); ctx.strokeStyle='#7a6a4d'; ctx.strokeRect(830.5,154.5,10,10); ctx.strokeRect(830.5,172.5,10,10);
  ctx.beginPath(); ctx.moveTo(832,159); ctx.lineTo(835,163); ctx.lineTo(839,156); ctx.stroke();
  R(846,157,66,3,'#9a958a'); R(846,175,66,3,'#9a958a');
  ctx.fillStyle='#e5484d'; ctx.beginPath(); ctx.arc(786,110,2.6,0,6.29); ctx.arc(847,110,2.6,0,6.29); ctx.arc(901,110,2.6,0,6.29); ctx.fill();
  R(946,168,34,40,'#6b4a2b'); R(946,168,34,5,'#54371c'); R(946,185,34,4,'#3d2f21');
  ctx.fillStyle='#e8e3d3'; ctx.beginPath(); ctx.arc(963,162,8,0,6.29); ctx.fill(); ctx.fillStyle='#14101f'; ctx.beginPath(); ctx.arc(960,161,2,0,6.29); ctx.arc(966,161,2,0,6.29); ctx.fill();
  /* 火把：双层火焰 + 辉光 + 真实光源，整个营地靠它们照亮 */
  [[250,84],[750,84],[64,300],[936,300],[436,128],[564,128]].forEach((tp,i)=>{
    const fl=Math.sin(t*11+i*1.7)*1.6;
    drawGlow(tp[0],tp[1]-8,58+fl*3,'#ff9a3d',0.6);
    addLight(tp[0],tp[1]-8,138,0.95,true,i*2.3+1);
    R(tp[0]-5,tp[1]+8,10,4,'#3d2f21');
    R(tp[0]-2,tp[1],4,12,'#5d4128');
    ctx.fillStyle='#ff8a3d'; ctx.beginPath(); ctx.ellipse(tp[0],tp[1]-7+fl*0.4,5.4,8.4,0,0,6.29); ctx.fill();
    ctx.fillStyle='#ffd94d'; ctx.beginPath(); ctx.ellipse(tp[0],tp[1]-5+fl*0.3,2.8,4.8,0,0,6.29); ctx.fill();
    ctx.fillStyle='#fff3b0'; ctx.beginPath(); ctx.ellipse(tp[0],tp[1]-3.6+fl*0.2,1.3,2.2,0,0,6.29); ctx.fill();
  });
  }
  /* ---- 按 y 排序的家具与人物 ---- */
  const items=[];
  items.push({y:244, fn(){ /* 熔炉 + 铁砧（锻造台） */
    ctx.fillStyle='rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(140,248,66,10,0,0,6.29); ctx.fill();
    drawGlow(130,222,74,'#ff7a3d',0.55);
    addLight(130,220,148,0.95,true,2.9);
    R(88,150,84,94,'#4c4438'); R(88,150,84,6,'#66594a');
    for(let y=166;y<240;y+=18) R(88,y,84,2,'rgba(0,0,0,.3)');
    R(112,118,36,34,'#3d362e');
    const fl=Math.sin(t*9)*2;
    R(104,196,52,40,'#1c0f08');
    ctx.fillStyle='#ff6b4a'; ctx.beginPath(); ctx.ellipse(130,224,17,10+fl,0,0,6.29); ctx.fill();
    ctx.fillStyle='#ffb84d'; ctx.beginPath(); ctx.ellipse(130,226,10,6+fl*0.6,0,0,6.29); ctx.fill();
    ctx.fillStyle='#fff3b0'; ctx.beginPath(); ctx.ellipse(130,228,4.6,3,0,0,6.29); ctx.fill();
    R(186,222,28,8,'#3d2f21'); R(180,208,40,9,'#7d8798'); R(180,208,40,3,'#c3cedb'); R(194,217,12,6,'#596274');
    drawWeaponShape(238,214,-0.5,WEAPONS[1]);
  }});
  items.push({y:276, fn(){ /* 休息区：长椅床 + 毛毯 + 睡猫 + 灯笼 */
    ctx.fillStyle='rgba(0,0,0,.28)'; ctx.beginPath(); ctx.ellipse(500,278,76,9,0,0,6.29); ctx.fill();
    drawGlow(566,246,52,'#ffb84d',0.5); addLight(566,244,120,0.85,true,4.4);
    R(432,252,136,12,'#4c3823'); R(436,238,10,26,'#3d2f21'); R(554,238,10,26,'#3d2f21');
    R(438,240,124,14,'#7a2432'); R(438,240,124,3,'#9c3540');
    R(500,236,58,17,'#e8e0cc'); R(500,236,58,4,'#cfc4a8');
    R(442,242,34,10,'#d8d2c0');
    /* 睡猫：灰猫蜷在毯子上，尾巴搭下来，头顶飘 Z */
    ctx.fillStyle='#8d929e'; ctx.beginPath(); ctx.ellipse(516,232,15,7,0,0,6.29); ctx.fill();
    ctx.beginPath(); ctx.arc(503,229,6,0,6.29); ctx.fill();
    ctx.beginPath(); ctx.moveTo(499,224); ctx.lineTo(501,219); ctx.lineTo(504,224); ctx.moveTo(505,224); ctx.lineTo(508,219); ctx.lineTo(510,224); ctx.fill();
    ctx.strokeStyle='#8d929e'; ctx.lineWidth=3; ctx.beginPath(); ctx.arc(530,236,6,0.4,2.4); ctx.stroke(); ctx.lineWidth=1;
    ctx.fillStyle='rgba(232,227,211,.85)'; ctx.font='bold '+(10+Math.sin(t*1.8)*1.4)+'px sans-serif'; ctx.textAlign='center'; ctx.fillText('Z',496,214+Math.sin(t*1.8)*2);
    /* 灯笼 */
    R(560,224,12,5,'#3d2f21'); R(558,229,16,20,'rgba(255,184,77,.28)'); R(561,232,10,14,'#ffb84d'); R(563,235,6,8,'#fff3b0'); R(560,249,12,4,'#3d2f21');
  }});
  items.push({y:300, fn(){ /* 训练假人：稻草人立在篝火旁，头上顶着靶心 */
    ctx.fillStyle='rgba(0,0,0,.26)'; ctx.beginPath(); ctx.ellipse(606,302,20,5,0,0,6.29); ctx.fill();
    R(603,262,6,38,'#5d4128'); R(582,272,48,5,'#6b4a2b');
    ctx.fillStyle='#c9a86a'; ctx.beginPath(); ctx.arc(606,252,11,0,6.29); ctx.fill();
    ctx.fillStyle='#a8834f'; ctx.fillRect(596,262,20,20);
    ctx.strokeStyle='#e5484d'; ctx.lineWidth=2; ctx.beginPath(); ctx.arc(606,252,6.4,0,6.29); ctx.stroke(); ctx.lineWidth=1;
    ctx.fillStyle='#e5484d'; ctx.beginPath(); ctx.arc(606,252,2,0,6.29); ctx.fill();
    ctx.fillStyle='#e8e3d3'; ctx.font='bold 9px sans-serif'; ctx.textAlign='center'; ctx.fillText('训练假人',606,296);
  }});
  items.push({y:336, fn(){ /* 地图桌 */
    ctx.fillStyle='rgba(0,0,0,.28)'; ctx.beginPath(); ctx.ellipse(838,342,92,10,0,0,6.29); ctx.fill();
    R(766,320,10,18,'#4c3823'); R(900,320,10,18,'#4c3823');
    R(756,256,164,64,'#7a5a33'); R(756,256,164,6,'#9a744a');
    R(776,268,124,44,'#d8c49a'); R(776,268,124,3,'#bfae86');
    ctx.strokeStyle='#8a4a3a'; ctx.lineWidth=2; ctx.beginPath(); ctx.moveTo(788,300); ctx.lineTo(818,284); ctx.lineTo(852,296); ctx.lineTo(884,280); ctx.stroke(); ctx.lineWidth=1;
    ctx.fillStyle='#4d7dd1'; [[788,300],[818,284],[852,296],[884,280]].forEach(d2=>{ ctx.beginPath(); ctx.arc(d2[0],d2[1],3,0,6.29); ctx.fill(); });
    ctx.strokeStyle='#e5484d'; ctx.lineWidth=2; ctx.beginPath(); ctx.moveTo(892,272); ctx.lineTo(902,282); ctx.moveTo(902,272); ctx.lineTo(892,282); ctx.stroke(); ctx.lineWidth=1;
    R(764,262,5,10,'#e8e3d3'); R(908,262,5,10,'#e8e3d3');
    ctx.fillStyle='#ffd94d'; ctx.beginPath(); ctx.arc(766.5,260,2.6,0,6.29); ctx.arc(910.5,260,2.6,0,6.29); ctx.fill();
  }});
  items.push({y:384, fn(){ /* 武器架 */
    ctx.fillStyle='rgba(0,0,0,.26)'; ctx.beginPath(); ctx.ellipse(150,388,60,8,0,0,6.29); ctx.fill();
    R(94,330,112,54,'#4c3823'); R(98,334,104,46,'#5d4128');
    drawWeaponShape(120,358,-1.35,WEAPONS[1]);
    drawWeaponShape(152,358,-1.35,WEAPONS[2]);
    drawWeaponShape(184,358,-1.35,WEAPONS[5]);
  }});
  items.push({y:488, art:true, fn(){ /* 英雄石台：定版 5 人，驭兽师不上台 */
    lobbyHeroList().forEach(o=>{
      const h=o.h, i=o.i;
      const cx=368+o.slot*88, sel=selHero===i;
      if(sel){ ctx.fillStyle='rgba(245,197,66,.2)'; ctx.beginPath(); ctx.ellipse(cx,472,38,14,0,0,6.29); ctx.fill(); }
      ctx.fillStyle='#3d362e'; ctx.beginPath(); ctx.ellipse(cx,474,32,11,0,0,6.29); ctx.fill();
      ctx.fillStyle=sel?'#776c5d':'#4c4438'; ctx.beginPath(); ctx.ellipse(cx,470,30,10,0,0,6.29); ctx.fill();
      /* 石台上的英雄也要活：人人呼吸起伏，选中的那个轻轻蹦跶 */
      const bob=sel?Math.abs(Math.sin(t*3.1))*2.6:Math.sin(t*1.7+i*1.35)*0.8, S=2.3*(1+0.014*Math.sin(t*2+i*1.35)+(sel?0.02*Math.sin(t*3.1):0));
      const hspr=h.sprS||h.spr;
      ctx.drawImage(hspr, cx-hspr.width*S/2, 470-hspr.height*S+bob, hspr.width*S, hspr.height*S);
    });
  }});
  items.push({y:540, fn(){ /* 工坊柜台 + 哥布林掌柜 */
    ctx.fillStyle='rgba(0,0,0,.28)'; ctx.beginPath(); ctx.ellipse(168,543,96,10,0,0,6.29); ctx.fill();
    const gob=SPR_S.goblin||SPR.goblin, gs=2.2, gbob=Math.sin(t*2)*1.4;
    /* 掌柜动态：左右摇摆 + 呼吸缩放，时不时蹦一下招呼客人 */
    const ghop=Math.pow(Math.max(0,Math.sin(t*0.62)),14)*4.5;
    ctx.save(); ctx.translate(168,492-gob.height*gs/2+gbob-ghop); ctx.rotate(Math.sin(t*1.6)*0.04); ctx.scale(1+0.012*Math.sin(t*2.4),1-0.012*Math.sin(t*2.4));
    ctx.drawImage(gob,-gob.width*gs/2,-gob.height*gs/2,gob.width*gs,gob.height*gs);
    ctx.restore();
    /* 掌柜头顶的聊天气泡：有客来时冒个泡，提示柜台能买卖 */
    if(icoReady('bubble')){ const bb=Math.sin(t*2.2)*2.2; ctx.drawImage(ICO.bubble, 192, 420+bb, 27, 26); ctx.fillStyle='#565670'; ctx.font='bold 12px sans-serif'; ctx.textAlign='center'; ctx.fillText('…',205.5,437+bb); }
    R(84,500,168,40,'#6b4a2b'); R(78,492,180,10,'#8a6238'); R(78,492,180,3,'#b98d54');
    R(84,516,168,3,'rgba(0,0,0,.3)');
    R(226,478,14,14,'rgba(180,220,255,.5)'); R(229,470,8,8,'#57d977');
    /* 酒吧台面：酒杯 + 一排彩色酒瓶 */
    R(96,484,10,8,'#d8c49a'); R(99,480,4,4,'#f5c542');
    ['#57d977','#b07fe8','#e5484d','#4da3ff'].forEach((bc,i)=>{ R(120+i*13,476,7,16,bc); R(122+i*13,472,3,4,'#d8c49a'); });
    ctx.fillStyle='#f5c542'; ctx.beginPath(); ctx.arc(104,496,4,0,6.29); ctx.arc(112,496,4,0,6.29); ctx.fill();
  }});
  items.push({y:p.y, art:true, fn(){ drawLobbyPlayer(); }});
  /* 原画模式下家具都在图里，只画站台与玩家，避免和原画里的家具重影 */
  if(tavernArt){ for(let i=items.length-1;i>=0;i--) if(!items[i].art) items.splice(i,1); }
  items.sort((a,b)=>a.y-b.y).forEach(it=>it.fn());
  /* 粒子 */
  L.parts.forEach(pt=>{
    ctx.globalAlpha=Math.max(0,pt.t/pt.max)*(pt.kind==='dust'?0.5:0.9);
    ctx.fillStyle=pt.kind==='ember'?'#ffb84d':(pt.kind==='spark'?'#7df0e2':'rgba(190,175,150,.9)');
    ctx.fillRect(pt.x-pt.size/2,pt.y-pt.size/2,pt.size,pt.size);
  });
  ctx.globalAlpha=1;
  /* 名称牌 */
  const near=L.near;
  lobbyPlate(500,26,'地牢入口', near&&near.id==='portal');
  if(CHECKPOINT) lobbyPlate(372,84,'记忆水晶 · 第 6 层', near&&near.id==='checkpoint');
  lobbyPlate(838,84,'任务板', near&&near.id==='task');
  lobbyPlate(298,92,'酒馆公告', near&&near.id==='board');
  lobbyPlate(160,102,'藏书架 · 配方', near&&near.id==='dex');
  lobbyPlate(150,136,'铁匠台', near&&near.id==='forge');
  lobbyPlate(150,318,'武器架', near&&near.id==='rack');
  lobbyPlate(838,240,'地图桌', near&&near.id==='map');
  lobbyPlate(168,464,'酒吧 · 补给', near&&near.id==='workshop');
  lobbyPlate(500,214,'休息区', near&&near.id==='fire');
  lobbyPlate(862,468,'无尽之门 · 塔防', near&&near.id==='endless');
  lobbyHeroList().forEach(o=>{ lobbyPlate(368+o.slot*88, 504, (LOB_CLASS[o.h.id]||o.h.name)+' · '+o.h.name.split('·')[1]+(selHero===o.i?' · 当前':''), (near&&near.hero===o.i)||selHero===o.i); });
  ctx.restore();
  /* 营地光照：底色压暗，火把/熔炉/裂隙/玩家周围保持温暖明亮 */
  renderLighting(-L.viewX,-L.viewY,0.36);
  applyGrain();
  const vg=ctx.createRadialGradient(VW/2,VH/2,Math.min(VW,VH)*0.46,VW/2,VH/2,Math.max(VW,VH)*0.8);
  vg.addColorStop(0,'rgba(0,0,0,0)'); vg.addColorStop(1,'rgba(0,0,0,.34)');
  ctx.fillStyle=vg; ctx.fillRect(0,0,VW,VH);
}
function drawLobbyPlayer(){
  const L=LOB, p=L.p, h=HEROES[selHero];
  addLight(p.x,p.y,156,0.92);
  drawGlow(p.x,p.y,50,'#ffd9a0',0.14);
  ctx.fillStyle='rgba(0,0,0,.18)'; ctx.beginPath(); ctx.ellipse(p.x,p.y+15,16,6,0,0,6.29); ctx.fill();
  ctx.fillStyle='rgba(0,0,0,.36)'; ctx.beginPath(); ctx.ellipse(p.x,p.y+13,12,4.4,0,0,6.29); ctx.fill();
  const bob=L.moving?Math.abs(Math.sin(p.walkT))*2.2:Math.sin(L.time*2.2)*0.7;
  const lean=L.moving?Math.sin(p.walkT)*0.05:Math.sin(L.time*1.4)*0.012;
  /* 与地牢同一套动态：迈步交替 + 待机呼吸，营地里走路也不再是平移贴纸 */
  const brS=L.moving?1:1+Math.sin(L.time*2.2)*0.016;
  const sqY=L.moving?1-0.03*Math.abs(Math.sin(p.walkT)):2-brS;
  ctx.save(); ctx.translate(p.x,p.y-bob); ctx.rotate(lean);
  const spr=h.sprS||h.spr, S=2.5;
  const flip=Math.cos(p.face)<0?-1:1;
  ctx.scale(flip*brS,sqY);
  drawChar(spr,S,{leg:6,phase:p.walkT,move:L.moving?1:0});
  ctx.restore();
  drawWeaponShape(p.x+Math.cos(p.face)*15, p.y-bob*0.7+Math.sin(p.face)*13, p.face, lobbyWeapon());
}
setLobbyMode(true);
refreshLobbyStats();

/* ================= 每日更新 / 图鉴成就 / 音乐（追加系统） ================= */
var DAILY_RUN=false;
var MUS={timer:null,step:0,mode:'lobby'};
function dateKey(){ const d=new Date(); return d.getFullYear()+'-'+(''+(d.getMonth()+1)).padStart(2,'0')+'-'+(''+d.getDate()).padStart(2,'0'); }
function daySeed(){ const d=new Date(); return d.getFullYear()*10000+(d.getMonth()+1)*100+d.getDate(); }
function seededPick(arr, salt){ let x=(daySeed()*(salt||1)*2654435761)>>>0; x^=x>>15; x=(x*2246822519)>>>0; x^=x>>13; return arr[x%arr.length]; }
const DAILY_MODS=[
  {id:'gold', name:'金币雨', desc:'今日挑战局内金币掉落 +50%，适合攒金库买强化。'},
  {id:'elite', name:'精英横行', desc:'今日挑战局内精英怪更多，但精英掉稀有武器的概率也更高。'},
  {id:'haste', name:'疾风日', desc:'今日挑战局内移动速度 +10%，走位更飘。'},
  {id:'vamp', name:'血月', desc:'今日挑战局内自带吸血：击杀 20% 概率回复 1 点生命。'},
  {id:'power', name:'力量潮汐', desc:'今日挑战局内全部伤害 +15%。'}
];
function dailyMod(){ return DAILY_MODS[daySeed()%DAILY_MODS.length]; }
function dailyWeapon(){ const pool=WEAPONS.filter(w=>w.rar>=2); return seededPick(pool,7); }
const DAILY_TASK_POOL=[
  {id:'kills', name:'今日讨伐', desc:'任意模式击杀怪物', target:30, reward:110, unit:'只'},
  {id:'floor', name:'深入地牢', desc:'地牢到达层数', target:4, reward:140, unit:'层'},
  {id:'chests', name:'寻宝日', desc:'打开宝箱', target:3, reward:90, unit:'个'},
  {id:'td', name:'守住能量水晶', desc:'无尽塔防守住波次', target:3, reward:120, unit:'波'},
  {id:'elite', name:'精英猎手', desc:'击杀精英怪', target:2, reward:160, unit:'只'}
];
function dailyTasks(){ const a=seededPick(DAILY_TASK_POOL,3); let b=seededPick(DAILY_TASK_POOL,11); if(b.id===a.id) b=DAILY_TASK_POOL[(DAILY_TASK_POOL.indexOf(a)+2)%DAILY_TASK_POOL.length]; return [a,b]; }
function dailyState(){ const k=dateKey(); if(!META.daily||META.daily.date!==k) META.daily={date:k,prog:{},claimed:[]}; return META.daily; }
function dailyProg(kind,val){
  weeklyProg(kind,val);
  const t=dailyTasks().find(t=>t.id===kind); if(!t) return;
  const st=dailyState(); if(st.claimed.includes(kind)) return;
  const cur=st.prog[kind]||0;
  const nv=(kind==='floor'||kind==='td')?Math.max(cur,val):cur+val;
  if(nv!==cur){ st.prog[kind]=Math.min(t.target,nv); if(st.prog[kind]>=t.target||st.prog[kind]%5===0) savePersist(); }
}
/* ---------- 每周任务 / 悬赏任务（按 ISO 周刷新，进度存 META.weekly） ---------- */
function weekKey(){ const d=new Date(); const day=(d.getDay()+6)%7; const th=new Date(d); th.setDate(d.getDate()-day+3); const fth=new Date(th.getFullYear(),0,4); const fd=(fth.getDay()+6)%7; fth.setDate(fth.getDate()-fd+3); const wk=1+Math.round((th-fth)/(7*864e5)); return th.getFullYear()+'-W'+(''+wk).padStart(2,'0'); }
function weeklyState(){ const k=weekKey(); if(!META.weekly||META.weekly.week!==k) META.weekly={week:k,prog:{},claimed:[],bountyClaimed:false}; return META.weekly; }
const WEEKLY_TASKS=[
  {id:'wk_kills', kind:'kills', name:'本周讨伐', desc:'本周击杀怪物', target:150, reward:300, unit:'只'},
  {id:'wk_elite', kind:'elite', name:'本周精英猎手', desc:'本周击杀精英怪', target:6, reward:260, unit:'只'},
  {id:'wk_td', kind:'td', name:'本周守夜', desc:'本周无尽塔防守住波次（单局最高）', target:12, reward:280, unit:'波'}
];
const BOUNTY_POOL=[
  {kind:'elite', name:'悬赏 · 精英讨伐令', desc:'本周内击杀精英怪', target:8, unit:'只', gems:15},
  {kind:'kills', name:'悬赏 · 清道夫令', desc:'本周内击杀怪物', target:250, unit:'只', gems:12},
  {kind:'chests', name:'悬赏 · 寻宝令', desc:'本周内打开宝箱', target:10, unit:'个', gems:10}
];
function bountyTask(){ let x=0; const k=weekKey(); for(let i=0;i<k.length;i++) x=(x*31+k.charCodeAt(i))>>>0; return BOUNTY_POOL[x%BOUNTY_POOL.length]; }
function weeklyProg(kind,val){
  const st=weeklyState(); const maxType=(kind==='floor'||kind==='td'); let dirty=false;
  const cur=st.prog[kind]||0, nv=maxType?Math.max(cur,val):cur+val;
  if(nv!==cur){ st.prog[kind]=nv; dirty=true; }
  const b=bountyTask();
  if(b.kind===kind&&!st.bountyClaimed){ const bc=st.prog.bounty||0, bn=maxType?Math.max(bc,val):bc+val; if(bn!==bc){ st.prog.bounty=bn; dirty=true; } }
  if(dirty) savePersist();
}
function claimWeekly(id){
  const t=WEEKLY_TASKS.find(t=>t.id===id); if(!t) return;
  const st=weeklyState();
  if(st.claimed.includes(id)||(st.prog[t.kind]||0)<t.target) return;
  st.claimed.push(id); META.bank+=t.reward; savePersist(); renderMetaShop();
  showToast('🎁 每周任务奖励 +'+t.reward+' 金币已进金库'); sfx.level();
  renderDaily(); checkAch();
}
function claimBounty(){
  const st=weeklyState(), b=bountyTask();
  if(st.bountyClaimed||(st.prog.bounty||0)<b.target) return;
  st.bountyClaimed=true; META.gems=(META.gems||0)+b.gems; savePersist();
  showToast('🎯 悬赏完成！奖励 +'+b.gems+' 魔晶已存入圣镜账户'); sfx.level();
  renderDaily(); checkAch();
}
/* ---------- 主线任务（永久进度，取自累计战绩） ---------- */
const MAIN_TASKS=[
  {id:'m_f3', name:'初入地牢', desc:'地牢到达第 3 层', target:3, unit:'层', reward:100, stat(){ return META.best||0; }},
  {id:'m_f5', name:'深入地牢', desc:'地牢到达第 5 层', target:5, unit:'层', reward:150, stat(){ return META.best||0; }},
  {id:'m_f8', name:'直面深渊', desc:'地牢到达第 8 层', target:8, unit:'层', reward:250, stat(){ return META.best||0; }},
  {id:'m_win', name:'王座之前', desc:'击败骷髅王，通关地牢一次', target:1, unit:'次', reward:400, stat(){ return META.won?1:0; }},
  {id:'m_td', name:'守夜人', desc:'无尽塔防守住 10 波', target:10, unit:'波', reward:200, stat(){ return META.tdBest||0; }},
  {id:'m_k', name:'百战之身', desc:'累计击杀 300 只怪', target:300, unit:'只', reward:200, stat(){ return META.totalKills||0; }},
  {id:'m_b', name:'屠王之路', desc:'累计击杀 Boss 5 次', target:5, unit:'次', reward:300, stat(){ return META.bossKills||0; }}
];
function mainClaimed(){ return META.mainClaimed||(META.mainClaimed=[]); }
function claimMain(id){
  const t=MAIN_TASKS.find(t=>t.id===id); if(!t) return;
  const cl=mainClaimed();
  if(cl.includes(id)||t.stat()<t.target) return;
  cl.push(id); META.bank+=t.reward; savePersist(); renderMetaShop();
  showToast('🎁 主线任务奖励 +'+t.reward+' 金币已进金库'); sfx.level();
  renderDaily(); checkAch();
}
function claimDaily(id){
  const t=dailyTasks().find(t=>t.id===id); if(!t) return;
  const st=dailyState();
  if(st.claimed.includes(id)||(st.prog[id]||0)<t.target) return;
  st.claimed.push(id); META.bank+=t.reward; savePersist(); renderMetaShop();
  showToast('🎁 今日任务奖励 +'+t.reward+' 金币已进金库'); sfx.level();
  /* 两个今日任务全做完：额外大奖 —— 一次免费老虎机（无尽塔防里用） */
  if(!st.bonus && dailyTasks().every(x=>st.claimed.includes(x.id))){
    st.bonus=true; META.freeSpin=(META.freeSpin||0)+1; savePersist();
    setTimeout(()=>showToast('🎰 今日任务全清！额外奖励：免费老虎机 ×1（塔防老虎机面板里用）'),600);
  }
  renderDaily(); checkAch();
}
function pbar(p,t){ const pc=Math.min(100,Math.round(Math.min(p,t)/Math.max(1,t)*100)); return '<div class="pbar"><i style="width:'+pc+'%"></i></div>'; }
function taskCard(title,desc,p,t,unit,rewardTxt,claimed,claimAttr){
  const done=p>=t;
  return '<div class="daily-card"><div class="dt">'+title+'</div><div class="dd">'+desc+'：'+Math.min(p,t)+' / '+t+' '+unit+' · 奖励 '+rewardTxt+'</div>'+pbar(p,t)
    +(claimed?'<div class="dd" style="color:var(--gold)">已领取 ✔</div>':(done?'<button class="ghostbtn" '+claimAttr+'>领取 '+rewardTxt+'</button>':'<div class="dd">进行中…</div>'))+'</div>';
}
/* 酒馆公告面板：只放公告（每日更新 / 活动 / 版本更新 / 限时武器），不放任务 */
function renderNotice(){
  const d=new Date(), wd=['日','一','二','三','四','五','六'][d.getDay()];
  const dateEl=$('dailyDate'); if(!dateEl) return;
  dateEl.textContent='📅 '+d.getFullYear()+'年'+(d.getMonth()+1)+'月'+d.getDate()+'日 · 星期'+wd+'（每天 0 点按日期刷新）';
  const dm=dailyMod(), dw=dailyWeapon();
  let h='<div class="task-sec">📢 每日更新</div>';
  h+='<div class="daily-card"><div class="dt">🎲 每日随机挑战 · '+dm.name+'</div><div class="dd">'+dm.desc+' 点下方「开始今日挑战」按这套规则开一局。</div></div>';
  h+='<div class="task-sec">🎉 活动</div>';
  h+='<div class="daily-card"><div class="dt">🎉 限时活动 · 今日挑战</div><div class="dd">按今日规则开一局地牢，局内全程享受「'+dm.name+'」加成。任务进度与奖励在酒馆右侧的<b style="color:var(--gold)">任务板</b>上查看和领取，公告这边只发消息。</div></div>';
  h+='<div class="task-sec">⏳ 限时武器</div>';
  h+='<div class="daily-card"><div class="dt">⏳ 今日限时武器 · <span class="'+RARCLS[dw.rar]+'">'+dw.name+'</span></div><div class="dd">伤害 '+dw.dmg+' · '+dw.trait+'。只在今日挑战局里开局自带，不进武器库，明天 0 点换下一把。</div></div>';
  h+='<div class="task-sec">📜 版本更新</div>';
  h+='<div class="daily-card"><div class="dt">📜 本次更新</div><div class="dd">· 任务板与酒馆公告正式拆分：任务板只看任务，公告只看公告<br>· 酒馆右下角新增「无尽之门」，开始界面与结算页也能直达无尽模式<br>· 游戏更名《暗黑大陆酒馆》，能量球统一改名能量水晶<br>· 新角色晨光牧师·薇拉加入站台，新增 9 位 Boss 与精英词缀怪</div></div>';
  $('dailyBody').innerHTML=h;
}
/* 任务板面板：只放任务（每日 / 每周 / 悬赏 / 主线，带进度条与奖励），不放公告 */
function renderTasks(){
  const body=$('taskBody'); if(!body) return;
  const st=dailyState(), wst=weeklyState();
  const td=$('taskDate'); if(td) td.textContent='每日任务每天 0 点刷新 · 每周与悬赏任务每周刷新 · 主线任务永久保留进度';
  let h='<div class="task-sec">📌 每日任务</div>';
  dailyTasks().forEach(t=>{
    h+=taskCard('📌 今日任务 · '+t.name, t.desc, st.prog[t.id]||0, t.target, t.unit, t.reward+' 金币', st.claimed.includes(t.id), 'data-claim="'+t.id+'"');
  });
  h+='<div class="daily-card"><div class="dt">🎁 每日全清额外奖励</div><div class="dd">两个今日任务都做完，再送 <b style="color:var(--gold)">免费老虎机 ×1</b>（进无尽塔防摇老虎机时可用）。当前可用免费次数：<b style="color:var(--gold)">'+(META.freeSpin||0)+'</b>'+(st.bonus?' · 今日全清奖励已领':'')+'</div></div>';
  h+='<div class="task-sec">📅 每周任务</div>';
  WEEKLY_TASKS.forEach(t=>{
    h+=taskCard('📅 '+t.name, t.desc, wst.prog[t.kind]||0, t.target, t.unit, t.reward+' 金币', wst.claimed.includes(t.id), 'data-wclaim="'+t.id+'"');
  });
  h+='<div class="task-sec">🎯 悬赏任务（本周）</div>';
  const b=bountyTask();
  h+=taskCard('🎯 '+b.name, b.desc, wst.prog.bounty||0, b.target, b.unit, b.gems+' 魔晶', !!wst.bountyClaimed, 'data-bclaim="1"');
  h+='<div class="task-sec">🏰 主线任务</div>';
  const cl=mainClaimed();
  MAIN_TASKS.forEach(t=>{
    h+=taskCard('🏰 主线 · '+t.name, t.desc, t.stat(), t.target, t.unit, t.reward+' 金币', cl.includes(t.id), 'data-mclaim="'+t.id+'"');
  });
  body.innerHTML=h;
  body.querySelectorAll('[data-claim]').forEach(x=>{ x.onclick=()=>claimDaily(x.getAttribute('data-claim')); });
  body.querySelectorAll('[data-wclaim]').forEach(x=>{ x.onclick=()=>claimWeekly(x.getAttribute('data-wclaim')); });
  body.querySelectorAll('[data-bclaim]').forEach(x=>{ x.onclick=()=>claimBounty(); });
  body.querySelectorAll('[data-mclaim]').forEach(x=>{ x.onclick=()=>claimMain(x.getAttribute('data-mclaim')); });
}
function renderDaily(){ renderNotice(); renderTasks(); }
function openDaily(){ renderNotice(); $('dailyScr').classList.add('on'); }
function openTasks(){ renderTasks(); $('taskScr').classList.add('on'); }
/* ---------- 图鉴 / 成就 ---------- */
function seenWeapon(name){ if(name&&!META.seen.includes(name)){ META.seen.push(name); } }
const ACH=[
  {id:'k100', name:'百人斩', desc:'累计击杀 100 只怪', reward:'称号「百人斩」', test(){ return META.totalKills>=100; }},
  {id:'k600', name:'地牢清道夫', desc:'累计击杀 600 只怪', reward:'皮肤「鎏金战甲」（图鉴页可开关）', test(){ return META.totalKills>=600; }},
  {id:'f5', name:'深入地牢', desc:'到达第 5 层', reward:'永久天赋：移速 +5%（每局生效）', test(){ return META.best>=5; }},
  {id:'win', name:'征服地牢', desc:'击败骷髅王通关一次', reward:'新武器「王座审判者」进掉落池 + 称号「地牢征服者」', test(){ return META.won; }},
  {id:'boss3', name:'Boss 猎手', desc:'累计击杀 Boss（中途 Boss 也算）3 次', reward:'解锁新角色「驭兽师·阿岚」', test(){ return META.bossKills>=3; }},
  {id:'forge1', name:'初次合成', desc:'在武器工坊合成 1 把武器', reward:'金库 +100 金币', test(){ return META.forged.length>=1; }},
  {id:'td10', name:'塔防老手', desc:'无尽塔防最高守住 10 波', reward:'塔防每局开局 +60 金币 + 称号「守夜人」', test(){ return META.tdBest>=10; }},
  {id:'rich', name:'金库满仓', desc:'金库攒到 500 金币', reward:'称号「金库满仓」', test(){ return META.bank>=500; }},
  {id:'dex15', name:'武器收藏家', desc:'图鉴收集 15 把武器', reward:'永久天赋：暴击 +5%（每局生效）', test(){ return META.seen.length>=15; }}
];
const TITLES={k100:'百人斩', rich:'金库满仓', win:'地牢征服者', td10:'守夜人'};
function checkAch(){
  ACH.forEach(a=>{ if(!META.ach.includes(a.id)&&a.test()){ META.ach.push(a.id);
    if(a.id==='forge1'){ META.bank+=100; renderMetaShop(); }
    if(a.id==='k600'){ META.skinUnlock=true; }
    showToast('🏆 成就达成：'+a.name+' · 奖励：'+a.reward); try{sfx.level();}catch(e){} savePersist(); } });
}
function applyHeroSkin(){
  HEROES.forEach(h=>{
    if(!h.sprNormS&&h.sprS) h.sprNormS=h.sprS;
    if(META.skin&&META.skinUnlock){
      if(!h.sprGoldS){ const gs=TavernEntities.hero(h.id,true,makeSprite); h.sprGoldS=(typeof shadedSprite==='function')?shadedSprite(gs):gs; }
      h.sprS=h.sprGoldS;
    } else if(h.sprNormS) h.sprS=h.sprNormS;
  });
}
function renderMetaPanel(){
  checkAch();
  const all=WEAPONS.concat(FORGE_RECIPES.map(r=>r.weapon));
  $('dexCount').textContent='（已收集 '+META.seen.length+' / '+all.length+'）';
  $('dexGrid').innerHTML=all.map(w=>{
    const seen=META.seen.includes(w.name);
    return '<div class="dex-card'+(seen?'':' unseen')+'"><div class="dn '+(seen?RARCLS[w.rar]:'')+'">'+(seen?w.name:'？？？')+'</div><div class="dd">'+(seen?('伤害 '+w.dmg+' · '+(w.trait||'')): '还没捡到过，打怪、开宝箱、合成都有机会')+'</div></div>';
  }).join('');
  $('achList').innerHTML=ACH.map(a=>{
    const un=META.ach.includes(a.id);
    return '<div class="ach-row'+(un?'':' locked')+'"><span>'+(un?'🏆 ':'🔒 ')+a.name+'<span style="color:var(--dim)"> · '+a.desc+' · 奖励：'+a.reward+'</span></span><span class="st">'+(un?'已达成':'未达成')+'</span></div>';
  }).join('');
  { const rw=$('achRewards'); if(rw){
    const myTitles=Object.keys(TITLES).filter(id=>META.ach.includes(id));
    let hh='<div class="route-title">称号与皮肤</div>';
    hh+='<div class="ach-row"><span>当前称号：<b style="color:var(--gold)">'+(META.title||'无')+'</b></span><span>'+(myTitles.length?myTitles.map(id=>'<button class="ghostbtn" data-title="'+TITLES[id]+'" style="min-height:36px;padding:4px 10px">'+TITLES[id]+'</button>').join(' ')+' <button class="ghostbtn" data-title="" style="min-height:36px;padding:4px 10px">卸下</button>':'<span style="color:var(--dim)">达成带称号的成就后在这里佩戴</span>')+'</span></div>';
    hh+='<div class="ach-row"><span>皮肤「鎏金战甲」：'+(META.skinUnlock?(META.skin?'使用中':'已解锁'):'未解锁（成就「地牢清道夫」）')+'</span><span>'+(META.skinUnlock?'<button class="ghostbtn" id="btnSkin" style="min-height:36px;padding:4px 10px">'+(META.skin?'换回原皮':'换上鎏金')+'</button>':'')+'</span></div>';
    rw.innerHTML=hh;
    rw.querySelectorAll('[data-title]').forEach(b=>{ b.onclick=()=>{ META.title=b.getAttribute('data-title'); savePersist(); renderMetaPanel(); refreshLobbyStats(); showToast(META.title?('称号已佩戴：「'+META.title+'」'):'称号已卸下'); }; });
    const sb=$('btnSkin'); if(sb) sb.onclick=()=>{ META.skin=!META.skin; savePersist(); applyHeroSkin(); renderMetaPanel(); showToast(META.skin?'已换上鎏金战甲':'已换回原来的样子'); };
  } }
  $('boardList').innerHTML=META.board.length?META.board.map((b,i)=>'<div class="board-row"><span>#'+(i+1)+' · '+b.score+' 分</span><span style="color:var(--dim)">第 '+b.floor+' 层 · 击杀 '+b.kills+' · 金币 '+b.coins+' · '+b.date+'</span></div>').join(''):'<div class="board-row"><span>还没有记录</span><span style="color:var(--dim)">打完一局地牢就会上榜</span></div>';
}
/* ---------- 中途 Boss ---------- */
function spawnMiniBoss(x,y,room){
  const def=MBOSS[G.floor]||MBOSS[3];
  const e=spawnEnemy(def.kind,x,y,room,true);
  e.miniBoss=true; e.bossType=def.type; e.hp*=7.4; e.maxhp=e.hp; e.dmg=2.4;
  e.name=def.name; e.bossDrop=def.drop; e.skillCd=2.4; e.skillIdx=0;
  G.boss=e;
  document.getElementById('bossName').innerHTML='<img class="ico" src="data:image/png;base64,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" alt=""> '+e.name;
  return e;
}
/* ---------- 音乐：程序化循环（营地 / 地牢 / Boss 三种配器） ---------- */
function musNote(f,t,d,type,g){
  if(muted||!AC) return;
  try{ const o=AC.createOscillator(), gn=AC.createGain(); o.type=type; o.frequency.value=f;
    gn.gain.setValueAtTime(g,t); gn.gain.exponentialRampToValueAtTime(0.0001,t+d);
    o.connect(gn); gn.connect(AC.destination); o.start(t); o.stop(t+d); }catch(e){}
}
function ensureMusic(){
  if(MUS.timer) return;
  MUS.timer=setInterval(()=>{
    if(!AC||muted) return;
    const t=AC.currentTime+0.05, boss=MUS.mode==='boss', s=MUS.step++;
    const scale=boss?[110,130.81,146.83,164.81,196,220]:[130.81,146.83,164.81,196,220,261.63,293.66,329.63];
    const pat=boss?[0,0,3,0,4,3,2,1]:[0,2,4,2,5,4,2,1];
    if(s%2===0) musNote(scale[pat[s%pat.length]%scale.length]*(boss?1:2), t, 0.22, 'triangle', 0.026);
    if(s%8===0) musNote(scale[0]/2, t, 0.55, 'sine', 0.05);
    if(boss&&s%4===2) musNote(55, t, 0.3, 'sawtooth', 0.018);
    if(MUS.mode==='lobby'&&s%16===8) musNote(scale[6], t, 0.4, 'sine', 0.02);
  },240);
}
$('btnDailyBack').onclick=()=>{ $('dailyScr').classList.remove('on'); };
$('btnTaskBack').onclick=()=>{ $('taskScr').classList.remove('on'); };
$('btnRestBack').onclick=()=>{ $('restScr').classList.remove('on'); };
$('btnRestDo').onclick=()=>{ META.rest=1; savePersist(); sfx.level(); showToast('🔥 休整好了：下一局生命 +2 · 能量 +60'); renderRest(); };
applyHeroSkin();
$('btnDailyStart').onclick=()=>{ $('dailyScr').classList.remove('on'); DAILY_RUN=true; startRun(selHero); };
$('btnMetaBack').onclick=()=>{ $('metaScr').classList.remove('on'); };
ensureMusic();
$('btnLobbyHeroes').onclick=()=>{
  const list=$('heroRosterGrid');
  list.replaceChildren();
  for(const [index,hero] of HEROES.entries()){
    const card=document.createElement('button');
    card.className='ghostbtn';
    card.disabled=heroLocked(hero);
    const art=document.createElement('canvas');
    art.width=hero.spr.width; art.height=hero.spr.height;
    art.getContext('2d').drawImage(hero.spr,0,0);
    const title=document.createElement('strong');
    title.textContent=LOB_CLASS[hero.id]+' · '+hero.name.split('·')[1];
    const detail=document.createElement('span');
    detail.textContent=card.disabled?'击败 3 名 Boss 后解锁':hero.skillName+(selHero===index?' · 当前':'');
    card.append(art,title,detail);
    card.onclick=()=>{ selectLobbyHero(index); $('heroRoster').classList.remove('on'); };
    list.append(card);
  }
  $('heroRoster').classList.add('on');
};
$('btnRosterBack').onclick=()=>$('heroRoster').classList.remove('on');
initTavernSettings({save:TavernSave,settings:SETTINGS,ensureSaved:()=>{ if(!TavernSave.storage().getItem(PERSIST_KEY)) savePersist(); },activeRun:()=>running&&!inLobby&&G&&G.state==='play'});
document.addEventListener('tavern-quality',syncSetBtns);
const updateRenderLimit=()=>{ renderLimit={low:1,medium:1.5,high:2.5}[SETTINGS.quality]; resize(); };
document.addEventListener('tavern-quality',updateRenderLimit);
updateRenderLimit();
