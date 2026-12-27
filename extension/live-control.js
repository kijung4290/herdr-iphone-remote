'use strict';

// 직접 조작: 브라우저(WebSocket)와 PC 일꾼(live-control.ps1)을 잇는다.
// 화면을 보내는 동안만 일꾼을 띄우고, 한 번에 한 기기만 조작한다. 새 기기가 연결하면 앞 기기는 끊긴다.
const { spawn } = require('child_process');
const { accept } = require('./ws-lite');
const { isAllowedRequest } = require('./remote-guard');

// KeyboardEvent.code → [가상 키, 확장 키 여부]
const KEYS = { Backspace: [8], Tab: [9], Enter: [13], Pause: [19], CapsLock: [20], Lang1: [21], Lang2: [25], Escape: [27], Space: [32],
  PageUp: [33, 1], PageDown: [34, 1], End: [35, 1], Home: [36, 1], ArrowLeft: [37, 1], ArrowUp: [38, 1], ArrowRight: [39, 1], ArrowDown: [40, 1],
  PrintScreen: [44, 1], Insert: [45, 1], Delete: [46, 1], MetaLeft: [91, 1], MetaRight: [92, 1], ContextMenu: [93, 1],
  NumpadMultiply: [106], NumpadAdd: [107], NumpadSubtract: [109], NumpadDecimal: [110], NumpadDivide: [111, 1], NumpadEnter: [13, 1],
  NumLock: [144, 1], ScrollLock: [145], ShiftLeft: [160], ShiftRight: [161], ControlLeft: [162], ControlRight: [163, 1], AltLeft: [164], AltRight: [165, 1],
  Semicolon: [186], Equal: [187], Comma: [188], Minus: [189], Period: [190], Slash: [191], Backquote: [192], BracketLeft: [219], Backslash: [220], BracketRight: [221], Quote: [222] };
for (let i = 0; i < 26; i++) KEYS['Key' + String.fromCharCode(65 + i)] = [65 + i];
for (let i = 0; i < 10; i++) { KEYS['Digit' + i] = [48 + i]; KEYS['Numpad' + i] = [96 + i]; }
for (let i = 1; i <= 12; i++) KEYS['F' + i] = [111 + i];

const whole = (n, min, max) => Number.isFinite(n) ? Math.round(Math.max(min, Math.min(max, n))) : null;

// 브라우저가 보낸 명령을 일꾼이 아는 줄로 바꾼다. 모르는 것은 버린다.
function toLines(m) {
  if (!Array.isArray(m)) return [];
  const [type, a, b] = m;
  const bit = b ? 1 : 0;
  switch (type) {
    case 'h': case 'a': case 'x': return [type];
    case 's': return a === 0 || a === 1 || a === 2 || a === 3 ? [`s ${a}`] : [];
    case 'm': case 'r': case 'w': {
      if (!Number.isFinite(a) || !Number.isFinite(b)) return [];
      const x = type === 'm' ? whole(a * 65535, 0, 65535) : whole(a, -3000, 3000);
      const y = type === 'm' ? whole(b * 65535, 0, 65535) : whole(b, -3000, 3000);
      return x === null || y === null ? [] : [`${type} ${x} ${y}`];
    }
    case 'b': return a === 0 || a === 1 || a === 2 ? [`b ${a} ${bit}`] : [];
    case 'k': {
      const key = typeof a === 'string' && Object.hasOwn(KEYS, a) ? KEYS[a] : null;
      return key ? [`k ${key[0]} ${key[1] || 0} ${bit}`] : [];
    }
    case 't': {
      if (typeof a !== 'string' || !a || a.length > 5000) return [];
      const lines = [];
      a.replace(/\r\n?/g, '\n').split(/(\n|\t)/).forEach(part => {
        if (part === '\n' || part === '\t') lines.push(`k ${part === '\n' ? 13 : 9} 0 1`, `k ${part === '\n' ? 13 : 9} 0 0`);
        else if (part) lines.push('t ' + Buffer.from(part, 'utf8').toString('base64'));
      });
      return lines;
    }
    default: return [];
  }
}

