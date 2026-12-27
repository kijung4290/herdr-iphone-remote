// 원격 접속 시험용 가짜 계정·터미널만 쓴다.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const os = require('node:os');
const { HerdrLink } = require('../herdr-link');
const { fakeCore, fakeHost } = require('./fake-herdr.cjs');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-connection-'));
const dir = path.join(root, 'vscode-remote');
fs.mkdirSync(dir);
const stateFile = path.join(dir, 'state.json');
const saved = process.env.LOCALAPPDATA;
process.env.LOCALAPPDATA = root;
const { loadExtension, remoteFile } = require('./harness.cjs');
const { readServeState } = require('../remote-guard');
after(async () => {
  if (saved === undefined) delete process.env.LOCALAPPDATA; else process.env.LOCALAPPDATA = saved;
  await fs.promises.rm(root, { recursive: true, force: true });
});

async function until(ok) {
  for (let i = 0; i < 150; i++) {
    if (ok()) return;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.fail('연결 대기 시간 초과');
}

test('자동 시작의 443 경로 검증과 HTTP·WebSocket의 계정 검사가 이어진다', async t => {
  execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'serve.test.ps1'), remoteFile('tailscale-serve.ps1'), stateFile],
    { windowsHide: true, timeout: 15000 });
  assert.equal(readServeState()?.padUrl, 'https://pc.tail1234.ts.net');
  assert.doesNotMatch(fs.readFileSync(stateFile, 'utf8'), /example\.com/i);
  const app = await loadExtension();
  t.after(() => app.close());
  const check = (extra, live = false) => new Promise((resolve, reject) => {
    const upgrade = live ? { Upgrade: 'websocket', Connection: 'Upgrade', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==' } : {};
    const headers = { Host: 'pc.tail1234.ts.net', Origin: 'https://pc.tail1234.ts.net', 'Tailscale-User-Login': 'phone@example.com', ...upgrade, ...extra };
    const req = http.get(app.url + (live ? '/api/live' : '/manifest.webmanifest'), { headers, signal: AbortSignal.timeout(3000) }, res => {
      res.resume(); resolve(res.statusCode);
    });
    req.on('upgrade', (res, socket) => { socket.destroy(); resolve(res.statusCode); });
    req.on('error', reject);
  });
  const health = await fetch(app.url + '/api/health', { method: 'HEAD' });
  assert.equal(health.status, 204);
  assert.equal(health.headers.get('x-herdr-remote'), '1');
  for (const live of [false, true]) {
    assert.equal(await check({}, live), live ? 101 : 200);
    assert.equal(await check({ 'Tailscale-User-Login': 'guest@example.com' }, live), 403);
    assert.equal(await check({ 'Tailscale-Funnel-Request': '?1' }, live), 403);
  }
  fs.writeFileSync(stateFile, '{"error":"occupied"}');
  assert.equal(await check({}), 403);
  fs.writeFileSync(stateFile, '{');
  assert.equal(await check({}, true), 403);
  assert.equal((await fetch(app.url)).status, 200);
});

test('hc가 첫 인사에서 멈추거나 파이프가 닫히면 새 연결로 복구한다', async t => {
  const core = fakeCore();
  const stuck = Object.assign(new EventEmitter(), {
    stdin: Object.assign(new EventEmitter(), { write() {} }), stdout: new EventEmitter(),
    kill() { this.killed = true; }
  });
  const link = new HerdrLink({ start: () => stuck.killed ? core.start() : stuck, helloMs: 40, retryMs: 20 });
  t.after(() => link.close());
  link.open();
  await until(() => link.ready);
  assert.ok(stuck.killed);
  const old = link.proc;
  old.stdout.emit('end');
  await until(() => link.ready && link.proc !== old);
  old.stdin.emit('error', new Error('늦게 온 오류'));
  assert.equal(link.ready, true);
});

test('목록 구독이 실패하거나 채널만 닫혀도 목록을 다시 받는다', async t => {
  const core = fakeCore();
  core.fail['events.subscribe'] = 'unavailable';
  const host = fakeHost(core, { retryMs: 50 });
  t.after(() => host.stop());
  assert.ok(host.error);
  delete core.fail['events.subscribe'];
  core.record();
  await until(() => !host.error && host.records.size === 1);
  const conn = host.link.proc;
  core.record();
  conn.frame(1, 2, '{}');
  assert.ok(host.error);
  await until(() => !host.error && host.records.size === 2);
  assert.notEqual(host.link.proc, conn);
});

test('응답 없는 입력은 재전송하지 않고 이전 연결의 해제가 새 화면을 닫지 않는다', async t => {
  const core = fakeCore();
  core.record();
  const host = fakeHost(core);
  t.after(() => host.stop());
  const link = host.link;
  const opts = { cols: 80, rows: 24, history: 0 }, handlers = { onData() {} };
  const stopOld = await link.observe('t1', opts, handlers);
  const old = link.proc;
  const write = old.stdin.write;
  let sent = 0;
  old.stdin.write = b => { if (b[4] === 0) { sent++; return true; } return write(b); };
  await assert.rejects(host.call('terminal.send', { terminal: 't1', text: '시험' }, 40, true), /이미 들어갔을/);
  await until(() => link.ready && !host.error);
  const stopNew = await link.observe('t1', opts, handlers);
  stopOld();
  assert.equal(link.channels.size, 2);
  stopNew();
  assert.equal(link.channels.size, 1);
  assert.equal(sent, 1);
  assert.equal(core.calls.some(([method]) => method === 'terminal.send'), false);
});

test('이전 화면의 늦은 종료·크기 변경·실패가 새 화면에 영향을 주지 않는다', async t => {
  const core = fakeCore();
  core.record();
  const host = fakeHost(core);
  t.after(() => host.stop());
  const term = host.records.get('t1');
  const original = host.link.observe.bind(host.link);
  let stale, fail;
  host.link.observe = (id, options, callbacks) => new Promise((_, reject) => { stale = callbacks; fail = reject; });
  const first = assert.rejects(host.watch(term), /다시 연결/);
  host.unwatch(term);
  host.link.observe = original;
  await host.watch(term);
  await first;
  stale.onResize(1, 1);
  stale.onClose();
  fail(new Error('이전 화면'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(term.record.cols, 80);
  assert.equal(host.streams.size, 1);
});
