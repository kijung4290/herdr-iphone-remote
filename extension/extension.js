const vscode = require('vscode');
const PLATFORM = vscode.herdr ? 'herdr' : 'vscode'; // herdr: VS Code 없이 herdr-server.js가 띄운 경우
const http = require('http');
const os = require('os');
const path = require('path');
const fs = require('fs');
const net = require('net');
const { exec, execFile, spawn } = require('child_process');
const { AgentWorkspace } = require('./agent-workspace');
const { getIphoneWebAppHtml } = require('./mobile-page');
const { TerminalMirror } = require('./terminal-mirror');
const { HerdrTerminals } = require('./herdr-terminals');
const { isAllowedRequest, isLoopbackHost, readServeState, setSecurityHeaders } = require('./remote-guard');
const { createFileTransfer } = require('./file-transfer');
const { Outbox, showToast } = require('./outbox');
const { ReceiveDest } = require('./receive-dest');
const { createLiveControl } = require('./live-control');
const { PWA_MANIFEST, SERVICE_WORKER_JS, pageBuild, uiText, sendScreenshot } = require('./web-app');
const { watchForFreePort, watchRemoteRoute } = require('./port-watch');
const { ClipHistory, createClipApi } = require('./clip-history');
const { Speech, createSpeechApi } = require('./speech');
const PAGE_BUILD = pageBuild(__dirname, PLATFORM);
const workspace = new AgentWorkspace(vscode, path.join(process.env.LOCALAPPDATA || __dirname, 'vscode-remote', 'agent-workspace.json'));
const terminalMirror = new TerminalMirror(vscode, (msg) => logAction(msg));
// VS Code 없이 Herdr로 돌 때(herdr-server.js)는 Herdr 터미널이 vscode.window.terminals로 들어오므로 따로 읽지 않는다
const herdr = vscode.herdr ? { list: async () => [], owns: () => false } : new HerdrTerminals();
const workspaceRoots = () => (vscode.workspace.workspaceFolders || []).map(f => f.uri.fsPath);
const outbox = new Outbox(path.join(process.env.LOCALAPPDATA || '', 'vscode-remote', 'outbox'));
let outboxWatch = null;
const liveControl = createLiveControl({ script: path.join(process.env.LOCALAPPDATA || '', 'vscode-remote', 'live-control.ps1'), admin: liveAdmin, log: msg => logAction(msg) });
// 다른 기기에서 받은 것의 기록 (30일). 원격 화면의 '받은파일'에는 저장 폴더 전체가 아니라 이것만 보인다.
const receivedItems = new Outbox(path.join(process.env.LOCALAPPDATA || '', 'vscode-remote', 'received'), 30 * 24 * 60 * 60 * 1000);
const receiveDest = new ReceiveDest({
  file: path.join(process.env.LOCALAPPDATA || '', 'vscode-remote', 'receive-dest.json'),
  getRoots: workspaceRoots,
  pickFolder: async () => {
    const picked = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, canSelectMany: false, title: '다른 기기에서 보낸 파일을 저장할 폴더', openLabel: '여기에 저장' });
    return picked && picked[0] && picked[0].scheme === 'file' ? picked[0].fsPath : null;
  }
});
let relayed = null; // 다른 기기가 올려 전달한 직후인지, 보낸 기기는 어디인지
const clipHistory = new ClipHistory({
  file: path.join(process.env.LOCALAPPDATA || '', 'vscode-remote', 'clip-history.json'),
  script: path.join(process.env.LOCALAPPDATA || '', 'vscode-remote', 'clipboard-watch.ps1')
});
const handleClips = createClipApi(clipHistory, {
  writeClipboard: text => vscode.env.clipboard.writeText(text),
  paste: async () => pasteKeySent(await pcCommand({ cmd: 'sendkey', key: '^v' }))
});
const speech = new Speech({ file: path.join(process.env.LOCALAPPDATA || '', 'vscode-remote', 'speech.json'), log: msg => logAction(msg) });
const handleSpeech = createSpeechApi(speech);
const handleFileTransfer = createFileTransfer({
  outbox,
  receivedItems,
  trash: target => vscode.workspace.fs.delete(vscode.Uri.file(target), { recursive: true, useTrash: true }),
  attachDir: path.join(process.env.LOCALAPPDATA || '', 'vscode-remote', 'attachments'),
  dest: receiveDest,
  onReceived: (count, d) => showToast(`파일 ${count}개를 받았습니다`, `${d.name}에 저장했습니다. 누르면 폴더가 열립니다.`, d.dir),
  onShare: from => { relayed = { from, until: Date.now() + 10000 }; },
  getRoots: workspaceRoots,
  readClipboard: () => vscode.env.clipboard.readText(),
  writeClipboard: text => vscode.env.clipboard.writeText(text)
});

// PC에서 우클릭으로 담으면 PC에는 확인 알림을, 아이폰에는 누르면 바로 받을 수 있는 푸시를 보낸다.
// 파일 이름은 잠금 화면에 보일 수 있어 개수만 알린다.
let outboxQuietUntil = 0; // 폰 화면에서 직접 담았을 때는 이미 결과를 보여 주므로 알림을 또 보내지 않는다
async function announceOutbox(count) {
  if (Date.now() < outboxQuietUntil) return;
  const relay = relayed && Date.now() < relayed.until ? relayed : null;
  relayed = null;
  let sent = 0;
  try { sent = (await sendPushToAll({ title: relay ? '다른 기기에서 파일을 보냈습니다' : 'PC에서 파일을 보냈습니다', body: `${count}개 · 눌러서 받기`, tag: 'outbox', url: '/#send' }, relay && relay.from)).sent; } catch (e) { logAction(`outbox push: ${e.message}`); }
  if (relay) return; // PC에는 '파일을 받았습니다' 알림이 따로 뜬다
  await showToast(`${count}개를 옮기기에 담았습니다`, sent ? '받을 기기의 알림을 누르거나 옮기기 탭에서 받으세요.' : '받을 기기의 옮기기 탭에서 받으세요.');
}

// VS Code가 꺼진 뒤에도 폴백 서버가 마지막 작업 폴더를 보여 줄 수 있게 남긴다
function saveTransferRoots() {
  const roots = workspaceRoots();
  if (!roots.length) return;
  try { fs.writeFileSync(path.join(process.env.LOCALAPPDATA || '', 'vscode-remote', 'transfer-roots.json'), JSON.stringify(roots), 'utf8'); } catch (e) {}
}

// Herdr 터미널에 해당 Claude 대화가 떠 있으면 그 터미널 ID를 붙인다 (대화 ID → Herdr 터미널 ID)
async function herdrChats() {
  if (vscode.herdr) return new Map();
  const items = (await herdr.list()).filter(t => t.pid);
  const live = workspace.records.liveByShell(items.map(t => t.pid));
  return new Map(items.filter(t => live.has(t.pid)).map(t => [live.get(t.pid).sessionId, t.id]));
}

// 원격 접속은 Tailscale(내 계정 기기 전용)로만 연다. 리모컨 서버는 이 PC 안(127.0.0.1)에서만 듣는다.
const REMOTE_PORT = Number(process.env.REMOTE_PORT) || 7788; // 환경 변수는 시험용
const PC_CONTROL_PS1 = path.join(process.env.LOCALAPPDATA || '', 'vscode-remote', 'pc-control.ps1');
const HANDOFF_FILE = path.join(path.dirname(PC_CONTROL_PS1), 'standalone-handoff');

// 아이폰 푸시 알림: VAPID 키와 구독(아이폰마다 1개)을 이 파일에 보관한다
const PUSH_FILE = path.join(process.env.LOCALAPPDATA || '', 'vscode-remote', 'push.json');
let webpush = null;
try { webpush = require('web-push'); } catch (e) {}
let qrcode = null;
try { qrcode = require('qrcode-generator'); } catch (e) {}

function makeLocalQrSvg(url) {
  if (!url || !qrcode) return '';
  try {
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    return qr.createSvgTag({ scalable: true, margin: 0 });
  } catch (e) {
    return '';
  }
}
// 구독 요청은 Tailscale 주소(https://<기기>.<tailnet>.ts.net)에서 연 페이지에서만 받는다
const TAILNET_ORIGIN_RE = /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/i;

