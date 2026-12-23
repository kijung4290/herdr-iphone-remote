'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { randomUUID } = require('crypto');
const { execFile, execFileSync } = require('child_process');
const { AgentSessions, SESSION_ID } = require('./agent-sessions');

let cachedUserPath = null;
let warmingUserPath = false;

function fallbackUserPathEntries() {
  return [
    process.env.APPDATA && path.join(process.env.APPDATA, 'npm'),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'agy', 'bin'),
    process.env.USERPROFILE && path.join(process.env.USERPROFILE, '.local', 'bin'),
    process.env.USERPROFILE && path.join(process.env.USERPROFILE, '.bun', 'bin')
  ].filter(Boolean);
}

function mergeUserPathEntries(fromReg) {
  return (fromReg ? String(fromReg).split(';') : []).concat(fallbackUserPathEntries()).map(s => s.trim()).filter(Boolean);
}

// 첫 작업 생성 때 이벤트 루프가 멈추지 않도록 사용자 PATH를 백그라운드로 미리 읽어 둔다
function warmWindowsUserPath() {
  if (process.platform !== 'win32' || cachedUserPath !== null || warmingUserPath) return;
  warmingUserPath = true;
  execFile(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); [Environment]::GetEnvironmentVariable('Path','User')"],
    { encoding: 'utf8', timeout: 2500, windowsHide: true },
    (err, stdout) => {
      warmingUserPath = false;
      if (cachedUserPath === null) {
        cachedUserPath = mergeUserPathEntries(err ? '' : stdout.trim());
      }
    }
  );
}

function readWindowsUserPath() {
  if (cachedUserPath !== null) return cachedUserPath;
  let fromReg = '';
  try {
    fromReg = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); [Environment]::GetEnvironmentVariable('Path','User')"],
      { encoding: 'utf8', timeout: 2500, windowsHide: true }
    ).trim();
  } catch (_) {}
  cachedUserPath = mergeUserPathEntries(fromReg);
  return cachedUserPath;
}

warmWindowsUserPath();

function buildTerminalEnv(id) {
  const env = { REMOTE_SESSION_ID: id, REMOTE_NOTIFY_PORT: '7788' };
  if (process.platform !== 'win32') return env;
  const pathKey = Object.keys(process.env).find(k => k.toLowerCase() === 'path') || 'Path';
  const current = String(process.env[pathKey] || '');
  const npmDir = process.env.APPDATA ? path.join(process.env.APPDATA, 'npm').toLowerCase() : '';
  const currentList = current.split(';').map(s => s.trim()).filter(Boolean);
  const seen = new Set(currentList.map(s => s.toLowerCase()));
  if (npmDir && seen.has(npmDir)) return env;
  const extras = [];
  for (const p of readWindowsUserPath()) {
    const key = p.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      extras.push(p);
    }
  }
  if (extras.length) {
    env[pathKey] = currentList.concat(extras).join(';');
  }
  return env;
}

const DEFAULT_AGENTS = [
  ['claude', 'Claude', 'claude', '#d97745'],
  ['codex', 'Codex', 'codex', '#369b83'],
  ['antigravity', 'Antigravity', 'agy', '#8178d1'],
  ['opencode', 'OpenCode', 'opencode', '#348ba5'],
  ['freebuff', 'Freebuff', 'freebuff', '#c75a88'],
  ['gemini', 'Gemini', 'gemini', '#527ed0']
].map(([id, name, command, color]) => ({ id, name, command, color, cwd: '' }));

function field(value, label, max, required = false) {
  if (typeof value !== 'string') throw new Error(`${label}을 입력하세요.`);
  const text = value.trim();
  if ((required && !text) || text.length > max || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) {
    throw new Error(`${label}은 ${required ? '1~' : ''}${max}자까지 입력할 수 있습니다.`);
  }
  return text;
}

