const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFile } = require('child_process');
const { AgentWorkspace } = require('../agent-workspace');
const { fakeVscode, loadExtension, remoteFile } = require('./harness.cjs');

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-unit-'));
  t.after(() => fs.promises.rm(dir, { recursive: true, force: true }));
  const vscode = fakeVscode();
  return { dir, vscode, file: path.join(dir, 'workspace.json'), manager: new AgentWorkspace(vscode, path.join(dir, 'workspace.json')) };
}
test('custom agents persist, validate commands and folders, and retain session snapshots after deletion', t => {
  const { manager: m, file, vscode, dir } = fixture(t);
  const a = m.saveAgent({ name: '<새 에이전트>', command: 'custom --profile "my profile"', cwd: dir });
  const s = m.create({ agentId: a.id, title: '한글 작업' });
  assert.equal(vscode.window.terminals[0].creationOptions.cwd, fs.realpathSync(dir));
  assert.equal(vscode.window.terminals[0].creationOptions.env.REMOTE_SESSION_ID, s.id);
  assert.equal(vscode.window.terminals[0].sent[0].text, a.command);
  assert.throws(() => m.saveAgent({ name: 'bad', command: 'one\ntwo' }), /한 줄/);
  assert.throws(() => m.create({ agentId: a.id, cwd: path.join(dir, 'missing') }), /전체 경로/);
  m.deleteAgent(a.id);
  const restored = new AgentWorkspace(vscode, file);
  assert.equal(restored.state().sessions[0].agentName, '<새 에이전트>');
  assert.equal(restored.state().sessions[0].open, true);
  assert.equal(restored.state().agents.some(a2 => a2.id === a.id), false);
});
test('multiple sessions use distinct stable IDs and a closed target never falls back to another terminal', t => {
  const { manager: m, vscode } = fixture(t);
  const a = m.create({ agentId: 'codex', title: '동일 이름' });
  const b = m.create({ agentId: 'codex', title: '동일 이름' });
  assert.notEqual(a.id, b.id);
  assert.notEqual(a.terminalName, b.terminalName);
  const first = m.resolve(a.id);
  first.name = 'shell changed its title';
  assert.equal(m.resolve(a.id), first);
  first.dispose(); m.closed(first);
  assert.throws(() => m.resolve(a.id), /닫혔/);
  assert.equal(m.resolve(b.id), vscode.window.activeTerminal);
  assert.throws(() => m.forget(b.id), /열린 작업/);
  m.forget(a.id);
  assert.equal(m.state().sessions.length, 1);
});
test('restart reattaches by creation options without launching an agent; missing sessions are detached', t => {
  const { manager: m, vscode, file } = fixture(t);
  const s = m.create({ agentId: 'claude' });
  const term = vscode.window.terminals[0];
  term.name = 'new shell title';
  delete term.creationOptions.env;
  const restored = new AgentWorkspace(vscode, file);
  assert.equal(restored.state().sessions[0].id, s.id);
  assert.equal(restored.state().sessions[0].open, true);
  assert.equal(term.sent.length, 1);
  term.dispose();
  assert.equal(new AgentWorkspace(vscode, file).state().sessions[0].status, 'detached');
});
test('status hooks update the exact session and handoff contains notes and recent request', t => {
  const { manager: m } = fixture(t);
  const a = m.create({ agentId: 'claude' });
  const b = m.create({ agentId: 'claude' });
  m.sent(m.resolve(a.id), '고쳐 주세요');
  m.update(a.id, { notes: '검증이 남았습니다.' });
  m.notify({ sessionId: a.id, status: 'waiting', message: '승인 필요' });
  assert.equal(m.state().sessions.find(s => s.id === a.id).status, 'waiting');
  assert.equal(m.state().sessions.find(s => s.id === b.id).status, 'opened');
  m.notify({ sessionId: 'unknown', status: 'done' });
  assert.match(m.handoff(a.id), /검증이 남았습니다/);
  assert.match(m.handoff(a.id), /고쳐 주세요/);
  assert.match(m.handoff(a.id), /승인 필요/);
});
test('corrupt store stays untouched and failed writes do not launch a terminal', t => {
  const { manager: m, dir, file, vscode } = fixture(t);
  fs.writeFileSync(file, 'broken data');
  const broken = new AgentWorkspace(vscode, file);
  assert.match(broken.state().error, /원본을 보존/);
  assert.throws(() => broken.create({ agentId: 'codex' }), /원본을 보존/);
  assert.equal(fs.readFileSync(file, 'utf8'), 'broken data');
  const obstruction = path.join(dir, 'file'); fs.writeFileSync(obstruction, 'x');
  m.file = path.join(obstruction, 'store.json');
  assert.throws(() => m.create({ agentId: 'codex' }));
  assert.equal(m.store.sessions.length, 0);
  assert.equal(vscode.window.terminals.length, 0);
});
test('대상이 빠진 터미널 요청이 PC의 활성 작업으로 가지 않는다', async t => {
  const app = await loadExtension(); t.after(() => app.close());
  const term = app.vscode.window.createTerminal({ name: '입력하면 안 되는 창' });
  term.show();
  for (const action of ['sendPrompt', 'key', 'scroll']) {
    const r = await fetch(app.url + '/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, key: 'enter', direction: 'upPage', text: '대상 없음' }) });
    assert.equal(r.status, 400);
    assert.match((await r.json()).error, /작업을 다시 선택/);
  }
  assert.deepEqual(term.sent, []);
});
test('HTTP routes target a session, reject stale IDs and cross-site writes, and serve working HTML/assets', async t => {
  const app = await loadExtension(); t.after(() => app.close());
  const post = (route, body, headers = {}) => fetch(app.url + route, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const a = await (await post('/api/workspace', { action: 'createSession', agentId: 'codex', title: 'A' })).json();
  const b = await (await post('/api/workspace', { action: 'createSession', agentId: 'codex', title: 'B' })).json();
  assert.equal(a.ok, true); assert.equal(b.ok, true);
  const term = app.workspace.resolve(a.result.id);
  const sent = await post('/api/action', { action: 'sendPrompt', text: 'only A', terminalId: a.result.id });
  assert.equal(sent.status, 200); assert.equal(term.sent.at(-1).text, 'only A');
  assert.equal(app.workspace.resolve(b.result.id).sent.length, 1);
  term.dispose(); app.workspace.closed(term);
  assert.equal((await post('/api/action', { action: 'key', key: 'enter', terminalId: a.result.id })).status, 400);
  assert.equal((await post('/api/workspace', { action: 'deleteAgent', id: 'codex' }, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await post('/api/workspace', { action: 'saveAgent', name: 'oversized', command: 'x'.repeat(70000) })).status, 400);
  const state = await (await fetch(app.url + '/api/state')).json();
  assert.equal(state.workspaceAvailable, true); assert.equal(state.sessions.length, 2);
  const html = await (await fetch(app.url)).text();
  assert.match(html, /id="workspaceRoot"/); assert.match(html, /src="\/workspace-ui.js"/);
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scripts.length); scripts.forEach(s => new (require('vm').Script)(s[1]));
  for (const asset of ['/workspace-ui.js', '/workspace-ui.css']) assert.equal((await fetch(app.url + asset)).status, 200);
});
test('PC drags preserve edge coordinates and only selection reads the clipboard', async t => {
  const commands = [];
  const app = await loadExtension(async command => {
    if (command.cmd === 'clipversion') return commands.some(c => c.cmd === 'drag') ? 'SEQ:2' : 'SEQ:1';
    commands.push(command);
    return command.mode === 'mon2' ? 'BLOCKED:test-window' : 'DRAGGED:1,1->0,0';
  });
  t.after(() => app.close());
  let clipboardReads = 0;
  app.vscode.env = { clipboard: { async readText() { clipboardReads++; return '선택한 내용'; } } };
  const drag = { action: 'mouseDrag', mode: 'mon1', relX1: 0, relY1: 1, relX2: 0, relY2: 0 };
  const post = data => fetch(app.url + '/api/action', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
  });

  const plain = await (await post({ ...drag, copy: false })).json();
  assert.deepEqual(plain.result, { dragged: true, blockedBy: null });
  assert.equal(commands[0].cmd, 'dragonly');
  assert.equal(commands[0].relX, 0);
  assert.equal(commands[0].key, '0.0000,0.0000');
  assert.equal(clipboardReads, 0);
  const copied = await (await post(drag)).json();
  assert.equal(commands[1].cmd, 'drag');
  assert.equal(copied.result.text, '선택한 내용');
  assert.equal(clipboardReads, 1);
  const blocked = await (await post({ ...drag, mode: 'mon2', copy: false })).json();
  assert.deepEqual(blocked.result, { dragged: false, blockedBy: 'test-window' });
  assert.equal((await post({ ...drag, relY2: null })).status, 400);
  assert.equal((await post({ action: 'mouseClick', mode: 'bad', relX: 0.5, relY: 0.5 })).status, 400);
  assert.equal((await post({ action: 'mouseClick', mode: 'mon1', relX: 1.5, relY: 0.5 })).status, 400);
  assert.equal((await post({ action: 'mouseClick', mode: 'mon1', relX: 'abc', relY: 0.5 })).status, 400);
  assert.equal(commands.length, 3);
});

test('Codex and Claude notify hooks include managed session IDs without changing global configuration', async t => {
  const payloads = [];
  const server = http.createServer((req, res) => { let body = ''; req.on('data', b => { body += b; }); req.on('end', () => { payloads.push(JSON.parse(body)); res.end('{}'); }); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try {
    // 상위 프로젝트의 ESM 설정과 분리해 설치 환경과 같은 CommonJS로 실행한다.
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'remote-hook-'));
    t.after(() => fs.promises.rm(folder, { recursive: true, force: true }));
    const hook = path.join(folder, 'notify-hook.cjs');
    fs.copyFileSync(remoteFile('notify-hook.js'), hook);
    const run = (agent, input, stdin) => new Promise((resolve, reject) => {
      const child = execFile(process.execPath, [hook, agent, JSON.stringify(input)], { env: { ...process.env, REMOTE_SESSION_ID: 'test-task', REMOTE_NOTIFY_PORT: String(server.address().port) } }, (err) => err ? reject(err) : resolve());
      child.stdin.end(stdin ? JSON.stringify(stdin) : '');
    });
    await run('codex', { type: 'agent-turn-complete', cwd: os.tmpdir(), 'last-assistant-message': '완료' });
    await run('claude', {}, { hook_event_name: 'Notification', message: 'waiting for your input' });
    assert.equal(payloads.length, 2);
    assert.equal(payloads[0].sessionId, 'test-task'); assert.equal(payloads[0].status, 'done');
    assert.equal(payloads[1].status, 'waiting');
  } finally { await new Promise(r => server.close(r)); }
});

test('standalone fallback serves the shared page and explicitly reports that task management is unavailable', async () => {
  const vm = require('vm');
  const { createRequire } = require('module');
  const file = remoteFile('standalone-server.js');
  const mod = { exports: {} };
  const commands = [];
  const runtime = fs.mkdtempSync(path.join(os.tmpdir(), 'remote-fallback-test-'));
  const remoteDir = path.join(runtime, 'vscode-remote');
  fs.mkdirSync(remoteDir);
  const source = fs.readFileSync(file, 'utf8').replace("server.listen(REMOTE_PORT, '127.0.0.1');", "server.listen(0, '127.0.0.1'); module.exports.server = server;");
  const realRequire = createRequire(file);
  function requireForTest(id) {
    if (id !== 'child_process') return realRequire(id);
    return {
      execFile(executable, args, options, done) {
        assert.equal(executable, 'powershell.exe');
        const command = args.slice(args.indexOf('-Cmd') + 1);
        commands.push(command);
        const output = { dragonly: 'DRAGGED:25,50->0,0', pressno: 'NO:none', unlockclick: 'UNLOCKED:blocked', typetext: 'TYPED:5' };
        done(null, output[command[0]]);
      }
    };
  }
  const sandbox = { require: requireForTest, __dirname: path.dirname(file), process: { env: { LOCALAPPDATA: runtime } },
    console, Buffer, URL, setInterval, clearInterval, module: mod };
  vm.runInNewContext(source.replace("path.join(__dirname, 'ai-terminal-studio-ext')", JSON.stringify(path.resolve(__dirname, '..'))), sandbox);
  const server = mod.exports.server;
  if (!server.listening) await new Promise(r => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    const health = await fetch(url + '/api/health', { method: 'HEAD' });
    assert.equal(health.headers.get('x-herdr-remote'), '1');
    const state = await (await fetch(url + '/api/state')).json();
    assert.equal(state.workspaceAvailable, false);
    const html = await (await fetch(url)).text();
    assert.match(html, /id="workspaceRoot"/);
    for (const script of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new vm.Script(script[1]);
    assert.equal((await fetch(url + '/workspace-ui.js')).status, 200);
    assert.equal((await fetch(url + '/manifest.webmanifest')).status, 200);
    assert.match((await fetch(url + '/sw.js')).headers.get('content-type') || '', /javascript/);
    assert.equal((await fetch(url + '/api/workspace', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"action":"createSession"}' })).status, 409);
    const postAction = data => fetch(url + '/api/action', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
    });
    for (const action of ['sendPrompt', 'key', 'scroll', 'launchAgent']) {
      const result = await postAction({ action, terminalId: '이전 작업', text: '시험', key: 'enter', cmd: '시험' });
      assert.equal(result.status, 409);
      assert.equal((await result.json()).ok, false);
    }
    assert.equal(commands.length, 0);
    assert.equal((await postAction({ action: 'typePcWindow', text: 'x'.repeat(70000) })).status, 400);
    assert.equal((await postAction({ action: 'typePcWindow', text: 'hello' })).status, 200);
    assert.deepEqual([...commands[0]], ['typetext', '-KeyName', '1:hello']);
    const drag = { action: 'mouseDrag', copy: false, mode: 'mon1', relX1: 0.25, relY1: 0.5, relX2: 0, relY2: 0 };
    assert.deepEqual((await (await postAction(drag)).json()).result, { dragged: true, blockedBy: null });
    assert.deepEqual([...commands[1]], ['dragonly', '-Mode', 'mon1', '-RelX', '0.2500', '-RelY', '0.5000', '-KeyName', '0.0000,0.0000']);
    assert.equal((await postAction({ ...drag, mode: 'unknown' })).status, 400);
    assert.equal(commands.length, 2);
    assert.deepEqual((await (await postAction({ action: 'pressNo' })).json()).result, { status: 'none' });
    assert.deepEqual((await (await postAction({ action: 'unlockClick' })).json()).result, { unlocked: false });
    const closing = new Promise(resolve => server.once('close', resolve));
    fs.writeFileSync(path.join(remoteDir, 'standalone-handoff'), 'vscode');
    await closing;
    assert.equal(fs.existsSync(path.join(remoteDir, 'standalone-handoff')), false);
  } finally {
    if (server.listening) await new Promise(r => server.close(r));
    await fs.promises.rm(runtime, { recursive: true, force: true });
  }
});
