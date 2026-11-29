/* Mouse and touch aim share the same target cone. */
globalThis.TavernInput = (() => {
  function canAttack(player, enemies, towerDefense) {
    const melee=player.weapon?.type==='melee';
    const range=melee?110:440;
    const cone=melee?1.5:.92;
    return enemies.some(enemy=>{
      if(enemy.dead||(!towerDefense&&!enemy.active)) return false;
      const dx=enemy.x-player.x, dy=enemy.y-player.y;
      const distance=Math.hypot(dx,dy);
      if(distance>range+enemy.r) return false;
      if(distance<76) return true;
      const raw=Math.atan2(dy,dx)-player.face;
      const difference=Math.atan2(Math.sin(raw),Math.cos(raw));
      return Math.abs(difference)<cone;
    });
  }
  function autoTarget(player, enemies, towerDefense, visible){
    const weapon=player.weapon;
    const radius=weapon.type==='melee'?weapon.len+30:440;
    let best=null, bestDistance=Infinity;
    for(const enemy of enemies){
      if(enemy.dead||enemy.stealthOn||(!towerDefense&&!enemy.active)) continue;
      const distance=(enemy.x-player.x)**2+(enemy.y-player.y)**2;
      if(distance>=(radius+enemy.r)**2||distance>=bestDistance||!visible(enemy)) continue;
      best=enemy;
      bestDistance=distance;
    }
    return best;
  }
  return Object.freeze({ canAttack, autoTarget });
})();
