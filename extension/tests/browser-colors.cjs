// 채팅 보기 글자색: 검은 바탕용 색을 보내는 앱(freebuff·opencode)도 흰 바탕에서 읽혀야 한다.
const assert = require('node:assert/strict');
const { loadExtension } = require('./harness.cjs');
(async () => {
  const { chromium, webkit } = require(process.env.PLAYWRIGHT_PATH);
  const app = await loadExtension();
  try {
    for (const launch of [() => chromium.launch({ executablePath: process.env.CHROMIUM_PATH }), () => webkit.launch()]) {
      const browser = await launch();
      try {
        const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
        const errors = []; page.on('pageerror', e => errors.push(e.message));
        await page.goto(app.url);
        // 글마다 [실제 바탕과의 대비, 글자색, 바탕색]
        const look = lines => page.evaluate(lines => {
          renderTextLines({ lines, w: 80 });
          return Object.fromEntries([...document.querySelectorAll('#termText span')].map(s => {
            const c = getComputedStyle(s), rgb = v => v.match(/[\d.]+/g).map(Number), bg = rgb(c.backgroundColor)[3] === 0 ? [255, 255, 255] : rgb(c.backgroundColor);
            return [s.textContent, [contrastOf(lightOf(rgb(c.color)), lightOf(bg)) * Number(c.opacity), c.color, c.backgroundColor]];
          }));
        }, lines);
        const free = await look([[['본문', '#f1f5f9']], [['보조', '#acb3bf']], [['초록', '#9efc62']], [['코드', '#ff8534', '#374151', 1]], [['흐림', null, null, 2]], [['흐린 회색', '#acb3bf', null, 2]],
          [['진한 글', '#153c35']], [['번호 색', 15]], [['뒤집힘', '#f1f5f9', '#1e1e2e', 16]], [['바탕만', null, '#202327']], [['────', '#d0d8d6']]]);
        for (const [text, [ratio]] of Object.entries(free)) if (text !== '────') assert.ok(ratio >= 4.45, `${text} ${ratio}`);
        assert.ok(free['본문'][0] > free['보조'][0] + 3); // 본문과 보조 글이 여전히 구분된다
        assert.equal(free['진한 글'][1], 'rgb(21, 60, 53)'); // 이미 잘 보이는 색은 바꾸지 않는다
        assert.equal(free['────'][1], 'rgb(208, 216, 214)');
        const [r, g, b] = free['초록'][1].match(/\d+/g).map(Number);
        assert.ok(g > r && g > b); // 초록은 초록으로 남는다
        // 화면 전체를 어둡게 칠하는 앱
        const pad = [[' '.repeat(80), '#cdd6f4', '#1e1e2e']];
        const open = await look([pad, pad, pad, [['입력칸 회색', '#9399b2', '#11111b'], ['▀▀', '#11111b', '#1e1e2e']], [['바탕 위 회색', '#9399b2', '#1e1e2e'], ['제목', '#cdd6f4', '#1e1e2e', 1]]]);
        assert.ok(open['입력칸 회색'][0] >= 4.45 && open['바탕 위 회색'][0] >= 4.45 && open['제목'][0] > 9, JSON.stringify(open));
        assert.deepEqual([open['바탕 위 회색'][2], open['입력칸 회색'][2], open['▀▀'][1]], ['rgba(0, 0, 0, 0)', 'rgb(236, 238, 242)', 'rgb(236, 238, 242)']);
        assert.deepEqual(errors, []);
      } finally { await browser.close(); }
    }
    console.log('Color checks passed.');
  } finally { await app.close(); }
})().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
