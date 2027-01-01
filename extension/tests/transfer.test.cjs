// 옮기기 탭 서버 시험. 임시 폴더만 쓰고 실제 작업 폴더·다운로드 폴더·클립보드는 건드리지 않는다.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { execFile, execFileSync } = require('child_process');
const { createFileTransfer, isBlockedName, safeFileName } = require('../file-transfer');
const { ReceiveDest } = require('../receive-dest');
const { Outbox } = require('../outbox');
const { isAllowedRequest } = require('../remote-guard');

async function setup(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'transfer-test-'));
  const root = path.join(base, 'work'), received = path.join(base, 'received');
  const write = (rel, data) => { const f = path.join(base, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); };
  write('work/보고서/결과 1.txt', '한글 내용');
  write('work/보고서/빈파일.txt', '');
  write('work/보고서/.env', 'KEY=1');
  write('work/보고서/node_modules/a.js', 'x');
  write('work/page.html', '<script>1</script>');
  write('work/.env', 'KEY=1');
  write('work/.git/config', 'x');
  write('work-secret/a.txt', 'outside');
  fs.mkdirSync(path.join(root, '보고서', '빈폴더'));
  fs.symlinkSync(path.join(base, 'work-secret'), path.join(root, 'link'), 'junction');
  let clip = 'PC 글';
  const events = [], trashed = [];
  const outbox = new Outbox(path.join(base, 'outbox'));
  const handle = createFileTransfer({ outbox, receivedItems: new Outbox(path.join(base, 'received-notes')), dest: { ready: async () => { fs.mkdirSync(received, { recursive: true }); return { dir: received }; }, current: async () => ({ dir: received }) }, getRoots: () => [root], trash: async f => { if (path.basename(f).includes('잠김')) throw new Error('busy'); trashed.push(path.basename(f)); await fs.promises.rm(f); }, onReceived: n => events.push('received ' + n), onShare: f => events.push('from ' + f), readClipboard: async () => clip, writeClipboard: async v => { clip = v; } });
  const server = http.createServer(async (req, res) => { if (!await handle(req, res)) res.end('page'); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); await fs.promises.rm(base, { recursive: true, force: true }); });
  const url = `http://127.0.0.1:${server.address().port}/api/files/`;
  const post = (p, body) => fetch(url + p, { method: 'POST', body: JSON.stringify(body) });
  return { trashed, events, outbox, post, base, root, received, url, port: server.address().port, write, clip: () => clip, q: p => '?root=0&path=' + encodeURIComponent(p) };
}

test('작업 폴더와 보낸 파일 목록이 모두 없을 때 받은 파일 목록부터 연다', async t => {
  const store = { list: async () => [] };
  const handle = createFileTransfer({ getRoots: () => [], receivedItems: store });
  const server = http.createServer(handle);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/files/list');
  assert.equal(response.status, 200);
  assert.equal((await response.json()).result.root, 'received');
});

test('list hides secrets and links, and paths cannot leave the workspace', async t => {
  const s = await setup(t);
  const data = (await (await fetch(s.url + 'list')).json()).result;
  assert.deepEqual(data.items.map(i => i.name), ['보고서', 'page.html']);
  assert.equal(data.hidden, 3);
  for (const p of ['../work-secret/a.txt', '..\\work-secret\\a.txt', 'link/a.txt', '/Windows/win.ini', 'C:/Windows/win.ini', '.env', '.ENV', '.env.', '.env ', '.env::$DATA', '.git/config', '보고서/../.env', 'a\0b']) {
    for (const op of ['download', 'prepare']) {
      const res = op === 'download' ? await fetch(s.url + op + s.q(p)) : await s.post('prepare', { root: '0', paths: ['page.html', p] });
      assert.ok([403, 404].includes(res.status), `${op} ${JSON.stringify(p)} -> ${res.status}`);
      await res.text();
    }
  }
  assert.equal((await fetch(s.url + 'download?bundle=nope')).status, 410);
  assert.equal((await fetch(s.url + 'download?root=nope&path=page.html')).status, 404);
});