class AgentWorkspace {
  constructor(vscode, file, records = new AgentSessions()) {
    this.vscode = vscode;
    this.file = file;
    this.records = records; // Claude·Codex 대화 기록 (읽기 전용)
    this.termIds = new WeakMap();
    this.pids = new WeakMap(); // 터미널 → 셸 pid (0: 알 수 없음)
    this.pidPending = new WeakSet();
    this.bindings = new Map();
    this.store = { version: 1, agents: DEFAULT_AGENTS.map(a => ({ ...a })), sessions: [] };
    this.error = '';
    this.seen = ''; // 마지막으로 읽거나 쓴 저장 파일의 시각·크기
    this.refresh();
    this.sync();
  }

  stamp() { try { const s = fs.statSync(this.file); return `${s.mtimeMs}:${s.size}`; } catch (_) { return ''; } }

  // VS Code 창이 여러 개면 저장 파일을 함께 쓴다. 다른 창이 고쳤으면 다시 읽고 나서 바꿔야 그 창의 작업이 지워지지 않는다.
  refresh() {
    const now = this.stamp();
    if (this.error || !now || now === this.seen) return;
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8').replace(/^\uFEFF/, ''));
      if (saved.version !== 1 || !Array.isArray(saved.agents) || !Array.isArray(saved.sessions)) throw new Error('invalid store');
      if (saved.agents.some(a => !a || typeof a.id !== 'string' || typeof a.name !== 'string' || typeof a.command !== 'string') || saved.sessions.some(s => !s || typeof s.id !== 'string' || typeof s.title !== 'string' || typeof s.cwd !== 'string' || typeof s.createdAt !== 'string')) throw new Error('invalid records');
      this.store = saved;
      this.seen = now;
    } catch (e) {
      if (e.code !== 'ENOENT') this.error = '작업실 저장 파일을 읽지 못했습니다. 원본을 보존했습니다. PC에서 agent-workspace.json을 확인하세요.';
    }
  }

  commit(change) {
    if (this.error) throw new Error(this.error);
    const before = structuredClone(this.store);
    try {
      const result = change();
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.store, null, 2), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, this.file);
      this.seen = this.stamp();
      return result;
    } catch (e) {
      this.store = before;
      throw e;
    }
  }

  // 셸 pid는 Promise로만 받을 수 있다. 받기 전에는 ID를 정하지 않는다(정했다가 바꾸면 휴대폰의 선택이 끊긴다).
  pidOf(term) {
    if (this.pids.has(term)) return this.pids.get(term);
    const p = term.processId;
    if (!p || typeof p.then !== 'function') {
      this.pids.set(term, Number.isInteger(p) ? p : 0);
      return this.pids.get(term);
    }
    if (!this.pidPending.has(term)) {
      this.pidPending.add(term);
      p.then(pid => this.pids.set(term, Number.isInteger(pid) ? pid : 0), () => this.pids.set(term, 0));
    }
    return undefined;
  }

  // 셸 pid로 ID를 만들어 확장이 다시 켜지거나 창을 새로 불러와도 같은 ID가 나오게 한다
  idFor(term) {
    let id = this.termIds.get(term);
    if (id) return id;
    const envId = term.creationOptions && term.creationOptions.env && term.creationOptions.env.REMOTE_SESSION_ID;
    // 가져온 작업은 이름이 흔해서(pwsh 등) 이름으로 맞추지 않고 pid로만 맞춘다
    const restored = this.store.sessions.find(s => s.id === envId || (!s.adopted && s.terminalName && (s.terminalName === term.name || s.terminalName === term.creationOptions?.name)));
    if (term.herdrId) this.pidOf(term);
    if (restored) id = restored.id;
    else if (term.herdrId) id = `terminal-h-${term.herdrId}`; // Herdr 주소는 PC를 다시 켜도 그대로다
    else {
      const pid = this.pidOf(term);
      if (pid === undefined) return null;
      const adopted = pid && this.store.sessions.find(s => s.adopted && s.pid === pid);
      id = adopted ? adopted.id : pid ? `terminal-p${pid}` : `terminal-${randomUUID()}`;
    }
    this.termIds.set(term, id);
    return id;
  }

  sync() {
    this.refresh();
    this.bindings.clear();
    for (const term of this.vscode.window.terminals) {
      const id = this.idFor(term);
      if (id) this.bindings.set(id, term);
    }
  }

  // 터미널 안에서 돌고 있는 Claude 대화 (셸 pid → ~/.claude/sessions/<pid>.json)
  liveAgents() {
    const byTerm = new Map();
    try {
      const pidOf = t => Number.isInteger(t.pid) ? t.pid : this.pids.get(t);
      const shells = this.vscode.window.terminals.map(pidOf).filter(Boolean);
      const live = this.records.liveByShell(shells);
      for (const t of this.vscode.window.terminals) {
        const hit = live.get(pidOf(t));
        if (hit) byTerm.set(t, { provider: 'claude', sessionId: hit.sessionId, status: hit.status, title: this.records.claudeTitle(hit.sessionId) });
      }
    } catch (_) {}
    return byTerm;
  }

  resolve(id, allowActive = false) {
    this.sync();
    const term = id ? this.bindings.get(id) : allowActive && this.vscode.window.activeTerminal;
    if (!term) throw new Error('대상 터미널이 닫혔습니다. 작업 목록에서 열린 작업을 선택하세요.');
    return term;
  }

  state() {
    this.sync();
    const live = this.liveAgents();
    const taskIds = new Set(this.store.sessions.map(s => s.id));
    const terminals = this.vscode.window.terminals.map((t, index) => ({
      id: this.idFor(t), index, ...this.named(this.idFor(t), t.name), active: t === this.vscode.window.activeTerminal,
      cwd: cwdOf(t), ...(t.space ? { space: t.space } : {}),
      // Herdr는 에이전트가 직접 알린 상태를 준다. 대화 번호는 기록 파일에서 찾은 것을 함께 쓴다.
      agent: t.agentInfo ? { ...live.get(t), ...t.agentInfo } : live.get(t) || null
    })).filter(t => t.id).map(t => ({ ...t, task: taskIds.has(t.id) }));
    return {
      agents: this.store.agents,
      sessions: this.store.sessions.map(s => ({
        ...s, open: this.bindings.has(s.id), active: this.bindings.has(s.id) && this.bindings.get(s.id) === this.vscode.window.activeTerminal,
        status: this.bindings.has(s.id) ? s.status : s.status === 'closed' ? 'closed' : 'detached'
      })).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      terminals, error: this.error,
      defaultCwd: this.vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || process.env.USERPROFILE || process.cwd()
    };
  }

  folder(value) {
    const cwd = value || this.state().defaultCwd;
    if (!path.isAbsolute(cwd) || !fs.statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) {
      throw new Error('PC에 있는 작업 폴더의 전체 경로를 입력하세요.');
    }
    return fs.realpathSync(cwd);
  }

  saveAgent(data) {
    this.refresh();
    const existing = data.id && this.store.agents.find(a => a.id === data.id);
    if (data.id && !existing) throw new Error('에이전트를 찾지 못했습니다. 목록을 새로고침하세요.');
    const agent = {
      id: existing ? existing.id : randomUUID(),
      name: field(data.name, '이름', 40, true),
      command: field(data.command, '실행 명령', 1024, true),
      cwd: field(data.cwd || '', '작업 폴더', 1024),
      color: /^#[\da-f]{6}$/i.test(data.color || '') ? data.color : '#527ed0'
    };
    if (/[\r\n]/.test(agent.command)) throw new Error('실행 명령은 한 줄로 입력하세요.');
    if (agent.cwd) agent.cwd = this.folder(agent.cwd);
    this.commit(() => {
      if (existing) this.store.agents[this.store.agents.indexOf(existing)] = agent;
      else {
        if (this.store.agents.length >= 50) throw new Error('에이전트는 50개까지 등록할 수 있습니다.');
        this.store.agents.push(agent);
      }
    });
    return agent;
  }

  deleteAgent(id) {
    this.refresh();
    if (!this.store.agents.some(a => a.id === id)) throw new Error('에이전트를 찾지 못했습니다.');
    this.commit(() => { this.store.agents = this.store.agents.filter(a => a.id !== id); });
  }

  // launch: 이어서 열기에서 쓰는 실행 명령·원래 대화 ID
  create(data, launch = {}) {
    this.refresh();
    const agent = this.store.agents.find(a => a.id === data.agentId);
    if (!agent) throw new Error('사용할 에이전트를 선택하세요.');
    const id = randomUUID();
    const title = field(data.title || `${agent.name} 작업`, '작업 이름', 80, true);
    const cwd = this.folder(field(data.cwd || agent.cwd || '', '작업 폴더', 1024));
    const command = launch.command || agent.command;
    const session = {
      id, title, agentId: agent.id, agentName: agent.name, command, cwd, ...(launch.resumeOf ? { resumeOf: launch.resumeOf } : {}),
      terminalName: `${agent.name} · ${title} [${id.slice(0, 8)}]`,
      status: 'opened', notes: '', lastPrompt: '', lastMessage: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
    this.commit(() => {
      if (this.store.sessions.length >= 500) throw new Error('보관 중인 작업이 500개입니다. 닫힌 작업을 정리하세요.');
      this.store.sessions.push(session);
    });
    let term;
    try {
      term = this.vscode.window.createTerminal({
        name: session.terminalName, title, cwd,
        env: buildTerminalEnv(id)
      });
      this.termIds.set(term, id);
      this.bindings.set(id, term);
      term.show(false);
      term.sendText(command, true);
    } catch (e) {
      if (term) term.dispose();
      this.commit(() => { this.store.sessions = this.store.sessions.filter(s => s.id !== id); });
      throw e;
    }
    return session;
  }

  // Herdr는 터미널을 띄우는 데 1~2초 걸린다. 실패하면 빈 작업을 남기지 않고 이유를 알린다.
  async whenReady(id) {
    const term = this.bindings.get(id);
    try { await term?.ready; }
    catch (e) {
      this.commit(() => { this.store.sessions = this.store.sessions.filter(s => s.id !== id); });
      throw e;
    }
  }

  // 이미 열려 있는 터미널을 작업실 작업으로 등록한다. 터미널에는 아무것도 입력하지 않는다.
  adopt(data) {
    const term = this.resolve(data.terminalId);
    const id = this.idFor(term);
    if (this.store.sessions.some(s => s.id === id)) throw new Error('이미 작업실에 있는 터미널입니다.');
    const live = this.liveAgents().get(term);
    const name = String(term.name || '').toLowerCase();
    const guess = live ? 'claude' : this.store.agents.find(a => name.includes(a.command.split(/\s/)[0].toLowerCase()) || name.includes(a.name.toLowerCase()))?.id;
    const agent = this.store.agents.find(a => a.id === (data.agentId || guess));
    const own = this.named(id, '');
    const title = field(data.title || own.name || live?.title || term.name || '가져온 터미널', '작업 이름', 80, true);
    const now = new Date().toISOString();
    const session = {
      id, title, agentId: agent ? agent.id : '', agentName: agent ? agent.name : '터미널', command: '',
      cwd: cwdOf(term) || this.state().defaultCwd, terminalName: term.name, adopted: true,
      ...(this.pids.get(term) ? { pid: this.pids.get(term) } : {}), ...(live ? { resumeOf: live.sessionId } : {}),
      status: 'opened', notes: '', lastPrompt: '', lastMessage: '', createdAt: now, updatedAt: now
    };
    this.commit(() => {
      if (this.store.sessions.length >= 500) throw new Error('보관 중인 작업이 500개입니다. 닫힌 작업을 정리하세요.');
      this.store.sessions.push(session);
      if (this.store.names) delete this.store.names[id]; // 이제 작업 이름을 쓴다
    });
    this.bindings.set(id, term);
    return session;
  }

  // /resume 목록과 같은 지난 대화. 지금 VS Code 터미널에서 돌고 있으면 그 터미널 ID를 붙인다.
  recent(query) {
    this.sync();
    const list = this.records.list({ limit: 40, query });
    const where = new Map();
    for (const [term, live] of this.liveAgents()) where.set(live.sessionId, this.idFor(term));
    for (const s of this.store.sessions) if (s.resumeOf && this.bindings.has(s.id) && !where.has(s.resumeOf)) where.set(s.resumeOf, s.id);
    const running = new Set(this.records.liveClaude().map(s => s.sessionId));
    return list.map(h => ({ ...h, terminalId: where.get(h.id) || '', runningElsewhere: !where.has(h.id) && running.has(h.id) }));
  }

  resume(data) {
    const provider = data.provider === 'codex' ? 'codex' : 'claude';
    if (!SESSION_ID.test(data.sessionId || '')) throw new Error('이어서 열 대화를 다시 선택하세요.');
    const found = this.recent().find(h => h.provider === provider && h.id === data.sessionId);
    if (!found) throw new Error('대화 기록을 찾지 못했습니다. 목록을 새로고침하세요.');
    if (found.terminalId) { this.select(found.terminalId); return { switched: true, id: found.terminalId }; }
    if (found.runningElsewhere) throw new Error('이 대화는 VS Code 밖의 터미널에서 실행 중입니다. 그쪽을 닫은 뒤 이어서 여세요.');
    const agent = this.store.agents.find(a => a.id === provider);
    if (!agent) throw new Error(`에이전트 관리에서 ${provider === 'codex' ? 'Codex' : 'Claude'}를 다시 추가하세요.`);
    const command = provider === 'codex' ? `${agent.command} resume ${found.id}` : `${agent.command} --resume ${found.id}`;
    const session = this.create({ agentId: agent.id, title: oneLine(data.title || found.title), cwd: found.cwd }, { command, resumeOf: found.id });
    return { switched: false, id: session.id };
  }

  // 작업으로 등록하지 않은 터미널에 붙인 이름. pid로 만든 ID는 PC를 다시 켜면 다른 터미널이 될 수 있어 그 전 이름은 쓰지 않는다.
  named(id, name) {
    const saved = this.store.names && Object.hasOwn(this.store.names, id || '') ? this.store.names[id] : null;
    if (!saved || (id.startsWith('terminal-p') && saved.at < Date.now() - os.uptime() * 1000)) return { name };
    return { name: saved.name, renamed: true };
  }

  async rename(id, value) {
    this.refresh();
    const name = field(value, '이름', 80, true).replace(/\s+/g, ' ');
    const session = this.store.sessions.find(s => s.id === id);
    if (session) this.update(id, { title: name });
    else {
      if (!id.startsWith('herdr:')) this.resolve(id); // 닫힌 터미널이면 여기서 알려 준다
      this.commit(() => {
        const names = Object.entries(this.store.names || {}).filter(([key]) => key !== id).slice(-199);
        this.store.names = Object.fromEntries(names.concat([[id, { name, at: Date.now() }]]));
      });
    }
    return { name, tab: id.startsWith('herdr:') ? false : await this.renameTab(id) };
  }

  // VS Code에는 '지금 활성 터미널'의 이름만 바꾸는 명령이 있다. 대상이 정말 활성화된 것을 확인한 뒤에만 바꾼다.
  async renameTab(id) {
    this.sync();
    const term = this.bindings.get(id);
    if (!term) return false;
    const session = this.store.sessions.find(s => s.id === id);
    // 새 작업의 탭 이름에는 번호를 남긴다. 확장이 다시 켜졌을 때 이 이름으로 작업을 찾는다.
    const name = !session ? this.named(id, term.name).name : session.adopted ? session.title : `${session.agentName} · ${session.title} [${id.slice(0, 8)}]`;
    if (term.rename) return term.rename(session ? session.title : name).catch(() => false);
    const window = this.vscode.window, before = window.activeTerminal;
    const until = async ok => { for (let i = 0; i < 40 && !ok(); i++) await new Promise(r => setTimeout(r, 25)); return ok(); };
    try {
      term.show(true);
      if (!await until(() => window.activeTerminal === term)) return false;
      await this.vscode.commands.executeCommand('workbench.action.terminal.renameWithArg', { name });
      const done = await until(() => term.name === name);
      this.refresh();
      if (done && this.store.sessions.some(s => s.id === id)) this.commit(() => { this.store.sessions.find(s => s.id === id).terminalName = name; });
      return done;
    } catch (_) { return false; }
    finally { if (before && before !== term && window.terminals.includes(before)) before.show(true); }
  }

  // 안에서 돌던 프로그램도 함께 끝난다. 확인은 화면에서 받는다.
  close(id) {
    return this.resolve(id).dispose();
  }

  dropName(id) {
    this.refresh();
    if (this.store.names && Object.hasOwn(this.store.names, id)) this.commit(() => { delete this.store.names[id]; });
  }

  select(id) {
    const term = this.resolve(id);
    term.show(false);
    return this.vscode.commands.executeCommand('workbench.action.terminal.focus');
  }

  update(id, data) {
    this.refresh();
    const s = this.store.sessions.find(s => s.id === id);
    if (!s) throw new Error('작업을 찾지 못했습니다.');
    const changes = {};
    if (data.title !== undefined) changes.title = field(data.title, '작업 이름', 80, true);
    if (data.notes !== undefined) changes.notes = field(data.notes, '인계 메모', 8000);
    if (data.status !== undefined) {
      if (!['opened', 'sent', 'waiting', 'done', 'stopped', 'closed', 'error'].includes(data.status)) throw new Error('올바른 작업 상태를 선택하세요.');
      changes.status = data.status;
    }
    if (data.lastPrompt !== undefined) changes.lastPrompt = String(data.lastPrompt).slice(0, 4000);
    if (data.lastMessage !== undefined) changes.lastMessage = String(data.lastMessage).slice(0, 4000);
    this.commit(() => Object.assign(s, changes, { updatedAt: new Date().toISOString() }));
    return s;
  }

  sent(term, text, key) {
    const id = this.idFor(term);
    if (!this.store.sessions.some(s => s.id === id)) return;
    if (key === 'ctrlc') this.update(id, { status: 'stopped' });
    else if (text !== undefined) this.update(id, { lastPrompt: text, status: 'sent' });
    else if (key === 'enter' || key === 'yes') this.update(id, { status: 'sent' });
  }

  closed(term) {
    const id = this.idFor(term);
    this.bindings.delete(id);
    if (id) this.dropName(id);
    if (this.store.sessions.some(s => s.id === id)) this.update(id, { status: 'closed' });
  }

  notify(data) {
    this.refresh();
    if (!data.sessionId || !this.store.sessions.some(s => s.id === data.sessionId)) return;
    if (!['waiting', 'done'].includes(data.status)) return;
    this.update(data.sessionId, { status: data.status, lastMessage: data.message || data.body || '' });
  }

  // 알림이 온 작업이 떠 있는 터미널 ID. 작업 번호가 없으면 실행 중인 Claude 대화 번호로 찾는다.
  openTerminalFor(sessionId, agentSession, herdrId) {
    this.sync();
    if (herdrId) for (const [id, term] of this.bindings) if (term.herdrId === herdrId) return id;
    if (sessionId && this.bindings.has(sessionId)) return sessionId;
    if (agentSession) for (const [term, live] of this.liveAgents()) if (live.sessionId === agentSession) return this.idFor(term) || '';
    return '';
  }

  forget(id) {
    this.sync();
    if (this.bindings.has(id)) throw new Error('열린 작업은 목록에서 지울 수 없습니다. 먼저 터미널을 닫으세요.');
    this.commit(() => { this.store.sessions = this.store.sessions.filter(s => s.id !== id); });
  }

  handoff(id) {
    const s = this.store.sessions.find(s => s.id === id);
    if (!s) throw new Error('작업을 찾지 못했습니다.');
    return [
      `다음 작업을 이어서 진행해 주세요: ${s.title}`, `작업 폴더: ${s.cwd}`,
      `이전 에이전트: ${s.agentName}`, '', '작업 인계 메모:', s.notes || '(메모 없음)', '',
      '최근 요청:', s.lastPrompt || '(기록 없음)', '', '최근 완료·대기 알림:', s.lastMessage || '(기록 없음)', '',
      '현재 파일과 변경 사항을 확인하고, 완료한 일과 남은 일을 구분해서 이어서 진행해 주세요.'
    ].join('\n');
  }
}

// 셸 통합이 켜진 터미널은 현재 폴더를 알려 준다
function cwdOf(term) {
  try { return term.shellIntegration?.cwd?.fsPath || ''; } catch (_) { return ''; }
}

function oneLine(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return t.length > 80 ? t.slice(0, 79) + '…' : t;
}

module.exports = { AgentWorkspace, DEFAULT_AGENTS };
