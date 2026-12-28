// 설정 변경과 순서 편집은 가짜 Herdr에서만 실행한다. 전송이 발생하면 요청을 가로챈다.
const assert = require('node:assert/strict');
const { loadExtension } = require('./harness.cjs');
const { fakeCore, fakeHost } = require('./fake-herdr.cjs');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_PATH);

async function check(browser, url, width, height) {
  const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width, height },
    isMobile: true, hasTouch: true, reducedMotion: 'reduce', deviceScaleFactor: 1 });
  page.setDefaultTimeout(8000);
  const errors = [], actions = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/api/action', route => {
    actions.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true } });
  });
  const tap = s => page.locator(s).tap();
  const box = s => page.locator(s).boundingBox();
  const tab = name => '#mainMenuTabs [data-tab=' + name + ']';
  const choice = (name, value) => tap('#' + name + ' [data-v=' + value + ']');
  const quickOrder = () => page.locator('#dockKeys button').evaluateAll(nodes => nodes.map(b => b.dataset.key));
  const tabOrder = () => page.locator('#mainMenuTabs button:visible').evaluateAll(nodes => nodes.map(b => b.dataset.tab));
  const open = async () => {
    await page.reload();
    await page.waitForFunction(() => window.AgentWorkspaceUI?.hasTarget);
  };
  const fits = async () => {
    const result = await page.evaluate(() => {
      const rect = id => document.querySelector(id).getBoundingClientRect();
      const tabs = rect('#mainMenuTabs'), dock = rect('#dock'), view = rect('#viewerWrap');
      const allVisible = [...document.querySelectorAll('#mainMenuTabs button:not([hidden])')].every(b => {
        const r = b.getBoundingClientRect();
        return r.width >= 44 && r.height >= 44 && r.left >= tabs.left - 1 && r.right <= tabs.right + 1 &&
          r.top >= tabs.top - 1 && r.bottom <= tabs.bottom + 1;
      });
      return { allVisible, noOverflow: document.documentElement.scrollWidth <= innerWidth + 1,
        noOverlap: tabs.bottom <= dock.top + 1 && view.bottom <= dock.top + 1 && view.height > 40 };
    });
    assert.deepEqual(result, { allVisible: true, noOverflow: true, noOverlap: true });
  };
  const drag = async (from, to) => {
    const a = await box('#orderList li:nth-child(' + from + ') .order-grip');
    const b = await box('#orderList li:nth-child(' + to + ') .order-grip');
    const x = a.x + 20, y = a.y + 20, dest = b.y + 20;
    if (browser.browserType() === chromium) {
      const cdp = await page.context().newCDPSession(page);
      for (const [type, point] of [['touchStart', y], ['touchMove', dest], ['touchEnd', null]]) {
        await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: point === null ? [] : [{ x, y: point }] });
      }
      await cdp.detach();
    } else {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, dest, { steps: 5 });
      await page.mouse.up();
    }
  };
  try {
    await page.goto(url);
    await page.evaluate(() => {
      localStorage.setItem('remote.keyLayout.v1.term', JSON.stringify(['esc', 'tab', 'enter']));
      localStorage.setItem('remote.layout.v1', '{"tabSide":"bad","order":["agent","agent","bad"],"hidden":["settings"]}');
    });
    await open();
    assert.deepEqual(await quickOrder(), ['esc', 'tab', 'enter']);
    const original = ['agent', 'cmd', 'key', 'send', 'pc', 'settings'];
    assert.deepEqual(await tabOrder(), original);
    await tap(tab('settings'));
    await fits();
    await choice('tabSide', 'left');
    assert.ok((await box('#phoneRail')).x < (await box('#viewerWrap')).x);
    await fits();
    await tap('#tabEdit');
    await tap('#orderList li:first-child [data-step="1"]');
    await tap('#orderCancel');
    assert.deepEqual(await tabOrder(), original);
    await tap('#tabEdit');
    await drag(1, 3);
    await tap('#orderList li:nth-child(4) [aria-pressed]');
    await tap('#orderSave');
    const custom = ['cmd', 'key', 'agent', 'pc', 'settings'];
    assert.deepEqual(await tabOrder(), custom);
    await choice('tabSide', 'bottom');
    await fits();
    assert.ok((await box('#mainMenuTabs')).y > (await box('#viewerWrap')).y);
    await choice('toggleSide', 'right');
    await choice('keySide', 'below');
    await choice('keyRows', 'single');
    await tap('#prefTermKeys');
    await tap('#keySelection [data-key=wheelUp]');
    await tap('#keySelection [data-key=wheelDown]');
    await tap('#keyReorder');
    await tap('#orderList li:nth-child(4) [data-step="-1"]');
    await tap('#orderSave');
    await tap('#keySave');
    const edited = ['esc', 'tab', 'wheelUp', 'enter', 'wheelDown'];
    assert.deepEqual(await quickOrder(), edited);
    await tap('#prefPcKeys');
    await tap('#keyClear');
    await tap('#keyCancel');
    await open();
    assert.deepEqual(await quickOrder(), edited);
    assert.deepEqual(await tabOrder(), custom);
    assert.ok((await box('#mainMenuTabs')).y > (await box('#viewerWrap')).y);
    await tap('#quickKeysToggle');
    assert.ok((await box('#dockKeys')).y > (await box('#promptInput')).y);
    assert.ok((await box('#quickKeysToggle')).x > (await box('#promptInput')).x);
    await choice('targetSeg', 'pc');
    assert.equal(await page.locator('#dockKeys button').count(), 10);
    assert.ok(await page.locator('#dockKeys').evaluate(b => b.scrollWidth > b.clientWidth && b.clientHeight <= 50));
    await choice('targetSeg', 'term');
    assert.deepEqual(actions, []);
    for (const id of ['wheelUp', 'wheelDown']) {
      const response = page.waitForResponse('**/api/action');
      await tap('#dockKeys [data-key=' + id + ']');
      await response;
    }
    assert.deepEqual(actions.map(a => [a.action, a.dir]), [['mouseWheel', 'up'], ['mouseWheel', 'down']]);
    await tap('#quickKeysToggle');
    await tap('#screenToolbar .icon-btn');
    await tap('#fsCompose');
    await tap('#quickKeysToggle');
    assert.ok((await box('#dockKeys')).y > (await box('#promptInput')).y);
    await tap('#fsBar .close');
    await tap('#quickKeysToggle');
    await tap(tab('settings'));
    await page.setViewportSize({ width: 844, height: 390 });
    await page.locator('#prefWide').waitFor();
    await choice('toolSide', 'left');
    assert.ok((await box('#toolsPanel')).x < (await box('#viewerWrap')).x);
    await page.setViewportSize({ width, height });
    await page.locator('#prefPhone').waitFor();
    assert.ok((await box('#mainMenuTabs')).y > (await box('#viewerWrap')).y);
    page.once('dialog', dialog => dialog.accept());
    await tap('#prefReset');
    await open();
    assert.deepEqual(await tabOrder(), original);
    assert.ok((await box('#phoneRail')).x > (await box('#viewerWrap')).x);
    assert.deepEqual(await quickOrder(), edited);
    assert.equal(actions.length, 2);
    assert.deepEqual(errors, []);
    console.log(browser.browserType().name(), width, '설정, 복원, 드래그, 빠른 키 통과');
  } finally { await page.close(); }
}

(async () => {
  const core = fakeCore();
  core.record({ labels: { where: '시험 / 설정' } });
  const host = fakeHost(core), app = await loadExtension(undefined, undefined, host.api);
  try {
    for (const engine of [webkit, chromium]) {
      const browser = await engine.launch({ executablePath: engine === chromium ? process.env.CHROMIUM_PATH : undefined });
      try {
        for (const [width, height] of [[320, 568], [390, 844]]) await check(browser, app.url, width, height);
      } finally { await browser.close(); }
    }
  } finally { host.stop(); await app.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
