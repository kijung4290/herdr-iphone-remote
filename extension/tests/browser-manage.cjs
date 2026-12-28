// 작업실 카드의 이름 바꾸기·닫기를 실제 브라우저에서 확인. 실행 방법은 browser-smoke.cjs와 같다.
const assert = require('node:assert/strict');
const path = require('path');
const { loadExtension } = require('./harness.cjs');
(async () => {
  const { chromium } = require(process.env.PLAYWRIGHT_PATH);
  const app = await loadExtension();
  const w = app.vscode.window;
  app.vscode.commands.executeCommand = async (c, a) => { if (c.endsWith('renameWithArg')) w.activeTerminal.name = a.name; };
  ['pwsh', 'cmd'].forEach((name, i) => { const x = w.createTerminal({ name }); x.processId = Promise.resolve(50 + i); x.dispose = () => { w.terminals = w.terminals.filter(y => y !== x); app.workspace.closed(x); }; });
  let browser;
  try {
    browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
    const page = await browser.newPage({ viewport: { width: 320, height: 720 }, isMobile: true, hasTouch: true });
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(app.url);
    await page.waitForFunction(() => document.querySelectorAll('.ws-loose').length === 2);
    await page.locator('#mainMenuTabs [data-tab=agent]').tap();
    const card = name => page.locator('.ws-task').filter({ hasText: name });
    await card('pwsh').getByRole('button', { name: '이름 바꾸기' }).tap();
    await page.locator('#wsRename').fill('<b>홈페이지</b> 서버');
    await page.locator('#wsSave').tap();
    await card('<b>홈페이지</b> 서버').waitFor();
    assert.equal(w.terminals[0].name, '<b>홈페이지</b> 서버');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await card('cmd').getByRole('button', { name: '닫기', exact: true }).tap();
    await page.screenshot({ path: path.join(__dirname, 'artifacts', 'manage-close.png') });
    await page.locator('#wsCancel').tap();
    assert.equal(w.terminals.length, 2); // 취소하면 그대로
    await card('cmd').getByRole('button', { name: '닫기', exact: true }).tap();
    await page.locator('#wsSave').tap();
    await page.waitForFunction(() => document.querySelectorAll('.ws-loose').length === 1);
    assert.deepEqual(w.terminals.map(x => x.name), ['<b>홈페이지</b> 서버']);
    await page.waitForFunction(() => !document.getElementById('wsDialog').open);
    await page.locator('#workspaceRoot').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(__dirname, 'artifacts', 'manage-list.png') });
    assert.deepEqual(errors, []);
    console.log('Terminal manage checks passed.');
  } finally { if (browser) await browser.close(); await app.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
