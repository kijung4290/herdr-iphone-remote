// 가짜 Herdr 코어: 실제 규격(framed mode)대로 답한다. 진짜 Herdr와 터미널에는 닿지 않는다.
const { EventEmitter } = require('events');
const { HerdrLink, frame } = require('../herdr-link');
const { HerdrHost } = require('../herdr-host');

function fakeCore() {
  const core = { terminals: new Map(), calls: [], conns: new Set(), next: 1, fail: {}, chunk: 0 };
  core.record = (extra = {}) => { const address = 't' + core.next++; const r = { address, argv: [], cwd: 'C:/work', state: 'live', created_ms: 1.7e12, cols: 80, rows: 24, labels: {}, pid: 1000 + core.next, screen: 'exact', title: '', status: null, foreground: { name: 'powershell.exe', cwd: 'C:/work' }, ...extra }; core.terminals.set(address, r); return r; };
  core.event = (type, terminal, data) => { for (const c of core.conns) c.event(type, terminal, data); };
  core.start = () => {
    const p = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stdin: Object.assign(new EventEmitter(), { end() {} }), kill() { core.conns.delete(p); setImmediate(() => p.emit('exit')); } });
    let buf = Buffer.alloc(0), framed = false, channel = 1, events = 0;
    const emit = b => { if (!core.chunk) { p.stdout.emit('data', b); return; } for (let i = 0; i < b.length; i += core.chunk) p.stdout.emit('data', b.subarray(i, i + core.chunk)); };
    p.event = (type, terminal, data) => { if (events) emit(frame(events, 0, Buffer.from(JSON.stringify({ jsonrpc: '2.0', method: 'event', params: { type, terminal, data } }) + '\n'))); };
    p.credit = 0; p.streams = new Map(); p.frame = (c, k, b) => emit(frame(c, k, Buffer.from(b)));
    const handle = m => {
      core.calls.push([m.method, m.params]);
      const answer = result => emit(frame(0, 0, Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }))));
      const error = kind => emit(frame(0, 0, Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: m.id, error: { code: -32000, message: kind, data: { kind } } }))));
      if (core.fail[m.method]) { error(core.fail[m.method]); return; }
      const t = core.terminals.get(m.params?.terminal);
      if (m.params?.terminal && !t) { error('not_found'); return; }
      if (m.method === 'events.subscribe') { events = channel++; answer({ channel: events, seq: 1, terminals: [...core.terminals.values()] }); }
      else if (m.method === 'terminal.run') { const r = core.record({ cwd: m.params.cwd, labels: { ...m.params.labels } }); core.event('created', r.address, r); answer({ terminal: r }); }
      else if (m.method === 'terminal.kill') { core.terminals.delete(t.address); core.event('finished', t.address, { reason: 'killed' }); answer({}); }
      else if (m.method === 'terminal.attach') {
        const c = channel++; p.streams.set(t.address, c);
        // 답과 첫 화면을 한 덩어리로 보내 순서 문제를 드러낸다
        const paint = Buffer.from(core.paint?.(t) || '\x1b[32m초록 글\x1b[0m\r\n둘째 줄');
        emit(Buffer.concat([frame(0, 0, Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { channel: c, terminal: t, resize_notifications: true, automatic_input: true } }))), frame(c, 3, Buffer.from([t.cols, 0, t.rows, 0])), frame(c, 0, paint)]));
      } else answer({});
    };
    p.stdin.write = b => {
      b = Buffer.from(b);
      if (!framed) { framed = true; core.conns.add(p); emit(Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: 0, result: { framed: true, core: { id: 'fake' } } }) + '\n')); return; }
      buf = Buffer.concat([buf, b]);
      while (buf.length >= 9) { const size = buf.readUInt32LE(5); if (buf.length < 9 + size) return; const c = buf.readUInt32LE(0), kind = buf[4], body = buf.subarray(9, 9 + size); buf = buf.subarray(9 + size); if (c === 0) handle(JSON.parse(body.toString('utf8'))); else if (kind === 1) p.credit += body.readUInt32LE(0); else if (kind === 2) core.calls.push(['detach', c]); }
    };
    return p;
  };
  return core;
}

function fakeHost(core, options = {}) {
  const app = [];
  const host = new HerdrHost({ link: new HerdrLink({ start: core.start, retryMs: options.retryMs || 20 }), powershell: async () => 'OK', ...options,
    app: async (command, args) => {
      if (command === 'status') return (await host.shown) || {}; // PC에서 보고 있는 탭
      app.push([command, args]);
      const t = core.terminals.get(args?.terminal);
      if (command === 'terminal.keep') { t.labels = { ...t.labels, 'herdr.tab': 'tab-' + t.address, where: '공간 / 1' }; core.event('labels', t.address, { labels: t.labels }); }
      if (command === 'tab.rename') { const r = [...core.terminals.values()].find(x => x.labels['herdr.tab'] === args.id); r.labels = { ...r.labels, where: '공간 / ' + args.name }; core.event('labels', r.address, { labels: r.labels }); }
      return { ok: true };
    } });
  host.appCalls = app;
  host.start();
  return host;
}
module.exports = { fakeCore, fakeHost };
