const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { isAllowedRequest } = require('../remote-guard');
const { loadExtension } = require('./harness.cjs');

test('only loopback and tailnet hosts with a matching origin are accepted', () => {
  const ok = (host, extra) => isAllowedRequest({ host, ...extra });
  assert.equal(ok('127.0.0.1:7788'), true); // 알림 훅
  assert.equal(ok('pc.tail1234.ts.net', { origin: 'https://pc.tail1234.ts.net', 'sec-fetch-site': 'same-origin' }), false);
  assert.equal(ok('evil.example:7788', { origin: 'http://evil.example:7788', 'sec-fetch-site': 'same-origin' }), false);
  assert.equal(ok('pc.tail1234.ts.net.evil.example'), false);
  assert.equal(ok('127.0.0.1.evil.example:7788'), false);
  assert.equal(ok('127.0.0.1:7788', { origin: 'https://other.tail1234.ts.net' }), false);
  assert.equal(ok('127.0.0.1:7788', { origin: 'null' }), false);
  assert.equal(ok(''), false);
});

test('이 PC의 Tailscale HTTPS 주소와 로그인 계정이 모두 맞을 때만 원격을 연다', () => {
  const host = 'pc.tail1234.ts.net', login = 'phone@example.com';
  const state = { padUrl: 'https://' + host, loginSha256: require('crypto').createHash('sha256').update(login).digest('hex') };
  const headers = { host, 'tailscale-user-login': login, origin: state.padUrl, 'sec-fetch-site': 'same-origin' };
  assert.ok(isAllowedRequest(headers, state));
  assert.ok(isAllowedRequest({ ...headers, host: host + ':443', 'tailscale-user-login': login.toUpperCase() }, state));
  assert.ok(isAllowedRequest({ host, 'tailscale-user-login': login, 'sec-fetch-site': 'none' }, state));
  for (const change of [
    { host: 'other.tail1234.ts.net', origin: undefined }, { host: host + ':8443' },
    { 'tailscale-user-login': '' }, { 'tailscale-user-login': 'other@example.com' },
    { 'tailscale-funnel-request': '' }, { 'tailscale-funnel-request': '?1' },
    { origin: 'http://' + host }, { origin: state.padUrl + ':8443' }, { 'sec-fetch-site': 'same-site' }
  ]) assert.equal(isAllowedRequest({ ...headers, ...change }, state), false);
  for (const invalid of [null, {}, { padUrl: state.padUrl }]) assert.equal(isAllowedRequest(headers, invalid), false);
  assert.equal(isAllowedRequest({ host: 'localhost:7788', 'x-forwarded-for': '127.0.0.1' }), false);
});

test('rebinding requests are blocked, and typed text stays out of the clipboard with failures reported', async t => {
  const commands = [];
  let output = 'TYPED:8';
  const app = await loadExtension(async req => { commands.push(req); return output; });
  t.after(() => app.close());
  let clipboard = '원래 내용';
  app.vscode.env = { clipboard: { writeText: async v => { clipboard = v; }, readText: async () => clipboard } };
  const status = await new Promise((resolve, reject) => http.get(app.url + '/api/state', { headers: { Host: 'evil.example:7788', Origin: 'http://evil.example:7788' } }, r => { r.resume(); resolve(r.statusCode); }).on('error', reject));
  assert.equal(status, 403);
  const act = async body => (await fetch(app.url + '/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  assert.equal((await act({ action: 'typePcWindow', text: 'secret!1' })).ok, true);
  assert.equal((await act({ action: 'pcPaste', text: 'secret!2', typeMode: true })).ok, true);
  assert.deepEqual(commands.map(c => c.key), ['1:secret!1', '0:secret!2']);
  assert.equal(clipboard, '원래 내용');
  output = null;
  assert.equal((await act({ action: 'typePcWindow', text: 'x' })).ok, false);
});

test('새 복사본이 생겼을 때만 선택한 글을 읽고, 응답이 끊겨도 복사 키를 반복하지 않는다', async t => {
  let reads = 0, copies = 0;
  const versions = ['SEQ:4', 'SEQ:4', 'SEQ:4', 'SEQ:5', 'SEQ:5', 'SEQ:5', 'SEQ:6', 'SEQ:7', 'SEQ:7', null];
  const app = await loadExtension(async req => {
    if (req.cmd === 'clipversion') return versions.shift();
    assert.equal(req.key, '^c');
    return ++copies < 4 ? 'CTRL:C' : null;
  });
  t.after(() => app.close());
  app.vscode.env = { clipboard: { async readText() { reads++; return '같은 글'; } } };
  const act = (action = 'pcCopy') => fetch(app.url + '/api/action', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action })
  }).then(r => r.json());
  assert.equal((await act()).result.text, '');
  assert.equal(reads, 0);
  assert.equal((await act()).result.text, '같은 글');
  assert.equal((await act()).ok, false, '읽는 중 복사본이 바뀜');
  assert.equal((await act()).ok, false, '복사 키 응답 누락');
  assert.equal((await act()).ok, false, '버전 확인 실패');
  assert.equal(reads, 2);
  assert.equal((await act('getClipboard')).result.text, '같은 글');
  assert.equal(copies, 4);
  assert.deepEqual(versions, []);
});

