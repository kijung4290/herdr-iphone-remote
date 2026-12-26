'use strict';

// 음성 입력: 휴대폰이 보낸 말소리를 이 PC의 Whisper(speech-worker.py)로 글자로 바꾼다.
// 모델이 메모리를 수백 MB 쓰므로 마이크를 눌렀을 때 켜고, 한동안 안 쓰면 끈다.
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');

const RATE = 16000, MAX_SECONDS = 130, MAX_BYTES = RATE * 2 * MAX_SECONDS;
const DEFAULT_WORDS = 'Claude, Codex, Herdr, 터미널, 폴더, 파일, 커밋, 푸시, 배포, 깃허브, 웹앱, 앱스 스크립트';

class SpeechError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

function startWorker({ python, model }) {
  return spawn(python, [path.join(__dirname, 'speech-worker.py'), model], { windowsHide: true, env: { ...process.env, PYTHONUTF8: '1' } });
}
// py.exe는 진짜 python을 자식으로 띄우므로 함께 끝낸다
function killTree(proc) {
  if (process.platform === 'win32' && proc.pid) execFile('taskkill', ['/T', '/F', '/PID', String(proc.pid)], { windowsHide: true }, () => {});
  else proc.kill();
}

class Speech {
  // file: 설정(speech.json, 없어도 됨). { "model": "small", "words": "자주 쓰는 이름, ...", "language": "ko", "python": "py" }
  constructor({ file, start = startWorker, kill = killTree, log = () => {}, idleMs = 5 * 60 * 1000, timeoutMs = 90 * 1000 }) {
    Object.assign(this, { file, start, kill, log, idleMs, timeoutMs, proc: null, jobs: new Map(), nextId: 1, idle: null });
  }

  config() {
    let saved = {};
    try { saved = JSON.parse(fs.readFileSync(this.file, 'utf8').replace(/^\uFEFF/, '')) || {}; } catch (_) {}
    const text = (key, fallback) => typeof saved[key] === 'string' ? saved[key].trim() : fallback;
    return {
      python: text('python', '') || (process.platform === 'win32' ? 'py' : 'python3'),
      model: text('model', '') || 'small',
      language: text('language', 'ko'),
      words: [DEFAULT_WORDS, text('words', '')].filter(Boolean).join(', ').slice(0, 400)
    };
  }

