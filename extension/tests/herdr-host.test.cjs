// VS Code 없이 Herdr로 도는 방식의 시험 (가짜 Herdr 코어 사용)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const { fakeCore, fakeHost } = require('./fake-herdr.cjs');
const { loadExtension } = require('./harness.cjs');
const wait = async (ok, ms = 3000) => { for (let i = 0; i < ms / 20; i++) { if (ok()) return true; await new Promise(r => setTimeout(r, 20)); } return false; };

async function setup(t, prepare = () => {}, mockPc, options = {}) {
  const core = fakeCore(); prepare(core);
  const host = fakeHost(core, { folders: () => [os.tmpdir()], ...options });
  const app = await loadExtension(mockPc, undefined, host.api);
  t.after(async () => { host.stop(); await app.close(); });
  const get = p => fetch(app.url + p).then(r => r.json());
  const act = (action, body) => fetch(app.url + '/api/workspace', { method: 'POST', body: JSON.stringify({ action, ...body }) }).then(r => r.json());
  const press = body => fetch(app.url + '/api/action', { method: 'POST', body: JSON.stringify(body) }).then(r => r.json());
  const sent = method => core.calls.filter(c => c[0] === method).map(c => c[1]);
  assert.ok(await wait(() => !host.error));
  return { core, host, app, get, act, press, sent };
}

test('Herdr terminals appear with their space, agent state and a stable ID', async t => {
  const s = await setup(t, core => {
    core.record({ labels: { where: '행복팀 / 1' }, title: '✳ 출석부 고치기', status: { app: 'claude-code', state: 'blocked' } });
    core.record({ labels: { where: '행복팀 / 서버' } });
    core.record({ address: 'other/t9', state: 'live' });
  });
  const st = await s.get('/api/state');
  assert.deepEqual([st.platform, st.workspaceAvailable, st.error], ['herdr', true, '']);
  assert.deepEqual(st.terminals.map(x => [x.id, x.name, x.space]), [['terminal-h-t1', '행복팀', '행복팀'], ['terminal-h-t2', '서버', '행복팀']]);
  assert.deepEqual({ ...st.terminals[0].agent }, { provider: 'claude', status: 'blocked', title: '출석부 고치기' });
  s.core.event('status', 't1', { status: { app: 'claude-code', state: 'working' }, records: {}, reported: true });
  assert.equal((await s.get('/api/state')).terminals[0].agent.status, 'working');
});

test('the terminal shown on the PC is the one marked active until the phone picks another', async t => {
  const s = await setup(t, core => { core.record({ labels: { 'herdr.tab': 'tabA' } }); core.record({ labels: { 'herdr.tab': 'tabB' } }); core.record({ labels: { 'herdr.tab': 'tabB' } }); });
  const active = async () => (await s.get('/api/state')).terminals.filter(x => x.active).map(x => x.id);
  s.host.shown = { tab: 'tabB', agent: 't3' };
  assert.deepEqual(await active(), ['terminal-h-t3']); // 나눠 놓은 탭에서는 보고 있는 칸
  s.host.shown = { tab: 'tabA', agent: null };
  assert.deepEqual(await active(), ['terminal-h-t3']); // 금방 다시 묻지 않는다
  s.host.looked = 0; await active(); // 그다음부터는 답을 기다리지 않고 뒤에서 바꾼다
  assert.deepEqual(await active(), ['terminal-h-t1']);
  let answer; s.host.looked = 0; s.host.shown = new Promise(r => { answer = r; });
  await active(); await s.act('selectSession', { id: 'terminal-h-t2' });
  answer({ tab: 'tabA' }); await new Promise(r => setTimeout(r, 30));
  assert.deepEqual(await active(), ['terminal-h-t2']); // 휴대폰에서 고른 뒤에 온 옛 답은 버린다
});

