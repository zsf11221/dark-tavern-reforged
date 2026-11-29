const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const root = path.resolve(__dirname, '..');
const address = pathToFileURL(path.join(root, 'index.html')).href;
const output = path.join(root, 'evidence', 'endurance-results.json');
const seed = 74112593;
const devices = [
  { name: 'desktop-1080p', viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 },
  { name: 'landscape-touch-emulation', viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }
];

async function pageFor(browser, options) {
  const page = await browser.newPage(options);
  await page.addInitScript(value => {
    let state = value;
    Math.random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);
    const scheduleFrame=window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame=callback=>callback.name==='loop'?0:scheduleFrame(callback);
  }, seed);
  await page.goto(address);
  return page;
}

async function run() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || undefined, args: ['--no-sandbox'] });
  const report = { browser: browser.version(), node: process.version, cpu: os.cpus()[0]?.model || 'unavailable', logicalCPUs: os.availableParallelism(), memoryMiB: Math.round(os.totalmem() / 1048576), kernel: os.release(), seed };
  try {
    const page = await pageFor(browser, { viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const waves = [];
    const wavesStarted = Date.now();
    await page.evaluate(() => {
      muted = true;
      startTD(); paused = true;
      // Set up a repeatable late-game defense, then let normal projectiles and enemies resolve each battle.
      G.coins = 150000;
      G.core.maxhp=160000; G.core.hp=160000;
      G.unlockedThunder=true;
      const types=['cannon','thunder','mage','arrow','barracks','altar','watch'];
      for(let x=6;x<27;x+=2) for(const y of [4,7,10,13,16,18]){
        const type=types[(x+y)%types.length];
        G.inv[type]=(G.inv[type]||0)+1; G.placing=type;
        if(!tdTryPlace(x,y,0)) continue;
        const b=G.buildings.at(-1);
        b.lv=3; b.maxhp*=1.69; b.hp=b.maxhp; b.evolved=!!AbyssWatch.evolutions[type];
      }
    });
    for (let target = 1; target <= 30; target++) {
      const row = await page.evaluate(wave => {
        tdStartWave(false);
        const kinds = new Set();
        const gates = new Set();
        let boss = null, choices=0, ticks=0, peak=0;
        const before = G.kills;
        while(G.state==='play'&&(G.waveDone<wave||G.tdTalentPending>0)&&ticks<15000){
          if($('tdPanel').classList.contains('on')){
            const talent=$('tdTalentGrid');
            if(talent){ choices++; talent.querySelector('button').click(); }
            else closeTDPanel();
          }
          const pending = G.tdTalentPending;
          updateTD(1/60);
          if(pending&&$('tdTalentGrid')){ choices++; $('tdTalentGrid').querySelector('button').click(); }
          if(G.bossRef) boss=G.bossRef.name;
          for(const enemy of G.enemies){ kinds.add(enemy.kind); if(enemy.gate) gates.add(enemy.gate.name); }
          peak=Math.max(peak,G.enemies.length);
          ticks++;
        }
        return { wave, formation:G.wavePlan.profile.name, mainGate:G.wavePlan.gates[0].name, completed:G.waveDone===wave, kills:G.kills-before, seconds:Number((ticks/60).toFixed(2)), boss, talentPicks:choices, peakEnemies:peak, remainingCore:Math.round(G.core.hp), gates:[...gates].sort(), kinds:[...kinds].sort() };
      }, target);
      waves.push(row);
      if(!row.completed) break;
      if(target===7||target===30){
        await page.evaluate(() => draw());
        await page.screenshot({ path:path.join(root,'evidence','wave-'+target+'.png') });
      }
    }
    report.assistedWaveRegression = { method:'Manual fixed ticks on the browser game loop; deterministic seed; 66 attempted preplaced level-3 towers; 160000 health core; no direct enemy kills; first Boss talent card selected.', wallSeconds:(Date.now()-wavesStarted)/1000, waves, errors };
    report.waveAssertions={
      completed:waves.length===30&&waves.every(wave=>wave.completed),
      bossCount:waves.filter(wave=>wave.boss).length,
      talentCount:waves.reduce((sum,wave)=>sum+wave.talentPicks,0)
    };
    await page.close();

    report.performance = [];
    report.performanceMethod='One draw and 1/60 second simulation tick per browser animation callback. Normal loop suppressed to avoid double rendering.';
    for(const config of devices) {
      const { name, ...options } = config;
      const device = await pageFor(browser, options);
      const errors = [];
      device.on('pageerror', error=>errors.push(error.message));
      for(const scenario of [{level:'high',crowd:false},{level:'high',crowd:true},{level:'low',crowd:true}]){
        const metrics = await device.evaluate(async ({level,crowd}) => {
          muted=true;
          startTD(); paused=true; G.wave=7; G.phase='wave'; G.queue=['slime']; G.spawnT=10000;
          SETTINGS.quality=level; SETTINGS.light=level!=='low'; SETTINGS.grain=level==='high'; updateRenderLimit();
          P.x=550; P.y=385; tdCamClamp();
          const originX=Math.max(cam.x+95,160);
          const originY=Math.max(cam.y+70,100);
          for(let i=0;i<(crowd?210:18);i++){
            const e=tdSpawnEnemy(i%2?'slime':'goblin');
            e.x=originX+(i%21)*22; e.y=originY+Math.floor(i/21)*24;
            e.spd=22; e.affix=null; e.hp=e.maxhp=25000;
          }
          for(let i=0;G.bullets.length<(crowd?510:32);i++){
            const x=originX+(i%38)*15, y=originY+15+Math.floor(i/38)*11;
            if(tileAt(x,y)!==0||tileAt(x+28,y)!==0||tileAt(x+56,y)!==0||tileAt(x+84,y)!==0) continue;
            G.bullets.push({x,y,vx:28,vy:0,r:2,dmg:.01,color:'#d5b386',life:20,from:'p',wtype:'bow',pierce:3000,knock:0});
          }
          const samples=[], updates=[], draws=[];
          let last=performance.now(), start=last, lowEnemies=Infinity, lowProjectiles=Infinity, maxVisibleEnemies=0, maxVisibleProjectiles=0;
          return await new Promise(resolve=>{
            function sample(ts){
              const at=performance.now();
              updateTD(1/60);
              const after=performance.now();
              draw();
              const elapsed=ts-start;
              if(elapsed>=400){
                samples.push(ts-last); updates.push(after-at); draws.push(performance.now()-after);
                lowEnemies=Math.min(lowEnemies,G.enemies.length); lowProjectiles=Math.min(lowProjectiles,G.bullets.length);
                const visible=e=>e.x>=cam.x&&e.x<=cam.x+VW&&e.y>=cam.y&&e.y<=cam.y+VH;
                maxVisibleEnemies=Math.max(maxVisibleEnemies,G.enemies.filter(visible).length);
                maxVisibleProjectiles=Math.max(maxVisibleProjectiles,G.bullets.filter(visible).length);
              }
              last=ts;
              if(elapsed<2500) requestAnimationFrame(sample);
              else{
                const stat = list => {
                  const sorted=list.toSorted((a,b)=>a-b);
                  const mean=list.reduce((s,n)=>s+n,0)/list.length;
                  return {mean:Number(mean.toFixed(2)),p95:Number(sorted[Math.min(sorted.length-1,Math.floor(list.length*.95))].toFixed(2))};
                };
                const frame=stat(samples);
                resolve({ viewport:[VW,VH], canvas:[cv.width,cv.height], quality:level, crowd, frames:samples.length, frame, fps:Number((1000/frame.mean).toFixed(1)), simulation:stat(updates), drawSubmission:stat(draws), lowEnemies, lowProjectiles, maxVisibleEnemies, maxVisibleProjectiles });
              }
            }
            requestAnimationFrame(sample);
          });
        },scenario);
        report.performance.push({name,...metrics});
        if(scenario.level==='low') await device.screenshot({path:path.join(root,'evidence',name+'.png')});
      }
      assert.deepEqual(errors,[]);
      await device.close();
    }
    assert.equal(report.waveAssertions.completed,true);
    assert.equal(report.waveAssertions.bossCount,10);
    assert.equal(report.waveAssertions.talentCount,10);
    assert.deepEqual(errors,[]);
  } finally {
    fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode=1; });
