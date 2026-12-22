'use strict';

// 옮기기 탭: 작업 폴더의 파일·폴더를 다른 기기로 내려보내고, 다른 기기의 파일과 글을 이 PC로 받는다.
// 확장(extension.js)과 폴백 서버(standalone-server.js)가 함께 쓴다. Host·Origin 검사는 부르는 쪽이 먼저 한다.
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { pipeline } = require('stream/promises');
const { Transform } = require('stream');

const MAX_UPLOAD = 2 * 1024 ** 3;
const MAX_ZIP_BYTES = 2 * 1024 ** 3; // ZIP64 없이 만들 수 있는 크기 안쪽
const MAX_ZIP_FILES = 20000;
const MAX_SCAN = 100000;
const MAX_LIST = 1000;
const MAX_TEXT = 1024 * 1024;
const RECEIVED_ID = 'received';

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

class TransferError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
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
async function scanFolder(dir, baseName) {
  const entries = [], skipped = [];
  let bytes = 0, files = 0, seen = 0;
  const stack = [{ dir, name: baseName }];
  while (stack.length) {
    const cur = stack.pop();
    let items;
    try { items = await fsp.readdir(cur.dir, { withFileTypes: true }); } catch (_) { skipped.push(cur.name + '/ (열 수 없음)'); continue; }
    if (!items.length) entries.push({ dir: true, name: cur.name, mtime: new Date() });
    for (const item of items) {
      if (++seen > MAX_SCAN) throw new TransferError('항목이 너무 많습니다. 더 안쪽 폴더를 골라 주세요.', 413);
      const name = `${cur.name}/${item.name}`;
      const full = path.join(cur.dir, item.name);
      if (isBlockedName(item.name)) { skipped.push(name); continue; }
      if (item.isDirectory()) { stack.push({ dir: full, name }); continue; }
      if (!item.isFile()) { skipped.push(name + ' (바로가기 링크)'); continue; }
      let st;
      try { st = await fsp.lstat(full); } catch (_) { skipped.push(name + ' (열 수 없음)'); continue; }
      bytes += st.size; files++;
      if (files > MAX_ZIP_FILES) throw new TransferError(`파일이 ${MAX_ZIP_FILES.toLocaleString('ko-KR')}개를 넘습니다. 더 안쪽 폴더를 골라 주세요.`, 413);
      if (bytes > MAX_ZIP_BYTES) throw new TransferError('폴더가 2GB를 넘습니다. 더 안쪽 폴더를 고르거나 파일을 하나씩 받아 주세요.', 413);
      entries.push({ file: full, name, size: st.size, mtime: st.mtime });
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

function createFileTransfer({ getRoots, readClipboard, writeClipboard, receivedDir = path.join(os.homedir(), 'Downloads', '받은파일') }) {
  function roots() {
    const list = (getRoots() || []).map((dir, i) => ({ id: String(i), name: path.basename(dir) || dir, dir }));
    return list.concat({ id: RECEIVED_ID, name: '받은파일', dir: receivedDir });
  }

  async function locate(url) {
    const id = url.searchParams.get('root') || '0';
    const root = roots().find(r => r.id === id);
    if (!root) throw new TransferError('PC의 VS Code에서 연 폴더가 없습니다.', 404);
    if (id === RECEIVED_ID) await fsp.mkdir(receivedDir, { recursive: true });
    const target = await resolveInside(root.dir, url.searchParams.get('path'));
    return { root, ...target, stat: await fsp.stat(target.real) };
  }

  async function list(url) {
    const all = roots();
    // 열린 작업 폴더가 없으면 받은파일을 보여 준다
    if (!url.searchParams.get('root')) url.searchParams.set('root', all[0].id);
    const { root, real, rel, stat } = await locate(url);
    if (!stat.isDirectory()) throw new TransferError('폴더가 아닙니다.');
    const dirents = await fsp.readdir(real, { withFileTypes: true });
    const visible = dirents.filter(d => !isBlockedName(d.name) && (d.isDirectory() || d.isFile()));
    visible.sort((a, b) => (b.isDirectory() - a.isDirectory()) || a.name.localeCompare(b.name, 'ko', { numeric: true }));
    const items = await Promise.all(visible.slice(0, MAX_LIST).map(async d => {
      const item = { name: d.name, dir: d.isDirectory() };
      try { const st = await fsp.lstat(path.join(real, d.name)); item.mtime = st.mtimeMs; if (!item.dir) item.size = st.size; } catch (_) {}
      return item;
    }));
    return { roots: all.map(({ id, name }) => ({ id, name })), root: root.id, path: rel, items, hidden: dirents.length - visible.length, truncated: visible.length > MAX_LIST };
  }

  async function check(url) {
    const { root, real, stat } = await locate(url);
    const name = path.basename(real) || safeFileName(root.name);
    if (!stat.isDirectory()) return { name, dir: false, files: 1, bytes: stat.size, skipped: 0 };
    const scan = await scanFolder(real, name);
    return { name: name + '.zip', dir: true, files: scan.files, bytes: scan.bytes, skipped: scan.skipped.length };
  }

  async function download(url, res) {
    const { root, real, stat } = await locate(url);
    const name = path.basename(real) || safeFileName(root.name);
    // 받은 HTML·SVG가 이 서버 주소에서 실행되지 않도록 항상 첨부 파일로만 보낸다
    const headers = { 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'" };
    if (stat.isDirectory()) {
      const scan = await scanFolder(real, name);
      res.writeHead(200, { ...headers, 'Content-Type': 'application/zip', 'Content-Disposition': contentDisposition(name + '.zip') });
      await pipeline(zipStream(scan.entries, scan.skipped), res);
      return;
    }
    if (!stat.isFile()) throw new TransferError('보낼 수 없는 항목입니다.');
    const handle = await fsp.open(real, 'r');
    try {
      const { size } = await handle.stat();
      res.writeHead(200, { ...headers, 'Content-Type': 'application/octet-stream', 'Content-Length': size, 'Content-Disposition': contentDisposition(name) });
      if (!size) res.end();
      else await pipeline(handle.createReadStream({ start: 0, end: size - 1 }), res);
    } finally { await handle.close().catch(() => {}); }
  }

  async function upload(url, req) {
    if (Number(req.headers['content-length']) > MAX_UPLOAD) throw new TransferError('파일은 하나에 2GB까지 보낼 수 있습니다.', 413);
    const wanted = safeFileName(url.searchParams.get('name'));
    const ext = path.extname(wanted);
    const stem = wanted.slice(0, wanted.length - ext.length);
    await fsp.mkdir(receivedDir, { recursive: true });
    let handle, file, name;
    for (let i = 1; !handle; i++) {
      name = i === 1 ? wanted : `${stem} (${i})${ext}`;
      file = path.join(receivedDir, name);
      // 'wx'는 이미 있으면 실패하므로 기존 파일을 절대 덮어쓰지 않는다
      try { handle = await fsp.open(file, 'wx'); } catch (e) { if (e.code !== 'EEXIST' || i >= 1000) throw e; }
    }
    let size = 0;
    const limit = new Transform({ transform(chunk, _enc, cb) {
      size += chunk.length;
      cb(size > MAX_UPLOAD ? new TransferError('파일은 하나에 2GB까지 보낼 수 있습니다.', 413) : null, chunk);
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
    return { name, size, folder: receivedDir };
  }

  async function route(req, res, url) {
    const key = `${req.method} ${url.pathname}`;
    if (key === 'GET /api/files/list') return list(url);
    if (key === 'GET /api/files/check') return check(url);
    if (key === 'GET /api/files/download') { await download(url, res); return undefined; }
    if (key === 'POST /api/files/upload') return upload(url, req);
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

module.exports = { createFileTransfer, isBlockedName, safeFileName };