test('downloads are attachments with the original Korean name', async t => {
  const s = await setup(t);
  const res = await fetch(s.url + 'download' + s.q('보고서/결과 1.txt'));
  assert.equal(await res.text(), '한글 내용');
  assert.ok(res.headers.get('content-disposition').includes(encodeURIComponent('결과 1.txt')));
  const html = await fetch(s.url + 'download' + s.q('page.html'));
  assert.equal(html.headers.get('content-type'), 'application/octet-stream');
  assert.match(html.headers.get('content-disposition'), /^attachment/);
  assert.equal((await (await fetch(s.url + 'download' + s.q('보고서/빈파일.txt'))).arrayBuffer()).byteLength, 0);
});

test('a folder ZIP opens in Windows, keeps names and big content, and reports what was left out', async t => {
  const s = await setup(t);
  const big = Buffer.alloc(9 * 1024 * 1024, 'abc한글');
  s.write('work/보고서/big.bin', big);
  const info = (await (await s.post('prepare', { root: '0', paths: ['보고서'] })).json()).result;
  assert.deepEqual([info.name, info.files, info.skipped], ['보고서.zip', 3, 2]);
  const zip = path.join(s.base, 'out.zip');
  fs.writeFileSync(zip, Buffer.from(await (await fetch(s.url + 'download' + s.q('보고서'))).arrayBuffer()));
  const out = path.join(s.base, 'out');
  execFileSync('powershell.exe', ['-NoProfile', '-Command', 'Add-Type -A System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory($env:Z, $env:O)'], { env: { ...process.env, Z: zip, O: out } });
  assert.deepEqual(fs.readdirSync(out).sort(), ['_제외된 항목.txt', '보고서']);
  assert.deepEqual(fs.readdirSync(path.join(out, '보고서')).sort(), ['big.bin', '결과 1.txt', '빈파일.txt', '빈폴더']);
  assert.ok(fs.readFileSync(path.join(out, '보고서/big.bin')).equals(big));
  assert.equal(fs.readFileSync(path.join(out, '보고서/결과 1.txt'), 'utf8'), '한글 내용');
  assert.match(fs.readFileSync(path.join(out, '_제외된 항목.txt'), 'utf8'), /보고서\/\.env/);
  // Windows 기본 tar(bsdtar)는 CRC까지 확인한다
  execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-tf', zip]);
});

test('uploads never overwrite or escape, and interrupted uploads leave nothing', async t => {
  const s = await setup(t);
  const up = (name, body) => fetch(s.url + 'upload?name=' + encodeURIComponent(name), { method: 'POST', body }).then(r => r.json());
  assert.equal((await up('사진.txt'.normalize('NFD'), '1')).result.name, '사진.txt');
  assert.equal((await up('사진.txt', '2')).result.name, '사진 (2).txt');
  assert.equal(fs.readFileSync(path.join(s.received, '사진.txt'), 'utf8'), '1');
  assert.equal((await up('../../evil.txt', '3')).result.name, 'evil.txt');
  assert.equal((await up('empty', '')).result.size, 0);
  const before = fs.readdirSync(s.received).length;
  await new Promise(resolve => {
    const c = net.connect(s.port, '127.0.0.1', () => {
      c.write('POST /api/files/upload?name=cut.bin HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 1000\r\n\r\npartial');
      setTimeout(() => { c.destroy(); resolve(); }, 150);
    });
  });
  for (let i = 0; i < 50 && fs.existsSync(path.join(s.received, 'cut.bin')); i++) await new Promise(r => setTimeout(r, 20));
  assert.equal(fs.readdirSync(s.received).length, before);
  const listed = (await (await fetch(s.url + 'list?root=received')).json()).result;
  assert.ok(listed.items.some(i => i.name === '사진.txt')); // 다른 기기가 다시 받아 갈 수 있다
});

