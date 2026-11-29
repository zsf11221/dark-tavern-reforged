const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const url = pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
const userAgent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 MicroMessenger/8.0.55';
const sizes = [
  { width: 320, height: 560 },
  { width: 390, height: 680 },
  { width: 667, height: 260 },
  { width: 844, height: 320 },
];

async function assertInside(page, selector) {
  const box = await page.locator(selector).boundingBox();
  const { width, height } = page.viewportSize();
  assert.ok(box && box.x >= 0 && box.y >= 0 &&
    box.x + box.width <= width && box.y + box.height <= height,
  selector + ' should fit the viewport');
}

async function assertSeparate(page, first, second) {
  const [a, b] = await Promise.all([first, second].map(selector => page.locator(selector).boundingBox()));
  assert.ok(a && b && (a.x + a.width <= b.x || b.x + b.width <= a.x ||
    a.y + a.height <= b.y || b.y + b.height <= a.y), first + ' overlaps ' + second);
}

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
    args: ['--no-sandbox']
  });
  try {
    for (const viewport of sizes) {
      const page = await browser.newPage({ viewport, userAgent, hasTouch: true, isMobile: true });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(url);
      assert.equal(await page.locator('#btnFullLobby').isVisible(), false);
      if (viewport.width < viewport.height) {
        await assertInside(page, '#rotateTip');
        await assertInside(page, '#btnRotateHide');
        await page.locator('#btnRotateHide').tap();
      }
      await page.locator('#btnEndless').tap();
      assert.equal(await page.evaluate(() => document.fullscreenElement), null);
      assert.equal(await page.locator('#btnTDSlot').isVisible(), false);
      await assertInside(page, '#tdBar');
      for (const selector of ['#btnTDMore', '#btnTDBuild', '#btnTDNext']) {
        await assertInside(page, selector);
        assert.ok((await page.locator(selector).boundingBox()).height >= 44);
      }
      for (const stick of ['#stickL', '#stickR']) {
        for (const control of ['#tdBar', '#btnRoll', '#btnSwap', '#btnSkill']) {
          await assertSeparate(page, stick, control);
        }
      }
      await page.locator('#btnTDMore').tap();
      assert.equal(await page.locator('#btnTDQuit').isVisible(), true);
      await page.locator('#btnTDSlot').tap();
      assert.equal(await page.locator('#tdPanel').isVisible(), true);
      assert.equal(await page.locator('#btnTDMore').getAttribute('aria-expanded'), 'false');
      await page.locator('#btnTDPanelClose').tap();
      await page.locator('#btnTDNext').tap();
      assert.equal(await page.evaluate(() => G.wave), 1);
      await page.evaluate(() => tdShowSummary(28));
      await assertInside(page, '#tdSummary');
      assert.equal(await page.locator('#tdSummary .ts-details').isVisible(), false);
      assert.match(await page.locator('#tdSummary').innerText(), /28/);
      assert.deepEqual(errors, []);
      console.log(`WeChat viewport ${viewport.width} × ${viewport.height} passed`);
      await page.close();
    }
    const page = await browser.newPage();
    await page.goto(url);
    const save = await page.evaluate(() => {
      const webStorage = TavernSave.storage() === localStorage;
      const values = new Map();
      window.wx = {
        getStorageSync: name => values.get(name) ?? '',
        setStorageSync: (name, value) => values.set(name, value),
      };
      const empty = TavernSave.storage().getItem(TavernSave.key);
      TavernSave.replace(JSON.stringify({ meta: { bank: 23 } }));
      TavernSave.replace(JSON.stringify({ meta: { bank: 50 } }));
      const restored = TavernSave.restore().meta.bank;
      const exported = JSON.parse(TavernSave.exportText()).data.meta.bank;
      return { webStorage, empty, restored, exported };
    });
    assert.deepEqual(save, { webStorage: true, empty: null, restored: 23, exported: 23 });
    console.log('Browser storage and mocked WeChat storage passed');
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
