globalThis.TavernLobby = (() => {
  function chooseZone(zones, x, y, hasCheckpoint, extraRadius=0) {
    let nearest=null, nearestDistance=Infinity;
    for(const zone of zones){
      if(zone.id==='checkpoint'&&!hasCheckpoint) continue;
      const d=(zone.x-x)**2+(zone.y-y)**2;
      if(d<(zone.r+extraRadius)**2&&d<nearestDistance){
        nearest=zone;
        nearestDistance=d;
      }
    }
    return nearest;
  }
  return Object.freeze({ chooseZone });
})();
