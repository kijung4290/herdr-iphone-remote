// 실제 PC로 키가 가지 않도록 가짜 Herdr와 직접 조작 일꾼만 연결한다.
const assert = require('node:assert/strict');
const { loadExtension, liveLog } = require('./harness.cjs');
const { fakeCore, fakeHost } = require('./fake-herdr.cjs');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_PATH);

async function check(browser, url, width, height) {
  const label = browser.browserType().name() + ' ' + width + '×' + height;
  // 이 시험은 page.route로 응답을 바꾼다. 서비스 워커 복구는 browser-offline에서 따로 검증한다.
  const page = await browser.newPage({
    serviceWorkers: 'block',
    viewport: { width, height }, colorScheme: width === 320 ? 'dark' : 'light',
    isMobile: true, hasTouch: true, deviceScaleFactor: 1, reducedMotion: 'reduce'
  });
  page.setDefaultTimeout(6500);
  const errors = [], sent = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/action', route => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true } });
  });
  const tap = selector => page.locator(selector).tap();
  const opened = () => page.waitForFunction(() => window.AgentWorkspaceUI?.hasTarget && typeof renderQuickKeys === 'function');
  const quick = id => '#dockKeys [data-key=' + id + ']';
  const order = () => page.locator('#dockKeys button').evaluateAll(nodes => nodes.map(b => b.dataset.key));
  const assertFit = async selector => {
    const failures = await page.locator(selector).evaluateAll(nodes => nodes.filter(b => {
      const r = b.getBoundingClientRect();
      return r.width < 43.9 || r.height < 43.9 || r.left < -1 || r.right > innerWidth + 1 ||
        b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1;
    }).map(b => b.textContent));
    assert.deepEqual(failures, [], label + ' ' + selector);
  };
  const press = async (id, action, key) => {
    const n = sent.length;
    const response = page.waitForResponse('**/api/action');
    await tap(quick(id));
    await response;
    assert.equal(sent.length, n + 1);
    assert.deepEqual([sent[n].action, sent[n].key], [action, key]);
    assert.equal(!!sent[n].terminalId, action === 'key');
  };
  try {
    await page.goto(url);
    await opened();
    await tap('#quickKeysToggle');
    assert.equal((await order()).length, 10);
    await assertFit('#dockKeys button');
    await press('up', 'key', 'up');
    await tap('#targetSeg [data-v=pc]');
    await assertFit('#dockKeys button');
    assert.equal(await page.locator('#pane-key > section').first().getAttribute('id'), 'pcPad');
    await press('up', 'pcKey', '{UP}');
    await press('backspace', 'pcKey', '{BACKSPACE}');
    const pcKeys = await order();
    await tap('#targetSeg [data-v=term]');
    await tap('#mainMenuTabs [data-tab=key]');
    assert.equal(await page.locator('#pane-key > section').first().getAttribute('id'), 'termPad');
    await assertFit('#pane-key .key');
    await tap('#editTermKeys');
    await assertFit('#keySelection button');
    await tap('#keyClear');
    assert.ok(await page.locator('#keySave').isDisabled());
    for (const id of ['backspace', 'end', 'home', 'delete']) await tap('#keySelection [data-key=' + id + ']');
    await tap('#keySave');
    assert.equal(sent.length, 3, '편집 중 키 전송');
    const edited = ['backspace', 'end', 'home', 'delete'];
    assert.deepEqual(await order(), edited);
    await page.reload();
    await opened();
    assert.deepEqual(await order(), edited);
    await press('backspace', 'key', 'backspace');
    await tap('#targetSeg [data-v=pc]');
    assert.deepEqual(await order(), pcKeys);
    await tap('#mainMenuTabs [data-tab=key]');
    await tap('#editPcKeys');
    await tap('#keyClear');
    await tap('#keyCancel');
    assert.deepEqual(await order(), pcKeys);
    assert.equal(sent.length, 4);
    await tap('#targetSeg [data-v=term]');
    await tap('#editTermKeys');
    await tap('#keyReset');
    await tap('#keySelection [data-key=delete]');
    assert.equal(await page.locator('#keySelection [aria-pressed=true]').count(), 10);
    await tap('#keySave');
    assert.equal(sent.length, 4);
    // 직접 조작은 키 묶음을 바꿀 때 아무 키도 보내지 않아야 한다.
    await tap('#liveOpenBtn');
    await page.waitForFunction(() => document.getElementById('liveCanvas').width === 200);
    assert.ok(await page.locator('#liveMainBar').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await tap('#liveMore');
    liveLog.length = 0;
    for (let i = 0; i < 5; i++) {
      await tap('#liveKeyNav button:nth-child(' + (i + 1) + ')');
      await page.waitForFunction(n => Math.abs(document.getElementById('liveKeyGroup' + n).getBoundingClientRect().left -
        document.getElementById('liveKeyPages').getBoundingClientRect().left) < 2, i);
      await assertFit('#liveKeyGroup' + i + ' button');
    }
    await page.locator('#liveKeyGroup4').getByRole('button', { name: 'F12', exact: true }).tap();
    for (let i = 0; i < 100 && !liveLog.includes('k 123 0 0'); i++) await page.waitForTimeout(20);
    assert.deepEqual(liveLog.filter(l => l.startsWith('k ')), ['k 123 0 1', 'k 123 0 0']);
    await tap('#liveExit');
    assert.deepEqual(errors, []);
    console.log(label + ' 통과');
  } finally { await page.close(); }
}

(async () => {
  const core = fakeCore();
  core.record({ labels: { where: '개발 / 홈페이지 수정' } });
  const host = fakeHost(core);
  const app = await loadExtension(undefined, undefined, host.api);
  try {
    for (const engine of [webkit, chromium]) {
      const browser = await engine.launch({ executablePath: engine === chromium ? process.env.CHROMIUM_PATH : undefined });
      try {
        for (const [w, h] of [[320, 568], [390, 844], [844, 390]]) await check(browser, app.url, w, h);
      } finally { await browser.close(); }
    }
  } finally { host.stop(); await app.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
