// AI 에이전트 작업 알림을 아이폰으로 보낸다 (리모컨 서버 127.0.0.1:7788 → 웹 푸시).
//   클로드 훅:  node notify-hook.js claude          (훅 정보는 표준입력 JSON)
//   코덱스:     node notify-hook.js codex '<json>'   (코덱스 notify 가 JSON 을 마지막 인자로 넘김)
// 어떤 경우에도 에이전트 작업을 막지 않도록 항상 0 으로 끝낸다.
const http = require('http');
const fs = require('fs');
const path = require('path');

const agent = process.argv[2] || 'claude';

function clip(s, n) {
  s = String(s || '').replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

function readStdin() {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) return resolve('');
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => (data += c));
    process.stdin.on('end', () => resolve(data));
    setTimeout(() => resolve(data), 1500);
  });
}

// 클로드 대화 기록(JSONL) 끝부분에서 마지막 답변 글을 찾는다
function lastClaudeText(transcriptPath) {
  try {
    const size = fs.statSync(transcriptPath).size;
    const len = Math.min(size, 256 * 1024);
    const fd = fs.openSync(transcriptPath, 'r');
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    fs.closeSync(fd);
    const lines = buf.toString('utf8').split('\n').reverse();
    for (const line of lines) {
      let o;
      try { o = JSON.parse(line); } catch (e) { continue; }
      if (o.type !== 'assistant' || !o.message || !Array.isArray(o.message.content)) continue;
      const text = o.message.content.filter((c) => c.type === 'text').map((c) => c.text).join(' ');
      if (text.trim()) return text;
    }
  } catch (e) {}
  return '';
}

function koreanApproval(message) {
  const m = String(message || '').match(/permission to use (.+)$/i);
  if (m) return `${m[1].trim()} 사용 승인을 기다려요`;
  if (/waiting for your input/i.test(message)) return '입력을 기다려요';
  return clip(message, 120) || '승인을 기다려요';
}

async function buildPayload() {
  if (agent === 'codex') {
    let d = {};
    try { d = JSON.parse(process.argv[process.argv.length - 1]); } catch (e) { return null; }
    if (d.type !== 'agent-turn-complete') return null;
    const folder = path.basename(d.cwd || '') || '코덱스';
    const said = clip(d['last-assistant-message'], 110);
    return {
      title: `코덱스 · ${folder}`,
      body: said ? `✅ 작업 완료 — ${said}` : '✅ 작업 완료',
      tag: `codex-${d['thread-id'] || folder}`
    };
  }

  let input = {};
  try { input = JSON.parse(await readStdin()); } catch (e) { return null; }
  const folder = path.basename(input.cwd || '') || '클로드';
  const tag = `claude-${input.session_id || folder}`;

  if (input.hook_event_name === 'Stop') {
    if (input.stop_hook_active) return null;
    const said = clip(input.last_assistant_message || lastClaudeText(input.transcript_path), 110);
    return { title: `클로드 · ${folder}`, body: said ? `✅ 작업 완료 — ${said}` : '✅ 작업 완료', tag, agentSession: input.session_id };
  }
  if (input.hook_event_name === 'Notification') {
    return { title: `클로드 · ${folder}`, body: `🙋 ${koreanApproval(input.message)}`, tag, agentSession: input.session_id };
  }
  return null;
}

function post(payload) {
  return new Promise((resolve) => {
    const body = Buffer.from(JSON.stringify(payload), 'utf8');
    const req = http.request(
      { host: '127.0.0.1', port: Number(process.env.REMOTE_NOTIFY_PORT) || 7788, path: '/api/notify', method: 'POST', timeout: 3000,
        headers: { 'Content-Type': 'application/json', 'Content-Length': body.length } },
      (res) => { res.resume(); res.on('end', resolve); }
    );
    req.on('error', resolve);
    req.on('timeout', () => { req.destroy(); resolve(); });
    req.end(body);
  });
}

(async () => {
  try {
    const payload = await buildPayload();
    if (payload) {
      // Herdr 터미널 안이면 그 주소로 정확히 찾는다
      if (process.env.HC_TERMINAL_ID) {
        payload.herdrTerminal = process.env.HC_TERMINAL_ID;
        payload.status = payload.body.startsWith('✅') ? 'done' : 'waiting';
        payload.message = payload.body;
      }
      // Only terminals created by the workspace carry this ID; never guess a task by folder.
      if (process.env.REMOTE_SESSION_ID) {
        payload.sessionId = process.env.REMOTE_SESSION_ID;
        payload.status = payload.body.startsWith('✅') ? 'done' : 'waiting';
        payload.message = payload.body;
      }
      await post(payload);
    }
  } catch (e) {}
  process.exit(0);
})();
