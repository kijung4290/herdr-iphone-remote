// 가짜 Herdr를 사용해 터치 영역과 버튼 오작동을 검사한다. 전원 명령은 서버까지 보내지 않는다.
const assert = require('node:assert/strict');
const { loadExtension } = require('./harness.cjs');
const { fakeCore, fakeHost } = require('./fake-herdr.cjs');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_PATH);

async function inspect(page, label) {
  const conditions = await page.evaluate(() => {
    const all = selector => [...document.querySelectorAll(selector)];
    const rect = selector => document.querySelector(selector).getBoundingClientRect();
    const visible = b => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden';
    const menus = all('#mainMenuTabs button');
    const input = document.getElementById('promptInput');
    const text = document.createElement('canvas').getContext('2d');
    text.font = getComputedStyle(input).font;
    const small = all('#screenSeg button,#mainMenuTabs button,#liveOpenBtn,#customCmdList button,#dock button,.nav-actions button')
      .filter(visible).filter(b => {
        const r = b.getBoundingClientRect();
        return r.width < 43.9 || r.height < 43.9;
      }).map(b => b.id || b.innerText);
    return {
      pageFits: document.documentElement.scrollWidth <= innerWidth + 1,
      inputFits: text.measureText(input.placeholder).width <= input.clientWidth + 1,
      menuFits: rect('#mainMenuTabs').bottom <= rect('#dock').top + 1,
      targets: menus.filter(b => b.getAttribute('aria-pressed') === 'true').length,
      collapsed: document.body.classList.contains('phone-layout') && !document.querySelector('.remote-layout.tools-open'),
      panels: menus.every(b => document.getElementById(b.getAttribute('aria-controls'))?.id === 'pane-' + b.dataset.tab),
      selected: ['#screenSeg', '#targetSeg'].map(id => all(id + ' [aria-pressed=true]').length),
      named: all('button').filter(visible).every(b => b.textContent.trim() || b.getAttribute('aria-label') || b.title),
      small
    };
  });
  assert.ok(conditions.pageFits, label + ' 가로 넘침');
  assert.ok(conditions.inputFits, label + ' 입력 안내 잘림');
  assert.ok(conditions.menuFits, label + ' 메뉴와 입력창이 겹침');
  assert.deepEqual(conditions.small, [], label + ' 터치 영역');
  assert.equal(conditions.targets, conditions.collapsed ? 0 : 1, label + ' 활성 메뉴');
  assert.equal(conditions.panels, true, label + ' 메뉴와 패널 연결');
  assert.deepEqual(conditions.selected, [1, 1], label + ' 화면 및 입력 대상 선택');
  assert.equal(conditions.named, true, label + ' 버튼 이름');
}

