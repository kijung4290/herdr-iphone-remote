// 실제 기기를 조작하지 않고 아이폰 WebKit에서 연결 지연, 중복 전송, 화면 복귀를 확인한다.
const assert = require('node:assert/strict');
const { loadExtension } = require('./harness.cjs');
const { fakeCore, fakeHost } = require('./fake-herdr.cjs');

(async () => {
  const { webkit, devices } = require(process.env.PLAYWRIGHT_PATH);
  const core = fakeCore();
  core.record();
  core.record();
  const host = fakeHost(core);
  const app = await loadExtension(undefined, undefined, host.api);
  let browser;
  try {
    browser = await webkit.launch();
    // 이 시험은 page.route로 응답을 바꾼다. 서비스 워커 복구는 browser-offline에서 따로 검증한다.
    const page = await browser.newPage({ serviceWorkers: 'block', ...devices['iPhone 13'] });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      window.sockets = [];
      window.WebSocket = class {
        constructor() { sockets.push(this); this.readyState = 0; }
        send() {}
        close() { this.readyState = 3; }
      };
    });
    await page.goto(app.url);
    await page.waitForFunction(() => window.AgentWorkspaceUI?.hasTarget);
    const first = 'terminal-h-t1', second = 'terminal-h-t2';
    let release;
    const hold = new Promise(r => { release = r; });
    let markPending;
    const pending = new Promise(r => { markPending = r; });
    await page.route('**/api/workspace', async route => {
      if (route.request().postDataJSON().id === second) { markPending(); await hold; }
      await route.continue();
    });
    await page.evaluate(id => { AgentWorkspaceUI.selectTerminal(id); }, second);
    await Promise.race([pending, page.waitForTimeout(4000).then(() => assert.fail('두 번째 작업 선택 시간 초과'))]);
    await page.evaluate(id => AgentWorkspaceUI.selectTerminal(id), first);
    const response = page.waitForResponse(r => r.url().endsWith('/api/workspace'));
    release();
    await response;
    await page.waitForTimeout(100);
    assert.equal(await page.evaluate(() => AgentWorkspaceUI.selectedTerminalId), first);
    await page.route('**/api/action', async route => {
      await page.waitForTimeout(200);
      await route.continue();
    });
    await page.locator('#promptInput').fill('지연된 입력');
    await page.evaluate(() => { submitInput(); submitInput(); });
    await page.locator('#promptInput').fill('다음 초안');
    await page.waitForFunction(() => !document.getElementById('sendBtn').disabled);
    const sent = () => core.calls.filter(([m]) => m === 'terminal.send').map(([, p]) => p);
    assert.deepEqual(sent(), [{ terminal: 't1', text: '지연된 입력' }]);
    assert.equal(await page.locator('#promptInput').inputValue(), '다음 초안');
    core.terminals.delete('t1');
    core.event('finished', 't1', {});
    await page.evaluate(async () => { await loadState(); await submitInput(); });
    assert.equal(await page.evaluate(() => AgentWorkspaceUI.hasTarget), false);
    assert.equal(sent().length, 1);
    assert.equal(await page.locator('#promptInput').inputValue(), '다음 초안');

    await page.evaluate(() => {
      window.openLiveControl();
      const now = Date.now();
      Date.now = () => now + 20000;
    });
    await page.waitForFunction(() => sockets.length === 2, null, { timeout: 5000 });
    await page.evaluate(() => {
      sockets[0].onclose({ code: 1006 });
      sockets[1].onclose({ code: 4001 });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(650);
    assert.equal(await page.evaluate(() => sockets.length), 2);
    await page.evaluate(() => { window.closeLiveControl(); window.openLiveControl(); });
    assert.equal(await page.evaluate(() => sockets.length), 3);
    assert.deepEqual(errors, []);
    console.log('아이폰 WebKit 지연·중복 입력·재접속 시험 통과');
  } finally {
    if (browser) await browser.close();
    host.stop();
    await app.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
