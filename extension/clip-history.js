'use strict';

// PC에서 복사한 글의 기록. 클립보드에는 비밀번호나 개인정보도 지나가므로
// - 사용자가 켜야만 모으고, 기록은 메모리에만 둔다(하루가 지나거나 VS Code를 다시 켜면 사라진다)
// - 직접 고정한 글만 파일로 남긴다
// - 내용은 어떤 로그에도 적지 않는다
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { spawn } = require('child_process');
const { TransferError } = require('./transfer-error');
const { readJson } = require('./file-transfer');

const MAX_ITEMS = 60;
const MAX_PINNED = 30;
const KEEP_MS = 24 * 60 * 60 * 1000;
const PREVIEW = 300;

class ClipHistory {
  constructor({ file, script, start, now = Date.now }) {
    this.file = file;
    this.start = start || (() => spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-File', script], { windowsHide: true }));
    this.now = now;
    this.items = []; // 최근 것부터 { id, text, at, pinned }
    this.version = 1; // 바뀔 때마다 올라간다. 휴대폰은 이 숫자가 달라졌을 때만 목록을 다시 받는다.
    this.enabled = false;
    this.proc = null;
    this.holds = 0;
    this.quietUntil = 0;
    this.restarts = 0;
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      this.enabled = saved.enabled === true;
      this.items = (Array.isArray(saved.pinned) ? saved.pinned : []).filter(i => i && typeof i.id === 'string' && typeof i.text === 'string').map(i => ({ id: i.id, text: i.text, at: Number(i.at) || 0, pinned: true }));
    } catch (_) {}
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ enabled: this.enabled, pinned: this.items.filter(i => i.pinned).map(({ id, text, at }) => ({ id, text, at })) }), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  // 원격을 맡은 창에서만 부른다
  run() {
    if (!this.enabled || this.proc) return;
    const proc = this.proc = this.start();
    let rest = '';
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', chunk => {
      const lines = (rest + chunk).split(/\r?\n/);
      rest = lines.pop();
      for (const line of lines) if (line) this.add(Buffer.from(line, 'base64').toString('utf8'));
    });
    proc.stdin.on('error', () => {});
    const gone = () => {
      if (this.proc !== proc) return;
      this.proc = null;
      // 일꾼이 죽으면 몇 번만 다시 띄운다
      if (this.enabled && this.restarts++ < 5) { this.timer = setTimeout(() => this.run(), 5000); this.timer.unref?.(); }
    };
    proc.on('error', gone);
    proc.on('exit', gone);
  }

  stop() {
    clearTimeout(this.timer);
    const proc = this.proc;
    this.proc = null;
    if (!proc) return;
    try { proc.stdin.end(); } catch (_) {}
    setTimeout(() => { try { proc.kill(); } catch (_) {} }, 1500).unref?.();
  }

  // 원격으로 글을 입력하는 동안 클립보드를 잠깐 빌려 쓰는 것은 기록하지 않는다
  hold() {
    this.holds++;
    let done = false;
    return () => { if (done) return; done = true; this.holds--; this.quietUntil = this.now() + 700; };
  }

  add(text) {
    if (!this.enabled || !text.trim() || this.holds || this.now() < this.quietUntil) return;
    const old = this.items.find(i => i.text === text);
    this.items = [old ? { ...old, at: this.now() } : { id: randomUUID(), text, at: this.now(), pinned: false }].concat(this.items.filter(i => i !== old));
    this.trim();
    this.version++;
  }

  trim() {
    let kept = 0;
    this.items = this.items.filter(i => i.pinned || (this.now() - i.at < KEEP_MS && ++kept <= MAX_ITEMS));
  }

  list() {
    const before = this.items.length;
    this.trim();
    if (this.items.length !== before) this.version++;
    return { enabled: this.enabled, version: this.version,
      items: this.items.slice().sort((a, b) => b.pinned - a.pinned || b.at - a.at).map(i => ({ id: i.id, at: i.at, pinned: i.pinned, length: i.text.length, text: i.text.slice(0, PREVIEW) })) };
  }

  get(id) {
    const item = this.items.find(i => i.id === id);
    if (!item) throw new TransferError('기록에서 지워진 글입니다.', 404);
    return item;
  }

  setEnabled(on) {
    this.enabled = on;
    if (!on) this.items = this.items.filter(i => i.pinned); // 끄면 모아 둔 것도 바로 지운다
    this.version++;
    this.save();
    this.restarts = 0;
    if (on) this.run(); else this.stop();
  }

  pin(id, on) {
    const item = this.get(id);
    if (on && !item.pinned && this.items.filter(i => i.pinned).length >= MAX_PINNED) throw new TransferError(`고정은 ${MAX_PINNED}개까지 할 수 있습니다.`);
    item.pinned = on;
    if (!on) item.at = Math.max(item.at, this.now() - KEEP_MS / 2); // 오래된 글을 풀자마자 사라지지 않게
    this.version++;
    this.save();
  }

  remove(ids) {
    const gone = new Set(ids), pinned = this.items.some(i => i.pinned && gone.has(i.id));
    this.items = this.items.filter(i => !gone.has(i.id));
    this.version++;
    if (pinned) this.save();
  }

  clear() { this.remove(this.items.filter(i => !i.pinned).map(i => i.id)); }
}

// 휴대폰이 쓰는 주소. 요청 검사(Host·Origin)는 부르는 쪽이 먼저 한다.
function createClipApi(history, { writeClipboard, paste }) {
  async function route(req) {
    const url = new URL(req.url, 'http://localhost'), key = `${req.method} ${url.pathname}`;
    if (key === 'GET /api/clips') return history.list();
    if (key === 'GET /api/clips/item') return { text: history.get(url.searchParams.get('id')).text };
    if (req.method !== 'POST') throw new TransferError('지원하지 않는 요청입니다.', 404);
    const data = await readJson(req);
    if (key === 'POST /api/clips/enable') history.setEnabled(data.on === true);
    else if (key === 'POST /api/clips/pin') history.pin(data.id, data.on === true);
    else if (key === 'POST /api/clips/remove') {
      if (!Array.isArray(data.ids)) throw new TransferError('지울 글을 고르세요.');
      history.remove(data.ids);
    } else if (key === 'POST /api/clips/clear') history.clear();
    else if (key === 'POST /api/clips/use') {
      await writeClipboard(history.get(data.id).text);
      if (data.paste === true && !await paste()) throw new TransferError('PC 클립보드에는 넣었지만 붙여넣지 못했습니다. PC에서 Ctrl+V를 눌러 주세요.', 409);
    } else throw new TransferError('지원하지 않는 요청입니다.', 404);
    return history.list();
  }
  return async function handle(req, res) {
    if (!/^\/api\/clips(\/|\?|$)/.test(req.url)) return false;
    let status = 200, body;
    try { body = { ok: true, result: await route(req) }; }
    catch (e) { status = e instanceof TransferError ? e.status : 500; body = { ok: false, error: e instanceof TransferError ? e.message : 'PC에서 처리하지 못했습니다.' }; }
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
    return true;
  };
}

module.exports = { ClipHistory, createClipApi };
