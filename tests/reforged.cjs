const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const root = path.resolve(__dirname, '..');
async function testReforged() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
    args: ['--no-sandbox']
  });
  try {
    for (const viewport of [{width:1280,height:760},{width:844,height:390}]) {
      const page = await browser.newPage({viewport, hasTouch:viewport.width<1000});
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.addInitScript(()=>{
        requestAnimationFrame=()=>0;
        let seed=721;
        Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
      });
      await page.goto(pathToFileURL(path.join(root,'index.html')).href);
      await page.locator('#btnStart').evaluate(el=>el.click());
      await page.evaluate(()=>{
        muted=true;
        META.bank=100;updateHUD();
        P.hp=2; P.energy=3;
        G.pickups=['heart','energy','coin'].map(kind=>({kind,x:P.x+16,y:P.y,amount:5,t:0}));
        updatePrompt();
      });
      assert.match(await page.locator('#floorNum').innerText(),/第 1 \/ 10 层/);
      assert.equal(await page.locator('#coinNum').innerText(),'100');
      assert.equal(await page.locator('#nearbyRows button').count(),2);
      await page.getByRole('button',{name:'治疗药水 ×1'}).click();
      assert.equal(await page.evaluate(()=>P.hp),3);
      assert.equal(await page.evaluate(()=>G.pickups.some(p=>p.kind==='energy')),true);
      assert.equal(await page.evaluate(()=>G.pickups.some(p=>p.kind==='heart')),false);
      await page.evaluate(()=>update(1/60));
      assert.equal(await page.locator('#coinNum').innerText(),'105');
      await page.locator('#mapToggle').click();
      assert.equal(await page.locator('#fieldMap').isVisible(),true);
      assert.equal(await page.evaluate(()=>paused),true);
      await page.locator('#fieldMapClose').click();
      assert.equal(await page.evaluate(()=>paused),false);

      await page.evaluate(()=>openWeaponShop());
      assert.match(await page.locator('#weaponCompareBase').innerText(),/持续估算/);
      assert.ok(await page.locator('.weapon-shop-card:is(.is-upgrade,.is-tradeoff)').count()>0);
      await page.locator('#weaponShopGrid [data-weapon="铁卫长剑"]').click();
      assert.equal(await page.locator('#weaponShopBalance').innerText(),'93 金币');
      assert.equal(await page.evaluate(()=>P.weapon.name),'铁卫长剑');
      await page.locator('#weaponShopClose').click();
      assert.equal(await page.locator('#coinNum').innerText(),'93');

      await page.evaluate(()=>{G.floor=6;offerSkill();});
      await page.getByRole('button',{name:/连锁 · 0 → 1 级/}).click();
      assert.equal(await page.evaluate(()=>CHECKPOINT.pathRanks.chain),1);
      await page.evaluate(()=>{G.pathRanks.chain=0;startFromCheckpoint();});
      assert.equal(await page.evaluate(()=>G.pathRanks.chain),1);
      await page.evaluate(()=>{
        G.floor=10; genFloor();
        endGame(true);
      });
      assert.match(await page.locator('#btnEndEndless').innerText(),/携当前武器/);
      await page.locator('#btnEndEndless').click();
      assert.deepEqual(await page.evaluate(()=>({
        mode:G.td, carried:G.carried, weapon:P.weapon.name, backup:P.backup.name, record:tdRecordKey(), wave:G.wave
      })),{mode:true,carried:true,weapon:'铁卫长剑',backup:'破旧短弩',record:'tdCarryBest',wave:0});
      await page.locator('#btnEndEndless').evaluate(el=>el.click());
      assert.equal(await page.evaluate(()=>G.carried),true);
      assert.equal(await page.evaluate(()=>TavernSave.key),'dark-tavern-reforged-save');
      assert.deepEqual(errors,[]);
      console.log('Reforged '+viewport.width+'×'+viewport.height+' passed');
      await page.close();
    }
  }finally{ await browser.close(); }
}
testReforged().catch(err=>{console.error(err);process.exitCode=1;});
