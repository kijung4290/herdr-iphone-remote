'use strict';

// Herdr(herdr-core)에 열려 있는 터미널을 작업실에 함께 보여 주기 위한 연결.
// VS Code 확장은 자기 창의 터미널만 볼 수 있어서, Herdr 것은 hc 명령으로 목록·화면을 읽고 입력을 보낸다.
// 터미널 ID는 'herdr:t1x'처럼 접두어를 붙여 VS Code 터미널과 섞이지 않게 한다.

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const PREFIX = 'herdr:';
const ADDRESS = /^t[0-9a-z]+$/;
const LIST_MS = 2000;      // 휴대폰이 여러 대여도 목록은 2초에 한 번만 읽는다
const DETAIL_MS = 15000;   // 제목·폭·pid
const HISTORY_LINES = 400;
const KEYS = {
  enter: ['enter'], yes: ['y', 'enter'], no: ['n', 'enter'], esc: ['esc'], ctrlc: ['ctrl+c'],
  backspace: ['backspace'], delete: ['delete'], home: ['home'], end: ['end'],
  tab: ['tab'], shifttab: ['shift+tab'], shiftleft: ['shift+left'], shiftright: ['shift+right'],
  up: ['up'], down: ['down'], left: ['left'], right: ['right']
};
const SCROLL = { upPage: ['pageup'], downPage: ['pagedown'], ctrlU: ['ctrl+u'], ctrlD: ['ctrl+d'] };
const SHELL = /^(powershell|pwsh|cmd|bash|sh|zsh|nu|fish|wsl)(\.exe)?$/i;
const PROVIDERS = { 'claude-code': 'claude', codex: 'codex' };

function defaultRun(args, timeout) {
  const exe = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'herdr-core', 'hc.exe');
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(exe)) { reject(Object.assign(new Error('Herdr가 설치되어 있지 않습니다.'), { kind: 'missing' })); return; }
    execFile(exe, args, { encoding: 'utf8', timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      let data = null;
      for (const text of [stdout, stderr]) { if (!data) { try { data = JSON.parse(text); } catch (_) {} } }
      if (!err && data && !data.error) { resolve(data); return; }
      const detail = data && data.error;
      reject(Object.assign(new Error(detail?.message || (err && err.killed ? 'Herdr가 제때 응답하지 않았습니다.' : 'Herdr에 연결하지 못했습니다.')), { kind: detail?.kind || (err && err.killed ? 'timeout' : '') }));
    });
  });
}

class HerdrTerminals {
  constructor({ run = defaultRun, now = Date.now } = {}) {
    this.run = run;
    this.now = now;
    this.items = [];
    this.at = -Infinity;
    this.pending = null;
    this.details = new Map(); // 주소 → { at, title, cols, pid }
    this.texts = new Map();   // 주소 → { text, version }
  }

  owns(id) { return typeof id === 'string' && id.startsWith(PREFIX); }

  address(id) {
    const address = this.owns(id) ? id.slice(PREFIX.length) : '';
    if (!ADDRESS.test(address)) throw new Error('Herdr 터미널을 다시 선택하세요.');
    return address;
  }

  async detail(address, fresh = false) {
    const hit = this.details.get(address);
    if (!fresh && hit && this.now() - hit.at < DETAIL_MS) return hit;
    try {
      const d = await this.run(['get', address, '--json'], 3000);
      const next = { at: this.now(), title: String(d.title || '').trim(), cols: d.cols || 0, pid: d.pid || 0, shell: SHELL.test(d.foreground?.name || '') };
      this.details.set(address, next);
      return next;
    } catch (_) { return hit || { title: '', cols: 0, pid: 0, shell: false }; }
  }

