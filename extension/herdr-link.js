'use strict';

// Herdr 코어와의 연결. `hc connect`를 하나 띄워 두고 그 위로 요청, 변경 알림, 터미널 화면을 주고받는다.
// 형식: herdr-core schema/README.md (framed mode) — [채널 u32][종류 u8][길이 u32][내용], 모두 little endian
const { EventEmitter } = require('events');
const { StringDecoder } = require('string_decoder');
const { spawn } = require('child_process');
const path = require('path');

const DATA = 0, CREDIT = 1, CLOSE = 2, RESIZE = 3;
const HEADER = 9;
const MAX_HELLO = 64 * 1024, MAX_FRAME = 16 * 1024 * 1024;

function frame(channel, kind, payload) {
  const head = Buffer.alloc(HEADER);
  head.writeUInt32LE(channel, 0);
  head[4] = kind;
  head.writeUInt32LE(payload.length, 5);
  return Buffer.concat([head, payload]);
}

function u32(n) { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; }

// 이 서버가 Herdr 터미널 안에서 시작됐더라도 그 터미널의 하위 작업으로 취급되지 않게 표시를 지운다
function cleanEnv(env = process.env) {
  const out = { ...env };
  for (const key of ['HC_TERMINAL_ID', 'HC_TERMINAL_SOCKET', 'HC_SCOPE']) delete out[key];
  return out;
}

function startConnect() {
  return spawn(process.env.REMOTE_HC || path.join(process.env.LOCALAPPDATA || '', 'Programs', 'herdr-core', 'hc.exe'), ['connect'], { windowsHide: true, env: cleanEnv() });
}

class HerdrLink extends EventEmitter {
  constructor({ start = startConnect, retryMs = 1000, helloMs = 10000 } = {}) {
    super();
    this.start = start;
    this.retryMs = retryMs;
    this.helloMs = helloMs;
    this.fails = 0;
    this.reset();
  }

  reset() {
    this.proc = null;
    this.ready = false;
    this.buffer = Buffer.alloc(0);
    this.calls = new Map();
    this.channels = new Map();
    this.nextId = 1;
  }

