const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const root = path.resolve(__dirname, '..');
const evidence = path.join(root, 'evidence');
const file = name => pathToFileURL(path.resolve(root, name)).href;
const seed = 36410019;

async function setup(browser, options = {}) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, ...options });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(init => {
    let randomState = init;
    Math.random = () => ((randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0) / 4294967296);
  }, seed);
  return { page, errors };
}

async function catalog(page) {
  return page.evaluate(() => ({
    heroes: HEROES.map(h => h.id),
    weapons: WEAPONS.map(w => w.name),
    forms: typeof FORMS==='undefined'?[]:Object.keys(FORMS),
    buildings: Object.keys(TD_DEFS),
    floorCount: TOTAL_FLOORS,
    roomsPerFloor: ROOMS_PER_FLOOR,
    checkpointFloor: CHECKPOINT_FLOOR + 1,
    slotCost: SLOT_COST,
    activities: LOB.zones.map(z => z.id)
  }));
}

async function run() {
  fs.mkdirSync(evidence, { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
    args: ['--no-sandbox']
  });
  const report = { browser: browser.version(), node: process.version, cpu: os.cpus()[0]?.model || 'unavailable', logicalCPUs: os.availableParallelism(), memoryMiB: Math.round(os.totalmem() / 1048576), kernel: os.release(), seed };
  try {
    const original = await setup(browser);
    const actual = await setup(browser);
    await original.page.goto(file(process.env.BASELINE_HTML || 'test-cache/original.html'));
    await actual.page.context().setOffline(true);
    await actual.page.goto(file('index.html'));
    const baseline = await catalog(original.page);
    assert.equal(baseline.heroes.length, 6);
    assert.equal(baseline.weapons.length, 34);
    assert.equal(baseline.forms.length, 8);
    assert.deepEqual(await catalog(actual.page), {
      ...baseline,
      forms:[],
      buildings:baseline.buildings.filter(id=>id!=='wpn')
    });
    report.catalog = { classes: 6, weapons: baseline.weapons.length, alternateForms: 0, baseBuildings: baseline.buildings.length-1, floors: 10, roomsPerFloor: 6, lobbyInteractions: baseline.activities.length };
    const legacy = await original.page.evaluate(() => {
      muted = true;
      META.bank = 527; META.gems = 73; META.tdBest = 12; META.ach.push('boss3');
      META.lv.dmg = 2; META.mirror.hp = 1; META.forms['寒冰法杖'] = 1; META.mats.iron = 15;
      META.forged.push('f_sword'); META.startWeapon = 'f_sword';
      startRun(2);
      G.floor = 6; G.coins = 43;
      saveCheckpoint();
      delete CHECKPOINT.heroId;
      CHECKPOINT.heroIdx = 2; // V1 prior to stable character IDs.
      savePersist();
      return localStorage.getItem(PERSIST_KEY);
    });
    const page = actual.page;
    await page.evaluate(() => { muted = true; });
    await page.screenshot({ path: path.join(evidence, 'tavern.png') });
    const initial = await page.evaluate(() => ({ lobby: inLobby, art: TAVERN_IMG.naturalWidth }));
    assert.deepEqual(initial, { lobby: true, art: 1000 });
    await page.locator('#btnLobbySettings').click();
    await page.locator('#v2Quality').selectOption('medium');
    const fileInput = page.locator('#v2SaveFile');
    await fileInput.setInputFiles({ name: 'v1.json', mimeType: 'application/json', buffer: Buffer.from(legacy) });
    await page.waitForFunction(() => typeof META!=='undefined'&&META.bank===527);
    const loaded = await page.evaluate(() => ({
      bank:META.bank, retired:[META.gems,META.mirror,META.forms,META.mats].every(x=>x===undefined), best:META.tdBest, hero:CHECKPOINT.heroId, coin:CHECKPOINT.coins,
      forge:META.startWeapon, ach:META.ach.includes('boss3'), quality:SETTINGS.quality
    }));
    assert.deepEqual(loaded, { bank:527, retired:true, best:12, hero:'mage', coin:43, forge:'f_sword', ach:true, quality:'medium' });
    await page.evaluate(() => { muted=true; openSettings(); });
    await page.locator('#v2Backup').click();
    const download = page.waitForEvent('download');
    await page.locator('#v2Export').click();
    const exportedPath = await (await download).path();
    const exported = JSON.parse(fs.readFileSync(exportedPath, 'utf8'));
    assert.equal(exported.version, 2);
    assert.equal(exported.data.checkpoint.heroId, undefined);
    const corrupt = await page.evaluate(() => {
      const before=localStorage.getItem(PERSIST_KEY);
      try { TavernSave.replace('{"meta":{"bank":4},"checkpoint":{"floor":6}}'); } catch (error) {
        return error.message.includes('检查点')&&before===localStorage.getItem(PERSIST_KEY);
      }
      return false;
    });
    assert(corrupt);
    await page.evaluate(() => { savePersist(); const next=JSON.parse(TavernSave.exportText()); next.data.meta.bank=30; TavernSave.replace(JSON.stringify(next)); });
    await page.reload();
    await page.waitForFunction(() => typeof META!=='undefined'&&META.bank===30);
    await page.evaluate(() => openSettings());
    await page.locator('#v2Restore').click();
    await page.waitForFunction(() => typeof META!=='undefined'&&META.bank===527);
    await page.locator('#btnLobbyHeroes').click();
    assert.equal(await page.locator('#heroRosterGrid button').count(),6);
    assert(await page.locator('#heroRosterGrid button').last().isEnabled());
    await page.screenshot({ path: path.join(evidence, 'roster.png') });
    await page.locator('#btnRosterBack').click();
    await page.locator('#btnWeaponShop').click();
    await page.locator('#weaponShopGrid [data-weapon="铁卫长剑"]').click();
    assert.equal(await page.locator('#weaponShopBalance').textContent(),'515 金币');
    assert.equal(await page.locator('#weaponShopGrid [data-weapon="铁卫长剑"]').textContent(),'装备中');
    await page.locator('#weaponShopClose').click();
    const resumed = await page.evaluate(() => {
      muted = true;
      startFromCheckpoint();
      return { floor:G.floor, rooms:G.rooms.length, hero:P.hero.id, coins:G.coins, weap:P.weapon.name };
    });
    assert.deepEqual(resumed, { floor:6, rooms:6, hero:'mage', coins:43, weap:'熔火铁卫剑' });
    report.legacySave = { imported: true, exported: true, backupRestored: true, rejectedCorruptCheckpoint: true, resumed };
    await page.screenshot({ path: path.join(evidence, 'dungeon.png') });

    const dungeon = await page.evaluate(() => {
      startRun(0);
      const rooms = [];
      for (let floor=1; floor<=10; floor++) {
        G.floor=floor; genFloor();
        rooms.push(G.rooms.length);
        if(tileAt(P.x,P.y)!==0) throw Error('Player spawned on blocked tile');
      }
      const skills = HEROES.map((hero,i) => {
        newGame(i); P.skillCd=0; useSkill();
        return { id:hero.id, played:P.skillCd===hero.skillCd };
      });
      return { rooms, skills };
    });
    assert(dungeon.rooms.every(count => count === 6));
    assert(dungeon.skills.every(({ played }) => played));
    report.dungeon = dungeon;
    const runes = await page.evaluate(() => {
      startRun(3);
      const b=G.enemies[0];
      P.skillCd=5;
      const start=P.skillCd;
      runeImpact(b,{rune:'blade'},true,10);
      const blade=b.markT===5&&P.skillCd<start;
      runeImpact(b,{rune:'ember'},false,40);
      const c=G.enemies[1];
      c.active=true; c.x=b.x+12; c.y=b.y; c.affix=null;
      const life=c.hp;
      killEnemy(b);
      const ember=c.hp<life;
      const d=G.enemies.find(e=>!e.dead&&!e.boss&&!e.miniBoss);
      runeImpact(d,{rune:'winter'},false,13);
      runeImpact(d,{rune:'winter'},false,13);
      const winter=d.slowT>0&&d.freezeT>0;
      P.inCircle=true;
      const storm=runeChain(1,{rune:'storm'})===3;
      runeImpact(d,{rune:'grave'},false,10);
      const grave=d.graveMark===true;
      startRun(4);
      P.weapon.rune='ward';
      useSkill();
      return { blade,ember,winter,storm,grave,ward:P.shieldT>0 };
    });
    assert(Object.values(runes).every(Boolean),JSON.stringify(runes));
    report.runeInteractions = runes;


    await page.evaluate(() => startTD());
    await page.locator('#btnTDBuild').click();
    const evolution = await page.evaluate(() => {
      closeTDPanel();
      const data=[];
      G.coins=9000;
      G.unlockedThunder=true;
      for(const [i,type] of Object.keys(AbyssWatch.evolutions).entries()){
        const tile=[7+i,8];
        G.inv[type]=1; G.placing=type;
        if(!tdTryPlace(...tile,0)) throw Error('Could not place '+type);
        const tower=G.buildings.at(-1);
        openTDPanel('info'); renderBuildingInfo(tower);
        $('btnTDUp').click(); $('btnTDUp').click(); $('btnTDEvolve').click();
        data.push({ type, level:tower.lv, evolved:tower.evolved });
        closeTDPanel();
      }
      return data;
    });
    assert.equal(evolution.length, 6);
    assert(evolution.every(t => t.evolved && t.level === 3));
    report.evolutions = evolution;
    const sale = await page.evaluate(() => {
      const tower=G.buildings.find(b=>b.type==='arrow');
      const before=G.coins;
      openTDPanel('info'); renderBuildingInfo(tower);
      $('btnTDSell').click();
      return { refund:G.coins-before, removed:!G.buildings.includes(tower) };
    });
    assert.deepEqual(sale,{refund:90,removed:true});
    report.sale=sale;

    const balance=await page.evaluate(()=>{
      startRun(0); paused=true; G.floor=4; genFloor();
      const staff=WEAPONS.find(w=>w.type==='staff'&&w.phase&&w.pellets>1&&w.cost>=2);
      P.weapon=staff; P.energy=100; P.fireCd=0;
      playerShoot(1/60);
      const shotCost=100-P.energy;
      const projectiles=G.bullets.slice();
      for(const b of projectiles){ b.wallDist=10; b.x=P.x; b.y=P.y; b.vx=b.vy=0; }
      stepBullets(G.bullets,1/60,true);
      const wallCost=100-P.energy-shotCost;
      const boss=G.boss;
      boss.x=P.x+100; boss.y=P.y; boss.pressureCd=0;
      P.invuln=0; P.armor=0;
      const hp=P.hp;
      bossPressure(boss,1/60);
      const warnings=G.threats.length;
      updateThreats(.2);
      const beforeStrike=P.hp;
      updateThreats(.8);
      const afterStrike=P.hp, invulnerability=P.invuln;
      P.invuln=0; boss.pressureCd=0;
      bossPressure(boss,1/60);
      P.x+=160;
      updateThreats(1);
      return {base:staff.cost,shotCost,wallCost,pellets:projectiles.length,warnings,hp,beforeStrike,afterStrike,afterDodge:P.hp,invulnerability};
    });
    assert.equal(balance.shotCost,balance.base*.75);
    assert(Math.abs(balance.wallCost-balance.shotCost*.3)<.0001);
    assert(balance.pellets>1&&balance.warnings===1&&balance.hp===balance.beforeStrike&&balance.afterStrike<balance.hp);
    assert.equal(balance.afterDodge,balance.afterStrike);
    assert.equal(balance.invulnerability,.46);
    report.balance=balance;
    await page.evaluate(()=>{ startRun(0); paused=true; const id=[...G.map.corr][0]; P.x=(id%G.map.W+.5)*TILE; P.y=(Math.floor(id/G.map.W)+.5)*TILE; cam.x=P.x-VW/2; cam.y=P.y-VH/2; $('dmgFlash').style.opacity=0; draw(); drawMinimap(); });
    await page.screenshot({path:path.join(evidence,'corridor.png')});
    await page.evaluate(()=>startTD());

    const routes = await page.evaluate(() => {
      paused=true;
      G.wave=18; G.phase='wave'; G.queue=[{}]; G.spawnT=10000;
      G.core.hp=G.core.maxhp=40000;
      P.dead=true; P.respawnT=3600; G.buildings=[]; G.enemies=[];
      const previousRandom=Math.random; Math.random=seededRand(965819);
      const enemies=tdGates().flatMap(gate=>Array.from({length:5},()=>tdSpawnEnemy('slime',null,gate)));
      for(const e of enemies){e.spd=110;e.affix=null;}
      updateTD(1/60);
      const layout=enemies.map(e=>({gate:e.gate.name, waypoints:e.route}));
      for(let n=0;n<60*32;n++) updateTD(1/60);
      Math.random=previousRandom;
      return layout.map((row,index)=>{
        const e=enemies[index];
        return {...row,delta:Math.hypot(e.x-G.core.x,e.y-G.core.y)};
      });
    });
    for(const gate of ['东门','北门','南门']){
      const group=routes.filter(row=>row.gate===gate);
      assert.equal(group.length,5);
      assert.equal(new Set(group.map(row=>JSON.stringify(row.waypoints))).size,5);
    }
    assert(routes.every(x=>x.delta<85), JSON.stringify(routes.filter(x=>x.delta>=85)));
    report.routes=routes;
    const selectedWaves = await page.evaluate(() => {
      let previous=null;
      return Array.from({length:27},(_,index)=>{
        previous=AbyssWatch.planWave(index+4,previous,()=> 'slime');
        return {wave:previous.wave,formation:previous.profile.id,main:previous.gates[0].name,
          kinds:[...new Set(previous.entries.map(e=>e.kind))],intervals:[...new Set(previous.entries.map(e=>e.gap))]};
      });
    });
    assert(selectedWaves.every((item,i)=>i===0||item.formation!==selectedWaves[i-1].formation));
    assert(selectedWaves.every(item=>item.kinds.includes('BOSS')===(item.wave%3===0)));
    assert.equal(new Set(selectedWaves.map(item=>item.formation)).size,9);
    assert.equal(selectedWaves.find(item=>item.wave===5).formation,'shieldLine');
    assert.equal(selectedWaves.find(item=>item.wave===9).formation,'warband');
    assert.equal(selectedWaves.find(item=>item.wave===20).formation,'dualSiege');
    assert(selectedWaves.every(item=>item.intervals.length>1));
    report.waveVariation=selectedWaves;
    await page.evaluate(() => { startTD(); paused=true; P.weapon=WEAPONS[0]; SETTINGS.autoFire=false; syncAttackMode(); });
    await page.locator('#btnAuto').click();
    assert.match(await page.locator('#btnAuto').innerText(),/自动攻击/);
    const auto=await page.evaluate(()=>{
      const gate=tdGates()[0], e=tdSpawnEnemy('slime',null,gate);
      e.x=P.x+100; e.y=P.y; e.spd=0; e.affix=null;
      P.face=Math.PI; P.fireCd=0;
      updateTD(1/60);
      const count=G.bullets.length;
      const face=P.face;
      e.dead=true; G.bullets.length=0; P.fireCd=0;
      updateTD(1/60);
      return {count,face,idle:G.bullets.length,stored:localStorage.getItem('dark-tavern-attack-mode')};
    });
    assert(auto.count>0&&Math.abs(auto.face)<.01&&auto.idle===0&&auto.stored==='auto',JSON.stringify(auto));
    await page.locator('#btnAuto').click();
    assert.match(await page.locator('#btnAuto').innerText(),/手动攻击/);
    const manual=await page.evaluate(()=>{
      const e=tdSpawnEnemy('slime'); e.x=P.x+100; e.y=P.y; e.spd=0; e.affix=null;
      P.fireCd=0; updateTD(1/60);
      const idle=G.bullets.length;
      mouse.down=true; mouse.x=P.x+130-cam.x; mouse.y=P.y-cam.y;
      updateTD(1/60);
      mouse.down=false;
      return {idle,fired:G.bullets.length,stored:localStorage.getItem('dark-tavern-attack-mode')};
    });
    assert(manual.idle===0&&manual.fired>0&&manual.stored==='manual',JSON.stringify(manual));
    report.attackModes={auto,manual};

    await page.evaluate(() => startTD());
    await page.locator('#btnTDSlot').click();
    await page.locator('#btnSpin').click();
    await page.waitForFunction(() => !tdSpin.busy && G.slotSpins===1);
    assert.deepEqual(await page.evaluate(() => ({ cost:G.slotSpent, coins:G.coins, spin:G.slotSpins })), {cost:60,coins:90,spin:1});
    await page.screenshot({ path: path.join(evidence, 'wheel.png') });
    await page.locator('#btnTDPanelClose').click();
    await page.evaluate(() => { G.wave=7; G.phase='wave'; P.x=590; P.y=390; tdCamClamp(); tdSpawnEnemy('orc'); tdSpawnEnemy('skeleton'); tdSpawnEnemy('priest'); });
    await page.screenshot({ path: path.join(evidence, 'abyss-watch.png') });
    report.wheel = { spent:60, spins:1, animationCompleted:true };
    assert.deepEqual(original.errors, []);
    assert.deepEqual(actual.errors, []);
    report.pageErrors = actual.errors;
    const single = await setup(browser);
    await single.page.context().setOffline(true);
    await single.page.goto(file('dist/Dark-Tavern-Offline.html'));
    assert.equal(await single.page.evaluate(()=>TAVERN_IMG.naturalWidth),1000);
    await single.page.locator('#btnStart').click();
    assert.equal(await single.page.evaluate(()=>G.rooms.length),6);
    assert.deepEqual(single.errors,[]);
    await single.page.close();
    report.singleFileOffline=true;
    const mobile=await setup(browser,{viewport:{width:844,height:390},isMobile:true,hasTouch:true,deviceScaleFactor:2});
    await mobile.page.goto(file('index.html'));
    await mobile.page.locator('#btnEndless').tap();
    const controls=await mobile.page.evaluate(()=>({ isTouch:document.body.classList.contains('touch'), landscape:innerWidth>innerHeight, wave:G.wave }));
    assert.deepEqual(controls,{isTouch:true,landscape:true,wave:0});
    await mobile.page.locator('#btnTDNext').tap();
    assert.equal(await mobile.page.evaluate(()=>G.wave),1);
    await mobile.page.locator('#btnAuto').tap();
    assert.match(await mobile.page.locator('#btnAuto').innerText(), /自动攻击/);
    assert.deepEqual(mobile.errors,[]);
    await mobile.page.close();
    report.mobileTouchSmoke=true;
    if(process.env.HTTP_URL){
      const online = await setup(browser);
      const response=await online.page.goto(process.env.HTTP_URL);
      assert.equal(response.status(),200);
      await online.page.locator('#btnEndless').click();
      assert.equal(await online.page.evaluate(()=>G.core.hp),600);
      assert.deepEqual(online.errors,[]);
      await online.page.close();
      report.httpSmoke=true;
    }
    await page.close();
    await original.page.close();
  } finally {
    fs.writeFileSync(path.join(evidence, 'browser-results.json'), JSON.stringify(report,null,2)+'\n');
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode=1; });