  // Herdr가 꺼져 있거나 없으면 빈 목록. VS Code 쪽 목록은 이 결과와 상관없이 항상 나와야 한다.
  list() {
    if (this.pending) return this.pending;
    if (this.now() - this.at < LIST_MS) return Promise.resolve(this.items);
    this.pending = (async () => {
      try {
        const data = await this.run(['ls', '--json'], 3000);
        const live = (data.terminals || []).filter(t => t.state === 'live' && ADDRESS.test(t.address));
        this.items = await Promise.all(live.map(async t => {
          const d = await this.detail(t.address);
          const provider = PROVIDERS[t.agent] || '';
          return {
            id: PREFIX + t.address, source: 'herdr', name: d.title || t.name || t.agent || t.address, active: false, task: false,
            cwd: t.cwd || '', pid: d.pid,
            agent: provider ? { provider, status: t.status || '', title: d.title } : null
          };
        }));
        const alive = new Set(live.map(t => t.address));
        for (const map of [this.details, this.texts]) for (const key of map.keys()) if (!alive.has(key)) map.delete(key);
      } catch (_) { this.items = []; }
      this.at = this.now();
      this.pending = null;
      return this.items;
    })();
    return this.pending;
  }

  async snapshot(id, since) {
    const address = this.address(id);
    // 전체 화면 앱(Claude 등)의 지난 내용은 hc가 그 앱을 실제로 스크롤해서 읽는다. 0.7초마다 하면 PC 화면이 흔들리므로
    // 지금 셸이 떠 있을 때만 기록을 함께 읽고, 나머지는 보이는 화면만 읽는다.
    const known = this.items.find(t => t.id === id);
    const { cols, shell } = await this.detail(address, !known?.agent);
    const history = shell && !known?.agent ? HISTORY_LINES : 0;
    let data;
    try { data = await this.run(['read', address, '--json', '--lines', String(history)], 5000); }
    catch (e) { throw this.explain(e); }
    // 터미널 안 그림은 글자로 옮길 수 없는 자리표시 문자(U+10EEEE)로 오므로 뺀다
    const text = String(data.text || '').replace(/\u{10EEEE}\p{M}*/gu, '');
    const old = this.texts.get(address);
    // 확장이 다시 켜져도 휴대폰이 들고 있던 옛 번호와 겹치지 않게 시각에서 시작한다
    const entry = old && old.text === text ? old : { text, version: Math.max(this.now(), (old?.version || 0) + 1) };
    this.texts.set(address, entry);
    if (Number(since) === entry.version) return { available: true, version: entry.version, unchanged: true };
    const lines = text.split(/\r?\n/).map(line => { const t = line.trimEnd(); return t ? [[t]] : []; });
    while (lines.length && !lines[lines.length - 1].length) lines.pop();
    while (lines.length && !lines[0].length) lines.shift();
    return { available: true, version: entry.version, cols, sized: true, alt: false, w: cols || undefined, lines };
  }

  async send(id, text) {
    const address = this.address(id);
    // '--' 뒤에 두어 '-'로 시작하는 글이 옵션으로 읽히지 않게 한다
    try { await this.run(['send', '--json', address, '--', text], 20000); } catch (e) { throw this.explain(e, true); }
  }

  async close(id) {
    const address = this.address(id);
    try { await this.run(['kill', '--json', address], 15000); } catch (e) { throw this.explain(e); }
    this.at = -Infinity; // 다음 목록은 새로 읽는다
    this.items = this.items.filter(t => t.id !== id);
  }

  async press(id, names) {
    const address = this.address(id);
    if (!names) return;
    try { await this.run(['keys', '--json', address, ...names], 5000); } catch (e) { throw this.explain(e); }
  }
  key(id, key) { return this.press(id, Object.hasOwn(KEYS, key) ? KEYS[key] : null); }
  scroll(id, direction) { return this.press(id, Object.hasOwn(SCROLL, direction) ? SCROLL[direction] : null); }

  explain(e, sending) {
    if (e.kind === 'not_found') { this.at = -Infinity; return new Error('Herdr 터미널이 닫혔습니다. 목록에서 다시 선택하세요.'); }
    if (e.kind === 'timeout' && sending) return new Error('Herdr가 아직 응답하지 않습니다. 이미 들어갔을 수 있으니 화면을 확인한 뒤 다시 보내세요.');
    return new Error(`Herdr: ${e.message}`);
  }
}

module.exports = { HerdrTerminals, KEYS, SCROLL, PROVIDERS };
