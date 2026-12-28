// 테스트 서버가 사라진 경우와 권한을 거절한 경우를 구별한다. 실제 Tailscale은 건드리지 않는다.
const assert = require('node:assert/strict');
const { loadExtension } = require('./harness.cjs');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_PATH);

async function check(engine) {
  const app = await loadExtension();
  const server = app.server(), normal = server.listeners('request')[0];
  let state = 'ready', checks = 0;
  server.removeListener('request', normal);
  server.on('request', (req, res) => {
    if (state !== 'ready' && (req.url === '/' || req.url === '/api/health')) {
      if (req.url === '/api/health') checks++;
      res.writeHead(state === 'denied' ? 403 : 502, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
      res.end('test');
      return;
    }
    normal(req, res);
  });
  let browser;
  try {
    browser = await engine.launch({ executablePath: engine === chromium ? process.env.CHROMIUM_PATH : undefined });
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.setDefaultTimeout(14000);
    await page.goto(app.url);
    await page.waitForFunction(() => navigator.serviceWorker?.controller);
    state = 'offline';
    const waiting = await page.reload();
    assert.equal(waiting.status(), 503);
    await page.locator('#check').waitFor();
    await page.waitForFunction(() => document.querySelector('#status').textContent.includes('5초'));
    assert.ok(checks > 0);
    assert.equal(await page.locator('#promptInput').count(), 0);
    state = 'ready';
    await page.locator('#liveOpenBtn').waitFor();
    state = 'denied';
    assert.equal((await page.reload()).status(), 403);
    assert.equal(await page.locator('#check').count(), 0);
    console.log(engine.name(), 'HTTPS 일시 장애 대기, 자동 복귀, 권한 거절 통과');
  } finally { if (browser) await browser.close(); await app.close(); }
}
(async () => {
  for (const engine of [chromium, webkit]) await check(engine);
})().catch(e => { console.error(e); process.exitCode = 1; });
