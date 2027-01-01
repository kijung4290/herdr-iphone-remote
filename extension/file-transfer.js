'use strict';

// 옮기기 탭: 작업 폴더의 파일·폴더를 다른 기기로 내려보내고, 다른 기기의 파일과 글을 이 PC로 받는다.
// 확장(extension.js)과 폴백 서버(standalone-server.js)가 함께 쓴다. Host·Origin 검사는 부르는 쪽이 먼저 한다.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const zlib = require('zlib');
const { TransferError } = require('./transfer-error');
const { randomUUID } = require('crypto');
const { pipeline } = require('stream/promises');
const { Transform } = require('stream');

const MAX_UPLOAD = 2 * 1024 ** 3;
const MAX_ZIP_BYTES = 2 * 1024 ** 3; // ZIP64 없이 만들 수 있는 크기 안쪽
const MAX_ZIP_FILES = 20000;
const MAX_SCAN = 100000;
const MAX_LIST = 1000;
const MAX_TEXT = 1024 * 1024;
const MAX_ATTACH = 50 * 1024 ** 2;
const ATTACH_KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const BUNDLE_MS = 30 * 60 * 1000;
const RECEIVED_ID = 'received';
const OUTBOX_ID = 'outbox';

// 목록·다운로드·ZIP 어디에도 나가지 않는 이름
const SKIP_DIRS = new Set(['.git', 'node_modules', '.ssh', '.aws', '.gnupg', '.azure', '.kube']);
const SECRET_NAMES = new Set(['.npmrc', '.netrc', '_netrc', '.pypirc', '.git-credentials', '.clasprc.json', '.credentials.json',
  'credentials.json', 'client_secret.json', 'token.json', 'settings.local.json', 'agent.token', 'push.json']);
const SECRET_PATTERNS = [/^\.env($|\..*)/, /\.env$/, /\.(pem|key|pfx|p12|ppk|jks|keystore|kdbx)$/, /^id_(rsa|dsa|ecdsa|ed25519)/, /^client_secret.*\.json$/, /^service[-_]?account.*\.json$/];
const ENV_SAMPLES = new Set(['.env.example', '.env.sample', '.env.template']);

function isBlockedName(name) {
  const n = String(name).toLowerCase();
  if (SKIP_DIRS.has(n) || SECRET_NAMES.has(n)) return true;
  return !ENV_SAMPLES.has(n) && SECRET_PATTERNS.some(re => re.test(n));
}

function isInside(root, target) {
  const rel = path.relative(root, target);
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

// 요청한 상대 경로를 실제 경로로 바꾼 뒤 검사한다.
// Windows는 '.env.'·'.env::$DATA'·'ENV~1'로도 .env를 열어 주므로 요청 글자만 봐서는 안 된다.
async function resolveInside(root, rel) {
  rel = String(rel || '').replace(/\\/g, '/');
  if (rel.includes('\0') || rel.includes(':') || rel.startsWith('/') || rel.split('/').includes('..')) {
    throw new TransferError('작업 폴더 밖의 경로는 열 수 없습니다.', 403);
  }
  let rootReal, real;
  try {
    rootReal = await fsp.realpath(root);
    real = await fsp.realpath(path.join(rootReal, rel));
  } catch (_) { throw new TransferError('파일이나 폴더를 찾을 수 없습니다.', 404); }
  if (!isInside(rootReal, real)) throw new TransferError('작업 폴더 밖의 경로는 열 수 없습니다.', 403);
  const parts = path.relative(rootReal, real).split(path.sep).filter(Boolean);
  if (parts.some(isBlockedName)) throw new TransferError('비밀번호·키 파일이나 .git 같은 폴더는 보내지 않습니다.', 403);
  return { real, rel: parts.join('/') };
}

// 아이폰은 한글 이름을 자모로 풀어(NFD) 보내므로 합치고, Windows에서 못 쓰는 글자를 바꾼다
function safeFileName(name) {
  let n = String(name || '').normalize('NFC').split(/[\\/]/).pop()
    .replace(/[<>:"|?*\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '_').replace(/^\s+|[. ]+$/g, '');
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n)) n = '_' + n;
  if (n.length > 150) {
    const ext = path.extname(n).slice(0, 20);
    n = n.slice(0, 150 - ext.length) + ext;
  }
  return n || '받은 파일';
}

function contentDisposition(name) {
  const encoded = encodeURIComponent(name.toWellFormed ? name.toWellFormed() : name)
    .replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return `attachment; filename="download"; filename*=UTF-8''${encoded}`;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, i) => {
  for (let k = 0; k < 8; k++) i = i & 1 ? 0xedb88320 ^ (i >>> 1) : i >>> 1;
  return i >>> 0;
});
function crcUpdate(crc, buf) {
  if (zlib.crc32) return zlib.crc32(buf, crc);
  crc = ~crc;
  for (let i = 0; i < buf.length; i++) crc = CRC_TABLE[(crc ^ buf[i]) & 255] ^ (crc >>> 8);
  return ~crc >>> 0;
}

