'use strict';

// VS Code 없이 원격 서버를 돌리기 위한 통역 계층.
// 서버(extension.js)는 `require('vscode')`로 터미널·클립보드 등을 부탁하는데, 여기서 같은 모양으로 답하고 실제 일은 Herdr와 Windows에 맡긴다.
const { execFile } = require('child_process');
const { EventEmitter } = require('events');
const os = require('os');
const path = require('path');
const { cleanEnv } = require('./herdr-link');
const { KEYS, SCROLL, PROVIDERS } = require('./herdr-terminals');

const HISTORY_LINES = 3000;
const WATCH_MS = 90 * 1000; // 아무도 안 보는 화면은 이만큼 뒤에 그만 받는다
const LOOK_MS = 5000; // PC에서 보고 있는 터미널은 이보다 자주 묻지 않는다
const LABEL = 'remote'; // 원격 작업 번호를 Herdr 터미널에 붙여 두는 이름표. 서버가 다시 켜져도 이것으로 잇는다.
const PROGRAMS = { 'claude.exe': 'claude', claude: 'claude', 'codex.exe': 'codex', codex: 'codex' };

function runApp(command, args) {
  const exe = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'herdr-app', 'herdr-app.exe');
  const list = command === 'status' ? ['status'] : ['do', command, ...Object.entries(args || {}).flatMap(([k, v]) => ['--' + k, String(v)])];
  return new Promise((resolve, reject) => execFile(exe, list, { encoding: 'utf8', timeout: 6000, windowsHide: true, env: cleanEnv() }, (err, out) => {
    let data = null;
    try { data = JSON.parse(out); } catch (_) {}
    if (err || !data || data.error) reject(new Error(data?.error || err?.message || 'Herdr 앱이 답하지 않았습니다.'));
    else resolve(data);
  }));
}

