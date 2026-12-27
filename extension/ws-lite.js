'use strict';

// 의존 모듈 없이 쓰는 작은 WebSocket 서버 쪽 구현 (RFC 6455). 직접 조작에만 쓴다.
const { createHash } = require('crypto');
const { EventEmitter } = require('events');

const MAX_MESSAGE = 64 * 1024; // 브라우저가 보내는 것은 짧은 입력 명령뿐이다

class WebSocketLite extends EventEmitter {
  constructor(socket, head) {
    super();
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.parts = [];
    this.partsSize = 0;
    this.open = true;
    this.alive = true;
    socket.setNoDelay(true);
    socket.setTimeout(0);
    socket.on('data', chunk => this.receive(chunk));
    socket.on('end', () => this.finish());
    socket.on('error', () => this.finish());
    socket.on('close', () => this.finish());
    // 네트워크가 조용히 끊긴 연결을 찾아낸다
    this.timer = setInterval(() => {
      if (!this.alive) { this.finish(); return; }
      this.alive = false;
      this.frame(9, Buffer.alloc(0));
    }, 10000);
    this.timer.unref?.();
    if (head && head.length) setImmediate(() => this.receive(head));
  }

  receive(chunk) {
    if (!this.open) return;
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;
    while (this.open && this.buffer.length >= 2) {
      const b = this.buffer;
      const fin = (b[0] & 0x80) !== 0, op = b[0] & 0x0f, masked = (b[1] & 0x80) !== 0;
      let size = b[1] & 0x7f, at = 2;
      if ((b[0] & 0x70) || !masked) { this.close(1002); return; } // 브라우저는 반드시 가려서(mask) 보낸다
      if (size === 126) { if (b.length < 4) return; size = b.readUInt16BE(2); at = 4; }
      else if (size === 127) { this.close(1009); return; }
      if (op >= 8 && (size > 125 || !fin)) { this.close(1002); return; }
      if (op < 8 && (size + this.partsSize > MAX_MESSAGE || this.parts.length >= 1024)) { this.close(1009); return; }
      if (b.length < at + 4 + size) return;
      const mask = b.subarray(at, at + 4);
      const data = Buffer.from(b.subarray(at + 4, at + 4 + size));
      for (let i = 0; i < size; i++) data[i] ^= mask[i & 3];
      this.buffer = b.subarray(at + 4 + size);
      this.alive = true;
      if (op === 8) { this.close(1000); return; }
      if (op === 9) { this.frame(10, data); continue; }
      if (op === 10) continue;
      if (op > 2 || (op === 0) !== (this.parts.length > 0)) { this.close(1002); return; }
      this.parts.push(data);
      this.partsSize += size;
      if (fin) {
        const message = Buffer.concat(this.parts);
        this.parts = [];
        this.partsSize = 0;
        this.emit('message', message.toString('utf8'));
      }
    }
  }

  frame(op, data) {
    if (!this.open || this.socket.destroyed) return;
    let head;
    if (data.length < 126) head = Buffer.from([0x80 | op, data.length]);
    else if (data.length < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | op; head[1] = 126; head.writeUInt16BE(data.length, 2); }
    else { head = Buffer.alloc(10); head[0] = 0x80 | op; head[1] = 127; head.writeBigUInt64BE(BigInt(data.length), 2); }
    this.socket.cork();
    this.socket.write(head);
    this.socket.write(data);
    this.socket.uncork();
  }

  send(data) { this.frame(typeof data === 'string' ? 1 : 2, Buffer.from(data)); }

  close(code = 1000) {
    if (!this.open) return;
    const b = Buffer.alloc(2);
    b.writeUInt16BE(code, 0);
    this.frame(8, b);
    this.finish();
  }

  finish() {
    if (!this.open) return;
    this.open = false;
    clearInterval(this.timer);
    this.socket.end();
    setTimeout(() => this.socket.destroy(), 500).unref?.();
    this.emit('close');
  }
}

function accept(req, socket, head) {
  const key = req.headers['sec-websocket-key'];
  if (req.method !== 'GET' || String(req.headers.upgrade).toLowerCase() !== 'websocket' || req.headers['sec-websocket-version'] !== '13' || !/^[A-Za-z0-9+/]{22}==$/.test(key || '')) {
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    return null;
  }
  const token = createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${token}\r\n\r\n`);
  return new WebSocketLite(socket, head);
}

module.exports = { accept };