function dosTime(date) {
  const d = date.getFullYear() < 1980 ? new Date(1980, 0, 1) : date;
  return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
}

// 파일을 메모리에 모으지 않고 한 조각씩 ZIP으로 내보낸다 (이 서버는 VS Code 확장 안에서 돈다)
async function* zipStream(entries, skipped) {
  const central = [];
  let offset = 0;

  const header = (signature, e) => {
    const isCentral = signature === 0x02014b50;
    const b = Buffer.alloc(isCentral ? 46 : 30);
    let p = b.writeUInt32LE(signature, 0);
    if (isCentral) p = b.writeUInt16LE(20, p);
    p = b.writeUInt16LE(20, p);
    p = b.writeUInt16LE(0x0808, p); // 이름은 UTF-8, 크기·CRC는 내용 뒤에
    p = b.writeUInt16LE(8, p);
    p = b.writeUInt16LE(e.stamp.time, p);
    p = b.writeUInt16LE(e.stamp.date, p);
    p = b.writeUInt32LE(isCentral ? e.crc : 0, p);
    p = b.writeUInt32LE(isCentral ? e.packed : 0, p);
    p = b.writeUInt32LE(isCentral ? e.size : 0, p);
    p = b.writeUInt16LE(e.nameBuf.length, p);
    if (isCentral) { b.writeUInt32LE(e.dir ? 0x10 : 0, 38); b.writeUInt32LE(e.offset, 42); }
    return Buffer.concat([b, e.nameBuf]);
  };

  async function* add(name, mtime, dir, source) {
    const e = { nameBuf: Buffer.from(name.toWellFormed ? name.toWellFormed() : name, 'utf8'), stamp: dosTime(mtime), dir, crc: 0, size: 0, packed: 0, offset };
    const local = header(0x04034b50, e);
    offset += local.length;
    yield local;
    const deflate = zlib.createDeflateRaw({ level: 1 });
    const count = new Transform({ transform(chunk, _enc, cb) { e.crc = crcUpdate(e.crc, chunk); e.size += chunk.length; cb(null, chunk); } });
    const done = pipeline(source, count, deflate);
    done.catch(() => {}); // 오류는 아래 반복문이 던진다
    for await (const chunk of deflate) { e.packed += chunk.length; offset += chunk.length; yield chunk; }
    await done;
    const tail = Buffer.alloc(16);
    tail.writeUInt32LE(0x08074b50, 0); tail.writeUInt32LE(e.crc, 4); tail.writeUInt32LE(e.packed, 8); tail.writeUInt32LE(e.size, 12);
    offset += 16;
    yield tail;
    central.push(e);
  }

  for (const item of entries) {
    if (item.dir) { yield* add(item.name + '/', item.mtime, true, [Buffer.alloc(0)]); continue; }
    let handle;
    try { handle = await fsp.open(item.file, 'r'); } catch (_) { skipped.push(item.name + ' (열 수 없음)'); continue; }
    try {
      // 살펴본 뒤에 커진 파일이 있어도 ZIP 크기 한도를 넘지 않게 그때 크기까지만 읽는다
      const source = item.size ? handle.createReadStream({ start: 0, end: item.size - 1 }) : [Buffer.alloc(0)];
      yield* add(item.name, item.mtime, false, source);
    } finally { await handle.close().catch(() => {}); }
  }
  if (skipped.length) {
    const note = '\ufeff보안 또는 읽기 문제로 ZIP에 넣지 않은 항목입니다.\r\n\r\n' + skipped.join('\r\n') + '\r\n';
    yield* add('_제외된 항목.txt', new Date(), false, [Buffer.from(note, 'utf8')]);
  }

  const start = offset;
  for (const e of central) { const b = header(0x02014b50, e); offset += b.length; yield b; }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length, 8); end.writeUInt16LE(central.length, 10);
  end.writeUInt32LE(offset - start, 12); end.writeUInt32LE(start, 16);
  yield end;
}