  open() {
    if (this.closed || this.proc) return;
    clearTimeout(this.timer);
    let proc;
    try { proc = this.start(); } catch (e) { this.lost(null, e); return; }
    this.proc = proc;
    this.helloTimer = setTimeout(() => this.reconnect(proc), this.helloMs);
    this.helloTimer.unref?.();
    proc.stdin.on('error', () => this.reconnect(proc));
    proc.stdout.on('error', () => this.reconnect(proc));
    proc.stdout.on('end', () => this.reconnect(proc));
    proc.stdout.on('data', chunk => { if (this.proc === proc) this.receive(chunk); });
    proc.stderr?.on('data', () => {});
    proc.on('error', e => this.reconnect(proc, e));
    proc.on('exit', () => this.lost(proc));
    try { proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'hello', params: { framed: true } }) + '\n'); }
    catch (e) { this.reconnect(proc, e); }
  }

  // 늦게 도착한 이전 연결의 오류가 새 연결을 닫지 않게 한다. 입력은 다시 보내지 않는다.
  reconnect(proc, error) {
    if (!proc || proc !== this.proc) return;
    this.lost(proc, error);
    try { proc.kill(); } catch (_) {}
  }

  // 코어가 업데이트되거나 꺼지면 끊긴다. 하던 요청은 실패로 끝내고 잠시 뒤 다시 잇는다.
  lost(proc, error) {
    if (proc !== this.proc) return;
    clearTimeout(this.helloTimer);
    const { calls, channels } = this, was = this.ready;
    this.reset();
    for (const call of calls.values()) { clearTimeout(call.timer); call.fail(Object.assign(new Error('Herdr와 연결이 끊겼습니다.'), { kind: 'down' })); }
    for (const c of channels.values()) c.onClose?.({ reason: 'down' });
    if (was) this.emit('down', error);
    if (this.closed) return;
    this.timer = setTimeout(() => this.open(), Math.min(15000, this.retryMs * 2 ** Math.min(4, this.fails++)));
    this.timer.unref?.();
  }

  close() {
    this.closed = true;
    clearTimeout(this.timer);
    const proc = this.proc;
    this.lost(proc);
    try { proc?.stdin.end(); proc?.kill(); } catch (_) {}
  }

  receive(chunk) {
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;
    if (!this.ready) { // 인사에 대한 답만 한 줄 JSON이고, 그 뒤부터 묶음 형식이다
      const end = this.buffer.indexOf(10);
      if (end > MAX_HELLO || (end < 0 && this.buffer.length > MAX_HELLO)) return this.reconnect(this.proc);
      if (end < 0) return;
      let hello;
      try { hello = JSON.parse(this.buffer.subarray(0, end).toString('utf8')); } catch (_) {}
      this.buffer = this.buffer.subarray(end + 1);
      if (!hello?.result?.framed) return this.reconnect(this.proc);
      clearTimeout(this.helloTimer);
      this.ready = true;
      this.emit('up', hello.result);
    }
    while (this.buffer.length >= HEADER) {
      const channel = this.buffer.readUInt32LE(0), kind = this.buffer[4], size = this.buffer.readUInt32LE(5);
      if (size > MAX_FRAME) return this.reconnect(this.proc);
      if (this.buffer.length < HEADER + size) return;
      const payload = this.buffer.subarray(HEADER, HEADER + size);
      this.buffer = this.buffer.subarray(HEADER + size);
      if (channel === 0) { if (kind === DATA) this.reply(payload); continue; }
      const c = this.channels.get(channel);
      if (kind === DATA) {
        c?.onData(payload);
        this.write(channel, CREDIT, u32(payload.length)); // 다 읽었다고 알려야 다음 것이 온다
      } else if (kind === RESIZE && payload.length >= 4) c?.onResize?.(payload.readUInt16LE(0), payload.readUInt16LE(2));
      else if (kind === CLOSE) {
        this.channels.delete(channel);
        let why = {};
        try { why = JSON.parse(payload.toString('utf8') || '{}'); } catch (_) {}
        c?.onClose?.(why);
      }
    }
  }

  reply(payload) {
    let m;
    try { m = JSON.parse(payload.toString('utf8')); } catch (_) { return this.reconnect(this.proc); }
    if (!m || typeof m !== 'object') return this.reconnect(this.proc);
    const call = this.calls.get(m.id);
    if (!call) return;
    this.calls.delete(m.id);
    clearTimeout(call.timer);
    if (m.error) call.fail(Object.assign(new Error(m.error.message || 'Herdr 오류'), { kind: m.error.data?.kind || '' }));
    else {
      try { call.done(m.result); }
      catch (e) { call.fail(e); this.reconnect(this.proc, e); }
    }
  }

  write(channel, kind, payload) {
    if (!this.proc || !this.ready) return;
    try { this.proc.stdin.write(frame(channel, kind, payload)); }
    catch (e) { this.reconnect(this.proc, e); }
  }

  // onReply는 답을 읽는 그 자리에서 바로 부른다. 화면 채널은 답 바로 뒤에 내용이 이어서 와서, 나중에 등록하면 첫 화면을 놓친다.
  call(method, params = {}, { timeout = 15000, onReply } = {}) {
    return new Promise((resolve, reject) => {
      if (!this.ready) { reject(Object.assign(new Error('Herdr에 연결하지 못했습니다. PC에서 Herdr가 켜져 있는지 확인해 주세요.'), { kind: 'down' })); return; }
      const id = this.nextId++;
      const proc = this.proc;
      const payload = Buffer.from(JSON.stringify({ jsonrpc: '2.0', id, method, params }), 'utf8');
      const timer = setTimeout(() => {
        this.calls.delete(id);
        reject(Object.assign(new Error('Herdr가 제때 응답하지 않았습니다.'), { kind: 'timeout' }));
        this.reconnect(proc);
      }, timeout);
      this.calls.set(id, { timer, fail: reject, done: result => { onReply?.(result); resolve(result); } });
      this.write(0, DATA, payload);
    });
  }

  // 터미널이 생기고 바뀌고 끝나는 것을 계속 받는다. 처음에 지금 목록을 준다.
  async subscribe(onSnapshot, onEvent) {
    const proc = this.proc;
    const decoder = new StringDecoder('utf8');
    let rest = '';
    const take = text => {
      let m;
      try { m = JSON.parse(text); } catch (_) { return false; }
      if (m?.method === 'event' && m.params) onEvent(m.params);
      else if (m?.method === 'missed' && Array.isArray(m.params?.terminals)) onSnapshot(m.params.terminals);
      return true;
    };
    await this.call('events.subscribe', {}, { onReply: r => {
      if (!Number.isInteger(r?.channel) || r.channel <= 0 || !Array.isArray(r.terminals)) throw new Error('Herdr 목록을 받지 못했습니다.');
      this.channels.set(r.channel, { onClose: () => this.reconnect(proc), onData: chunk => {
        const lines = (rest + decoder.write(chunk)).split('\n');
        rest = lines.pop();
        for (const line of lines) if (line && !take(line)) return this.reconnect(proc);
        if (rest && take(rest)) rest = ''; // 줄바꿈 없이 한 묶음에 하나씩 오는 경우도 받아들인다
        if (rest.length > MAX_FRAME) this.reconnect(proc);
      } });
      onSnapshot(r.terminals);
      this.fails = 0;
    } }).catch(e => { this.reconnect(proc, e); throw e; });
  }

  // 보기 전용으로 화면을 받는다. PC 화면의 크기나 스크롤을 건드리지 않는다.
  async observe(terminal, { cols, rows, history }, handlers) {
    const decoder = new StringDecoder('utf8');
    const channels = this.channels;
    let channel = 0;
    await this.call('terminal.attach', { terminal, cols, rows, history, observe: true, resize_notifications: true }, { onReply: r => {
      if (!Number.isInteger(r?.channel) || r.channel <= 0) throw new Error('Herdr 화면을 연결하지 못했습니다.');
      channel = r.channel;
      this.channels.set(channel, { onData: chunk => handlers.onData(decoder.write(chunk)), onResize: handlers.onResize, onClose: handlers.onClose });
    } });
    return () => { if (this.channels !== channels || !channels.delete(channel)) return; this.write(channel, CLOSE, Buffer.alloc(0)); };
  }
}

module.exports = { HerdrLink, cleanEnv, frame };