const AGENTS = [
  {
    id: 'claude',
    commandId: 'aiTerminalStudio.runClaude',
    name: '클로드',
    termName: '🤖 클로드',
    cmd: 'claude',
    statusBarText: '$(sparkle) 클로드',
    tooltip: '터미널에서 클로드 실행 또는 전환 (claude)'
  },
  {
    id: 'codex',
    commandId: 'aiTerminalStudio.runCodex',
    name: '코덱스',
    termName: '🧠 코덱스',
    cmd: 'codex',
    statusBarText: '$(hubot) 코덱스',
    tooltip: '터미널에서 코덱스 실행 또는 전환 (codex)'
  },
  {
    id: 'antigravity',
    commandId: 'aiTerminalStudio.runAntigravity',
    name: '안티그래비티',
    termName: '🚀 안티그래비티',
    cmd: 'agy',
    statusBarText: '$(rocket) 안티그래비티',
    tooltip: '터미널에서 안티그래비티 실행 또는 전환 (agy)'
  },
  {
    id: 'opencode',
    commandId: 'aiTerminalStudio.runOpenCode',
    name: '오픈코드',
    termName: '⚡ 오픈코드',
    cmd: 'opencode',
    statusBarText: '$(terminal) 오픈코드',
    tooltip: '터미널에서 오픈코드 실행 또는 전환 (opencode)'
  },
  {
    id: 'freebuff',
    commandId: 'aiTerminalStudio.runFreebuff',
    name: '프리버프',
    termName: '🔥 프리버프',
    cmd: 'freebuff',
    statusBarText: '$(flame) 프리버프',
    tooltip: '터미널에서 프리버프 실행 또는 전환 (freebuff)'
  }
];

let remoteServer = null;
let publicRemoteUrl = null;
let activeProvider = null;
let remoteStatusBarItem = null;
let isTerminalMaximized = false;

function getEasyFixedPortalUrl() {
  return publicRemoteUrl;
}

function readRemoteState() {
  publicRemoteUrl = readServeState()?.padUrl || null;
}

// 원격은 항상 켜 둔다(해제 기능 없음). 상태 표시줄은 주소만 보여 주고, 누르면 연결을 다시 적용한다.
function updateRemoteBar() {
  if (!remoteStatusBarItem) return;
  remoteStatusBarItem.text = '$(device-mobile) 아이폰 원격';
  remoteStatusBarItem.tooltip = publicRemoteUrl
    ? `아이폰 접속 주소 (Tailscale 전용): ${publicRemoteUrl}\n누르면 원격 연결을 다시 적용합니다`
    : 'Tailscale 연결 대기 중 — 누르면 원격 연결을 다시 적용합니다';
  remoteStatusBarItem.command = 'aiTerminalStudio.toggleRemote';
}

function launchOrFocusAgent(termName, cmd) {
  const existing = vscode.window.terminals.find((t) => t.name === termName);
  if (existing) {
    existing.show(false);
    vscode.commands.executeCommand('workbench.action.terminal.focus');
    return;
  }
  const term = vscode.window.createTerminal({ name: termName });
  term.show(false);
  vscode.commands.executeCommand('workbench.action.terminal.focus');
  if (cmd) {
    term.sendText(cmd);
  }
}

function launchRegisteredAgent(id, fresh = false) {
  const definition = workspace.store.agents.find(a => a.id === id);
  if (!definition) { vscode.window.showInformationMessage('에이전트 목록에서 삭제된 도구입니다. 아이폰 작업실에서 추가할 수 있습니다.'); return; }
  if (!fresh) {
    const existing = workspace.state().sessions.find(s => s.agentId === id && s.open);
    if (existing) { workspace.select(existing.id); return; }
    const legacy = AGENTS.find(a => a.id === id);
    const term = legacy && vscode.window.terminals.find(t => t.name === legacy.termName);
    if (term) { term.show(false); return; }
  }
  try { workspace.create({ agentId: id, title: `${definition.name} 작업` }); }
  catch (e) { vscode.window.showErrorMessage(e.message); }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}

async function scrollActiveTerminal(direction, tuiMode = true, target) {
  const activeTerm = target || vscode.window.activeTerminal;
  if (!activeTerm) return;
  if (activeTerm.herdrId) return activeTerm.scroll(direction);
  activeTerm.show(true);
  if (direction === 'upPage') {
    await vscode.commands.executeCommand('workbench.action.terminal.scrollUpPage');
    if (tuiMode) activeTerm.sendText('\x1b[5~', false);
  } else if (direction === 'downPage') {
    await vscode.commands.executeCommand('workbench.action.terminal.scrollDownPage');
    if (tuiMode) activeTerm.sendText('\x1b[6~', false);
  } else if (direction === 'top') {
    await vscode.commands.executeCommand('workbench.action.terminal.scrollToTop');
  } else if (direction === 'bottom') {
    await vscode.commands.executeCommand('workbench.action.terminal.scrollToBottom');
  } else if (direction === 'ctrlU') {
    activeTerm.sendText('\x15', false);
  } else if (direction === 'ctrlD') {
    activeTerm.sendText('\x04', false);
  }
}

async function sendSpecialKeyToTerminal(key, target) {
  let term = target || vscode.window.activeTerminal;
  if (term?.herdrId) {
    await term.pressKey(key);
    try { workspace.sent(term, undefined, key); } catch (e) { logAction(`workspace status: ${e.message}`); }
    return;
  }
  if (!term) {
    term = vscode.window.createTerminal({ name: '💻 기본 터미널' });
  }
  term.show(false);
  const map = {
    enter: '\r',
    yes: 'y\r',
    no: 'n\r',
    esc: '\x1b',
    ctrlc: '\x03',
    tab: '\t',
    backspace: '\x7f', delete: '\x1b[3~', home: '\x1b[H', end: '\x1b[F',
    shifttab: '\x1b[Z',
    shiftleft: '\x1b[1;2D',
    shiftright: '\x1b[1;2C',
    up: '\x1b[A',
    down: '\x1b[B',
    right: '\x1b[C',
    left: '\x1b[D'
  };
  if (map[key]) {
    term.sendText(map[key], false);
    try { workspace.sent(term, undefined, key); } catch (e) { logAction(`workspace status: ${e.message}`); }
  }
}

function runPcControl(args) {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', PC_CONTROL_PS1, ...args],
      { maxBuffer: 15 * 1024 * 1024, timeout: 15000, windowsHide: true },
      (err, stdout) => {
        if (err || !stdout) resolve(null);
        else resolve(stdout.trim());
      }
    );
  });
}

// 탭할 때마다 PowerShell을 새로 띄우면 시작에만 1초 가까이 걸려 클릭이 늦게 먹는다.
// 그래서 pc-control.ps1을 '-Cmd serve'로 계속 띄워 두고 한 줄(JSON)씩 명령을 보낸다.
// 화면 캡처와 마우스·키 입력은 서로 기다리지 않도록 일꾼을 따로 둔다.
const pcWorkers = {};
let pcWorkerRetryAt = 0; // 부팅·Herdr 동시 실행 직후 초기화가 늦어도 영구 비활성화하지 않고 잠시 후 재시도한다
const PC_WORKER_START_TIMEOUT_MS = 15000;
const PC_WORKER_RETRY_COOLDOWN_MS = 30000;
const PC_WORKER_IDLE_MS = 5 * 60 * 1000; // 이만큼 쓰지 않으면 내려 메모리(하나에 약 0.1GB)를 비운다. 다음에 쓸 때 1초쯤 걸려 다시 뜬다.

function getPcWorker(kind) {
  const old = pcWorkers[kind];
  if (old && !old.dead) return old;
  const w = { queue: [], current: null, buf: '', ready: false, dead: false, proc: null, startTimer: null };
  pcWorkers[kind] = w;
  const fail = () => {
    if (w.dead) return;
    w.dead = true;
    clearTimeout(w.idleTimer);
    if (w.startTimer) { clearTimeout(w.startTimer); w.startTimer = null; }
    // 한 번도 준비되지 못한 일꾼은 undefined를 돌려줘 예전 방식으로 넘기고,
    // 일하다 멈춘 일꾼은 null(실패)로 끝낸다. 키 입력이 두 번 들어가면 안 되므로.
    const result = w.ready ? null : undefined;
    if (!w.ready) {
      pcWorkerRetryAt = Date.now() + PC_WORKER_RETRY_COOLDOWN_MS;
      logAction(`pc worker(${kind}) startup failed; fallback for ${PC_WORKER_RETRY_COOLDOWN_MS / 1000}s`);
    }
    if (w.current) { clearTimeout(w.current.timer); w.current.resolve(result); }
    w.queue.forEach((job) => job.resolve(result));
    w.queue = [];
    w.current = null;
  };
  try {
    w.proc = spawn('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', PC_CONTROL_PS1, '-Cmd', 'serve'
    ], { windowsHide: true });
  } catch (e) {
    fail();
    return w;
  }
  w.proc.stdout.setEncoding('utf8');
  w.proc.stdout.on('data', (chunk) => {
    w.buf += chunk;
    let i;
    while ((i = w.buf.indexOf('\n')) >= 0) {
      const line = w.buf.slice(0, i).replace(/\r$/, '');
      w.buf = w.buf.slice(i + 1);
      if (!w.ready) {
        if (line === 'READY') {
          w.ready = true;
          if (w.startTimer) { clearTimeout(w.startTimer); w.startTimer = null; }
        }
      } else if (w.current) {
        const job = w.current;
        w.current = null;
        clearTimeout(job.timer);
        job.resolve(line || null);
      }
      pumpPcWorker(w);
      restPcWorker(w);
    }
  });
  w.proc.stdin.on('error', () => {});
  w.proc.on('error', fail);
  w.proc.on('exit', fail);
  // 부팅 직후 CPU 부하(Herdr 등 동시 실행)를 감안해 15초 대기 후 실패 시 일시적으로 단발 실행으로 넘긴다
  w.startTimer = setTimeout(() => { if (!w.ready) { try { w.proc.kill(); } catch (e) {} fail(); } }, PC_WORKER_START_TIMEOUT_MS);
  return w;
}