test('a new task runs in Herdr, stays linked after a restart, and can be renamed and closed', async t => {
  const s = await setup(t);
  const made = await s.act('createSession', { agentId: 'claude', title: '홈페이지 수정', cwd: '' });
  assert.equal(made.ok, true);
  const run = s.sent('terminal.run')[0];
  assert.deepEqual([run.env.REMOTE_SESSION_ID, run.labels.remote, run.no_parent, run.argv.length], [made.result.id, made.result.id, true, 0]);
  assert.equal(Object.keys(run.env).some(k => /^path$/i.test(k)), false);
  assert.deepEqual(s.sent('terminal.send').map(c => c.text), ['claude']);
  assert.ok(await wait(() => s.host.appCalls.some(c => c[0] === 'tab.rename' && c[1].name === '홈페이지 수정')));
  // 서버만 다시 켜진 것처럼 새 연결을 만들어도 같은 작업으로 이어진다
  const again = fakeHost(s.core, { folders: () => [] });
  assert.ok(await wait(() => again.api.window.terminals.length === 1));
  assert.equal(again.api.window.terminals[0].creationOptions.env.REMOTE_SESSION_ID, made.result.id);
  again.stop();
  assert.deepEqual((await s.act('renameTerminal', { id: made.result.id, name: '새 이름' })).result, { name: '새 이름', tab: true });
  assert.equal(s.host.appCalls.at(-1)[1].name, '새 이름'); // 번호 꼬리표 없이 바뀐다
  assert.equal((await s.press({ action: 'sendPrompt', terminalId: made.result.id, text: '이어서 해줘' })).ok, true);
  assert.equal(s.sent('terminal.send').at(-1).text, '이어서 해줘');
  for (const key of ['shifttab', 'backspace', 'delete', 'home', 'end']) {
    await s.press({ action: 'key', terminalId: made.result.id, key });
  }
  await s.press({ action: 'scroll', terminalId: made.result.id, direction: 'upPage' });
  assert.deepEqual(s.sent('terminal.keys').map(c => c.keys), [['shift+tab'], ['backspace'], ['delete'], ['home'], ['end'], ['pageup']]);
  assert.equal((await s.act('closeTerminal', { id: made.result.id })).ok, true);
  const after = (await s.get('/api/state')).sessions[0];
  assert.deepEqual([after.open, after.status], [false, 'closed']);
});

test('failures are told and leave no empty task behind', async t => {
  const s = await setup(t, core => core.record());
  s.core.fail['terminal.run'] = 'internal';
  assert.equal((await s.act('createSession', { agentId: 'claude', title: 'x', cwd: '' })).ok, false);
  assert.deepEqual([(await s.get('/api/state')).sessions.length, s.host.pending.size], [0, 0]);
  s.core.fail['terminal.send'] = 'blocked';
  const blocked = await s.press({ action: 'sendPrompt', terminalId: 'terminal-h-t1', text: '안녕' });
  assert.equal(blocked.ok, false); assert.match(blocked.error, /답변/);
});

test('the chat view gets colors and history from a watch-only stream, only while someone is looking', async t => {
  const s = await setup(t, core => { core.chunk = 5; core.record({ cols: 40 }); });
  const read = since => s.get('/api/terminal-text?id=terminal-h-t1&since=' + since);
  const first = await read(-1);
  assert.deepEqual(first.lines.map(l => l.map(r => r[0]).join('')), ['초록 글', '둘째 줄']);
  assert.equal(first.lines[0][0][1], 2); // 색 번호까지 온다
  const attach = s.sent('terminal.attach')[0];
  assert.deepEqual([attach.observe, attach.history > 0], [true, true]);
  assert.equal((await read(first.version)).unchanged, true);
  const conn = [...s.core.conns][0];
  conn.frame(conn.streams.get('t1'), 0, '\r\n이어진 글');
  assert.ok(conn.credit > 0); // 읽은 만큼 알려 준다
  await new Promise(r => setTimeout(r, 60));
  assert.equal((await read(first.version)).lines.at(-1)[0][0], '이어진 글');
  assert.equal(s.sent('terminal.attach').length, 1);
  s.host.unwatch(s.host.api.window.terminals[0]); // 오래 안 보면 그만 받는다
  assert.ok(s.core.calls.some(c => c[0] === 'detach'));
  const again = await read(first.version);
  assert.deepEqual([again.unchanged, again.lines.length], [undefined, 2]); // 겹쳐 쌓이지 않고 새로 그린다
});

test('a dropped connection is reported, then everything comes back', async t => {
  const s = await setup(t, core => core.record(), undefined, { retryMs: 400 });
  [...s.core.conns][0].kill();
  assert.ok(await wait(() => s.host.error));
  assert.match((await s.get('/api/state')).error, /Herdr/);
  assert.ok(await wait(() => !s.host.error));
  assert.equal((await s.get('/api/state')).terminals.length, 1);
});

test('clipboard, notices and page text work without VS Code', async t => {
  let clip = '처음';
  const s = await setup(t, core => core.record({ title: '일하는 중', status: { app: 'claude-code', state: 'done' } }), async r => {
    if (r.cmd === 'clipget') return 'CLIP:' + Buffer.from(clip).toString('base64');
    if (r.cmd === 'clipset') { clip = Buffer.from(r.key, 'base64').toString('utf8'); return 'CLIPSET'; }
    return null;
  });
  assert.equal((await s.get('/api/files/clipboard')).result.text, '처음');
  await fetch(s.app.url + '/api/files/clipboard', { method: 'POST', body: '한글 😀\n둘째' });
  assert.equal(clip, '한글 😀\n둘째');
  await fetch(s.app.url + '/api/notify', { method: 'POST', body: JSON.stringify({ title: 'x', body: '✅', herdrTerminal: 't1' }) });
  assert.equal(s.app.pushes[0].url, '/#task=terminal-h-t1');
  for (const p of ['/', '/workspace-ui.js', '/clip-ui.js']) assert.doesNotMatch(await (await fetch(s.app.url + p)).text(), /VS Code/, p);
});