async function check(browser, url, width, height, colorScheme) {
  const label = [browser.browserType().name(), width, height, colorScheme].join(' ');
  // 이 시험은 page.route로 응답을 바꾼다. 서비스 워커 복구는 browser-offline에서 따로 검증한다.
  const page = await browser.newPage({
    serviceWorkers: 'block',
    viewport: { width, height }, colorScheme, reducedMotion: 'reduce',
    isMobile: width < 1024, hasTouch: true, deviceScaleFactor: 1
  });
  page.setDefaultTimeout(7000);
  const errors = [], actions = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/action', route => {
    actions.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true } });
  });
  await page.route('**/api/push/**', route => route.fulfill({ json: { enabled: false } }));
  let failed = true;
  await page.route('**/api/screenshot?*', route => failed ? route.fulfill({ status: 503 }) :
    route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"/>' }));
  try {
    await page.goto(url);
    await page.waitForFunction(() => window.AgentWorkspaceUI?.hasTarget);
    await page.waitForFunction(() => document.getElementById('termText').innerText.includes('초록 글'));
    assert.equal(await page.locator('.nav h1').textContent(), 'Herdr');
    await inspect(page, label);
    const target = page.locator('#dockTargetText');
    const initial = await target.textContent();
    assert.ok(initial.includes('홈페이지'), label);
    await page.locator('#targetSeg [data-v=pc]').tap();
    assert.ok(await page.locator('#attachBtn').isHidden());
    assert.notEqual(await target.textContent(), initial);
    await page.locator('#targetSeg [data-v=term]').tap();
    assert.equal(await target.textContent(), initial);
    assert.ok(await page.locator('#attachBtn').isVisible());
    await page.locator('#liveBtn').tap();
    for (const mode of ['mon1', 'mon2', 'text']) {
      await page.locator('#screenSeg [data-v=' + mode + ']').tap();
      const pc = mode !== 'text';
      assert.equal(await page.locator('#targetSeg [aria-pressed=true]').getAttribute('data-v'), pc ? 'pc' : 'term');
      assert.equal(await page.locator('#attachBtn').isHidden(), pc);
      assert.equal((await target.textContent()) === initial, !pc);
      if (mode === 'mon1') {
        await page.locator('#retryScreen').waitFor();
        failed = false;
        await page.locator('#retryScreen').tap();
        await page.waitForFunction(() => document.getElementById('screenImg').naturalWidth > 0);
        assert.ok(await page.locator('#placeholder').isHidden());
      }
    }
    await page.locator('#liveBtn').tap();
    await page.locator('#quickKeysToggle').tap();
    await inspect(page, label + ' 빠른 키 전환');
    await page.locator('#quickKeysToggle').tap();
    await inspect(page, label + ' 채팅 복귀');
    const full = page.locator('#fsBar');
    await page.locator('#screenToolbar .icon-btn').tap();
    await full.waitFor();
    assert.ok(await page.locator('#fsClickBtn').isHidden());
    await page.locator('#fsLatest').tap();
    await full.getByRole('button', { name: '숨기기' }).tap();
    await page.locator('.fs-reveal').tap();
    await page.locator('#fsScreenSeg [data-v=mon1]').tap();
    assert.ok(await page.locator('#fsLatest').isHidden());
    assert.ok(await page.locator('#fsDragBtn').isVisible());
    assert.ok(await full.evaluate(bar => [...bar.querySelectorAll('button')].every(b => {
      const r = b.getBoundingClientRect();
      return !r.width || (r.height >= 44 && r.width >= 44 && r.left >= 0 && r.right <= innerWidth + 1);
    })), label + ' 전체화면 버튼 크기');
    await page.locator('#fsScreenSeg [data-v=text]').tap();
    await full.locator('.close').tap();
    await full.waitFor({ state: 'hidden' });

    const open = async name => {
      await page.locator('#mainMenuTabs [data-tab=' + name + ']').tap();
      await page.locator('#pane-' + name).waitFor({ state: 'visible' });
      await page.waitForFunction(id => {
        const el = document.getElementById('pane-' + id);
        const nav = document.getElementById('mainMenuTabs').getBoundingClientRect();
        const dock = document.getElementById('dock').getBoundingClientRect();
        return el.getBoundingClientRect().top < dock.top - 40 && nav.bottom <= dock.top;
      }, name);
      await inspect(page, label + ' ' + name);
    };
    await open('cmd');
    if (await page.locator('#cmdSwitch').isVisible()) await page.locator('#cmdSwitch [data-v=copy]').tap();
    await page.locator('#pane-cmd button[onclick="startPartialSelect()"]').tap();
    assert.equal(await page.locator('#screenSeg [aria-pressed=true]').getAttribute('data-v'), 'mon1');
    assert.equal(await page.locator('#clickSeg [aria-pressed=true]').getAttribute('data-v'), 'select');
    assert.equal(await target.textContent(), initial);
    await page.locator('#screenSeg [data-v=text]').tap();
    await open('cmd');
    if (await page.locator('#cmdSwitch').isVisible()) await page.locator('#cmdSwitch [data-v=saved]').tap();
    const input = page.locator('#customCmdInput');
    await input.fill('/review');
    await input.press('Enter');
    const buttons = page.locator('#customCmdList button');
    const remove = page.getByRole('button', { name: /review.*(삭제|지우기|제거)|(삭제|지우기|제거).*review/ });
    await remove.waitFor();
    assert.equal(await buttons.filter({ hasText: '/review' }).count(), 1);
    page.on('dialog', dialog => dialog.accept());
    await remove.focus();
    await page.keyboard.press('Enter');
    await remove.waitFor({ state: 'detached' });
    assert.equal(actions.length, 0, label + ' 삭제할 때 명령 전송');
    await buttons.filter({ hasText: '/compact' }).first().tap();
    await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('compact'));
    assert.deepEqual(actions.map(a => [a.action, a.text]), [['sendPrompt', '/compact']]);
    await open('key');
    await open('send');
    await open('pc');
    // 이전 알림 조회 결과가 나중에 도착해도 PC 확인창을 바꾸면 안 된다.
    await page.evaluate(() => {
      window.getPushState = () => new Promise(resolve => { window.finishQuery = resolve; });
      openNotifySheet();
    });
    await page.keyboard.press('Escape');
    await page.locator('#notifySheet').waitFor({ state: 'hidden' });
    for (const kind of ['closeAll', 'restart', 'powerOff']) {
      await page.locator('#pcList button[onclick*="' + kind + '"]').tap();
      const dialog = page.locator('#notifySheet');
      await dialog.waitFor();
      if (kind === 'closeAll') await page.evaluate(() => window.finishQuery('off'));
      assert.equal(await dialog.evaluate(d => d.contains(document.activeElement) && document.activeElement.textContent), '취소');
      await dialog.getByRole('button', { name: '취소' }).tap();
      await dialog.waitFor({ state: 'hidden' });
    }
    assert.equal(actions.length, 1, label + ' 취소한 PC 명령 전송');
    await open('agent');
    await page.locator('#wsNew').tap();
    await page.locator('#wsDialog').waitFor();
    await page.locator('#wsCancel').tap();
    assert.deepEqual(errors, []);
    console.log(label + ' 통과');
  } finally { await page.close(); }
}

(async () => {
  const core = fakeCore();
  core.record({ labels: { where: '개발 / 홈페이지 수정' } });
  core.record({ labels: { where: '문서 / 이번 주 작업 보고서에서 빠진 내용을 확인하고 문장을 다시 정리하기' } });
  const host = fakeHost(core);
  const app = await loadExtension(undefined, undefined, host.api);
  try {
    for (const engine of [webkit, chromium]) {
      const executablePath = engine === chromium ? process.env.CHROMIUM_PATH : undefined;
      const browser = await engine.launch({ executablePath });
      try {
        for (const [w, h, theme] of [[320, 568, 'light'], [390, 844, 'dark'], [568, 320, 'light'], [844, 390, 'dark'], [768, 1024, 'light']]) {
          await check(browser, app.url, w, h, theme);
        }
      } finally { await browser.close(); }
    }
  } finally { host.stop(); await app.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
