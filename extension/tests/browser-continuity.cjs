// 연결 지연과 작업 전환이 겹칠 때 이전 작업의 글이나 요청이 새 화면으로 넘어가지 않아야 한다.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_PATH);
const { loadExtension, liveLog } = require('./harness.cjs');
const { fakeCore, fakeHost } = require('./fake-herdr.cjs');

async function check(engine, width, height) {
  const core = fakeCore();
  for (const name of ['설정 점검', '화면 확인']) core.record({ labels: { where: '시험 / ' + name } });
  core.paint = t => '현재 화면 ' + t.address;
  const host = fakeHost(core);
  const app = await loadExtension(undefined, undefined, host.api);
  let browser;
  try {
    browser = await engine.launch({ executablePath: engine === chromium ? process.env.CHROMIUM_PATH : undefined });
    const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width, height }, isMobile: true, hasTouch: true,
      reducedMotion: 'reduce', colorScheme: engine === chromium ? 'dark' : 'light' });
    page.setDefaultTimeout(9000);
    const errors = [], actions = [], uploads = [], shares = [];
    page.on('pageerror', e => errors.push(e.message));
    const tap = id => page.locator(id).tap();
    const box = page.locator('#promptInput');
    const first = 'terminal-h-t1', second = 'terminal-h-t2';
    const select = id => page.evaluate(id => AgentWorkspaceUI.selectTerminal(id), id);
    const shot = name => process.env.HERDR_QA_DIR && page.screenshot({
      path: path.join(process.env.HERDR_QA_DIR, [engine.name(), width, name].join('-') + '.png')
    });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: {
        readText: () => new Promise(resolve => { window.resolveClip = resolve; }),
        writeText: async text => { window.phoneClip = text; }
      } });
    });
    let send, attach, upload, clipboard;
    await page.route('**/api/action', r => { actions.push(r.request().postDataJSON()); send = r; });
    await page.route('**/api/files/upload*', r => { uploads.push(r.request().url()); upload = r; });
    await page.route('**/api/files/attach*', r => { attach = r; });
    await page.route('**/api/files/share', r => { shares.push(r.request().url()); return r.abort(); });
    await page.route('**/api/files/clipboard', r => { clipboard = r; });
    await page.goto(app.url);
    await page.waitForFunction(() => document.querySelector('#termText').textContent.includes('현재 화면 t1'));
    await box.fill('첫 작업에만 쓸 글');
    await box.evaluate(input => input.setSelectionRange(1, 3));
    // 이전 터미널 응답이 오지 않아도 새 화면을 기다리게 하지 않는다.
    let stale;
    await page.route('**/api/terminal-text*', r => {
      if (r.request().url().includes(first)) stale = r;
      else return r.continue();
    });
    await page.waitForRequest(r => r.url().includes('/api/terminal-text') && r.url().includes(first));
    await select(second);
    assert.equal(await box.inputValue(), '');
    assert.doesNotMatch(await page.locator('#termText').textContent(), /현재 화면 t1/);
    await page.waitForFunction(() => document.querySelector('#termText').textContent.includes('현재 화면 t2'), null, { timeout: 3500 });
    await stale.abort().catch(() => {});
    await page.unroute('**/api/terminal-text*');
    await box.fill('둘째 작업에 쓸 글');
    await tap('#targetSeg [data-v=pc]');
    assert.equal(await box.inputValue(), '');
    await box.fill('PC 메모');
    await tap('#draftsBtn');
    assert.equal(await page.locator('#draftList section').count(), 2);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('#draftList button')].every(b => b.offsetHeight >= 44)));
    await shot('drafts');
    await page.locator('#draftList section').first().getByRole('button', { name: '복사', exact: true }).tap();
    assert.equal(await page.evaluate(() => window.phoneClip), '첫 작업에만 쓸 글');
    await page.locator('#draftList section').first().getByRole('button', { name: '이어서 쓰기' }).tap();
    assert.equal(await box.inputValue(), '첫 작업에만 쓸 글');
    assert.deepEqual(await box.evaluate(i => [i.selectionStart, i.selectionEnd]), [1, 3]);
    assert.equal(await page.evaluate(() => /첫 작업에만|둘째 작업에|PC 메모/.test(JSON.stringify([localStorage, sessionStorage]))), false);

    // 내용이 같은 새 초안도 이전 전송 완료로 지워지지 않는다.
    const sending = page.waitForRequest('**/api/action');
    await tap('#sendBtn');
    await sending;
    await select(second);
    assert.equal(await box.inputValue(), '둘째 작업에 쓸 글');
    await box.fill('첫 작업에만 쓸 글');
    await send.fulfill({ json: { ok: true } });
    await page.waitForFunction(() => !window.sendingInput);
    assert.equal(await box.inputValue(), '첫 작업에만 쓸 글');
    await select(first);
    assert.equal(await box.inputValue(), '');
    assert.deepEqual(actions.map(a => a.terminalId), [first]);

    // 상태 응답이 거절된 동안 채팅이 정상이어도 연결 중으로 오인하지 않는다.
    // 주기적인 자동 복구가 먼저 끝나 버튼이 사라지지 않도록 실제 탭부터 성공시킨다.
    await page.evaluate(() => {
      document.querySelector('#reconnect').addEventListener('click', () => { window.retryTapped = true; }, { capture: true });
    });
    await page.route('**/api/state', async r => await page.evaluate(() => window.retryTapped) ? r.continue() : r.fulfill({ status: 403 }));
    await page.evaluate(async () => { await loadState(); await refreshText(); });
    assert.equal(await page.textContent('#statusText'), '접속 거부');
    await page.evaluate(() => document.querySelector('#toast').classList.remove('show'));
    assert.ok(await page.locator('#statusText').evaluate(el => el.scrollWidth <= el.clientWidth + 1), '연결 문구 잘림');
    await shot('offline');
    await tap('#reconnect');
    await page.locator('#reconnect').waitFor({ state: 'hidden' });
    await page.unroute('**/api/state');
    await page.route('**/api/terminal-text*', r => r.fulfill({ status: 502 }));
    await page.waitForFunction(() => document.querySelector('#statusText').textContent === '채팅 끊김');
    await page.evaluate(() => loadState());
    assert.equal(await page.textContent('#statusText'), '채팅 끊김');
    await page.unroute('**/api/terminal-text*');
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.locator('#reconnect').waitFor({ state: 'hidden' });
    assert.equal(actions.length, 1);

    // 옮기기 탭을 열어 둔 채 입력창에 사진을 붙여도 첨부로 한 번만 간다.
    await page.evaluate(() => { setMenuTab('send'); document.querySelector('#tfDirection [data-v=out]').click(); });
    await box.fill('첨부 요청');
    const attaching = page.waitForRequest('**/api/files/attach*');
    await box.evaluate(input => {
      const e = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'clipboardData', { value: { files: [new File(['x'], 'test.png')] } });
      input.dispatchEvent(e);
    });
    await attaching;
    assert.ok(await page.isDisabled('#sendBtn'));
    await select(second);
    await attach.fulfill({ json: { ok: true, result: { path: 'C:/test.png' } } });
    await page.waitForFunction(() => !document.querySelector('#attachBtn').disabled);
    assert.equal(await box.inputValue(), '첫 작업에만 쓸 글');
    assert.equal(uploads.length, 0);
    await select(first);
    assert.equal(await box.inputValue(), '첨부 요청 C:/test.png ');
    await page.locator('#tfRelay').check();
    const uploading = page.waitForRequest('**/api/files/upload*');
    await page.locator('#tfFile').setInputFiles(['first.txt', 'second.txt'].map(name => ({ name, mimeType: 'text/plain', buffer: Buffer.from(name) })));
    await uploading;
    await tap('#tfCancel');
    await page.waitForFunction(() => !window.transferBusy);
    assert.equal(await page.isEnabled('#tfDest'), true);
    assert.match(await page.textContent('#tfSendStatus'), /중지/);
    assert.equal(uploads.length, 1);
    assert.equal(shares.length, 0);
    await upload.abort().catch(() => {});
    await tap('#tfDirection [data-v=clip]');
    const getting = page.waitForRequest('**/api/files/clipboard');
    await tap('#tfTextGet');
    await getting;
    await page.fill('#tfText', '수정한 글');
    await clipboard.fulfill({ json: { ok: true, result: { text: '이전 글' } } });
    await page.waitForFunction(() => !document.querySelector('#tfTextGet').disabled);
    assert.equal(await page.inputValue('#tfText'), '수정한 글');

    // 직접 조작에 다시 들어온 뒤 이전 세션의 지연된 폰 글을 보내면 안 된다.
    await tap('#liveOpenBtn');
    await page.waitForFunction(() => document.querySelector('#liveCanvas').width === 200);
    await tap('#liveMore');
    await page.locator('#liveKeyBar button', { hasText: '폰 글 넣기' }).tap();
    await page.waitForFunction(() => !!window.resolveClip);
    await tap('#liveExit');
    await tap('#liveOpenBtn');
    await page.waitForFunction(() => document.querySelector('#liveNotice').hidden);
    liveLog.length = 0;
    await page.evaluate(() => window.resolveClip('늦은 입력'));
    await page.waitForTimeout(350);
    assert.deepEqual(liveLog.filter(l => /^t |^k /.test(l)), []);
    await tap('#liveExit');
    // 이전 대화를 연속으로 탭해도 한 번만 요청하고, 실패하면 다시 고를 수 있다.
    let attempts = 0, resume;
    await page.route('**/api/workspace', r => {
      const { action } = r.request().postDataJSON();
      if (action === 'recentChats') return r.fulfill({ json: { ok: true, result: [
        { id: 'mock', provider: 'codex', title: '시험 대화', cwd: 'C:/test', updatedAt: new Date().toISOString() }
      ] } });
      if (action === 'resumeChat') { attempts++; resume = r; return; }
      return r.continue();
    });
    await page.evaluate(() => { setMenuTab('agent'); document.querySelector('#wsResume').click(); });
    await page.locator('.ws-recent').waitFor();
    const resuming = page.waitForRequest(r => r.url().endsWith('/api/workspace') && r.postDataJSON().action === 'resumeChat');
    await page.evaluate(() => { const b = document.querySelector('.ws-recent'); b.click(); b.click(); });
    await resuming;
    await page.keyboard.press('Escape');
    assert.ok(await page.isVisible('#wsDialog'));
    await resume.fulfill({ status: 400, json: { ok: false, error: '다시 선택하세요.' } });
    await page.waitForFunction(() => !document.querySelector('#wsCancel').disabled);
    assert.equal(attempts, 1);
    assert.equal(await page.textContent('#wsFormError'), '다시 선택하세요.');
    await tap('#wsCancel');
    assert.deepEqual(errors, []);
    console.log(engine.name(), width, height, '초안·재연결·첨부·전송 중지·직접 조작 통과');
  } finally {
    if (browser) await browser.close();
    host.stop();
    await app.close();
  }
}
(async () => {
  for (const engine of [webkit, chromium]) for (const [w, h] of [[320, 568], [390, 844]]) await check(engine, w, h);
})().catch(e => { console.error(e); process.exitCode = 1; });
