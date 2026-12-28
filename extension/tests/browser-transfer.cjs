// 옮기기 탭을 실제 브라우저에서 확인. 실행 방법은 browser-smoke.cjs와 같다.
// 올리기는 요청만 가로채서 확인하므로 실제 다운로드 폴더에 쓰지 않는다.
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadExtension } = require('./harness.cjs');
(async () => {
  const { chromium } = require(process.env.PLAYWRIGHT_PATH);
  const taps = [];
  let answer = 'SENT:1,1';
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const app = await loadExtension(async req => { if (req.cmd === 'capture') return png; taps.push(req); return answer; });
  let clip = 'PC에서 복사한 글';
  app.vscode.env = { clipboard: { readText: async () => clip, writeText: async v => { clip = v; } } };
  const work = path.join(app.dir, '작업');
  fs.mkdirSync(path.join(work, '결과물'), { recursive: true });
  fs.writeFileSync(path.join(work, '결과물', '아주 긴 이름의 최종 보고서 정리본_수정_최종.txt'), '내용');
  fs.writeFileSync(path.join(work, '<img src=x onerror=alert(1)>.txt'.replace(/[<>]/g, '')), 'x');
  fs.writeFileSync(path.join(work, '.env'), 'x');
  app.vscode.workspace.workspaceFolders = [{ uri: { fsPath: work } }];
  let browser;
  try {
    browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
    for (const [name, viewport] of [['phone', { width: 320, height: 700 }], ['laptop', { width: 1280, height: 800 }]]) {
      // 이 시험은 page.route로 응답을 바꾼다. 서비스 워커 복구는 browser-offline에서 따로 검증한다.
      const context = await browser.newContext({ serviceWorkers: 'block', viewport, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
      const page = await context.newPage();
      const errors = []; page.on('pageerror', e => errors.push(e.message));
      await page.goto(app.url);
      await page.getByRole('button', { name: '옮기기', exact: true }).click();
      await page.locator('.tf-open', { hasText: '결과물' }).click();
      await page.locator('.tf-open', { hasText: '최종 보고서' }).click();
      assert.equal(await page.locator('#tfCount').textContent(), '1개 선택 · 6B');
      // 노트북은 '선택 받기'만 눌러도 내려받는다
      let [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#tfGet').click()]);
      assert.equal(fs.readFileSync(await dl.path(), 'utf8'), '내용');
      [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#tfFolder').click()]);
      assert.equal(dl.suggestedFilename(), '결과물.zip');
      await page.locator('#tfDirection [data-v=clip]').click();
      await page.locator('#tfTextGet').click();
      await page.waitForFunction(() => document.getElementById('tfText').value.length > 0);
      await page.locator('#tfTextCopy').click();
      await page.waitForFunction(() => document.getElementById('tfTextStatus').textContent.includes('이 기기에 복사했습니다'));
      await page.locator('#tfText').fill('폰에서 보낸 글 ' + name);
      await page.locator('#tfTextSend').click();
      await page.waitForFunction(() => document.getElementById('tfTextStatus').textContent.includes('Ctrl+V'));
      assert.equal(clip, '폰에서 보낸 글 ' + name);
      clip = 'PC에서 복사한 글';
      let uploaded = '';
      await page.route('**/api/files/upload*', r => { uploaded = r.request().url(); return r.fulfill({ json: { ok: true, result: { id: 'a', name: 'a', size: 1 } } }); });
      await page.locator('#tfDirection [data-v=out]').click();
      assert.equal(await page.locator('#tfIn').isVisible(), false);
      // 저장할 곳: 기본은 바탕화면, 바꾸면 새로고침해도 유지
      await page.waitForFunction(() => document.getElementById('tfDest').value === 'desktop');
      await page.locator('#tfDest').selectOption('downloads');
      await page.waitForFunction(() => document.getElementById('tfDestPath').textContent.endsWith('받은파일'));
      await page.locator('#tfDirection [data-v=in]').click();
      await page.locator('#tfDirection [data-v=out]').click();
      await page.waitForFunction(() => document.getElementById('tfDest').value === 'downloads');
      await page.locator('#tfDest').selectOption('desktop');
      await page.waitForFunction(() => document.getElementById('tfDestPath').textContent.endsWith('Desktop'));
      await page.locator('#tfFile').setInputFiles({ name: '사진.txt', mimeType: 'text/plain', buffer: Buffer.from('1') });
      await page.waitForFunction(() => document.getElementById('tfSendStatus').textContent.includes('1개를 PC에 저장했습니다'));
      assert.ok(uploaded.includes(encodeURIComponent('사진.txt')));
      // 끌어다 놓기와 '다른 기기에도 보내기'
      let shared = null;
      await page.route('**/api/files/share', r => { shared = r.request().postDataJSON(); return r.fulfill({ json: { ok: true, result: { count: 1 } } }); });
      await page.locator('#tfRelay').check();
      await page.evaluate(() => {
        const d = new DataTransfer(); d.items.add(new File(['x'], '끌어온 파일.txt'));
        document.dispatchEvent(new DragEvent('dragover', { dataTransfer: d, bubbles: true, cancelable: true }));
        const drop = new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true });
        document.dispatchEvent(drop);
        window.dropPrevented = drop.defaultPrevented;
      });
      await page.waitForFunction(() => document.getElementById('tfSendStatus').textContent.includes('다른 기기에도 보냈습니다'));
      assert.equal(await page.evaluate(() => window.dropPrevented), true);
      assert.ok(uploaded.includes(encodeURIComponent('끌어온 파일.txt')));
      assert.deepEqual(shared.ids, ['a']);
      // 폴더 고르기: 하위 폴더 경로가 유지된다
      const dirs = [];
      await page.route('**/api/files/folder*', r => r.fulfill({ json: { ok: true, result: { id: 'f2', name: '결과물 (2)' } } }));
      page.on('request', r => { if (r.url().includes('/api/files/upload')) dirs.push(new URL(r.url()).searchParams.get('folder')); });
      await page.locator('#tfDir').setInputFiles(path.join(work, '결과물'));
      await page.waitForFunction(() => document.getElementById('tfSendStatus').textContent.includes('다른 기기에도 보냈습니다') && !document.getElementById('tfUpload').disabled);
      assert.deepEqual(dirs, ['f2']);
      assert.deepEqual(shared.ids, ['f2']);
      await page.locator('#tfDest').scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(__dirname, 'artifacts', `send-${name}.png`) });
      await page.locator('#tfDirection [data-v=in]').click();
      await page.locator('#tfUp').click();
      await page.waitForFunction(() => document.querySelectorAll('.tf-row').length === 2);
      // 폴더와 파일을 함께 골라 ZIP 하나로 받기
      await page.locator('#tfAll').check();
      assert.match(await page.locator('#tfCount').textContent(), /^2개 선택 .*폴더 1개 별도/);
      [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#tfGet').click()]);
      assert.equal(dl.suggestedFilename(), '결과물 외 1개.zip');
      // PC에서 담으면 탭에 숫자가 뜨고, 목록을 열면 모두 골라져 있다
      await app.outbox.add([path.join(work, '결과물'), path.join(work, '.env')]);
      await page.waitForFunction(() => document.getElementById('tfBadge').textContent === '2', null, { timeout: 8000 });
      await page.goto('about:blank');
      await page.goto(app.url + '/#send');
      await page.waitForFunction(() => document.getElementById('tfCount').textContent.startsWith('1개 선택'));
      assert.ok(await page.locator('.tf-row', { hasText: '.env' }).locator('input').isChecked() === false);
      await page.screenshot({ path: path.join(__dirname, 'artifacts', `outbox-${name}.png`) });
      // 보낼 수 없는 것까지 모두 골라 목록에서 지운다. 원본은 남는다.
      await page.locator('#tfAll').check();
      await page.locator('#tfDelete').click();
      assert.equal(await page.locator('#tfRemoveFile').count(), 0);
      await page.locator('#tfRemoveList').click();
      await page.waitForFunction(() => document.querySelector('.tf-empty'));
      await page.locator('#tfRoots button', { hasText: '작업' }).click();
      await page.waitForFunction(() => document.querySelectorAll('.tf-row').length === 2);
      await page.locator('.tf-check').first().click();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      await page.locator('#mainMenuTabs').scrollIntoViewIfNeeded();
      fs.mkdirSync(path.join(__dirname, 'artifacts'), { recursive: true });
      await page.screenshot({ path: path.join(__dirname, 'artifacts', `transfer-${name}.png`), fullPage: true });
      assert.deepEqual(errors, []);
      await context.close();
    }
    // 다른 폴더를 보던 중 새로 담기면 탭을 다시 누를 때 그 목록이 열린다
    {
      const p = await browser.newPage();
      await p.goto(app.url);
      await p.getByRole('button', { name: '옮기기', exact: true }).click();
      await p.locator('.tf-open', { hasText: '결과물' }).click();
      await p.getByRole('button', { name: '작업실', exact: true }).click();
      await app.outbox.add([path.join(work, '결과물')]);
      await p.waitForFunction(() => !document.getElementById('tfBadge').hidden, null, { timeout: 8000 });
      await p.locator('#mainMenuTabs [data-tab=send]').click();
      await p.waitForFunction(() => document.getElementById('tfPath').textContent === 'PC에서 보냄' && document.querySelectorAll('.tf-row').length === 1);
      await app.outbox.remove(await app.outbox.ids());
      await p.close();
    }
    // 모바일에서는 원격 화면을 유지한 채 도구 영역 안에서만 파일을 끝까지 찾는다.
    fs.mkdirSync(path.join(work, '많음'));
    for (let i = 1; i <= 80; i++) fs.writeFileSync(path.join(work, '많음', '파일 ' + i + '.txt'), 'x');
    {
      const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      const p = await c.newPage();
      await p.goto(app.url);
      await p.getByRole('button', { name: '옮기기', exact: true }).tap();
      await p.locator('.tf-open', { hasText: '많음' }).tap();
      await p.waitForFunction(() => document.querySelectorAll('.tf-row').length === 80);
      const list = p.locator('#toolsPanel');
      const before = await p.locator('#viewerWrap').boundingBox();
      await p.locator('#tfList').evaluate(n => n.scrollIntoView({ block: 'start' }));
      const start = await list.evaluate(n => n.scrollTop);
      assert.ok(await list.evaluate(n => n.scrollHeight > n.clientHeight * 2));
      const b = await list.boundingBox();
      const cdp = await c.newCDPSession(p);
      const touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: b.x + b.width / 2, y }] });
      await touch('touchStart', b.y + b.height - 20);
      for (let y = b.y + b.height - 30; y > b.y + 30; y -= 15) { await touch('touchMove', y); await p.waitForTimeout(16); }
      await touch('touchEnd');
      await p.waitForTimeout(400);
      const moved = await list.evaluate(n => n.scrollTop) - start;
      assert.ok(moved > 120, 'touch scroll ' + moved);
      assert.deepEqual(await p.locator('#viewerWrap').boundingBox(), before);
      assert.equal(await p.evaluate(() => window.scrollY), 0);
      await p.locator('.tf-open', { hasText: '파일 80.txt' }).tap();
      assert.match(await p.locator('#tfCount').textContent(), /^1개 선택/);
      // PC에서 보냄: 켜고 모니터 화면을 누르면 담기 명령 한 번, 다시 '클릭'을 누르면 보통 클릭
      await p.locator('#tfRoots button', { hasText: 'PC에서 보냄' }).tap();
      await p.locator('#tfTap').tap();
      const screen = p.locator('#imgBox');
      await p.waitForFunction(() => document.querySelector('#imgBox img').naturalWidth > 0);
      await p.screenshot({ path: path.join(__dirname, 'artifacts', 'send-tap.png') });
      taps.length = 0;
      await screen.tap();
      await p.waitForFunction(() => document.getElementById('toast').textContent.includes('담았어요'));
      assert.deepEqual(taps.map(t => [t.cmd, t.mode]), [['senditem', 'mon1']]);
      answer = 'NOITEM';
      await p.waitForTimeout(600);
      await screen.tap();
      await p.waitForFunction(() => document.getElementById('toast').textContent.includes('파일을 눌러'));
      answer = 'CLICKED:1,1';
      await p.locator('#clickSeg button[data-v=left]').tap();
      await p.waitForTimeout(600);
      await screen.tap();
      await p.waitForTimeout(300);
      assert.equal(taps.at(-1).cmd, 'click');
      await c.close();
    }
    // 휴대폰(터치): 자동으로 받지 않고, 파일만 고르면 낱개로 공유한다
    fs.writeFileSync(path.join(work, '사진.png'), 'png');
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await context.addInitScript(() => {
      window.shared = [];
      navigator.canShare = () => true;
      navigator.share = async d => { window.shared = await Promise.all(d.files.map(async f => [f.name, f.type, await f.text()])); };
    });
    const page = await context.newPage();
    await page.goto(app.url);
    await page.getByRole('button', { name: '옮기기', exact: true }).tap();
    for (const n of ['img src', '사진.png']) await page.locator('.tf-open', { hasText: n }).tap();
    await page.locator('#tfGet').tap();
    await page.locator('#tfShare').tap();
    await page.waitForFunction(() => window.shared.length === 2);
    assert.deepEqual((await page.evaluate(() => window.shared)).map(f => f.slice(1)).sort(), [['image/png', 'png'], ['text/plain', 'x']]);
    console.log('Transfer browser checks passed.');
  } finally { if (browser) await browser.close(); await app.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