  warm() {
    this.rest();
    if (this.proc) return;
    const proc = this.proc = this.start(this.config());
    let out = '', err = '';
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', chunk => {
      const lines = (out + chunk).split('\n');
      out = lines.pop();
      for (const line of lines) { try { this.answer(proc, JSON.parse(line)); } catch (_) {} }
    });
    proc.stderr.setEncoding('utf8');
    proc.stderr.on('data', chunk => { err = (err + chunk).slice(-4000); });
    proc.stdin.on('error', () => {}); // 일꾼이 먼저 끝난 경우. 까닭은 아래 exit에서 알린다
    proc.on('error', e => this.ended(proc, e.code === 'ENOENT' ? 'PC에 파이썬이 없어 음성을 글자로 바꿀 수 없습니다.' : 'PC에서 음성 인식을 켜지 못했습니다.', e.message));
    proc.on('exit', code => this.ended(proc, /No module named/.test(err)
      ? 'PC에 음성 인식 프로그램이 없습니다. PC에서 py -m pip install faster-whisper 를 한 번 실행해 주세요.'
      : 'PC에서 음성 인식이 멈췄습니다. 다시 시도해 주세요.', `exit ${code} ${err.trim().split('\n').pop()}`));
  }

  answer(proc, message) {
    if (message.download) this.log('speech: downloading the model');
    if (message.download || message.ready) { // 모델을 여는 시간은 받아쓰는 시간에 넣지 않는다
      proc.downloading = !!message.download;
      for (const job of this.jobs.values()) if (job.proc === proc) this.arm(job);
    }
    const job = this.jobs.get(message.id);
    if (!job) return;
    this.finish(job);
    if (typeof message.text === 'string') job.resolve(message.text);
    else { this.log(`speech: ${message.error}`); job.reject(new SpeechError('음성을 글자로 바꾸지 못했습니다. 다시 말해 주세요.', 500)); }
  }

  ended(proc, message, detail) {
    if (this.proc === proc) this.proc = null;
    const waiting = [...this.jobs.values()].filter(job => job.proc === proc);
    if (waiting.length) this.log(`speech: ${detail}`);
    for (const job of waiting) { this.finish(job); job.reject(new SpeechError(message, 503)); }
  }

  finish(job) { clearTimeout(job.timer); this.jobs.delete(job.id); this.rest(); }

  arm(job) {
    clearTimeout(job.timer);
    job.timer = setTimeout(() => {
      this.kill(job.proc);
      this.ended(job.proc, job.proc.downloading
        ? 'PC가 음성 인식 모델을 처음 내려받는 데 오래 걸려 멈췄습니다. 잠시 뒤 다시 시도해 주세요.'
        : 'PC가 바빠 음성을 제때 바꾸지 못했습니다. 다시 시도해 주세요.', 'timeout');
    }, job.proc.downloading ? this.timeoutMs * 10 : this.timeoutMs + job.extra);
  }

  transcribe(pcm) {
    this.warm();
    const { language, words } = this.config(), proc = this.proc;
    return new Promise((resolve, reject) => {
      const job = { id: this.nextId++, proc, resolve, reject, extra: pcm.length / (RATE * 2) * 2000 }; // 길게 말했거나 PC가 바쁘면 오래 걸린다
      this.jobs.set(job.id, job);
      this.arm(job);
      clearTimeout(this.idle);
      proc.stdin.write(JSON.stringify({ id: job.id, bytes: pcm.length, language, prompt: words }) + '\n');
      proc.stdin.write(pcm);
    });
  }

  // 할 일이 없으면 잠시 뒤 끈다
  rest() {
    clearTimeout(this.idle);
    if (this.jobs.size) return;
    this.idle = setTimeout(() => this.stop(), this.idleMs);
    this.idle.unref?.();
  }

  stop() {
    clearTimeout(this.idle);
    const proc = this.proc;
    this.proc = null;
    if (proc) proc.stdin.end(); // 일꾼은 입력이 닫히면 스스로 끝난다
  }
}

function readAudio(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BYTES) { chunks.length = 0; reject(new SpeechError('한 번에 2분까지 말할 수 있습니다.', 413)); return; }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
    req.on('close', () => reject(new SpeechError('전송이 끊겼습니다.')));
  });
}

// POST /api/speech/warm : 마이크를 누른 순간 미리 켠다.  POST /api/speech : 16kHz 모노 16비트 PCM → 글
function createSpeechApi(speech) {
  return async (req, res) => {
    if (req.url !== '/api/speech' && req.url !== '/api/speech/warm') return false;
    const send = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(body)); };
    if (req.method !== 'POST') { send(405, { ok: false, error: '지원하지 않는 요청입니다.' }); return true; }
    try {
      if (req.url.endsWith('/warm')) { speech.warm(); send(200, { ok: true }); return true; }
      const pcm = await readAudio(req);
      if (pcm.length % 2) throw new SpeechError('음성 형식이 올바르지 않습니다.');
      if (pcm.length < RATE * 2 * 0.3) throw new SpeechError('너무 짧습니다. 누른 뒤 말하고, 다 말하면 다시 눌러 주세요.');
      send(200, { ok: true, text: await speech.transcribe(pcm) });
    } catch (e) { send(e.status || 500, { ok: false, error: e instanceof SpeechError ? e.message : '음성을 글자로 바꾸지 못했습니다.' }); }
    return true;
  };
}

module.exports = { Speech, createSpeechApi };
