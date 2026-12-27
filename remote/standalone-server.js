const http = require('http');
const os = require('os');
const path = require('path');
const fs = require('fs');
const { execFile, spawn } = require('child_process');

const REMOTE_PORT = 7788;
const PC_CONTROL_PS1 = path.join(process.env.LOCALAPPDATA || '', 'vscode-remote', 'pc-control.ps1');
const HANDOFF_FILE = path.join(path.dirname(PC_CONTROL_PS1), 'standalone-handoff');
const sourceExtensionDir = path.join(__dirname, 'ai-terminal-studio-ext');
const extensionDir = fs.existsSync(sourceExtensionDir) ? sourceExtensionDir : path.join(os.homedir(), '.vscode', 'extensions', 'custom.ai-terminal-studio-1.0.0');

const { isAllowedRequest, setSecurityHeaders } = require(path.join(extensionDir, 'remote-guard.js'));
const { createFileTransfer } = require(path.join(extensionDir, 'file-transfer.js'));
const { Outbox, showToast } = require(path.join(extensionDir, 'outbox.js'));
const { PWA_MANIFEST, SERVICE_WORKER_JS, pageBuild, sendScreenshot } = require(path.join(extensionDir, 'web-app.js'));
const PAGE_BUILD = pageBuild(extensionDir);
const { ReceiveDest } = require(path.join(extensionDir, 'receive-dest.js'));
const { createLiveControl } = require(path.join(extensionDir, 'live-control.js'));
const liveControl = createLiveControl({ script: path.join(path.dirname(PC_CONTROL_PS1), 'live-control.ps1') });
const outbox = new Outbox(path.join(process.env.LOCALAPPDATA || '', 'vscode-remote', 'outbox'));

// 글은 명령줄에 싣지 않고 표준 입출력(UTF-8)으로만 주고받는다
function runClipboard(script, input) {
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      '$ErrorActionPreference="Stop"; $u=[Text.UTF8Encoding]::new($false); [Console]::OutputEncoding=$u; [Console]::InputEncoding=$u; ' + script], { windowsHide: true, timeout: 15000 });
    const out = [];
    child.stdout.on('data', c => out.push(c));
    child.stdin.on('error', () => {});
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve(Buffer.concat(out).toString('utf8')) : reject(new Error('clipboard')));
    child.stdin.end(input || '');
  });
}

function savedRoots() {
  try {
    const roots = JSON.parse(fs.readFileSync(path.join(process.env.LOCALAPPDATA || '', 'vscode-remote', 'transfer-roots.json'), 'utf8'));
    return Array.isArray(roots) ? roots.filter(r => typeof r === 'string' && path.isAbsolute(r)) : [];
  } catch (_) { return []; }
}
const receiveDest = new ReceiveDest({ file: path.join(process.env.LOCALAPPDATA || '', 'vscode-remote', 'receive-dest.json'), getRoots: savedRoots });
const { ClipHistory, createClipApi } = require(path.join(extensionDir, 'clip-history.js'));
const { Speech, createSpeechApi } = require(path.join(extensionDir, 'speech.js'));
const handleSpeech = createSpeechApi(new Speech({ file: path.join(process.env.LOCALAPPDATA || '', 'vscode-remote', 'speech.json') }));
const clipHistory = new ClipHistory({
  file: path.join(process.env.LOCALAPPDATA || '', 'vscode-remote', 'clip-history.json'),
  script: path.join(process.env.LOCALAPPDATA || '', 'vscode-remote', 'clipboard-watch.ps1')
});
const writeClipboard = text => runClipboard('Set-Clipboard -Value ([Console]::In.ReadToEnd())', text);
const handleClips = createClipApi(clipHistory, {
  writeClipboard,
  paste: async () => String(await runPcControl(['-Cmd', 'sendkey', '-KeyName', '^v']) || '').startsWith('KEY:')
});
const handleFileTransfer = createFileTransfer({
  outbox,
  receivedItems: new Outbox(path.join(process.env.LOCALAPPDATA || '', 'vscode-remote', 'received'), 30 * 24 * 60 * 60 * 1000),
  dest: receiveDest,
  onReceived: (count, d) => showToast(`파일 ${count}개를 받았습니다`, `${d.name}에 저장했습니다. 누르면 폴더가 열립니다.`, d.dir),
  getRoots: savedRoots,
  readClipboard: () => runClipboard('[Console]::Out.Write((Get-Clipboard -Raw))'),
  writeClipboard
});

function runPcControl(args, timeout = 15000) {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', PC_CONTROL_PS1, ...args],
      { maxBuffer: 15 * 1024 * 1024, timeout, windowsHide: true },
      (err, stdout) => {
        if (err || !stdout) resolve(null);
        else resolve(stdout.trim());
      }
    );
  });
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