function restPcWorker(w) {
  clearTimeout(w.idleTimer);
  if (w.dead || w.current || w.queue.length) return;
  w.idleTimer = setTimeout(() => {
    if (w.dead || w.current || w.queue.length) return;
    w.dead = true;
    try { w.proc.stdin.end(); } catch (e) {}
  }, PC_WORKER_IDLE_MS);
  w.idleTimer.unref?.();
}

function pumpPcWorker(w) {
  clearTimeout(w.idleTimer);
  if (!w.ready || w.dead || w.current || !w.queue.length) return;
  const job = w.queue.shift();
  w.current = job;
  // 창이 멈춰 SendKeys 등이 끝나지 않으면 일꾼을 버리고 다음 요청 때 새로 띄운다
  job.timer = setTimeout(() => { try { w.proc.kill(); } catch (e) {} }, jobTimeout(job.req, 15000));
  w.proc.stdin.write(JSON.stringify(job.req) + '\n');
}

// 관리자 권한 창(관리자 터미널, 작업 관리자, 보안 프로그램 등)에는 일반 권한 프로그램의
// 클릭·키 입력이 Windows에서 막힌다. 로그인 때 관리자 권한으로 뜨는 입력 도우미(127.0.0.1:7789)가
// 있으면 마우스·키 입력은 그쪽으로 보내고, 없으면 아래 일반 일꾼이 처리한다.
const AGENT_PORT = 7789;
const AGENT_TOKEN_FILE = path.join(process.env.ProgramData || 'C:\\ProgramData', 'VSCodeRemote', 'agent.token');
const AGENT_CMDS = ['click', 'drag', 'dragonly', 'wheel', 'sendkey', 'typetext', 'unlockclick', 'winkey', 'live', 'ping'];
const agent = { sock: null, ready: false, queue: [], current: null, buf: '', retryAt: 0 };

function agentFail() {
  const pending = (agent.current ? [agent.current] : []).concat(agent.queue);
  agent.current = null;
  agent.queue = [];
  agent.ready = false;
  agent.buf = '';
  if (agent.sock) { try { agent.sock.destroy(); } catch (e) {} }
  agent.sock = null;
  agent.retryAt = Date.now() + 1500;
  // 도우미가 일을 받은 뒤 끊겼으면 결과를 모르니 null, 아직 안 보낸 것은 일반 일꾼으로 넘긴다
  pending.forEach((job) => {
    clearTimeout(job.timer);
    job.resolve(job.sent ? null : undefined);
  });
}

// 글자 입력은 한 글자에 0.05~0.1초가 걸리므로 길이만큼 더 기다린다 (중간에 끊기면 글이 잘린다)
function jobTimeout(req, base) {
  return req.cmd === 'typetext' ? base + String(req.key || '').length * 150 : base;
}

function agentPump() {
  if (!agent.ready || agent.current || !agent.queue.length) return;
  const job = agent.queue.shift();
  agent.current = job;
  job.sent = true;
  job.timer = setTimeout(agentFail, jobTimeout(job.req, 10000)); // 메모리가 모자라면 깨어나는 데 몇 초 걸린다. 일찍 끊으면 계속 처음부터 다시 한다
  agent.sock.write(JSON.stringify(job.req) + '\n');
}

function agentConnect() {
  if (agent.sock || Date.now() < agent.retryAt) return !!agent.sock;
  let token = '';
  try { token = fs.readFileSync(AGENT_TOKEN_FILE, 'utf8').trim(); } catch (e) {}
  if (!token) { agent.retryAt = Date.now() + 1500; return false; }
  const sock = net.connect(AGENT_PORT, '127.0.0.1');
  agent.sock = sock;
  sock.setEncoding('utf8');
  sock.setTimeout(9000, () => { if (agent.sock === sock && !agent.ready) agentFail(); });
  sock.on('connect', () => sock.write(token + '\n'));
  sock.on('data', (chunk) => {
    if (agent.sock !== sock) return;
    agent.buf += chunk;
    let i;
    while ((i = agent.buf.indexOf('\n')) >= 0) {
      const line = agent.buf.slice(0, i).replace(/\r$/, '');
      agent.buf = agent.buf.slice(i + 1);
      if (!agent.ready) {
        if (line === 'READY') { agent.ready = true; sock.setTimeout(0); }
      } else if (agent.current) {
        const job = agent.current;
        agent.current = null;
        clearTimeout(job.timer);
        job.resolve(line || null);
      }
      agentPump();
    }
  });
  // 예전 연결의 늦은 close가 새 연결을 끊지 않도록 자기 연결일 때만 정리한다
  sock.on('error', () => { if (agent.sock === sock) agentFail(); });
  sock.on('close', () => { if (agent.sock === sock) agentFail(); });
  return true;
}

function agentCommand(req) {
  return new Promise((resolve) => {
    if (!AGENT_CMDS.includes(req.cmd) || !agentConnect()) { resolve(undefined); return; }
    agent.queue.push({ req, resolve, sent: false });
    agentPump();
  });
}

// 직접 조작의 한 줄을 도우미에게 맡긴다. 답이 없을 때 '아직 못 보냄'과 '보냈지만 모름'과 '도우미 없음'을 가려 준다.
async function liveAdmin(mode, line) {
  const out = await agentCommand({ cmd: 'live', mode, key: line });
  if (out !== undefined) return out === null ? 'LIVE:lost' : out;
  return fs.existsSync(AGENT_TOKEN_FILE) ? 'LIVE:waiting' : null;
}

async function pcCommand(req, kind = 'input') {
  if (kind === 'input') {
    // 이전 관리자 도우미에는 복사 없이 드래그하는 명령이 없다.
    if (req.cmd !== 'dragonly' || await agentCommand({ cmd: 'ping', key: 'dragonly' }) === 'PONG_DRAGONLY') {
      const viaAgent = await agentCommand(req);
      if (viaAgent !== undefined) return viaAgent;
    }
  }
  return pcWorkerCommand(req, kind);
}

function pcWorkerCommand(req, kind) {
  return new Promise((resolve) => {
    if (Date.now() < pcWorkerRetryAt) { resolve(undefined); return; }
    const w = getPcWorker(kind);
    if (w.dead) { resolve(undefined); return; }
    w.queue.push({ req, resolve });
    pumpPcWorker(w);
  }).then((out) => {
    if (out !== undefined) return out;
    // 일꾼을 띄우지 못했으면 예전 방식(매번 실행)으로 처리한다
    const args = ['-Cmd', req.cmd, '-Mode', req.mode || 'mon1', '-RelX', String(req.relX ?? 0.5),
      '-RelY', String(req.relY ?? 0.5), '-ClickType', req.clickType || 'left'];
    if (req.key) args.push('-KeyName', req.key);
    return runPcControl(args);
  });
}

function stopPcWorkers() {
  if (agent.sock) { try { agent.sock.destroy(); } catch (e) {} }
  Object.values(pcWorkers).forEach((w) => {
    try { if (w.proc) w.proc.kill(); } catch (e) {}
  });
}

// 아이폰에서 누른 동작을 기록해 "클릭이 안 된다"를 PC 쪽에서 바로 확인할 수 있게 한다 (200KB 넘으면 새 파일로)
const ACTION_LOG = path.join(process.env.LOCALAPPDATA || '', 'vscode-remote', 'remote-actions.log');
function logAction(line) {
  try {
    const st = fs.statSync(ACTION_LOG);
    if (st.size > 200 * 1024) fs.renameSync(ACTION_LOG, ACTION_LOG.replace(/\.log$/, '.old.log')); // 지난 기록 하나는 남겨 문제를 되짚을 수 있게 한다
  } catch (e) {}
  try { fs.appendFileSync(ACTION_LOG, new Date().toISOString() + ' ' + line + '\n'); } catch (e) {}
}

function pasteKeySent(reply) {
  return reply === 'CTRL:V' || reply === 'KEY:^v';
}

// 같은 글을 다시 복사해도 바뀌는 Windows 클립보드 번호로 이전 복사본을 걸러 낸다.
async function clipboardVersion(previous) {
  const version = await pcCommand({ cmd: 'clipversion', key: previous || '' });
  if (!/^SEQ:[1-9][0-9]*$/.test(version)) throw new Error('PC 클립보드 변경을 확인하지 못했어요.');
  return version;
}

async function readSelection(before) {
  const after = await clipboardVersion(before);
  if (after === before) return '';
  const text = await vscode.env.clipboard.readText();
  if (await clipboardVersion() !== after) throw new Error('복사하는 동안 PC 클립보드가 바뀌었어요. 다시 선택해 주세요.');
  return text || '';
}

