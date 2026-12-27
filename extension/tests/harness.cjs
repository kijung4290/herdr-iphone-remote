const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { createRequire } = require('module');
const { AgentWorkspace } = require('../agent-workspace');
const { AgentSessions } = require('../agent-sessions');
const { Outbox } = require('../outbox');
const { ReceiveDest } = require('../receive-dest');
const { createLiveControl } = require('../live-control');
const { spawn } = require('child_process');
const { HerdrTerminals } = require('../herdr-terminals');

function fakeVscode() {
  const v = {
    window: {
      terminals: [], activeTerminal: undefined,
      createTerminal(options) {
        const term = {
          name: options.name, creationOptions: options, sent: [],
          show() { v.window.activeTerminal = term; },
          sendText(text, enter) { term.sent.push({ text, enter }); },
          dispose() { v.window.terminals = v.window.terminals.filter(t => t !== term); }
        };
        v.window.terminals.push(term); return term;
      }
    },
    workspace: { workspaceFolders: [{ uri: { fsPath: os.tmpdir() } }] },
    commands: { executeCommand: async () => {} }
  };
  return v;
}
const liveLog = [];
function fakeLiveWorker() {
  const p = spawn(process.execPath, [path.join(__dirname, 'fake-live-worker.cjs')], { env: { ...process.env, FAKE_BLOCK: fakeLiveWorker.block ? '1' : '' } });
  p.stderr.on('data', d => liveLog.push(...String(d).split('\n').filter(Boolean)));
  return p;
}
// 테스트가 이 PC의 실제 Herdr 터미널을 건드리지 않게 기본은 '설치 안 됨'으로 둔다
const noHerdr = async () => { throw new Error('no herdr'); };
async function loadExtension(mockPcCommand = async () => null, herdrRun = noHerdr, host = null) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remote-workspace-test-'));
  const file = path.resolve(__dirname, '..', 'extension.js');
  const realRequire = createRequire(file);
  const vscode = host || fakeVscode();
  const sandbox = {
    require(id) {
      if (id === 'vscode') return vscode;
      if (id === './agent-workspace') return { AgentWorkspace: class extends AgentWorkspace { constructor(v) { super(v, path.join(dir, 'store.json'), new AgentSessions(dir)); } } };
      if (id === './herdr-terminals') return { HerdrTerminals: class extends HerdrTerminals { constructor() { super({ run: herdrRun }); } } };
      // 실제 '보낼 목록'과 Windows 알림을 건드리지 않는다
      if (id === './outbox') return { Outbox: class extends Outbox { constructor(d) { super(path.join(dir, path.basename(d))); } }, showToast: async () => true };
      if (id === './receive-dest') return { ReceiveDest: class extends ReceiveDest { constructor(o) { super({ ...o, file: path.join(dir, 'receive-dest.json'), knownFolders: async () => ({ desktop: path.join(dir, 'Desktop'), downloads: path.join(dir, 'Downloads'), documents: path.join(dir, 'Documents') }) }); } } };
      // 실제 화면을 잡거나 마우스·키를 움직이지 않도록 가짜 일꾼을 쓴다
      if (id === './live-control') return { createLiveControl: o => createLiveControl({ ...o, start: fakeLiveWorker, admin: fakeLiveWorker.admin || null }) };
      if (id === './clip-history') { const real = realRequire(id); return { ...real, ClipHistory: class extends real.ClipHistory { constructor() { super({ file: path.join(dir, 'clip-history.json'), start: () => Object.assign(new (require('events'))(), { stdout: Object.assign(new (require('events'))(), { setEncoding() {} }), stdin: Object.assign(new (require('events'))(), { end() {} }), kill() {} }) }); } } }; }
      // 실제 음성 인식(파이썬)을 켜지 않는다. 쓰려는 시험은 loadExtension.speech에 가짜 일꾼을 넣는다
      if (id === './speech') { const real = realRequire(id); return { ...real, Speech: class extends real.Speech { constructor() { super({ file: path.join(dir, 'speech.json'), start: loadExtension.speech || (() => { throw new Error('no speech in tests'); }) }); } } }; }
      if (id === './file-transfer') { const real = realRequire(id); return { ...real, createFileTransfer: o => real.createFileTransfer({ ...o, attachDir: path.join(dir, 'attachments') }) }; }
      return realRequire(id);
    },
    module: { exports: {} }, __dirname: path.dirname(file), __filename: file,
    process, Buffer, URL, console, setTimeout, clearTimeout, setInterval, clearInterval, mockPcCommand
  };
  // sendPushToAll도 바꿔 실제 휴대폰에 알림이 가지 않게 한다
  const source = fs.readFileSync(file, 'utf8') + '\ngetPcWorker = () => null; pcCommand = mockPcCommand; logAction = () => {}; const pushes = []; sendPushToAll = async p => { pushes.push(p); return { sent: 1 }; };  module.exports.test = { pushes, html: getIphoneWebAppHtml, start: startMobileRemoteServer, server: () => remoteServer, workspace, mirror: terminalMirror, outbox, clips: clipHistory, receivedItems };';
  vm.runInNewContext(source, sandbox, { filename: file });
  const api = sandbox.module.exports.test;
  if (host) { host.herdr.pc = mockPcCommand; host.herdr.events.on('reset', t => api.mirror.drop(t)); api.mirror.start([]); host.window.onDidCloseTerminal(t => api.workspace.closed(t)); }
  api.start(0);
  for (let i = 0; !api.server() && i < 100; i++) await new Promise(r => setTimeout(r, 10));
  if (!api.server()) throw new Error('test server did not listen');
  return { ...api, dir, vscode, url: `http://127.0.0.1:${api.server().address().port}`, async close() {
    await new Promise(r => api.server().close(r));
    await fs.promises.rm(dir, { recursive: true, force: true });
  } };
}
// 작업 폴더와 공개 저장소는 원격 스크립트의 위치만 다르다.
function remoteFile(name) {
  const base = path.resolve(__dirname, '..', '..');
  return path.join(base, fs.existsSync(path.join(base, 'remote')) ? 'remote' : '', name);
}
module.exports = { fakeVscode, loadExtension, liveLog, fakeLiveWorker, remoteFile };
