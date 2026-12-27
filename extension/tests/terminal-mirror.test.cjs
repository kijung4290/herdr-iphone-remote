const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { TerminalMirror } = require('../terminal-mirror');
const { loadExtension } = require('./harness.cjs');

function fakeWindow() {
  const handlers = { data: [], dims: [], close: [] };
  const on = list => fn => { list.push(fn); return { dispose() {} }; };
  return {
    handlers,
    window: { onDidWriteTerminalData: on(handlers.data), onDidChangeTerminalDimensions: on(handlers.dims), onDidCloseTerminal: on(handlers.close) }
  };
}
async function settle(mirror, term) {
  const m = mirror.mirrors.get(term);
  await new Promise(r => m.term.write('', r));
}
const text = line => line.map(run => run[0]).join('');

test('mirror replays cursor redraws, keeps colors, and joins wrapped lines for phone-width reflow', async () => {
  const fake = fakeWindow();
  const mirror = new TerminalMirror(fake);
  const subs = [];
  assert.equal(mirror.start(subs), true);
  const term = { name: 'codex', dimensions: { columns: 20, rows: 6 } };
  const emit = data => fake.handlers.data.forEach(fn => fn({ terminal: term, data }));
  emit('작업 중...\r\n');
  emit('\x1b[1A\r\x1b[2K\x1b[32m완료\x1b[0m 했어요\r\n');
  emit('abcdefghij klmnopqrstuvwxyz\r\n'); // 20칸을 넘어 PC 터미널에서 줄이 넘어간다
  await settle(mirror, term);
  const snap = mirror.snapshot(term, -1);
  assert.equal(snap.available, true);
  assert.deepEqual(snap.lines.map(text), ['완료 했어요', 'abcdefghij klmnopqrstuvwxyz']);
  assert.equal(snap.lines[0][0][1], 2); // 초록(팔레트 2)
  assert.deepEqual(mirror.snapshot(term, snap.version), { available: true, version: snap.version, unchanged: true });

  term.dimensions = { columns: 40, rows: 6 }; // VS Code는 이벤트 전에 값을 바꿔 둔다
  fake.handlers.dims.forEach(fn => fn({ terminal: term, dimensions: term.dimensions }));
  assert.equal(mirror.mirrors.get(term).term.cols, 40);
  fake.handlers.close.forEach(fn => fn(term));
  assert.equal(mirror.mirrors.has(term), false);
  assert.deepEqual(mirror.snapshot(term, -1).lines, []);
});

test('mirror follows the real terminal width and keeps full-screen app rows apart', async () => {
  const fake = fakeWindow();
  const mirror = new TerminalMirror(fake);
  assert.equal(mirror.start([]), true);
  // 처음엔 크기를 모르다가(기본 120칸) 크기 이벤트 없이 실제 폭이 정해진 경우
  const term = { name: 'claude', dimensions: undefined };
  const emit = data => fake.handlers.data.forEach(fn => fn({ terminal: term, data }));
  emit('시작\r\n');
  await settle(mirror, term);
  term.dimensions = { columns: 30, rows: 4 };
  // 전체 화면 앱: 왼쪽 대화, 오른쪽 25칸부터 대시보드
  emit('\x1b[?1049h\x1b[H\x1b[2J');
  emit('\x1b[1;1H대화 첫 줄\x1b[1;25H│ 요청');
  emit('\x1b[2;1Habcdefghijklmnopqrstuvwxyz0123'); // 30칸을 꽉 채움
  emit('\x1b[3;1H셋째 줄\x1b[3;25H│ 캐시');
  await settle(mirror, term);
  const snap = mirror.snapshot(term, -1);
  assert.equal(snap.cols, 30);
  assert.equal(snap.sized, true);
  assert.equal(snap.alt, true);
  assert.deepEqual(snap.lines.map(text), [
    '대화 첫 줄              │ 요청',
    'abcdefghijklmnopqrstuvwxyz0123',
    '셋째 줄                 │ 캐시'
  ]);
});