test('clipboard text goes both ways and oversized text is refused', async t => {
  const s = await setup(t);
  assert.equal((await (await fetch(s.url + 'clipboard')).json()).result.text, 'PC 글');
  assert.equal((await fetch(s.url + 'clipboard', { method: 'POST', body: '폰 글\n둘째 줄' })).status, 200);
  assert.equal(s.clip(), '폰 글\n둘째 줄');
  const status = await fetch(s.url + 'clipboard', { method: 'POST', body: 'x'.repeat(1024 * 1024 + 1) }).then(r => r.status, () => 413);
  assert.equal(status, 413);
  assert.equal(s.clip(), '폰 글\n둘째 줄');
});

test('names and guard edge cases', () => {
  for (const n of ['.env', '.ENV.local', 'prod.env', 'server.KEY', 'id_rsa', 'node_modules', 'credentials.json']) assert.equal(isBlockedName(n), true, n);
  for (const n of ['.env.example', 'keyboard.txt', 'environment.md', '열쇠.docx']) assert.equal(isBlockedName(n), false, n);
  assert.equal(safeFileName('CON.txt'), '_CON.txt');
  assert.equal(safeFileName('a:b?.txt. '), 'a_b_.txt');
  assert.equal(safeFileName('..'), '받은 파일');
  const host = 'pc.tail1234.ts.net';
  assert.equal(isAllowedRequest({ host, 'sec-fetch-site': 'none' }), false);
  assert.equal(isAllowedRequest({ host, 'sec-fetch-site': 'same-site' }), false);
  assert.equal(isAllowedRequest({ host, 'tailscale-funnel-request': '?1' }), false);
});

function unzip(s, buf) {
  const zip = path.join(s.base, 'sel.zip'), out = path.join(s.base, 'sel');
  fs.writeFileSync(zip, buf); fs.mkdirSync(out);
  execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', 'sel.zip', '-C', 'sel'], { cwd: s.base });
  return out;
}

test('only the chosen files and folders go into the bundle', async t => {
  const s = await setup(t);
  s.write('work/고르지 않음.txt', 'no');
  const info = (await (await s.post('prepare', { root: '0', paths: ['page.html', '보고서', 'page.html'] })).json()).result;
  assert.deepEqual([info.name, info.zip, info.files], ['page.html 외 1개.zip', true, 3]);
  const out = unzip(s, Buffer.from(await (await fetch(s.url + 'download?bundle=' + info.id)).arrayBuffer()));
  assert.deepEqual(fs.readdirSync(out).sort(), ['_제외된 항목.txt', 'page.html', '보고서']);
  const one = (await (await s.post('prepare', { root: '0', paths: ['page.html'] })).json()).result;
  assert.deepEqual([one.name, one.zip], ['page.html', false]);
  for (const bad of [{ root: '0', paths: [] }, { root: '0', paths: [1] }, { root: '0' }, null]) assert.equal((await s.post('prepare', bad)).status, 400);
});

test('items sent from the PC can live outside the workspace, but not be added over HTTP or include keys', async t => {
  const s = await setup(t);
  s.write('other/a.txt', 'second'); s.write('other/.env', 'KEY');
  await s.outbox.add([path.join(s.base, 'work-secret', 'a.txt'), path.join(s.base, 'other', 'a.txt'), path.join(s.base, 'other', '.env')]);
  await s.outbox.add([path.join(s.base, 'other', 'a.txt')]); // 다시 담아도 하나
  const data = (await (await fetch(s.url + 'list')).json()).result;
  assert.equal(data.root, 'outbox');
  assert.equal(data.items.length, 3);
  const ok = data.items.filter(i => !i.blocked), secret = data.items.find(i => i.blocked);
  assert.equal((await fetch(s.url + 'download?root=outbox&path=' + secret.id)).status, 403);
  const info = (await (await s.post('prepare', { root: 'outbox', paths: ok.map(i => i.id) })).json()).result;
  const out = unzip(s, Buffer.from(await (await fetch(s.url + 'download?bundle=' + info.id)).arrayBuffer()));
  assert.deepEqual(fs.readdirSync(out).sort(), ['a (2).txt', 'a.txt']);
  // 번호 대신 경로를 넣거나 HTTP로 담으려는 시도는 실패한다
  for (const p of ['..\\work\\page.html', path.join(s.base, 'work-secret', 'a.txt')]) assert.equal((await fetch(s.url + 'download?root=outbox&path=' + encodeURIComponent(p))).status, 404);
  assert.equal((await s.post('outbox/add', { paths: ['C:/Windows/win.ini'] })).status, 404);
  const all = data.items.map(i => i.id);
  assert.equal((await s.post('remove', { root: 'outbox', ids: all, trash: true })).status, 403); // PC 원본은 휴지통으로도 보내지 않는다
  assert.equal((await s.post('remove', { root: '0', ids: all })).status, 400);
  assert.equal((await (await s.post('remove', { root: 'outbox', ids: all })).json()).result.removed, 3);
  assert.equal((await s.outbox.ids()).length, 0);
  assert.equal(fs.readFileSync(path.join(s.base, 'other', 'a.txt'), 'utf8'), 'second');
});