// 일반 권한 입력이 막혔을 때 쓰는 길. 관리자 도우미는 하나씩 답하므로, 밀린 이동은 합쳐서 늦어지지 않게 한다.
// PC 메모리가 모자라면 도우미가 깨어나는 데 몇 초 걸린다. 그동안 누른 것은 버리지 않고 기다렸다가 넣는다.
const STALE_MS = 6000; // 이보다 오래된 누르기는 화면이 이미 바뀌었을 수 있어 넣지 않는다
function createAdminQueue(admin, onState, retryMs = 400) {
  let queue = [], running = false, current = null;
  async function run() {
    running = true;
    while (queue.length) {
      const job = current = queue.shift(), press = /^(b \d|k \d+ \d) 1$|^t /.test(job.line);
      let out = null;
      for (;;) {
        if (job.dropped || (press && Date.now() - job.at > STALE_MS)) { out = 'stale'; break; }
        try { out = await admin(job.mode, job.line); } catch (_) { out = null; }
        // 'LIVE:waiting'은 도우미에 아직 보내지 못한 것이라 다시 해도 두 번 눌리지 않는다. 보낸 뒤 답이 없는 것(LIVE:lost)은 다시 하지 않는다.
        if (out !== 'LIVE:waiting' || Date.now() - job.at > STALE_MS) break;
        onState('waiting');
        await new Promise(r => setTimeout(r, retryMs));
      }
      if (out !== 'stale') onState({ 'LIVE:ok': 'ok', 'LIVE:blocked': 'blocked', 'LIVE:waiting': 'waiting', 'LIVE:lost': 'waiting' }[out] || 'missing');
    }
    running = false;
  }
  return {
    push(mode, line) {
      const last = queue[queue.length - 1], [type, x, y] = line.split(' ');
      if (type === 'h' && running) return; // 이미 묻고 있으면 확인을 더 쌓지 않는다
      if (last && last.mode === mode && last.line.startsWith(type + ' ') && 'mrw'.includes(type)) {
        const old = last.line.split(' ');
        last.line = type === 'm' ? line : `${type} ${Number(old[1]) + Number(x)} ${Number(old[2]) + Number(y)}`;
      } else queue.push({ mode, line, at: Date.now() });
      if (!running) run();
    },
    clear() { queue = []; if (current) current.dropped = true; } // 기다리던 것도 나중에 눌리지 않게 버린다
  };
}

