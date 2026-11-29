globalThis.TavernRenderer = (() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const details = quality => reduced.matches ? 6 : ({ low: 7, medium: 15, high: 27 }[quality] || 15);

  function portal(ctx, x, y, radius, time, color, quality) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, .92);
    const count = details(quality);
    const clock = reduced.matches ? 0 : time;
    ctx.strokeStyle = color;
    for (let band = 0; band < 4; band++) {
      ctx.rotate(.75 + clock * .14);
      ctx.globalAlpha = .16 + band * .08;
      ctx.lineWidth = band === 0 ? 2 : 1;
      const reach = radius * (.95 - band * .16);
      ctx.beginPath();
      for (let n = 0; n <= 28; n++) {
        const theta = n / 28 * 4;
        const length = reach * (.28 + n / 38);
        ctx.lineTo(Math.cos(theta) * length, Math.sin(theta) * length);
      }
      ctx.stroke();
    }
    ctx.fillStyle = color;
    for (let i = 0; i < count; i++) {
      const phase = (i / count + clock * .24) % 1;
      const orbit = radius * (.18 + (1 - phase) * .97);
      const theta = i * 2.39996 + clock * (1 + phase);
      ctx.globalAlpha = Math.sin(phase * Math.PI) * .8;
      const x = Math.round(Math.cos(theta) * orbit);
      const y = Math.round(Math.sin(theta) * orbit);
      ctx.fillRect(x, y, i % 5 === 0 ? 3 : 1, i % 7 === 0 ? 3 : 1);
    }
    ctx.restore();
  }

  function embers(ctx, x, y, time, phase, quality) {
    if (reduced.matches) return;
    const count = details(quality);
    ctx.save();
    for (let i = 0; i < count; i++) {
      const age = (time * (.34 + i % 3 * .08) + i * .618 + phase * .2) % 1;
      const drift = Math.sin(i * 14.175) * (20 + age * 24) + Math.sin(age * 4 + i) * 6;
      ctx.fillStyle = i % 3 === 0 ? '#ffda97' : '#ec823b';
      ctx.globalAlpha = Math.sin(age * Math.PI) * .72;
      ctx.fillRect(Math.round(x + drift), Math.round(y - age * 60), i % 4 === 0 ? 2 : 1, age < .4 ? 2 : 1);
    }
    ctx.restore();
  }

  function tracers(ctx, bullets, visible) {
    const groups=new Map();
    for(const b of bullets){
      if(!visible(b.x,b.y)) continue;
      let points=groups.get(b.color);
      if(!points){ points=[]; groups.set(b.color,points); }
      points.push(b);
    }
    ctx.lineWidth=2;
    for(const [color,points] of groups){
      ctx.strokeStyle=color;
      ctx.beginPath();
      for(const b of points){
        const reach=8/(Math.hypot(b.vx,b.vy)||1);
        ctx.moveTo(Math.round(b.x-b.vx*reach),Math.round(b.y-b.vy*reach));
        ctx.lineTo(Math.round(b.x+b.vx*reach*.25),Math.round(b.y+b.vy*reach*.25));
      }
      ctx.stroke();
    }
    ctx.lineWidth=1;
  }
  function corrosion(ctx, zone, time, quality) {
    ctx.save();
    const x=zone.x,y=zone.y,r=zone.r;
    const count=Math.min(details(quality),16);
    const pulse=.84+.09*Math.sin(time*2);
    ctx.fillStyle='rgba(50,135,85,.2)';
    ctx.beginPath(); ctx.arc(x,y,r*pulse,0,Math.PI*2); ctx.fill();
    ctx.strokeStyle='rgba(102,187,119,.62)';
    ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2); ctx.stroke();
    for(let i=0;i<count;i++){
      const angle=i*2.399+time*.26;
      const travel=(i/count+time*.18)%1;
      const radial=r*(.18+.68*travel);
      const px=x+Math.cos(angle)*radial,py=y+Math.sin(angle)*radial;
      ctx.globalAlpha=Math.sin(travel*Math.PI)*.48;
      ctx.fillStyle=i%3===0?'#a9e892':'#447b5d';
      ctx.fillRect(Math.round(px),Math.round(py),i%3===0?3:2,i%2===0?2:3);
    }
    ctx.restore();
  }
  return Object.freeze({ portal, embers, tracers, corrosion });
})();
