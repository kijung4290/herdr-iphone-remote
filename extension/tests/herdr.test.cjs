const { test } = require('node:test');
const assert = require('node:assert/strict');
const { HerdrTerminals } = require('../herdr-terminals');
const { loadExtension } = require('./harness.cjs');

function fakeHerdr() {
  const calls = [];
  const h = { calls, text: '첫 줄\n\u{10EEEE}\u0305\u0305그림\n\n', fail: null };
  h.run = async args => {
    calls.push(args);
    if (h.fail) throw h.fail;
    if (args[0] === 'ls') return { terminals: [
      { address: 't1', agent: 'claude-code', cwd: 'C:\\work', state: 'live', status: 'working' },
      { address: 't2', agent: 'powershell.exe', cwd: 'C:\\work', state: 'live' },
      { address: 't3', agent: 'node', state: 'finished' }] };
    if (args[0] === 'get') return { title: args[1] === 't1' ? '홈페이지 수정' : '', cols: 84, pid: 4242, foreground: { name: args[1] === 't1' ? 'claude.exe' : 'powershell.exe' } };
    if (args[0] === 'read') return { text: h.text };
    return {};
  };
  return h;
}

test('Herdr list, text and input go through hc with stable IDs', async () => {
  const fake = fakeHerdr();
  const herdr = new HerdrTerminals({ run: fake.run });
  const [a, b, ...rest] = await herdr.list();
  assert.equal(rest.length, 0);
  assert.deepEqual([a.id, a.name, a.agent.provider, a.agent.status], ['herdr:t1', '홈페이지 수정', 'claude', 'working']);
  assert.deepEqual([b.id, b.name, b.agent], ['herdr:t2', 'powershell.exe', null]);
  const snap = await herdr.snapshot('herdr:t1', '-1');
  assert.deepEqual(snap.lines, [[['첫 줄']], [['그림']]]);
  assert.equal((await herdr.snapshot('herdr:t1', String(snap.version))).unchanged, true);
  // 전체 화면 앱은 기록을 읽으면 PC 화면이 스크롤되므로 보이는 화면만, 셸은 기록까지
  const readLines = () => fake.calls.filter(c => c[0] === 'read').at(-1).at(-1);
  assert.equal(readLines(), '0');
  await herdr.snapshot('herdr:t2', '-1');
  assert.equal(readLines(), '400');
  fake.text = '바뀜';
  assert.ok((await herdr.snapshot('herdr:t1', String(snap.version))).version > snap.version);
  await herdr.send('herdr:t1', '--force 아님');
  assert.deepEqual(fake.calls.at(-1), ['send', '--json', 't1', '--', '--force 아님']);
  await herdr.key('herdr:t1', 'yes');
  assert.deepEqual(fake.calls.at(-1), ['keys', '--json', 't1', 'y', 'enter']);
  await assert.rejects(() => herdr.send('herdr:--all', 'x'), /다시 선택/);
});

test('HTTP routes show Herdr terminals beside VS Code ones and never cross the input', async t => {
  const fake = fakeHerdr();
  const ext = await loadExtension(undefined, fake.run);
  t.after(() => ext.close());
  const session = ext.workspace.create({ agentId: 'codex', title: 'VS Code 작업' });
  const term = ext.vscode.window.terminals[0];
  const before = term.sent.length;
  const post = async (url, body) => (await fetch(ext.url + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  const state = await (await fetch(ext.url + '/api/state')).json();
  assert.deepEqual(state.terminals.map(x => x.id), [session.id, 'herdr:t1', 'herdr:t2']);
  assert.equal((await post('/api/workspace', { action: 'selectSession', id: 'herdr:t1' })).ok, true);
  assert.equal((await post('/api/action', { action: 'sendPrompt', terminalId: 'herdr:t1', text: '안녕' })).ok, true);
  assert.deepEqual(fake.calls.at(-1), ['send', '--json', 't1', '--', '안녕']);
  assert.equal(term.sent.length, before);
  const text = await (await fetch(ext.url + '/api/terminal-text?id=herdr:t1&since=-1')).json();
  assert.equal(text.ok && text.available, true);

  fake.fail = Object.assign(new Error('gone'), { kind: 'not_found' });
  const gone = await post('/api/action', { action: 'key', terminalId: 'herdr:t1', key: 'enter' });
  assert.equal(gone.ok, false);
  assert.match(gone.error, /닫혔습니다/);
  // Herdr가 꺼져도 VS Code 목록은 그대로 나온다
  const off = await (await fetch(ext.url + '/api/state')).json();
  assert.deepEqual(off.terminals.map(x => x.id), [session.id]);
});