function runPowerShell(script, env, timeout = 20000) {
  return new Promise((resolve, reject) => execFile('powershell.exe', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-Command', '[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $ErrorActionPreference="Stop"; ' + script],
    { encoding: 'utf8', timeout, windowsHide: true, env: { ...process.env, ...env } }, (err, out) => err ? reject(err) : resolve(out.trim())));
}

class Terminal {
  constructor(host, record, options = {}) {
    this.host = host;
    this.record = record;
    this.options = options;
    this.queue = [];
    this.ready = Promise.resolve();
  }

  get creationOptions() { return { name: this.options.name, env: this.options.env || { REMOTE_SESSION_ID: this.record?.labels?.[LABEL] } }; }
  get herdrId() { return this.record?.address || ''; }
  get pid() { return this.record?.pid || 0; }
  get processId() { return this.ready.then(() => this.pid, () => 0); }
  get since() { return this.record ? new Date(this.record.created_ms).toISOString() : undefined; }
  get dimensions() { return this.record ? { columns: this.record.cols, rows: this.record.rows } : undefined; }
  get shellIntegration() { return { cwd: { fsPath: this.record?.foreground?.cwd || this.record?.cwd || '' } }; }

  // Herdr의 'where' 이름표는 '공간 이름 / 탭 이름'이다. 탭 이름이 숫자뿐이면 공간 이름이 더 알아보기 쉽다.
  get place() {
    const where = String(this.record?.labels?.where || ''), at = where.lastIndexOf(' / ');
    return at < 0 ? { space: where, tab: '' } : { space: where.slice(0, at), tab: where.slice(at + 3) };
  }
  get space() { return this.place.space; }
  get name() {
    const { space, tab } = this.place;
    if (tab && !/^\d+$/.test(tab)) return tab;
    return space || this.options.title || this.options.name || this.record?.name || this.record?.foreground?.name || this.herdrId;
  }

  // 클로드·코덱스가 Herdr에 직접 알린 상태 (작업 중, 답변 필요 등)
  get agentInfo() {
    const r = this.record, status = r?.status;
    const provider = PROVIDERS[status?.app] || PROGRAMS[String(r?.foreground?.name || '').toLowerCase()];
    if (!provider) return null;
    return { provider, status: status?.state || '', title: String(r.title || '').replace(/^[^\p{L}\p{N}"'“‘(<[]+/u, '').trim() };
  }

  show() { this.host.focus(this); }

  // enter가 false인 날것의 제어 문자는 쓰지 않는다. 키는 pressKey로 보낸다.
  sendText(text, enter = true) {
    if (!enter) return Promise.resolve();
    if (!this.record) { this.queue.push(text); return this.ready; }
    const sent = this.host.call('terminal.send', { terminal: this.herdrId, text }, 20000, true);
    sent.catch(() => {});
    return sent;
  }

  async press(names) { if (names) await this.host.call('terminal.keys', { terminal: this.herdrId, keys: names }, 8000); }
  pressKey(key) { return this.press(Object.hasOwn(KEYS, key) ? KEYS[key] : null); }
  scroll(direction) { return this.press(Object.hasOwn(SCROLL, direction) ? SCROLL[direction] : null); }

  async rename(name) {
    const tab = this.record?.labels?.['herdr.tab'];
    if (!tab) return false;
    await this.host.app('tab.rename', { id: tab, name });
    return true;
  }

  dispose() {
    if (!this.record) return Promise.resolve();
    const done = this.host.call('terminal.kill', { terminal: this.herdrId }, 20000);
    done.catch(() => {});
    return done;
  }
}

class HerdrHost {
  constructor({ link, app = runApp, powershell = runPowerShell, folders = () => [], log = () => {}, restart = () => {}, watchMs = WATCH_MS }) {
    Object.assign(this, { link, app, powershell, folders, log, restart, watchMs });
    this.records = new Map(); // 주소 → Terminal
    this.pending = new Set(); // 만드는 중인 터미널
    this.streams = new Map(); // Terminal → { stop, at, first }
    this.active = null;
    this.looked = 0; // PC에서 보는 터미널을 마지막으로 물은 때
    this.picked = 0; // 휴대폰에서 고를 때마다 하나씩 는다
    this.error = 'Herdr에 연결하는 중입니다.';
    this.events = new EventEmitter();
    this.pc = null; // 화면·입력 일꾼에게 부탁하는 길 (extension.js가 넣어 준다)
    link.on('up', () => link.subscribe(list => this.snapshot(list), e => this.apply(e)).catch(e => log(`herdr subscribe: ${e.message}`)));
    link.on('down', () => {
      this.error = 'Herdr와 연결이 끊겨 다시 잇는 중입니다. PC에서 Herdr가 켜져 있는지 확인해 주세요.';
      for (const t of [...this.streams.keys()]) this.unwatch(t);
      log('herdr link: down');
    });
    this.sweeper = setInterval(() => { for (const [t, s] of this.streams) if (Date.now() - s.at > this.watchMs) this.unwatch(t); }, 15000);
    this.sweeper.unref?.();
    this.api = this.build();
  }

  start() { this.link.open(); }
  stop() { clearInterval(this.sweeper); this.link.close(); }

  // ---- 터미널 목록 ----
  // 다른 컴퓨터(machine/t7)의 터미널은 다루지 않는다
  static shown(r) { return r && r.state === 'live' && typeof r.address === 'string' && r.address.length > 0 && !r.address.includes('/'); }

  snapshot(list) {
    this.error = '';
    const seen = new Set();
    for (const r of list) if (HerdrHost.shown(r)) { seen.add(r.address); this.put(r); }
    for (const address of [...this.records.keys()]) if (!seen.has(address)) this.drop(address);
  }

  put(record) {
    const old = this.records.get(record.address);
    if (old) { old.record = record; return old; }
    const id = record.labels?.[LABEL];
    const mine = id && [...this.pending].find(t => t.options.env?.REMOTE_SESSION_ID === id);
    const term = mine || new Terminal(this, record);
    term.record = record;
    this.pending.delete(term);
    this.records.set(record.address, term);
    if (!mine) this.events.emit('open', term);
    return term;
  }

  drop(address) {
    const term = this.records.get(address);
    if (!term) return;
    this.records.delete(address);
    this.unwatch(term);
    if (this.active === term) this.active = null;
    this.events.emit('close', term);
  }

  apply({ type, terminal: address, data }) {
    const term = this.records.get(address), r = term?.record;
    if (type === 'created' || type === 'restarted') {
      if (term && type === 'restarted') this.unwatch(term);
      if (HerdrHost.shown(data)) this.put(data);
    } else if (!r) return;
    else if (type === 'finished' || type === 'removed') this.drop(address);
    else if (type === 'labels') r.labels = data.labels || {};
    else if (type === 'size') { r.cols = data.cols; r.rows = data.rows; }
    else if (type === 'foreground') r.foreground = data;
    else if (type === 'lost') Object.assign(r, { pid: null, foreground: null });
    else if (['status', 'title', 'turn', 'keep'].includes(type)) Object.assign(r, data);
  }

  async call(method, params, timeout, sending) {
    if (this.error) throw new Error(this.error);
    try { return await this.link.call(method, params, { timeout }); }
    catch (e) {
      if (e.kind === 'not_found' || e.kind === 'finished') throw new Error('터미널이 닫혔습니다. 목록에서 다시 선택하세요.');
      if (e.kind === 'blocked') throw new Error('에이전트가 답변(승인 등)을 기다리고 있습니다. 화면을 보고 빠른 키로 먼저 답해 주세요.');
      if (sending && (e.kind === 'timeout' || e.kind === 'down')) throw new Error('Herdr에서 전송 결과를 받지 못했습니다. 이미 들어갔을 수 있으니 화면을 확인한 뒤 다시 보내세요.');
      throw e.kind === 'down' ? e : new Error(`Herdr: ${e.message}`);
    }
  }

  // ---- 만들기와 보여 주기 ----
  create(options = {}) {
    const term = new Terminal(this, null, options);
    this.pending.add(term);
    // 부르는 쪽이 바로 이어서 보내는 실행 명령까지 모은 다음에 띄운다
    term.ready = new Promise(resolve => setImmediate(resolve)).then(() => this.launch(term, options));
    term.ready.catch(() => {});
    return term;
  }

  async launch(term, { cwd, env = {}, title, name }) {
    try {
      const id = env.REMOTE_SESSION_ID;
      const result = await this.call('terminal.run', { argv: [], cwd: cwd || os.homedir(), env: strings(env), labels: id ? { [LABEL]: id } : {}, no_parent: true, outlive_parent: true, keep: true, size: { cols: 120, rows: 40 } }, 20000);
      const record = result.terminal || result;
      if (!record?.address) throw new Error('Herdr가 터미널을 만들지 못했습니다.');
      // 변경 알림이 먼저 와서 이미 연결됐을 수도 있다
      if (this.records.get(record.address) !== term) { term.record = record; this.records.set(record.address, term); }
      this.pending.delete(term);
      for (const text of term.queue.splice(0)) await term.sendText(text);
      this.choose(term);
      // Herdr 창에 탭으로 보여 준다. 앱이 꺼져 있으면 터미널만 돌고, 나중에 고를 때 탭이 생긴다.
      this.showTab(term, title || name).catch(e => this.log(`herdr tab: ${e.message}`));
    } catch (e) {
      this.pending.delete(term);
      throw e;
    }
  }

  async showTab(term, title) {
    await this.app('terminal.keep', { terminal: term.herdrId, place: 'tab' });
    if (!title) return;
    for (let i = 0; i < 20 && !term.record?.labels?.['herdr.tab']; i++) await new Promise(r => setTimeout(r, 100));
    await term.rename(title);
  }

  choose(term) { this.active = term; this.picked++; this.looked = Date.now(); }

  // PC의 Herdr에서 지금 보고 있는 터미널을 알아 둔다. 휴대폰이 처음 열릴 때 이것을 골라 준다.
  // 아직 아는 것이 없을 때만 답을 기다리고, 그 밖에는 뒤에서 갱신한다. 창이 꺼져 있으면 알던 것을 그대로 둔다.
  look() {
    if (Date.now() - this.looked >= LOOK_MS) {
      this.looked = Date.now();
      const picked = this.picked;
      this.looking = this.app('status').then(({ tab, agent }) => {
        if (picked !== this.picked || !tab) return;
        const inTab = [...this.records.values()].filter(t => t.record.labels?.['herdr.tab'] === tab);
        this.active = inTab.find(t => t.herdrId === agent) || inTab[0] || this.active;
      }, () => {});
    }
    return this.active ? undefined : Promise.race([this.looking, new Promise(r => setTimeout(r, 1200).unref())]);
  }

  // 휴대폰에서 고른 터미널을 PC의 Herdr에서도 앞에 보여 준다. 실패해도 원격 사용에는 지장이 없다.
  focus(term) {
    this.choose(term);
    if (!term.record) return;
    const has = term.record.labels?.['herdr.tab'];
    (has ? this.app('pane.focus', { terminal: term.herdrId }) : this.showTab(term, '')).catch(e => this.log(`herdr focus: ${e.message}`));
  }

  // ---- 채팅 보기 ----
  // 보고 있는 터미널의 화면만 받는다. 처음에는 지난 내용까지 온 다음에 답한다.
  async watch(term) {
    if (this.error) throw new Error(this.error);
    if (!term?.record) return;
    const old = this.streams.get(term);
    if (old) { old.at = Date.now(); return old.first; }
    const stream = { at: Date.now(), stop: null, first: null };
    this.streams.set(term, stream);
    stream.first = new Promise((resolve, reject) => {
      const current = () => this.streams.get(term) === stream;
      let settle;
      const finish = error => {
        clearTimeout(limit);
        clearTimeout(settle);
        stream.finish = null;
        if (error) reject(error); else resolve();
      };
      const limit = setTimeout(finish, 1500);
      stream.finish = finish;
      const arrived = () => { if (stream.finish) { clearTimeout(settle); settle = setTimeout(finish, 60); } };
      this.link.observe(term.herdrId, { cols: term.record.cols, rows: term.record.rows, history: HISTORY_LINES }, {
        onData: data => { if (!current()) return; this.events.emit('data', { terminal: term, data }); arrived(); },
        onResize: (cols, rows) => { if (!current()) return; term.record.cols = cols; term.record.rows = rows; this.events.emit('size', { terminal: term, dimensions: { columns: cols, rows } }); },
        onClose: () => { if (current()) this.unwatch(term); }
      }).then(stop => { if (current()) stream.stop = stop; else stop(); }, e => {
        if (!current()) return;
        this.log(`herdr observe: ${e.message}`);
        this.unwatch(term);
      });
    });
    return stream.first;
  }

  unwatch(term) {
    const stream = this.streams.get(term);
    if (!stream) return;
    this.streams.delete(term);
    stream.finish?.(new Error('Herdr 화면 연결이 끊겨 다시 연결하고 있습니다.'));
    stream.stop?.();
    this.events.emit('reset', term); // 다음에 다시 받을 때 처음부터 그리도록 복원해 둔 화면을 버린다
  }

  // ---- 서버가 부르는 모양 (vscode 모듈과 같은 이름) ----
  build() {
    const host = this, nothing = { dispose() {} };
    const on = name => fn => { host.events.on(name, fn); return { dispose: () => host.events.off(name, fn) }; };
    return {
      herdr: this,
      window: {
        get terminals() { return [...host.records.values(), ...host.pending]; },
        get activeTerminal() { return host.active || undefined; },
        createTerminal: options => host.create(options),
        onDidOpenTerminal: on('open'), onDidCloseTerminal: on('close'),
        onDidWriteTerminalData: on('data'), onDidChangeTerminalDimensions: on('size'),
        createStatusBarItem: () => ({ show() {}, hide() {}, dispose() {} }),
        registerWebviewViewProvider: () => nothing,
        showInformationMessage: async () => undefined,
        showErrorMessage: async text => { host.log(`message: ${text}`); },
        showOpenDialog: async ({ title } = {}) => {
          // 투명한 '항상 위' 창을 먼저 띄워 두어야 고르기 창이 다른 창 뒤에 숨지 않는다
          const dir = await host.powershell('Add-Type -AssemblyName System.Windows.Forms; $f=New-Object Windows.Forms.Form; $f.TopMost=$true; $f.ShowInTaskbar=$false; $f.Opacity=0; $f.StartPosition="CenterScreen"; $f.Show(); $f.Activate(); $d=New-Object Windows.Forms.FolderBrowserDialog; $d.Description=$env:PICK_TITLE; if($d.ShowDialog($f) -eq "OK"){ $d.SelectedPath }', { PICK_TITLE: title || '폴더 고르기' }, 5 * 60 * 1000);
          return dir ? [{ scheme: 'file', fsPath: dir }] : undefined;
        }
      },
      StatusBarAlignment: { Left: 1, Right: 2 },
      Uri: { file: fsPath => ({ scheme: 'file', fsPath }) },
      commands: {
        registerCommand: () => nothing,
        async executeCommand(name) {
          if (name === 'workbench.action.restartExtensionHost' || name === 'workbench.action.reloadWindow') host.restart();
          else if (name === 'workbench.action.toggleMaximizedPanel') await host.app('window.maximize').catch(() => {});
        }
      },
      workspace: {
        get workspaceFolders() { return host.roots().map(fsPath => ({ uri: { fsPath } })); },
        onDidChangeWorkspaceFolders: () => nothing,
        fs: { delete: uri => host.recycle(uri.fsPath) }
      },
      env: { clipboard: {
        async readText() {
          const out = await host.pc?.({ cmd: 'clipget' });
          if (typeof out !== 'string' || !out.startsWith('CLIP:')) throw new Error('PC 클립보드를 읽지 못했습니다.');
          return Buffer.from(out.slice(5), 'base64').toString('utf8');
        },
        async writeText(text) {
          if (await host.pc?.({ cmd: 'clipset', key: Buffer.from(text, 'utf8').toString('base64') }) !== 'CLIPSET') throw new Error('PC 클립보드에 넣지 못했습니다.');
        }
      } }
    };
  }

  // 옮기기 탭의 폴더: 정해 둔 폴더에, 지금 고른 터미널의 폴더가 그 밖이면 하나 더 보여 준다. 홈 폴더나 드라이브 전체는 넓어서 뺀다.
  roots() {
    const list = this.folders();
    const now = this.active?.shellIntegration.cwd.fsPath;
    const inside = (dir, root) => { const rel = path.relative(root, dir); return !rel || (!rel.startsWith('..') && !path.isAbsolute(rel)); };
    if (now && path.isAbsolute(now) && path.dirname(now) !== now && !inside(os.homedir(), now) && !list.some(root => inside(now, root))) return list.concat(now);
    return list;
  }

  // 휴지통이 있는 PC 안의 드라이브에서만 지운다. 네트워크·이동식 드라이브는 휴지통 없이 바로 지워질 수 있다.
  async recycle(target) {
    const out = await this.powershell('$p=$env:TRASH_PATH; if(([IO.DriveInfo][IO.Path]::GetPathRoot($p)).DriveType -ne "Fixed"){ throw "drive" }; Add-Type -AssemblyName Microsoft.VisualBasic; ' +
      'if([IO.Directory]::Exists($p)){ [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($p,"OnlyErrorDialogs","SendToRecycleBin") } else { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p,"OnlyErrorDialogs","SendToRecycleBin") }; if(Test-Path -LiteralPath $p){ throw "left" }; "OK"', { TRASH_PATH: target });
    if (out !== 'OK') throw new Error('trash');
  }
}

function strings(env) { return Object.fromEntries(Object.entries(env).filter(([k, v]) => typeof v === 'string' && !/^path$/i.test(k))); }

module.exports = { HerdrHost, LABEL };
