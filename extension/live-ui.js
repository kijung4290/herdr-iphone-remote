/* 직접 조작 화면: 실시간 화면, 터치·마우스·키보드 전달 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  // 빈 칸에서도 지우기 키를 알아채려고 넣어 두는, 보이지 않는 글자. 빈칸 종류를 쓰면 아이폰이 '빈칸 두 번 = 마침표'로 바꿀 수 있다.
  const MARK = '\u200b', MARKS = MARK + MARK;
  const isMac = /Mac/.test(navigator.platform) && !navigator.maxTouchPoints;
  const coarse = window.matchMedia('(pointer: coarse)').matches;

  const root = document.createElement('div');
  root.id = 'live';
  root.hidden = true;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'PC 직접 조작');
  root.innerHTML = '<div id="liveStage" tabindex="0"><canvas id="liveCanvas"></canvas><div id="liveDotCursor" hidden></div><div id="liveRing"></div><div id="liveNotice" role="status"></div></div>' +
    '<div id="liveBarred" role="alert" hidden></div>' +
    '<div id="liveLayer"><div id="liveFloat"><div id="liveTools" class="float-box">' +
    '<div id="liveHead"><button id="liveMove" class="float-grip" aria-label="조작창 이동" title="끌어서 이동 · 누르면 위아래 전환"></button><span>끌어서 이동</span><button id="liveHide">접기</button></div>' +
    '<button id="liveReveal" class="float-reveal" aria-label="직접 조작창 보이기"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>' +
    '<div id="liveTypeRow"><textarea rows="1" id="liveKeys" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="PC에 입력"></textarea><button type="button" id="liveTypeDone">완료</button></div>' +
    '<div class="live-bar" id="liveKeyBar" hidden></div><div class="live-bar" id="liveMainBar"></div></div></div></div>';
  document.body.appendChild(root);
  const stage = $('liveStage'), canvas = $('liveCanvas'), ctx = canvas.getContext('2d', { alpha: false }), dot = $('liveDotCursor'), keysBox = $('liveKeys');

  let ws = null, opened = false, retry = 0, retryTimer = null, beat = null, painting = Promise.resolve();
  let handedOff = false;
  let pad = false;
  try { pad = localStorage.getItem('live_pad') === '1'; } catch (_) {}
  let screen = 0, screens = 1;
  let view = { zoom: 1, x: 0, y: 0 };
  let cursor = { x: 0, y: 0 };
  let focus = null; // 마지막으로 누른 자리(PC 픽셀). 글자를 치는 동안 이곳이 보이게 한다.
  let placed = false; // 패드 방식에서 커서를 끌어다 맞춰 둔 상태. 누르면 풀린다.
  let seen = cursor, held = 0; // PC가 알려 준 커서 자리, 누른 자리를 먼저 보여 주는 동안의 끝 시각
  let grip = { x: 0, y: 0 }; // 커서를 잡고 밀 때 손가락과 커서 사이의 간격
  let noticeTimer = null, locked = false;

  function send(message) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(message)); }
  function notice(text, ms) {
    clearTimeout(noticeTimer);
    helping = false;
    $('liveNotice').textContent = text;
    $('liveNotice').hidden = !text;
    if (text && ms) noticeTimer = setTimeout(() => notice(locked ? LOCKED : ''), ms);
  }
  const LOCKED = 'PC가 잠겨 있거나 관리자 확인 창이 떠 있습니다. Windows가 보호하는 화면이라 PC에서 직접 풀어야 합니다.';

  // ---------- 연결 ----------
  function connect() {
    clearTimeout(retryTimer);
    if (!opened || ws || handedOff || document.hidden) return;
    notice('PC 화면에 연결하는 중…');
    const socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/live');
    ws = socket;
    socket.binaryType = 'arraybuffer';
    let lastReply = Date.now();
    // 와이파이와 셀룰러 사이에서 닫힘 알림이 오지 않는 연결도 정리한다.
    beat = setInterval(() => {
      if (ws !== socket) return;
      if (Date.now() - lastReply > 12000) {
        lost();
        socket.close();
        return;
      }
      send(['h']);
    }, 1000);
    socket.onopen = () => {
      if (ws !== socket) return;
      lastReply = Date.now();
      send(['s', screen]);
    };
    socket.onmessage = e => {
      if (ws !== socket) return;
      lastReply = Date.now();
      const bytes = new Uint8Array(e.data);
      if (bytes[0] === 2) status(JSON.parse(new TextDecoder().decode(bytes.subarray(1))));
      else if (bytes[0] === 1) painting = painting.then(() => paint(e.data, socket)).catch(() => {}).then(() => { if (ws === socket) send(['a']); });
    };
    socket.onclose = e => lost(e.code);
    function lost(code) {
      if (ws !== socket) return;
      ws = null;
      clearInterval(beat);
      forget();
      if (!opened) return;
      if (code === 4001) { handedOff = true; notice('다른 기기에서 직접 조작을 시작해 연결을 넘겼습니다. 다시 하려면 나갔다가 들어오세요.'); return; }
      retry++;
      if (retry > 18) { notice('PC와 Tailscale 상태를 확인한 뒤 직접 조작에 다시 들어와 주세요.'); return; }
      notice(retry > 6 ? 'PC가 응답하지 않아요. 10초 뒤 다시 연결합니다.' : '연결이 끊겨 다시 잇는 중…');
      retryTimer = setTimeout(connect, retry > 6 ? 10000 : Math.min(5000, 400 * retry * retry));
    }
  }
  function disconnect() {
    clearTimeout(retryTimer);
    clearInterval(beat);
    if (ws) { const old = ws; send(['x']); ws = null; old.close(); }
    forget();
  }

  function status(m) {
    if (m.screens) {
      screens = m.screens;
      screen = m.screen;
      $('liveScreen').hidden = screens < 2;
      $('liveScreen').textContent = '모니터 ' + (screen + 1);
    }
    if (m.locked !== undefined) { locked = m.locked; notice(locked ? LOCKED : ''); }
    if (m.barred !== undefined) showBarred(m.barred, m.waiting);
    if (m.barred || m.blocked) { held = 0; cursor = seen; layout(); } // 실제로는 커서가 안 움직였다
    if (m.blocked) clickAsAdmin();
  }

  function showBarred(by, waiting) {
    const box = $('liveBarred');
    box.hidden = !by;
    const bank = /^TEWeb/i.test(by || '');
    box.textContent = !by ? '' : waiting
      ? 'PC가 바빠 입력을 준비하고 있습니다. 누른 것은 잠시 뒤 들어갑니다.' : bank
      ? '은행 보안 프로그램(' + by + ')이 PC의 마우스와 키보드 입력을 막고 있습니다. 채팅으로 보내는 글은 지금도 됩니다.'
      : by === 'Idle' || by === '?' ? 'PC 맨 앞에 열린 창이 없어 입력이 막혔습니다.' : 'PC가 마우스와 키보드 입력을 받지 않고 있습니다 (맨 앞 창: ' + by + ').';
    if (by && !waiting) {
      const b = document.createElement('button');
      b.type = 'button';
      b.id = 'liveUnlock';
      const label = bank ? '보안 프로그램 종료하고 풀기' : '입력 풀기';
      b.textContent = label;
      b.onclick = async () => {
        b.disabled = true;
        b.textContent = '푸는 중…';
        const message = await unlockClick();
        notice(message, 5000);
        b.disabled = false;
        b.textContent = label;
      };
      box.append(b);
    }
    layout();
  }

  // 관리자 권한 창이나 보안 프로그램이 앞에 있어 PC가 누르기를 무시했다. 기본 화면과 같은 관리자 도우미로 다시 누른다.
  let lastClick = null;
  async function clickAsAdmin() {
    const c = lastClick;
    if (!c || Date.now() - c.at > 2000) { if (!$('liveNotice').textContent.includes('막')) notice('관리자 권한 창이나 보안 프로그램이 입력을 막고 있습니다. 누르기만 됩니다.', 4000); return; }
    lastClick = null;
    try {
      const res = await fetch('/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'mouseClick', mode: 'mon' + (screen + 1), relX: c.x, relY: c.y, clickType: c.button === 1 ? 'right' : 'left' }) });
      const data = await res.json();
      notice(data.ok && data.result && data.result.clicked ? '막는 창이 있어 관리자 도우미로 눌렀습니다.' : '관리자 도우미로도 누르지 못했습니다.', 4000);
    } catch (_) { notice('PC에 연결하지 못했습니다.', 4000); }
  }

  async function paint(data, socket) {
    const v = new DataView(data);
    const w = v.getUint16(1, true), h = v.getUint16(3, true);
    const count = v.getUint8(9);
    let at = 10;
    const parts = [];
    for (let i = 0; i < count; i++) {
      const x = v.getUint16(at, true), y = v.getUint16(at + 2, true), size = v.getUint32(at + 8, true);
      parts.push(createImageBitmap(new Blob([new Uint8Array(data, at + 12, size)], { type: 'image/jpeg' })).then(image => ({ x, y, image })));
      at += 12 + size;
    }
    const images = await Promise.all(parts);
    if (ws !== socket) { images.forEach(p => p.image.close()); return; }
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; startView = true; }
    images.forEach(p => { ctx.drawImage(p.image, p.x, p.y); p.image.close(); });
    seen = { x: v.getInt16(5, true), y: v.getInt16(7, true) };
    if (performance.now() > held) cursor = seen;
    if (startView) { startView = false; firstView(); }
    if (count) retry = 0; // 화면이 실제로 와야 연결된 것이다
    if (count && !locked && $('liveNotice').textContent.includes('연결')) notice('');
    layout();
  }

  // ---------- 화면 배치 ----------
  let startView = true;
  // 휴대폰을 세워 들면 모니터 전체가 손톱만 해지므로, 처음부터 커서 둘레를 확대해 보여 준다
  function firstView() {
    const tall = stage.clientHeight / (canvas.height * fit());
    view = { zoom: coarse && tall > 1.6 ? Math.min(2.4, tall) : 1, x: 0, y: 0 };
    focus = null;
    placed = false;
    held = 0;
    cursor = seen;
    const scale = fit() * view.zoom, inside = cursor.x >= 0 && cursor.x < canvas.width && cursor.y >= 0 && cursor.y < canvas.height;
    const at = inside ? cursor : { x: canvas.width / 2, y: canvas.height / 2 };
    view.x = stage.clientWidth / 2 - at.x * scale;
    view.y = stage.clientHeight / 2 - at.y * scale;
  }
  let typingAt = null; // 키보드가 막 올라왔을 때만 잠깐 쓴다 (그 뒤에는 손으로 밀 수 있어야 한다)
  function showTypingSpot() { typingAt = placed ? cursor : focus; layout(); typingAt = null; }
  function fit() { return canvas.width ? Math.min(stage.clientWidth / canvas.width, stage.clientHeight / canvas.height) : 1; }
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  function layout() {
    const scale = fit() * view.zoom, w = canvas.width * scale, h = canvas.height * scale;
    const sw = stage.clientWidth, sh = stage.clientHeight;
    if (typingAt && view.zoom > 1 && !gesture.pinching) { // 글자를 치는 자리가 키보드에 가리지 않게
      const cx = view.x + typingAt.x * scale, cy = view.y + typingAt.y * scale, mx = sw * 0.22, my = sh * 0.22;
      view.x += Math.max(0, mx - cx) - Math.max(0, cx - (sw - mx));
      view.y += Math.max(0, my - cy) - Math.max(0, cy - (sh - my));
    }
    view.x = w <= sw ? (sw - w) / 2 : clamp(view.x, sw - w, 0);
    view.y = h <= sh ? (sh - h) / 2 : clamp(view.y, sh - h, 0);
    canvas.style.transform = 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + scale + ')';
    dot.hidden = cursor.x < 0 || cursor.y < 0 || cursor.x >= canvas.width || cursor.y >= canvas.height;
    dot.style.transform = 'translate(' + (view.x + cursor.x * scale) + 'px,' + (view.y + cursor.y * scale) + 'px)';
  }
  function toScreen(clientX, clientY) {
    const r = stage.getBoundingClientRect(), scale = fit() * view.zoom;
    return [clamp((clientX - r.left - view.x) / (canvas.width * scale), 0, 1), clamp((clientY - r.top - view.y) / (canvas.height * scale), 0, 1)];
  }
  function moveTo(e) { const p = toScreen(e.clientX, e.clientY); send(['m', p[0], p[1]]); showCursor(p); }
  // PC가 답하기를 기다리지 않고 커서를 먼저 그린다. 잠깐 동안 도착하는 옛 자리는 무시한다.
  function showCursor(p) { cursor = { x: p[0] * canvas.width, y: p[1] * canvas.height }; held = performance.now() + 300; layout(); }
  function cursorSpot() { const r = stage.getBoundingClientRect(), scale = fit() * view.zoom; return { x: r.left + view.x + cursor.x * scale, y: r.top + view.y + cursor.y * scale }; }
  // 손가락 자리(잡고 있으면 그 간격만큼 뗀 자리)로 커서를 옮긴다. 손가락이 움직인 만큼 커서도 화면에서 똑같이 움직인다.
  function follow(x, y) { moveTo({ clientX: x + grip.x, clientY: y + grip.y }); }

  // 아이폰 키보드가 올라오면 보이는 만큼만 쓴다
  function resize() {
    if (!opened) return;
    const vv = window.visualViewport;
    // PC 화면의 두 손가락 확대는 캔버스만 바꾼다. 브라우저 배율만 별도로 보정한다.
    const scale = fitControlLayer($('liveLayer'), vv);
    root.classList.toggle('short', (vv ? vv.height * scale : window.innerHeight) < 310);
    liveFloat.style.setProperty('--warning-h', $('liveBarred').offsetHeight * scale + 'px');
    if (vv) { root.style.height = vv.height + 'px'; root.style.transform = 'translateY(' + vv.offsetTop + 'px)'; }
    if (root.classList.contains('typing')) showTypingSpot(); else layout();
  }
  if (window.visualViewport) { visualViewport.addEventListener('resize', resize); visualViewport.addEventListener('scroll', resize); }
  window.addEventListener('resize', resize);

  // 화면에서 고른 보조 키는 한 조작에만 더한다. 실물 키가 눌려 있으면 먼저 떼지 않는다.
  const mods = new Set(), down = new Map(), heldKeys = new Map();
  const modName = code => /^(Shift|Control|Alt|Meta)(Left|Right)$/.exec(code)?.[1];
  const heldMod = code => Array.from(heldKeys.keys()).some(k => modName(k) === modName(code));
  function showMods() {
    root.querySelectorAll('[data-mod]').forEach(b => {
      const on = mods.has(b.dataset.mod) || heldMod(b.dataset.mod);
      b.setAttribute('aria-pressed', String(on));
    });
    root.classList.toggle('has-mod', mods.size > 0);
  }
  function toggleMod(code) {
    if (document.activeElement === keysBox) { flush(); resetKeys(); }
    if (mods.has(code)) mods.delete(code); else mods.add(code);
    showMods();
  }
  function pressKey(code) {
    const count = heldKeys.get(code) || 0;
    if (!count) send(['k', code, 1]);
    heldKeys.set(code, count + 1);
    if (modName(code)) showMods();
  }
  function liftKey(code) {
    const count = heldKeys.get(code);
    if (!count) return;
    if (count > 1) heldKeys.set(code, count - 1);
    else { heldKeys.delete(code); send(['k', code, 0]); }
    if (modName(code)) showMods();
  }
  function takeMods(extra = []) {
    const used = [];
    for (const code of [...mods, ...extra]) {
      if (!heldMod(code)) { pressKey(code); used.push(code); }
    }
    if (mods.size) { mods.clear(); showMods(); }
    return used.reverse();
  }
  function withMods(run, extra) {
    const used = takeMods(extra);
    try { run(); } finally { used.forEach(liftKey); }
  }
  function tap(code, extra) { withMods(() => { pressKey(code); liftKey(code); }, extra); }
  function combo(codes) { codes.forEach(pressKey); codes.slice().reverse().forEach(liftKey); }
  // button: 0 왼쪽, 1 오른쪽, 2 가운데
  function click(button, times) {
    const at = placed || !focus ? cursor : focus;
    lastClick = { x: clamp(at.x / canvas.width, 0, 1), y: clamp(at.y / canvas.height, 0, 1), button, at: Date.now() };
    withMods(() => { for (let i = 0; i < (times || 1); i++) { send(['b', button, 1]); send(['b', button, 0]); } });
  }

  // ---------- 터치 ----------
  const TAP_SLOP = 11; // 이만큼은 흔들려도 누른 것으로 본다
  const touches = new Map();
  const gesture = { kind: 'done', pinching: false, start: 0, timer: null, held: false, second: false, base: null, last: null };
  let lastTap = null, wheelX = 0, wheelY = 0;
  function center() { const p = Array.from(touches.values()); return { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2, d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) }; }
  function dropHeld() { dot.className = ''; if ($('liveRing').classList.contains('hold')) $('liveRing').className = ''; if (gesture.held) { send(['b', 0, 0]); gesture.mods.forEach(liftKey); gesture.held = false; } }
  function pointAt(x, y) { const p = toScreen(x, y); send(['m', p[0], p[1]]); focus = { x: p[0] * canvas.width, y: p[1] * canvas.height }; placed = false; showCursor(p); }
  // 만진 자리로 커서를 옮긴다. 끌어서 맞춰 둔 커서를 누른 것이면 그대로 두고 false를 돌려준다.
  const NEAR = 32;
  function aim(x, y) {
    const c = cursorSpot();
    if (placed && Math.hypot(x - c.x, y - c.y) <= NEAR) { grip = { x: c.x - x, y: c.y - y }; return false; }
    grip = { x: 0, y: 0 };
    pointAt(x, y);
    return true;
  }
  // 커서를 옮기거나 끌다가 확대한 화면의 끝에 닿으면 화면을 밀어 준다. 처음부터 끝에 있던 것은 그쪽으로 더 갈 때만 센다.
  const EDGE = 40;
  let edgeTimer = null;
  function edgePan() {
    const sliding = gesture.kind === 'drag' || (pad && gesture.kind === 'move'), t = touches.values().next().value;
    if (!sliding || !t || touches.size !== 1) { clearInterval(edgeTimer); edgeTimer = null; return; }
    const r = stage.getBoundingClientRect(), push = (near, went) => near < EDGE && went > 12 ? Math.min(12, (EDGE - near) / 3) : 0;
    const x = view.x, y = view.y;
    view.x += push(t.x - r.left, gesture.sx - t.x) - push(r.right - t.x, t.x - gesture.sx);
    view.y += push(t.y - r.top, gesture.sy - t.y) - push(r.bottom - t.y, t.y - gesture.sy);
    layout();
    if (Math.abs(view.x - x) > 0.5 || Math.abs(view.y - y) > 0.5) follow(t.x, t.y);
  }
  function slide(x, y) { follow(x, y); if (!edgeTimer) edgeTimer = setInterval(edgePan, 30); }
  function ring(x, y, hold) {
    const r = $('liveRing'), b = stage.getBoundingClientRect();
    r.className = '';
    void r.offsetWidth; // 같은 자리를 또 눌러도 표시가 다시 나오게
    r.style.left = (x - b.left) + 'px'; r.style.top = (y - b.top) + 'px';
    const mid = x - b.left; r.style.setProperty('--shift', (clamp(mid, 112, Math.max(112, b.width - 112)) - mid) / 1.35 + 'px'); // 설명이 화면 옆으로 잘리지 않게
    r.className = hold ? 'hold' + (y - b.top < 90 ? ' low' : '') : 'tap';
  }
  function scrollBy(dx, dy) {
    // 화면에 보이는 크기에 맞춰, 손가락이 간 만큼 PC 화면의 글도 비슷하게 따라오게 한다
    const k = clamp(1.3 / (fit() * view.zoom), 2, 7);
    wheelX -= dx * k; wheelY += dy * k;
    const x = Math.trunc(wheelX / 20) * 20, y = Math.trunc(wheelY / 20) * 20;
    if (x || y) { send(['w', x, y]); wheelX -= x; wheelY -= y; }
  }
  // 확대한 화면은 먼저 움직이고, 끝에 닿아 못 움직인 만큼만 PC를 스크롤한다
  function panOrScroll(dx, dy) {
    const x = view.x, y = view.y;
    view.x += dx; view.y += dy;
    layout();
    const leftY = dy - (view.y - y);
    if (Math.abs(leftY) > 0.5) {
      if (!gesture.aimed) { gesture.aimed = true; pointAt(gesture.sx, gesture.sy); } // 손가락 아래 창이 스크롤되게
      scrollBy(0, leftY);
    }
  }

  // kind: '' 아직 모름 → 'move' 밀기 | 'hold' 길게 누름 | 'drag' 잡고 끌기 | 'two' 두 손가락 | 'done'
  function touchDown(e) {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    clearTimeout(gesture.timer);
    if (touches.size === 1) {
      flush(); // 치던 글자를 먼저 넣고 자리를 옮긴다
      Object.assign(gesture, { kind: '', start: Date.now(), pinching: false, aimed: false, sx: e.clientX, sy: e.clientY });
      gesture.second = !!lastTap && Date.now() - lastTap.at < 350 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 36;
      wheelX = wheelY = 0;
      gesture.timer = setTimeout(() => { if (gesture.kind === '' && touches.size === 1) { gesture.kind = 'hold'; ring(e.clientX, e.clientY, true); } }, 350);
    } else if (touches.size === 2) {
      dropHeld();
      gesture.kind = 'two';
      gesture.scrolling = false;
      gesture.base = Object.assign(center(), { zoom: view.zoom, vx: view.x, vy: view.y });
      gesture.last = gesture.base;
    }
  }

  function startDrag() {
    gesture.kind = 'drag';
    aim(gesture.sx, gesture.sy);
    $('liveRing').className = '';
    dot.className = 'grab';
    gesture.held = true;
    gesture.mods = takeMods();
    send(['b', 0, 1]);
  }

  function touchMove(e) {
    const t = touches.get(e.pointerId);
    if (!t) return;
    const dx = e.clientX - t.x, dy = e.clientY - t.y;
    t.x = e.clientX; t.y = e.clientY;
    if (gesture.kind === 'two') { if (touches.size === 2) twoFingers(); return; }
    if (gesture.kind === 'done') return;
    if (gesture.kind === '' || gesture.kind === 'hold') {
      if (Math.hypot(t.x - gesture.sx, t.y - gesture.sy) < TAP_SLOP) return;
      clearTimeout(gesture.timer);
      // 길게 누른 뒤, 또는 두 번째 탭에서 움직이면 잡고 끌기
      if (gesture.kind === 'hold' || gesture.second) startDrag(); else gesture.kind = 'move';
      if (pad && gesture.kind === 'move') { aim(gesture.sx, gesture.sy); placed = true; dot.className = 'slide'; }
    }
    if (pad || gesture.kind === 'drag') slide(t.x, t.y); else panOrScroll(dx, dy);
  }

  function twoFingers() {
    const c = center(), b = gesture.base;
    if (!gesture.pinching && !gesture.scrolling) {
      const spread = Math.abs(c.d - b.d), slide = Math.hypot(c.x - b.x, c.y - b.y);
      if (spread < 14 && slide < 10) return;
      gesture.pinching = spread > slide;
      gesture.scrolling = !gesture.pinching;
      if (gesture.scrolling) aim(b.x, b.y); // 손가락 아래 창이 스크롤되게
      gesture.last = c;
    }
    if (gesture.pinching) { // 벌리면 확대, 벌린 채 움직이면 화면 이동
      const r = stage.getBoundingClientRect(), zoom = clamp(b.zoom * c.d / b.d, 1, 6), k = zoom / b.zoom;
      view.zoom = zoom;
      view.x = (c.x - r.left) - ((b.x - r.left) - b.vx) * k;
      view.y = (c.y - r.top) - ((b.y - r.top) - b.vy) * k;
      layout();
    } else scrollBy(c.x - gesture.last.x, c.y - gesture.last.y);
    gesture.last = c;
  }

  function touchUp(e, cancelled) {
    if (!touches.delete(e.pointerId)) return;
    clearTimeout(gesture.timer);
    const kind = gesture.kind;
    if (kind === 'two') {
      if (touches.size) return;
      if (!gesture.pinching && !gesture.scrolling && !cancelled && Date.now() - gesture.start < 400) { ring(gesture.last.x, gesture.last.y); click(1); } // 두 손가락 톡 = 우클릭
      gesture.kind = 'done'; gesture.pinching = false;
      layout();
      return;
    }
    gesture.kind = 'done';
    dropHeld();
    if (kind === 'drag') return;
    if (cancelled || kind === 'move' || kind === 'done') return;
    // Windows는 두 클릭이 4픽셀 안이어야 더블클릭으로 본다. 손가락은 그만큼 정확할 수 없으므로 두 번째는 첫 자리를 그대로 쓴다.
    const again = gesture.second && kind !== 'hold';
    const spot = again ? lastTap : { x: gesture.sx, y: gesture.sy };
    const moved = again || aim(spot.x, spot.y), mark = moved ? spot : cursorSpot();
    ring(mark.x, mark.y);
    const right = kind === 'hold' && Date.now() - gesture.start > 500; // 조금 오래 누른 정도는 그냥 클릭
    click(right ? 1 : 0);
    lastTap = right ? null : { x: spot.x, y: spot.y, at: Date.now() };
    if (root.classList.contains('typing')) resetKeys(); // 다른 칸을 눌렀으니 앞에 친 글자는 더 고치지 않는다
  }
  // 화면이나 단추를 눌러도 아이폰 키보드가 내려가지 않게 한다
  stage.addEventListener('touchend', e => e.preventDefault(), { passive: false });
  stage.addEventListener('mousedown', e => e.preventDefault());

  // ---------- 마우스·펜·터치 구분 ----------
  let lastMove = 0;
  stage.addEventListener('pointerdown', e => {
    if (helping) { helping = false; notice(locked ? LOCKED : ''); }
    e.preventDefault();
    stage.classList.toggle('mouse', e.pointerType === 'mouse');
    try { stage.setPointerCapture(e.pointerId); } catch (_) {}
    if (e.pointerType !== 'mouse') { touchDown(e); return; }
    if (document.activeElement !== stage) stage.focus({ preventScroll: true });
    moveTo(e);
    mouseButtons(e.buttons, e);
  });
  stage.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') { touchMove(e); return; }
    stage.classList.add('mouse');
    mouseButtons(e.buttons, e); // 두 번째 단추는 pointerdown 대신 여기로 온다
    const now = performance.now();
    if (now - lastMove < 12 && !e.buttons) return;
    lastMove = now;
    moveTo(e);
  });
  stage.addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') touchUp(e); else { moveTo(e); mouseButtons(e.buttons, e); } });
  stage.addEventListener('pointercancel', e => { if (e.pointerType !== 'mouse') touchUp(e, true); else mouseButtons(0); });
  let pressed = 0, mouseMods = [];
  function mouseButtons(buttons, event) {
    if (!pressed && (buttons & 7)) mouseMods = takeMods(eventMods(event));
    [[1, 0], [2, 2], [4, 1]].forEach(([mask, id]) => {
      // PC 쪽 번호: 0 왼쪽, 1 오른쪽, 2 가운데
      const pc = id === 2 ? 1 : id === 1 ? 2 : 0;
      if ((buttons & mask) !== (pressed & mask)) send(['b', pc, buttons & mask ? 1 : 0]);
    });
    pressed = buttons & 7;
    if (!pressed && mouseMods.length) { mouseMods.forEach(liftKey); mouseMods = []; }
  }
  stage.addEventListener('contextmenu', e => e.preventDefault());
  stage.addEventListener('wheel', e => {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 400 : 1;
    withMods(() => send(['w', Math.round(e.deltaX * unit * 1.2), Math.round(-e.deltaY * unit * 1.2)]), eventMods(e));
  }, { passive: false });

  // ---------- 노트북 키보드 ----------
  // 일부 키보드는 code를 생략한다. 기호는 한글·영문 자판의 같은 자리로 보낸다.
  const printable = new Map();
  for (const [code, chars] of Object.entries({
    Space: ' ', Backquote: '\x60~', Minus: '-_', Equal: '=+', BracketLeft: '[{', BracketRight: ']}',
    Backslash: '\\|', Semicolon: ';:', Quote: '\'"', Comma: ',<', Period: '.>', Slash: '/?'
  })) for (const ch of chars) printable.set(ch, code);
  for (let i = 0; i < 10; i++) {
    printable.set(String(i), 'Digit' + i);
    printable.set(')!@#$%^&*('[i], 'Digit' + i);
  }
  function printableCode(ch) {
    if (!ch) return '';
    if (/^[a-z]$/i.test(ch)) return 'Key' + ch.toUpperCase();
    return JAMO[ch] ? 'Key' + JAMO[ch] : printable.get(ch) || '';
  }
  function codeOf(e) {
    if (e.key === 'HangulMode') return 'Lang1';
    if (e.key === 'HanjaMode') return 'Lang2';
    let code = e.code;
    if (!code || code === 'Unidentified' || ['Shift', 'Control', 'Alt', 'Meta'].includes(code)) {
      if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) code = e.key + (e.location === 2 ? 'Right' : 'Left');
      else code = e.key.length === 1 ? printableCode(e.key) : e.key;
    }
    if (isMac && (code === 'MetaLeft' || code === 'MetaRight')) return 'ControlLeft';
    return code;
  }
  function eventMods(e) {
    const result = [];
    if (e.ctrlKey || (isMac && e.metaKey)) result.push('ControlLeft');
    if (e.altKey) result.push('AltLeft');
    if (e.shiftKey) result.push('ShiftLeft');
    return result;
  }
  function physical() {
    if (!opened || document.hidden || document.querySelector('dialog[open]')) return false;
    return document.activeElement === stage || document.activeElement === document.body ||
      (document.activeElement === typeDone && !root.classList.contains('typing'));
  }
  window.addEventListener('keydown', e => {
    if (!physical()) return;
    e.preventDefault();
    e.stopPropagation();
    const code = codeOf(e);
    if (!code || code === 'Unidentified') return;
    // 맥의 Command 조합과 한/영 키는 뗌 이벤트가 오지 않기도 한다.
    if (code.startsWith('Lang') || (isMac && e.metaKey && !modName(code))) {
      if (!e.repeat) tap(code, eventMods(e));
      return;
    }
    if (down.has(code)) {
      if (!modName(code)) send(['k', code, 1]);
      return;
    }
    down.set(code, modName(code) ? [] : takeMods(eventMods(e)));
    pressKey(code);
  }, true);
  window.addEventListener('keyup', e => {
    const code = codeOf(e);
    if (!opened || !down.has(code)) return;
    e.preventDefault();
    liftKey(code);
    down.get(code).forEach(liftKey);
    down.delete(code);
  }, true);
  function forget() {
    // 이전 화면의 한글 조합, 누르기, 복사 요청이 복귀 후 새 창에 입력되지 않게 한다.
    resetKeys();
    lastClick = lastTap = null;
    clipboardTurn++;
    down.clear(); heldKeys.clear(); mods.clear(); pressed = 0; mouseMods = []; touches.clear();
    gesture.held = false; gesture.mods = []; gesture.kind = 'done'; clearTimeout(gesture.timer);
    dot.className = $('liveRing').className = '';
    showMods();
  }
  window.addEventListener('blur', () => { if (opened) { send(['x']); forget(); } });

  // 한 번에 너무 긴 글은 PC가 받지 않으므로 나눠 보낸다
  function sendText(text) { const all = Array.from(text); for (let i = 0; i < all.length; i += 1000) send(['t', all.slice(i, i + 1000).join('')]); }

  // ---------- 휴대폰과 PC 사이 복사·붙여넣기 ----------
  let clipboardTurn = 0;
  function beginClipboard() {
    if (!opened || !ws || ws.readyState !== 1 || locked) {
      notice(locked ? LOCKED : 'PC 화면이 연결되면 다시 눌러 주세요.', 2500);
      return 0;
    }
    flush();
    return ++clipboardTurn;
  }
  async function clipboardApi(text) {
    return fetchT('/api/files/clipboard', 15000, async res => {
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || 'PC 클립보드를 쓰지 못했습니다.');
      return data.result;
    }, text === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body: text });
  }
  // PC에서 고른 글을 복사해 휴대폰 클립보드에도 넣는다
  async function copyToPhone() {
    const turn = beginClipboard();
    if (!turn) return;
    combo(['ControlLeft', 'KeyC']);
    const text = new Promise(resolve => setTimeout(resolve, 350)).then(async () => {
      if (turn !== clipboardTurn) throw new Error('복사를 취소했습니다.');
      const r = await clipboardApi();
      if (turn !== clipboardTurn || !r.text) throw new Error('복사된 글이 없습니다.');
      return r.text;
    });
    text.catch(() => {});
    try {
      await copyText(text);
      if (turn === clipboardTurn) notice('휴대폰에도 복사했습니다.', 1800);
    } catch (e) {
      const message = await text.then(() => 'PC에는 복사했지만 휴대폰에 넣지 못했습니다. 옮기기 탭의 [복사한 글]에서 가져오세요.', err => err.message);
      if (turn === clipboardTurn) notice(message, 3500);
    }
  }
  // 휴대폰에 복사해 둔 글을 PC에 넣는다. 여러 줄은 줄마다 Enter가 눌려 채팅이 먼저 보내질 수 있어 클립보드로 붙여넣는다.
  async function pasteFromPhone() {
    const turn = beginClipboard();
    if (!turn) return;
    let text = '';
    try { text = await navigator.clipboard.readText(); } catch (_) { if (turn === clipboardTurn) notice('휴대폰 클립보드를 읽지 못했습니다. 입력 줄을 길게 눌러 붙여넣어 주세요.', 3500); return; }
    if (turn !== clipboardTurn) return;
    if (!text) { notice('휴대폰에 복사된 글이 없습니다.', 2500); return; }
    try {
      if (/[\r\n]/.test(text) || text.length > 300) {
        await clipboardApi(text);
        if (turn !== clipboardTurn) return;
        combo(['ControlLeft', 'KeyV']);
      }
      else sendText(text);
      resetKeys();
    } catch (e) { if (turn === clipboardTurn) notice(e.message, 3500); }
  }

  // ---------- 휴대폰 키보드 ----------
  // 아이폰 한글은 'ㅎ→하→한'처럼 이미 넣은 글자를 바꾼다. 마지막 한글 글자는 다음 글자가 오거나 잠시 멈출 때 보내고,
  // 그 뒤에 또 바뀌면 PC에서 지우고 다시 넣는다. 조합 신호를 주지 않는 브라우저에서도 똑같이 동작한다.
  let sentText = [], holdTimer = null;
  const HANGUL = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]/;
  const JAMO = { ㅂ: 'Q', ㅈ: 'W', ㄷ: 'E', ㄱ: 'R', ㅅ: 'T', ㅛ: 'Y', ㅕ: 'U', ㅑ: 'I', ㅐ: 'O', ㅔ: 'P', ㅁ: 'A', ㄴ: 'S', ㅇ: 'D', ㄹ: 'F', ㅎ: 'G', ㅗ: 'H', ㅓ: 'J', ㅏ: 'K', ㅣ: 'L', ㅋ: 'Z', ㅌ: 'X', ㅊ: 'C', ㅍ: 'V', ㅠ: 'B', ㅜ: 'N', ㅡ: 'M' };
  // 사파리는 칸에 들어갈 때 커서를 맨 앞에 둔다. 표시 글자 앞에 쳐도 읽을 수 있게 위치를 가정하지 않고, 커서도 뒤로 옮긴다.
  function caretToEnd() { if (document.activeElement === keysBox) keysBox.setSelectionRange(keysBox.value.length, keysBox.value.length); }
  function resetKeys(text) { clearTimeout(holdTimer); if (!text) sentText = []; keysBox.value = MARKS + (text || ''); caretToEnd(); }
  function currentText() { return Array.from(keysBox.value.split(MARK).join('').normalize('NFC')); }
  function sync(target) {
    let same = 0;
    while (same < target.length && same < sentText.length && target[same] === sentText[same]) same++;
    for (let i = sentText.length; i > same; i--) { send(['k', 'Backspace', 1]); send(['k', 'Backspace', 0]); }
    const add = target.slice(same).join('');
    if (add) sendText(add);
    sentText = target;
  }
  function flush() { clearTimeout(holdTimer); sync(currentText()); }
  keysBox.addEventListener('input', e => {
    clearTimeout(holdTimer);
    const text = currentText(), last = text[text.length - 1];
    if (keysBox.value.split(MARK).length - 1 < 2) { // 넣어 둔 글자까지 지웠다
      if (!text.length && !sentText.length) { tap('Backspace'); resetKeys(); return; } // 빈 칸에서 지우기 = PC에서 지우기
      if (!e.isComposing) resetKeys(text.join(''));
    }
    if (mods.size && text.length > sentText.length) {
      // 붙여넣은 여러 글자와 한글 완성 글자를 단축키로 잘못 실행하지 않는다.
      const code = text.length === sentText.length + 1 && e.inputType !== 'insertFromPaste' && printableCode(last);
      if (code) { tap(code); resetKeys(); return; }
      mods.clear(); showMods();
    }
    if (last && HANGUL.test(last)) {
      const ready = text.slice(0, -1);
      // 이미 보낸 글자가 이어서 조합되는 중이면 그대로 두고, 다음 글자로 넘어갔으면 앞 글자까지 보낸다
      if (ready.length >= sentText.length || ready.some((c, i) => c !== sentText[i])) sync(ready);
      holdTimer = setTimeout(flush, 300);
    } else {
      sync(text);
      if (text.length > 200 && !e.isComposing) resetKeys();
    }
  });
  keysBox.addEventListener('keydown', e => {
    if (e.isComposing || e.keyCode === 229) return;
    const plain = e.key.length === 1 || e.key === 'Backspace';
    if (e.key === 'Unidentified' || ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(e.key)) return;
    if (plain && !mods.size && !e.ctrlKey && !e.metaKey && !e.altKey && !(e.shiftKey && e.key === 'Backspace')) return;
    const code = codeOf(e);
    if (!code) return;
    e.preventDefault();
    flush();
    const extra = eventMods(e);
    if (e.metaKey && !isMac) extra.push('ControlLeft');
    tap(code, extra);
    resetKeys();
  });
  keysBox.addEventListener('blur', () => { flush(); root.classList.remove('typing'); $('liveType').setAttribute('aria-pressed', 'false'); });
  keysBox.addEventListener('focus', () => { caretToEnd(); setTimeout(caretToEnd, 0); });
  keysBox.addEventListener('focus', () => { root.classList.add('typing'); $('liveType').setAttribute('aria-pressed', 'true'); });

  // ---------- 단추 ----------
  function addButton(bar, text, run, options) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    Object.assign(b, options && options.id ? { id: options.id } : {});
    if (options && options.mod) { b.dataset.mod = options.mod; b.setAttribute('aria-pressed', 'false'); }
    if (options && options.cls) b.className = options.cls;
    if (options && options.label) b.setAttribute('aria-label', options.label);
    // 키보드가 떠 있을 때 단추를 눌러도 키보드가 내려가지 않게 한다
    b.addEventListener('pointerdown', e => { e.preventDefault(); });
    b.addEventListener('mousedown', e => e.preventDefault());
    if (!options || !options.native) b.addEventListener('touchend', e => e.preventDefault(), { passive: false });
    // 끌기 직후나 빠르게 연달아 누르면 브라우저가 click을 만들지 않을 때가 있어, 터치는 손을 뗄 때 바로 실행한다.
    // 키보드 띄우기·전체화면은 브라우저가 진짜 click에서만 확실히 허락하므로 그대로 둔다.
    let from = null, doneAt = 0;
    if (!options || !options.native) {
      b.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') from = { id: e.pointerId, x: e.clientX, y: e.clientY }; });
      b.addEventListener('pointercancel', () => { from = null; });
      b.addEventListener('pointerup', e => {
        const near = from && from.id === e.pointerId && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 12;
        from = null;
        if (near) { doneAt = performance.now(); run(); }
      });
    }
    b.onclick = () => { if (performance.now() - doneAt > 600 || !doneAt) run(); };
    $(bar).appendChild(b);
    return b;
  }
  // 키보드를 내리지 않고 종류를 누르거나 좌우로 밀어 특수 키 묶음을 바꾼다.
  const keyBar = $('liveKeyBar');
  const keyNav = document.createElement('div'), keyPages = document.createElement('div');
  keyNav.id = 'liveKeyNav';
  keyNav.setAttribute('role', 'group');
  keyNav.setAttribute('aria-label', '특수 키 종류');
  keyPages.id = 'liveKeyPages';
  keyBar.append(keyNav, keyPages);
  const pages = [];
  let bank, activeBank = 0;
  function showBank(index) {
    const group = pages[index];
    if (!group) return;
    keyPages.scrollLeft = group.offsetLeft;
    markBank(index);
  }
  function markBank(index) {
    activeBank = index;
    Array.from(keyNav.children).forEach((el, i) => el.setAttribute('aria-pressed', String(i === index)));
  }
  function startBank(title, columns) {
    const index = pages.length;
    const group = document.createElement('div');
    bank = 'liveKeyGroup' + index;
    group.id = bank;
    group.className = 'live-key-group';
    group.style.setProperty('--cols', columns);
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', title + ' 키');
    keyPages.appendChild(group);
    pages.push(group);
    addButton(keyNav.id, title, () => showBank(index)).setAttribute('aria-controls', bank);
  }
  keyPages.addEventListener('scroll', () => {
    if (keyPages.clientWidth && !root.classList.contains('short')) {
      markBank(clamp(Math.round(keyPages.scrollLeft / keyPages.clientWidth), 0, pages.length - 1));
    }
  }, { passive: true });
  const key = (text, code, label) => addButton(bank, text, () => { flush(); tap(code); resetKeys(); }, { label });
  const chord = (text, codes) => addButton(bank, text, () => {
    flush();
    // 미리 지정한 조합을 쓰면 이전에 눌러 둔 Ctrl 등이 다음 키에 남지 않게 한다.
    mods.clear(); showMods();
    combo(codes); resetKeys();
  });
  startBank('기본', 5);
  key('Esc', 'Escape'); key('Tab', 'Tab');
  addButton(bank, 'Ctrl', () => toggleMod('ControlLeft'), { mod: 'ControlLeft' });
  addButton(bank, 'Alt', () => toggleMod('AltLeft'), { mod: 'AltLeft' });
  addButton(bank, 'Shift', () => toggleMod('ShiftLeft'), { mod: 'ShiftLeft' });
  key('←', 'ArrowLeft', '왼쪽'); key('↑', 'ArrowUp', '위'); key('↓', 'ArrowDown', '아래'); key('→', 'ArrowRight', '오른쪽'); key('⏎', 'Enter', 'Enter');
  startBank('이동', 5);
  key('Home', 'Home'); key('End', 'End'); key('PgUp', 'PageUp'); key('PgDn', 'PageDown'); key('Del', 'Delete');
  key('한/영', 'Lang1'); key('공백', 'Space'); chord('⇧ Tab', ['ShiftLeft','Tab']); key('⌫', 'Backspace', '지우기'); key('⏎', 'Enter', 'Enter');
  startBank('복사', 3);
  const clip = !!(navigator.clipboard && navigator.clipboard.readText);
  if (clip) {
    addButton(bank, '복사 → 폰', copyToPhone, { native: true });
    addButton(bank, '폰 글 넣기', pasteFromPhone, { native: true });
  } else chord('복사', ['ControlLeft', 'KeyC']);
  addButton(bank, '복사 기록', () => ClipUI.toggle(stage, async item => {
    const turn = beginClipboard();
    if (!turn) return;
    try {
      await ClipUI.use(item.id);
      if (turn !== clipboardTurn) return;
      combo(['ControlLeft', 'KeyV']); resetKeys();
    } catch (e) { if (turn === clipboardTurn) notice(e.message, 3500); }
  }), { id: 'liveClips' });
  chord('PC 붙여넣기', ['ControlLeft', 'KeyV']); chord('전체 선택', ['ControlLeft','KeyA']); chord('되돌리기', ['ControlLeft', 'KeyZ']);
  startBank('창', 3);
  key('Win', 'MetaLeft', 'Windows 키'); chord('창 전환', ['AltLeft', 'Tab']); chord('바탕화면', ['MetaLeft', 'KeyD']);
  chord('새 탭', ['ControlLeft','KeyT']); chord('탭 닫기', ['ControlLeft', 'KeyW']); chord('작업 관리자', ['ControlLeft', 'ShiftLeft', 'Escape']);
  startBank('F키', 6);
  for (let i = 1; i <= 12; i++) key('F' + i, 'F' + i);
  markBank(0);
  function toggleKeyBar(open) {
    keyBar.hidden = !open;
    $('liveMore').setAttribute('aria-pressed', String(open));
    if (open) showBank(activeBank);
    else { mods.clear(); showMods(); }
    layout();
  }

  addButton('liveMainBar', '⌨️', () => {
    if (document.activeElement === keysBox) { keysBox.blur(); return; }
    resetKeys();
    keysBox.focus({ preventScroll: true });
    toggleKeyBar(true);
  }, { id: 'liveType', native: true, label: '키보드' }).setAttribute('aria-pressed', 'false');
  addButton('liveMainBar', '특수 키', () => {
    toggleKeyBar(keyBar.hidden);
  }, { id: 'liveMore' }).setAttribute('aria-pressed', 'false');
  addButton('liveMainBar', '', () => {
    pad = !pad;
    placed = false;
    try { localStorage.setItem('live_pad', pad ? '1' : '0'); } catch (_) {}
    showPad();
    help();
  }, { id: 'livePad' });
  addButton('liveMainBar', '모니터 1', () => { send(['x']); forget(); screen = (screen + 1) % screens; startView = true; send(['s', screen]); }, { id: 'liveScreen' });
  addButton('liveMainBar', '전체화면', fullscreen, { id: 'liveFull', native: true });
  addButton('liveMainBar', '나가기', close, { cls: 'exit', id: 'liveExit' });
  // 먼저 초점이 바뀌면 입력 줄이 접혀 완료 단추의 클릭이 사라진다.
  const typeDone = $('liveTypeDone');
  typeDone.addEventListener('pointerdown', e => e.preventDefault());
  typeDone.addEventListener('mousedown', e => e.preventDefault());
  typeDone.onclick = () => { keysBox.blur(); stage.focus({ preventScroll: true }); };
  $('liveType').hidden = !coarse && !navigator.maxTouchPoints;
  $('livePad').hidden = !coarse && !navigator.maxTouchPoints;
  const liveFloat = $('liveFloat'), fullButton = $('liveFull');
  fullButton.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path class="enter-full" d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/><path class="leave-full" d="M9 3v6H3m18 0h-6V3m0 18v-6h6m-18 0h6v6"/></svg>';
  const foldLive = makeFloatingControls(liveFloat, $('liveMove'), $('liveReveal'), setLiveFold);
  function setLiveFold(hidden) {
    if (hidden) {
      keysBox.blur();
      toggleKeyBar(false);
    }
    foldLive(hidden);
    stage.focus({ preventScroll: true });
  }
  $('liveHide').onclick = () => setLiveFold(true);
  if (window.ResizeObserver) new ResizeObserver(resize).observe($('liveBarred'));
  function setFloating(on) {
    root.classList.toggle('floating', on);
    liveFloat.classList.toggle('float-area', on);
    foldLive(false);
    fullButton.title = on ? '전체화면 끝내기' : '전체화면';
    fullButton.setAttribute('aria-label', fullButton.title);
    fullButton.setAttribute('aria-pressed', String(on));
    if (!opened) return;
    stage.focus({ preventScroll: true });
    resize();
  }
  setFloating(false);
  document.addEventListener('fullscreenchange', () => {
    if (opened) setFloating(document.fullscreenElement === root);
  });

  function showPad() { $('livePad').textContent = pad ? '밀면 커서' : '밀면 화면'; layout(); }
  let helping = false; // 도움말이 떠 있으면 화면을 건드리는 순간 치운다
  function help() {
    if (coarse) notice('누르기: 그 자리 클릭\n꾹 눌러 잡고 끌기: 창·파일 옮기기\n꾹 눌렀다 떼기: 우클릭\n밀기: ' + (pad ? '커서 옮기기' : '화면 이동') + '\n두 손가락: 스크롤·확대', 5000);
    helping = coarse;
  }

  // 운영체제나 브라우저가 선점하는 조합은 화면 특수 키로 보낼 수 있다.
  async function fullscreen() {
    if (document.fullscreenElement === root) { await document.exitFullscreen(); return; }
    if (root.classList.contains('floating')) { setFloating(false); return; }
    setFloating(true);
    if (!root.requestFullscreen) return;
    try {
      await root.requestFullscreen();
      stage.focus({ preventScroll: true });
      if (!navigator.keyboard?.lock) { notice('전달되지 않는 단축키는 특수 키에서 선택하세요.', 4000); return; }
      await navigator.keyboard.lock();
      notice('키보드 연결됨 · 전체화면을 끝내려면 Esc를 길게 누르세요.', 4000);
    } catch (_) {
      notice(document.fullscreenElement ? '단축키 사용이 제한돼요. 특수 키에서 선택하세요.' : '전체화면을 열 수 없어요.', 4000);
    }
  }

  function open() {
    if (opened) return;
    opened = true;
    handedOff = false;
    keepAwake('live', true);
    window.liveControlOpen = true; // 기존 사진 방식 새로고침을 쉬게 한다
    screen = window.captureMode === 'mon2' ? 1 : 0;
    root.hidden = false;
    showBank(0);
    document.documentElement.style.overflow = 'hidden';
    retry = 0;
    showBarred('');
    startView = true;
    lastTap = focus = null;
    resetKeys();
    showPad();
    resize();
    stage.focus({ preventScroll: true });
    connect();
    setTimeout(() => { if (opened) help(); }, 1800);
  }
  function close() {
    if (!opened) return;
    flush();
    opened = false;
    ClipUI.close();
    disconnect();
    window.liveControlOpen = false;
    keepAwake('live', false);
    keysBox.blur();
    resetKeys();
    if (document.fullscreenElement === root) document.exitFullscreen();
    setFloating(false);
    toggleKeyBar(false);
    root.hidden = true;
    document.documentElement.style.overflow = '';
    if (window.refreshScreen) refreshScreen();
  }
  // 화면을 안 보는 동안에는 PC가 화면을 잡지 않게 끊고, 돌아오면 다시 잇는다
  document.addEventListener('visibilitychange', () => {
    if (!opened) return;
    if (document.hidden) disconnect(); else { retry = 0; connect(); }
  });
  window.addEventListener('online', () => {
    if (opened && !handedOff && !ws) { retry = 0; connect(); }
  });
  window.openLiveControl = open;
  window.closeLiveControl = close;
})();
