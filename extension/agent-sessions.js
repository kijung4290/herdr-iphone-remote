'use strict';

// Claude Code·Codex가 PC에 남기는 대화 기록을 읽어 /resume 같은 목록을 만든다.
// - Claude: ~/.claude/projects/<폴더>/<세션ID>.jsonl, 실행 중인 것은 ~/.claude/sessions/<pid>.json
// - Codex: ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl, 제목은 ~/.codex/session_index.jsonl
// 기록은 읽기만 하고 고치지 않는다.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEAD_BYTES = 96 * 1024;
const TAIL_BYTES = 256 * 1024;
const MAX_CACHE_ENTRIES = 500;
const MAX_TITLE_ENTRIES = 200;

function setBounded(map, key, value, maxSize) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > maxSize) {
    const oldest = map.keys().next().value;
    map.delete(oldest);
  }
}

function readSlice(file, start, length) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(length);
    const n = fs.readSync(fd, buf, 0, length, start);
    return buf.subarray(0, n).toString('utf8');
  } finally { fs.closeSync(fd); }
}

// 잘린 첫 줄·마지막 줄은 버리고 JSON 줄만 돌려준다
function jsonLines(text) {
  const out = [];
  for (const line of text.split('\n')) {
    if (!line || line[0] !== '{') continue;
    try { out.push(JSON.parse(line)); } catch (_) {}
  }
  return out;
}

function messageText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map(c => (c && (c.text || c.input_text)) || '').filter(Boolean).join(' ');
  return '';
}

// 명령 출력·시스템 안내처럼 사람이 쓴 말이 아닌 첫 메시지는 제목으로 쓰지 않는다
function looksHuman(text) {
  const t = String(text || '').trim();
  return t && !t.startsWith('<') && !t.startsWith('Caveat:') && !t.startsWith('# AGENTS.md');
}

function oneLine(text, max = 120) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

class AgentSessions {
  constructor(home = os.homedir()) {
    this.claudeDir = path.join(home, '.claude');
    this.codexDir = path.join(home, '.codex');
    this.cache = new Map(); // file → { key, info }
    this.parents = { at: 0, map: new Map(), pending: null };
  }

  parse(file, read) {
    const st = fs.statSync(file);
    const key = `${st.mtimeMs}:${st.size}`;
    const hit = this.cache.get(file);
    if (hit && hit.key === key) return hit.info;
    const head = readSlice(file, 0, Math.min(st.size, HEAD_BYTES));
    const tail = st.size > HEAD_BYTES ? readSlice(file, Math.max(0, st.size - TAIL_BYTES), Math.min(st.size, TAIL_BYTES)) : '';
    const info = read(jsonLines(head), jsonLines(tail), st);
    setBounded(this.cache, file, { key, info }, MAX_CACHE_ENTRIES);
    return info;
  }

  claudeInfo(file) {
    return this.parse(file, (head, tail, st) => {
      const all = head.concat(tail);
      let cwd = '', first = '', custom = '', ai = '', summary = '', last = '', branch = '';
      for (const o of head) {
        if (!cwd && typeof o.cwd === 'string') cwd = o.cwd;
        if (!branch && typeof o.gitBranch === 'string') branch = o.gitBranch;
        if (!first && o.type === 'user' && !o.isMeta && !o.isSidechain && o.message) {
          const text = messageText(o.message.content);
          if (looksHuman(text)) first = text;
        }
      }
      for (const o of all) {
        if (o.type === 'custom-title' && o.customTitle) custom = o.customTitle;
        else if (o.type === 'ai-title' && o.aiTitle) ai = o.aiTitle;
        else if (o.type === 'summary' && o.summary) summary = o.summary;
        else if (o.type === 'last-prompt' && looksHuman(o.lastPrompt)) last = o.lastPrompt;
        if (!cwd && typeof o.cwd === 'string') cwd = o.cwd;
      }
      return {
        provider: 'claude', id: path.basename(file, '.jsonl'), cwd, branch,
        title: oneLine(custom || ai || summary || first || last || '(제목 없음)', 80),
        preview: oneLine(last || first, 160), updatedAt: st.mtime.toISOString(), size: st.size
      };
    });
  }

  codexNames() {
    const names = new Map();
    try {
      for (const o of jsonLines(fs.readFileSync(path.join(this.codexDir, 'session_index.jsonl'), 'utf8'))) {
        if (o.id && o.thread_name) names.set(o.id, o.thread_name);
      }
    } catch (_) {}
    return names;
  }