test('the Explorer helper records Korean paths, and many items are announced once', async t => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'outbox-test-'));
  t.after(() => fs.promises.rm(base, { recursive: true, force: true }));
  const outbox = new Outbox(path.join(base, 'vscode-remote', 'outbox'));
  const calls = [];
  const watching = outbox.watch(n => calls.push(n), 1200);
  t.after(() => watching.close());
  await watching.ready;
  const files = ['한글 이름 (최종) & 100%.txt', "it's.txt", 'plain.txt'].map(n => path.join(base, n));
  const run = f => new Promise((resolve, reject) => execFile(path.join(process.env.SystemRoot, 'System32', 'wscript.exe'), ['//B', '//Nologo', require('./harness.cjs').remoteFile('send-to-devices.vbs'), f],
    { env: { ...process.env, LOCALAPPDATA: base }, timeout: 15000 }, e => e ? reject(e) : resolve()));
  await Promise.all(files.map(run)); // 탐색기는 고른 파일마다 하나씩 실행한다
  assert.deepEqual((await outbox.list()).map(i => i.target).sort(), files.sort());
  for (let i = 0; i < 40 && !calls.length; i++) await new Promise(r => setTimeout(r, 100));
  assert.equal(calls.reduce((a, b) => a + b, 0), 3);
  assert.equal(calls.length, 1);
});

test('folders are received whole without mixing into an older one, and only received items can be relayed', async t => {
  const s = await setup(t);
  const up = (name, folder, dir, body) => fetch(s.url + 'upload?' + new URLSearchParams({ name, folder, dir }), { method: 'POST', body }).then(r => r.json());
  const mk = async () => (await (await fetch(s.url + 'folder?name=' + encodeURIComponent('사진첩'), { method: 'POST' })).json()).result;
  s.write('received/원래 있던 것.txt', 'private');
  const first = await mk(), second = await mk();
  assert.deepEqual([first.name, second.name], ['사진첩', '사진첩 (2)']);
  assert.equal((await up('a.txt', second.id, '하위', '1')).ok, true);
  assert.equal(fs.readFileSync(path.join(s.received, '사진첩 (2)', '하위', 'a.txt'), 'utf8'), '1');
  // 번호 없이 폴더를 가리키거나, 밖으로 이어지는 링크를 통해 쓸 수 없다
  await up('evil.txt', second.id, '../../work', 'x');
  assert.equal((await up('evil.txt', '../work', '', 'x')).ok, false);
  fs.symlinkSync(s.root, path.join(s.received, '사진첩 (2)', 'out'), 'junction');
  assert.equal((await up('evil.txt', second.id, 'out', 'x')).ok, false);
  assert.equal(fs.existsSync(path.join(s.root, 'evil.txt')), false);
  // 저장 폴더에 원래 있던 파일은 보이지도, 받아지지도, 전달되지도 않는다
  const listed = (await (await fetch(s.url + 'list?root=received')).json()).result.items;
  assert.deepEqual(listed.map(i => i.name).sort(), ['사진첩', '사진첩 (2)']);
  for (const p of ['원래 있던 것.txt', path.join(s.received, '원래 있던 것.txt'), '']) {
    assert.equal((await fetch(s.url + 'download?root=received&path=' + encodeURIComponent(p))).status, 404);
    assert.notEqual((await s.post('share', { ids: [p] })).status, 200);
  }
  for (const ids of [[], null, [null]]) assert.notEqual((await s.post('share', { ids })).status, 200);
  assert.equal((await s.outbox.ids()).length, 0);
  assert.equal((await s.post('share', { ids: [second.id], from: 'phone' })).status, 200);
  assert.deepEqual((await s.outbox.list()).map(n => path.basename(n.target)), ['사진첩 (2)']);
  await new Promise(r => setTimeout(r, 2300));
  assert.deepEqual(s.events, ['from phone', 'received 2']);
});