test('mirror learns a wider width from cursor positions when VS Code reports a wrong size', async () => {
  const fake = fakeWindow();
  const mirror = new TerminalMirror(fake);
  assert.equal(mirror.start([]), true);
  // VS Code는 20칸이라는데 앱은 30칸 화면에 그린다 (실제로 80칸이라는데 113칸에 쓰던 경우)
  const term = { name: 'claude', dimensions: { columns: 20, rows: 6 } };
  const emit = data => fake.handlers.data.forEach(fn => fn({ terminal: term, data }));
  emit('\x1b[?1049h\x1b[H\x1b[2J');
  emit('\x1b[1;1H왼쪽 대화\x1b[1;22H│ 옆 창 30칸');
  emit('\x1b[2;1H두 번째 줄\x1b[22G│\x1b[24G\x1b[2m캐시 9\x1b[0m');
  await settle(mirror, term);
  const snap = mirror.snapshot(term, -1);
  assert.equal(snap.cols, 33);
  assert.deepEqual(snap.lines.map(text), ['왼쪽 대화' + ' '.repeat(12) + '│ 옆 창 30칸', '두 번째 줄' + ' '.repeat(11) + '│ 캐시 9']);
});

test('full-screen app with a side panel sends the main pane and the side panel apart', async () => {
  const fake = fakeWindow();
  const mirror = new TerminalMirror(fake);
  assert.equal(mirror.start([]), true);
  const term = { name: 'claude', dimensions: { columns: 40, rows: 6 } };
  const emit = data => fake.handlers.data.forEach(fn => fn({ terminal: term, data }));
  emit('\x1b[?1049h\x1b[H\x1b[2J');
  const rows = [['● 답변 첫 줄', '요청 5'], ['  이어지는 답변', '캐시 90%'], ['', '컨텍스트'], ['❯ 입력', '5시간 한도']];
  rows.forEach(([left, right], i) => emit(`\x1b[${i + 1};1H${left}\x1b[${i + 1};29H│ ${right}`));
  await settle(mirror, term);
  const snap = mirror.snapshot(term, -1);
  assert.deepEqual(snap.lines.map(text), ['● 답변 첫 줄', '  이어지는 답변', '', '❯ 입력']);
  assert.deepEqual(snap.side.map(text), [' 요청 5', ' 캐시 90%', ' 컨텍스트', ' 5시간 한도']);
});

test('neededSize reads absolute cursor columns and the text written after them', () => {
  const { neededSize } = require('../terminal-mirror');
  assert.deepEqual(neededSize('\x1b[113G\x1b[37m5'), { cols: 113, rows: 0 });
  assert.deepEqual(neededSize('\x1b[24;1H입력'), { cols: 4, rows: 24 });
  assert.deepEqual(neededSize('\x1b[5H'), { cols: 0, rows: 5 });
  assert.deepEqual(neededSize('그냥 글자'), { cols: 0, rows: 0 });
});

test('mirror reports the proposal as off when VS Code refuses the API', () => {
  // VS Code는 제안 API 함수를 돌려주고, 구독하려고 호출할 때 예외를 던진다
  const refuse = () => { throw new Error("Extension CANNOT use API proposal: terminalDataWriteEvent"); };
  for (const win of [{ onDidWriteTerminalData: refuse, onDidCloseTerminal() {} }, { get onDidWriteTerminalData() { return refuse(); } }, {}]) {
    const mirror = new TerminalMirror({ window: win });
    assert.equal(mirror.start([]), false);
    assert.deepEqual(mirror.snapshot({}, -1), { available: false, reason: 'proposal' });
  }
});

test('terminal-text route and shift keys reach the selected terminal', async t => {
  const ext = await loadExtension();
  t.after(() => ext.close());
  const session = ext.workspace.create({ agentId: 'codex', title: '키 확인' });
  const get = url => new Promise((resolve, reject) => http.get(ext.url + url, res => {
    let body = ''; res.on('data', c => { body += c; }); res.on('end', () => resolve(JSON.parse(body)));
  }).on('error', reject));
  // 하네스의 가짜 VS Code에는 제안 API가 없으므로 꺼짐으로 답해야 한다
  const off = await get('/api/terminal-text?id=' + session.id + '&since=-1');
  assert.equal(off.available, false);
  const missing = await get('/api/terminal-text?id=nope');
  assert.equal(missing.ok, false);
  for (const key of ['shiftleft', 'shiftright', 'shifttab', 'backspace', 'delete', 'home', 'end']) {
    const res = await fetch(ext.url + '/api/action', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'key', key, terminalId: session.id })
    });
    assert.equal((await res.json()).ok, true);
  }
  const sent = ext.vscode.window.terminals[0].sent.slice(-7).map(s => s.text);
  assert.deepEqual(sent, ['\x1b[1;2D', '\x1b[1;2C', '\x1b[Z', '\x7f', '\x1b[3~', '\x1b[H', '\x1b[F']);
});