  codexInfo(file, names) {
    const info = this.parse(file, (head, tail, st) => {
      let id = '', cwd = '', first = '';
      for (const o of head) {
        if (o.type === 'session_meta' && o.payload) { id = o.payload.id || o.payload.session_id || ''; cwd = o.payload.cwd || ''; }
        if (!first && o.type === 'event_msg' && o.payload && o.payload.type === 'user_message' && looksHuman(o.payload.message)) first = o.payload.message;
        if (!first && o.type === 'response_item' && o.payload && o.payload.type === 'message' && o.payload.role === 'user') {
          const text = messageText(o.payload.content);
          if (looksHuman(text)) first = text;
        }
      }
      if (!id) { const m = path.basename(file).match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/i); id = m ? m[1] : ''; }
      return { provider: 'codex', id, cwd, branch: '', first, updatedAt: st.mtime.toISOString(), size: st.size };
    });
    return { ...info, title: oneLine(names.get(info.id) || info.first || '(제목 없음)', 80), preview: oneLine(info.first, 160) };
  }

  claudeFiles() {
    const root = path.join(this.claudeDir, 'projects');
    const files = [];
    for (const dir of safeDir(root)) {
      if (!dir.isDirectory()) continue;
      for (const f of safeDir(path.join(root, dir.name))) {
        if (f.isFile() && f.name.endsWith('.jsonl') && SESSION_ID.test(f.name.slice(0, -6))) files.push(path.join(root, dir.name, f.name));
      }
    }
    return files;
  }

  codexFiles() {
    const files = [];
    const walk = (dir, depth) => {
      for (const e of safeDir(dir)) {
        const p = path.join(dir, e.name);
        if (e.isDirectory() && depth < 3) walk(p, depth + 1);
        else if (e.isFile() && e.name.startsWith('rollout-') && e.name.endsWith('.jsonl')) files.push(p);
      }
    };
    walk(path.join(this.codexDir, 'sessions'), 0);
    return files;
  }

  // 최근 수정 순으로 limit개. 오래된 파일은 열지 않고 수정 시각으로만 거른다.
  list({ limit = 40, query = '' } = {}) {
    const stamp = f => { try { return fs.statSync(f).mtimeMs; } catch (_) { return 0; } };
    const entries = this.claudeFiles().map(f => ({ f, kind: 'claude', t: stamp(f) }))
      .concat(this.codexFiles().map(f => ({ f, kind: 'codex', t: stamp(f) })))
      .filter(e => e.t).sort((a, b) => b.t - a.t);
    const names = this.codexNames();
    const q = String(query || '').trim().toLowerCase();
    const out = [];
    for (const e of entries) {
      let info;
      try { info = e.kind === 'claude' ? this.claudeInfo(e.f) : this.codexInfo(e.f, names); } catch (_) { continue; }
      if (!info.id || !info.cwd || (!info.preview && info.title === '(제목 없음)')) continue; // 아무 말도 안 하고 닫은 빈 대화
      if (q && !`${info.title} ${info.preview} ${info.cwd}`.toLowerCase().includes(q)) continue;
      out.push(info);
      if (out.length >= limit) break;
    }
    return out;
  }

  // 작업실 목록은 3초마다 새로 그려서, 실행 중인 대화 제목은 15초 동안 기억해 둔다
  claudeTitle(sessionId) {
    const hit = this.titles && this.titles.get(sessionId);
    if (hit && Date.now() - hit.at < 15000) return hit.title;
    let title = '';
    for (const f of this.claudeFiles()) {
      if (path.basename(f, '.jsonl') === sessionId) { try { title = this.claudeInfo(f).title; } catch (_) {} break; }
    }
    this.titles = this.titles || new Map();
    setBounded(this.titles, sessionId, { title, at: Date.now() }, MAX_TITLE_ENTRIES);
    return title;
  }

  // 지금 실행 중인 Claude Code (pid 파일이 남아 있어도 프로세스가 없으면 뺀다)
  liveClaude() {
    const dir = path.join(this.claudeDir, 'sessions');
    const out = [];
    for (const e of safeDir(dir)) {
      if (!e.isFile() || !/^\d+\.json$/.test(e.name)) continue;
      try {
        const o = JSON.parse(fs.readFileSync(path.join(dir, e.name), 'utf8'));
        if (!Number.isInteger(o.pid) || !SESSION_ID.test(o.sessionId || '') || !alive(o.pid)) continue;
        out.push({ pid: o.pid, sessionId: o.sessionId, cwd: o.cwd || '', status: o.status || '', name: o.name || '' });
      } catch (_) {}
    }
    return out;
  }

  // 프로세스 부모 표. PowerShell을 띄우는 데 0.5초쯤 걸려서 백그라운드로 받아 두고 몇 초 재사용한다.
  parentMap(maxAge = 5000) {
    const now = Date.now();
    if (!this.parents.pending && now - this.parents.at > maxAge && process.platform === 'win32') {
      this.parents.pending = new Promise(resolve => {
        execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
          'Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId)" }'],
        { timeout: 8000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
          if (!err) {
            const map = new Map();
            for (const line of String(stdout).split(/\r?\n/)) {
              const m = line.match(/^(\d+) (\d+)$/);
              if (m) map.set(Number(m[1]), Number(m[2]));
            }
            this.parents.map = map;
          }
          this.parents.at = Date.now();
          this.parents.pending = null;
          resolve(this.parents.map);
        });
      });
    }
    return this.parents.map;
  }

  // 터미널 셸 pid → 그 안에서 실행 중인 Claude 대화. 셸과 claude 사이에 cmd·node가 끼어 있을 수 있어 4단계까지 올라간다.
  liveByShell(shellPids) {
    const live = this.liveClaude();
    const result = new Map();
    if (!live.length || !shellPids.length) return result;
    // 처음 보는 claude가 있을 때만 프로세스 표를 바로 다시 읽고, 아니면 1분에 한 번만 읽는다
    const parents = this.parentMap(live.some(l => !this.parents.map.has(l.pid)) ? 5000 : 60000);
    const shells = new Set(shellPids);
    for (const s of live) {
      let pid = s.pid;
      // Herdr는 셸 없이 claude를 바로 띄우기도 하므로 자기 pid부터 본다
      for (let i = 0; i < 5 && pid; i++) {
        if (shells.has(pid)) { result.set(pid, s); break; }
        pid = parents.get(pid);
      }
    }
    return result;
  }
}

function safeDir(dir) {
  try { return fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return []; }
}

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

module.exports = { AgentSessions, SESSION_ID };