// 현재 클릭한 일반 윈도우 프로그램(카톡 비밀번호, 크롬, 메모장, 한글 등)에 한 글자씩 키보드 타이핑 + 엔터
// (카카오톡 비밀번호 칸 등은 Ctrl+V 붙여넣기와 SendKeys 특수문자를 차단하므로 typetext로 실제 키 입력)
async function typeIntoActiveWindow(text, pressEnter = true) {
  // 비밀번호가 PC 클립보드(기록)에 남지 않도록 글을 클립보드에 넣지 않는다
  const payload = (pressEnter ? '1:' : '0:') + String(text || '');
  const done = clipHistory.hold(); // 예전 관리자 도우미는 한글을 넣을 때 클립보드를 글자마다 쓴다
  let out;
  try { out = await pcCommand({ cmd: 'typetext', key: payload }); } finally { done(); }
  if (!out || !out.startsWith('TYPED:')) throw new Error('PC 창 입력을 끝까지 확인하지 못했습니다. PC 화면을 확인한 뒤 다시 보내세요.');
}

function loadPushStore() {
  let st = {};
  try { st = JSON.parse(fs.readFileSync(PUSH_FILE, 'utf8')); } catch (e) {}
  if (!Array.isArray(st.subs)) st.subs = [];
  if (webpush && (!st.vapid || !st.vapid.publicKey)) {
    st.vapid = webpush.generateVAPIDKeys();
    savePushStore(st);
  }
  return st;
}

function savePushStore(st) {
  try { fs.writeFileSync(PUSH_FILE, JSON.stringify(st, null, 2), 'utf8'); } catch (e) {}
}

// 구독한 모든 아이폰에 알림을 보낸다. 만료된 구독(404/410)은 지운다.
// except: 이 알림을 일으킨 기기(구독 주소)에는 보내지 않는다
async function sendPushToAll(payload, except) {
  if (!webpush) return { sent: 0, error: 'web-push 모듈 없음' };
  const st = loadPushStore();
  readRemoteState();
  webpush.setVapidDetails(publicRemoteUrl || 'https://localhost', st.vapid.publicKey, st.vapid.privateKey);
  const body = JSON.stringify(payload);
  const alive = [];
  let sent = 0;
  for (const sub of st.subs) {
    if (except && sub.endpoint === except) { alive.push(sub); continue; }
    try {
      await webpush.sendNotification(sub, body, { TTL: 3600, urgency: 'high' });
      alive.push(sub);
      sent++;
    } catch (e) {
      if (e.statusCode !== 404 && e.statusCode !== 410) alive.push(sub);
    }
  }
  if (alive.length !== st.subs.length) {
    st.subs = alive;
    savePushStore(st);
  }
  return { sent };
}

function readJsonBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let body = '';
    let size = 0;
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      size += Buffer.byteLength(chunk, 'utf8');
      if (size > limit) { body = ''; reject(new Error('요청 내용이 너무 큽니다. 64KB 이내로 줄여 주세요.')); return; }
      body += chunk;
    });
    req.on('end', () => {
      if (size > limit) return;
      try { resolve(JSON.parse(body || '{}')); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

function clipText(s, n) {
  s = String(s || '').replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

// 알림을 누르면 열 터미널. 작업 번호나 대화 번호가 정확히 맞을 때만 정하고, 폴더 이름으로 짐작하지 않는다.
async function notifyTarget(data) {
  try {
    const own = workspace.openTerminalFor(data.sessionId, data.agentSession, vscode.herdr && data.herdrTerminal);
    if (own || !data.agentSession) return own;
    return (await herdrChats()).get(data.agentSession) || '';
  } catch (e) { return ''; }
}

async function handlePushRoute(req, res) {
  const send = (code, obj) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(obj));
  };
  const origin = req.headers.origin || '';

  if (req.method === 'GET' && req.url === '/api/push/key') {
    const st = loadPushStore();
    send(200, { enabled: !!webpush, publicKey: st.vapid ? st.vapid.publicKey : null, count: st.subs.length });
    return true;
  }

  if (req.method === 'POST' && (req.url === '/api/push/subscribe' || req.url === '/api/push/unsubscribe' || req.url === '/api/push/test')) {
    if (!TAILNET_ORIGIN_RE.test(origin)) { send(403, { ok: false }); return true; }
    try {
      const data = await readJsonBody(req);
      const st = loadPushStore();
      const endpoint = data.subscription ? data.subscription.endpoint : data.endpoint;
      if (req.url === '/api/push/subscribe') {
        if (!data.subscription || !endpoint || !data.subscription.keys) throw new Error('bad subscription');
        st.subs = st.subs.filter((s) => s.endpoint !== endpoint).concat([data.subscription]);
        savePushStore(st);
        send(200, { ok: true });
      } else if (req.url === '/api/push/unsubscribe') {
        st.subs = st.subs.filter((s) => s.endpoint !== endpoint);
        savePushStore(st);
        send(200, { ok: true });
      } else {
        const r = await sendPushToAll({ title: '원격 제어', body: '알림이 잘 도착했어요 👋', tag: 'test' });
        send(200, { ok: true, sent: r.sent });
      }
    } catch (e) {
      send(400, { ok: false, error: String(e) });
    }
    return true;
  }

  // 클로드·코덱스 훅(notify-hook.js)이 이 PC 안에서 보내는 요청. 브라우저 요청(Origin 있음)은 거부한다.
  if (req.method === 'POST' && req.url === '/api/notify') {
    if (origin || !isLoopbackHost(req.headers)) { send(403, { ok: false }); return true; }
    try {
      const data = await readJsonBody(req);
      const target = await notifyTarget(data);
      workspace.notify({ ...data, sessionId: data.sessionId || target });
      const r = await sendPushToAll({
        title: clipText(data.title || '원격 제어', 60),
        body: clipText(data.body, 160),
        tag: clipText(data.tag, 80) || undefined,
        url: target ? '/#task=' + encodeURIComponent(target) : '/'
      });
      send(200, { ok: true, sent: r.sent });
    } catch (e) {
      send(400, { ok: false, error: String(e) });
    }
    return true;
  }

  return false;
}

function serveStatic(req, res) {
  if (req.method !== 'GET') return false;
  if (['/page-kit.js', '/clip-ui.js', '/voice-ui.js', '/workspace-ui.js', '/transfer-ui.js', '/live-ui.js', '/workspace-ui.css', '/live-ui.css'].includes(req.url)) {
    try {
      let content = fs.readFileSync(path.join(__dirname, req.url.slice(1)));
      if (req.url.endsWith('.js')) content = uiText(content.toString('utf8'), PLATFORM);
      res.writeHead(200, { 'Content-Type': req.url.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(content);
    } catch (e) { res.writeHead(404); res.end(); }
    return true;
  }
  if (req.url === '/manifest.webmanifest') {
    res.writeHead(200, { 'Content-Type': 'application/manifest+json; charset=utf-8' });
    res.end(PWA_MANIFEST);
    return true;
  }
  if (req.url === '/sw.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache', 'Service-Worker-Allowed': '/' });
    res.end(SERVICE_WORKER_JS);
    return true;
  }
  if (req.url === '/icon-180.png' || req.url === '/icon-512.png') {
    try {
      const buf = fs.readFileSync(path.join(__dirname, req.url.slice(1)));
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=86400' });
      res.end(buf);
    } catch (e) {
      res.writeHead(404);
      res.end();
    }
    return true;
  }
  return false;
}

let portWatch = null;

function startMobileRemoteServer(port = REMOTE_PORT, onPrimaryReady) {
  if (remoteServer) return;
  let tookOver = false; // 다른 창이 닫혀서 이어받았는지

  // 요청 하나의 오류로 휴대폰이 끝없이 기다리지 않게 반드시 답한다
  const server = http.createServer((req, res) => handle(req, res).catch(e => {
    logAction(`request failed ${req.method} ${String(req.url).split('?')[0]}: ${e.message}`);
    if (res.headersSent) { res.destroy(); return; }
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'PC에서 처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.' }));
  }));

  async function handle(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    setSecurityHeaders(res);
    if (!isAllowedRequest(req.headers)) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: '접속 주소와 PC·아이폰의 Tailscale 계정이 같은지 확인하세요.' }));
      return;
    }

    if (req.method === 'HEAD' && req.url === '/api/health') {
      res.writeHead(204, { 'X-Herdr-Remote': '1' });
      res.end();
      return;
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(200);
      res.end();
      return;
    }

    if (serveStatic(req, res)) return;
    if (await handleFileTransfer(req, res) || await handleClips(req, res) || await handleSpeech(req, res)) return;
    if (req.url.startsWith('/api/push/') || req.url === '/api/notify') {
      if (await handlePushRoute(req, res)) return;
    }

    if (req.method === 'GET' && req.url === '/api/state') {
      const herdrItems = await herdr.list();
      await vscode.herdr?.look();
      const state = workspace.state();
      state.terminals = state.terminals.concat(herdrItems.map(t => ({ ...t, ...workspace.named(t.id, t.name) })));
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ...state, ...(vscode.herdr?.error ? { error: state.error || vscode.herdr.error } : {}), platform: PLATFORM, host: os.hostname(), isTerminalMaximized, workspaceAvailable: true, build: PAGE_BUILD, clips: clipHistory.version, outbox: (await outbox.ids()).length }));
      return;
    }

    if (req.method === 'POST' && req.url === '/api/workspace') {
      try {
        const data = await readJsonBody(req);
        let result = null;
        if (data.action === 'saveAgent') result = workspace.saveAgent(data);
        else if (data.action === 'deleteAgent') workspace.deleteAgent(data.id);
        else if (data.action === 'createSession') { result = workspace.create(data); await workspace.whenReady(result.id); }
        else if (data.action === 'selectSession') { if (!herdr.owns(data.id)) await workspace.select(data.id); }
        else if (data.action === 'updateSession') {
          const old = workspace.store.sessions.find(s => s.id === data.id)?.title;
          result = workspace.update(data.id, data);
          if (result.title !== old) await workspace.renameTab(data.id);
        }
        else if (data.action === 'renameTerminal') {
          if (typeof data.id !== 'string' || (herdr.owns(data.id) && !(await herdr.list()).some(t => t.id === data.id))) throw new Error('터미널을 찾지 못했습니다. 목록을 새로고침하세요.');
          result = await workspace.rename(data.id, data.name);
        }
        else if (data.action === 'closeTerminal') {
          // ID 없이 부르면 활성 터미널이 닫히는 일이 없게 반드시 대상을 받는다
          if (typeof data.id !== 'string' || !data.id) throw new Error('닫을 터미널을 선택하세요.');
          if (herdr.owns(data.id)) { await herdr.close(data.id); workspace.dropName(data.id); }
          else await workspace.close(data.id);
          logAction(`close terminal ${data.id}`);
        }
        else if (data.action === 'forgetSession') workspace.forget(data.id);
        else if (data.action === 'handoff') result = { text: workspace.handoff(data.id) };
        else if (data.action === 'adoptTerminal') result = workspace.adopt(data);
        else if (data.action === 'recentChats') {
          const inHerdr = await herdrChats();
          result = workspace.recent(typeof data.query === 'string' ? data.query.slice(0, 100) : '')
            .map(h => !h.terminalId && inHerdr.has(h.id) ? { ...h, terminalId: inHerdr.get(h.id), runningElsewhere: false } : h);
        }
        else if (data.action === 'resumeChat') {
          const openId = (await herdrChats()).get(data.sessionId);
          result = openId ? { switched: true, id: openId } : workspace.resume(data);
          if (!result.switched) await workspace.whenReady(result.id);
        }
        else throw new Error('지원하지 않는 작업입니다.');
        if (activeProvider) activeProvider.refresh();
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, result }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
      return;
    }

    // 채팅 보기: 선택한 터미널의 글자 화면 (since가 같으면 바뀐 게 없다고만 답한다)
    if (req.method === 'GET' && req.url.startsWith('/api/terminal-text')) {
      const urlObj = new URL(req.url, 'http://localhost');
      let body;
      try {
        const id = urlObj.searchParams.get('id') || '';
        const since = urlObj.searchParams.get('since');
        if (vscode.herdr) await vscode.herdr.watch(workspace.resolve(id)); // 보고 있는 터미널의 화면만 받는다
        body = { ok: true, ...(herdr.owns(id) ? await herdr.snapshot(id, since) : terminalMirror.snapshot(workspace.resolve(id), since)) };
      } catch (e) {
        body = { ok: false, available: herdr.owns(urlObj.searchParams.get('id')) || terminalMirror.available, reason: terminalMirror.reason, error: e.message };
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
      return;
    }

    if (req.method === 'GET' && req.url.startsWith('/api/screenshot')) {
      const urlObj = new URL(req.url, 'http://localhost');
      const mode = urlObj.searchParams.get('mode') || 'term1';
      const b64 = ['mon1', 'mon2', 'term1', 'term2'].includes(mode)
        ? await pcCommand({ cmd: 'capture', mode }, 'capture') : null;
      sendScreenshot(res, b64, urlObj.searchParams.get('tag'));
      return;
    }

    if (req.method === 'POST' && req.url === '/api/action') {
        try {
          const data = await readJsonBody(req);
          let result = null;
          if (['sendPrompt', 'key', 'scroll'].includes(data.action) &&
              (typeof data.terminalId !== 'string' || !data.terminalId.trim())) {
            throw new Error('입력할 작업을 다시 선택하세요.');
          }
          if (data.action === 'closeAllWindows') {
            const out = await runPcControl(['-Cmd', 'closewindows']);
            const m = out && out.match(/CLOSED:(\d+)/);
            result = { closed: m ? Number(m[1]) : null };
          } else if (data.action === 'powerOff' || data.action === 'powerRestart') {
            // 응답이 아이폰에 먼저 도착하도록 잠깐 뒤에 끈다. /f: 저장 안 된 프로그램도 기다리지 않고 닫음
            const flag = data.action === 'powerOff' ? '/s' : '/r';
            setTimeout(() => exec(`shutdown.exe ${flag} /f /t 0`), 1500);
          } else if (data.action === 'launchAgent') {
            launchOrFocusAgent(data.name, data.cmd);
          } else if (data.action === 'selectTerminal') {
            const target = data.terminalId ? workspace.resolve(data.terminalId) : vscode.window.terminals[data.index];
            if (target) {
              target.show(false);
              await vscode.commands.executeCommand('workbench.action.terminal.focus');
            }
          } else if (data.action === 'toggleMaxTerminal') {
            if (vscode.window.activeTerminal) {
              vscode.window.activeTerminal.show(false);
            }
            await vscode.commands.executeCommand('workbench.action.toggleMaximizedPanel');
            isTerminalMaximized = !isTerminalMaximized;
          } else if (herdr.owns(data.terminalId) && ['sendPrompt', 'key', 'scroll'].includes(data.action)) {
            if (data.action === 'key') await herdr.key(data.terminalId, data.key);
            else if (data.action === 'scroll') await herdr.scroll(data.terminalId, data.direction);
            else {
              if (typeof data.text !== 'string' || !data.text.trim()) throw new Error('보낼 내용을 입력하세요.');
              await herdr.send(data.terminalId, data.text);
            }
          } else if (data.action === 'sendPrompt') {
            const term = workspace.resolve(data.terminalId);
            if (typeof data.text !== 'string' || !data.text.trim()) throw new Error('보낼 내용을 입력하세요.');
            if (!term.herdrId) term.show(false); // Herdr에서는 보낼 때마다 PC 화면을 바꾸지 않는다
            await term.sendText(data.text, true);
            try { workspace.sent(term, data.text); } catch (e) { logAction(`workspace status: ${e.message}`); }
          } else if (data.action === 'typePcWindow') {
            await typeIntoActiveWindow(data.text, true);
          } else if (data.action === 'mouseClick') {
            const mode = data.mode || 'mon1';
            const relX = Number(data.relX);
            const relY = Number(data.relY);
            const clickType = ['left', 'right', 'double', 'shift'].includes(data.clickType) ? data.clickType : 'left';
            if (!['mon1', 'mon2', 'term1', 'term2'].includes(mode) ||
                ![relX, relY].every(value => Number.isFinite(value) && value >= 0 && value <= 1)) {
              throw new Error('클릭할 화면 또는 좌표가 올바르지 않습니다.');
            }
            const t0 = Date.now();
            const out = await pcCommand({
              cmd: 'click',
              mode,
              relX,
              relY,
              clickType
            });
            const blocked = out && out.match(/^BLOCKED:(.*)$/);
            result = { clicked: !!(out && out.startsWith('CLICKED:')), blockedBy: blocked ? blocked[1] : null };
            logAction(`click ${clickType} ${mode} ${relX.toFixed(3)},${relY.toFixed(3)} -> ${out} (${Date.now() - t0}ms)`);
          } else if (data.action === 'sendItem') {
            // 화면에서 누른 파일을 Shift+우클릭 메뉴로 'PC에서 보냄'에 담는다
            const coordinates = [data.relX, data.relY];
            if (!['mon1', 'mon2'].includes(data.mode) || !coordinates.every(value => Number.isFinite(value) && value >= 0 && value <= 1)) {
              throw new Error('모니터 화면에서 파일을 눌러 주세요.');
            }
            outboxQuietUntil = Date.now() + 10000;
            const out = await pcCommand({ cmd: 'senditem', mode: data.mode, relX: data.relX, relY: data.relY });
            const sent = !!out?.startsWith('SENT:');
            outboxQuietUntil = sent ? Date.now() + 5000 : 0;
            result = { sent, reason: sent ? null : (out || 'ERROR').split(':')[0], blockedBy: out?.match(/^BLOCKED:(.*)$/)?.[1] || null };
            logAction(`sendItem ${data.mode} ${data.relX.toFixed(3)},${data.relY.toFixed(3)} -> ${out}`);
          } else if (data.action === 'mouseDrag') {
            const mode = data.mode || 'mon1';
            const coordinates = [data.relX1, data.relY1, data.relX2, data.relY2];
            if (!['mon1', 'mon2', 'term1', 'term2'].includes(mode) ||
                !coordinates.every(value => Number.isFinite(value) && value >= 0 && value <= 1)) {
              throw new Error('드래그할 화면 또는 좌표가 올바르지 않습니다.');
            }
            const copy = data.copy !== false;
            const before = copy ? await clipboardVersion() : null;
            const endSpec = `${data.relX2.toFixed(4)},${data.relY2.toFixed(4)}`;
            const out = await pcCommand({
              cmd: copy ? 'drag' : 'dragonly',
              mode,
              relX: data.relX1,
              relY: data.relY1,
              key: endSpec
            });
            result = { dragged: !!out?.startsWith('DRAGGED:'), blockedBy: out?.match(/^BLOCKED:(.*)$/)?.[1] || null };
            if (copy && result.dragged) result.text = await readSelection(before);
            logAction(`drag ${mode} ${data.relX1.toFixed(3)},${data.relY1.toFixed(3)}->${endSpec} -> ${out}`);
          } else if (data.action === 'pressNo') {
            const out = await pcCommand({ cmd: 'pressno' }, 'dialog');
            result = { status: out?.match(/^NO:(done|none|setup|blocked)$/)?.[1] || null };
            logAction(`pressNo -> ${result.status || 'error'}`);
          } else if (data.action === 'unlockClick') {
            let out = await pcCommand({ cmd: 'unlockclick' }, 'dialog');
            // 일반 권한으로 안 풀리면 관리자 도우미가 TEWeb을 종료한다. 예전 도우미는 종료 없이 'blocked'만 돌려준다.
            if (out !== 'UNLOCKED:0') out = await pcCommand({ cmd: 'unlockclick' }, 'input') || out;
            // 도우미가 막 다시 켜져 연결이 끊긴 동안(1.5초)에는 일반 권한 결과가 온다. 설치가 안 된 것으로 오해하지 않게 한 번 더 해 본다.
            if (out === 'UNLOCKED:blocked') {
              await new Promise(r => setTimeout(r, 1800));
              out = await pcCommand({ cmd: 'unlockclick' }, 'input') || out;
            }
            const state = /^UNLOCKED:(\w+)$/.exec(out || '')?.[1] || 'error';
            result = { unlocked: state === '0' || state === 'closed', state };
            // 관리자 도우미는 자기 입력이 되면 풀렸다고 본다. 일반 권한으로도 되는지 따로 확인해 거짓 성공을 막는다.
            if (result.unlocked && await pcCommand({ cmd: 'inputcheck' }, 'dialog') === 'INPUT:blocked') result = { unlocked: false, state: 'admin' };
            logAction(`unlockClick -> ${out || 'error'}${result.state === 'admin' ? ' (admin only)' : ''}`);
          } else if (data.action === 'winKey') {
            const name = ['showdesktop', 'minimizeall', 'peek'].includes(data.name) ? data.name : 'showdesktop';
            const out = await pcCommand({ cmd: 'winkey', key: name });
            result = { ok: !!(out && out.startsWith('WINKEY:')) };
          } else if (data.action === 'pcCopy') {
            const before = await clipboardVersion();
            const sent = await pcCommand({ cmd: 'sendkey', key: '^c' });
            if (sent !== 'CTRL:C' && sent !== 'KEY:^c') throw new Error('PC에 복사 키를 보냈는지 확인하지 못했어요.');
            result = { text: await readSelection(before) };
          } else if (data.action === 'getClipboard') {
            const clip = await vscode.env.clipboard.readText();
            result = { text: clip || '' };
          } else if (data.action === 'pcPaste') {
            const fromPc = data.source === 'pc';
            const text = typeof data.text === 'string' ? data.text : '';
            if (fromPc && (text || data.typeMode)) throw new Error('붙여넣을 대상을 하나만 골라 주세요.');
            if (!fromPc && !text) throw new Error('입력창에 붙여넣을 글을 먼저 넣어 주세요.');
            if (data.typeMode) {
              if (/[\x00-\x1f\x7f]/.test(text)) throw new Error('직접 입력은 탭과 줄바꿈이 없는 한 줄만 가능합니다.');
              await typeIntoActiveWindow(text, false);
            } else {
              if (!fromPc) await vscode.env.clipboard.writeText(text);
              if (!pasteKeySent(await pcCommand({ cmd: 'sendkey', key: '^v' }))) {
                throw new Error('PC 붙여넣기 응답이 없어요. PC 화면을 먼저 확인해 주세요.');
              }
            }
            result = { ok: true };
          } else if (data.action === 'mouseWheel') {
            await pcCommand({ cmd: 'wheel', clickType: data.dir || 'down' });
          } else if (data.action === 'pcKey') {
            await pcCommand({ cmd: 'sendkey', key: String(data.key || '') });
          } else if (data.action === 'scroll') {
            await scrollActiveTerminal(data.direction, true, workspace.resolve(data.terminalId));
          } else if (data.action === 'key') {
            await sendSpecialKeyToTerminal(data.key, workspace.resolve(data.terminalId));
          } else {
            throw new Error('지원하지 않는 명령입니다.');
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, isTerminalMaximized, result }));
        } catch (e) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: String(e) }));
        }
      return;
    }

    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(uiText(getIphoneWebAppHtml(PAGE_BUILD), PLATFORM));
  }

  server.on('upgrade', liveControl.upgrade);
  // 큰 파일을 올릴 때 기본 제한(5분)에 끊기지 않게 한다
  server.requestTimeout = 60 * 60 * 1000;

  // 다른 VS Code 창이 원격을 맡고 있으면 기다렸다가, 그 창이 닫히면 이어받는다
  const waitForTurn = () => {
    if (portWatch) portWatch.stop();
    portWatch = watchForFreePort(port, () => {
      portWatch = null;
      tookOver = true;
      logAction('remote port 7788 is free; taking over from the closed window');
      server.listen(port, '127.0.0.1');
    });
  };

  let handoffAttempts = 0;
  server.on('error', (error) => {
    if (error.code !== 'EADDRINUSE' || port !== REMOTE_PORT) return;
    if (tookOver || handoffAttempts >= 12) { waitForTurn(); return; }
    let handoffState = '';
    try { handoffState = fs.readFileSync(HANDOFF_FILE, 'utf8').trim(); } catch (_) {}
    if (handoffAttempts === 0) {
      if (handoffState !== 'standalone') {
        logAction('remote port 7788 is in use by another window or server; waiting for it to close');
        waitForTurn();
        return;
      }
      try { fs.writeFileSync(HANDOFF_FILE, 'vscode', 'utf8'); } catch (_) { return; }
    } else if (handoffState && handoffState !== 'vscode') {
      waitForTurn();
      return;
    }
    handoffAttempts++;
    setTimeout(() => server.listen(port, '127.0.0.1'), 250);
  });
  server.once('listening', () => {
    remoteServer = server;
    if (port === REMOTE_PORT) {
      saveTransferRoots();
      outboxWatch = outbox.watch(announceOutbox);
      clipHistory.run();
    }
    // 첫 탭부터 바로 반응하도록 일꾼을 미리 띄워 둔다
    getPcWorker('capture');
    getPcWorker('input');
    if (typeof onPrimaryReady === 'function') onPrimaryReady(tookOver);
  });
  server.listen(port, '127.0.0.1');
}