// ZIP에 넣을 항목을 미리 훑는다. 바로가기 링크(정션 포함)는 폴더 밖으로 이어질 수 있어 따라가지 않는다.
async function scanItems(items) {
  const entries = [], skipped = [], stack = [];
  let bytes = 0, files = 0, seen = 0;
  const addFile = (file, name, st) => {
    bytes += st.size; files++;
    if (files > MAX_ZIP_FILES) throw new TransferError(`파일이 ${MAX_ZIP_FILES.toLocaleString('ko-KR')}개를 넘습니다. 더 적게 골라 주세요.`, 413);
    if (bytes > MAX_ZIP_BYTES) throw new TransferError('고른 항목이 2GB를 넘습니다. 더 적게 고르거나 파일을 하나씩 받아 주세요.', 413);
    entries.push({ file, name, size: st.size, mtime: st.mtime });
  };
  // 서로 다른 폴더에서 담은 같은 이름의 파일이 ZIP 안에서 겹치지 않게 번호를 붙인다
  const used = new Set();
  for (const item of items) {
    const ext = item.stat.isDirectory() ? '' : path.extname(item.name);
    const stem = item.name.slice(0, item.name.length - ext.length);
    let name = item.name;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${stem} (${i})${ext}`;
    used.add(name.toLowerCase());
    if (item.stat.isDirectory()) stack.push({ dir: item.real, name });
    else addFile(item.real, name, item.stat);
  }
  while (stack.length) {
    const cur = stack.pop();
    let children;
    try { children = await fsp.readdir(cur.dir, { withFileTypes: true }); } catch (_) { skipped.push(cur.name + '/ (열 수 없음)'); continue; }
    if (!children.length) entries.push({ dir: true, name: cur.name, mtime: new Date() });
    if (entries.length > 60000) throw new TransferError('빈 폴더가 너무 많습니다. 더 적게 골라 주세요.', 413); // ZIP은 65,535개까지만 담는다
    for (const child of children) {
      if (++seen > MAX_SCAN) throw new TransferError('항목이 너무 많습니다. 더 안쪽 폴더를 골라 주세요.', 413);
      const name = `${cur.name}/${child.name}`;
      const full = path.join(cur.dir, child.name);
      if (isBlockedName(child.name)) { skipped.push(name); continue; }
      if (child.isDirectory()) { stack.push({ dir: full, name }); continue; }
      if (!child.isFile()) { skipped.push(name + ' (바로가기 링크)'); continue; }
      let st;
      try { st = await fsp.lstat(full); } catch (_) { skipped.push(name + ' (열 수 없음)'); continue; }
      addFile(full, name, st);
    }
  }
  return { entries, skipped, files, bytes };
}

async function readText(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new TransferError('글이 너무 깁니다. 1MB 이내로 줄여 주세요.', 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function readJson(req) {
  const text = await readText(req, MAX_TEXT);
  try { return JSON.parse(text) || {}; } catch (_) { throw new TransferError('요청을 읽을 수 없습니다.'); }
}

function createFileTransfer({ getRoots, readClipboard, writeClipboard, outbox, receivedItems, dest, attachDir, trash, onReceived, onShare }) {
  const bundles = new Map(); // 받기 번호 → 고른 항목. 긴 한글 목록을 주소에 싣지 않으려고 쓴다.

  function roots() {
    return (getRoots() || []).map((dir, i) => ({ id: String(i), name: path.basename(dir) || dir, dir }));
  }

  async function locate(id, rel) {
    const root = roots().find(r => r.id === id);
    if (!root) throw new TransferError('PC에서 연 작업 폴더가 없습니다.', 404);
    const target = await resolveInside(root.dir, rel);
    return { ...target, name: path.basename(target.real) || safeFileName(root.name), stat: await fsp.stat(target.real) };
  }

  // PC에서 직접 고른 항목(outbox)과 다른 기기에서 받은 항목(receivedItems)은 번호로만 찾는다.
  // 작업 폴더 밖이어도 되지만 키 파일은 똑같이 막는다. 저장 폴더 자체를 보여 주면 바탕화면 전체가 드러난다.
  const notesOf = root => root === OUTBOX_ID ? outbox : root === RECEIVED_ID ? receivedItems : null;
  async function locateNote(store, id) {
    const target = store && await store.target(id);
    if (!target) throw new TransferError('목록에서 지워진 항목입니다. 새로고침해 주세요.', 404);
    let real, stat;
    try { real = await fsp.realpath(target); stat = await fsp.stat(real); } catch (_) { throw new TransferError(`${path.basename(target)}: PC에서 옮겨졌거나 지워졌습니다.`, 404); }
    if (real.split(path.sep).some(isBlockedName)) throw new TransferError(`${path.basename(target)}: 비밀번호·키 파일은 보내지 않습니다.`, 403);
    return { real, stat, name: path.basename(real) || '드라이브' };
  }

  async function locateItem(root, rel) {
    const item = notesOf(root) ? await locateNote(notesOf(root), rel) : await locate(root, rel);
    if (!item.stat.isDirectory() && !item.stat.isFile()) throw new TransferError('보낼 수 없는 항목입니다.');
    return item;
  }

  async function listNotes(store, notes) {
    return Promise.all(notes.map(async ({ id, target, added }) => {
      try {
        const { name, stat } = await locateNote(store, id);
        return { id, name, at: added, dir: stat.isDirectory(), ...(stat.isDirectory() ? {} : { size: stat.size }) };
      } catch (e) { return { id, name: path.basename(target), at: added, dir: false, blocked: e.status === 403 ? '키 파일' : '없음' }; }
    }));
  }

  async function list(url) {
    const notes = outbox ? await outbox.list() : [];
    const all = roots();
    const tabs = all.map(({ id, name }) => ({ id, name }));
    tabs.push({ id: RECEIVED_ID, name: '받은파일' });
    if (outbox) tabs.unshift({ id: OUTBOX_ID, name: 'PC에서 보냄', count: notes.length });
    // 처음 열 때는 PC에서 보낸 것이 있으면 그것부터, 열린 작업 폴더가 없으면 받은파일을 보여 준다
    const id = url.searchParams.get('root') || (notes.length ? OUTBOX_ID : all[0]?.id || RECEIVED_ID);
    const store = notesOf(id);
    if (store) {
      const records = store === outbox ? notes : await store.list();
      let shown = await listNotes(store, records.slice(0, MAX_LIST));
      if (store === receivedItems) shown = shown.filter(i => i.blocked !== '없음'); // PC에서 옮기거나 지운 것은 조용히 뺀다
      return { roots: tabs, root: id, path: '', items: shown, hidden: 0, truncated: records.length > MAX_LIST, canTrash: store === receivedItems && !!trash };
    }
    const { real, rel, stat } = await locate(id, url.searchParams.get('path'));
    if (!stat.isDirectory()) throw new TransferError('폴더가 아닙니다.');
    const dirents = await fsp.readdir(real, { withFileTypes: true });
    const visible = dirents.filter(d => !isBlockedName(d.name) && (d.isDirectory() || d.isFile()));
    visible.sort((a, b) => (b.isDirectory() - a.isDirectory()) || a.name.localeCompare(b.name, 'ko', { numeric: true }));
    const items = await Promise.all(visible.slice(0, MAX_LIST).map(async d => {
      const item = { name: d.name, dir: d.isDirectory() };
      try { const st = await fsp.lstat(path.join(real, d.name)); if (!item.dir) item.size = st.size; } catch (_) {}
      return item;
    }));
    return { roots: tabs, root: id, path: rel, items, hidden: dirents.length - visible.length, truncated: visible.length > MAX_LIST };
  }

  // 고른 항목을 확인하고 받기 번호를 준다. 항목 하나가 파일이면 그대로, 나머지는 ZIP으로 받는다.
  async function prepare(req) {
    const { root, paths } = await readJson(req);
    if (typeof root !== 'string' || !Array.isArray(paths) || !paths.length || paths.length > MAX_LIST || !paths.every(p => typeof p === 'string')) {
      throw new TransferError('보낼 항목을 고르세요. 한 번에 1,000개까지 고를 수 있습니다.');
    }
    const unique = [...new Set(paths)];
    const { name, zip, scan } = await collect(root, unique);
    for (const [key, b] of bundles) if (b.expires < Date.now() || bundles.size >= 50) bundles.delete(key);
    const id = randomUUID();
    bundles.set(id, { root, paths: unique, expires: Date.now() + BUNDLE_MS });
    return { id, name, zip, files: scan.files, bytes: scan.bytes, skipped: scan.skipped.length };
  }

  async function collect(root, paths) {
    const items = [];
    for (const p of paths) items.push(await locateItem(root, p));
    const scan = await scanItems(items);
    const zip = items.length > 1 || items[0].stat.isDirectory();
    const name = !zip ? items[0].name : (items.length === 1 ? items[0].name : `${items[0].name} 외 ${items.length - 1}개`) + '.zip';
    return { items, scan, zip, name };
  }

  async function download(url, res) {
    const key = url.searchParams.get('bundle');
    const bundle = key ? bundles.get(key) : { root: url.searchParams.get('root') || '0', paths: [url.searchParams.get('path') || ''], expires: Infinity };
    if (!bundle || bundle.expires < Date.now()) throw new TransferError('받기 준비가 만료되었습니다. 다시 골라 주세요.', 410);
    // 준비한 뒤에 바뀌었을 수 있으므로 경로 검사를 처음부터 다시 한다
    const { items, scan, zip, name } = await collect(bundle.root, bundle.paths);
    // 받은 HTML·SVG가 이 서버 주소에서 실행되지 않도록 항상 첨부 파일로만 보낸다
    const headers = { 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'", 'Content-Disposition': contentDisposition(name) };
    if (zip) {
      res.writeHead(200, { ...headers, 'Content-Type': 'application/zip' });
      await pipeline(zipStream(scan.entries, scan.skipped), res);
      return;
    }
    const handle = await fsp.open(items[0].real, 'r');
    try {
      const { size } = await handle.stat();
      res.writeHead(200, { ...headers, 'Content-Type': 'application/octet-stream', 'Content-Length': size });
      if (!size) res.end();
      else await pipeline(handle.createReadStream({ start: 0, end: size - 1 }), res);
    } finally { await handle.close().catch(() => {}); }
  }

  // 주고받은 기록을 지운다. 다른 기기에서 받은 것은 원하면 PC에 저장된 파일도 휴지통으로 보낸다(되살릴 수 있게).
  // 'PC에서 보냄'의 항목은 PC에 원래 있던 원본이므로 목록에서만 지운다.
  async function removeNotes(req) {
    const { root, ids, trash: withFile } = await readJson(req);
    const store = notesOf(root);
    if (!store || !Array.isArray(ids) || !ids.length || ids.length > MAX_LIST || !ids.every(id => typeof id === 'string')) throw new TransferError('지울 항목을 고르세요.');
    if (withFile && (root !== RECEIVED_ID || !trash)) throw new TransferError('PC의 원본은 지울 수 없습니다. 목록에서만 지울 수 있습니다.', 403);
    const failed = [];
    let removed = 0;
    for (const id of new Set(ids)) {
      const target = await store.target(id);
      if (!target) continue;
      if (withFile && await fsp.lstat(target).then(() => true, () => false)) {
        try {
          if (path.dirname(target) === target) throw new Error('drive');
          await trash(target);
        } catch (_) { failed.push(path.basename(target)); continue; } // 못 지웠으면 기록도 남겨 다시 할 수 있게 한다
        // 다른 기기에 전달하려고 담아 둔 같은 파일도 목록에서 뺀다
        if (outbox) await outbox.remove((await outbox.list()).filter(n => n.target.toLowerCase() === target.toLowerCase()).map(n => n.id));
      }
      await store.remove([id]);
      removed++;
    }
    return { removed, failed };
  }

  // 보낸 기기가 올리기를 모두 끝내고 잠시 조용하면 한 번만 알린다
  let uploading = 0, received = 0, receivedTimer = null;
  function settleReceived() {
    clearTimeout(receivedTimer);
    if (uploading || !received) return;
    receivedTimer = setTimeout(() => { const n = received; received = 0; dest.current().then(d => onReceived && onReceived(n, d)).catch(() => {}); }, 2000);
    receivedTimer.unref?.();
  }

  // 겹치지 않는 이름을 찾는다. make는 이미 있으면 EEXIST로 실패해야 하므로 기존 파일을 덮어쓰지 않는다.
  async function makeUnique(dir, wanted, isFile, make, numbered = (stem, n, ext) => `${stem} (${n})${ext}`) {
    const ext = isFile ? path.extname(wanted) : '';
    const stem = wanted.slice(0, wanted.length - ext.length);
    for (let n = 1; ; n++) {
      const name = n === 1 ? wanted : numbered(stem, n, ext);
      try { return { name, made: await make(path.join(dir, name)) }; } catch (e) { if (e.code !== 'EEXIST' || n >= 1000) throw e; }
    }
  }

  // 폴더째 보낼 때: 먼저 새 폴더를 만들고 그 번호로 안쪽 파일을 올린다.
  // 번호가 있어야만 폴더 안에 쓸 수 있으므로 바탕화면에 원래 있던 폴더에는 섞이지 않는다.
  async function createFolder(url) {
    const { dir } = await dest.ready();
    const { name } = await makeUnique(dir, safeFileName(url.searchParams.get('name')), false, d => fsp.mkdir(d));
    const [id] = await receivedItems.add([path.join(dir, name)]);
    return { id, name };
  }

  async function uploadTarget(url) {
    const id = url.searchParams.get('folder');
    if (!id) return (await dest.ready()).dir;
    const base = await receivedItems.target(id);
    let baseReal;
    try { baseReal = await fsp.realpath(base); } catch (_) { throw new TransferError('보내던 폴더를 찾을 수 없습니다. 다시 보내 주세요.', 404); }
    const parts = String(url.searchParams.get('dir') || '').split(/[\\/]/).filter(Boolean).map(safeFileName);
    if (parts.length > 30) throw new TransferError('폴더가 너무 깊습니다.');
    const target = path.join(baseReal, ...parts);
    await fsp.mkdir(target, { recursive: true });
    if (!isInside(baseReal, await fsp.realpath(target))) throw new TransferError('보낸 폴더 밖에는 저장할 수 없습니다.', 403);
    return target;
  }

  async function saveUpload(req, folder, wanted, max, numbered) {
    const { name, made: handle } = await makeUnique(folder, wanted, true, file => fsp.open(file, 'wx'), numbered);
    const file = path.join(folder, name);
    let size = 0;
    const limit = new Transform({ transform(chunk, _enc, cb) {
      size += chunk.length;
      cb(size > max ? new TransferError(`파일은 하나에 ${max >= 1024 ** 3 ? max / 1024 ** 3 + 'GB' : max / 1024 ** 2 + 'MB'}까지 보낼 수 있습니다.`, 413) : null, chunk);
    } });
    try {
      await pipeline(req, limit, handle.createWriteStream());
      await handle.close();
    } catch (e) {
      // 도중에 끊긴 파일은 온전한 것처럼 남기지 않는다
      await handle.close().catch(() => {});
      await fsp.unlink(file).catch(() => {});
      throw e;
    }
    return { name, size, path: file };
  }

  async function upload(url, req) {
    if (Number(req.headers['content-length']) > MAX_UPLOAD) throw new TransferError('파일은 하나에 2GB까지 보낼 수 있습니다.', 413);
    uploading++;
    clearTimeout(receivedTimer);
    try {
      const inFolder = !!url.searchParams.get('folder');
      const folder = await uploadTarget(url);
      const { name, size, path: file } = await saveUpload(req, folder, safeFileName(url.searchParams.get('name')), MAX_UPLOAD);
      received++;
      return { id: inFolder ? null : (await receivedItems.add([file]))[0], name, size };
    } finally { uploading--; settleReceived(); }
  }

  // 대화에 붙이는 사진·파일. 바탕화면을 어지르지 않게 따로 두고, 에이전트가 읽을 수 있게 경로를 돌려준다. 일주일 지나면 지운다.
  async function attach(url, req) {
    if (!attachDir) throw new TransferError('지원하지 않는 요청입니다.', 404);
    if (Number(req.headers['content-length']) > MAX_ATTACH) throw new TransferError('첨부는 하나에 50MB까지 됩니다.', 413);
    await fsp.mkdir(attachDir, { recursive: true });
    for (const old of await fsp.readdir(attachDir)) {
      const file = path.join(attachDir, old);
      try { const st = await fsp.lstat(file); if (st.isFile() && Date.now() - st.mtimeMs > ATTACH_KEEP_MS) await fsp.unlink(file); } catch (_) {}
    }
    // 터미널에 그대로 써도 나뉘지 않게 빈칸과 따옴표류를 없앤다
    const wanted = safeFileName(url.searchParams.get('name')).replace(/[\s'`$&;()%!^,=]+/g, '_');
    return saveUpload(req, attachDir, wanted, MAX_ATTACH, (stem, n, ext) => `${stem}_${n}${ext}`);
  }

  // 받은 것을 다른 기기도 받게 'PC에서 보냄'에 담는다. 받은 기록이 있는 것만 되고 PC의 다른 파일은 담을 수 없다.
  async function share(req) {
    const { ids, from } = await readJson(req);
    if (!outbox || !Array.isArray(ids) || !ids.length || ids.length > MAX_LIST) throw new TransferError('전달할 항목이 없습니다.');
    const targets = [];
    for (const id of ids) targets.push((await locateNote(receivedItems, id)).real);
    if (onShare) onShare(typeof from === 'string' ? from : '');
    await outbox.add(targets);
    return { count: targets.length };
  }

  async function route(req, res, url) {
    const key = `${req.method} ${url.pathname}`;
    if (key === 'GET /api/files/list') return list(url);
    if (key === 'POST /api/files/prepare') return prepare(req);
    if (key === 'POST /api/files/remove') return removeNotes(req);
    if (key === 'GET /api/files/download') { await download(url, res); return undefined; }
    if (key === 'POST /api/files/upload') return upload(url, req);
    if (key === 'POST /api/files/attach') return attach(url, req);
    if (key === 'POST /api/files/folder') return createFolder(url);
    if (key === 'POST /api/files/share') return share(req);
    if (key === 'GET /api/files/dest') return dest.state();
    if (key === 'POST /api/files/dest') return dest.choose((await readJson(req)).id);
    if (key === 'GET /api/files/clipboard') return { text: await readClipboard() || '' };
    if (key === 'POST /api/files/clipboard') {
      const text = await readText(req, MAX_TEXT);
      if (!text) throw new TransferError('보낼 글을 입력하세요.');
      await writeClipboard(text);
      return { length: text.length };
    }
    throw new TransferError('지원하지 않는 요청입니다.', 404);
  }

  // 처리했으면 true. 오류는 여기서 모두 응답으로 바꿔 서버가 멈추지 않게 한다.
  return async function handle(req, res) {
    if (!req.url.startsWith('/api/files/')) return false;
    const send = (status, body) => {
      // 덜 읽은 업로드가 남아 있으면 연결을 끊어야 다음 요청과 섞이지 않는다
      const headers = { 'Content-Type': 'application/json; charset=utf-8' };
      if (!req.complete) headers.Connection = 'close';
      res.writeHead(status, headers);
      res.end(JSON.stringify(body));
    };
    try {
      const result = await route(req, res, new URL(req.url, 'http://localhost'));
      if (result !== undefined) send(200, { ok: true, result });
    } catch (e) {
      if (res.headersSent || res.destroyed) res.destroy();
      else if (e instanceof TransferError) send(e.status, { ok: false, error: e.message });
      else send(500, { ok: false, error: e.code === 'ENOSPC' ? 'PC 저장 공간이 부족합니다.' : 'PC에서 처리하지 못했습니다. 파일이 사용 중인지 확인해 주세요.' });
    }
    return true;
  };
}

module.exports = { readJson, createFileTransfer, isBlockedName, safeFileName };
