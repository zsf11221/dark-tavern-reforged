const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');

const root=path.resolve(__dirname,'..');
const src=pathToFileURL(path.join(root,'dist','Dark-Tavern-Offline.html')).href;
const screenshots=path.join(root,'evidence');

async function open(browser,options) {
  const page=await browser.newPage(options);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.context().setOffline(true);
  await page.goto(src);
  return {page,errors};
}
async function bossFixture(page){
  return page.evaluate(()=>{
    startRun(0); paused=true; G.floor=4; genFloor();
    const e=G.boss,room=G.rooms[e.room];
    e.active=true; e.roomActive=true;
    G.enemies=[e];
    P.x=(room.cx+.5)*TILE; P.y=(room.cy+.5)*TILE;
    P.hp=P.maxhp=12; P.armor=0; P.invuln=0;
    e.x=(room.cx+1.5)*TILE; e.y=(room.cy+1.5)*TILE;
    G.introT=0;
    $('bossBar').classList.add('on'); updateBossBars(e);
    cam.x=P.x-VW/2; cam.y=P.y-VH/2;
    return {floor:G.floor,boss:e.name};
  });
}
async function run(){
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox']});
  const report={browser:browser.version(),desktop:{},mobile:[]};
  try{
    const {page,errors}=await open(browser,{viewport:{width:1280,height:720}});
    report.desktop.encounter=await bossFixture(page);
    assert(await page.locator('#btnFullTop').isVisible());
    assert(await page.locator('#btnPause').isVisible());
    report.desktop.sequence=await page.evaluate(()=>{
      G.boss.ritualCd=0;
      bossAI(G.boss,1/60,100,0);
      const kind=G.bossCast.kind;
      return {kind, expected:TavernBoss.spellOrder(G.boss.bossType)[0]};
    });
    assert.equal(report.desktop.sequence.kind,report.desktop.sequence.expected);

    await bossFixture(page);
    report.desktop.inferno=await page.evaluate(()=>{
      const boss=G.boss, room=G.rooms[boss.room];
      boss.hp=boss.maxhp*.49;
      bossArenaCast(boss,'inferno',room);
      const firstAxis=boss.infernoVertical;
      const cast=G.bossCast;
      function openCell(area){
        for(let y=area.y+TILE/2;y<area.y+area.h;y+=TILE) for(let x=area.x+TILE/2;x<area.x+area.w;x+=TILE)
          if(!collide(P,x,y)&&Math.hypot(x-boss.x,y-boss.y)>34) return {x,y};
      }
      const safe=openCell(cast.safe);
      const red=cast.areas.map(openCell).find(Boolean);
      Object.assign(P,safe);
      updateBossArena(cast.duration+.02);
      const safeHp=P.hp;
      updateBossArena(.3);
      const nextAxis=boss.infernoVertical, second=G.bossCast.second;
      const next=G.bossCast.areas.map(openCell).find(Boolean);
      Object.assign(P,next);
      updateBossArena(G.bossCast.duration+.02);
      return {safeHp,hitHp:P.hp,second,changedAxis:firstAxis!==nextAxis,
        fireCells:cast.areas.reduce((n,a)=>n+a.w*a.h/(TILE*TILE),0),safeCells:cast.safe.w*cast.safe.h/(TILE*TILE),
        redHasOpenTile:!!red};
    });
    const fire=report.desktop.inferno;
    assert(fire.safeHp===12&&fire.hitHp<12&&fire.second&&fire.changedAxis&&fire.fireCells>fire.safeCells&&fire.redHasOpenTile);

    await bossFixture(page);
    report.desktop.frost=await page.evaluate(()=>{
      const {boss}=G;
      bossArenaCast(boss,'frost',G.rooms[boss.room]);
      P.rollT=.3; P.invuln=.3;
      updateBossArena(G.bossCast.duration+.02);
      const dodge={hp:P.hp,freeze:P.freezeT};
      P.rollT=0; P.invuln=0;
      bossArenaCast(boss,'frost',G.rooms[boss.room]);
      updateBossArena(G.bossCast.duration+.02);
      const freeze=P.freezeT;
      const start={x:P.x,y:P.y};
      P.skillCd=0; P.rollCd=0; P.fireCd=0;
      paused=false; tryRoll(); useSkill(); paused=true;
      const blocked=!(P.rollT||P.skillCd);
      const bullets=G.bullets.length;
      SETTINGS.autoFire=true;
      keys.KeyD=true; update(1/60); keys.KeyD=false;
      return {dodge,freeze,blocked,stationary:P.x===start.x&&P.y===start.y,noShots:bullets===G.bullets.length};
    });
    assert.deepEqual(report.desktop.frost.dodge,{hp:12,freeze:0});
    assert(report.desktop.frost.freeze>=.7&&report.desktop.frost.blocked&&report.desktop.frost.stationary&&report.desktop.frost.noShots);

    await bossFixture(page);
    report.desktop.summon=await page.evaluate(()=>{
      const boss=G.boss, room=G.rooms[boss.room];
      bossArenaCast(boss,'summon',room);
      updateBossArena(G.bossCast.duration+.02);
      const first=G.enemies.filter(e=>e.ritualOwner===boss);
      bossArenaCast(boss,'summon',room);
      updateBossArena(G.bossCast.duration+.02);
      const all=G.enemies.filter(e=>e.ritualOwner===boss);
      const legal=all.every(e=>e.active&&tileAt(e.x,e.y)===0);
      killEnemy(boss);
      updateBossArena(1/60);
      return {first:first.length,total:all.length,legal,cleared:all.every(e=>e.dead),castCleared:!G.bossCast};
    });
    assert(report.desktop.summon.first>=2&&report.desktop.summon.total<=5&&report.desktop.summon.legal
      &&report.desktop.summon.cleared&&report.desktop.summon.castCleared);

    await bossFixture(page);
    await page.evaluate(()=>{bossArenaCast(G.boss,'inferno',G.rooms[G.boss.room]);syncBossSpellHud();draw();});
    await page.screenshot({path:path.join(screenshots,'boss-fire-desktop.png')});
    assert.deepEqual(errors,[]);
    await page.close();

    for(const viewport of [{width:667,height:375},{width:844,height:390}]){
      const fixture=await open(browser,{viewport,deviceScaleFactor:2,isMobile:true,hasTouch:true});
      const m=fixture.page;
      assert(await m.locator('#btnFullLobby').isVisible());
      await m.locator('#btnStart').tap();
      assert.equal(await m.locator('#btnPauseT').count(),0);
      assert.equal(await m.locator('#btnFullTop').isVisible(),false);
      assert(await m.locator('#btnPause').isVisible());
      await m.locator('#btnPause').tap();
      assert(await m.locator('#pauseScr').isVisible());
      await m.locator('#btnSettings2').tap();
      assert(await m.locator('#btnSetFullscreen').isVisible());
      const fullscreen=await m.evaluate(()=>!!document.fullscreenElement);
      await m.locator('#btnSetFullscreen').tap();
      await m.waitForFunction(before=>!!document.fullscreenElement!==before,fullscreen,{timeout:3000});
      await m.locator('#btnSetBack').tap();
      await m.locator('#btnResume').tap();
      assert(await m.evaluate(()=>!paused));
      await bossFixture(m);
      await m.evaluate(()=>{
        bossArenaCast(G.boss,'frost',G.rooms[G.boss.room]);
        syncBossSpellHud(); draw();
      });
      const hud=await m.locator('#bossCastHud').boundingBox();
      const roll=await m.locator('#btnRoll').boundingBox();
      await m.evaluate(()=>showToast('护送灵体到出口房 · 清完 Boss 后继续探索'));
      const toast=await m.locator('#toast').boundingBox();
      assert(hud.x>=0&&hud.x+hud.width<=viewport.width&&hud.y+hud.height<roll.y);
      assert(hud.y+hud.height<toast.y&&toast.width<viewport.width*.4);
      const icon=await m.locator('#bossCastIcon').evaluate(img=>({pixels:img.naturalWidth,embedded:img.src.startsWith('data:image/png')}));
      assert(icon.pixels>0&&icon.embedded);
      await m.locator('#btnAuto').tap();
      assert.match(await m.locator('#btnAuto').innerText(),/自动攻击/);
      const touch=await m.context().newCDPSession(m);
      const stick=await m.locator('#stickL').boundingBox();
      const x0=Math.round(stick.x+stick.width/2), y0=Math.round(stick.y+stick.height/2);
      const before=await m.evaluate(()=>({x:P.x,y:P.y}));
      await m.evaluate(()=>{paused=false;});
      await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x0,y:y0}]});
      await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x0+38,y:y0}]});
      await m.waitForFunction(before=>Math.hypot(P.x-before.x,P.y-before.y)>4,before);
      await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await m.evaluate(()=>{
        G.bossCast=null; P.freezeT=0; P.rollCd=0;
        $('btnRoll').addEventListener('pointerdown',()=>{window.rollSeen=P.rollT>0;},{once:true});
      });
      await m.locator('#btnRoll').tap();
      assert(await m.evaluate(()=>window.rollSeen),JSON.stringify(await m.evaluate(()=>({paused,freeze:P.freezeT,roll:P.rollT,cd:P.rollCd,hp:P.hp}))));

      await m.evaluate(()=>{paused=true; bossArenaCast(G.boss,'frost',G.rooms[G.boss.room]);syncBossSpellHud();draw();});
      await m.screenshot({path:path.join(screenshots,'boss-mobile-'+viewport.width+'.png')});
      assert.deepEqual(fixture.errors,[]);
      report.mobile.push({viewport,label:await m.locator('#bossCastLabel').innerText(),icon,hud,roll,toast,move:true,touchRoll:true,attackMode:true,singlePause:true,fullscreenViaSettings:true});
      await m.close();
    }
  } finally {
    fs.writeFileSync(path.join(screenshots,'boss-results.json'),JSON.stringify(report,null,2)+'\n');
    await browser.close();
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