function typeIntoActiveWindow(text, pressEnter = true) {
  const payload = (pressEnter ? '1:' : '0:') + String(text || '');
  return runPcControl(['-Cmd', 'typetext', '-KeyName', payload], 15000 + payload.length * 150);
}

// 요청 하나의 오류로 서버가 꺼지지 않게 한다
const server = http.createServer((req, res) => handle(req, res).catch(() => {
  if (res.headersSent) { res.destroy(); return; }
  res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ ok: false, error: 'PC에서 처리하지 못했습니다.' }));
}));

async function handle(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  setSecurityHeaders(res);
  if (!isAllowedRequest(req.headers)) {
    res.writeHead(403); res.end(JSON.stringify({ ok: false, error: '접속 주소와 PC·아이폰의 Tailscale 계정이 같은지 확인하세요.' })); return;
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

  if (await handleFileTransfer(req, res) || await handleClips(req, res) || await handleSpeech(req, res)) return;

  if (req.method === 'GET' && req.url === '/api/state') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ terminals: [], agents: [], sessions: [], workspaceAvailable: false, build: PAGE_BUILD, clips: clipHistory.version, host: os.hostname(), outbox: (await outbox.ids()).length }));
    return;
  }

  if (req.method === 'POST' && req.url === '/api/workspace') {
    res.writeHead(409, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: '작업실을 사용하려면 PC에서 VS Code를 열어 주세요.' }));
    return;
  }

  if (req.method === 'GET' && req.url === '/manifest.webmanifest') {
    res.writeHead(200, { 'Content-Type': 'application/manifest+json; charset=utf-8' });
    res.end(PWA_MANIFEST);
    return;
  }

  if (req.method === 'GET' && req.url === '/sw.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache', 'Service-Worker-Allowed': '/' });
    res.end(SERVICE_WORKER_JS);
    return;
  }

  if (req.method === 'GET' && ['/page-kit.js', '/clip-ui.js', '/voice-ui.js', '/workspace-ui.js', '/transfer-ui.js', '/live-ui.js', '/workspace-ui.css', '/live-ui.css', '/icon-180.png', '/icon-512.png'].includes(req.url)) {
    try {
      const types = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png' };
      res.writeHead(200, { 'Content-Type': types[path.extname(req.url)] });
      res.end(fs.readFileSync(path.join(extensionDir, req.url.slice(1))));
    } catch (_) { res.writeHead(404); res.end(); }
    return;
  }

  if (req.method === 'GET' && req.url.startsWith('/api/screenshot')) {
    const urlObj = new URL(req.url, 'http://localhost');
    const mode = urlObj.searchParams.get('mode') || 'term1';
    const b64 = ['mon1', 'mon2', 'term1', 'term2'].includes(mode)
      ? await runPcControl(['-Cmd', 'capture', '-Mode', mode]) : null;
    sendScreenshot(res, b64, urlObj.searchParams.get('tag'));
    return;
  }

  if (req.method === 'POST' && req.url === '/api/action') {
    try {
      const data = await readJsonBody(req);
      let result = null;
      if (data.action === 'launchAgent') {
        await typeIntoActiveWindow(data.cmd, true);
      } else if (data.action === 'sendPrompt' || data.action === 'typePcWindow') {
        await typeIntoActiveWindow(data.text, true);
      } else if (data.action === 'mouseClick') {
        const mode = data.mode || 'mon1';
        const clickType = ['left', 'right', 'double', 'shift'].includes(data.clickType) ? data.clickType : 'left';
        if (!['mon1', 'mon2', 'term1', 'term2'].includes(mode) ||
            ![data.relX, data.relY].every(value => Number.isFinite(value) && value >= 0 && value <= 1)) {
          throw new Error('클릭할 화면 또는 좌표가 올바르지 않습니다.');
        }
        const out = await runPcControl(['-Cmd', 'click', '-Mode', mode, '-RelX', data.relX.toFixed(4),
          '-RelY', data.relY.toFixed(4), '-ClickType', clickType]);
        result = { clicked: !!out?.startsWith('CLICKED:'), blockedBy: out?.match(/^BLOCKED:(.*)$/)?.[1] || null };
      } else if (data.action === 'sendItem') {
        if (!['mon1', 'mon2'].includes(data.mode) || ![data.relX, data.relY].every(value => Number.isFinite(value) && value >= 0 && value <= 1)) {
          throw new Error('모니터 화면에서 파일을 눌러 주세요.');
        }
        const out = await runPcControl(['-Cmd', 'senditem', '-Mode', data.mode, '-RelX', data.relX.toFixed(4), '-RelY', data.relY.toFixed(4)]);
        const sent = !!out?.startsWith('SENT:');
        result = { sent, reason: sent ? null : (out || 'ERROR').split(':')[0], blockedBy: out?.match(/^BLOCKED:(.*)$/)?.[1] || null };
      } else if (data.action === 'mouseDrag' && data.copy === false) {
        const mode = data.mode || 'mon1';
        const coordinates = [data.relX1, data.relY1, data.relX2, data.relY2];
        if (!['mon1', 'mon2', 'term1', 'term2'].includes(mode) ||
            !coordinates.every(value => Number.isFinite(value) && value >= 0 && value <= 1)) {
          throw new Error('드래그할 화면 또는 좌표가 올바르지 않습니다.');
        }
        const [fromX, fromY, toX, toY] = coordinates.map(value => value.toFixed(4));
        const out = await runPcControl(['-Cmd', 'dragonly', '-Mode', mode, '-RelX', fromX,
          '-RelY', fromY, '-KeyName', `${toX},${toY}`]);
        result = { dragged: !!out?.startsWith('DRAGGED:'), blockedBy: out?.match(/^BLOCKED:(.*)$/)?.[1] || null };
      } else if (data.action === 'mouseWheel') {
        await runPcControl(['-Cmd', 'wheel', '-ClickType', data.dir === 'up' ? 'up' : 'down']);
      } else if (data.action === 'pcKey') {
        await runPcControl(['-Cmd', 'sendkey', '-KeyName', String(data.key || '')]);
      } else if (data.action === 'scroll') {
        const k = data.direction === 'upPage' ? '{PGUP}' : '{PGDN}';
        await runPcControl(['-Cmd', 'sendkey', '-KeyName', k]);
      } else if (data.action === 'key') {
        const keyMap = {
          enter: '{ENTER}',
          yes: 'y{ENTER}',
          no: 'n{ENTER}',
          esc: '{ESC}',
          ctrlc: '^c',
          tab: '{TAB}',
          up: '{UP}',
          down: '{DOWN}',
          left: '{LEFT}',
          right: '{RIGHT}'
        };
        if (Object.hasOwn(keyMap, data.key)) {
          await runPcControl(['-Cmd', 'sendkey', '-KeyName', keyMap[data.key]]);
        }
      } else if (data.action === 'pressNo') {
        const out = await runPcControl(['-Cmd', 'pressno']);
        result = { status: out?.match(/^NO:(done|none|setup|blocked)$/)?.[1] || null };
      } else if (data.action === 'unlockClick') {
        const out = await runPcControl(['-Cmd', 'unlockclick']);
        result = { unlocked: out === 'UNLOCKED:0' };
      } else {
        throw new Error('이 동작을 사용하려면 PC에서 VS Code 작업실을 열어 주세요.');
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, result }));
    } catch (e) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: String(e) }));
    }
    return;
  }

  // Require the same HTML from extension.js or serve directly
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(getHtml());
}

