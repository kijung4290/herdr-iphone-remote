// 여러 창·끊김·오류 상황에서 버티는지 확인하는 시험
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { AgentWorkspace } = require('../agent-workspace');
const { watchForFreePort } = require('../port-watch');
const { SERVICE_WORKER_JS, pageBuild } = require('../web-app');
const { fakeVscode, loadExtension } = require('./harness.cjs');
const quiet = { liveByShell: () => new Map(), list: () => [], liveClaude: () => [] };
const wait = async (ok, ms = 3000) => { for (let i = 0; i < ms / 20; i++) { if (ok()) return true; await new Promise(r => setTimeout(r, 20)); } return false; };

test('two VS Code windows sharing the store never erase each other', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'two-windows-')), file = path.join(dir, 's.json');
  t.after(() => fs.promises.rm(dir, { recursive: true, force: true }));
  const a = new AgentWorkspace(fakeVscode(), file, quiet), b = new AgentWorkspace(fakeVscode(), file, quiet);
  const make = (w, title) => w.create({ agentId: 'claude', title, cwd: os.tmpdir() });
  const s1 = make(a, 'A1'), s2 = make(b, 'B1');
  make(a, 'A2');
  b.update(s1.id, { notes: 'B창에서 쓴 메모' }); // 다른 창이 만든 작업도 고칠 수 있다
  a.saveAgent({ name: '새 도구', command: 'tool', cwd: '' });
  b.update(s2.id, { title: 'B1 바꿈' });
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(saved.sessions.map(s => s.title), ['A1', 'B1 바꿈', 'A2']);
  assert.equal(saved.sessions[0].notes, 'B창에서 쓴 메모');
  assert.ok(saved.agents.some(x => x.name === '새 도구'));
  fs.writeFileSync(file, '{ 깨진 파일'); // 읽을 수 없게 되면 덮어쓰지 않고 멈춘다
  assert.throws(() => make(a, 'A3'));
  assert.equal(fs.readFileSync(file, 'utf8'), '{ 깨진 파일');
});

test('another window takes over only when the port stays free', async t => {
  let server = http.createServer().listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const port = server.address().port; let taken = 0;
  const watch = watchForFreePort(port, () => taken++, { every: 60, needed: 3 });
  t.after(() => watch.stop());
  await new Promise(r => setTimeout(r, 250));
  assert.equal(taken, 0);
  const close = () => new Promise(r => { server.closeAllConnections(); server.close(r); });
  await close(); await new Promise(r => setTimeout(r, 70)); // 창 새로고침처럼 잠깐 비었다가 다시 열림
  server = http.createServer().listen(port, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  await new Promise(r => setTimeout(r, 300));
  assert.equal(taken, 0);
  await close();
  assert.ok(await wait(() => taken === 1));
  await new Promise(r => setTimeout(r, 200));
  assert.equal(taken, 1);
});

test('unchanged screenshots are not sent again, and one failing request still gets an answer', async t => {
  let shot = Buffer.from('first').toString('base64');
  const app = await loadExtension(async () => shot);
  t.after(() => app.close());
  const get = tag => fetch(app.url + '/api/screenshot?mode=mon1&tag=' + tag);
  const first = await get('');
  assert.deepEqual([first.status, first.headers.get('content-type'), await first.text()], [200, 'image/jpeg', 'first']);
  const tag = first.headers.get('x-tag');
  const same = await get(tag);
  assert.deepEqual([same.status, await same.text()], [204, '']);
  shot = Buffer.from('second').toString('base64');
  assert.equal(await (await get(tag)).text(), 'second');
  shot = null;
  assert.deepEqual(await (await get(tag)).json(), { image: null });
  app.workspace.state = () => { throw new Error('boom'); };
  const broken = await fetch(app.url + '/api/state', { signal: AbortSignal.timeout(3000) });
  assert.equal(broken.status, 500);
  assert.equal((await broken.json()).ok, false);
});

test('a finished task notification opens exactly that terminal, and only this PC can send one', async t => {
  const app = await loadExtension();
  t.after(() => app.close());
  const session = app.workspace.create({ agentId: 'claude', title: '알림 시험', cwd: os.tmpdir() });
  const notify = (body, headers) => new Promise((resolve, reject) => {
    const req = http.request(app.url + '/api/notify', { method: 'POST', headers }, r => { r.resume(); resolve(r.statusCode); });
    req.on('error', reject); req.end(JSON.stringify(body));
  });
  assert.equal(await notify({ title: '완료', body: '끝', sessionId: session.id, status: 'done' }), 200);
  assert.equal(app.pushes[0].url, '/#task=' + session.id);
  assert.equal(await notify({ title: '완료', body: '끝', sessionId: 'no-such', agentSession: 'nope' }), 200);
  assert.equal(app.pushes[1].url, '/'); // 모르는 작업은 짐작하지 않는다
  assert.equal(await notify({ title: '가짜', body: 'x' }, { Host: 'pc.tail1.ts.net' }), 403);
  assert.equal(app.pushes.length, 2);
  const allowed = new Function('u', 'return ' + SERVICE_WORKER_JS.match(/\/\^.*?\$\/\.test\(d\.url \|\| ''\)/)[0].replace("d.url || ''", 'u'));
  for (const u of ['/#send', '/#task=' + session.id, '/#task=' + encodeURIComponent('herdr:t1')]) assert.equal(allowed(u), true, u);
  for (const u of ['https://evil.example', '//evil.example', '/#task=', '/#task=a"b', '/x#send']) assert.equal(allowed(u), false, u);
});

test('attached files get a terminal-safe path, never overwrite, and old ones are cleaned up', async t => {
  const app = await loadExtension();
  t.after(() => app.close());
  const attach = async (name, body, headers) => { const r = await fetch(app.url + '/api/files/attach?name=' + encodeURIComponent(name), { method: 'POST', body, headers }); return r.json(); };
  const dir = path.join(app.dir, 'attachments');
  const one = (await attach("화면 캡처 (1) & 'a';$(calc).png", 'one')).result.path, two = (await attach("화면 캡처 (1) & 'a';$(calc).png", 'two')).result.path;
  for (const p of [one, two]) { assert.equal(path.dirname(p), dir); assert.doesNotMatch(path.basename(p), /[\s'"`$&;()%!^,=|<>]/); }
  assert.notEqual(one, two);
  assert.equal(fs.readFileSync(one, 'utf8'), 'one');
  const old = path.join(dir, 'old.png'); fs.writeFileSync(old, 'x'); const week = new Date(Date.now() - 8 * 86400000); fs.utimesSync(old, week, week);
  assert.equal(path.dirname((await attach('../../evil.txt', 'x')).result.path), dir);
  assert.equal(fs.existsSync(old), false);
  assert.ok(fs.existsSync(one));
  const tooBig = await new Promise(resolve => { const s = net.connect(new URL(app.url).port, '127.0.0.1', () => s.write('POST /api/files/attach?name=a HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 99999999\r\n\r\n')); s.once('data', d => { resolve(String(d).split(' ')[1]); s.destroy(); }); });
  assert.equal(tooBig, '413');
});

test('the page number changes only when a page file changes, and reaches the page', async t => {
  const app = await loadExtension();
  t.after(() => app.close());
  const build = pageBuild();
  assert.match(build, /^[0-9a-f]{12}$/);
  assert.equal((await (await fetch(app.url + '/api/state')).json()).build, build);
  assert.ok((await (await fetch(app.url)).text()).includes("window.PAGE_BUILD = '" + build + "'"));
});
