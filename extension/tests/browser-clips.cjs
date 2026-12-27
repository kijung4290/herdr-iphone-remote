// 클립보드 기록과 주고받은 파일 지우기를 크롬과 사파리 엔진의 휴대폰 화면에서 확인
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadExtension, liveLog } = require('./harness.cjs');
(async () => {
  const { chromium, webkit, devices } = require(process.env.PLAYWRIGHT_PATH);
  await Promise.all([['chrome', () => chromium.launch({ executablePath: process.env.CHROMIUM_PATH })], ['safari', () => webkit.launch()]].map(async ([name, launch]) => {
    const keys = [];
    const app = await loadExtension(async r => { if (r.key) keys.push(r.key); return 'KEY:' + r.key; });
    let clip = ''; const trashed = [];
    app.vscode.env = { clipboard: { readText: async () => clip, writeText: async v => { clip = v; } } };
    app.vscode.Uri = { file: p => ({ fsPath: p }) };
    app.vscode.workspace.fs = { delete: async (uri, o) => { assert.deepEqual({ ...o }, { recursive: true, useTrash: true }); trashed.push(path.basename(uri.fsPath)); await fs.promises.unlink(uri.fsPath); } };
    const box = path.join(app.dir, 'box'); fs.mkdirSync(box);
    for (const n of ['하나.txt', '둘.txt', '셋.txt']) fs.writeFileSync(path.join(box, n), 'x');
    await app.receivedItems.add(['하나.txt', '둘.txt', '셋.txt'].map(n => path.join(box, n)));
    const browser = await launch();
    try {
      const context = await browser.newContext({ ...devices['iPhone 13'], ...(name === 'chrome' ? { permissions: ['clipboard-read', 'clipboard-write'] } : {}) });
      const page = await context.newPage();
      const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
      const toast = text => page.waitForFunction(t => document.getElementById('toast').textContent.includes(t), text);
      const shot = n => page.screenshot({ path: path.join(__dirname, 'artifacts', `clips-${n}-${name}.png`) });
      await page.goto(app.url);
      await page.getByRole('button', { name: '옮기기', exact: true }).tap();
      // 보내기 화면에서 보낸 파일 목록으로 가서 하나는 목록에서만, 하나는 PC 파일까지 지운다
      await page.locator('#tfDirection [data-v=out]').tap();
      await page.locator('#tfSent').tap();
      await page.waitForFunction(() => document.querySelectorAll('.tf-row').length === 3);
      const pick = n => page.locator('.tf-row', { hasText: n }).locator('.tf-open').tap();
      await pick('하나.txt'); await page.locator('#tfDelete').tap();
      await shot('delete');
      await page.locator('#tfRemoveCancel').tap();
      assert.equal(await page.locator('.tf-row').count(), 3);
      await page.locator('#tfDelete').tap(); await page.locator('#tfRemoveList').tap();
      await toast('목록에서 지웠습니다');
      await page.waitForFunction(() => document.querySelectorAll('.tf-row').length === 2);
      assert.ok(fs.existsSync(path.join(box, '하나.txt')));
      await pick('둘.txt'); await page.locator('#tfDelete').tap(); await page.locator('#tfRemoveFile').tap();
      await toast('휴지통으로');
      await page.waitForFunction(() => document.querySelectorAll('.tf-row').length === 1);
      assert.deepEqual(trashed, ['둘.txt']);
      await page.locator('#tfDirection [data-v=clip]').tap();
      // 기록 켜기 → PC에서 복사하면 저절로 나타난다
      await page.locator('#clipCard button', { hasText: '복사 기록 시작' }).tap();
      await toast('모읍니다');
      app.clips.add('회의 주소 https://example.com/' + 'a'.repeat(400)); app.clips.add('<b>짧은</b> 글');
      await page.waitForFunction(() => document.querySelectorAll('.clip-item').length === 2, null, { timeout: 8000 });
      const item = t => page.locator('.clip-item', { hasText: t });
      await item('짧은').locator('.clip-main').tap();
      await page.locator('#clipCard').scrollIntoViewIfNeeded(); await shot('list');
      if (name === 'chrome') {
        await item('짧은').getByRole('button', { name: '이 기기에 복사' }).tap(); await toast('이 기기에 복사');
        assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '<b>짧은</b> 글');
        await item('회의').locator('.clip-main').tap();
        await item('회의').getByRole('button', { name: '이 기기에 복사' }).tap();
        await page.waitForTimeout(500);
        assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '회의 주소 https://example.com/' + 'a'.repeat(400)); // 줄여 보이는 긴 글도 전부 복사된다
        await item('짧은').locator('.clip-main').tap();
      }
      await item('짧은').getByRole('button', { name: 'PC에 붙여넣기' }).tap(); await toast('붙여넣었습니다');
      assert.deepEqual([clip, keys.at(-1)], ['<b>짧은</b> 글', '^v']);
      await item('짧은').getByRole('button', { name: '입력창에 넣기' }).tap(); await toast('입력창에');
      assert.equal(await page.locator('#promptInput').inputValue(), '<b>짧은</b> 글');
      await item('짧은').getByRole('button', { name: '📌 고정' }).tap();
      await page.waitForFunction(() => document.querySelector('.clip-item').textContent.includes('고정'));
      await page.locator('.clip-foot button', { hasText: '기록 모두 지우기' }).tap();
      await page.waitForFunction(() => document.querySelectorAll('.clip-item').length === 1);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      // 직접 조작에서 골라 붙여넣기
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.locator('#liveOpenBtn').tap();
      await page.waitForFunction(() => document.getElementById('liveCanvas').width === 200);
      await page.locator('#liveMore').tap();
      if (name === 'chrome') liveLog.length = 0;
      clip = '';
      await page.locator('#liveClips').tap();
      await page.locator('.clip-pick').first().waitFor(); await shot('picker');
      await page.locator('.clip-pick').first().tap();
      await page.waitForTimeout(400);
      assert.equal(clip, '<b>짧은</b> 글');
      assert.equal(await page.locator('.clip-picker').count(), 0);
      if (name === 'chrome') assert.deepEqual(liveLog.filter(l => /^[kmb] /.test(l)), ['k 162 0 1', 'k 86 0 1', 'k 86 0 0', 'k 162 0 0']); // 뒤의 PC 화면은 눌리지 않는다
      assert.deepEqual(errors, []);
    } finally { await browser.close(); await app.close(); }
  }));
  console.log('Clipboard history checks passed.');
})().catch(e => { console.error(e); process.exitCode = 1; });
