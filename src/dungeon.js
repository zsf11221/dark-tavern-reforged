/* Map-local visibility. Exploration is reset with each generated floor. */
globalThis.TavernDungeon = (() => {
  function exploration(ctx, game, player, ox, oy, width, height, tile) {
    const map = game.map;
    const seen = map.seen || (map.seen = new Uint8Array(map.tiles.length));
    const px = Math.floor(player.x / tile);
    const py = Math.floor(player.y / tile);
    const radius = 8;
    const firstX = Math.max(0, Math.floor(-ox / tile));
    const lastX = Math.min(map.W - 1, Math.floor((width - ox) / tile));
    const firstY = Math.max(0, Math.floor(-oy / tile));
    const lastY = Math.min(map.H - 1, Math.floor((height - oy) / tile));
    ctx.save();
    ctx.fillStyle = '#070610';
    for (let y = firstY; y <= lastY; y++) for (let x = firstX; x <= lastX; x++) {
      const distance = (x - px) ** 2 + (y - py) ** 2;
      const index = y * map.W + x;
      if (distance <= radius * radius) seen[index] = 1;
      else {
        ctx.globalAlpha = seen[index] ? .12 : map.tiles[index] ? .55 : .35;
        ctx.fillRect(Math.floor(ox + x * tile), Math.floor(oy + y * tile), tile + 1, tile + 1);
      }
    }
    ctx.restore();
  }
  function corridor(ctx, map, tx, ty, x, y, tile) {
    const index=ty*map.W+tx;
    ctx.fillStyle='rgba(224,196,125,.27)';
    ctx.fillRect(x,y,tile,tile);
    ctx.fillStyle='rgba(252,221,154,.66)';
    if(map.tiles[index-map.W]===1) ctx.fillRect(x,y+1,tile,2);
    if(map.tiles[index+map.W]===1) ctx.fillRect(x,y+tile-3,tile,2);
    if(map.tiles[index-1]===1) ctx.fillRect(x+1,y,2,tile);
    if(map.tiles[index+1]===1) ctx.fillRect(x+tile-3,y,2,tile);
  }
  return Object.freeze({ exploration, corridor });
})();
