globalThis.TavernClock = function fixedClock(step = 1 / 60, maxSteps = 4) {
  let remaining = 0;
  return {
    reset() { remaining = 0; },
    advance(seconds, update) {
      remaining = Math.min(remaining + seconds, step * maxSteps);
      while (remaining + 1e-9 >= step) {
        update(step);
        remaining -= step;
      }
    }
  };
};

globalThis.TavernGrid = function createSpatialGrid(size = 110) {
  const cells = new Map();
  const recycled = [];
  const result = [];
  const key = (x,y) => x + y * 8192;
  return {
    rebuild(items) {
      for(const bucket of cells.values()){ bucket.length=0; recycled.push(bucket); }
      cells.clear();
      for(const item of items){
        if(item.dead) continue;
        const id=key(Math.floor(item.x/size),Math.floor(item.y/size));
        let bucket=cells.get(id);
        if(!bucket){ bucket=recycled.pop()||[]; cells.set(id,bucket); }
        bucket.push(item);
      }
    },
    near(x,y,radius) {
      result.length=0;
      const left=Math.floor((x-radius)/size), right=Math.floor((x+radius)/size);
      const top=Math.floor((y-radius)/size), bottom=Math.floor((y+radius)/size);
      for(let cy=top;cy<=bottom;cy++) for(let cx=left;cx<=right;cx++){
        const bucket=cells.get(key(cx,cy));
        if(bucket) for(const item of bucket) result.push(item);
      }
      return result;
    }
  };
};
