/* 화면 공통 도구: 시간 제한 있는 요청, 화면 꺼짐 방지, 새 버전 적용, 대화에 파일 붙이기, 알림에서 작업 열기.
   다른 스크립트보다 먼저 불러온다. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);

  // 통신이 바뀌는 순간(와이파이 ↔ LTE, 화면 잠금)에 요청이 매달리면 화면 갱신이 멈춘다. 정한 시간 안에 못 받으면 끊고 다음에 다시 한다.
  window.fetchT = async (url, ms, read, options = {}) => {
    const control = new AbortController();
    const timer = setTimeout(() => control.abort(), ms);
    try { return await read(await fetch(url, { ...options, signal: control.signal })); } finally { clearTimeout(timer); }
  };

  // 휴대폰 클립보드에 넣는다. 사파리는 누른 순간에 쓰기를 시작해야 허락하므로, 글을 받아 오는 중이면 나중에 채워 넣는다.
  window.copyText = async text => {
    if (typeof text !== 'string' && window.ClipboardItem && navigator.clipboard.write) {
      const blob = Promise.resolve(text).then(t => new Blob([t], { type: 'text/plain' }));
      blob.catch(() => {}); // 권한이 먼저 거절되면 브라우저가 이후의 응답 오류를 받지 않는다
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
    } else await navigator.clipboard.writeText(await text);
  };

  window.agoText = at => {
    const m = Math.floor((Date.now() - at) / 60000);
    if (m < 1) return '방금';
    if (m < 60) return m + '분 전';
    if (m < 1440) return Math.floor(m / 60) + '시간 전';
    return Math.floor(m / 1440) + '일 전';
  };

  // ---- 조작하거나 파일을 보내는 동안 휴대폰 화면이 꺼지지 않게 ----
  const reasons = new Set();
  let lock = null, asking = false;
  async function applyWakeLock() {
    if (!navigator.wakeLock || asking) return;
    if (!reasons.size || document.hidden) { if (lock) { const old = lock; lock = null; old.release().catch(() => {}); } return; }
    if (lock) return;
    asking = true;
    try {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => { lock = null; }); // 화면을 벗어나면 브라우저가 스스로 푼다
    } catch (_) {} // 저전력 모드 등에서는 거절될 수 있다
    asking = false;
    if (!reasons.size) applyWakeLock();
  }
  window.keepAwake = (reason, on) => { if (on) reasons.add(reason); else reasons.delete(reason); applyWakeLock(); };
  document.addEventListener('visibilitychange', applyWakeLock);

  // ---- 새 버전이 나오면 쓰고 있지 않을 때 스스로 새로고침 ----
  const store = (key, value) => { try { if (value === undefined) return sessionStorage.getItem(key); if (value === null) sessionStorage.removeItem(key); else sessionStorage.setItem(key, value); } catch (_) {} return null; };
  let lastTouch = Date.now();
  ['pointerdown', 'keydown', 'wheel', 'scroll'].forEach(type => document.addEventListener(type, () => { lastTouch = Date.now(); }, { capture: true, passive: true }));
  function idle() {
    const picked = window.getSelection && !window.getSelection().isCollapsed;
    // 사파리는 단추를 눌러도 입력창이 선택된 채 남는다. 글을 쓰려던 참일 수 있으니 더 오래 기다린다.
    const rest = document.activeElement === $('promptInput') ? 60000 : 5000;
    return !document.hidden && Date.now() - lastTouch > rest && !window.liveControlOpen && !window.transferBusy && !window.clipboardBusy && !window.voiceBusy && !picked &&
      !document.body.classList.contains('sheet-open') && !document.querySelector('dialog[open]') && !$('promptInput').value && !$('tfText').value &&
      !$('pane-send').classList.contains('on');
  }
  window.checkBuild = build => {
    if (!build || !window.PAGE_BUILD || build === window.PAGE_BUILD) return;
    if (store('remote.reloaded') === build || !idle()) return; // 같은 판으로 두 번 새로고침하지 않는다
    store('remote.reloaded', build);
    const tab = document.querySelector('#mainMenuTabs .menu-tab.on');
    store('remote.keep', JSON.stringify({ tab: tab ? tab.dataset.tab : null, mode: window.captureMode }));
    location.reload();
  };

  // ---- 대화에 사진·파일 붙이기: PC에 올리고 그 경로를 입력창에 넣는다 ----
  const ATTACH_MAX = 50 * 1024 * 1024;
  let attaching = false;
  // 입력창의 커서 자리에 글을 넣는다 (첨부 경로, 음성으로 말한 글)
  window.insertPrompt = path => {
    const input = $('promptInput');
    const at = document.activeElement === input ? input.selectionStart : input.value.length;
    const before = input.value.slice(0, at), after = input.value.slice(at);
    const text = (before && !/\s$/.test(before) ? ' ' : '') + path + ' ';
    input.value = before + text + after;
    input.setSelectionRange(at + text.length, at + text.length);
    syncSend();
  };
  window.attachFiles = async files => {
    files = Array.from(files);
    if (!files.length || attaching) return;
    const big = files.find(f => f.size > ATTACH_MAX);
    if (big) { showToast(big.name + ': 첨부는 하나에 50MB까지 됩니다. 옮기기 탭에서 보내 주세요.'); return; }
    attaching = true;
    window.transferBusy = true;
    keepAwake('attach', true);
    $('attachBtn').disabled = true;
    let done = 0;
    try {
      for (const file of files) {
        showToast('올리는 중 ' + (done + 1) + '/' + files.length);
        const res = await fetch('/api/files/attach?name=' + encodeURIComponent(file.name || '사진.jpg'), { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) throw new Error(data.error || '올리지 못했습니다.');
        insertPrompt(data.result.path);
        done++;
      }
      showToast(done + '개를 붙였습니다. 할 말을 적고 보내세요.');
    } catch (e) { showToast((done ? done + '개만 붙였습니다. ' : '') + (e.message || '올리지 못했습니다.')); }
    attaching = false;
    window.transferBusy = false;
    keepAwake('attach', false);
    $('attachBtn').disabled = false;
  };

  // ---- 알림을 누르면 그 작업의 채팅을 연다 ----
  function openFromNotice(url) {
    if (window.liveControlOpen && window.closeLiveControl) closeLiveControl();
    const task = /^\/?#task=(.+)$/.exec(url || '');
    if (!task) return;
    let id = '';
    try { id = decodeURIComponent(task[1]); } catch (_) { return; }
    AgentWorkspaceUI.openTask(id);
  }
  if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.open) openFromNotice(e.data.open); });

  document.addEventListener('DOMContentLoaded', () => {
    $('attachBtn').onclick = () => $('attachFile').click();
    $('attachFile').onchange = () => { const files = Array.from($('attachFile').files); $('attachFile').value = ''; attachFiles(files); };
    $('promptInput').addEventListener('paste', e => {
      const files = e.clipboardData ? Array.from(e.clipboardData.files) : [];
      if (!files.length || window.inputTarget !== 'term') return;
      e.preventDefault();
      attachFiles(files);
    });
    const keep = store('remote.keep');
    if (keep) { // 스스로 새로고침한 뒤에는 보던 탭으로 돌아간다
      store('remote.keep', null);
      try {
        const k = JSON.parse(keep);
        if (k.tab) setMenuTab(k.tab);
        if (k.mode !== 'text') { setScreenMode(k.mode); }
        showToast('새 버전으로 바꿨습니다.');
      } catch (_) {}
    }
    if (location.hash.startsWith('#task=')) { const hash = location.hash; history.replaceState(null, '', '/'); openFromNotice(hash); }
  });
})();
