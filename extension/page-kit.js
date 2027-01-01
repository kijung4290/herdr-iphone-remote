/* 화면 공통 도구: 시간 제한 있는 요청, 화면 꺼짐 방지, 새 버전 적용, 대화에 파일 붙이기, 알림에서 작업 열기.
   다른 스크립트보다 먼저 불러온다. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);

  // 통신이 바뀌는 순간(와이파이 ↔ LTE, 화면 잠금)에 요청이 매달리면 화면 갱신이 멈춘다. 정한 시간 안에 못 받으면 끊고 다음에 다시 한다.
  window.fetchT = async (url, ms, read, options = {}) => {
    const control = new AbortController();
    const abort = () => control.abort();
    const timer = setTimeout(abort, ms);
    if (options.signal?.aborted) abort();
    else options.signal?.addEventListener('abort', abort, { once: true });
    try { return await read(await fetch(url, { ...options, signal: control.signal })); }
    finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', abort);
    }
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
    return !document.hidden && Date.now() - lastTouch > rest && !window.liveControlOpen && !window.transferBusy && !attaching && !window.clipboardBusy && !window.voiceBusy && !window.sendingInput && !picked &&
      !parked.size && !$('customCmdInput').value &&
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

  // ---- 초안은 이 창의 메모리에만 둔다. 늦게 온 결과도 시작할 때의 보낼 곳을 따른다. ----
  const parked = new Map();
  let active = { id: '', name: '선택 전' };
  function currentDraft() {
    const input = $('promptInput');
    return { ...active, text: input.value, start: input.selectionStart, end: input.selectionEnd };
  }
  function readDraft(target) {
    return target.id === active.id ? currentDraft() : parked.get(target.id) || { ...target, text: '' };
  }
  function writeDraft(draft) {
    if (draft.id === active.id) {
      const input = $('promptInput');
      input.value = draft.text;
      input.setSelectionRange(draft.start ?? draft.text.length, draft.end ?? draft.text.length);
      syncSend();
    } else {
      if (draft.text) parked.set(draft.id, draft); else parked.delete(draft.id);
      updateDraftButton();
    }
  }
  function updateDraftButton() {
    const button = $('draftsBtn');
    button.hidden = !parked.size;
    button.textContent = '초안 ' + parked.size;
    if ($('draftDialog').open) {
      if (parked.size) drawDrafts(); else $('draftDialog').close();
    }
  }
  function selectDraft(id, name) {
    if (id === active.id) { active.name = name; return; }
    const old = currentDraft();
    if (old.text) parked.set(old.id, old);
    active = { id, name };
    const next = parked.get(id);
    parked.delete(id);
    writeDraft(next || { ...active, text: '' });
    updateDraftButton();
  }
  window.promptDrafts = {
    select: selectDraft,
    get active() { return active; },
    sent(target, text) {
      if (readDraft(target).text === text) writeDraft({ ...target, text: '' });
    }
  };
  function drawDrafts() {
    const dialog = $('draftDialog'), list = $('draftList');
    list.replaceChildren();
    for (const draft of parked.values()) {
      const row = document.createElement('section');
      const title = document.createElement('strong'), preview = document.createElement('p');
      title.textContent = draft.name || '선택 전';
      preview.textContent = draft.text;
      row.append(title, preview);
      function action(label, fn) {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = label; b.onclick = fn;
        row.append(b);
      }
      const pc = draft.id === null;
      if (pc || window.AgentWorkspaceUI?.hasTerminal(draft.id)) {
        action('이어서 쓰기', () => {
          dialog.close();
          if (pc) setTarget('pc'); else AgentWorkspaceUI.selectTerminal(draft.id);
        });
      }
      action('복사', async () => {
        try { await copyText(draft.text); $('draftFeedback').textContent = '이 기기에 복사했어요.'; }
        catch (_) { $('draftFeedback').textContent = '글을 길게 눌러 복사해 주세요.'; }
      });
      action('지우기', () => {
        if (confirm('이 초안을 지울까요?')) writeDraft({ ...draft, text: '' });
      });
      list.append(row);
    }
  }

  // ---- 대화에 사진·파일 붙이기: PC에 올리고 그 경로를 입력창에 넣는다 ----
  const ATTACH_MAX = 50 * 1024 * 1024;
  let attaching = false;
  // 입력창의 커서 자리에 글을 넣는다 (첨부 경로, 음성으로 말한 글)
  window.insertPrompt = (path, target = active, append = false) => {
    const input = $('promptInput');
    const draft = readDraft(target);
    const here = target.id === active.id;
    const at = !append && here && document.activeElement === input ? input.selectionStart : draft.text.length;
    const before = draft.text.slice(0, at), after = draft.text.slice(at);
    const text = (before && !/\s$/.test(before) ? ' ' : '') + path + (append ? '' : ' ');
    writeDraft({ ...draft, text: before + text + after, start: at + text.length, end: at + text.length });
    return here;
  };
  window.attachFiles = async (files, target = active) => {
    files = Array.from(files);
    if (!files.length || attaching) return;
    const big = files.find(f => f.size > ATTACH_MAX);
    if (big) { showToast(big.name + ': 첨부는 하나에 50MB까지 됩니다. 옮기기 탭에서 보내 주세요.'); return; }
    attaching = true;
    keepAwake('attach', true);
    $('attachBtn').disabled = true;
    syncSend();
    let done = 0;
    try {
      for (const file of files) {
        showToast('올리는 중 ' + (done + 1) + '/' + files.length);
        const data = await fetchT('/api/files/attach?name=' + encodeURIComponent(file.name || '사진.jpg'), 180000, async res => {
          const body = await res.json();
          if (!res.ok || !body.ok) throw new Error(body.error || '올리지 못했습니다.');
          return body;
        }, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
        insertPrompt(data.result.path, target);
        done++;
      }
      showToast(target.id === active.id ? done + '개를 붙였습니다. 할 말을 적고 보내세요.' : '처음 선택한 작업의 초안에 ' + done + '개를 붙였어요.');
    } catch (e) {
      const reason = e.name === 'AbortError' || e instanceof TypeError ? '첨부 응답이 없어요. 연결을 확인해 주세요.' : e.message;
      showToast((done ? done + '개만 붙였습니다. ' : '') + reason);
    } finally {
      attaching = false;
      keepAwake('attach', false);
      $('attachBtn').disabled = false;
      syncSend();
    }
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
    $('draftsBtn').onclick = () => {
      $('draftFeedback').textContent = '';
      drawDrafts();
      $('draftDialog').showModal();
    };
    $('draftClose').onclick = () => $('draftDialog').close();
    $('draftDialog').onclose = () => $('draftList').replaceChildren();
    let pickerTarget;
    $('attachBtn').onclick = () => { pickerTarget = active; $('attachFile').click(); };
    $('attachFile').onchange = () => {
      const files = Array.from($('attachFile').files);
      $('attachFile').value = '';
      attachFiles(files, pickerTarget);
      pickerTarget = undefined;
    };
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