function getHtml() {
  try {
    return require(path.join(extensionDir, 'mobile-page.js')).getIphoneWebAppHtml(PAGE_BUILD);
  } catch (e) {}
  return '<h1>Remote Server Running</h1>';
}

server.on('upgrade', liveControl.upgrade);
// 큰 파일을 올릴 때 기본 제한(5분)에 끊기지 않게 한다
server.requestTimeout = 60 * 60 * 1000;
server.on('error', () => process.exit(0));
server.once('listening', () => {
  const watching = outbox.watch(count => showToast(`${count}개를 옮기기에 담았습니다`, '받을 기기의 옮기기 탭에서 받으세요.'));
  clipHistory.run();
  server.once('close', () => { watching.close(); clipHistory.stop(); });
  try {
    fs.writeFileSync(HANDOFF_FILE, 'standalone', 'utf8');
    // VS Code가 같은 포트를 열려 하면 이 PC의 파일을 통해 서버를 넘겨준다.
    const handoff = setInterval(() => {
      try {
        if (fs.readFileSync(HANDOFF_FILE, 'utf8') !== 'vscode') return;
        clearInterval(handoff);
        liveControl.close();
        server.close();
      } catch (_) {}
    }, 500);
    handoff.unref();
    server.once('close', () => {
      clearInterval(handoff);
      try { fs.unlinkSync(HANDOFF_FILE); } catch (_) {}
    });
  } catch (_) {}
});
// Tailscale serve 가 이 PC 안에서 접속하므로 외부 네트워크에는 열지 않는다
server.listen(REMOTE_PORT, '127.0.0.1');