let bootUiTimer = null, serveRetry = null, routeWatch = null;

// 앱을 재시작하거나 사용자가 연결을 다시 적용할 때와 달리, 정기 점검은 기존 계정만 복구한다.
function recheckServe() {
  const script = path.join(process.env.LOCALAPPDATA || '', 'vscode-remote', 'auto-start-remote.ps1');
  return new Promise(resolve => {
    execFile('powershell.exe', [
      '-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', script, '-TailscaleOnly', '-CheckExisting'
    ], { windowsHide: true, timeout: 80000 }, error => {
      if (error) logAction('remote HTTPS: check failed');
      resolve();
    });
  });
}

// VS Code 안에서는 새 VS Code 창을 띄우지 않도록 -TailscaleOnly 모드로만 동기화한다
function runTailscaleSync(done) {
  clearTimeout(serveRetry);
  const psScript = path.join(process.env.LOCALAPPDATA || '', 'vscode-remote', 'auto-start-remote.ps1');
  if (!fs.existsSync(psScript)) {
    if (typeof done === 'function') done();
    return;
  }
  execFile(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', psScript, '-TailscaleOnly'],
    { windowsHide: true, timeout: 80000 },
    error => {
      if (!remoteServer) return;
      readRemoteState();
      // 로그인 직후 무선망이 늦게 붙거나 시작 스크립트와 겹치면 다음에 다시 확인한다.
      if (error || !publicRemoteUrl) {
        serveRetry = setTimeout(() => runTailscaleSync(), 60000);
        serveRetry.unref?.();
      }
      if (publicRemoteUrl && !routeWatch && REMOTE_PORT === 7788) {
        routeWatch = watchRemoteRoute({ read: readServeState, sync: recheckServe, log: logAction });
      }
      updateRemoteBar();
      if (activeProvider) activeProvider.refresh();
      if (typeof done === 'function') done();
    }
  );
}

