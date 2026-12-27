// PC 클립보드 기록 시험. 가짜 일꾼을 써서 실제 클립보드는 읽지도 바꾸지도 않는다.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ClipHistory } = require('../clip-history');
const { loadExtension } = require('./harness.cjs');

function setup(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clips-'));
  t.after(() => fs.promises.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'sub', 'clip-history.json'), procs = [];
  const start = () => {
    const p = Object.assign(new EventEmitter(), { stdout: Object.assign(new EventEmitter(), { setEncoding() {} }), stdin: Object.assign(new EventEmitter(), { end() { p.ended = true; } }), kill() {} });
    p.copy = text => p.stdout.emit('data', Buffer.from(text).toString('base64') + '\r\n');
    procs.push(p); return p;
  };
  const make = () => new ClipHistory({ file, start, now: options.now });
  return { dir, file, procs, make };
}
const texts = h => h.list().items.map(i => i.text);

test('nothing is recorded until it is turned on, and turning it off wipes the history at once', t => {
  const s = setup(t), h = s.make();
  h.run(); h.add('꺼져 있을 때');
  assert.deepEqual([s.procs.length, texts(h)], [0, []]);
  h.setEnabled(true);
  s.procs[0].copy('첫째'); s.procs[0].copy('둘째\n줄 😀'); s.procs[0].copy('   ');
  assert.deepEqual(texts(h), ['둘째\n줄 😀', '첫째']);
  s.procs[0].copy('첫째'); // 다시 복사하면 하나로 두고 맨 앞으로
  assert.deepEqual(texts(h), ['첫째', '둘째\n줄 😀']);
  const half = Buffer.from('나뉘어 온 글').toString('base64');
  s.procs[0].stdout.emit('data', half.slice(0, 7)); s.procs[0].stdout.emit('data', half.slice(7) + '\n');
  assert.equal(texts(h)[0], '나뉘어 온 글');
  assert.doesNotMatch(fs.readFileSync(s.file, 'utf8'), /첫째|둘째|나뉘어/); // 내용은 파일로 남기지 않는다
  h.setEnabled(false);
  assert.deepEqual([texts(h), s.procs[0].ended], [[], true]);
});

test('only pinned texts survive a restart, and removing them clears the file', t => {
  const s = setup(t), h = s.make();
  h.setEnabled(true);
  h.add('고정할 글'); h.add('지나갈 글');
  const id = h.list().items.find(i => i.text === '고정할 글').id;
  h.pin(id, true);
  assert.deepEqual(texts(h), ['고정할 글', '지나갈 글']);
  h.clear();
  assert.deepEqual(texts(h), ['고정할 글']);
  const again = s.make();
  assert.deepEqual([again.enabled, texts(again)], [true, ['고정할 글']]);
  again.remove([id]);
  assert.doesNotMatch(fs.readFileSync(s.file, 'utf8'), /고정할/);
  assert.throws(() => again.get(id), /지워진/);
  fs.writeFileSync(s.file, '깨짐');
  assert.equal(s.make().enabled, false); // 설정을 읽을 수 없으면 꺼진 것으로 본다
});

test('old and excess texts go away, and text borrowed while typing remotely is ignored', t => {
  let now = 1e12;
  const s = setup(t, { now: () => now }), h = s.make();
  h.setEnabled(true);
  for (let i = 0; i < 80; i++) h.add('글 ' + i);
  assert.equal(h.list().items.length, 60);
  const done = h.hold(); h.add('안'); h.add('녕'); done(); h.add('하'); now += 800; h.add('다음 글');
  assert.deepEqual(texts(h).slice(0, 2), ['다음 글', '글 79']);
  const v = h.version; now += 25 * 3600 * 1000;
  assert.deepEqual(texts(h), []);
  assert.notEqual(h.version, v);
  const long = '가'.repeat(5000); h.add(long);
  const item = h.list().items[0];
  assert.deepEqual([item.text.length, item.length, h.get(item.id).text], [300, 5000, long]);
});

test('the phone can list, copy, paste, pin and delete, and other sites cannot read it', async t => {
  const calls = []; let pasted = 'KEY:^v';
  const app = await loadExtension(async r => { calls.push(r.key || r.cmd); return pasted; });
  t.after(() => app.close());
  let clip = ''; app.vscode.env = { clipboard: { readText: async () => clip, writeText: async v => { clip = v; } } };
  const get = p => fetch(app.url + '/api/clips' + p).then(r => r.json());
  const post = (p, body) => fetch(app.url + '/api/clips' + p, { method: 'POST', body: JSON.stringify(body) }).then(async r => ({ status: r.status, ...(await r.json()) }));
  assert.equal((await get('')).result.enabled, false);
  assert.equal((await post('/enable', { on: true })).result.enabled, true);
  app.clips.add('붙여넣을 글');
  const before = (await (await fetch(app.url + '/api/state')).json()).clips;
  app.clips.add('새 글');
  assert.ok((await (await fetch(app.url + '/api/state')).json()).clips > before);
  const id = (await get('')).result.items.find(i => i.text === '붙여넣을 글').id;
  assert.equal((await get('/item?id=' + id)).result.text, '붙여넣을 글');
  assert.equal((await post('/use', { id, paste: true })).ok, true);
  assert.deepEqual([clip, calls.at(-1)], ['붙여넣을 글', '^v']);
  pasted = null;
  const failed = await post('/use', { id, paste: true });
  assert.deepEqual([failed.status, failed.ok], [409, false]); // 붙여넣지 못했으면 된 것처럼 말하지 않는다
  assert.equal((await post('/remove', { ids: [id] })).result.items.length, 1);
  assert.equal((await post('/use', { id })).status, 404);
  for (const [p, body] of [['/remove', {}], ['/nope', {}]]) assert.ok((await post(p, body)).status >= 400);
  assert.equal((await fetch(app.url + '/api/clips', { headers: { Origin: 'https://evil.example' } })).status, 403);
});
