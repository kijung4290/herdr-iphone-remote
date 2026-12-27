// 직접 조작 화면을 실제 브라우저에서 확인 (가짜 일꾼). 실행 방법은 browser-smoke.cjs와 같다.
const assert = require('node:assert/strict');
const path = require('path');
const { loadExtension, liveLog } = require('./harness.cjs');
const text = lines => lines.filter(l => l !== 'a' && l !== 'h').map(l => l.startsWith('t ') ? 't:' + Buffer.from(l.slice(2), 'base64') : l);
(async () => {
  const { chromium } = require(process.env.PLAYWRIGHT_PATH);
  const app = await loadExtension();
  let browser;
  const wait = async (f, what) => { for (let i = 0; i < 150; i++) { if (await f()) return; await new Promise(r => setTimeout(r, 20)); } assert.fail(what + ' / ' + JSON.stringify(text(liveLog))); };
  try {
    browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
    const start = async options => {
      const context = await browser.newContext(options), page = await context.newPage();
      page.errors = []; page.on('pageerror', e => page.errors.push(e.message));
      await page.goto(app.url);
      await page.locator('#liveOpenBtn').click();
      await page.waitForFunction(() => document.getElementById('liveCanvas').width === 200);
      await wait(() => liveLog.some(l => l.startsWith('s ')), 'connected');
      liveLog.length = 0;
      return { page, context };
    };
    // 노트북: 마우스와 키가 그대로 간다
    {
      const { page, context } = await start({ viewport: { width: 1280, height: 800 } });
      const b = await page.locator('#liveCanvas').boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.down(); await page.mouse.move(b.x + b.width - 1, b.y + b.height - 1); await page.mouse.up();
      await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2, { button: 'right' });
      await page.mouse.wheel(0, 100);
      await page.keyboard.press('Control+c');
      await wait(() => liveLog.includes('k 162 0 0'), 'ctrl up');
      const l = text(liveLog);
      assert.ok(l.indexOf('b 0 1') >= 0 && l.indexOf('b 0 1') < l.indexOf('b 0 0'));
      assert.ok(l.includes('b 1 1') && l.includes('b 1 0') && l.includes('w 0 -120'));
      assert.deepEqual(l.filter(x => x.startsWith('k ')), ['k 162 0 1', 'k 67 0 1', 'k 67 0 0', 'k 162 0 0']);
      const [, mx, my] = l.find(x => x.startsWith('m ')).split(' ').map(Number);
      assert.ok(Math.abs(mx - 32768) < 400 && Math.abs(my - 32768) < 400);
      // 키를 누른 채 창을 벗어나면 모두 뗀다
      await page.keyboard.down('Shift');
      await page.evaluate(() => window.dispatchEvent(new Event('blur')));
      await wait(() => liveLog.includes('x'), 'release on blur');
      await page.screenshot({ path: path.join(__dirname, 'artifacts', 'live-laptop.png') });
      await page.locator('#liveExit').click();
      await wait(() => liveLog.includes('released'), 'worker stopped');
      assert.equal(await page.locator('#live').isVisible(), false);
      assert.deepEqual(page.errors, []);
      await context.close();
    }
    // 휴대폰
    {
      const { page, context } = await start({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      const b = await page.locator('#liveCanvas').boundingBox();
      const cdp = await context.newCDPSession(page);
      const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
      const v = await page.locator('#liveStage').boundingBox(), cx = v.x + v.width / 2, cy = v.y + v.height / 2;
      const take = async (what, ok) => { await wait(() => ok(text(liveLog)), what); await page.waitForTimeout(60); const l = text(liveLog); liveLog.length = 0; return l; };
      // 세워 든 휴대폰에서는 처음부터 확대되어 있다
      assert.ok(b.width > 390 * 1.5, 'starts zoomed');
      const quick = async (x, y) => { await touch('touchStart', [[x, y]]); await touch('touchEnd', []); };
      await quick(cx, cy);
      let l = await take('tap', x => x.includes('b 0 0'));
      assert.deepEqual(l.map(x => x[0]), ['m', 'b', 'b']);
      // 더블클릭: 두 번째가 어긋나도 커서를 옮기지 않아 같은 자리에서 두 번 눌린다
      await page.waitForTimeout(400);
      await quick(cx, cy); await page.waitForTimeout(120); await quick(cx + 14, cy - 12);
      l = await take('double tap', x => x.filter(v => v === 'b 0 0').length === 2);
      assert.deepEqual(l.map(x => x[0] === 'm' ? 'm' : x), ['m', 'b 0 1', 'b 0 0', 'b 0 1', 'b 0 0']);
      await page.waitForTimeout(400);
      // 손끝이 조금 흔들려도 누른 것
      await touch('touchStart', [[cx, cy]]); await touch('touchMove', [[cx + 6, cy + 6]]); await touch('touchEnd', []);
      l = await take('wobble', x => x.includes('b 0 0'));
      assert.deepEqual(l.map(x => x[0]), ['m', 'b', 'b']);
      await touch('touchStart', [[cx, cy]]); await page.waitForTimeout(620); await touch('touchEnd', []);
      l = await take('long press', x => x.length >= 3);
      assert.deepEqual(l.slice(1), ['b 1 1', 'b 1 0'], 'long press is the right button');
      await touch('touchStart', [[cx, cy]]); await page.waitForTimeout(520); for (let i = 1; i <= 6; i++) await touch('touchMove', [[cx + i * 10, cy]]); await touch('touchEnd', []);
      l = await take('hold and drag', x => x.includes('b 0 0'));
      assert.equal(l[1], 'b 0 1'); assert.equal(l.at(-1), 'b 0 0'); assert.ok(!l.some(x => x.startsWith('b 1')));
      // 그냥 밀면 화면만 움직이고 PC에는 아무 단추도 눌리지 않는다
      const left = (await page.locator('#liveCanvas').boundingBox()).x;
      await touch('touchStart', [[cx, cy]]); for (let i = 1; i <= 6; i++) await touch('touchMove', [[cx - i * 10, cy]]); await touch('touchEnd', []);
      await page.waitForTimeout(80);
      assert.ok((await page.locator('#liveCanvas').boundingBox()).x < left - 40, 'pan');
      assert.deepEqual(text(liveLog), []);
      await touch('touchStart', [[cx - 40, cy], [cx + 40, cy]]); for (let i = 1; i <= 10; i++) await touch('touchMove', [[cx - 40, cy - i * 10], [cx + 40, cy - i * 10]]); await touch('touchEnd', []);
      l = await take('scroll', x => x.some(v => v.startsWith('w ')));
      assert.ok(l.filter(x => x.startsWith('w ')).every(x => Number(x.split(' ')[2]) < 0) && !l.some(x => x.startsWith('b ')));
      const before = (await page.locator('#liveCanvas').boundingBox()).width;
      await touch('touchStart', [[cx - 20, cy], [cx + 20, cy]]); for (let i = 1; i <= 10; i++) await touch('touchMove', [[cx - 20 - i * 4, cy], [cx + 20 + i * 4, cy]]); await touch('touchEnd', []);
      assert.ok((await page.locator('#liveCanvas').boundingBox()).width > before * 1.5, 'pinch zoom');
      assert.deepEqual(text(liveLog), []);

      // 아이폰 한글: 조합 신호 없이 글자가 바뀌어 들어오는 경우
      await page.locator('#liveType').tap();
      const type = steps => page.evaluate(async list => {
        const box = document.getElementById('liveKeys');
        for (const v of list) { box.value = '\u200b\u200b' + v; box.dispatchEvent(new InputEvent('input', { bubbles: true })); await new Promise(r => setTimeout(r, 30)); }
      }, steps);
      await type(['ㅎ', '하', '한', '한ㄱ', '한그', '한글', '한글 ', '한글 o', '한글 ok']);
      l = await take('korean', x => x.includes('t:k'));
      assert.deepEqual(l, ['t:한', 't:글 ', 't:o', 't:k']);
      // 천천히 쳐서 이미 보낸 글자가 바뀌면 지우고 다시 넣는다
      await page.locator('#liveTypeDone').tap(); await page.locator('#liveType').tap(); liveLog.length = 0;
      await type(['하']); await take('hold', x => x.includes('t:하')); await type(['한']);
      l = await take('fix', x => x.includes('t:한'));
      assert.deepEqual(l, ['k 8 0 1', 'k 8 0 0', 't:한']);
      // 빈 칸에서 지우기, Ctrl+한글 자모 단축키, 특수 키
      await page.locator('#liveTypeDone').tap(); await page.locator('#liveType').tap(); liveLog.length = 0;
      await page.evaluate(() => { const b = document.getElementById('liveKeys'); b.value = '\u200b'; b.dispatchEvent(new InputEvent('input')); });
      assert.deepEqual(await take('backspace', x => x.length >= 2), ['k 8 0 1', 'k 8 0 0']);
      await page.locator('#liveKeyBar button', { hasText: 'Ctrl' }).tap(); await type(['ㅊ']);
      assert.deepEqual(await take('ctrl c', x => x.includes('k 162 0 0')), ['k 162 0 1', 'k 67 0 1', 'k 67 0 0', 'k 162 0 0']);
      await page.locator('#liveKeyBar button', { hasText: 'Esc' }).tap();
      assert.deepEqual(await take('esc', x => x.length >= 2), ['k 27 0 1', 'k 27 0 0']);
      assert.equal(await page.evaluate(() => document.activeElement.id), 'liveKeys', 'keyboard stays up');
      assert.ok(await page.locator('#liveKeys').isVisible() && !await page.locator('#liveMainBar').isVisible());
      // 화면을 눌러도 키보드가 내려가지 않는다
      await page.locator('#liveStage').tap({ position: { x: 100, y: 200 } });
      assert.equal(await page.evaluate(() => document.activeElement.id), 'liveKeys', 'keyboard stays after tapping the screen');
      await type(['안녕하세', '안녕하세요']);
      await page.screenshot({ path: path.join(__dirname, 'artifacts', 'live-phone.png') });
      await page.locator('#liveTypeDone').tap();
      assert.ok(await page.evaluate(() => { const b = document.getElementById('liveMainBar'); return b.clientWidth > 0 && b.scrollWidth <= b.clientWidth; }), 'all buttons fit');
      // 터치패드 방식과 모니터 전환
      await page.locator('#livePad').tap(); liveLog.length = 0;
      const place = () => page.evaluate(() => { const c = document.getElementById('liveCanvas').getBoundingClientRect(), d = document.getElementById('liveDotCursor').getBoundingClientRect(); return { x: c.x, y: c.y, w: c.width, h: c.height, dx: d.x + d.width / 2, dy: d.y + d.height / 2 }; });
      const hits = async (line, x, y, what) => { const p = await place(), [, mx, my] = line.split(' ').map(Number); assert.ok(Math.abs(p.x + mx / 65535 * p.w - x) < 2 && Math.abs(p.y + my / 65535 * p.h - y) < 2, what + ' ' + JSON.stringify([p.x + mx / 65535 * p.w, p.y + my / 65535 * p.h, x, y])); };
      const line = async (points) => { await touch('touchStart', [points[0]]); for (const p of points.slice(1)) await touch('touchMove', [p]); };
      const steps = (x1, y1, x2, y2, n = 6) => Array.from({ length: n + 1 }, (_, i) => [x1 + (x2 - x1) * i / n, y1 + (y2 - y1) * i / n]);
      const kinds = l => l.map(x => x[0] === 'm' ? 'm' : x);
      // 밀면 커서가 손가락 바로 아래에서 똑같이 움직인다 (단추는 눌리지 않는다)
      let p0 = await place();
      await line(steps(cx, cy, cx + 60, cy + 30)); await page.waitForTimeout(60);
      let p1 = await place(); assert.ok(Math.hypot(p1.dx - cx - 60, p1.dy - cy - 30) < 2, 'the pointer is under the finger');
      assert.equal(await page.locator('#liveDotCursor').getAttribute('class'), 'slide');
      await touch('touchEnd', []); l = await take('pad move', x => x.length >= 2);
      assert.ok(l.every(x => x.startsWith('m '))); await hits(l[0], cx, cy, 'slide start'); await hits(l.at(-1), cx + 60, cy + 30, 'slide end');
      p1 = await place(); assert.deepEqual([p1.x, p1.y], [p0.x, p0.y], 'the view stays still');
      // 맞춰 둔 커서 옆을 잡고 밀면 그 간격을 지킨 채 움직인다. 커서를 톡 치면 커서 자리를 누른다.
      await line(steps(p1.dx + 10, p1.dy + 18, p1.dx - 40, p1.dy + 18)); await touch('touchEnd', []); l = await take('slide the pointer', x => x.length >= 2);
      await hits(l.at(-1), p1.dx - 50, p1.dy, 'keeps the gap');
      p1 = await place(); await page.waitForTimeout(400); await quick(p1.dx + 12, p1.dy + 10); assert.deepEqual(await take('tap the pointer', x => x.includes('b 0 0')), ['b 0 1', 'b 0 0']);
      // 톡 친 자리가 눌리고 화면은 움직이지 않는다. 바로 옆을 다시 쳐도 새로 친 자리.
      const fx = v.x + 60, fy = v.y + v.height * 0.3;
      for (const x of [fx, fx + 20]) { await page.waitForTimeout(400); await quick(x, fy); l = await take('pad tap', a => a.includes('b 0 0')); assert.deepEqual(kinds(l), ['m', 'b 0 1', 'b 0 0']); await hits(l[0], x, fy, 'where the finger is'); }
      p1 = await place(); assert.deepEqual([p1.x, p1.y], [p0.x, p0.y], 'the view stays still after taps'); assert.ok(Math.hypot(p1.dx - fx - 20, p1.dy - fy) < 3, 'the pointer is drawn there');
      // 꾹 누르면 잡혔다고 알려 주고, 그대로 끌면 손가락을 따라 옮겨진다
      await page.waitForTimeout(400); await touch('touchStart', [[fx, fy]]); await page.waitForTimeout(430);
      assert.match(await page.locator('#liveRing').getAttribute('class'), /hold/);
      await page.screenshot({ path: path.join(__dirname, 'artifacts', 'live-hold.png') });
      for (const p of steps(fx, fy, fx + 120, fy + 60)) await touch('touchMove', [p]);
      assert.equal(await page.locator('#liveDotCursor').getAttribute('class'), 'grab'); assert.equal(await page.locator('#liveRing').getAttribute('class'), '');
      await page.screenshot({ path: path.join(__dirname, 'artifacts', 'live-grab.png') });
      await touch('touchEnd', []); l = await take('grab', x => x.includes('b 0 0'));
      assert.deepEqual([kinds(l)[0], l[1], l.at(-1), l.filter(x => x[0] === 'b').length], ['m', 'b 0 1', 'b 0 0', 2]); await hits(l[0], fx, fy, 'grab start'); await hits(l.at(-2), fx + 120, fy + 60, 'grab end');
      assert.equal(await page.locator('#liveDotCursor').getAttribute('class'), '');
      // 화면 끝까지 끌면 확대한 화면이 저절로 밀리고, 잡은 것도 계속 따라온다
      p0 = await place(); const right = v.x + v.width - 8;
      await touch('touchStart', [[cx, cy]]); await page.waitForTimeout(430); for (const p of steps(cx, cy, right, cy)) await touch('touchMove', [p]);
      await page.waitForTimeout(500); p1 = await place(); await touch('touchEnd', []); l = await take('edge', x => x.includes('b 0 0'));
      assert.ok(p1.x < p0.x - 30, 'the view follows at the edge ' + [p0.x, p1.x]); await hits(l.at(-2), right, cy, 'still under the finger');
      // 위쪽 끝에 있던 것을 아래로 끌 때는 화면이 튀지 않는다
      p0 = await place(); await touch('touchStart', [[cx, v.y + 10]]); await page.waitForTimeout(430); for (const p of steps(cx, v.y + 10, cx, v.y + 34)) await touch('touchMove', [p]);
      await page.waitForTimeout(200); p1 = await place(); await touch('touchEnd', []); await take('top edge', x => x.includes('b 0 0')); assert.deepEqual([p1.x, p1.y], [p0.x, p0.y], 'no jump at the edge');
      // 조금 오래 누른 정도는 클릭, 더 오래 누르면 우클릭
      for (const [ms, b] of [[400, 0], [620, 1]]) { await page.waitForTimeout(400); await touch('touchStart', [[fx, fy]]); await page.waitForTimeout(ms); await touch('touchEnd', []); l = await take('hold ' + ms, x => x.length >= 3); assert.deepEqual(kinds(l), ['m', `b ${b} 1`, `b ${b} 0`]); await hits(l[0], fx, fy, 'hold place'); }
      // 더블클릭과 두 손가락 스크롤
      await page.waitForTimeout(400); await quick(cx, cy); await page.waitForTimeout(120); await quick(cx + 14, cy - 12); l = await take('pad double', x => x.filter(v => v === 'b 0 0').length === 2);
      assert.deepEqual(kinds(l), ['m', 'b 0 1', 'b 0 0', 'b 0 1', 'b 0 0']);
      await touch('touchStart', [[cx - 40, cy], [cx + 40, cy]]); for (let i = 1; i <= 10; i++) await touch('touchMove', [[cx - 40, cy - i * 10], [cx + 40, cy - i * 10]]); await touch('touchEnd', []);
      l = await take('pad scroll', x => x.some(v => v.startsWith('w '))); assert.equal(l[0][0], 'm'); assert.ok(!l.some(x => x[0] === 'b'));
      // 끌기 직후의 탭도, 한 번만 눌린 것으로 처리된다
      await line(steps(cx, cy, cx + 50, cy)); await touch('touchEnd', []); await take('pad move again', x => x.length >= 2);
      await page.locator('#liveScreen').tap();
      await wait(() => liveLog.includes('s 1'), 'monitor 2');
      await page.waitForFunction(() => document.getElementById('liveScreen').textContent === '모니터 2');
      await page.waitForTimeout(400);
      assert.equal(liveLog.filter(l => l.startsWith('s ')).length, 1);
      assert.deepEqual(page.errors, []);
      await context.close();
    }
    console.log('Live control browser checks passed.');
  } finally { if (browser) await browser.close(); await app.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
