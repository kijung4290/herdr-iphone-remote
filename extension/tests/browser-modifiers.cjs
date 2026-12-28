// 가짜 PC 일꾼에 도착한 순서로 노트북 키와 화면 버튼이 섞인 경우를 검사한다.
const assert = require('node:assert/strict');
const { loadExtension, liveLog } = require('./harness.cjs');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_PATH);

async function check(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1180, height: 760 }, hasTouch: true });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const key = code => page.locator('#live [data-mod="' + code + '"]');
  const shift = key('ShiftLeft'), control = key('ControlLeft');
  const expectLines = async expected => {
    const lines = () => liveLog.filter(s => /^[kbtwx]( |$)/.test(s));
    for (let i = 0; i < 150 && lines().length < expected.length; i++) await page.waitForTimeout(20);
    await page.waitForTimeout(35);
    assert.deepEqual(lines(), expected);
    liveLog.length = 0;
  };
  const pair = (vk, ext = 0) => ['k ' + vk + ' ' + ext + ' 1', 'k ' + vk + ' ' + ext + ' 0'];
  const modified = (vk, ...events) => ['k ' + vk + ' 0 1', ...events, 'k ' + vk + ' 0 0'];
  try {
    await page.goto(url);
    await page.locator('#liveOpenBtn').click();
    await page.waitForFunction(() => document.getElementById('liveCanvas').width === 200);
    await page.locator('#liveMore').click();
    liveLog.length = 0;
    await page.keyboard.press('Shift+Digit1');
    await expectLines(modified(160, ...pair(49)));
    await page.keyboard.down('ShiftRight');
    assert.equal(await shift.getAttribute('aria-pressed'), 'true');
    await page.locator('#liveKeyGroup0 [aria-label="오른쪽"]').click();
    await page.keyboard.press('KeyA');
    await page.keyboard.up('ShiftRight');
    await expectLines(modified(161, ...pair(39, 1), ...pair(65)));
    await shift.click();
    await page.keyboard.press('Tab');
    await page.keyboard.press('KeyB');
    await expectLines([...modified(160, ...pair(9)), ...pair(66)]);
    assert.equal(await shift.getAttribute('aria-pressed'), 'false');
    await control.click();
    await shift.click();
    await page.keyboard.press('ArrowRight');
    await expectLines(modified(162, ...modified(160, ...pair(39, 1))));
    await shift.click();
    const stage = await page.locator('#liveStage').boundingBox();
    await page.mouse.move(stage.x + 100, stage.y + 50);
    await page.mouse.down();
    await page.mouse.move(stage.x + 140, stage.y + 80);
    await page.mouse.up();
    await expectLines(modified(160, 'b 0 1', 'b 0 0'));
    await page.evaluate(() => {
      document.activeElement.blur();
      for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { key: 'ArrowLeft', shiftKey: true }));
    });
    await expectLines(modified(160, ...pair(37, 1)));
    await key('AltLeft').tap();
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await page.keyboard.press('F2');
    await expectLines(['x', ...pair(113)]);
    await page.locator('#liveType').tap();
    await shift.tap();
    await page.keyboard.press('ArrowLeft');
    await expectLines(modified(160, ...pair(37, 1)));
    await shift.tap();
    await page.keyboard.insertText('/');
    await expectLines(modified(160, ...pair(191)));
    await page.locator('#liveTypeDone').tap();
    await page.keyboard.press('Shift+ArrowDown');
    await expectLines(modified(160, ...pair(40, 1)));
    await page.evaluate(() => {
      const fire = (type, key, code, location = 0) => window.dispatchEvent(new KeyboardEvent(type, { key, code, location }));
      fire('keydown', 'Shift', 'Shift', 2);
      fire('keydown', 'Tab', 'Tab');
      fire('keyup', 'Tab', 'Tab');
      fire('keyup', 'Shift', 'Shift', 2);
    });
    await expectLines(modified(161, ...pair(9)));
    await page.evaluate(() => {
      const root = document.getElementById('live');
      root.requestFullscreen = async () => { throw new Error('test'); };
      document.getElementById('liveFull').click();
    });
    await page.waitForFunction(() => document.getElementById('liveNotice').textContent.includes('전체화면을 열 수 없어요'));
    assert.deepEqual(errors, []);
    console.log(browser.browserType().name(), '실물 키보드, 화면 버튼, 드래그, 초점 복귀 통과');
  } finally { await page.close(); }
}

(async () => {
  const app = await loadExtension();
  try {
    for (const engine of [chromium, webkit]) {
      const browser = await engine.launch({ executablePath: engine === chromium ? process.env.CHROMIUM_PATH : undefined });
      try { await check(browser, app.url); } finally { await browser.close(); }
    }
  } finally { await app.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
