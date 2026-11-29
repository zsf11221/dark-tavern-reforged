globalThis.AbyssWatch = (() => {
  const entrances = [
    { x: 28, y: 11, unlock: 1, name: '东门', color: '#a479ed' },
    { x: 23, y: 2, unlock: 4, name: '北门', color: '#76d5e5' },
    { x: 23, y: 19, unlock: 7, name: '南门', color: '#ed846b' }
  ];
  const available = wave => entrances.filter(gate => wave >= gate.unlock);
  function position(gate, tile) {
    return { x: (gate.x + 0.5) * tile, y: (gate.y + 0.5) * tile, r: gate.unlock === 1 ? 86 : 47 };
  }
  const assaults = [
    { id:'rush', name:'狼群疾袭', hint:'快怪成群，一口气冲穿火线', kinds:['wolf','bat'], speed:1.17, hp:.95, burst:5, pace:.48, gap:1.05, spread:4 },
    { id:'siege', name:'铁幕破阵', hint:'重甲扛伤，远程单位跟进', kinds:['orc','skeleton'], speed:.89, hp:1.18, burst:3, pace:.90, gap:.85, spread:4 },
    { id:'pincer', name:'双翼夹击', hint:'小队分走两翼，绕开中央防线', kinds:['fly','goblin'], speed:1.04, hp:1, burst:2, pace:.61, gap:.22, spread:6 },
    { id:'feint', name:'声东击西', hint:'先从主门佯攻，再换门连续突袭', kinds:['spider','mage'], speed:1, hp:1, burst:4, pace:.64, gap:1.4, spread:6 },
    { id:'swarm', name:'蜂拥怪潮', hint:'轻装怪成片压进，留出清场窗口', kinds:['slime','bat'], speed:1.08, hp:.86, burst:8, pace:.38, gap:1.25, spread:5, count:1.2 },
    { id:'escort', name:'祭司护送', hint:'护卫抢在前面，祭司与幽魂随后', kinds:['slimeBig','priest','ghost'], speed:.96, hp:1.02, burst:5, pace:.63, gap:.8, spread:5 }
  ];
  const enemies = {
    cryptGuard: { name:'墓穴骷髅骑士', file:'crypt-skeleton-knight.png', wave:5, base:'orc', skill:'举盾斩', color:'#dce8bb', range:82, radius:55, cd:5.5, mode:'shield' },
    boneArcher: { name:'骷髅弓手', file:'skeleton-archer-cinematic.webp', wave:5, base:'skeleton', skill:'寒骨箭', color:'#59cfff', range:295, radius:0, cd:3.3, mode:'arrow' },
    cryptStalker: { name:'墓穴食尸鬼', file:'crypt-ghoul-stalker.png', wave:7, base:'wolf', skill:'掠影扑击', color:'#c197fb', range:125, radius:34, cd:4.8, mode:'leap' },
    ironBrute: { name:'铁锤兽人', file:'orc-brute-iron-club.png', wave:8, base:'orc', skill:'破塔重锤', color:'#ffaf63', range:100, radius:52, cd:5.5, mode:'siege' },
    giantToad: { name:'巨型蟾蜍', file:'giant-toad-warty.png', wave:10, base:'slimeBig', skill:'黏舌穿刺', color:'#d7dc61', range:155, radius:34, cd:5, mode:'tongue' },
    plagueBearer: { name:'瘟疫携带者', file:'crypt-plague-bearer.png', wave:11, base:'orc', skill:'腐疫毒云', color:'#75dd86', range:168, radius:54, cd:7, mode:'poison' },
    clayGolem: { name:'黏土魔像', file:'clay-golem.png', wave:0, base:'slimeBig', skill:'地裂震荡', color:'#e7ba80', range:142, radius:96, cd:6, mode:'quake', hp:1120 },
    orcWarchief: { name:'兽人战酋', file:'orc-warchief.png', wave:0, base:'orc', skill:'战吼冲阵', color:'#ff885b', range:175, radius:75, cd:5.5, mode:'rally', hp:1450 },
    brimstone: { name:'硫火石像鬼', file:'brimstone-gargoyle.png', wave:0, base:'gargoyle', skill:'硫火俯冲', color:'#ff7348', range:215, radius:76, cd:5.8, mode:'leap', hp:1880 },
    cloudSerpent: { name:'云鳞翼蛇', file:'cloud-serpent-coiled.png', wave:0, base:'fly', skill:'裂空雷箭', color:'#79beff', range:320, radius:0, cd:4.8, mode:'storm', hp:2350 }
  };
  const bossKinds = ['clayGolem','orcWarchief','brimstone','cloudSerpent'];
  function rosterBoss(wave){
    const index=wave/3-2;
    if(index<0||!Number.isInteger(index)) return null;
    if(index<bossKinds.length) return {kind:bossKinds[index],cycle:0};
    const lateIndex=index-bossKinds.length;
    if(lateIndex%2===0) return null;
    const rotation=Math.floor(lateIndex/2);
    return {kind:bossKinds[rotation%bossKinds.length],cycle:1+Math.floor(rotation/bossKinds.length)};
  }
  const intro={id:'intro',name:'东门试探',hint:'小队从东侧进场',kinds:[],speed:1,hp:1,burst:1,pace:1,gap:0,spread:0};
  const setPieces={
    5:{id:'shieldLine',name:'骷髅盾阵',hint:'骑士举盾开路，弓手紧跟其后',kinds:['cryptGuard','boneArcher'],speed:.96,hp:1,burst:4,pace:.7,gap:.8,spread:4},
    9:{id:'warband',name:'战酋军团',hint:'正面铁锤兽人拆塔，侧门食尸鬼突袭',kinds:['ironBrute','cryptStalker'],speed:1,hp:1,burst:4,pace:.7,gap:.7,spread:5},
    20:{id:'dualSiege',name:'双门攻城',hint:'两门同时进攻，守住两侧防线',kinds:['ironBrute','boneArcher','cryptStalker'],speed:1.04,hp:1.04,burst:4,pace:.66,gap:.65,spread:4}
  };
  const between=(rng,min,max)=>min+Math.floor(rng()*(max-min+1));
  function planWave(wave, previous, pickEnemy, rng = Math.random){
    const gates=available(wave);
    const remaining=previous?.remainingAssaults?.length?previous.remainingAssaults:
      assaults.filter(pattern=>wave>=6||pattern.id!=='escort');
    const pool=remaining.filter(pattern=>pattern.id!==previous?.profile.id);
    const profile=setPieces[wave]||(wave<4?intro:pool[between(rng,0,pool.length-1)]);
    const remainingAssaults=wave<4?[]:remaining.filter(pattern=>pattern!==profile);
    const possible=gates.filter(gate=>gate!==previous?.gates[0]);
    const main=possible.length?possible[between(rng,0,possible.length-1)]:gates[0];
    const order=[main,...gates.filter(gate=>gate!==main)];
    if(order.length===3&&rng()<.5) [order[1],order[2]]=[order[2],order[1]];
    const boss=wave%3===0;
    const base=6+wave*2+Math.min(28,Math.max(0,wave-4)*2);
    const reinforcements=Object.keys(enemies).filter(kind=>enemies[kind].wave>0&&enemies[kind].wave<=wave);
    const count=Math.round((boss?base*1.5:wave%3===2?base*(wave>=5?.86:.62):base)*(profile.count||1));
    const bossIndex=between(rng,Math.floor(count*.35),Math.floor(count*.73));
    const entries=[];
    const pace=Math.max(.32,1.05-wave*.04);
    for(let i=0;i<count+Number(boss);i++){
      const pack=Math.floor(i/profile.burst);
      const slot=i%profile.burst;
      const themed=profile.kinds.length&&(slot===0||rng()<.36);
      const special=reinforcements.length&&i%5===1;
      const formationKind=profile.id==='shieldLine'||(profile.id==='warband'&&slot<2)?profile.kinds[slot%2]:null;
      const kind=boss&&i===bossIndex?'BOSS':formationKind|| (special?reinforcements[Math.floor(i/5)%reinforcements.length]:themed?profile.kinds[slot%profile.kinds.length]:pickEnemy());
      let gate=order[pack%order.length];
      if(profile.id==='feint') gate=order[Math.min(pack,order.length-1)];
      if(profile.id==='pincer') gate=order[i%order.length];
      if(profile.id==='warband') gate=kind==='cryptStalker'?order[1]:main;
      if(profile.id==='dualSiege') gate=order[i%2];
      if(kind==='BOSS') gate=main;
      const gap=pace*profile.pace+((i&&slot===0)?profile.gap:0);
      entries.push({kind,gate,gap});
    }
    return {wave,profile,gates:profile.id==='dualSiege'?order.slice(0,2):order,entries,remainingAssaults};
  }

  function planRoute(map, tile, start, core, wave, profile, rng = Math.random){
    const { W, H, tiles }=map;
    const center=id=>[(id%W+.5)*tile,(Math.floor(id/W)+.5)*tile];
    const sx=Math.floor(start.x/tile), sy=Math.floor(start.y/tile);
    const gx=Math.floor(core.x/tile), gy=Math.floor(core.y/tile);
    const first=sy*W+sx, goal=gy*W+gx;
    const clearance=Math.max(0,Math.ceil(((start.r||0)-tile/2+.5)/tile));
    function walkable(x,y){
      if(x<1+clearance||x>=W-1-clearance||y<1+clearance||y>=H-1-clearance) return false;
      for(let dy=-clearance;dy<=clearance;dy++) for(let dx=-clearance;dx<=clearance;dx++){
        if(tiles[(y+dy)*W+x+dx]) return false;
      }
      return true;
    }
    if(!walkable(sx,sy)||!walkable(gx,gy)) return [];

    const path=[];
    let origin=first;
    function addSegment(target){
      if(origin===target) return true;
      const prev=new Int16Array(W*H).fill(-1);
      const open=new Uint16Array(W*H);
      let read=0, write=1;
      open[0]=origin; prev[origin]=origin;
      const leftFirst=rng()<.65;
      const upFirst=rng()<.5;
      const steps=leftFirst?[-1,1,upFirst?-W:W,upFirst?W:-W]:[upFirst?-W:W,upFirst?W:-W,-1,1];
      while(read<write&&prev[target]===-1){
        const current=open[read++];
        for(const step of steps){
          const next=current+step;
          if(next<0||next>=prev.length||prev[next]!==-1||!walkable(next%W,Math.floor(next/W))) continue;
          if(target!==goal&&next===goal) continue;
          prev[next]=current;
          open[write++]=next;
        }
      }
      if(prev[target]===-1) return false;
      const reverse=[];
      for(let cell=target;cell!==origin;cell=prev[cell]) reverse.push(cell);
      let last=origin;
      for(let i=reverse.length-1;i>=0;i--){
        const cell=reverse[i];
        if(i===0||reverse[i-1]-cell!==cell-last) path.push(center(cell));
        last=cell;
      }
      origin=target;
      return true;
    }

    const distance=Math.abs(sx-gx);
    const bendCount=wave>=11?3:wave>=7?2:1;
    const spread=(profile?.spread||4)+Math.min(5,Math.floor(wave/5));
    const direction=Math.sign(gx-sx)||-1;
    for(let bend=1;bend<=bendCount&&distance>=7;bend++){
      const x=sx+direction*Math.round(distance*bend/(bendCount+1));
      const bias=between(rng,-spread,spread);
      const aimed=Math.max(2,Math.min(H-3,Math.round(sy+(gy-sy)*bend/(bendCount+1))+bias));
      for(let offset=0;offset<H-2;offset++){
        const dy=offset===0?0:Math.ceil(offset/2)*(offset%2?1:-1);
        const y=aimed+dy;
        if(walkable(x,y)&&addSegment(y*W+x)) break;
      }
    }
    return addSegment(goal)?path:[];
  }
  const evolutions = {
    arrow: { name: '连弦弩箭塔', detail: '射击间隔缩短 32%，弩矢多贯穿 1 个目标，对护盾额外造成 60% 伤害。', color: '#f1c676', rate: 0.68, pierce: 1, shieldBreak: .6 },
    cannon: { name: '烈焰塔', detail: '大范围爆炸附带燃烧，对减速敌人额外造成 15% 爆炸伤害。', color: '#ff7956', burn: 2.6, splash: 86, slowedBonus: .15 },
    mage: { name: '寒冰塔', detail: '延长减速，短暂冻结普通敌人。', color: '#89dfeb', slow: 2.4, freeze: 0.7 },
    thunder: { name: '雷霆塔', detail: '闪电额外连锁至 4 个目标。', color: '#fcdb8d', chain: 4 },
    altar: { name: '圣光祭坛', detail: '加强水晶治疗，在光环内恢复角色护甲。', color: '#e8d9a0' },
    barracks: { name: '亡灵祭坛', detail: '更频繁地召唤亡灵近卫，近卫生命和攻击更高。', color: '#ada1ef' }
  };
  return Object.freeze({ entrances, available, position, planWave, planRoute, evolutions, enemies, rosterBoss });
})();
