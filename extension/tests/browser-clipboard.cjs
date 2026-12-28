// PC 제어 요청과 폰 클립보드를 모두 가짜로 바꾼 뒤 터치 동작을 검사한다.
const assert = require('node:assert/strict');
const { loadExtension } = require('./harness.cjs');
const { fakeCore, fakeHost } = require('./fake-herdr.cjs');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_PATH);

async function check(browser, url, width, height) {
  // 이 시험은 page.route로 응답을 바꾼다. 서비스 워커 복구는 browser-offline에서 따로 검증한다.
  const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width, height }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  const errors = [], calls = [], dialogs = [];
  let allow = false, outgoing = 'PC 글', slow = false, release;
  page.setDefaultTimeout(12000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', dialog => { dialogs.push(dialog.message()); return allow ? dialog.accept() : dialog.dismiss(); });
  await page.addInitScript(() => {
    window.phone = { value: '한글 😀', reads: 0, writes: 0, deny: false };
    window.ClipboardItem = class { constructor(items) { this.blob = items['text/plain']; } };
    Object.defineProperty(navigator, 'clipboard', { value: {
      async readText() { phone.reads++; if (phone.deny) throw Error(); return phone.value; },
      async writeText(t) { phone.writes++; if (phone.deny) throw Error(); phone.value = t; },
      async write(items) { phone.writes++; if (phone.deny) throw Error(); phone.value = await (await items[0].blob).text(); }
    } });
  });
  await page.route('**/api/action', async route => {
    const data = route.request().postDataJSON();
    calls.push(data);
    if (slow) await new Promise(resolve => { release = resolve; });
    if (outgoing === null) return route.abort();
    return route.fulfill({ json: { ok: true, result: { text: outgoing, dragged: true } } });
  });
  const tap = selector => page.locator(selector).tap();
  const draft = page.locator('#promptInput');
  const range = (start, end) => draft.evaluate((input, pair) => input.setSelectionRange(...pair), [start, end]);
  const done = () => page.waitForFunction(() => !window.clipboardBusy);
  const run = async id => { await tap('#' + id); await done(); };
  const phoneText = () => page.evaluate(() => phone.value);
  const toast = () => page.locator('#toast').textContent();
  try {
    await page.goto(url);
    await page.waitForFunction(() => window.AgentWorkspaceUI?.hasTarget);
    await tap('#mainMenuTabs [data-tab=cmd]');
    if (await page.locator('#cmdSwitch').isVisible()) await tap('#cmdSwitch [data-v=copy]');
    await page.waitForFunction(() => {
      const dock = document.querySelector('#dock').getBoundingClientRect();
      const panel = document.querySelector('#toolsPanel').getBoundingClientRect();
      const buttons = [...document.querySelectorAll('#pane-cmd .clip-btn')];
      return buttons.length === 9 && buttons.every(b => {
        b.scrollIntoView({ block: 'center', behavior: 'instant' });
        const r = b.getBoundingClientRect();
        return r.height >= 44 && r.width >= 44 && r.top >= panel.top - 1 &&
          r.bottom <= Math.min(panel.bottom, dock.top) + 1 && b.scrollWidth <= b.clientWidth + 1;
      });
    });
    for (const id of ['phoneCopy', 'pcType', 'pcPaste', 'draftClear']) assert.ok(await page.locator('#' + id).isDisabled());
    await page.evaluate(() => doPcPaste(false));
    assert.equal(await page.evaluate(() => phone.reads), 0);
    await draft.fill('앞뒤');
    await range(1, 1);
    await run('phonePaste');
    assert.equal(await draft.inputValue(), '앞한글 😀뒤');
    await range(1, 3);
    await run('phoneCopy');
    assert.equal(await phoneText(), '한글');
    await run('phonePaste');
    assert.equal(await draft.inputValue(), '앞한글 😀뒤');
    await page.evaluate(() => { phone.deny = true; });
    await run('phonePaste');
    assert.match(await toast(), /길게/);
    await run('phoneCopy');
    assert.match(await toast(), /길게/);
    assert.equal(calls.length, 0);

    await draft.fill('초안 ');
    await run('pcCopy');
    assert.equal(await draft.inputValue(), '초안 PC 글');
    assert.match(await toast(), /입력창에만/);
    assert.equal(await phoneText(), '한글');
    await page.evaluate(() => { phone.deny = false; });
    outgoing = '기존 복사본';
    await run('pcRead');
    assert.equal(await phoneText(), '한글');
    assert.equal(await draft.inputValue(), '초안 PC 글기존 복사본');
    assert.deepEqual(calls.map(c => c.action), ['pcCopy', 'getClipboard']);

    const writes = await page.evaluate(() => phone.writes);
    slow = true;
    outgoing = '새 복사본';
    await tap('#pcCopy');
    await page.waitForFunction(n => phone.writes > n, writes);
    assert.ok(await page.locator('#pcPaste').isDisabled());
    await page.evaluate(() => doPcCopy());
    await draft.fill('그사이 쓴 글');
    assert.equal(calls.length, 3);
    slow = false;
    release();
    await done();
    assert.equal(await phoneText(), '새 복사본');
    assert.equal(await draft.inputValue(), '그사이 쓴 글');
    for (outgoing of ['', null]) {
      const n = calls.length;
      await run('pcCopy');
      assert.equal(calls.length, n + 1);
      assert.equal(await phoneText(), '새 복사본');
      assert.equal(await draft.inputValue(), '그사이 쓴 글');
      assert.match(await toast(), outgoing === '' ? /새로 복사/ : /응답/);
    }

    outgoing = '선택한 글';
    await page.evaluate(() => receivePcText({ action: 'mouseDrag' }, true));
    assert.equal(await phoneText(), '선택한 글');
    assert.equal(await draft.inputValue(), '그사이 쓴 글선택한 글');
    await draft.fill('한 줄');
    await run('pcType');
    assert.deepEqual(calls.at(-1), { action: 'pcPaste', typeMode: true, text: '한 줄' });
    const n = calls.length;
    await draft.fill('두 줄\n입력');
    await run('pcType');
    assert.match(await toast(), /한 줄/);
    await run('pcPaste');
    await run('draftClear');
    assert.equal(dialogs.length, 2);
    assert.equal(calls.length, n);
    assert.equal(await draft.inputValue(), '두 줄\n입력');
    allow = true;
    await run('pcPaste');
    assert.deepEqual(calls.at(-1), { action: 'pcPaste', typeMode: false, text: '두 줄\n입력' });
    await run('draftClear');
    assert.equal(await draft.inputValue(), '');
    await tap('#mainMenuTabs [data-tab=key]');
    await tap('#pcPad [data-key=nativePaste]');
    await done();
    assert.deepEqual(calls.at(-1), { action: 'pcPaste', source: 'pc' });
    await tap('#pcPad [data-key=phonePaste]');
    await done();
    assert.equal(await draft.inputValue(), '선택한 글');
    assert.deepEqual(errors, []);
    console.log(browser.browserType().name(), width, height, '명령어 복사와 붙여넣기 통과');
  } finally { if (slow && release) release(); await page.close(); }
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
        for (const [w, h] of [[320, 568], [390, 844]]) await check(browser, app.url, w, h);
      } finally { await browser.close(); }
    }
  } finally { host.stop(); await app.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
