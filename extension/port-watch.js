'use strict';

// VS Code 창이 여러 개면 한 창만 원격 포트를 맡는다. 그 창이 닫히면 남은 창이 이어받게 포트가 비었는지 살핀다.
// 창 새로고침이나 확장 재시작으로 잠깐 빈 것을 가로채지 않도록 여러 번 이어서 비어 있을 때만 알린다.
const net = require('net');

function isPortFree(port) {
  return new Promise(resolve => {
    const socket = net.connect(port, '127.0.0.1');
    const done = free => { socket.destroy(); resolve(free); };
    socket.setTimeout(2000, () => done(false));
    socket.on('connect', () => done(false));
    socket.on('error', e => done(e.code === 'ECONNREFUSED'));
  });
}

function watchForFreePort(port, onFree, { every = 5000, needed = 3 } = {}) {
  let free = 0, stopped = false, timer = null;
  const check = async () => {
    free = await isPortFree(port) ? free + 1 : 0;
    if (stopped) return;
    if (free >= needed) { stopped = true; onFree(); return; }
    timer = setTimeout(check, every);
    timer.unref?.();
  };
  timer = setTimeout(check, every);
  timer.unref?.();
  return { stop() { stopped = true; clearTimeout(timer); } };
}

module.exports = { watchForFreePort };
