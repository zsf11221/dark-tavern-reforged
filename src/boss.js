/* Dungeon boss spell plans in world coordinates. */
globalThis.TavernBoss = (() => {
  const spells = {
    inferno: { name:'满图火球', cue:'进金色安全带', color:'#ff965f', duration:1.55 },
    frost: { name:'冰狱禁锢', cue:'离开冰圈，或翻滚躲避', color:'#9de8ff', duration:1.16 },
    summon: { name:'亡灵召唤', cue:'先击杀靠近的小兵', color:'#e9c8fd', duration:1.38 }
  };
  const icons = {};
  for (const kind of Object.keys(spells)) {
    const icon = new Image();
    icon.src = 'assets/boss/' + kind + '.png';
    icons[kind] = icon;
  }
  const orders = {
    orc:['inferno','summon','frost'],
    paladin:['frost','inferno','summon'],
    darkknight:['summon','inferno','frost'],
    lich:['frost','summon','inferno'],
    archer:['inferno','frost','summon'],
  };
  function spellOrder(bossType) {
    return orders[bossType] || orders.archer;
  }
  function contains(area,x,y) {
    if(area.r) return (x-area.x)**2+(y-area.y)**2<=area.r**2;
    return x>=area.x&&x<area.x+area.w&&y>=area.y&&y<area.y+area.h;
  }
  function firePlan(room, player, tile, vertical, passable) {
    const size=vertical?room.w:room.h;
    const start=vertical?room.x:room.y;
    const current=Math.floor((vertical?player.x:player.y)/tile)-start;
    const other=Math.floor((vertical?player.y:player.x)/tile);
    const center=current<size/2?current+2:current-2;
    const width=3;
    const safeIndex=Math.max(1,Math.min(size-width-1,center-1));
    // Keep a passable exit at the player's own row or column when possible.
    let lane=safeIndex;
    const isOpen=index=>vertical?passable((start+index+.5)*tile,(other+.5)*tile):passable((other+.5)*tile,(start+index+.5)*tile);
    const accessible=index=>{
      for(let i=Math.min(current,index);i<=Math.max(current,index);i++) if(!isOpen(i)) return false;
      return true;
    };
    if(!Array.from({length:width},(_,i)=>lane+i).some(accessible)){
      lane=Math.max(1,Math.min(size-width-1,current-1));
    }
    const rect=(begin,span)=>vertical
      ? {x:(room.x+begin)*tile,y:room.y*tile,w:span*tile,h:room.h*tile}
      : {x:room.x*tile,y:(room.y+begin)*tile,w:room.w*tile,h:span*tile};
    return {safe:rect(lane,width),areas:[rect(0,lane),rect(lane+width,size-lane-width)]};
  }
  function summonSlots(room, player, tile, count, canSpawn, rng=Math.random) {
    const points=[];
    for(let ty=room.y+1;ty<room.y+room.h-1;ty++) for(let tx=room.x+1;tx<room.x+room.w-1;tx++){
      const x=(tx+.5)*tile,y=(ty+.5)*tile;
      if(Math.hypot(x-player.x,y-player.y)>=84&&canSpawn(x,y)) points.push({x,y,r:24});
    }
    const picked=[];
    while(points.length&&picked.length<count){
      const spot=points.splice(Math.floor(rng()*points.length),1)[0];
      if(picked.every(p=>Math.hypot(p.x-spot.x,p.y-spot.y)>=64)) picked.push(spot);
    }
    return picked;
  }

  function circle(ctx,area){
    ctx.beginPath(); ctx.arc(area.x,area.y,area.r,0,Math.PI*2);
  }
  function draw(ctx, cast, time, player) {
    const { kind, areas, safe }=cast;
    const spec=spells[kind];
    const impact=cast.remaining<=0;
    const progress=Math.max(0,Math.min(1,1-cast.remaining/cast.duration));
    ctx.save();
    ctx.lineWidth=2.5;
    ctx.strokeStyle=spec.color;
    ctx.globalAlpha=impact?.75:.27+progress*.18;
    ctx.fillStyle=kind==='inferno'?'#a12d22':kind==='frost'?'#32618c':'#77509a';
    if(safe){
      ctx.fillStyle='#9b7c32';
      ctx.fillRect(safe.x,safe.y,safe.w,safe.h);
      ctx.globalAlpha=.91;
      ctx.strokeStyle='#ffe4a3';
      ctx.setLineDash([5,5]);
      ctx.strokeRect(safe.x+2,safe.y+2,safe.w-4,safe.h-4);
      ctx.setLineDash([]);
      ctx.fillStyle='#a12d22';
    }
    for(const area of areas){
      ctx.globalAlpha=impact?.72:.24+progress*.20;
      if(area.r){circle(ctx,area);ctx.fill();}
      else ctx.fillRect(area.x,area.y,area.w,area.h);
      ctx.globalAlpha=.87;
      ctx.strokeStyle=spec.color;
      if(area.r){circle(ctx,area);ctx.stroke();}
      else ctx.strokeRect(area.x+2,area.y+2,area.w-4,area.h-4);
      if(kind==='inferno'){
        const hot=time*.6;
        for(let y=area.y+22;y<area.y+area.h-10;y+=48) for(let x=area.x+16;x<area.x+area.w-10;x+=44){
          const trail=(progress*1.25+(x+y)*.002+hot*.10)%1;
          const altitude=impact?0:(1-trail)*(90+progress*20);
          ctx.globalAlpha=impact?.98:.45+progress*.5;
          ctx.fillStyle='#ffc576';
          ctx.fillRect(Math.round(x),Math.round(y-altitude-8),3,10);
          ctx.fillStyle='#ff7653';
          ctx.fillRect(Math.round(x)-4,Math.round(y-altitude),11,8);
          ctx.fillStyle='#fff2ad';
          ctx.fillRect(Math.round(x)-1,Math.round(y-altitude),5,4);
        }
      }else{
        const icon=icons[kind];
        if(icon.naturalWidth) ctx.drawImage(icon,Math.round(area.x-12),Math.round(area.y-12),24,24);
      }
    }
    if(safe&&!impact&&player&&!contains(safe,player.x,player.y)&&areas.some(area=>contains(area,player.x,player.y))){
      const x=Math.max(safe.x+12,Math.min(safe.x+safe.w-12,player.x));
      const y=Math.max(safe.y+12,Math.min(safe.y+safe.h-12,player.y));
      const angle=Math.atan2(y-player.y,x-player.x);
      ctx.globalAlpha=1;
      ctx.translate(player.x+Math.cos(angle)*38,player.y+Math.sin(angle)*38);
      ctx.rotate(angle);
      ctx.fillStyle='#ffe4a3';
      ctx.beginPath(); ctx.moveTo(11,0); ctx.lineTo(-6,-8); ctx.lineTo(-1,0); ctx.lineTo(-6,8); ctx.closePath(); ctx.fill();
      ctx.strokeStyle='#432421'; ctx.lineWidth=1.5; ctx.stroke();
    }
    ctx.restore();
  }
  return Object.freeze({spells,icons,spellOrder,contains,firePlan,summonSlots,draw});
})();
