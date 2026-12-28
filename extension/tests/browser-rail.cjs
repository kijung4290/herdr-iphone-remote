// 가짜 터미널과 가짜 PC 연결에서만 실행한다. 손잡이를 끌 때 PC 입력이 발생하는지도 확인한다.
const assert = require('node:assert/strict');
const { loadExtension, liveLog } = require('./harness.cjs');
const { fakeCore, fakeHost } = require('./fake-herdr.cjs');
const { webkit, chromium } = require(process.env.PLAYWRIGHT_PATH);

async function check(browser, url, width, height) {
  const page = await browser.newPage({
    viewport: { width, height }, serviceWorkers: 'block', hasTouch: true,
    isMobile: true, reducedMotion: 'reduce', deviceScaleFactor: 1
  });
  page.setDefaultTimeout(8000);
  const errors = [], actions = [];
  page.on('pageerror', e => errors.push(e.message));
  const tap = selector => page.locator(selector).tap();
  const box = selector => page.locator(selector).boundingBox();
  const menu = id => '#mainMenuTabs [data-tab=' + id + ']';
  const inView = async selector => {
    const b = await box(selector), v = page.viewportSize();
    assert.ok(b && b.y >= -1 && b.x >= -1 && b.y + b.height <= v.height + 1 &&
      b.x + b.width <= v.width + 1 && b.height >= 44 && b.width >= 44, selector + ' ' + JSON.stringify(b));
    return b;
  };
  // Chromium은 실제 브라우저 배율, WebKit은 확대와 이동으로 바뀌는 표시 영역을 재현한다.
  const zoom = async (scale, session) => {
    if (session) {
      await session.send('Emulation.setPageScaleFactor', { pageScaleFactor: scale });
    } else {
      await page.evaluate(s => {
        const v = visualViewport;
        const values = { scale: s, width: innerWidth / s, height: innerHeight / s,
          offsetLeft: (innerWidth - innerWidth / s) * 0.6, offsetTop: (innerHeight - innerHeight / s) * 0.4 };
        for (const [name, value] of Object.entries(values)) {
          if (s === 1) delete v[name];
          else Object.defineProperty(v, name, { configurable: true, value });
        }
        v.dispatchEvent(new Event('resize'));
        v.dispatchEvent(new Event('scroll'));
      }, scale);
    }
    await page.waitForFunction(s => Math.abs(visualViewport.scale - s) < 0.01, scale);
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  };
  const fixedSize = async selector => {
    if (width !== 390) return;
    const read = () => page.locator(selector).evaluate(el => {
      const r = el.getBoundingClientRect(), v = visualViewport;
      return [r.width, r.height, r.left - v.offsetLeft, r.top - v.offsetTop].map(n => n * v.scale);
    });
    const initial = await read();
    const session = browser.browserType() === chromium ? await page.context().newCDPSession(page) : null;
    for (const scale of [1.75, 2, 3, 1]) {
      await zoom(scale, session);
      const current = await read();
      assert.ok(current.every((n, i) => Math.abs(n - initial[i]) < 1),
        selector + ' ' + scale + '배 표시 크기와 위치 ' + initial + ' → ' + current);
    }
    if (session) await session.detach();
  };
  const dragUp = async selector => {
    const b = await inView(selector);
    const x = Math.round(b.x + 20), y = Math.round(b.y + 20);
    if (browser.browserType() === chromium) {
      const session = await page.context().newCDPSession(page);
      const scale = width === 390 ? 2 : 1;
      if (scale > 1) await zoom(scale, session);
      const touch = (type, points) => session.send('Input.dispatchTouchEvent', {
        type, touchPoints: points.map(p => ({ x: p.x / scale, y: p.y / scale }))
      });
      await touch('touchStart', [{ x, y }]);
      await touch('touchMove', [{ x: x + 20, y: y - 60 }]);
      await touch('touchMove', [{ x: x + 40, y: y - 112 }]);
      await touch('touchEnd', []);
      if (scale > 1) await zoom(1, session);
      await session.detach();
    } else {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 40, y - 112, { steps: 6 });
      await page.mouse.up();
    }
    const moved = await inView(selector);
    assert.ok(Math.abs(b.y - moved.y - 112) < 3, '손잡이를 끈 만큼 이동 ' + selector + ' ' + (b.y - moved.y));
  };
  await page.route('**/api/action', r => {
    actions.push(r.request().postDataJSON());
    return r.fulfill({ json: { ok: true } });
  });
  await page.route('**/api/screenshot?*', r => r.fulfill({
    contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"/>'
  }));
  try {
    await page.goto(url);
    await page.waitForFunction(() => window.AgentWorkspaceUI?.hasTarget);
    // 브라우저의 전체화면 기능이 없어도 모든 조작을 할 수 있어야 한다.
    await page.evaluate(() => {
      document.documentElement.requestFullscreen = document.documentElement.webkitRequestFullscreen = null;
      document.getElementById('live').requestFullscreen = null;
    });
    assert.ok(await page.locator('#toolsPanel').isHidden());
    const main = await inView('#viewerWrap');
    const tabs = ['agent', 'cmd', 'key', 'send', 'pc'];
    for (const id of tabs) assert.ok((await inView(menu(id))).x > main.x + main.width);
    const start = await box(menu('cmd'));
    await tap(menu('cmd'));
    assert.ok(Math.abs(start.y - (await box(menu('cmd'))).y) < 2, '선택한 메뉴 위치 고정');
    const viewer = await inView('#viewerWrap'), tools = await inView('#toolsPanel');
    assert.ok(viewer.y + viewer.height < tools.y && tools.y + tools.height < (await box('#dock')).y);
    assert.ok(await page.locator('#savedTools').isVisible());
    await page.locator('#savedTools .cmd-btn').filter({ hasText: '/status' }).tap();
    await page.waitForFunction(() => document.getElementById('toast').textContent.includes('status'));
    await tap('#cmdSwitch [data-v=copy]');
    assert.ok(await page.locator('#copyTools').isVisible());
    const scroll = await page.locator('#toolsPanel').evaluate(el => { el.scrollTop = el.scrollHeight; return el.scrollTop; });
    assert.equal(await page.evaluate(() => window.scrollY), 0);
    assert.deepEqual(await box('#viewerWrap'), viewer);
    await tap(menu('cmd'));
    assert.ok(await page.locator('#toolsPanel').isHidden());
    await tap(menu('cmd'));
    assert.equal(await page.locator('#toolsPanel').evaluate(el => el.scrollTop), scroll);
    await tap('#screenSeg [data-v=mon1]');
    await page.waitForFunction(() => document.getElementById('screenImg').naturalWidth > 0);
    await inView('#viewerWrap');
    await inView('#screenToolbar .icon-btn');
    await page.setViewportSize({ width: 844, height: 390 });
    await page.locator('#toolsPanel #mainMenuTabs').waitFor();
    assert.ok(await page.locator('#savedTools').isVisible());
    await page.setViewportSize({ width, height });
    await page.locator('#phoneRail #mainMenuTabs').waitFor();
    assert.equal(await page.locator('#mainMenuTabs').count(), 1);
    assert.ok(await page.locator('#copyTools').isVisible());
    await tap('#phoneClose');
    await tap('#screenSeg [data-v=text]');
    await tap('#screenToolbar .icon-btn');
    await fixedSize('#fsPanel');
    await dragUp('#fsMove');
    await tap('#fsMove');
    await tap('#fsCompose');
    await inView('#promptInput');
    await page.fill('#promptInput', '그대로 보관');
    await tap('#fsHide');
    await fixedSize('#fsReveal');
    await inView('#fsReveal');
    await tap('#fsReveal');
    assert.equal(await page.inputValue('#promptInput'), '그대로 보관');
    await tap('#sendBtn');
    await page.waitForFunction(() => !document.getElementById('promptInput').value);
    await tap('#fsScreenSeg [data-v=mon1]');
    if (await page.locator('#dockKeys').isHidden()) await tap('#quickKeysToggle');
    await fixedSize('#fsPanel');
    for (const key of ['wheelUp', 'wheelDown']) {
      const response = page.waitForResponse('**/api/action');
      await tap('#dockKeys [data-key=' + key + ']');
      await response;
    }
    await tap('#quickKeysToggle');
    await tap('#fsDragBtn');
    assert.equal(await page.locator('#fsDragBtn').getAttribute('aria-pressed'), 'true');
    await page.fill('#promptInput', '창 입력');
    await tap('#sendBtn');
    await page.waitForFunction(() => !document.getElementById('promptInput').value);
    await tap('#fsScreenSeg [data-v=text]');
    await page.fill('#promptInput', '미완성');
    await tap('#fsBar .close');
    assert.equal(await page.inputValue('#promptInput'), '미완성');
    assert.equal(await page.locator('#dock').count(), 1);
    assert.deepEqual(actions.map(a => [a.action, a.text ?? a.dir]), [
      ['sendPrompt', '/status'], ['sendPrompt', '그대로 보관'],
      ['mouseWheel', 'up'], ['mouseWheel', 'down'], ['typePcWindow', '창 입력']
    ]);

    await tap('#liveOpenBtn');
    await page.waitForFunction(() => document.getElementById('liveCanvas').width === 200);
    const normal = await box('#liveStage');
    await tap('#liveFull');
    await fixedSize('#liveTools');
    assert.ok((await box('#liveStage')).height > normal.height);
    liveLog.length = 0;
    await dragUp('#liveMove');
    await tap('#liveMore');
    await fixedSize('#liveTools');
    await inView('#liveKeyGroup0 [data-mod=ShiftLeft]');
    await tap('#liveKeyGroup0 [data-mod=ShiftLeft]');
    await tap('#liveHide');
    await fixedSize('#liveReveal');
    await tap('#liveReveal');
    await tap('#liveMore');
    assert.equal(await page.locator('#liveKeyGroup0 [data-mod=ShiftLeft]').getAttribute('aria-pressed'), 'false');
    await page.setViewportSize({ width: 568, height: 320 });
    await inView('#liveTools');
    await tap('#liveType');
    await inView('#liveTypeDone');
    await tap('#liveTypeDone');
    await tap('#liveFull');
    assert.ok(await page.locator('#liveMove').isHidden());
    assert.deepEqual(liveLog.filter(s => /^[mkbtw] /.test(s)), [], '조작창 이동 중 PC 입력 발생');
    await tap('#liveExit');
    assert.equal(await page.inputValue('#promptInput'), '미완성');
    assert.deepEqual(errors, []);
    console.log(browser.browserType().name(), width, height, '오른쪽 메뉴와 전체화면 통과');
  } finally { await page.close(); }
}

(async () => {
  const core = fakeCore();
  core.record({ labels: { where: '시험 / 첫 작업' } });
  const host = fakeHost(core);
  const app = await loadExtension(undefined, undefined, host.api);
  try {
    for (const engine of [webkit, chromium]) {
      const browser = await engine.launch({ executablePath: engine === chromium ? process.env.CHROMIUM_PATH : undefined });
      try {
        for (const [w, h] of [[320, 568], [390, 844], [430, 932]]) await check(browser, app.url, w, h);
      } finally { await browser.close(); }
    }
  } finally { host.stop(); await app.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