function startAllTunnelsAuto(onPrimaryReady) {
  readRemoteState();
  updateRemoteBar();
  startMobileRemoteServer(REMOTE_PORT, (tookOver) => {
    runTailscaleSync();
    // 일하던 중에 이어받은 창에는 새 터미널이나 사이드바를 띄우지 않는다
    if (!tookOver && typeof onPrimaryReady === 'function') onPrimaryReady();
  });
}

// VS Code는 확장 목록(package.json)을 캐시해 두고 확장 호스트만 재시작할 때는 다시 읽지 않는다.
// 그래서 enabledApiProposals를 새로 넣어도 옛 목록으로 떠서 제안 API가 막힐 수 있다.
// 디스크의 package.json에는 들어 있는데 막혔다면 창을 한 번 새로고침해 목록을 다시 읽게 한다
// (터미널은 새로고침해도 유지된다). 10분에 한 번만 해서 무한 새로고침을 막는다.
const PROPOSAL_RELOAD_MARK = path.join(process.env.LOCALAPPDATA || '', 'vscode-remote', 'proposal-reload.txt');
function reloadForStaleManifest() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
    if (!(pkg.enabledApiProposals || []).includes('terminalDataWriteEvent')) return;
    let last = 0;
    try { last = fs.statSync(PROPOSAL_RELOAD_MARK).mtimeMs; } catch (e) {}
    if (Date.now() - last < 10 * 60 * 1000) {
      logAction('terminal mirror: reloaded recently, check argv.json enable-proposed-api');
      return;
    }
    fs.writeFileSync(PROPOSAL_RELOAD_MARK, new Date().toISOString());
    logAction('terminal mirror: reloading window to refresh extension manifest');
    setTimeout(() => vscode.commands.executeCommand('workbench.action.reloadWindow'), 3000);
  } catch (e) { logAction(`terminal mirror reload: ${e.message}`); }
}

// VS Code는 확장 메뉴 정의(package.json)를 창을 새로고침할 때만 다시 읽는다. 터미널 작업이 있을 수 있으니 묻고 한다.
function offerReloadForNewMenu(context) {
  try {
    const ids = pkg => pkg.contributes.commands.map(c => c.command);
    const loaded = ids(context.extension.packageJSON);
    if (ids(JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'))).every(id => loaded.includes(id))) return;
    vscode.window.showInformationMessage('아이폰 원격에 새 메뉴가 추가되었습니다. 창을 새로고침하면 나타납니다.', '새로고침')
      .then(choice => { if (choice) vscode.commands.executeCommand('workbench.action.reloadWindow'); });
  } catch (e) {}
}

// 원격을 Herdr가 맡기로 했으면(mode.json) VS Code 확장은 쉰다. VS Code를 켜도 포트를 다투지 않는다.
function herdrTakesOver() {
  if (vscode.herdr) return false;
  try { return JSON.parse(fs.readFileSync(path.join(process.env.LOCALAPPDATA || '', 'vscode-remote', 'mode.json'), 'utf8').replace(/^\uFEFF/, '')).host === 'herdr'; } catch (e) { return false; }
}

function activate(context) {
  if (herdrTakesOver()) { logAction('Herdr mode: the VS Code extension stays idle'); return; }
  if (vscode.herdr) {
    vscode.herdr.pc = req => pcCommand(req, 'dialog'); // 클립보드는 떠 있는 일꾼이 읽고 쓴다
    vscode.herdr.events.on('reset', term => terminalMirror.drop(term));
  }
  context.subscriptions.push(vscode.window.onDidCloseTerminal(term => {
    try { workspace.closed(term); } catch (e) { logAction(`workspace close: ${e.message}`); }
  }));
  // 터미널 ID는 셸 pid로 정하므로 미리 받아 둔다 (첫 목록 요청에서 빠지지 않게)
  vscode.window.terminals.forEach(t => workspace.pidOf(t));
  context.subscriptions.push(vscode.window.onDidOpenTerminal(t => workspace.pidOf(t)));
  // 채팅 보기가 어떤 이유로 실패해도 원격 서버는 반드시 뜨게 한다
  try {
    if (!terminalMirror.start(context.subscriptions)) {
      logAction(`terminal mirror off: ${terminalMirror.reason}`);
      if (terminalMirror.reason === 'proposal') reloadForStaleManifest();
    }
  } catch (e) { logAction(`terminal mirror error: ${e.message}`); }
  context.subscriptions.push(vscode.workspace.onDidChangeWorkspaceFolders(() => { if (remoteServer) saveTransferRoots(); }));
  // 7788 포트를 확보한 주 창에서만 자동 터미널·사이드바·부팅 안내를 수행한다 (보조 창 중복 방지)
  startAllTunnelsAuto(() => {
    bootUiTimer = setTimeout(() => {
      bootUiTimer = null;
      if (vscode.herdr) return; // 터미널은 Herdr가 관리한다
      if (vscode.window.terminals.length === 0) {
        const term = vscode.window.createTerminal({ name: '💻 기본 터미널' });
        term.show(false);
      } else if (vscode.window.activeTerminal) {
        vscode.window.activeTerminal.show(false);
      }
      vscode.commands.executeCommand('workbench.view.extension.ai-terminal-studio-sidebar');
      vscode.window.showInformationMessage('🟢 부팅 자동 실행: 아이폰 리모컨(듀얼 모니터 & 마우스 터치 제어)이 자동으로 켜졌습니다!');
    }, 1500);
  });

  try {
    fs.watchFile(__filename, { interval: 2000 }, (curr, prev) => {
      if (curr.mtimeMs !== prev.mtimeMs) {
        fs.unwatchFile(__filename);
        vscode.commands.executeCommand('workbench.action.restartExtensionHost');
      }
    });
  } catch (e) {}

  const provider = new AiStudioViewProvider(context.extensionUri);
  activeProvider = provider;
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('aiTerminalStudio.view', provider),
    vscode.window.registerWebviewViewProvider('aiTerminalStudio.panelView', provider)
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('aiTerminalStudio.open', () => {
      vscode.commands.executeCommand('workbench.view.extension.ai-terminal-studio-sidebar');
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('aiTerminalStudio.toggleRemote', async () => {
      runTailscaleSync(() => {
        vscode.window.showInformationMessage(publicRemoteUrl
          ? `아이폰 원격 주소(Tailscale 전용): ${publicRemoteUrl}`
          : 'Tailscale 주소를 가져오지 못했습니다. 작업 표시줄의 Tailscale이 로그인·연결 상태인지 확인하세요.');
      });
    })
  );

  // VS Code 탐색기 우클릭 (여러 개를 고르면 두 번째 인자로 전부 온다)
  context.subscriptions.push(
    vscode.commands.registerCommand('aiTerminalStudio.sendToDevices', async (uri, uris) => {
      const targets = (Array.isArray(uris) && uris.length ? uris : [uri]).filter(u => u && u.scheme === 'file').map(u => u.fsPath);
      if (!targets.length) { vscode.window.showInformationMessage('탐색기에서 파일이나 폴더를 고른 뒤 오른쪽 클릭해 주세요.'); return; }
      try { await outbox.add(targets); } catch (e) { vscode.window.showErrorMessage(`옮기기에 담지 못했습니다: ${e.message}`); }
    })
  );
  offerReloadForNewMenu(context);

  AGENTS.forEach((agent, idx) => {
    const cmdDisposable = vscode.commands.registerCommand(agent.commandId, () => {
      launchRegisteredAgent(agent.id);
    });
    context.subscriptions.push(cmdDisposable);

    const statusBarItem = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Left,
      100 - idx
    );
    statusBarItem.text = agent.statusBarText;
    statusBarItem.tooltip = agent.tooltip;
    statusBarItem.command = agent.commandId;
    statusBarItem.show();
    context.subscriptions.push(statusBarItem);
  });

  const scrollUpCmd = vscode.commands.registerCommand('aiTerminalStudio.scrollUp', () => {
    scrollActiveTerminal('upPage', true);
  });
  const scrollDownCmd = vscode.commands.registerCommand('aiTerminalStudio.scrollDown', () => {
    scrollActiveTerminal('downPage', true);
  });
  context.subscriptions.push(scrollUpCmd, scrollDownCmd);

  const scrollUpBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 90);
  scrollUpBar.text = '$(chevron-up) 스크롤 위';
  scrollUpBar.command = 'aiTerminalStudio.scrollUp';
  scrollUpBar.show();

  const scrollDownBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 89);
  scrollDownBar.text = '$(chevron-down) 스크롤 아래';
  scrollDownBar.command = 'aiTerminalStudio.scrollDown';
  scrollDownBar.show();

  const remoteBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 88);
  remoteStatusBarItem = remoteBar;
  updateRemoteBar();
  remoteBar.show();

  context.subscriptions.push(scrollUpBar, scrollDownBar, remoteBar);
}

