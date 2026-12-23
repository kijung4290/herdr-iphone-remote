'use strict';

// VS Code 없이 도는 원격 서버의 시작점. 창 없이 뒤에서 돌고(server.cmd), 터미널은 Herdr가 맡는다.
// 끝낼 때의 번호: 75 = 새 버전으로 바로 다시 시작, 77 = 이미 하나 떠 있음(다시 시작하지 않음), 그 밖 = 3초 뒤 다시 시작
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const Module = require('module');
const { HerdrLink } = require('./herdr-link');
const { HerdrHost } = require('./herdr-host');

const DIR = path.join(process.env.LOCALAPPDATA || '', 'vscode-remote');
const LOG = path.join(DIR, 'remote-actions.log');
const log = line => { try { fs.appendFileSync(LOG, `${new Date().toISOString()} ${line}\n`); } catch (_) {} };
const readJson = name => { try { return JSON.parse(fs.readFileSync(path.join(DIR, name), 'utf8').replace(/^\uFEFF/, '')); } catch (_) { return null; } };

for (const key of ['HC_TERMINAL_ID', 'HC_TERMINAL_SOCKET', 'HC_SCOPE', 'REMOTE_NODE']) delete process.env[key];
// 작업 스케줄러가 띄우면 '보통보다 낮은' 우선순위를 물려받아 터치 반응이 늦어진다
try { os.setPriority(0, os.constants.priority.PRIORITY_NORMAL); } catch (_) {}

// 옮기기 탭에 보일 폴더: mode.json의 folders, 없으면 VS Code를 쓸 때 마지막으로 연 폴더
function folders() {
  const list = [readJson('mode.json')?.folders, readJson('transfer-roots.json')].find(l => Array.isArray(l) && l.length) || [];
  return list.filter(d => typeof d === 'string' && path.isAbsolute(d) && fs.existsSync(d));
}

function run() {
  let extension = null;
  const leave = code => { try { extension?.deactivate(); } catch (_) {} host.stop(); setTimeout(() => process.exit(code), 300); };
  const host = new HerdrHost({ link: new HerdrLink(), folders, log, restart: () => { log('herdr server: restarting for a new version'); leave(75); } });
  const load = Module._load;
  Module._load = function (id, ...rest) { return id === 'vscode' ? host.api : load.call(this, id, ...rest); };
  process.on('uncaughtException', e => { log(`herdr server crash: ${e.stack || e}`); process.exit(1); });
  process.on('unhandledRejection', e => log(`herdr server: ${e?.message || e}`));
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => leave(77));
  host.start();
  extension = require('./extension');
  extension.activate({ subscriptions: [], extensionUri: { fsPath: __dirname }, extension: { packageJSON: require('./package.json') } });
  log(`herdr server: started (pid ${process.pid}, node ${process.version})`);
}

// 두 번 떠서 포트를 다투지 않게 이름 있는 파이프로 하나만 허용한다
const guard = net.createServer().on('error', () => process.exit(77));
guard.listen(process.platform === 'win32' ? `\\\\.\\pipe\\remote-herdr-server-${process.env.USERNAME || 'user'}${process.env.REMOTE_SERVER_NAME || ''}` : path.join(DIR, 'server.sock'), run);
