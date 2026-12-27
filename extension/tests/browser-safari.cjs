// 사파리(WebKit) 엔진으로 직접 조작과 기본 화면의 누르기·키패드를 확인한다. 크롬에서는 안 보이는 차이를 잡는다.
// 준비: PLAYWRIGHT_BROWSERS_PATH=<폴더> node <playwright>/cli.js install webkit
const assert = require('node:assert/strict');
const path = require('path');
const { loadExtension, liveLog, fakeLiveWorker } = require('./harness.cjs');
(async () => {
  const { webkit, devices } = require(process.env.PLAYWRIGHT_PATH);
  const commands = [];
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const app = await loadExtension(async r => { if (r.cmd === 'capture') return png; commands.push(r); return 'CLICKED:1,1'; });
  const read = () => liveLog.filter(l => l !== 'a' && l !== 'h').map(l => l.startsWith('t ') ? 't:' + Buffer.from(l.slice(2), 'base64') : l);
  const wait = async (f, what) => { for (let i = 0; i < 150; i++) { if (f(read())) { await new Promise(r => setTimeout(r, 50)); const l = read(); liveLog.length = 0; return l; } await new Promise(r => setTimeout(r, 20)); } assert.fail(what + ' ' + JSON.stringify(read())); };
  let browser;
  try {
    browser = await webkit.launch();
    const context = await browser.newContext({ ...devices['iPhone 13'] }), page = await context.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(app.url);
    // 기본 화면: 모니터를 눌러 클릭, 키패드
    const term = app.vscode.window.createTerminal({ name: 'pwsh' });
    await page.evaluate(() => setScreenMode('mon1'));
    await page.waitForFunction(() => document.getElementById('screenImg').naturalWidth > 0);
    await page.locator('#imgBox').tap();
    for (let i = 0; i < 100 && !commands.length; i++) await page.waitForTimeout(20);
    assert.equal(commands[0] && commands[0].cmd, 'click', 'basic click');
    await page.waitForFunction(() => window.AgentWorkspaceUI && AgentWorkspaceUI.hasTarget);
    await page.getByRole('button', { name: '키패드', exact: true }).tap();
    await page.locator('#pane-key').getByRole('button', { name: '위', exact: true }).first().tap();
    for (let i = 0; i < 100 && !term.sent.length; i++) await page.waitForTimeout(20);
    assert.ok(term.sent.length, 'keypad');
    // 직접 조작
    await page.locator('#liveOpenBtn').tap();
    await page.waitForFunction(() => document.getElementById('liveCanvas').width === 200);
    // 도움말은 가운데에 다 보이고, 화면을 건드리면 사라진다
    await page.waitForFunction(() => document.getElementById('liveNotice').textContent.startsWith('누르기'));
    const fits = await page.evaluate(() => { const n = document.getElementById('liveNotice').getBoundingClientRect(), s = document.getElementById('liveStage').getBoundingClientRect(); return [Math.abs((n.left + n.right) / 2 - innerWidth / 2) < 2, Math.abs((n.top + n.bottom) / 2 - (s.top + s.bottom) / 2) < 2, n.left >= 0 && n.right <= innerWidth && n.top >= s.top && n.bottom <= s.bottom]; });
    assert.deepEqual(fits, [true, true, true]);
    await page.screenshot({ path: path.join(__dirname, 'artifacts', 'safari-help.png') });
    liveLog.length = 0;
    await page.locator('#liveStage').tap({ position: { x: 150, y: 250 } });
    assert.deepEqual((await wait(l => l.includes('b 0 0'), 'tap')).map(x => x[0]), ['m', 'b', 'b']);
    assert.equal(await page.locator('#liveNotice').isVisible(), false);
    await page.locator('#liveType').tap();
    await page.waitForFunction(() => document.activeElement.id === 'liveKeys');
    await page.keyboard.type('abc');
    assert.deepEqual(await wait(l => l.includes('t:c'), 'typing'), ['t:a', 't:b', 't:c']);
    await page.keyboard.press('Backspace');
    assert.deepEqual(await wait(l => l.length >= 2, 'backspace'), ['k 8 0 1', 'k 8 0 0']);
    for (let i = 0; i < 3; i++) await page.keyboard.press('Backspace'); // 두 글자 지우고, 빈 칸에서 한 번 더
    assert.equal((await wait(l => l.length >= 6, 'backspace past the start')).length, 6);
    await page.keyboard.type('x'); await wait(l => l.includes('t:x'), 'typing after empty');
    await page.evaluate(() => { const b = document.getElementById('liveKeys'); b.setSelectionRange(0, 0); });
    await page.keyboard.type('y'); // 커서가 앞에 있어도 지우기로 오해하지 않는다
    assert.ok((await wait(l => l.some(v => v.startsWith('t:')), 'caret at start')).join().includes('y'));
    await page.locator('#liveKeyBar button', { hasText: 'Esc' }).tap();
    assert.deepEqual(await wait(l => l.length >= 2, 'esc'), ['k 27 0 1', 'k 27 0 0']);
    await page.keyboard.press('Enter');
    assert.deepEqual(await wait(l => l.length >= 2, 'enter'), ['k 13 0 1', 'k 13 0 0']);
    await page.locator('#liveTypeDone').tap();
    await page.locator('#livePad').tap();
    assert.equal(await page.locator('#livePad').textContent(), '밀면 커서');
    const drag = (type, x, y) => page.evaluate(([type, x, y]) => document.getElementById('liveStage').dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: 7, clientX: x, clientY: y, bubbles: true, cancelable: true })), [type, x, y]);
    await drag('pointerdown', 100, 200); for (let i = 1; i <= 6; i++) await drag('pointermove', 100 + i * 12, 200); await drag('pointerup', 172, 200);
    assert.ok((await wait(l => l.length >= 2, 'pad move')).every(x => x.startsWith('m ')));
    // 끌어서 맞춘 커서를 톡 치면 커서 자리, 다른 곳을 치면 그 자리
    await page.waitForTimeout(400);
    const dot = await page.evaluate(() => { const d = document.getElementById('liveDotCursor').getBoundingClientRect(), s = document.getElementById('liveStage').getBoundingClientRect(); return { x: d.x + d.width / 2 - s.x, y: d.y + d.height / 2 - s.y }; });
    await page.locator('#liveStage').tap({ position: dot });
    assert.deepEqual(await wait(l => l.includes('b 0 0'), 'tap the pointer'), ['b 0 1', 'b 0 0']);
    await page.waitForTimeout(400);
    await page.locator('#liveStage').tap({ position: { x: dot.x > 195 ? 60 : 330, y: 250 } });
    assert.deepEqual((await wait(l => l.includes('b 0 0'), 'pad tap')).map(x => x[0] === 'm' ? 'm' : x), ['m', 'b 0 1', 'b 0 0']);
    // 보안 프로그램이 막으면 같은 자리를 관리자 도우미로 다시 누른다
    await page.locator('#livePad').tap(); await page.locator('#liveExit').tap();
    fakeLiveWorker.block = true; commands.length = 0;
    await page.locator('#liveOpenBtn').tap(); await page.waitForTimeout(800); liveLog.length = 0;
    await page.locator('#liveStage').tap({ position: { x: 150, y: 250 } });
    assert.match(await page.locator('#liveBarred').textContent(), /은행 보안 프로그램\(TEWeb\)/);
    const sent = (await wait(l => l.includes('b 0 0'), 'blocked tap'))[0].split(' ').map(Number);
    for (let i = 0; i < 100 && !commands.length; i++) await page.waitForTimeout(20);
    assert.deepEqual([commands[0].cmd, commands[0].mode, commands[0].clickType], ['click', 'mon1', 'left']);
    assert.ok(Math.abs(commands[0].relX - sent[1] / 65535) < 0.01 && Math.abs(commands[0].relY - sent[2] / 65535) < 0.01);
    await page.waitForTimeout(300); assert.equal(commands.length, 1);
    assert.ok(!commands.some(c => c.cmd === 'unlockclick'), '누르지 않았는데 종료하지 않는다');
    await page.locator('#liveUnlock').tap();
    for (let i = 0; i < 100 && commands.length < 2; i++) await page.waitForTimeout(20);
    assert.equal(commands[1].cmd, 'unlockclick');
    await page.screenshot({ path: path.join(__dirname, 'artifacts', 'safari.png') });
    assert.deepEqual(errors, []);
    console.log('Safari engine checks passed.');
  } finally { if (browser) await browser.close(); await app.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