class AiStudioViewProvider {
  constructor(extensionUri) {
    this._extensionUri = extensionUri;
    this._views = [];
  }

  refresh() {
    for (const v of this._views) {
      if (v.visible) {
        v.webview.html = this._getHtmlForWebview();
      }
    }
  }

  resolveWebviewView(webviewView) {
    this._views.push(webviewView);
    if (typeof webviewView.onDidDispose === 'function') {
      webviewView.onDidDispose(() => {
        this._views = this._views.filter(v => v !== webviewView);
      });
    }
    webviewView.webview.options = { enableScripts: true };
    webviewView.webview.html = this._getHtmlForWebview();

    webviewView.webview.onDidReceiveMessage(async (data) => {
      if (data.type === 'launchAgent') launchRegisteredAgent(data.id);
      else if (data.type === 'newAgentSession') launchRegisteredAgent(data.id, true);
      else if (data.type === 'copyUrl') {
        if (!getEasyFixedPortalUrl()) return;
        await vscode.env.clipboard.writeText(getEasyFixedPortalUrl());
        vscode.window.showInformationMessage('✅ 고정 접속 주소가 복사되었습니다!');
      } else if (data.type === 'resendNtfy') {
        vscode.commands.executeCommand('aiTerminalStudio.toggleRemote');
      }
    });
  }

  _getHtmlForWebview() {
    const fixedPortalUrl = getEasyFixedPortalUrl() || '';
    const qrSvg = makeLocalQrSvg(fixedPortalUrl);
    const shownUrl = fixedPortalUrl ? fixedPortalUrl.replace('https://', '') : '';
    const chevron = '<svg class="chev" viewBox="0 0 8 13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 1.5 6.5 6.5l-5 5"/></svg>';
    const agentRows = workspace.store.agents.map(a => `
      <div style="display:flex;align-items:center">
      <button class="row" onclick="launchAgent('${escapeHtml(a.id)}')">
        <span class="app-icon" style="background:${/^#[\da-f]{6}$/i.test(a.color) ? a.color : '#527ed0'}">${escapeHtml(a.name.slice(0, 1))}</span>
        <span class="row-body"><span class="row-name">${escapeHtml(a.name)}</span><span class="row-meta"><code>${escapeHtml(a.command)}</code>${chevron}</span></span>
      </button><button class="pill plain" style="flex:none;margin-right:8px" onclick="newAgentSession('${escapeHtml(a.id)}')" aria-label="새 작업">＋</button></div>`).join('');

    return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8">
  <style>
    /* VS Code 테마 색을 그대로 받아 쓰고, 포인트 색만 Apple 블루로 둔다 */
    :root {
      --bg: var(--vscode-sideBar-background, #f5f5f7);
      --card: var(--vscode-editor-background, #ffffff);
      --label: var(--vscode-foreground, #1d1d1f);
      --label-2: var(--vscode-descriptionForeground, #6e6e73);
      --sep: var(--vscode-widget-border, rgba(60, 60, 67, 0.18));
      --fill: rgba(118, 118, 128, 0.12);
      --blue: #007aff;
      --green: #34c759;
      --orange: #ff9500;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", Pretendard, "Malgun Gothic", sans-serif;
      font-size: 13px; line-height: 1.4; letter-spacing: -0.01em;
      background: var(--bg); color: var(--label);
      padding: 14px 12px 20px;
    }
    .wrap { max-width: 420px; }
    button {
      font: inherit; color: inherit; background: none; border: 0; cursor: pointer;
      transition: opacity 0.15s ease, background-color 0.15s ease;
    }
    button:active { opacity: 0.55; }
    button:focus-visible { outline: 2px solid var(--blue); outline-offset: 2px; }

    .title { font-size: 20px; font-weight: 700; letter-spacing: -0.02em; }
    .status { display: flex; align-items: center; gap: 6px; margin-top: 2px; color: var(--label-2); }
    .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--orange); }
    .dot.ok { background: var(--green); }

    .group-title { font-size: 11px; font-weight: 600; color: var(--label-2); text-transform: uppercase; letter-spacing: 0.02em; margin: 20px 4px 6px; }
    .card {
      background: var(--card); border-radius: 12px; overflow: hidden;
      box-shadow: 0 0 0 1px var(--sep), 0 1px 2px rgba(0, 0, 0, 0.04);
    }

    .connect { display: flex; gap: 12px; align-items: center; padding: 12px; }
    .qr { width: 76px; height: 76px; flex: none; border-radius: 10px; background: #fff; padding: 6px; box-shadow: 0 0 0 1px var(--sep); }
    .qr img, .qr svg { width: 100%; height: 100%; display: block; image-rendering: pixelated; }
    .qr.empty { display: grid; place-items: center; color: var(--label-2); font-size: 11px; text-align: center; }
    .connect-text { min-width: 0; flex: 1; }
    .connect-label { color: var(--label-2); font-size: 11.5px; }
    .url {
      font-family: "SF Mono", ui-monospace, "Cascadia Mono", Consolas, monospace;
      font-size: 12px; font-weight: 600; margin: 2px 0 8px; word-break: break-all;
    }
    .actions { display: flex; gap: 6px; flex-wrap: wrap; }
    .pill { padding: 5px 11px; border-radius: 999px; font-size: 12px; font-weight: 600; }
    .pill.tinted { background: rgba(0, 122, 255, 0.12); color: var(--blue); }
    .pill.plain { background: var(--fill); }
    .hint { padding: 9px 12px; border-top: 1px solid var(--sep); color: var(--label-2); font-size: 11.5px; }

    .row { width: 100%; display: flex; align-items: center; gap: 10px; padding: 0 12px; text-align: left; }
    .row:hover { background: var(--fill); }
    .row + .row .row-body { box-shadow: inset 0 1px 0 var(--sep); }
    .app-icon {
      width: 24px; height: 24px; border-radius: 6px; flex: none;
      display: grid; place-items: center; color: #fff; font-size: 12px; font-weight: 700;
    }
    .row-body { flex: 1; min-width: 0; display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 40px; }
    .row-name { font-size: 13px; }
    .row-meta { display: flex; align-items: center; gap: 6px; color: var(--label-2); }
    .row-meta code { font-family: "SF Mono", ui-monospace, "Cascadia Mono", Consolas, monospace; font-size: 11.5px; }
    .chev { width: 7px; height: 11px; opacity: 0.6; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="title">아이폰 원격</div>
    <div class="status"><span class="dot${fixedPortalUrl ? ' ok' : ''}"></span>${fixedPortalUrl ? 'Tailscale 연결됨 · 내 기기만 접속' : 'Tailscale 연결 대기 중'}</div>

    <div class="group-title">접속</div>
    <div class="card">
      <div class="connect">
        ${qrSvg
          ? `<div class="qr" aria-label="접속 주소 QR 코드">${qrSvg}</div>`
          : '<div class="qr empty">QR<br>대기 중</div>'}
        <div class="connect-text">
          <div class="connect-label">아이폰 사파리 주소</div>
          <div class="url">${shownUrl || '—'}</div>
          <div class="actions">
            ${fixedPortalUrl ? '<button class="pill tinted" onclick="copyUrl()">주소 복사</button>' : ''}
            <button class="pill plain" onclick="resendNtfy()">다시 연결</button>
          </div>
        </div>
      </div>
      <div class="hint">카메라로 QR을 찍으면 바로 열립니다. 화면 1·2 보기와 터치 클릭을 지원합니다.</div>
    </div>

    <div class="group-title">AI 에이전트</div>
    <div class="card">${agentRows}
    </div>
  </div>

  <script>
    const vscode = acquireVsCodeApi();
    function launchAgent(id) { vscode.postMessage({ type: 'launchAgent', id }); }
    function newAgentSession(id) { vscode.postMessage({ type: 'newAgentSession', id }); }
    function copyUrl() { vscode.postMessage({ type: 'copyUrl' }); }
    function resendNtfy() { vscode.postMessage({ type: 'resendNtfy' }); }
  </script>
</body>
</html>`;
  }
}

function deactivate() {
  routeWatch?.stop();
  routeWatch = null;
  clearTimeout(serveRetry);
  if (bootUiTimer) { clearTimeout(bootUiTimer); bootUiTimer = null; }
  try { fs.unwatchFile(__filename); } catch (e) {}
  liveControl.close();
  clipHistory.stop();
  speech.stop();
  if (portWatch) { portWatch.stop(); portWatch = null; }
  if (outboxWatch) { outboxWatch.close(); outboxWatch = null; }
  if (remoteServer) { remoteServer.close(); remoteServer = null; }
  stopPcWorkers();
}

module.exports = { activate, deactivate };
