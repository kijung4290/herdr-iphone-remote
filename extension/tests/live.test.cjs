// 직접 조작 연결 시험. 가짜 일꾼을 써서 실제 마우스·키는 움직이지 않는다.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const net = require('net');
const { createLiveControl, toLines } = require('../live-control');
const { fakeLiveWorker, liveLog } = require('./harness.cjs');

const wait = async (f, ms = 3000) => { for (let i = 0; i < ms / 20; i++) { if (f()) return true; await new Promise(r => setTimeout(r, 20)); } return false; };
async function setup(t) {
  liveLog.length = 0;
  const live = createLiveControl({ start: fakeLiveWorker, admin: fakeLiveWorker.admin });
  const server = http.createServer((req, res) => res.end());
  server.on('upgrade', live.upgrade);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  t.after(async () => { live.close(); server.closeAllConnections(); await new Promise(r => server.close(r)); });
  const connect = async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/api/live`, { headers: { origin: `http://127.0.0.1:${port}` } });
    ws.binaryType = 'arraybuffer'; ws.got = [];
    ws.onmessage = e => ws.got.push(new Uint8Array(e.data));
    ws.onclose = e => { ws.code = e.code; };
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    return ws;
  };
  return { port, connect };
}
function raw(port, headers, after) {
  return new Promise(resolve => {
    let out = Buffer.alloc(0);
    const c = net.connect(port, '127.0.0.1', () => c.write('GET /api/live HTTP/1.1\r\n' + Object.entries({ Upgrade: 'websocket', Connection: 'Upgrade', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', ...headers }).map(([k, v]) => `${k}: ${v}\r\n`).join('') + '\r\n'));
    c.on('data', d => { const first = !out.length; out = Buffer.concat([out, d]); if (first && after) after(c); });
    c.on('close', () => resolve(out)); c.on('error', () => {});
    setTimeout(() => c.destroy(), 1500);
  });
}

test('only same-origin pages on a known host can open live control', async t => {
  const { port } = await setup(t);
  const host = `127.0.0.1:${port}`;
  for (const h of [{ Host: host }, { Host: host, Origin: 'https://evil.example' }, { Host: 'evil.example', Origin: 'http://evil.example' },
    { Host: 'pc.tail1.ts.net', Origin: 'https://pc.tail1.ts.net:8443' }, { Host: 'pc.tail1.ts.net', Origin: 'https://pc.tail1.ts.net', 'Tailscale-Funnel-Request': '?1' }]) {
    assert.match(String(await raw(port, h)), /^HTTP\/1\.1 403/, JSON.stringify(h));
  }
  assert.equal(liveLog.length, 0); // 거절한 요청은 일꾼도 띄우지 않는다
});

test('frames arrive, commands are translated, and closing releases the worker', async t => {
  const s = await setup(t);
  const ws = await s.connect();
  assert.ok(await wait(() => ws.got.length >= 2));
  assert.deepEqual([ws.got[0][0], ws.got[1][0]], [2, 1]);
  ws.send(JSON.stringify(['h']));
  assert.ok(await wait(() => liveLog.includes('h') && ws.got.some(m => m.length === 1 && m[0] === 0)));
  liveLog.length = 0;
  ws.send(JSON.stringify(['m', 0.5, 1])); ws.send(JSON.stringify(['k', 'KeyC', 1])); ws.send('not json'); ws.send(JSON.stringify(['t', '한글\n끝']));
  assert.ok(await wait(() => liveLog.length >= 6));
  assert.deepEqual(liveLog, ['m 32768 65535', 'k 67 0 1', 't ' + Buffer.from('한글').toString('base64'), 'k 13 0 1', 'k 13 0 0', 't ' + Buffer.from('끝').toString('base64')]);
  ws.close();
  assert.ok(await wait(() => liveLog.includes('released')));
});

test('a second device takes over and the first is told why', async t => {
  const s = await setup(t);
  const a = await s.connect(), b = await s.connect();
  assert.ok(await wait(() => a.code === 4001));
  assert.ok(await wait(() => b.got.length >= 2));
});

test('oversized, unmasked and split frames are handled', async t => {
  const { port } = await setup(t);
  const ok = { Host: `127.0.0.1:${port}`, Origin: `http://127.0.0.1:${port}` };
  const text = Buffer.from('["k","KeyA",1]');
  const masked = (first, data) => Buffer.concat([Buffer.from([first, 0x80 | data.length, 0, 0, 0, 0]), data]);
  const bytes = Buffer.concat([masked(0x01, text.subarray(0, 5)), masked(0x80, text.subarray(5))]);
  await raw(port, ok, async c => { for (const b of bytes) { c.write(Buffer.from([b])); await new Promise(r => setTimeout(r, 2)); } });
  assert.ok(liveLog.includes('k 65 0 1'));
  liveLog.length = 0;
  await raw(port, ok, c => c.write(Buffer.concat([Buffer.from([0x81, text.length]), text])));
  await raw(port, ok, c => c.write(Buffer.from([0x81, 0xff, 0, 0, 0, 0, 0xff, 0, 0, 0])));
  assert.equal(liveLog.filter(l => l.startsWith('k ')).length, 0);
});

test('unknown or hostile commands become nothing', () => {
  for (const m of [null, {}, [], ['k', 'constructor', 1], ['k', '__proto__', 1], ['k', '65 0 1\nk 91', 1], ['m', 'a', 1], ['m', NaN, 0], ['b', 7, 1], ['s', '1\nx'], ['t', 5], ['t', 'x'.repeat(5001)], ['zz']]) assert.deepEqual(toLines(m), [], JSON.stringify(m));
  assert.deepEqual(toLines(['w', 1e9, -1e9]), ['w 3000 -3000']);
  assert.deepEqual(toLines(['k', 'AltRight', 0]), ['k 165 1 0']);
});

test('when normal input is barred everything goes through the admin helper, and keys are released at the end', async t => {
  const admin = []; let answer = 'LIVE:ok';
  fakeLiveWorker.block = true;
  fakeLiveWorker.admin = async (mode, line) => { admin.push(mode + ' ' + line); await new Promise(r => setTimeout(r, 15)); return answer; };
  t.after(() => { fakeLiveWorker.block = false; fakeLiveWorker.admin = null; });
  const s = await setup(t);
  const ws = await s.connect();
  const barred = () => ws.got.filter(m => m[0] === 2).map(m => JSON.parse(Buffer.from(m.subarray(1)).toString())).filter(m => m.barred !== undefined).map(m => m.barred);
  assert.ok(await wait(() => admin.filter(l => l === 'mon1 h').length >= 2)); // 처음 것은 깨우기, 다음 것은 막힘을 알아챈 뒤의 확인
  await new Promise(r => setTimeout(r, 60)); liveLog.length = 0; admin.length = 0;
  assert.deepEqual(barred(), []); // 도우미로 되면 막혔다고 알리지 않는다
  for (let i = 0; i <= 20; i++) ws.send(JSON.stringify(['r', 1, 2]));
  ws.send(JSON.stringify(['k', 'ShiftLeft', 1])); ws.send(JSON.stringify(['t', '한']));
  assert.ok(await wait(() => admin.some(l => l.includes(' t '))));
  const moves = admin.filter(l => l.includes(' r ')).map(l => l.split(' ').slice(2).map(Number));
  assert.ok(moves.length < 21); // 밀린 이동은 합치되 거리는 잃지 않는다
  assert.deepEqual(moves.reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0]), [21, 42]);
  assert.ok(admin.includes('mon1 k 160 0 1'));
  assert.deepEqual(liveLog.filter(l => /^[rkt] /.test(l)), []); // 두 번 입력되지 않는다
  answer = 'LIVE:blocked'; ws.send(JSON.stringify(['h']));
  assert.ok(await wait(() => barred().at(-1) === 'TEWeb')); // 도우미도 막히면 알린다
  answer = 'LIVE:ok'; ws.send(JSON.stringify(['h']));
  assert.ok(await wait(() => barred().at(-1) === ''));
  ws.close();
  assert.ok(await wait(() => admin.at(-1) === 'mon1 x'));
});

test('a slow helper is waited for: taps are kept, sent once, and dropped when too old or when the session ends', async t => {
  // 메모리가 모자라 도우미가 늦게 깨어나는 상황. waiting은 아직 못 보낸 것이다.
  const done = []; let answer = 'LIVE:waiting';
  fakeLiveWorker.block = true;
  fakeLiveWorker.admin = async (mode, line) => { if (answer === 'LIVE:ok' || (answer === 'LIVE:lost' && line !== 'h')) done.push(line); return answer; };
  t.after(() => { fakeLiveWorker.block = false; fakeLiveWorker.admin = null; });
  const s = await setup(t), ws = await s.connect();
  const states = () => ws.got.filter(m => m[0] === 2).map(m => JSON.parse(Buffer.from(m.subarray(1)).toString())).filter(m => m.barred !== undefined);
  const tap = () => [['m', 0.5, 0.5], ['b', 0, 1], ['b', 0, 0]].forEach(m => ws.send(JSON.stringify(m)));
  assert.ok(await wait(() => states().at(-1)?.waiting === true)); // 막혔다가 아니라 기다리는 중이라고 알린다
  tap();
  await new Promise(r => setTimeout(r, 300));
  assert.deepEqual(liveLog.filter(l => /^[mb] /.test(l)), []); // 막힌 쪽으로 새지 않는다
  answer = 'LIVE:ok';
  assert.ok(await wait(() => done.includes('b 0 0')));
  assert.deepEqual(done.filter(l => l !== 'h'), ['m 32768 32768', 'b 0 1', 'b 0 0']);
  assert.ok(await wait(() => states().at(-1).barred === ''));
  // 보낸 뒤 답을 못 받은 누르기는 다시 하지 않는다
  done.length = 0; answer = 'LIVE:lost';
  ws.send(JSON.stringify(['b', 0, 1]));
  assert.ok(await wait(() => done.length));
  await new Promise(r => setTimeout(r, 600));
  assert.deepEqual(done.filter(l => l !== 'h'), ['b 0 1']);
  // 끝낸 뒤에 도우미가 깨어나도 기다리던 누르기는 하지 않고, 떼기만 한다
  answer = 'LIVE:waiting'; done.length = 0;
  tap(); await new Promise(r => setTimeout(r, 200));
  ws.close(); await new Promise(r => setTimeout(r, 200));
  answer = 'LIVE:ok';
  assert.ok(await wait(() => done.includes('x')));
  await new Promise(r => setTimeout(r, 500));
  assert.ok(!done.includes('b 0 1'), done.join());
});

test('an old helper without live input is reported instead of silently doing nothing', async t => {
  fakeLiveWorker.block = true; fakeLiveWorker.admin = async () => null;
  t.after(() => { fakeLiveWorker.block = false; fakeLiveWorker.admin = null; });
  const s = await setup(t);
  const ws = await s.connect();
  assert.ok(await wait(() => ws.got.some(m => m[0] === 2 && Buffer.from(m.subarray(1)).toString().includes('"barred":"TEWeb"'))));
});

test('the admin helper sends each click and key exactly once and releases what is held', { skip: process.platform !== 'win32' }, () => {
  const { execFileSync } = require('child_process'), path = require('path');
  const out = execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'live-line.ps1'), require('./harness.cjs').remoteFile('pc-control.ps1')], { encoding: 'utf8' }).trim().split(/\r?\n/);
  assert.deepEqual(out.slice(0, 10), ['m 65535 65535 => LIVE:ok | move 1000,500', 'r 50 -100 => LIVE:ok | move 1000,400', 'b 0 1 => LIVE:ok | mouse 2 0', 'b 0 0 => LIVE:ok | mouse 4 0',
    'b 1 1 => LIVE:ok | mouse 8 0', 'b 1 0 => LIVE:ok | mouse 16 0', 'w 0 -240 => LIVE:ok | mouse 2048 -240', 'k 162 0 1 => LIVE:ok | key 162 0', 'k 37 1 1 => LIVE:ok | key 37 1', 'b 0 1 => LIVE:ok | mouse 2 0']);
  const last = out[10].split(' | ')[1].split(', ').sort();
  assert.deepEqual(last, ['key 162 2', 'key 37 3', 'mouse 4 0']);
});