test('the desktop is the default destination, choices are limited to known folders, and a missing one is reported', async t => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dest-test-'));
  t.after(() => fs.promises.rm(base, { recursive: true, force: true }));
  const known = { desktop: path.join(base, '바탕 화면'), downloads: path.join(base, 'Downloads'), documents: path.join(base, 'Documents') };
  const work = path.join(base, 'work'), usb = path.join(base, 'usb');
  for (const d of [known.desktop, known.downloads, work, usb]) fs.mkdirSync(d);
  let picked = usb;
  const make = () => new ReceiveDest({ file: path.join(base, 'set', 'dest.json'), getRoots: () => [work], knownFolders: async () => known, pickFolder: async () => picked });
  const dest = make();
  assert.equal((await dest.ready()).dir, known.desktop);
  assert.deepEqual((await dest.state()).options.map(o => o.id), ['desktop', 'downloads', 'documents', 'work0']);
  for (const id of ['C:/Windows', '../x', undefined, 'work9']) await assert.rejects(dest.choose(id));
  await dest.choose('downloads');
  assert.equal((await make().ready()).dir, path.join(known.downloads, '받은파일')); // 다시 켜도 기억하고 폴더를 만든다
  await dest.choose('pick');
  for (let i = 0; i < 50 && (await dest.current()).id !== 'custom'; i++) await new Promise(r => setTimeout(r, 20));
  assert.equal((await dest.ready()).dir, usb);
  assert.equal((await dest.state()).options.at(-1).id, 'custom');
  picked = null; // 창을 취소하면 그대로
  await dest.choose('pick'); await new Promise(r => setTimeout(r, 50));
  assert.equal((await dest.current()).dir, usb);
  fs.rmdirSync(usb);
  await assert.rejects(dest.ready(), /다시 골라/);
  assert.equal((await dest.choose('desktop')).current.id, 'desktop');
});

test('received items can be removed from the list only, or together with the file through the recycle bin', async t => {
  const s = await setup(t);
  const up = async name => (await (await fetch(s.url + 'upload?name=' + encodeURIComponent(name), { method: 'POST', body: 'x' })).json()).result;
  const a = await up('a.txt'), b = await up('b.txt'), c = await up('잠김.txt');
  s.write('received/원래 있던 것.txt', 'private');
  await s.post('share', { ids: [b.id] });
  const remove = async body => (await s.post('remove', { root: 'received', ...body })).json();
  assert.deepEqual((await remove({ ids: [a.id] })).result, { removed: 1, failed: [] });
  assert.ok(fs.existsSync(path.join(s.received, 'a.txt'))); // 목록에서만 지움
  assert.deepEqual((await remove({ ids: [b.id, c.id, 'nope', '../x'], trash: true })).result, { removed: 1, failed: ['잠김.txt'] });
  assert.deepEqual(s.trashed, ['b.txt']);
  assert.equal((await s.outbox.ids()).length, 0); // 전달하려고 담아 둔 것도 함께 빠진다
  const left = (await (await fetch(s.url + 'list?root=received')).json()).result;
  assert.deepEqual([left.items.map(i => i.name), left.canTrash], [['잠김.txt'], true]);
  assert.ok(fs.existsSync(path.join(s.received, '원래 있던 것.txt')));
  for (const body of [{ ids: [] }, { ids: 'x' }, {}, { ids: [1] }]) assert.equal((await s.post('remove', { root: 'received', ...body })).status, 400);
});