function createLiveControl({ script, admin = null, log = () => {}, start = () => spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], { windowsHide: true }) }) {
  let session = null;

  function end(s, code) {
    if (session === s) session = null;
    s.ws.close(code);
    if (s.done) return;
    s.done = true;
    s.release();
    // 표준 입력을 닫으면 일꾼이 누른 키를 떼고 스스로 끝난다
    try { s.proc.stdin.end(); } catch (_) {}
    setTimeout(() => { try { s.proc.kill(); } catch (_) {} }, 2000).unref?.();
    // 어디까지 신호가 왔는지 알아보기 위한 횟수. 누른 자리나 친 글자는 남기지 않는다.
    log('live control: end ' + (Object.entries(s.count).map(([k, n]) => k + n).join(' ') || 'no input'));
  }

  function begin(ws) {
    if (session) end(session, 4001);
    let proc;
    try { proc = start(); } catch (_) { log('live control: worker start failed'); ws.close(1011); return; }
    const s = { ws, proc, done: false, count: {}, screen: 0, barred: '', viaAdmin: false, helper: '', shown: '', beats: 0 };
    // 화면에는 관리자 도우미로도 안 될 때만 막혔다고 알린다
    const show = (by, waiting = false) => { const now = by && by + waiting; if (now === s.shown) return; s.shown = now; ws.send(Buffer.from('\u0002' + JSON.stringify({ barred: by, waiting }))); };
    const queue = admin && createAdminQueue(admin, state => {
      if (s.done || !s.barred) return;
      const ok = state === 'ok';
      if (state !== s.helper) log(ok ? `live control: admin input (${s.barred})` : `live control: helper ${state} (front ${s.barred})`);
      s.helper = state;
      s.viaAdmin = ok;
      show(ok ? '' : s.barred, state === 'waiting');
    });
    if (queue) queue.push('mon1', 'h'); // 필요해지기 전에 도우미를 깨워 둔다
    s.release = () => { if (queue && s.barred) { queue.clear(); queue.push('mon1', 'x'); } };
    const onBarred = by => {
      s.barred = by;
      s.helper = '';
      if (by && queue) { s.proc.stdin.write('x\n'); queue.push('mon1', 'h'); } // 관리자 도우미로는 되는지 먼저 물어본다
      else { if (queue && (s.viaAdmin || s.shown)) { queue.clear(); queue.push('mon1', 'x'); s.viaAdmin = false; } show(by); }
    };
    session = s;
    log('live control: start');
    let chunks = [], size = 0, need = -1;
    s.proc.stdout.on('data', chunk => {
      if (s.done) return;
      chunks.push(chunk);
      size += chunk.length;
      while (need < 0 ? size >= 4 : size >= need) {
        const all = chunks.length > 1 ? Buffer.concat(chunks) : chunks[0];
        const take = need < 0 ? 4 : need;
        if (need < 0) {
          need = all.readUInt32LE(0);
          if (need > 64 * 1024 * 1024) { end(s, 1011); return; }
        } else {
          const message = all.subarray(0, need);
          need = -1;
          let status = null;
          if (message[0] === 2) { try { status = JSON.parse(message.subarray(1).toString('utf8')); } catch (_) {} }
          if (status && status.screen !== undefined) s.screen = status.screen;
          if (status && status.barred !== undefined) onBarred(String(status.barred));
          else ws.send(message);
        }
        const rest = all.subarray(take);
        chunks = rest.length ? [rest] : [];
        size = rest.length;
      }
    });
    let errors = '';
    s.proc.stderr.on('data', d => { errors = (errors + d).slice(-400); });
    s.proc.stdin.on('error', () => {});
    s.proc.on('error', () => end(s, 1011));
    s.proc.on('exit', code => { if (!s.done) log(`live control: worker exit ${code} ${errors.replace(/\s+/g, ' ')}`); end(s, 1011); });
    ws.on('message', text => {
      let m;
      try { m = JSON.parse(text); } catch (_) { return; }
      const lines = toLines(m);
      if (lines.length && !['a', 'h', 's', 'x'].includes(m[0])) s.count[m[0]] = (s.count[m[0]] || 0) + 1;
      if (!lines.length || s.done) return;
      // 화면 변화가 없어도 휴대폰이 끊어진 연결을 알아차릴 수 있게 응답한다.
      if (m[0] === 'h') ws.send(Buffer.from([0]));
      const own = ['a', 's'].includes(m[0]);
      if (s.barred && queue && !own) {
        // 막힌 동안에는 1초마다 오는 'h'로 도우미가 되는지 다시 확인한다.
        // 도우미가 안 된다고 답했을 때(blocked·missing)만 일반 권한 쪽으로 보내고, 아직 답을 기다리는 중이면 도우미 줄에 세운다.
        const viaHelper = s.viaAdmin || s.helper === '' || s.helper === 'waiting';
        if (viaHelper || m[0] === 'h') lines.forEach(line => queue.push('mon' + (s.screen + 1), line));
        if (viaHelper && m[0] !== 'h') return;
      } else if (queue && m[0] === 'h' && ++s.beats % 5 === 0) queue.push('mon1', 'h'); // 쉬는 동안 다시 잠들지 않게 한다
      s.proc.stdin.write(lines.join('\n') + '\n');
    });
    ws.on('close', () => end(s, 1000));
  }

  return {
    // WebSocket에는 CORS가 없으므로 Origin이 반드시 있고 같은 주소일 때만 받는다
    upgrade(req, socket, head) {
      socket.on('error', () => {});
      if (req.url !== '/api/live' || !req.headers.origin || !isAllowedRequest(req.headers)) {
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        return;
      }
      const ws = accept(req, socket, head);
      if (ws) begin(ws);
    },
    close() { if (session) end(session, 1001); }
  };
}

module.exports = { createLiveControl, toLines };
