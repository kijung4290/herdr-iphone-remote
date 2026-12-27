// 휴대폰 화면에서 Herdr 터미널 목록·글자 보기·입력 확인 (가짜 Herdr 사용). 실행 방법은 browser-smoke.cjs와 같다.
const assert = require('node:assert/strict');
const path = require('path');
const { loadExtension } = require('./harness.cjs');
(async () => {
  const { chromium } = require(process.env.PLAYWRIGHT_PATH);
  const calls = [];
  const app = await loadExtension(undefined, async args => {
    calls.push(args);
    if (args[0] === 'ls') return { terminals: [
      { address: 't1', agent: 'claude-code', cwd: 'C:\\work\\homepage', state: 'live', status: 'blocked' },
      { address: 't2', agent: 'powershell.exe', cwd: 'C:\\work', state: 'live' }] };
    if (args[0] === 'get') return { title: args[1] === 't1' ? '홈페이지 수정' : '', cols: 84, pid: 1, foreground: { name: 'claude.exe' } };
    if (args[0] === 'read') return { text: '● 화면 확인을 마쳤습니다.\n\n> ' };
    return {};
  });
  let browser;
  try {
    app.vscode.window.createTerminal({ name: 'cmd' });
    browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(app.url);
    await page.waitForFunction(() => document.querySelectorAll('.ws-loose').length === 3);
    await page.evaluate(() => setMenuTab('agent'));
    await page.locator('.ws-task-main').filter({ hasText: '홈페이지 수정' }).click();
    await page.waitForFunction(() => document.getElementById('termText').textContent.includes('화면 확인을 마쳤습니다'));
    await page.locator('#promptInput').fill('이어서 진행해 주세요');
    await page.getByRole('button', { name: '보내기', exact: true }).click();
    await page.waitForFunction(() => !document.getElementById('promptInput').value);
    assert.ok(calls.some(c => c.join('|') === 'send|--json|t1|--|이어서 진행해 주세요'));
    assert.equal(app.vscode.window.terminals[0].sent.length, 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.screenshot({ path: path.join(__dirname, 'artifacts', 'mobile-herdr.png'), fullPage: true });
    assert.deepEqual(errors, []);
    console.log('Herdr browser checks passed.');
  } finally { if (browser) await browser.close(); await app.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