test('붙여넣을 글이 없으면 PC 복사본을 임의로 쓰지 않고 직접 입력에서는 제어 문자를 거른다', async t => {
  const keys = [], writes = [];
  let reply = 'CTRL:V';
  const app = await loadExtension(async req => { keys.push(req.key); return reply; });
  t.after(() => app.close());
  app.vscode.env = { clipboard: { async writeText(text) { writes.push(text); } } };
  const paste = data => fetch(app.url + '/api/action', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'pcPaste', ...data })
  }).then(r => r.json());
  for (const data of [{}, { text: '' }, { text: '초안', source: 'pc' }, { source: 'pc', typeMode: true },
    ...['', '실행\n', '첫째\r둘째', '셀\t이동', 'a\x1b'].map(text => ({ typeMode: true, text }))]) {
    assert.equal((await paste(data)).ok, false);
  }
  assert.deepEqual(keys, []);
  assert.equal((await paste({ source: 'pc' })).ok, true);
  assert.deepEqual(writes, []);
  assert.equal((await paste({ text: '  초안\n두 줄 😀' })).ok, true);
  assert.deepEqual(writes, ['  초안\n두 줄 😀']);
  reply = 'KEY:^v';
  assert.equal((await paste({ source: 'pc' })).ok, true);
  reply = null;
  assert.equal((await paste({ text: '미확인' })).ok, false);
  app.vscode.env.clipboard.writeText = async () => { throw new Error('사용 중'); };
  assert.equal((await paste({ text: '쓰기 실패' })).ok, false);
  assert.deepEqual(keys, ['^v', '^v', '^v', '^v']);
});

test('unlocking retries the admin helper once before saying it is missing', async t => {
  const answers = ['UNLOCKED:blocked', 'UNLOCKED:blocked', 'UNLOCKED:closed'], calls = [];
  const app = await loadExtension(async req => { calls.push(req.cmd); return req.cmd === 'inputcheck' ? check : answers.shift(); });
  let check = 'INPUT:ok';
  const unlocks = () => calls.filter(c => c === 'unlockclick').length;
  t.after(() => app.close());
  const press = async () => (await (await fetch(app.url + '/api/action', { method: 'POST', body: JSON.stringify({ action: 'unlockClick' }) })).json()).result;
  assert.deepEqual(await press(), { unlocked: true, state: 'closed' });
  assert.equal(unlocks(), 3);
  answers.push('UNLOCKED:0');
  assert.deepEqual(await press(), { unlocked: true, state: '0' });
  assert.equal(unlocks(), 4); // 바로 풀리면 도우미를 부르지 않는다
  answers.push('UNLOCKED:blocked', 'UNLOCKED:0'); check = 'INPUT:blocked'; // 도우미만 풀렸다고 하는 거짓 성공
  assert.deepEqual(await press(), { unlocked: false, state: 'admin' });
});
