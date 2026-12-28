// 첨부, 알림에서 작업 열기, 스스로 새로고침, 직접 조작 복사·붙여넣기를 크롬과 사파리 엔진에서 확인
const assert = require('node:assert/strict');
const path = require('path');
const { loadExtension, liveLog } = require('./harness.cjs');
(async () => {
  const { chromium, webkit, devices } = require(process.env.PLAYWRIGHT_PATH);
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  // 두 엔진을 함께 돌린다. 직접 조작 기록(liveLog)은 크롬만 쓴다.
  await Promise.all([['chrome', () => chromium.launch({ executablePath: process.env.CHROMIUM_PATH })], ['safari', () => webkit.launch()]].map(async ([name, launch]) => {
    const app = await loadExtension(async r => r.cmd === 'capture' ? png : 'CLICKED:1,1');
    let clip = 'PC에서 고른 글';
    app.vscode.env = { clipboard: { readText: async () => clip, writeText: async v => { clip = v; } } };
    const w = app.vscode.window;
    ['첫째', '둘째'].forEach((n, i) => { w.createTerminal({ name: n }).processId = Promise.resolve(70 + i); });
    const browser = await launch();
    try {
      // 이 시험은 page.route로 응답을 바꾼다. 서비스 워커 복구는 browser-offline에서 따로 검증한다.
      const context = await browser.newContext({ serviceWorkers: 'block', ...devices['iPhone 13'], ...(name === 'chrome' ? { permissions: ['clipboard-read', 'clipboard-write'] } : {}) });
      const page = await context.newPage();
      const errors = []; page.on('pageerror', e => errors.push(e.message));
      let shots = [];
      page.on('response', r => { if (r.url().includes('/api/screenshot')) shots.push(r.status()); });
      await page.goto(app.url + '/#task=terminal-p71');
      // 알림으로 처음 열어도 목록을 받은 뒤 그 작업을 고른다
      await page.waitForFunction(() => window.AgentWorkspaceUI && AgentWorkspaceUI.selectedTerminalId === 'terminal-p71');
      assert.equal(await page.evaluate(() => location.hash), '');
      await page.evaluate(() => navigator.serviceWorker && navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { open: '/#task=terminal-p70' } })));
      if (await page.evaluate(() => !!navigator.serviceWorker)) await page.waitForFunction(() => AgentWorkspaceUI.selectedTerminalId === 'terminal-p70');
      else await page.evaluate(() => AgentWorkspaceUI.openTask('terminal-p70'));
      await page.evaluate(() => AgentWorkspaceUI.openTask('terminal-p999'));
      await page.waitForFunction(() => document.getElementById('toast').textContent.includes('닫혔습니다'));
      // 사진을 붙이면 경로가 입력창에 들어가고, 할 말과 함께 그 터미널로 간다
      await page.locator('#promptInput').fill('이 화면 좀 봐줘');
      await page.locator('#attachFile').setInputFiles([{ name: '화면 1.png', mimeType: 'image/png', buffer: Buffer.from('a') }, { name: '화면 1.png', mimeType: 'image/png', buffer: Buffer.from('b') }]);
      await page.waitForFunction(() => document.getElementById('toast').textContent.includes('2개를 붙였습니다'));
      const value = await page.locator('#promptInput').inputValue();
      assert.match(value, /^이 화면 좀 봐줘 \S+화면_1\.png \S+화면_1_2\.png $/);
      await page.screenshot({ path: path.join(__dirname, 'artifacts', 'attach-' + name + '.png') });
      await page.locator('#sendBtn').tap();
      for (let i = 0; i < 100 && !w.terminals[0].sent.length; i++) await page.waitForTimeout(20);
      assert.equal(w.terminals[0].sent[0].text, value);
      // 모니터 화면이 그대로면 사진을 다시 받지 않는다
      await page.locator('#screenSeg button[data-v=mon1]').tap();
      await page.waitForFunction(() => document.getElementById('screenImg').naturalWidth > 0);
      assert.equal(await page.locator('#attachBtn').isVisible(), false); // PC 창으로 보낼 때는 숨긴다
      await page.waitForTimeout(1700);
      assert.ok(shots.filter(s => s === 200).length <= 2 && shots.filter(s => s === 204).length >= 1, shots.join());
      assert.equal(await page.locator('#placeholder').evaluate(n => n.classList.contains('hidden')), true);
      // 매달린 요청은 시간이 지나면 끊는다
      await page.route('**/hang', () => {});
      assert.equal(await page.evaluate(() => fetchT('/hang', 200, r => r.text()).then(() => 'ok', e => e.name)), 'AbortError');
      // 직접 조작: 복사 → 폰, 폰 글 넣기
      await page.locator('#liveOpenBtn').tap();
      await page.waitForFunction(() => document.getElementById('liveCanvas').width === 200);
      await page.locator('#liveMore').tap();
      if (name === 'chrome') {
        await page.locator('#liveKeyBar button', { hasText: '복사 → 폰' }).tap();
        await page.waitForFunction(() => document.getElementById('liveNotice').textContent.includes('휴대폰에도 복사'));
        assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'PC에서 고른 글');
        liveLog.length = 0;
        await page.evaluate(() => navigator.clipboard.writeText('짧은 글'));
        await page.locator('#liveKeyBar button', { hasText: '폰 글 넣기' }).tap();
        await page.waitForTimeout(300);
        assert.ok(liveLog.includes('t ' + Buffer.from('짧은 글').toString('base64')));
        liveLog.length = 0;
        await page.evaluate(() => navigator.clipboard.writeText('첫 줄\n둘째 줄')); // 여러 줄은 Enter로 새지 않게 클립보드로
        await page.locator('#liveKeyBar button', { hasText: '폰 글 넣기' }).tap();
        await page.waitForTimeout(400);
        assert.equal(clip.replace(/\r/g, ''), '첫 줄\n둘째 줄');
        assert.deepEqual(liveLog.filter(l => /^[kt] /.test(l)), ['k 162 0 1', 'k 86 0 1', 'k 86 0 0', 'k 162 0 0']);
      }
      await page.locator('#liveExit').tap();
      // 새 버전: 글을 쓰는 중에는 가만히 있고, 쉬는 중이면 보던 탭 그대로 새로고침한다
      await page.locator('#mainMenuTabs [data-tab=key]').tap();
      await page.evaluate(() => { window.PAGE_BUILD = 'old'; window.stayed = true; document.getElementById('promptInput').value = '쓰는 중'; });
      await page.waitForTimeout(8500);
      assert.equal(await page.evaluate(() => window.stayed), true);
      await page.evaluate(() => { const i = document.getElementById('promptInput'); i.value = ''; i.blur(); });
      await page.waitForFunction(() => !window.stayed && document.getElementById('toast') && document.getElementById('toast').textContent.includes('새 버전'), null, { timeout: 12000 });
      assert.equal(await page.locator('#mainMenuTabs .menu-tab.on').getAttribute('data-tab'), 'key');
      assert.equal(await page.evaluate(() => captureMode), 'mon1');
      assert.deepEqual(errors, []);
    } finally { await browser.close(); await app.close(); }
  }));
  console.log('Page kit checks passed.');
})().catch(e => { console.error(e); process.exitCode = 1; });
