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

// 로컬 포트가 열려 있어도 노트북에서 쓰는 HTTPS 경로가 사라질 수 있다.
// 인증된 주소의 상태만 확인한다. 다른 페이지로 이동하거나 쿠키·입력 내용은 보내지 않는다.
function checkRemoteHttps(url) {
  return new Promise(resolve => {
    const request = require('node:https').request(url + '/api/health', { method: 'HEAD', agent: false }, res => {
      res.resume();
      resolve(res.statusCode === 204 && res.headers['x-herdr-remote'] === '1' ? 'ok' : 'http-' + res.statusCode);
    });
    const timer = setTimeout(() => request.destroy(), 8000);
    timer.unref?.();
    request.on('close', () => { clearTimeout(timer); resolve('closed'); });
    request.on('error', error => resolve(error.code || 'network'));
    request.end();
  });
}

function watchRemoteRoute({ read, sync, log, probe = checkRemoteHttps, every = 45000, retry = 10000 }) {
  let timer, stopped = false, failures = 0;
  function schedule(delay) {
    if (stopped) return;
    timer = setTimeout(check, delay);
    timer.unref?.();
  }
  async function check() {
    const state = read();
    let result = 'no-state';
    if (state) {
      try { result = await probe(state.padUrl); } catch (_) { result = 'network'; }
    }
    if (stopped) return;
    if (result === 'ok') {
      if (failures) log('remote HTTPS: recovered');
      failures = 0;
    } else {
      failures++;
      if (failures <= 2 || failures % 10 === 0) log('remote HTTPS: ' + result + ' (' + failures + ')');
      // 첫 실패는 재확인만 하고, 계속 실패하면 동기화 간격을 늘린다.
      if (failures === 2 || (failures > 2 && failures % 5 === 0)) {
        try { await sync(); } catch (_) { log('remote HTTPS: sync failed'); }
      }
    }
    schedule(failures === 1 || failures === 2 ? retry : every);
  }
  schedule(every);
  return { stop() { stopped = true; clearTimeout(timer); } };
}

module.exports = { watchForFreePort, watchRemoteRoute, checkRemoteHttps };
